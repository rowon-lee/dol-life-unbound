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
function hire(ctx, day = MON, field = 'retail') {
  const { LU } = ctx;
  const V = game(ctx, at(day, 10), { money: 0, tiredness: 0, stress: 0, stressmax: 10000 });
  const roll = LU.rng.random;
  LU.rng.random = () => 0.01; // 무조건 붙게
  const r = LU.actions.run('jobApply', field, V);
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

test('구인 게시판: 분야 10개, 펼치면 근무지·조건·직급 사다리와 지원 링크', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, at(MON, 10));
  let acts = LU.actions.available('LU Jobs', V);
  same(acts.filter((a) => a.id === 'jobField').map((a) => a.arg), Object.keys(LU.career.FIELDS));
  assert.equal(Object.keys(LU.career.FIELDS).length, 10);
  assert.equal(acts.filter((a) => a.id === 'jobApply').length, 0);
  assert.equal(acts[acts.length - 1].to, 'Office Lobby');
  LU.actions.run('jobField', 'office', V);
  acts = LU.actions.available('LU Jobs', V);
  const apply = acts.find((a) => a.id === 'jobApply');
  same([apply.arg, apply.disabled], ['office', 'job.needCert']);
  assert.equal(apply.disabledVars.cert, LU.t('edu.course.computer'));
  assert.ok(acts.some((a) => a.label === 'job.ladder'));
  // 다시 누르면 접힌다
  LU.actions.run('jobField', 'office', V);
  assert.equal(LU.actions.available('LU Jobs', V).filter((a) => a.id === 'jobApply').length, 0);
});

test('입사 조건: 자격증, 과목 등급, 평균 성적', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, at(MON, 10), { sciencetrait: -1, mathstrait: 0, englishtrait: 0, historytrait: 0 });
  assert.equal(LU.career.blocker('retail', V), null);
  assert.equal(LU.career.blocker('office', V).key, 'job.needCert');
  LU.conditions.apply('cert', { part: 'computer', severity: 1 });
  assert.equal(LU.career.blocker('office', V), null);
  assert.equal(LU.career.blocker('care', V).key, 'job.needSubject');
  assert.equal(LU.career.blocker('law', V).key, 'job.needSubject');
  assert.equal(LU.career.blocker('edu', V).key, 'job.needAvg');
  Object.assign(V, { sciencetrait: 2, mathstrait: 1, englishtrait: 1, historytrait: 1 });
  for (const f of ['care', 'law', 'edu', 'culture']) assert.equal(LU.career.blocker(f, V), null, f);
});

test('면접: 떨어지면 그 분야는 7일 동안 다시 못 내고, 위생이 나쁘면 붙을 확률이 낮다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, at(MON, 10), { hygiene: 0 });
  const clean = LU.career.hireChance('retail', V);
  LU.conditions.apply('filthy', { severity: 1 });
  assert.ok(LU.career.hireChance('retail', V) < clean - 0.2);
  LU.rng.random = () => 0.99;
  assert.equal(LU.actions.run('jobApply', 'retail', V).key, 'job.done.rejected');
  LU.actions.run('jobField', 'retail', V);
  const row = LU.actions.available('LU Jobs', V).find((a) => a.id === 'jobApply');
  assert.equal(row.disabled, 'job.retryLater');
  LU.actions.run('jobField', 'food', V);
  assert.equal(LU.actions.available('LU Jobs', V).find((a) => a.id === 'jobApply').disabled, undefined);
});

test('학과 졸업장이 있으면 붙을 확률이 오르고 한 단계 위로 들어간다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, at(MON, 10));
  const before = LU.career.hireChance('food', V);
  LU.conditions.apply('credential', { part: 'culinary', severity: 1 });
  assert.ok(LU.career.hireChance('food', V) > before + 0.1);
  assert.equal(LU.career.startRank('food'), 1);
  hire(ctx, MON, 'food');
  assert.equal(LU.state.sys('career').job.rank, 1);
  assert.equal(LU.actions.run('jobWork', null, V), null); // 월요일은 근무일 아님
});

test('근무: 근무 시간 창에서만 링크가 뜨고, 끝날 때까지 시간을 흘리고 급여가 쌓인다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = hire(ctx);
  V = game(ctx, at(TUE, 15)); // 화 15시: 아직 이르다
  assert.equal(LU.actions.available('Supermarket', V).length, 0);
  V = game(ctx, at(TUE, 15, 45));
  const w = LU.actions.available('Supermarket', V)[0];
  same([w.id, w.minutes, w.label], ['jobWork', 255, 'job.work']); // 15:45~20:00
  const r = LU.actions.run('jobWork', null, V);
  assert.equal(r.key, 'job.done.work');
  const J = LU.state.sys('career').job;
  const w4 = 4 * LU.career.wage('retail', 0);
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
  assert.equal(J.owed, w4 + Math.round(3 * LU.career.wage('retail', 0)));
});

test('급여: 금요일이 지나면 쌓인 급여를 준다. 계좌가 있으면 계좌로', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = hire(ctx);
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
  let V = hire(ctx);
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

test('승진: 근무 횟수·평가·학과 자격증이 차면 오르고, 모자라면 학과를 알려 준다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  hire(ctx);
  const J = LU.state.sys('career').job;
  J.rankShifts = 8;
  J.perf = 80;
  J.checked = 10 ** 7; // 결근 검사는 건너뛴다
  game(ctx, at(TUE, 1));
  assert.equal(J.rank, 0);
  assert.ok(LU.state.core().summary.lines.some((l) => l.key === 'job.needCred'));
  same(LU.career.promotion(J, ctx.State.variables).miss, ['cred']);
  LU.conditions.apply('credential', { part: 'business', severity: 1 / 3 });
  game(ctx, at(WED, 1));
  assert.equal(J.rank, 1);
  assert.equal(J.rankShifts, 0);
  assert.ok(LU.career.wage('retail', 1) > LU.career.wage('retail', 0) * 1.25);
  assert.ok(LU.state.core().summary.lines.some((l) => l.key === 'job.promoted'));
  assert.ok(LU.conditions.has('pos_retail'));
  // 마지막 단계는 평균 성적도 본다
  J.rank = 3;
  J.rankShifts = 30;
  LU.conditions.apply('credential', { part: 'business', severity: 1 });
  same(LU.career.promotion(J, Object.assign(ctx.State.variables, { sciencetrait: 0, mathstrait: 0, englishtrait: 0, historytrait: 0 })).miss, ['avg']);
  J.rank = 4;
  assert.equal(LU.career.promotion(J, ctx.State.variables), null);
});

test('강등: 근무 평가가 30 아래로 떨어지면 한 단계 내려간다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  hire(ctx);
  const J = LU.state.sys('career').job;
  J.rank = 2;
  J.perf = 20;
  J.checked = 10 ** 7;
  game(ctx, at(TUE, 1));
  same([J.rank, J.perf], [1, 45]);
  assert.ok(LU.state.core().summary.lines.some((l) => l.key === 'job.demoted'));
});

test('직위 권한: 유통 점장은 모드 가게 20% 할인, 사무 부장은 신용 보증으로 대출 한도가 오른다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, at(MON, 10));
  const coffee = LU.economy.price(300);
  hire(ctx);
  const J = LU.state.sys('career').job;
  J.rank = 4;
  LU.conditions.apply('pos_retail', { severity: 1 });
  assert.equal(LU.economy.price(300), Math.round((coffee * 0.8) / 10) * 10);
  assert.ok(LU.career.powers(J).indexOf(LU.t('power.econ.priceMul', { v: 20 })) >= 0);
  assert.ok(LU.career.powers(J).indexOf(LU.t('power.delegate')) >= 0);
  // 반쯤(직급 2)이면 절반 효과
  J.rank = 2;
  LU.conditions.apply('pos_retail', { severity: 0.5 });
  assert.ok(LU.career.powers(J).indexOf(LU.t('power.econ.priceMul', { v: 10 })) >= 0);
  LU.conditions.remove('pos_retail');
  // 신용 보증
  LU.actions.run('bankOpen', null, V);
  const eco = LU.state.sys('economy');
  const before = LU.economy.loanLimit(eco);
  LU.conditions.apply('pos_office', { severity: 1 });
  assert.equal(LU.economy.effScore(eco), eco.credit.score + 80);
  assert.equal(LU.economy.loanLimit(eco), before + 20000);
});

test('관리자는 부하에게 근무를 맡기고 수당만 받는다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  hire(ctx);
  const J = LU.state.sys('career').job;
  let V = game(ctx, at(TUE, 16));
  assert.ok(!LU.actions.available('Supermarket', V).some((a) => a.id === 'jobDelegate'));
  J.rank = 3;
  const d = LU.actions.available('Supermarket', V).find((a) => a.id === 'jobDelegate');
  assert.equal(d.minutes, 15);
  const tired = V.tiredness;
  assert.equal(LU.actions.run('jobDelegate', null, V).key, 'job.done.delegate');
  assert.equal(J.owed, Math.round(4 * LU.career.wage('retail', 3) * 0.6));
  assert.equal(V.tiredness, tired);
  assert.equal(J.worked.length, 1);
  assert.ok(!LU.actions.available('Supermarket', V).some((a) => a.id === 'jobWork'));
});

test('근무지 권한 동작은 직급이 되면 하루 한 번', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  hire(ctx, MON, 'beauty');
  const J = LU.state.sys('career').job;
  let V = game(ctx, at(MON, 12), { hygiene: 1500 });
  assert.ok(!LU.actions.available('Hairdressers', V).some((a) => a.id === 'jobPerk'));
  J.rank = 1;
  const p = LU.actions.available('Hairdressers', V).find((a) => a.id === 'jobPerk');
  assert.equal(p.arg, 'shampoo');
  const dirty = V.hygiene;
  assert.equal(LU.actions.run('jobPerk', 'shampoo', V).key, 'perk.done.shampoo');
  assert.equal(V.hygiene, dirty - 1000);
  assert.ok(!LU.actions.available('Hairdressers', V).some((a) => a.id === 'jobPerk'));
  assert.equal(LU.actions.run('jobPerk', 'shampoo', V), null);
});

test('사무·IT 대리부터는 집(Bedroom)에서도 근무할 수 있다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  LU.conditions.apply('cert', { part: 'computer', severity: 1 });
  hire(ctx, MON, 'it');
  const J = LU.state.sys('career').job;
  const V = game(ctx, at(TUE, 16));
  assert.ok(!LU.actions.available('Bedroom', V).some((a) => a.id === 'jobWork'));
  assert.ok(LU.actions.available('Office Lobby', V).some((a) => a.id === 'jobWork'));
  J.rank = 2;
  const w = LU.actions.available('Bedroom', V).find((a) => a.id === 'jobWork');
  assert.equal(w.label, 'job.workHome');
  LU.actions.run('jobWork', null, V);
  assert.equal(J.owed, 4 * LU.career.wage('it', 2));
});

test('다시 들어가면 예전 최고 직급 바로 아래에서 시작한다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = hire(ctx);
  LU.state.sys('career').job.rank = 3;
  LU.state.sys('career').best.retail = 3;
  LU.actions.run('jobQuit', null, V);
  assert.equal(LU.career.startRank('retail'), 2);
  assert.equal(LU.career.startRank('food'), 0);
});

test('일하는 곳마다 평소 갈래의 나가는 길이 있어야 링크가 붙는다', () => {
  const { LU } = loadMod();
  const F = LU.career.FIELDS;
  for (const f of Object.keys(F)) assert.ok(F[f].place && F[f].exit, f);
  same([...new Set(Object.values(F).map((x) => x.place))].sort(), ['Docks', 'Hairdressers', 'Hospital Foyer', 'Museum', 'Ocean Breeze', 'Office Lobby', 'Police Station', 'Supermarket']);
});

test('그만두기: 쌓인 급여를 받고 기록에 남는다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = hire(ctx);
  V = game(ctx, at(TUE, 16));
  LU.actions.run('jobWork', null, V);
  const owed = LU.state.sys('career').job.owed;
  V = game(ctx, at(WED, 10));
  const r = LU.actions.run('jobQuit', null, V);
  assert.equal(r.key, 'job.done.quitPaid');
  assert.equal(V.money, owed);
  assert.equal(LU.state.sys('career').history[0].why, 'quit');
});

