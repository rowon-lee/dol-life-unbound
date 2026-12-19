/* 고철장 뒤지기와 부품 재조립(사이버펑크 세 번째 묶음 29).
 *
 * 공장 골목(평소 갈래 확인 Bus Station Back Entrance) 뒤 고철장 "고철장" 펼침.
 *   낮(7~19시): 입장료 £5 현금, 2시간, 하루 한 번. 고철 3~10kg, 회로판 35%, 서보 15%, 개조 코어 2%.
 *   밤(20~5시): 담을 넘음, 2시간, 하루 한 번, 법 law:offense(why scrap_trespass, 잡히면 찾은 것을 잃음). 찾는 양 ×1.6,
 *     코어 6%, 개 14%(body:hurt { src: scrap }), 4%로 버려진 시체(개조가 붙어 있으면 70%) → 그 자리에서 뜯기(코어 +1, 출처가 걸리는 코어 hot,
 *     원본 트라우마 +60, scrap:stripped) 또는 신고(30% 의심 social:tipoff heat 5). 시체는 그날 밤까지만.
 *   뒤질 때마다 베임 6%(밤 ×1.5) → body:hurt, 그 가운데 25%는 파상풍균 scrap:cut { infect } → 의료 감염.
 * 넘기기: 고철장(낮) 고철 kg당 £0.5·회로판 £12, 야시장(LU Night Market 21~4시) 회로판 £20·서보 £45·코어 £350(현금).
 *   hot 코어는 팔 때마다 아르겐트 일련번호 corp:crossed { corp: argent, heat: 5 }, 20% social:tipoff { heat: 15 }.
 * 재조립(집, 가방에 공구함 item:use toolbox, 1시간): 될 확률 = 로지스틱((솜씨 − 어려움) / 10), 솜씨 = 10 × 기술자 등급(role:rank) + 5.
 *   서보 만들기(회로판 3·고철 4kg, 어려움 0) / 내 개조 손보기(서보 1·회로판 2, 20, cyber:mend { cut: 0.6 } 질의 → 가장 닳은 개조,
 *   실패면 fail → 닳음 +0.2) / 내 차 손보기(서보 2·고철 8kg, 10, vehicle:mend { add: 20, max: 85 }) /
 *   시술소 부품(코어 1·서보 1, 25, ripper:stock { n: 2, bad } — 실패하면 불량 부품 둘, 시술소를 차렸을 때만).
 *   scrap:built { kind, ok } → 역할 기술자 경험. 고철은 30kg까지만 쌓아 둔다.
 * 연구소에 끌려가면 모은 것을 잃음. 자기 씨앗 s.rng(시험은 LU.scrap.rand). */
(function (LU) {
  'use strict';

  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const logistic = (x) => 1 / (1 + Math.exp(-x));

  const RULE = {
    place: 'Industrial Alleyways',
    check: 'Bus Station Back Entrance',
    day: { hours: [7, 19], fee: 500, minutes: 120 },
    night: { hours: [20, 5], minutes: 120, mul: 1.6, crime: { base: 0.08, pts: 8, caughtPts: 25, crime: 'petty', why: 'scrap_trespass' } },
    find: { kg: [3, 10], board: 0.35, servo: 0.15, core: 0.02, nightCore: 0.06 },
    dog: 0.14,
    cut: { odds: 0.06, night: 1.5, infect: 0.25 },
    body: { odds: 0.04, core: 0.7, trauma: 60, tip: 0.3, heat: 5 },
    maxKg: 30,
    sell: { yard: { kg: 50, board: 1200 }, market: { board: 2000, servo: 4500, core: 35000 }, hot: { corp: 5, tip: 0.2, heat: 15 } },
    market: { place: 'LU Night Market', hours: [21, 4] },
    build: {
      servo: { need: { board: 3, kg: 4 }, diff: 0 },
      ware: { need: { servo: 1, board: 2 }, diff: 20, cut: 0.6, fail: 0.2 },
      car: { need: { servo: 2, kg: 8 }, diff: 10, add: 20, max: 85 },
      ripper: { need: { core: 1, servo: 1 }, diff: 25, n: 2 },
    },
    minutes: 60,
    skill: { tech: 10, base: 5, scale: 10 },
  };

  const st = () => LU.state.sys('scrap');
  const today = () => LU.state.core().day;
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);
  const has = (id) => LU.conditions.has(id);

  function rand() {
    if (LU.scrap && LU.scrap.rand) return LU.scrap.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x5c7a9b11) >>> 0;
    return LU.rng._next(s);
  }
  const randInt = (a, b) => a + Math.floor(rand() * (b - a + 1));

  function fresh() {
    return { rng: null, kg: 0, board: 0, servo: 0, core: 0, hot: 0, went: null, body: null, built: 0, finds: 0 };
  }

  const inHours = (h, [a, b]) => (a <= b ? h >= a && h < b : h >= a || h < b);
  const isNight = (h) => inHours(h, RULE.night.hours);
  const isDay = (h) => inHours(h, RULE.day.hours);
  /** 그날(밤이면 자정 넘어도 전날) */
  const dayOf = (now) => {
    const d = now && typeof now.day === 'number' ? now.day : today();
    return now && now.hour < 12 && isNight(now.hour) ? d - 1 : d;
  };

  function rank(id) {
    const q = { id, rank: 0 };
    LU.events.emit('role:rank', q);
    return q.rank || 0;
  }
  const cash = (V) => Number(V && V.money) || 0;

  function goBlocked(V, now) {
    const s = st();
    if (!s || has('inLab')) return 'scrap.why.lab';
    const h = now.hour;
    if (!isDay(h) && !isNight(h)) return 'scrap.why.hours';
    if (s.went === dayOf(now)) return 'scrap.why.today';
    if (isDay(h) && cash(V) < LU.pay.price(RULE.day.fee)) return 'undying.cashOnly';
    return null;
  }

  /** 찾은 것: { kg, board, servo, core } */
  function haul(night) {
    const F = RULE.find;
    const mul = night ? RULE.night.mul : 1;
    const got = { kg: Math.round(randInt(F.kg[0], F.kg[1]) * mul), board: 0, servo: 0, core: 0 };
    for (let i = 0; i < (night ? 2 : 1); i++) {
      if (rand() < F.board) got.board += 1;
      if (rand() < F.servo) got.servo += 1;
    }
    if (rand() < (night ? F.nightCore : F.core)) got.core += 1;
    return got;
  }
  function keep(got) {
    const s = st();
    s.kg = Math.min(RULE.maxKg, s.kg + got.kg);
    s.board += got.board;
    s.servo += got.servo;
    s.core += got.core;
    s.finds += 1;
  }
  function foundText(got) {
    const parts = [LU.t('scrap.got.kg', { n: got.kg })];
    if (got.board) parts.push(LU.t('scrap.got.board', { n: got.board }));
    if (got.servo) parts.push(LU.t('scrap.got.servo', { n: got.servo }));
    if (got.core) parts.push(LU.t('scrap.got.core', { n: got.core }));
    return parts.join(', ');
  }

  /** 다칠 수 있다(베임·개). lines에 줄을 더한다 */
  function hazards(night, lines) {
    const C = RULE.cut;
    if (night && rand() < RULE.dog) {
      lines.push({ key: 'scrap.line.dog' });
      LU.events.emit('body:hurt', { kinds: { cut: 2, bruise: 1, sprain: 0.5 }, part: 'legL', src: 'scrap' });
    }
    if (rand() < C.odds * (night ? C.night : 1)) {
      const infect = rand() < C.infect;
      lines.push({ key: 'scrap.line.cut' });
      LU.events.emit('body:hurt', { kinds: { cut: 1 }, part: 'armR', src: 'scrap' });
      LU.events.emit('scrap:cut', { infect });
    }
  }

  /** 뒤지기 → { night, got, lines, caught, scene } | null */
  function scavenge(V, now) {
    const s = st();
    V = vars(V);
    if (goBlocked(V, now)) return null;
    const night = isNight(now.hour);
    s.went = dayOf(now);
    const lines = [];
    if (!night) {
      LU.game.add('money', -LU.pay.price(RULE.day.fee), V);
      const got = haul(false);
      keep(got);
      lines.push({ key: 'scrap.line.day', vars: { got: foundText(got) } });
      hazards(false, lines);
      LU.events.emit('scrap:found', { night: false, core: got.core });
      return { night: false, got, lines, caught: false };
    }
    const C = RULE.night.crime;
    const e = {
      V, base: C.base, price: 0, pts: C.pts, caughtPts: C.caughtPts, crime: C.crime, why: C.why, serious: false,
      title: 'scrap.scene', okKey: 'scrap.line.night', okVars: { got: '' }, caughtKey: 'scrap.line.caught', warnBrokeKey: 'scrap.warn',
      back: RULE.place, exitLabel: 'scrap.exit', result: null,
    };
    LU.events.emit('law:offense', e);
    const r = e.result || { caught: false };
    if (r.caught) return { night: true, got: null, lines, caught: true, scene: true };
    const got = haul(true);
    keep(got);
    lines.push({ key: 'scrap.line.night', vars: { got: foundText(got) } });
    hazards(true, lines);
    if (rand() < RULE.body.odds) {
      s.body = { day: s.went, core: rand() < RULE.body.core };
      lines.push({ key: s.body.core ? 'scrap.line.bodyWare' : 'scrap.line.body' });
    }
    LU.events.emit('scrap:found', { night: true, core: got.core });
    LU.events.emit('law:scene', { title: 'scrap.scene', lines, exits: [{ label: 'scrap.exit', to: RULE.place, minutes: 1 }] });
    return { night: true, got, lines, caught: false, scene: true };
  }

  /** 지금 볼 수 있는 시체 */
  function bodyHere(now) {
    const s = st();
    return s && s.body && s.body.day === dayOf(now) && isNight(now.hour) ? s.body : null;
  }
  /** 시체에서 개조를 뜯는다 */
  function strip(V, now) {
    const s = st();
    V = vars(V);
    const b = bodyHere(now);
    if (!b || !b.core) return null;
    s.body = null;
    s.core += 1;
    s.hot += 1;
    if (V && V.statFreeze !== true) LU.game.add('trauma', RULE.body.trauma, V);
    LU.events.emit('scrap:stripped', {});
    return { core: 1 };
  }
  /** 신고한다 */
  function report(V, now) {
    const s = st();
    if (!bodyHere(now)) return null;
    s.body = null;
    const suspect = rand() < RULE.body.tip;
    if (suspect) LU.events.emit('social:tipoff', { heat: RULE.body.heat, who: 'scrap' });
    LU.events.emit('scrap:reported', { suspect });
    return { suspect };
  }

  /* ---------- 넘기기 ---------- */
  function yardOffer() {
    const s = st();
    const Y = RULE.sell.yard;
    return LU.pay.price(s.kg * Y.kg + s.board * Y.board);
  }
  function sellYard(V, now) {
    const s = st();
    V = vars(V);
    if (!isDay(now.hour)) return null;
    const pay = yardOffer();
    if (pay <= 0) return null;
    const out = { pay, kg: s.kg, board: s.board };
    s.kg = 0;
    s.board = 0;
    LU.game.add('money', pay, V);
    return out;
  }
  function marketOffer() {
    const s = st();
    const M = RULE.sell.market;
    return LU.pay.price(s.board * M.board + s.servo * M.servo + s.core * M.core);
  }
  function sellMarket(V, now) {
    const s = st();
    V = vars(V);
    if (!inHours(now.hour, RULE.market.hours)) return null;
    const pay = marketOffer();
    if (pay <= 0) return null;
    const H = RULE.sell.hot;
    const out = { pay, hot: s.hot, tipped: false };
    for (let i = 0; i < s.hot; i++) {
      LU.events.emit('corp:crossed', { corp: 'argent', heat: H.corp });
      if (!out.tipped && rand() < H.tip) out.tipped = true;
    }
    if (out.tipped) LU.events.emit('social:tipoff', { heat: H.heat, who: 'scrap' });
    s.board = 0;
    s.servo = 0;
    s.core = 0;
    s.hot = 0;
    LU.game.add('money', pay, V);
    return out;
  }

  /* ---------- 재조립 ---------- */
  function skill() {
    const K = RULE.skill;
    return K.tech * rank('tech') + K.base;
  }
  function odds(kind) {
    return clamp(logistic((skill() - RULE.build[kind].diff) / RULE.skill.scale), 0.05, 0.97);
  }
  function enough(need) {
    const s = st();
    return Object.keys(need).every((k) => (s[k] || 0) >= need[k]);
  }
  function toolbox(dry) {
    const q = { k: 'toolbox', dry: !!dry };
    LU.events.emit('item:use', q);
    return !!q.done;
  }
  function buildBlocked(kind) {
    const s = st();
    const B = RULE.build[kind];
    if (!s || !B || has('inLab')) return 'scrap.why.lab';
    if (kind === 'ripper') {
      const q = { dry: true };
      LU.events.emit('ripper:stock', q);
      if (!q.done) return 'scrap.why.noRipper';
    }
    if (!toolbox(true)) return 'scrap.why.toolbox';
    if (!enough(B.need)) return 'scrap.why.parts';
    if (kind === 'ware') {
      const q = { dry: true };
      LU.events.emit('cyber:mend', q);
      if (!q.id) return 'scrap.why.noWare';
    }
    if (kind === 'car') {
      const q = { dry: true, max: B.max };
      LU.events.emit('vehicle:mend', q);
      if (!q.done) return 'scrap.why.noCar';
    }
    return null;
  }
  /** 만든다 → { kind, ok, ware? } | null */
  function build(kind) {
    const s = st();
    if (buildBlocked(kind)) return null;
    const B = RULE.build[kind];
    toolbox(false);
    for (const k of Object.keys(B.need)) s[k] -= B.need[k];
    if (kind === 'ripper' && s.hot > s.core) s.hot = s.core;
    const ok = rand() < odds(kind);
    const out = { kind, ok };
    if (kind === 'servo' && ok) s.servo += 1;
    if (kind === 'ware') {
      const q = { cut: ok ? B.cut : 0, fail: ok ? 0 : B.fail };
      LU.events.emit('cyber:mend', q);
      out.ware = q.id;
    }
    if (kind === 'car' && ok) LU.events.emit('vehicle:mend', { add: B.add, max: B.max });
    if (kind === 'ripper') LU.events.emit('ripper:stock', { n: B.n, bad: ok ? 0 : B.n });
    s.built += 1;
    LU.events.emit('scrap:built', { kind, ok });
    return out;
  }

  LU.registerSystem({ id: 'scrap', init: fresh });

  LU.events.on('lab:taken', () => {
    try {
      const s = st();
      if (!s) return;
      Object.assign(s, { kg: 0, board: 0, servo: 0, core: 0, hot: 0, body: null });
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });

  LU.scrap = { RULE, goBlocked, scavenge, bodyHere, strip, report, yardOffer, sellYard, marketOffer, sellMarket, skill, odds, buildBlocked, build, isDay, isNight, inHours, rand: null };
})(globalThis.LU);
