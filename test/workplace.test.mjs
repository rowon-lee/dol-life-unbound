import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod as load, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

// 시작일은 토요일. at(일, 시) = 시작일부터 며칠째 몇 시
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const MON = 2, TUE = 3, FRI = 6, SAT = 7;

/** 일터만 켠다(다른 시스템은 조용히). 굴림은 LU.workplace.rand로 정한다 */
function calm(r = 0.99) {
  const ctx = quietHunger(quietMask(quietCity(load())));
  ctx.LU.workplace.RULE.off = false;
  ctx.LU.workplace.rand = () => r;
  ctx.LU.workplace.RULE.boss.life = Infinity; // 상사가 저절로 바뀌지 않게
  return ctx;
}
function game(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), { tiredness: 0, stress: 0, stressmax: 100000, trauma: 0, traumamax: 5000 }, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
function hire(ctx, field, day = MON) {
  const { LU } = ctx;
  const V = game(ctx, at(day, 10), { money: 0 });
  const roll = LU.rng.random;
  LU.rng.random = () => 0.01;
  const r = LU.actions.run('jobApply', field, V);
  LU.rng.random = roll;
  assert.equal(r.key, 'job.done.hired');
  return V;
}
const job = (ctx) => ctx.LU.state.sys('career').job;
const ids = (rows) => rows.map((a) => a.id);
const wp = (LU, passage, V) => LU.actions.available(passage, V).filter((a) => /^wp/.test(a.id || ''));
const lines = (LU) => LU.state.core().summary.lines.map((l) => l.key);
const fakeCtx = () => {
  const out = [];
  return { out, report: (key) => out.push(key) };
};

test('술집 바텐더: 근무마다 업종 일·현금 팁, 퇴근길 야근 요청. 야근하면 수당과 상사 눈', () => {
  const ctx = calm(0);
  const { LU } = ctx;
  hire(ctx, 'bartender', MON);
  let V = game(ctx, at(FRI, 19), { money: 0 });
  const r = LU.actions.run('jobWork', null, V);
  assert.equal(r.key, 'job.done.work');
  const more = r.more.map((m) => m.key);
  assert.ok(more.includes('wp.ev.customer'), more.join(','));
  assert.ok(more.includes('wp.tips'));
  assert.ok(more.includes('wp.otAsk'));
  assert.equal(V.money, Math.round(150 * 4 * LU.pay.level()), '가장 적은 팁 × 4시간');
  assert.ok(V.stress >= 400 + 4 * 30, '진상 손님 스트레스');
  const J = job(ctx);
  // 퇴근길: 야근·비위 맞추기
  const rows = wp(LU, 'Pub', V);
  assert.ok(ids(rows).includes('wpOvertime') && ids(rows).includes('wpFlatter'));
  const owed = J.owed;
  const fav = J.boss.fav;
  assert.equal(LU.actions.run('wpOvertime', null, V).key, 'wp.done.ot');
  assert.equal(J.owed, owed + LU.career.payRate(J, LU.state.core().day) * 2);
  assert.ok(J.boss.fav > fav);
  assert.equal(LU.actions.run('wpOvertime', null, V), null, '한 번만');
  // 근무 전에는 사내 일이 없다
  V = game(ctx, at(SAT, 12));
  assert.equal(wp(LU, 'Pub', V).length, 0);
});

test('야근을 안 하면 다음 날 상사 눈 밖에 난다(꼰대는 두 배)', () => {
  const ctx = calm(0);
  const { LU } = ctx;
  hire(ctx, 'retail', MON);
  const J = job(ctx);
  LU.workplace.ensure(J);
  J.boss = { t: 'kkondae', fav: 50, since: -100 };
  let V = game(ctx, at(TUE, 16));
  LU.actions.run('jobWork', null, V);
  assert.equal(J.wp.ot, LU.state.core().day);
  const fav = J.boss.fav;
  V = game(ctx, at(TUE + 1, 8));
  assert.equal(J.wp.ot, null);
  assert.equal(J.boss.fav, fav - 6);
  assert.ok(lines(LU).includes('wp.otSkipped'));
});

test('상사 눈: 인사평가 점수 ±10, 진급 자리 ×0.5~1.5. 라이벌이 앞서면 ×0.6', () => {
  const ctx = calm();
  const { LU } = ctx;
  hire(ctx, 'retail', MON);
  const J = job(ctx);
  LU.workplace.ensure(J);
  J.boss = { t: 'fair', fav: 100, since: 0 };
  assert.equal(Math.round(LU.workplace.reviewAdj(J)), 10);
  assert.equal(LU.workplace.openingMul(J), 1.5);
  J.boss.fav = 0;
  assert.equal(Math.round(LU.workplace.reviewAdj(J)), -10);
  assert.equal(LU.workplace.openingMul(J), 0.5);
  J.boss = { t: 'absent', fav: 100, since: 0 };
  assert.equal(Math.round(LU.workplace.reviewAdj(J)), 4, '무관심한 상사는 덜 본다');
  J.boss = { t: 'fair', fav: 50, since: 0 };
  J.rival = { g: 'm', n: 1, fav: 80, hostile: 0.5, since: 0 };
  assert.equal(LU.workplace.openingMul(J), 0.6);
});

test('라이벌: 첫 평가 뒤 생기고, 앞서 있으면 먼저 진급해 떠난다. 공 가로채기는 7일에 한 번, 들키면 경고', () => {
  const ctx = calm(0);
  const { LU } = ctx;
  let V = hire(ctx, 'retail', MON);
  const J = job(ctx);
  J.probation = -1;
  LU.workplace.ensure(J);
  let c = fakeCtx();
  LU.workplace.reviewed(J, 'B', LU.state.core().day, c);
  assert.ok(J.rival);
  assert.ok(c.out.includes('wp.rivalNew'));
  // 가로채기
  V = game(ctx, at(TUE, 16));
  LU.actions.run('jobWork', null, V);
  const sc = J.period.score;
  assert.ok(ids(wp(LU, 'Supermarket', V)).includes('wpSteal'));
  assert.equal(LU.actions.run('wpSteal', null, V).key, 'wp.done.steal');
  assert.equal(J.period.score, sc + 10);
  const steal = wp(LU, 'Supermarket', V).find((a) => a.id === 'wpSteal');
  assert.equal(steal.disabled, 'wp.why.stealSoon');
  V = game(ctx, at(TUE + 7, 16));
  LU.actions.run('jobWork', null, V);
  LU.workplace.rand = () => 0.9;
  const w0 = J.warnings;
  assert.equal(LU.actions.run('wpSteal', null, V).key, 'wp.done.stealCaught');
  assert.equal(J.warnings, w0 + 1);
  // 앞선 라이벌이 먼저 진급한다
  LU.workplace.rand = () => 0;
  J.boss.fav = 40;
  J.rival.fav = 95;
  c = fakeCtx();
  LU.workplace.reviewed(J, 'B', LU.state.core().day, c);
  assert.ok(c.out.includes('wp.rivalPromoted'));
  assert.equal(J.rival, null);
  assert.ok(LU.state.sys('mind').memories.some((m) => m.k === 'job:overtaken'));
});

test('갑질 상사: 근무마다 스트레스, 14일 뒤 드러나면 신고. 받아들여지면 상사가 바뀌고, 아니면 8주 보복', () => {
  const ctx = calm(0.99);
  const { LU } = ctx;
  hire(ctx, 'retail', MON);
  const J = job(ctx);
  LU.workplace.ensure(J);
  J.boss = { t: 'abusive', fav: 50, since: -30 };
  let V = game(ctx, at(TUE, 16));
  LU.actions.run('jobWork', null, V);
  assert.ok(V.stress >= 4 * 30 * 1.3 + 200 - 1, 'stress ' + V.stress);
  assert.ok(ids(wp(LU, 'Supermarket', V)).includes('wpReport'));
  assert.equal(LU.actions.run('wpReport', null, V).key, 'wp.done.reportLost');
  assert.equal(J.boss.fav, 10);
  assert.ok(LU.workplace.reviewAdj(J) <= -18);
  assert.ok(!ids(wp(LU, 'Supermarket', V)).includes('wpReport'), '한 번만');
  // 다른 판: 받아들여진다
  const ctx2 = calm(0);
  hire(ctx2, 'retail', MON);
  const J2 = job(ctx2);
  ctx2.LU.workplace.ensure(J2);
  J2.boss = { t: 'abusive', fav: 50, since: -30 };
  ctx2.LU.workplace.rand = () => 0.99;
  const V2 = game(ctx2, at(TUE, 16));
  ctx2.LU.actions.run('jobWork', null, V2);
  ctx2.LU.workplace.rand = () => 0;
  assert.equal(ctx2.LU.actions.run('wpReport', null, V2).key, 'wp.done.reportWon');
  assert.notEqual(J2.boss.t === 'abusive' && J2.boss.since === -30, true);
});

test('임금 체불: 급여일에 안 주면 쌓이고, 시청 노동청 진정으로 받아 내거나 사장이 사라진다', () => {
  const ctx = calm(0.99);
  const { LU } = ctx;
  hire(ctx, 'bartender', MON);
  LU.workplace.CULTURE.food.arrears = 1;
  LU.workplace.RULE.arrears.back = 0;
  job(ctx).probation = -1; // 수습이 끝난 뒤(토요일 근무를 빠져도 잘리지 않게)
  let V = game(ctx, at(FRI, 19), { money: 0 });
  LU.actions.run('jobWork', null, V);
  const owed = job(ctx).owed;
  const m = V.money;
  V = game(ctx, at(FRI + 7, 8));
  const s = LU.state.sys('career');
  assert.ok(s.arrears && s.arrears.amount === owed, JSON.stringify(s.arrears));
  assert.ok(lines(LU).includes('wp.arrears'));
  assert.equal(V.money, m, '급여가 안 들어왔다');
  // 일요일에는 창구가 닫혀 있다
  const sun = game(ctx, at(FRI + 9, 10));
  assert.equal(wp(LU, 'Town Hall', sun).find((a) => a.id === 'wpArrears').disabled, 'wp.why.hallClosed');
  V = game(ctx, at(FRI + 10, 10)); // 월요일
  const r = LU.actions.run('wpArrears', null, V);
  assert.equal(r.key, 'wp.done.arrears');
  const due = s.arrears.case;
  LU.workplace.rand = () => 0;
  LU.workplace.CULTURE.food.arrears = 0;
  const m2 = V.money;
  V = game(ctx, at(FRI + 10 + (due - LU.state.core().day) + 1, 8));
  assert.ok(lines(LU).includes('wp.caseWon'));
  assert.equal(s.arrears, null);
  assert.ok(V.money - m2 >= Math.floor(owed * 0.95), '받아 냈다(연금 보험료 뗌) ' + (V.money - m2));
});

test('실적 직업: 계약이 되면 수당, 4주 동안 0건이면 평가 −10. 성과급은 업종과 등급대로', () => {
  const ctx = calm(0);
  const { LU } = ctx;
  hire(ctx, 'insurance', MON);
  const J = job(ctx);
  LU.workplace.ensure(J);
  J.boss = { t: 'fair', fav: 50, since: 0 };
  J.wp.sales = 0;
  assert.equal(LU.workplace.reviewAdj(J), -10);
  const V = game(ctx, at(SAT, 10));
  LU.workplace.RULE.evOdds = 0;
  const owed = J.owed;
  const r = LU.actions.run('jobWork', null, V);
  assert.ok(r.more.some((m) => m.key === 'wp.sale'));
  assert.ok(J.owed - owed >= LU.career.payRate(J, LU.state.core().day) * 4 * 4, '시급 × 4시간 × 4배 이상');
  assert.equal(J.wp.sales, 1);
  assert.equal(Math.round(LU.workplace.reviewAdj(J)), 0);
  // 성과급: 사무 업종 S면 4주 급여만큼
  const c = fakeCtx();
  const o = J.owed;
  LU.workplace.reviewed(J, 'S', LU.state.core().day, c);
  assert.ok(c.out.includes('wp.bonus'));
  assert.ok(J.owed > o);
  const c2 = fakeCtx();
  LU.workplace.reviewed(J, 'D', LU.state.core().day, c2);
  assert.ok(!c2.out.includes('wp.bonus'));
});

test('혼자 하는 일(집이 근무지)은 상사가 없다. 예전 세이브(스키마 38)에는 밀린 급여 자리가 생긴다', () => {
  const ctx = calm();
  const { LU } = ctx;
  hire(ctx, 'writer', MON);
  const J = job(ctx);
  LU.workplace.ensure(J);
  assert.equal(J.boss, null);
  assert.equal(LU.workplace.reviewAdj(J), 0);
  const s = LU.state.sys('career');
  delete s.arrears;
  LU.systems.career.migrate(s, 38);
  assert.equal(s.arrears, null);
});
