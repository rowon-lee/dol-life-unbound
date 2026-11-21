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

test('직업훈련원: 평일 저녁·토요일 낮에만 열고, 수강료를 내고 등록한다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, at(MON, 12), { money: 10000 });
  assert.equal(LU.actions.available('Office Lobby', V).find((a) => a.label === 'edu.enter').disabled, 'edu.closed');
  V = game(ctx, at(MON, 18));
  assert.equal(LU.actions.available('Office Lobby', V).find((a) => a.label === 'edu.enter').to, 'LU Training');
  const acts = LU.actions.available('LU Training', V);
  same(acts.filter((a) => a.id === 'eduEnroll').map((a) => [a.arg, a.disabled || null]), [['computer', null], ['bookkeeping', 'edu.needMaths']]);
  assert.equal(LU.actions.run('eduEnroll', 'computer', V).key, 'edu.done.enroll');
  assert.equal(V.money, 7000);
});

test('수업은 하루 한 번, 진도가 차면 시험, 붙으면 자격증 상태가 생긴다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, at(MON, 18), { money: 10000, tiredness: 0 });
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
  assert.ok(LU.conditions.has('certComputer'));
  same(LU.state.sys('education').certs, ['computer']);
  // 직업: 이제 자격증 조건은 통과
  assert.notEqual(LU.career.blocker('office', V), 'job.needCert.certComputer');
});

test('배고프면 진도가 덜 나간다 (집중력 보정치)', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, at(MON, 18), { money: 10000 });
  LU.actions.run('eduEnroll', 'computer', V);
  LU.conditions.apply('starving', { severity: 1 });
  LU.actions.run('eduStudy', 'computer', V);
  assert.ok(LU.state.sys('education').courses.computer.progress < 20);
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
  assert.ok(LU.career.hireChance('supermarket', V) < 0.6);
  V = game(ctx, at(MON + 40, 1)); // 4주 주기가 바뀜
  const line = LU.state.core().summary.lines.find((l) => l.key === 'edu.reportCard');
  same(line.vars, { grades: '과학 B · 수학 C · 영어 D · 역사 F', missed: 12 });
  // 다음 주기에 안 빠지면 풀린다
  V = game(ctx, at(MON + 70, 1));
  assert.ok(!LU.conditions.has('truant'));
});

test('생활 창 칸: 돈, 일, 학업 순서', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, at(MON, 10), { money: 1234 });
  same(LU.panel.ids(), ['money', 'career', 'education']);
  const h = LU.panel.html(V);
  assert.ok(h.indexOf('£12.34') > 0);
  assert.ok(h.indexOf(LU.t('job.none')) > 0);
});
