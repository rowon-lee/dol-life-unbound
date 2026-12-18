/* 도시·세계 (P4, 사이버펑크 묶음 3). 원본 마을은 바닷가 기업 도시 세이블 항이다(이름은 i18n world.city).
 * 거리를 구역으로 나누고, 구역마다 범죄율과 경찰이 있다. 구역은 네 등급(ZONES)으로 묶인다:
 *   기업 중심가(tower: 다뉴브·클리프·하이) 기업 경비 카메라 → 단속 ×1.35·강도 ×0.3,
 *   상가(market), 주거(block: 강도 ×1.1), 버려진 구역(waste: 경찰이 안 옴 → 단속 ×0.55·강도 ×1.5).
 *   지금 구역 등급은 숨은 상태 zone_<등급>(onPassage가 맞춤).
 * 기업 여섯(CORPS)이 도시를 나눠 갖고, 기업 사건(기업 분쟁·정전·산성비·정보 유출·인수 합병)이 신문에 이름을 걸고 나온다.
 * 도시 전체에는 경기(호황·보통·침체·위기)와 실업률, 그리고 사건(정리해고·연쇄 강도·특별 단속·독감 유행·
 * 물가 폭등·금리 인상·공장 화재·약물 사망·비리·살인)이 있다. 분위기대로 대개 나쁜 쪽으로 기운다.
 *
 *   구역    원본 거리 패시지(Domus Street 등)와 골목·공원. 지금 구역은 원본 $bus(마지막으로 있던 거리).
 *           범죄율은 기본값 × 경기 + 사건으로 정한 목표를 향해 움직인다(시간 상수 20일, 흐른 날 수만큼 한 번에).
 *   거리    원본 거리를 걸을 때마다(흐른 시간만큼) 강도 확률: 범죄율² × 밤 × (1 − 경찰). 지갑 돈을 빼앗기고
 *           다칠 수 있다(city:mugged, city:assaulted → 몸이 부상, 법률이 피해 신고).
 *   경기    28일마다가 아니라 날마다 작은 확률로 바뀐다(마르코프). 실업률은 경기 목표로 움직인다(시간 상수 45일).
 *   영향    숨은 상태로만 건다: 경기(econ_*) → career.hire·npc.jobLoss·npc.jobFind·econ.inflation·econ.loanRate·mind.mood,
 *           사건(ev_*) → law.heat·body.illness·npc.death·body.injuryRisk 등, 순찰(patrol, 지금 구역 경찰) → law.heat.
 *           정리해고는 city:layoffs { sector, share } 이벤트(직업이 받는다).
 * 정산은 npc 단계(세상이 스스로 움직이는 단계). 뉴스는 news.js(같은 시스템, news 단계). */
(function (LU) {
  'use strict';
  const DAY = 1440;

  // 구역: 원본 패시지, 기본 범죄율, 경찰, 부유함(0~1)
  const DISTRICTS = {
    domus: { passage: 'Domus Street', crime: 0.35, police: 0.3, wealth: 0.3 },
    barb: { passage: 'Barb Street', crime: 0.3, police: 0.8, wealth: 0.35 },
    danube: { passage: 'Danube Street', crime: 0.15, police: 0.6, wealth: 0.9 },
    wolf: { passage: 'Wolf Street', crime: 0.6, police: 0.15, wealth: 0.1 },
    harvest: { passage: 'Harvest Street', crime: 0.35, police: 0.35, wealth: 0.4 },
    oxford: { passage: 'Oxford Street', crime: 0.25, police: 0.5, wealth: 0.5 },
    high: { passage: 'High Street', crime: 0.3, police: 0.6, wealth: 0.65 },
    cliff: { passage: 'Cliff Street', crime: 0.2, police: 0.6, wealth: 0.7 },
    connudatus: { passage: 'Connudatus Street', crime: 0.55, police: 0.35, wealth: 0.4 },
    nightingale: { passage: 'Nightingale Street', crime: 0.3, police: 0.4, wealth: 0.45 },
    elk: { passage: 'Elk Street', crime: 0.5, police: 0.25, wealth: 0.25 },
    mer: { passage: 'Mer Street', crime: 0.5, police: 0.3, wealth: 0.25 },
    starfish: { passage: 'Starfish Street', crime: 0.35, police: 0.35, wealth: 0.4 },
    park: { passage: 'Park', crime: 0.4, police: 0.3, wealth: 0.4 },
    residential: { passage: 'Residential Alleyways', crime: 0.7, police: 0.1, wealth: 0.15 },
    commercial: { passage: 'Commercial Alleyways', crime: 0.65, police: 0.1, wealth: 0.3 },
    industrial: { passage: 'Industrial Alleyways', crime: 0.75, police: 0.05, wealth: 0.1 },
  };
  const BY_PASSAGE = {};
  for (const k of Object.keys(DISTRICTS)) BY_PASSAGE[DISTRICTS[k].passage] = k;

  // 구역 등급
  const ZONES = {
    tower: ['danube', 'cliff', 'high'],
    market: ['barb', 'oxford', 'nightingale', 'connudatus'],
    block: ['domus', 'harvest', 'starfish', 'park'],
    waste: ['wolf', 'elk', 'mer', 'residential', 'commercial', 'industrial'],
  };
  const ZONE_OF = {};
  for (const z of Object.keys(ZONES)) for (const d of ZONES[z]) ZONE_OF[d] = z;
  // 도시를 나눠 가진 기업: 분야(신문·사건에 이름이 나온다)
  const CORPS = { argent: 'medical', halcyon: 'finance', orca: 'port', veil: 'security', nova: 'food', volta: 'power' };

  // 경기. unemp 실업률 목표(%), crime 범죄율 배수, next 하루에 다른 단계로 갈 확률
  const PHASES = {
    boom: { unemp: 3.2, crime: 0.9, next: { normal: 0.006, slump: 0.0015 } },
    normal: { unemp: 4.5, crime: 1, next: { slump: 0.004, boom: 0.0015 } },
    slump: { unemp: 7.5, crime: 1.15, next: { crisis: 0.004, normal: 0.006 } },
    crisis: { unemp: 12, crime: 1.35, next: { slump: 0.009 } },
  };
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });
  LU.conditions.define({ id: 'econ_boom', hidden: true, effects: [A('career.hire', 0.08), M('npc.jobLoss', 0.7), M('npc.jobFind', 1.3), A('econ.inflation', 0.015), A('mind.mood', 2)] });
  LU.conditions.define({ id: 'econ_slump', hidden: true, effects: [A('career.hire', -0.12), M('npc.jobLoss', 2), M('npc.jobFind', 0.6), A('econ.inflation', -0.01), A('mind.mood', -3)] });
  LU.conditions.define({ id: 'econ_crisis', hidden: true, effects: [A('career.hire', -0.25), M('npc.jobLoss', 3.5), M('npc.jobFind', 0.35), A('econ.inflation', 0.04), A('econ.loanRate', 0.05), A('mind.mood', -6)] });
  LU.conditions.define({ id: 'patrol', hidden: true, effects: [{ stat: 'law.heat', mul: 1.6 }] });
  LU.conditions.define({ id: 'zone_tower', hidden: true, effects: [M('law.heat', 1.35), M('city.mug', 0.3)] });
  LU.conditions.define({ id: 'zone_block', hidden: true, effects: [M('city.mug', 1.1)] });
  LU.conditions.define({ id: 'zone_waste', hidden: true, effects: [M('law.heat', 0.55), M('city.mug', 1.5)] });

  // 사건. w 경기별 가중치, days 기간, district 구역 사건이면 범죄율·경찰 더하기, effects 숨은 상태 효과,
  // sector 정리해고 분야, months 잘 생기는 달, n 신문 제목 갈래 수
  const EVENTS = {
    layoffs: { w: { boom: 0.3, normal: 1, slump: 3, crisis: 5 }, days: [14, 14], effects: [M('npc.jobLoss', 3)], sectors: ['labor', 'office', 'shop', 'food', 'media'], n: 3 },
    crimeWave: { w: { boom: 1, normal: 1.5, slump: 2.5, crisis: 3.5 }, days: [10, 25], district: { crime: 0.25 }, effects: [A('mind.mood', -2)], n: 3 },
    crackdown: { w: { boom: 1, normal: 1, slump: 1, crisis: 1.5 }, days: [5, 10], district: { police: 0.35 }, effects: [{ stat: 'law.heat', mul: 1.4 }], n: 2 },
    murder: { w: { boom: 0.5, normal: 0.8, slump: 1.2, crisis: 2 }, days: [7, 14], district: { crime: 0.1 }, effects: [A('mind.mood', -3)], n: 3 },
    epidemic: { w: { boom: 0.6, normal: 0.6, slump: 0.8, crisis: 1 }, days: [14, 35], effects: [{ stat: 'body.illness', mul: 1.8 }], months: [10, 11, 12, 1, 2, 3], n: 2 },
    priceShock: { w: { boom: 0.6, normal: 0.6, slump: 0.8, crisis: 1.5 }, days: [20, 45], effects: [A('econ.inflation', 0.12)], n: 2 },
    rateHike: { w: { boom: 1, normal: 0.6, slump: 0.4, crisis: 0.8 }, days: [90, 180], effects: [A('econ.loanRate', 0.03)], n: 2 },
    factoryFire: { w: { boom: 0.4, normal: 0.4, slump: 0.6, crisis: 0.8 }, days: [3, 3], district: { crime: 0, at: ['elk', 'mer', 'industrial'] }, effects: [{ stat: 'body.injuryRisk', mul: 1.3 }], n: 2 },
    overdose: { w: { boom: 0.4, normal: 0.6, slump: 1, crisis: 1.6 }, days: [14, 30], effects: [{ stat: 'npc.death', mul: 1.6 }], n: 2 },
    scandal: { w: { boom: 0.8, normal: 0.8, slump: 1, crisis: 1.2 }, days: [7, 14], effects: [A('mind.mood', -2)], n: 3 },
    // 기업 사건. corps 이름이 나오는 기업(없으면 아무 기업 둘)
    corpWar: { w: { boom: 0.4, normal: 0.6, slump: 1, crisis: 1.6 }, days: [7, 21], district: { crime: 0.2, at: ['wolf', 'elk', 'mer', 'industrial', 'commercial', 'connudatus'] }, effects: [M('body.injuryRisk', 1.2), A('mind.mood', -3)], n: 3, corps: 2 },
    blackout: { w: { boom: 0.3, normal: 0.5, slump: 0.7, crisis: 1.2 }, days: [1, 4], effects: [A('mind.mood', -4), A('mind.stressPerHour', 2)], n: 2, corps: ['volta'] },
    acidRain: { w: { boom: 0.5, normal: 0.5, slump: 0.5, crisis: 0.6 }, days: [3, 10], effects: [M('body.illness', 1.4), M('need.hygieneRate', 1.3)], months: [9, 10, 11, 12, 1, 2, 3], n: 2, corps: ['orca'] },
    dataLeak: { w: { boom: 0.6, normal: 0.6, slump: 0.6, crisis: 0.8 }, days: [14, 30], effects: [A('econ.creditBonus', -25), A('mind.stressPerHour', 1)], n: 2, corps: ['halcyon', 'argent'] },
    buyout: { w: { boom: 1.2, normal: 0.8, slump: 1, crisis: 0.6 }, days: [14, 14], effects: [M('npc.jobLoss', 2)], sectors: ['office', 'media', 'shop'], n: 2, corps: 2 },
  };
  for (const id of Object.keys(EVENTS)) LU.conditions.define({ id: 'ev_' + id, hidden: true, effects: EVENTS[id].effects });

  const RULE = {
    eventsPerDay: 0.09, // 사건이 생기는 빈도(하루, 가중치 합 10 기준)
    crimeTau: 20,
    unempTau: 45,
    mugRate: 0.004, // 분당, 범죄율 1·밤·경찰 0 기준
    mugGap: 180, // 강도를 당하고 이만큼(분)은 다시 안 당한다
    mugHurt: { robbed: 0.3, broke: 0.65 }, // 다칠 확률(돈이 있을 때, 없어서 화가 났을 때)
    mugKinds: { bruise: 3, cut: 1.5, concussion: 0.3, fracture: 0.15 },
    mugStress: 500,
  };

  const st = () => LU.state.sys('city');
  const today = () => LU.state.core().day;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const randInt = (a, b) => a + Math.floor(LU.rng.random() * (b - a + 1));
  function gauss() {
    const u = 1 - LU.rng.random();
    const v = LU.rng.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
  /** 목표로 돌아가는 흔들림(오른슈타인-울렌벡)의 표준편차: 날마다 sigma, 시간 상수 tau, 흐른 날 days.
   *  한 번에 오래 건너뛰어도 흔들림이 끝없이 커지지 않는다(규칙 5) */
  function ouNoise(sigma, tau, days) {
    return sigma * Math.sqrt((tau / 2) * (1 - Math.exp((-2 * days) / tau)));
  }

  function pick(weights) {
    const keys = Object.keys(weights).filter((k) => weights[k] > 0);
    let sum = 0;
    for (const k of keys) sum += weights[k];
    let r = LU.rng.random() * sum;
    for (const k of keys) {
      r -= weights[k];
      if (r < 0) return k;
    }
    return keys[keys.length - 1] || null;
  }

  function fresh() {
    const crime = {};
    for (const k of Object.keys(DISTRICTS)) crime[k] = DISTRICTS[k].crime;
    return { phase: 'normal', phaseSince: null, unemp: 4.5, crime, events: [], lastMug: null, lastSeen: null, cpi: [], news: { queue: [], papers: [], weekly: null, lastUnemp: null, used: [] } };
  }

  const sys = LU.registerSystem({ id: 'city', DISTRICTS, PHASES, EVENTS, RULE, init: fresh });

  /* ---------- 구역 ---------- */
  const districtOf = (passage) => BY_PASSAGE[passage] || null;
  /** 지금 구역: 원본 $bus(마지막 거리). 없으면 지금 패시지 */
  function here(V, passage) {
    const b = V && typeof V.bus === 'string' ? V.bus : null;
    if (b && DISTRICTS[b]) return b;
    return districtOf(passage);
  }

  function eventAdd(d, key) {
    let n = 0;
    for (const e of st().events) {
      const D = EVENTS[e.id].district;
      if (e.d === d && D && D[key]) n += D[key];
    }
    return n;
  }
  const crimeOf = (d) => clamp((st().crime[d] != null ? st().crime[d] : DISTRICTS[d].crime) + eventAdd(d, 'crime'), 0, 1);
  // 경찰서장 노선(도시 권력)이 보정치 city.police로 더한다
  const policeOf = (d) => clamp(DISTRICTS[d].police + eventAdd(d, 'police') + LU.mod.value('city.police', 0), 0, 1);

  /** 치안 단계 0~4 (안전 → 아주 위험) */
  function danger(d, hour) {
    const night = hour == null ? 1 : nightMul(hour) / 3;
    const v = crimeOf(d) * (1 - 0.5 * policeOf(d)) * (0.5 + 0.5 * night);
    return v < 0.12 ? 0 : v < 0.2 ? 1 : v < 0.3 ? 2 : v < 0.42 ? 3 : 4;
  }

  function nightMul(hour) {
    if (hour >= 21 || hour < 5) return 3;
    if (hour >= 18 || hour < 7) return 1.5;
    return 0.5;
  }

  /** 지금 구역 등급을 숨은 상태로 */
  function syncZone(d) {
    const z = d ? ZONE_OF[d] : null;
    for (const k of ['tower', 'block', 'waste']) {
      if (k === z) LU.conditions.apply('zone_' + k, { severity: 1, src: 'city' });
      else if (LU.conditions.has('zone_' + k)) LU.conditions.remove('zone_' + k);
    }
  }

  /* ---------- 경기·사건 ---------- */
  function syncPhase() {
    const ph = st().phase;
    for (const p of Object.keys(PHASES)) {
      if (p === 'normal') continue;
      if (p === ph) LU.conditions.apply('econ_' + p, { severity: 1, src: 'city' });
      else if (LU.conditions.has('econ_' + p)) LU.conditions.remove('econ_' + p);
    }
  }

  function month() {
    const d = today();
    return d == null ? 1 : LU.clock.date(d).month;
  }

  function startEvent(id, ctx) {
    const s = st();
    const D = EVENTS[id];
    const d = today();
    const len = randInt(D.days[0], D.days[1]);
    const e = { id, since: d, until: d + len };
    if (D.district) {
      const pool = {};
      for (const k of D.district.at || Object.keys(DISTRICTS)) pool[k] = id === 'crackdown' ? crimeOf(k) + 0.1 : 0.2 + crimeOf(k);
      e.d = pick(pool);
    }
    if (D.sectors) e.sector = D.sectors[Math.floor(LU.rng.random() * D.sectors.length)];
    if (D.corps) {
      const pool = Array.isArray(D.corps) ? D.corps.slice() : Object.keys(CORPS);
      const want = Array.isArray(D.corps) ? 1 : D.corps;
      e.corps = [];
      while (e.corps.length < want && pool.length) e.corps.push(pool.splice(Math.floor(LU.rng.random() * pool.length), 1)[0]);
    }
    s.events.push(e);
    LU.conditions.apply('ev_' + id, { severity: 1, until: LU.clock.now() + len * DAY, src: 'city' });
    const vars = { district: e.d ? LU.t('city.d.' + e.d) : '', sector: e.sector ? LU.t('sector.' + e.sector) : '' };
    if (e.corps) {
      vars.corp = LU.t('corp.' + e.corps[0]);
      vars.corp2 = e.corps[1] ? LU.t('corp.' + e.corps[1]) : '';
    }
    LU.events.emit('news:item', { key: 'news.ev.' + id + '.' + Math.floor(LU.rng.random() * D.n), vars, w: 5 });
    if (id === 'layoffs') LU.events.emit('city:layoffs', { sector: e.sector, share: s.phase === 'crisis' ? 0.4 : 0.25 });
    if (id === 'buyout') LU.events.emit('city:layoffs', { sector: e.sector, share: 0.2 });
    if (ctx) ctx.report('city.report.event.' + id, vars, 'warn');
    return e;
  }

  LU.settle.on('npc', (ctx) => {
    const s = st();
    const days = ctx.days;
    const d = today();
    if (s.phaseSince == null) s.phaseSince = d;
    // 처음 한 번: 도시 소개
    if (!s.intro) {
      s.intro = true;
      ctx.report('world.intro', null, 'info');
    }
    // 경기: 하루 확률을 흐른 날 수만큼
    const P = PHASES[s.phase] || PHASES.normal;
    for (const to of Object.keys(P.next)) {
      if (LU.rng.random() < 1 - Math.pow(1 - P.next[to], days)) {
        const from = s.phase;
        s.phase = to;
        s.phaseSince = d;
        LU.events.emit('news:item', { key: 'news.phase.' + to, w: 6 });
        LU.events.emit('city:phase', { from, to });
        ctx.report('city.report.phase.' + to, null, to === 'boom' || (from === 'crisis' && to === 'slump') ? 'info' : 'warn');
        break;
      }
    }
    syncPhase();
    const ph = PHASES[s.phase];
    // 실업률
    const ut = ph.unemp;
    s.unemp = Math.round(clamp(ut + (s.unemp - ut) * Math.exp(-days / RULE.unempTau) + ouNoise(0.08, RULE.unempTau, days) * gauss(), 1.5, 30) * 10) / 10;
    // 구역 범죄율 (도시 권력의 노선이 보정치 city.crime으로 곱한다: 단속·방관·보호비·약)
    const crimeMul = LU.mod.value('city.crime', 1);
    for (const k of Object.keys(DISTRICTS)) {
      const t = clamp(DISTRICTS[k].crime * ph.crime * crimeMul, 0.02, 0.98);
      const c = s.crime[k] != null ? s.crime[k] : DISTRICTS[k].crime;
      s.crime[k] = Math.round(clamp(t + (c - t) * Math.exp(-days / RULE.crimeTau) + ouNoise(0.015, RULE.crimeTau, days) * gauss(), 0.02, 0.98) * 1000) / 1000;
    }
    // 끝난 사건
    s.events = s.events.filter((e) => e.until > d);
    // 새 사건 (한 번에 셋까지)
    const lambda = RULE.eventsPerDay * days;
    let n = 0;
    let p = Math.exp(-lambda);
    let cum = p;
    const r = LU.rng.random();
    while (r > cum && n < 3) {
      n++;
      p *= lambda / n;
      cum += p;
    }
    const m = month();
    for (let i = 0; i < n; i++) {
      const w = {};
      for (const id of Object.keys(EVENTS)) {
        const D = EVENTS[id];
        if (s.events.some((e) => e.id === id) && !D.district) continue; // 도시 전체 사건은 겹치지 않는다
        w[id] = (D.w[s.phase] || 0) * (D.months ? (D.months.indexOf(m) >= 0 ? 1.5 : 0.25) : 1);
      }
      const id = pick(w);
      if (id) startEvent(id, ctx);
    }
    // 물가 기록(뉴스가 연 물가 상승률을 읽는다): 28일마다 하나
    if (!s.cpi.length || d - s.cpi[0].day >= 28) {
      s.cpi.unshift({ day: d, v: LU.pay.level() });
      if (s.cpi.length > 14) s.cpi.length = 14;
    }
  });

  /* ---------- 거리 ---------- */
  /** 원본 거리가 평소 갈래로 그려졌는지: 다른 거리로 가는 링크가 둘 이상 */
  function plainStreet(passage) {
    if (typeof document === 'undefined' || !document.querySelectorAll) return true;
    let n = 0;
    for (const a of document.querySelectorAll('#passages [data-passage]')) {
      const to = a.getAttribute('data-passage');
      if (to !== passage && BY_PASSAGE[to]) n++;
      if (n >= 2) return true;
    }
    return false;
  }

  function mug(V, d) {
    const s = st();
    const cash = LU.game.get('money', V);
    const want = cash > 0 ? Math.round(cash * (0.6 + 0.4 * LU.rng.random())) : 0;
    const taken = want > 0 ? LU.pay.lose(want, V, 'mugged') : 0;
    const hurt = LU.rng.random() < (taken > 0 ? RULE.mugHurt.robbed : RULE.mugHurt.broke);
    s.lastMug = LU.clock.now();
    LU.game.add('stress', RULE.mugStress, V);
    if (hurt) LU.events.emit('city:assaulted', { kinds: RULE.mugKinds });
    LU.events.emit('city:mugged', { amount: taken, district: d });
    LU.events.emit('news:item', { key: 'news.you.mugged', vars: { district: LU.t('city.d.' + d) }, w: 1 });
    const lines = [LU.t(taken > 0 ? 'city.mugged.robbed' : 'city.mugged.broke', { amount: LU.game.money(taken), district: LU.t('city.d.' + d) })];
    if (hurt) lines.push(LU.t('city.mugged.hurt'));
    LU.actions.noteNow(lines, 'red');
    return { taken, hurt };
  }

  /** 패시지가 끝날 때: 지금 구역 순찰, 거리에서 강도 */
  function onPassage(V, passage) {
    const s = st();
    const T = LU.clock.now();
    const last = s.lastSeen;
    s.lastSeen = T;
    const d = here(V, passage);
    if (d) LU.conditions.apply('patrol', { severity: policeOf(d), src: 'city' });
    else if (LU.conditions.has('patrol')) LU.conditions.remove('patrol');
    syncZone(d);
    const sd = districtOf(passage);
    if (!sd || !V || V.statFreeze === true || !V.outside || last == null) return null;
    if (!LU.actions.decent(V)) return null;
    if (s.lastMug != null && T - s.lastMug < RULE.mugGap) return null;
    const minutes = clamp(T - last, 0, 30);
    if (minutes <= 0) return null;
    const hour = Math.floor((((T % DAY) + DAY) % DAY) / 60);
    const c = crimeOf(sd);
    // 뒷골목 보스의 보호(도시 권력)가 보정치 city.mug로 곱한다
    const rate = RULE.mugRate * c * c * nightMul(hour) * (1 - 0.6 * policeOf(sd)) * LU.mod.value('city.mug', 1);
    if (LU.rng.random() >= 1 - Math.exp(-rate * minutes)) return null;
    if (!plainStreet(passage)) return null;
    return mug(V, sd);
  }

  LU.events.on('passage:end', (V) => {
    try {
      if (LU.state.core().lastStamp == null) return;
      syncPhase();
      onPassage(V, LU.actions.passage());
    } catch (e) {
      console.error('[LU] 도시 갱신 실패', e);
    }
  });

  /* ---------- 화면 ---------- */
  LU.panel.row({
    id: 'city',
    icon: 'bank',
    order: 45,
    get(V) {
      if (!V || !V.outside) return null;
      const d = districtOf(LU.actions.passage()) || null;
      if (!d) return null;
      const now = LU.actions.nowInfo(V);
      const g = danger(d, now ? now.hour : 12);
      if (g < 2) return null;
      return { label: LU.t('city.label'), desc: LU.t('city.row', { district: LU.t('city.d.' + d), level: LU.t('city.danger.' + g) }), level: [0, 1, 3, 4, 6][g], fill: g / 4 };
    },
  });

  function inflationYear() {
    const c = st().cpi;
    if (c.length < 2) return null;
    const old = c[Math.min(c.length - 1, 13)];
    const years = (c[0].day - old.day) / 365;
    if (years <= 0) return null;
    return (Math.pow(LU.pay.level() / old.v, 1 / Math.max(years, 1 / 12)) - 1) * 100;
  }

  LU.panel.add({
    id: 'city',
    icon: 'bank',
    order: 60,
    html(V, esc) {
      const s = st();
      if (today() == null) return '';
      let h = '<h4>' + esc(LU.t('city.title')) + '</h4>';
      h += '<p class="lu-muted">' + esc(LU.t('world.tagline')) + '</p>';
      const infl = inflationYear();
      h += '<p' + (s.phase === 'crisis' || s.phase === 'slump' ? ' class="lu-warn"' : '') + '>' + esc(LU.t('city.econ', { phase: LU.t('city.phase.' + s.phase), unemp: s.unemp.toFixed(1) })) +
        (infl != null ? ' · ' + esc(LU.t('city.inflation', { pct: infl.toFixed(1) })) : '') + '</p>';
      const now = LU.actions.nowInfo(V);
      const hour = now ? now.hour : 12;
      const cur = here(V, LU.actions.passage());
      const list = Object.keys(DISTRICTS).sort((a, b) => crimeOf(b) - crimeOf(a));
      h += '<ul class="lu-conds">';
      for (const k of list) {
        const g = danger(k, hour);
        const evs = s.events.filter((e) => e.d === k).map((e) => LU.t('city.ev.' + e.id));
        h += '<li><span class="lu-cond' + (g >= 3 ? ' red' : '') + '">' + esc(LU.t('city.d.' + k) + (k === cur ? ' ' + LU.t('city.here') : '')) + '</span> <span class="lu-muted">' +
          esc(LU.t('city.zone.' + ZONE_OF[k]) + ' · ' + LU.t('city.danger.' + g) + (evs.length ? ' · ' + evs.join(', ') : '')) + '</span></li>';
      }
      h += '</ul>';
      const wide = s.events.filter((e) => !e.d).map((e) => LU.t('city.ev.' + e.id) + ' ' + LU.t('city.evLeft', { days: e.until - today() }));
      if (wide.length) h += '<p class="lu-muted">' + esc(wide.join(' · ')) + '</p>';
      return h;
    },
  });

  LU.city = { DISTRICTS, ZONES, ZONE_OF, CORPS, syncZone, PHASES, EVENTS, RULE, BY_PASSAGE, districtOf, here, crimeOf, policeOf, danger, nightMul, startEvent, syncPhase, onPassage, mug, plainStreet, inflationYear, _sys: sys };
})(globalThis.LU);
