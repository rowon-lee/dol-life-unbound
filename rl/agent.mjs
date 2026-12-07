// 가벼운 학습 AI: 선형 Q 학습(SARSA(λ)). 신경망 없이 CPU로 돈다.
// 상태는 env.features()의 숫자들(0~1), 동작마다 가중치 한 벌을 둔다: Q(상태, 동작) = 가중치 · 특징.
// 행동마다 걸린 시간이 달라서 할인은 시간(시간 단위)에 맞춰 준다(γ^시간).
// 동작이 계속 새로 나타나므로(직업마다 다른 링크 등) 가중치는 동작 이름(key)으로 찾아 쓰고 없으면 만든다.

export class Agent {
  constructor({ dim, alpha = 0.01, gammaHour = 0.995, lambda = 0.8, epsilon = 0.3, seed = 1, scale = 0.01 } = {}) {
    Object.assign(this, { dim, alpha, gammaHour, lambda, epsilon, scale });
    this.w = new Map(); // key → Float64Array
    this.e = new Map(); // 자격 흔적(eligibility trace)
    this.s = seed >>> 0 || 1;
  }

  rand() {
    // xorshift32: 모드 난수와 따로 굴린다
    let x = this.s;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.s = x >>> 0;
    return this.s / 4294967296;
  }

  weights(key) {
    let w = this.w.get(key);
    if (!w) {
      w = new Float64Array(this.dim);
      this.w.set(key, w);
    }
    return w;
  }

  q(key, f) {
    const w = this.w.get(key);
    if (!w) return 0;
    let s = 0;
    for (let i = 0; i < f.length; i++) s += w[i] * f[i];
    return s;
  }

  /** ε-탐욕: 가끔 아무거나, 아니면 Q가 가장 큰 동작 */
  choose(acts, f, epsilon = this.epsilon) {
    if (this.rand() < epsilon) return { a: acts[Math.floor(this.rand() * acts.length)], explore: true };
    let best = null;
    let bq = -Infinity;
    for (const a of acts) {
      const v = this.q(a.key, f) + this.rand() * 1e-9;
      if (v > bq) {
        bq = v;
        best = a;
      }
    }
    return { a: best, explore: false, q: bq };
  }

  startEpisode() {
    this.e.clear();
  }

  /** 한 걸음 배우기. next가 null이면 끝(끝없는 목표라 잘린 에피소드도 next를 넘긴다) */
  learn(f, key, reward, hours, f2, key2) {
    const g = Math.pow(this.gammaHour, hours);
    const target = reward * this.scale + (key2 ? g * this.q(key2, f2) : 0);
    const delta = target - this.q(key, f);
    // 흔적 줄이고 이번 동작 흔적 더하기(replacing)
    const decay = g * this.lambda;
    for (const [k, tr] of this.e) {
      let any = false;
      for (let i = 0; i < tr.length; i++) {
        tr[i] *= decay;
        if (Math.abs(tr[i]) > 1e-3) any = true;
      }
      if (!any && k !== key) this.e.delete(k);
    }
    let tr = this.e.get(key);
    if (!tr) {
      tr = new Float64Array(this.dim);
      this.e.set(key, tr);
    }
    for (let i = 0; i < f.length; i++) if (f[i]) tr[i] = f[i];
    // 특징이 많이 켜질수록 걸음을 줄인다
    let norm = 0;
    for (let i = 0; i < f.length; i++) norm += f[i] * f[i];
    const step = this.alpha / Math.max(1, norm);
    for (const [k, t] of this.e) {
      const w = this.weights(k);
      for (let i = 0; i < t.length; i++) w[i] += step * delta * t[i];
    }
    return delta;
  }

  toJSON() {
    const w = {};
    for (const [k, v] of this.w) w[k] = Array.from(v, (x) => Math.round(x * 1e5) / 1e5);
    return { dim: this.dim, alpha: this.alpha, gammaHour: this.gammaHour, lambda: this.lambda, scale: this.scale, w };
  }

  static fromJSON(j) {
    const a = new Agent(j);
    for (const [k, v] of Object.entries(j.w)) a.w.set(k, Float64Array.from(v));
    return a;
  }
}

/** 에피소드 하나: 학습하면서(또는 보기만 하면서) 끝까지 돈다. onStep(log)으로 걸음마다 알린다 */
export function runEpisode(env, agent, { seed, epsilon, learn = true, onStep, maxSteps = 200 * env.days, teacher = null, teach = 0 } = {}) {
  env.reset(seed);
  agent.startEpisode();
  // 시범: teach 확률로 teacher(env, acts)가 고른 걸음을 따른다(null이면 학습 AI가 고름)
  const pickAct = (acts, f) => {
    if (teacher && teach > 0 && agent.rand() < teach) {
      const t = teacher(env, acts);
      if (t) return t;
    }
    return agent.choose(acts, f, epsilon).a;
  };
  let f = env.features();
  let acts = env.actions();
  let a = pickAct(acts, f);
  let total = 0;
  let steps = 0;
  let phi = env.potential();
  const t0 = env.minutes;
  for (;;) {
    const before = env.minutes;
    const r = env.step(a);
    const hours = (env.minutes - before) / 60;
    total += r.reward;
    steps++;
    if (onStep) for (const l of r.logs || [r.log]) onStep(l, r);
    const f2 = env.features();
    const acts2 = env.actions();
    const next = pickAct(acts2, f2);
    const phi2 = env.potential();
    if (learn) agent.learn(f, a.key, r.reward + Math.pow(agent.gammaHour, hours) * phi2 - phi, hours, f2, next.key);
    phi = phi2;
    if (r.done || steps >= maxSteps) break;
    f = f2;
    acts = acts2;
    a = next;
  }
  return { total, steps, days: (env.minutes - t0) / 1440, score: env.score, parts: { ...env.parts }, stats: { ...env.stats } };
}
