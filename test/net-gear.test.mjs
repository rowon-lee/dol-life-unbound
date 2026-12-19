import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

const at = (d, hh) => d * 24 + hh - 7;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, trauma: 0, traumamax: 5000 };

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  const { LU } = ctx;
  LU.body.RULE.fluPerHour = 0;
  LU.city.RULE.mugRate = 0;
  LU.rescue.RULE.off = true;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('net');
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, a + ' != ' + b);
function seq(LU, xs) {
  let i = 0;
  LU.net.rand = () => xs[Math.min(i++, xs.length - 1)];
}
const port = (LU) => LU.conditions.apply('cw_port', { severity: 1, src: 'test' });
const lines = (LU) => (LU.state.core().summary ? LU.state.core().summary.lines.map((l) => l.key) : []);

test('덱은 솜씨와 프로그램 자리를 주고, 프로그램은 맡은 방벽 한 겹에만 더해진다', () => {
  const ctx = calm();
  const { LU } = ctx;
  step(ctx, at(0, 8));
  const V = step(ctx, at(2, 22), { money: 1000000 });
  port(LU);
  const base = LU.net.skill();
  assert.equal(LU.net.gearBlocked('prog', 'breach', V), 'net.why.noDeck');
  assert.equal(LU.net.gearBlocked('deck', 'mil', V), 'net.why.rep', '군용 덱은 거리 평판 40부터');
  assert.equal(LU.net.buyGear('deck', 'cheap', V), 60000);
  assert.equal(V.money, 940000);
  near(LU.net.skill(), base + 10);
  assert.equal(LU.net.slotsFree(), 1);
  assert.equal(LU.net.buyGear('prog', 'breach', V), 25000);
  assert.equal(LU.net.gearBlocked('prog', 'cloak', V), 'net.why.slots');
  const k = LU.net.skill();
  const lo = (x) => 1 / (1 + Math.exp(-(x - LU.net.ice('city')) / LU.net.RULE.k));
  near(LU.net.layerOdds('city', 'wall'), lo(k + 18));
  near(LU.net.layerOdds('city', 'trace'), lo(k));
  const layers = LU.net.TARGETS.city.layers;
  near(LU.net.odds('city'), layers.reduce((a, L) => a * lo(k + (L === 'wall' ? 18 : 0)), 1));
  // 보통 덱으로 바꾸면 자리 둘, 프로그램은 남음
  LU.net.buyGear('deck', 'std', V);
  assert.equal(LU.net.slotsFree(), 1);
  assert.ok(LU.net.prog('breach'));
  assert.ok(LU.net.dropProg('breach'));
  assert.equal(LU.net.slotsFree(), 2);
  // 현금이 모자라면 못 삼
  V.money = 100;
  assert.equal(LU.net.gearBlocked('prog', 'worm', V), 'undying.cashOnly');
});

test('추적 가리개는 막힌 추적 방벽 추적을 절반으로, 방벽 방패는 검은 방벽에 막혀도 뇌를 안 태울 수 있다', () => {
  const ctx = calm();
  const { LU } = ctx;
  step(ctx, at(0, 8));
  const V = step(ctx, at(2, 22), { money: 1000000 });
  port(LU);
  LU.net.buyGear('deck', 'std', V);
  LU.net.buyGear('prog', 'cloak', V);
  LU.net.buyGear('prog', 'shield', V);
  // orca: 벽 → 추적 → 검은 방벽
  seq(LU, [0, 0.999]);
  LU.net.run('orca', 'home', V);
  assert.equal(S(ctx).trace, LU.net.RULE.fail.trace * 0.5);
  S(ctx).trace = 0;
  S(ctx).last = {};
  seq(LU, [0, 0, 0.999, 0]); // 검은 방벽에서 막히고 방패 굴림 통과
  const r = LU.net.run('orca', 'home', V);
  assert.ok(r.lines.some((l) => l.key === 'net.line.shield'));
  assert.ok(!LU.conditions.has('neuralBurn'));
  assert.equal(S(ctx).burned, 0);
});

test('자료 복사기는 자료 값을 1.4배로, 신경 교란은 싸움 힘 질의에만 +15', () => {
  const ctx = calm();
  const { LU } = ctx;
  step(ctx, at(0, 8));
  const V = step(ctx, at(2, 22), { money: 1000000 });
  port(LU);
  LU.net.buyGear('deck', 'std', V);
  LU.net.buyGear('prog', 'worm', V);
  LU.net.buyGear('prog', 'jolt', V);
  seq(LU, [0]);
  LU.net.run('orca', 'home', V);
  near(S(ctx).data[0].v, Math.round(LU.pay.price(LU.net.TARGETS.orca.data) * 1.4));
  const q = { power: 100, fight: true };
  LU.events.emit('body:power', q);
  const plain = { power: 100 };
  LU.events.emit('body:power', plain);
  assert.equal(q.power - plain.power, 15);
});

test('프로그램은 60일이 지나면 방벽이 고쳐져 지워진다', () => {
  const ctx = calm();
  const { LU } = ctx;
  step(ctx, at(0, 8));
  const V = step(ctx, at(2, 22), { money: 1000000 });
  LU.net.buyGear('deck', 'cheap', V);
  LU.net.buyGear('prog', 'breach', V);
  step(ctx, at(40, 8));
  assert.ok(LU.net.prog('breach'));
  step(ctx, at(63, 8));
  assert.ok(!LU.net.prog('breach'));
  assert.ok(lines(LU).includes('net.report.patched'));
  assert.equal(S(ctx).deck, 'cheap', '덱은 남음');
});

test('접속할수록 넷 감시국 눈이 쌓이고, 40 위면 netWatched, 70 위면 집을 덮쳐 장비를 압수하고 기소한다', () => {
  const ctx = calm();
  const { LU } = ctx;
  step(ctx, at(0, 8));
  const V = step(ctx, at(2, 22), { money: 1000000 });
  port(LU);
  LU.net.buyGear('deck', 'std', V);
  seq(LU, [0]);
  LU.net.run('volta', 'home', V);
  near(S(ctx).watch, 3 + 1.5 * LU.net.TARGETS.volta.sec);
  S(ctx).watch = 45;
  LU.events.emit('passage:end', {});
  assert.ok(LU.conditions.has('netWatched'));
  S(ctx).watch = 100;
  S(ctx).data.push({ t: 'orca', v: 1000, day: LU.state.core().day });
  const law = LU.state.sys('law');
  const cases = law.cases.length;
  let raided = null;
  LU.events.on('net:raided', (e) => (raided = e));
  seq(LU, [0]);
  step(ctx, at(3, 8));
  assert.ok(raided && raided.lost);
  assert.equal(S(ctx).deck, null);
  assert.equal(S(ctx).data.length, 0);
  assert.equal(law.cases.length, cases + 1);
  assert.equal(law.cases[law.cases.length - 1].why, 'net_watch');
  assert.ok(lines(LU).includes('net.report.raided'));
  assert.ok(S(ctx).watch < 70);
});

test('이름을 바꾸면 감시국 눈이 절반, 들키면 +20', () => {
  const ctx = calm();
  const { LU } = ctx;
  step(ctx, at(0, 8));
  const V = step(ctx, at(2, 22), { money: 1000000 });
  port(LU);
  S(ctx).watch = 30;
  LU.events.emit('identity:changed', { kind: 'wash', gen: 1, q: 1 });
  assert.equal(S(ctx).watch, 15);
  LU.net.traced('city', []);
  assert.equal(S(ctx).watch, 35);
  void V;
});
