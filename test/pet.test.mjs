import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

// 합성 반려동물. 시작일은 토요일 07:00 (2일째 = 월요일)
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, traumamax: 5000, trauma: 0, drunk: 0 };
const NOW = (d, hour) => ({ day: d, dayIndex: d, hour, minuteOfDay: hour * 60, weekDay: ((6 + d) % 7) + 1 });

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  ctx.LU.city.RULE.mugRate = 0;
  ctx.LU.body.RULE.fluPerHour = 0;
  ctx.LU.pet.RULE.reset = 0;
  ctx.LU.pet.RULE.hike.odds = 0;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('pet');
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
const has = (LU, id) => LU.conditions.has(id);
const rows = (LU, p, V, now) => LU.actions.available(p, V, now, '').filter((a) => /^pet[A-Z]/.test(a.id || '') || /^pet\./.test(a.label || ''));
const fix = (LU, x) => {
  LU.pet.rand = () => x;
};

test('매장은 쇼핑센터 9~20시, 고양이를 사면 집에서 쓰다듬어 스트레스가 내려가고 정이 쌓이며 외로움이 덜하다', () => {
  const ctx = calm();
  const { LU } = ctx;
  fix(LU, 0.5);
  let V = step(ctx, at(2, 10), { money: 1000000 });
  assert.equal(rows(LU, 'Shopping Centre', V, NOW(2, 21)).length, 0);
  LU.actions.run('petOpen', 'shop', V, NOW(2, 10));
  const r = rows(LU, 'Shopping Centre', V, NOW(2, 10));
  assert.ok(r.some((a) => a.id === 'petBuy' && a.arg === 'cat'));
  assert.ok(r.some((a) => a.id === 'petBuy' && a.arg === 'dog'));
  assert.ok(!r.some((a) => a.arg === 'stray'), '중고는 매장에 없음');
  const before = V.money;
  assert.ok(LU.actions.run('petBuy', 'cat', V, NOW(2, 10)));
  assert.equal(before - V.money, LU.pet.priceOf('cat'));
  assert.ok(has(LU, 'pet_cat'));
  assert.ok(LU.mod.value('social.lonely', 1) < 1);
  assert.equal(LU.pet.buyBlocked('dog', V), 'pet.why.have');
  // 집에서 쓰다듬기
  V.stress = 1000;
  const home = rows(LU, 'Bedroom', V, NOW(2, 20)).find((a) => a.id === 'petStroke');
  assert.ok(home && !home.disabled);
  const b0 = S(ctx).p.bond;
  assert.ok(LU.actions.run('petStroke', null, V, NOW(2, 20)));
  assert.ok(V.stress < 1000);
  assert.ok(S(ctx).p.bond > b0);
  assert.equal(LU.pet.petBlocked(), 'pet.why.petted', '하루 한 번');
  // 사흘 넘게 안 만지면 정이 식음
  const b1 = S(ctx).p.bond;
  step(ctx, at(9, 10), { money: 1000000 });
  assert.ok(S(ctx).p.bond < b1);
});

test('구독료를 못 내면 잠겨 멈추고, 밀린 돈을 내면 풀리고, 56일 잠겨 있으면 회수되어 정이 깊었으면 슬픔이 남는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  fix(LU, 0.5);
  let V = step(ctx, at(2, 10), { money: 1000000 });
  const base = LU.state.core().day - 2; // at()의 날은 시작 날부터 센다
  LU.pet.buy('dog', V);
  assert.ok(LU.mod.value('housing.theft', 1) < 1, '개는 집 도둑을 줄임');
  S(ctx).p.bond = 60;
  const due = S(ctx).p.paid;
  V = step(ctx, at(due - base + 1, 10), { money: 0 });
  assert.ok(S(ctx).p.locked != null, '잠김');
  assert.ok(has(LU, 'petLocked'));
  assert.ok(!has(LU, 'pet_dog'));
  assert.equal(LU.pet.petBlocked(), 'pet.why.locked');
  // 밀린 돈을 내면 풀림
  V.money = 1000000;
  assert.equal(LU.pet.unlockBlocked(V), null);
  assert.ok(LU.pet.unlock(V));
  assert.ok(!has(LU, 'petLocked'));
  assert.ok(has(LU, 'pet_dog'));
  // 다시 못 내고 56일
  S(ctx).p.bond = 80; // 날마다 쓰다듬은 셈
  S(ctx).p.petted = LU.state.core().day;
  const due2 = S(ctx).p.paid;
  let lost = null;
  LU.events.on('pet:lost', (e) => (lost = e));
  step(ctx, at(due2 - base + 1, 10), { money: 0 });
  assert.ok(S(ctx).p && S(ctx).p.locked != null);
  const lockedAt = S(ctx).p.locked;
  step(ctx, at(lockedAt - base + 57, 10), { money: 0 });
  assert.equal(S(ctx).p, null, '회수');
  assert.equal(lost.why, 'repossessed');
  assert.ok(has(LU, 'petGrief'));
});

test('중고는 야시장 현금, 두 배 빨리 닳아 고장 나고, 멈추거나 물기도 한다. 야시장에서 고치고 넘긴다', () => {
  const ctx = calm();
  const { LU } = ctx;
  fix(LU, 0.5);
  let V = step(ctx, at(2, 22), { money: 1000000 });
  assert.equal(rows(LU, 'LU Night Market', V, NOW(2, 12)).length, 0);
  assert.ok(LU.pet.buy('stray', V));
  assert.equal(LU.pet.sellBlocked(), null);
  assert.equal(LU.pet.fixBlocked('shop', V), 'pet.why.wrongShop');
  // 멈춤·물기
  let bit = 0;
  LU.events.on('pet:bit', () => bit++);
  fix(LU, 0.0);
  V = step(ctx, at(3, 22), { money: 1000000 });
  assert.ok(bit >= 1);
  assert.equal(S(ctx).p.glitch, LU.state.core().day);
  assert.equal(LU.pet.petBlocked(), 'pet.why.glitch');
  assert.ok(!has(LU, 'pet_stray'));
  // 닳아 고장
  fix(LU, 0.99);
  S(ctx).p.w = 99.9;
  V = step(ctx, at(4, 22), { money: 1000000 });
  assert.ok(S(ctx).p.broken);
  assert.equal(LU.pet.fixBlocked('market', V), null);
  const before = V.money;
  assert.ok(LU.pet.fix('market', V));
  assert.ok(before - V.money > 0);
  assert.equal(S(ctx).p.w, 0);
  const r = LU.pet.sell(V);
  assert.ok(r.price > 0);
  assert.equal(S(ctx).p, null);
});

test('이름을 바꾸면 합법 로봇은 잠겨 풀 수 없고, 연구소에 끌려가면 잃는다. 합법 로봇은 야시장이 안 산다', () => {
  const ctx = calm();
  const { LU } = ctx;
  fix(LU, 0.5);
  const V = step(ctx, at(2, 10), { money: 1000000 });
  LU.pet.buy('cat', V);
  assert.equal(LU.pet.sellBlocked(), 'pet.why.chipped');
  LU.events.emit('identity:changed', { kind: 'wash', gen: 1, q: 0.8 });
  assert.ok(S(ctx).p.locked != null);
  assert.equal(LU.pet.unlockBlocked(V), 'pet.why.orphan');
  LU.events.emit('lab:taken', {});
  assert.equal(S(ctx).p, null);
});
