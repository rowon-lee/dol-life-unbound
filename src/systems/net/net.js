/* 넷 침입·방벽 (사이버펑크 묶음 8).
 *
 * 신경 포트(개조 상태 cw_port)가 켜져 있어야 접속한다. 집(LU.actions.isHome)이나 해결사 뒷방 단말(LU Fixer, 추적 절반·자료 값 15% 떼임).
 * 표적 TARGETS 여섯: 시청 민원 서버(벌금 기록 지우기)·베일 시큐리티 수배 서버(경찰 주목 줄이기)·아르겐트 메디컬 청구 서버
 *   (가장 큰 병원 청구서 절반)·오르카 해운 화물 목록·핼시온 금융 고객 장부·볼타 전력 제어망(자료). 표적마다 보안 sec 1~5,
 *   방벽 줄 layers(wall 벽·trace 추적·black 검은 방벽), 하루에 한 번.
 * 방벽 한 겹마다 뚫을 확률 = 로지스틱((솜씨 − 방벽 세기) / RULE.k), 방벽 세기 = 15 + 10 × sec.
 *   솜씨 = 40 × 포트 심각도(싸구려 0.6) + 100 × street.hack(해커 특기) + 50 × mind.focus + 숙련 m(뚫은 겹마다 2 / (1 + m / 25), 끝없음).
 * 한 겹이라도 못 뚫으면 거기서 끝: 벽은 추적 +10, 추적 방벽은 +40, 검은 방벽은 +20에 뇌를 태움
 *   (body:hurt { concussion, src: blackice } → 응급 구조 치명 6%, 스트레스, 상태 neuralBurn 14일: 집중·기분·근무 점수).
 * 다 뚫으면 지우기(net:wiped { what } → 법·경찰·의료가 받음) 또는 자료(s.data, 값은 20일 시간 상수로 떨어짐,
 *   해결사에게 넘기면 현금). 큰 표적은 신문(news:item).
 * 추적 trace 0~100(20일 시간 상수): 한 번에 100을 넘으면 그 자리에서 들킴, 남은 추적은 날마다 trace/100 × 4%로 들킴.
 *   들키면 법 기소(net:charge net_intrusion), 경찰 주목(social:tipoff), 기업 표적이면 40%로 뒤처리(city:assaulted cleanup), 추적 0.
 * 넷 장비(사이버펑크 두 번째 묶음 19): 덱 DECKS(싸구려·보통은 LU Night Market 현금, 군용은 LU Fixer에서 거리 평판 40부터)가 솜씨를 더하고
 *   프로그램 자리 slots를 준다. 프로그램 PROGS: 벽 뚫개(벽 한 겹 +18)·추적 가리개(추적 방벽 +18, 막히면 추적 절반)·방벽 방패(검은 방벽 +12, 막혀도 60%로 뇌를 안 태움)·
 *   자료 복사기(자료 값 ×1.4)·신경 교란(싸움 body:power 질의(fight)에 +15). 기업이 방벽을 고쳐 RULE.patch(60)일이 지나면 프로그램이 막혀 지워진다.
 * 넷 감시국 watch 0~100(90일 시간 상수): 접속마다 3 + 1.5 × 보안(해결사 단말은 절반), 들키면 +20.
 *   40 위 netWatched(단속 ×1.1), 70 위 날마다 (watch − 60) / 100 × 5%로 집을 덮침: 덱·프로그램·자료 압수, 법 기소 net_watch, watch −40, net:raided.
 * 자기 씨앗 s.rng(시험은 LU.net.rand), 정산 npc, 기분 기억 net:*. */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const r1 = (x) => Math.round(x * 10) / 10;
  const has = (id) => LU.conditions.has(id);
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  // corp 도시 기업(이름 corp.<id>), wipe 지우는 것, data 자료 값(펜스), news 다 뚫으면 신문
  const TARGETS = {
    city: { sec: 1, layers: ['wall', 'trace'], wipe: 'fine', minutes: 60 },
    police: { sec: 3, corp: 'veil', layers: ['wall', 'trace', 'trace'], wipe: 'police', minutes: 90 },
    hospital: { sec: 2, corp: 'argent', layers: ['wall', 'trace', 'wall'], wipe: 'bill', minutes: 90 },
    orca: { sec: 3, corp: 'orca', layers: ['wall', 'trace', 'black'], data: 120000, minutes: 90 },
    halcyon: { sec: 4, corp: 'halcyon', layers: ['trace', 'wall', 'black', 'black'], data: 250000, news: 'halcyon', minutes: 120 },
    volta: { sec: 5, corp: 'volta', layers: ['wall', 'trace', 'black', 'trace', 'black'], data: 600000, news: 'volta', minutes: 150 },
  };

  const RULE = {
    k: 12,
    iceBase: 15,
    icePer: 10,
    port: 40,
    hack: 100,
    focus: 50,
    practice: { gain: 2, soft: 25 },
    fail: { wall: 10, trace: 40, black: 20 },
    black: { stress: 600, burnDays: 14, lethal: 0.06 },
    stress: 200, // 한 번 접속할 때 스트레스
    tired: 150, // 피로
    traceTau: 20,
    traceDaily: 0.04,
    cleanup: 0.4,
    tip: 25,
    fixer: { trace: 0.5, cut: 0.15 },
    dataTau: 20,
    sellCut: 0.15, // 해결사가 자료 값에서 떼는 몫
    show: 50, // 추적이 이만큼이면 사이드바 줄
  };

  // 넷 장비. 값은 펜스(현금, 물가 안 곱함)
  const DECKS = {
    cheap: { skill: 10, slots: 1, price: 60000, at: 'market' },
    std: { skill: 20, slots: 2, price: 180000, at: 'market' },
    mil: { skill: 32, slots: 3, price: 600000, at: 'fixer', rep: 0.4 },
  };
  const PROGS = {
    breach: { layer: 'wall', add: 18, price: 25000 },
    cloak: { layer: 'trace', add: 18, trace: 0.5, price: 35000 },
    shield: { layer: 'black', add: 12, guard: 0.6, price: 45000 },
    worm: { data: 1.4, price: 40000 },
    jolt: { fight: 15, price: 30000 },
  };
  const GEAR = {
    patch: 60,
    watch: { run: 3, sec: 1.5, traced: 20, tau: 90, on: 40, raidAt: 70, raid: 0.05, after: 40 },
  };

  LU.conditions.define({ id: 'netWatched', effects: [M('law.heat', 1.1), A('mind.mood', -2)] });
  LU.conditions.define({ id: 'neuralBurn', effects: [M('mind.focus', 0.85), A('mind.mood', -5), M('body.workPerf', 0.9)] });

  const st = () => LU.state.sys('net');
  const today = () => LU.state.core().day;
  const now = () => LU.clock.now();
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);
  const money = (p) => LU.game.money(p);

  function rand() {
    if (LU.net && LU.net.rand) return LU.net.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x5e7c0de1) >>> 0;
    return LU.rng._next(s);
  }

  function fresh() {
    return { rng: null, m: 0, trace: 0, data: [], last: {}, runs: 0, burned: 0, caught: 0, menu: false, log: [], deck: null, progs: [], watch: 0, raids: 0 };
  }

  /** 접속할 수 있나: 신경 포트가 켜져 있고 연구소 밖 */
  function canJack() {
    return has('cw_port') && !has('inLab');
  }
  /* ---------- 장비 ---------- */
  const gear = (s) => {
    s = s || st();
    if (!s.progs) s.progs = [];
    if (s.watch == null) s.watch = 0;
    return s;
  };
  const deckOf = () => {
    const s = st();
    return s && s.deck ? DECKS[s.deck] : null;
  };
  /** 지금 쓸 수 있는 프로그램(덱이 있어야) */
  function prog(id) {
    const s = st();
    return !!(s && s.deck && gear(s).progs.some((p) => p.id === id));
  }
  function slotsFree() {
    const d = deckOf();
    return d ? d.slots - gear().progs.length : 0;
  }
  function gearBlocked(kind, id, V) {
    const s = st();
    if (!s || has('inLab')) return 'net.why.lab';
    const cash = Math.max(0, Number((vars(V) || {}).money) || 0);
    if (kind === 'deck') {
      const D = DECKS[id];
      if (!D) return 'net.why.none';
      if (s.deck === id) return 'net.why.haveDeck';
      if (D.rep && ((LU.conditions.get('streetRep') || {}).severity || 0) < D.rep) return 'net.why.rep';
      return cash < D.price ? 'undying.cashOnly' : null;
    }
    const P = PROGS[id];
    if (!P) return 'net.why.none';
    if (!s.deck) return 'net.why.noDeck';
    if (prog(id)) return 'net.why.haveProg';
    if (slotsFree() <= 0) return 'net.why.slots';
    return cash < P.price ? 'undying.cashOnly' : null;
  }
  /** 덱·프로그램 사기(현금) → 값 | 0 */
  function buyGear(kind, id, V) {
    const s = gear();
    V = vars(V);
    if (gearBlocked(kind, id, V)) return 0;
    const price = kind === 'deck' ? DECKS[id].price : PROGS[id].price;
    LU.game.add('money', -price, V);
    if (kind === 'deck') {
      s.deck = id;
      // 자리가 줄면 넘치는 프로그램은 지운다
      s.progs = s.progs.slice(0, DECKS[id].slots);
    } else s.progs.push({ id, day: today() });
    LU.events.emit('net:gear', { kind, id });
    return price;
  }
  function dropProg(id) {
    const s = gear();
    const n = s.progs.length;
    s.progs = s.progs.filter((p) => p.id !== id);
    return s.progs.length < n;
  }

  function skill() {
    const s = st();
    const port = (LU.conditions.get('cw_port') || {}).severity || 0;
    const d = deckOf();
    return r1(RULE.port * port + RULE.hack * LU.mod.value('street.hack', 0) + RULE.focus * LU.mod.value('mind.focus', 0) + (s ? s.m : 0) + (d ? d.skill : 0));
  }
  function ice(t) {
    return RULE.iceBase + RULE.icePer * TARGETS[t].sec;
  }
  /** 방벽 한 겹을 뚫을 확률. L(벽 종류)을 주면 그 방벽을 맡는 프로그램이 더해진다 */
  function layerOdds(t, L) {
    let k = skill();
    if (L) for (const id of Object.keys(PROGS)) if (PROGS[id].layer === L && prog(id)) k += PROGS[id].add;
    return 1 / (1 + Math.exp(-(k - ice(t)) / RULE.k));
  }
  /** 끝까지 뚫을 확률(화면에 보임) */
  function odds(t) {
    return TARGETS[t].layers.reduce((a, L) => a * layerOdds(t, L), 1);
  }
  function blocked(t) {
    const s = st();
    if (!canJack()) return 'net.why.noPort';
    if (s.last[t] === today()) return 'net.why.today';
    return null;
  }
  function dataValue(d) {
    return Math.round(d.v * Math.exp(-(today() - d.day) / RULE.dataTau));
  }

  /** 들켰다 */
  function traced(t, out) {
    const s = gear();
    s.caught += 1;
    s.trace = 0;
    s.watch = r1(clamp(s.watch + GEAR.watch.traced, 0, 100));
    LU.events.emit('net:charge', { why: 'net_intrusion' });
    LU.events.emit('social:tipoff', { heat: RULE.tip, who: 'net' });
    let squad = false;
    if (t && TARGETS[t].corp && rand() < RULE.cleanup) {
      squad = true;
      LU.events.emit('city:assaulted', { kinds: { bruise: 3, cut: 2, fracture: 0.6 }, why: 'cleanup' });
    }
    LU.events.emit('net:traced', { t: t || null, squad });
    if (out) out.push({ key: squad ? 'net.line.tracedSquad' : 'net.line.traced', vars: { corp: t && TARGETS[t].corp ? LU.t('corp.' + TARGETS[t].corp) : '' } });
    return squad;
  }

  /** 접속. where: home | fixer. → { ok, layers, lines } */
  function run(t, where, V) {
    const s = st();
    const T = TARGETS[t];
    if (!s || !T || blocked(t)) return null;
    V = vars(V);
    s.last[t] = today();
    s.runs += 1;
    if (V) {
      LU.game.add('stress', RULE.stress, V);
      LU.game.add('tiredness', RULE.tired, V);
    }
    const tm = where === 'fixer' ? RULE.fixer.trace : 1;
    const name = T.corp ? LU.t('corp.' + T.corp) : '';
    const lines = [{ key: 'net.line.in.' + t, vars: { corp: name } }];
    let passed = 0;
    let ok = true;
    for (const L of T.layers) {
      const p = layerOdds(t, L);
      if (rand() < p) {
        passed += 1;
        s.m = r1(s.m + RULE.practice.gain / (1 + s.m / RULE.practice.soft));
        lines.push({ key: 'net.line.pass.' + L, vars: { n: passed } });
        continue;
      }
      ok = false;
      s.trace = r1(s.trace + RULE.fail[L] * tm * (L === 'trace' && prog('cloak') ? PROGS.cloak.trace : 1));
      lines.push({ key: 'net.line.fail.' + L, vars: { n: passed + 1 } });
      if (L === 'black' && prog('shield') && rand() < PROGS.shield.guard) {
        lines.push({ key: 'net.line.shield' });
      } else if (L === 'black') {
        s.burned += 1;
        if (V) LU.game.add('stress', RULE.black.stress, V);
        LU.conditions.apply('neuralBurn', { severity: 1, until: now() + RULE.black.burnDays * DAY, src: 'net' });
        LU.events.emit('body:hurt', { kinds: { concussion: 1 }, part: 'head', src: 'blackice', lethal: RULE.black.lethal });
        LU.events.emit('net:burned', { t });
      }
      break;
    }
    if (ok) {
      if (T.wipe) {
        const e = { what: T.wipe, done: false };
        LU.events.emit('net:wiped', e);
        lines.push({ key: 'net.line.wipe.' + T.wipe + (e.done ? '' : 'None') });
      } else {
        const v = Math.round(LU.pay.price(T.data) * (where === 'fixer' ? 1 - RULE.fixer.cut : 1) * (prog('worm') ? PROGS.worm.data : 1));
        s.data.push({ t, v, day: today() });
        lines.push({ key: 'net.line.data', vars: { corp: name, amount: money(v) } });
      }
      if (T.news) LU.events.emit('news:item', { key: 'news.net.' + T.news, vars: { corp: name }, w: 3 });
    }
    LU.events.emit('net:done', { t, sec: T.sec, ok, layers: passed, corp: T.corp || null });
    gear(s).watch = r1(clamp(s.watch + (GEAR.watch.run + GEAR.watch.sec * T.sec) * tm, 0, 100));
    let caught = false;
    if (s.trace >= 100) {
      caught = true;
      traced(t, lines);
    } else if (s.trace > 0) lines.push({ key: 'net.line.trace', vars: { trace: Math.round(s.trace) } });
    sync();
    return { ok, layers: passed, caught, lines };
  }

  /** 자료를 해결사에게 넘긴다 → 받은 돈 */
  function sell(V) {
    const s = st();
    if (!s || !s.data.length) return 0;
    const sum = s.data.reduce((a, d) => a + dataValue(d), 0);
    const got = Math.round(sum * (1 - RULE.sellCut));
    s.data = [];
    LU.game.add('money', got, vars(V));
    LU.events.emit('net:sold', { amount: got });
    return got;
  }
  function dataTotal() {
    const s = st();
    return s ? s.data.reduce((a, d) => a + dataValue(d), 0) : 0;
  }

  function sync() {
    const s = st();
    if (!s) return;
    if (gear(s).watch >= GEAR.watch.on) LU.conditions.apply('netWatched', { severity: 1, src: 'net' });
    else if (has('netWatched')) LU.conditions.remove('netWatched');
  }

  /** 넷 감시국이 집을 덮친다 */
  function raid(ctx) {
    const s = gear();
    s.raids += 1;
    const lost = !!s.deck;
    s.deck = null;
    s.progs = [];
    s.data = [];
    s.watch = r1(Math.max(0, s.watch - GEAR.watch.after));
    LU.events.emit('net:charge', { why: 'net_watch' });
    LU.events.emit('net:raided', { lost });
    if (ctx) ctx.report(lost ? 'net.report.raided' : 'net.report.raidedBare', null, 'bad');
    LU.events.emit('news:item', { key: 'news.net.raid', vars: {}, w: 1 });
    sync();
  }

  LU.registerSystem({ id: 'net', init: fresh });

  LU.events.on('identity:changed', () => {
    const s = st();
    if (!s) return;
    s.trace = 0;
    s.data = [];
    gear(s).watch = r1(s.watch * 0.5);
    sync();
  });
  // 내 정보 팔기: 뇌파 기록이 넘어가 넷 감시국이 내 신호를 안다
  LU.events.on('net:watched', (e) => {
    const s = st();
    if (!s || !e || !e.add) return;
    s.watch = r1(clamp(gear(s).watch + e.add, 0, 100));
    sync();
  });
  // 연구소에 끌려가면 덱도 잃는다
  LU.events.on('lab:taken', () => {
    const s = st();
    if (!s) return;
    s.deck = null;
    gear(s).progs = [];
  });
  // 신경 교란: 싸움에서 상대 신경을 흔든다(덱·포트가 있어야)
  LU.events.on('body:power', (q) => {
    try {
      if (!q || !q.fight || typeof q.power !== 'number' || !canJack() || !prog('jolt')) return;
      q.power += PROGS.jolt.fight;
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  LU.events.on('passage:end', () => {
    try {
      sync();
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });

  LU.settle.on('npc', (ctx) => {
    const s = st();
    if (!s) return;
    for (const l of s.log.splice(0)) ctx.report(l.key, l.vars, l.level);
    if (has('inLab')) return;
    if (s.trace > 0) {
      const p = 1 - Math.pow(1 - (s.trace / 100) * RULE.traceDaily, Math.min(ctx.days, 30));
      if (rand() < p) {
        const lines = [];
        const squad = traced(null, lines);
        ctx.report(squad ? 'net.report.tracedSquad' : 'net.report.traced', null, 'bad');
      } else {
        s.trace = r1(s.trace * Math.exp(-ctx.days / RULE.traceTau));
        if (s.trace < 1) s.trace = 0;
      }
    }
    // 오래된 자료는 버린다(값이 5% 밑)
    s.data = s.data.filter((d) => dataValue(d) >= d.v * 0.05);
    // 기업이 방벽을 고치면 오래된 프로그램이 막힌다
    gear(s);
    const old = s.progs.filter((p) => today() - p.day >= GEAR.patch);
    if (old.length) {
      s.progs = s.progs.filter((p) => today() - p.day < GEAR.patch);
      ctx.report('net.report.patched', { list: old.map((p) => LU.t('net.prog.' + p.id)).join(', ') }, 'warn');
    }
    // 넷 감시국
    if (s.watch >= GEAR.watch.raidAt) {
      const p = 1 - Math.pow(1 - ((s.watch - 60) / 100) * GEAR.watch.raid, Math.min(ctx.days, 30));
      if (rand() < p) raid(ctx);
    }
    if (s.watch > 0) {
      s.watch = r1(s.watch * Math.exp(-ctx.days / GEAR.watch.tau));
      if (s.watch < 1) s.watch = 0;
    }
    sync();
  });

  LU.net = { TARGETS, RULE, DECKS, PROGS, GEAR, gearBlocked, buyGear, dropProg, prog, slotsFree, raid, canJack, skill, ice, layerOdds, odds, blocked, run, sell, dataTotal, dataValue, traced, rand: null };
})(globalThis.LU);
