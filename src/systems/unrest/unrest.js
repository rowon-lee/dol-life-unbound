/* 시위·폭동·통행금지(사이버펑크 네 번째 묶음 36).
 *
 * 도시 민심 tension 0~100: 목표로 30일 시간 상수(OU, 흔들림 2)로 움직인다. 정산 npc, 경과 날만큼 한 번에.
 *   목표 = 15 + 경기(호황 −5·보통 0·불황 +20·위기 +40) + 도시 사건(정리해고 +15·물가 충격 +10·단속 +8·살인 +5)
 *        + 베일 위탁 +5 + 쌓인 불씨 boost(파업 +3·기업 기사 w/20·위탁 기업 바뀜 +5·정리해고 +6·떠돌이 일가 밀어냄 +1, 30일 시간 상수로 꺼짐).
 *   50 위면 숨은 상태 cityTense(기분 −2·law.heat ×1.1).
 * 시위: 민심 35 위면 날마다 (민심 − 30) / 100 × 15%로 클리프 거리 시청 앞 시위가 1~3일 열린다(까닭 wages·prices·corp·police, 신문).
 *   클리프 거리(평소 갈래: 다른 거리 링크 둘 이상) 10~18시에 하루 한 번 나간다(2시간): 스트레스 −200, 민심 +1, unrest:marched.
 *   진압 = 10% + 베일 위탁 10%p + 폭동 중 15%p: 최루탄·곤봉 body:hurt { src: riot }(응급 구조 치명 2%), 그 가운데 30%는 연행돼
 *   unrest:fine { amount: £150 × 물가, why: unrest_protest }(법 벌금). 진압이 있었고 민심 55 위면 다음 정산에 30%로 폭동.
 * 폭동: 민심 65 위면 날마다 (민심 − 60) / 100 × 20%로 구역 등급 하나(버려진 구역 3·상가 2·주거 1, 기업 중심가는 없음)에서 2~5일(신문).
 *   그 구역 평범한 거리에 있으면 숨은 상태 riotNear(city.mug ×1.6·기분 −3). 20~4시 하룻밤 한 번 약탈에 낀다(1시간):
 *   법 law:offense why unrest_loot(현금 £80~£400 × 물가), 15% 다침. 끝나면 민심 −25.
 * 통행금지: 폭동이 있는 동안 도시 전체 22~5시. 밖의 거리(이름이 Street·Alleyways로 끝남)에 있으면 시간당 12%(수배면 ×1.5)로 단속,
 *   unrest:fine { £100 × 물가, why: unrest_curfew }, 6시간에 한 번. 숨은 상태 curfew(기분 −1). 단속·진압 줄은 밤사이 요약.
 * 연구소 안·길 위·바다 위에서는 아무것도 안 생긴다. 자기 씨앗 s.rng(시험은 LU.unrest.rand). */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const has = (id) => LU.conditions.has(id);
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const r1 = (x) => Math.round(x * 10) / 10;

  const RULE = {
    tau: 30,
    sigma: 2,
    base: 15,
    phase: { boom: -5, normal: 0, slump: 20, crisis: 40 },
    events: { layoffs: 15, priceShock: 10, crackdown: 8, murder: 5 },
    veil: 5,
    boost: { tau: 30, strike: 3, story: 20, contract: 5, layoffs: 6, raid: 1, max: 40 },
    tense: 50,
    protest: { at: 35, odds: 0.15, days: [1, 3], hours: [10, 18], minutes: 120, stress: 200, add: 1, crack: 0.1, veil: 0.1, riot: 0.15, arrest: 0.3, fine: 15000, kinds: ['bruise', 'bruise', 'cut', 'concussion'], spark: { at: 55, odds: 0.3 } },
    causes: ['wages', 'prices', 'corp', 'police'],
    riot: { at: 65, odds: 0.2, days: [2, 5], zones: { waste: 3, market: 2, block: 1 }, after: 25 },
    loot: { hours: [20, 4], minutes: 60, pay: [8000, 40000], hurt: 0.15, base: 0.18, pts: 25, caughtPts: 60 },
    curfew: { hours: [22, 5], rate: 0.12, wanted: 1.5, cool: 360, fine: 10000 },
    street: /(Street|Alleyways)$/,
  };

  LU.conditions.define({ id: 'cityTense', hidden: true, effects: [A('mind.mood', -2), M('law.heat', 1.1)] });
  LU.conditions.define({ id: 'riotNear', hidden: true, effects: [M('city.mug', 1.6), A('mind.mood', -3)] });
  LU.conditions.define({ id: 'curfew', hidden: true, effects: [A('mind.mood', -1)] });

  const st = () => LU.state.sys('unrest');
  const today = () => LU.state.core().day;
  const now = () => LU.clock.now();
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);
  const r100 = (x) => Math.round(x / 100) * 100;
  const lvl = (p) => r100(p * LU.pay.level());
  const paused = () => has('inLab') || has('onRoad') || has('atSea');

  function rand() {
    if (LU.unrest && LU.unrest.rand) return LU.unrest.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x7a11ed00) >>> 0;
    return LU.rng._next(s);
  }
  const randInt = (a, b) => a + Math.floor(rand() * (b - a + 1));
  function gauss() {
    const u = 1 - rand();
    const v = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
  function pick(w) {
    const keys = Object.keys(w);
    let sum = 0;
    for (const k of keys) sum += w[k];
    let r = rand() * sum;
    for (const k of keys) {
      r -= w[k];
      if (r < 0) return k;
    }
    return keys[keys.length - 1];
  }

  function fresh() {
    return { rng: null, tension: 20, boost: 0, protest: null, riot: null, spark: false, marched: null, looted: null, stopAt: -1e9, stops: 0, gassed: 0, notes: [] };
  }

  function note(s, key, vars) {
    if (!Array.isArray(s.notes)) s.notes = [];
    if (s.notes.length < 6) s.notes.push({ key, vars: vars || {} });
  }

  /** 민심 목표 */
  function target() {
    const s = st();
    let t = RULE.base;
    for (const p of Object.keys(RULE.phase)) if (has('econ_' + p)) t += RULE.phase[p];
    for (const e of Object.keys(RULE.events)) if (has('ev_' + e)) t += RULE.events[e];
    if (has('contract_veil')) t += RULE.veil;
    if (s) t += s.boost || 0;
    return clamp(t, 0, 100);
  }
  function addBoost(x) {
    const s = st();
    if (!s || !(x > 0)) return;
    s.boost = Math.min(RULE.boost.max, (s.boost || 0) + x);
  }

  const inHours = (h, [a, b]) => (a < b ? h >= a && h < b : h >= a || h < b);
  const protestOn = () => {
    const s = st();
    return !!(s && s.protest && today() <= s.protest.until);
  };
  const riotOn = () => {
    const s = st();
    return !!(s && s.riot && today() <= s.riot.until);
  };
  /** 패시지의 구역 등급(도시 구역표로 읽음, 도시 구역이 아니면 null) */
  function zoneOf(passage) {
    const C = LU.city;
    if (!C || !passage) return null;
    const d = C.BY_PASSAGE[passage];
    return d ? C.ZONE_OF[d] || null : null;
  }
  const inRiot = (passage) => {
    if (!riotOn()) return false;
    const p = passage !== undefined ? passage : LU.actions.passage();
    return zoneOf(p) === st().riot.zone;
  };
  const curfewHour = (h) => riotOn() && inHours(h, RULE.curfew.hours);

  function sync(V, hour, passage) {
    if (passage === undefined) passage = LU.actions.passage ? LU.actions.passage() : null;
    const s = st();
    if (!s) return;
    if (s.tension >= RULE.tense) LU.conditions.apply('cityTense', { severity: 1, src: 'unrest' });
    else if (has('cityTense')) LU.conditions.remove('cityTense');
    if (inRiot(passage) && !paused()) LU.conditions.apply('riotNear', { severity: 1, src: 'unrest' });
    else if (has('riotNear')) LU.conditions.remove('riotNear');
    const h = hour != null ? hour : Math.floor((((now() % DAY) + DAY) % DAY) / 60);
    if (curfewHour(h)) LU.conditions.apply('curfew', { severity: 1, src: 'unrest' });
    else if (has('curfew')) LU.conditions.remove('curfew');
  }

  /* ---------- 시위 ---------- */
  function marchBlocked(hour) {
    const s = st();
    if (!s) return 'unrest.why.none';
    if (!protestOn()) return 'unrest.why.noProtest';
    if (!inHours(hour, RULE.protest.hours)) return 'unrest.why.hours';
    if (s.marched === today()) return 'unrest.why.marched';
    return null;
  }
  function crackOdds() {
    const P = RULE.protest;
    return P.crack + (has('contract_veil') ? P.veil : 0) + (riotOn() ? P.riot : 0);
  }
  /** 시위에 나간다 → { crack, arrested, fine } | null */
  function march(V, hour) {
    const s = st();
    V = vars(V);
    if (marchBlocked(hour)) return null;
    const P = RULE.protest;
    s.marched = today();
    s.tension = clamp(s.tension + P.add, 0, 100);
    if (V && V.statFreeze !== true) LU.game.add('stress', -P.stress, V);
    const out = { crack: false, arrested: false, fine: 0, cause: s.protest.cause };
    LU.events.emit('unrest:marched', { cause: s.protest.cause });
    if (rand() < crackOdds()) {
      out.crack = true;
      s.gassed += 1;
      s.spark = true;
      LU.events.emit('body:hurt', { kinds: [P.kinds[Math.floor(rand() * P.kinds.length)]], src: 'riot' });
      LU.events.emit('unrest:gassed', {});
      if (rand() < P.arrest) {
        out.arrested = true;
        out.fine = lvl(P.fine);
        LU.events.emit('unrest:fine', { amount: out.fine, why: 'unrest_protest' });
      }
    }
    return out;
  }

  /* ---------- 폭동 ---------- */
  function lootBlocked(hour, passage) {
    const s = st();
    if (!s) return 'unrest.why.none';
    if (!inRiot(passage)) return 'unrest.why.noRiot';
    if (!inHours(hour, RULE.loot.hours)) return 'unrest.why.lootHours';
    const night = hour < 12 ? today() - 1 : today();
    if (s.looted === night) return 'unrest.why.looted';
    return null;
  }
  function loot(V, hour, passage) {
    const s = st();
    V = vars(V);
    if (passage === undefined) passage = LU.actions.passage();
    if (lootBlocked(hour, passage)) return null;
    const L = RULE.loot;
    s.looted = hour < 12 ? today() - 1 : today();
    const pay = lvl(L.pay[0] + rand() * (L.pay[1] - L.pay[0]));
    const hurt = rand() < L.hurt;
    if (hurt) LU.events.emit('body:hurt', { kinds: ['cut'], src: 'looting' });
    const e = {
      V, base: L.base, price: pay, pts: L.pts, caughtPts: L.caughtPts, crime: 'thievery', why: 'unrest_loot', serious: false,
      title: 'unrest.scene', okKey: hurt ? 'unrest.loot.okHurt' : 'unrest.loot.ok', okVars: { pay: LU.game.money(pay) }, caughtKey: 'unrest.loot.caught',
      back: passage, exitLabel: 'unrest.loot.back', result: null,
    };
    LU.events.emit('law:offense', e);
    const r = e.result || { caught: false };
    if (r.caught) return { caught: true, pay: 0, hurt };
    if (V) LU.game.add('money', pay, V);
    LU.events.emit('unrest:looted', { pay });
    return { caught: false, pay, hurt, scene: !!e.result };
  }

  function startRiot(s, why) {
    const R = RULE.riot;
    const zone = pick(R.zones);
    s.riot = { zone, until: today() + randInt(R.days[0], R.days[1]) - 1, why };
    LU.events.emit('news:item', { key: 'news.unrest.riot.' + zone, vars: {}, w: 3 });
    LU.events.emit('unrest:riot', { zone });
    return s.riot;
  }

  /* ---------- 시간이 흐름: 통행금지 단속 ---------- */
  function onTick(minutes, c) {
    const s = c.state;
    if (!s || paused()) return;
    const V = c.vars;
    const hour = Math.floor((c.minuteOfDay || 0) / 60);
    sync(V, hour);
    if (minutes <= 0 || !riotOn()) return;
    const w = LU.game.weather ? LU.game.weather(V) : null;
    const outside = w ? !!w.outside : !!(V && V.outside);
    const passage = LU.actions.passage ? LU.actions.passage() : null;
    if (!outside || !RULE.street.test(passage || '')) return;
    // 흐른 시간 가운데 통행금지 시각이 낀 몫만 센다
    const C = RULE.curfew;
    let curfewMin = 0;
    const from = c.fromMinute != null ? c.fromMinute : (c.minuteOfDay || 0) - minutes;
    const span = Math.min(minutes, DAY);
    for (let m = 0; m < span; m += 30) {
      const h = Math.floor((((from + m) % DAY) + DAY) % DAY / 60);
      if (inHours(h, C.hours)) curfewMin += Math.min(30, span - m);
    }
    if (curfewMin <= 0 || now() - s.stopAt < C.cool) return;
    const rate = C.rate * (has('policeWanted') ? C.wanted : 1);
    const p = 1 - Math.pow(1 - rate, curfewMin / 60);
    if (rand() < p) {
      s.stopAt = now();
      s.stops += 1;
      const fine = lvl(C.fine);
      LU.events.emit('unrest:fine', { amount: fine, why: 'unrest_curfew' });
      LU.events.emit('unrest:stopped', {});
      note(s, 'unrest.report.curfew', { fine: LU.game.money(fine) });
    }
  }

  LU.registerSystem({ id: 'unrest', init: fresh, onTick });

  /* ---------- 정산 ---------- */
  LU.settle.on('npc', (ctx) => {
    const s = st();
    if (!s) return;
    const days = Math.max(1, ctx.days || 1);
    for (const n of s.notes || []) ctx.report(n.key, n.vars, 'warn');
    s.notes = [];
    // 불씨가 꺼지고 민심이 목표로
    s.boost = r1((s.boost || 0) * Math.exp(-days / RULE.boost.tau));
    const t = target();
    const sd = RULE.sigma * Math.sqrt((RULE.tau / 2) * (1 - Math.exp((-2 * days) / RULE.tau)));
    s.tension = r1(clamp(t + (s.tension - t) * Math.exp(-days / RULE.tau) + sd * gauss(), 0, 100));
    const roll = (p) => rand() < 1 - Math.pow(1 - clamp(p, 0, 1), days);
    // 끝난 일
    if (s.protest && today() > s.protest.until) s.protest = null;
    if (s.riot && today() > s.riot.until) {
      s.riot = null;
      s.tension = r1(Math.max(0, s.tension - RULE.riot.after));
      ctx.report('unrest.report.riotOver', {}, 'info');
    }
    if (paused()) {
      s.spark = false;
      sync();
      return;
    }
    // 시위
    const P = RULE.protest;
    if (!s.protest && s.tension >= P.at && roll(((s.tension - 30) / 100) * P.odds)) {
      const cause = has('ev_layoffs') ? 'wages' : has('ev_priceShock') ? 'prices' : has('ev_crackdown') ? 'police' : RULE.causes[Math.floor(rand() * RULE.causes.length)];
      s.protest = { cause, until: today() + randInt(P.days[0], P.days[1]) - 1 };
      LU.events.emit('news:item', { key: 'news.unrest.protest.' + cause, vars: {}, w: 2 });
      ctx.report('unrest.report.protest.' + cause, {}, 'info');
    }
    // 폭동
    const R = RULE.riot;
    if (!s.riot) {
      const spark = s.spark && s.tension >= P.spark.at && rand() < P.spark.odds;
      if (spark || (s.tension >= R.at && roll(((s.tension - 60) / 100) * R.odds))) {
        const r = startRiot(s, spark ? 'spark' : 'tension');
        ctx.report('unrest.report.riot.' + r.zone, {}, 'bad');
      }
    }
    s.spark = false;
    sync();
  });

  const safe = (f) => (e) => {
    try {
      if (st()) f(e || {});
    } catch (err) {
      console.error('[LU] 시위·폭동 처리 실패', err);
    }
  };
  const B = RULE.boost;
  LU.events.on('passage:end', safe(() => sync()));
  LU.events.on('job:struck', safe(() => addBoost(B.strike)));
  LU.events.on('media:published', safe((e) => addBoost((e.w || 0) / B.story)));
  LU.events.on('corp:contract', safe((e) => {
    if (e.old && e.corp !== e.old) addBoost(B.contract);
  }));
  LU.events.on('city:layoffs', safe(() => addBoost(B.layoffs)));
  LU.events.on('nomad:raided', safe(() => addBoost(B.raid)));

  LU.unrest = { RULE, target, addBoost, march, marchBlocked, crackOdds, loot, lootBlocked, protestOn, riotOn, inRiot, zoneOf, curfewHour, startRiot, sync, rand: null };
})(globalThis.LU);
