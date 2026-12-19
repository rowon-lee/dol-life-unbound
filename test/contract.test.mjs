import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger, liveCorp } from './harness.mjs';

// 기업 전속 계약. 시작일은 토요일 07:00, 2일째 = 월요일
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, trauma: 0, traumamax: 5000 };
const MON = (hour) => ({ day: 2, dayIndex: 2, hour, minuteOfDay: hour * 60, weekDay: 2 });
const night = (hour) => ({ day: 2, dayIndex: 2, hour, minuteOfDay: hour * 60, weekDay: 2 });

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  ctx.LU.city.RULE.mugRate = 0;
  ctx.LU.rescue.RULE.off = true;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('contract');
const job = (ctx) => ctx.LU.state.sys('career').job;
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  const J = job(ctx);
  if (J) J.warnings = 0; // 시험 동안 비는 근무로 잘리지 않게
  return V;
}
const row = (LU, p, V, now, id) => LU.actions.available(p, V, now, '<a data-passage="High Street">x</a>').find((a) => a.id === id || a.label === id);
const lines = (LU) => (LU.state.core().summary ? LU.state.core().summary.lines.map((l) => l.key) : []);

/** 졸업하고 상점 직원(직급 1)으로 100일 다닌 사람 */
function employee(ctx) {
  const { LU } = ctx;
  const V = step(ctx, at(2, 10), { money: 0 });
  LU.education.fill(LU.state.sys('education')).school.status = 'graduated';
  LU.conditions.apply('graduate', { severity: 1, src: 'education' });
  const roll = LU.rng.random;
  LU.rng.random = () => 0.01;
  const r = LU.actions.run('jobApply', 'retail', V);
  LU.rng.random = roll;
  assert.equal(r.key, 'job.done.hired');
  job(ctx).rank = 1;
  job(ctx).probation = LU.state.core().day - 1; // 수습이면 한 번 빠져도 잘린다
  LU.conditions.apply('pos_retail', { severity: 0.125, src: 'career' });
  S(ctx).job = { field: 'retail', since: LU.state.core().day - 100 };
  S(ctx).wages = [{ day: LU.state.core().day, amount: 200000 }];
  return V;
}
/** 제안을 받고 계약한다 */
function bound(ctx) {
  const { LU } = ctx;
  employee(ctx);
  LU.contract.rand = () => 0;
  let V = step(ctx, at(3, 10));
  LU.contract.rand = () => 0.99;
  assert.ok(S(ctx).offer, '제안');
  assert.equal(S(ctx).offer.c, 'nova', '상점은 노바 식품');
  const r = row(LU, 'Office Lobby', V, MON(10), 'contractSign');
  assert.equal(r.disabled, undefined);
  assert.equal(row(LU, 'Office Lobby', V, MON(20), 'contractSign').disabled, 'contract.why.closed');
  const got = LU.actions.run('contractSign', null, V, MON(10));
  assert.equal(got.key, 'contract.done.sign');
  return V;
}

test('직급 1로 90일 넘게 다니면 업종의 기업이 전속 계약을 내밀고, 받으면 계약금·사원 칩·28일마다 전속 수당', () => {
  const ctx = calm();
  const { LU } = ctx;
  employee(ctx);
  S(ctx).job.since = LU.state.core().day - 10;
  LU.contract.rand = () => 0;
  step(ctx, at(3, 10));
  assert.equal(S(ctx).offer, null, '90일이 안 되면 제안이 없다');
  S(ctx).job.since = LU.state.core().day - 100;
  step(ctx, at(4, 10));
  assert.ok(lines(LU).includes('contract.report.offer'));
  const bonus = S(ctx).offer.bonus;
  assert.equal(bonus, 400000, '최근 28일 급여 × 2');
  LU.contract.rand = () => 0.99;
  const V = ctx.State.variables;
  const got = [];
  LU.events.on('pay:income', (e) => got.push(e));
  LU.actions.run('contractSign', null, V, MON(10));
  assert.ok(LU.conditions.has('corpBound') && LU.conditions.has('corpChip'));
  assert.deepEqual(got.map((e) => [e.why, e.amount]), [['bonus', bonus]], '계약금');
  // 전속 수당
  const d0 = LU.state.core().day;
  S(ctx).bound.paid = d0 - 28;
  step(ctx, at(5, 10));
  assert.ok(lines(LU).includes('contract.report.retainer'));
  assert.ok(got.some((e) => e.why === 'retainer' && e.amount === 50000), '월급의 25%');
  assert.equal(S(ctx).bound.paid, d0, '다음 수당은 28일 뒤');
});

test('계약 기간 안에 그만두면 위약금 소송과 경업 금지, 정리해고는 위약이 아니다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = bound(ctx);
  const pen = LU.contract.penalty();
  assert.ok(pen >= S(ctx).bound.bonus * 2.9, '5년 거의 남아 계약금 × 3');
  LU.actions.run('jobQuit', null, V, MON(10));
  assert.equal(S(ctx).bound, null);
  const law = LU.state.sys('law');
  const c = law.cases.find((x) => x.creditor === 'corp_nova');
  assert.ok(c, '노바 식품 위약금 소송');
  assert.equal(c.claim, pen);
  assert.ok(LU.conditions.has('nonCompete'));
  assert.ok(LU.mod.value('career.hire', 0) <= -0.5);
  assert.ok(LU.conditions.has('corpChip'), '칩은 그대로 목덜미에');

  const c2 = calm();
  bound(c2);
  c2.LU.events.emit('job:fired', { field: 'retail', why: 'fired', key: 'job.laidOff' });
  assert.equal(S(c2).bound, null, '정리해고면 계약도 끝');
  assert.ok(!c2.LU.conditions.has('nonCompete'));
  assert.ok(!c2.LU.conditions.has('corpChip'), '칩을 꺼 준다');
  assert.equal(c2.LU.state.sys('law').cases.filter((x) => x.creditor === 'corp_nova').length, 0);
});

test('직업이 내보내는 그만둠·잘림 이벤트에 까닭과 해고 열쇠가 실린다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = employee(ctx);
  const seen = [];
  LU.events.on('job:quit', (e) => seen.push(e));
  LU.actions.run('jobQuit', null, V, MON(10));
  assert.equal(seen[0].why, 'quit');
  assert.equal(seen[0].field, 'retail');
});

test('품위 조항: 유죄 판결을 칩이 읽으면 다음 정산에 기업이 계약을 끊고 회사가 자른다, 기업의 눈 +15', () => {
  const ctx = liveCorp(calm());
  const { LU } = ctx;
  bound(ctx);
  const heat = LU.state.sys('corp').heat.nova;
  LU.contract.rand = () => 0; // 50%를 넘김
  LU.events.emit('law:convicted', { kind: 'fine', sev: 0.1 });
  LU.contract.rand = () => 0.99;
  step(ctx, at(4, 10));
  assert.ok(lines(LU).includes('contract.report.breach.convicted'));
  assert.equal(S(ctx).bound, null);
  assert.ok(LU.conditions.has('nonCompete'));
  assert.ok(LU.state.sys('corp').heat.nova >= heat + 15);
  step(ctx, at(5, 10));
  assert.equal(job(ctx), null, '회사가 잘랐다');
  assert.ok(lines(LU).includes('job.firedCorp'));
  assert.equal(LU.state.sys('law').cases.filter((x) => x.creditor === 'corp_nova').length, 1, '소송은 한 번만');
});

test('사들이기: 지금 위약금을 내면 계약이 끝나고 칩도 꺼지며 경업 금지는 없다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = bound(ctx);
  V.money = 0;
  assert.equal(row(LU, 'Office Lobby', V, MON(10), 'contractBuyout').disabled, 'econ.notEnough');
  const pen = LU.contract.penalty();
  V.money = pen + 1000;
  const r = LU.actions.run('contractBuyout', null, V, MON(10));
  assert.equal(r.key, 'contract.done.buyout');
  assert.equal(V.money, 1000);
  assert.ok(!LU.conditions.has('corpBound') && !LU.conditions.has('corpChip') && !LU.conditions.has('nonCompete'));
});

test('뒷골목에서 칩을 빼면 1~3일 뒤 기업이 알아채 위약이 된다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = bound(ctx);
  V.money = 0;
  assert.equal(row(LU, 'LU Backroom', V, night(22), 'contractChip').disabled, 'undying.cashOnly');
  V.money = 100000;
  assert.equal(row(LU, 'LU Backroom', V, night(12), 'contractChip').disabled, 'contract.why.closed');
  const r = LU.actions.run('contractChip', null, V, night(22));
  assert.equal(r.key, 'contract.done.chipBound');
  assert.equal(V.money, 100000 - LU.contract.RULE.remove.price);
  assert.ok(!LU.conditions.has('corpChip') && LU.conditions.has('corpBound'));
  const due = S(ctx).chipOut;
  assert.ok(due >= LU.state.core().day + 1 && due <= LU.state.core().day + 3);
  for (let d = 4; d <= 7 && S(ctx).bound; d++) step(ctx, at(d, 10));
  assert.equal(S(ctx).bound, null);
  assert.ok(LU.conditions.has('nonCompete'));
});

test('빼내기: 다른 기업이 해결사를 통해 제안하고, 받으면 현금·새 계약, 칩이 그대로면 옛 기업이 칩을 태울 수 있다', () => {
  const ctx = liveCorp(calm());
  const { LU } = ctx;
  let V = bound(ctx);
  LU.contract.rand = () => 0.001; // 빼내기 제안
  step(ctx, at(4, 10));
  const P = S(ctx).poach;
  assert.ok(P && P.c !== 'nova');
  assert.ok(lines(LU).includes('contract.report.poach'));
  assert.equal(row(LU, 'LU Fixer', V, night(12), 'contractDefect'), undefined, '해결사는 밤에만');
  assert.ok(row(LU, 'LU Fixer', V, night(22), 'contractDefect'));
  V.money = 0;
  const heat = LU.state.sys('corp').heat.nova;
  LU.contract.rand = () => 0; // 소송·칩 태우기 둘 다
  LU.actions.run('contractDefect', null, V, night(22));
  assert.equal(V.money, P.cash, '현금');
  assert.equal(S(ctx).bound.c, P.c, '새 기업과 계약');
  assert.ok(LU.conditions.has('corpChip'), '새 칩');
  assert.ok(LU.conditions.has('chipShock'), '옛 칩이 탔다');
  assert.ok(LU.state.sys('law').cases.find((x) => x.creditor === 'corp_nova'), '옛 기업이 그래도 소송');
  assert.ok(LU.state.sys('corp').heat.nova >= heat + 40);
  assert.ok(job(ctx), '일터는 그대로');
  assert.ok(!LU.conditions.has('nonCompete'));
});

test('이름을 바꾸면 계약이 사라지고, 칩이 남아 있으면 기업이 새 이름을 안다', () => {
  const ctx = liveCorp(calm());
  const { LU } = ctx;
  bound(ctx);
  const heat = LU.state.sys('corp').heat.nova;
  LU.events.emit('identity:changed', { kind: 'wash', gen: 1, q: 0.5 });
  assert.equal(S(ctx).bound, null);
  assert.ok(!LU.conditions.has('corpBound'));
  assert.ok(LU.conditions.has('corpChip'));
  assert.ok(LU.state.sys('corp').heat.nova > heat * 0.6, '세탁으로 식은 것보다 눈이 높다');
});
