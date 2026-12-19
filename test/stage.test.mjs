import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

// 공연·클럽. 시작일은 토요일 07:00
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 10000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, trauma: 0, traumamax: 5000, drunk: 0 };
const NOW = (hour, weekDay) => ({ day: 2, dayIndex: 2, hour, minuteOfDay: hour * 60, weekDay });
const MON = 2;
const FRI = 6;
const STREETS = '<a data-passage="Cliff Street">x</a><a data-passage="Wolf Street">y</a>';

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  ctx.LU.city.RULE.mugRate = 0;
  ctx.LU.rescue.RULE.off = true;
  ctx.LU.stage.RULE.label.odds = 0;
  ctx.LU.stage.RULE.stalker.odds = 0;
  ctx.LU.stage.RULE.scandal.odds = 0;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('stage');
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
const rows = (LU, p, V, now) => LU.actions.available(p, V, now, STREETS + '<a data-passage="Barb Street">z</a>');
const row = (LU, p, V, now, id) => rows(LU, p, V, now).find((a) => a.id === id || a.label === id);
/** 공연가 2등급 */
const performer = (LU) => (LU.state.sys('role').xp.performer = 80);

test('버스킹: 하이 거리 낮에만, 하루 한 번, 팁은 현금, 이름값과 공연가 경험', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 12), { money: 0 });
  assert.equal(rows(LU, 'High Street', V, NOW(22, MON)).filter((a) => a.id === 'stageBusk').length, 0, '밤엔 안 보임');
  assert.equal(row(LU, 'High Street', V, NOW(12, MON), 'stageBusk').disabled, undefined);
  LU.stage.rand = () => 0.5;
  const r = LU.actions.run('stageBusk', null, V, NOW(12, MON));
  assert.ok(/^stage\.done\.busk\./.test(r.key));
  assert.ok(V.money > 0, '팁');
  assert.ok(S(ctx).fame > 0);
  assert.ok((LU.state.sys('role').xp.performer || 0) > 0, '공연가 경험');
  assert.equal(row(LU, 'High Street', V, NOW(13, MON), 'stageBusk').disabled, 'stage.why.today');
});

test('클럽: 22~5시, 오픈 마이크는 월~목, 괜찮은 무대 두 번이면 정기 공연 자리', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 22), { money: 100000 });
  assert.equal(row(LU, 'Connudatus Street', V, NOW(22, MON), 'stage.go').to, 'LU Club');
  assert.equal(row(LU, 'Connudatus Street', V, NOW(12, MON), 'stage.go').disabled, 'stage.why.closed');
  assert.ok(rows(LU, 'LU Club', V, NOW(12, MON)).some((a) => a.label === 'stage.clubClosed'));
  assert.equal(row(LU, 'LU Club', V, NOW(23, FRI), 'stageMic').disabled, 'stage.why.micDays');
  assert.ok(row(LU, 'LU Club', V, NOW(23, MON), 'stage.notBooked'));
  performer(LU);
  S(ctx).fame = 12;
  LU.stage.rand = () => 0.99;
  LU.actions.run('stageMic', null, V, NOW(23, MON));
  assert.equal(S(ctx).good, 1);
  assert.equal(S(ctx).booked, false);
  assert.equal(row(LU, 'LU Club', V, NOW(23, MON), 'stageMic').disabled, 'stage.why.today');
  S(ctx).done.mic = -1;
  const r = LU.actions.run('stageMic', null, V, NOW(23, MON));
  assert.ok(r.vars.text.indexOf(LU.t('stage.done.booked')) >= 0);
  assert.equal(S(ctx).booked, true);
  assert.equal(row(LU, 'LU Club', V, NOW(23, MON), 'stageGig').disabled, 'stage.why.gigDays');
  assert.equal(row(LU, 'LU Club', V, NOW(23, FRI), 'stageGig').disabled, undefined);
});

test('정기 공연: 출연료, 망치면 이름값이 떨어지고 자리를 잃을 수 있음', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 23), { money: 0 });
  performer(LU);
  S(ctx).booked = true;
  S(ctx).fame = 20;
  LU.stage.rand = () => 0.99;
  const r = LU.actions.run('stageGig', null, V, NOW(23, FRI));
  assert.equal(r.key, 'stage.after');
  assert.ok(V.money > 6000, '출연료 ' + V.money);
  assert.ok(S(ctx).fame > 20);
  // 망침
  S(ctx).done.gig = -1;
  const fame = S(ctx).fame;
  LU.stage.rand = () => 0;
  V.stress = 9000;
  LU.actions.run('stageGig', null, V, NOW(23, FRI));
  assert.ok(S(ctx).fame < fame, '이름값 하락');
  assert.equal(S(ctx).booked, false, 'rand 0이면 자리를 잃음');
});

test('기업을 까는 노래: 기업의 눈·거리 평판, 클럽이 무대를 끊을 수 있음', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 23));
  performer(LU);
  S(ctx).booked = true;
  S(ctx).fame = 30;
  let crossed = null;
  LU.events.on('corp:crossed', (e) => (crossed = e));
  const rep = LU.state.sys('street').rep;
  LU.stage.rand = () => 0;
  const r = LU.actions.run('stageProtest', null, V, NOW(23, FRI));
  assert.ok(r.vars.text.length > 0);
  assert.equal(crossed && crossed.corp, LU.stage.target());
  assert.ok(LU.state.sys('street').rep > rep, '거리 평판');
  assert.equal(S(ctx).booked, false);
  assert.ok(S(ctx).ban > LU.state.core().day);
  assert.equal(row(LU, 'LU Club', V, NOW(23, FRI), 'stageGig').disabled, 'stage.why.notBooked');
});

test('음반 계약: 계약금, 출연료 40%를 떼 가고, 정기 공연을 못 채우면 위약금 소송', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 23), { money: 0 });
  performer(LU);
  S(ctx).fame = 50;
  S(ctx).booked = true;
  LU.stage.RULE.label.odds = 1;
  LU.stage.rand = () => 0;
  step(ctx, at(3, 23), { money: 0 });
  LU.stage.RULE.label.odds = 0;
  const offer = S(ctx).offer;
  assert.ok(offer, '제안');
  assert.ok(row(LU, 'LU Club', V, NOW(23, FRI), 'stageSign'));
  const money = V.money;
  assert.equal(LU.actions.run('stageSign', null, V, NOW(23, FRI)).key, 'stage.done.sign');
  assert.equal(V.money, money + offer.adv);
  assert.ok(LU.conditions.has('labelBound'));
  LU.stage.rand = () => 0.99;
  const r = LU.stage.gig(V, NOW(23, FRI));
  assert.ok(r.cut > 0 && Math.abs(r.cut - (r.pay + r.cut) * 0.4) <= 100, '40% 떼 감');
  assert.equal(S(ctx).label.n, 1);
  const law = LU.state.sys('law');
  step(ctx, at(35, 23));
  assert.equal(S(ctx).label, null, '두 번을 못 채움');
  assert.ok(!LU.conditions.has('labelBound'));
  const c = law.cases.find((x) => x.creditor === 'corp_volta');
  assert.ok(c, '위약금 소송');
});

test('계약 중 기업을 까는 노래는 바로 위약', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 23));
  S(ctx).booked = true;
  S(ctx).offer = { until: LU.state.core().day + 7, adv: 200000 };
  LU.stage.sign(V);
  LU.stage.rand = () => 0.99;
  const r = LU.stage.gig(V, NOW(23, FRI), true);
  assert.equal(r.breach, true);
  assert.equal(S(ctx).label, null);
  assert.ok(LU.state.sys('law').cases.some((x) => x.creditor === 'corp_volta'));
});

test('추문: 숨긴 것이 있으면 이름값과 가면 평판이 깎인다', () => {
  const ctx = calm();
  const { LU } = ctx;
  step(ctx, at(2, 23));
  S(ctx).fame = 40;
  LU.stage.sync();
  LU.stage.RULE.scandal.secrets = ['stageFame']; // 시험용: 이름값 상태를 숨긴 것으로 친다
  LU.stage.RULE.scandal.odds = 1;
  const before = LU.state.sys('mask').standing;
  let hit = null;
  LU.events.on('stage:scandal', (e) => (hit = e));
  LU.stage.rand = () => 0;
  step(ctx, at(3, 23));
  assert.equal(hit && hit.why, 'stageFame');
  assert.ok(S(ctx).fame < 30);
  assert.ok(LU.state.sys('mask').standing < before || before === 0);
});

test('스토커: 이름값 50 위면 붙고, 경찰서 신고로 끝낼 수 있다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 23));
  S(ctx).fame = 70;
  LU.stage.RULE.stalker.odds = 1;
  LU.stage.rand = () => 0;
  step(ctx, at(3, 23));
  LU.stage.RULE.stalker.odds = 0;
  assert.ok(S(ctx).stalker);
  assert.ok(LU.conditions.has('stalked'));
  assert.equal(row(LU, 'Police Station', V, NOW(20, MON), 'stageReport').disabled, 'stage.why.stationHours');
  assert.equal(row(LU, 'Police Station', V, NOW(10, MON), 'stageReport').disabled, undefined);
  assert.equal(LU.actions.run('stageReport', null, V, NOW(10, MON)).key, 'stage.done.reportOk');
  assert.equal(S(ctx).stalker, null);
  assert.ok(!LU.conditions.has('stalked'));
});

test('스토커가 덮치면 폭행으로 끝난다', () => {
  const ctx = calm();
  const { LU } = ctx;
  step(ctx, at(2, 23));
  S(ctx).fame = 70;
  S(ctx).stalker = { until: LU.state.core().day + 60 };
  let hit = null;
  LU.events.on('city:assaulted', (e) => (hit = e));
  LU.stage.rand = () => 0;
  step(ctx, at(3, 23));
  assert.equal(hit && hit.why, 'stalker');
  assert.equal(S(ctx).stalker, null);
});

test('춤추기는 입장료·스트레스, 이름을 바꾸면 무대 이름이 사라짐', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 23), { money: 100000 });
  V.stress = 1000;
  assert.equal(LU.actions.run('stageDance', null, V, NOW(23, MON)).key, 'stage.done.dance');
  assert.equal(V.stress, 750);
  assert.ok(V.money < 100000);
  S(ctx).fame = 50;
  S(ctx).booked = true;
  LU.stage.sync();
  LU.events.emit('identity:changed', { kind: 'wash' });
  assert.equal(S(ctx).fame, 0);
  assert.equal(S(ctx).booked, false);
  assert.ok(!LU.conditions.has('stageFame'));
});
