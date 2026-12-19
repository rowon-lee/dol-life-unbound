import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

// 임상시험 알바. 시작일은 토요일 07:00, 2일째 = 월요일
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, trauma: 0, traumamax: 5000, drunk: 0 };
const wd = (d) => ((d - 2) % 7 + 1) % 7 + 1;
const NOW = (d, hour) => ({ day: d, dayIndex: d, hour, minuteOfDay: hour * 60, weekDay: wd(d) });

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  ctx.LU.city.RULE.mugRate = 0;
  ctx.LU.rescue.RULE.off = true;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('trial');
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  ctx.LU.conditions.apply('graduate', { severity: 1, src: 'education' });
  return V;
}
const has = (LU, id) => LU.conditions.has(id);
const rows = (LU, V, now) => LU.actions.available('LU Clinic', V, now, '').filter((a) => /^trial/.test(a.id || a.label || ''));
const row = (LU, V, now, id, arg) => rows(LU, V, now).find((a) => a.id === id && (arg == null || a.arg === arg));
/** 굴림을 차례대로 돌려준다 */
const rolls = (LU, list) => {
  let i = 0;
  LU.trial.rand = () => (i < list.length ? list[i++] : 0.99);
};

test('학생·밤에는 못 하고, 채혈은 돈과 피로를 주고 14일 쉬어야 하며, 죽지 않는 몸이면 병원 기록이 남는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 12), { money: 0 });
  LU.conditions.remove('graduate');
  LU.actions.run('trialOpen', null, V, NOW(2, 12));
  assert.equal(row(LU, V, NOW(2, 12), 'trialJoin', 'blood').disabled, 'trial.why.student');
  LU.conditions.apply('graduate', { severity: 1, src: 'education' });
  assert.equal(row(LU, V, NOW(2, 12), 'trialJoin', 'blood').disabled, undefined);
  assert.equal(row(LU, V, NOW(2, 20), 'trialJoin', 'blood').disabled, 'trial.why.closed');
  assert.equal(row(LU, V, NOW(1, 12), 'trialJoin', 'blood').disabled, 'trial.why.closed', '일요일은 닫음');
  assert.ok(row(LU, V, NOW(2, 12), 'trialJoin', 'stay').wiki.includes('LU.trial.discharge()'), '병동 시험은 <<pass>> 뒤 나온다');

  LU.state.sys('undying').undying = true;
  const rec = LU.state.sys('undying').records;
  const r = LU.trial.enroll('blood', V, NOW(2, 12));
  assert.ok(r && r.pay > 0);
  assert.ok(V.money >= r.pay, '돈이 들어옴');
  assert.equal(V.tiredness, LU.trial.RULE.studies.blood.tired);
  assert.equal(LU.state.sys('undying').records, rec + 1, '검사한 피가 기록으로 남는다');
  const b = LU.trial.blocked('blood', V, NOW(2, 13));
  assert.equal(b.key, 'trial.why.gap');
  assert.equal(b.vars.days, 14);
  assert.equal(LU.trial.blocked('stay', V, NOW(2, 13)), null, '채혈은 다른 시험의 쉬는 기간에 안 셈');
});

test('선별 검사: 술·약 의존·간 병이면 떨어지고, 술이 돌거나 거리 약이 돌면 오늘은 안 받는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 12));
  LU.conditions.apply('alcDep', { severity: 0.5, src: 'drink' });
  assert.equal(LU.trial.blocked('drug', V, NOW(2, 12)).key, 'trial.why.unfit');
  LU.conditions.remove('alcDep');
  LU.conditions.apply('tipsy', { severity: 1, src: 'drink' });
  assert.equal(LU.trial.blocked('drug', V, NOW(2, 12)).key, 'trial.why.dirty');
  LU.conditions.remove('tipsy');
  LU.conditions.apply('drug_calm', { severity: 1, src: 'drugs' });
  assert.equal(LU.trial.blocked('drug', V, NOW(2, 12)).key, 'trial.why.dirty');
  LU.conditions.remove('drug_calm');
  assert.equal(LU.trial.blocked('drug', V, NOW(2, 12)), null);
});

test('입원 시험: 병동에서 먹고 자고, 나오면 돈과 들어갈 때 정해진 부작용, 30일 쉬기', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 10), { money: 0 });
  V.hunger = 1500;
  rolls(LU, [0.9, 0.05, 0.3]); // 진짜 약, 중간 부작용, 발진
  const r = LU.trial.enroll('stay', V, NOW(2, 10));
  assert.equal(r.placebo, false);
  assert.ok(has(LU, 'trialWard'));
  assert.equal(V.hunger, 0, '들어갈 때 배고픔을 비움');
  assert.equal(S(ctx).cur.side, 'mod');
  assert.equal(LU.trial.blocked('blood', V, NOW(2, 11)).key, 'trial.why.busy');
  // 사흘 흐른 뒤 나온다
  step(ctx, at(5, 9, 30));
  V.tiredness = 1800;
  const out = LU.trial.discharge(V);
  assert.ok(out, '나오면서 끝남');
  assert.equal(V.tiredness, 0, '나올 때 피로를 비움');
  assert.ok(V.money >= LU.pay.price(LU.trial.RULE.studies.stay.pay) - 100);
  assert.ok(has(LU, 'trialRash'));
  assert.equal(S(ctx).cur, null);
  step(ctx, at(5, 11));
  assert.ok(!has(LU, 'trialWard'), '병동 상태는 기한에 풀림');
  assert.equal(S(ctx).count, 1);
  assert.equal(LU.trial.blocked('drug', V, NOW(5, 11)).key, 'trial.why.gap');
  assert.equal(LU.trial.discharge(V), null, '두 번 받지 않음');
});

test('입원 시험을 나오는 링크를 안 거쳐도 정산이 끝내 준다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 10), { money: 0 });
  rolls(LU, [0.1]); // 가짜 약
  assert.equal(LU.trial.enroll('stay', V, NOW(2, 10)).placebo, true);
  step(ctx, at(6, 10));
  assert.equal(S(ctx).cur, null);
  assert.equal(S(ctx).count, 1);
  assert.ok(V.money > 0);
  assert.ok(!has(LU, 'trialRash') && !has(LU, 'trialLiver') && !has(LU, 'trialNausea'), '가짜 약은 부작용 없음');
});

test('외래 시험: 검진 세 번이면 다 받고, 검진에 술이 나오면 탈락, 빠뜨리면 탈락 + 검사비 소송', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = step(ctx, at(2, 10), { money: 0 });
  rolls(LU, [0.1]); // 가짜 약: 부작용 굴림 없음
  LU.trial.enroll('drug', V, NOW(2, 10));
  assert.equal(LU.trial.visitDue(), -1);
  assert.ok(rows(LU, V, NOW(2, 11)).some((a) => a.label === 'trial.nextVisit'));
  const total = Math.round(LU.pay.price(LU.trial.RULE.studies.drug.pay) / 100) * 100;
  for (const d of [6, 11, 16]) {
    V = step(ctx, at(d, 10));
    assert.ok(row(LU, V, NOW(d, 10), 'trialVisit'), d + '일째 검진 줄');
    const r = LU.actions.run('trialVisit', null, V, NOW(d, 10));
    assert.ok(r, d + '일째 검진');
  }
  assert.equal(S(ctx).cur, null);
  assert.ok(Math.abs(V.money - total) <= total * 0.01, '모두 합쳐 약속한 돈(물가만큼)');

  // 술이 나오면 탈락
  const c2 = calm();
  let V2 = step(c2, at(2, 10), { money: 0 });
  rolls(c2.LU, [0.1]);
  c2.LU.trial.enroll('drug', V2, NOW(2, 10));
  V2 = step(c2, at(6, 10));
  c2.LU.trial.visit(V2, NOW(6, 10));
  V2 = step(c2, at(11, 10));
  c2.LU.conditions.apply('drunkNow', { severity: 1, src: 'drink' });
  const r2 = c2.LU.trial.visit(V2, NOW(11, 10));
  assert.equal(r2.result, 'dirty');
  assert.equal(c2.LU.state.sys('trial').cur, null);

  // 빠뜨리면 소송
  const c3 = calm();
  const sued = [];
  c3.LU.events.on('corp:sued', (e) => sued.push(e));
  step(c3, at(2, 10), { money: 0 });
  rolls(c3.LU, [0.1]);
  c3.LU.trial.enroll('drug', c3.State.variables, NOW(2, 10));
  step(c3, at(9, 10));
  assert.equal(c3.LU.state.sys('trial').cur, null, '검진 날이 지나면 탈락');
  assert.equal(sued.length, 1);
  assert.equal(sued[0].creditor, 'corp_argent');
});

test('심한 부작용: 응급 청구서(회사는 안 냄)·입원, 15%는 면역이 영구로 망가짐, 외래는 그날로 끝', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 10), { money: 0 });
  const bills = LU.state.sys('med').bills.length;
  rolls(LU, [0.9, 0.01, 0.1, 0]); // 진짜 약, 심함, 면역 망가짐, 입원 2일
  LU.trial.enroll('first', V, NOW(2, 10));
  step(ctx, at(7, 10));
  LU.trial.discharge(V);
  assert.equal(LU.state.sys('med').bills.length, bills + 1);
  assert.equal(LU.state.sys('med').bills.at(-1).why, 'trial');
  assert.ok(has(LU, 'trialScar'));
  step(ctx, at(72, 10));
  assert.equal(LU.trial.blocked('first', V, NOW(72, 10)).key, 'trial.why.worn', '면역이 망가진 몸은 첫 투여에서 안 받음');

  // 외래에서 심하면 그날로 끝
  const c2 = calm();
  step(c2, at(2, 10), { money: 0 });
  rolls(c2.LU, [0.9, 0]); // 진짜 약, 이후 첫 정산에서 심함
  c2.LU.trial.enroll('drug', c2.State.variables, NOW(2, 10));
  step(c2, at(3, 10));
  assert.equal(c2.LU.state.sys('trial').cur, null);
  assert.ok(c2.LU.state.sys('med').bills.some((b) => b.why === 'trial'));
});

test('몸 부담: 시험이 쌓이면 trialWorn, 다섯 번 넘으면 첫 투여 거절, 1년 쉬면 빠짐', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 10));
  S(ctx).load = 6;
  S(ctx).count = 5;
  LU.trial.sync();
  assert.ok(has(LU, 'trialWorn'));
  assert.equal(LU.trial.blocked('first', V, NOW(2, 10)).key, 'trial.why.worn');
  assert.equal(LU.trial.blocked('stay', V, NOW(2, 10)), null, '부담이 반을 안 넘으면 다른 시험은 받음');
  S(ctx).load = 9;
  LU.trial.sync();
  assert.equal(LU.trial.blocked('stay', V, NOW(2, 10)).key, 'trial.why.worn');
  step(ctx, at(2 + 730, 10));
  assert.ok(!has(LU, 'trialWorn'), '2년 쉬면 빠짐');
});
