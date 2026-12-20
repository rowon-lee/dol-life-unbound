/* 현상금 사냥(잡는 쪽, 사이버펑크 네 번째 묶음 37).
 *
 * 면허: 경찰서(Police Station, 평소 갈래 확인 Barb Street) 8~20시 "현상금 게시판" 펼침에서 사냥꾼 면허 £500 × 물가, 1년.
 *   졸업·자퇴 뒤, 서류 나이 21살, 전과(record) 0.3 밑, 수배(policeWanted)·조직 식구(crewMember) 아님. 수배되거나 유죄면 면허 취소.
 * 게시판: 5일마다 수배자 셋(단계 1~5, 숨은 구역 = 도시 구역 하나(기업 중심가 빼고), 10~20일 뒤 내려감).
 *   현상금 £300·£800·£1,800·£3,500·£7,000 × 물가, 힘 40·70·100·140·190, 3단계부터 50% 무장(힘 +25, 다칠 확률 ×1.5).
 *   다른 사냥꾼이 날마다 4%로 먼저 잡아 감. 한 번에 한 명만 맡음(take).
 * 쫓기: 맡은 수배자가 숨은 구역 거리(평소 갈래: 다른 도시 구역 링크가 있음)에서 "수소문한다"(2시간, 하루 두 번):
 *   흔적 trail += 20 + 거리 평판/4 + 25 × 기자·단속관 특기(role_media·role_lawman 심각도), 수배 단계마다 −3.
 *   20%로 수배자가 눈치챔(alert, 덮칠 때 힘 +15). 흔적 100이면 찾음.
 * 덮치기: 찾은 뒤 그 거리에서(1시간). 힘(body:power 질의 fight) 대 수배자 힘(밤 +10, 눈치챘으면 +15) 로지스틱(차이 / 20).
 *   이기면 현상금(베일 위탁이면 20% 수수료) LU.pay.income why bounty, bounty:caught { level } → 거리 평판·역할 경험,
 *   25%(무장 ×1.5)로 그래도 다침. 지면 body:hurt { src: hunt }(응급 구조 치명 5%, 무장 ×2), 수배자는 다른 구역으로 달아나 흔적 30.
 *   4단계부터 잡힌 수배자의 패거리가 7~30일 뒤 15%로 갚으러 옴(city:assaulted { why: revenge }).
 * 다섯 명을 잡으면 숨은 상태 bountyHunter(city.mug ×0.85·인상 ×0.97). 이름을 바꾸면 면허가 사라지고, 연구소에 끌려가면 맡은 일이 깨짐.
 * 자기 씨앗 s.rng(시험은 LU.bounty.rand), 정산 npc, 기분 기억 bounty:*, 동작·칸은 bounty/actions.js. */
(function (LU) {
  'use strict';

  const has = (id) => LU.conditions.has(id);
  const M = (stat, mul) => ({ stat, mul });
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  const RULE = {
    license: { fee: 50000, days: 365, age: 21, record: 0.3, hours: [8, 20] },
    board: { n: 3, every: 5, life: [10, 20], rival: 0.04 },
    levels: [
      null,
      { pay: 30000, power: 40 },
      { pay: 80000, power: 70 },
      { pay: 180000, power: 100 },
      { pay: 350000, power: 140 },
      { pay: 700000, power: 190 },
    ],
    weights: [0, 5, 4, 3, 2, 1],
    armed: { from: 3, odds: 0.5, power: 25, hurt: 1.5 },
    track: { minutes: 120, per: 2, base: 20, rep: 0.25, role: 25, level: 3, alert: 0.2, need: 100 },
    raid: { minutes: 60, scale: 20, night: 10, alert: 15, hurtWin: 0.25, kinds: ['bruise', 'cut', 'sprain', 'fracture'], fled: 30 },
    veil: 0.2,
    revenge: { from: 4, odds: 0.15, days: [7, 30] },
    hunter: 5,
    aliases: 12,
    crimes: ['fraud', 'theft', 'smuggle', 'assault', 'arson', 'murder'],
    zones: ['market', 'block', 'waste'],
  };

  LU.conditions.define({ id: 'bountyHunter', hidden: true, effects: [M('city.mug', 0.85), M('social.impression', 0.97)] });

  const st = () => LU.state.sys('bounty');
  const today = () => LU.state.core().day;
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);
  const r100 = (x) => Math.round(x / 100) * 100;
  const lvl = (p) => r100(p * LU.pay.level());

  function rand() {
    if (LU.bounty && LU.bounty.rand) return LU.bounty.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x0b0a7700) >>> 0;
    return LU.rng._next(s);
  }
  const randInt = (a, b) => a + Math.floor(rand() * (b - a + 1));
  const logistic = (x) => 1 / (1 + Math.exp(-x));

  function fresh() {
    return { rng: null, license: null, board: [], next: 0, seq: 0, hunt: null, caught: 0, earned: 0, tracked: null, revenge: [], notes: [] };
  }

  function note(s, key, v) {
    if (!Array.isArray(s.notes)) s.notes = [];
    if (s.notes.length < 6) s.notes.push({ key, vars: v || {} });
  }

  /** 도시 구역 가운데 숨을 곳(기업 중심가 빼고) */
  function districts() {
    const C = LU.city;
    if (!C) return ['mer'];
    return Object.keys(C.DISTRICTS).filter((d) => RULE.zones.indexOf(C.ZONE_OF[d]) >= 0);
  }
  function pickDistrict(not) {
    const ds = districts().filter((d) => d !== not);
    return ds[Math.floor(rand() * ds.length)] || 'mer';
  }
  const placeOf = (d) => (LU.city && LU.city.DISTRICTS[d] ? LU.city.DISTRICTS[d].passage : null);
  const districtAt = (passage) => (LU.city && passage ? LU.city.BY_PASSAGE[passage] || null : null);

  function pickLevel() {
    const w = RULE.weights;
    let sum = 0;
    for (let i = 1; i < w.length; i++) sum += w[i];
    let r = rand() * sum;
    for (let i = 1; i < w.length; i++) {
      r -= w[i];
      if (r < 0) return i;
    }
    return 1;
  }
  function makeTarget(s) {
    const level = pickLevel();
    const L = RULE.levels[level];
    s.seq += 1;
    const crime = RULE.crimes[Math.min(RULE.crimes.length - 1, Math.floor(rand() * 2) + (level - 1))];
    return {
      n: s.seq,
      level,
      alias: Math.floor(rand() * RULE.aliases),
      crime,
      d: pickDistrict(),
      armed: level >= RULE.armed.from && rand() < RULE.armed.odds,
      pay: L.pay,
      until: today() + randInt(RULE.board.life[0], RULE.board.life[1]),
    };
  }
  function refill(s) {
    while (s.board.length < RULE.board.n) s.board.push(makeTarget(s));
    s.next = today() + RULE.board.every;
  }

  /** 수배자 힘 */
  function powerOf(t, hour) {
    let p = RULE.levels[t.level].power + (t.armed ? RULE.armed.power : 0);
    if (hour != null && (hour >= 21 || hour < 5)) p += RULE.raid.night;
    if (t.alert) p += RULE.raid.alert;
    return p;
  }
  /** 받을 현상금(물가, 베일 수수료) */
  function payOf(t) {
    return lvl(t.pay * (has('contract_veil') ? 1 - RULE.veil : 1));
  }

  /* ---------- 면허 ---------- */
  const licensed = () => {
    const s = st();
    return !!(s && s.license && s.license.until >= today());
  };
  function licenseBlocked(V) {
    if (!has('graduate') && !has('dropout')) return 'bounty.why.student';
    if (LU.mod.value('life.age', 18) < RULE.license.age) return 'bounty.why.young';
    const rec = LU.conditions.get ? LU.conditions.get('record') : null;
    if (rec && (rec.severity || 0) >= RULE.license.record) return 'bounty.why.record';
    if (has('policeWanted')) return 'bounty.why.wanted';
    if (has('crewMember')) return 'bounty.why.crew';
    if (!LU.pay.canPay(lvl(RULE.license.fee), vars(V))) return 'econ.notEnough';
    return null;
  }
  function buyLicense(V) {
    const s = st();
    V = vars(V);
    if (licenseBlocked(V)) return null;
    const fee = lvl(RULE.license.fee);
    if (!LU.pay.charge(fee, V, 'license')) return null;
    s.license = { until: today() + RULE.license.days };
    if (!s.board.length) refill(s);
    LU.events.emit('bounty:licensed', {});
    return fee;
  }

  /* ---------- 맡기 ---------- */
  function takeBlocked(n) {
    const s = st();
    if (!licensed()) return 'bounty.why.license';
    if (has('policeWanted')) return 'bounty.why.wanted';
    if (s.hunt) return 'bounty.why.busy';
    if (!s.board.some((t) => t.n === n)) return 'bounty.why.gone';
    return null;
  }
  function take(n) {
    const s = st();
    if (takeBlocked(n)) return null;
    const i = s.board.findIndex((t) => t.n === n);
    const t = s.board.splice(i, 1)[0];
    t.trail = 0;
    t.alert = false;
    s.hunt = t;
    return t;
  }
  function drop() {
    const s = st();
    if (!s || !s.hunt) return false;
    s.hunt = null;
    return true;
  }

  /* ---------- 쫓기 ---------- */
  const hereHunt = (passage) => {
    const s = st();
    return s && s.hunt && districtAt(passage) === s.hunt.d ? s.hunt : null;
  };
  function trackBlocked(passage) {
    const s = st();
    const t = hereHunt(passage);
    if (!t) return 'bounty.why.notHere';
    if (t.trail >= RULE.track.need) return 'bounty.why.found';
    if (s.tracked && s.tracked.day === today() && s.tracked.n >= RULE.track.per) return 'bounty.why.tracked';
    return null;
  }
  function trackGain(t) {
    const T = RULE.track;
    const rep = 100 * sev('streetRep'); // 거리 평판(20 위에서만 상태가 있음)
    const role = Math.max(sev('role_media'), sev('role_lawman'));
    return Math.max(5, Math.round(T.base + rep * T.rep + T.role * role - T.level * (t.level - 1)));
  }
  function sev(id) {
    const c = LU.conditions.get ? LU.conditions.get(id) : null;
    return c ? c.severity || 0 : 0;
  }
  function track(passage) {
    const s = st();
    if (passage === undefined) passage = LU.actions.passage();
    if (trackBlocked(passage)) return null;
    const t = s.hunt;
    if (!s.tracked || s.tracked.day !== today()) s.tracked = { day: today(), n: 0 };
    s.tracked.n += 1;
    const add = trackGain(t);
    t.trail = clamp(t.trail + add, 0, RULE.track.need);
    const alerted = !t.alert && rand() < RULE.track.alert;
    if (alerted) t.alert = true;
    const found = t.trail >= RULE.track.need;
    LU.events.emit('bounty:tracked', { found });
    return { add, trail: t.trail, found, alerted };
  }

  /* ---------- 덮치기 ---------- */
  function raidBlocked(passage) {
    const t = hereHunt(passage);
    if (!t) return 'bounty.why.notHere';
    if (t.trail < RULE.track.need) return 'bounty.why.notFound';
    if (!licensed()) return 'bounty.why.license';
    return null;
  }
  function odds(V, hour) {
    const s = st();
    if (!s || !s.hunt) return 0;
    const q = { V: vars(V), fight: true, dry: true };
    LU.events.emit('body:power', q);
    const p = typeof q.power === 'number' ? q.power : 50;
    return logistic((p - powerOf(s.hunt, hour)) / RULE.raid.scale);
  }
  function raid(V, hour, passage) {
    const s = st();
    V = vars(V);
    if (passage === undefined) passage = LU.actions.passage();
    if (raidBlocked(passage)) return null;
    const t = s.hunt;
    const q = { V, fight: true };
    LU.events.emit('body:power', q);
    const p = typeof q.power === 'number' ? q.power : 50;
    const R = RULE.raid;
    const win = rand() < logistic((p - powerOf(t, hour)) / R.scale);
    const hurtMul = t.armed ? RULE.armed.hurt : 1;
    const kind = () => R.kinds[Math.min(R.kinds.length - 1, Math.floor(rand() * R.kinds.length))];
    if (win) {
      const pay = payOf(t);
      LU.pay.income(pay, V, 'bounty');
      s.hunt = null;
      s.caught += 1;
      s.earned += pay;
      const hurt = rand() < R.hurtWin * hurtMul;
      if (hurt) LU.events.emit('body:hurt', { kinds: [kind()], src: 'hunt', lethal: t.armed ? 0.04 : undefined });
      if (t.level >= RULE.revenge.from && rand() < RULE.revenge.odds) s.revenge.push(today() + randInt(RULE.revenge.days[0], RULE.revenge.days[1]));
      if (s.caught >= RULE.hunter) LU.conditions.apply('bountyHunter', { severity: 1, src: 'bounty' });
      LU.events.emit('bounty:caught', { level: t.level, pay });
      if (t.level >= 4) LU.events.emit('news:item', { key: 'news.bounty.caught', vars: { alias: LU.t('bounty.alias.' + t.alias), crime: LU.t('bounty.crime.' + t.crime) }, w: 2 });
      return { win: true, pay, hurt, veil: has('contract_veil'), level: t.level };
    }
    LU.events.emit('body:hurt', { kinds: [kind(), kind()], src: 'hunt', lethal: t.armed ? 0.1 : undefined });
    const from = t.d;
    t.d = pickDistrict(from);
    t.trail = R.fled;
    t.alert = true;
    LU.events.emit('bounty:beaten', { level: t.level });
    return { win: false, fled: t.d };
  }

  LU.registerSystem({ id: 'bounty', init: fresh });

  /* ---------- 정산 ---------- */
  LU.settle.on('npc', (ctx) => {
    const s = st();
    if (!s) return;
    const days = Math.max(1, ctx.days || 1);
    const d = today();
    for (const n of s.notes || []) ctx.report(n.key, n.vars, 'warn');
    s.notes = [];
    if (s.license && s.license.until < d) {
      s.license = null;
      ctx.report('bounty.report.expired', {}, 'info');
    }
    if (s.license && (has('policeWanted') || has('crewMember'))) {
      s.license = null;
      s.hunt = null;
      ctx.report('bounty.report.revoked', {}, 'bad');
    }
    if (s.caught >= RULE.hunter && !has('bountyHunter')) LU.conditions.apply('bountyHunter', { severity: 1, src: 'bounty' });
    if (has('inLab')) {
      s.hunt = null;
      return;
    }
    // 다른 사냥꾼이 먼저 잡거나 게시판에서 내려감
    const rival = 1 - Math.pow(1 - RULE.board.rival, days);
    s.board = s.board.filter((t) => t.until >= d && rand() >= rival);
    if (s.hunt) {
      if (s.hunt.until < d || rand() < rival) {
        ctx.report('bounty.report.lost', { alias: LU.t('bounty.alias.' + s.hunt.alias) }, 'info');
        s.hunt = null;
      }
    }
    if (s.license && d >= s.next) refill(s);
    // 앙갚음
    const due = s.revenge.filter((x) => x <= d);
    if (due.length) {
      s.revenge = s.revenge.filter((x) => x > d);
      LU.events.emit('city:assaulted', { kinds: ['bruise', 'fracture'], why: 'revenge' });
      ctx.report('bounty.report.revenge', {}, 'bad');
    }
  });

  const safe = (f) => (e) => {
    try {
      if (st()) f(e || {});
    } catch (err) {
      console.error('[LU] 현상금 사냥 처리 실패', err);
    }
  };
  LU.events.on('law:convicted', safe(() => {
    const s = st();
    if (s.license) {
      s.license = null;
      s.hunt = null;
      note(s, 'bounty.report.revoked');
    }
  }));
  LU.events.on('identity:changed', safe(() => {
    const s = st();
    s.license = null;
    s.hunt = null;
    s.board = [];
    s.revenge = [];
  }));
  LU.events.on('lab:taken', safe(() => {
    st().hunt = null;
  }));

  LU.bounty = { RULE, licenseFee: () => lvl(RULE.license.fee), licensed, licenseBlocked, buyLicense, takeBlocked, take, drop, hereHunt, trackBlocked, trackGain, track, raidBlocked, odds, raid, powerOf, payOf, refill, placeOf, districtAt, rand: null };
})(globalThis.LU);
