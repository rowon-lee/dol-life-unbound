import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod as load, dol, quietHunger, quietCity } from './harness.mjs';
const loadMod = () => quietHunger(quietCity(load()));

// 시작은 07:00. 밤 22시 = 15시간 뒤
function setup(extra, hours = 15) {
  const ctx = loadMod();
  const V = ctx.State.variables;
  const crime = {};
  for (const k of ['assault', 'coercion', 'destruction', 'exposure', 'obstruction', 'prostitution', 'resisting', 'thievery', 'petty', 'trespassing']) crime[k] = { current: 0, history: 0, daily: 0, count: 0 };
  Object.assign(V, dol(0, 0), { physique: 3500, physiquesize: 12000, physiqueuse: 0, athletics: 291, tiredness: 0, hunger: 0, thirst: 0, hygiene: 0, stress: 0, stressmax: 10000, pain: 0, money: 0, crime }, extra || {});
  ctx.LU.clock.tick(V);
  Object.assign(V, dol(hours, 0), { hunger: 0, thirst: 0, tiredness: 0 });
  ctx.LU.clock.tick(V);
  ctx.LU.body.RING.hurt.lose = 0;
  ctx.LU.body.RING.hurt.win = 0;
  return { ctx, LU: ctx.LU, V };
}
const night = (ctx, h) => {
  const V = ctx.State.variables;
  Object.assign(V, dol(h, 0), { hunger: 0, thirst: 0, tiredness: 0, stress: 0 });
  ctx.LU.clock.tick(V);
  return V;
};

test('숙련은 끝이 없다: 갈수록 더디지만 멈추지 않고, 힘이 원본 몸의 최대(100)를 넘는다', () => {
  const { LU, V } = setup({ physique: 12000, athletics: 1000 });
  const p0 = LU.body.power(V);
  assert.equal(Math.round(p0), 100);
  const first = LU.body.addMastery(1);
  for (let i = 0; i < 3000; i++) LU.body.addMastery(1);
  const late = LU.body.addMastery(1);
  assert.ok(late > 0 && late < first / 5, first + ' → ' + late);
  assert.ok(LU.body.power(V) > 300, String(LU.body.power(V)));
});

test('싸움판: 밤에만, 하룻밤 한 판. 이기면 바로 위 순위를 빼앗고 판돈, 원본 폭행 수치가 오른다', () => {
  const { ctx, LU, V } = setup();
  const rows = (V) => LU.actions.available('Industrial Alleyways', V).filter((a) => a.id === 'ring');
  const r0 = rows(V);
  assert.equal(r0.length, 2, '바로 위 + 다섯 계단 위');
  assert.equal(r0[0].vars.rank, LU.body.RING.size);
  LU.body.fightRand = () => 0; // 늘 이긴다
  const res = LU.actions.run('ring', 'next', V);
  assert.equal(res.key, 'ring.done.win');
  assert.equal(LU.body.ring().rank, LU.body.RING.size);
  assert.ok(V.money > 0);
  assert.ok(V.crime.assault.current > 0);
  assert.equal(rows(V)[0].disabled, 'ring.why.tonight');
  // 낮에는 없다
  night(ctx, 24 + 5);
  assert.equal(rows(ctx.State.variables).length, 0);
});

test('1위 = 도시 최강자. 7일마다 도전자가 오고, 막을수록 도전자가 세지며, 피하면 빼앗긴다', () => {
  const { ctx, LU, V } = setup();
  LU.body.fightRand = () => 0;
  const R = LU.body.ring();
  R.rank = 2;
  assert.equal(LU.actions.run('ring', 'next', V).key, 'ring.done.champion');
  assert.ok(LU.conditions.has('champion'));
  const q0 = LU.body.rival(1);
  // 7일 뒤 밤: 도전자
  let W = night(ctx, 15 + 24 * 7);
  const d = LU.actions.available('Industrial Alleyways', W).find((a) => a.id === 'ring');
  assert.equal(d.arg, 'defend');
  assert.equal(LU.actions.run('ring', 'defend', W).key, 'ring.done.defended');
  assert.ok(LU.body.rival(1) > q0, '막을수록 도전자가 세다');
  // 다음 도전을 피하면(7 + 3일 넘게) 1위를 잃는다
  W = night(ctx, 15 + 24 * 18);
  assert.equal(LU.body.ring().rank, 2);
  assert.ok(!LU.conditions.has('champion'));
});

test('힘이 모자라면 1위는 거의 이길 수 없고, 오래 단련하면 이길 수 있다', () => {
  const { LU, V } = setup();
  LU.body.ring().rank = 2;
  assert.ok(LU.body.fightOdds(V, 1) < 0.01);
  Object.assign(V, { physique: 12000, athletics: 1000 });
  for (let i = 0; i < 1500; i++) LU.body.addMastery(1); // 몇 해 동안 날마다 운동한 만큼
  assert.ok(LU.body.fightOdds(V, 1) > 0.6, String(LU.body.fightOdds(V, 1)));
});
