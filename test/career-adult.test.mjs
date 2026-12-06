import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod as load, dol, quietCity, quietMask, quietHunger } from './harness.mjs';
// 학교를 떠난 뒤의 일: 정규 근무표, 병가, 몸 쓰는 일
const loadMod = () => quietHunger(quietMask(quietCity(load())));
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60; // 시작일은 토요일
const MON = 2, TUE = 3, WED = 4, THU = 5, SAT = 7;
const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));

function game(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
function hire(ctx, field = 'retail', day = MON) {
  const { LU } = ctx;
  const V = game(ctx, at(day, 10), { money: 0, tiredness: 0, stress: 0, stressmax: 10000 });
  const roll = LU.rng.random;
  LU.rng.random = () => 0.01;
  const r = LU.actions.run('jobApply', field, V);
  LU.rng.random = roll;
  assert.equal(r.key, 'job.done.hired');
  return V;
}
const job = (ctx) => ctx.LU.state.sys('career').job;
/** 학교를 떠난 상태로(학적이 상태를 맞춘다) */
function leave(LU, status = 'graduated') {
  LU.education.fill(LU.state.sys('education')).school.status = status;
  LU.conditions.apply(status === 'graduated' ? 'graduate' : 'dropout', { severity: 1, src: 'education' });
}
const lines = (LU) => LU.state.core().summary.lines.map((l) => l.key);

test('정규 근무표: 학생 근무표의 성격에서 만든다(낮·밤·새벽·주말)', () => {
  const { LU } = loadMod();
  const J = LU.career.JOBS;
  const wk = (h) => Object.keys(h).map(Number).sort().join(',');
  same([wk(LU.career.fullHours(J.retail)), LU.career.fullHours(J.retail)[2]], ['2,3,4,5,6', [9, 18]]);
  same([wk(LU.career.fullHours(J.bartender)), LU.career.fullHours(J.bartender)[3]], ['3,4,5,6,7', [16, 24]]);
  same(LU.career.fullHours(J.fisher)[2], [5, 13]);
  same([wk(LU.career.fullHours(J.lifeguard)), LU.career.fullHours(J.lifeguard)[1]], ['1,4,5,6,7', [10, 19]]);
  // 모든 직업이 주 5일, 하루 8~9시간
  for (const f of Object.keys(J)) {
    const h = LU.career.fullHours(J[f]);
    assert.equal(Object.keys(h).length, 5, f);
    for (const d of Object.keys(h)) assert.ok(h[d][1] - h[d][0] >= 8, f);
  }
});

test('학생일 때는 시간제, 졸업·자퇴하면 정규 근무표로 바뀌고 한 번 알린다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = hire(ctx, 'retail', MON);
  const F = LU.career.JOBS.retail;
  assert.equal(LU.career.shiftNow(F, LU.actions.nowInfo(V)), null); // 학생 근무는 월요일 낮에 없다
  leave(LU, 'dropout');
  V = game(ctx, at(TUE, 1));
  assert.ok(lines(LU).includes('job.fullTime'));
  assert.equal(job(ctx).full, true);
  assert.equal(job(ctx).warnings, 0); // 바뀌기 전날은 옛 근무표로 셌다
  V = game(ctx, at(TUE, 10));
  const sh = LU.career.shiftNow(F, LU.actions.nowInfo(V));
  same([sh.start, sh.end], [9 * 60, 18 * 60]);
  // 다음 날에는 다시 알리지 않는다
  V = game(ctx, at(WED, 1));
  assert.ok(!lines(LU).includes('job.fullTime'));
  // 이미 학교를 떠난 뒤 들어간 직업은 처음부터 정규 근무
  const c2 = loadMod();
  leave(c2.LU);
  hire(c2, 'retail', MON);
  assert.equal(job(c2).full, true);
});

test('병가: 아프고 진단서가 있으면 결근 경고 없이 병가, 급여는 없다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  leave(LU);
  let V = hire(ctx, 'retail', MON);
  Object.assign(job(ctx), { probation: -1, probationDone: true });
  LU.body.injure('fracture', 'legR', { severity: 1 });
  LU.events.emit('med:treat', { injuries: true, flu: true }); // 진료
  V = game(ctx, at(THU, 1)); // 화·수 빠짐
  assert.equal(job(ctx).warnings, 0);
  assert.ok(lines(LU).includes('job.sickLeave'));
  assert.ok(job(ctx).sickUsed >= 2);
  assert.equal(job(ctx).owed, 0);
});

test('병가: 진단서가 없으면 무단결근, 약국 감기약은 진단서가 아니다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  leave(LU);
  hire(ctx, 'retail', MON);
  Object.assign(job(ctx), { probation: -1, probationDone: true });
  LU.body.injure('fracture', 'legR', { severity: 1 });
  LU.events.emit('med:treat', { flu: true }); // 약국 감기약(부상 치료 없음)
  game(ctx, at(WED, 1));
  assert.equal(job(ctx).warnings, 1);
  assert.ok(lines(LU).includes('job.missedNoNote'));
});

test('병가: 1년에 30일을 넘기면 권고사직, 수습 중에는 사흘', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  leave(LU);
  hire(ctx, 'retail', MON);
  Object.assign(job(ctx), { probation: -1, probationDone: true, sickUsed: 29, sickYear: 0 });
  LU.body.injure('fracture', 'legR', { severity: 1 });
  LU.events.emit('med:hospitalized', {});
  game(ctx, at(THU, 1)); // 29 + 2일
  assert.equal(job(ctx), null);
  assert.ok(lines(LU).includes('job.firedSick'));

  const c2 = loadMod();
  leave(c2.LU);
  hire(c2, 'retail', MON);
  c2.LU.body.injure('fracture', 'legR', { severity: 1 });
  c2.LU.events.emit('med:hospitalized', {});
  game(c2, at(SAT, 1)); // 화~금 수습 중 넷 빠짐
  assert.equal(job(c2), null);
  assert.ok(lines(c2.LU).includes('job.probationSick'));
});

test('병가 날마다 인사평가 점수가 조금 깎인다', () => {
  const grade = (sick) => {
    const ctx = loadMod();
    hire(ctx, 'retail', MON);
    Object.assign(job(ctx), { probation: -1, probationDone: true, checked: 10 ** 7, rankShifts: 0 });
    job(ctx).period = { n: 10, score: 700, late: 0, missed: 0, sick }; // 평균 70 → B
    game(ctx, at(MON + 28, 1));
    return job(ctx).grade;
  };
  same([grade(0), grade(5)], ['B', 'C']); // 병가 5일 = 20점
});

test('몸 쓰는 근무가 몸을 지킨다: 근력이 한도까지 오르고, 한도 밑이면 쉬어도 안 빠진다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = ctx.State.variables;
  Object.assign(V, { physique: 3000, physiquesize: 12000, athletics: 200, tiredness: 0 });
  LU.events.emit('job:worked', { field: 'docks', hours: 6, risk: 0.01, kinds: {} });
  assert.ok(V.physique > 3000 && V.athletics > 200);
  // 사무직은 몸이 늘지 않는다
  const p = V.physique;
  LU.events.emit('job:worked', { field: 'corp', hours: 8, risk: 0 });
  assert.equal(V.physique, p);
  // 한도(근력 최대의 55%) 위로는 오르지 않는다
  V.physique = 12000 * 0.6;
  LU.events.emit('job:worked', { field: 'docks', hours: 8, risk: 0.01, kinds: {} });
  assert.equal(V.physique, 12000 * 0.6);
  // 한도 밑의 몸은 근무만 하면 쉬어도 안 빠진다
  V.physique = 5000;
  LU.events.emit('job:worked', { field: 'docks', hours: 1, risk: 0.01, kinds: {} });
  const t = LU.state.sys('body').train;
  t.lastPhys = V.physique;
  const before = V.physique;
  LU.body.trainDaily(V, 1, t.lastGain + 5);
  assert.equal(V.physique, before);
});

test('진단서 기한: 보통 7일, 뼈가 부러졌으면 28일, 입원하면 14일', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const d = LU.state.core().day;
  const note = () => LU.state.sys('career').note - d;
  LU.events.emit('med:treat', { injuries: true });
  assert.equal(note(), 7);
  LU.events.emit('med:hospitalized', {});
  assert.equal(note(), 14);
  LU.body.injure('fracture', 'legR', { severity: 1 });
  LU.events.emit('med:treat', { injuries: true });
  assert.equal(note(), 28);
});

test('이력서: 최근 1년에 잘린 횟수만큼 채용 확률이 깎이고, 게시판에 적힌다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, at(MON, 10), { money: 0 });
  const p0 = LU.career.hireChance('retail', V);
  const d = LU.state.core().day;
  LU.state.sys('career').history = [
    { field: 'retail', rank: 0, from: d - 40, to: d - 30, why: 'fired', shifts: 2 },
    { field: 'cleaner', rank: 0, from: d - 20, to: d - 10, why: 'fired', shifts: 1 },
    { field: 'barista', rank: 0, from: d - 500, to: d - 400, why: 'fired', shifts: 1 }, // 1년 지남
    { field: 'chef', rank: 0, from: d - 9, to: d - 2, why: 'quit', shifts: 3 },
  ];
  assert.equal(Math.round((p0 - LU.career.hireChance('retail', V)) * 100), 20);
  const note = LU.actions.available('LU Jobs', V).find((a) => a.label === 'job.firedRecord');
  same(note.vars, { n: 2, pct: 20 });
});
