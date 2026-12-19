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
const S = (ctx) => ctx.LU.state.sys('drugs');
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
  LU.drugs.rand = () => xs[Math.min(i++, xs.length - 1)];
}
const power = (LU) => {
  const q = {};
  LU.events.emit('body:power', q);
  return q.base;
};

test('가게는 시각에만 열고 현금으로 산다. 사무실이 더 싸지만 불량이 더 많다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 100000 });
  assert.ok(LU.drugs.shopOpen('LU Den', 22));
  assert.ok(!LU.drugs.shopOpen('LU Den', 12));
  assert.ok(LU.drugs.shopOpen('LU Backroom', 2));
  assert.ok(!LU.drugs.shopOpen('LU Backroom', 20));
  assert.ok(LU.drugs.priceOf('boost', 'LU Den') < LU.drugs.priceOf('boost', 'LU Backroom'));
  seq(LU, [0.05]); // 사무실 불량 12%
  const p = LU.drugs.buy('boost', 'LU Den', V);
  assert.equal(V.money, 100000 - p);
  assert.equal(S(ctx).stash.boost, 1);
  assert.equal(S(ctx).bad.boost, 1);
  seq(LU, [0.05]); // 시술소 불량 5%: 0.05는 아님
  LU.drugs.buy('calm', 'LU Backroom', V);
  assert.equal(S(ctx).bad.calm, 0);
  V.money = 0;
  assert.equal(LU.drugs.buyBlocked('focus', 'LU Den', V), 'drugs.why.cash');
  assert.equal(LU.drugs.buy('focus', 'LU Den', V), 0);
});

test('근육 촉진 흡입기는 6시간 힘을 올리고, 끝나면 피로가 몰려온다. 의존이 높을수록 덜 듣는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 100000 });
  const base = power(LU);
  S(ctx).stash.boost = 3;
  seq(LU, [0.99]);
  V.tiredness = 1000;
  const r = LU.drugs.use('boost', V);
  assert.equal(r.od, false);
  assert.equal(r.bad, false);
  assert.equal(V.tiredness, 1000 - Math.round(400 * S(ctx).sev.boost));
  assert.ok(LU.conditions.has('drug_boost'));
  near(power(LU), base + 25 * S(ctx).sev.boost, 1e-6);
  assert.equal(S(ctx).dep.boost, 6);
  // 7시간 뒤: 효과는 끝나고 떨어지는 중
  step(ctx, at(2, 19));
  LU.drugs.sync();
  assert.ok(!LU.conditions.has('drug_boost'));
  assert.ok(LU.conditions.has('drugCrash_boost'));
  near(power(LU), base, 1e-6);
  // 내성: 의존 100이면 효과가 절반
  S(ctx).dep.boost = 100;
  near(LU.drugs.tolerance('boost'), 0.5);
});

test('같은 약을 겹치거나 섞으면 과다 복용, 불량이면 세 배. 쓰러지면 치명상 굴림으로 넘어간다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 100000 });
  const s = S(ctx);
  s.stash.boost = 5;
  s.stash.calm = 5;
  assert.equal(LU.drugs.odOdds('boost', false), 0);
  near(LU.drugs.odOdds('boost', true), 0.02 * 3);
  seq(LU, [0.99]);
  LU.drugs.use('boost', V);
  // 같은 약 20% × (1 + 의존/100)
  near(LU.drugs.odOdds('boost', false), 0.2 * (1 + s.dep.boost / 100));
  // 다른 약이 돌면 +6%
  near(LU.drugs.odOdds('calm', false), 0.06);
  const hurts = [];
  LU.events.on('body:hurt', (e) => hurts.push(e));
  seq(LU, [0.01]); // 불량이 없으니 굴림은 과다 복용 하나
  const r = LU.drugs.use('boost', V);
  assert.ok(r.od);
  assert.equal(s.ods, 1);
  assert.ok(LU.conditions.has('overdosed'));
  assert.equal(hurts.length, 1);
  assert.equal(hurts[0].src, 'overdose');
  near(hurts[0].lethal, 0.3);
  assert.ok(LU.rescue.RULE.crime.includes('overdose'));
});

test('의존 30 위에서 12시간 넘게 안 쓰면 금단, 7일 지나면 끝. 안 쓰면 의존이 빠지되 30%는 남는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 100000 });
  const s = S(ctx);
  s.stash.numb = 1;
  s.dep.numb = 40;
  s.peak.numb = 40;
  seq(LU, [0.99]);
  LU.drugs.use('numb', V);
  assert.ok(LU.conditions.has('drugDep'));
  assert.ok(!LU.conditions.has('drugWithdrawal'));
  // 하루 뒤: 효과·떨어짐도 끝나고 금단
  step(ctx, at(3, 14));
  LU.drugs.sync();
  assert.ok(LU.conditions.has('drugWithdrawal'));
  assert.ok(LU.drugs.withdrawing('numb', LU.clock.now()));
  // 금단 중에 쓰면 의존이 1.5배 오른다
  const before = s.dep.numb;
  s.stash.numb = 1;
  LU.drugs.use('numb', V);
  near(s.dep.numb, Math.round((before + 8 * 1.5) * 10) / 10);
  // 오래 안 쓰면 빠지고 가장 높았던 값의 30% 밑으로는 안 간다
  step(ctx, at(400, 12));
  LU.drugs.sync();
  assert.ok(!LU.conditions.has('drugWithdrawal'));
  assert.ok(s.dep.numb < before);
  assert.ok(s.dep.numb >= s.peak.numb * 0.3 - 0.1);
});

test('의존 60 위 금단이면 가방의 약을 참지 못하고 쓴다', () => {
  const ctx = calm();
  const { LU } = ctx;
  begin(ctx, { money: 100000 });
  const s = S(ctx);
  s.stash.focus = 2;
  s.dep.focus = 90;
  s.peak.focus = 90;
  s.last.focus = LU.clock.now() - 20 * 60;
  const seen = [];
  LU.events.on('drugs:binge', (e) => seen.push(e.drug));
  seq(LU, [0.01, 0.99, 0.99]);
  step(ctx, at(3, 12));
  assert.deepEqual(seen, ['focus']);
  assert.equal(s.stash.focus, 1);
  assert.ok(lines(LU).includes('drugs.report.binge'));
});

test('경찰이 가방을 뒤지면 약을 찾아 압수하고, 많이 들고 있으면 판매 목적으로 무겁게 기소한다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 100000 });
  const s = S(ctx);
  s.stash.calm = 2;
  let q = { V, seize: true, found: [] };
  LU.events.emit('item:search', q);
  const mine = q.found.find((x) => x.k === 'drugs');
  assert.ok(mine);
  assert.equal(mine.n, 2);
  assert.equal(s.stash.calm, 0);
  s.stash.boost = 4;
  s.stash.numb = 3;
  q = { V, seize: false, found: [] };
  LU.events.emit('item:search', q);
  assert.ok(q.found.some((x) => x.k === 'drugsSupply'));
  assert.equal(s.stash.boost, 4);
});

test('금단이면 가면이 손떨림으로 읽고, 정신 위기 점수가 습관으로 센다', () => {
  const ctx = calm();
  const { LU } = ctx;
  begin(ctx, { money: 100000 });
  assert.ok(LU.psych.RULE.crisis.habits.includes('drugWithdrawal'));
  assert.ok(LU.psych.RULE.crisis.habits.includes('drugDep'));
  LU.conditions.apply('drugWithdrawal', { severity: 1, src: 'test' });
  const t = LU.mask.read(ctx.State.variables).tells;
  assert.ok(t.tremor.raw >= 1 - 1e-9);
});

test('연구소에 끌려가면 가방의 약을 잃는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  begin(ctx, { money: 100000 });
  S(ctx).stash.boost = 3;
  LU.events.emit('lab:taken', {});
  assert.equal(LU.drugs.stashTotal(), 0);
});
