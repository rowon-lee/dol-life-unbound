import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

// 시작일은 토요일 07:00. at(일, 시) = 시작일부터 며칠째 몇 시 (3일째 = 화요일)
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0 };
const STREET = 'Barb Street';
const same = (a, b, m) => assert.equal(JSON.stringify(a), JSON.stringify(b), m);

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  const { LU } = ctx;
  LU.body.RULE.fluPerHour = 0;
  LU.city.RULE.mugRate = 0;
  LU.debt.RULE.bk.deny = 0;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('debt');
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
const now = (weekDay, hour) => ({ day: 0, dayIndex: 0, hour, minuteOfDay: hour * 60, weekDay });
const ids = (rows) => rows.map((r) => r.id || r.label);
const lines = (LU) => (LU.state.core().summary ? LU.state.core().summary.lines.map((l) => l.key) : []);

test('사채 전단: 빚에 몰렸거나 지갑이 비어야 보이고, 휴대폰이 없으면 못 건다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(1, 12), { money: 500000 });
  same(LU.actions.available(STREET, V, now(2, 12)).filter((a) => /^debt/.test(a.id || '')), []);
  // 진료비가 밀려 있다
  LU.med.bill(300000, 'test');
  const rows = LU.actions.available(STREET, V, now(2, 12));
  assert.ok(ids(rows).includes('debtOpen'));
  LU.actions.run('debtOpen', null, V);
  const open = LU.actions.available(STREET, V, now(2, 12));
  // 급여가 없으면 £500까지만
  const offers = open.filter((a) => a.id === 'debtBorrow').map((a) => a.arg);
  same(offers, [20000, 50000]);
  LU.conditions.apply('noPhone', { severity: 1, src: 'items' });
  assert.ok(!ids(LU.actions.available(STREET, V, now(2, 12))).includes('debtOpen'));
  // 빌린 뒤에 휴대폰을 잃으면 더 빌리지는 못하고 갚기만 한다
  LU.conditions.remove('noPhone');
  LU.debt.borrow(20000, V);
  LU.conditions.apply('noPhone', { severity: 1, src: 'items' });
  S(ctx).open = true;
  const no = LU.actions.available(STREET, V, now(2, 12));
  assert.ok(ids(no).includes('debt.why.noPhone'));
  assert.ok(ids(no).includes('debtPayAll'));
  assert.ok(!ids(no).includes('debtBorrow'));
});

test('급여가 있으면 최근 28일 급여의 1.5배까지 빌려준다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(1, 12), { money: 0 });
  LU.pay.income(200000, V, 'wage');
  assert.equal(LU.debt.limit(), 300000);
  same(LU.debt.offers(), [20000, 50000, 100000, 300000]);
  // 한 달이 지나면 그 급여는 안 센다
  step(ctx, at(31, 12), { money: 0 });
  assert.equal(LU.debt.limit(), 50000);
});

test('선이자 20%를 떼고 주고, 안 갚으면 주마다 30%가 붙고 추심이 세진다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const harass = [];
  const hits = [];
  LU.events.on('debt:harass', (e) => harass.push(e.where));
  LU.events.on('city:assaulted', (e) => hits.push(e.why));
  const V = step(ctx, at(1, 12), { money: 0 });
  const got = LU.debt.borrow(50000, V);
  assert.equal(got, 40000);
  assert.equal(V.money, 40000);
  assert.ok(LU.conditions.has('sharkDebt'));
  const due = S(ctx).shark.due;
  // 갚는 날 다음 날: 이자가 붙고 독촉이 시작된다
  step(ctx, at(9, 12), { money: 0 });
  assert.equal(S(ctx).shark.owed, 65000);
  assert.equal(S(ctx).shark.late, due);
  assert.ok(LU.conditions.has('sharkHounded'));
  same(harass, []);
  step(ctx, at(11, 12), { money: 0 });
  same(harass, ['work']);
  step(ctx, at(13, 12), { money: 0 });
  same(harass, ['work', 'contacts']);
  assert.ok(LU.conditions.has('rumor'));
  step(ctx, at(15, 12), { money: 0 });
  same(harass, ['work', 'contacts', 'home']);
  same(hits, []);
  // 열흘째: 찾아와 때리고 지갑을 턴다
  const V2 = step(ctx, at(18, 12), { money: 10000 });
  same(hits, ['shark']);
  assert.ok(V2.money < 10000);
  assert.ok(lines(LU).includes('debt.report.beaten'));
  // 한 주 안에는 다시 안 온다, 한 주 뒤에 또 온다
  step(ctx, at(20, 12), { money: 0 });
  assert.equal(hits.length, 1);
  step(ctx, at(26, 12), { money: 0 });
  assert.equal(hits.length, 2);
});

test('이자만 내면 한 주 미뤄지고 추심이 멈춘다. 다 갚으면 빚이 없어진다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = step(ctx, at(1, 12), { money: 0 });
  LU.debt.borrow(50000, V);
  step(ctx, at(10, 12), { money: 0 });
  assert.ok(LU.conditions.has('sharkHounded'));
  V = step(ctx, at(10, 13), { money: 100000 });
  const owed = S(ctx).shark.owed;
  const p = LU.debt.payInterest(V);
  assert.equal(p, Math.round((owed * 0.3) / 100) * 100);
  assert.equal(S(ctx).shark.owed, owed, '원금은 그대로');
  assert.equal(S(ctx).shark.late, null);
  assert.ok(!LU.conditions.has('sharkHounded'));
  assert.ok(S(ctx).shark.due > LU.state.core().day);
  V.money = 200000;
  assert.equal(LU.debt.payAll(V), owed);
  assert.equal(S(ctx).shark, null);
  assert.ok(!LU.conditions.has('sharkDebt'));
});

test('이자가 붙어도 원금의 10배에서 멈춘다(빨리감기)', () => {
  const ctx = calm();
  const { LU } = ctx;
  LU.debt.RULE.shark.steps.beat = 100000; // 때리기는 빼고 본다
  const V = step(ctx, at(1, 12), { money: 0 });
  LU.debt.borrow(20000, V);
  step(ctx, at(400, 12), { money: 0 });
  assert.equal(S(ctx).shark.owed, 200000);
});

test('경찰 신고: 잡히면 빚이 없어지고, 못 잡으면 업자가 바로 찾아온다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const R = LU.debt.RULE.shark.report;
  R.bust = 1;
  R.revenge = 0;
  let V = step(ctx, at(1, 12), { money: 0 });
  LU.debt.borrow(50000, V);
  assert.ok(LU.actions.available('Police Station', V, now(2, 12)).some((a) => a.id === 'debtReport'));
  assert.equal(LU.actions.run('debtReport', null, V).key, 'debt.done.bust');
  assert.equal(S(ctx).shark, null);
  // 못 잡는다
  R.bust = 0;
  LU.debt.borrow(50000, V);
  const hits = [];
  LU.events.on('city:assaulted', () => hits.push(1));
  assert.equal(LU.debt.report(V), 'told');
  assert.ok(!LU.actions.available('Police Station', V, now(2, 12)).some((a) => a.id === 'debtReport'), '한 번만 신고한다');
  step(ctx, at(2, 12), { money: 0 });
  assert.equal(hits.length, 1);
});

test('개인파산: 빚이 £2,000 넘고 가진 돈이 절반 밑이어야 신청하고, 허가되면 빚과 차를 정리한다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = step(ctx, at(3, 11), { money: 100000 });
  // 빚이 작다
  LU.med.bill(100000, 'test');
  assert.equal(LU.debt.bkBlocked(now(3, 11)), 'debt.why.small');
  LU.med.bill(250000, 'test');
  // 가진 돈이 많다
  V.money = 300000;
  assert.equal(LU.debt.bkBlocked(now(3, 11)), 'debt.why.rich');
  V.money = 100000;
  // 주말·시간 밖
  assert.equal(LU.debt.bkBlocked(now(1, 11)), 'debt.why.courtClosed');
  assert.equal(LU.debt.bkBlocked(now(3, 11)), null);
  // 벌금과 세무서 판결은 안 지워진다
  LU.law.issueFine(20000, 'test');
  LU.law.judgment('tax', 50000, 0.25, V);
  LU.law.judgment('landlord', 40000, 0.25, V);
  const q = LU.debt.tally();
  assert.ok(!q.claims.some((c) => c.creditor === 'tax'));
  assert.ok(q.claims.some((c) => c.creditor === 'landlord'));
  const rows = LU.actions.available('LU Court', V, now(3, 11));
  const file = rows.find((r) => r.id === 'debtFile');
  assert.ok(file && !file.disabled, JSON.stringify(rows));
  assert.equal(LU.actions.run('debtFile', null, V).key, 'debt.done.file');
  assert.equal(V.money, 70000, '비용 £300');
  assert.ok(LU.actions.available('LU Court', V, now(3, 11)).some((r) => r.label === 'debt.note.filed'));
  // 차가 있다
  const vs = LU.state.sys('vehicle');
  vs.v = { id: 1, k: 'hatch', d: 80, value: 200000, lemon: false, stolen: false, rep: null, doc: true, ins: null, taxDue: 1e9, taxOwed: 0, taxSince: null, inspectDue: 1e9, at: 'Domus Street', since: 0, imp: null, clamp: false, hot: null, evidence: false, bill: 0, oldName: false };
  assert.ok(LU.debt.tally().car > 0);
  S(ctx).bk.decide = LU.state.core().day + 1;
  V = step(ctx, at(5, 12), { money: 70000 });
  assert.ok(LU.conditions.has('bankrupt'));
  assert.equal(LU.med.owedTotal(), 0);
  const law = LU.state.sys('law');
  same(law.judgments.map((j) => j.creditor), ['tax']);
  assert.equal(law.fines.length, 1);
  assert.ok(V.money <= 31000 && V.money > 25000, '현금은 £300만 남긴다 ' + V.money);
  assert.equal(vs.v, null);
  assert.ok(lines(LU).includes('debt.report.carTaken'));
  // 파산자는 은행에서 못 빌린다
  const eco = LU.state.sys('economy');
  eco.bank = { balance: 0, card: true, opened: 0, interest: 0, period: 0 };
  assert.equal(LU.economy.loanLimit(eco), 0);
  assert.equal(LU.debt.bkBlocked(now(3, 11)) != null, true);
});

test('파산 불허가: 빚은 남고 1년 뒤에야 다시 낸다. 최근 은행 대출은 불허가를 늘린다', () => {
  const ctx = calm();
  const { LU } = ctx;
  LU.debt.RULE.bk.deny = 1;
  const V = step(ctx, at(3, 11), { money: 0 });
  LU.med.bill(400000, 'test');
  assert.ok(LU.debt.file(V));
  assert.equal(S(ctx).bk.fee, 0, '가진 돈이 없으면 법률구조로 무료');
  step(ctx, at(100, 12), { money: 0 });
  assert.ok(!LU.conditions.has('bankrupt'));
  assert.equal(LU.med.owedTotal() >= 400000, true);
  assert.equal(LU.debt.bkBlocked(null), 'debt.why.denied');
  // 대출 기록
  LU.debt.RULE.bk.deny = 0;
  const c2 = calm();
  const V2 = step(c2, at(3, 11), { money: 0 });
  c2.LU.events.emit('bank:loan', { amount: 100000 });
  c2.LU.med.bill(400000, 'test');
  assert.equal(c2.LU.debt.file(V2).loan, true);
});

test('은행 대출·계좌도 파산으로 정리된다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(3, 11), { money: 0 });
  const eco = LU.state.sys('economy');
  eco.bank = { balance: 150000, card: true, opened: 0, interest: 0, period: 0 };
  eco.loan = { principal: 400000, owed: 400000, apr: 0.2, weekly: 12000, next: LU.state.core().day + 7, run: 0, missed: 0, paid: 0 };
  const q = LU.debt.tally();
  assert.ok(q.claims.some((c) => c.creditor === 'bank' && c.amount === 400000));
  assert.equal(q.bank, 150000);
  assert.ok(LU.debt.file(V));
  const taken = [];
  LU.events.on('debt:liquidate', (e) => taken.push(e.taken));
  S(ctx).bk.decide = LU.state.core().day + 1;
  step(ctx, at(5, 12), { money: 0 });
  assert.equal(eco.loan, null);
  assert.ok(eco.bank.balance <= 31000, '계좌에도 £300만 남긴다 ' + eco.bank.balance);
  assert.ok(taken.length === 1 && taken[0] >= 80000, JSON.stringify(taken));
  assert.equal(eco.credit.score, LU.economy.BANK.score.min);
});

test('일터 독촉은 경고 한 번이 된다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 10), { money: 0 });
  const roll = LU.rng.random;
  LU.rng.random = () => 0.01;
  const r = LU.actions.run('jobApply', 'retail', V);
  LU.rng.random = roll;
  assert.equal(r.key, 'job.done.hired');
  const e = { where: 'work', job: false };
  LU.events.emit('debt:harass', e);
  assert.equal(e.job, true);
  assert.equal(LU.state.sys('career').job.warnings, 1);
});

test('이름을 바꾸면 사채업자는 옛 이름을 못 찾는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(1, 12), { money: 0 });
  LU.debt.borrow(50000, V);
  LU.events.emit('identity:changed', { kind: 'wash', gen: 2 });
  assert.equal(S(ctx).shark, null);
  assert.ok(!LU.conditions.has('sharkDebt'));
});
