/* 직업 (P2): 분야 10개 × 직급 5단계. 구인 게시판에서 지원하고, 근무표대로 일하고,
 * 금요일마다 급여를 받고, 근무·평가·학력으로 승진한다. 직급이 오르면 직위 권한이 생긴다.
 *
 * 원본 DoL의 일자리(카페 서빙, 농장, 술집 등)는 그대로 둔다. 원본이 주는 돈은 경제 장부에 잡힌다.
 * 모드 일자리는 정해진 요일·시간에 일하는 계약직이다(주인공이 학생이라 평일 저녁·주말 근무).
 *   지원   사무실 건물 로비의 구인 게시판(모드 패시지 "LU Jobs"). 분야마다 입사 조건(과목 등급·자격증).
 *          성적·첫인상(위생)·무단결석에 따라 붙거나 떨어진다. 떨어지면 그 분야는 7일 뒤 다시.
 *          그 분야 학과 졸업장이 있으면 한 단계 위로, 예전에 다녔으면 그때 직급 바로 아래로 들어간다.
 *   근무   근무지 패시지에서 시작 30분 전부터 끝나기 1시간 전까지 "근무하기" 링크.
 *          지금부터 근무가 끝나는 시각까지 원본 시간을 흘린다. 15분 넘게 늦으면 지각.
 *          일한 시간만큼 급여가 쌓이고 피로·스트레스가 오른다. 집중력(mind.focus)이 근무 평가를 정한다.
 *   승진   (work 단계 정산) 그 직급에서 근무 횟수·평가·학력(분야 학과 자격증 비율)이 차면 한 단계 위로.
 *          시급은 직급마다 크게 오른다(×1 → ×3.2). 평가가 30 아래로 떨어지면 강등.
 *   경고   빠진 근무일마다 경고, 3번이면 해고. 빠짐없이 8번 일하면 경고 하나 지움.
 *   권한   직위 상태(pos_<분야>, 심각도 = 직급/4)가 다른 시스템에 보정치를 건다:
 *          직원 할인(econ.priceMul), 신용 보증(econ.creditBonus), 인상(social.impression), 학습(edu.studyGain).
 *          직급이 오르면 근무지에서 쓰는 권한 동작이 열린다: 직원 식사, 휴게실, 샴푸대, 탕비실 커피,
 *          부하에게 근무 맡기기(관리자), 집에서 근무하기(사무·IT 대리 이상).
 * 다른 시스템과는 상태(cert, credential, truant, pos_*), 보정치, 결제 창구(LU.pay), 이벤트(food:consumed)로만 이어진다. */
(function (LU) {
  'use strict';

  const BOARD = { place: 'LU Jobs', lobby: 'Office Lobby', lobbyExit: 'High Street' };
  const HOME = 'Bedroom';

  /* 분야. place/exit: 근무지 패시지와 그 평소 갈래에만 있는 원본 링크 대상(동작 틀 requires).
   * dept: 승진에 필요한 학과(시립 전문학교). wage: 직급 0 시급(펜스, 물가 1 기준).
   * hours: { 요일(1~7 = 일~토): [시작, 끝] }. entry: 입사 조건(과목 등급, 자격증, 평균 등급).
   * power: 직위 보정치(직급 4에서 이만큼, 직급에 비례). perks: 직급별 근무지 권한 동작. */
  const FIELDS = {
    retail: {
      place: 'Supermarket', exit: 'Shopping Centre', dept: 'business', wage: 500,
      hours: { 3: [16, 20], 5: [16, 20], 7: [10, 16] }, entry: {},
      power: [{ stat: 'econ.priceMul', mul: 0.8 }],
      perks: [{ id: 'leftovers', rank: 1, minutes: 5, food: { hunger: 600 } }],
    },
    office: {
      place: 'Office Lobby', exit: 'High Street', dept: 'business', wage: 700,
      hours: { 2: [16, 19], 4: [16, 19], 6: [16, 19] }, entry: { cert: 'computer' }, remote: 2,
      power: [{ stat: 'econ.creditBonus', add: 80 }],
      perks: [{ id: 'coffee', rank: 1, minutes: 10, stats: { tiredness: -150 }, food: { thirst: 300 } }],
    },
    food: {
      place: 'Ocean Breeze', exit: 'Cliff Street', dept: 'culinary', wage: 520,
      hours: { 1: [9, 15], 6: [17, 21], 7: [9, 15] }, entry: {},
      power: [{ stat: 'econ.priceMul', mul: 0.85 }],
      perks: [{ id: 'staffMeal', rank: 1, minutes: 20, food: { hunger: 1300, thirst: 400 } }],
    },
    care: {
      place: 'Hospital Foyer', exit: 'Hospital front', dept: 'health', wage: 650,
      hours: { 2: [17, 21], 5: [17, 21], 7: [12, 18] }, entry: { grade: { science: 0 } },
      power: [{ stat: 'social.impression', mul: 1.1 }],
      perks: [{ id: 'restRoom', rank: 1, minutes: 60, stats: { tiredness: -400, stress: -400 } }],
    },
    culture: {
      place: 'Museum', exit: 'Oxford Street', dept: 'humanities', wage: 600,
      hours: { 1: [10, 16], 4: [16, 19], 7: [10, 16] }, entry: { grade: { history: 0 } },
      power: [{ stat: 'social.impression', mul: 1.2 }],
      perks: [{ id: 'quietHall', rank: 2, minutes: 30, stats: { stress: -300 } }],
    },
    logistics: {
      place: 'Docks', exit: 'Mer Street', dept: 'logistics', wage: 620,
      hours: { 2: [17, 21], 4: [17, 21], 7: [8, 14] }, entry: {}, delegate: 2,
      power: [{ stat: 'econ.creditBonus', add: 30 }],
      perks: [],
    },
    law: {
      place: 'Police Station', exit: 'Barb Street', dept: 'law', wage: 700,
      hours: { 3: [16, 20], 5: [16, 20], 7: [10, 14] }, entry: { grade: { history: 1 } },
      power: [{ stat: 'social.impression', mul: 1.15 }, { stat: 'econ.creditBonus', add: 50 }],
      perks: [{ id: 'coffee', rank: 1, minutes: 10, stats: { tiredness: -150 }, food: { thirst: 300 } }],
    },
    beauty: {
      place: 'Hairdressers', exit: 'Shopping Centre', dept: 'design', wage: 520,
      hours: { 6: [16, 20], 7: [10, 17] }, entry: {},
      power: [{ stat: 'social.impression', mul: 1.15 }],
      perks: [{ id: 'shampoo', rank: 1, minutes: 20, stats: { hygiene: -1000 } }],
    },
    it: {
      place: 'Office Lobby', exit: 'High Street', dept: 'it', wage: 800,
      hours: { 3: [16, 20], 5: [16, 20] }, entry: { cert: 'computer' }, remote: 2,
      power: [{ stat: 'econ.creditBonus', add: 60 }],
      perks: [{ id: 'coffee', rank: 1, minutes: 10, stats: { tiredness: -150 }, food: { thirst: 300 } }],
    },
    edu: {
      place: 'Office Lobby', exit: 'High Street', dept: 'education', wage: 750,
      hours: { 2: [17, 20], 4: [17, 20], 7: [10, 14] }, entry: { avg: 1 },
      power: [{ stat: 'edu.studyGain', mul: 1.3 }],
      perks: [{ id: 'coffee', rank: 1, minutes: 10, stats: { tiredness: -150 }, food: { thirst: 300 } }],
    },
  };

  // 학과마다 과목 3개. 직업은 학업 내부를 모르고 학력 비율(credential)만 읽으므로, 화면에는 이 수로 바꿔 보여 준다
  const DEPT_COURSES = 3;

  const RULE = {
    ranks: 5,
    rankMul: [1, 1.3, 1.7, 2.3, 3.2],
    // 다음 직급으로: 그 직급에서 근무 횟수, 평가, 분야 학과 자격증 비율, 평균 등급
    next: [
      { shifts: 8, perf: 60, cred: 1 / 3 },
      { shifts: 12, perf: 65, cred: 2 / 3 },
      { shifts: 18, perf: 70, cred: 1 },
      { shifts: 26, perf: 75, cred: 1, avg: 1.5 },
    ],
    delegateRank: 3, // 관리자: 부하에게 근무 맡기기
    delegatePay: 0.6,
    demoteBelow: 30,
    earlyMin: 30,
    lateMin: 15,
    lastMin: 60,
    fireAt: 3,
    forgiveEvery: 8,
    retryDays: 7,
    payDay: 6, // 금요일
    tiredPerHour: 70,
    stressPerHour: 30,
  };

  // 직위 상태: 심각도 = 직급/4. 직급 0은 상태 없음
  for (const f of Object.keys(FIELDS)) LU.conditions.define({ id: 'pos_' + f, hidden: true, effects: FIELDS[f].power });

  const st = () => {
    const s = LU.state.sys('career');
    if (!s.best) s.best = {};
    if (!s.retry) s.retry = {};
    if (!s.history) s.history = [];
    return s;
  };
  const today = () => LU.state.core().day;
  const jobName = (f, r) => LU.t('job.' + f + '.' + r);

  /** from~to(절대 날짜, 둘 다 포함) 사이에 요일 목록이 몇 번 있는지. 하루씩 세지 않고 계산한다 */
  function countDays(from, to, weekDays) {
    if (to < from) return 0;
    const n = to - from + 1;
    const weeks = Math.floor(n / 7);
    let c = weeks * weekDays.length;
    for (let d = from + weeks * 7; d <= to; d++) if (weekDays.indexOf(LU.clock.weekDay(d)) >= 0) c++;
    return c;
  }

  const shiftDays = (F) => Object.keys(F.hours).map(Number);

  /** 시급 (펜스): 분야 기본 × 직급 × 물가 × 보정치(career.wage.<분야>) */
  function wage(f, rank) {
    const base = FIELDS[f].wage * RULE.rankMul[rank || 0] * LU.pay.level();
    return Math.round(LU.mod.value('career.wage.' + f, base));
  }

  /** 분야 학과 자격증 비율 (0~1, 1이면 졸업장) */
  function cred(f) {
    const c = LU.conditions.get('credential', FIELDS[f].dept);
    return c ? c.severity : 0;
  }

  /** 입사 조건. 안 되면 이유 { key, vars } */
  function blocker(f, V) {
    const e = FIELDS[f].entry;
    if (e.cert && !LU.conditions.has('cert', e.cert)) return { key: 'job.needCert', vars: { cert: LU.t('edu.course.' + e.cert) } };
    const g = LU.game.grades(V);
    if (e.avg != null && g.avg < e.avg) return { key: 'job.needAvg', vars: { grade: LU.game.gradeLetter(e.avg) } };
    for (const k of Object.keys(e.grade || {})) {
      if (g[k] < e.grade[k]) return { key: 'job.needSubject', vars: { subject: LU.t('edu.subject.' + k), grade: LU.game.gradeLetter(e.grade[k]) } };
    }
    return null;
  }

  /** 붙을 확률: 성적, 첫인상(위생), 결석(career.hire 보정) */
  function hireChance(f, V) {
    const g = LU.game.grades(V).avg;
    const impression = LU.mod.value('social.impression', 1);
    const p = 0.6 + 0.06 * g + (impression - 1) + LU.mod.value('career.hire', 0) + 0.15 * cred(f);
    return Math.max(0.05, Math.min(0.95, p));
  }

  function startRank(f) {
    const s = st();
    const byDiploma = cred(f) >= 1 ? 1 : 0;
    const byPast = Math.max(0, (s.best[f] || 0) - 1);
    return Math.min(RULE.ranks - 2, Math.max(byDiploma, byPast));
  }

  /** 다음 직급 조건과 지금 모자란 것 */
  function promotion(J, V) {
    if (J.rank >= RULE.ranks - 1) return null;
    const n = RULE.next[J.rank];
    const miss = [];
    if (J.rankShifts < n.shifts) miss.push('shifts');
    if (J.perf < n.perf) miss.push('perf');
    if (cred(J.field) + 1e-9 < n.cred) miss.push('cred');
    if (n.avg != null && LU.game.grades(V).avg < n.avg) miss.push('avg');
    return { need: n, miss };
  }

  function setPosition(J) {
    for (const f of Object.keys(FIELDS)) if (LU.conditions.has('pos_' + f) && (!J || J.field !== f)) LU.conditions.remove('pos_' + f);
    if (J && J.rank > 0) LU.conditions.apply('pos_' + J.field, { severity: J.rank / (RULE.ranks - 1), src: 'career' });
    else if (J) LU.conditions.remove('pos_' + J.field);
  }

  /** 지금 근무할 수 있는지: 근무일이고 시간 창 안 */
  function shiftNow(F, now) {
    const h = F.hours[now.weekDay];
    if (!h) return null;
    const start = h[0] * 60;
    const end = h[1] * 60;
    if (now.minuteOfDay < start - RULE.earlyMin || now.minuteOfDay > end - RULE.lastMin) return null;
    // minutes: 지금부터 끝날 때까지 흐를 시간(일찍 오면 기다린다), work: 실제로 일한 분
    return { start, end, minutes: end - now.minuteOfDay, work: end - Math.max(now.minuteOfDay, start), late: now.minuteOfDay - start > RULE.lateMin };
  }

  /** 다음 근무 (오늘 포함): { inDays, weekDay, from, to } */
  function nextShift(F, now) {
    for (let k = 0; k < 8; k++) {
      const wd = LU.clock.weekDay(now.dayIndex + k);
      const h = F.hours[wd];
      if (!h) continue;
      if (k === 0 && now.minuteOfDay > h[1] * 60 - RULE.lastMin) continue;
      return { inDays: k, weekDay: wd, from: h[0], to: h[1] };
    }
    return null;
  }

  const sys = LU.registerSystem({
    id: 'career',
    init() {
      return { job: null, retry: {}, best: {}, history: [] };
    },
  });

  function hire(f, d) {
    const s = st();
    const rank = startRank(f);
    s.job = { field: f, rank, since: d, shifts: 0, rankShifts: 0, perf: 60, warnings: 0, streak: 0, owed: 0, worked: [], perkDay: null, checked: d, paidUntil: d };
    s.best[f] = Math.max(s.best[f] || 0, rank);
    setPosition(s.job);
    LU.events.emit('job:hired', { field: f, rank });
    return rank;
  }

  function leave(why, V) {
    const s = st();
    const J = s.job;
    if (!J) return 0;
    const pay = J.owed;
    if (pay > 0) LU.pay.income(pay, V, 'wage');
    s.history.unshift({ field: J.field, rank: J.rank, from: J.since, to: today(), why, shifts: J.shifts });
    if (s.history.length > 10) s.history.length = 10;
    s.job = null;
    setPosition(null);
    LU.events.emit(why === 'fired' ? 'job:fired' : 'job:quit', { field: J.field });
    return pay;
  }

  /* ---------- 정산 (work 단계) ---------- */
  LU.settle.on('work', (ctx) => {
    const s = st();
    const J = s.job;
    if (!J) return;
    const V = typeof State !== 'undefined' ? State.variables : {};
    const d = today();
    const F = FIELDS[J.field];
    // 어제까지의 근무일 중 빠진 날
    const from = J.checked + 1;
    const to = d - 1;
    if (to >= from) {
      const scheduled = countDays(from, to, shiftDays(F));
      const worked = J.worked.filter((x) => x >= from && x <= to).length;
      const missed = Math.max(0, scheduled - worked);
      J.checked = to;
      if (missed > 0) {
        J.warnings += missed;
        J.streak = 0;
        J.perf = Math.max(0, J.perf - 10 * missed);
        if (J.warnings >= RULE.fireAt) {
          const name = jobName(J.field, J.rank);
          const pay = leave('fired', V);
          ctx.report('job.fired', { job: name, pay: LU.game.money(pay) }, 'warn');
          return;
        }
        ctx.report('job.missed', { n: missed, warnings: J.warnings, max: RULE.fireAt }, 'warn');
      }
    }
    J.worked = J.worked.filter((x) => d - x < 14);
    // 강등 / 승진
    if (J.rank > 0 && J.perf < RULE.demoteBelow) {
      J.rank -= 1;
      J.rankShifts = 0;
      J.perf = 45;
      setPosition(J);
      ctx.report('job.demoted', { job: jobName(J.field, J.rank) }, 'warn');
    } else {
      const p = promotion(J, V);
      if (p && !p.miss.length) {
        J.rank += 1;
        J.rankShifts = 0;
        s.best[J.field] = Math.max(s.best[J.field] || 0, J.rank);
        setPosition(J);
        ctx.report('job.promoted', { job: jobName(J.field, J.rank), wage: LU.game.money(wage(J.field, J.rank)) });
        LU.events.emit('job:promoted', { field: J.field, rank: J.rank });
      } else if (p && p.miss.length === 1 && p.miss[0] === 'cred' && !J.credHinted) {
        // 근무·평가는 됐는데 학력만 모자라면 한 번 알려 준다
        J.credHinted = true;
        ctx.report('job.needCred', { dept: LU.t('edu.dept.' + F.dept) });
      }
    }
    // 급여: 지난번 지급 뒤로 금요일이 지났으면 쌓인 급여를 준다
    if (countDays(J.paidUntil + 1, d, [RULE.payDay]) > 0) {
      J.paidUntil = d;
      if (J.owed > 0) {
        const pay = J.owed;
        J.owed = 0;
        const how = LU.pay.income(pay, V, 'wage');
        ctx.report(how === 'account' ? 'job.paidAccount' : 'job.paidCash', { amount: LU.game.money(pay) });
      }
    }
  });

  /* ---------- 링크 ---------- */
  const requires = { [BOARD.lobby]: BOARD.lobbyExit };
  for (const f of Object.keys(FIELDS)) requires[FIELDS[f].place] = FIELDS[f].exit;

  function hoursText(F) {
    return shiftDays(F)
      .sort((a, b) => ((a + 5) % 7) - ((b + 5) % 7)) // 월요일부터
      .map((wd) => LU.t('wd.' + wd) + ' ' + F.hours[wd][0] + '~' + F.hours[wd][1] + LU.t('time.h'))
      .join(', ');
  }

  function entryText(f) {
    const e = FIELDS[f].entry;
    const parts = [];
    if (e.cert) parts.push(LU.t('edu.course.' + e.cert) + ' ' + LU.t('job.certWord'));
    if (e.avg != null) parts.push(LU.t('job.avgWord', { grade: LU.game.gradeLetter(e.avg) }));
    for (const k of Object.keys(e.grade || {})) parts.push(LU.t('edu.subject.' + k) + ' ' + LU.game.gradeLetter(e.grade[k]));
    return parts.length ? parts.join(', ') : LU.t('job.entryNone');
  }

  function ladderText(f) {
    const out = [];
    for (let r = 0; r < RULE.ranks; r++) out.push(jobName(f, r) + ' ' + LU.game.money(wage(f, r)));
    return out.join(' → ');
  }

  /** 지금 직급에서 쓸 수 있는 권한 (화면용 목록) */
  function powers(J) {
    const F = FIELDS[J.field];
    const out = [];
    const sev = J.rank / (RULE.ranks - 1);
    if (J.rank > 0) {
      for (const p of F.power) {
        const v = p.mul != null ? Math.round(Math.abs(1 - (1 + (p.mul - 1) * sev)) * 100) : Math.round(p.add * sev);
        out.push(LU.t('power.' + p.stat, { v }));
      }
    }
    for (const p of F.perks) if (J.rank >= p.rank) out.push(LU.t('perk.' + p.id));
    if (J.rank >= (F.delegate != null ? F.delegate : RULE.delegateRank)) out.push(LU.t('power.delegate'));
    if (F.remote != null && J.rank >= F.remote) out.push(LU.t('power.remote'));
    return out;
  }

  let browse = null; // 게시판에서 펼친 분야 (화면 상태, 저장 안 함)

  function boardRows(V, now) {
    const s = st();
    const out = [];
    if (s.job) {
      const J = s.job;
      out.push({ label: 'job.current', note: true, vars: { job: jobName(J.field, J.rank), field: LU.t('field.' + J.field), wage: LU.game.money(wage(J.field, J.rank)) } });
    }
    for (const f of Object.keys(FIELDS)) {
      const F = FIELDS[f];
      out.push({ id: 'jobField', arg: f, minutes: 0, label: 'job.fieldRow', vars: { field: LU.t('field.' + f), job: jobName(f, startRank(f)), wage: LU.game.money(wage(f, startRank(f))) } });
      if (browse !== f) continue;
      out.push({ label: 'job.fieldInfo', note: true, vars: { place: LU.t('place.' + f), hours: hoursText(F), entry: entryText(f), dept: LU.t('edu.dept.' + F.dept) } });
      out.push({ label: 'job.ladder', note: true, vars: { ladder: ladderText(f) } });
      if (s.job && s.job.field === f) continue;
      const a = { id: 'jobApply', arg: f, minutes: 30, label: 'job.apply', vars: { job: jobName(f, startRank(f)) } };
      const why = blocker(f, V);
      if (s.job) a.disabled = 'job.haveJob';
      else if (why) {
        a.disabled = why.key;
        a.disabledVars = why.vars;
      } else if (s.retry[f] != null && now.dayIndex < s.retry[f]) a.disabled = 'job.retryLater';
      out.push(a);
    }
    if (s.job) out.push({ id: 'jobQuit', minutes: 5, label: 'job.quit', vars: { job: jobName(s.job.field, s.job.rank) } });
    out.push({ label: 'job.leaveBoard', to: BOARD.lobby, minutes: 1, last: true });
    return out;
  }

  LU.actions.register({
    ids: ['jobField', 'jobApply', 'jobQuit', 'jobWork', 'jobDelegate', 'jobPerk'],
    requires,
    available(passage, V, now) {
      const s = st();
      if (passage === BOARD.place) return boardRows(V, now);
      const out = [];
      if (passage === BOARD.lobby && LU.actions.decent(V)) out.push({ label: 'job.board', to: BOARD.place, minutes: 2 });
      const J = s.job;
      if (!J || !LU.actions.decent(V)) return out;
      const F = FIELDS[J.field];
      const atWork = F.place === passage;
      const atHome = passage === HOME && F.remote != null && J.rank >= F.remote;
      if (!atWork && !atHome) return out;
      const sh = shiftNow(F, now);
      if (sh && J.worked.indexOf(now.dayIndex) < 0) {
        const vars = { job: jobName(J.field, J.rank) };
        out.push({ id: 'jobWork', minutes: sh.minutes, label: atHome ? 'job.workHome' : sh.late ? 'job.workLate' : 'job.work', vars });
        if (atWork && J.rank >= (F.delegate != null ? F.delegate : RULE.delegateRank)) out.push({ id: 'jobDelegate', minutes: 15, label: 'job.delegate', vars });
      }
      if (atWork && J.perkDay !== now.dayIndex) {
        for (const p of F.perks) if (J.rank >= p.rank) out.push({ id: 'jobPerk', arg: p.id, minutes: p.minutes, label: 'perk.' + p.id });
      }
      return out;
    },
    run(id, arg, V, now) {
      const s = st();
      if (id === 'jobField') {
        browse = browse === arg ? null : arg;
        return null;
      }
      if (id === 'jobApply') {
        if (s.job || !FIELDS[arg] || blocker(arg, V)) return null;
        if (s.retry[arg] != null && now.dayIndex < s.retry[arg]) return null;
        if (LU.rng.random() < hireChance(arg, V)) {
          const rank = hire(arg, now.dayIndex);
          delete s.retry[arg];
          browse = null;
          return { key: 'job.done.hired', vars: { job: jobName(arg, rank), place: LU.t('place.' + arg), hours: hoursText(FIELDS[arg]) } };
        }
        s.retry[arg] = now.dayIndex + RULE.retryDays;
        return { key: 'job.done.rejected', vars: { job: jobName(arg, startRank(arg)), days: RULE.retryDays } };
      }
      if (id === 'jobQuit') {
        if (!s.job) return null;
        const name = jobName(s.job.field, s.job.rank);
        const pay = leave('quit', V);
        return { key: pay ? 'job.done.quitPaid' : 'job.done.quit', vars: { job: name, pay: LU.game.money(pay) } };
      }
      const J = s.job;
      if (!J) return null;
      const F = FIELDS[J.field];
      if (id === 'jobPerk') {
        const p = F.perks.find((x) => x.id === arg);
        if (!p || J.rank < p.rank || J.perkDay === now.dayIndex) return null;
        J.perkDay = now.dayIndex;
        if (p.food) LU.events.emit('food:consumed', Object.assign({ V }, p.food));
        for (const k of Object.keys(p.stats || {})) LU.game.add(k, p.stats[k], V);
        return { key: 'perk.done.' + p.id };
      }
      const sh = shiftNow(F, now);
      if (!sh || J.worked.indexOf(now.dayIndex) >= 0) return null;
      if (id === 'jobDelegate') {
        if (J.rank < (F.delegate != null ? F.delegate : RULE.delegateRank)) return null;
        // 부하에게 맡기면 근무로 치고, 관리 수당만 받는다(근무 평가·피로는 그대로)
        const pay = Math.round((((sh.end - sh.start) / 60) * wage(J.field, J.rank) * RULE.delegatePay));
        J.owed += pay;
        J.worked.push(now.dayIndex);
        J.shifts += 1;
        J.rankShifts += 1;
        return { key: 'job.done.delegate', vars: { pay: LU.game.money(pay), owed: LU.game.money(J.owed) } };
      }
      if (id === 'jobWork') {
        const hours = sh.work / 60;
        const pay = Math.round(hours * wage(J.field, J.rank));
        J.owed += pay;
        J.worked.push(now.dayIndex);
        J.shifts += 1;
        J.rankShifts += 1;
        // 근무 평가: 집중력(배고픔·목마름·탈진이 깎는다), 지각
        const focus = LU.mod.value('mind.focus', 1);
        const score = Math.max(0, Math.min(100, 100 * focus - (sh.late ? 30 : 0)));
        J.perf = Math.round(J.perf * 0.75 + score * 0.25);
        if (sh.late) J.streak = 0;
        else if (++J.streak % RULE.forgiveEvery === 0 && J.warnings > 0) J.warnings -= 1;
        LU.game.add('tiredness', RULE.tiredPerHour * hours, V);
        LU.game.add('stress', RULE.stressPerHour * hours, V);
        LU.events.emit('job:worked', { field: J.field, hours });
        return { key: sh.late ? 'job.done.workLate' : 'job.done.work', vars: { job: jobName(J.field, J.rank), pay: LU.game.money(pay), owed: LU.game.money(J.owed) } };
      }
      return null;
    },
  });

  // 생활 창: 일 칸
  LU.panel.add({
    id: 'career',
    order: 30,
    html(V, esc) {
      const s = st();
      const now = LU.actions.nowInfo();
      let h = '<h4>' + esc(LU.t('job.title')) + '</h4>';
      if (!s.job) return h + '<p class="lu-muted">' + esc(LU.t('job.none')) + '</p>';
      const J = s.job;
      const F = FIELDS[J.field];
      h += '<p>' + esc(LU.t('field.' + J.field)) + ' · <span class="gold">' + esc(jobName(J.field, J.rank)) + '</span> (' + (J.rank + 1) + '/' + RULE.ranks + ') · ' +
        esc(LU.t('job.hourly', { wage: LU.game.money(wage(J.field, J.rank)) })) + '</p>';
      h += '<p class="lu-muted">' + esc(LU.t('place.' + J.field)) + ' · ' + esc(hoursText(F)) + '</p>';
      const n = now && nextShift(F, now);
      if (n) h += '<p class="lu-muted">' + esc(LU.t(n.inDays === 0 ? 'job.nextToday' : 'job.next', { wd: LU.t('wd.' + n.weekDay), from: n.from, to: n.to, days: n.inDays })) + '</p>';
      h += '<p class="lu-muted">' + esc(LU.t('job.stats', { perf: J.perf, owed: LU.game.money(J.owed) })) + '</p>';
      if (J.warnings) h += '<p class="lu-warn">' + esc(LU.t('job.warnings', { n: J.warnings, max: RULE.fireAt })) + '</p>';
      const p = promotion(J, V || {});
      if (p) {
        h += '<p class="lu-muted">' + esc(LU.t('job.nextRank', {
          job: jobName(J.field, J.rank + 1),
          shifts: Math.min(J.rankShifts, p.need.shifts), need: p.need.shifts, perf: p.need.perf,
          cred: Math.round(p.need.cred * DEPT_COURSES), total: DEPT_COURSES, dept: LU.t('edu.dept.' + F.dept),
        })) + (p.need.avg != null ? ' · ' + esc(LU.t('job.avgWord', { grade: LU.game.gradeLetter(p.need.avg) })) : '') + '</p>';
      } else {
        h += '<p class="lu-muted">' + esc(LU.t('job.topRank')) + '</p>';
      }
      const pw = powers(J);
      h += '<p>' + esc(LU.t('job.powers')) + ': ' + esc(pw.length ? pw.join(', ') : LU.t('core.none')) + '</p>';
      return h;
    },
  });

  LU.career = { FIELDS, RULE, wage, hireChance, blocker, countDays, shiftNow, nextShift, promotion, powers, startRank, _sys: sys };
})(globalThis.LU);
