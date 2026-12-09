import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod as load, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

// 시작일은 토요일. at(일, 시) = 시작일부터 며칠째 몇 시
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const MON = 2;

/** 노동만 켠다(일터·도시는 조용히). 굴림은 LU.labour.rand로 정한다(배열이면 차례로, 끝나면 마지막 값) */
function calm(r = 0.99) {
  const ctx = quietHunger(quietMask(quietCity(load())));
  ctx.LU.labour.RULE.off = false;
  roll(ctx, r);
  return ctx;
}
function roll(ctx, r) {
  if (Array.isArray(r)) {
    const q = r.slice();
    ctx.LU.labour.rand = () => (q.length > 1 ? q.shift() : q[0]);
  } else ctx.LU.labour.rand = () => r;
}
function game(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), { tiredness: 0, stress: 0, stressmax: 100000, trauma: 0, traumamax: 5000 }, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
/** 졸업한 정규직으로 들어간다(월~금 근무표) */
function hire(ctx, field, day = MON) {
  const { LU } = ctx;
  LU.conditions.apply('graduate', { severity: 1, src: 'education' });
  const V = game(ctx, at(day, 8), { money: 0 });
  const roll0 = LU.rng.random;
  LU.rng.random = () => 0.01;
  const r = LU.actions.run('jobApply', field, V);
  LU.rng.random = roll0;
  assert.equal(r.key, 'job.done.hired');
  return V;
}
const job = (ctx) => ctx.LU.state.sys('career').job;
const ids = (rows) => rows.map((a) => a.id).filter(Boolean);
const lines = (LU) => LU.state.core().summary.lines.map((l) => l.key);
const fakeCtx = () => {
  const out = [];
  return { out, report: (key) => out.push(key) };
};
const day = (LU) => LU.state.core().day;
/** 근무를 건너뛰어 rel일 hh시로(그 사이 결근으로 안 친다) */
function jump(ctx, rel, hh, mm = 0, extra) {
  const J = job(ctx);
  if (J) J.checked = Math.max(J.checked, J.since - MON + rel - 1);
  return game(ctx, at(rel, hh, mm), extra);
}
/** 하루씩 자정을 넘겨 근무일마다 근무한다(days일) */
function workDays(ctx, from, days, passage, extra) {
  const { LU } = ctx;
  let V;
  for (let d = from; d < from + days; d++) {
    V = game(ctx, at(d, 9, 30), extra);
    const rows = LU.actions.available(passage, V);
    if (ids(rows).includes('jobWork')) LU.actions.run('jobWork', null, V);
  }
  return V;
}

test('노조: 수습 뒤 근무지에서 가입, 갑질 상사는 눈 밖. 조합비 1%, 정리해고 반, 괴롭힘 신고 +25%p', () => {
  const ctx = calm();
  const { LU } = ctx;
  hire(ctx, 'courier', MON);
  const J = job(ctx);
  let V = game(ctx, at(MON + 1, 10));
  const r0 = LU.actions.available('Bus Station', V).find((a) => a.id === 'labJoin');
  assert.equal(r0.disabled, 'lbr.why.probation');
  V = jump(ctx, MON + 15, 10);
  LU.workplace.ensure(J);
  J.boss = { t: 'abusive', fav: 50, since: -100 };
  assert.equal(LU.actions.run('labJoin', null, V).key, 'lbr.done.joinHostile');
  assert.equal(J.boss.fav, 38);
  assert.ok(LU.labour.member(J));
  const c = fakeCtx();
  assert.equal(LU.labour.payday(J, 10000, c), 9900);
  assert.deepEqual(c.out, ['lbr.dues']);
  assert.equal(LU.labour.layoffMul(J), 0.5);
  assert.equal(LU.labour.reportBonus(J), 0.25);
  // 혼자 하는 일(집이 근무지)과 음식 업종은 노조가 없다
  assert.equal(LU.labour.strength({ field: 'writer' }), 0);
  assert.equal(LU.labour.strength({ field: 'chef' }), 0);
  assert.equal(LU.actions.run('labQuit', null, V).key, 'lbr.done.unionQuit');
  assert.equal(LU.labour.layoffMul(J), 1);
});

test('파업: 조합원은 알리는 날 명단에 오르고, 파업 근무일은 결근이 아니다. 이기면 호봉 +4%와 파업 기금', () => {
  const ctx = calm(0.99);
  const { LU } = ctx;
  hire(ctx, 'courier', MON);
  const J = job(ctx);
  LU.labour.ensure(J).union = true;
  J.probation = -1;
  // 다음 정산에서 파업이 잡힌다(굴림 0), 길이 3일
  roll(ctx, 0);
  jump(ctx, MON + 7, 8); // 월요일 아침
  const S = J.lab.strike;
  assert.ok(S, lines(LU).join(','));
  assert.ok(lines(LU).includes('lbr.strikeCalledMember'));
  assert.equal(S.choice, 'join');
  assert.equal(S.from, day(LU) + 3);
  assert.equal(S.to, S.from + 2);
  const wd = (d) => [2, 3, 4, 5, 6].includes(LU.clock.weekDay(d));
  for (let d = S.from; d <= S.to; d++) assert.equal(J.worked.includes(d), wd(d), '파업 근무일은 근무로 친다');
  roll(ctx, 0.99);
  // 파업 전 근무일은 일한다
  workDays(ctx, MON + 7, 3, 'Bus Station');
  J.checked = Math.max(J.checked, S.from - 1); // 파업 전 날은 이 시험에서 안 본다(씨앗에 따라 감기로 빠질 수 있다)
  const warn = J.warnings;
  const step = J.step || 0;
  // 파업 날: 근무 줄이 없고 피켓이 있다
  let V = game(ctx, at(MON + 10, 10));
  assert.equal(day(LU), S.from);
  const rows = LU.actions.available('Bus Station', V);
  assert.ok(!ids(rows).includes('jobWork'));
  assert.ok(ids(rows).includes('labPicket'));
  assert.equal(LU.actions.run('labPicket', null, V).key, 'lbr.done.picket');
  assert.equal(S.pk, 1);
  // 끝난 다음 날 이긴다(굴림 0)
  roll(ctx, 0);
  const money0 = V.money || 0;
  V = game(ctx, at(MON + 13, 8), { money: money0 });
  assert.equal(J.lab.strike, null);
  assert.equal(J.warnings, warn, '파업 날은 결근이 아니다');
  assert.ok(lines(LU).includes('lbr.strikeWon'), lines(LU).join(','));
  assert.ok(lines(LU).includes('lbr.fund'));
  assert.equal(J.step, step + 4);
  assert.ok(V.money > money0, '파업 기금');
});

test('파업 불참: 조합원이 빠지겠다고 하면 노조에서 쫓겨나고 scabbed, 파업 날은 다시 근무일, 들어가면 스트레스', () => {
  const ctx = calm(0);
  const { LU } = ctx;
  hire(ctx, 'courier', MON);
  const J = job(ctx);
  LU.labour.ensure(J).union = true;
  J.probation = -1;
  LU.workplace.ensure(J);
  jump(ctx, MON + 7, 8);
  const S = J.lab.strike;
  assert.ok(S);
  roll(ctx, 0.99);
  let V = game(ctx, at(MON + 7, 10));
  assert.equal(LU.actions.run('labCross', null, V).key, 'lbr.done.cross');
  assert.equal(S.choice, 'cross');
  assert.ok(!LU.labour.member(J));
  assert.ok(LU.conditions.has('scabbed'));
  for (let d = S.from; d <= S.to; d++) assert.ok(!J.worked.includes(d), '파업 날은 다시 근무일');
  const join = LU.actions.available('Bus Station', V).find((a) => a.id === 'labJoin');
  assert.equal(join.disabled, 'lbr.why.banned');
  V = jump(ctx, MON + 10, 9, 30);
  assert.equal(day(LU), S.from);
  const r = LU.actions.run('jobWork', null, V);
  assert.ok(r.more.map((m) => m.key).includes('lbr.scabShift'));
});

test('파업이 지면 나간 사람이 상사 눈 밖, 조합원 아닌 사람은 보복 해고될 수 있다', () => {
  const ctx = calm(0);
  const { LU } = ctx;
  hire(ctx, 'courier', MON);
  const J = job(ctx);
  J.probation = -1;
  LU.workplace.ensure(J);
  J.boss = { t: 'fair', fav: 50, since: -100 };
  jump(ctx, MON + 7, 8);
  const S = J.lab.strike;
  assert.ok(lines(LU).includes('lbr.strikeCalled'));
  assert.equal(S.choice, null, '조합원이 아니면 정하지 않았다');
  let V = game(ctx, at(MON + 7, 10));
  assert.equal(LU.actions.run('labStrike', null, V).key, 'lbr.done.strike');
  assert.equal(J.boss.fav, 40);
  // 진다(0.99), 보복 해고(0)
  roll(ctx, [0.99, 0]);
  V = jump(ctx, MON + 13, 8);
  assert.ok(lines(LU).includes('lbr.strikeLost'));
  assert.equal(J.fireNext, 'job.firedStrike');
  game(ctx, at(MON + 14, 8));
  assert.equal(job(ctx), null);
  assert.ok(lines(LU).includes('job.firedStrike'));
});

test('이직 제안: 평가 S면 25%로 한 직급 위 제안, 옮기면 수습부터 다시. 붙잡기는 호봉 또는 상사 눈 −25', () => {
  const ctx = calm(0);
  const { LU } = ctx;
  hire(ctx, 'retail', MON);
  const J = job(ctx);
  J.rank = 1;
  J.probation = -1;
  LU.workplace.ensure(J);
  J.boss = { t: 'fair', fav: 50, since: -100 };
  const c = fakeCtx();
  LU.labour.reviewed(J, 'S', day(LU), c);
  assert.equal(J.lab.offer, null, '들어온 지 한 해가 안 됐다');
  J.since = day(LU) - 400;
  J.rankSince = day(LU) - 2000;
  LU.labour.reviewed(J, 'B', day(LU), c);
  assert.equal(J.lab.offer, null, 'B는 제안이 없다');
  LU.labour.reviewed(J, 'S', day(LU), c);
  assert.equal(c.out.join(), 'lbr.offer');
  // 다음 직급 자격이 없으면 제안도 없다(상점 4번째 직급은 컴퓨터 자격증)
  const Jq = { field: 'retail', rank: 2, probation: -1, since: -1000, rankSince: -5000 };
  LU.labour.reviewed(Jq, 'S', day(LU), fakeCtx());
  assert.equal(Jq.lab.offer, null);
  assert.equal(J.lab.offer.to, 2);
  // 붙잡기 실패(0.99), 제안은 남음(0.99)
  roll(ctx, 0.99);
  let V = game(ctx, at(MON, 12));
  assert.equal(LU.actions.run('labOfferCounter', null, V).key, 'lbr.done.counterLost');
  assert.equal(J.boss.fav, 25);
  assert.ok(J.lab.offer);
  assert.ok(!ids(LU.actions.available('Supermarket', V)).includes('labOfferCounter'), '한 번만');
  // 집에서 받아들인다
  assert.ok(ids(LU.actions.available('Bedroom', V)).includes('labOfferTake'));
  const r = LU.actions.run('labOfferTake', null, V);
  assert.equal(r.key, 'lbr.done.offerTake');
  const N = job(ctx);
  assert.notEqual(N, J);
  assert.equal(N.rank, 2);
  assert.equal(N.step, 3);
  assert.equal(N.probation, day(LU) + LU.career.RULE.probationDays);
  assert.equal(N.boss, undefined, '상사는 처음 근무할 때 새로');
  assert.equal(LU.state.sys('career').history[0].why, 'quit');
  // 붙잡기 성공
  const ctx2 = calm(0);
  hire(ctx2, 'retail', MON);
  const J2 = job(ctx2);
  J2.rank = 1;
  J2.probation = -1;
  J2.since = day(ctx2.LU) - 400;
  J2.rankSince = day(ctx2.LU) - 2000;
  ctx2.LU.workplace.ensure(J2);
  J2.boss = { t: 'fair', fav: 50, since: -100 };
  ctx2.LU.labour.reviewed(J2, 'A', day(ctx2.LU), fakeCtx());
  const V2 = game(ctx2, at(MON, 12));
  assert.equal(ctx2.LU.actions.run('labOfferCounter', null, V2).key, 'lbr.done.counterWon');
  assert.equal(J2.step, 5);
  assert.equal(J2.boss.fav, 40);
  assert.equal(J2.lab.offer, null);
  // 호봉이 맨 위 + 10%p면 더 붙잡아 주지 않는다
  J2.lab.offer = { to: 2, step: 3, until: day(ctx2.LU) + 5, countered: false, g: 'S' };
  J2.step = ctx2.LU.career.RULE.stepMax + 10;
  assert.notEqual(ctx2.LU.actions.run('labOfferCounter', null, V2).key, 'lbr.done.counterWon');
  assert.equal(J2.step, ctx2.LU.career.RULE.stepMax + 10);
  // 공공 업종은 제안이 없다
  const J3 = { field: 'politician', rank: 3, probation: -1, since: -1000, rankSince: -5000 };
  ctx2.LU.labour.reviewed(J3, 'S', 100, fakeCtx());
  assert.equal(J3.lab.offer, null);
});

test('연차: 정규직 수습 뒤 15일. 내일·한 주를 쉬면 근무로 쳐서 급여, 결근 아님. 해가 바뀌면 남은 연차 수당 또는 사라짐', () => {
  const ctx = calm();
  const { LU } = ctx;
  hire(ctx, 'retail', MON);
  const J = job(ctx);
  let V = game(ctx, at(MON + 1, 12));
  assert.equal(LU.labour.leaveInfo(J, day(LU)), null, '수습 중');
  V = jump(ctx, MON + 14, 20); // 월요일 저녁
  J.worked.push(day(LU));
  const lv = LU.labour.leaveInfo(J, day(LU));
  assert.deepEqual([lv.total, lv.left], [15, 15]);
  const rows = LU.actions.available('Bedroom', V).filter((a) => a.id === 'labLeave');
  assert.equal(rows.map((a) => a.arg).join(','), 'day,week', '오늘 연차는 근무지에서만(몸이 안 움직이는 날 빼고)');
  const owed = J.owed;
  const r = LU.actions.run('labLeave', 'week', V);
  assert.equal(r.key, 'lbr.done.leave.week');
  assert.equal(r.vars.n, 5);
  assert.ok(J.owed > owed);
  assert.equal(LU.labour.leaveInfo(J, day(LU)).left, 10);
  const warn = J.warnings;
  V = game(ctx, at(MON + 22, 8));
  assert.equal(J.warnings, warn, '연차는 결근이 아니다');
  // 해가 바뀐다: 상점은 사라지고, 사무직은 수당
  J.lab.lv.yr = -1;
  const c = fakeCtx();
  LU.workplace.RULE.off = true;
  game(ctx, at(MON + 23, 8));
  assert.ok(lines(LU).includes('lbr.leaveLost'));
  J.field = 'insurance';
  J.lab.lv = { yr: -1, used: 0 };
  const o2 = J.owed;
  game(ctx, at(MON + 24, 8));
  assert.ok(lines(LU).includes('lbr.leavePaid'), lines(LU).join(','));
  assert.ok(J.owed > o2);
  void c;
});

test('번아웃: 지침이 근무로 쌓여 65 넘으면 상태, 85 넘으면 몸이 안 움직이는 날. 쉬면 빠진다', () => {
  const ctx = calm(0.99);
  const { LU } = ctx;
  LU.labour.RULE.strike.perYear = 0;
  hire(ctx, 'retail', MON);
  const J = job(ctx);
  J.probation = -1;
  LU.workplace.ensure(J);
  J.boss = { t: 'abusive', fav: 50, since: -100 };
  // 스트레스가 높은 채 5주 근무
  workDays(ctx, MON + 1, 35, 'Supermarket', { stress: 90000 });
  const b = LU.labour.burn();
  assert.ok(b > 65, '지침 ' + b);
  assert.ok(LU.conditions.has('burnout'));
  assert.ok(LU.mod.value('mind.focus', 1) < 1);
  // 85 넘으면 몸이 안 움직이는 날(굴림 0)
  roll(ctx, 0);
  let d0 = MON + 36;
  while (![2, 3, 4, 5, 6].includes(LU.clock.weekDay(J.since - MON + d0 + 1))) d0++;
  Object.assign(LU.state.sys('career').burn, { v: 100, at: J.since - MON + d0 + 1 });
  let V = jump(ctx, d0 + 1, 8);
  assert.ok(lines(LU).includes('lbr.frozen'), lines(LU).join(','));
  assert.equal(J.lab.frozen, day(LU));
  V = game(ctx, at(d0 + 1, 9, 30));
  const w = LU.actions.available('Supermarket', V).find((a) => a.id === 'jobWork');
  assert.equal(w.disabled, 'lbr.why.frozen');
  assert.equal(LU.actions.run('jobWork', null, V), null);
  // 집에서 전화로 오늘 연차
  const t = LU.actions.available('Bedroom', V).find((a) => a.id === 'labLeave' && a.arg === 'today');
  assert.ok(t);
  assert.equal(LU.actions.run('labLeave', 'today', V).key, 'lbr.done.leave.today');
  // 한 달 쉬면 빠진다
  roll(ctx, 0.99);
  LU.actions.run('jobQuit', null, V);
  game(ctx, at(d0 + 40, 8));
  assert.ok(LU.labour.burn() < 5);
  assert.ok(!LU.conditions.has('burnout'));
});

test('번아웃은 업종·상사마다 다르게 쌓인다: 보통 상사 상점 정규 근무는 번아웃까지 안 간다', () => {
  const ctx = calm(0.99);
  const { LU } = ctx;
  hire(ctx, 'retail', MON);
  const J = job(ctx);
  J.probation = -1;
  LU.workplace.ensure(J);
  J.boss = { t: 'fair', fav: 50, since: -100 };
  workDays(ctx, MON + 1, 60, 'Supermarket');
  const b = LU.labour.burn();
  assert.ok(b > 20 && b < 65, '지침 ' + b);
  assert.ok(!LU.conditions.has('burnout'));
});

test('저장 형태 40: 옛 저장에 지침 칸이 생긴다', () => {
  const ctx = load();
  const { LU, State } = ctx;
  const lu = State.variables.lu;
  delete lu.sys.career.burn;
  lu.schema = 39;
  LU.state.ensure();
  assert.equal(lu.schema, LU.state.SCHEMA);
  assert.equal(lu.sys.career.burn, null);
});
