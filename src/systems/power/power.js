/* 도시 권력 (P5 일생·세대): 자리·파벌·노선, 줄 대기와 토사구팽, 수십 년에 걸친 세대교체.
 *
 * 자리 다섯(SEATS): 시장(정치), 경찰서장(경찰), 법원장(법원), 상공회의소장(재계), 부두 조직 보스(뒷골목).
 *   자리마다 그 길(track)의 후보들이 줄을 서 있다. 후보는 영향력(clout 0~100)을 쌓고, 자리가 비면 영향력이 가장 큰 사람이 앉는다.
 *   시장은 4년마다 선거(파벌 지지 × 영향력, 현직 이점, 불황이면 현직이 깎임). 경찰서장은 시장이 앉힌다(시장 파벌이 바뀌면 갈림).
 *   법원장은 정년·죽음·비리로만 바뀌고, 상공회의소장은 자식에게 물려주기도 한다. 보스는 오래 못 간다(1년 14%: 칼·감옥·쿠데타).
 *   사람은 나이를 먹고 죽고 물러나며, 빈 줄은 새 얼굴이 채운다. 수십 년이면 도시를 쥔 얼굴이 통째로 바뀐다.
 *   새 후보는 주인공이 아는 사람(인간관계 시스템) 가운데서도 나온다: power:scout 질의에 사람 시스템이 후보를 채운다.
 * 파벌 셋(FACTIONS): 다뉴브 가문들(질서·재개발), 항만 연합(부두 돈·뒷돈), 시민 연대(퍼주기·물렁함). 지지는 천천히 흔들리고,
 *   경기가 나쁘면 시장 파벌이 깎이고, 비리가 터지면 그 파벌이 깎인다.
 * 노선(LINES): 자리에 앉은 사람이 파벌 성향대로 고른다. 숨은 상태 pw_<자리>_<노선>이 도시에 보정치를 건다:
 *   housing.rent(재개발), npc.jobLoss·career.hire(긴축·쥐어짜기), econ.inflation(퍼주기·보호비), law.heat·city.police·city.crime(단속·방관),
 *   law.defense·law.fine(엄벌·물렁함), npc.death(약). 도시·법·주거가 이 보정치를 읽는다.
 *
 * 줄(ties): 주인공은 자리의 사람이나 후보에게 줄을 댈 수 있다(후원금). 신세(favor)를 쌓고(후원금·뒷일), 앉은 사람에게 부탁한다:
 *   시장·상공회의소장 = 자리 청탁(connected), 경찰서장 = 벌금 덮기, 법원장 = 사건 덮기(power:fix를 법이 받는다), 보스 = 뒷골목 보호(shielded).
 *   줄이 앉아 있는 동안 패트론 상태(patron_<자리>)가 붙는다. 후보에게 댄 줄은 그 사람이 앉으면 신세가 1.5배.
 *   뒷일은 약점(dirt)을 남긴다: 주인공이 그 사람의 더러운 일을 안다.
 * 토사구팽: 앉은 패트론은 날마다 주인공을 버릴 확률이 있다(성미 × 약점 × 신세가 바닥 × 오래 됨).
 *   버려지면 discarded. 약점이 RULE.cleanupDirt 이상이면 뒤처리 대상(cleanup): 경찰·법원은 누명(power:charge → 법이 기소),
 *   뒷골목은 폭행(city:assaulted), 정치·재계는 이름이 돌아 채용이 막히고(blacklisted) 일자리가 잘린다(power:purge → 직업).
 *   패트론이 비리로 떨어지면 약점을 쥔 주인공을 희생양으로 내민다(power:charge bribery). 패트론이 정적에게 밀려나면 숙청(purged).
 *   뒤처리 대상이면 약점을 쥐고 흥정할 수 있다(이기면 입막음 돈, 지면 바로 뒤처리).
 * 주인공의 몸은 늙지 않는다(사용자 결정 2026-11-23). 나이를 먹고 죽는 건 도시의 얼굴들뿐이다.
 *
 * 난수: 도시 권력은 저장된 자기 씨앗(s.rng)으로 굴린다. 다른 시스템이 쓰는 난수 순서를 흔들지 않으려는 것이다.
 * 정산은 npc 단계(세상이 움직이는 단계, 도시 다음). 다른 시스템과는 상태·보정치·이벤트·결제 창구로만 이어진다. */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const YEAR = 365.2425;
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const chance = (p, days) => 1 - Math.pow(1 - clamp(p, 0, 1), days);

  // 파벌: 기본 지지
  const FACTIONS = { danube: { base: 0.38 }, harbor: { base: 0.34 }, civic: { base: 0.28 } };
  const FACS = Object.keys(FACTIONS);

  // 길: 후보가 나오는 직업(인간관계 사람의 job, null = 일 없음), 뒷골목은 성격도 본다. age 새 후보 나이
  const TRACKS = {
    politics: { seat: 'mayor', fields: ['politician', 'civil'], age: [30, 52], purge: ['politician', 'civil'] },
    police: { seat: 'chief', fields: ['police'], age: [32, 50], purge: ['police'] },
    court: { seat: 'judge', fields: ['judge', 'prosecutor', 'lawyer'], age: [36, 55], purge: ['judge', 'prosecutor'] },
    business: { seat: 'tycoon', fields: ['corp', 'banker', 'realtor', 'insurance', 'accountant'], age: [30, 52] },
    gang: { seat: 'boss', fields: [null, 'docks', 'bartender', 'security', 'tattoo'], traits: ['greedy', 'bitter', 'addict', 'cold'], age: [22, 40] },
  };

  // 자리: w 권력 무게(집권 파벌 계산), term 임기(선거), retire 물러나는 나이, fall 1년에 떨어질 확률, by 앉히는 자리, heir 물려줄 확률
  const SEATS = {
    mayor: { track: 'politics', w: 3, term: 1461, retire: 78, fall: 0.04, age: [48, 64] },
    chief: { track: 'police', w: 2, retire: 62, fall: 0.05, by: 'mayor', age: [48, 58] },
    judge: { track: 'court', w: 2, retire: 70, fall: 0.02, age: [52, 66] },
    tycoon: { track: 'business', w: 2, retire: 82, fall: 0.03, heir: 0.6, age: [50, 72] },
    boss: { track: 'gang', w: 1, retire: 66, fall: 0.14, age: [34, 50] },
  };
  const SEAT_IDS = Object.keys(SEATS);

  // 노선: fac 파벌별 고를 가중치, effects 도시에 거는 보정치, dirty 비리로 떨어질 확률 배수, cheap 줄·부탁 값이 싸다
  const LINES = {
    mayor: {
      redevelop: { fac: { danube: 3, harbor: 1, civic: 0.4 }, effects: [M('housing.rent', 1.2), A('career.hire', 0.03), M('city.crime', 1.05), A('mind.mood', -2)] },
      austerity: { fac: { danube: 2, harbor: 0.5, civic: 1 }, effects: [M('npc.jobLoss', 1.4), A('career.hire', -0.05), A('econ.inflation', -0.01), A('mind.mood', -3)] },
      populist: { fac: { danube: 0.3, harbor: 2, civic: 3 }, effects: [A('econ.inflation', 0.03), A('career.hire', 0.04), M('law.fine', 0.85)] },
    },
    chief: {
      crackdown: { fac: { danube: 3, harbor: 0.3, civic: 1.5 }, effects: [M('law.heat', 1.4), A('city.police', 0.15), M('city.crime', 0.88), M('law.fine', 1.15)] },
      lax: { fac: { danube: 0.5, harbor: 2, civic: 1.5 }, effects: [M('law.heat', 0.8), A('city.police', -0.1), M('city.crime', 1.15)] },
      bribe: { fac: { danube: 1, harbor: 3, civic: 0.4 }, effects: [M('law.heat', 0.95), M('city.crime', 1.08)], dirty: 2, cheap: true },
    },
    judge: {
      harsh: { fac: { danube: 3, harbor: 0.5, civic: 1 }, effects: [A('law.defense', -0.12), M('law.fine', 1.3)] },
      lenient: { fac: { danube: 0.5, harbor: 1, civic: 3 }, effects: [A('law.defense', 0.08), M('law.fine', 0.85)] },
      bought: { fac: { danube: 1, harbor: 3, civic: 0.3 }, effects: [A('law.defense', -0.05)], dirty: 2, cheap: true },
    },
    tycoon: {
      squeeze: { fac: { danube: 3, harbor: 1, civic: 1 }, effects: [M('npc.jobLoss', 1.3), A('career.hire', -0.06), A('econ.inflation', 0.015), A('mind.mood', -2)] },
      expand: { fac: { danube: 1, harbor: 2, civic: 2 }, effects: [A('career.hire', 0.06), A('econ.inflation', 0.01)] },
    },
    boss: {
      racket: { fac: { danube: 0.5, harbor: 3, civic: 1 }, effects: [M('city.crime', 1.1), A('econ.inflation', 0.01)] },
      drugs: { fac: { danube: 0.3, harbor: 2, civic: 1 }, effects: [M('npc.death', 1.35), M('city.crime', 1.12), A('mind.mood', -2)], dirty: 2 },
      quiet: { fac: { danube: 2, harbor: 1, civic: 1 }, effects: [M('city.crime', 0.9)] },
    },
  };

  // 성미: w 뽑힐 가중치, cut 주인공을 버리는 확률 배수
  const TEMPER = { loyal: { w: 0.6, cut: 0.3 }, cold: { w: 3, cut: 1 }, greedy: { w: 2, cut: 1.3 }, paranoid: { w: 1.5, cut: 2.2 } };
  // 인간관계 성격 → 성미
  const FROM_TRAIT = { loyal: 'loyal', warm: 'loyal', cold: 'cold', gossip: 'cold', greedy: 'greedy', addict: 'greedy', bitter: 'paranoid', fickle: 'paranoid' };

  const RULE = {
    off: false, // 시험용: 도시 권력을 멈춘다
    contenders: 3, // 길마다 자리 밖 후보 수
    supportTau: 540,
    supportSigma: 0.004,
    crisisHit: { econ_slump: 0.03, econ_crisis: 0.07 }, // 시장 파벌 지지 목표에서 깎이는 몫
    scandalHit: 0.06,
    cloutTau: 300,
    cloutSigma: 1.5,
    oldAge: 72, // 자리 밖 후보가 물러나는 나이
    incumbency: 1.12,
    incumbentHit: { econ_slump: 0.9, econ_crisis: 0.78 },
    appointKeep: 0.25, // 시장 파벌이 바뀌어도 경찰서장이 남을 확률
    scout: 0.5, // 새 후보를 아는 사람 가운데서 뽑을 확률(있으면)
    keepGone: 60, // 떠난 얼굴을 기억하는 날
    histMax: 24,
    // 줄
    pledge: { politics: 30000, police: 20000, court: 40000, business: 30000, gang: 15000 }, // 펜스, 물가 1
    seatedMul: 3, // 앉은 사람에게 대는 줄 값
    cheapMul: 0.7,
    donateMul: 0.5,
    pledgeFavor: 10,
    donateFavor: 6,
    bondFavor: 0.2, // 아는 사람이면 친밀도 × 이만큼 신세를 더 얹고 시작
    rise: 1.5, // 후보에게 댄 줄이 앉으면 신세 배수
    favorTau: 240, // 앉지 못한 사람에게 댄 신세가 잊히는 시간 상수(일)
    favorMax: 100,
    errand: {
      minutes: 180,
      favor: 12,
      dirt: 8,
      caught: { politics: 0.06, police: 0.05, court: 0.08, business: 0.05, gang: 0.12 }, // law.heat를 곱한다
      pay: { politics: [0, 0], police: [0, 0], court: [0, 0], business: [2000, 6000], gang: [4000, 12000] },
    },
    ask: { cost: 25, cheapCost: 15 },
    discard: { base: 0.0012, dirtPer: 20, lowFavor: 10, lowMul: 2, longDays: 365, longMul: 1.5 },
    cleanupDirt: 20,
    cleanup: { rate: 0.012, gap: 45, first: [7, 30] },
    scapegoat: { dirt: 10, chance: 0.6 },
    leverage: { dirt: 25, win: 0.55, hush: 2000 }, // hush = 약점 1당 입막음 돈(펜스, 물가 1)
    purge: { tied: 0.6, field: 0.1, blacklist: 0.35 },
    days: { discarded: 120, purged: 120, connected: 60, shielded: 60, blacklisted: 180, scapegoat: 60 },
    gangHours: [20, 3],
    names: { first: 24, last: 24 },
    mugKinds: { bruise: 2, cut: 2, fracture: 1, concussion: 0.5 },
    beatStress: 600,
  };

  /* ---------- 상태 ---------- */
  for (const seat of SEAT_IDS) for (const line of Object.keys(LINES[seat])) LU.conditions.define({ id: 'pw_' + seat + '_' + line, hidden: true, effects: LINES[seat][line].effects });
  LU.conditions.define({ id: 'patron_mayor', hidden: true, effects: [A('career.hire', 0.12)] });
  LU.conditions.define({ id: 'patron_chief', hidden: true, effects: [M('law.heat', 0.6)] });
  LU.conditions.define({ id: 'patron_judge', hidden: true, effects: [A('law.defense', 0.2)] });
  LU.conditions.define({ id: 'patron_tycoon', hidden: true, effects: [A('career.hire', 0.06), A('career.review', 5)] });
  LU.conditions.define({ id: 'patron_boss', hidden: true, effects: [M('city.mug', 0.25)] });
  LU.conditions.define({ id: 'connected', effects: [A('career.hire', 0.25), A('career.review', 6)] });
  LU.conditions.define({ id: 'shielded', effects: [M('city.mug', 0.05)] });
  LU.conditions.define({ id: 'discarded', effects: [A('mind.mood', -14), A('mind.stressPerHour', 5), A('career.hire', -0.15)] });
  LU.conditions.define({ id: 'cleanup', effects: [A('mind.mood', -16), A('mind.stressPerHour', 10)] });
  LU.conditions.define({ id: 'purged', effects: [A('career.hire', -0.3), M('law.heat', 1.3), A('mind.mood', -8)] });
  LU.conditions.define({ id: 'blacklisted', effects: [A('career.hire', -0.4), A('mind.mood', -6)] });
  LU.conditions.define({ id: 'scapegoat', effects: [A('mind.mood', -10), A('mind.stressPerHour', 6)] });

  const st = () => LU.state.sys('power');
  const today = () => LU.state.core().day;
  const started = () => LU.state.core().lastStamp != null && today() != null;
  const now = () => LU.clock.now();
  const money = (p) => LU.game.money(p);

  /** 도시 권력의 난수: 저장된 자기 씨앗으로 굴린다(다른 시스템의 난수 순서를 건드리지 않는다) */
  function R() {
    const s = st();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x2545f491) >>> 0;
    return LU.rng._next(s);
  }
  const randInt = (a, b) => a + Math.floor(R() * (b - a + 1));
  function gauss() {
    const u = 1 - R();
    const v = R();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
  function ouNoise(sigma, tau, days) {
    return sigma * Math.sqrt((tau / 2) * (1 - Math.exp((-2 * days) / tau)));
  }
  function pick(weights) {
    const keys = Object.keys(weights).filter((k) => weights[k] > 0);
    let sum = 0;
    for (const k of keys) sum += weights[k];
    let r = R() * sum;
    for (const k of keys) {
      r -= weights[k];
      if (r < 0) return k;
    }
    return keys[keys.length - 1] || null;
  }

  function vars(V) {
    return V || (typeof State !== 'undefined' && State.variables ? State.variables : null);
  }

  const sys = LU.registerSystem({
    id: 'power',
    FACTIONS,
    TRACKS,
    SEATS,
    LINES,
    RULE,
    init() {
      return { rng: null, next: 1, figs: [], seats: {}, support: null, election: null, hist: [], ties: [], past: [], log: [] };
    },
  });

  /* ---------- 얼굴 ---------- */
  const figOf = (id) => st().figs.find((f) => f.id === id);
  const holder = (seat) => {
    const id = st().seats[seat];
    const f = id != null ? figOf(id) : null;
    return f && !f.gone && f.seat === seat ? f : null;
  };
  const age = (f) => Math.max(0, Math.floor((today() - f.born) / YEAR));
  const alive = (f) => f && !f.gone;
  const inTrack = (track) => st().figs.filter((f) => alive(f) && f.track === track);
  const contenders = (track) => inTrack(track).filter((f) => !f.seat).sort((a, b) => b.clout - a.clout);

  /** 이름: 아는 사람이면 인간관계 이름, 아니면 성·이름 */
  function nameOf(f) {
    if (!f) return '';
    if (f.pid != null && f.n != null) return LU.t('npc.name.' + f.g + '.' + f.n);
    return LU.t('identity.first.' + f.f) + ' ' + LU.t('identity.last.' + f.l);
  }
  const seatName = (seat) => LU.t('power.seat.' + seat);
  const facName = (fac) => LU.t('power.fac.' + fac);
  const lineName = (seat, line) => LU.t('power.line.' + seat + '.' + line);

  function pickFac(track) {
    const s = st();
    const w = {};
    for (const k of FACS) w[k] = s.support[k];
    // 정치 길에는 파벌마다 후보가 하나는 있어야 선거가 선다
    if (track === 'politics') {
      const missing = FACS.filter((k) => !inTrack('politics').some((f) => f.fac === k));
      if (missing.length) for (const k of FACS) if (missing.indexOf(k) < 0) w[k] = 0;
    }
    if (track === 'gang') w.harbor *= 2.5; // 부두 조직은 항만 돈줄에 붙는다
    return pick(w);
  }

  /** 살아 있는 얼굴들이 안 쓰는 성(물려받는 자식은 부모 성) */
  function freshLast() {
    const used = st().figs.filter(alive).map((f) => f.l);
    for (let i = 0; i < 30; i++) {
      const l = randInt(0, RULE.names.last - 1);
      if (used.indexOf(l) < 0) return l;
    }
    return randInt(0, RULE.names.last - 1);
  }

  /** 얼굴을 만든다. o: { track, age:[a,b], fac, clout, pid, n, g, t, l } */
  function makeFig(track, o) {
    o = o || {};
    const s = st();
    const d = today();
    const T = TRACKS[track];
    const [a0, a1] = o.age || T.age;
    const f = {
      id: s.next++, track, pid: o.pid != null ? o.pid : null, n: o.n != null ? o.n : null,
      g: o.g || (R() < 0.5 ? 'm' : 'f'), f: randInt(0, RULE.names.first - 1), l: o.l != null ? o.l : freshLast(),
      born: o.born != null ? o.born : d - Math.round((a0 + (a1 - a0) * R()) * YEAR),
      fac: o.fac || pickFac(track), t: o.t || pick(Object.fromEntries(Object.keys(TEMPER).map((k) => [k, TEMPER[k].w]))),
      clout: o.clout != null ? o.clout : Math.round(5 + 30 * R()), seat: null, line: null, since: null, gone: null, goneDay: null,
    };
    s.figs.push(f);
    return f;
  }

  /** 새 후보: 아는 사람 가운데서 오를 사람이 있으면 그 사람(인간관계가 채운다) */
  function spawn(track) {
    const T = TRACKS[track];
    const taken = st().figs.filter((f) => alive(f) && f.pid != null).map((f) => f.pid);
    const q = { track, fields: T.fields, traits: T.traits || null, age: T.age, taken, out: [] };
    LU.events.emit('power:scout', q);
    if (q.out.length && R() < RULE.scout) {
      const c = q.out[Math.floor(R() * q.out.length)];
      const f = makeFig(track, { pid: c.pid, n: c.n, g: c.g, born: c.born, t: FROM_TRAIT[c.t] || null, clout: Math.round(8 + 20 * R()) });
      LU.events.emit('news:item', { key: 'news.power.known', vars: { name: nameOf(f), track: LU.t('power.track.' + track) }, w: 3 });
      st().log.push({ key: 'power.report.known', vars: { name: nameOf(f), track: LU.t('power.track.' + track) } });
      return f;
    }
    return makeFig(track);
  }

  function pickLine(seat, fac) {
    const L = LINES[seat];
    const w = {};
    for (const k of Object.keys(L)) w[k] = L[k].fac[fac] || 0.1;
    return pick(w);
  }

  /** 얼굴이 떠난다. why: dead | retired | disgraced | jailed | ousted | left */
  function leave(f, why) {
    if (!f || f.gone) return;
    const s = st();
    f.gone = why;
    f.goneDay = today();
    if (f.seat && s.seats[f.seat] === f.id) s.seats[f.seat] = null;
    const seat = f.seat;
    f.seat = null;
    const h = s.hist.find((x) => x.fig === f.id && x.to == null);
    if (h) {
      h.to = today();
      h.why = why;
    }
    if (f.pid != null && why === 'dead') LU.events.emit('power:fate', { pid: f.pid, what: 'dead' });
    return seat;
  }

  /** 자리에 앉힌다 */
  function seatFig(seat, f, why, ctx) {
    const s = st();
    const d = today();
    const old = holder(seat);
    if (old && old !== f) leave(old, 'ousted');
    f.seat = seat;
    f.since = d;
    f.line = pickLine(seat, f.fac);
    f.clout = Math.max(f.clout, 55);
    s.seats[seat] = f.id;
    s.hist.unshift({ seat, fig: f.id, pid: f.pid, n: f.n, g: f.g, f: f.f, l: f.l, fac: f.fac, line: f.line, from: d, to: null, why: null, how: why });
    if (s.hist.length > RULE.histMax) s.hist.length = RULE.histMax;
    const v = { name: nameOf(f), seat: seatName(seat), fac: facName(f.fac), line: lineName(seat, f.line) };
    if (why !== 'setup') {
      LU.events.emit('power:seated', { seat, why });
      LU.events.emit('news:item', { key: 'news.power.' + why + '.' + seat, vars: v, w: seat === 'mayor' ? 7 : 5 });
      if (ctx) ctx.report('power.report.' + why, v, 'info');
      // 파벌이 바뀌면 새 사람이 제 사람을 앉히며 공직을 턴다(그 길의 공직에 있는 주인공도 잘릴 수 있다)
      if (old && old.fac !== f.fac && TRACKS[f.track].purge) LU.events.emit('power:purge', { fields: TRACKS[f.track].purge, share: RULE.purge.field, why: 'regime' });
    }
    if (f.pid != null) LU.events.emit('power:fate', { pid: f.pid, what: 'seated', title: seatName(seat) });
    // 줄을 대 둔 후보가 앉았다
    const t = tieOf(f.id);
    if (t && t.state === 'tied' && why !== 'setup') {
      t.favor = Math.min(RULE.favorMax, Math.round(t.favor * RULE.rise));
      t.seated = d;
      s.log.push({ key: 'power.report.patronRose', vars: v });
      LU.events.emit('power:patronRose', { seat });
    }
    return f;
  }

  /* ---------- 줄 ---------- */
  const tieOf = (figId) => st().ties.find((t) => t.fig === figId);
  const tieIn = (track) => st().ties.find((t) => {
    const f = figOf(t.fig);
    return f && f.track === track && t.state === 'tied';
  });

  /* ---------- 처음 도시 ---------- */
  function setup() {
    const s = st();
    if (s.support) return false;
    const d = today();
    s.support = {};
    for (const k of FACS) s.support[k] = FACTIONS[k].base;
    for (const seat of SEAT_IDS) {
      const S = SEATS[seat];
      const track = S.track;
      for (let i = 0; i < RULE.contenders; i++) makeFig(track);
      const by = S.by && holder(S.by);
      const f = makeFig(track, { age: S.age, clout: 60 + randInt(0, 20), fac: by ? by.fac : null });
      seatFig(seat, f, 'setup', null);
      f.since = d - randInt(200, 2500); // 이미 몇 년째 앉아 있다
      s.hist[0].from = f.since;
    }
    s.election = d + randInt(120, SEATS.mayor.term);
    syncLines();
    return true;
  }

  /* ---------- 선거·임명·승계 ---------- */
  function econHit(table) {
    for (const k of Object.keys(table)) if (LU.conditions.has(k)) return table[k];
    return null;
  }

  /** 시장 선거. 후보 = 파벌마다 영향력이 가장 큰 사람(현직 포함) */
  function election(ctx, by) {
    const s = st();
    const inc = holder('mayor');
    const pool = [];
    for (const fac of FACS) {
      const c = inTrack('politics').filter((f) => f.fac === fac).sort((a, b) => b.clout - a.clout)[0];
      if (c) pool.push(c);
    }
    if (!pool.length) pool.push(spawn('politics'));
    let best = null;
    let bestScore = -1;
    for (const c of pool) {
      let score = s.support[c.fac] * (0.55 + c.clout / 100) * Math.exp(0.18 * gauss());
      if (c === inc) score *= RULE.incumbency * (econHit(RULE.incumbentHit) || 1);
      if (score > bestScore) {
        best = c;
        bestScore = score;
      }
    }
    for (const c of pool) if (c !== best) c.clout = Math.max(0, c.clout - 10);
    const oldFac = inc ? inc.fac : null;
    if (best === inc) {
      LU.events.emit('news:item', { key: 'news.power.reelected', vars: { name: nameOf(inc), fac: facName(inc.fac) }, w: 6 });
      if (ctx) ctx.report('power.report.reelected', { name: nameOf(inc), fac: facName(inc.fac) });
    } else {
      seatFig('mayor', best, by || 'elected', ctx);
      if (inc) overthrown(inc, best, ctx);
    }
    // 시장 파벌이 바뀌면 경찰서장을 갈아 치운다
    if (oldFac !== best.fac) {
      const chief = holder('chief');
      if (chief && chief.fac !== best.fac && R() >= RULE.appointKeep) appoint(ctx);
    }
  }

  /** 경찰서장 임명: 시장 파벌의 경찰 가운데 영향력이 가장 큰 사람. 없으면 가장 큰 사람이 파벌을 갈아탄다 */
  function appoint(ctx) {
    const mayor = holder('mayor');
    const old = holder('chief');
    const pool = contenders('police');
    let f = mayor ? pool.find((x) => x.fac === mayor.fac) : null;
    if (!f) {
      f = pool[0] || spawn('police');
      if (mayor) f.fac = mayor.fac;
    }
    seatFig('chief', f, 'appointed', ctx);
    if (old) overthrown(old, f, ctx);
  }

  /** 빈 자리를 채운다 */
  function fill(seat, ctx, prev) {
    const s = st();
    const S = SEATS[seat];
    if (holder(seat)) return;
    if (seat === 'mayor') {
      election(ctx, 'byElection');
      s.election = today() + S.term;
      return;
    }
    if (seat === 'chief') return appoint(ctx);
    if (seat === 'tycoon' && prev && R() < S.heir) {
      const heir = makeFig('business', { age: [28, 40], fac: prev.fac, clout: 50, l: prev.pid == null ? prev.l : null });
      seatFig(seat, heir, 'heir', ctx);
      return;
    }
    const f = contenders(S.track)[0] || spawn(S.track);
    seatFig(seat, f, seat === 'boss' ? 'coup' : 'rose', ctx);
  }

  /** 앉은 사람이 정적에게 밀려났다: 그 사람에게 줄을 댄 주인공이 숙청된다 */
  function overthrown(old, by, ctx) {
    const t = tieOf(old.id);
    if (!t || t.state !== 'tied') return;
    const s = st();
    const d = today();
    const v = { name: nameOf(old), seat: seatName(TRACKS[old.track].seat), by: nameOf(by) };
    LU.conditions.apply('purged', { severity: 1, until: now() + RULE.days.purged * DAY, src: 'power' });
    s.log.push({ key: 'power.report.purged.' + old.track, vars: v, level: 'bad' });
    LU.events.emit('power:purged', { track: old.track });
    const fields = TRACKS[old.track].purge;
    if (fields) LU.events.emit('power:purge', { fields, share: RULE.purge.tied, why: 'purge' });
    if (old.track === 'gang') {
      LU.events.emit('city:assaulted', { kinds: RULE.mugKinds, why: 'cleanup' });
      LU.game.add('stress', RULE.beatStress, vars());
    }
    t.state = 'over';
    t.ended = d;
  }

  /* ---------- 노선·패트론 상태 ---------- */
  function syncLines() {
    if (RULE.off) return;
    for (const seat of SEAT_IDS) {
      const h = holder(seat);
      for (const line of Object.keys(LINES[seat])) {
        const id = 'pw_' + seat + '_' + line;
        if (h && h.line === line) {
          if (!LU.conditions.has(id)) LU.conditions.apply(id, { severity: 1, src: 'power' });
        } else if (LU.conditions.has(id)) LU.conditions.remove(id);
      }
      const t = h ? tieOf(h.id) : null;
      const pid = 'patron_' + seat;
      if (t && t.state === 'tied') LU.conditions.apply(pid, { severity: clamp(0.4 + t.favor / 60, 0.4, 1), src: 'power' });
      else if (LU.conditions.has(pid)) LU.conditions.remove(pid);
    }
    const hunted = st().ties.some((t) => t.state === 'hunted');
    if (hunted && !LU.conditions.has('cleanup')) LU.conditions.apply('cleanup', { severity: 1, src: 'power' });
    else if (!hunted && LU.conditions.has('cleanup')) LU.conditions.remove('cleanup');
  }

  /* ---------- 토사구팽 ---------- */
  /** 앉은 패트론이 주인공을 버린다. 약점이 크면 뒤처리 대상 */
  function discard(t, f, why) {
    const s = st();
    const d = today();
    const hunted = t.dirt >= RULE.cleanupDirt;
    t.state = hunted ? 'hunted' : 'cut';
    t.favor = 0;
    t.ended = d;
    if (hunted) t.next = d + randInt(RULE.cleanup.first[0], RULE.cleanup.first[1]);
    LU.conditions.apply('discarded', { severity: 1, until: now() + RULE.days.discarded * DAY, src: 'power' });
    const v = { name: nameOf(f), seat: f.seat ? seatName(f.seat) : LU.t('power.track.' + f.track) };
    s.log.push({ key: 'power.report.discarded.' + (why || 'used') + '.' + f.track, vars: v, level: 'bad' });
    if (hunted) s.log.push({ key: 'power.report.hunted', vars: v, level: 'bad' });
    LU.events.emit('power:discarded', { track: f.track, hunted });
    syncLines();
  }

  /** 뒤처리: 길마다 손을 쓰는 방식이 다르다 */
  function cleanup(t, f) {
    const s = st();
    const v = { name: nameOf(f) };
    const tr = f.track;
    if (tr === 'police' || tr === 'court') {
      LU.events.emit('power:charge', { why: 'frame' });
    } else if (tr === 'gang') {
      LU.events.emit('city:assaulted', { kinds: RULE.mugKinds, why: 'cleanup' });
      LU.game.add('stress', RULE.beatStress, vars());
    } else {
      LU.conditions.apply('blacklisted', { severity: 1, until: now() + RULE.days.blacklisted * DAY, src: 'power' });
      LU.events.emit('power:purge', { fields: null, share: RULE.purge.blacklist, why: 'blacklist' });
    }
    s.log.push({ key: 'power.report.cleanup.' + tr, vars: v, level: 'bad' });
    LU.events.emit('power:cleanup', { track: tr });
    t.next = today() + RULE.cleanup.gap;
  }

  /** 패트론이 비리로 떨어진다: 약점을 쥔 주인공을 희생양으로 내민다 */
  function scapegoat(f) {
    const t = tieOf(f.id);
    if (!t || t.state === 'over' || t.state === 'cut') return false;
    if (t.dirt < RULE.scapegoat.dirt || R() >= RULE.scapegoat.chance) return false;
    LU.events.emit('power:charge', { why: 'bribery' });
    t.state = 'over';
    t.ended = today();
    LU.conditions.apply('scapegoat', { severity: 1, until: now() + RULE.days.scapegoat * DAY, src: 'power' });
    st().log.push({ key: 'power.report.scapegoat', vars: { name: nameOf(f), seat: seatName(f.seat || TRACKS[f.track].seat) }, level: 'bad' });
    LU.events.emit('power:scapegoat', {});
    return true;
  }

  /* ---------- 정산 (npc 단계) ---------- */
  function lifeOf(ctx) {
    const s = st();
    const d = today();
    const days = ctx.days;
    // 파벌 지지
    const mayor = holder('mayor');
    const hit = econHit(RULE.crisisHit) || 0;
    for (const k of FACS) {
      let t = FACTIONS[k].base;
      if (mayor && mayor.fac === k) t -= hit;
      const v = s.support[k];
      s.support[k] = clamp(t + (v - t) * Math.exp(-days / RULE.supportTau) + ouNoise(RULE.supportSigma, RULE.supportTau, days) * gauss(), 0.05, 0.9);
    }
    const sum = FACS.reduce((a, k) => a + s.support[k], 0);
    for (const k of FACS) s.support[k] = Math.round((s.support[k] / sum) * 1000) / 1000;
    // 얼굴들: 영향력, 죽음, 물러남, 비리
    const vacant = [];
    for (const f of s.figs.slice()) {
      if (f.gone) continue;
      const a = age(f);
      let target = 12 + 60 * s.support[f.fac] + (f.seat ? 30 : 0) - Math.max(0, a - 62) * 1.5 + (f.t === 'greedy' ? 4 : f.t === 'paranoid' ? 2 : 0);
      target = clamp(target, 0, 100);
      f.clout = Math.round(clamp(target + (f.clout - target) * Math.exp(-days / RULE.cloutTau) + ouNoise(RULE.cloutSigma, RULE.cloutTau, days) * gauss(), 0, 100) * 10) / 10;
      const deathYear = 0.0005 * Math.exp(0.085 * (a - 20)) * (f.track === 'gang' ? 3 : 1) * (f.pid != null ? 0.5 : 1);
      const seat = f.seat;
      const v = { name: nameOf(f), age: a, seat: seat ? seatName(seat) : '' };
      if (R() < chance(deathYear / 365, days)) {
        leave(f, 'dead');
        LU.events.emit('news:item', { key: seat ? 'news.power.died' : 'news.power.diedOut', vars: v, w: seat ? 5 : 2 });
        if (seat) vacant.push({ seat, prev: f, why: 'dead' });
        continue;
      }
      if (seat && a >= SEATS[seat].retire) {
        leave(f, 'retired');
        LU.events.emit('news:item', { key: 'news.power.retired', vars: v, w: 4 });
        vacant.push({ seat, prev: f, why: 'retired' });
        continue;
      }
      if (!seat && a >= RULE.oldAge) {
        leave(f, 'retired');
        continue;
      }
      if (seat) {
        const L = LINES[seat][f.line] || {};
        let p = SEATS[seat].fall * (L.dirty || 1);
        if (seat === 'boss') {
          const c = contenders('gang')[0];
          if (c && c.clout > f.clout + 15) p *= 2; // 밑에서 치고 올라온다
        }
        if (R() < chance(p / 365, days)) {
          const why = seat === 'boss' ? (R() < 0.5 ? 'dead' : 'jailed') : 'disgraced';
          scapegoat(f);
          leave(f, why);
          if (seat !== 'boss') s.support[f.fac] = Math.max(0.05, s.support[f.fac] - RULE.scandalHit);
          LU.events.emit('news:item', { key: 'news.power.fall.' + seat, vars: v, w: 6 });
          if (ctx) ctx.report('power.report.fall.' + seat, v, 'warn');
          vacant.push({ seat, prev: f, why });
        }
      }
    }
    // 빈 자리 (시장이 먼저 비면 보궐선거)
    vacant.sort((a, b) => SEAT_IDS.indexOf(a.seat) - SEAT_IDS.indexOf(b.seat));
    for (const x of vacant) fill(x.seat, ctx, x.prev);
    for (const seat of SEAT_IDS) if (!holder(seat)) fill(seat, ctx, null);
    // 정기 선거 (오래 건너뛰었으면 지나간 선거를 차례로)
    while (s.election != null && d >= s.election) {
      election(ctx, 'elected');
      s.election += SEATS.mayor.term;
    }
    // 빈 줄 채우기
    for (const track of Object.keys(TRACKS)) {
      let n = contenders(track).length;
      while (n < RULE.contenders) {
        spawn(track);
        n++;
      }
    }
    // 떠난 지 오래된 얼굴은 잊는다(줄이 남아 있거나 역대 자리에 있으면 그대로)
    s.figs = s.figs.filter((f) => !f.gone || d - f.goneDay < RULE.keepGone || s.ties.some((t) => t.fig === f.id && t.state !== 'over'));
  }

  function tiesOf(ctx) {
    const s = st();
    const d = today();
    const days = ctx.days;
    for (const t of s.ties) {
      if (t.state === 'over') continue;
      const f = figOf(t.fig);
      if (!f || f.gone) {
        const v = { name: nameOf(f) };
        if (t.state === 'hunted') s.log.push({ key: 'power.report.huntOver', vars: v });
        else if (t.state === 'tied') {
          s.log.push({ key: 'power.report.patronGone', vars: v, level: 'warn' });
          LU.events.emit('power:patronFell', {});
        }
        t.state = 'over';
        t.ended = d;
        continue;
      }
      if (t.state === 'tied') {
        if (!f.seat) {
          t.favor = Math.round(t.favor * Math.exp(-days / RULE.favorTau) * 10) / 10;
          continue;
        }
        const D = RULE.discard;
        const long = d - (t.seated || t.since) > D.longDays ? D.longMul : 1;
        const p = D.base * TEMPER[f.t].cut * (1 + t.dirt / D.dirtPer) * (t.favor < D.lowFavor ? D.lowMul : 1) * long;
        if (R() < chance(p, days)) discard(t, f, 'used');
      } else if (t.state === 'hunted') {
        if (d >= (t.next || 0) && R() < chance(RULE.cleanup.rate * clamp(t.dirt / 30, 0.3, 2), days)) cleanup(t, f);
      }
    }
    // 끝난 줄은 1년이 지나면 지운다
    s.ties = s.ties.filter((t) => t.state !== 'over' || d - (t.ended || d) < 365);
  }

  LU.settle.on('npc', (ctx) => {
    if (RULE.off) return;
    const s = st();
    if (!s.support) {
      setup();
      return;
    }
    lifeOf(ctx);
    tiesOf(ctx);
    syncLines();
    for (const x of s.log) ctx.report(x.key, x.vars || null, x.level || 'info');
    s.log = [];
  });

  LU.events.on('passage:end', () => {
    try {
      if (RULE.off || !started()) return;
      if (setup()) return;
      syncLines();
    } catch (e) {
      console.error('[LU] 도시 권력 갱신 실패', e);
    }
  });

  /* ---------- 주인공의 손 (동작이 부른다) ---------- */
  const cashPrice = (base) => Math.round(LU.pay.price(base) / 1000) * 1000;
  function pledgePrice(f) {
    const L = f.seat ? LINES[f.seat][f.line] || {} : {};
    return cashPrice(RULE.pledge[f.track] * (f.seat ? RULE.seatedMul : 1) * (L.cheap ? RULE.cheapMul : 1));
  }
  const donatePrice = (f) => cashPrice(pledgePrice(f) * RULE.donateMul);
  function askCost(f) {
    const L = f.seat ? LINES[f.seat][f.line] || {} : {};
    return L.cheap ? RULE.ask.cheapCost : RULE.ask.cost;
  }

  /** 줄을 댄다. 같은 길에 다른 줄이 있으면 그 사람은 배신으로 본다 → { tie, betrayed } | null */
  function pledge(id, V) {
    const s = st();
    const f = figOf(id);
    if (!alive(f)) return null;
    const old = tieOf(id);
    if (old && old.state !== 'over') return null;
    const price = pledgePrice(f);
    if (!LU.pay.charge(price, vars(V), 'power')) return null;
    let betrayed = null;
    const other = tieIn(f.track);
    if (other) {
      const of = figOf(other.fig);
      betrayed = of;
      if (of && of.seat) discard(other, of, 'traitor');
      else {
        other.state = other.dirt >= RULE.cleanupDirt ? 'hunted' : 'cut';
        other.favor = 0;
        other.ended = today();
        if (other.state === 'hunted') other.next = today() + randInt(RULE.cleanup.first[0], RULE.cleanup.first[1]);
      }
    }
    let favor = RULE.pledgeFavor;
    if (f.pid != null) {
      const q = { pid: f.pid, bond: null };
      LU.events.emit('power:bond', q);
      if (q.bond > 0) favor += Math.round(q.bond * RULE.bondFavor);
    }
    if (old) s.ties.splice(s.ties.indexOf(old), 1);
    const t = { fig: id, favor, dirt: 0, since: today(), seated: f.seat ? today() : null, state: 'tied', next: null, ended: null, paid: price };
    s.ties.push(t);
    LU.events.emit('power:tied', { track: f.track });
    syncLines();
    return { tie: t, price, betrayed };
  }

  function donate(id, V) {
    const f = figOf(id);
    const t = tieOf(id);
    if (!alive(f) || !t || t.state !== 'tied') return null;
    const price = donatePrice(f);
    if (!LU.pay.charge(price, vars(V), 'power')) return null;
    t.favor = Math.min(RULE.favorMax, t.favor + RULE.donateFavor);
    t.paid = (t.paid || 0) + price;
    syncLines();
    return { price, favor: t.favor };
  }

  /** 뒷일: 신세와 약점이 쌓인다. 걸리면 경찰(밀고는 맞는다) → { caught, pay } */
  function errand(id, V) {
    const f = figOf(id);
    const t = tieOf(id);
    if (!alive(f) || !t || t.state !== 'tied') return null;
    const E = RULE.errand;
    t.favor = Math.min(RULE.favorMax, t.favor + E.favor);
    t.dirt += E.dirt;
    const caught = R() < E.caught[f.track] * LU.mod.value('law.heat', 1);
    let pay = 0;
    if (caught) {
      if (f.track === 'police') {
        LU.events.emit('city:assaulted', { kinds: RULE.mugKinds, why: 'police' });
        LU.game.add('stress', RULE.beatStress, vars(V));
      } else LU.events.emit('power:charge', { why: 'errand' });
    } else {
      const [a, b] = E.pay[f.track];
      if (b > 0) {
        pay = Math.round(LU.pay.price(a + (b - a) * R()) / 100) * 100;
        LU.pay.income(pay, vars(V), 'errand');
      }
    }
    syncLines();
    return { caught, pay };
  }

  /** 앉은 사람이 들어줄 수 있는 부탁: 법이 덮을 게 있는지 묻는다(dry) */
  function askWhat(f) {
    if (!f || !f.seat) return null;
    if (f.seat === 'chief') return 'fine';
    if (f.seat === 'judge') return 'case';
    if (f.seat === 'boss') return 'shield';
    return 'post';
  }
  function canAsk(f) {
    const what = askWhat(f);
    if (what === 'fine' || what === 'case') {
      const q = { what, dry: true, can: false };
      LU.events.emit('power:fix', q);
      return q.can;
    }
    if (what === 'shield') return !LU.conditions.has('shielded');
    if (what === 'post') return !LU.conditions.has('connected');
    return false;
  }

  function ask(id) {
    const f = figOf(id);
    const t = tieOf(id);
    if (!alive(f) || !t || t.state !== 'tied' || !f.seat) return null;
    const cost = askCost(f);
    if (t.favor < cost || !canAsk(f)) return null;
    const what = askWhat(f);
    if (what === 'fine' || what === 'case') {
      const q = { what, dry: false, done: false };
      LU.events.emit('power:fix', q);
      if (!q.done) return null;
    } else if (what === 'shield') LU.conditions.apply('shielded', { severity: 1, until: now() + RULE.days.shielded * DAY, src: 'power' });
    else LU.conditions.apply('connected', { severity: 1, until: now() + RULE.days.connected * DAY, src: 'power' });
    t.favor -= cost;
    t.asks = (t.asks || 0) + 1;
    LU.events.emit('power:favor', { what });
    syncLines();
    return { what, cost };
  }

  /** 주인공이 먼저 줄을 끊는다 */
  function cut(id) {
    const f = figOf(id);
    const t = tieOf(id);
    if (!f || !t || t.state !== 'tied') return null;
    t.state = t.dirt >= RULE.cleanupDirt && alive(f) ? 'hunted' : 'cut';
    t.favor = 0;
    t.ended = today();
    if (t.state === 'hunted') t.next = today() + randInt(RULE.cleanup.first[0], RULE.cleanup.first[1]);
    syncLines();
    return { hunted: t.state === 'hunted' };
  }

  /** 뒤처리 대상이 약점을 쥐고 흥정한다 → { win, pay } */
  function leverage(id, V) {
    const f = figOf(id);
    const t = tieOf(id);
    if (!alive(f) || !t || t.state !== 'hunted' || t.dirt < RULE.leverage.dirt) return null;
    let pay = 0;
    const win = R() < RULE.leverage.win;
    if (win) {
      pay = Math.round(LU.pay.price(t.dirt * RULE.leverage.hush) / 1000) * 1000;
      LU.pay.income(pay, vars(V), 'hush');
      t.state = 'cut';
      t.dirt = 0;
      t.ended = today();
    } else {
      t.dirt = Math.max(0, t.dirt - 10);
      cleanup(t, f);
    }
    syncLines();
    return { win, pay };
  }

  /* ---------- 다른 시스템에서 오는 일 ---------- */
  // 아는 사람이 죽거나 떠났다(인간관계): 그 사람이 쥔 자리도 빈다
  LU.events.on('social:gone', (e) => {
    try {
      if (!e || e.pid == null) return;
      for (const f of st().figs) if (alive(f) && f.pid === e.pid) leave(f, e.why === 'dead' ? 'dead' : 'left');
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });

  // 이름을 바꿨다(신분): 옛 이름으로 댄 줄은 끝난다. 뒤처리하던 손도 새 이름은 모른다
  LU.events.on('identity:changed', () => {
    try {
      const s = st();
      for (const t of s.ties) if (t.state !== 'over') s.past.push(Object.assign({}, t));
      s.ties = [];
      for (const c of ['connected', 'shielded', 'blacklisted']) if (LU.conditions.has(c)) LU.conditions.remove(c);
      syncLines();
    } catch (err) {
      console.error('[LU] 신분 바꾸기(권력) 실패', err);
    }
  });
  // 옛 이름이 드러났다: 뒤처리하던 손이 다시 찾아온다
  LU.events.on('identity:exposed', () => {
    try {
      const s = st();
      for (const t of s.past) if (t.state === 'hunted' && alive(figOf(t.fig)) && !tieOf(t.fig)) s.ties.push(Object.assign({}, t, { next: today() + 7 }));
      s.past = [];
      syncLines();
    } catch (err) {
      console.error('[LU] 신분 들킴(권력) 실패', err);
    }
  });

  /* ---------- 화면 ---------- */
  function regime() {
    const w = {};
    for (const seat of SEAT_IDS) {
      const h = holder(seat);
      if (h) w[h.fac] = (w[h.fac] || 0) + SEATS[seat].w;
    }
    let best = null;
    for (const k of Object.keys(w)) if (!best || w[k] > w[best]) best = k;
    return best;
  }

  LU.panel.row({
    id: 'power',
    icon: 'case',
    order: 47,
    get() {
      if (RULE.off || !started() || !st().support) return null;
      const s = st();
      const h = s.ties.find((t) => t.state === 'hunted');
      if (h) return { label: LU.t('power.label'), desc: LU.t('power.row.hunted', { name: nameOf(figOf(h.fig)) }), level: 6, fill: 1 };
      for (const seat of SEAT_IDS) {
        const f = holder(seat);
        const t = f && tieOf(f.id);
        if (t && t.state === 'tied') return { label: LU.t('power.label'), desc: LU.t('power.row.patron', { name: nameOf(f), seat: seatName(seat) }), level: 1, fill: clamp(t.favor / 60, 0, 1) };
      }
      return null;
    },
  });

  function tieText(t) {
    const parts = [LU.t('power.tie.' + t.state)];
    if (t.state === 'tied') parts.push(LU.t('power.favor', { n: Math.round(t.favor) }));
    if (t.dirt) parts.push(LU.t('power.dirt', { n: t.dirt }));
    return parts.join(' · ');
  }

  LU.panel.add({
    id: 'power',
    icon: 'case',
    order: 61,
    html(V, esc) {
      if (RULE.off || !started()) return '';
      const s = st();
      if (!s.support) return '';
      let h = '<h4>' + esc(LU.t('power.title')) + '</h4>';
      const rg = regime();
      h += '<p>' + esc(LU.t('power.regime', { fac: rg ? facName(rg) : '-' })) + '<br><span class="lu-muted">' + esc(LU.t('power.supportLine', { list: FACS.map((k) => facName(k) + ' ' + Math.round(s.support[k] * 100) + '%').join(', ') })) + '</span></p>';
      h += '<ul class="lu-conds">';
      for (const seat of SEAT_IDS) {
        const f = holder(seat);
        if (!f) continue;
        const t = tieOf(f.id);
        const years = Math.max(0, Math.floor((today() - f.since) / YEAR));
        h += '<li><span class="lu-cond' + (t && t.state === 'hunted' ? ' red' : '') + '">' + esc(seatName(seat)) + ' ' + esc(nameOf(f)) + '</span> <span class="lu-muted">' +
          esc(LU.t('power.seatLine', { age: age(f), fac: facName(f.fac), line: lineName(seat, f.line), years })) + '</span>' +
          (t && t.state !== 'over' ? '<br><span class="lu-muted">' + esc(tieText(t)) + '</span>' : '') + '</li>';
      }
      h += '</ul>';
      h += '<p class="lu-muted">' + esc(LU.t('power.nextElection', { date: LU.clock.dateText(s.election) })) + '</p>';
      const mine = s.ties.filter((t) => t.state !== 'over' && !(figOf(t.fig) || {}).seat);
      if (mine.length) {
        h += '<ul class="lu-conds">';
        for (const t of mine) {
          const f = figOf(t.fig);
          h += '<li><span class="lu-cond">' + esc(nameOf(f)) + '</span> <span class="lu-muted">' + esc(LU.t('power.track.' + f.track) + ' · ' + tieText(t)) + '</span></li>';
        }
        h += '</ul>';
      }
      const past = s.hist.filter((x) => x.to != null).slice(0, 5);
      if (past.length) {
        h += '<p class="lu-muted">' + esc(LU.t('power.histTitle')) + '</p><ul class="lu-conds">';
        for (const x of past) {
          h += '<li><span class="lu-muted">' + esc(LU.t('power.histLine', {
            seat: seatName(x.seat), name: nameOf(x), from: LU.clock.date(x.from).year, to: LU.clock.date(x.to).year, why: LU.t('power.gone.' + x.why),
          })) + '</span></li>';
        }
        h += '</ul>';
      }
      return h;
    },
  });

  LU.power = {
    FACTIONS, FACS, TRACKS, SEATS, SEAT_IDS, LINES, TEMPER, RULE,
    figOf, holder, age, nameOf, seatName, facName, lineName, contenders, inTrack, tieOf, tieIn, regime,
    setup, makeFig, spawn, seatFig, leave, election, appoint, fill, syncLines, discard, cleanup, scapegoat,
    pledgePrice, donatePrice, askCost, askWhat, canAsk, pledge, donate, errand, ask, cut, leverage, R,
    _sys: sys,
  };
})(globalThis.LU);
