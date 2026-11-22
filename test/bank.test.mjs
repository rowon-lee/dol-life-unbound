import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol } from './harness.mjs';

// 시작 시각: 토요일 07:00 (harness START). at(일, 시) = 시작일부터 며칠째 몇 시
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const MON = 2; // 시작일(토) + 2 = 월요일

function game(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
const ids = (acts) => acts.map((a) => a.id || a.label);
const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));

test('요일: 원본이 없으면 서기 1년 1월 1일 = 월요일로 계산한다 (2022-09-04는 일요일)', () => {
  const { LU } = loadMod();
  assert.equal(LU.clock.weekDay(738401), 1); // 일
  assert.equal(LU.clock.weekDay(738402), 2); // 월
  assert.equal(LU.clock.weekDay(738400), 7); // 토
});

test('은행: 로비에서 영업시간에만 창구로 들어가고, 일요일은 문을 닫는다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, at(1, 10)); // 일 10시
  let acts = LU.actions.available('Office Lobby', V);
  const bank = acts.find((a) => a.label === 'bank.enter');
  assert.equal(bank.disabled, 'bank.closed');
  V = game(ctx, at(MON, 10));
  acts = LU.actions.available('Office Lobby', V);
  assert.equal(acts.find((a) => a.label === 'bank.enter').to, 'LU Bank');
  // 노출 상태면 아무 링크도 없다
  V.exposed = 1;
  assert.equal(LU.actions.available('Office Lobby', V).length, 0);
});

test('계좌: 만들고, 맡기고, 찾는다. 옮긴 돈은 장부에 수입·지출로 적지 않는다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, at(MON, 9, 30), { money: 8000 });
  V = game(ctx, at(MON, 10));
  same(ids(LU.actions.available('LU Bank', V)), ['bankOpen', 'bank.leave']);
  assert.equal(LU.actions.run('bankOpen', null, V).key, 'bank.done.open');
  const s = LU.state.sys('economy');
  assert.equal(s.credit.score, 610);
  const acts = LU.actions.available('LU Bank', V);
  assert.ok(acts.some((a) => a.id === 'bankDeposit' && a.arg === 5000));
  assert.ok(acts.some((a) => a.id === 'bankDeposit' && a.arg === 8000)); // 전부
  LU.actions.run('bankDeposit', 5000, V);
  assert.equal(V.money, 3000);
  assert.equal(s.bank.balance, 5000);
  LU.actions.run('bankWithdraw', 1000, V);
  assert.equal(V.money, 4000);
  V = game(ctx, at(MON, 11));
  same(s.today, { in: 0, out: 0 });
});

test('체크카드: 지갑이 비면 카페에서 카드로 낸다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, at(MON, 10), { money: 2000, hunger: 1500 });
  LU.actions.run('bankOpen', null, V);
  LU.actions.run('bankDeposit', 2000, V);
  assert.equal(V.money, 0);
  const meal = LU.actions.available('Ocean Breeze', V).find((a) => a.id === 'cafeMeal');
  assert.equal(meal.disabled, undefined);
  const r = LU.actions.run('cafeMeal', null, V);
  assert.equal(r.key, 'act.done.cafeMeal.card');
  assert.equal(LU.state.sys('economy').bank.balance, 1100);
  assert.equal(LU.state.sys('economy').today.out, 900);
});

test('대출: 점수로 한도와 이자율을 정하고, 매주 계좌에서 자동으로 빠진다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, at(MON, 10), { money: 0 });
  LU.actions.run('bankOpen', null, V);
  const s = LU.state.sys('economy');
  // 점수 610 → 한도 £400 → £100, £300만
  const offers = LU.actions.available('LU Bank', V).filter((a) => a.id === 'bankBorrow').map((a) => a.arg);
  same(offers, [10000, 30000]);
  const r = LU.actions.run('bankBorrow', 30000, V);
  assert.equal(r.key, 'bank.done.borrow');
  const L = s.loan;
  assert.equal(s.bank.balance, 30000);
  assert.equal(L.apr, LU.economy.loanAPR(610));
  assert.equal(L.weekly, LU.economy.weekly(30000, L.apr, 26));
  // 한 주 뒤 정산: 이자를 붙이고 한 주 치를 뺀다
  V = game(ctx, at(MON + 7, 1));
  assert.equal(L.paid, 1);
  assert.equal(s.credit.score, 614);
  assert.ok(s.bank.balance < 30000 - L.weekly + 1);
  // 26주를 한꺼번에 건너뛰어도 납부일 수만큼만 처리하고 끝까지 갚는다(잔액 넉넉)
  s.bank.balance += 100000;
  V = game(ctx, at(MON + 7 * 30, 1));
  assert.equal(s.loan, null);
  assert.ok(LU.state.core().summary.lines.some((l) => l.key === 'bank.loanPaid'));
});

test('대출 연체: 연체료, 점수 하락, 스트레스 상태, 4번 연속이면 지갑에서 추심', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, at(MON, 10), { money: 0 });
  LU.actions.run('bankOpen', null, V);
  LU.actions.run('bankBorrow', 10000, V);
  const s = LU.state.sys('economy');
  LU.actions.run('bankWithdraw', 10000, V); // 계좌를 비운다
  V = game(ctx, at(MON + 7, 1));
  assert.equal(s.loan.run, 1);
  assert.equal(s.credit.score, 610 - 35);
  assert.ok(LU.conditions.has('debtOverdue'));
  assert.ok(LU.mod.value('mind.stressPerHour', 0) > 0);
  V.money = 50000;
  V = game(ctx, at(MON + 28, 1)); // 3주 더: 연속 4번
  assert.equal(s.loan.run, 4);
  assert.ok(V.money < 50000, '추심');
  assert.ok(LU.state.core().summary.lines.some((l) => l.key === 'bank.collected'));
  // 계좌에 넣으면 다음 납부는 제때 → 연체 풀림
  s.bank.balance = 100000;
  V = game(ctx, at(MON + 35, 1));
  assert.equal(s.loan.run, 0);
  assert.ok(!LU.conditions.has('debtOverdue'));
});

test('신용점수가 낮으면 대출이 안 된다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, at(MON, 10));
  LU.actions.run('bankOpen', null, V);
  LU.state.sys('economy').credit.score = 420;
  const row = LU.actions.available('LU Bank', V).find((a) => a.label === 'bank.loan');
  assert.equal(row.disabled, 'bank.loanLowScore');
  assert.equal(LU.actions.run('bankBorrow', 10000, V), null);
});

test('예금 이자는 4주마다 들어온다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, at(MON, 10), { money: 100000 });
  LU.actions.run('bankOpen', null, V);
  LU.actions.run('bankDeposit', 100000, V);
  V = game(ctx, at(MON + 60, 10));
  const s = LU.state.sys('economy');
  assert.ok(s.bank.balance > 100000 && s.bank.balance < 100400, String(s.bank.balance));
});

test('예전 세이브(스키마 4)에도 계좌·신용 칸이 생긴다', () => {
  const ctx = loadMod();
  const { LU, State } = ctx;
  const lu = State.variables.lu;
  lu.schema = 4;
  delete lu.sys.economy.bank;
  delete lu.sys.economy.credit;
  delete lu.sys.economy.loan;
  delete lu.sys.economy.wages;
  LU.state.ensure();
  assert.equal(lu.schema, LU.state.SCHEMA);
  assert.equal(lu.sys.economy.credit.score, 600);
  assert.deepEqual(JSON.parse(JSON.stringify(lu.sys.economy.wages)), []);
});
