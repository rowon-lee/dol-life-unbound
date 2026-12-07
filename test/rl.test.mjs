import test from 'node:test';
import assert from 'node:assert/strict';
import { LifeEnv } from '../rl/env.mjs';
import { Agent, runEpisode } from '../rl/agent.mjs';
import { nodeBoot } from '../rl/mod.mjs';
import { catOf, CATS } from '../rl/cats.mjs';

const boot = nodeBoot();
const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));

test('강화학습 환경: 장소마다 모드 링크와 다른 장소로 가기, 잠이 보인다', () => {
  const env = new LifeEnv({ boot, days: 2 }).reset(3);
  const keys = env.actions().map((a) => a.key);
  assert.ok(keys.includes('sleep8'));
  assert.ok(keys.includes('go|Kitchen'));
  assert.ok(!keys.includes('go|Bedroom')); // 지금 있는 곳
  env.step(env.actions().find((a) => a.key === 'go|Kitchen'));
  assert.equal(env.here, 'Kitchen');
  assert.ok(env.actions().some((a) => a.key === 'Kitchen|meal|'));
});

test('강화학습 환경: 자면 피로가 줄고, 피로가 끝까지 차면 쓰러져 응급 청구서로 점수가 깎인다', () => {
  const env = new LifeEnv({ boot, days: 9 }).reset(3);
  env.V.tiredness = 1500;
  env.step(env.actions().find((a) => a.key === 'sleep8'));
  assert.ok(env.V.tiredness < 100);
  const before = env.score;
  env.V.tiredness = 1999;
  const r = env.step(env.actions().find((a) => a.key === 'wait'));
  assert.equal(env.stats.passouts, 1);
  assert.equal(env.here, 'Hospital Bed');
  assert.ok(r.reward < 0 && env.score < before);
  assert.equal(catOf(r.log.key, r.log.notes), CATS.findIndex((c) => c.id === 'passout'));
});

test('강화학습 환경: 같은 씨앗·같은 선택이면 같은 결과, 7일마다 베일리 집세', () => {
  const play = () => {
    const env = new LifeEnv({ boot, days: 8 }).reset(5);
    env.V.money = 20000;
    let r;
    do r = env.step(env.actions().find((a) => a.key === 'sleep8') || env.actions().find((a) => a.key === 'go|집'));
    while (!r.done);
    return [env.score, env.stats.rentPaid, env.V.money];
  };
  const a = play();
  assert.deepEqual(a, play());
  assert.equal(a[1], 1);
});

test('학습 AI: 한 판을 돌면 가중치가 생기고 저장·불러오기가 같다', () => {
  const env = new LifeEnv({ boot, days: 1 });
  env.reset(1);
  const agent = new Agent({ dim: env.features().length, seed: 2 });
  const res = runEpisode(env, agent, { seed: 4, epsilon: 0.5 });
  assert.ok(res.steps > 0 && agent.w.size > 0);
  const back = Agent.fromJSON(JSON.parse(JSON.stringify(agent.toJSON())));
  const f = env.features();
  for (const k of agent.w.keys()) assert.ok(Math.abs(back.q(k, f) - agent.q(k, f)) < 1e-3);
});

test('강화학습 환경: 수배되면 거리에서 경찰 장면으로 바뀌고, 체포되면 원본 판결실처럼 형을 치른다', () => {
  const env = new LifeEnv({ boot, days: 5 }).reset(3);
  assert.equal(env.V.crime.thievery.current, 0, '원본 범죄 수치가 모두 있다');
  env.V.crime.thievery.current = 3000;
  env.LU.police.addHeat(95);
  env.step(env.actions().find((a) => a.key === 'go|Wolf Street'));
  assert.equal(env.V.outside, 1);
  for (let i = 0; i < 60 && !env.scene; i++) env.step(env.actions().find((a) => a.key === 'wait'));
  assert.ok(env.scene, '검문이 걸린다');
  const keys = env.actions().map((a) => a.key);
  assert.ok(keys.length && keys.every((k) => k.startsWith('police|')), '장면에서는 고를 것만 있다: ' + keys);
  env.step(env.actions().find((a) => a.key === 'police|comply'));
  assert.equal(env.here, 'LU Scene');
  const exit = env.actions();
  assert.ok(exit.every((a) => a.id === 'lawExit'));
  env.step(exit.find((a) => a.to === 'Police Cell'));
  assert.equal(env.stats.arrests, 1);
  assert.equal(env.LU.game.crimes(env.V).total, 0, '형을 치르면 원본 범죄 수치가 지워진다');
  assert.equal(env.here, 'Cliff Street', '합계 2500 이상 처음이면 공개 처벌');
  assert.ok(env.LU.state.sys('law').fines.length > 0, '법이 약식 벌금을 적는다');
});

test('강화학습 환경: 먹지도 마시지도 않으면 며칠 안에 스트레스로 쓰러진다', () => {
  const env = new LifeEnv({ boot, days: 6 }).reset(4);
  let r;
  let stressOut = false;
  do {
    // 지치면 자고(지쳐서 쓰러지지 않게) 아니면 방에서 쉰다. 병원에서 깨면 집으로
    const acts = env.actions();
    const a = env.V.tiredness > 1000 ? acts.find((x) => x.key === 'sleep8') || acts.find((x) => x.key === 'go|집') : null;
    r = env.step(a || acts.find((x) => x.key === 'wait'));
    if (r.log.notes.some((n) => n.startsWith('스트레스를 못 버티고'))) stressOut = true;
  } while (!r.done);
  assert.ok(stressOut, '굶주림·탈수 스트레스로 쓰러진다');
});

test('하루 계획: 계획 하나가 모드 링크 여러 개로 풀린다(자퇴 → 군인 지원 → 출근, 먹고 씻기)', () => {
  const env = new LifeEnv({ boot, days: 10, plans: true }).reset(5);
  const plan = (id) => {
    const a = env.actions().find((x) => x.key === 'plan|' + id);
    assert.ok(a, id + ' 계획이 보여야 한다: ' + env.actions().map((x) => x.arg).join(','));
    return env.step(a);
  };
  assert.ok(env.actions().every((a) => a.id === 'plan'));
  let r = plan('quitSchool');
  same(r.logs.map((l) => l.key), ['go|LU School Office', 'LU School Office|schoolQuit|']);
  // 지원은 확률이라 될 때까지(직업마다 7일 뒤 다시 지원할 수 있어 여럿을 돌린다)
  const roll = env.LU.rng.random;
  env.LU.rng.random = () => 0.01;
  r = plan('hunt|army');
  env.LU.rng.random = roll;
  assert.equal(env.LU.state.sys('career').job.field, 'army');
  assert.ok(!env.actions().some((a) => a.key === 'plan|hunt|army')); // 직업이 있으면 지원 계획은 없다
  // 월요일 아침까지 기다렸다가 출근
  while (!env.actions().some((a) => a.key === 'plan|work')) plan('wait');
  Object.assign(env.V, { hunger: 0, thirst: 0, tiredness: 0, stress: 0 }); // 기다리는 동안 굶었으니 채우고 출근
  r = plan('work');
  assert.ok(r.logs.some((l) => l.key === '직장|jobWork|'));
  assert.equal(r.logs[r.logs.length - 1].key, '직장|jobPerk|staffMeal'); // 일을 마치면 직원 식사
  assert.equal(env.LU.state.sys('career').job.shifts, 1);
  // 씻기: 고아원 화장실 샤워(원본 흉내)
  env.V.hygiene = 1500;
  r = plan('care');
  assert.ok(r.logs.some((l) => l.key === 'Bathroom|shower|'));
  assert.equal(env.V.hygiene, 0);
});

test('하루 계획: 할 수 없는 계획은 15분만 쓰고 끝난다, 장면이 뜨면 장면 링크를 직접 고른다', () => {
  const env = new LifeEnv({ boot, days: 3, plans: true }).reset(5);
  const t0 = env.minutes;
  const r = env.step({ key: 'plan|work', id: 'plan', arg: 'work' }); // 직업이 없다
  assert.equal(env.minutes - t0, 15);
  assert.equal(r.logs.length, 1);
  assert.ok(env._stall.work > env.minutes); // 헛걸음한 계획은 한 시간 동안 안 보인다
  env.scene = { kind: 'stop', back: env.here };
  env._plans = null;
  env._acts = null;
  assert.ok(env.actions().every((a) => a.id !== 'plan'));
});

test('시범(성실한 사람의 하루): 근무가 있으면 출근, 장면 화면에서는 고르지 않는다, 시범을 따르면 그 걸음도 배운다', async () => {
  const { teacher } = await import('../rl/teacher.mjs');
  const env = new LifeEnv({ boot, days: 2, plans: true }).reset(5);
  const plan = (id) => ({ key: 'plan|' + id, id: 'plan', arg: id });
  assert.equal(teacher(env, [plan('train'), plan('work'), plan('care')]).arg, 'work');
  assert.equal(teacher(env, [{ key: 'police|comply', id: 'police', arg: 'comply' }]), null);
  // 시범만 따라 하면 계획만 고르고, 학습 AI의 가중치가 생긴다
  const ag = new Agent({ dim: env.features().length, seed: 3 });
  const keys = new Set();
  runEpisode(env, ag, { seed: 5, epsilon: 0, teacher, teach: 1, onStep: (l) => keys.add(l.plan) });
  assert.ok(keys.has('먹고 마시고 씻는다') && keys.has('학교를 그만둔다'));
  assert.ok(ag.w.size > 0);
});
