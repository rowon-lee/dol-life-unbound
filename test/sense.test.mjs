import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

const at = (d, hh) => d * 24 + hh - 7;
const fresh = { tiredness: 1000, stress: 5000, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, trauma: 0, traumamax: 5000 };

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  const { LU } = ctx;
  LU.body.RULE.fluPerHour = 0;
  LU.city.RULE.mugRate = 0;
  LU.rescue.RULE.off = true;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('sense');
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
function begin(ctx, extra) {
  step(ctx, at(0, 8), extra);
  return step(ctx, at(2, 12), extra);
}
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, a + ' != ' + b);
const lines = (LU) => (LU.state.core().summary ? LU.state.core().summary.lines.map((l) => l.key) : []);
function seq(LU, xs) {
  let i = 0;
  LU.sense.rand = () => xs[Math.min(i++, xs.length - 1)];
}

test('헤드셋이나 신경 포트가 있어야 튼다. 합법 칩은 결제 창구로, 검은 칩은 현금으로, 종류마다 하나', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 1000000 });
  assert.equal(LU.sense.buy('travel', V), LU.sense.priceOf('travel'));
  assert.equal(LU.sense.buyBlocked('travel', V), 'sense.why.owned');
  assert.equal(LU.sense.play('travel', V), null); // 장비 없음
  assert.ok(LU.sense.buyHeadset(V) > 0);
  const before = V.money;
  assert.equal(LU.sense.buy('death', V), LU.sense.priceOf('death'));
  assert.equal(V.money, before - LU.sense.priceOf('death'));
  V.money = 0;
  assert.equal(LU.sense.buyBlocked('crime', V), 'sense.why.cash');
  assert.ok(LU.sense.canPlay());
});

test('틀면 스트레스가 내려가고, 같은 칩은 다시 틀수록 효과가 0.6배씩 줄다가 날이 지나면 돌아온다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 1000000 });
  S(ctx).headset = true;
  S(ctx).chips.travel = 1;
  seq(LU, [0.99]);
  V.stress = 5000;
  const r = LU.sense.play('travel', V);
  near(r.fresh, 1);
  assert.equal(V.stress, 5000 - 400);
  near(LU.sense.freshness('travel'), 0.6);
  LU.sense.play('travel', V);
  near(LU.sense.freshness('travel'), 0.36);
  for (let i = 0; i < 5; i++) LU.sense.play('travel', V);
  near(LU.sense.freshness('travel'), LU.sense.RULE.replayMin);
  // 60일 쉬면 질린 정도가 빠진다
  step(ctx, at(62, 12), { money: 1000000 });
  assert.ok(LU.sense.freshness('travel') > 0.5, String(LU.sense.freshness('travel')));
});

test('의존은 틀수록 쌓이고(외로우면 두 배), 30 위면 의존, 2~10일 안 틀면 금단', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 1000000 });
  S(ctx).headset = true;
  S(ctx).chips.date = 1;
  seq(LU, [0.99]);
  LU.conditions.apply('lonely', { severity: 1, src: 'test' });
  LU.sense.play('date', V);
  assert.equal(S(ctx).dep, 8); // 4 × 2
  assert.ok(LU.conditions.has('senseCompany'));
  S(ctx).dep = 40;
  S(ctx).peak = 40;
  LU.sense.sync();
  assert.ok(LU.conditions.has('senseDep'));
  assert.ok(!LU.conditions.has('senseWithdrawal'));
  step(ctx, at(5, 12), { money: 1000000 });
  assert.ok(LU.conditions.has('senseWithdrawal'));
  assert.ok(lines(LU).includes('sense.report.withdrawal'));
  // 오래 안 틀면 빠지되 가장 높았던 값의 30%는 남는다
  step(ctx, at(600, 12), { money: 1000000 });
  assert.ok(!LU.conditions.has('senseWithdrawal'));
  assert.ok(S(ctx).dep >= 40 * 0.3 && S(ctx).dep < 20, String(S(ctx).dep));
});

test('검은 칩은 트라우마를 쌓고, 신경 포트로 틀면 효과와 신경이 탈 확률이 오른다. 타면 머리 부상 + 되먹임 화상', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 1000000 });
  LU.conditions.apply('cw_port', { severity: 1, src: 'test' });
  S(ctx).chips.death = 1;
  near(LU.sense.burnOdds('death'), 0.08 * 1.5);
  const hurt = [];
  LU.events.on('body:hurt', (e) => hurt.push(e));
  seq(LU, [0.01]);
  V.stress = 5000;
  V.trauma = 0;
  const r = LU.sense.play('death', V);
  assert.ok(r.burned);
  near(r.fresh, 1.3);
  assert.equal(V.stress, 5000 - Math.round(900 * 1.3));
  assert.equal(V.trauma, 200);
  assert.ok(LU.conditions.has('feedbackBurn'));
  assert.equal(hurt.length, 1);
  assert.equal(hurt[0].src, 'sense');
  assert.equal(hurt[0].kinds.concussion, 1);
  // 합법 칩은 안 탄다
  assert.equal(LU.sense.burnOdds('calm'), 0);
});

test('녹화를 켜 둔 채 큰일을 겪으면 녹화가 쌓이고, 값은 날이 갈수록 떨어진다. 포트가 없으면 안 쌓인다', () => {
  const ctx = calm();
  const { LU } = ctx;
  begin(ctx, { money: 0 });
  S(ctx).rec = true;
  LU.events.emit('heist:done', { k: 'pawn', mine: 1000, blood: false });
  assert.equal(S(ctx).recs.length, 0); // 포트 없음
  LU.conditions.apply('cw_port', { severity: 1, src: 'test' });
  LU.events.emit('heist:done', { k: 'pawn', mine: 1000, blood: false });
  LU.events.emit('body:fought', { win: false });
  LU.events.emit('body:fought', { win: true });
  LU.events.emit('net:done', { ok: false });
  assert.equal(S(ctx).recs.length, 2);
  assert.ok(S(ctx).recs[0].hot);
  assert.ok(!S(ctx).recs[1].hot);
  const v0 = LU.sense.recTotal();
  S(ctx).rec = false;
  LU.events.emit('body:fought', { win: true });
  assert.equal(S(ctx).recs.length, 2);
  step(ctx, at(32, 12), { money: 0 });
  assert.ok(LU.sense.recTotal() < v0 * 0.5);
  LU.events.emit('identity:changed', { kind: 'wash' });
  assert.equal(S(ctx).recs.length, 0);
});

test('녹화를 팔면 현금, 범죄 녹화가 경찰에 넘어가면 기소·제보', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 0 });
  LU.conditions.apply('cw_port', { severity: 1, src: 'test' });
  S(ctx).rec = true;
  LU.events.emit('heist:done', {});
  LU.events.emit('rescue:saved', {});
  const ev = [];
  LU.events.on('sense:charge', (e) => ev.push(['charge', e.why]));
  LU.events.on('social:tipoff', (e) => ev.push(['tip', e.heat]));
  const cases = LU.state.sys('law').cases.length;
  seq(LU, [0.01]);
  const total = LU.sense.recTotal();
  const r = LU.sense.sellRecs(V);
  assert.equal(r.amount, total);
  assert.equal(V.money, total);
  assert.ok(r.leaked);
  assert.equal(ev[0][1], 'sense_evidence');
  assert.equal(ev[1][1], 20);
  assert.equal(LU.state.sys('law').cases.length, cases + 1);
  assert.equal(S(ctx).recs.length, 0);
  // 합법 녹화만이면 안 샌다
  LU.events.emit('rescue:saved', {});
  seq(LU, [0.01]);
  assert.ok(!LU.sense.sellRecs(V).leaked);
});

test('의존 60 위에서 금단이면 밤새 칩을 돌리고, 연구소에 끌려가면 칩·헤드셋을 잃는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  begin(ctx, { money: 0 });
  S(ctx).headset = true;
  S(ctx).chips.action = 1;
  S(ctx).dep = 90;
  S(ctx).peak = 90;
  S(ctx).last = LU.clock.now();
  seq(LU, [0.01]);
  const binges = [];
  LU.events.on('sense:binge', (e) => binges.push(e.chip));
  step(ctx, at(5, 12), { money: 0 });
  assert.deepEqual([...binges], ['action']);
  assert.ok(lines(LU).includes('sense.report.binge'));
  LU.events.emit('lab:taken', {});
  assert.equal(S(ctx).headset, false);
  assert.equal(LU.sense.chipCount(), 0);
});
