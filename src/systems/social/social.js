/* 인간관계·가족 (P3). 모드가 만든 사람들과의 관계, 외로움, 연인·결혼·이혼, 생부모 찾기.
 * 사람들의 하루(일정)와 삶(실직·병·이사·죽음)은 npc.js(같은 시스템, 정산 npc 단계), 만나서 하는 일은 actions.js.
 *
 * 사람은 저장할 때 번호와 바뀐 값만 둔다(규칙 6). 이름은 i18n npc.name.<성별>.<번호>.
 *   { id, n 이름 번호, g 성별, born 태어난 날, t 성격, job 직업 분야|null, src 만난 곳, hang 쉬는 곳,
 *     bond 친밀도(-100~100), rel null|partner|spouse|ex|parent, since 관계 시작일, met 만난 날, seen 마지막 연락(분),
 *     talks 오늘 말 건 수, talkDay, sick 아픈 날 수, gone null|moved|dead, goneDay, owes 내가 빌린 돈, owesDue,
 *     lent 내가 빌려준 돈, never 안 갚을 사람, ask 돈 부탁 { amount, until }, cheat 바람 들킴, called 마지막 연락 시도일,
 *     kin 아이의 다른 부모(사람 번호) }
 * 아이(rel child): 결혼한 배우자와 사이가 괜찮으면 생긴다(npc.js). 열여덟 살까지는 집에 있어서 밖에서 안 보이고,
 *   방에서 "아이와 시간을 보낸다"로만 가까워진다. 열아홉 살부터는 다른 어른처럼 일하고 쉰다.
 * 이름을 바꾸면(identity:changed) 아는 사람 모두 people에서 빠져 옛사람(left)으로 간다. 옛사람의 삶·마주침·장례식은 past.js.
 *
 * 관계는 쉽게 시든다(분위기: 바닥까지 피폐하게).
 *   연락이 끊기면 친밀도가 0을 향해 줄어든다(지수, 성격·관계마다 시간 상수). 미움은 세 배 오래 간다.
 *   연인은 사흘, 배우자는 나흘만 연락이 없어도 날마다 더 떨어진다. 친밀도가 바닥이면 먼저 떠난다.
 *   사람들은 먼저 연락하는 일이 드물다(친밀도 50 넘는 사람만, 그것도 가끔).
 * 외로움(lonely): 마지막으로 누군가와 제대로 이야기한 뒤 지난 날 + 기댈 사람이 없는 정도.
 *   원본 인물(로빈 등)의 호감도($NPCName[].love)도 기댈 사람으로 치고, 호감도가 오르면 연락한 것으로 친다.
 * 다른 시스템과는 상태(lonely, inLove, married, rumor), 보정치(social.impression 읽기),
 * 결제 창구(LU.pay), 이벤트(job:hired·job:fired·job:worked·med:hospitalized 받기, social:* 보내기)로만 이어진다. */
(function (LU) {
  'use strict';

  const DATA = LU.peopleData;
  const DAY = 1440;
  const REL = {
    cap: 40, // 기억하는 사람 수
    // 연락 없이 견디는 날(이후 시듦), 시드는 시간 상수(일)
    grace: { none: 3, partner: 2, spouse: 3, parent: 5, ex: 0, child: 4 },
    tau: { none: 30, partner: 25, spouse: 60, parent: 45, ex: 20, child: 90 },
    needy: { partner: 2.5, spouse: 1.2 }, // 연인·배우자는 grace가 지나면 날마다 이만큼 더 떨어진다
    forgetAfter: 45, // 이만큼 연락 없고 친밀도가 거의 0이면 잊힌다
    goneKeep: 28, // 떠난 사람을 목록에 남겨 두는 날
    marryDays: 60,
    marryBond: 80,
    confessBond: 55,
    ring: 40000, // 반지(펜스, 물가 1)
    divorceFee: 60000, // 이혼 소송비
    divorceShare: 0.3, // 재산 분할로 넘어가는 몫
    leftCap: 30, // 기억해 두는 옛사람 수
    records: 8000, // 출생 기록 열람 신청비
    recordsDays: [7, 21],
  };

  LU.conditions.define({ id: 'lonely', effects: [{ stat: 'mind.mood', add: -24 }, { stat: 'mind.stressPerHour', add: 6 }] });
  LU.conditions.define({ id: 'inLove', effects: [{ stat: 'mind.mood', add: 12 }, { stat: 'mind.stressPerHour', add: -6 }] });
  LU.conditions.define({ id: 'married', effects: [{ stat: 'mind.mood', add: 8 }, { stat: 'mind.stressPerHour', add: -4 }] });
  LU.conditions.define({ id: 'rumor', effects: [{ stat: 'social.impression', mul: 0.8 }, { stat: 'mind.mood', add: -6 }] });

  const st = () => LU.state.sys('social');
  const today = () => LU.state.core().day;
  const now = () => LU.clock.now();
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const clamp01 = (x) => clamp(x, 0, 1);

  function vars(V) {
    return V || (typeof State !== 'undefined' && State.variables ? State.variables : null);
  }

  function pick(weights) {
    const keys = Object.keys(weights);
    let sum = 0;
    for (const k of keys) sum += weights[k];
    let r = LU.rng.random() * sum;
    for (const k of keys) {
      r -= weights[k];
      if (r < 0) return k;
    }
    return keys[keys.length - 1];
  }
  const randInt = (a, b) => a + Math.floor(LU.rng.random() * (b - a + 1));

  /* ---------- 사람 ---------- */
  const trait = (p) => DATA.TRAITS[p.t] || DATA.TRAITS.cold;
  const alive = (p) => !p.gone;
  const name = (p) => LU.t('npc.name.' + p.g + '.' + p.n);
  const age = (p) => Math.max(0, Math.floor((today() - p.born) / 365.2425));
  const byId = (id) => st().people.find((p) => p.id === id);
  const partner = () => st().people.find((p) => alive(p) && (p.rel === 'partner' || p.rel === 'spouse'));

  /** 사람을 만든다. opts: { src, job, hang, bond, age:[a,b], rel, t, g } */
  function create(opts) {
    opts = opts || {};
    const s = st();
    const g = opts.g || (LU.rng.random() < 0.5 ? 'm' : 'f');
    const used = new Set(s.people.filter((p) => p.g === g).map((p) => p.n));
    let n = randInt(0, DATA.NAMES[g] - 1);
    for (let i = 0; i < DATA.NAMES[g] && used.has(n); i++) n = (n + 1) % DATA.NAMES[g];
    const [a0, a1] = opts.age || [18, 50];
    const d = today() || 0;
    const p = {
      id: s.next++, n, g,
      // 나이가 정확히 [a0, a1]에 들게(반올림하면 a0살 하루 전, 곧 a0 − 1살이 나올 수 있다)
      born: d - Math.ceil(a0 * 365.2425 + LU.rng.random() * ((a1 - a0 + 1) * 365.2425 - 1)),
      t: opts.t || pick(Object.fromEntries(Object.keys(DATA.TRAITS).map((k) => [k, DATA.TRAITS[k].w]))),
      job: opts.job === undefined ? null : opts.job,
      src: opts.src || 'street',
      hang: opts.hang || DATA.HANG[randInt(0, DATA.HANG.length - 1)],
      bond: opts.bond != null ? opts.bond : 0,
      rel: opts.rel || null, since: opts.rel ? d : null,
      met: d, seen: now(), talks: 0, talkDay: null, sick: 0, gone: null, goneDay: null,
      owes: 0, owesDue: null, lent: 0, never: false, ask: null, cheat: false, called: null,
    };
    s.people.push(p);
    trim();
    return p;
  }

  /** 기억하는 사람이 너무 많으면 가장 옅은 사이부터 잊는다 */
  function trim() {
    const s = st();
    if (s.people.length <= REL.cap) return;
    const keep = (p) => p.rel || p.owes || p.lent;
    const order = s.people.filter((p) => !keep(p)).sort((a, b) => Math.abs(a.bond) - Math.abs(b.bond) || a.seen - b.seen);
    while (s.people.length > REL.cap && order.length) s.people.splice(s.people.indexOf(order.shift()), 1);
  }

  /** 친밀도 바꾸기 */
  function shift(p, v) {
    p.bond = Math.round(clamp(p.bond + v, -100, 100) * 10) / 10;
    return p.bond;
  }

  /** 제대로 연락했다(외로움이 풀린다). half면 반만 */
  function contact(p, half) {
    const s = st();
    if (p) p.seen = now();
    if (!half) s.lastContact = now();
    else s.lastContact = Math.max(s.lastContact || 0, now() - 2 * DAY);
  }

  /** 친밀도 구간 */
  function band(b) {
    if (b <= -50) return 'hostile';
    if (b < -15) return 'cold';
    if (b < 10) return 'stranger';
    if (b < 30) return 'acquaint';
    if (b < 60) return 'friend';
    return 'close';
  }

  /** 화면용 관계 이름: 연인·배우자·전 연인·생부모, 아니면 친밀도 구간 */
  function relName(p) {
    if (p.rel === 'parent') return LU.t('soc.rel.parent.' + p.g);
    if (p.rel === 'child') return LU.t('soc.rel.child.' + p.g);
    if (p.rel) return LU.t('soc.rel.' + p.rel);
    return LU.t('soc.band.' + band(p.bond));
  }

  /* ---------- 외로움 ---------- */
  /** 원본 인물 호감도($NPCName[].love). 읽기만 한다 */
  function namedLove(V) {
    V = vars(V);
    const out = [];
    if (!V || !Array.isArray(V.NPCName)) return out;
    for (const x of V.NPCName) if (x && typeof x.love === 'number' && x.love > 0) out.push({ nam: x.nam, love: x.love });
    return out;
  }

  /** 기댈 사람 점수 */
  function support(V) {
    let n = 0;
    for (const p of st().people) {
      if (!alive(p)) continue;
      if ((p.rel === 'partner' || p.rel === 'spouse') && p.bond >= 30) n += 1.5;
      else if (p.rel === 'ex') continue;
      else if (p.bond >= 60) n += 1;
      else if (p.bond >= 30) n += 0.5;
      else if (p.bond >= 15) n += 0.15;
    }
    let named = 0;
    for (const x of namedLove(V)) if (x.love >= 30) named += 0.5;
    return n + Math.min(1.5, named);
  }

  /** 외로움 심각도 0~1: 연락 없이 지난 날(기댈 사람이 없으면 더 아프다) + 기댈 사람이 없는 채로 지낸 시간 */
  function loneliness(V) {
    const s = st();
    if (s.start == null) return 0;
    const last = s.lastContact == null ? s.start : s.lastContact;
    const idle = last == null ? 0 : Math.max(0, (now() - last) / DAY);
    const lived = s.start == null ? 0 : Math.max(0, (now() - s.start) / DAY);
    const iso = clamp01((idle - 1.5) / 10);
    const lack = clamp01((2.5 - support(V)) / 2.5);
    return clamp01(iso * (0.4 + 0.6 * lack) + 0.25 * lack * clamp01(lived / 7) - 0.05);
  }

  function idleDays() {
    const s = st();
    const last = s.lastContact == null ? s.start : s.lastContact;
    return last == null ? 0 : Math.floor(Math.max(0, now() - last) / DAY);
  }

  /** 상태를 관계에 맞춘다 */
  function sync(V) {
    const s = st();
    if (LU.state.core().lastStamp == null) return; // 타이틀 화면: 아직 게임 시각이 없다
    if (s.start == null) s.start = now();
    // 원본 인물 호감도가 오르면 누군가와 시간을 보낸 것으로 친다
    const love = namedLove(V).reduce((a, x) => a + x.love, 0);
    if (s.namedLove != null && love > s.namedLove + 0.5) s.lastContact = now();
    s.namedLove = love;
    // 보정치 social.lonely(AI 동반자 등)가 외로움을 덜거나 키운다
    const sev = clamp01(LU.mod.value('social.lonely', loneliness(V)));
    if (sev >= 0.15) LU.conditions.apply('lonely', { severity: sev, src: 'social' });
    else if (LU.conditions.has('lonely')) LU.conditions.remove('lonely');
    const P = partner();
    const love2 = P && P.rel === 'partner' && P.bond >= 40;
    const wed = P && P.rel === 'spouse' && P.bond >= 30;
    if (love2) LU.conditions.apply('inLove', { severity: clamp01((P.bond - 20) / 60), src: 'social' });
    else if (LU.conditions.has('inLove')) LU.conditions.remove('inLove');
    if (wed) LU.conditions.apply('married', { severity: clamp01((P.bond - 10) / 60), src: 'social' });
    else if (LU.conditions.has('married')) LU.conditions.remove('married');
  }

  /* ---------- 관계가 끝나는 일 ---------- */
  function breakUp(p, by) {
    const was = p.rel;
    p.rel = 'ex';
    p.since = today();
    p.cheat = false;
    shift(p, -30);
    if (was === 'spouse') {
      LU.events.emit('social:divorced', { share: REL.divorceShare, by });
      st().log.push({ key: by === 'me' ? 'soc.report.divorcedMe' : 'soc.report.divorced', who: p.id, level: 'warn' });
    } else {
      LU.events.emit(by === 'me' ? 'social:breakup' : 'social:dumped', {});
      if (by !== 'me') st().log.push({ key: 'soc.report.dumped', who: p.id, level: 'warn' });
    }
  }

  const sys = LU.registerSystem({
    id: 'social',
    REL,
    init() {
      return {
        next: 1, people: [], lastContact: null, start: null, namedLove: null, seeded: false, strangers: { day: null, n: 0 }, search: null, log: [],
        left: [], funerals: [], faces: {}, voice: false, fr: { rng: null },
      };
    },
    migrate(s, from) {
      // 18: 옛사람(left), 남으로 가는 장례식(funerals), 이름마다 남긴 얼굴(faces), 지금 서류의 말투 교정(voice)
      if (from < 18) {
        if (!s.left) s.left = [];
        if (!s.funerals) s.funerals = [];
        if (!s.faces) s.faces = {};
        if (s.voice == null) s.voice = false;
        // 스키마 16·17에서 이름을 바꾸고 아직 목록에 남아 있던 사람(gone left|mourned)은 옛사람으로 옮긴다
        for (const p of s.people.slice()) {
          if (p.gone !== 'left' && p.gone !== 'mourned') continue;
          s.left.push(leftOf(p, p.gone, 0, p.goneDay));
          s.people.splice(s.people.indexOf(p), 1);
        }
      }
      // 24: 같은 고아원 사람은 18살 이상
      if (from < 24) {
        const d = today();
        if (d != null) for (const p of s.people) if (p.src === 'orphanage' && p.rel !== 'child' && p.born > d - 18 * 365.2425) p.born = Math.floor(d - 18 * 365.2425);
      }
      // 38: 친구 관계 깊이(friends.js): 부탁 need, 실망 letdown, 신세 favor, 아는 비밀 knows, 보증 guar·guarAsk, 소개 refDay
      if (from < 38) {
        if (!s.fr) s.fr = { rng: null };
        for (const p of s.people) {
          if (p.favor == null) p.favor = 0;
          if (p.letdown == null) p.letdown = 0;
          if (!p.knows) p.knows = [];
        }
      }
    },
  });

  /* ---------- 처음: 같은 고아원에서 자란 아이 둘 ---------- */
  function seed() {
    const s = st();
    if (s.seeded || today() == null || LU.state.core().lastStamp == null) return;
    s.seeded = true;
    for (let i = 0; i < 2; i++) create({ src: 'orphanage', age: [18, 19], bond: randInt(18, 32) }).seen = now() - randInt(1, 3) * DAY;
  }

  /* ---------- 정산 (social 단계): 시듦, 연인·배우자, 빚, 생부모, 외로움 ---------- */
  LU.settle.on('social', (ctx) => {
    const s = st();
    const V = vars();
    const d = today();
    const days = ctx.days;
    const T = now();
    for (const p of s.people.slice()) {
      if (p.gone) {
        if (d - p.goneDay > REL.goneKeep) s.people.splice(s.people.indexOf(p), 1);
        continue;
      }
      const key = p.rel || 'none';
      const idle = Math.max(0, (T - p.seen) / DAY);
      const grace = REL.grace[key] != null ? REL.grace[key] : REL.grace.none;
      const over = Math.max(0, idle - grace) - Math.max(0, idle - days - grace);
      if (over > 0) {
        const tau = (REL.tau[key] || REL.tau.none) * trait(p).tau;
        p.bond = Math.round(p.bond * Math.exp(-over / (p.bond > 0 ? tau : tau * 3)) * 10) / 10;
        if (REL.needy[key]) shift(p, -REL.needy[key] * over);
      }
      // 내가 빌린 돈을 안 갚으면
      if (p.owes > 0 && p.owesDue != null && d > p.owesDue) {
        shift(p, -2 * days);
        if (reportable(p)) s.log.push({ key: 'soc.report.owe', who: p.id, vars: { amount: LU.game.money(p.owes) }, level: 'warn' });
      }
      // 빌려준 돈을 갚는지
      if (p.lent > 0 && !p.never && LU.rng.random() < 1 - Math.pow(1 - trait(p).repay, days)) {
        LU.pay.income(p.lent, V, 'repaid');
        s.log.push({ key: 'soc.report.repaid', who: p.id, vars: { amount: LU.game.money(p.lent) } });
        p.lent = 0;
      }
      if (p.ask && d > p.ask.until) {
        p.ask = null;
        shift(p, -6);
      }
      // 연인·배우자가 먼저 떠난다
      if (p.rel === 'partner' && p.bond < 15 && LU.rng.random() < 1 - Math.pow(0.85, days)) breakUp(p, 'them');
      else if (p.rel === 'spouse' && p.bond < 5 && LU.rng.random() < 1 - Math.pow(0.95, days)) breakUp(p, 'them');
      else if (p.rel === 'ex' && p.bond > 0 && d - p.since > 30) p.rel = null; // 시간이 지나면 그냥 아는 사람
      // 잊힘
      if (!p.rel && !p.owes && !p.lent && Math.abs(p.bond) < 3 && idle > REL.forgetAfter) s.people.splice(s.people.indexOf(p), 1);
    }
    // 생부모 찾기 결과
    if (s.search && !s.search.result && d >= s.search.done) resolveSearch(s);
    // 요약
    for (const x of s.log) {
      const p = x.who != null ? byId(x.who) : null;
      ctx.report(x.key, Object.assign({ name: p ? name(p) : '' }, x.vars || {}), x.level || 'info');
    }
    s.log = [];
    sync(V);
    const idle = idleDays();
    if (idle >= 3 && LU.conditions.has('lonely')) ctx.report('soc.report.alone', { days: idle }, idle >= 7 ? 'warn' : 'info');
    else if (LU.conditions.has('lonely')) ctx.report('soc.report.lonely');
  });

  /** 출생 기록을 찾아 본 결과 (분위기에 맞게 대개 나쁘다) */
  function resolveSearch(s) {
    const r = pick({ dead: 35, refused: 35, burned: 15, found: 15 });
    s.search.result = r;
    if (r === 'found') {
      const p = create({ src: 'family', rel: 'parent', bond: -10, age: [36, 55], t: pick({ addict: 3, greedy: 3, cold: 2, bitter: 2, warm: 0.5 }), hang: 'Pub' });
      p.job = LU.rng.random() < 0.5 ? null : p.job;
      s.search.who = p.id;
      s.log.push({ key: 'soc.report.search.found.' + p.g, who: p.id, level: 'warn' });
      LU.events.emit('social:parentFound', {});
    } else {
      s.log.push({ key: 'soc.report.search.' + r, level: 'warn' });
      LU.events.emit(r === 'refused' ? 'social:refused' : 'social:orphaned', {});
    }
  }

  /* ---------- 다른 시스템의 일 ---------- */
  const JOBS = () => (LU.careerData ? LU.careerData.JOBS : {});

  // 새 직장: 동료가 생긴다(전에 다닌 곳이면 그 사람들 그대로)
  LU.events.on('job:hired', (e) => {
    try {
      const F = JOBS()[e.field];
      if (!F || F.place === 'Bedroom') return;
      const s = st();
      if (s.people.some((p) => alive(p) && p.src === 'work' && p.job === e.field)) return;
      const want = 2 + randInt(0, 2);
      for (let i = 0; i < want; i++) create({ src: 'work', job: e.field, age: [20, 58], bond: randInt(0, 6) });
    } catch (err) {
      console.error('[LU] 동료 만들기 실패', err);
    }
  });
  // 잘리면 동료들이 뒤에서 수군댄다
  LU.events.on('job:fired', (e) => {
    try {
      for (const p of st().people) if (alive(p) && p.job === e.field && p.src === 'work') shift(p, -8);
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 파업(직업 노동): 같이 나가면 동료와 가까워지고, 혼자 피켓 줄을 지나 들어가면 동료가 등을 돌린다
  LU.events.on('job:struck', (e) => {
    try {
      for (const p of st().people) if (alive(p) && p.job === e.field && p.src === 'work') shift(p, 5);
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  LU.events.on('job:scabbed', (e) => {
    try {
      for (const p of st().people) if (alive(p) && p.job === e.field && p.src === 'work') shift(p, -20);
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 같이 일하면 조금 가까워진다(일로 만난 사이는 거기까지)
  LU.events.on('job:worked', (e) => {
    try {
      for (const p of st().people) {
        if (!alive(p) || p.job !== e.field || p.src !== 'work' || p.sick) continue;
        if (p.bond < 25) shift(p, 1 * trait(p).gain);
        p.seen = now();
      }
      contact(null, true);
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 가면이 무너졌다(가면 시스템): 그 자리에 있던 사람들은 그렇게 기억한다. 동료는 크게, 나머지는 소문으로
  LU.events.on('mask:collapse', (e) => {
    try {
      const s = st();
      const atWork = e.where === 'work' || e.where === 'hoesik' || e.where === 'review';
      for (const p of s.people) {
        if (!alive(p) || p.rel === 'parent') continue;
        if (p.src === 'work' && p.job === e.field) shift(p, atWork ? -25 : -12);
        else shift(p, e.where === 'party' ? -12 : -5);
      }
      LU.conditions.apply('rumor', { severity: 1, until: now() + 21 * DAY, src: 'social' });
      s.log.push({ key: 'soc.report.collapse.' + e.where, level: 'warn' });
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 사채업자가 아는 사람 모두에게 연락을 돌렸다(빚 시스템): 모두 조금씩 멀어지고 뒷말이 돈다
  LU.events.on('debt:harass', (e) => {
    try {
      if (!e || e.where !== 'contacts') return;
      const s = st();
      for (const p of s.people) if (alive(p)) shift(p, p.rel === 'parent' || p.rel === 'child' ? -4 : -8);
      LU.conditions.apply('rumor', { severity: 1, until: now() + 14 * DAY, src: 'social' });
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 인간성이 깎여 사람을 대하는 게 차가워졌다(개조 시스템): 모두와 멀어진다, 가족은 덜
  LU.events.on('cyber:cold', (e) => {
    try {
      const n = Math.max(0, (e && e.amount) || 0);
      if (!n) return;
      const s = st();
      for (const p of s.people) if (alive(p)) shift(p, -(p.rel === 'parent' || p.rel === 'child' ? Math.ceil(n / 2) : n));
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 내 정보 팔기: 연락처를 팔아 스팸·사기 전화가 사람들에게 간다
  LU.events.on('data:contacts', (e) => {
    try {
      const n = Math.max(0, (e && e.amount) || 0);
      if (!n) return;
      for (const p of st().people) if (alive(p)) shift(p, -n);
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // AI 동반자: 날마다 붙어 사는 만큼 사람들과 멀어지고, 연인·배우자가 대화 기록을 보면 크게 떨어진다
  LU.events.on('companion:cold', (e) => {
    try {
      const n = Math.max(0, (e && e.amount) || 0);
      if (!n) return;
      for (const p of st().people) if (alive(p) && p.rel !== 'parent' && p.rel !== 'child') shift(p, -n);
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  LU.events.on('companion:caught', () => {
    try {
      const P = partner();
      if (P) shift(P, -12);
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 기억 지우기: 함께 겪은 일을 잊어 아는 사람 모두 멀어진다. 엉뚱한 기억이 지워지면 얼굴과 이름까지 잊는다
  const forgetAll = (n) => {
    if (!(n > 0)) return;
    const s = st();
    for (const p of s.people) if (alive(p)) shift(p, -(p.rel === 'parent' || p.rel === 'child' ? Math.ceil(n / 2) : n));
  };
  LU.events.on('wipe:done', (e) => {
    try {
      forgetAll((e && e.forget) || 0);
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  LU.events.on('wipe:forgot', (e) => {
    try {
      forgetAll((e && e.amount) || 0);
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 얼굴을 고쳤다(얼굴 고치기 시스템): 아는 사람 모두 낯설어한다. 가까울수록 더
  LU.events.on('backup:restored', () => {
    try {
      const s = st();
      for (const p of s.people) {
        if (!alive(p)) continue;
        shift(p, p.rel === 'partner' || p.rel === 'spouse' ? -12 : -6);
      }
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  LU.events.on('sculpt:done', () => {
    try {
      const s = st();
      for (const p of s.people) {
        if (!alive(p)) continue;
        shift(p, p.rel === 'partner' || p.rel === 'spouse' ? -15 : p.rel === 'parent' || p.rel === 'child' ? -10 : -4);
      }
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 몰래 도박으로 돈을 날렸다(도박 시스템): 연인·배우자가 거짓말을 알게 된다
  LU.events.on('gamble:binge', () => {
    try {
      const s = st();
      let hit = false;
      for (const p of s.people) {
        if (!alive(p)) continue;
        if (p.rel === 'partner' || p.rel === 'spouse') {
          shift(p, -10);
          hit = true;
        }
      }
      if (hit) s.log.push({ key: 'soc.report.gambleLie', level: 'warn' });
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 술에 취해 기억이 끊긴 밤(술 시스템): 같이 사는 사람·연인이 그 밤을 기억한다
  LU.events.on('drink:blackout', () => {
    try {
      const s = st();
      let hit = false;
      for (const p of s.people) {
        if (!alive(p)) continue;
        if (p.rel === 'partner' || p.rel === 'spouse') {
          shift(p, -8);
          hit = true;
        }
      }
      if (hit) s.log.push({ key: 'soc.report.blackout', level: 'warn' });
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 기절해서 실려 가면 누가 와 주는지
  LU.events.on('med:hospitalized', () => {
    try {
      const s = st();
      const came = s.people.filter((p) => {
        if (!alive(p) || p.sick) return false;
        if (p.rel === 'partner' || p.rel === 'spouse') return LU.rng.random() < 0.6 * clamp01(p.bond / 80);
        if (p.rel === 'parent' || p.rel === 'ex') return false;
        return p.bond >= 60 && LU.rng.random() < 0.3;
      });
      if (came.length) {
        for (const p of came) {
          shift(p, 3);
          contact(p);
          s.log.push({ key: 'soc.report.visited', who: p.id });
        }
      } else {
        s.log.push({ key: 'soc.report.noVisit', level: 'warn' });
        LU.events.emit('social:abandoned', {});
      }
    } catch (err) {
      console.error('[LU] 병문안 처리 실패', err);
    }
  });

  /** 옛사람 기록: 버린 그날의 관계·친밀도와 그 사람의 삶(나이·일·쉬는 곳)을 그대로 들고 간다 */
  function leftOf(p, how, gen, d) {
    return {
      id: p.id, n: p.n, g: p.g, born: p.born, t: p.t, job: p.job, hang: p.hang, src: p.src, sick: 0, gone: null,
      was: p.rel || null, bond: p.bond, how, gen, day: d,
      next: null, wed: false, kids: 0, ill: false, searching: false, searched: false, sought: false,
      knows: false, knewDay: null, told: false, doubt: 0, again: null, deadDay: null, grave: null,
    };
  }

  /** 옛사람 목록이 넘치면 가장 먼 사이부터 놓는다(죽었거나 소식이 끊긴 사람 먼저) */
  function trimLeft() {
    const s = st();
    const cap = REL.leftCap;
    if (s.left.length <= cap) return;
    const score = (p) => (p.gone ? 0 : 2) + (p.was ? 2 : 0) + Math.max(0, p.bond) / 50;
    const order = s.left.slice().sort((a, b) => score(a) - score(b) || a.day - b.day);
    while (s.left.length > cap && order.length) s.left.splice(s.left.indexOf(order.shift()), 1);
  }

  // 신분을 바꿨다(신분 시스템): 아는 사람 모두에게서 사라진다. 세탁이면 말없이 사라진 사람, 사망 위조면 그 사람들이 장례식에 왔다.
  // 사람들은 목록에서 빠져 옛사람(left)이 되고, 그 뒤 삶은 past.js가 멀리서 굴린다
  LU.events.on('identity:changed', (e) => {
    try {
      const s = st();
      const d = today();
      const how = e && e.kind === 'death' ? 'mourned' : 'left';
      const gen = Math.max(0, ((e && e.gen) || 1) - 1); // 그 사람들이 알던 이름
      // 그 사람들이 기억하는 얼굴(그때 머리)과 목소리
      s.faces[gen] = { look: LU.game.look(vars() || {}), voice: !!s.voice };
      s.voice = !!(e && e.voice);
      let n = 0;
      let close = 0;
      for (const p of s.people) {
        if (p.gone) continue;
        n += 1;
        if (p.rel || p.bond >= 30) close += 1;
        s.left.push(leftOf(p, how, gen, d));
      }
      s.people = [];
      trimLeft();
      s.search = s.search && s.search.result ? s.search : null; // 옛 이름으로 낸 출생 기록 신청은 무효
      if (n) s.log.push({ key: 'soc.report.' + how, vars: { n, close }, level: 'warn' });
      sync(vars());
    } catch (err) {
      console.error('[LU] 신분 바꾸기(관계) 실패', err);
    }
  });

  // 도시 권력이 새 후보를 찾는다: 그 길의 직업을 가진 아는 사람(뒷골목은 성격도 본다)을 후보로 채운다
  LU.events.on('power:scout', (q) => {
    try {
      if (!q || !q.out) return;
      const [a0, a1] = q.age || [25, 60];
      for (const p of st().people) {
        if (!alive(p) || p.rel === 'parent' || (q.taken && q.taken.indexOf(p.id) >= 0)) continue;
        if (p.src === 'orphanage' && age(p) < 19) continue;
        if (q.fields.indexOf(p.job || null) < 0) continue;
        if (q.traits && q.traits.indexOf(p.t) < 0) continue;
        const a = age(p);
        if (a < a0 || a > a1 + 8) continue;
        q.out.push({ pid: p.id, n: p.n, g: p.g, born: p.born, t: p.t, bond: p.bond });
      }
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 도시 권력: 아는 사람이 자리에 앉았거나 죽었다
  LU.events.on('power:fate', (e) => {
    try {
      const p = e && byId(e.pid);
      if (!p || p.gone) return;
      if (e.what === 'dead') {
        p.gone = 'dead';
        p.goneDay = today();
        if (reportable(p)) {
          st().log.push({ key: 'soc.report.died', who: p.id, level: 'warn' });
          if (p.rel || p.bond >= 30) LU.events.emit('social:grief', {});
        }
        if (p.rel === 'partner' || p.rel === 'spouse') p.rel = null;
      } else if (e.what === 'seated' && reportable(p)) st().log.push({ key: 'soc.report.rose', who: p.id, vars: { seat: e.title || '' } });
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 도시 권력: 줄을 댈 때 그 사람과의 친밀도
  LU.events.on('power:bond', (q) => {
    try {
      const p = q && byId(q.pid);
      if (p && !p.gone) q.bond = p.bond;
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });

  LU.events.on('passage:end', (V) => {
    try {
      seed();
      sync(V);
    } catch (e) {
      console.error('[LU] 관계 갱신 실패', e);
    }
  });

  /** 요약에 알릴 만한 사이인지 */
  function reportable(p) {
    return !!p.rel || p.bond >= 15 || p.owes > 0 || p.lent > 0;
  }

  /* ---------- 화면 ---------- */
  function lonelyBand(sev) {
    return sev < 0.15 ? 0 : sev < 0.4 ? 1 : sev < 0.7 ? 2 : 3;
  }

  LU.panel.row({
    id: 'social',
    icon: 'people',
    order: 30,
    get(V) {
      const b = lonelyBand(loneliness(V));
      const P = partner();
      const desc = b === 0 && P ? LU.t('soc.withPartner', { name: name(P), rel: relName(P) }) : LU.t('soc.lonely.' + b);
      return { label: LU.t('soc.label'), desc, level: [0, 3, 4, 6][b], fill: b / 3 };
    },
  });

  function statusText(p) {
    const out = [];
    const d = today();
    if (p.gone) return LU.t('soc.gone.' + p.gone);
    const idle = Math.floor(Math.max(0, now() - p.seen) / DAY);
    out.push(idle === 0 ? LU.t('soc.seenToday') : LU.t('soc.seenAgo', { days: idle }));
    if (p.sick) out.push(LU.t('soc.sick'));
    if (!p.job && p.src !== 'orphanage' && !(p.rel === 'child' && age(p) < 19)) out.push(LU.t('soc.jobless'));
    if (p.ask) out.push(LU.t('soc.asking', { amount: LU.game.money(p.ask.amount) }));
    if (p.owes) out.push(LU.t(d > p.owesDue ? 'soc.oweLate' : 'soc.owe', { amount: LU.game.money(p.owes) }));
    if (p.lent) out.push(LU.t('soc.lent', { amount: LU.game.money(p.lent) }));
    if (p.cheat) out.push(LU.t('soc.cheated'));
    if (LU.friends) for (const x of LU.friends.status(p)) out.push(x);
    return out.join(' · ');
  }

  LU.panel.add({
    id: 'social',
    icon: 'people',
    order: 14,
    html(V, esc) {
      const s = st();
      let h = '<h4>' + esc(LU.t('soc.title')) + '</h4>';
      const sev = loneliness(V);
      h += '<p' + (sev >= 0.4 ? ' class="lu-warn"' : '') + '>' + esc(LU.t('soc.lonelyLine', { state: LU.t('soc.lonely.' + lonelyBand(sev)), days: idleDays() })) + '</p>';
      const list = s.people.slice().sort((a, b) => (b.rel ? 1 : 0) - (a.rel ? 1 : 0) || (a.gone ? 1 : 0) - (b.gone ? 1 : 0) || b.bond - a.bond).slice(0, 14);
      if (!list.length) return h + '<p class="lu-muted">' + esc(LU.t('soc.nobody')) + '</p>';
      h += '<ul class="lu-conds">';
      for (const p of list) {
        h += '<li><span class="lu-cond' + (p.gone ? ' lu-muted' : '') + '">' + esc(name(p)) + '</span> <span class="lu-muted">' +
          esc(relName(p) + ' · ' + LU.t('soc.src.' + p.src) + ' · ' + LU.t('soc.age', { age: age(p) }) + (p.job ? ' · ' + LU.t('field.' + p.job) : '')) + '</span><br><span class="lu-muted">' + esc(statusText(p)) + '</span></li>';
      }
      h += '</ul>';
      if (s.search) h += '<p class="lu-muted">' + esc(LU.t(s.search.result ? 'soc.search.done.' + s.search.result : 'soc.search.waiting', { days: Math.max(0, s.search.done - today()) })) + '</p>';
      return h;
    },
  });

  LU.social = {
    REL, create, shift, contact, band, relName, name, age, byId, partner, alive, trait, support, loneliness, idleDays, sync, breakUp, seed, reportable, resolveSearch, namedLove, leftOf, trimLeft,
    _sys: sys,
  };
})(globalThis.LU);
