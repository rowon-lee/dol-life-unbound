/* 치명상·죽음 판정·사설 응급 구조 구독 (사이버펑크 묶음 4).
 *
 * 치명상
 *   모드의 폭력·사고(city:assaulted, body:hurt)가 몸에 부상을 남긴 뒤, 그 일의 종류(why·src)마다 정한 확률로
 *   치명상이 된다(RULE.lethal). 이미 골절·뇌진탕이 있으면 더 잘 되고, 보정치 body.lethal(피하 장갑)이 줄인다.
 *   원본 전투·장면의 고통으로 생긴 부상은 치명상이 되지 않는다. 연구소 안(inLab)에서는 없다.
 *   치명상이 생기면 다음 평범한 화면이 쓰러진 장면으로 바뀌고(actions.js), 거기서 고른다:
 *     구독 구조팀(구독 중이면 손목 밴드가 부른다) · 구급차(휴대폰) · 소리쳐 사람을 부른다(휴대폰 없을 때) · 혼자 피를 막는다
 * 죽음 판정
 *   도움이 올 때까지 10분마다 한 번 굴린다. i번째에 심장이 멎을 확률 = (base + step × i) × 몸 배수.
 *   몸 배수: 골절·뇌진탕, 출혈, 굶주림·탈수, 취기, 심장 손상(죽지 않는 몸의 scar_heart), body.lethal, 힘(body:power 질의).
 *   심장이 멎은 뒤 RULE.cpr.window분 안에 도움이 닿으면 심폐소생(팀마다 성공률), 늦은 만큼 뇌 손상(anoxic, 영구, 쌓임).
 *   그 안에 아무도 없으면 죽는다(RULE.permadeath). 죽지 않는 몸은 몇 시간 뒤 깨어난다(rescue:died → 영생 revive mortal).
 *   혼자 버티면 구급상자(item:use kit)가 있으면 4번, 없으면 7번 굴린 뒤 피가 멎는다. 병원비는 없고 부상은 그대로 남는다.
 * 구독(아르겐트 메디컬 응급 구조)
 *   병원 로비 창구(평일 9~18시). 기본·우선·전담. 28일마다 자동 결제(LU.pay), 못 내면 정지(출동 안 함), 14일 지나면 해지.
 *   출동한 해(365일)마다 다음 요금 +25%(최대 2배). 기본은 버려진 구역에 오지 않는다.
 *   팀이 다른 출동 중이면(busy) 공공 구급차로 넘긴다. 범죄 중 다친 것(RULE.crime)이면 7일 뒤 약관 위반으로 전액 청구, 해지, 1년 가입 거절.
 *   죽지 않는 몸이 구조팀 앞에서 죽었다 깨어나면 70%로 회사가 보고한다(identity:outed { why: rescue }).
 * 공공 구급차: 구역(zone_* 상태)·밤에 따라 늦고, 버려진 구역은 안 올 수도 있다. 청구서는 의료가 낸다.
 * 이벤트: rescue:wounded { why }, rescue:billed { amount, why }(의료가 청구서로), rescue:admitted { days, flat }
 *   (의료가 진단·치료·med:hospitalized { why: critical | wound }), rescue:saved { by, flat }, rescue:alone, rescue:died { undying },
 *   rescue:joined { tier }, rescue:lapsed, rescue:canceled { why }, rescue:clawback { amount }.
 * 자기 씨앗 s.rng(시험은 LU.rescue.rand로 바꾼다). 정산 npc(약관 위반 청구)·economy(구독료). */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const r3 = (x) => Math.round(x * 1000) / 1000;
  const has = (id) => LU.conditions.has(id);
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  // 구독. fee = 28일 요금(펜스, 물가 1), eta = 구역별 도착(분, null이면 안 옴), busy = 다른 출동 중일 확률, cpr = 심폐소생 성공률,
  // care = 병원비 가운데 회사가 내는 몫(이송비는 늘 회사)
  const TIERS = {
    basic: { fee: 15000, eta: { tower: 15, market: 20, block: 25, waste: null }, busy: 0.06, cpr: 0.6, care: 0.5 },
    priority: { fee: 60000, eta: { tower: 8, market: 10, block: 12, waste: 20 }, busy: 0.03, cpr: 0.75, care: 1 },
    dedicated: { fee: 300000, eta: { tower: 5, market: 6, block: 7, waste: 9 }, busy: 0, cpr: 0.9, care: 1, armed: true },
  };
  const TIER_IDS = Object.keys(TIERS);

  const RULE = {
    off: false,
    permadeath: true, // 아무도 제때 안 오면 죽는다(보통 몸). false면 늦게라도 실려 가 뇌 손상이 크게 남는다
    // 폭력·사고 종류마다 치명상 확률(그 일로 다친 뒤 한 번)
    lethal: {
      mug: 0.015, shark: 0.03, crew: 0.05, police: 0.03, bounty: 0.08, cleanup: 0.12, racket: 0.04, squad: 0.1, brawl: 0.02,
      crash: 0.05, hustle: 0.02, crewjob: 0.03, still: 0.02, work: 0.004, gig: 0.02, fixer: 0.03, guard: 0.02, enemy: 0.03, blackice: 0.06, gang: 0.04, gangjob: 0.03, corp: 0.06, convoy: 0.04, raid: 0.04, ripper: 0.04, stalker: 0.03, race: 0.05, bond: 0.03, riot: 0.02, looting: 0.03, hunt: 0.05, revenge: 0.04,
    },
    serious: 0.3, // 이미 있는 골절·뇌진탕 하나마다 치명상·심장 멎을 확률 +30%
    // 범죄 중 다친 것: 구독 약관 위반
    crime: ['crew', 'crewjob', 'police', 'bounty', 'squad', 'still', 'fixer', 'blackice', 'overdose', 'gangjob', 'convoy', 'ripper', 'race', 'looting'],
    save: { base: 0.05, step: 0.03, block: 10, max: 12 },
    self: { kit: 4, bare: 7, kitMul: 0.6 },
    cpr: { window: 8, public: 0.5 },
    // 공공 구급차: 구역별 도착(분), 밤 배수, 안 올 확률 [낮, 밤]
    pub: { eta: { tower: 12, market: 20, block: 30, waste: 50 }, night: 1.3, noShow: { waste: [0.15, 0.4], block: [0.03, 0.1] } },
    // 소리쳐 사람을 부를 때 누가 신고해 줄 확률 [낮, 밤], 신고까지 더 걸리는 분
    shout: { odds: { tower: [0.9, 0.6], market: [0.8, 0.45], block: [0.6, 0.3], waste: [0.3, 0.1] }, delay: 10 },
    // 병원비(펜스, 물가 1): 이송, 응급 수술, 집중 치료 하루. 입원 날수
    cost: { ride: 45000, surgery: 150000, icu: 90000 },
    days: { stable: 2, flat: 4, late: 6 },
    // 구독
    desk: { hours: [9, 18], minutes: 30 },
    every: 28,
    cancelAfter: 14, // 정지된 채 이만큼 지나면 해지
    surcharge: { per: 0.25, max: 1, days: 365 },
    claw: { days: 7, call: 200000, ban: 365 }, // 약관 위반: 7일 뒤 병원비 전액 + 출동비, 1년 가입 거절
    outOdds: 0.7, // 죽지 않는 몸이 구조팀 앞에서 깨어나면 회사가 보고할 확률
    shot: { odds: 0.1 }, // 전담팀이 버려진 구역에서 길을 막은 사람을 쏠 확률(신문)
    anoxia: { base: 0.12, perMin: 0.05, late: 0.5 }, // 심장이 멎었다 돌아오면 뇌 손상 = base + 늦은 분 × perMin
    wake: [3, 8], // 죽지 않는 몸이 깨어나는 데 걸리는 시간(시간)
    trauma: { saved: 150, revived: 400, alone: 250 },
    bledOut: 7, // 혼자 버텼으면 빈혈 날수
  };

  LU.conditions.define({
    id: 'anoxic', // 심장이 멎었던 동안 뇌에 산소가 끊겨 남은 손상(영구)
    effects: [M('mind.focus', 0.55), M('edu.studyGain', 0.5), M('body.workPerf', 0.75), A('mind.mood', -8)],
  });
  LU.conditions.define({
    id: 'bledOut', // 피를 많이 흘리고 병원에 안 감: 빈혈
    effects: [A('body.tirednessPerHour', 15), M('body.labour', 0.6), M('body.healRate', 0.7), A('mind.mood', -6)],
  });
  LU.conditions.define({
    id: 'icuWard', // 중환자실·외상 병동: 배고픔·목마름 거의 안 오르고 피로가 안 쌓임
    hidden: true,
    effects: [M('body.labour', 0.2), M('need.hungerRate', 0.05), M('need.thirstRate', 0.05), M('need.hygieneRate', 0.3), A('mind.stressPerHour', -20), A('body.tirednessPerHour', -200), A('mind.mood', -10)],
  });
  LU.conditions.define({ id: 'dying', hidden: true, effects: [] });
  LU.conditions.define({ id: 'rescueSub', hidden: true, effects: [A('mind.stressPerHour', -1)] });

  const st = () => LU.state.sys('rescue');
  const today = () => LU.state.core().day;
  const now = () => LU.clock.now();
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);

  function rand() {
    if (LU.rescue && LU.rescue.rand) return LU.rescue.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x5e1c7a3b) >>> 0;
    return LU.rng._next(s);
  }

  function fresh() {
    return {
      rng: null,
      sub: null, // { tier, next(일), late(정지된 날, 없으면 null), since }
      calls: [], // 출동한 날(할증)
      ban: null, // 가입 거절 끝나는 날
      claws: [], // { day, amount }
      pend: null, // { why, at }
      dead: null, // { day, why, lines, age }
      flats: 0, // 심장이 멎었던 횟수
      anoxia: 0, // 뇌 손상(0~1)
      saved: 0,
      bled: null, // 빈혈 끝나는 날
      log: [],
    };
  }

  /* ---------- 몸 읽기 ---------- */
  function seriousCount() {
    let n = 0;
    for (const c of LU.conditions.all()) if (/^(fracture|concussion)_/.test(c.id)) n++;
    return n;
  }
  function zone() {
    for (const z of ['tower', 'block', 'waste']) if (has('zone_' + z)) return z;
    return 'market';
  }
  function hourOf(nowI) {
    if (nowI && nowI.hour != null) return nowI.hour;
    const c = LU.clock.current && LU.clock.current();
    return c ? Math.floor(c.minuteOfDay / 60) : 12;
  }
  const isNight = (h) => h >= 21 || h < 6;

  /** 심장이 멎을 확률에 곱하는 몸 배수 */
  function bodyMul(V) {
    V = vars(V);
    let m = 1 + RULE.serious * seriousCount();
    if (has('bleeding')) m *= 1.3;
    if (has('starving') || has('dehydrated')) m *= 1.2;
    if (V && typeof V.drunk === 'number' && V.drunk > 300) m *= 1.25;
    const heart = LU.conditions.get('scar_heart');
    if (heart) m *= 1 + heart.severity;
    m *= LU.mod.value('body.lethal', 1);
    const q = { V };
    LU.events.emit('body:power', q);
    const p = typeof q.power === 'number' ? q.power : 50;
    m *= clamp(1.3 - p / 250, 0.5, 1.3);
    return m;
  }

  /* ---------- 치명상 ---------- */
  /** 폭력·사고 뒤 치명상 굴림. why = RULE.lethal 키, odds를 주면 그 확률로 */
  function roll(why, odds) {
    const s = st();
    if (!s || RULE.off || s.dead || s.pend || has('inLab')) return false;
    const V = vars();
    if (V && V.statFreeze === true) return false;
    const base = odds != null ? odds : RULE.lethal[why] || 0;
    if (!(base > 0)) return false;
    const p = base * (1 + RULE.serious * seriousCount()) * LU.mod.value('body.lethal', 1);
    if (rand() >= p) return false;
    wound(why);
    return true;
  }
  /** 치명상을 입었다(장면은 다음 평범한 화면에서) */
  function wound(why) {
    const s = st();
    s.pend = { why: why || 'mug', at: now() };
    LU.conditions.apply('dying', { severity: 1, src: 'rescue' });
    LU.events.emit('rescue:wounded', { why: s.pend.why });
    return s.pend;
  }

  /* ---------- 구독 ---------- */
  function surchargeMul() {
    const s = st();
    const d = today();
    const n = s.calls.filter((x) => d - x < RULE.surcharge.days).length;
    return 1 + Math.min(RULE.surcharge.max, RULE.surcharge.per * n);
  }
  function feeOf(tier) {
    return Math.round(LU.pay.price(TIERS[tier].fee) * surchargeMul() * LU.mod.value('rescue.fee', 1));
  }
  function deskOpen(nowI) {
    return !!nowI && nowI.weekDay >= 2 && nowI.weekDay <= 6 && nowI.hour >= RULE.desk.hours[0] && nowI.hour < RULE.desk.hours[1];
  }
  function banned() {
    const s = st();
    return s.ban != null && today() < s.ban;
  }
  function active() {
    const s = st();
    return !!(s && s.sub && s.sub.late == null);
  }
  /** 가입·바꾸기: 첫 28일 요금을 바로 낸다 */
  function join(tier, V) {
    const s = st();
    if (!TIERS[tier] || banned()) return null;
    if (s.sub && s.sub.tier === tier && s.sub.late == null) return null;
    const fee = feeOf(tier);
    if (!LU.pay.charge(fee, vars(V), 'rescue')) return null;
    s.sub = { tier, next: today() + RULE.every, late: null, since: (s.sub && s.sub.since) || today() };
    sync();
    LU.events.emit('rescue:joined', { tier });
    return { fee, tier };
  }
  function quit() {
    const s = st();
    if (!s.sub) return null;
    const tier = s.sub.tier;
    s.sub = null;
    sync();
    LU.events.emit('rescue:canceled', { why: 'quit' });
    return { tier };
  }
  /** 정지된 구독을 바로 내고 살린다 */
  function payLate(V) {
    const s = st();
    if (!s.sub || s.sub.late == null) return null;
    const fee = feeOf(s.sub.tier);
    if (!LU.pay.charge(fee, vars(V), 'rescue')) return null;
    s.sub.late = null;
    s.sub.next = today() + RULE.every;
    sync();
    return { fee };
  }

  /* ---------- 장면에서 고르기 ---------- */
  /** 고를 수 있는 것: [{ arg, label, vars?, disabled? }] */
  function options(V, nowI) {
    const s = st();
    const z = zone();
    const out = [];
    if (s.sub) {
      const T = TIERS[s.sub.tier];
      const o = { arg: 'sub', label: 'rescue.opt.sub', vars: { tier: LU.t('rescue.tier.' + s.sub.tier) } };
      if (s.sub.late != null) o.disabled = 'rescue.why.suspended';
      else if (T.eta[z] == null) o.disabled = 'rescue.why.zone';
      out.push(o);
    }
    if (!has('noPhone')) out.push({ arg: 'call', label: 'rescue.opt.call' });
    else out.push({ arg: 'shout', label: 'rescue.opt.shout' });
    out.push({ arg: 'self', label: 'rescue.opt.self' });
    return out;
  }

  /** 도착 시각(분)과 누가 오는지. 아무도 안 오면 eta null */
  function arrival(arg, V, nowI, lines) {
    const s = st();
    const z = zone();
    const night = isNight(hourOf(nowI));
    const pub = (extra) => {
      const ns = RULE.pub.noShow[z];
      if (ns && rand() < ns[night ? 1 : 0]) {
        lines.push({ key: 'rescue.line.noShow' });
        return { eta: null, by: null };
      }
      return { eta: Math.round(RULE.pub.eta[z] * (night ? RULE.pub.night : 1) + (extra || 0)), by: 'public' };
    };
    if (arg === 'sub' && s.sub && s.sub.late == null && TIERS[s.sub.tier].eta[z] != null) {
      const T = TIERS[s.sub.tier];
      if (rand() < T.busy) {
        lines.push({ key: 'rescue.line.busy' });
        return pub(10);
      }
      lines.push({ key: 'rescue.line.band.' + s.sub.tier });
      return { eta: T.eta[z], by: s.sub.tier };
    }
    if (arg === 'call' && !has('noPhone')) {
      lines.push({ key: 'rescue.line.call' });
      return pub(0);
    }
    if (arg === 'shout') {
      const o = RULE.shout.odds[z][night ? 1 : 0];
      if (rand() < o) {
        lines.push({ key: 'rescue.line.shoutYes' });
        return pub(RULE.shout.delay);
      }
      lines.push({ key: 'rescue.line.shoutNo' });
      return { eta: null, by: null };
    }
    return { eta: null, by: null };
  }

  /** 죽음 판정. n번 굴려 처음 실패한 번째(없으면 0) */
  function saves(n, mul) {
    const S = RULE.save;
    for (let i = 1; i <= n; i++) {
      const f = clamp((S.base + S.step * (i - 1)) * mul, 0, 0.95);
      if (rand() < f) return i;
    }
    return 0;
  }

  /** 병원비(물가 반영) */
  function hospitalCost(days) {
    const C = RULE.cost;
    return { ride: LU.pay.price(C.ride), care: LU.pay.price(C.surgery + C.icu * days) };
  }

  /** 고른다 → { out: stable | revived | alone | dead | late, lines, exits, days, by } */
  function choose(arg, V, nowI, back) {
    const s = st();
    V = vars(V);
    if (!s.pend) return null;
    const why = s.pend.why;
    s.pend = null;
    if (has('dying')) LU.conditions.remove('dying');
    back = back || 'Domus Street';
    const lines = [{ key: 'rescue.line.down.' + (LU.i18n && LU.i18n.has && LU.i18n.has('rescue.line.down.' + why) ? why : 'any') }];
    if (has('policeWanted') && arg !== 'self') lines.push({ key: 'rescue.line.wanted' });
    let mul = bodyMul(V);
    let res;
    if (arg === 'self') {
      const q = { k: 'kit', V };
      LU.events.emit('item:use', q);
      const kit = !!q.done;
      lines.push({ key: kit ? 'rescue.line.selfKit' : 'rescue.line.selfBare' });
      if (kit) mul *= RULE.self.kitMul;
      mul *= LU.mod.value('rescue.self', 1); // 의료기술자 특기
      const n = kit ? RULE.self.kit : RULE.self.bare;
      const fail = saves(n, mul);
      res = fail ? dead(fail, null, lines, why, back) : alone(n, lines, back, V);
    } else {
      const a = arrival(arg, V, nowI, lines);
      if (a.eta == null) {
        // 아무도 안 온다: 맨손으로 버틴다
        const fail = saves(RULE.self.bare, mul);
        res = fail ? dead(fail, null, lines, why, back) : alone(RULE.self.bare, lines, back, V);
      } else {
        const n = Math.max(1, Math.ceil(a.eta / RULE.save.block));
        const fail = saves(n, mul);
        if (!fail) res = hospital('stable', a, lines, why, V);
        else {
          const flatAt = (fail - 1) * RULE.save.block + rand() * RULE.save.block;
          const gap = Math.max(0, a.eta - flatAt);
          const cpr = a.by === 'public' ? RULE.cpr.public : TIERS[a.by].cpr;
          s.flats += 1;
          if (gap <= RULE.cpr.window && rand() < cpr) {
            lines.push({ key: 'rescue.line.cpr', vars: { min: Math.max(1, Math.round(gap)) } });
            addAnoxia(RULE.anoxia.base + RULE.anoxia.perMin * gap);
            res = hospital('revived', a, lines, why, V);
          } else res = dead(fail, a, lines, why, back);
        }
      }
    }
    return res;
  }

  function addAnoxia(x) {
    const s = st();
    if (has('undying')) return; // 죽지 않는 몸은 영생 시스템이 뇌 손상을 맡는다
    s.anoxia = r3(Math.min(1, s.anoxia + x));
    sync();
  }

  function alone(n, lines, back, V) {
    const s = st();
    lines.push({ key: 'rescue.line.alone', vars: { min: n * RULE.save.block } });
    s.bled = today() + RULE.bledOut;
    if (V) LU.game.add('trauma', RULE.trauma.alone, V);
    sync();
    LU.events.emit('rescue:alone', {});
    return { out: 'alone', lines, exits: [{ label: 'rescue.exit.alone', to: back, minutes: n * RULE.save.block + 30 }] };
  }

  /** 실려 갔다: 병원비·약관·할증 */
  function hospital(out, a, lines, why, V) {
    const s = st();
    const days = RULE.days[out === 'revived' ? 'flat' : out === 'late' ? 'late' : 'stable'];
    const cost = hospitalCost(days);
    let owe = cost.ride + cost.care;
    if (a.by && TIERS[a.by]) {
      const T = TIERS[a.by];
      owe = Math.round(cost.care * (1 - T.care));
      s.calls.push(today());
      lines.push({ key: 'rescue.line.team.' + a.by, vars: { min: a.eta } });
      if (T.armed && zone() === 'waste' && rand() < RULE.shot.odds) {
        lines.push({ key: 'rescue.line.shot' });
        LU.events.emit('news:item', { key: 'news.rescue.shot', w: 2 });
      }
      if (RULE.crime.indexOf(why) >= 0) s.claws.push({ day: today() + RULE.claw.days, amount: cost.ride + cost.care + LU.pay.price(RULE.claw.call) });
      if (owe > 0) lines.push({ key: 'rescue.line.half', vars: { amount: LU.game.money(owe) } });
      else lines.push({ key: 'rescue.line.covered' });
    } else lines.push({ key: out === 'late' ? 'rescue.line.late' : 'rescue.line.ambulance', vars: { min: a.eta, amount: LU.game.money(owe) } });
    if (owe > 0) LU.events.emit('rescue:billed', { amount: owe, why: 'rescue' });
    LU.conditions.apply('icuWard', { severity: 1, until: now() + days * DAY, src: 'rescue' });
    if (V) LU.game.add('trauma', out === 'stable' ? RULE.trauma.saved : RULE.trauma.revived, V);
    s.saved += 1;
    sync();
    LU.events.emit('rescue:admitted', { days, flat: out !== 'stable' });
    LU.events.emit('rescue:saved', { by: a.by, flat: out !== 'stable' });
    lines.push({ key: 'rescue.line.days.' + out, vars: { days } });
    return { out, lines, days, by: a.by, exits: [{ label: 'rescue.exit.hospital', to: 'Hospital Foyer', minutes: 0, wiki: '<<pass ' + days * DAY + '>><<run LU.rescue.discharge()>>' }] };
  }

  /** 심장이 멎고 아무도 제때 못 살렸다 */
  function dead(fail, a, lines, why, back) {
    const s = st();
    const min = Math.round((fail - 0.5) * RULE.save.block);
    lines.push({ key: 'rescue.line.flat', vars: { min } });
    if (has('undying')) {
      const h = RULE.wake[0] + Math.floor(rand() * (RULE.wake[1] - RULE.wake[0] + 1));
      const team = a && a.by && TIERS[a.by];
      lines.push({ key: a ? 'rescue.line.wakeMorgue' : 'rescue.line.wake', vars: { hours: h } });
      LU.events.emit('rescue:died', { undying: true, why });
      if (a && rand() < (team ? RULE.outOdds : RULE.outOdds / 2)) {
        lines.push({ key: 'rescue.line.reported' });
        LU.events.emit('identity:outed', { why: 'rescue', undying: true });
      }
      if (team) s.calls.push(today());
      return { out: 'wake', lines, exits: [{ label: 'rescue.exit.wake', to: a ? 'Hospital Foyer' : back, minutes: h * 60 }] };
    }
    if (!RULE.permadeath) {
      // 늦게라도 누가 실어 간다: 뇌 손상이 크게 남는다
      s.flats += 1;
      addAnoxia(RULE.anoxia.late);
      return hospital('late', a || { eta: 60, by: 'public' }, lines, why);
    }
    lines.push({ key: a ? 'rescue.line.tooLate' : 'rescue.line.noOne' });
    // 마지막 기회: 떠 둔 뇌가 있으면 다른 시스템(인격 백업)이 새 몸으로 살려 낸다
    const q = { why, lines: [], saved: false, exits: null };
    LU.events.emit('rescue:lastChance', q);
    lines.push(...q.lines);
    if (q.saved) return { out: 'restored', lines, exits: q.exits || [{ label: 'rescue.exit.hospital', to: 'Hospital Foyer', minutes: 0 }] };
    const c = LU.clock.current && LU.clock.current();
    s.dead = { day: today(), lived: c ? c.gameDay : null, why, age: Math.round(LU.mod.value('life.age', 0)) || 18, lines: lines.slice() };
    LU.events.emit('rescue:died', { undying: false, why });
    return { out: 'dead', lines, exits: [] };
  }

  /** 병동에서 나올 때(링크의 <<pass>> 뒤): 원본 <<pass>>가 올린 피로를 비운다 */
  function discharge(V) {
    V = vars(V);
    if (V && V.statFreeze !== true) LU.game.add('tiredness', -2000, V);
    // 병동 상태(icuWard)는 기한(until)에 저절로 풀린다: 여기서 지우면 <<pass>>로 흐른 시간을 모드가 셀 때 피로가 다시 쌓인다
  }

  /** 사망 화면 줄 */
  function obituary() {
    const s = st();
    if (!s || !s.dead) return [];
    const q = { claims: [], cash: 0, bank: 0, car: 0 };
    LU.events.emit('debt:tally', q);
    q.total = q.claims.reduce((a, c) => a + (c.amount || 0), 0);
    const out = [{ key: 'rescue.dead.cert', vars: { age: s.dead.age, cause: LU.t('rescue.cause.' + (LU.i18n.has('rescue.cause.' + s.dead.why) ? s.dead.why : 'any')) } }];
    if (s.dead.lived > 0) out.push({ key: 'rescue.dead.days', vars: { days: s.dead.lived } });
    if (q.total > 0) out.push({ key: 'rescue.dead.debt', vars: { amount: LU.game.money(q.total) } });
    out.push({ key: 'rescue.dead.end' });
    return out;
  }

  /* ---------- 상태 맞추기 ---------- */
  function setCond(id, on, sev, until) {
    if (on) LU.conditions.apply(id, { severity: clamp(sev, 0.05, 1), src: 'rescue', until });
    else if (has(id)) LU.conditions.remove(id);
  }
  function sync() {
    const s = st();
    if (!s) return;
    setCond('anoxic', s.anoxia > 0, s.anoxia);
    setCond('bledOut', s.bled != null && today() < s.bled, 1);
    setCond('rescueSub', active(), 1);
    if (s.pend && !has('dying')) LU.conditions.apply('dying', { severity: 1, src: 'rescue' });
  }

  LU.registerSystem({ id: 'rescue', init: fresh });

  /* ---------- 이벤트: 폭력·사고 ---------- */
  const safe = (fn) => (e) => {
    try {
      if (st()) fn(e || {});
    } catch (err) {
      console.error('[LU] 응급 구조 처리 실패', err);
    }
  };
  // 몸이 먼저 부상을 남기고(body.js가 먼저 등록됨) 여기서 치명상을 굴린다
  LU.events.on('city:assaulted', safe((e) => roll(e.why || (e.src === 'cyber' ? 'squad' : 'mug'), e.lethal)));
  LU.events.on('body:hurt', safe((e) => roll(e.src || 'work', e.lethal)));
  // 연구소에 끌려가면 쓰러진 장면은 없던 일
  LU.events.on('lab:taken', safe(() => {
    const s = st();
    s.pend = null;
    if (has('dying')) LU.conditions.remove('dying');
  }));
  // 이름을 바꾸면 구독 계약자가 사라진다
  LU.events.on('identity:changed', safe(() => {
    const s = st();
    if (s.sub) {
      s.sub = null;
      LU.events.emit('rescue:canceled', { why: 'name' });
    }
    s.calls = [];
    s.claws = [];
    s.ban = null;
    sync();
  }));

  /* ---------- 정산 ---------- */
  LU.settle.on('npc', (ctx) => {
    const s = st();
    if (!s) return;
    const d = today();
    // 약관 위반 청구
    for (const c of s.claws.slice()) {
      if (d < c.day) continue;
      s.claws.splice(s.claws.indexOf(c), 1);
      LU.events.emit('rescue:billed', { amount: c.amount, why: 'clawback' });
      LU.events.emit('rescue:clawback', { amount: c.amount });
      ctx.report('rescue.report.clawback', { amount: LU.game.money(c.amount) }, 'bad');
      if (s.sub) {
        s.sub = null;
        LU.events.emit('rescue:canceled', { why: 'claw' });
      }
      s.ban = d + RULE.claw.ban;
    }
    sync();
  });
  LU.settle.on('economy', (ctx) => {
    const s = st();
    if (!s || !s.sub) return;
    const V = ctx.vars;
    const d = today();
    const sub = s.sub;
    if (sub.late == null) {
      // 밀린 결제일을 한꺼번에(빨리감기)
      let n = 0;
      while (sub.next <= d && n < 60) {
        const fee = feeOf(sub.tier);
        if (!LU.pay.charge(fee, V, 'rescue')) {
          sub.late = sub.next;
          ctx.report('rescue.report.lapsed', { tier: LU.t('rescue.tier.' + sub.tier) }, 'bad');
          LU.events.emit('rescue:lapsed', {});
          break;
        }
        sub.next += RULE.every;
        n++;
      }
    } else {
      // 정지 중: 날마다 다시 결제해 보고, 오래 정지되면 해지
      const fee = feeOf(sub.tier);
      if (LU.pay.charge(fee, V, 'rescue')) {
        sub.late = null;
        sub.next = d + RULE.every;
        ctx.report('rescue.report.resumed', { tier: LU.t('rescue.tier.' + sub.tier) });
      } else if (d - sub.late >= RULE.cancelAfter) {
        s.sub = null;
        ctx.report('rescue.report.canceled', null, 'bad');
        LU.events.emit('rescue:canceled', { why: 'lapse' });
      }
    }
    sync();
  });

  LU.rescue = {
    TIERS, TIER_IDS, RULE, roll, wound, bodyMul, saves, options, choose, discharge, obituary, join, quit, payLate,
    feeOf, surchargeMul, deskOpen, banned, active, zone, sync, rand: null,
  };
})(globalThis.LU);
