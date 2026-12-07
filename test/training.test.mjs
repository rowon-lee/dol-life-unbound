import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol } from './harness.mjs';

function setup(extra) {
  const ctx = loadMod();
  const V = ctx.State.variables;
  Object.assign(V, dol(0, 0), { physique: 3500, physiquesize: 12000, physiqueuse: 0, athletics: 291, tiredness: 0, hunger: 0, thirst: 0, hygiene: 0, stress: 0, stressmax: 10000 }, extra || {});
  ctx.LU.clock.tick(V);
  return { ctx, LU: ctx.LU, V };
}
const quiet = (LU) => {
  LU.body.TRAIN.home.risk = 0;
  LU.body.TRAIN.park.risk = 0;
};

test('운동하면 근력·체력이 오르고 피로·배고픔·목마름·땀이 붙는다', () => {
  const { LU, V } = setup();
  quiet(LU);
  const r = LU.body.train('park', V);
  assert.ok(r.phys > 0 && r.ath > 0);
  assert.equal(V.physique, 3500 + r.phys);
  assert.equal(V.athletics, 291 + r.ath);
  assert.equal(V.physiqueuse, LU.body.TRAIN.park.use, '원본 자정 문장이 운동한 날로 친다');
  assert.ok(V.tiredness > 0 && V.hunger > 0 && V.thirst > 0 && V.hygiene > 0);
  assert.ok(LU.conditions.has('sore'));
});

test('근육통 위에 또 하면 덜 오르고, 위로 갈수록 덜 오른다', () => {
  const { LU, V } = setup();
  quiet(LU);
  const a = LU.body.train('home', V).phys;
  const b = LU.body.train('home', V).phys;
  assert.ok(b < a, a + ' > ' + b);
  const s2 = setup({ physique: 11000 });
  quiet(s2.LU);
  assert.ok(s2.LU.body.train('home', s2.V).phys < a / 3);
});

test('숙련: 같은 날 여러 번 하면 갈수록 덜 붙고, 날이 바뀌면 다시 온전히. 공원 하루 한 번 1년이면 싸움판 1위(260)에 한참 못 미친다', () => {
  const { ctx, LU, V } = setup();
  quiet(LU);
  const m = [];
  for (let i = 0; i < 3; i++) {
    LU.conditions.remove('sore');
    m.push(LU.body.train('park', V).mastery);
  }
  assert.ok(m[1] < m[0] * 0.55 && m[2] < m[0] * 0.4, JSON.stringify(m));
  LU.state.core().day += 1;
  LU.conditions.remove('sore');
  assert.ok(LU.body.train('park', V).mastery > m[1]);
  // 하루 한 번씩 1년
  const t = LU.state.sys('body').train;
  t.m = 0;
  for (let d = 0; d < 365; d++) LU.body.addMastery(1);
  assert.ok(t.m > 60 && t.m < 110, String(t.m));
  assert.ok(100 + t.m < LU.body.RING.top - 40);
});

test('굶주림·탈진·다친 다리로는 운동할 수 없다', () => {
  const { LU, V } = setup({ hunger: 2000 });
  LU.clock.tick(Object.assign(V, dol(1, 0)));
  assert.equal(LU.body.trainBlocked(V), 'train.why.starving');
  assert.equal(LU.body.train('home', V), null);
  const s2 = setup();
  s2.LU.body.injure('fracture', 'legL', { severity: 1 });
  assert.equal(s2.LU.body.trainBlocked(s2.V), 'train.why.hurt');
});

test('단련한 몸은 상태 fit으로 일·병·부상에 이득이고 더 먹는다', () => {
  const { LU, V } = setup({ physique: 11000, athletics: 900 });
  const g = LU.body.syncFit(V);
  assert.ok(g > 0.8, String(g));
  assert.ok(LU.conditions.has('fit'));
  assert.ok(LU.mod.value('body.strength', 0) > 0.8);
  assert.ok(LU.mod.value('body.injuryRisk', 1) < 0.7);
  assert.ok(LU.mod.value('need.hungerRate', 1) > 1.1);
  // 원본 시작 몸은 아무 효과가 없다
  const s2 = setup();
  assert.equal(s2.LU.body.syncFit(s2.V), 0);
  assert.ok(!s2.LU.conditions.has('fit'));
});

test('열흘 넘게 쉬면 근력·체력이 빠지고 바닥 밑으로는 안 빠진다', () => {
  const { LU, V } = setup({ physique: 9000, athletics: 600 });
  LU.body.trainDaily(V, 1, 0);
  LU.body.trainDaily(V, 10, 10);
  assert.equal(V.physique, 9000, '열흘까지는 그대로');
  LU.body.trainDaily(V, 20, 30);
  assert.equal(V.physique, 9000 - 25 * 20);
  assert.equal(V.athletics, 600 - 20);
  LU.body.trainDaily(V, 2000, 2030);
  assert.equal(V.physique, 3000);
  assert.equal(V.athletics, 150);
  // 원본 달리기 등으로 근력이 오르면 그날부터 다시 센다
  V.physique += 100;
  LU.body.trainDaily(V, 5, 2035);
  assert.equal(V.physique, 3100);
});

test('인력시장 반장은 단련한 몸을 더 잘 뽑고 일당을 더 준다', () => {
  const L = (LU) => Object.assign(LU.hustle.RULE.labor, { hurt: 0, theft: 0 });
  // 굴림 0.85: 보통 몸(0.6)은 못 뽑히고, 단련한 몸(0.6 + 0.3)은 뽑힌다
  const weak = setup({ money: 0 });
  L(weak.LU);
  weak.LU.hustle.rand = () => 0.85;
  assert.equal(weak.LU.hustle.work('labor', 'Industrial Alleyways', weak.V, 6).picked, false);
  const { LU, V } = setup({ physique: 12000, athletics: 1000, money: 0 });
  L(LU);
  LU.body.syncFit(V);
  LU.hustle.rand = () => 0.85;
  const r = LU.hustle.work('labor', 'Industrial Alleyways', V, 6);
  assert.ok(r.picked);
  const base = LU.hustle.RULE.labor.pay * (1 - LU.hustle.RULE.labor.fee);
  assert.ok(r.pay > base, r.pay + ' > ' + base);
});
