// 브라우저 일꾼: 모드를 올리고 학습 AI를 한 걸음씩 돌려 화면에 보낸다.
// 이 파일 앞에 BOOT(모드), env.mjs, agent.mjs, cats.mjs가 붙는다(rl/build-page.mjs).
let env = null;
let agent = null;
let cur = null; // 진행 중인 판
let running = false;
let opts = { mode: 'learn', days: 14, delay: 0 };
let ep = 0;
let trained = null;

function eps(n) {
  if (opts.mode === 'watch') return 0;
  return Math.max(0.04, 0.4 * Math.pow(0.1, n / 40));
}

function newEpisode() {
  env.days = opts.days;
  env.reset(9000 + ep);
  agent.startEpisode();
  const f = env.features();
  const a = agent.choose(env.actions(), f, eps(ep)).a;
  cur = { f, a, steps: 0, epsilon: eps(ep) };
  postMessage({ type: 'episode-start', ep, epsilon: cur.epsilon, days: opts.days, mode: opts.mode });
}

function status() {
  const V = env.V;
  const now = env.now();
  return {
    day: Math.floor(env.minutes / 1440) + 1, hour: now.hour, min: now.minuteOfDay % 60, weekDay: now.weekDay,
    place: PLACE_KO[env.here] || env.here, money: Math.round(env.parts.net), score: Math.round(env.score),
    rank: env.parts.rank, wage: env.parts.wage,
    hunger: V.hunger / 2000, thirst: V.thirst / 2000, tired: V.tiredness / 2000, stress: V.stress / V.stressmax, hygiene: V.hygiene / 2000,
    passouts: env.stats.passouts, rentPaid: env.stats.rentPaid, rentMissed: env.stats.rentMissed,
  };
}

function stepOnce(batch) {
  const { f, a } = cur;
  const phi = env.potential();
  const before = env.minutes;
  const r = env.step(a);
  const hours = (env.minutes - before) / 60;
  const f2 = env.features();
  const next = agent.choose(env.actions(), f2, cur.epsilon).a;
  if (opts.mode === 'learn') agent.learn(f, a.key, r.reward + Math.pow(agent.gammaHour, hours) * env.potential() - phi, hours, f2, next.key);
  cur.steps++;
  const L = r.log;
  batch.push({ t: L.t, end: L.end, c: catOf(L.key, L.notes), place: L.place, act: L.act, result: L.result, notes: L.notes, score: L.score });
  cur.f = f2;
  cur.a = next;
  if (r.done || cur.steps > 200 * opts.days) {
    postMessage({ type: 'steps', steps: batch.splice(0), status: status() }); // 이 판 걸음은 이 판 격자에
    postMessage({ type: 'episode-end', ep, score: Math.round(env.score), parts: env.parts, stats: env.stats, mode: opts.mode });
    ep++;
    newEpisode();
  }
}

function loop() {
  if (!running) return;
  const batch = [];
  const t0 = performance.now();
  if (opts.delay > 0) stepOnce(batch);
  else while (performance.now() - t0 < 40) stepOnce(batch);
  postMessage({ type: 'steps', steps: batch, status: status() });
  setTimeout(loop, opts.delay);
}

onmessage = (m) => {
  const d = m.data;
  if (d.cmd === 'init') {
    trained = d.trained || null;
    env = new LifeEnv({ boot: BOOT, days: opts.days });
    env.reset(1);
    postMessage({ type: 'ready', dim: env.features().length });
  } else if (d.cmd === 'start') {
    Object.assign(opts, d.opts || {});
    if (d.fresh || !agent) {
      agent = opts.mode === 'watch' && trained ? Agent.fromJSON(trained) : new Agent({ dim: env.features().length, seed: 5 });
      ep = 0;
      newEpisode();
    }
    if (!running) {
      running = true;
      loop();
    }
  } else if (d.cmd === 'pause') {
    running = false;
  } else if (d.cmd === 'opts') {
    Object.assign(opts, d.opts || {});
  }
};
