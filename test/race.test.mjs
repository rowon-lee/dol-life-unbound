import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

// 불법 거리 경주. 시작일은 토요일 07:00
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, traumamax: 5000, drunk: 0 };
const NOW = (d, hour) => ({ day: d, dayIndex: d, hour, minuteOfDay: hour * 60 });

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  ctx.LU.city.RULE.mugRate = 0;
  ctx.LU.rescue.RULE.off = true;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('race');
const day = (LU) => LU.state.core().day;
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
/** 내 차를 스타피시 거리에 세워 둔다 */
function give(ctx, k, o) {
  const s = ctx.LU.state.sys('vehicle');
  s.v = Object.assign({ id: 99, k, d: 80, value: 200000, lemon: false, stolen: false, rep: null, doc: true, ins: null, taxDue: day(ctx.LU) + 300, taxOwed: 0, taxSince: null, inspectDue: day(ctx.LU) + 200, at: 'Starfish Street', since: day(ctx.LU), imp: null, clamp: false, hot: null, evidence: false, bill: 0, oldName: false }, o || {});
  ctx.LU.vehicle.sync();
  return s.v;
}
/** 정해 둔 순서대로 굴린다(다 쓰면 0.99) */
function seq(LU, xs) {
  const q = xs.slice();
  LU.race.rand = () => (q.length ? q.shift() : 0.99);
}
const rows = (LU, p, V, now) => LU.actions.available(p, V, now, '<a data-passage="Cliff Street">x</a><a data-passage="Mer Street">y</a>').filter((a) => /^race[A-Z]/.test(a.id || ''));

test('내 차가 스타피시 거리에 있을 때 밤에만 뛰고, 이기면 판돈 두 배에서 주최 몫을 뗀다. 하룻밤 한 판', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(1, 22), { money: 100000 });
  assert.equal(LU.race.blocked('local', V, NOW(1, 22)), 'race.why.noCar');
  give(ctx, 'sedan');
  assert.equal(LU.race.blocked('local', V, NOW(1, 15)), 'race.why.hours');
  assert.equal(LU.race.blocked('city', V, NOW(1, 22)), 'race.why.rep');
  assert.equal(LU.race.blocked('local', V, NOW(1, 22)), null);

  LU.actions.run('raceOpen', null, V, NOW(1, 22));
  const r = rows(LU, 'Starfish Street', V, NOW(1, 22));
  assert.ok(r.some((a) => a.id === 'raceGo' && a.arg === 'local' && !a.disabled));
  assert.ok(!r.some((a) => a.arg === 'city'), '이름이 한참 모자라면 도시 판은 안 보임');
  S(ctx).rep = 12;
  assert.ok(rows(LU, 'Starfish Street', V, NOW(1, 22)).some((a) => a.id === 'raceGo' && a.arg === 'city' && a.disabled === 'race.why.rep'));
  S(ctx).rep = 0;

  // 단속 안 걸림 · 상대 가장 약함 · 사고 없음 · 이김
  seq(LU, [0.99, 0, 0.99, 0]);
  const out = LU.race.run('local', V, NOW(1, 22));
  assert.ok(out.won && !out.crash && !out.raided);
  const stake = LU.pay.price(5000);
  assert.equal(out.pay, Math.round((stake * 2 * 0.9) / 100) * 100);
  assert.equal(V.money, 100000 - stake + out.pay);
  assert.equal(S(ctx).rep, 3);
  assert.equal(S(ctx).wins, 1);
  assert.equal(LU.race.blocked('local', V, NOW(2, 2)), 'race.why.tonight', '자정을 넘겨도 그날 밤');
  assert.equal(LU.race.blocked('local', V, NOW(2, 22)), null, '다음 날 밤은 다시');
});

test('이길 확률은 차 속도·튜닝·질소·취기를 따른다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(1, 22), { money: 1000000 });
  give(ctx, 'scooter');
  const slow = LU.race.expect('local', V);
  give(ctx, 'sports');
  const fast = LU.race.expect('local', V);
  assert.ok(fast > slow + 0.3, `빠른 차 ${fast} > 스쿠터 ${slow}`);
  assert.ok(LU.race.expect('local', V, true) > fast, '질소');
  V.drunk = 200;
  assert.ok(LU.race.expect('local', V) < fast, '취하면 느림');
  assert.ok(LU.race.crashOdds('local', V, LU.race.ride(), false) > LU.race.crashOdds('local', Object.assign({}, V, { drunk: 0 }), LU.race.ride(), false), '취하면 더 잘 박음');
  V.drunk = 0;

  // 야시장에서 엔진 손보기·질소
  assert.equal(LU.race.tuneBlocked(V, NOW(1, 15)), 'race.why.market');
  const t = LU.race.tune(V, NOW(1, 22));
  assert.equal(t.lvl, 1);
  assert.equal(t.price, LU.pay.price(120000));
  assert.equal(LU.race.tuneOf(LU.race.ride()), 1);
  assert.ok(LU.race.expect('local', V) > fast, '튜닝');
  LU.race.tune(V, NOW(1, 22));
  LU.race.tune(V, NOW(1, 22));
  assert.equal(LU.race.tuneBlocked(V, NOW(1, 22)), 'race.why.tuneMax');
  const n = LU.race.buyNitro(V, NOW(1, 22));
  assert.equal(n.n, 1);

  seq(LU, [0.99, 0, 0.99, 0]);
  LU.race.run('local', V, NOW(1, 23), true);
  assert.equal(S(ctx).nitro, 0, '질소 한 통을 씀');

  // 다른 차를 사면 튜닝은 그 차에 남는다
  give(ctx, 'sedan', { id: 100 });
  assert.equal(LU.race.tuneOf(LU.race.ride()), 0);
});

test('단속에 걸리면 차가 견인되고 판돈은 사라지며 법이 처리한다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(1, 22), { money: 100000 });
  give(ctx, 'sedan');
  const before = V.money;
  let done = null;
  LU.events.on('race:done', (e) => (done = e));
  seq(LU, [0]);
  const out = LU.race.run('local', V, NOW(1, 22));
  assert.ok(out.raided);
  assert.equal(LU.state.sys('vehicle').v.at, 'impound');
  assert.equal(V.money, before - LU.pay.price(5000));
  assert.ok(done && done.raided);
  assert.equal(LU.race.ride(), null, '차가 거리에 없다');
});

test('사고가 나면 차가 찌그러지고 다치며, 구경꾼을 치면 죄책감·신문·기소', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(1, 22), { money: 100000 });
  give(ctx, 'sedan');
  const law = LU.state.sys('law');
  const cases = law.cases.length;
  const d0 = LU.state.sys('vehicle').v.d;
  let hurt = null;
  LU.events.on('body:hurt', (e) => (hurt = e));
  // 단속 없음 · 상대 · 사고 · 구경꾼 · 기소
  seq(LU, [0.99, 0.5, 0, 0, 0]);
  const out = LU.race.run('local', V, NOW(1, 22));
  assert.ok(out.crash && out.spectator && !out.won);
  assert.ok(LU.state.sys('vehicle').v.d < d0, '찌그러짐');
  assert.equal(hurt && hurt.src, 'race');
  assert.ok(LU.conditions.has('raceGuilt'));
  assert.ok(V.trauma >= 150);
  assert.equal(law.cases.length, cases + 1);
  assert.equal(law.cases[law.cases.length - 1].why, 'race_death');
});

test('차를 걸고 지면 차를 넘기고, 할부는 그대로 남는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(1, 22), { money: 100000 });
  give(ctx, 'sports', { loan: { left: 5, each: 30000 } });
  S(ctx).rep = 45;
  assert.equal(LU.race.blocked('pink', V, NOW(1, 22)), null);
  let lost = false;
  LU.events.on('race:lostCar', () => (lost = true));
  // 단속 없음 · 상대 가장 셈 · 사고 없음 · 짐
  seq(LU, [0.99, 0.99, 0.99, 0.99]);
  const out = LU.race.run('pink', V, NOW(1, 22));
  assert.ok(!out.won && out.lost && lost);
  assert.equal(LU.state.sys('vehicle').v, null);
  assert.equal(V.money, 100000, '차 걸기는 판돈이 없다');

  // 훔친 차는 걸 수 없다
  give(ctx, 'sedan', { stolen: true });
  S(ctx).night = null;
  assert.equal(LU.race.blocked('pink', V, NOW(2, 22)), 'race.why.stolen');
});

test('경주판 이름은 쌓이면 상태가 되고, 천천히 잊히며, 이름을 바꾸면 사라진다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = step(ctx, at(1, 22), { money: 100000 });
  S(ctx).rep = 40;
  LU.race.sync();
  assert.ok(LU.conditions.has('raceKnown'));
  assert.ok(LU.mod.value('law.heat', 1) > 1);
  V = step(ctx, at(120, 12));
  assert.ok(S(ctx).rep < 25 && S(ctx).rep > 5, `잊힘 ${S(ctx).rep}`);
  assert.ok(!LU.conditions.has('raceKnown'));
  S(ctx).rep = 50;
  LU.events.emit('identity:changed', { kind: 'wash' });
  assert.equal(S(ctx).rep, 0);
});
