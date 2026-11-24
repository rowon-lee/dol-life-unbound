// 번역 실행기: 작업 파일(l10n/ko/job.json)의 단계를 순서대로 배치 API로 보내고, 결과를 받아 검사·저장한다.
//
//   node l10n/tools/translate.mjs estimate --game <zip>            비용만 계산 (API 안 씀)
//   node l10n/tools/translate.mjs run --game <zip> [--max-wait 330] 작업 실행 (ANTHROPIC_API_KEY 필요)
//
// 중간에 끊겨도 다시 실행하면 이어서 한다. 상태와 결과는 l10n/ko/ 아래 JSON에 남고,
// L10N_GIT_PUSH=1 이면 단계마다 커밋·푸시한다 (Actions에서 사용).
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { loadGame } from './game.mjs';
import { checkTranslation, literalSafe } from './twee.mjs';
import { MODELS, indexGame, planRequests, pickPilot, requestParams, estimateCost, usageCost } from './plan.mjs';
import { glossaryCandidates, glossaryRequests, GLOSSARY_SYSTEM, GLOSSARY_SCHEMA } from './glossary.mjs';
import { scriptChunks, scriptParams, scriptEstimate, applyEdits } from './jsedit.mjs';
import { scriptEdits } from './build-ko.mjs';
import { verifyRequests, verifyParams, verifyEstimate, verifyResult } from './verify.mjs';
import { collectStrings, stringsRequests, stringKey, checkString, retrySkipList, RETRY_NOTE, STRINGS_SYSTEM, STRINGS_SCHEMA } from './strings.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const KO = join(ROOT, 'l10n', 'ko');
const P = {
  job: join(KO, 'job.json'),
  state: join(KO, 'state.json'),
  glossary: join(KO, 'glossary.json'),
  strings: join(KO, 'strings.json'),
  failures: join(KO, 'failures.json'),
  tm: join(KO, 'tm'),
  tmFixes: join(KO, 'tm-fixes.json'),
  verify: join(KO, 'verify.json'),
  script: join(KO, 'script.json'),
  pilot: join(KO, 'pilot'),
  batches: join(KO, 'batches'),
};
const MAX_ATTEMPTS = 2;

// ---------- 파일 ----------
const readJson = (p, d) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : d);
function writeJson(p, v) {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(v, null, 1) + '\n');
}

export function loadTm(dir = P.tm, fixes = P.tmFixes) {
  const tm = new Map();
  if (!existsSync(dir)) return tm;
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    for (const [h, v] of Object.entries(readJson(join(dir, f), {}))) tm.set(h, v);
  }
  // 사람이 고친 번역(ko/tm-fixes.json): 배치 결과가 옆 줄과 밀려 들어간 것 등. 번역 메모리보다 우선한다.
  if (fixes) for (const [h, v] of Object.entries(readJson(fixes, {}))) if (!h.startsWith('_')) tm.set(h, v.ko);
  return tm;
}

/** 번역 메모리 저장: 해시 앞 2글자로 나눈 파일 256개 (커밋 크기를 작게) */
function saveTmEntries(entries) {
  const byShard = new Map();
  for (const [h, ko] of entries) {
    const s = h.slice(0, 2);
    if (!byShard.has(s)) byShard.set(s, []);
    byShard.get(s).push([h, ko]);
  }
  for (const [s, list] of byShard) {
    const p = join(P.tm, `${s}.json`);
    const cur = readJson(p, {});
    for (const [h, ko] of list) cur[h] = ko;
    writeJson(p, sortObj(cur));
  }
}
const sortObj = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));

function pilotPath(model) {
  return join(P.pilot, `${model}.json`);
}

function git(msg) {
  if (process.env.L10N_GIT_PUSH !== '1') return;
  const run = (...a) => execFileSync('git', a, { cwd: ROOT, stdio: 'inherit' });
  run('add', 'l10n/ko');
  try {
    execFileSync('git', ['diff', '--cached', '--quiet'], { cwd: ROOT });
    return; // 바뀐 것 없음
  } catch {}
  run('commit', '-m', msg);
  const branch = process.env.GITHUB_REF_NAME || 'HEAD';
  for (let k = 0; k < 4; k++) {
    try {
      run('push', 'origin', `HEAD:${branch}`);
      return;
    } catch {
      run('pull', '--rebase', 'origin', branch);
    }
  }
  throw new Error('git push 실패');
}

// ---------- 계획 ----------
function doneSet(set, model) {
  const done = new Set(set === 'pilot' ? Object.keys(readJson(pilotPath(model), {})) : loadTm().keys());
  for (const [h, f] of Object.entries(readJson(P.failures, {}))) {
    const key = set === 'pilot' ? `${model}` : 'all';
    if ((f[key] || 0) >= MAX_ATTEMPTS) done.add(h); // 두 번 실패하면 영어로 둔다
  }
  return done;
}

/** 단계 하나 → [{ model, kind, reqs: [{cid, params, items|size}] , estimate }] */
export function planStep(step, game, index) {
  const glossary = readJson(P.glossary, []);
  if (step.set === 'glossary') {
    const model = step.model || 'opus';
    const cands = glossaryCandidates(index, game.passages);
    const have = new Set(glossary.map((g) => g.en));
    const todo = cands.filter((c) => !have.has(c.en));
    const reqs = glossaryRequests(todo).map((r) => ({
      cid: r.cid,
      params: {
        model: MODELS[model].id,
        max_tokens: 16000,
        system: GLOSSARY_SYSTEM,
        messages: [{ role: 'user', content: r.body }],
        ...MODELS[model].params,
        output_config: {
          ...(MODELS[model].params.output_config || {}),
          format: { type: 'json_schema', schema: GLOSSARY_SCHEMA },
        },
      },
      size: r.size,
    }));
    const outTok = todo.length * 40 * (1 + MODELS[model].thinkingOverhead);
    const inTok = reqs.reduce((a, r) => a + (GLOSSARY_SYSTEM.length + r.params.messages[0].content.length) / 3.2, 0);
    const usd = usageCost(model, { input_tokens: inTok, output_tokens: outTok });
    return [{ model, kind: 'glossary', reqs, estimate: { requests: reqs.length, inTok, outTok, usd } }];
  }
  if (step.set === 'strings') {
    const model = step.model || 'sonnet';
    const have = readJson(P.strings, {});
    const done = new Set();
    for (const [h, f] of Object.entries(readJson(P.failures, {}))) if ((f.strings || 0) >= MAX_ATTEMPTS) done.add(h);
    let plan;
    if (step.retrySkip) {
      // skip으로 표시된 것을 한 번 더 본다. 이미 다시 본 것은 retried 표시로 거른다.
      const list = retrySkipList(have, new Set(game.passages.map((p) => p.name))).filter((x) => !have[x.s][2]);
      plan = stringsRequests(list, { done, glossary, note: RETRY_NOTE });
    } else {
      for (const k of Object.keys(have)) done.add(stringKey(k));
      plan = stringsRequests(collectStrings(game, index), { done, glossary });
    }
    if (step.limit != null) plan = plan.slice(0, step.limit);
    const reqs = plan.map((r) => ({
      cid: r.cid,
      items: r.items,
      retry: !!step.retrySkip,
      params: {
        model: MODELS[model].id,
        max_tokens: 16000,
        system: [{ type: 'text', text: STRINGS_SYSTEM, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: r.body }],
        ...MODELS[model].params,
        output_config: {
          ...(MODELS[model].params.output_config || {}),
          format: { type: 'json_schema', schema: STRINGS_SCHEMA },
        },
      },
    }));
    const inTok = plan.reduce((a, r) => a + r.body.length / 3.2, 0);
    const outTok = plan.reduce((a, r) => a + r.items.length * 12 + r.chars / 2.5, 0) * (1 + MODELS[model].thinkingOverhead);
    const usd = usageCost(model, { input_tokens: inTok, output_tokens: outTok, cache_read_input_tokens: (plan.length * STRINGS_SYSTEM.length) / 3.2 });
    return [{ model, kind: 'strings', reqs, estimate: { requests: reqs.length, inTok, outTok, usd } }];
  }
  if (step.set === 'verify') {
    // 번역 메모리 검수(값싼 모델). 사람이 고친 것과 이미 검수한 요청은 뺀다.
    const model = step.model || 'haiku';
    const v = readJson(P.verify, { done: {}, bad: {}, redone: {} });
    const skip = new Set(Object.keys(readJson(P.tmFixes, {})));
    // only: "bad" = 앞 검수에서 걸린 단위만 더 좋은 모델로 다시 본다(confirm). 결과가 걸린 목록을 바꾼다.
    const confirm = step.only === 'bad';
    const only = confirm ? new Set(Object.keys(v.bad).filter((h) => !v.redone[h] && !(v.confirmed || {})[h])) : null;
    let reqs = verifyRequests(index, { tm: loadTm(), skip, done: new Set(Object.keys(v.done)), maxChars: step.maxChars || 14000, names: step.passages, only });
    if (step.limit != null) reqs = reqs.slice(0, step.limit);
    return [{ model, kind: confirm ? 'confirm' : 'verify', reqs: reqs.map((r) => ({ cid: r.cid, params: verifyParams(model, r), items: r.items })), estimate: verifyEstimate(model, reqs) }];
  }
  if (step.set === 'script') {
    // 게임 JS 속 영어 문장(자위 장면 등)을 코드 조각 바꾸기로 번역한다. 이미 받은 묶음은 뺀다.
    const model = step.model || 'opus';
    const have = readJson(P.script, {});
    const known = new Set([...Object.keys(readJson(P.strings, {})), ...Object.keys(readJson(P.strings.replace('strings.json', 'strings-overrides.json'), {}))].map((k) => k.trim().toLowerCase()));
    // 이미 받은 조각을 넣은 스크립트에서 남은 영어만 찾는다(두 번째 묶음은 넣은 뒤의 코드를 기준으로 한다)
    let code = game.userScript;
    for (const [f, r] of scriptEdits(code, have).edits) code = code.replace(f, () => r);
    let chunks = scriptChunks(code, { files: step.files, maxChars: step.maxChars || 7000, known, done: new Set(Object.keys(have)), wide: !!step.wide });
    if (step.limit != null) chunks = chunks.slice(0, step.limit);
    return [{ model, kind: 'script', reqs: chunks.map((c) => ({ cid: c.cid, params: scriptParams(model, c, glossary), items: c.text })), estimate: scriptEstimate(model, chunks) }];
  }
  if (step.set === 'redo') {
    // 검수에서 걸린 단위만 작은 요청으로 다시 번역해 번역 메모리를 덮는다.
    const model = step.model || 'sonnet';
    const v = readJson(P.verify, { done: {}, bad: {}, redone: {} });
    const fixes = readJson(P.tmFixes, {});
    const why = step.why ? new Set(step.why) : null;
    const target = new Set(Object.entries(v.bad).filter(([h, w]) => !v.redone[h] && !fixes[h] && (!why || why.has(w))).map(([h]) => h));
    for (const [h, f] of Object.entries(readJson(P.failures, {}))) if ((f.redo || 0) >= MAX_ATTEMPTS) target.delete(h);
    const done = new Set([...index.byHash.keys()].filter((h) => !target.has(h)));
    const plan = planRequests(index, { done, maxChars: step.maxChars || 3000, limit: step.limit ?? Infinity });
    return [{ model, kind: 'redo', reqs: plan.map((r) => ({ cid: r.cid, params: requestParams(model, r, glossary), items: r.items.map((x) => [x.i, x.hash]) })), estimate: estimateCost(model, plan, glossary) }];
  }
  const models = step.models || [step.model || 'sonnet'];
  let names;
  if (step.set === 'pilot') {
    names = readJson(join(P.pilot, 'passages.json'), null) || pickPilot(index, step.count || 50);
    writeJson(join(P.pilot, 'passages.json'), names);
  } else if (step.passages) {
    names = step.passages;
  }
  return models.map((model) => {
    const plan = planRequests(index, { names, done: doneSet(step.set, model), limit: step.limit ?? Infinity });
    return {
      model,
      kind: step.set === 'pilot' ? 'pilot' : 'tm',
      reqs: plan.map((r) => ({ cid: r.cid, params: requestParams(model, r, glossary), items: r.items.map((x) => [x.i, x.hash]) })),
      estimate: estimateCost(model, plan, glossary),
    };
  });
}

// CSS 클래스 이름(게임 스타일시트에서). 게임 파일 경로는 run()이 정한다.
let GAME_HTML_CLASSES = new Set();
const scriptProtect = () => GAME_HTML_CLASSES;

// ---------- 결과 처리 ----------
function textOf(message) {
  return (message.content || [])
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('');
}

/**
 * 결과 한 건 처리 (API 없이도 테스트할 수 있게 분리).
 * 반환: { ok: [[hash, ko]], fail: [[hash, reason]], terms?: [...] }
 */
export function handleResult(kind, req, result, byHash) {
  const out = { ok: [], fail: [], terms: [] };
  const failAll = (why) => {
    for (const [, h] of req.items || []) out.fail.push([h, why]);
  };
  if (result.type !== 'succeeded') {
    failAll(`api-${result.type}`);
    return out;
  }
  const msg = result.message;
  if (msg.stop_reason === 'refusal') {
    failAll('refusal');
    return out;
  }
  let data;
  try {
    data = JSON.parse(textOf(msg));
  } catch {
    failAll(msg.stop_reason === 'max_tokens' ? 'max-tokens' : 'bad-json');
    return out;
  }
  if (kind === 'script') {
    // req.items = 묶음 코드. 검사를 통과한 조각만 받는다.
    const r = applyEdits(req.items || '', (data.e || []).map((x) => [x.find, x.replace]), byHash);
    out.edits = r.ok;
    out.editFails = r.fail;
    return out;
  }
  if (kind === 'verify' || kind === 'confirm') {
    out.bad = verifyResult(req, data);
    return out;
  }
  if (kind === 'glossary') {
    out.terms = (data.terms || []).filter((t) => t.en && t.ko);
    return out;
  }
  if (kind === 'strings') {
    // items: [[번호, 원문 문자열]], ok: [[원문, [ko, kind]]], fail: [[키, 이유]]
    const got = new Map((data.t || []).map((x) => [x.i, x]));
    for (const [i, en] of req.items) {
      const x = got.get(i);
      if (!x) {
        out.fail.push([stringKey(en), 'missing']);
        continue;
      }
      const why = checkString(en, x.ko, x.kind);
      if (why) out.fail.push([stringKey(en), why]);
      else out.ok.push([en, [x.kind === 'skip' ? '' : x.ko, x.kind, ...(req.retry ? [1] : [])]]);
    }
    return out;
  }
  const got = new Map((data.t || []).map((x) => [x.i, x.ko]));
  for (const [i, h] of req.items) {
    const ko = got.get(i);
    if (ko === undefined) {
      out.fail.push([h, 'missing']);
      continue;
    }
    const unit = byHash.get(h);
    // 코드 문자열 안 문장은 넣을 때 따옴표를 바꾸므로 검사도 바꾼 글로 한다
    const why = unit ? checkTranslation(unit, unit.lit || unit.concat ? literalSafe(ko) : ko) : 'unknown-unit';
    if (why) out.fail.push([h, why]);
    else out.ok.push([h, ko]);
  }
  return out;
}

async function client() {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY 비밀값이 없어요');
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  return new Anthropic();
}

async function collect(api, state, index) {
  let changed = false;
  for (const b of state.batches.filter((x) => x.status !== 'done')) {
    const info = await api.messages.batches.retrieve(b.id);
    if (info.processing_status !== 'ended') {
      console.log(`  배치 ${b.id} (${b.model}, ${b.kind}): 처리 중 ${info.request_counts.processing}건`);
      continue;
    }
    const reqMap = readJson(join(P.batches, `${b.id}.json`), {});
    const failures = readJson(P.failures, {});
    const tmNew = [];
    const pilot = b.kind === 'pilot' ? readJson(pilotPath(b.model), {}) : null;
    const strings = b.kind === 'strings' ? readJson(P.strings, {}) : null;
    let glossary = b.kind === 'glossary' ? readJson(P.glossary, []) : null;
    const script = b.kind === 'script' ? readJson(P.script, {}) : null;
    const protect = b.kind === 'script' ? scriptProtect() : null;
    const verify = b.kind === 'verify' || b.kind === 'confirm' || b.kind === 'redo' ? readJson(P.verify, { done: {}, bad: {}, redone: {} }) : null;
    let cost = 0;
    const reasons = {};
    for await (const r of await api.messages.batches.results(b.id)) {
      const req = reqMap[r.custom_id] || {};
      if (r.result.type === 'succeeded') cost += usageCost(b.model, r.result.message.usage);
      const res = handleResult(b.kind, req, r.result, b.kind === 'script' ? protect : index.byHash);
      if (b.kind === 'script') {
        if (r.result.type === 'succeeded' && !res.fail.length) {
          script[r.custom_id] = res.edits;
          b.ok = (b.ok || 0) + res.edits.length;
          b.failed = (b.failed || 0) + res.editFails.length;
          for (const [, why] of res.editFails) reasons[why] = (reasons[why] || 0) + 1;
        } else reasons[res.fail[0]?.[1] || 'api'] = (reasons[res.fail[0]?.[1] || 'api'] || 0) + 1;
        continue;
      }
      if (b.kind === 'confirm') {
        // 다시 본 단위는 걸린 목록에서 지우고, 이번에 걸린 것만 남긴다(요청이 실패하면 그대로 둔다).
        verify.done[r.custom_id] = res.fail.length ? res.fail[0][1] : 1;
        if (!res.fail.length) {
          verify.confirmed = verify.confirmed || {};
          for (const [, h] of req.items || []) {
            delete verify.bad[h];
            verify.confirmed[h] = 1;
          }
          for (const [h, why] of res.bad || []) verify.bad[h] = why;
        }
        b.ok = (b.ok || 0) + (res.bad || []).length;
        continue;
      }
      if (b.kind === 'verify') {
        // 검수는 번역을 바꾸지 않는다. 실패한 요청도 다시 보내지 않도록 이유를 남긴다.
        verify.done[r.custom_id] = res.fail.length ? res.fail[0][1] : 1;
        for (const [h, why] of res.bad || []) verify.bad[h] = why;
        b.ok = (b.ok || 0) + (res.bad || []).length;
        continue;
      }
      if (b.kind === 'redo') for (const [, h] of req.items || []) verify.redone[h] = 1;
      for (const [h, ko] of res.ok) {
        if (strings) strings[h] = ko;
        else if (pilot) pilot[h] = ko;
        else tmNew.push([h, ko]);
      }
      for (const [h, why] of res.fail) {
        const key = b.kind === 'pilot' ? b.model : b.kind === 'strings' ? 'strings' : b.kind === 'redo' ? 'redo' : 'all';
        failures[h] = failures[h] || {};
        failures[h][key] = (failures[h][key] || 0) + 1;
        failures[h].last = why;
        reasons[why] = (reasons[why] || 0) + 1;
      }
      if (glossary && res.terms.length) {
        const have = new Set(glossary.map((g) => g.en));
        for (const t of res.terms) if (!have.has(t.en)) glossary.push({ ...t, by: b.model });
      }
      b.ok = (b.ok || 0) + res.ok.length;
      b.failed = (b.failed || 0) + res.fail.length;
    }
    if (pilot) writeJson(pilotPath(b.model), sortObj(pilot));
    if (strings) writeJson(P.strings, sortObj(strings));
    if (tmNew.length) saveTmEntries(tmNew);
    if (script) writeJson(P.script, sortObj(script));
    if (verify) writeJson(P.verify, { done: sortObj(verify.done), bad: sortObj(verify.bad), redone: sortObj(verify.redone), confirmed: sortObj(verify.confirmed || {}) });
    if (glossary) writeJson(P.glossary, glossary.sort((a, c) => a.kind.localeCompare(c.kind) || a.en.localeCompare(c.en)));
    writeJson(P.failures, sortObj(failures));
    b.status = 'done';
    b.costUSD = round(cost);
    b.failReasons = reasons;
    state.spentUSD = round(state.spentUSD + cost);
    console.log(`  배치 ${b.id} 끝: 성공 ${b.ok || 0}, 실패 ${b.failed || 0} ${JSON.stringify(reasons)}, 비용 $${b.costUSD}`);
    changed = true;
  }
  return changed;
}
const round = (x) => Math.round(x * 10000) / 10000;

async function submit(api, state, job, stepNo, parts) {
  for (const part of parts) {
    if (!part.reqs.length) continue;
    // 한 배치는 최대 1만 건으로 나눈다
    for (let k = 0; k < part.reqs.length; k += 10000) {
      const chunk = part.reqs.slice(k, k + 10000);
      const batch = await api.messages.batches.create({
        requests: chunk.map((r) => ({ custom_id: r.cid, params: r.params })),
      });
      const map = Object.fromEntries(chunk.map((r) => [r.cid, { items: r.items, size: r.size, retry: r.retry }]));
      writeJson(join(P.batches, `${batch.id}.json`), map);
      state.batches.push({
        id: batch.id,
        job: job.id,
        step: stepNo,
        model: part.model,
        kind: part.kind,
        requests: chunk.length,
        estimateUSD: round((part.estimate.usd * chunk.length) / part.reqs.length),
        status: 'pending',
        created: new Date().toISOString(),
      });
      console.log(`  보냄: ${batch.id} (${part.model}, ${part.kind}, ${chunk.length}건)`);
    }
  }
}

function jobSpent(state, jobId) {
  return state.batches
    .filter((b) => b.job === jobId)
    .reduce((a, b) => a + (b.status === 'done' ? b.costUSD || 0 : b.estimateUSD || 0), 0);
}

function pendingEstimate(state) {
  return state.batches.filter((b) => b.status !== 'done').reduce((a, b) => a + (b.estimateUSD || 0), 0);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function run({ gamePath, maxWaitMin = 330, estimateOnly = false }) {
  const job = readJson(P.job, null);
  if (!job) throw new Error('l10n/ko/job.json 이 없어요');
  const state = readJson(P.state, { spentUSD: 0, maxTotalUSD: 95, jobs: {}, batches: [] });
  const js = (state.jobs[job.id] = state.jobs[job.id] || { step: 0, status: 'running' });
  console.log(`작업 ${job.id}: 단계 ${js.step + 1}/${job.steps.length}, 지금까지 쓴 돈 $${state.spentUSD} (전체 한도 $${state.maxTotalUSD}, 이 작업 한도 $${job.capUSD})`);
  const game = loadGame(gamePath);
  GAME_HTML_CLASSES = game.classes || new Set();
  console.log(`게임 ${game.version}, 패시지 ${game.passages.length}개`);
  const index = indexGame(game);

  if (estimateOnly) {
    for (let s = js.step; s < job.steps.length; s++) {
      for (const part of planStep(job.steps[s], game, index))
        console.log(`단계 ${s + 1} ${part.model} ${part.kind}: 요청 ${part.estimate.requests}건, 예상 $${part.estimate.usd.toFixed(2)}`);
    }
    return;
  }

  const api = await client();
  const deadline = Date.now() + maxWaitMin * 60000;
  const save = (msg) => {
    writeJson(P.state, state);
    git(msg);
  };

  while (js.step < job.steps.length) {
    if (await collect(api, state, index)) save(`l10n: ${job.id} 결과 받음`);
    const mine = state.batches.filter((b) => b.job === job.id && b.step === js.step);
    if (mine.length && mine.every((b) => b.status === 'done')) {
      js.step++;
      save(`l10n: ${job.id} 단계 ${js.step} 끝`);
      continue;
    }
    if (mine.length) {
      if (Date.now() > deadline) {
        console.log('기다리는 시간이 끝났어요. 다음 실행 때 이어서 받습니다.');
        save(`l10n: ${job.id} 대기 중`);
        return;
      }
      await sleep(60000);
      continue;
    }
    // 새 단계 보내기
    const parts = planStep(job.steps[js.step], game, index);
    const est = parts.reduce((a, p) => a + p.estimate.usd, 0);
    for (const p of parts) console.log(`단계 ${js.step + 1} ${p.model} ${p.kind}: 요청 ${p.estimate.requests}건, 예상 $${p.estimate.usd.toFixed(2)}`);
    if (!parts.some((p) => p.reqs.length)) {
      console.log('보낼 것이 없어요 (이미 다 번역됨).');
      js.step++;
      continue;
    }
    const spentJob = jobSpent(state, job.id);
    if (spentJob + est > job.capUSD) {
      js.status = 'stopped-cap';
      save(`l10n: ${job.id} 비용 상한에서 멈춤`);
      throw new Error(`이 작업 한도 $${job.capUSD}를 넘어요 (쓴 돈+대기 $${spentJob.toFixed(2)} + 예상 $${est.toFixed(2)}). job.json의 capUSD를 올리거나 limit을 줄이세요.`);
    }
    if (state.spentUSD + pendingEstimate(state) + est > state.maxTotalUSD) {
      js.status = 'stopped-total';
      save(`l10n: ${job.id} 전체 한도에서 멈춤`);
      throw new Error(`전체 한도 $${state.maxTotalUSD}를 넘어요 (쓴 돈 $${state.spentUSD} + 예상 $${est.toFixed(2)}).`);
    }
    await submit(api, state, job, js.step, parts);
    save(`l10n: ${job.id} 단계 ${js.step + 1} 보냄`);
  }
  js.status = 'done';
  save(`l10n: ${job.id} 완료`);
  console.log(`작업 ${job.id} 완료. 지금까지 쓴 돈 $${state.spentUSD}`);
}

function arg(name, d) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : d;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const cmd = process.argv[2];
  const gamePath = arg('game', join(ROOT, 'game', 'game.zip'));
  run({ gamePath, maxWaitMin: Number(arg('max-wait', 330)), estimateOnly: cmd === 'estimate' }).catch((e) => {
    console.error('실패:', e.message);
    process.exit(1);
  });
}
