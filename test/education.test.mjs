import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol } from './harness.mjs';

const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const MON = 2;
const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));

function game(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), extra || {});
  ctx.LU.clock.tick(V);
  return V;
}

/** 시간을 흘린 뒤 잘 먹고 잘 쉰 상태로 */
function rested(ctx, hours) {
  const V = game(ctx, hours);
  Object.assign(V, { hunger: 0, thirst: 0, tiredness: 0 });
  ctx.LU.survival.refresh(V);
  return V;
}

test('시립 전문학교: 평일 저녁·토요일 낮에만 열고, 학과에 입학해야 과목을 듣는다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, at(MON, 12), { money: 20000, sciencetrait: 0, mathstrait: 0, englishtrait: 0, historytrait: 0 });
  assert.equal(LU.actions.available('Office Lobby', V).find((a) => a.label === 'edu.enter').disabled, 'edu.closed');
  V = game(ctx, at(MON, 18));
  assert.equal(LU.actions.available('Office Lobby', V).find((a) => a.label === 'edu.enter').to, 'LU Training');
  let acts = LU.actions.available('LU Training', V);
  same(acts.filter((a) => a.id === 'eduBrowse').map((a) => a.arg), Object.keys(LU.education.DEPTS));
  assert.equal(acts.filter((a) => a.id === 'eduEnroll').length, 0);
  // 정보통신과는 수학 C 이상
  LU.actions.run('eduBrowse', 'it', V);
  assert.equal(LU.actions.available('LU Training', V).find((a) => a.id === 'eduAdmit').disabled, 'edu.needGrade');
  LU.actions.run('eduBrowse', 'business', V);
  const admit = LU.actions.available('LU Training', V).find((a) => a.id === 'eduAdmit');
  same([admit.arg, admit.label, admit.disabled || null], ['business', 'edu.admit', null]);
  assert.equal(LU.actions.run('eduAdmit', 'business', V).key, 'edu.done.admit');
  assert.equal(V.money, 18000);
  acts = LU.actions.available('LU Training', V);
  same(acts.filter((a) => a.id === 'eduEnroll').map((a) => a.arg), ['computer', 'bookkeeping', 'marketing']);
  assert.equal(LU.actions.run('eduEnroll', 'computer', V).key, 'edu.done.enroll');
  assert.equal(V.money, 15000);
  // 다른 학과 과목은 못 듣는다
  assert.equal(LU.actions.run('eduEnroll', 'firstAid', V), null);
});

test('수업은 하루 한 번, 진도가 차면 시험, 붙으면 자격증 상태와 학과 학력 비율이 생긴다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  LU.body.RULE.fluPerHour = 0; // 감기·폐렴에 걸리면 집중력이 떨어져 수업 진도가 덜 찬다. 여기서는 수업 규칙만 본다
  let V = game(ctx, at(MON, 18), { money: 20000, tiredness: 0 });
  LU.actions.run('eduAdmit', 'business', V);
  LU.actions.run('eduEnroll', 'computer', V);
  for (let d = 0; d < 5; d++) {
    V = rested(ctx, at(MON + d, 18)); // 월~금
    const study = LU.actions.available('LU Training', V).find((a) => a.id === 'eduStudy');
    assert.equal(study.disabled, undefined, 'day ' + d);
    LU.actions.run('eduStudy', 'computer', V);
    if (d < 4) assert.equal(LU.actions.available('LU Training', V).find((a) => a.id === 'eduStudy').disabled, 'edu.doneToday');
  }
  assert.equal(LU.state.sys('education').courses.computer.progress, 100);
  LU.rng.random = () => 0.99; // 떨어짐
  assert.equal(LU.actions.run('eduExam', 'computer', V).key, 'edu.done.failed');
  assert.equal(LU.state.sys('education').courses.computer.progress, 80);
  V = rested(ctx, at(MON + 5, 11)); // 토요일 낮
  LU.actions.run('eduStudy', 'computer', V);
  LU.rng.random = () => 0.01;
  assert.equal(LU.actions.run('eduExam', 'computer', V).key, 'edu.done.passed');
  assert.ok(LU.conditions.has('cert', 'computer'));
  same(LU.state.sys('education').certs, ['computer']);
  // 컴퓨터 활용은 경영·회계과와 정보통신과 둘 다에 든다
  assert.equal(Math.round(LU.conditions.get('credential', 'business').severity * 3), 1);
  assert.equal(Math.round(LU.conditions.get('credential', 'it').severity * 3), 1);
  // 직업: 이제 자격증 조건은 통과
  assert.equal(LU.career.blocker('corp', V), null);
});

test('학과 과목을 다 따면 졸업장, 학과를 그만둬도 자격증은 남는다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, at(MON, 18), { money: 50000 });
  LU.actions.run('eduAdmit', 'culinary', V);
  const S = LU.state.sys('education');
  S.certs.push('foodHygiene', 'cooking');
  LU.actions.run('eduEnroll', 'menuPlanning', V);
  S.courses.menuPlanning.progress = 100;
  LU.rng.random = () => 0.01;
  assert.equal(LU.actions.run('eduExam', 'menuPlanning', V).key, 'edu.done.graduated');
  same(S.diplomas, ['culinary']);
  assert.equal(LU.conditions.get('credential', 'culinary').severity, 1);
  assert.equal(LU.career.startRank('chef'), 2); // 면허직: 조리 자격이 있으면 커미로 바로
  assert.equal(LU.actions.run('eduDrop', null, V).key, 'edu.done.drop');
  assert.equal(S.dept, null);
  assert.equal(S.certs.length, 3);
  // 졸업한 학과는 안내에 (졸업)으로 나오고 다시 입학할 수 없다
  LU.actions.run('eduBrowse', 'culinary', V);
  const acts = LU.actions.available('LU Training', V);
  assert.equal(acts.find((a) => a.arg === 'culinary' && a.id === 'eduBrowse').label, 'edu.deptRowDone');
  assert.ok(!acts.some((a) => a.id === 'eduAdmit'));
});

test('배고프면 진도가 덜 나가고, 교육 분야 직위는 진도를 올린다 (보정치)', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = rested(ctx, at(MON, 18));
  V.money = 20000;
  LU.actions.run('eduAdmit', 'business', V);
  LU.actions.run('eduEnroll', 'computer', V);
  LU.actions.run('eduEnroll', 'bookkeeping', V);
  LU.conditions.apply('pos_teacher', { severity: 1 });
  LU.actions.run('eduStudy', 'computer', V);
  assert.equal(LU.state.sys('education').courses.computer.progress, Math.round(20 * 1.4));
  LU.conditions.remove('pos_teacher');
  LU.conditions.apply('starving', { severity: 1 });
  LU.actions.run('eduStudy', 'bookkeeping', V);
  assert.ok(LU.state.sys('education').courses.bookkeeping.progress < 100 / 6);
});

test('학적부: 원본이 센 빠진 수업을 4주마다 성적표로 알리고, 많이 빠지면 무단결석', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const miss = (n) => ({ science: n, maths: 0, english: 0, history: 0, swimming: 0, housekeeping: 0 });
  let V = game(ctx, at(MON, 10), { schoolLessonsMissed: miss(0), sciencetrait: 2, mathstrait: 1, englishtrait: 0, historytrait: -1 });
  V = game(ctx, at(MON + 1, 1)); // 첫 정산: 기준
  V.schoolLessonsMissed = miss(12);
  V = game(ctx, at(MON + 2, 1));
  assert.equal(LU.state.sys('education').record.missed, 12);
  assert.ok(LU.conditions.has('truant'));
  assert.ok(LU.career.hireChance('retail', V) < 0.6);
  V = game(ctx, at(MON + 40, 1)); // 4주 주기가 바뀜
  const line = LU.state.core().summary.lines.find((l) => l.key === 'edu.reportCard');
  same(line.vars, { grades: '과학 B · 수학 C · 영어 D · 역사 F', missed: 12 });
  // 다음 주기에 안 빠지면 풀린다
  V = game(ctx, at(MON + 70, 1));
  assert.ok(!LU.conditions.has('truant'));
});

test('생활 창 칸: 나이, 몸, 싸움판, 병, 응급 구조, 정신 치료, 술, 죽지 않는 몸, 몸값, 연구소, 개조, 넷 침입, 거리 약, 무기, 감각 녹화, 마음, 가면, 사람, 옛사람, 법, 경찰 수배, 신분, 형사, 뒷골목, 거리 평판, 패거리, 기업, 취재, 떠돌이 일가, 한탕, 탈것, 가게, 부업, 돈, 도박, 빚, 집, 연금·상속, 소지품, 일, 출신, 역할, 특수부대, 고등학교, 학업, 도시, 권력, 신문 순서', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, at(MON, 10), { money: 1234 });
  same(LU.panel.ids(), ['life', 'body', 'ring', 'med', 'rescue', 'insure', 'air', 'trial', 'wipe', 'psych', 'drink', 'undying', 'market', 'lab', 'cyber', 'net', 'chip', 'drugs', 'arms', 'sense', 'drone', 'mind', 'mask', 'social', 'companion', 'socialPast', 'law', 'police', 'surv', 'datasale', 'identity', 'identityCase', 'crew', 'street', 'gangs', 'corp', 'contract', 'media', 'nomad', 'stage', 'sculpt', 'heist', 'vehicle', 'race', 'scrap', 'business', 'ripper', 'hustle', 'money', 'stock', 'gamble', 'debt', 'bond', 'unrest', 'bounty', 'backup', 'pet', 'purist', 'housing', 'mega', 'estate', 'items', 'career', 'origin', 'role', 'specops', 'school', 'education', 'city', 'power', 'news']);
  const h = LU.panel.html(V);
  assert.ok(h.indexOf('£12.34') > 0);
  assert.ok(h.indexOf(LU.t('job.none')) > 0);
});
