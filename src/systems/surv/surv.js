/* 감시망·드론 (사이버펑크 두 번째 묶음 24).
 *
 * 거리 카메라와 드론은 베일 시큐리티가 돌린다. 밖에 있는 동안(onTick) 지금 구역의 감시 밀도
 *   cover = 기업 중심가 0.9 · 상가 0.6 · 주거 0.35 · 버려진 구역 0.1 (베일이 도시 위탁 계약이면 ×1.3, 최대 1).
 * 얼굴 가림 hide = 방독면 maskOn 0.5 × 붓기 sculptSwelling 0.5 × 서류 사진과 다른 얼굴 faceMismatch 0.4 × 인식 방해 장비 jammerOn 0.25.
 * 얼굴 인식: 찍히면 곤란한 사람(수배 policeWanted, 형사가 의심하는 얼굴 recognized)은 시간당 0.25 × cover × hide로 찍힌다
 *   (6시간에 한 번까지). 수배면 social:tipoff { heat: 3 + 5 × 단계 }(경찰 주목), 의심받는 얼굴이면 surv:spotted { why: file }(신분 형사 의심 +3).
 * 동선 기록 trace 0~100(30일 시간 상수): 밖에서 시간당 cover × 가림(방독면·장비만) × 0.8,
 *   병원 등록 개조 cwTracked ×1.5, 사원 칩 corpChip ×2. 50 넘으면 profiled: 가게가 나를 알아보고 값을 올림
 *   (econ.priceMul 최대 ×1.1, 기분 −1). 시청(평일 9~17시)에서 기록 삭제 요청(£200 × 물가, 28일에 한 번): 70% 반으로, 30%는 거절(돈은 받음).
 * 인식 방해 장비: 야시장(LU Night Market 21~4시) "얼굴 가리개" 펼침, 적외선 모자(£250, 60일)·위장 화장(£60, 7일), 현금.
 *   밖에서 쓰고 있으면 jammerOn(인상 ×0.9). 기업 중심가에서는 드론이 장비를 잡아내 시간당 3%로 세운다:
 *   벌금 £150 surv:fine(법), 장비 압수 50%, 수배 중이면 경찰 주목 +10.
 * 이름을 바꾸면 동선 기록이 0으로. 연구소 안·길 위(onRoad)에서는 멈춤, lab:taken이면 장비를 잃음.
 * 자기 씨앗 s.rng(시험은 LU.surv.rand), 정산 npc(기록 잊힘), 기분 기억 surv:*, 동작·칸은 surv/actions.js. */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const has = (id) => LU.conditions.has(id);
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  const RULE = {
    cover: { tower: 0.9, market: 0.6, block: 0.35, waste: 0.1 },
    veil: 1.3,
    hide: { maskOn: 0.5, sculptSwelling: 0.5, faceMismatch: 0.4, jammerOn: 0.25 },
    spot: { rate: 0.25, cool: 360, heat: 3, perStage: 5 },
    trace: { rate: 0.8, tau: 30, tracked: 1.5, chip: 2, at: 50 },
    erase: { price: 20000, every: 28, ok: 0.7, cut: 0.5 },
    gear: {
      cap: { price: 25000, days: 60 },
      paint: { price: 6000, days: 7 },
    },
    drone: { rate: 0.03, fine: 15000, take: 0.5, heat: 10 },
    market: { place: 'LU Night Market', hours: [21, 4] },
    hall: 'Town Hall',
  };

  LU.conditions.define({ id: 'profiled', effects: [M('econ.priceMul', 1.1), A('mind.mood', -1)] });
  LU.conditions.define({ id: 'jammerOn', hidden: true, effects: [M('social.impression', 0.9)] });

  const st = () => LU.state.sys('surv');
  const now = () => LU.clock.now();
  const today = () => LU.state.core().day;
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const r1 = (x) => Math.round(x * 10) / 10;
  const inHours = (h, w) => (w[0] < w[1] ? h >= w[0] && h < w[1] : h >= w[0] || h < w[1]);

  function rand() {
    if (LU.surv && LU.surv.rand) return LU.surv.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x2c917b53) >>> 0;
    return LU.rng._next(s);
  }
  function fresh() {
    return { rng: null, trace: 0, gear: null, spotAt: -1e9, spotted: 0, fined: 0, erased: -1e9, notes: [] };
  }

  /* ---------- 감시 밀도·가림 ---------- */
  /** 지금 구역의 감시 밀도. 도시 구역 밖(숲·농장)은 0, 구역 상태가 없는 도시 구역은 상가 */
  function cover() {
    if (!has('patrol')) return 0;
    let c = RULE.cover.market;
    for (const z of ['tower', 'block', 'waste']) if (has('zone_' + z)) c = RULE.cover[z];
    if (has('contract_veil')) c *= RULE.veil;
    c *= LU.mod.value('surv.cover', 1); // 내 정보 팔기: 판 위치·얼굴 기록으로 더 잘 찍힘
    return clamp(c, 0, 1);
  }
  function hide(traceOnly) {
    let h = 1;
    for (const id of Object.keys(RULE.hide)) {
      if (traceOnly && id !== 'maskOn' && id !== 'jammerOn') continue;
      if (has(id)) h *= RULE.hide[id];
    }
    return h;
  }
  function isOutside(V) {
    V = vars(V);
    const w = LU.game.weather(V);
    return w ? !!w.outside : !!(V && V.outside);
  }
  const gearOn = () => {
    const s = st();
    return !!(s && s.gear && s.gear.until > now());
  };
  /** 밖에 있으면 장비를 쓴다 */
  function sync(V) {
    const s = st();
    if (!s) return;
    if (s.gear && s.gear.until <= now()) s.gear = null;
    const on = gearOn() && isOutside(V);
    if (on) LU.conditions.apply('jammerOn', { severity: 1, src: 'surv' });
    else if (has('jammerOn')) LU.conditions.remove('jammerOn');
    if (s.trace >= RULE.trace.at) LU.conditions.apply('profiled', { severity: clamp((s.trace - RULE.trace.at) / (100 - RULE.trace.at), 0.1, 1), src: 'surv' });
    else if (has('profiled')) LU.conditions.remove('profiled');
  }

  function note(s, key, vars) {
    if (!Array.isArray(s.notes)) s.notes = [];
    if (s.notes.length < 6) s.notes.push({ key, vars: vars || {} });
  }

  /* ---------- 시간이 흐름 ---------- */
  function onTick(minutes, c) {
    const s = c.state;
    if (!s || has('inLab') || has('onRoad') || has('atSea')) return;
    const V = c.vars;
    sync(V);
    if (!isOutside(V) || minutes <= 0) return;
    const hours = minutes / 60;
    const cv = cover();
    if (cv <= 0) return;
    // 동선 기록
    const T = RULE.trace;
    let gain = cv * hide(true) * T.rate * hours;
    if (has('cwTracked')) gain *= T.tracked;
    if (has('corpChip')) gain *= T.chip;
    s.trace = r1(clamp(s.trace + gain, 0, 100));
    // 얼굴 인식
    const t = now();
    const wanted = LU.conditions.get('policeWanted');
    const file = has('recognized');
    if ((wanted || file) && t - s.spotAt >= RULE.spot.cool) {
      const p = 1 - Math.pow(1 - clamp(RULE.spot.rate * cv * hide(false), 0, 1), hours);
      if (rand() < p) {
        s.spotAt = t;
        s.spotted += 1;
        if (wanted) {
          const stage = Math.round((wanted.severity || 0) * 5);
          LU.events.emit('social:tipoff', { heat: RULE.spot.heat + RULE.spot.perStage * stage });
        }
        LU.events.emit('surv:spotted', { why: file ? 'file' : 'wanted', wanted: !!wanted });
        note(s, file ? 'surv.report.spottedFile' : 'surv.report.spotted');
      }
    }
    // 기업 중심가 드론이 장비를 잡아냄
    if (gearOn() && has('zone_tower')) {
      const D = RULE.drone;
      if (rand() < 1 - Math.pow(1 - D.rate, hours)) {
        s.fined += 1;
        LU.events.emit('surv:fine', { amount: D.fine, why: 'surv_jammer' });
        if (wanted) LU.events.emit('social:tipoff', { heat: D.heat });
        const taken = rand() < D.take;
        if (taken) s.gear = null;
        LU.events.emit('surv:droned', { taken });
        note(s, taken ? 'surv.report.dronedTaken' : 'surv.report.droned', { amount: LU.game.money(D.fine) });
      }
    }
    sync(V);
  }

  /* ---------- 장비 ---------- */
  function gearBlocked(kind, V, hour) {
    const s = st();
    if (!s || has('inLab')) return 'surv.why.lab';
    if (hour != null && !inHours(hour, RULE.market.hours)) return 'surv.why.closed';
    const g = RULE.gear[kind];
    if (!g) return 'surv.why.lab';
    const cash = Math.max(0, Number((vars(V) || {}).money) || 0);
    return cash < g.price ? 'undying.cashOnly' : null;
  }
  function buy(kind, V, hour) {
    if (gearBlocked(kind, V, hour)) return 0;
    const s = st();
    const g = RULE.gear[kind];
    LU.game.add('money', -g.price, vars(V));
    const base = s.gear && s.gear.until > now() ? s.gear.until : now();
    s.gear = { kind, until: Math.max(base, now()) + g.days * DAY };
    sync(V);
    return g.price;
  }

  /* ---------- 기록 삭제 요청 ---------- */
  function eraseBlocked(V, nowInfo) {
    const s = st();
    if (!s || has('inLab')) return 'surv.why.lab';
    if (nowInfo && (nowInfo.weekDay < 2 || nowInfo.weekDay > 6 || nowInfo.hour < 9 || nowInfo.hour >= 17)) return 'surv.why.hall';
    if (today() - s.erased < RULE.erase.every) return 'surv.why.erased';
    if (s.trace < 5) return 'surv.why.clean';
    return LU.pay.canPay(LU.pay.price(RULE.erase.price), vars(V)) ? null : 'econ.notEnough';
  }
  function erase(V, nowInfo) {
    if (eraseBlocked(V, nowInfo)) return null;
    const s = st();
    const price = LU.pay.price(RULE.erase.price);
    if (!LU.pay.charge(price, vars(V), 'surv')) return null;
    s.erased = today();
    const ok = rand() < RULE.erase.ok;
    const before = s.trace;
    if (ok) s.trace = r1(s.trace * RULE.erase.cut);
    sync(V);
    return { ok, price, cut: r1(before - s.trace) };
  }

  /* ---------- 듣기 ---------- */
  LU.events.on('identity:changed', () => {
    const s = st();
    if (!s) return;
    s.trace = 0;
    sync();
  });
  LU.events.on('lab:taken', () => {
    const s = st();
    if (!s) return;
    s.gear = null;
    sync();
  });

  LU.registerSystem({ id: 'surv', init: fresh, onTick });

  LU.settle.on('npc', (ctx) => {
    const s = st();
    if (!s) return;
    s.trace = r1(s.trace * Math.exp(-ctx.days / RULE.trace.tau));
    for (const n of s.notes || []) ctx.report(n.key, n.vars, 'bad');
    s.notes = [];
    sync();
  });

  LU.surv = { RULE, cover, hide, sync, gearOn, gearBlocked, buy, eraseBlocked, erase, inHours, rand: null };
})(globalThis.LU);
