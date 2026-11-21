import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, at, dol, START } from './harness.mjs';

test('처음 로드하면 V.lu 가 스키마와 함께 생긴다', () => {
  const { State, LU } = loadMod();
  assert.equal(State.variables.lu.schema, LU.state.SCHEMA);
  assert.equal(State.variables.lu.sys.survival.satiety, undefined);
  assert.equal(State.variables.lu.sys.survival.starvingDays, 0);
});

test('시간이 흐르면 원본 $hunger·$thirst·$hygiene 이 오르고, 첫 틱은 기준만 잡는다', () => {
  const { LU } = loadMod();
  const v = at(1, 8);
  LU.clock.tick(v);
  assert.equal(v.hunger, undefined);
  const v2 = at(1, 14); // 6시간
  LU.clock.tick(v2);
  const R = LU.survival._sys.RATE.perHour;
  assert.equal(v2.hunger, R.hunger * 6);
  assert.equal(v2.thirst, R.thirst * 6);
  assert.equal(v2.hygiene, R.hygiene * 6);
});

test('날짜가 바뀌면 정산이 한 번 돌고 요약이 남는다', () => {
  const { LU } = loadMod();
  LU.clock.tick(at(1, 22));
  const r = LU.clock.tick(at(2, 7));
  assert.equal(r.days, 1);
  const sum = LU.state.core().summary;
  assert.equal(sum.day, 2);
  assert.ok(sum.lines.some((l) => l.key === 'survival.dailySleep'));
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

test('굶으면 hungry → starving 상태로 바뀌고, 먹으면 풀린다', () => {
  const { LU, State } = loadMod();
  const V = State.variables;
  V.days = 1; V.time = 8 * 60;
  LU.clock.tick(V);
  V.time = 20 * 60; // 12시간: 960
  LU.clock.tick(V);
  assert.ok(LU.conditions.has('hungry'));
  assert.ok(!LU.conditions.has('starving'));
  V.days = 2; V.time = 6 * 60; // 10시간 더: 1760 → 굶주림 직전
  V.time = 12 * 60; // 16시간: 2240 → 2000에서 멈춤
  LU.clock.tick(V);
  assert.equal(V.hunger, 2000);
  assert.ok(LU.conditions.has('starving'));
  LU.survival.eat(1500);
  assert.equal(V.hunger, 500);
  assert.ok(!LU.conditions.has('starving') && !LU.conditions.has('hungry'));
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
    assert.ok(sum.lines.some((l) => l.key === 'survival.dailySleep'));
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

test('DoL 시각: $startDate + $timeStamp 로 시각과 하루 경계를 읽는다', () => {
  const { LU } = loadMod();
  assert.equal(START % 86400, 25200); // 테스트 값 자체 확인: 07:00
  const g = LU.clock.readGame(dol(0));
  assert.equal(g.source, 'startDate+timeStamp');
  assert.equal(g.minuteOfDay, 7 * 60);
  const g2 = LU.clock.readGame(dol(17)); // 시작 17시간 뒤 = 다음 날 00:00
  assert.equal(g2.minuteOfDay, 0);
  assert.equal(g2.dayIndex, g.dayIndex + 1);
});

test('DoL 시각: 자정을 넘기면 정산이 돈다', () => {
  const { LU } = loadMod();
  LU.clock.tick(dol(0, 0)); // 07:00
  assert.equal(LU.clock.tick(dol(16, 0)).days, 0); // 23:00
  assert.equal(LU.clock.tick(dol(18, 0)).days, 1); // 다음 날 01:00
});

test('$sleepStat 이 늘어난 만큼만 잠으로 친다: 자는 동안 배고픔은 절반 속도', () => {
  const { LU } = loadMod();
  const per = LU.survival._sys.RATE.perHour.hunger;
  LU.clock.tick(dol(0, 10)); // 07:00, 누계 10시간
  const v = dol(3, 12); // 3시간 중 2시간 잠
  v.hunger = 0;
  LU.clock.tick(v);
  assert.ok(Math.abs(v.hunger - per * (1 + 2 * 0.5)) < 1e-9, String(v.hunger));
  const v2 = dol(10, 12); // 7시간 밤샘: 잠으로 세지 않는다
  v2.hunger = 0;
  LU.clock.tick(v2);
  assert.ok(Math.abs(v2.hunger - per * 7) < 1e-9, String(v2.hunger));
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

test('옛 세이브(스키마 1)를 불러오면 rest 는 지우고 포만도는 원본 $hunger 로 옮긴다', () => {
  const ctx = loadMod();
  ctx.State.variables.lu = { schema: 1, core: {}, sys: { survival: { satiety: 50, rest: 70, starvingDays: 0, sleptMinutes: 0 } }, conds: [] };
  const lu = ctx.LU.state.ensure();
  assert.equal(lu.schema, ctx.LU.state.SCHEMA);
  assert.equal(lu.sys.survival.rest, undefined);
  assert.equal(lu.sys.survival.satiety, undefined);
  assert.equal(ctx.State.variables.hunger, 1000);
  assert.equal(lu.sys.survival.dehydratedDays, 0);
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
