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
    do r = env.step(env.actions().find((a) => a.key === 'sleep8') || env.actions().find((a) => a.key === 'go|Bedroom'));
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
