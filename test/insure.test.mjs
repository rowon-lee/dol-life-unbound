import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

// 의료 보험 구독. 시작일은 토요일 07:00 (2일째 = 월요일)
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, traumamax: 5000, drunk: 0 };
const NOW = (d, hour) => ({ day: d, dayIndex: d, hour, minuteOfDay: hour * 60, weekDay: ((6 + d) % 7) + 1 });
const MON = 2;

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  ctx.LU.city.RULE.mugRate = 0;
  ctx.LU.rescue.RULE.off = true;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('insure');
const M = (ctx) => ctx.LU.state.sys('med');
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
const rows = (LU, p, V, now) => LU.actions.available(p, V, now, '').filter((a) => /^ins[A-Z]/.test(a.id || ''));
const fix = (LU, x) => {
  LU.insure.rand = () => x;
};

test('창구는 병원 로비에서 평일 낮에만 열고, 가입하면 보험료가 나가며 면책 기간 안 청구서는 거절된다', () => {
  const ctx = calm();
  const { LU } = ctx;
  fix(LU, 0.99);
  const V = step(ctx, at(1, 10), { money: 10000000 });
  assert.equal(rows(LU, 'Hospital Foyer', V, NOW(1, 10)).length, 0, '일요일은 닫힘');
  assert.equal(rows(LU, 'Hospital Foyer', V, NOW(MON, 20)).length, 0, '저녁은 닫힘');
  LU.actions.run('insDesk', null, V, NOW(MON, 10));
  const r = rows(LU, 'Hospital Foyer', V, NOW(MON, 10));
  assert.ok(['basic', 'standard', 'gold'].every((p) => r.some((a) => a.id === 'insJoin' && a.arg === p)));

  const money = V.money;
  const price = LU.insure.price('standard');
  assert.ok(LU.actions.run('insJoin', 'standard', V, NOW(MON, 10)));
  assert.equal(S(ctx).plan, 'standard');
  assert.equal(V.money, money - price);
  assert.ok(LU.conditions.has('insured'));

  // 면책 기간 안에 나온 청구서
  const b = LU.med.bill(500000, 'emergency');
  assert.equal(S(ctx).claims.length, 1);
  assert.equal(S(ctx).claims[0].n, b.n);
  step(ctx, at(MON + 30, 10), { money: 10000000 });
  const bb = M(ctx).bills.find((x) => x.n === b.n);
  assert.equal(bb.amount, bb.base + bb.fees, '면책 기간이라 한 푼도 안 냄');
  assert.equal(S(ctx).sur, 1);
});

test('면책 기간이 지나면 자기부담금을 뺀 몫을 병원 청구서에서 깎고, 이미 낸 청구서는 돈으로 돌려주며, 받을 때마다 보험료가 오른다', () => {
  const ctx = calm();
  const { LU } = ctx;
  fix(LU, 0.99);
  let V = step(ctx, at(MON, 10), { money: 10000000 });
  LU.insure.join('standard', V);
  V = step(ctx, at(MON + 31, 10), { money: 10000000 });
  const before = LU.insure.price('standard');
  const b = LU.med.bill(500000, 'emergency');
  V = step(ctx, at(MON + 31 + 29, 10), { money: 10000000 });
  const P = LU.insure.PLANS.standard;
  const pay = Math.round((500000 - LU.insure.deductOf('standard')) * P.share);
  const left = M(ctx).bills.find((x) => x.n === b.n);
  assert.equal(left.amount, left.base + left.fees - pay, '보험사 몫만큼 깎임');
  assert.ok(LU.med.payBill(left.n, V));
  assert.ok(S(ctx).sur > 1);
  assert.ok(LU.insure.price('standard') > before, '보험료 오름');

  // 이미 낸 청구서
  const b2 = LU.med.bill(200000, 'emergency');
  assert.ok(LU.med.payBill(b2.n, V));
  const cash = V.money;
  step(ctx, at(MON + 31 + 29 + 29, 10), { money: cash });
  const got = ctx.State.variables.money - cash + LU.insure.price('standard');
  assert.ok(got > 100000, '돈으로 돌려받음');

  // 자기부담금보다 적은 청구
  const b3 = LU.med.bill(5000, 'clinic');
  step(ctx, at(MON + 31 + 29 + 29 + 29, 10), { money: 10000000 });
  const l3 = M(ctx).bills.find((x) => x.n === b3.n);
  assert.equal(l3.amount, l3.base + l3.fees, '자기부담금 밑');
});

test('기존 질환은 그 갈래 청구를 안 받고, 숨기고 들면 들켰을 때 계약이 무효가 되며 받은 돈을 병원이 다시 청구한다', () => {
  const ctx = calm();
  const { LU } = ctx;
  fix(LU, 0.99);
  let V = step(ctx, at(MON, 10), { money: 10000000 });
  LU.conditions.apply('copd', { severity: 1, src: 'air' });
  assert.deepEqual([...LU.insure.preNow()], ['lung']);
  LU.actions.run('insDesk', null, V, NOW(MON, 10));
  assert.ok(rows(LU, 'Hospital Foyer', V, NOW(MON, 10)).some((a) => a.id === 'insHide'));
  LU.insure.join('gold', V);
  assert.deepEqual([...S(ctx).excl], ['lung']);
  V = step(ctx, at(MON + 31, 10), { money: 10000000 });
  const b = LU.med.bill(800000, 'lung');
  step(ctx, at(MON + 31 + 29, 10), { money: 10000000 });
  const lb = M(ctx).bills.find((x) => x.n === b.n);
  assert.equal(lb.amount, lb.base + lb.fees, '폐 청구는 거절');

  // 숨기고 든 사람
  const c2 = calm();
  fix(c2.LU, 0.99);
  V = step(c2, at(MON, 10), { money: 10000000 });
  c2.LU.conditions.apply('copd', { severity: 1, src: 'air' });
  c2.LU.insure.join('gold', V, true);
  assert.deepEqual([...S(c2).hid], ['lung']);
  assert.equal(S(c2).excl.length, 0);
  V = step(c2, at(MON + 31, 10), { money: 10000000 });
  const e = c2.LU.med.bill(400000, 'emergency');
  V = step(c2, at(MON + 31 + 29, 10), { money: 10000000 });
  const got = S(c2).got;
  assert.ok(got > 0, '다른 청구는 받음');
  fix(c2.LU, 0);
  c2.LU.med.bill(800000, 'lung');
  step(c2, at(MON + 31 + 29 + 15, 10), { money: 10000000 });
  assert.equal(S(c2).plan, null, '계약 무효');
  assert.ok(S(c2).ban > c2.LU.state.core().day);
  const back = M(c2).bills.find((x) => x.why === 'insureBack');
  assert.ok(back && back.amount === got, '받은 돈을 다시 청구');
  assert.equal(c2.LU.insure.joinBlocked('basic', V), 'insure.why.banned');
  assert.ok(e);
});

test('서류 거절은 한 번 이의를 낼 수 있고, 보험료를 못 내면 14일 뒤 계약이 끝난다', () => {
  const ctx = calm();
  const { LU } = ctx;
  fix(LU, 0.99);
  let V = step(ctx, at(MON, 10), { money: 10000000 });
  LU.insure.join('basic', V);
  V = step(ctx, at(MON + 31, 10), { money: 10000000 });
  fix(LU, 0); // 서류 거절(심사 14일)
  LU.med.bill(600000, 'emergency');
  V = step(ctx, at(MON + 31 + 15, 10), { money: 10000000 });
  const c = S(ctx).claims.find((x) => x.reason === 'paper');
  assert.ok(c, '서류 거절');
  LU.actions.run('insDesk', null, V, NOW(MON + 31 + 15, 10));
  const day = LU.state.core().day;
  const wd = ((6 + day) % 7) + 1;
  const now = { day, dayIndex: day, hour: 10, minuteOfDay: 600, weekDay: wd >= 2 && wd <= 6 ? wd : 3 };
  assert.ok(rows(LU, 'Hospital Foyer', V, now).some((a) => a.id === 'insAppeal'));
  assert.ok(LU.actions.run('insAppeal', 0, V, now));
  fix(LU, 0.1); // 이의가 받아들여짐
  step(ctx, at(MON + 31 + 15 + 15, 10), { money: 10000000 });
  assert.equal(c.state, 'paid');
  assert.equal(LU.insure.appealable().length, 0);

  // 보험료를 못 냄
  step(ctx, at(MON + 31 + 15 + 15 + 30, 10), { money: 0 });
  assert.ok(S(ctx).late != null);
  assert.ok(!LU.conditions.has('insured'), '보장이 멈춤');
  step(ctx, at(MON + 31 + 15 + 15 + 30 + 16, 10), { money: 0 });
  assert.equal(S(ctx).plan, null);
});

test('뒷골목 가짜 영수증은 들키지 않으면 돈이 나오고, 들키면 계약 무효·보험 사기로 기소된다', () => {
  const ctx = calm();
  const { LU } = ctx;
  fix(LU, 0.99);
  let V = step(ctx, at(MON, 10), { money: 10000000 });
  LU.insure.join('gold', V);
  assert.equal(LU.insure.fakeBlocked(V), 'insure.why.wait');
  V = step(ctx, at(MON + 31, 22), { money: 10000000 });
  const r = rows(LU, 'LU Backroom', V, NOW(MON + 31, 22));
  assert.ok(r.some((a) => a.id === 'insFake' && !a.disabled));
  assert.equal(rows(LU, 'LU Backroom', V, NOW(MON + 31, 12)).length, 0, '낮에는 없음');
  const cash = V.money;
  assert.ok(LU.actions.run('insFake', null, V, NOW(MON + 31, 22)));
  assert.equal(V.money, cash - Math.round(LU.pay.level() * LU.insure.RULE.fake.cost / 100) * 100);
  assert.equal(LU.insure.fakeBlocked(V), 'insure.why.fakeSoon');
  const m = V.money;
  V = step(ctx, at(MON + 31 + 29, 22), { money: m });
  assert.ok(V.money > m, '보험금이 현금으로');

  const c2 = calm();
  fix(c2.LU, 0.99);
  let charge = null;
  c2.LU.events.on('insure:charge', (e) => (charge = e));
  V = step(c2, at(MON, 10), { money: 10000000 });
  c2.LU.insure.join('gold', V);
  V = step(c2, at(MON + 31, 22), { money: 10000000 });
  fix(c2.LU, 0);
  c2.LU.insure.fake(V);
  step(c2, at(MON + 31 + 15, 22), { money: 10000000 });
  assert.equal(charge.why, 'insure_fraud');
  assert.equal(S(c2).plan, null);
  const law = c2.LU.state.sys('law');
  assert.equal(law.cases[law.cases.length - 1].why, 'insure_fraud');
});

test('이름을 바꾸거나 연구소에 끌려가면 계약이 끝난다', () => {
  const ctx = calm();
  const { LU } = ctx;
  fix(LU, 0.99);
  const V = step(ctx, at(MON, 10), { money: 10000000 });
  LU.insure.join('basic', V);
  LU.events.emit('identity:changed', { kind: 'wash' });
  assert.equal(S(ctx).plan, null);
  LU.insure.join('basic', V);
  LU.events.emit('lab:taken', {});
  assert.equal(S(ctx).plan, null);
});
