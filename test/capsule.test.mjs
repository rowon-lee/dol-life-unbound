import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod as load, dol, quietCity, quietMask } from './harness.mjs';

// 캡슐 숙소(주거)와 단백질 블록(소지품). 시작 시각: 토요일 07:00
const loadMod = () => quietMask(quietCity(load()));
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const MON = 2;
const fresh = { tiredness: 0, stress: 0, stressmax: 10000, hunger: 0, thirst: 0, hygiene: 0, pain: 0 };

function game(ctx, hours, extra, passage) {
  const V = ctx.State.variables;
  if (passage !== undefined) ctx.State.passage = passage;
  Object.assign(V, dol(hours, V.sleepStat || 0), extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
function capsule(ctx, money) {
  const { LU } = ctx;
  game(ctx, at(MON, 9, 30), Object.assign({ money, renttime: 5 }, fresh));
  LU.conditions.apply('graduate', { severity: 1 });
  LU.housingData.HOMES.capsule.hazards = {}; // 도둑·빈대 없이
  const V = game(ctx, at(MON, 10), null, 'LU Realty');
  return V;
}

test('캡슐: 보증금 없이 7일마다 방값, 하루 밀리면 쫓겨난다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = capsule(ctx, 20000);
  const T = LU.housing.terms('capsule', 'monthly');
  assert.equal(T.deposit, 0);
  assert.equal(T.agent, 0);
  LU.actions.run('houseBrowse', 'capsule', V);
  const rows = LU.actions.available('LU Realty', V);
  assert.ok(rows.some((a) => a.label === 'housing.terms.capsule'));
  const sign = rows.find((a) => a.id === 'houseSign' && a.arg === 'capsule:monthly');
  assert.equal(sign.label, 'housing.sign.capsule');
  assert.equal(LU.actions.run('houseSign', 'capsule:monthly', V).key, 'housing.done.sign');
  assert.ok(LU.conditions.has('home_capsule'));
  const s = LU.state.sys('housing');
  const rent = s.home.rent;
  assert.equal(s.home.due, LU.state.core().day + 7);
  // 엘크 거리에 집으로 가는 길
  const street = LU.actions.available('Elk Street', V, { day: 3, dayIndex: 0, hour: 12, minuteOfDay: 720, weekDay: 2 }, '<a data-passage="Nightingale Street">x</a>');
  assert.ok(street.some((a) => a.label === 'housing.goHome' && a.to === 'LU Home'));
  const before = V.money;
  V = game(ctx, at(MON + 7, 10), fresh);
  assert.equal(V.money, before - rent);
  V.money = 0;
  V = game(ctx, at(MON + 14, 10), fresh);
  assert.equal(s.home.arrears, rent);
  assert.ok(LU.state.core().history.some((h) => h.lines.some((l) => l.key === 'housing.rentMissedCapsule')));
  let evicted = null;
  LU.events.on('housing:evicted', (p) => (evicted = p));
  V = game(ctx, at(MON + 15, 10), fresh);
  assert.equal(s.home, null);
  assert.equal(evicted.why, 'arrears');
});

test('단백질 블록: 자판기와 슈퍼에서 팔고, 끼니 대부분이 블록이면 blockDiet, 노바 위탁이면 싸진다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = capsule(ctx, 100000);
  LU.actions.run('houseSign', 'capsule:monthly', V);
  V = game(ctx, at(MON, 11), fresh, 'LU Home');
  const vend = LU.actions.available('LU Home', V).find((a) => a.id === 'houseCook' && a.arg === 'vend');
  assert.ok(vend, '자판기');
  const base = LU.pay.price(LU.housingData.COOK.vend.price);
  let money = V.money;
  for (let i = 0; i < 8; i++) {
    V.hunger = 1500;
    assert.equal(LU.actions.run('houseCook', 'vend', V).key, 'housing.done.cook.vend');
  }
  assert.equal(money - V.money, base * 8);
  assert.ok(LU.state.sys('items').blocks >= 0.6);
  assert.ok(LU.conditions.has('blockDiet'));
  assert.ok(LU.mod.value('need.hungerRate', 1) > 1);
  // 노바 식품 위탁 계약이면 자판기·슈퍼 블록이 25% 싸진다
  LU.conditions.apply('contract_nova', { severity: 1 });
  money = V.money;
  LU.actions.run('houseCook', 'vend', V);
  assert.equal(money - V.money, LU.pay.price(Math.round(LU.housingData.COOK.vend.price * 0.75)));
  V = game(ctx, at(MON, 12), fresh, 'Supermarket');
  LU.actions.available('Supermarket', V); // 펼침은 이 화면에서
  LU.actions.run('itemOpen', 'shop', V);
  const buy = LU.actions.available('Supermarket', V).find((a) => a.id === 'itemBuy' && a.arg === 'protein:');
  assert.ok(buy, '슈퍼 단백질 블록');
  const cheap = LU.pay.price(Math.round(LU.itemData.GOODS.protein.price * 0.75));
  assert.ok(cheap < LU.pay.price(LU.itemData.GOODS.protein.price));
  money = V.money;
  LU.actions.run('itemBuy', 'protein:', V);
  assert.equal(money - V.money, cheap);
  assert.ok(LU.items.count('protein', ['bag']) >= 6);
  // 다른 음식으로 끼니를 채우면 풀린다
  for (let i = 0; i < 6; i++) LU.events.emit('food:consumed', { V, hunger: 1500, diet: 0.5 });
  assert.ok(!LU.conditions.has('blockDiet'));
  // 캡슐 칸에 넣을 수 있는 짐은 4kg
  assert.equal(LU.itemData.RULE.homeCap.capsule, 4);
});
