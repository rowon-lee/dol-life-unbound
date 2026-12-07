// 학습 돌리기: node rl/train.mjs [에피소드 수] [에피소드 날수] [출력 파일]
// 에피소드마다 다른 씨앗(게임 속 운)으로 처음부터 산다. 끝없는 성장이 목표라 날수에서 자르고, 잘린 뒤의 값은 학습 AI가 짐작한다.
// 일정 간격마다 탐험 없이(ε=0) 같은 씨앗으로 한 판을 돌려 그 판의 기록(리플레이)을 남긴다.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { LifeEnv } from './env.mjs';
import { Agent, runEpisode } from './agent.mjs';
import { nodeBoot } from './mod.mjs';
import { teacher } from './teacher.mjs';

const EPISODES = Number(process.argv[2] || 300);
const DAYS = Number(process.argv[3] || 28);
const OUT = process.argv[4] || 'rl/out/run.json';
const RUN_SEED = Number(process.env.RL_SEED || 1);
const EVAL_SEED = 777;
const CHECKS = Number(process.env.RL_CHECKS || 6); // 리플레이를 남길 횟수
const PLANS = process.env.RL_PLANS !== '0'; // 하루 계획으로 고르기(4차부터 기본). RL_PLANS=0이면 링크 하나씩
// 시범(5차): 처음 DEMO 비율의 판은 성실한 사람의 하루를 따라 하고(처음 0.9 → 0), 하루 계획일 때만
const DEMO = PLANS ? Number(process.env.RL_DEMO == null ? 0.5 : process.env.RL_DEMO) : 0;

const boot = nodeBoot();
const env = new LifeEnv({ boot, days: DAYS, plans: PLANS });
env.reset(1);
const agent = new Agent({ dim: env.features().length, seed: RUN_SEED });

const curve = [];
const replays = [];
const t0 = Date.now();

function evaluate(ep, days = DAYS) {
  const steps = [];
  const e2 = new LifeEnv({ boot, days, plans: PLANS });
  const res = runEpisode(e2, agent, { seed: EVAL_SEED, epsilon: 0, learn: false, onStep: (log) => steps.push(log) });
  return { episode: ep, ...res, log: steps };
}

const checkAt = new Set();
for (let i = 0; i < CHECKS; i++) checkAt.add(Math.round((i * (EPISODES - 1)) / (CHECKS - 1)));

for (let ep = 0; ep < EPISODES; ep++) {
  // 처음엔 많이 탐험하고 갈수록 줄인다
  const epsilon = Math.max(0.03, 0.3 * Math.pow(0.1, ep / 100));
  const teach = DEMO > 0 ? Math.max(0, 0.9 * (1 - ep / (DEMO * EPISODES))) : 0;
  const res = runEpisode(env, agent, { seed: RUN_SEED * 100000 + ep, epsilon, teacher, teach });
  curve.push({ ep, epsilon: +epsilon.toFixed(3), teach: +teach.toFixed(2), score: Math.round(res.score), net: Math.round(res.parts.net), rank: res.parts.rank, certs: res.parts.certs, passouts: res.stats.passouts, rentPaid: res.stats.rentPaid, rentMissed: res.stats.rentMissed, arrests: res.stats.arrests, fit: res.parts.fit, steps: res.steps });
  if (checkAt.has(ep)) {
    const ev = evaluate(ep);
    replays.push(ev);
    console.log(`[eval ${ep}] score ${Math.round(ev.score)} net £${Math.round(ev.parts.net)} rank ${ev.parts.rank} passouts ${ev.stats.passouts} rent ${ev.stats.rentPaid}/${ev.stats.rentMissed} arrests ${ev.stats.arrests} fit ${ev.parts.fit}`);
  }
  if (ep % 10 === 0 || ep === EPISODES - 1) {
    const sec = (Date.now() - t0) / 1000;
    console.log(`ep ${ep} ε=${epsilon.toFixed(2)} 시범 ${teach.toFixed(2)} score ${Math.round(res.score)} net £${Math.round(res.parts.net)} rank ${res.parts.rank} pass ${res.stats.passouts} rent ${res.stats.rentPaid}/${res.stats.rentMissed} arrests ${res.stats.arrests} fit ${res.parts.fit} steps ${res.steps} keys ${agent.w.size} ${sec.toFixed(0)}s`);
  }
}

// 다 배운 AI를 더 길게(1년) 살려 본다: 끝없는 성장이 실제로 이어지는지
const longRun = evaluate(EPISODES, Number(process.env.RL_LONG || 364));
console.log(`[long ${longRun.days.toFixed(0)}d] score ${Math.round(longRun.score)} net £${Math.round(longRun.parts.net)} rank ${longRun.parts.rank} fit ${longRun.parts.fit} passouts ${longRun.stats.passouts} arrests ${longRun.stats.arrests} jail ${longRun.stats.jailDays}d`);

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify({ episodes: EPISODES, days: DAYS, plans: PLANS, demo: DEMO, evalSeed: EVAL_SEED, curve, replays, longRun, agent: agent.toJSON(), sec: (Date.now() - t0) / 1000 }));
console.log('saved', OUT);
