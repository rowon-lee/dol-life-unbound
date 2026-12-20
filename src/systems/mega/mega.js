/* 메가빌딩 공동주택(사이버펑크 세 번째 묶음 31).
 *
 * 주거의 집 mega(스타피시 거리 바닷가, 80층)에 사는 동안만 돈다. 사는지는 housing:where 질의의 type으로 안다.
 *   층       들어갈 때 5~80층 중 하나(s.floor). 이사 나가면 지운다.
 *   승강기   날마다 4%(볼타 위탁 contract_volta ×2)로 1~5일 멈춤(liftDown). 멈춘 동안 집에 들어설 때마다 계단으로 올라가
 *            피로 +층 × 6, 스트레스 +층 × 2(이웃이면 짐을 나눠 들어 반).
 *   정전·단수 날마다 3%(볼타 위탁 ×2)로 1~3일 megaOutage(기분 −3·위생 ×1.3·스트레스 +1/시간).
 *   로비 스캐너 들어설 때 수배 3단계 이상(policeWanted 0.6)이면 25%(이웃이면 반)로 social:tipoff { heat: 10 } — 6시간에 한 번.
 *   이웃     층 사람들과의 사이 nb 0~100(180일 시간 상수로 빠짐, 이웃이면 안 빠짐):
 *            복도에서 어울리기(1시간, 하루 한 번, 스트레스 −150, +3, 혼자 힘으로는 30까지)·공동 부엌 밥 나누기(30분, 하루 한 번, £5,
 *            food:consumed, +2, 30까지)·야간 층 순찰(사이 15부터, 22~2시, 2시간, 3일에 한 번, +6, 12% 몸싸움 body:hurt { src: mega }).
 *            40 위면 megaKin(기분 +3·social.lonely ×0.8·city.mug ×0.8).
 *   건물 일  정산 npc에서: 이웃 죽음(0.4%, 며칠 뒤 발견, 사이 20 위면 원본 트라우마 +30, mega:death)·층 패거리 점거(0.3%, 30~60일
 *            megaGangFloor, 날마다 1/7로 복도 통행세 현금 £10 LU.pay.lose, 이웃이면 안 냄)·관리비 인상(0.3%, mega:feeHike ×1.2 → 주거)·
 *            재개발 퇴거 통보(0.05%, mega:condemned → 주거가 28일 뒤 내보냄, 위약금 없음).
 * 자기 씨앗 s.rng(시험은 LU.mega.rand). 연구소 안·길 위에서는 멈춤. */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const r1 = (x) => Math.round(x * 10) / 10;
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  const HOMES = ['LU Home', 'LU Home Bed', 'LU Home Sleep'];
  const RULE = {
    floors: [5, 80],
    lift: { odds: 0.04, days: [1, 5], volta: 2, tired: 6, stress: 2, kin: 0.5 },
    outage: { odds: 0.03, days: [1, 3], volta: 2 },
    scan: { odds: 0.25, kin: 0.5, at: 0.6, heat: 10, cool: 360 },
    nb: { tau: 180, solo: 30, kin: 40 },
    hang: { minutes: 60, add: 3, stress: 150 },
    meal: { minutes: 30, add: 2, price: 500, hunger: 700, diet: 0.3 },
    patrol: { minutes: 120, need: 15, hours: [22, 2], every: 3, add: 6, fight: 0.12 },
    death: { odds: 0.004, trauma: 30, near: 20 },
    gang: { odds: 0.003, days: [30, 60], toll: 1000, every: 7 },
    hike: { odds: 0.003, mul: 1.2 },
    condemn: { odds: 0.0005, days: 28 },
  };

  LU.conditions.define({ id: 'liftDown', effects: [A('mind.mood', -2)] });
  LU.conditions.define({ id: 'megaOutage', effects: [A('mind.mood', -3), M('need.hygieneRate', 1.3), A('mind.stressPerHour', 1)] });
  LU.conditions.define({ id: 'megaGangFloor', effects: [A('mind.mood', -3)] });
  LU.conditions.define({ id: 'megaKin', effects: [A('mind.mood', 3), M('social.lonely', 0.8), M('city.mug', 0.8)] });

  const st = () => LU.state.sys('mega');
  const today = () => LU.state.core().day;
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);
  const has = (id) => LU.conditions.has(id);

  function rand() {
    if (LU.mega && LU.mega.rand) return LU.mega.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x3e6ab1d6) >>> 0;
    return LU.rng._next(s);
  }
  const between = (a, b) => a + Math.floor(rand() * (b - a + 1));

  function fresh() {
    return { rng: null, floor: 0, inside: false, scanAt: -99999, nb: 0, hang: -1, meal: -1, patrol: -99, gangUntil: null, deaths: 0, climbs: 0 };
  }

  /** 메가빌딩에 사는지 */
  function livesHere() {
    const q = {};
    LU.events.emit('housing:where', q);
    return q.type === 'mega';
  }
  const kin = () => has('megaKin');
  const paused = () => has('inLab') || has('onRoad') || has('atSea');

  function sync() {
    const s = st();
    if (!s) return;
    if (s.nb >= RULE.nb.kin && s.floor) LU.conditions.apply('megaKin', { severity: 1, src: 'mega' });
    else if (has('megaKin')) LU.conditions.remove('megaKin');
  }

  function leave() {
    const s = st();
    s.floor = 0;
    s.inside = false;
    s.gangUntil = null;
    for (const id of ['liftDown', 'megaOutage', 'megaGangFloor', 'megaKin']) if (has(id)) LU.conditions.remove(id);
  }

  /** 집에 들어선다: 계단과 로비 스캐너 → 결과 줄들 */
  function arrive(V) {
    const s = st();
    V = vars(V);
    const notes = [];
    s.inside = true;
    if (has('liftDown') && s.floor) {
      const L = RULE.lift;
      const m = kin() ? L.kin : 1;
      LU.game.add('tiredness', Math.round(s.floor * L.tired * m), V);
      LU.game.add('stress', Math.round(s.floor * L.stress * m), V);
      s.climbs += 1;
      notes.push({ key: kin() ? 'mega.note.climbKin' : 'mega.note.climb', vars: { floor: s.floor } });
    }
    const w = LU.conditions.get('policeWanted');
    const t = LU.clock.now();
    if (w && w.severity >= RULE.scan.at && t - s.scanAt >= RULE.scan.cool) {
      s.scanAt = t;
      if (rand() < RULE.scan.odds * (kin() ? RULE.scan.kin : 1)) {
        LU.events.emit('social:tipoff', { heat: RULE.scan.heat, why: 'mega' });
        notes.push({ key: 'mega.note.scanned', vars: {} });
      }
    }
    s.notes = (s.notes || []).concat(notes);
    return notes;
  }

  function onTick(minutes, c) {
    const s = c.state;
    if (!s || paused()) return;
    if (!s.floor) return;
    const p = LU.actions.passage();
    if (p == null) return;
    const home = HOMES.indexOf(p) >= 0;
    if (home && !s.inside) arrive(c.vars);
    else if (!home) s.inside = false;
  }

  /* ---------- 이웃 ---------- */
  function hangBlocked() {
    const s = st();
    if (!s || !s.floor || paused()) return 'mega.why.none';
    if (s.hang === today()) return 'mega.why.today';
    return null;
  }
  function hang(V) {
    if (hangBlocked()) return null;
    const s = st();
    s.hang = today();
    LU.game.add('stress', -RULE.hang.stress, vars(V));
    const before = s.nb;
    s.nb = r1(Math.max(s.nb, Math.min(RULE.nb.solo, s.nb + RULE.hang.add)));
    sync();
    LU.events.emit('mega:hung', {});
    return { gain: r1(s.nb - before) };
  }
  function mealBlocked(V) {
    const s = st();
    if (!s || !s.floor || paused()) return 'mega.why.none';
    if (s.meal === today()) return 'mega.why.today';
    return LU.pay.canPay(LU.pay.price(RULE.meal.price), vars(V)) ? null : 'econ.notEnough';
  }
  function meal(V) {
    V = vars(V);
    if (mealBlocked(V)) return null;
    const p = LU.pay.price(RULE.meal.price);
    if (!LU.pay.charge(p, V, 'mega')) return null;
    const s = st();
    s.meal = today();
    LU.events.emit('food:consumed', { V, hunger: RULE.meal.hunger, diet: RULE.meal.diet });
    s.nb = r1(Math.max(s.nb, Math.min(RULE.nb.solo, s.nb + RULE.meal.add)));
    sync();
    return { price: p };
  }
  const inHours = (h, [a, b]) => (a < b ? h >= a && h < b : h >= a || h < b);
  /** 순찰 날: 자정 넘으면 전날 밤 */
  const nightOf = (now) => (now.hour < 12 ? now.day - 1 : now.day);
  function patrolBlocked(now) {
    const s = st();
    if (!s || !s.floor || paused()) return 'mega.why.none';
    if (s.nb < RULE.patrol.need) return 'mega.why.trust';
    if (now && !inHours(now.hour, RULE.patrol.hours)) return 'mega.why.night';
    if (now && nightOf(now) - s.patrol < RULE.patrol.every) return 'mega.why.patrolled';
    return null;
  }
  function patrol(V, now) {
    if (patrolBlocked(now)) return null;
    const s = st();
    s.patrol = nightOf(now);
    s.nb = r1(clamp(s.nb + RULE.patrol.add, 0, 100));
    const fight = rand() < RULE.patrol.fight;
    if (fight) LU.events.emit('body:hurt', { kinds: ['bruise'], part: 'head', src: 'mega' });
    sync();
    LU.events.emit('mega:patrolled', { fight });
    return { fight };
  }

  LU.registerSystem({ id: 'mega', init: fresh, onTick });

  LU.settle.on('npc', (ctx) => {
    const s = st();
    if (!s) return;
    const here = livesHere();
    if (!here) {
      if (s.floor) leave();
      return;
    }
    if (!s.floor) s.floor = between(RULE.floors[0], RULE.floors[1]);
    for (const n of s.notes || []) ctx.report(n.key, n.vars, 'bad');
    s.notes = [];
    if (paused()) return;
    const days = Math.max(0, ctx.days);
    if (!days) return;
    const V = vars(ctx.V);
    const k = kin();
    if (!k) s.nb = r1(s.nb * Math.exp(-days / RULE.nb.tau));
    const chance = (p) => rand() < 1 - Math.pow(1 - Math.min(1, p), days);
    const volta = has('contract_volta');
    const now = LU.clock.now();
    // 승강기
    const L = RULE.lift;
    if (!has('liftDown') && chance(L.odds * (volta ? L.volta : 1))) {
      const d = between(L.days[0], L.days[1]);
      LU.conditions.apply('liftDown', { severity: 1, src: 'mega', until: now + d * DAY });
      ctx.report('mega.report.lift', { days: d, floor: s.floor }, 'bad');
    }
    // 정전·단수
    const O = RULE.outage;
    if (!has('megaOutage') && chance(O.odds * (volta ? O.volta : 1))) {
      const d = between(O.days[0], O.days[1]);
      LU.conditions.apply('megaOutage', { severity: 1, src: 'mega', until: now + d * DAY });
      ctx.report('mega.report.outage', { days: d }, 'bad');
    }
    // 이웃 죽음
    if (chance(RULE.death.odds)) {
      s.deaths += 1;
      const near = s.nb >= RULE.death.near;
      if (near) LU.game.add('trauma', RULE.death.trauma, V);
      LU.events.emit('mega:death', { near });
      ctx.report(near ? 'mega.report.deathNear' : 'mega.report.death', { floor: s.floor }, 'bad');
    }
    // 층 패거리
    const G = RULE.gang;
    if (s.gangUntil != null && today() >= s.gangUntil) {
      s.gangUntil = null;
      if (has('megaGangFloor')) LU.conditions.remove('megaGangFloor');
      ctx.report('mega.report.gangGone', {}, 'info');
    } else if (s.gangUntil == null && chance(G.odds)) {
      s.gangUntil = today() + between(G.days[0], G.days[1]);
      LU.conditions.apply('megaGangFloor', { severity: 1, src: 'mega' });
      ctx.report('mega.report.gang', {}, 'bad');
    } else if (s.gangUntil != null && !k) {
      const tolls = Math.min(days, 30);
      let lost = 0;
      for (let i = 0; i < tolls; i++) if (rand() < 1 / G.every) lost += LU.pay.lose(LU.pay.price(G.toll), V, 'mega') || 0;
      if (lost > 0) ctx.report('mega.report.toll', { lost: LU.game.money(lost) }, 'bad');
    }
    // 관리비 인상
    if (chance(RULE.hike.odds)) {
      const e = { mul: RULE.hike.mul };
      LU.events.emit('mega:feeHike', e);
      if (e.fee) ctx.report('mega.report.hike', { fee: LU.game.money(e.fee) }, 'warn');
    }
    // 재개발 퇴거 통보
    if (chance(RULE.condemn.odds)) {
      const e = { days: RULE.condemn.days };
      LU.events.emit('mega:condemned', e);
      if (e.date != null) {
        ctx.report('mega.report.condemned', { date: LU.clock.dateText(e.date) }, 'warn');
        LU.events.emit('news:item', { key: 'news.mega.condemned', vars: {}, w: 1 });
      }
    }
    sync();
  });

  LU.events.on('housing:moved', (e) => {
    const s = st();
    if (!s) return;
    if (e && e.type === 'mega') {
      if (!s.floor) s.floor = between(RULE.floors[0], RULE.floors[1]);
      s.inside = false;
    } else if (s.floor) leave();
  });

  LU.mega = { RULE, HOMES, livesHere, arrive, hangBlocked, hang, mealBlocked, meal, patrolBlocked, patrol, inHours, rand: null };
})(globalThis.LU);
