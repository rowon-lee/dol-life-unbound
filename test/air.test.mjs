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
  LU.air.RULE.aqi.sigma = 0;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('air');
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, a + ' != ' + b);
const lines = (LU) => (LU.state.core().summary ? LU.state.core().summary.lines.map((l) => l.key) : []);
const out = { luWeather: { name: 'clear', outside: true } };
const inside = { luWeather: { name: 'clear', outside: false } };

test('밖에 있는 시간만큼 지수에서 50을 넘는 만큼 폐가 상하고, 방독면·인공 폐가 줄인다', () => {
  const ctx = calm();
  const { LU } = ctx;
  step(ctx, at(0, 8), inside);
  S(ctx).aqi = 150;
  step(ctx, at(0, 18), inside);
  assert.equal(S(ctx).lung, 0, '안에서는 안 상함');
  step(ctx, at(0, 20), out);
  near(S(ctx).lung, ((150 - 50) / 100) * 2 * LU.air.RULE.k);
  // 방독면
  const was = S(ctx).lung;
  const V = ctx.State.variables;
  V.money = 100000;
  assert.ok(LU.air.buy('gas', V) > 0);
  near(LU.air.maskOf(150).mul, LU.air.RULE.mask.gas.mul);
  assert.equal(LU.air.maskOf(90).wear, null, '100 밑에서는 안 씀');
  step(ctx, at(0, 22), out);
  assert.equal(S(ctx).lung, was, '150 × 0.15 = 22.5라 50 밑');
  assert.ok(LU.conditions.has('maskOn'));
  LU.conditions.apply('cw_lung', { severity: 1, src: 'test' });
  near(LU.air.maskOf(150).mul, LU.air.RULE.mask.gas.mul * LU.air.RULE.cyberLung);
});

test('있는 곳 지수: 버려진 구역 ×1.4, 기업 중심가 ×0.6, 큰비 ×0.65, 지수가 150을 넘으면 smogDay', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(0, 8), out);
  S(ctx).aqi = 120;
  LU.conditions.apply('zone_waste', { severity: 1, src: 'test' });
  near(LU.air.local(V), 168);
  LU.air.sync(V);
  assert.ok(LU.conditions.has('smogDay'));
  LU.conditions.remove('zone_waste');
  LU.conditions.apply('zone_tower', { severity: 1, src: 'test' });
  near(LU.air.local(V), 72);
  LU.air.sync(V);
  assert.ok(!LU.conditions.has('smogDay'));
  V.luWeather = { name: 'heavyPrecipitation', outside: true };
  near(LU.air.local(V), Math.round(120 * 0.6 * 0.65 * 10) / 10);
});

test('지수 목표: 겨울·볼타 위탁·공장 화재·산성비가 올리고, 200을 넘는 첫날 신문', () => {
  const ctx = calm();
  const { LU } = ctx;
  step(ctx, at(0, 8), inside);
  const base = LU.air.target();
  LU.conditions.apply('contract_volta', { severity: 1, src: 'test' });
  LU.conditions.apply('ev_factoryFire', { severity: 1, src: 'test' });
  near(LU.air.target(), base * 1.15 + 70);
  LU.air.RULE.aqi.tau = 0.01;
  LU.air.RULE.aqi.fire = 200;
  let news = null;
  LU.events.on('news:item', (e) => {
    if (e.key === 'news.air.alert') news = e;
  });
  step(ctx, at(1, 8), inside);
  assert.ok(S(ctx).aqi >= 200);
  assert.ok(news);
  assert.ok(lines(LU).includes('air.report.alert'));
});

test('폐가 0.15·0.35·0.6을 넘으면 상태가 바뀌고, 굳은 폐는 낫지 않으며, 1이면 호흡 부전 청구서', () => {
  const ctx = calm();
  const { LU } = ctx;
  step(ctx, at(0, 8), inside);
  S(ctx).lung = 0.2;
  step(ctx, at(1, 8), inside);
  assert.ok(LU.conditions.has('lungIrritated'));
  assert.ok(S(ctx).lung < 0.2, '0.3 밑은 낫는다');
  S(ctx).lung = 0.4;
  step(ctx, at(2, 8), inside);
  assert.ok(LU.conditions.has('lungDamaged') && !LU.conditions.has('lungIrritated'));
  assert.equal(S(ctx).lung, 0.4, '0.3 위는 안 낫는다');
  S(ctx).lung = 0.65;
  S(ctx).peak = 0.65;
  step(ctx, at(3, 8), inside);
  assert.ok(LU.conditions.has('copd'));
  S(ctx).lung = 0.2;
  step(ctx, at(4, 8), inside);
  assert.equal(S(ctx).lung, 0.6, '굳은 폐는 0.6 밑으로 안 돌아옴');
  const bills = LU.state.sys('med').bills.length;
  S(ctx).lung = 1;
  step(ctx, at(5, 8), inside);
  assert.equal(S(ctx).lung, 0.9);
  assert.equal(LU.state.sys('med').bills.length, bills + 1);
  assert.equal(LU.state.sys('med').bills.at(-1).why, 'lung');
  assert.ok(lines(LU).includes('air.report.fail'));
});

test('죽지 않는 몸은 폐 대신 영생 폐 손상으로 쌓인다', () => {
  const ctx = calm();
  const { LU } = ctx;
  step(ctx, at(0, 8), inside);
  LU.state.sys('undying').undying = true;
  LU.conditions.apply('undying', { severity: 1, src: 'test' });
  S(ctx).aqi = 250;
  step(ctx, at(0, 20), out);
  assert.equal(S(ctx).lung, 0);
  assert.ok(S(ctx).scar > 0);
  let got = null;
  LU.events.on('air:lung', (e) => (got = e));
  step(ctx, at(1, 8), inside);
  assert.ok(got && got.add > 0);
  assert.ok((LU.state.sys('undying').dmg.lung || 0) > 0);
});

test('수돗물은 확률로 몇 시간 뒤 설사, 정수 필터는 ×0.1, 반지하는 ×2', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(0, 8), inside);
  const p = LU.air.tapOdds(null);
  near(LU.air.tapOdds('banjiha'), p * 2);
  V.money = 100000;
  LU.air.buy('water', V);
  near(LU.air.tapOdds(null), p * 0.1);
  S(ctx).water = null;
  LU.air.rand = () => 0;
  LU.events.emit('water:tap', { V, home: null });
  assert.ok(S(ctx).sickAt != null);
  assert.ok(!LU.conditions.has('waterSick'));
  step(ctx, at(0, 16), inside);
  assert.ok(LU.conditions.has('waterSick'));
});

test('약국 물건: 흡입기는 폐가 상해야, 필터는 방독면이 있어야, 중고 방독면은 현금', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(0, 8), inside);
  V.money = 100000;
  assert.equal(LU.air.blocked('inhaler', V), 'air.why.noNeed');
  assert.equal(LU.air.blocked('filter', V), 'air.why.noGas');
  S(ctx).lung = 0.2;
  assert.ok(LU.air.buy('inhaler', V) > 0);
  assert.ok(LU.conditions.has('inhaler'));
  LU.air.rand = () => 0.99;
  assert.equal(LU.air.buy('used', V), 2500);
  assert.equal(S(ctx).gas.bad, false);
  assert.equal(LU.air.blocked('filter', V), 'air.why.noGas');
  assert.equal(LU.air.blocked('usedFilter', V), null);
  V.money = 0;
  assert.equal(LU.air.blocked('usedFilter', V), 'undying.cashOnly');
});
