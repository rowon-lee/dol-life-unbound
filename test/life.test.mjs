import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod as load, dol, START, quietPower } from './harness.mjs';

// 도시 권력 노선의 채용 보정치(재개발·긴축 등) 없이 본다
const loadMod = () => quietPower(load());

const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
const START_DAY = Math.floor(START / 86400); // 2022-09-03 (하네스 시작일)

/** 절대 날짜 d의 hh시로 시간을 흘린다 */
function goto(ctx, d, hh = 12, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol((d - START_DAY) * 24 + hh - 7, V.sleepStat || 0), { hunger: 0, thirst: 0, tiredness: 0 }, extra || {});
  ctx.LU.clock.tick(V);
  ctx.LU.events.emit('passage:end', V); // 게임에서는 boot.js가 패시지마다 보낸다
  return V;
}
const lines = (ctx) => ctx.LU.state.core().summary.lines.map((l) => l.key);
const age = (LU) => Math.round(LU.mod.value('life.age', 0));

test('달력: 원본 DateTime과 같은 그레고리력 (서기 1년 1월 1일 = 0)', () => {
  const { LU } = loadMod();
  assert.equal(LU.clock.dayOf(1, 1, 1), 0);
  assert.equal(LU.clock.dayOf(2022, 9, 4), 738401); // 원본 기본 시작일
  same(LU.clock.date(738401), { year: 2022, month: 9, day: 4 });
  for (const d of [0, 59, 365, 730484, 738400, 738580, 1000000]) {
    const t = LU.clock.date(d);
    assert.equal(LU.clock.dayOf(t.year, t.month, t.day), d);
  }
  same(LU.clock.date(LU.clock.dayOf(2024, 2, 29)), { year: 2024, month: 2, day: 29 });
  assert.equal(LU.clock.dayOf(2023, 2, 29), LU.clock.dayOf(2023, 2, 28)); // 평년에는 말일로
  // 2023년 7월 첫 월요일은 3일 → 여름 학기 마지막 날은 6월 30일(금)
  same(LU.clock.date(LU.school.lastSchoolDay(2023)), { year: 2023, month: 6, day: 30 });
  assert.equal(LU.clock.weekDay(LU.school.lastSchoolDay(2023)), 6);
  assert.equal(LU.clock.dateText(738401), '2022년 9월 4일');
});

test('원본 생일을 읽는다 (기본 9월 3일)', () => {
  const { LU } = loadMod();
  same(LU.game.birthday({ birthmonth: 'september', birthday: 3 }), { month: 9, day: 3 });
  same(LU.game.birthday({ birthmonth: 'February', birthday: 29 }), { month: 2, day: 29 });
  same(LU.game.birthday({}), { month: 9, day: 3 });
});

test('학생인 동안은 18살에 멈춘다: 생일이 와도 그대로', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const bday = LU.clock.dayOf(2022, 10, 1);
  goto(ctx, bday - 3, 12, { birthmonth: 'october', birthday: 1 });
  assert.equal(age(LU), 18);
  assert.ok(LU.conditions.has('age_young'));
  goto(ctx, bday, 8);
  assert.ok(lines(ctx).includes('life.report.birthdayFrozen'));
  assert.equal(LU.state.sys('life').age, 18);
  assert.equal(LU.state.sys('life').flowing, false);
  assert.ok(LU.panel.html(ctx.State.variables).indexOf('학생인 동안은 생일이 와도 나이를 먹지 않는다') > 0);
});

test('학년 말에 졸업하면 나이가 흐르고, 다음 생일에 19살', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  goto(ctx, START_DAY + 1);
  const S = LU.state.sys('education').school;
  assert.equal(S.gradYear, 2023);
  const last = LU.school.lastSchoolDay(2023);
  goto(ctx, last, 14);
  assert.equal(S.status, 'enrolled');
  goto(ctx, last + 1, 8);
  assert.ok(lines(ctx).includes('school.graduated'));
  assert.equal(S.status, 'graduated');
  assert.ok(LU.conditions.has('graduate'));
  const L = LU.state.sys('life');
  assert.equal(L.flowing, true);
  assert.equal(L.since, last + 1);
  // 기분에 졸업 기억이 남는다
  assert.ok(LU.mind.target(ctx.State.variables).parts.some((p) => p.key === 'mood.why.edu.schoolGraduated'));
  // 2023-09-03 생일
  const bday = LU.clock.dayOf(2023, 9, 3);
  goto(ctx, bday - 1, 20);
  assert.equal(age(LU), 18);
  goto(ctx, bday, 7);
  assert.ok(lines(ctx).includes('life.report.birthday'));
  assert.equal(age(LU), 19);
  assert.ok(LU.panel.html(ctx.State.variables).indexOf('19살') > 0);
});

test('결석이 너무 많으면 유급: 한 해 더 다니고 다음 학년 말에 다시 심사', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  goto(ctx, START_DAY + 1, 12, { schoolLessonsMissed: { science: 0 } });
  goto(ctx, START_DAY + 2, 12); // 학적부 기준을 잡는다
  const S = LU.state.sys('education').school;
  goto(ctx, START_DAY + 100, 12, { schoolLessonsMissed: { science: 320 } });
  assert.equal(S.yearMissed, 320);
  goto(ctx, LU.school.lastSchoolDay(2023) + 1, 8);
  assert.ok(lines(ctx).includes('school.retained.absent'));
  same([S.status, S.gradYear, S.retained, S.yearMissed], ['enrolled', 2024, 1, 0]);
  assert.equal(LU.state.sys('life').flowing, false);
  goto(ctx, LU.school.lastSchoolDay(2024) + 1, 8);
  assert.equal(S.status, 'graduated');
});

test('F가 셋 이상이면 유급', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  goto(ctx, START_DAY + 1, 12, { sciencetrait: -1, mathstrait: -1, englishtrait: -1, historytrait: 1 });
  goto(ctx, LU.school.lastSchoolDay(2023) + 1, 8);
  assert.ok(lines(ctx).includes('school.retained.grades'));
});

test('자퇴: 복도 → 교무실, 확인하고 내면 되돌릴 수 없고 그날부터 나이가 흐른다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  // 2022-09-05 월요일 10시
  let V = goto(ctx, LU.clock.dayOf(2022, 9, 5), 10, { lessonmissed: 30, lessonmissedtext: 3 });
  const hall = LU.actions.available('Hallways', V);
  same(hall.map((a) => [a.label, a.to]), [['school.office', 'LU School Office']]);
  // 밤이나 방학(원본 $schoolstate)에는 닫힘
  assert.equal(LU.actions.available('Hallways', Object.assign({}, V, { schoolstate: 'daynoschool' }))[0].disabled, 'school.officeClosed');
  let acts = LU.actions.available('LU School Office', V);
  assert.ok(acts.some((a) => a.id === 'schoolQuitAsk'));
  assert.equal(acts.some((a) => a.id === 'schoolQuit'), false);
  assert.equal(LU.actions.run('schoolQuit', null, V), null); // 확인 없이 안 됨
  LU.actions.run('schoolQuitAsk', null, V);
  acts = LU.actions.available('LU School Office', V);
  same(acts.map((a) => a.id || a.label), ['school.officeStatus', 'school.officeMissed', 'school.quitWarn', 'schoolQuit', 'schoolQuitAsk', 'school.leaveOffice']);
  assert.equal(LU.actions.run('schoolQuit', null, V).key, 'school.done.quit');
  const S = LU.state.sys('education').school;
  same([S.status, S.doneDay], ['dropout', LU.clock.dayOf(2022, 9, 5)]);
  assert.ok(LU.conditions.has('dropout'));
  assert.ok(Math.abs(LU.mod.value('career.hire', 0) + 0.1) < 1e-9);
  assert.equal(LU.state.sys('life').flowing, true);
  // 원본 결석 벌점은 비워 둔다
  same([V.lessonmissed, V.lessonmissedtext], [0, 0]);
  V = goto(ctx, LU.clock.dayOf(2022, 9, 6), 9, { lessonmissed: 5, lessonmissedtext: 5 });
  LU.events.emit('passage:end', V);
  same([V.lessonmissed, V.lessonmissedtext], [0, 0]);
  // 학생이 아니면 교무실 링크도 없다
  same(LU.actions.available('Hallways', V), []);
  same(LU.actions.available('LU School Office', V).map((a) => a.label), ['school.notStudent', 'school.leaveOffice']);
  // 첫 생일(2023-09-03)에 19살
  goto(ctx, LU.clock.dayOf(2023, 9, 3), 8);
  assert.equal(age(LU), 19);
});

test('빨리감기: 여러 해가 한 번에 흘러도 생일 수만큼 나이가 든다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  goto(ctx, START_DAY + 1);
  goto(ctx, LU.school.lastSchoolDay(2023) + 1, 8); // 졸업
  goto(ctx, LU.clock.dayOf(2033, 9, 2), 12); // 생일 10번 (2023~2032)
  assert.equal(age(LU), 28);
  assert.ok(lines(ctx).includes('life.report.aged'));
  goto(ctx, LU.clock.dayOf(2040, 9, 3), 12); // 2033~2040
  assert.equal(age(LU), 36);
  assert.ok(LU.conditions.has('age_prime'));
  assert.equal(LU.conditions.has('age_young'), false);
});

test('정년: 그 나이가 되면 물러나고, 정년이 지난 직업에는 못 들어간다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = goto(ctx, START_DAY + 1, 12, { money: 0 });
  const D = LU.careerData;
  assert.equal(D.retireAge('corp', 0), 60);
  assert.equal(D.retireAge('teacher', 3), 62);
  assert.equal(D.retireAge('writer', 0), null);
  same([D.retireAge('army', 0), D.retireAge('army', 4), D.retireAge('army', 11), D.retireAge('army', 18)], [null, 40, 43, 63]);
  LU.career._sys; // 직업 시스템 로드 확인
  LU.state.sys('career').job = null;
  // 59살 회사원
  LU.state.sys('life').age = 59;
  LU.life.refresh();
  assert.equal(LU.career.blocker('corp', V) && LU.career.blocker('corp', V).key === 'job.tooOld', false);
  LU.state.sys('life').age = 60;
  LU.life.refresh();
  assert.equal(LU.career.blocker('retail', V).key, 'job.tooOld');
  assert.equal(LU.career.blocker('writer', V), null);
  // 일하던 중 정년
  LU.state.sys('life').age = 59;
  LU.life.refresh();
  const s = LU.state.sys('career');
  s.job = { field: 'retail', rank: 2, since: START_DAY, rankSince: START_DAY, probation: START_DAY, probationDone: true, shifts: 0, rankShifts: 0, perf: 70, warnings: 0, streak: 0, owed: 1500, worked: [], perkDay: null, checked: START_DAY + 1, paidUntil: START_DAY + 1, reviews: 0, period: { n: 0, score: 0, late: 0, missed: 0 }, grade: null, dRun: 0, step: 0, waited: 0 };
  LU.state.sys('life').age = 60;
  LU.life.refresh();
  V = goto(ctx, START_DAY + 2, 8);
  assert.ok(lines(ctx).includes('job.retired'));
  assert.equal(s.job, null);
  assert.equal(s.history[0].why, 'retired');
  assert.equal(V.money, 1500);
});

test('군인: 계급 정년이 지나면 다음 계급으로 못 올라간다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  goto(ctx, START_DAY + 1);
  LU.state.sys('life').age = 41;
  LU.life.refresh();
  const J = { field: 'army', rank: 3, rankSince: START_DAY - 1000, rankShifts: 999, grade: 'S' };
  assert.ok(LU.career.promotion(J, START_DAY + 1).miss.includes('age')); // 41살 병장 → 하사(정년 40) 안 됨
  LU.state.sys('life').age = 30;
  LU.life.refresh();
  same(LU.career.promotion(J, START_DAY + 1).miss, []);
});

test('예전 세이브(스키마 6)에도 나이·고등학교 칸이 생긴다', () => {
  const ctx = loadMod();
  const { LU, State } = ctx;
  const lu = State.variables.lu;
  lu.schema = 6;
  delete lu.sys.life;
  delete lu.sys.education.school;
  LU.state.ensure();
  assert.equal(lu.schema, LU.state.SCHEMA);
  assert.equal(lu.sys.life.age, 18);
  assert.equal(LU.education.fill(lu.sys.education).school.status, 'enrolled');
});
