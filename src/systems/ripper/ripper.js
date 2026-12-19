/* 내가 차린 시술소 (사이버펑크 두 번째 묶음 22).
 *
 * 졸업·자퇴 뒤, 손이 되면(역할 의료기술자 1등급·기술자 2등급·보건 학과 자격 0.34(공부한 것이든 기술 칩이든) 가운데 하나)
 *   메르 거리(평소 갈래 확인 Docks) 부두 뒷골목 빈 방을 수술실로 꾸린다: 장비 £6,000 현금, 28일마다 방세 £1,200(LU.pay).
 *   방세를 두 번 못 내면 건물주가 자물쇠를 바꾼다(장비도 잃음). 허가 없는 영업이다.
 * 환자(정산 npc): 날마다 0.6 + 평판/50명꼴로 찾아와 넷까지 기다리고 2일 지나면 간다. 다섯 종류
 *   꿰매기(어려움 15)·사원 칩 빼기(30)·개조 고치기(35, 부품)·암시장 개조 넣기(45, 부품)·총상 처치(50, 조직원).
 * 수술(LU Ripper 20~4시): 될 확률 = 로지스틱((솜씨 + 10 − 어려움) / 12),
 *   솜씨 = 12 × 의료기술자 등급 + 6 × 기술자 등급(role:rank 질의) + 30 × 보건 자격 + (장비 − 50) / 5 − 불량 부품 20 − 피로.
 *   되면 현금·평판 +2·역할 경험(ripper:op), 개조를 만지면 아르겐트 메디컬의 눈 +1.5(corp:crossed),
 *   총상은 30%로 소문이 나 경찰 주목(social:tipoff 10).
 *   안 되면 돈 없이 평판 −6, 20%(총상 40%)로 환자가 죽는다: 원본 트라우마 +120, 평판 −15, ripperGuilt 60일,
 *   경찰 주목 25, 35%는 업무상 과실치사 기소(ripper:charge ripper_death), 조직원이 죽으면 조직이 찾아와 때린다(city:assaulted).
 * 장비는 수술마다 닳고(3), 야시장에서 새 장비(£1,500 현금)로 바꾼다. 부품은 야시장에서(£350, 15% 불량, 열 개까지).
 * 단속(정산 npc): 날마다 0.5% × law.heat × (1 + 평판/100)로 경찰이 덮쳐 장비·부품을 압수하고 문을 닫게 한다,
 *   ripper:charge ripper_unlicensed(법 기소), ripperFailed 120일.
 * 문 닫기: 장비를 30%에 넘김. 이름을 바꾸거나 연구소에 끌려가면 시술소를 버림.
 * 자기 씨앗 s.rng(시험은 LU.ripper.rand), 기분 기억 ripper:*, 동작·칸은 ripper/actions.js. */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const has = (id) => LU.conditions.has(id);
  const A = (stat, add) => ({ stat, add });

  const KINDS = {
    stitch: { diff: 15, pay: [15000, 40000], minutes: 45, part: false, die: 0.1 },
    chip: { diff: 30, pay: [60000, 100000], minutes: 90, part: false, die: 0.15 },
    repair: { diff: 35, pay: [50000, 150000], minutes: 120, part: true, die: 0.15 },
    install: { diff: 45, pay: [120000, 300000], minutes: 180, part: true, die: 0.2 },
    wound: { diff: 50, pay: [150000, 350000], minutes: 120, part: false, die: 0.4, gang: true },
  };
  const WEIGHT = { stitch: 4, chip: 2, repair: 2, install: 2, wound: 1 };
  const RULE = {
    street: 'Mer Street',
    check: 'Docks',
    place: 'LU Ripper',
    hours: [20, 4],
    setup: 600000,
    rent: { price: 120000, every: 28, miss: 2 },
    need: { medic: 1, tech: 2, cred: 0.34 },
    skill: { medic: 12, tech: 6, cred: 30, tools: 5, bad: 20, tired: 1000 },
    patients: { base: 0.6, rep: 50, max: 4, wait: 2 },
    odds: { bias: 10, scale: 12 },
    rep: { start: 20, ok: 2, fail: 6, death: 15 },
    tools: { start: 80, wear: 3, price: 150000 },
    part: { price: 35000, bad: 0.15, max: 10 },
    tired: 150,
    argent: 1.5,
    woundTip: { odds: 0.3, heat: 10 },
    death: { trauma: 120, heat: 25, charge: 0.35, guilt: 60 },
    raid: { daily: 0.005, fail: 120 },
    sell: 0.3,
  };

  LU.conditions.define({ id: 'ripperGuilt', effects: [A('mind.mood', -6)] });
  LU.conditions.define({ id: 'ripperFailed', hidden: true, effects: [] });

  const st = () => LU.state.sys('ripper');
  const today = () => LU.state.core().day;
  const now = () => LU.clock.now();
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const inHours = (h, w) => (w[0] < w[1] ? h >= w[0] && h < w[1] : h >= w[0] || h < w[1]);
  const daily = (p, days) => 1 - Math.pow(1 - clamp(p, 0, 1), Math.max(1, days));

  function rand() {
    if (LU.ripper && LU.ripper.rand) return LU.ripper.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x41ff3e2d) >>> 0;
    return LU.rng._next(s);
  }
  function fresh() {
    return { rng: null, open: null, queue: [], seq: 0, ops: 0, deaths: 0, log: [] };
  }

  /* ---------- 솜씨 ---------- */
  function rank(id) {
    const q = { id, rank: 0 };
    LU.events.emit('role:rank', q);
    return q.rank || 0;
  }
  const cred = () => Math.max((LU.conditions.get('credential', 'health') || {}).severity || 0, (LU.conditions.get('chipCred', 'health') || {}).severity || 0);
  function qualified() {
    return rank('medic') >= RULE.need.medic || rank('tech') >= RULE.need.tech || cred() >= RULE.need.cred - 1e-9;
  }
  function skill(V, badPart) {
    const s = st();
    const K = RULE.skill;
    const tired = Math.max(0, Number((vars(V) || {}).tiredness) || 0);
    const tools = s && s.open ? s.open.tools : 50;
    return K.medic * rank('medic') + K.tech * rank('tech') + K.cred * cred() + (tools - 50) / K.tools - (badPart ? K.bad : 0) - Math.max(0, tired - K.tired) / 100;
  }
  function odds(kind, V, badPart) {
    const k = KINDS[kind];
    return clamp(1 / (1 + Math.exp(-(skill(V, badPart) + RULE.odds.bias - k.diff) / RULE.odds.scale)), 0.03, 0.97);
  }

  /* ---------- 열기·닫기 ---------- */
  function blocked(kind, V, hour) {
    const s = st();
    if (!s || has('inLab')) return 'ripper.why.lab';
    if (kind === 'setup') {
      if (s.open) return 'ripper.why.already';
      if (!has('graduate') && !has('dropout')) return 'ripper.why.student';
      if (has('ripperFailed')) return 'ripper.why.failed';
      if (!qualified()) return 'ripper.why.skill';
      const cash = Math.max(0, Number((vars(V) || {}).money) || 0);
      return cash < RULE.setup ? 'undying.cashOnly' : null;
    }
    if (!s.open) return 'ripper.why.notOpen';
    if (hour != null && !inHours(hour, RULE.hours)) return 'ripper.why.closed';
    return null;
  }
  function setup(V) {
    const s = st();
    V = vars(V);
    if (blocked('setup', V)) return 0;
    LU.game.add('money', -RULE.setup, V);
    s.open = { since: today(), rentAt: today() + RULE.rent.every, missed: 0, tools: RULE.tools.start, parts: 0, bad: 0, rep: RULE.rep.start };
    s.queue = [];
    LU.events.emit('ripper:opened', {});
    return RULE.setup;
  }
  function shut(why, V) {
    const s = st();
    const O = s.open;
    if (!O) return 0;
    s.open = null;
    s.queue = [];
    let got = 0;
    if (why === 'sell') {
      got = Math.round((RULE.setup * RULE.sell * O.tools) / 100 / 100) * 100;
      if (got > 0) LU.game.add('money', got, vars(V));
    }
    if (why === 'raid' || why === 'evicted') LU.conditions.apply('ripperFailed', { severity: 1, until: now() + RULE.raid.fail * DAY, src: 'ripper' });
    LU.events.emit('ripper:closed', { why });
    return got;
  }

  /* ---------- 장비·부품 ---------- */
  function buyBlocked(item, V) {
    const s = st();
    if (!s || !s.open) return 'ripper.why.notOpen';
    if (item === 'part' && s.open.parts >= RULE.part.max) return 'ripper.why.full';
    if (item === 'tools' && s.open.tools >= 100) return 'ripper.why.full';
    const price = item === 'part' ? RULE.part.price : RULE.tools.price;
    const cash = Math.max(0, Number((vars(V) || {}).money) || 0);
    return cash < price ? 'undying.cashOnly' : null;
  }
  function buy(item, V) {
    const s = st();
    V = vars(V);
    if (buyBlocked(item, V)) return 0;
    const price = item === 'part' ? RULE.part.price : RULE.tools.price;
    LU.game.add('money', -price, V);
    if (item === 'part') {
      s.open.parts += 1;
      if (rand() < RULE.part.bad) s.open.bad += 1;
    } else s.open.tools = 100;
    return price;
  }

  /* ---------- 수술 ---------- */
  function opBlocked(p, V, hour) {
    const why = blocked('op', V, hour);
    if (why) return why;
    if (!p) return 'ripper.why.gone';
    if (KINDS[p.k].part && st().open.parts <= 0) return 'ripper.why.noPart';
    return null;
  }
  /** 환자 하나를 수술한다 → { ok, died, pay, kind, gang, tip, charged } | null */
  function operate(id, V, hour) {
    const s = st();
    V = vars(V);
    const p = s.queue.find((x) => x.id === id);
    if (opBlocked(p, V, hour)) return null;
    const O = s.open;
    const k = KINDS[p.k];
    let badPart = false;
    if (k.part) {
      // 불량 부품은 쓸 때 드러난다
      badPart = O.bad > 0 && rand() < O.bad / O.parts;
      O.parts -= 1;
      if (badPart) O.bad -= 1;
    }
    const chance = odds(p.k, V, badPart);
    s.queue = s.queue.filter((x) => x !== p);
    O.tools = Math.max(0, O.tools - RULE.tools.wear);
    s.ops += 1;
    LU.game.add('tiredness', RULE.tired, V);
    const r = { ok: rand() < chance, died: false, pay: 0, kind: p.k, gang: !!k.gang, tip: false, charged: false, badPart };
    if (r.ok) {
      r.pay = p.pay;
      LU.game.add('money', p.pay, V);
      O.rep = clamp(O.rep + RULE.rep.ok, 0, 100);
      if (p.k === 'install' || p.k === 'repair') LU.events.emit('corp:crossed', { corp: 'argent', heat: RULE.argent });
      if (k.gang && rand() < RULE.woundTip.odds) {
        r.tip = true;
        LU.events.emit('social:tipoff', { heat: RULE.woundTip.heat });
      }
    } else {
      O.rep = clamp(O.rep - RULE.rep.fail, 0, 100);
      if (rand() < k.die) {
        r.died = true;
        s.deaths += 1;
        O.rep = clamp(O.rep - RULE.rep.death, 0, 100);
        LU.game.add('trauma', RULE.death.trauma, V);
        LU.conditions.apply('ripperGuilt', { severity: 1, until: now() + RULE.death.guilt * DAY, src: 'ripper' });
        LU.events.emit('social:tipoff', { heat: RULE.death.heat });
        if (rand() < RULE.death.charge) {
          r.charged = true;
          LU.events.emit('ripper:charge', { why: 'ripper_death' });
        }
        if (k.gang) LU.events.emit('city:assaulted', { kinds: { bruise: 2, fracture: 1 }, why: 'ripper' });
        LU.events.emit('ripper:death', { kind: p.k, gang: !!k.gang });
      }
    }
    LU.events.emit('ripper:op', { kind: p.k, ok: r.ok });
    return r;
  }

  /* ---------- 듣기 ---------- */
  function abandon() {
    const s = st();
    if (!s || !s.open) return;
    s.open = null;
    s.queue = [];
  }
  // 고철장 재조립(고철장 시스템): 내가 맞춘 부품을 수술실 선반에. dry면 시술소가 있는지만
  LU.events.on('ripper:stock', (e) => {
    try {
      const s = st();
      if (!s || !s.open || !e) return;
      e.done = true;
      if (e.dry) return;
      const room = Math.max(0, RULE.part.max - s.open.parts);
      const n = Math.min(room, e.n || 0);
      const bad = Math.min(n, e.bad || 0);
      s.open.parts += n;
      s.open.bad += bad;
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  LU.events.on('identity:changed', () => abandon());
  LU.events.on('lab:taken', () => abandon());

  LU.registerSystem({ id: 'ripper', init: fresh });

  /* ---------- 정산 ---------- */
  function pick() {
    let sum = 0;
    for (const k of Object.keys(WEIGHT)) sum += WEIGHT[k];
    let x = rand() * sum;
    for (const k of Object.keys(WEIGHT)) if ((x -= WEIGHT[k]) < 0) return k;
    return 'stitch';
  }
  LU.settle.on('npc', (ctx) => {
    const s = st();
    if (!s) return;
    for (const l of s.log.splice(0)) ctx.report(l.key, l.vars, l.level || 'info');
    const O = s.open;
    if (!O || has('inLab')) return;
    const d = today();
    // 단속
    if (rand() < daily(RULE.raid.daily * LU.mod.value('law.heat', 1) * (1 + O.rep / 100), ctx.days)) {
      shut('raid');
      LU.events.emit('ripper:charge', { why: 'ripper_unlicensed' });
      LU.events.emit('ripper:raided', {});
      ctx.report('ripper.report.raid', null, 'bad');
      return;
    }
    // 방세
    if (d >= O.rentAt) {
      const n = Math.floor((d - O.rentAt) / RULE.rent.every) + 1;
      O.rentAt += n * RULE.rent.every;
      for (let i = 0; i < n; i++) {
        const price = LU.pay.price(RULE.rent.price);
        if (LU.pay.charge(price, vars(), 'ripper')) {
          O.missed = 0;
          ctx.report('ripper.report.rent', { amount: LU.game.money(price) }, 'info');
        } else if (++O.missed >= RULE.rent.miss) {
          shut('evicted');
          ctx.report('ripper.report.evicted', null, 'bad');
          return;
        } else ctx.report('ripper.report.rentLate', { amount: LU.game.money(price) }, 'warn');
      }
    }
    // 떠난 환자, 새 환자
    s.queue = s.queue.filter((p) => p.until >= d);
    const P = RULE.patients;
    const want = Math.min(P.max - s.queue.length, Math.floor(ctx.days * (P.base + O.rep / P.rep) + rand()));
    for (let i = 0; i < want; i++) {
      const k = pick();
      const K = KINDS[k];
      const pay = Math.round(LU.pay.price(K.pay[0] + rand() * (K.pay[1] - K.pay[0])) / 100) * 100;
      s.queue.push({ id: ++s.seq, k, pay, until: d + P.wait });
    }
  });

  LU.ripper = { RULE, KINDS, qualified, skill, odds, blocked, setup, shut, buyBlocked, buy, opBlocked, operate, inHours, rand: null };
})(globalThis.LU);
