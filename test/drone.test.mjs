import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

// 개인 경호 드론. 시작일은 토요일 07:00
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, traumamax: 5000, drunk: 0 };
const MON = 2;
const NOW = (d, hour, weekDay = MON) => ({ day: d, dayIndex: d, hour, minuteOfDay: hour * 60, weekDay });

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  ctx.LU.city.RULE.mugRate = 0;
  ctx.LU.rescue.RULE.off = true;
  ctx.LU.drone.rand = () => 0.99;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('drone');
function step(ctx, hours, extra, passage) {
  const V = ctx.State.variables;
  if (passage !== undefined) ctx.State.passage = passage;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
const lines = (LU) => LU.state.core().history.flatMap((h) => h.lines.map((l) => l.key));
const rows = (LU, p, V, now) => LU.actions.available(p, V, now).filter((a) => /^drone[A-Z]/.test(a.id || '') || /^drone\./.test(a.label || ''));
const inside = { outside: false };
const out = { outside: true };

test('쇼핑센터에서 감시 드론을 사면 밖에서 떠서 강도 확률을 낮추고 배터리가 닳는다, 집에서 찬다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = step(ctx, at(MON, 10), { money: 1000000, luWeather: inside }, 'Shopping Centre');
  const r0 = rows(LU, 'Shopping Centre', V, NOW(MON, 10));
  assert.equal(r0.length, 1, '접힌 줄 하나');
  assert.equal(rows(LU, 'Shopping Centre', V, NOW(MON, 22)).length, 0, '밤에는 닫음');
  LU.actions.run('droneShop', null, V);
  const r = rows(LU, 'Shopping Centre', V, NOW(MON, 10));
  assert.ok(r.some((a) => a.id === 'droneBuy' && a.arg === 'watch' && !a.disabled));
  assert.ok(r.some((a) => a.id === 'droneBuy' && a.arg === 'guard'));
  assert.ok(!r.some((a) => a.arg === 'armed'), '무장 드론은 매장에 없음');
  const money = V.money;
  assert.equal(LU.actions.run('droneBuy', 'watch', V).key, 'drone.done.buy.watch');
  assert.ok(V.money < money);
  assert.equal(LU.drone.buyBlocked('guard', V), 'drone.why.have');
  // 밖에 나가면 뜬다
  V = step(ctx, at(MON, 11), { luWeather: out }, 'High Street');
  assert.ok(LU.conditions.has('drone_watch'));
  assert.ok(LU.mod.value('city.mug', 1) < 1);
  V = step(ctx, at(MON, 15), { luWeather: out }, 'High Street');
  const d = S(ctx).d;
  assert.ok(d.bat < 100 - 12 * 3.5 && d.bat > 0, '배터리 ' + d.bat);
  assert.ok(d.w > 0);
  // 다 닳으면 못 뜬다
  V = step(ctx, at(MON, 22), { luWeather: out }, 'High Street');
  assert.equal(d.bat, 0);
  assert.ok(!LU.conditions.has('drone_watch'));
  // 집에서 찬다
  V = step(ctx, at(MON, 22, 30), { luWeather: inside }, 'Bedroom');
  V = step(ctx, at(MON + 1, 1), { luWeather: inside }, 'Bedroom');
  assert.ok(d.bat > 50 && d.bat <= 100, '배터리 ' + d.bat);
  assert.ok(lines(LU).includes('drone.report.battery'));
  // 끄면 안 뜬다
  assert.equal(LU.actions.run('droneToggle', null, V).key, 'drone.done.off');
  V = step(ctx, at(MON + 1, 2), { luWeather: out }, 'High Street');
  assert.ok(!LU.conditions.has('drone_watch'));
});

test('등록 안 한 합법 드론은 기업 중심가에서 벌금, 시청에서 등록하면 없다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = step(ctx, at(MON, 10), { money: 1000000, luWeather: inside }, 'Shopping Centre');
  LU.drone.buy('guard', V);
  let fines = [];
  LU.events.on('drone:fine', (e) => fines.push(e));
  LU.conditions.apply('zone_tower', { severity: 1, src: 'test' });
  LU.drone.rand = () => 0.01;
  V = step(ctx, at(MON, 11), { luWeather: out }, 'Danube Street');
  assert.equal(fines.length, 1);
  assert.equal(fines[0].why, 'drone_unreg');
  // 시청
  const hall = rows(LU, 'Town Hall', V, NOW(MON, 10));
  assert.ok(hall.some((a) => a.id === 'droneReg' && !a.disabled));
  assert.equal(rows(LU, 'Town Hall', V, NOW(MON, 10, 1))[0].disabled, 'drone.why.hall', '일요일');
  assert.equal(LU.actions.run('droneReg', null, V).key, 'drone.done.reg');
  assert.equal(rows(LU, 'Town Hall', V, NOW(MON, 10)).length, 0);
  V = step(ctx, at(MON, 13), { luWeather: out }, 'Danube Street');
  assert.equal(fines.length, 1);
  // 이름을 바꾸면 등록이 옛 이름에 남는다
  LU.events.emit('identity:changed', { kind: 'wash' });
  assert.equal(S(ctx).d.reg, false);
});

test('무장 드론: 야시장 현금, 싸움에 힘을 더하고, 경찰에 걸리면 압수·기소', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = step(ctx, at(MON, 22), { money: 2000000, luWeather: inside }, 'LU Night Market');
  const m = rows(LU, 'LU Night Market', V, NOW(MON, 22));
  assert.ok(m.some((a) => a.id === 'droneBuy' && a.arg === 'armed' && !a.disabled));
  assert.equal(rows(LU, 'LU Night Market', V, NOW(MON, 12)).length, 0);
  const cash = V.money;
  assert.equal(LU.actions.run('droneBuy', 'armed', V).key, 'drone.done.buy.armed');
  assert.equal(V.money, cash - LU.drone.priceOf('armed'));
  assert.equal(LU.drone.regBlocked(V), 'drone.why.armedReg');
  V = step(ctx, at(MON, 23), { luWeather: out }, 'Mer Street');
  assert.ok(LU.conditions.has('drone_armed'));
  const q = { fight: true, dry: true };
  LU.events.emit('body:power', q);
  assert.equal(q.drone, true);
  const bare = {};
  LU.events.emit('body:power', bare);
  assert.equal(q.power - bare.power, 20, '싸움일 때만 +20');
  // 기업 중심가에서 단속
  let charge = null;
  LU.events.on('drone:charge', (e) => (charge = e));
  LU.conditions.apply('zone_tower', { severity: 1, src: 'test' });
  LU.drone.rand = () => 0.01;
  V = step(ctx, at(MON, 24), { luWeather: out }, 'Danube Street');
  assert.equal(charge.why, 'drone_armed');
  assert.equal(S(ctx).d, null);
  assert.ok(!LU.conditions.has('drone_armed'));
});

test('버려진 구역 밤에는 신호를 가로채 끌고 가고, 강도에 부서지며, 고치고 넘길 수 있다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = step(ctx, at(MON, 10), { money: 1000000, luWeather: inside }, 'Shopping Centre');
  LU.drone.buy('watch', V);
  // 강도
  V = step(ctx, at(MON, 11), { luWeather: out }, 'High Street');
  LU.drone.rand = () => 0.1;
  LU.events.emit('city:mugged', {});
  assert.equal(S(ctx).d.broken, true);
  V = step(ctx, at(MON, 12), { luWeather: out }, 'High Street');
  assert.ok(!LU.conditions.has('drone_watch'));
  LU.actions.run('droneShop', null, V);
  const fix = rows(LU, 'Shopping Centre', V, NOW(MON, 12)).find((a) => a.id === 'droneFix');
  assert.equal(fix.label, 'drone.fixBroken');
  assert.equal(LU.actions.run('droneFix', null, V).key, 'drone.done.fix');
  assert.equal(S(ctx).d.broken, false);
  // 버려진 구역 밤
  S(ctx).d.bat = 100;
  LU.conditions.apply('zone_waste', { severity: 1, src: 'test' });
  LU.drone.rand = () => 0.99;
  V = step(ctx, at(MON, 21), { luWeather: out }, 'Elk Street');
  assert.ok(S(ctx).d, '굴림이 높으면 안 잃음');
  let lost = null;
  LU.events.on('drone:lost', (e) => (lost = e));
  LU.drone.rand = () => 0.001;
  S(ctx).d.bat = 100;
  V = step(ctx, at(MON, 22), { luWeather: out }, 'Elk Street');
  assert.equal(S(ctx).d, null);
  assert.equal(lost.why, 'hijacked');
  // 다시 사서 넘기기
  LU.conditions.remove('zone_waste');
  LU.drone.rand = () => 0.99;
  V = step(ctx, at(MON + 1, 10), { luWeather: inside }, 'Shopping Centre');
  LU.drone.buy('watch', V);
  const before = V.money;
  const sell = rows(LU, 'LU Night Market', V, NOW(MON + 1, 22)).find((a) => a.id === 'droneSell');
  assert.ok(sell);
  LU.actions.run('droneSell', null, V);
  assert.ok(V.money > before);
  assert.equal(S(ctx).d, null);
});

test('연구소에 끌려가면 드론을 잃는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = step(ctx, at(MON, 10), { money: 1000000, luWeather: inside }, 'Shopping Centre');
  LU.drone.buy('watch', V);
  LU.events.emit('lab:taken', {});
  assert.equal(S(ctx).d, null);
});
