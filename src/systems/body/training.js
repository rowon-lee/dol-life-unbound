/* 몸 단련: 원본 근력($physique, 0~$physiquesize)과 체력($athletics, 0~1000)을 모드 동작으로 올리고, 그 몸을 모드 삶에 쓴다.
 *
 * 동작(평소 갈래에서만):
 *   집(LU.actions.isHome)        방에서 맨몸 운동 40분: 근력 위주
 *   공원(Park, 원본 'Park Run' 링크가 있을 때)  달리기·철봉 1시간: 근력·체력
 * 운동마다 원본 수치에 비용이 붙는다: 피로·배고픔·목마름·위생(땀). 원본 <<physique>>처럼 $physiqueuse도 올려
 * 원본 자정 문장("운동을 해서 몸이 좋아진다")이 맞게 나온다.
 * 얼마나 오르는지: 기본값 × (1 − 지금/최대)(위로 갈수록 덜 오른다) × 몸 상태(배고픔 0.7, 나쁜 식단 0.6, 좋은 식단 1.2, 근육통 0.6).
 *   굶주림·탈수·탈진이거나 팔다리를 크게 다쳤으면(body.labour 0.5 밑) 운동할 수 없다.
 * 근육통 sore(20시간, 겹치면 심해짐): 근무 점수·몸놀림이 떨어진다. 근육통이 있는데 또 하면 다칠 확률이 오른다.
 * 다칠 확률 = 기본 × body.injuryRisk × (1 + 2 × 피로 비율) × (1 + 근육통). 염좌·타박상, 드물게 골절.
 * 몸 쓰는 근무(career/jobs.js의 RISK 직업)도 몸을 쓴다: 한 시간에 근력 8·체력 0.6이 근력 최대의 55%·체력 450까지 오르고,
 *   그 밑의 몸은 쉬어도 빠지지 않는다. 그 위는 따로 단련해야 남는다.
 * 쉬면 빠진다: 근력이 10일 넘게 오르지 않으면 날마다 근력 25·체력 1씩 빠진다(바닥 = 근력 최대의 25%, 체력 150).
 *
 * 숙련 m(모드, 끝이 없음): 운동·싸움마다 오르고, 오를수록 더디다. 오래 쉬면 날마다 0.5씩 빠진다.
 * 힘 P = 100 × (0.5 × 체력/1000 + 0.5 × 근력/최대) + m. 끝이 없다. 싸움판(fight.js)이 이 값으로 겨룬다.
 * 몸이 좋아진 정도 g = (0.5 × 체력/1000 + 0.5 × 근력/최대 − 0.35) / 0.5 + m / 300 (0~1). 원본 시작 몸(근력 3500/12000)은 0이다.
 *   g가 0.05를 넘으면 보이는 상태 fit(심각도 g):
 *     body.strength +1(부업·인력시장이 읽음), body.labour ×1.25, body.workPerf ×1.08, body.injuryRisk ×0.6,
 *     body.illness ×0.75, mind.mood +4, need.hungerRate ×1.15·need.thirstRate ×1.1(큰 몸은 더 먹는다).
 *   경찰을 피해 달아나기·밤 시비는 원래부터 원본 $athletics를 읽는다. */
(function (LU) {
  'use strict';
  const B = LU.body;
  const st = () => LU.state.sys('body');

  const TRAIN = {
    home: { minutes: 40, physique: 70, athletics: 2, mastery: 0.6, tired: 160, hunger: 80, thirst: 150, hygiene: 250, risk: 0.012, use: 3 },
    park: { minutes: 60, physique: 90, athletics: 9, mastery: 1, tired: 260, hunger: 120, thirst: 260, hygiene: 450, risk: 0.022, use: 5 },
    // 특수부대 훈련(specops가 body:drill로 부른다): 4시간, 군장 행군·사격·수중 훈련
    drill: { minutes: 240, physique: 160, athletics: 20, mastery: 2, tired: 700, hunger: 300, thirst: 550, hygiene: 900, risk: 0.05, use: 8 },
  };
  const RULE = {
    soreHours: 20,
    soreAdd: 0.5,
    soreGain: 0.6, // 근육통이 있으면 오르는 양
    hungryGain: 0.7,
    poorDietGain: 0.6,
    goodDietGain: 1.2,
    hurt: { sprain: 3, bruise: 2, fracture: 0.15 },
    idleDays: 10,
    loss: { physique: 25, athletics: 1 },
    floor: { physique: 0.25, athletics: 150 },
    fit: { base: 0.35, span: 0.5, show: 0.05, mastery: 300 },
    // 숙련(끝이 없다): 한 번에 mastery / (1 + 숙련 / soft)씩. 원본 근력·체력이 꽉 차도 계속 오르지만 갈수록 느리다(횟수의 제곱근쯤)
    // 같은 날 두 번째 운동부터는 숙련이 1 / (1 + sameDay × 그날 한 횟수)만 붙는다(하루에 몇 번을 해도 몸이 받아들이는 양에는 끝이 있다).
    // 공원 하루 한 번이면 1년에 숙련 80쯤(힘 170쯤), 싸움판 1위(260)는 몇 년 걸린다
    mastery: { soft: 12, loss: 0.5, sameDay: 1 },
    // 몸 쓰는 근무(job:worked의 risk > 0): 한 시간에 근력·체력이 조금 오르고, cap(근력 최대의 비율·체력)까지는 쉬어서 빠지지 않는다.
    // 그 위의 몸은 따로 단련해야 남는다
    work: { physique: 8, athletics: 0.6, cap: 0.55, athCap: 450 },
  };

  LU.conditions.define({
    id: 'sore',
    effects: [
      { stat: 'body.workPerf', mul: 0.88 },
      { stat: 'body.moveEfficiency', mul: 0.92 },
      { stat: 'mind.mood', add: -3 },
    ],
  });
  LU.conditions.define({
    id: 'fit',
    effects: [
      { stat: 'body.strength', add: 1 },
      { stat: 'body.labour', mul: 1.25 },
      { stat: 'body.workPerf', mul: 1.08 },
      { stat: 'body.injuryRisk', mul: 0.6 },
      { stat: 'body.illness', mul: 0.75 },
      { stat: 'mind.mood', add: 4 },
      { stat: 'need.hungerRate', mul: 1.15 },
      { stat: 'need.thirstRate', mul: 1.1 },
    ],
  });

  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const num = (x, d) => (typeof x === 'number' && isFinite(x) ? x : d);
  const size = (V) => Math.max(1000, num(V.physiquesize, 12000));

  function tr() {
    const s = st();
    if (!s.train) s.train = { n: 0, lastGain: null, lastPhys: null, m: 0 };
    if (s.train.m == null) s.train.m = 0;
    return s.train;
  }

  /** 숙련을 더한다(운동·싸움). 오를수록 더디고 끝은 없다. 실제로 오른 양 */
  function addMastery(x) {
    const t = tr();
    const d = x / (1 + t.m / RULE.mastery.soft);
    t.m += d;
    t.lastGain = LU.state.core().day;
    return d;
  }

  /** 힘(끝이 없음) = 원본 몸 0~100 + 숙련 */
  function power(V) {
    const f = 0.5 * clamp(num(V.athletics, 0) / 1000, 0, 1) + 0.5 * clamp(num(V.physique, 0) / size(V), 0, 1);
    // 개조(사이버웨어)가 보정치 body.power로 더한다
    return LU.mod.value('body.power', 100 * f + tr().m);
  }

  /** 몸이 좋아진 정도 0~1 */
  function fitness(V) {
    const f = 0.5 * clamp(num(V.athletics, 0) / 1000, 0, 1) + 0.5 * clamp(num(V.physique, 0) / size(V), 0, 1);
    return clamp((f - RULE.fit.base) / RULE.fit.span + tr().m / RULE.fit.mastery, 0, 1);
  }

  function syncFit(V) {
    const g = fitness(V);
    if (g > RULE.fit.show) LU.conditions.apply('fit', { severity: g, src: 'body' });
    else if (LU.conditions.has('fit')) LU.conditions.remove('fit');
    return g;
  }

  /** 운동을 못 하는 이유 키(없으면 null) */
  function blocked(V) {
    if (LU.conditions.has('starving') || LU.conditions.has('dehydrated')) return 'train.why.starving';
    if (LU.conditions.has('exhausted')) return 'train.why.exhausted';
    if (LU.mod.value('body.labour', 1) < 0.5) return 'train.why.hurt';
    return null;
  }

  function gainMul() {
    let m = 1;
    if (LU.conditions.has('hungry') || LU.conditions.has('thirsty')) m *= RULE.hungryGain;
    if (LU.conditions.has('poorDiet')) m *= RULE.poorDietGain;
    if (LU.conditions.has('goodDiet')) m *= RULE.goodDietGain;
    if (LU.conditions.has('sore')) m *= RULE.soreGain;
    return m;
  }

  /** 운동 한 번. 결과 { phys, ath, hurt(부상 이름|null), sore } */
  function train(kind, V) {
    const T = TRAIN[kind];
    if (!T || blocked(V)) return null;
    const max = size(V);
    const mul = gainMul();
    const phys0 = num(V.physique, 0);
    const ath0 = num(V.athletics, 0);
    const dp = Math.round(T.physique * mul * clamp(1 - phys0 / max, 0, 1));
    const da = Math.round(T.athletics * mul * clamp(1 - ath0 / 1000, 0, 1)); // 원본처럼 정수
    LU.game.add('physique', dp, V);
    LU.game.add('physiqueuse', T.use, V);
    LU.game.add('athletics', da, V);
    const t = tr();
    const day = LU.state.core().day;
    if (t.dayOf !== day) {
      t.dayOf = day;
      t.today = 0;
    }
    const dm = addMastery((T.mastery * mul) / (1 + RULE.mastery.sameDay * t.today));
    t.today += 1;
    LU.game.add('tiredness', T.tired, V);
    LU.game.add('hunger', T.hunger, V);
    LU.game.add('thirst', T.thirst, V);
    LU.game.add('hygiene', T.hygiene, V);
    // 다칠 확률: 지친 몸, 근육통 위에 또
    const sore = LU.conditions.get('sore');
    const soreSev = sore ? sore.severity || 0 : 0;
    const fat = clamp(num(V.tiredness, 0) / LU.game.max('tiredness', V), 0, 1);
    const p = T.risk * LU.mod.value('body.injuryRisk', 1) * (1 + 2 * fat) * (1 + soreSev);
    let hurt = null;
    if (LU.rng.random() < p) {
      const type = pick(RULE.hurt);
      const inj = B.injure(type, null, { src: 'train' });
      if (inj) hurt = B.injuryName(inj);
    }
    // 동작은 시간이 흐르기 전에 돈다: 운동이 끝나는 시각부터 근육통
    const now = LU.clock.now() + T.minutes;
    const sev = clamp(soreSev + RULE.soreAdd, 0, 1);
    LU.conditions.apply('sore', { severity: sev, src: 'body', until: now + RULE.soreHours * 60 });
    t.n++;
    t.lastGain = LU.state.core().day;
    t.lastPhys = num(V.physique, 0);
    syncFit(V);
    return { phys: dp, ath: da, mastery: dm, hurt, sore: sev };
  }

  function pick(w) {
    let sum = 0;
    for (const k in w) sum += w[k];
    let r = LU.rng.random() * sum;
    for (const k in w) {
      r -= w[k];
      if (r <= 0) return k;
    }
    return Object.keys(w)[0];
  }

  /** 날이 지나면: 근력이 오른 날을 적고, 오래 쉬었으면 빠진다 */
  function daily(V, days, today) {
    const t = tr();
    const phys = num(V.physique, 0);
    if (t.lastPhys == null || phys > t.lastPhys + 0.5) t.lastGain = today;
    if (t.lastGain == null) t.lastGain = today;
    const idle = today - t.lastGain - RULE.idleDays;
    const n = Math.min(days, Math.max(0, idle));
    if (n > 0) {
      const floorP = size(V) * RULE.floor.physique;
      if (phys > floorP) LU.game.add('physique', -Math.min(phys - floorP, RULE.loss.physique * n), V);
      const ath = num(V.athletics, 0);
      if (ath > RULE.floor.athletics) LU.game.add('athletics', -Math.min(ath - RULE.floor.athletics, RULE.loss.athletics * n), V);
      t.m = Math.max(0, t.m - RULE.mastery.loss * n);
    }
    t.lastPhys = num(V.physique, 0);
    syncFit(V);
  }

  LU.settle.on('body', (ctx) => {
    try {
      const V = typeof State !== 'undefined' && State.variables;
      if (!V || V.statFreeze === true) return;
      daily(V, ctx.days, LU.state.core().day);
    } catch (e) {
      console.error('[LU] 단련 정산 실패', e);
    }
  });

  LU.actions.register({
    ids: ['train'],
    requires(passage, content) {
      if (passage === 'Park') return !!content.querySelector('[data-passage="Park Run"]');
      return true;
    },
    available(passage, V) {
      let kind = null;
      if (passage === 'Park') kind = 'park';
      // 모드 집은 집이 있을 때만(쫓겨난 뒤 문 앞은 빼고)
      else if (LU.actions.isHome(passage) && (passage === 'Bedroom' || LU.conditions.all().some((c) => c.id.indexOf('home_') === 0))) kind = 'home';
      if (!kind || !LU.actions.decent(V) || V.statFreeze === true) return [];
      const a = { id: 'train', arg: kind, minutes: TRAIN[kind].minutes, label: 'train.' + kind, last: true };
      const why = blocked(V);
      if (why) a.disabled = why;
      return [a];
    },
    run(id, arg, V) {
      if (id !== 'train') return null;
      const r = train(arg, V);
      if (!r) return null;
      const vars = { phys: Math.round(r.phys / 10) / 10, ath: r.ath };
      if (r.hurt) return { key: 'train.done.hurt', vars: Object.assign({ what: r.hurt }, vars) };
      return { key: r.sore >= 0.99 ? 'train.done.over' : 'train.done.' + arg, vars };
    },
  });

  /** 몸 쓰는 근무 한 번: 근력·체력이 cap까지 조금 오르고, cap 밑의 몸은 빠지지 않게 한다. 결과 { phys, ath } */
  function workout(hours, V) {
    const W = RULE.work;
    if (!(hours > 0) || blocked(V)) return null;
    const max = size(V);
    const mul = gainMul();
    const phys = num(V.physique, 0);
    const ath = num(V.athletics, 0);
    const dp = Math.max(0, Math.round(W.physique * hours * mul * clamp(1 - phys / (max * W.cap), 0, 1)));
    const da = Math.max(0, Math.round(W.athletics * hours * mul * clamp(1 - ath / W.athCap, 0, 1)));
    if (dp) LU.game.add('physique', dp, V);
    if (da) LU.game.add('athletics', da, V);
    const t = tr();
    if (num(V.physique, 0) <= max * W.cap) t.lastGain = LU.state.core().day;
    t.lastPhys = num(V.physique, 0);
    syncFit(V);
    return { phys: dp, ath: da };
  }

  LU.events.on('job:worked', (e) => {
    try {
      const V = State.variables;
      if (!e || !(e.risk > 0) || !V || V.statFreeze === true) return;
      workout(e.hours, V);
    } catch (err) {
      console.error('[LU] 근무 몸 쓰기 실패', err);
    }
  });

  // 다른 시스템(특수부대)이 시키는 훈련. e = { V?, dry? } → e.why(못 하는 이유 키) 또는 e.out(train 결과)
  LU.events.on('body:drill', (e) => {
    try {
      const V = e.V || State.variables;
      e.why = blocked(V);
      if (!e.dry && !e.why) e.out = train('drill', V);
    } catch (err) {
      console.error('[LU] 훈련 실패', err);
    }
  });

  B.TRAIN = TRAIN;
  B.TRAIN_RULE = RULE;
  B.train = train;
  B.workout = workout;
  B.fitness = fitness;
  B.syncFit = syncFit;
  B.trainBlocked = blocked;
  B.trainDaily = daily;
  B.addMastery = addMastery;
  B.power = power;
})(globalThis.LU);
