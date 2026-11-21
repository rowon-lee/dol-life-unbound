import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, at, dol, START } from './harness.mjs';

test('처음 로드하면 V.lu 가 스키마와 함께 생긴다', () => {
  const { State, LU } = loadMod();
  assert.equal(State.variables.lu.schema, LU.state.SCHEMA);
  assert.equal(typeof State.variables.lu.sys.survival.satiety, 'number');
});

test('시간이 흐르면 포만도가 줄고, 첫 틱은 기준만 잡는다', () => {
  const { LU } = loadMod();
  const s = LU.state.sys('survival');
  LU.clock.tick(at(1, 8));
  assert.equal(s.satiety, 80);
  LU.clock.tick(at(1, 14)); // 6시간
  assert.ok(Math.abs(s.satiety - (80 - 25)) < 1e-9, String(s.satiety));
});

test('날짜가 바뀌면 정산이 한 번 돌고 요약이 남는다', () => {
  const { LU } = loadMod();
  LU.clock.tick(at(1, 22));
  const r = LU.clock.tick(at(2, 7));
  assert.equal(r.days, 1);
  const sum = LU.state.core().summary;
  assert.equal(sum.day, 2);
  assert.ok(sum.lines.some((l) => l.key === 'survival.dailySatiety'));
  assert.equal(LU.state.core().history.length, 1);
});

test('밤에 시작해 3시간 넘게 흐르면 잠으로 보고 휴식이 회복된다', () => {
  const { LU } = loadMod();
  const s = LU.state.sys('survival');
  s.rest = 20;
  LU.clock.tick(at(1, 23));
  LU.clock.tick(at(2, 7)); // 23:00 → 07:00, 8시간 수면
  assert.ok(Math.abs(s.rest - 100) < 1e-9, String(s.rest));
});

test('낮에 3시간 넘게 흘러도 잠이 아니다', () => {
  const { LU } = loadMod();
  const s = LU.state.sys('survival');
  s.rest = 50;
  LU.clock.tick(at(1, 9));
  LU.clock.tick(at(1, 13));
  assert.ok(s.rest < 50, String(s.rest));
});

test('여러 날을 건너뛰면 정산은 한 번, days 에 일수가 들어간다', () => {
  const { LU } = loadMod();
  LU.clock.tick(at(1, 12));
  const r = LU.clock.tick(at(31, 12));
  assert.equal(r.days, 30);
  assert.equal(LU.state.core().summary.days, 30);
});

test('보정치는 상태의 심각도에 비례하고 출처를 남긴다', () => {
  const { LU } = loadMod();
  LU.conditions.define({ id: 'brokenLeg', effects: [{ stat: 'body.moveEfficiency', mul: 0.6 }, { stat: 'pain', add: 30 }] });
  LU.conditions.apply('brokenLeg', { part: 'leftLeg', severity: 0.5 });
  assert.ok(Math.abs(LU.mod.value('body.moveEfficiency', 1) - 0.8) < 1e-9);
  assert.equal(LU.mod.value('pain', 0), 15);
  assert.equal(LU.mod.list('pain')[0].src, 'brokenLeg:leftLeg');
  LU.conditions.remove('brokenLeg', 'leftLeg');
  assert.equal(LU.mod.value('body.moveEfficiency', 1), 1);
});

test('굶으면 hungry → starving 상태로 바뀐다', () => {
  const { LU } = loadMod();
  LU.clock.tick(at(1, 8));
  LU.clock.tick(at(1, 20)); // 80 - 50 = 30
  LU.clock.tick(at(1, 22)); // 약 21.7
  assert.ok(LU.conditions.has('hungry'));
  LU.survival.eat(100);
  assert.ok(!LU.conditions.has('hungry'));
});

test('시드 난수는 같은 상태에서 같은 값을 낸다', () => {
  const a = loadMod();
  const b = loadMod();
  a.LU.state.core().rng = 12345;
  b.LU.state.core().rng = 12345;
  assert.deepEqual([a.LU.rng.random(), a.LU.rng.int(1, 6)], [b.LU.rng.random(), b.LU.rng.int(1, 6)]);
});

test('정산 단계 하나가 실패해도 나머지는 돈다', () => {
  const { LU } = loadMod();
  LU.settle.on('npc', () => {
    throw new Error('boom');
  });
  const orig = console.error;
  console.error = () => {};
  try {
    const sum = LU.settle.run({ day: 1, days: 1 });
    assert.ok(sum.lines.some((l) => l.key === 'core.settleError'));
    assert.ok(sum.lines.some((l) => l.key === 'survival.dailySatiety'));
  } finally {
    console.error = orig;
  }
});

test('시간이 거꾸로 가면 기준만 다시 잡는다', () => {
  const { LU } = loadMod();
  LU.clock.tick(at(5, 12));
  const r = LU.clock.tick(at(1, 12));
  assert.equal(r.rebased, true);
});

test('timeStamp(초)가 있으면 그것을 우선 쓴다', () => {
  const { LU } = loadMod();
  const g = LU.clock.readGame({ timeStamp: 86400 + 3600 * 9 });
  assert.equal(g.source, 'timeStamp');
  assert.equal(g.minuteOfDay, 540);
  assert.equal(g.dayIndex, 1);
});

test('DoL 0.5.13.8: $startDate + $timeStamp 로 시각과 하루 경계를 읽는다', () => {
  const { LU } = loadMod();
  assert.equal(START % 86400, 25200); // 테스트 값 자체 확인: 07:00
  const g = LU.clock.readGame(dol(0));
  assert.equal(g.source, 'startDate+timeStamp');
  assert.equal(g.minuteOfDay, 7 * 60);
  const g2 = LU.clock.readGame(dol(17)); // 시작 17시간 뒤 = 다음 날 00:00
  assert.equal(g2.minuteOfDay, 0);
  assert.equal(g2.dayIndex, g.dayIndex + 1);
});

test('DoL 0.5.13.8: 자정을 넘기면 정산이 돈다', () => {
  const { LU } = loadMod();
  LU.clock.tick(dol(0, 0)); // 07:00
  assert.equal(LU.clock.tick(dol(16, 0)).days, 0); // 23:00
  assert.equal(LU.clock.tick(dol(18, 0)).days, 1); // 다음 날 01:00
});

test('$sleepStat 이 늘어난 만큼만 잠으로 친다 (낮잠도, 밤샘도)', () => {
  const { LU } = loadMod();
  const s = LU.state.sys('survival');
  LU.clock.tick(dol(0, 10)); // 07:00, 누계 10시간
  s.rest = 40;
  LU.clock.tick(dol(3, 12)); // 10:00, 3시간 중 2시간 낮잠
  // 깨어 1시간(-5.56) + 잠 2시간(+25)
  assert.ok(Math.abs(s.rest - (40 - 100 / 18 + 25)) < 1e-9, String(s.rest));
  s.rest = 40;
  LU.clock.tick(dol(19, 12)); // 밤 02:00까지 16시간 깨어 있음: 임시 규칙이면 잠으로 셌을 것
  assert.ok(s.rest < 40);
});

test('요약의 날짜는 시작일을 1일차로 센다', () => {
  const { LU } = loadMod();
  LU.clock.tick(dol(0, 0)); // 1일차 07:00
  LU.clock.tick(dol(18, 0)); // 2일차 01:00
  assert.equal(LU.state.core().summary.day, 2);
});
