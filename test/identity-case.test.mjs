import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod as load, dol, quietCity, quietMask } from './harness.mjs';

const loadMod = () => quietMask(quietCity(load()));
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const RICH = 100000000;
const YEAR = 365.2425;
const fresh = { tiredness: 0, stress: 0, stressmax: 10000, hunger: 0, thirst: 0, hygiene: 0, pain: 0 };
const CRIMES = ['assault', 'coercion', 'destruction', 'exposure', 'obstruction', 'prostitution', 'resisting', 'thievery', 'petty', 'trespassing'];
const crimeVars = () => Object.fromEntries(CRIMES.map((k) => [k, { current: 0, history: 0, daily: 0, count: 0, countHistory: 0 }]));
const LOOK = { haircolour: 'red', hairlength: 400, hairtype: 'default', fringetype: 'default' };
const FACE = { colour: 'red', length: 2, style: 'default', fringe: 'default' };

function game(ctx, hours, extra, passage) {
  const V = ctx.State.variables;
  ctx.State.passage = passage || 'Bedroom';
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  ctx.LU.events.emit('passage:end', V);
  return V;
}
function withRng(LU, v, fn) {
  const r = LU.rng.random;
  LU.rng.random = typeof v === 'function' ? v : () => v;
  try {
    return fn();
  } finally {
    LU.rng.random = r;
  }
}
const I = (ctx) => ctx.LU.state.sys('identity');
const C = (ctx) => ctx.LU.state.sys('identity').case;
const said = (LU, key) => LU.state.core().history.some((h) => h.lines.some((l) => l.key === key));
const news = (LU, key) => LU.state.sys('city').news.queue.some((x) => x.key === key) || LU.state.sys('city').news.papers.some((p) => p.items.some((x) => x.key === key));

/** 졸업한 죽지 않는 어른, 2일째 밤 22시. 형사 교대·시신 판명은 시험마다 켠다 */
function adult() {
  const ctx = loadMod();
  const { LU } = ctx;
  LU.npc.LIFE.callAt = 1000;
  for (const k of Object.keys(LU.npc.LIFE)) if (typeof LU.npc.LIFE[k] === 'number' && k !== 'callAt') LU.npc.LIFE[k] = 0;
  LU.undying.RULE.wearPerYear = 0;
  LU.identity.RULE.rumor.forcedRate = 0;
  LU.identity.RULE.heat.stopRate = 0;
  Object.assign(LU.identity.CASE.det, { die: 0, quit: 0, letter: 0 });
  LU.identity.CASE.dna = 0;
  game(ctx, at(1, 22), Object.assign({ money: RICH, crime: crimeVars(), renttime: 7 }, LOOK));
  LU.state.sys('education').school.status = 'graduated';
  LU.conditions.apply('graduate', { severity: 1 });
  LU.undying.gain();
  const V = game(ctx, at(2, 22));
  return { ctx, LU, V };
}

/** 미제 파일 하나를 day(시험 날)에 붙인다 */
function file(ctx, day, look) {
  const d = ctx.LU.state.core().day - (ctx.dayNow - day);
  I(ctx).files.push({ day: d, gen: 0, look: Object.assign({}, look || FACE), voice: false, doubted: false });
}
function step(ctx, day, extra, passage) {
  ctx.dayNow = day;
  return game(ctx, at(day, 22), extra, passage);
}

/** 브로커에게서 서류를 맞추고 받아서 옛 이름을 버린다 */
function newName(ctx, day, tier, extra) {
  const { LU } = ctx;
  extra = extra || {};
  let V = game(ctx, at(day, 22), {}, 'LU Broker');
  withRng(LU, 0.5, () => LU.actions.run('identityOrder', tier || 'clean', V));
  if (extra.death) LU.actions.run('identityDeath', null, V);
  const ready = day + (I(ctx).order.ready - LU.state.core().day);
  for (let d = day + 1; d <= ready; d++) V = game(ctx, at(d, 22), {}, 'Bedroom');
  V = game(ctx, at(ready, 23), {}, 'LU Broker');
  LU.actions.run('identityPickup', null, V);
  withRng(LU, 0.9, () => LU.actions.run('identitySwitch', null, V));
  ctx.dayNow = ready;
  return ready;
}

test('사망 위조로 파일이 생기면 형사 한 사람이 맡는다. 나이와 정년이 있고 생활 창에 사진판이 보인다', () => {
  const { ctx, LU } = adult();
  const V = ctx.State.variables;
  assert.equal(LU.panel.html(V).indexOf(LU.t('identity.case.title')), -1);
  const day = newName(ctx, 2, 'clean', { death: true });
  step(ctx, day + 1);
  const c = C(ctx);
  assert.ok(c.det, '형사');
  assert.equal(c.det.n, 1);
  assert.ok(c.det.age0 >= 28 && c.det.age0 <= 40);
  assert.equal(JSON.stringify(I(ctx).detective), JSON.stringify({ f: c.det.f, l: c.det.l }));
  assert.ok(said(LU, 'identity.case.report.assigned'));
  assert.equal(c.stage, 1);
  const h = LU.panel.html(V);
  assert.ok(h.indexOf(LU.t('identity.case.title')) > 0);
  assert.ok(h.indexOf(LU.t('identity.case.stage.1')) > 0);
});

test('병원 사망 기록: 응급실에서 깨어나면 지금 얼굴이 사진판에 붙고 의심이 오른다', () => {
  const { ctx, LU } = adult();
  step(ctx, 3);
  assert.equal(LU.identity.board().deaths, 0);
  LU.events.emit('med:hospitalized', {});
  const B = LU.identity.board();
  assert.equal(B.hospital, 1);
  assert.equal(B.deaths, 1);
  assert.ok(LU.identity.caseHeat(ctx.State.variables) > 0);
  step(ctx, 4);
  assert.ok(C(ctx).det);
  assert.ok(said(LU, 'identity.case.report.hospital'));
});

test('같은 얼굴 사진 대조: 파일 두 장이 묶이면 2단계, 묶인 사진이 10년 넘게 벌어지면 늙지 않는다는 가설(3단계)', () => {
  const { ctx, LU } = adult();
  ctx.dayNow = 2;
  file(ctx, 2);
  file(ctx, 2, { colour: 'black', length: 0, style: 'ruffled', fringe: 'x' }); // 다른 얼굴
  step(ctx, 3);
  assert.equal(C(ctx).stage, 1);
  file(ctx, 3);
  step(ctx, 4);
  assert.equal(C(ctx).stage, 2);
  assert.ok(said(LU, 'identity.case.report.stage.2'));
  assert.ok(!LU.conditions.has('theorized'));
  // 11년 뒤 병원에서 같은 얼굴로 깨어난다
  const later = 4 + Math.ceil(11 * YEAR);
  step(ctx, later);
  LU.events.emit('med:hospitalized', {});
  step(ctx, later + 1);
  assert.equal(C(ctx).stage, 3);
  assert.ok(LU.conditions.has('theorized'));
  assert.ok(said(LU, 'identity.case.report.stage.3'));
  assert.ok(news(LU, 'news.identity.case.stage.3'));
  assert.ok(LU.identity.board().years >= 10);
  assert.equal(LU.identity.stopMul(), LU.identity.CASE.stopMul);
});

test('머리를 바꾼 뒤 찍힌 사진은 옛 사진과 묶이지 않는다', () => {
  const { ctx, LU } = adult();
  ctx.dayNow = 2;
  file(ctx, 2);
  const later = 2 + Math.ceil(12 * YEAR);
  step(ctx, later, { haircolour: 'black', hairlength: 0, hairtype: 'ruffled', fringetype: 'thin' });
  LU.events.emit('med:hospitalized', {});
  step(ctx, later + 1);
  assert.equal(LU.identity.board().pairs, 0);
  assert.ok(C(ctx).stage < 3);
});

test('형사는 늙는다: 정년에 물러나 후임이 사진판을 받고, 같은 얼굴을 쫓던 퇴직 형사는 죽을 때 수첩을 남긴다', () => {
  const { ctx, LU } = adult();
  ctx.dayNow = 2;
  file(ctx, 2);
  file(ctx, 2);
  step(ctx, 3);
  const c = C(ctx);
  assert.equal(c.stage, 2);
  c.det.age0 = 58;
  I(ctx).heat = 50;
  step(ctx, 3 + Math.ceil(3 * YEAR));
  assert.equal(c.chain.length, 1);
  assert.equal(c.chain[0].why, 'retired');
  assert.equal(c.chain[0].age, 60);
  assert.equal(c.det.n, 2);
  assert.ok(c.retiree, '퇴직 형사');
  assert.equal(JSON.stringify(I(ctx).detective), JSON.stringify({ f: c.det.f, l: c.det.l }));
  assert.ok(said(LU, 'identity.case.report.handover.retired'));
  assert.ok(LU.identity.caseHeat(ctx.State.variables) >= LU.identity.CASE.det.retireeHeat);
  // 퇴직 형사가 죽는다
  c.retiree.dies = Math.ceil(c.retiree.age0 + 1);
  const before = I(ctx).heat;
  step(ctx, 3 + Math.ceil(5 * YEAR));
  assert.equal(c.retiree, null);
  assert.ok(said(LU, 'identity.case.report.retireeDied'));
  assert.ok(news(LU, 'news.identity.case.obituary'));
  assert.ok(I(ctx).heat > before - 1, 'heat ' + before + ' → ' + I(ctx).heat);
  const h = LU.panel.html(ctx.State.variables);
  assert.ok(h.indexOf(LU.t('identity.case.chain', { list: '' }).trim()) > 0);
});

test('백 년을 한 번에 건너뛰어도 형사가 대를 이어 바뀌고, 보고는 마지막 두 번만 한다', () => {
  const { ctx, LU } = adult();
  Object.assign(LU.identity.CASE.det, { die: 0.02, quit: 0.05 });
  ctx.dayNow = 2;
  file(ctx, 2);
  step(ctx, 3);
  step(ctx, 3 + Math.ceil(100 * YEAR));
  const c = C(ctx);
  assert.ok(c.det.n >= 4, 'n ' + c.det.n);
  assert.ok(c.chain.length >= 3);
  const lines = LU.state.core().history[0].lines.filter((l) => l.key.startsWith('identity.case.report.handover.'));
  assert.ok(lines.length <= 2 && lines.length >= 1);
  // 지금 형사는 정년 전이다
  assert.ok(c.det.age0 + (LU.state.core().day - c.det.start) / YEAR < LU.identity.CASE.det.retire);
});

test('위조 시신이 해가 지나 다른 사람으로 밝혀지면 파일이 다시 열리고, 위조 이름이면 옛 이름을 찾는 손이 붙는다', () => {
  const { ctx, LU } = adult();
  const day = newName(ctx, 2, 'clean', { death: true });
  step(ctx, day + 1);
  const s = I(ctx);
  assert.equal(s.trail, 0);
  const heat = s.heat;
  LU.identity.CASE.dna = 1000;
  step(ctx, day + 30);
  assert.equal(s.files[0].named, true);
  assert.equal(s.files[0].doubted, true);
  assert.ok(s.trail >= LU.identity.RULE.trail.doubted * 0.9);
  assert.ok(said(LU, 'identity.case.report.bodyNamed'));
  assert.ok(news(LU, 'news.identity.case.bodyNamed'));
  assert.ok(s.heat > heat);
  // 한 번 밝혀진 파일은 다시 굴리지 않는다
  const n = LU.state.core().history.filter((h) => h.lines.some((l) => l.key === 'identity.case.report.bodyNamed')).length;
  step(ctx, day + 60);
  assert.equal(LU.state.core().history.filter((h) => h.lines.some((l) => l.key === 'identity.case.report.bodyNamed')).length, n);
});

/** 가설까지 세워 둔다 */
function theory(ctx) {
  ctx.dayNow = 2;
  file(ctx, 2);
  const later = 2 + Math.ceil(11 * YEAR);
  step(ctx, later);
  file(ctx, later);
  step(ctx, later + 1);
  assert.equal(C(ctx).stage, 3);
  return later + 1;
}

test('체포: 가설이 선 뒤 위조 서류가 형사 검문에서 들키면 그 자리에서 잡힌다. 연구소가 안 데려가면 72시간 뒤 풀려난다', () => {
  const { ctx, LU } = adult();
  let day = theory(ctx);
  day = newName(ctx, day + 1, 'cheap');
  const s = I(ctx);
  const seen = [];
  LU.events.on('identity:arrested', (e) => seen.push(Object.assign({}, e)));
  s.heat = 95;
  LU.identity.RULE.heat.stopRate = 1;
  withRng(LU, 0.99, () => step(ctx, day + 1)); // 검문(1 − 0.99^… 확률 1) → 통과 못 함
  assert.equal(s.burned, true);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].by, 'detective');
  assert.equal(seen[0].why, 'detective');
  assert.equal(seen[0].undying, true);
  assert.equal(seen[0].files, 2);
  assert.ok(seen[0].years >= 10);
  assert.equal(seen[0].arrests, 1);
  assert.ok(said(LU, 'identity.case.report.arrested'));
  assert.ok(said(LU, 'identity.case.report.released'));
  assert.ok(news(LU, 'news.identity.case.released'));
  assert.ok(C(ctx).photos.some((p) => p.src === 'arrest'));
  // 쉬는 동안은 다시 안 잡는다
  withRng(LU, 0.99, () => step(ctx, day + 2));
  assert.equal(seen.length, 1);
});

test('연구소가 데려가면(held) 풀려났다는 문장 없이 체포 기사만 난다', () => {
  const { ctx, LU } = adult();
  let day = theory(ctx);
  day = newName(ctx, day + 1, 'cheap');
  LU.events.on('identity:arrested', (e) => {
    e.held = true;
  });
  I(ctx).heat = 95;
  LU.identity.RULE.heat.stopRate = 1;
  withRng(LU, 0.99, () => step(ctx, day + 1));
  assert.ok(said(LU, 'identity.case.report.arrested'));
  assert.ok(!said(LU, 'identity.case.report.released'));
  assert.ok(news(LU, 'news.identity.case.arrested'));
});

test('본명으로 버티는 죽지 않는 몸: 가설 뒤 의심이 검문 문턱을 넘으면 검문이 곧 체포다', () => {
  const { ctx, LU } = adult();
  const day = theory(ctx);
  const s = I(ctx);
  assert.equal(s.gen, 0);
  const seen = [];
  LU.events.on('identity:arrested', (e) => seen.push(e));
  s.heat = 95;
  LU.identity.RULE.heat.stopRate = 1;
  withRng(LU, 0.99, () => step(ctx, day + 1));
  assert.equal(seen.length, 1);
  assert.equal(C(ctx).arrests, 1);
  // 버티는 검문: 진짜 신분증이라 데려가지 못한다
  C(ctx).lastArrest = -1000;
  s.heat = 95;
  ctx.State.variables.haircolour = 'black';
  Object.assign(ctx.State.variables, { hairlength: 0, hairtype: 'ruffled', fringetype: 'thin' });
  withRng(LU, 0.01, () => step(ctx, day + 2, { haircolour: 'black', hairlength: 0, hairtype: 'ruffled', fringetype: 'thin' }));
  assert.ok(said(LU, 'identity.case.report.stoppedReal'));
  assert.equal(seen.length, 1);
});

test('가설 전이나 죽지 않는 몸이 아니면 체포하지 않는다', () => {
  const { ctx, LU } = adult();
  ctx.dayNow = 2;
  file(ctx, 2);
  file(ctx, 2);
  step(ctx, 3);
  assert.equal(C(ctx).stage, 2);
  assert.equal(LU.identity.arrest('detective'), null);
});

test('예전 세이브(스키마 17)에는 사건 기록이 처음 읽을 때 생긴다', () => {
  const { ctx, LU } = adult();
  const lu = ctx.State.variables.lu;
  lu.schema = 17;
  delete lu.sys.identity.case;
  ctx.dayNow = 2;
  file(ctx, 2);
  step(ctx, 3);
  assert.equal(lu.schema, LU.state.SCHEMA);
  assert.ok(lu.sys.identity.case.det);
});
