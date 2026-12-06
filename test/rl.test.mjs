import test from 'node:test';
import assert from 'node:assert/strict';
import { LifeEnv } from '../rl/env.mjs';
import { Agent, runEpisode } from '../rl/agent.mjs';
import { nodeBoot } from '../rl/mod.mjs';
import { catOf, CATS } from '../rl/cats.mjs';

const boot = nodeBoot();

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
