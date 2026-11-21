/* 직업 (P2): 모드 일자리. 구인 게시판에서 지원하고, 근무표대로 일하고, 금요일마다 급여를 받는다.
 *
 * 원본 DoL의 일자리(카페, 농장, 술집 등)는 그대로 둔다. 원본이 주는 돈은 경제 장부에 그냥 잡힌다.
 * 모드 일자리는 정해진 요일·시간에 일하는 계약직이다:
 *   지원   사무실 건물 로비의 구인 게시판(모드 패시지 "LU Jobs"). 성적·자격증·위생(첫인상)·결석에 따라 붙거나 떨어진다.
 *          떨어지면 그 일자리는 7일 뒤에 다시 지원할 수 있다.
 *   근무   근무하는 날, 근무지 패시지에서 시작 30분 전부터 끝나기 1시간 전까지 "근무하기" 링크가 뜬다.
 *          링크는 지금부터 근무가 끝나는 시각까지 원본 시간을 흘린다(<<pass>>). 15분 넘게 늦으면 지각.
 *          일한 시간만큼 급여가 쌓이고, 피로·스트레스가 오른다. 집중력(mind.focus 보정치)이 근무 평가를 정한다.
 *   정산   (work 단계) 지난 근무일 중 안 나온 날을 세어 경고를 준다. 경고 3번이면 해고.
 *          금요일이 지나면 쌓인 급여를 LU.pay.income으로 준다(계좌가 있으면 계좌로).
 *          근무 12번, 평가 70 이상이면 승진(시급 +10%씩, 2번까지).
 * 다른 시스템과는 상태(자격증 condition), 보정치(career.wage.*, career.hire, social.impression, mind.focus),
 * 결제 창구(LU.pay)로만 이어진다. */
(function (LU) {
  'use strict';

  const BOARD = { place: 'LU Jobs', lobby: 'Office Lobby', lobbyExit: 'High Street' };

  // 일자리 정의. hours: { 요일(1~7 = 일~토): [시작, 끝] }. wage: 시급(펜스, 물가 1 기준)
  const JOBS = {
    supermarket: {
      place: 'Supermarket',
      exit: 'Shopping Centre',
      wage: 500,
      hours: { 3: [16, 20], 5: [16, 20], 7: [10, 16] },
      req: {},
    },
    office: {
      place: 'Office Lobby',
      exit: 'High Street',
      wage: 850,
      hours: { 2: [16, 19], 4: [16, 19], 6: [16, 19] },
      req: { cond: 'certComputer', grade: 1 },
    },
  };

  const RULE = {
    earlyMin: 30, // 시작 몇 분 전부터
    lateMin: 15, // 이만큼 넘게 늦으면 지각
    lastMin: 60, // 끝나기 이만큼 전까지만 시작할 수 있다
    fireAt: 3, // 경고 3번이면 해고
    forgiveEvery: 8, // 빠짐없이 이만큼 일하면 경고 하나 지움
    promoteShifts: 12,
    promotePerf: 70,
    rankMul: [1, 1.1, 1.2],
    retryDays: 7,
    payDay: 6, // 금요일
    tiredPerHour: 70,
    stressPerHour: 30,
  };

  const st = () => LU.state.sys('career');
  const today = () => LU.state.core().day;

  /** from~to(절대 날짜, 둘 다 포함) 사이에 요일 목록이 몇 번 있는지. 하루씩 세지 않고 계산한다 */
  function countDays(from, to, weekDays) {
    if (to < from) return 0;
    const n = to - from + 1;
    const weeks = Math.floor(n / 7);
    let c = weeks * weekDays.length;
    for (let d = from + weeks * 7; d <= to; d++) if (weekDays.indexOf(LU.clock.weekDay(d)) >= 0) c++;
    return c;
  }

  function shiftDays(job) {
    return Object.keys(job.hours).map(Number);
  }

  /** 시급 (펜스): 기본 × 직급 × 물가 × 자격증 보정 */
  function wage(id, rank) {
    const j = JOBS[id];
    const base = j.wage * RULE.rankMul[rank || 0] * LU.pay.level();
    return Math.round(LU.mod.value('career.wage.' + id, base));
  }

  /** 지원 자격. 안 되면 이유 키 */
  function blocker(id, V) {
    const r = JOBS[id].req;
    if (r.cond && !LU.conditions.has(r.cond)) return 'job.needCert.' + r.cond;
    if (r.grade != null && LU.game.grades(V).avg < r.grade) return 'job.needGrade';
    return null;
  }

  /** 붙을 확률: 성적, 첫인상(위생), 결석(career.hire 보정) */
  function hireChance(id, V) {
    const g = LU.game.grades(V).avg;
    const impression = LU.mod.value('social.impression', 1);
    const p = 0.6 + 0.06 * g + (impression - 1) + LU.mod.value('career.hire', 0) - (JOBS[id].req.cond ? 0.05 : 0);
    return Math.max(0.05, Math.min(0.95, p));
  }

  /** 지금 근무할 수 있는지: 근무일이고 시간 창 안 */
  function shiftNow(job, now) {
    const h = job.hours[now.weekDay];
    if (!h) return null;
    const start = h[0] * 60;
    const end = h[1] * 60;
    if (now.minuteOfDay < start - RULE.earlyMin || now.minuteOfDay > end - RULE.lastMin) return null;
    // minutes: 지금부터 끝날 때까지 흐를 시간(일찍 오면 기다린다), work: 실제로 일한 분
    return { start, end, minutes: end - now.minuteOfDay, work: end - Math.max(now.minuteOfDay, start), late: now.minuteOfDay - start > RULE.lateMin };
  }

  /** 다음 근무 (오늘 포함): { inDays, weekDay, from, to } */
  function nextShift(job, now) {
    for (let k = 0; k < 8; k++) {
      const wd = LU.clock.weekDay(now.dayIndex + k);
      const h = job.hours[wd];
      if (!h) continue;
      if (k === 0 && now.minuteOfDay > h[1] * 60 - RULE.lastMin) continue;
      return { inDays: k, weekDay: wd, from: h[0], to: h[1] };
    }
    return null;
  }

  const sys = LU.registerSystem({
    id: 'career',
    init() {
      return { job: null, retry: {}, history: [] };
    },
  });

  function hire(id, d) {
    const s = st();
    s.job = { id, rank: 0, since: d, shifts: 0, rankShifts: 0, perf: 60, warnings: 0, streak: 0, owed: 0, worked: [], checked: d, paidUntil: d };
    LU.events.emit('job:hired', { id });
  }

  function leave(why, V) {
    const s = st();
    const J = s.job;
    if (!J) return 0;
    const pay = J.owed;
    if (pay > 0) LU.pay.income(pay, V, 'wage');
    s.history.unshift({ id: J.id, from: J.since, to: today(), why, shifts: J.shifts });
    if (s.history.length > 10) s.history.length = 10;
    s.job = null;
    LU.events.emit(why === 'fired' ? 'job:fired' : 'job:quit', { id: J.id });
    return pay;
  }

  /* ---------- 정산 (work 단계) ---------- */
  LU.settle.on('work', (ctx) => {
    const s = st();
    const J = s.job;
    if (!J) return;
    const V = typeof State !== 'undefined' ? State.variables : null;
    const d = today();
    const job = JOBS[J.id];
    // 어제까지의 근무일 중 빠진 날
    const from = J.checked + 1;
    const to = d - 1;
    if (to >= from) {
      const scheduled = countDays(from, to, shiftDays(job));
      const worked = J.worked.filter((x) => x >= from && x <= to).length;
      const missed = Math.max(0, scheduled - worked);
      J.checked = to;
      if (missed > 0) {
        J.warnings += missed;
        J.streak = 0;
        J.perf = Math.max(0, J.perf - 10 * missed);
        if (J.warnings >= RULE.fireAt) {
          const pay = leave('fired', V);
          ctx.report('job.fired', { job: LU.t('job.' + J.id), pay: LU.game.money(pay) }, 'warn');
          return;
        }
        ctx.report('job.missed', { n: missed, warnings: J.warnings, max: RULE.fireAt }, 'warn');
      }
    }
    J.worked = J.worked.filter((x) => d - x < 14);
    // 승진
    if (J.rank < RULE.rankMul.length - 1 && J.rankShifts >= RULE.promoteShifts && J.perf >= RULE.promotePerf) {
      J.rank += 1;
      J.rankShifts = 0;
      ctx.report('job.promoted', { job: LU.t('job.' + J.id), rank: LU.t('job.rank.' + J.rank), wage: LU.game.money(wage(J.id, J.rank)) });
      LU.events.emit('job:promoted', { id: J.id, rank: J.rank });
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
  for (const id of Object.keys(JOBS)) requires[JOBS[id].place] = JOBS[id].exit;

  function hoursText(job) {
    return shiftDays(job)
      .sort((a, b) => ((a + 5) % 7) - ((b + 5) % 7)) // 월요일부터
      .map((wd) => LU.t('wd.' + wd) + ' ' + job.hours[wd][0] + '~' + job.hours[wd][1] + LU.t('time.h'))
      .join(', ');
  }

  LU.actions.register({
    ids: ['jobApply', 'jobQuit', 'jobWork'],
    requires,
    available(passage, V, now) {
      const s = st();
      const out = [];
      if (passage === BOARD.lobby && LU.actions.decent(V)) out.push({ label: 'job.board', to: BOARD.place, minutes: 2 });
      if (passage === BOARD.place) {
        if (s.job) {
          const J = s.job;
          out.push({ label: 'job.current', note: true, vars: { job: LU.t('job.' + J.id), rank: LU.t('job.rank.' + J.rank), wage: LU.game.money(wage(J.id, J.rank)) } });
        }
        for (const id of Object.keys(JOBS)) {
          const job = JOBS[id];
          out.push({ label: 'job.post', note: true, vars: { job: LU.t('job.' + id), wage: LU.game.money(wage(id, 0)), hours: hoursText(job) } });
          if (s.job && s.job.id === id) continue;
          const a = { id: 'jobApply', arg: id, minutes: 30, label: 'job.apply', vars: { job: LU.t('job.' + id) } };
          const why = blocker(id, V);
          if (s.job) a.disabled = 'job.haveJob';
          else if (why) a.disabled = why;
          else if (s.retry[id] != null && now.dayIndex < s.retry[id]) {
            a.disabled = 'job.retryLater';
          }
          out.push(a);
        }
        if (s.job) out.push({ id: 'jobQuit', minutes: 5, label: 'job.quit', vars: { job: LU.t('job.' + s.job.id) } });
        out.push({ label: 'job.leaveBoard', to: BOARD.lobby, minutes: 1, last: true });
        return out;
      }
      // 근무지
      if (s.job && JOBS[s.job.id].place === passage && LU.actions.decent(V)) {
        const job = JOBS[s.job.id];
        const sh = shiftNow(job, now);
        if (sh && s.job.worked.indexOf(now.dayIndex) < 0) {
          out.push({ id: 'jobWork', minutes: sh.minutes, label: sh.late ? 'job.workLate' : 'job.work', vars: { job: LU.t('job.' + s.job.id) } });
        }
      }
      return out;
    },
    run(id, arg, V, now) {
      const s = st();
      if (id === 'jobApply') {
        if (s.job || !JOBS[arg] || blocker(arg, V)) return null;
        if (s.retry[arg] != null && now.dayIndex < s.retry[arg]) return null;
        if (LU.rng.random() < hireChance(arg, V)) {
          hire(arg, now.dayIndex);
          delete s.retry[arg];
          const n = nextShift(JOBS[arg], now);
          return { key: 'job.done.hired', vars: { job: LU.t('job.' + arg), hours: hoursText(JOBS[arg]), next: n ? LU.t('wd.' + n.weekDay) : '' } };
        }
        s.retry[arg] = now.dayIndex + RULE.retryDays;
        return { key: 'job.done.rejected', vars: { job: LU.t('job.' + arg), days: RULE.retryDays } };
      }
      if (id === 'jobQuit') {
        if (!s.job) return null;
        const name = LU.t('job.' + s.job.id);
        const pay = leave('quit', V);
        return { key: pay ? 'job.done.quitPaid' : 'job.done.quit', vars: { job: name, pay: LU.game.money(pay) } };
      }
      if (id === 'jobWork') {
        const J = s.job;
        if (!J) return null;
        const job = JOBS[J.id];
        const sh = shiftNow(job, now);
        if (!sh || J.worked.indexOf(now.dayIndex) >= 0) return null;
        const hours = sh.work / 60;
        const pay = Math.round(hours * wage(J.id, J.rank));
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
        LU.events.emit('job:worked', { id: J.id, hours });
        return { key: sh.late ? 'job.done.workLate' : 'job.done.work', vars: { job: LU.t('job.' + J.id), pay: LU.game.money(pay), owed: LU.game.money(J.owed) } };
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
      const job = JOBS[J.id];
      h += '<p>' + esc(LU.t('job.' + J.id)) + ' · ' + esc(LU.t('job.rank.' + J.rank)) + ' · ' + esc(LU.t('job.hourly', { wage: LU.game.money(wage(J.id, J.rank)) })) + '</p>';
      h += '<p class="lu-muted">' + esc(hoursText(job)) + '</p>';
      const n = now && nextShift(job, now);
      if (n) h += '<p class="lu-muted">' + esc(LU.t(n.inDays === 0 ? 'job.nextToday' : 'job.next', { wd: LU.t('wd.' + n.weekDay), from: n.from, to: n.to, days: n.inDays })) + '</p>';
      h += '<p class="lu-muted">' + esc(LU.t('job.stats', { perf: J.perf, owed: LU.game.money(J.owed) })) + '</p>';
      if (J.warnings) h += '<p class="lu-warn">' + esc(LU.t('job.warnings', { n: J.warnings, max: RULE.fireAt })) + '</p>';
      return h;
    },
  });

  LU.career = { JOBS, RULE, wage, hireChance, blocker, countDays, shiftNow, nextShift, _sys: sys };
})(globalThis.LU);
