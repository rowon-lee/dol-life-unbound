import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol } from './harness.mjs';

const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;

function game(ctx, hours, extra, passage) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), extra || {});
  ctx.State.passage = passage || 'Bedroom';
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
function calm(ctx) {
  const { LU } = ctx;
  LU.systems.survival.onTick = () => {};
  LU.body.RULE.fluPerHour = 0;
  for (const k of Object.keys(LU.npc.LIFE)) if (typeof LU.npc.LIFE[k] === 'number') LU.npc.LIFE[k] = 0;
  LU.npc.LIFE.callAt = 1000;
  LU.power.RULE.off = true; // 권력 노선(단속·엄벌 등)의 보정치 없이 본다
  LU.city.RULE.eventsPerDay = 0;
  for (const p of Object.values(LU.city.PHASES)) p.next = {};
  return ctx;
}
const city = (ctx) => ctx.LU.state.sys('city');
const lines = (LU) => LU.state.core().summary.lines.map((l) => l.key);
const base = () => ({ money: 0, stress: 0, stressmax: 10000, outside: 0 });

test('구역: 원본 거리 패시지와 $bus로 찾고, 지금 구역 경찰이 순찰 보정치를 건다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  assert.equal(LU.city.districtOf('Wolf Street'), 'wolf');
  assert.equal(LU.city.districtOf('Industrial Alleyways'), 'industrial');
  assert.equal(LU.city.districtOf('Ocean Breeze'), null);
  game(ctx, 0, Object.assign(base(), { bus: 'barb' }), 'Police Station');
  assert.ok(Math.abs(LU.mod.value('law.heat', 1) - (1 + 0.6 * 0.8)) < 1e-9);
  game(ctx, 0.1, { bus: 'industrial' }, 'Industrial Alleyways');
  assert.ok(LU.mod.value('law.heat', 1) < 1.05);
  // 밤의 골목은 아주 위험, 낮의 다뉴브 거리는 안전
  assert.equal(LU.city.danger('industrial', 23), 4);
  assert.equal(LU.city.danger('danube', 12), 0);
});

test('거리 강도: 걷는 시간만큼 확률, 지갑을 털리고 다칠 수 있다. 피해는 경찰서에 신고할 수 있다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  let V = game(ctx, at(1, 22), Object.assign(base(), { money: 10000, outside: 1, bus: 'wolf' }), 'Wolf Street');
  V = withRng(LU, 0.001, () => game(ctx, at(1, 22, 10), {}, 'Wolf Street'));
  assert.ok(V.money < 4100, String(V.money)); // 60~100% 털림
  assert.ok(V.stress >= 500);
  assert.ok(LU.state.sys('body').injuries.length >= 1); // rng 0.001이면 다친다
  const v = LU.state.sys('law').victims[0];
  assert.equal(v.amount, 10000 - V.money);
  // 강도 뒤 세 시간은 또 안 당한다
  const m = V.money;
  withRng(LU, 0.001, () => game(ctx, at(1, 22, 20), {}, 'Wolf Street'));
  assert.equal(V.money, m);
  // 실내에서는 안 당한다
  V.outside = 0;
  withRng(LU, 0.001, () => game(ctx, at(2, 4), {}, 'Wolf Street'));
  assert.equal(V.money, m);
  // 경찰서에서 신고
  V = game(ctx, at(2, 10), { outside: 0, bus: 'barb' }, 'Police Station');
  const rep = LU.actions.available('Police Station', V).find((a) => a.id === 'lawReport');
  assert.ok(rep);
  assert.equal(LU.actions.run('lawReport', rep.arg, V).key, 'law.done.report');
  assert.ok(!LU.actions.available('Police Station', V).some((a) => a.id === 'lawReport'));
});

test('강도 확률은 범죄율·밤·경찰에 따른다: 낮의 클리프 거리는 드물다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  const R = LU.city.RULE;
  const rate = (d, h) => R.mugRate * LU.city.crimeOf(d) ** 2 * LU.city.nightMul(h) * (1 - 0.6 * LU.city.policeOf(d));
  assert.ok(rate('industrial', 23) > rate('cliff', 12) * 50);
  const walk10 = 1 - Math.exp(-rate('wolf', 23) * 10);
  assert.ok(walk10 > 0.01 && walk10 < 0.08, String(walk10));
});

test('경기: 위기면 채용이 어렵고 사람들이 일자리를 잃고 대출 금리가 오른다. 실업률은 목표로 움직인다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  game(ctx, 0, base());
  const apr0 = LU.economy.loanAPR(600);
  city(ctx).phase = 'crisis';
  LU.city.syncPhase();
  assert.ok(LU.mod.value('career.hire', 0) <= -0.25 + 1e-9);
  assert.ok(Math.abs(LU.mod.value('npc.jobLoss', 1) - 3.5) < 1e-9);
  assert.ok(LU.economy.loanAPR(600) > apr0);
  game(ctx, 24 * 120, {});
  assert.ok(city(ctx).unemp > 10, String(city(ctx).unemp));
  // 경기 상태는 하나만
  city(ctx).phase = 'boom';
  LU.city.syncPhase();
  assert.ok(!LU.conditions.has('econ_crisis'));
  assert.ok(LU.conditions.has('econ_boom'));
});

test('경기는 하루 확률로 바뀌고 신문에 실린다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  LU.city.PHASES.normal.next = { slump: 1 };
  game(ctx, 0, base());
  game(ctx, 24 + 1, {});
  assert.equal(city(ctx).phase, 'slump');
  assert.ok(lines(LU).includes('city.report.phase.slump'));
  assert.equal(city(ctx).news.papers[0].items[0].key, 'news.phase.slump');
});

test('범죄율은 목표로 움직이고, 한 번에 건너뛰어도 나눠 가도 비슷하다', () => {
  const run = (step) => {
    const ctx = calm(loadMod());
    const { LU } = ctx;
    city(ctx).phase = 'crisis';
    game(ctx, 0, base());
    for (const k of Object.keys(LU.city.DISTRICTS)) city(ctx).crime[k] = LU.city.DISTRICTS[k].crime;
    for (let d = step; d <= 60; d += step) game(ctx, 24 * d + 1, {});
    // 구역마다 목표(기본 × 위기 1.35)와의 차이 평균
    const ks = Object.keys(LU.city.DISTRICTS);
    return ks.reduce((a, k) => a + city(ctx).crime[k] - Math.min(0.98, LU.city.DISTRICTS[k].crime * 1.35), 0) / ks.length;
  };
  const once = run(60);
  const daily = run(1);
  // 60일이면 시간 상수 20일의 세 배: 처음 차이의 5%만 남는다
  assert.ok(Math.abs(once) < 0.04, String(once));
  assert.ok(Math.abs(daily) < 0.04, String(daily));
});

test('사건: 정리해고는 그 분야 직원을 자를 수 있고, 사건마다 숨은 상태와 신문 기사가 생긴다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  let V = game(ctx, at(2, 10), Object.assign(base(), { tiredness: 0 }));
  withRng(LU, 0.01, () => LU.actions.run('jobApply', 'retail', V));
  const J = LU.state.sys('career').job;
  Object.assign(J, { probation: -1, probationDone: true, warnings: -100 });
  // 판매 분야 정리해고
  withRng(LU, (() => {
    let i = 0;
    const seq = [0, 0.5]; // 기간, 분야 고르기(shop = 5개 중 셋째)
    return () => (i < seq.length ? seq[i++] : 0.01);
  })(), () => LU.city.startEvent('layoffs'));
  const ev = city(ctx).events[0];
  assert.equal(ev.sector, 'shop');
  assert.ok(LU.conditions.has('ev_layoffs'));
  assert.ok(Math.abs(LU.mod.value('npc.jobLoss', 1) - 3) < 1e-9);
  withRng(LU, 0.01, () => game(ctx, at(3, 8), {}));
  assert.equal(LU.state.sys('career').job, null);
  assert.ok(lines(LU).includes('job.laidOff'));
  const paper = city(ctx).news.papers[0];
  assert.ok(paper.items[0].key.startsWith('news.ev.layoffs.'));
  // 구역 사건은 그 구역 범죄율·경찰을 바꾼다
  const c0 = LU.city.crimeOf('wolf');
  withRng(LU, 0, () => LU.city.startEvent('crimeWave'));
  const w = city(ctx).events.find((e) => e.id === 'crimeWave');
  assert.ok(LU.city.crimeOf(w.d) >= (w.d === 'wolf' ? c0 : 0) + 0.2 - 1e-9 || LU.city.crimeOf(w.d) === 1);
  // 사건이 끝나면 사라진다
  game(ctx, at(3 + 30, 8), {});
  assert.ok(!city(ctx).events.some((e) => e.id === 'crimeWave'));
  assert.ok(!LU.conditions.has('ev_crimeWave'));
});

test('신문: 하루 정산 마지막에 세 꼭지. 무거운 기사부터, 모자라면 세상 사정으로 채운다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  game(ctx, 0, base());
  LU.events.emit('news:item', { key: 'news.obit', vars: { name: '누군가', age: 40 }, w: 3 });
  LU.events.emit('news:item', { key: 'news.ev.scandal.0', w: 5 });
  game(ctx, 24 + 1, {});
  const p = city(ctx).news.papers[0];
  assert.equal(p.items.length, 3);
  same(p.items.slice(0, 2).map((x) => x.key), ['news.ev.scandal.0', 'news.obit']);
  assert.ok(lines(LU).includes('news.paper'));
  assert.ok(p.items[2].key.startsWith('news.econ.unemp.')); // 첫 주간 경제 기사
  // 모든 기사 키에 번역이 있다
  for (let d = 2; d < 40; d++) game(ctx, 24 * d + 1, {});
  for (const paper of city(ctx).news.papers) for (const x of paper.items) assert.notEqual(LU.t(x.key, x.vars), x.key);
  assert.ok(city(ctx).news.papers.length <= 5);
  assert.ok(LU.panel.html(ctx.State.variables).indexOf(LU.t('news.title')) >= 0);
});

test('아는 사람이 죽으면 부고가 실린다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  game(ctx, 0, base());
  LU.state.sys('social').people = [];
  const p = LU.social.create({ bond: 40, age: [60, 60] });
  LU.npc.LIFE.move = 0;
  const death = LU.npc.deathPerYear;
  withRng(LU, 0.0000001, () => game(ctx, 24 + 1, {}));
  assert.equal(p.gone, 'dead');
  assert.ok(city(ctx).news.papers[0].items.some((x) => x.key === 'news.obit'));
  assert.ok(death);
});

test('모든 사건·경기·구역 키에 번역이 있다', () => {
  const { LU } = loadMod();
  for (const id of Object.keys(LU.city.EVENTS)) {
    for (let i = 0; i < LU.city.EVENTS[id].n; i++) assert.notEqual(LU.t('news.ev.' + id + '.' + i), 'news.ev.' + id + '.' + i);
    assert.notEqual(LU.t('city.ev.' + id), 'city.ev.' + id);
    assert.notEqual(LU.t('city.report.event.' + id), 'city.report.event.' + id);
  }
  for (const k of Object.keys(LU.city.PHASES)) for (const pre of ['news.phase.', 'city.phase.', 'city.report.phase.']) assert.notEqual(LU.t(pre + k), pre + k);
  for (const k of Object.keys(LU.city.DISTRICTS)) assert.notEqual(LU.t('city.d.' + k), 'city.d.' + k);
  for (const [g, n] of Object.entries(LU.news.NEWS.filler)) for (let i = 0; i < n; i++) assert.notEqual(LU.t('news.filler.' + g + '.' + i), 'news.filler.' + g + '.' + i);
});

test('생활 창 도시 칸과 거리 치안 줄(위험할 때만)', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  let V = game(ctx, at(1, 23), Object.assign(base(), { outside: 1, bus: 'industrial' }), 'Industrial Alleyways');
  const rows = LU.panel.rows(V);
  const r = rows.find((x) => x.id === 'city');
  assert.ok(r && r.level >= 4);
  V = game(ctx, at(2, 12), { outside: 1, bus: 'danube' }, 'Danube Street');
  assert.ok(!LU.panel.rows(V).some((x) => x.id === 'city'));
  const h = LU.panel.html(V);
  assert.ok(h.indexOf(LU.t('city.title')) >= 0);
  assert.ok(h.indexOf(LU.t('city.d.danube') + ' ' + LU.t('city.here')) >= 0);
});
