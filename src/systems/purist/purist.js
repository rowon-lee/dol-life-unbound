/* 개조 거부 공동체(사이버펑크 네 번째 묶음 40).
 *
 * 도무스 거리(평소 갈래 확인 Orphanage) 낡은 연립 마당에 "맨몸회"가 모인다. 몸에 개조를 넣지 않고 산다.
 * 기본 의수족(잃은 팔다리를 메우는 것)은 받아 주지만 cyber:count 질의의 full 개조는 안 된다.
 *   10~21시 "맨몸회 마당" 펼침:
 *     모임(18~21시, 1시간, 하루 한 번): 스트레스 −200, purist:meeting { hum } → 개조가 인간성을 되돌림(개조가 있으면 3, 없으면 1),
 *       믿음 trust +3(개조가 있으면 +1, 25까지만).
 *     공동 식사(11~14·18~20시, 30분, 하루 한 번, 믿음 10 또는 식구): food:consumed 배고픔 800·식단 0.6, 공짜, +1.
 *     텃밭 일(10~17시, 3시간, 하루 한 번, 믿음 10): 현금 £25 × 물가, 피로 +200, +3.
 *     개조 떼어 내기(믿음 15, 개조마다, 3시간, 공짜): cyber:strip 질의 → 개조가 떼어 냄(잘린 자리·환상통·구독 계약은 남음),
 *       25%로 감염 cyber:surgery { infect } → 의료, +8.
 *     가입(믿음 40, full 개조 0, 녹슨 턱 친구 gangAlly_jaw가 아니어야): 식구 puristKin(기분 +3·social.lonely ×0.8·career.hire −0.05), 믿음이 안 빠짐.
 *     떠나기.
 *   식구가 full 개조를 넣으면(cyber:installed, basic 아님) 쫓겨남: puristCast 365일(기분 −4), 믿음 0, 그동안 못 돌아옴.
 *   식구가 아닌데 넣으면 믿음 −15.
 *   식구는 날마다 0.4%로 베일 시큐리티가 마당을 덮침(purist:raided, 신문): 30% body:hurt { bruise, src: purist }.
 *   식구가 아니면 믿음이 180일 시간 상수로 빠짐(정산 npc). 이름을 바꾸면 믿음 절반(식구는 얼굴을 알아서 그대로).
 * 자기 씨앗 s.rng(시험은 LU.purist.rand). */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  const RULE = {
    place: 'Domus Street',
    check: 'Orphanage',
    hours: [10, 21],
    meet: { hours: [18, 21], minutes: 60, stress: 200, hum: 3, humBare: 1, gain: 3, gainWired: 1, capWired: 25 },
    meal: { hours: [[11, 14], [18, 20]], minutes: 30, need: 10, hunger: 800, diet: 0.6, gain: 1 },
    farm: { hours: [10, 17], minutes: 180, need: 10, pay: 2500, tired: 200, gain: 3 },
    strip: { need: 15, minutes: 180, infect: 0.25, gain: 8 },
    join: 40,
    cast: 365,
    wiredPenalty: 15,
    raid: { odds: 0.004, hurt: 0.3 },
    tau: 180,
  };

  LU.conditions.define({ id: 'puristKin', effects: [A('mind.mood', 3), M('social.lonely', 0.8), A('career.hire', -0.05)] });
  LU.conditions.define({ id: 'puristCast', effects: [A('mind.mood', -4)] });

  const st = () => LU.state.sys('purist');
  const today = () => LU.state.core().day;
  const now = () => (LU.clock && LU.clock.now ? LU.clock.now() : 0);
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);
  const has = (id) => LU.conditions.has(id);
  const inHours = (h, [a, b]) => (a <= b ? h >= a && h < b : h >= a || h < b);

  function rand() {
    if (LU.purist && LU.purist.rand) return LU.purist.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x0b4e0b0d) >>> 0;
    return LU.rng._next(s);
  }

  function fresh() {
    return { rng: null, trust: 0, member: false, cast: null, did: {}, raids: 0, stripped: 0 };
  }

  function wired() {
    const q = { n: 0, ids: [] };
    LU.events.emit('cyber:count', q);
    return q;
  }
  const done = (k) => st().did[k] === today();
  const mark = (k) => {
    st().did[k] = today();
  };
  function addTrust(n) {
    const s = st();
    const cap = !s.member && wired().n > 0 ? RULE.meet.capWired : 100;
    if (n > 0 && s.trust >= cap) return;
    s.trust = Math.max(0, Math.min(n > 0 ? cap : 100, s.trust + n));
  }
  const castOut = () => {
    const s = st();
    return s.cast != null && today() < s.cast;
  };

  function sync() {
    const s = st();
    if (!s) return;
    if (s.member && !has('puristKin')) LU.conditions.apply('puristKin', { severity: 1, src: 'purist' });
    if (!s.member && has('puristKin')) LU.conditions.remove('puristKin');
  }

  /** 막힌 까닭. kind = meet | meal | farm | strip | join */
  function blocked(kind, hour, arg) {
    const s = st();
    if (castOut()) return 'purist.why.cast';
    if (!inHours(hour, RULE.hours)) return 'purist.why.hours';
    if (kind === 'meet') {
      if (!inHours(hour, RULE.meet.hours)) return 'purist.why.meetHours';
      if (done('meet')) return 'purist.why.done';
    } else if (kind === 'meal') {
      if (!RULE.meal.hours.some((H) => inHours(hour, H))) return 'purist.why.mealHours';
      if (!s.member && s.trust < RULE.meal.need) return 'purist.why.trust';
      if (done('meal')) return 'purist.why.done';
    } else if (kind === 'farm') {
      if (!inHours(hour, RULE.farm.hours)) return 'purist.why.farmHours';
      if (!s.member && s.trust < RULE.farm.need) return 'purist.why.trust';
      if (done('farm')) return 'purist.why.done';
    } else if (kind === 'strip') {
      if (!s.member && s.trust < RULE.strip.need) return 'purist.why.trust';
      if (wired().ids.indexOf(arg) < 0) return 'purist.why.noWare';
    } else if (kind === 'join') {
      if (s.member) return 'purist.why.member';
      if (has('gangAlly_jaw')) return 'purist.why.jaw';
      if (wired().n > 0) return 'purist.why.wired';
      if (s.trust < RULE.join) return 'purist.why.trust';
    }
    return null;
  }

  function meet(V, hour) {
    if (blocked('meet', hour)) return null;
    const w = wired().n > 0;
    LU.game.add('stress', -RULE.meet.stress, V);
    LU.events.emit('purist:meeting', { hum: w ? RULE.meet.hum : RULE.meet.humBare });
    addTrust(w ? RULE.meet.gainWired : RULE.meet.gain);
    mark('meet');
    return { wired: w };
  }
  function meal(V, hour) {
    if (blocked('meal', hour)) return null;
    LU.events.emit('food:consumed', { V: vars(V), hunger: RULE.meal.hunger, diet: RULE.meal.diet });
    addTrust(RULE.meal.gain);
    mark('meal');
    return {};
  }
  function farm(V, hour) {
    if (blocked('farm', hour)) return null;
    const pay = Math.round((RULE.farm.pay * LU.pay.level()) / 100) * 100;
    LU.game.add('money', pay, V);
    LU.game.add('tiredness', RULE.farm.tired, V);
    addTrust(RULE.farm.gain);
    mark('farm');
    return { pay };
  }
  function strip(id, V, hour) {
    if (blocked('strip', hour, id)) return null;
    const q = { id, done: false };
    LU.events.emit('cyber:strip', q);
    if (!q.done) return null;
    const infect = rand() < RULE.strip.infect;
    LU.events.emit('cyber:surgery', { id, src: 'purist', infect });
    st().stripped += 1;
    addTrust(RULE.strip.gain);
    LU.events.emit('purist:stripped', { id });
    return { id, infect };
  }
  function join(hour) {
    if (blocked('join', hour)) return null;
    st().member = true;
    sync();
    LU.events.emit('purist:joined', {});
    return {};
  }
  function leave() {
    const s = st();
    if (!s.member) return null;
    s.member = false;
    sync();
    return {};
  }

  LU.registerSystem({ id: 'purist', init: fresh });

  LU.settle.on('npc', (ctx) => {
    const s = st();
    if (!s) return;
    const days = ctx.days || 1;
    if (!s.member && s.trust > 0) s.trust = Math.round(s.trust * Math.exp(-days / RULE.tau) * 10) / 10;
    if (s.member && !has('inLab') && rand() < 1 - Math.pow(1 - RULE.raid.odds, days)) {
      s.raids += 1;
      const hurt = rand() < RULE.raid.hurt;
      if (hurt) LU.events.emit('body:hurt', { kinds: ['bruise'], src: 'purist' });
      ctx.report(hurt ? 'purist.report.raidHurt' : 'purist.report.raid', {}, 'bad');
      LU.events.emit('purist:raided', { hurt });
      LU.events.emit('news:item', { key: 'news.purist.raid', vars: {}, w: 1 });
    }
    sync();
  });

  const safe = (f) => (e) => {
    try {
      if (st()) f(e || {});
    } catch (err) {
      console.error('[LU] 개조 거부 공동체 처리 실패', err);
    }
  };
  LU.events.on('cyber:installed', safe((e) => {
    if (e.basic) return;
    const s = st();
    if (s.member) {
      s.member = false;
      s.trust = 0;
      s.cast = today() + RULE.cast;
      LU.conditions.apply('puristCast', { severity: 1, until: now() + RULE.cast * DAY, src: 'purist' });
      LU.events.emit('purist:expelled', {});
      sync();
    } else if (s.trust > 0) s.trust = Math.max(0, s.trust - RULE.wiredPenalty);
  }));
  LU.events.on('identity:changed', safe(() => {
    const s = st();
    if (!s.member) s.trust = Math.round(s.trust / 2);
  }));

  LU.purist = { RULE, blocked, meet, meal, farm, strip, join, leave, wired, inHours, sync, rand: null };
})(globalThis.LU);
