/* 개인 경호 드론(사이버펑크 세 번째 묶음 32).
 *
 * 드론은 하나만(s.d = { id, bat 0~100, w 닳음 0~100, broken, reg, off }). 밖에 있는 동안 배터리가 남아 있고 고장 나지 않았고
 * 끄지 않았으면 머리 위에 떠서 상태 drone_<모델>을 건다.
 *   감시 드론 watch  쇼핑센터(평소 갈래 확인 High Street, 9~20시) £1,200 LU.pay: city.mug ×0.6, surv.cover ×1.1(영상이 회사 서버로).
 *   호위 드론 guard  쇼핑센터 £4,000: city.mug ×0.4, body.lethal ×0.85(덮치면 경보·조명), surv.cover ×1.1.
 *   무장 드론 armed  야시장(LU Night Market, 21~4시) £9,000 현금: city.mug ×0.25, law.heat ×1.15, body:power 질의 fight면 +20.
 * 배터리: 밖에서 시간당 12(무장 16)씩 닳고, 집(LU.actions.isHome)에서 시간당 50씩 찬다. 0이면 못 뜸.
 * 닳음: 뜬 시간마다 0.4(무장 0.5), 100이면 고장. 고치기는 산 곳에서 값 × 0.25 × 닳음/100(고장이면 × 0.4), tech.repair 곱함.
 * 등록: 합법 드론은 시청(Town Hall, 평일 9~17시) £40 × 물가. 안 하고 기업 중심가(zone_tower) 하늘에 띄우면
 *   시간당 4%로 단속 drone:fine { amount: £200, why: drone_unreg }(법). 이름을 바꾸면 등록이 옛 이름에 남아 다시 해야 한다.
 * 무장 드론은 등록이 안 된다: 기업 중심가 시간당 5%·상가·주거 1.5%로 단속 → 압수, drone:charge { why: drone_armed }(법, 무거운 혐의)·
 *   경찰 주목 social:tipoff { heat: 15 }.
 * 버려진 구역(zone_waste) 밤(20~5시)에는 시간당 3%로 패거리가 신호를 가로채 드론을 끌고 감(무장 드론은 1%로 총에 맞아 떨어짐).
 * 강도(city:mugged) 35%·폭행(city:assaulted) 20%면 드론이 부서진다(고장). 연구소에 끌려가면 드론을 잃는다.
 * 자기 씨앗 s.rng(시험은 LU.drone.rand). 기분 기억 drone:lost. */
(function (LU) {
  'use strict';

  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const r1 = (x) => Math.round(x * 10) / 10;
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  const MODELS = {
    watch: { price: 120000, legal: true, drain: 12, wear: 0.4, power: 0 },
    guard: { price: 400000, legal: true, drain: 12, wear: 0.4, power: 0 },
    armed: { price: 900000, legal: false, drain: 16, wear: 0.5, power: 20 },
  };
  const RULE = {
    shop: { place: 'Shopping Centre', check: 'High Street', hours: [9, 20] },
    market: { place: 'LU Night Market', hours: [21, 4] },
    hall: { place: 'Town Hall', check: 'Cliff Street', hours: [9, 17], price: 4000 },
    charge: 50,
    fix: 0.25,
    fixBroken: 0.4,
    resell: 0.3,
    unreg: { odds: 0.04, fine: 20000 },
    armed: { tower: 0.05, other: 0.015, heat: 15 },
    hijack: { odds: 0.03, armed: 0.01, hours: [20, 5] },
    smash: { mugged: 0.35, assaulted: 0.2 },
  };

  LU.conditions.define({ id: 'drone_watch', effects: [M('city.mug', 0.6), M('surv.cover', 1.1)] });
  LU.conditions.define({ id: 'drone_guard', effects: [M('city.mug', 0.4), M('body.lethal', 0.85), M('surv.cover', 1.1)] });
  LU.conditions.define({ id: 'drone_armed', effects: [M('city.mug', 0.25), M('law.heat', 1.15), A('social.impression', -0.05)] });

  const st = () => LU.state.sys('drone');
  const has = (id) => LU.conditions.has(id);
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);
  const paused = () => has('inLab') || has('onRoad') || has('atSea');
  const inHours = (h, [a, b]) => (a <= b ? h >= a && h < b : h >= a || h < b);
  const round100 = (x) => Math.round(x / 100) * 100;

  function rand() {
    if (LU.drone && LU.drone.rand) return LU.drone.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x5d70e1a3) >>> 0;
    return LU.rng._next(s);
  }

  function fresh() {
    return { rng: null, d: null, flown: 0, fines: 0, lost: 0, log: [] };
  }

  /** 지금 떠 있는지 */
  function flying(V) {
    const s = st();
    if (!s || !s.d || s.d.broken || s.d.off || s.d.bat <= 0 || paused()) return false;
    return outside(V);
  }
  function outside(V) {
    const w = LU.game.weather(vars(V));
    return w ? !!w.outside : !!(V && V.outside);
  }

  function sync(V) {
    const s = st();
    const on = s && s.d && flying(V) ? s.d.id : null;
    for (const id of Object.keys(MODELS)) {
      const c = 'drone_' + id;
      if (id === on) {
        if (!has(c)) LU.conditions.apply(c, { severity: 1, src: 'drone' });
      } else if (has(c)) LU.conditions.remove(c);
    }
  }

  function lose(why) {
    const s = st();
    if (!s.d) return;
    s.d = null;
    s.lost += 1;
    sync();
    LU.events.emit('drone:lost', { why });
  }

  const chance = (p, hours) => rand() < 1 - Math.pow(1 - clamp(p, 0, 1), hours);

  function onTick(minutes, c) {
    const s = c.state;
    if (!s) return;
    const V = c.vars;
    if (!s.d || paused() || minutes <= 0) return sync(V);
    const d = s.d;
    const M0 = MODELS[d.id];
    const hours = minutes / 60;
    const passage = LU.actions.passage();
    if (passage != null && LU.actions.isHome(passage)) d.bat = r1(Math.min(100, d.bat + RULE.charge * hours));
    if (flying(V)) {
      const up = Math.min(hours, d.bat / M0.drain);
      d.bat = r1(Math.max(0, d.bat - M0.drain * hours));
      d.w = r1(Math.min(100, d.w + M0.wear * up));
      s.flown = r1(s.flown + up);
      if (d.bat <= 0) s.log.push({ key: 'drone.report.battery', level: 'info' });
      if (d.w >= 100) {
        d.broken = true;
        s.log.push({ key: 'drone.report.wornOut', level: 'warn' });
      }
      risks(up, c.vars);
    }
    sync(V);
  }

  /** 떠 있던 시간만큼 단속·가로채기 */
  function risks(hours, V) {
    const s = st();
    const d = s.d;
    if (!d || hours <= 0) return;
    const tower = has('zone_tower');
    const waste = has('zone_waste');
    const cur = LU.clock.current();
    const h = cur ? Math.floor(cur.minuteOfDay / 60) : 12;
    if (MODELS[d.id].legal) {
      if (!d.reg && tower && chance(RULE.unreg.odds, hours)) {
        s.fines += 1;
        const amount = round100(LU.pay.price(RULE.unreg.fine));
        LU.events.emit('drone:fine', { amount, why: 'drone_unreg' });
        s.log.push({ key: 'drone.report.unreg', vars: { amount: LU.game.money(amount) }, level: 'bad' });
      }
    } else {
      const p = tower ? RULE.armed.tower : waste ? 0 : RULE.armed.other;
      if (p > 0 && chance(p, hours)) {
        s.log.push({ key: 'drone.report.seized', level: 'bad' });
        lose('seized');
        LU.events.emit('drone:charge', { why: 'drone_armed' });
        LU.events.emit('social:tipoff', { heat: RULE.armed.heat, why: 'drone' });
        return;
      }
    }
    if (waste && inHours(h, RULE.hijack.hours) && chance(d.id === 'armed' ? RULE.hijack.armed : RULE.hijack.odds, hours)) {
      s.log.push({ key: d.id === 'armed' ? 'drone.report.shot' : 'drone.report.hijacked', level: 'bad' });
      lose(d.id === 'armed' ? 'shot' : 'hijacked');
    }
  }

  /* ---------- 가게 ---------- */
  const priceOf = (id) => round100(MODELS[id].legal ? LU.pay.price(MODELS[id].price) : MODELS[id].price * LU.pay.level());

  function buyBlocked(id, V) {
    const s = st();
    if (!s || paused()) return 'drone.why.none';
    if (s.d) return 'drone.why.have';
    const p = priceOf(id);
    if (MODELS[id].legal) return LU.pay.canPay(p, vars(V)) ? null : 'econ.notEnough';
    return LU.game.get('money', vars(V)) < p ? 'drone.why.cash' : null;
  }
  function buy(id, V) {
    const s = st();
    if (!MODELS[id] || buyBlocked(id, V)) return null;
    const p = priceOf(id);
    if (MODELS[id].legal) {
      if (!LU.pay.charge(p, vars(V), 'drone')) return null;
    } else LU.game.add('money', -p, vars(V));
    s.d = { id, bat: 100, w: 0, broken: false, reg: false, off: false };
    sync(V);
    LU.events.emit('drone:bought', { id, price: p });
    return { price: p };
  }

  function fixPrice() {
    const s = st();
    if (!s || !s.d) return 0;
    const d = s.d;
    const base = MODELS[d.id].price * LU.pay.level() * LU.mod.value('tech.repair', 1);
    return round100(base * (d.broken ? RULE.fixBroken : RULE.fix * (d.w / 100)));
  }
  function fixBlocked(V) {
    const s = st();
    if (!s || !s.d) return 'drone.why.noDrone';
    if (!s.d.broken && s.d.w < 5) return 'drone.why.fine';
    const p = fixPrice();
    if (MODELS[s.d.id].legal) return LU.pay.canPay(p, vars(V)) ? null : 'econ.notEnough';
    return LU.game.get('money', vars(V)) < p ? 'drone.why.cash' : null;
  }
  function fix(V) {
    const s = st();
    if (fixBlocked(V)) return null;
    const p = fixPrice();
    if (MODELS[s.d.id].legal) {
      if (!LU.pay.charge(p, vars(V), 'drone')) return null;
    } else LU.game.add('money', -p, vars(V));
    s.d.w = 0;
    s.d.broken = false;
    LU.events.emit('drone:fixed', {});
    return { price: p };
  }

  function sellPrice() {
    const s = st();
    if (!s || !s.d) return 0;
    return round100(MODELS[s.d.id].price * LU.pay.level() * RULE.resell * (s.d.broken ? 0.3 : 1 - s.d.w / 200));
  }
  function sell(V) {
    const s = st();
    if (!s || !s.d) return null;
    const p = sellPrice();
    LU.game.add('money', p, vars(V));
    s.d = null;
    sync(V);
    return { price: p };
  }

  /* ---------- 등록 ---------- */
  const regPrice = () => round100(LU.pay.price(RULE.hall.price));
  function regBlocked(V) {
    const s = st();
    if (!s || !s.d) return 'drone.why.noDrone';
    if (!MODELS[s.d.id].legal) return 'drone.why.armedReg';
    if (s.d.reg) return 'drone.why.registered';
    return LU.pay.canPay(regPrice(), vars(V)) ? null : 'econ.notEnough';
  }
  function register(V) {
    const s = st();
    if (regBlocked(V)) return null;
    const p = regPrice();
    if (!LU.pay.charge(p, vars(V), 'drone')) return null;
    s.d.reg = true;
    LU.events.emit('drone:registered', {});
    return { price: p };
  }

  function toggle(V) {
    const s = st();
    if (!s || !s.d) return null;
    s.d.off = !s.d.off;
    sync(V);
    return s.d.off;
  }

  LU.registerSystem({ id: 'drone', init: fresh, onTick });

  LU.settle.on('npc', (ctx) => {
    const s = st();
    if (!s) return;
    for (const l of s.log) ctx.report(l.key, l.vars || {}, l.level);
    s.log = [];
    sync(ctx.V);
  });

  // 강도·폭행에 부서진다
  function smash(p) {
    const s = st();
    if (!s || !s.d || s.d.broken || !flying()) return;
    if (rand() < p) {
      s.d.broken = true;
      s.log.push({ key: 'drone.report.smashed', level: 'bad' });
      sync();
    }
  }
  LU.events.on('city:mugged', () => {
    try {
      smash(RULE.smash.mugged);
    } catch (e) {
      console.error('[LU] 드론 부서짐 실패', e);
    }
  });
  LU.events.on('city:assaulted', () => {
    try {
      smash(RULE.smash.assaulted);
    } catch (e) {
      console.error('[LU] 드론 부서짐 실패', e);
    }
  });
  // 싸움: 무장 드론이 떠 있으면 힘을 더한다
  LU.events.on('body:power', (q) => {
    try {
      if (!q || !q.fight || typeof q.power !== 'number') return;
      const s = st();
      if (!s || !s.d || !MODELS[s.d.id].power || !flying()) return;
      q.power += MODELS[s.d.id].power;
      q.drone = true;
    } catch (e) {
      console.error('[LU] 드론 힘 실패', e);
    }
  });
  LU.events.on('identity:changed', () => {
    const s = st();
    if (s && s.d) s.d.reg = false;
  });
  LU.events.on('lab:taken', () => {
    const s = st();
    if (s && s.d) lose('lab');
  });

  LU.drone = { MODELS, RULE, flying, priceOf, buyBlocked, buy, fixPrice, fixBlocked, fix, sellPrice, sell, regPrice, regBlocked, register, toggle, inHours, sync, rand: null };
})(globalThis.LU);
