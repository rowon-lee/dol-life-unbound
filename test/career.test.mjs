import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol } from './harness.mjs';

// 시작일은 토요일. at(일, 시) = 시작일부터 며칠째 몇 시
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const MON = 2, TUE = 3, WED = 4, THU = 5, FRI = 6, SAT = 7;
const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));

function game(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
function hireSupermarket(ctx, day = MON) {
  const { LU } = ctx;
  const V = game(ctx, at(day, 10), { money: 0, tiredness: 0, stress: 0, stressmax: 10000 });
  const roll = LU.rng.random;
  LU.rng.random = () => 0.01; // 무조건 붙게
  const r = LU.actions.run('jobApply', 'supermarket', V);
  LU.rng.random = roll;
  assert.equal(r.key, 'job.done.hired');
  return V;
}

test('요일 수 세기: 하루씩 돌지 않고 기간 안의 근무 요일을 센다', () => {
  const { LU } = loadMod();
  const sat = 738400; // 토요일
  assert.equal(LU.career.countDays(sat, sat + 6, [3, 5, 7]), 3);
  assert.equal(LU.career.countDays(sat, sat + 69, [6]), 10);
  assert.equal(LU.career.countDays(sat + 1, sat, [1]), 0);
});

test('구인 게시판: 사무 보조는 자격증과 성적이 있어야 지원할 수 있다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, at(MON, 10));
  const acts = LU.actions.available('LU Jobs', V);
  const apply = acts.filter((a) => a.id === 'jobApply');
  same(apply.map((a) => [a.arg, a.disabled || null]), [['supermarket', null], ['office', 'job.needCert.certComputer']]);
  assert.equal(acts[acts.length - 1].to, 'Office Lobby');
  LU.conditions.apply('certComputer', { severity: 1 });
  assert.equal(LU.career.blocker('office', V), 'job.needGrade');
  Object.assign(V, { sciencetrait: 1, mathstrait: 2, englishtrait: 1, historytrait: 0 });
  assert.equal(LU.career.blocker('office', V), null);
});

test('면접: 떨어지면 7일 동안 다시 못 내고, 위생이 나쁘면 붙을 확률이 낮다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, at(MON, 10), { hygiene: 0 });
  const clean = LU.career.hireChance('supermarket', V);
  LU.conditions.apply('filthy', { severity: 1 });
  assert.ok(LU.career.hireChance('supermarket', V) < clean - 0.2);
  LU.rng.random = () => 0.99;
  assert.equal(LU.actions.run('jobApply', 'supermarket', V).key, 'job.done.rejected');
  const row = LU.actions.available('LU Jobs', V).find((a) => a.id === 'jobApply' && a.arg === 'supermarket');
  assert.equal(row.disabled, 'job.retryLater');
});

test('근무: 근무 시간 창에서만 링크가 뜨고, 끝날 때까지 시간을 흘리고 급여가 쌓인다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = hireSupermarket(ctx);
  V = game(ctx, at(TUE, 15)); // 화 15시: 아직 이르다
  assert.equal(LU.actions.available('Supermarket', V).length, 0);
  V = game(ctx, at(TUE, 15, 45));
  const w = LU.actions.available('Supermarket', V)[0];
  same([w.id, w.minutes, w.label], ['jobWork', 255, 'job.work']); // 15:45~20:00
  const r = LU.actions.run('jobWork', null, V);
  assert.equal(r.key, 'job.done.work');
  const J = LU.state.sys('career').job;
  const w4 = 4 * LU.career.wage('supermarket', 0);
  assert.equal(J.owed, w4); // 4시간 × 시급(물가 반영, 약 £5)
  assert.ok(V.tiredness > 0 && V.stress > 0);
  // 같은 날 두 번은 안 된다
  assert.equal(LU.actions.available('Supermarket', V).length, 0);
  // 다른 곳이나 쉬는 날에는 없다
  V = game(ctx, at(WED, 16, 30));
  assert.equal(LU.actions.available('Supermarket', V).length, 0);
  // 늦으면 지각
  V = game(ctx, at(THU, 17));
  assert.equal(LU.actions.available('Supermarket', V)[0].label, 'job.workLate');
  LU.actions.run('jobWork', null, V);
  assert.equal(J.owed, w4 + Math.round(3 * LU.career.wage('supermarket', 0)));
});

test('급여: 금요일이 지나면 쌓인 급여를 준다. 계좌가 있으면 계좌로', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = hireSupermarket(ctx);
  LU.actions.run('bankOpen', null, V);
  V = game(ctx, at(TUE, 16));
  LU.actions.run('jobWork', null, V);
  const owed1 = LU.state.sys('career').job.owed;
  V = game(ctx, at(THU, 16));
  LU.actions.run('jobWork', null, V);
  const owed = LU.state.sys('career').job.owed;
  assert.ok(owed > owed1 && Math.abs(owed - 4000) < 100);
  V = game(ctx, at(FRI, 0, 30)); // 금요일이 됨
  const eco = LU.state.sys('economy');
  assert.equal(eco.bank.balance, owed);
  assert.equal(LU.state.sys('career').job.owed, 0);
  assert.ok(LU.state.core().summary.lines.some((l) => l.key === 'job.paidAccount'));
  assert.equal(eco.wages.length, 1);
});

test('결근: 빠진 근무일마다 경고, 3번이면 해고되고 남은 급여는 현금으로', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = hireSupermarket(ctx);
  V = game(ctx, at(TUE, 16));
  LU.actions.run('jobWork', null, V);
  const owed = LU.state.sys('career').job.owed;
  V = game(ctx, at(FRI, 1)); // 목요일 빠짐 (금요일 급여 지급)
  assert.equal(V.money, owed);
  assert.equal(LU.state.sys('career').job.warnings, 1);
  V = game(ctx, at(SAT + 6, 1)); // 토·화 빠짐 → 3번
  assert.equal(LU.state.sys('career').job, null);
  assert.ok(LU.state.core().summary.lines.some((l) => l.key === 'job.fired'));
  assert.equal(LU.state.sys('career').history[0].why, 'fired');
});

test('승진: 근무 12번, 평가 70 이상이면 시급이 오른다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  hireSupermarket(ctx);
  const J = LU.state.sys('career').job;
  const before = LU.career.wage('supermarket', 0);
  J.rankShifts = 12;
  J.perf = 80;
  game(ctx, at(TUE, 1));
  assert.equal(J.rank, 1);
  assert.equal(LU.career.wage('supermarket', 1), Math.round(before * 1.1));
});

test('그만두기: 쌓인 급여를 받고 기록에 남는다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = hireSupermarket(ctx);
  V = game(ctx, at(TUE, 16));
  LU.actions.run('jobWork', null, V);
  const owed = LU.state.sys('career').job.owed;
  V = game(ctx, at(WED, 10));
  const r = LU.actions.run('jobQuit', null, V);
  assert.equal(r.key, 'job.done.quitPaid');
  assert.equal(V.money, owed);
  assert.equal(LU.state.sys('career').history[0].why, 'quit');
});

test('회계 자격증은 사무 보조 시급을 15% 올린다(보정치)', () => {
  const { LU } = loadMod();
  const base = LU.career.wage('office', 0);
  LU.conditions.apply('certBookkeeping', { severity: 1 });
  assert.equal(LU.career.wage('office', 0), Math.round(base * 1.15));
  assert.equal(LU.career.wage('supermarket', 0), 500);
});
