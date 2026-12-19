/* 정신 치료: 상담(회기·신뢰), 트라우마 상담, 항우울제 적응기·끊김 증상·재발, 위기 신호, 정신과 입원(스스로·보호 입원).
 *
 * 병(우울증·불면증·외상 후 스트레스)은 의료가 맡는다. 이 시스템은 그 병을 상태로 읽고, 치료 결과를 이벤트로 보낸다.
 *   상담       병원 로비, 월~토 9~18시. 같은 상담은 7일에 한 번만 잡힌다. 10일 안에 다시 오면 상담사와의 신뢰 bond가 쌓이고,
 *              21일 넘게 끊기면 반으로 준다. 한 번에 줄이는 우울증 남은 날 = 4 + 6 × bond.
 *   트라우마 상담  외상 후 스트레스(또는 원본 트라우마가 높을 때). 처음 두 번은 기억을 꺼내느라 스트레스가 오르고,
 *              세 번째부터 원본 트라우마를 traumamax × 3% × (0.5 + bond)씩 깎는다.
 *   항우울제    처음 14일은 적응기(adSide: 피로·집중·입맛, 약이 덜 듣고 위기가 조금 오른다).
 *              21일 넘게 먹다가 끊으면 7일 동안 끊김 증상(adStop). 90일이 안 돼서 끊었고 그 전 60일 안에 우울증이 나았으면
 *              40%로 14~60일 뒤 재발(psych:relapse).
 *   위기       우울증·트라우마·외로움·빚·중독이 쌓인 만큼 위기 점수 cr(0~100, 4일 시간 상수)가 오른다. 상담·약·연인이 내린다.
 *              40 위면 위기 신호(crisisSigns). 70 위면 날마다 가까운 사람이 알아채고 신고할 수 있고, 90 위로 3일이면 반드시.
 *              신고되면 다음 평범한 화면이 보호 입원 장면으로 바뀐다(3일, 응급 이송비 + 병동비 청구서).
 *   입원       병원 로비에서 스스로 7일 입원(청구서). 위기 점수가 크게 내려가고 상담 한 번으로 친다.
 *   위기 상담 전화  집에서 휴대폰으로, 하루 한 번. 무료.
 * 보내는 것: psych:therapy { kind, days }, psych:admitted { fee, days, forced }, psych:relapse, psych:held, psych:called,
 *           psych:exposure, psych:stopped
 * 받는 것: med:drug { drug, until }(항우울제를 받은 때), med:cured { id }(우울증이 나은 날). 정산 body(약·재발), social(위기). */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const r3 = (x) => Math.round(x * 1000) / 1000;
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });
  const st = () => LU.state.sys('psych');
  const today = () => LU.state.core().day;
  const now = () => LU.clock.now();
  const has = (id) => LU.conditions.has(id);
  const sev = (id) => {
    const c = LU.conditions.get(id);
    return c ? c.severity || 0 : 0;
  };
  /** 의료가 진단을 붙인 병(진단 전에는 상태에 증상 이름 label이 붙어 있다) */
  const dx = (id) => {
    const c = LU.conditions.get(id);
    return !!c && !c.label;
  };
  const rand = () => (LU.psych && LU.psych.rand ? LU.psych.rand() : LU.rng.random());

  const RULE = {
    hours: [9, 18], // 상담실(월~토)
    every: 7, // 같은 상담 사이 날
    talk: { price: 7000, minutes: 60, base: 4, bond: 6, stress: 300 },
    trauma: { price: 12000, minutes: 90, base: 8, bond: 10, cut: 0.03, exposure: 2, exposeStress: 400, need: 0.25 },
    bond: { gain: 0.2, keep: 10, lose: 21 },
    care: 14, // 마지막 상담 뒤 이만큼은 상담을 받는 중(inTherapy)
    ad: { onset: 14, stopAfter: 21, stopDays: 7, gap: 1, relapseWithin: 60, relapseCourse: 90, relapseOdds: 0.4, relapseWait: [14, 60] },
    crisis: {
      tau: 4, signs: 40, danger: 70, notice: 0.2, certain: 90, certainDays: 3, cancel: 50,
      w: { dep: 40, trauma: 30, depressed: 15, gloomy: 6, lonely: 15, debt: 15, habit: 5, ptsd: 10, disgraced: 8, therapy: 8, therapyBond: 10, drug: 10, partner: 6, activation: 8, hollow: 20 },
      episode: { add: 20, severe: 60 }, // 개조 발작(cyber:episode)이 위기 점수에 바로 더한다
      debts: ['medicalDebt', 'sharkDebt', 'debtOverdue', 'rentOverdue', 'fineOverdue', 'garnish', 'sharkHounded'],
      habits: ['alcDep', 'gambleDep', 'withdrawal', 'alcWithdrawal', 'drugDep', 'drugWithdrawal', 'senseDep', 'senseWithdrawal'],
    },
    hold: { days: 3, emergency: 45000, after: 35 },
    ward: { days: 7, perDay: 30000, after: 20 },
    call: { minutes: 30, stress: 200, cut: 8 },
  };

  LU.conditions.define({ id: 'adSide', effects: [A('body.tirednessPerHour', 4), M('mind.focus', 0.92), M('need.hungerRate', 0.85), A('mind.mood', -3)] });
  LU.conditions.define({ id: 'adStop', effects: [A('mind.mood', -10), M('mind.focus', 0.85), A('mind.stressPerHour', 6), A('body.tirednessPerHour', 3)] });
  LU.conditions.define({ id: 'crisisSigns', effects: [A('mind.mood', -6), M('need.hungerRate', 0.8), M('body.workPerf', 0.9), M('social.impression', 0.92)] });
  // 병동: 끼니와 잠이 정해져 있다. 배고픔·목마름이 거의 안 오르고 스트레스가 내려간다(입원하는 때에 배고픔·목마름·피로를 비운다)
  LU.conditions.define({ id: 'psychWard', hidden: true, effects: [M('body.labour', 0.3), M('need.hungerRate', 0.05), M('need.thirstRate', 0.05), M('need.hygieneRate', 0.3), A('mind.stressPerHour', -30), A('body.tirednessPerHour', -200), A('mind.mood', -8)] });
  LU.conditions.define({ id: 'inTherapy', hidden: true, effects: [A('mind.mood', 4), A('mind.stressPerHour', -2)] });

  function vars(V) {
    return V || (typeof State !== 'undefined' && State.variables ? State.variables : null);
  }
  function traumaRatio(V) {
    V = vars(V);
    return V && typeof V.trauma === 'number' && V.traumamax > 0 ? clamp(V.trauma / V.traumamax, 0, 1) : 0;
  }

  /* ---------- 상담 ---------- */
  /** 상담실이 여는지(now = LU.actions.nowInfo) */
  function open(nowI) {
    return !!nowI && nowI.weekDay !== 1 && nowI.hour >= RULE.hours[0] && nowI.hour < RULE.hours[1];
  }
  /** 다음 상담까지 남은 날(0이면 지금 잡힌다) */
  function wait(kind) {
    const s = st();
    const last = kind === 'trauma' ? s.tLast : s.last;
    return last == null ? 0 : Math.max(0, RULE.every - (today() - last));
  }
  function canTalk() {
    return dx('depression') || dx('insomnia') || has('crisisSigns') || has('adStop');
  }
  function canTrauma(V) {
    return dx('ptsd') || has('dutyStress') || traumaRatio(V) >= RULE.trauma.need;
  }
  /** 상담사와의 신뢰: 상담(어느 쪽이든) 사이가 10일 안이면 쌓이고, 21일 넘게 끊기면 반으로 준 뒤 조금만 쌓인다 */
  function bondStep(s) {
    const B = RULE.bond;
    const prev = [s.last, s.tLast].filter((x) => x != null);
    if (!prev.length) s.bond = B.gain;
    else {
      const gap = today() - Math.max(...prev);
      if (gap > B.lose) s.bond *= 0.5;
      s.bond = Math.min(1, s.bond + (gap <= B.keep ? B.gain : B.gain / 2));
    }
    s.bond = r3(s.bond);
  }

  /** 상담 한 번. → { days } | null */
  function talk(V) {
    const s = st();
    V = vars(V);
    if (wait('talk') > 0) return null;
    bondStep(s);
    s.last = today();
    s.sessions++;
    const T = RULE.talk;
    const days = Math.round((T.base + T.bond * s.bond) * 10) / 10;
    if (V) LU.game.add('stress', -T.stress, V);
    s.cr = r3(Math.max(0, s.cr - (5 + 10 * s.bond)));
    sync();
    LU.events.emit('psych:therapy', { kind: 'talk', days });
    return { days, bond: s.bond, n: s.sessions };
  }

  /** 트라우마 상담 한 번. → { days, exposure, cut } | null */
  function trauma(V) {
    const s = st();
    V = vars(V);
    if (wait('trauma') > 0) return null;
    bondStep(s);
    s.tLast = today();
    s.tSessions++;
    const T = RULE.trauma;
    const exposure = s.tSessions <= T.exposure;
    let cut = 0;
    if (V && exposure) {
      LU.game.add('stress', T.exposeStress, V);
      LU.events.emit('psych:exposure', {});
    } else if (V && typeof V.traumamax === 'number') {
      cut = Math.round(V.traumamax * T.cut * (0.5 + s.bond));
      LU.game.add('trauma', -cut, V);
    }
    const days = Math.round((T.base + T.bond * s.bond) * 10) / 10;
    sync();
    LU.events.emit('psych:therapy', { kind: 'trauma', days: exposure ? days / 2 : days });
    return { days, exposure, cut, n: s.tSessions };
  }

  /* ---------- 입원 ---------- */
  function admit(days, fee, forced) {
    const s = st();
    const V = vars();
    if (V && V.statFreeze !== true) for (const k of ['hunger', 'thirst', 'tiredness']) LU.game.add(k, -2000, V);
    s.ward = now() + days * DAY;
    s.cr = forced ? RULE.hold.after : RULE.ward.after;
    s.hold = null;
    s.danger = 0;
    // 병동 상담은 상담 한 번으로 친다
    bondStep(s);
    s.last = today();
    s.sessions++;
    s.admits++;
    sync();
    LU.events.emit('psych:admitted', { fee, days, forced: !!forced });
    if (forced) LU.events.emit('psych:held', {});
  }
  function wardFee() {
    return LU.pay.price(RULE.ward.perDay * RULE.ward.days);
  }
  function holdFee() {
    return LU.pay.price(RULE.hold.emergency + RULE.ward.perDay * RULE.hold.days);
  }
  /** 스스로 입원(시간은 동작이 <<pass>>로 흘린다) */
  function ward() {
    if (inWard()) return null;
    const fee = wardFee();
    admit(RULE.ward.days, fee, false);
    return { fee, days: RULE.ward.days };
  }
  /** 보호 입원(신고된 뒤 장면에서) */
  function hold() {
    const s = st();
    if (!s.hold) return null;
    const fee = holdFee();
    admit(RULE.hold.days, fee, true);
    return { fee, days: RULE.hold.days, who: s.who };
  }
  function inWard() {
    const s = st();
    return s.ward != null && now() < s.ward;
  }

  /** 병동에서 나온다(<<pass>> 바로 뒤): 원본은 흐른 시간만큼 피로를 올리지만 병동에서는 밤마다 잤다 */
  function discharge(V) {
    V = vars(V);
    if (V && V.statFreeze !== true) LU.game.add('tiredness', -2000, V);
  }

  /** 위기 상담 전화 */
  function call(V) {
    const s = st();
    V = vars(V);
    if (s.call === today()) return null;
    s.call = today();
    s.calls++;
    if (V) LU.game.add('stress', -RULE.call.stress, V);
    s.cr = r3(Math.max(0, s.cr - RULE.call.cut));
    sync();
    LU.events.emit('psych:called', {});
    return true;
  }

  /* ---------- 위기 ---------- */
  /** 위기 점수의 목표(0~100) */
  function crisisTarget(V) {
    const s = st();
    const W = RULE.crisis.w;
    let t = 0;
    t += W.dep * sev('depression');
    t += W.trauma * traumaRatio(V);
    if (has('depressed')) t += W.depressed;
    else if (has('gloomy')) t += W.gloomy;
    t += W.lonely * sev('lonely');
    t += W.debt * Math.max(0, ...RULE.crisis.debts.map((id) => (has(id) ? Math.min(1, sev(id) || 0.5) : 0)));
    for (const id of RULE.crisis.habits) if (has(id)) t += W.habit;
    t += W.ptsd * sev('ptsd');
    t += W.hollow * sev('hollow'); // 개조로 깎인 인간성
    if (has('disgraced')) t += W.disgraced;
    if (has('inTherapy')) t -= W.therapy + W.therapyBond * s.bond;
    if (s.ad.until != null && s.ad.until > now()) t -= W.drug * (1 - sev('adSide'));
    if (has('adSide')) t += W.activation * sev('adSide');
    if (has('married') || has('inLove')) t -= W.partner;
    return clamp(t, 0, 100);
  }

  /** 상태를 저장값에 맞춘다 */
  function sync() {
    const s = st();
    const T = now();
    const C = RULE.crisis;
    if (s.cr >= C.signs) LU.conditions.apply('crisisSigns', { severity: clamp(s.cr / 100, 0, 1), src: 'psych' });
    else if (has('crisisSigns')) LU.conditions.remove('crisisSigns');
    if (inWard()) LU.conditions.apply('psychWard', { severity: 1, until: s.ward, src: 'psych' });
    else if (has('psychWard')) LU.conditions.remove('psychWard');
    if (s.last != null && today() - s.last < RULE.care) LU.conditions.apply('inTherapy', { severity: Math.max(0.2, s.bond), src: 'psych' });
    else if (has('inTherapy')) LU.conditions.remove('inTherapy');
    // 항우울제 적응기
    const onset = RULE.ad.onset * DAY;
    if (s.ad.start != null && s.ad.until > T && T - s.ad.start < onset) {
      LU.conditions.apply('adSide', { severity: r3(Math.max(0.05, 1 - (T - s.ad.start) / onset)), until: s.ad.start + onset, src: 'psych' });
    } else if (has('adSide')) LU.conditions.remove('adSide');
    if (s.ad.stop != null && T < s.ad.stop) LU.conditions.apply('adStop', { severity: 1, until: s.ad.stop, src: 'psych' });
    else if (has('adStop')) LU.conditions.remove('adStop');
  }

  /** 약을 끊었다(end = 마지막 약이 끝난 때) */
  function stopped(end) {
    const s = st();
    const A2 = RULE.ad;
    const dur = (end - s.ad.start) / DAY;
    if (dur >= A2.stopAfter && end + A2.stopDays * DAY > now()) {
      s.ad.stop = end + A2.stopDays * DAY;
      s.log.push({ key: 'psych.report.stopped', level: 'warn' });
      LU.events.emit('psych:stopped', {});
    }
    const endDay = Math.floor(end / DAY);
    if (s.ad.cured != null && endDay - s.ad.cured <= A2.relapseWithin && dur < A2.relapseCourse && s.relapse == null && rand() < A2.relapseOdds) {
      const w = A2.relapseWait;
      s.relapse = today() + Math.round(w[0] + (w[1] - w[0]) * rand());
    }
    s.ad.start = null;
    s.ad.until = null;
  }

  const sys = LU.registerSystem({
    id: 'psych',
    RULE,
    init() {
      return {
        bond: 0, last: null, sessions: 0, tLast: null, tSessions: 0,
        cr: 0, danger: 0, top: 0, hold: null, who: null, ward: null, admits: 0, holds: 0,
        call: null, calls: 0,
        ad: { start: null, until: null, stop: null, cured: null },
        relapse: null, log: [],
      };
    },
    onTick(minutes, ctx) {
      const s = ctx.state;
      const V = ctx.vars;
      if (V && V.statFreeze === true) return;
      const T = now();
      if (s.ad.start != null && s.ad.until != null && T - s.ad.until >= RULE.ad.gap * DAY) stopped(s.ad.until);
      sync();
    },
  });

  /* ---------- 정산 ---------- */
  LU.settle.on('body', (ctx) => {
    const s = st();
    if (s.relapse != null && today() >= s.relapse) {
      s.relapse = null;
      ctx.report('psych.report.relapse', null, 'bad');
      LU.events.emit('psych:relapse', {});
    }
    for (const x of s.log) ctx.report(x.key, x.vars, x.level);
    s.log = [];
    sync();
  });

  LU.settle.on('social', (ctx) => {
    const s = st();
    const V = vars();
    const C = RULE.crisis;
    if (has('inLab') || inWard()) {
      sync();
      return;
    }
    const days = ctx.days;
    const target = crisisTarget(V);
    s.cr = r3(s.cr + (target - s.cr) * (1 - Math.exp(-days / C.tau)));
    s.top = Math.max(s.top || 0, s.cr);
    const wasSigns = has('crisisSigns');
    if (s.cr >= C.danger) s.danger += days;
    else s.danger = 0;
    if (s.hold && s.cr < C.cancel) s.hold = null;
    if (!s.hold && s.cr >= C.danger) {
      // 누가 알아채는가: 외로울수록 아무도 모른다
      const alone = sev('lonely') >= 0.6;
      let p = C.notice * (alone ? 0.25 : 1) * (has('married') || has('inLove') ? 1.5 : 1);
      const certain = s.cr >= C.certain && s.danger >= C.certainDays;
      if (certain || rand() < 1 - Math.pow(1 - Math.min(1, p), days)) {
        const who = has('married') || has('inLove') ? 'partner' : LU.conditions.all().some((c) => /^pos_/.test(c.id)) ? 'work' : alone ? 'neighbor' : 'friend';
        s.hold = { at: now() };
        s.who = who;
        s.holds++;
        ctx.report('psych.report.noticed.' + who, null, 'bad');
      }
    }
    sync();
    if (!wasSigns && has('crisisSigns')) ctx.report('psych.report.signs', null, 'warn');
  });

  // 항우울제를 받았다(의료): 하루 안에 이어 먹으면 같은 복용, 아니면 새로 시작(적응기부터)
  LU.events.on('med:drug', (e) => {
    try {
      if (!e || e.drug !== 'antidepressant') return;
      const s = st();
      const T = now();
      if (s.ad.start != null && s.ad.until != null && T - s.ad.until >= RULE.ad.gap * DAY) stopped(s.ad.until);
      if (s.ad.start == null) s.ad.start = T;
      s.ad.until = e.until;
      sync();
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 개조 발작(개조 시스템): 사람들이 본 일이라 위기 점수가 바로 오른다
  LU.events.on('cyber:episode', (e) => {
    try {
      const s = st();
      const E = RULE.crisis.episode;
      s.cr = r3(Math.min(100, s.cr + (e && e.severe ? E.severe : E.add)));
      sync();
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  LU.events.on('med:cured', (e) => {
    try {
      if (e && e.id === 'depression') st().ad.cured = today();
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 연구소에 끌려가면 보호 입원 신고는 없던 일이 된다
  LU.events.on('lab:taken', () => {
    try {
      st().hold = null;
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });

  LU.psych = { RULE, discharge, open, wait, canTalk, canTrauma, talk, trauma, ward, hold, call, inWard, wardFee, holdFee, crisisTarget, traumaRatio, sync, rand: null, _sys: sys };
})(globalThis.LU);
