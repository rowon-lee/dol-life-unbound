import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

// 빚 노동 계약. 시작일은 토요일 07:00 (2일째 = 월요일)
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, traumamax: 5000, trauma: 0, drunk: 0 };
const NOW = (d, hour) => ({ day: d, dayIndex: d, hour, minuteOfDay: hour * 60, weekDay: ((6 + d) % 7) + 1 });
const MON = 2;

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  ctx.LU.city.RULE.mugRate = 0;
  ctx.LU.rescue.RULE.off = true;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('bond');
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
const DOCKS = '<a data-passage="Docks">x</a>';
const rows = (LU, p, V, now, content) => LU.actions.available(p, V, now, content || '').filter((a) => /^bond[A-Z]/.test(a.id || '') || /^bond\./.test(a.label || ''));
const fix = (LU, x) => {
  LU.bond.rand = () => x;
};
function indebted(ctx) {
  const { LU } = ctx;
  LU.conditions.apply('graduate', { severity: 1 });
  LU.med.bill(800000, 'emergency');
}

test('창구는 로비에서 평일 낮에 열고, 학생이거나 빚이 적으면 계약이 막히며, 계약하면 선불금을 받고 빚이 1.3배가 된다', () => {
  const ctx = calm();
  const { LU } = ctx;
  fix(LU, 0.99);
  const V = step(ctx, at(1, 10), { money: 0 });
  assert.equal(rows(LU, 'Office Lobby', V, NOW(1, 10)).length, 0, '일요일은 닫힘');
  LU.actions.run('bondOpen', null, V, NOW(MON, 10));
  let sign = rows(LU, 'Office Lobby', V, NOW(MON, 10)).find((a) => a.id === 'bondSign');
  assert.equal(sign.disabled, 'bond.why.student');
  LU.conditions.apply('graduate', { severity: 1 });
  sign = rows(LU, 'Office Lobby', V, NOW(MON, 10)).find((a) => a.id === 'bondSign');
  assert.equal(sign.disabled, 'bond.why.debt');
  LU.med.bill(800000, 'emergency');
  sign = rows(LU, 'Office Lobby', V, NOW(MON, 10)).find((a) => a.id === 'bondSign');
  assert.ok(!sign.disabled);

  const before = V.money;
  const got = [];
  LU.events.on('bond:signed', (e) => got.push(e));
  assert.ok(LU.actions.run('bondSign', null, V, NOW(MON, 10)));
  const adv = got[0].advance;
  assert.ok(adv >= 800000, '빚만큼 받음');
  assert.equal(V.money, before + adv);
  assert.equal(S(ctx).debt, Math.round((adv * 1.3) / 100) * 100);
  assert.ok(LU.conditions.has('bondBound'));
  assert.ok(S(ctx).call > LU.state.core().day);
  // 두 번째 계약은 안 됨
  sign = rows(LU, 'Office Lobby', V, NOW(MON, 10)).find((a) => a.id === 'bondSign');
  assert.equal(sign, undefined, '계약 중에는 상태와 갚기 줄만');
});

test('배가 뜨는 날 메르 거리에서 화물선에 오르면 14일 바다에 나가 품삯이 빚을 깎고, 돌아오면 피로를 비운다', () => {
  const ctx = calm();
  const { LU } = ctx;
  fix(LU, 0.99); // 다치지 않음, 품삯 깎임 없음
  let V = step(ctx, at(1, 10), { money: 0 });
  indebted(ctx);
  LU.bond.sign(V);
  const s = S(ctx);
  // 배 뜨기 전
  const early = rows(LU, 'Mer Street', V, NOW(MON, 10), DOCKS);
  assert.equal(early.length, 1);
  assert.equal(early[0].label, 'bond.note.next');
  s.call = LU.state.core().day;
  const r = rows(LU, 'Mer Street', V, NOW(MON, 10), DOCKS).find((a) => a.id === 'bondBoard');
  assert.ok(!r.disabled && /<<pass 20160>>/.test(r.wiki));
  const debt = s.debt;
  const out = LU.actions.run('bondBoard', null, V, NOW(MON, 10));
  assert.equal(out.key, 'bond.after');
  const R = LU.bond.RULE.voyage;
  const lvl = LU.pay.level();
  const net = Math.round((R.pay * lvl) / 100) * 100 - Math.round((R.board * lvl) / 100) * 100 - Math.round((R.gear * lvl) / 100) * 100;
  assert.equal(s.debt, debt + Math.round((debt * R.interest) / 100) * 100 - net);
  assert.equal(s.voyages, 1);
  assert.ok(LU.conditions.has('atSea'));
  assert.ok(s.call > LU.state.core().day + 14, '다음 배는 돌아온 뒤');
  V.tiredness = 1500;
  LU.bond.back(V);
  assert.equal(V.tiredness, 0);
  V = step(ctx, at(1 + 16, 10));
  assert.ok(!LU.conditions.has('atSea'), '바다 상태는 기한에 풀림');
  assert.equal(s.sea, null);
});

test('바다에서 다치거나 사람을 잃으면 부상과 트라우마가 남고, 빚을 다 갚으면 계약이 끝난다', () => {
  const ctx = calm();
  const { LU } = ctx;
  fix(LU, 0);
  const V = step(ctx, at(1, 10), { money: 0 });
  indebted(ctx);
  LU.bond.sign(V);
  const s = S(ctx);
  const hurt = [];
  const news = [];
  LU.events.on('body:hurt', (e) => hurt.push(e.src));
  LU.events.on('news:item', (e) => news.push(e.key));
  s.call = LU.state.core().day;
  const out = LU.bond.board(V);
  assert.ok(out.hurt && out.lost && out.cut);
  assert.ok(hurt.includes('sea'));
  assert.ok(news.includes('news.bond.lost'));
  assert.equal(V.trauma, LU.bond.RULE.voyage.trauma + LU.bond.RULE.voyage.lostTrauma);

  // 마지막 항해로 빚이 0 밑이 됨
  s.sea = null;
  s.call = LU.state.core().day;
  s.debt = 100;
  fix(LU, 0.99);
  const free = [];
  LU.events.on('bond:free', () => free.push(1));
  const r = LU.bond.board(V);
  assert.ok(r.free);
  assert.equal(free.length, 1);
  assert.equal(s.on, false);
  assert.ok(!LU.conditions.has('bondBound'));
});

test('배를 놓치면 위약금이 붙고, 두 번째부터 맞으며, 세 번째에는 오르카가 남은 빚 전부로 소송을 건다', () => {
  const ctx = calm();
  const { LU } = ctx;
  fix(LU, 0.5);
  let V = step(ctx, at(1, 10), { money: 0 });
  indebted(ctx);
  LU.bond.sign(V);
  const s = S(ctx);
  const beat = [];
  const sued = [];
  LU.events.on('city:assaulted', (e) => beat.push(e.why));
  LU.events.on('corp:sued', (e) => sued.push(e));
  const debt = s.debt;
  const fee = Math.round((LU.bond.RULE.miss.fee * LU.pay.level()) / 100) * 100;
  // 첫 배를 놓침
  const d0 = LU.state.core().day - 1;
  V = step(ctx, at(s.call - d0 + 4, 10));
  assert.equal(s.missed, 1);
  assert.equal(s.debt, debt + fee);
  assert.equal(beat.length, 0);
  // 끝까지 놓침(한 번에 몇 달을 건너뛰어도 한 번에 센다)
  V = step(ctx, at(s.call - d0 + 200, 10));
  assert.equal(s.missed, 3);
  assert.ok(beat.includes('bond'));
  assert.equal(sued.length, 1);
  assert.equal(sued[0].creditor, 'corp_orca');
  assert.equal(s.on, false);
  assert.ok(LU.state.sys('law').cases.some((c) => c.creditor === 'corp_orca'), '법이 민사 사건으로');
});

test('일찍 한 번에 갚으면 위약금을 더 내고, 이름을 바꾸면 절반은 오르카가 놓치고 아니면 기업의 눈이 오른다', () => {
  const ctx = calm();
  const { LU } = ctx;
  fix(LU, 0.99);
  const V = step(ctx, at(1, 10), { money: 0 });
  indebted(ctx);
  LU.bond.sign(V);
  const s = S(ctx);
  const p = LU.bond.buyoutPrice();
  assert.equal(p, s.debt + Math.round((LU.bond.RULE.early.fee * LU.pay.level()) / 100) * 100);
  V.money = p + 1000;
  LU.actions.run('bondOpen', null, V, NOW(MON, 10));
  const b = rows(LU, 'Office Lobby', V, NOW(MON, 10)).find((a) => a.id === 'bondBuyout');
  assert.equal(b.label, 'bond.act.buyoutEarly');
  assert.ok(!b.disabled);
  assert.ok(LU.actions.run('bondBuyout', null, V, NOW(MON, 10)));
  assert.equal(V.money, 1000);
  assert.equal(s.on, false);

  // 다시 계약하고 이름을 바꿈: 놓치지 않음
  LU.med.bill(800000, 'emergency');
  assert.ok(LU.bond.sign(V));
  const crossed = [];
  LU.events.on('corp:crossed', (e) => crossed.push(e));
  LU.events.emit('identity:changed', { kind: 'wash', gen: 2, q: 0.6 });
  assert.equal(s.on, true);
  assert.equal(crossed[0].corp, 'orca');
  fix(LU, 0);
  LU.events.emit('identity:changed', { kind: 'wash', gen: 3, q: 0.6 });
  assert.equal(s.on, false);
});
