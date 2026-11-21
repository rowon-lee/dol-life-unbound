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

test('$sleepStat 이 늘어난 만큼만 잠으로 친다: 자는 동안 배고픔은 절반 속도', () => {
  const { LU } = loadMod();
  const s = LU.state.sys('survival');
  LU.clock.tick(dol(0, 10)); // 07:00, 누계 10시간
  s.satiety = 50;
  LU.clock.tick(dol(3, 12)); // 3시간 중 2시간 잠
  const per = 100 / 24;
  assert.ok(Math.abs(s.satiety - (50 - per * (1 + 2 * 0.5))) < 1e-9, String(s.satiety));
  s.satiety = 90;
  LU.clock.tick(dol(19, 12)); // 16시간 밤샘: 잠으로 세지 않는다
  assert.ok(Math.abs(s.satiety - (90 - per * 16)) < 1e-9, String(s.satiety));
});

test('피로는 원본 $tiredness 를 쓴다: 최대치의 85% 이상이면 탈진', () => {
  const { LU } = loadMod();
  const v = dol(0, 0);
  v.tiredness = 1000;
  LU.clock.tick(v);
  const v2 = dol(1, 0);
  v2.tiredness = 1000;
  LU.clock.tick(v2);
  assert.ok(!LU.conditions.has('exhausted'));
  assert.equal(LU.clock.current().fatigue, 0.5);
  const v3 = dol(2, 0);
  v3.tiredness = 1900;
  LU.clock.tick(v3);
  assert.ok(LU.conditions.has('exhausted'));
  assert.ok('rest' in LU.state.sys('survival') === false);
});

test('스키마 1 세이브를 불러오면 survival.rest 가 지워지고 스키마가 2가 된다', () => {
  const ctx = loadMod();
  ctx.State.variables.lu = { schema: 1, core: {}, sys: { survival: { satiety: 50, rest: 70, starvingDays: 0, sleptMinutes: 0 } }, conds: [] };
  const lu = ctx.LU.state.ensure();
  assert.equal(lu.schema, 2);
  assert.equal(lu.sys.survival.rest, undefined);
  assert.equal(lu.sys.survival.satiety, 50);
});

test('요약의 날짜는 시작일을 1일차로 센다', () => {
  const { LU } = loadMod();
  LU.clock.tick(dol(0, 0)); // 1일차 07:00
  LU.clock.tick(dol(18, 0)); // 2일차 01:00
  assert.equal(LU.state.core().summary.day, 2);
});

test('타이틀 화면($timeStamp 음수)은 건너뛰고, 새 게임 시작 때 큰 정산이 돌지 않는다', () => {
  const { LU } = loadMod();
  const title = dol(0, 0);
  title.timeStamp = -2099700;
  assert.equal(LU.clock.tick(title).ok, false);
  const r = LU.clock.tick(dol(0, 0));
  assert.equal(r.days, 0);
  assert.equal(LU.state.core().summary, null);
});

test('시작일이 다른 게임으로 바뀌면 기준만 다시 잡는다', () => {
  const { LU } = loadMod();
  LU.clock.tick(dol(0, 0));
  const other = dol(0, 0);
  other.startDate += 86400 * 40;
  assert.equal(LU.clock.tick(other).days, 0);
});
