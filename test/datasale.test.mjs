import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

// 내 정보 팔기. 시작일은 토요일 07:00
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, traumamax: 5000, drunk: 0 };
const MON = 2;
const SUN = 1;
const NOW = (d, hour, weekDay = MON) => ({ day: d, dayIndex: d, hour, minuteOfDay: hour * 60, weekDay });

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  ctx.LU.city.RULE.mugRate = 0;
  ctx.LU.rescue.RULE.off = true;
  ctx.LU.datasale.RULE.breach.odds = 0;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('datasale');
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
function seq(LU, xs) {
  const q = xs.slice();
  LU.datasale.rand = () => (q.length ? q.shift() : 0.99);
}
const rows = (LU, p, V, now) => LU.actions.available(p, V, now).filter((a) => /^ds[A-Z]/.test(a.id || ''));
const row = (LU, p, V, now, id, arg) => rows(LU, p, V, now).find((a) => a.id === id && (arg == null || a.arg === arg));

test('집에서 휴대폰으로 기록을 팔면 돈이 들어오고 상태·노출이 남는다, 다시 팔기는 90일 뒤 반값', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = step(ctx, at(1, 10), { money: 0 });
  assert.equal(rows(LU, 'Bedroom', V, NOW(1, 10)).length, 1, '접힌 줄 하나');
  LU.actions.run('dsOpen', null, V, NOW(1, 10));
  const r = rows(LU, 'Bedroom', V, NOW(1, 10));
  assert.ok(r.some((a) => a.id === 'dsSell' && a.arg === 'loc' && !a.disabled));
  assert.ok(!r.some((a) => a.arg === 'neural'), '신경 포트가 없으면 뇌파 줄은 안 보임');
  assert.equal(rows(LU, 'Docks', V, NOW(1, 10)).length, 0, '집이 아니면 없음');

  const out = LU.datasale.sell('loc', V);
  assert.equal(out.pay, Math.round(4000 * LU.pay.level() / 100) * 100);
  assert.equal(V.money, out.pay, '계좌가 없으면 현금');
  assert.ok(LU.conditions.has('dataLoc'));
  assert.ok(LU.mod.value('econ.priceMul', 1) > 1, '가게 값이 오름');
  assert.ok(LU.mod.value('surv.cover', 1) > 1, '카메라에 더 잘 찍힘');
  assert.equal(S(ctx).exposure, 5);
  assert.equal(LU.datasale.blocked('loc'), 'datasale.why.recent');
  assert.equal(row(LU, 'Bedroom', V, NOW(1, 10), 'dsSell', 'loc').disabledVars.days, 90);

  V = step(ctx, at(92, 10));
  LU.conditions.remove('noPhone'); // 석 달이면 휴대폰이 닳아 고장 날 수 있다
  assert.equal(LU.datasale.blocked('loc'), null);
  assert.equal(LU.datasale.price('loc'), Math.round(4000 * LU.pay.level() * 0.5 / 100) * 100, '1년 안에 다시 팔면 반값');
  assert.ok(S(ctx).exposure < 5, '노출이 식음');

  LU.conditions.apply('noPhone', { severity: 1, src: 'test' });
  assert.equal(rows(LU, 'Bedroom', V, NOW(92, 10)).length, 0, '휴대폰이 없으면 없음');
  assert.equal(LU.datasale.blocked('buy'), 'datasale.why.phone');
});

test('연락처는 사람들을 멀어지게 하고, 건강 기록은 구조 구독료와 채용에, 뇌파는 넷 감시국에 닿는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(1, 10), { money: 0 });
  const soc = LU.state.sys('social');
  soc.people.push({ id: 'p_test', g: 'm', bond: 50, rel: null, t: 'warm' });
  const p = soc.people.at(-1);
  assert.ok(LU.datasale.sell('contacts', V));
  assert.equal(p.bond, 46);

  const hire = LU.mod.value('career.hire', 0);
  assert.ok(LU.datasale.sell('health', V));
  assert.equal(LU.mod.value('rescue.fee', 1), 1.25);
  assert.ok(LU.mod.value('career.hire', 0) < hire);

  assert.equal(LU.datasale.blocked('neural'), 'datasale.why.port');
  LU.conditions.apply('cw_port', { severity: 1, src: 'test' });
  const w0 = LU.state.sys('net').watch || 0;
  assert.ok(LU.datasale.sell('neural', V));
  assert.equal(LU.state.sys('net').watch, w0 + 10);
  assert.ok(LU.mod.value('street.hack', 0) < 0);
  assert.equal(LU.datasale.blocked('neural'), 'datasale.why.once', '영구 기록은 한 번만');

  assert.ok(LU.datasale.sell('face', V));
  assert.ok(LU.mod.value('surv.cover', 1) >= 1.25);
  assert.equal(S(ctx).exposure, 8 + 10 + 20 + 15);
});

test('노출이 있으면 유출이 터진다: 신용점수가 깎이고 피싱이면 현금을 잃는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = step(ctx, at(1, 10), { money: 0 });
  LU.datasale.sell('face', V);
  V.money = 100000;
  const score = LU.state.sys('economy').credit.score;
  LU.datasale.RULE.breach.odds = 1;
  S(ctx).exposure = 100;
  seq(LU, [0, 0, 1]); // 유출 · 피싱 · 30%
  V = step(ctx, at(2, 10), { money: 100000 });
  assert.equal(LU.state.sys('economy').credit.score, score - 40);
  assert.equal(V.money, 70000, '지갑 30%');
  assert.equal(S(ctx).breaches, 1);
  assert.ok(LU.state.sys('mind').memories.some((m) => m.add < 0));
});

test('계속 공유는 28일마다 판 기록 수만큼 돈을 주고 판 상태를 이어 간다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = step(ctx, at(1, 10), { money: 0 });
  LU.datasale.sell('loc', V);
  LU.datasale.sell('buy', V);
  assert.equal(LU.datasale.toggleShare(), true);
  const exp = S(ctx).exposure;
  V.money = 0;
  V = step(ctx, at(30, 10), { money: 0 });
  assert.equal(V.money, Math.round(1200 * LU.pay.level()) * 2);
  assert.ok(S(ctx).exposure > exp * Math.exp(-29 / 365), '공유가 노출을 올림');
  V = step(ctx, at(400, 10), { money: 0 });
  assert.ok(LU.conditions.has('dataLoc'), '공유하는 동안 안 풀림');
  assert.equal(LU.datasale.toggleShare(), false);
});

test('시청 삭제 요청: 평일 9~17시, 28일에 한 번, 되면 영구가 아닌 기록만 지워짐', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = step(ctx, at(1, 10), { money: 0 });
  assert.equal(rows(LU, 'Town Hall', V, NOW(1, 10)).length, 0, '판 게 없으면 안 보임');
  LU.datasale.sell('loc', V);
  LU.datasale.sell('face', V);
  V.money = 100000;
  assert.equal(row(LU, 'Town Hall', V, NOW(1, 10, SUN), 'dsErase').disabled, 'datasale.why.hall');
  assert.equal(row(LU, 'Town Hall', V, NOW(1, 18), 'dsErase').disabled, 'datasale.why.hall');
  assert.ok(!row(LU, 'Town Hall', V, NOW(1, 10), 'dsErase').disabled);

  seq(LU, [0.99]); // 거절
  let r = LU.datasale.erase(V, NOW(1, 10));
  assert.ok(r && !r.ok);
  assert.equal(V.money, 100000 - LU.pay.price(15000), '거절돼도 수수료는 냄');
  assert.equal(LU.datasale.eraseBlocked(V, NOW(1, 10)), 'datasale.why.erased');

  V = step(ctx, at(30, 10), { money: 100000 });
  seq(LU, [0]);
  const exp = S(ctx).exposure;
  r = LU.datasale.erase(V, NOW(30, 10));
  assert.ok(r.ok && r.kept);
  assert.ok(!LU.conditions.has('dataLoc'));
  assert.ok(LU.conditions.has('dataFace'), '얼굴은 못 지움');
  assert.equal(S(ctx).exposure, Math.round((exp / 2) * 10) / 10);
});

test('이름을 바꾸면 노출이 반, 죽지 않는 몸은 건강 기록이 병원 기록으로 남는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(1, 10), { money: 0 });
  const u = LU.state.sys('undying');
  u.undying = true;
  const rec = u.records || 0;
  LU.datasale.sell('health', V);
  assert.equal(u.records, rec + 1);
  LU.events.emit('identity:changed', { kind: 'wash' });
  assert.equal(S(ctx).exposure, 5);
});
