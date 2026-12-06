import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol } from './harness.mjs';

// 모드는 vm 컨텍스트 안에서 돌아서 배열·객체의 원형이 다르다. 내용만 비교한다.
const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));

// 07:00 시작 기준: hours 시간 뒤의 원본 변수
function game(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), extra || {});
  return V;
}

test('굶주림·탈수는 깨어 있는 동안 원본 피로와 스트레스를 더 올린다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, 0, { hunger: 2000, thirst: 2000, tiredness: 0, stress: 0, stressmax: 10000 });
  LU.clock.tick(V);
  V = game(ctx, 2);
  LU.clock.tick(V);
  // 첫 틱은 기준만, 두 번째 틱(2시간)에 굶주림(40)+탈수(60) = 시간당 100 피로
  assert.equal(V.tiredness, 200);
  assert.equal(V.stress, (30 + 40) * 2);
  assert.ok(LU.conditions.has('starving') && LU.conditions.has('dehydrated'));
  const why = LU.mod.list('body.tirednessPerHour').map((m) => m.src);
  same(why.sort(), ['dehydrated', 'starving']);
});

test('자는 동안에는 굶주림이 피로를 올리지 않는다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, 0, { hunger: 2000, tiredness: 500, sleepStat: 0 });
  LU.clock.tick(V);
  V = game(ctx, 8, { sleepStat: 8 });
  LU.clock.tick(V);
  assert.equal(V.tiredness, 500);
});

test('원본 $statFreeze 가 켜져 있으면 아무 값도 바꾸지 않는다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, 0, { statFreeze: true, hunger: 100 });
  LU.clock.tick(V);
  V = game(ctx, 5);
  LU.clock.tick(V);
  assert.equal(V.hunger, 100);
  assert.equal(V.thirst, undefined);
});

test('어댑터: 범위를 넘지 않고, 원본이 이미 넘겨 둔 위생 3000은 깎지 않는다', () => {
  const { LU, State } = loadMod();
  const V = State.variables;
  V.hunger = 1990;
  assert.equal(LU.game.add('hunger', 50), 2000);
  assert.equal(LU.game.add('hunger', -5000), 0);
  V.hygiene = 3000; // <<drench>>
  assert.equal(LU.game.add('hygiene', 10), 3000);
  assert.equal(LU.game.add('hygiene', -100), 2900);
  assert.throws(() => LU.game.add('allure', 10));
});

test('원본 목욕($hygiene = 0)을 하면 다음 틱에 불결 상태가 풀린다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, 0, { hygiene: 2500 });
  LU.clock.tick(V);
  V = game(ctx, 1);
  LU.clock.tick(V);
  assert.ok(LU.conditions.has('filthy'));
  V.hygiene = 0; // Bathroom 의 "Have a bath" 링크
  V = game(ctx, 1.5);
  LU.clock.tick(V);
  assert.ok(!LU.conditions.has('filthy'));
});

test('부엌: 식사 시간에 한 번만 밥을 먹고, 간식은 하루 두 번', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, 0, { hunger: 1800, thirst: 900 }); // 07:00
  LU.clock.tick(V);
  let ids = LU.actions.available('Kitchen', V).map((a) => a.id);
  same(ids, ['meal', 'snack', 'water']);
  assert.equal(LU.actions.run('meal', null, V).key, 'act.done.meal');
  assert.equal(V.hunger, 1800 - LU.survival.AMOUNT.meal.hunger);
  assert.equal(V.thirst, 900 - LU.survival.AMOUNT.meal.thirst);
  assert.equal(LU.actions.run('meal', null, V), null); // 같은 아침에 두 번은 안 됨
  ids = LU.actions.available('Kitchen', V).map((a) => a.id);
  assert.ok(!ids.includes('meal'));
  assert.ok(LU.actions.run('snack', null, V));
  assert.ok(LU.actions.run('snack', null, V));
  assert.equal(LU.actions.run('snack', null, V), null);
  assert.ok(!LU.actions.available('Kitchen', V).some((a) => a.id === 'snack'));
});

test('부엌: 점심 시간에는 고아원 식사가 없다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, 5); // 12:00
  LU.clock.tick(V);
  assert.ok(!LU.actions.available('Kitchen', V).some((a) => a.id === 'meal'));
  assert.equal(LU.actions.run('meal', null, V), null);
});

test('부엌: 직접 만든 요리(원본 $foodstuff)를 하나씩 꺼내 먹는다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  ctx.setup = { foodstuff: { bread: { name: 'bread', category: 'dish' }, flour: { name: 'flour', category: 'ingredient' } } };
  const V = game(ctx, 5, { hunger: 1000, foodstuff: { bread: { amount: 1 }, flour: { amount: 5 } } });
  LU.clock.tick(V);
  const dish = LU.actions.available('Kitchen', V).filter((a) => a.id === 'dish');
  assert.equal(dish.length, 1);
  assert.equal(dish[0].arg, 'bread');
  same(LU.actions.run('dish', 'bread', V), { key: 'act.done.dish', vars: { food: 'bread' } });
  assert.equal(V.foodstuff.bread.amount, 0);
  assert.equal(V.hunger, 1000 - LU.survival.AMOUNT.dish.hunger);
  assert.equal(LU.actions.run('dish', 'bread', V), null);
  assert.equal(LU.actions.run('dish', 'flour', V), null); // 재료는 못 먹는다
});

test('화장실: 수돗물과 세수, 다른 패시지에는 링크가 없다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, 1, { thirst: 1500, hygiene: 1000 });
  LU.clock.tick(V);
  same(LU.actions.available('Bathroom', V).map((a) => a.id), ['water', 'washUp']);
  LU.actions.run('water', null, V);
  LU.actions.run('washUp', null, V);
  assert.equal(V.thirst, 1500 - 700);
  assert.equal(V.hygiene, 1000 - 300);
  same(LU.actions.available('Orphanage', V), []);
});

test('하루 끝 요약에 배고픔·목마름·위생 단계가 원본 문장 단계로 들어간다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, 16.5, { hunger: 1300, thirst: 100, hygiene: 2100 }); // 23:30
  LU.clock.tick(V);
  V = game(ctx, 18); // 다음 날 01:00
  LU.clock.tick(V);
  const keys = LU.state.core().summary.lines.map((l) => l.key);
  assert.ok(keys.some((k) => k === 'need.hunger.4'), keys.join());
  assert.ok(!keys.some((k) => k.startsWith('need.thirst.')), keys.join());
  assert.ok(keys.includes('need.hygiene.6'), keys.join());
});

test('단계 경계는 원본 위젯과 같다', () => {
  const { LU } = loadMod();
  const L = LU.survival.level;
  same([0, 1, 399, 400, 800, 1200, 1600, 1999, 2000, 3000].map(L), [0, 1, 1, 2, 3, 4, 5, 5, 6, 6]);
});

test('오래 굶거나 못 마시면 자는 동안에도 스트레스가 끝까지 차서 쓰러진다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  // 탈수만: 24시간까지는 조용하다
  let V = game(ctx, 0, { hunger: 0, thirst: 2000, stress: 0, stressmax: 10000, sleepStat: 0 });
  LU.clock.tick(V);
  V = game(ctx, 1, { sleepStat: 1 }); // 기준 틱 뒤 상태가 붙는다
  LU.clock.tick(V);
  V = game(ctx, 24, { sleepStat: 24, hunger: 0 });
  LU.clock.tick(V);
  assert.equal(V.stress, 0, '자는 동안 탈수 기본 스트레스는 없고, 24시간 안에는 몸이 버틴다');
  // 더 자면(52시간째) 자는 동안에도 끝까지 찬다
  V = game(ctx, 52, { sleepStat: 52, hunger: 0 });
  LU.clock.tick(V);
  assert.equal(V.stress, 10000);
  // 마시면 셈이 처음부터
  V.thirst = 0;
  V = game(ctx, 53, { sleepStat: 53, hunger: 0 });
  LU.clock.tick(V);
  assert.equal(LU.state.sys('survival').thirstMin, 0);
});

test('굶주림이 이어지는 동안 더 받는 스트레스는 시간을 나눠 세도 한 번에 세도 같다', () => {
  const { LU } = loadMod();
  const W = LU.survival.wasting;
  const whole = W('hunger', 0, 60 * 80);
  let parts = 0;
  for (let m = 0; m < 60 * 80; m += 37) parts += W('hunger', m, Math.min(60 * 80, m + 37));
  assert.ok(Math.abs(whole - parts) < 1, whole + ' vs ' + parts);
  // 48시간까지는 0, 80시간 = 15 × 32² / 2 = 7680
  assert.equal(W('hunger', 0, 48 * 60), 0);
  assert.ok(Math.abs(whole - 7680) < 1);
});
