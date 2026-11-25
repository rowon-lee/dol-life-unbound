// 한국어 번역 모드 zip 만들기: 게임 + 번역 메모리 → dist/DoL-KO.mod.zip
//   node l10n/tools/build-ko.mjs --game <zip|html|html.gz> [--pilot sonnet] [--out dist/DoL-KO.mod.zip]
// 번역된 패시지를 ko/passages.json(이름 → 본문)에 담고, ko/inject.js가 ModLoader가 모드를 합치기 직전에
// 원본 패시지 본문을 바꾼다. tweeFileList로 수천 개를 대체하면 로딩이 몇 분씩 걸리고(경고가 패시지마다 찍힘)
// 시작 패시지의 pid가 사라져 게임이 안 켜지기 때문이다. 다른 모드(LifeUnbound)의 패치는 그 뒤에 적용된다.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGame } from './game.mjs';
import { applyTranslations } from './twee.mjs';
import { indexGame } from './plan.mjs';
import { loadTm } from './translate.mjs';
import { patchPronouns, patchPossessed } from './pronouns.mjs';
import { loadRewrites, applyRewrites } from './rewrites.mjs';
import { runtimeDict } from './strings.mjs';
import { makeZip } from '../../scripts/zip.mjs';
import { scriptFiles } from './jsedit.mjs';
import { newProblems } from './syntax.mjs';
import vm from 'node:vm';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * 번역 적용 → twee 패시지 목록.
 * 번역으로 코드가 깨진 패시지(매크로 인자·식·링크를 SugarCube가 못 읽게 된 것)는 깨뜨린 문장 단위를 찾아 원문으로 둔다.
 * 반환: { entries: [{name, tags, text}], stats }
 */
export function translatePassages(index, tm, rewrites = new Map(), { names = null } = {}) {
  const entries = [];
  const stats = { passages: 0, unitsTotal: 0, unitsApplied: 0, skipped: {}, pronounWidgets: 0, rewritten: 0, rewriteMissed: {}, possessed: 0, broken: [] };
  const allNames = names || new Set(index.passages.map((p) => p.name));
  for (const p of index.passages) {
    stats.unitsTotal += p.units.length;
    const original = p.pieces.map((x) => x.s).join('');
    const tr = new Map();
    p.list.forEach((u, n) => {
      if (tm.has(u.hash)) tr.set(n, tm.get(u.hash));
    });
    let r = buildPassage(p, original, tr, rewrites.get(p.name) || []);
    let bad = r.text == null ? [] : newProblems(original, r.text, allNames);
    if (bad.length) {
      // 문제를 만드는 단위만 원문으로 둔다: 번역을 묶음으로 다시 넣어 보고, 깨지는 묶음은 반으로 나눠 다시 본다
      const patches = rewrites.get(p.name) || [];
      const attempt = (keys) => {
        const t2 = new Map(keys.map((n) => [n, tr.get(n)]));
        const r2 = buildPassage(p, original, t2, patches);
        return { r: r2, ok: r2.text == null || !newProblems(original, r2.text, allNames).length };
      };
      const kept = [];
      const addBack = (cand) => {
        if (!cand.length) return;
        if (attempt([...kept, ...cand]).ok) {
          kept.push(...cand);
          return;
        }
        if (cand.length === 1) return;
        const half = Math.ceil(cand.length / 2);
        addBack(cand.slice(0, half));
        addBack(cand.slice(half));
      };
      const base = attempt([]);
      if (base.ok) addBack([...tr.keys()]);
      const keptSet = new Set(kept);
      const dropped = [...tr.keys()].filter((n) => !keptSet.has(n)).map((n) => p.list[n].src);
      const fin = base.ok ? attempt(kept).r : null;
      stats.broken.push({ name: p.name, dropped, left: base.ok ? [] : bad });
      r = fin || { text: null, stats: {} }; // 번역 없이도 깨지면(패치 탓) 패시지를 원문으로 둔다
    }
    const s = r.stats;
    if (r.text == null) continue;
    for (const k of ['pronounWidgets', 'rewritten', 'possessed']) stats[k] += s[k] || 0;
    if (s.translated) stats.passages++;
    stats.unitsApplied += s.applied || 0;
    for (const [k, v] of Object.entries(s.skipped || {})) stats.skipped[k] = (stats.skipped[k] || 0) + v;
    if (s.rewriteMissed) stats.rewriteMissed[p.name] = s.rewriteMissed;
    entries.push({ name: p.name, tags: p.tags, text: r.text });
  }
  return { entries, stats };
}

/** 패시지 하나에 번역(tr: 단위 번호 → 한국어)과 패치를 적용 → { text(바뀐 것 없으면 null), stats } */
function buildPassage(p, original, tr, patches) {
  const st = { applied: 0, skipped: {}, pronounWidgets: 0, rewritten: 0, possessed: 0, translated: false, rewriteMissed: 0 };
  const whole = patches.filter((x) => !x.after);
  const after = patches.filter((x) => x.after);
  // 문장 틀을 코드 패치로 바꾸는 패시지 (옷차림 설명 등). 못 찾는 패치가 있으면 보통 번역으로 돌아간다.
  if (whole.length) {
    const r = applyRewrites(original, whole);
    if (!r.missed.length) {
      st.rewritten++;
      st.translated = true;
      st.applied += p.units.length;
      return { text: patchPossessed(r.text).text, stats: st };
    }
    st.rewriteMissed = r.missed.length;
  }
  let text = null;
  if (tr.size) {
    const r = applyTranslations(p.pieces, p.units, tr);
    for (const s of r.skipped) st.skipped[s.reason] = (st.skipped[s.reason] || 0) + 1;
    if (r.applied) {
      st.translated = true;
      st.applied += r.applied;
      text = r.text;
    }
  }
  // 대명사 위젯(<<he>> 등)은 번역 여부와 상관없이 한국어로 출력하게 바꾼다
  if (/widget/.test(p.tags)) {
    const pr = patchPronouns(text ?? original);
    if (pr.changed) {
      st.pronounWidgets += pr.changed;
      text = pr.text;
    }
  }
  // <<possessedWord 'You'>> 인자 (번역문에 그대로 남은 영어)
  if (text != null || /<<possessedWord/.test(original)) {
    const ps = patchPossessed(text ?? original);
    if (ps.changed) {
      st.possessed += ps.changed;
      text = ps.text;
    }
  }
  // 번역한 뒤에 덧대는 패치 (특성 화면처럼 큰 패시지의 일부 문장 틀)
  if (after.length) {
    const r = applyRewrites(text ?? original, after);
    if (r.missed.length) st.rewriteMissed = r.missed.length;
    else {
      st.rewritten++;
      text = r.text;
    }
  }
  return { text, stats: st };
}

const readJsonOr = (p, d) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : d);

/**
 * 게임 JS 번역 조각(ko/script.json: { 묶음 id: [[찾기, 바꾸기], …] }) → 원본에서 정확히 한 번 나오고,
 * 넣은 뒤에도 그 파일이 JS로 읽히는 것만. 반환 { edits: [[찾기, 바꾸기]], missed, broken }
 */
export function scriptEdits(code, byChunk) {
  const files = scriptFiles(code);
  const texts = files.map((f) => f.text);
  const edits = [];
  let broken = 0;
  const compiles = (t) => {
    try {
      new vm.Script(t);
      return true;
    } catch {
      return false;
    }
  };
  const count = (find) => {
    let n = 0;
    for (const t of texts) for (let at = t.indexOf(find); at >= 0 && n < 2; at = t.indexOf(find, at + 1)) n++;
    return n;
  };
  // 뒤 묶음의 조각은 앞 묶음을 넣은 코드를 기준으로 하므로, 못 찾은 것은 다른 조각을 넣은 뒤 다시 본다
  let todo = Object.entries(byChunk).filter(([k]) => !k.startsWith('_')).flatMap(([, list]) => list);
  for (let pass = 0; pass < 4 && todo.length; pass++) {
    const next = [];
    for (const [find, rep] of todo) {
      if (count(find) !== 1) {
        next.push([find, rep]);
        continue;
      }
      const fi = texts.findIndex((t) => t.includes(find));
      const t2 = texts[fi].replace(find, () => rep);
      if (!compiles(t2)) {
        broken++;
        continue;
      }
      texts[fi] = t2;
      edits.push([find, rep]);
    }
    if (next.length === todo.length) break;
    todo = next;
  }
  return { edits, missed: todo.length, broken };
}

/** 모드 zip 파일 목록 */
export function modFiles(entries, version, strings = {}, overrides = {}, script = []) {
  const passages = Object.fromEntries(entries.map((e) => [e.name, e.text]));
  const boot = {
    name: 'DoL-KO',
    nickName: 'DoL 한국어',
    version,
    styleFileList: [],
    scriptFileList_inject_early: ['ko/sugarcube-ko.js', 'ko/inject.js'],
    scriptFileList: ['ko/screen.js'],
    tweeFileList: [],
    imgFileList: [],
    additionFile: ['ko/passages.json', 'ko/strings.json', 'ko/script.json'],
    addonPlugin: [],
    dependenceInfo: [],
  };
  const read = (f) => readFileSync(join(ROOT, 'l10n', 'mod', f));
  return [
    { name: 'boot.json', data: Buffer.from(JSON.stringify(boot, null, 2)) },
    { name: 'ko/sugarcube-ko.js', data: read('sugarcube-ko.js') },
    { name: 'ko/inject.js', data: read('inject.js') },
    { name: 'ko/screen.js', data: read('screen.js') },
    { name: 'ko/passages.json', data: Buffer.from(JSON.stringify(passages)) },
    { name: 'ko/strings.json', data: Buffer.from(JSON.stringify(runtimeDict(strings, overrides))) },
    { name: 'ko/script.json', data: Buffer.from(JSON.stringify(script)) },
  ];
}

/** twee 파일들로 나누기 (파일당 약 2MB) */
export function toTweeFiles(entries, maxBytes = 2_000_000) {
  const files = [];
  let cur = '';
  for (const e of entries) {
    const head = `:: ${e.name}${e.tags ? ` [${e.tags}]` : ''}\n`;
    const block = head + e.text + '\n\n';
    if (cur && Buffer.byteLength(cur) + Buffer.byteLength(block) > maxBytes) {
      files.push(cur);
      cur = '';
    }
    cur += block;
  }
  if (cur) files.push(cur);
  return files;
}

function arg(name, d) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : d;
}

function main() {
  const gamePath = arg('game', join(ROOT, 'game', 'game.zip'));
  const pilot = arg('pilot', null);
  const out = arg('out', join(ROOT, 'dist', pilot ? `DoL-KO-pilot-${pilot}.mod.zip` : 'DoL-KO.mod.zip'));
  const game = loadGame(gamePath);
  const index = indexGame(game);
  const tm = pilot
    ? new Map(Object.entries(JSON.parse(readFileSync(join(ROOT, 'l10n', 'ko', 'pilot', `${pilot}.json`), 'utf8'))))
    : loadTm();
  const { entries, stats } = translatePassages(index, tm, loadRewrites(join(ROOT, 'l10n', 'ko', 'rewrites')));
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const sp = join(ROOT, 'l10n', 'ko', 'strings.json');
  const op = join(ROOT, 'l10n', 'ko', 'strings-overrides.json');
  const strings = existsSync(sp) ? JSON.parse(readFileSync(sp, 'utf8')) : {};
  const overrides = existsSync(op) ? JSON.parse(readFileSync(op, 'utf8')) : {}; // 사람이 고친 것이 우선
  const rd = runtimeDict(strings, overrides);
  mkdirSync(dirname(out), { recursive: true });
  const script = scriptEdits(game.userScript, readJsonOr(join(ROOT, 'l10n', 'ko', 'script.json'), {}));
  writeFileSync(out, makeZip(modFiles(entries, pkg.version, strings, overrides, script.edits)));
  console.log(`스크립트 조각 ${script.edits.length}개${script.missed ? `, 원본에서 못 찾아 뺀 것 ${script.missed}개` : ''}${script.broken ? `, 넣으면 JS가 깨져 뺀 것 ${script.broken}개` : ''}`);
  console.log(`화면 글자 사전 ${Object.keys(rd.exact).length}개 (낱말 ${rd.terms.length}개)`);
  const pct = ((100 * stats.unitsApplied) / Math.max(1, stats.unitsTotal)).toFixed(1);
  console.log(`만들었어요: ${out}`);
  console.log(`번역된 패시지 ${stats.passages}개, 문장 단위 ${stats.unitsApplied}/${stats.unitsTotal} (${pct}%)`);
  console.log(`한국어로 바꾼 대명사 위젯 ${stats.pronounWidgets}개, possessedWord 인자 ${stats.possessed}곳`);
  console.log(`문장 틀을 고친 패시지 ${stats.rewritten}개`);
  if (Object.keys(stats.rewriteMissed).length) console.log('찾지 못한 패치가 있어 건너뛴 패시지:', stats.rewriteMissed);
  if (Object.keys(stats.skipped).length) console.log('검사에서 빠진 번역:', stats.skipped);
  // 번역이 코드를 깨뜨린 패시지 (매크로 인자·식·링크): 깨뜨린 문장은 원문으로 두었다
  for (const b of stats.broken) {
    console.log(`⚠ 코드를 깨뜨린 번역: ${b.name} — 원문으로 둔 문장 ${b.dropped.length}개${b.left.length ? ', 그래도 깨져서 패시지 전체를 원문으로 둠' : ''}`);
    for (const d of b.dropped) console.log(`    ${d.slice(0, 100).replace(/\n/g, ' ')}`);
    for (const x of b.left) console.log(`    ${x.why}: ${x.code.slice(0, 100).replace(/\n/g, ' ')}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
