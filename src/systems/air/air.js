/* 공기와 물 (사이버펑크 두 번째 묶음 20).
 *
 * 스모그 지수 aqi 0~300: 날마다 목표로 움직이는 OU(3일 시간 상수, 흔들림 30).
 *   목표 = 90 × 철(겨울 11~2월 ×1.3, 여름 6~8월 ×0.85) × 볼타 위탁(contract_volta ×1.15) × 호황 ×1.1 + 공장 화재(ev_factoryFire) +70 + 산성비(ev_acidRain) +25.
 *   있는 곳 지수 = aqi × 구역(기업 중심가 ×0.6·주거 ×1.05·버려진 구역 ×1.4) × 날씨(비 ×0.8, 큰비 ×0.65, 폭풍 ×0.6).
 * 밖에 있는 동안(onTick) 들이마신 양 dose = max(0, 지수 × 마스크 − 50) / 100 × 시간. 폐 lung 0~1 += dose × 0.00005.
 *   마스크: 천 마스크(약국, 하루, ×0.6), 방독면(약국, 필터 30일, ×0.15, 필터가 다 되면 ×0.85), 중고 방독면(야시장 현금, 필터 10일, ×0.3, 30%는 새는 물건 ×0.7).
 *   방독면은 지수 100 넘는 곳에서만 쓰고, 쓰고 있으면 숨은 상태 maskOn(인상 ×0.92).
 *   인공 폐(cw_lung)는 ×0.1. 죽지 않는 몸은 폐가 낫지 않는 대신 영생 폐 손상이 쌓인다(air:lung { add }, 정산 body).
 * 폐 0.15 lungIrritated, 0.35 lungDamaged, 0.6 copd(이 밑으로 안 돌아옴). 0.3 밑이면 날마다 0.0002씩 낫는다.
 *   1이면 호흡 부전: 응급 + 집중 치료 4일(air:emergency → 의료 청구서 lung, med:hospitalized), 폐 0.9.
 * 지금 숨 쉬는 곳이 150 넘으면 smogDay(기분·피로·집중). 도시 지수가 200을 넘는 첫날 신문.
 * 약국: 기관지 흡입기(14일, inhaler: 몸 쓰는 일 ×1.15·피로 −1/시간), 정수 필터(90일).
 * 수돗물: 고아원 부엌·화장실과 모드 집 물(water:tap { home })마다 1.5% × 산성비 4 × 오르카 위탁 1.5 × 집(반지하·쪽방 2, 캡슐 1.5, 오피스텔 위 0.5) × 버려진 구역 2,
 *   정수 필터면 ×0.1. 걸리면 6~24시간 뒤 waterSick 2~4일(목마름·위생 속도·기분·근무 점수). 생수(소지품)는 안전하다.
 * 연구소 안·길 위에서는 멈춤. 자기 씨앗 s.rng(시험은 LU.air.rand), 정산 body. */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const r1 = (x) => Math.round(x * 10) / 10;
  const r5 = (x) => Math.round(x * 1e5) / 1e5;
  const has = (id) => LU.conditions.has(id);
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  const RULE = {
    aqi: { base: 90, winter: 1.3, summer: 0.85, tau: 3, sigma: 30, volta: 1.15, boom: 1.1, fire: 70, acid: 25, max: 300, start: 90 },
    zone: { tower: 0.6, market: 1, block: 1.05, waste: 1.4 },
    weather: { lightPrecipitation: 0.8, heavyPrecipitation: 0.65, storm: 0.6, thunderstorm: 0.6 },
    safe: 50,
    k: 0.00005,
    heal: { below: 0.3, perDay: 0.0002 },
    irritated: 0.15,
    damaged: 0.35,
    copd: 0.6,
    fail: { at: 1, days: 4, after: 0.9 },
    smogDay: 150,
    alert: 200,
    cyberLung: 0.1,
    mask: {
      cloth: { mul: 0.6, price: 300, hours: 24 },
      gas: { mul: 0.15, price: 8000, filter: 30, bare: 0.85, use: 100 },
      used: { mul: 0.3, price: 2500, filter: 10, bad: 0.3, badMul: 0.7 },
      filter: { price: 2000, days: 30 },
      usedFilter: { price: 600, days: 10 },
    },
    inhaler: { price: 3000, days: 14 },
    water: { price: 4000, days: 90, mul: 0.1 },
    tap: { base: 0.015, acid: 4, orca: 1.5, waste: 2, home: { banjiha: 2, jjokbang: 2, gosiwon: 1.5, capsule: 1.5, mega: 1.3, officetel: 0.5, apartment: 0.5, penthouse: 0.5 }, delay: [6, 24], days: [2, 4] },
  };

  LU.conditions.define({ id: 'smogDay', effects: [A('mind.mood', -3), A('body.tirednessPerHour', 2), M('mind.focus', 0.95)] });
  LU.conditions.define({ id: 'maskOn', hidden: true, effects: [M('social.impression', 0.92)] });
  LU.conditions.define({ id: 'lungIrritated', effects: [M('body.illness', 1.15), A('body.tirednessPerHour', 1), A('mind.mood', -1)] });
  LU.conditions.define({ id: 'lungDamaged', effects: [M('body.labour', 0.85), M('body.illness', 1.3), A('body.power', -15), A('body.tirednessPerHour', 2), A('mind.mood', -3)] });
  LU.conditions.define({ id: 'copd', effects: [M('body.labour', 0.7), M('body.illness', 1.5), A('body.power', -30), A('body.tirednessPerHour', 4), A('mind.mood', -5), M('police.flee', 0.8)] });
  LU.conditions.define({ id: 'inhaler', effects: [M('body.labour', 1.15), A('body.tirednessPerHour', -1)] });
  LU.conditions.define({ id: 'waterSick', effects: [M('need.thirstRate', 1.6), M('need.hygieneRate', 1.4), A('mind.mood', -4), M('body.workPerf', 0.9), M('body.labour', 0.85)] });

  const st = () => LU.state.sys('air');
  const today = () => LU.state.core().day;
  const now = () => LU.clock.now();
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);

  function rand() {
    if (LU.air && LU.air.rand) return LU.air.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x5a0a1e77) >>> 0;
    return LU.rng._next(s);
  }
  /** 표준 정규 난수(Box-Muller) */
  function gauss() {
    const u = Math.max(1e-9, rand());
    const v = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  function fresh() {
    return { rng: null, aqi: RULE.aqi.start, lung: 0, peak: 0, scar: 0, cloth: null, gas: null, inhaler: null, water: null, sickAt: null, alerted: false, dose: 0, fails: 0, menu: null };
  }

  /* ---------- 지수 ---------- */
  function month() {
    const d = today();
    return d == null ? 1 : LU.clock.date(d).month;
  }
  function target() {
    const m = month();
    const A0 = RULE.aqi;
    let x = A0.base * ([11, 12, 1, 2].indexOf(m) >= 0 ? A0.winter : [6, 7, 8].indexOf(m) >= 0 ? A0.summer : 1);
    if (has('contract_volta')) x *= A0.volta;
    if (has('econ_boom')) x *= A0.boom;
    if (has('ev_factoryFire')) x += A0.fire;
    if (has('ev_acidRain')) x += A0.acid;
    return x;
  }
  function zoneMul() {
    for (const z of Object.keys(RULE.zone)) if (has('zone_' + z)) return RULE.zone[z];
    return 1;
  }
  function weatherMul(V) {
    const w = LU.game.weather(vars(V));
    return w && RULE.weather[w.name] ? RULE.weather[w.name] : 1;
  }
  function isOutside(V) {
    V = vars(V);
    const w = LU.game.weather(V);
    return w ? !!w.outside : !!(V && V.outside);
  }
  /** 지금 있는 곳 지수 */
  function local(V) {
    const s = st();
    return r1((s ? s.aqi : RULE.aqi.start) * zoneMul() * weatherMul(V));
  }

  /* ---------- 마스크 ---------- */
  const gasFilter = (s) => !!(s.gas && s.gas.filter != null && now() < s.gas.filter);
  /** 지금 지수에서 들이마시는 배수와 쓰고 있는 것 */
  function maskOf(here) {
    const s = st();
    const K = RULE.mask;
    let mul = 1;
    let wear = null;
    if (s && s.gas && here >= K.gas.use) {
      const G = s.gas.kind === 'used' ? K.used : K.gas;
      mul = gasFilter(s) ? (s.gas.bad ? K.used.badMul : G.mul) : K.gas.bare;
      wear = 'gas';
    }
    if (s && s.cloth != null && now() < s.cloth && K.cloth.mul < mul) {
      mul = K.cloth.mul;
      wear = 'cloth';
    }
    if (has('cw_lung')) mul *= RULE.cyberLung;
    return { mul, wear };
  }

  /* ---------- 폐 ---------- */
  function lungSync() {
    const s = st();
    const x = s.lung;
    const set = (id, on) => {
      if (on) LU.conditions.apply(id, { severity: 1, src: 'air' });
      else if (has(id)) LU.conditions.remove(id);
    };
    set('copd', x >= RULE.copd);
    set('lungDamaged', x >= RULE.damaged && x < RULE.copd);
    set('lungIrritated', x >= RULE.irritated && x < RULE.damaged);
  }
  /** 들이마신 양만큼 폐가 상한다(죽지 않는 몸은 영생 손상으로 모아 둔다) */
  function breathe(dose) {
    const s = st();
    if (!(dose > 0)) return;
    s.dose = r5(s.dose + dose);
    const add = dose * RULE.k;
    if (has('undying')) {
      s.scar = r5(s.scar + add);
      return;
    }
    s.lung = r5(clamp(s.lung + add, 0, 1));
    s.peak = Math.max(s.peak, s.lung);
  }
  function sync(V) {
    const s = st();
    if (!s) return;
    lungSync();
    const out = isOutside(V) && !has('inLab') && !has('onRoad') && !has('atSea');
    const here = out ? local(V) : 0;
    const m = maskOf(here);
    const on = out && m.wear === 'gas';
    if (on) LU.conditions.apply('maskOn', { severity: 1, src: 'air' });
    else if (has('maskOn')) LU.conditions.remove('maskOn');
    if (out && here * m.mul >= RULE.smogDay) LU.conditions.apply('smogDay', { severity: 1, src: 'air' });
    else if (has('smogDay')) LU.conditions.remove('smogDay');
  }

  function onTick(minutes, c) {
    const s = c.state;
    if (!s || has('inLab') || has('onRoad') || has('atSea')) return;
    const V = c.vars;
    // 물이 늦게 탈이 난다
    if (s.sickAt != null && now() >= s.sickAt) {
      s.sickAt = null;
      const d = RULE.tap.days[0] + Math.floor(rand() * (RULE.tap.days[1] - RULE.tap.days[0] + 1));
      LU.conditions.apply('waterSick', { severity: 1, until: now() + d * DAY, src: 'air' });
      LU.events.emit('air:sick', { days: d });
    }
    if (!isOutside(V)) return;
    const here = local(V);
    const m = maskOf(here);
    breathe((Math.max(0, here * m.mul - RULE.safe) / 100) * (minutes / 60));
  }

  /* ---------- 사기 ---------- */
  function blocked(kind, V) {
    const s = st();
    if (!s || has('inLab')) return 'air.why.lab';
    const K = RULE.mask;
    if (kind === 'gas' && s.gas && s.gas.kind === 'gas') return 'air.why.have';
    if (kind === 'used' && s.gas) return 'air.why.have';
    if (kind === 'filter' && !(s.gas && s.gas.kind === 'gas')) return 'air.why.noGas';
    if (kind === 'usedFilter' && !(s.gas && s.gas.kind === 'used')) return 'air.why.noUsed';
    if (kind === 'inhaler' && has('inhaler')) return 'air.why.inhalerOn';
    if (kind === 'inhaler' && s.lung < RULE.irritated && s.scar <= 0 && !has('scar_lung')) return 'air.why.noNeed';
    if (kind === 'cloth' && s.cloth != null && now() < s.cloth) return 'air.why.clothOn';
    const p = priceOf(kind);
    if (kind === 'used' || kind === 'usedFilter') {
      const cash = Math.max(0, Number((vars(V) || {}).money) || 0);
      return cash < p ? 'undying.cashOnly' : null;
    }
    void K;
    return LU.pay.canPay(p, V) ? null : 'econ.notEnough';
  }
  function priceOf(kind) {
    const K = RULE.mask;
    if (kind === 'used') return K.used.price;
    if (kind === 'usedFilter') return K.usedFilter.price;
    const base = kind === 'inhaler' ? RULE.inhaler.price : kind === 'water' ? RULE.water.price : K[kind].price;
    return LU.pay.price(base);
  }
  /** 사기 → 값 | 0 */
  function buy(kind, V) {
    const s = st();
    V = vars(V);
    if (blocked(kind, V)) return 0;
    const p = priceOf(kind);
    if (kind === 'used' || kind === 'usedFilter') LU.game.add('money', -p, V);
    else if (!LU.pay.charge(p, V, 'air')) return 0;
    const K = RULE.mask;
    const t = now();
    if (kind === 'cloth') s.cloth = t + K.cloth.hours * 60;
    else if (kind === 'gas') s.gas = { kind: 'gas', bad: false, filter: t + K.gas.filter * DAY };
    else if (kind === 'used') s.gas = { kind: 'used', bad: rand() < K.used.bad, filter: t + K.used.filter * DAY };
    else if (kind === 'filter') s.gas.filter = Math.max(t, s.gas.filter || 0) + K.filter.days * DAY;
    else if (kind === 'usedFilter') s.gas.filter = Math.max(t, s.gas.filter || 0) + K.usedFilter.days * DAY;
    else if (kind === 'inhaler') {
      s.inhaler = today() + RULE.inhaler.days;
      LU.conditions.apply('inhaler', { severity: 1, until: t + RULE.inhaler.days * DAY, src: 'air' });
    } else if (kind === 'water') s.water = today() + RULE.water.days;
    sync(V);
    return p;
  }

  /* ---------- 수돗물 ---------- */
  function tapOdds(home) {
    const T = RULE.tap;
    let p = T.base;
    if (has('ev_acidRain')) p *= T.acid;
    if (has('contract_orca')) p *= T.orca;
    if (has('zone_waste')) p *= T.waste;
    if (home && T.home[home]) p *= T.home[home];
    const s = st();
    if (s && s.water != null && s.water >= today()) p *= RULE.water.mul;
    return clamp(p, 0, 1);
  }
  LU.events.on('water:tap', (e) => {
    try {
      const s = st();
      if (!s || has('waterSick') || s.sickAt != null) return;
      if (rand() < tapOdds(e && e.home)) {
        const D = RULE.tap.delay;
        s.sickAt = now() + Math.round((D[0] + rand() * (D[1] - D[0])) * 60);
      }
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });

  LU.registerSystem({ id: 'air', init: fresh, onTick });

  LU.events.on('passage:end', (V) => {
    try {
      sync(V);
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 연구소에 끌려가면 가방째(방독면도) 잃는다
  LU.events.on('lab:taken', () => {
    const s = st();
    if (!s) return;
    s.gas = null;
    s.cloth = null;
  });

  LU.settle.on('body', (ctx) => {
    const s = st();
    if (!s) return;
    const V = vars();
    const days = Math.max(1, ctx.days);
    // 지수: OU를 경과 날만큼 한 번에
    const A0 = RULE.aqi;
    const e = Math.exp(-days / A0.tau);
    const tg = target();
    s.aqi = r1(clamp(tg + (s.aqi - tg) * e + A0.sigma * Math.sqrt(1 - e * e) * gauss(), 10, A0.max));
    if (s.aqi >= RULE.alert && !s.alerted) {
      s.alerted = true;
      LU.events.emit('news:item', { key: 'news.air.alert', vars: { aqi: Math.round(s.aqi) }, w: 2 });
      ctx.report('air.report.alert', { aqi: Math.round(s.aqi) }, 'warn');
    } else if (s.aqi < RULE.alert * 0.8) s.alerted = false;
    // 죽지 않는 몸: 모은 손상을 영생 폐로
    if (s.scar > 0.001) {
      LU.events.emit('air:lung', { add: r5(s.scar) });
      s.scar = 0;
    }
    // 낫기(0.3 밑만), 굳은 폐는 0.6 밑으로 안 돌아옴
    if (s.lung > 0 && s.lung < RULE.heal.below) s.lung = r5(Math.max(0, s.lung - RULE.heal.perDay * days));
    if (s.peak >= RULE.copd && s.lung < RULE.copd) s.lung = RULE.copd;
    // 호흡 부전
    if (s.lung >= RULE.fail.at) {
      s.fails += 1;
      s.lung = RULE.fail.after;
      LU.events.emit('air:emergency', { days: RULE.fail.days });
      ctx.report('air.report.fail', null, 'bad');
    }
    const was = { i: has('lungIrritated'), d: has('lungDamaged'), c: has('copd') };
    lungSync();
    if (!was.c && has('copd')) ctx.report('air.report.copd', null, 'bad');
    else if (!was.d && has('lungDamaged')) ctx.report('air.report.damaged', null, 'warn');
    else if (!was.i && has('lungIrritated')) ctx.report('air.report.irritated', null, 'warn');
    if (s.gas && s.gas.filter != null && now() >= s.gas.filter && s.gas.filter > now() - days * DAY) ctx.report('air.report.filter', null, 'warn');
    if (s.water != null && s.water < today() && s.water >= today() - days) ctx.report('air.report.water', null, 'info');
    s.dose = 0;
    sync(V);
  });

  LU.air = { RULE, target, local, maskOf, tapOdds, blocked, priceOf, buy, sync, breathe, isOutside, rand: null };
})(globalThis.LU);
