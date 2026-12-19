/* 직업 (P2): 직업 30개, 직업마다 실제 직급표(군인 이병~대장 19단계, 회사원 인턴~회장 13단계 등).
 * 정의 데이터는 jobs.js(LU.careerData). 이 파일은 규칙과 화면.
 *
 * 원본 DoL의 일자리(카페 서빙, 농장, 술집 등)는 그대로 둔다. 원본이 주는 돈은 경제 장부에 잡힌다.
 * 모드 일자리는 정해진 요일·시간에 일하는 시간제다(주인공이 학생이라 평일 저녁·주말 근무).
 *   시급   직급마다 다르다(맨 아래~맨 위 사이 기하 보간, 2022년 영국 수준). 물가와 호봉을 곱한다.
 *   지원   사무실 건물 로비 구인 게시판(모드 패시지 "LU Jobs"). 분야 → 직업 → 지원.
 *          입사 조건(자격증·졸업장·과목 등급). 면허직·학사장교 등은 자격이 있으면 그 직급으로 바로 들어간다.
 *          예전에 다닌 직업은 그때 최고 직급 바로 아래로. 떨어지면 그 직업은 7일 뒤 다시.
 *   수습   처음 14일은 시급 90%, 수습 중 무단결근 한 번이면 채용 취소.
 *   근무   근무지에서 시작 30분 전부터 끝나기 1시간 전까지 "근무하기". 끝나는 시각까지 원본 시간을 흘린다.
 *          근무마다 점수(집중력, 지각, 그날 운)가 쌓인다.
 *   평가   입사일부터 4주마다 인사평가(work 단계 정산). 기간 점수 평균 − 결근·지각 → S/A/B/C/D.
 *          S·A·B면 호봉이 오른다(그 직급 안에서 최대 +15%). D면 경고, D가 두 번 이어지면 한 단계 아래로,
 *          맨 아래 직급이면 해고.
 *   진급   평가 때 진급 심사: 그 직급 최소 근속 일수(실제 승진 연한), 근무 횟수, 평가 등급(아래는 B, 위는 A,
 *          맨 위 두 단계는 S), 직급 자격(자격증·졸업장)을 채우면 자리가 날 확률로 진급.
 *          위로 갈수록 자리가 적다(피라미드). 떨어질 때마다 다음 심사 확률이 오른다.
 *   경고   빠진 근무일마다 경고, 3번이면 해고. 빠짐없이 8번 일하면 경고 하나 지움.
 *   권한   직위 상태(pos_<직업>, 심각도 = 직급/맨 위)가 다른 시스템에 보정치를 건다:
 *          직원 할인(econ.priceMul), 신용 보증(econ.creditBonus), 인상(social.impression), 학습(edu.studyGain).
 *          근무지 권한 동작(직원 식사, 휴게실 등), 부하에게 근무 맡기기(가운데 직급부터), 집에서 근무.
 * 다른 시스템과는 상태(cert, credential, truant, pos_*), 보정치, 결제 창구(LU.pay), 이벤트(food:consumed)로만 이어진다. */
(function (LU) {
  'use strict';

  const DATA = LU.careerData;
  const JOBS = DATA.JOBS;
  const BOARD = { place: 'LU Jobs', lobby: 'Office Lobby', lobbyExit: 'High Street' };
  const HOME = 'Bedroom';

  // 근무지 권한 동작
  const PERKS = {
    leftovers: { minutes: 5, food: { hunger: 600 } },
    coffee: { minutes: 10, stats: { tiredness: -150 }, food: { thirst: 300 } },
    staffMeal: { minutes: 20, food: { hunger: 1300, thirst: 400 } },
    restRoom: { minutes: 60, stats: { tiredness: -400, stress: -400 } },
    quietHall: { minutes: 30, stats: { stress: -300 } },
    shampoo: { minutes: 20, stats: { hygiene: -1000 } },
  };

  const GRADES = ['D', 'C', 'B', 'A', 'S'];
  const RULE = {
    reviewEvery: 28,
    gradeAt: { S: 90, A: 80, B: 65, C: 50 }, // 기간 점수 이상이면 그 등급
    raise: { S: 4, A: 3, B: 2, C: 0, D: 0 }, // 호봉 인상(%)
    stepMax: 15,
    opening: { S: 0.8, A: 0.5, B: 0.35 }, // 요건을 채웠을 때 자리가 날 확률 (맨 아래 기준)
    pyramidTop: 0.1, // 맨 위 직급은 자리가 이 비율만큼만
    waitBonus: 0.25, // 자리가 안 날 때마다 다음 확률 ×(1 + 0.25 × 횟수)
    shiftShare: 0.5, // 진급에 필요한 근무 횟수 = 근속 기간 근무일의 절반
    probationDays: 14,
    probationPay: 0.9,
    earlyMin: 30,
    lateMin: 15,
    lastMin: 60,
    fireAt: 3,
    forgiveEvery: 8,
    retryDays: 7,
    payDay: 6, // 금요일
    tiredPerHour: 70,
    stressPerHour: 30,
    // 근무지 정수기: 근무 한 시간마다 목마름이 이만큼 내려간다(밥은 직원 식사 권한이 있어야 나온다)
    waterPerHour: 75,
    // 나이: 서류 나이가 ageBiasFrom살을 넘으면 한 살마다 채용 확률이 깎인다(최대 ageBiasMax).
    // 정년 pushYears년 전부터는 인사평가 점수가 깎이고 명예퇴직 권유를 듣는다(남은 해가 적을수록 세게)
    ageBiasFrom: 45,
    ageBiasPer: 0.015,
    ageBiasMax: 0.4,
    pushYears: 5,
    pushBase: 4,
    pushPer: 3,
    // 병가: 진단서는 진료 뒤 noteDays일(크게 다쳤으면 noteLong일), 입원 뒤 noteHospital일. 1년에 sickMax일, 수습 중 sickProbation일. 병가 하루마다 기간 점수 sickScore를 깎는다
    noteDays: 7,
    noteLong: 28,
    noteHospital: 14,
    sickMax: 30,
    sickProbation: 3,
    sickScore: 4,
    // 이력서: 최근 firedWindow일 안에 잘린 한 번마다 채용 확률 −firedPer(최대 firedMax)
    firedWindow: 365,
    firedPer: 0.1,
    firedMax: 0.45,
  };

  /** 몸 쓰는 직업인데 팔다리를 크게 다쳤는지 (보정치 body.labour: 골절·염좌가 깎는다) */
  const injured = (f) => !!DATA.RISK[f] && LU.mod.value('body.labour', 1) < 0.5;
  /** 아파서 일할 몸이 아닌지(병가 사유): 팔다리를 크게 다쳤거나 앓아누웠다 */
  const SICK = ['flu', 'pneumonia', 'infection', 'sepsis'];
  const unfit = () => LU.mod.value('body.labour', 1) < 0.5 || SICK.some((id) => LU.conditions.has(id)) || LU.mod.value('body.workPerf', 1) < 0.6;

  const ranksOf = (f) => JOBS[f].days.length + 1;
  const top = (f) => ranksOf(f) - 1;

  // 직위 상태: 심각도 = 직급/맨 위. 직급 0은 상태 없음
  for (const f of Object.keys(JOBS)) LU.conditions.define({ id: 'pos_' + f, hidden: true, effects: JOBS[f].power });

  const st = () => {
    const s = LU.state.sys('career');
    if (!s.best) s.best = {};
    if (!s.retry) s.retry = {};
    if (!s.history) s.history = [];
    return s;
  };
  const today = () => LU.state.core().day;
  // 나이: 인생 시스템이 보정치 life.age로 건다(학생인 동안은 18에 멈춤). 없으면 0
  const age = () => Math.round(LU.mod.value('life.age', 0));
  /** 정년이 지났는지 (직업 f, 직급 rank) */
  const pastRetire = (f, rank) => {
    const r = DATA.retireAge(f, rank);
    return r != null && age() >= r;
  };
  /** 정년이 가까워 인사평가에서 깎이는 점수와 남은 해. 해당 없으면 null */
  const retirePush = (f, rank) => {
    const r = DATA.retireAge(f, rank);
    if (r == null) return null;
    const left = r - age();
    if (left > RULE.pushYears || left <= 0) return null;
    return { left, cut: RULE.pushBase + RULE.pushPer * (RULE.pushYears - left) };
  };
  const jobName = (f, r) => LU.t('job.' + f + '.' + r);
  const gradeIdx = (g) => GRADES.indexOf(g);

  /** from~to(절대 날짜, 둘 다 포함) 사이에 요일 목록이 몇 번 있는지. 하루씩 세지 않고 계산한다 */
  function countDays(from, to, weekDays) {
    if (to < from) return 0;
    const n = to - from + 1;
    const weeks = Math.floor(n / 7);
    let c = weeks * weekDays.length;
    for (let d = from + weeks * 7; d <= to; d++) if (weekDays.indexOf(LU.clock.weekDay(d)) >= 0) c++;
    return c;
  }

  /* 학생 때 근무표(F.hours)는 방과 후·주말 시간제다. 졸업·자퇴로 학교를 떠나면 정규 근무로 바뀐다.
   * 정규 근무표는 직업 정의의 full이 있으면 그것, 없으면 학생 근무표의 성격에서 만든다:
   *   밤 일(학생 근무가 모두 18시 뒤에 시작) 화~토 16~24시, 새벽 일(6시 전에 시작) 월~금 5~13시,
   *   주말 일(토·일만) 수~일 10~19시, 나머지는 월~금 9~18시. */
  const WEEK = [2, 3, 4, 5, 6]; // 월~금 (원본 요일 1 = 일요일)
  function fullHours(F) {
    if (F.full) return F.full;
    if (F._full) return F._full;
    const days = Object.keys(F.hours).map(Number);
    const starts = days.map((d) => F.hours[d][0]);
    let wd = WEEK;
    let h = [9, 18];
    if (Math.min(...starts) >= 18) {
      wd = [3, 4, 5, 6, 7];
      h = [16, 24];
    } else if (Math.min(...starts) <= 6) h = [5, 13];
    else if (days.every((d) => d === 1 || d === 7)) {
      wd = [4, 5, 6, 7, 1];
      h = [10, 19];
    }
    const out = {};
    for (const d of wd) out[d] = h;
    Object.defineProperty(F, '_full', { value: out, enumerable: false }); // 정의 데이터에 붙는 계산값(저장 안 함)
    return out;
  }
  /** 학교를 떠났는지(졸업·자퇴): 정규 근무 */
  const adult = () => LU.conditions.has('graduate') || LU.conditions.has('dropout');
  /** 지금 쓰는 근무표 */
  const hoursOf = (F) => (adult() ? fullHours(F) : F.hours);
  const shiftDays = (F) => Object.keys(hoursOf(F)).map(Number);

  /** 직급 기본 시급 (펜스): 맨 아래~맨 위 기하 보간 × 물가 × 보정치(career.wage.<직업>) */
  function wage(f, rank) {
    const F = JOBS[f];
    const t = top(f) ? (rank || 0) / top(f) : 0;
    const base = Math.round(F.pay[0] * Math.pow(F.pay[1] / F.pay[0], t));
    return Math.round(LU.mod.value('career.wage.' + f, base * LU.pay.level()));
  }

  /** 지금 받는 시급: 기본 × 호봉 × 수습 */
  function payRate(J, day) {
    const prob = day != null && day < J.probation ? RULE.probationPay : 1;
    return Math.round(wage(J.field, J.rank) * (1 + (J.step || 0) / 100) * prob);
  }

  /** 관련 학과 자격증 비율 (0~1, 1이면 졸업장) */
  // 꽂힌 기술 칩(칩 시스템)이 주는 자격 chipCred·chipCert도 같이 친다
  const credSev = (d) => Math.max((LU.conditions.get('credential', d) || {}).severity || 0, (LU.conditions.get('chipCred', d) || {}).severity || 0);
  const certOk = (c) => LU.conditions.has('cert', c) || LU.conditions.has('chipCert', c);
  function cred(f) {
    return credSev(JOBS[f].dept);
  }

  const hasDiploma = (d) => (d === '*' ? LU.conditions.all().some((c) => (c.id === 'credential' || c.id === 'chipCred') && c.severity >= 1 - 1e-9) : credSev(d) >= 1 - 1e-9);
  const hasQual = (q) => (q.cert ? certOk(q.cert) : hasDiploma(q.diploma));
  function qualText(q) {
    if (q.cert) return LU.t('job.req.cert', { course: LU.t('edu.course.' + q.cert) });
    return q.diploma === '*' ? LU.t('job.req.anyDiploma') : LU.t('job.req.diploma', { dept: LU.t('edu.dept.' + q.diploma) });
  }
  const qualsOf = (f, r) => (JOBS[f].quals && JOBS[f].quals[r]) || [];

  /** 전과 결격: 전과 상태(record, 법률 시스템)가 이 직업의 결격 기준(CLEAN) 이상인지 */
  function barred(f) {
    const lim = DATA.CLEAN && DATA.CLEAN[f];
    if (lim == null) return false;
    const r = LU.conditions.get('record');
    return !!r && r.severity >= lim - 1e-9;
  }

  /** 입사 조건. 안 되면 이유 { key, vars } */
  function blocker(f, V) {
    const e = JOBS[f].entry;
    if (barred(f)) return { key: 'job.barred' };
    if (pastRetire(f, startRank(f))) return { key: 'job.tooOld', vars: { age: DATA.retireAge(f, startRank(f)) } };
    if (e.cert && !certOk(e.cert)) return { key: 'job.needCert', vars: { cert: LU.t('edu.course.' + e.cert) } };
    if (e.diploma && !hasDiploma(e.diploma)) return { key: 'job.needQual', vars: { req: qualText({ diploma: e.diploma }) } };
    const g = LU.game.grades(V);
    if (e.avg != null && g.avg < e.avg) return { key: 'job.needAvg', vars: { grade: LU.game.gradeLetter(e.avg) } };
    for (const k of Object.keys(e.grade || {})) {
      if (g[k] < e.grade[k]) return { key: 'job.needSubject', vars: { subject: LU.t('edu.subject.' + k), grade: LU.game.gradeLetter(e.grade[k]) } };
    }
    return null;
  }

  /** 붙을 확률: 성적, 첫인상(위생), 결석(career.hire 보정), 관련 학과 공부 */
  function hireChance(f, V) {
    const g = LU.game.grades(V).avg;
    const impression = LU.mod.value('social.impression', 1);
    const old = Math.min(RULE.ageBiasMax, Math.max(0, age() - RULE.ageBiasFrom) * RULE.ageBiasPer); // 서류 나이만 보고 거른다
    const p = 0.6 + 0.06 * g + (impression - 1) + LU.mod.value('career.hire', 0) + 0.15 * cred(f) - old - firedBias();
    return Math.max(0.05, Math.min(0.95, p));
  }

  /** 이력서: 최근 1년 안에 잘린 횟수만큼 채용 확률이 깎인다(입사 → 결근 → 해고를 되풀이하는 길을 막는다) */
  function firedBias() {
    const d = today();
    const n = (st().history || []).filter((h) => h.why === 'fired' && d - h.to < RULE.firedWindow).length;
    return Math.min(RULE.firedMax, n * RULE.firedPer);
  }

  /** 들어갈 직급: 자격이 있으면 바로 채용하는 직급(면허직·학사장교), 예전 경력이 있으면 그 바로 아래 */
  function startRank(f) {
    const s = st();
    let byQual = 0;
    for (const r of JOBS[f].hire || []) if (r > byQual && qualsOf(f, r).every(hasQual)) byQual = r;
    const byPast = Math.max(0, (s.best[f] || 0) - 1);
    return Math.min(top(f), Math.max(byQual, byPast));
  }

  /** 직급 r로 진급하는 데 필요한 것: 근속 일수, 근무 횟수, 평가 등급 */
  function tenure(f, r) {
    const F = JOBS[f];
    const days = F.days[r - 1];
    const perWeek = shiftDays(F).length;
    const shifts = Math.max(4, Math.ceil((days / 7) * perWeek * RULE.shiftShare));
    const grade = r <= 2 ? 'B' : r >= top(f) - 1 && top(f) >= 7 ? 'S' : 'A';
    return { days, shifts, grade };
  }

  /** 다음 직급 요건과 지금 모자란 것 ('days' | 'shifts' | 'grade' | 'qual' | 'age') */
  function promotion(J, day) {
    if (J.rank >= top(J.field)) return null;
    const to = J.rank + 1;
    const need = tenure(J.field, to);
    const req = qualsOf(J.field, to);
    const days = Math.max(0, (day != null ? day : today()) - J.rankSince);
    const miss = [];
    if (days < need.days) miss.push('days');
    if (J.rankShifts < need.shifts) miss.push('shifts');
    if (!J.grade || gradeIdx(J.grade) < gradeIdx(need.grade)) miss.push('grade');
    if (!req.every(hasQual)) miss.push('qual');
    if (pastRetire(J.field, to)) miss.push('age'); // 그 직급 정년이 이미 지났다(예: 41살 병장은 하사가 못 된다)
    return { to, need, req, days, miss };
  }

  /** 진급 심사에서 자리가 날 확률 */
  function openingChance(f, to, grade, waited) {
    const x = top(f) > 1 ? (to - 1) / (top(f) - 1) : 0; // 0 = 맨 아래 진급, 1 = 맨 위 진급
    const pyramid = 1 - (1 - RULE.pyramidTop) * x * x;
    return Math.min(0.95, (RULE.opening[grade] || 0) * pyramid * (1 + RULE.waitBonus * (waited || 0)));
  }

  function setPosition(J) {
    for (const f of Object.keys(JOBS)) if (LU.conditions.has('pos_' + f) && (!J || J.field !== f)) LU.conditions.remove('pos_' + f);
    if (J && J.rank > 0) LU.conditions.apply('pos_' + J.field, { severity: J.rank / top(J.field), src: 'career' });
    else if (J) LU.conditions.remove('pos_' + J.field);
  }

  /** 지금 근무할 수 있는지: 근무일이고 시간 창 안 */
  function shiftNow(F, now) {
    const h = hoursOf(F)[now.weekDay];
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
      const h = hoursOf(F)[wd];
      if (!h) continue;
      if (k === 0 && now.minuteOfDay > h[1] * 60 - RULE.lastMin) continue;
      return { inDays: k, weekDay: wd, from: h[0], to: h[1] };
    }
    return null;
  }

  const delegateRank = (F, f) => (F.delegate != null ? F.delegate : Math.ceil(top(f) / 2));

  const sys = LU.registerSystem({
    id: 'career',
    init() {
      return { job: null, retry: {}, best: {}, history: [], arrears: null, burn: null };
    },
    migrate(s, from) {
      // 39: 일터(workplace.js) — 상사·라이벌·야근(J.boss·J.rival·J.wp)은 처음 근무할 때 만든다. 밀린 급여
      if (from < 39 && s.arrears === undefined) s.arrears = null;
      // 40: 노동(labour.js) — 노조·파업·이직 제안·연차(J.lab, 처음 볼 때 만든다), 지침(번아웃)
      if (from < 40 && s.burn === undefined) s.burn = null;
    },
  });

  const freshPeriod = () => ({ n: 0, score: 0, late: 0, missed: 0 });

  function hire(f, d, at) {
    const s = st();
    const rank = at != null ? Math.min(top(f), at) : startRank(f);
    s.job = {
      field: f, rank, since: d, rankSince: d, probation: d + RULE.probationDays,
      shifts: 0, rankShifts: 0, perf: 70, warnings: 0, streak: 0, owed: 0, worked: [], perkDay: null,
      checked: d, paidUntil: d, full: adult(), reviews: 0, period: freshPeriod(), grade: null, dRun: 0, step: 0, waited: 0,
    };
    s.best[f] = Math.max(s.best[f] || 0, rank);
    setPosition(s.job);
    LU.events.emit('job:hired', { field: f, rank });
    return rank;
  }

  function leave(why, V, key) {
    const s = st();
    const J = s.job;
    if (!J) return 0;
    const pay = J.owed;
    if (pay > 0) LU.pay.income(pay, V, 'wage');
    s.history.unshift({ field: J.field, rank: J.rank, from: J.since, to: today(), why, shifts: J.shifts });
    if (s.history.length > 10) s.history.length = 10;
    s.job = null;
    setPosition(null);
    LU.events.emit(why === 'fired' ? 'job:fired' : why === 'retired' ? 'job:retired' : 'job:quit', { field: J.field, why, key: key || null });
    return pay;
  }

  /** 같은 직업 다른 회사로 옮긴다(이직 제안, labour.js): 쌓인 급여를 받고 나가 rank 직급·호봉 step으로 들어간다. 수습부터 다시 */
  function move(f, rank, step, V) {
    const d = today();
    const s = st();
    const pay = leave('quit', V);
    if (s.arrears && s.arrears.field === f) s.arrears.gone = true;
    hire(f, d, rank);
    s.job.step = step || 0;
    return pay;
  }

  /** 기간 점수 → 등급 */
  function gradeOf(P, cut, J) {
    const avg = P.n ? P.score / P.n : 0;
    // career.review: 평판·낙인(가면 시스템)이 거는 점수. cut: 정년이 가까워 깎이는 점수. 일터(workplace.js): 상사 눈·보복·실적·야근
    const w = J && LU.workplace ? LU.workplace.reviewAdj(J) : 0;
    const v = avg - 10 * P.missed - 3 * P.late - RULE.sickScore * (P.sick || 0) + LU.mod.value('career.review', 0) - (cut || 0) + w;
    for (const g of ['S', 'A', 'B', 'C']) if (v >= RULE.gradeAt[g]) return g;
    return 'D';
  }

  function fire(J, V, ctx, key) {
    const name = jobName(J.field, J.rank);
    const pay = leave('fired', V, key);
    ctx.report(key, { job: name, pay: LU.game.money(pay) }, 'warn');
  }

  /** 인사평가 한 번 (지난 평가 뒤로 쌓인 기간 전체). 해고되면 true */
  function review(J, d, V, ctx) {
    // 면담 자리: 가면 시스템이 그 자리에서 무너졌다고 알려 오면(e.collapse) 평가는 볼 것도 없다
    const ev = { field: J.field, rank: J.rank, top: top(J.field), collapse: false, hard: false, lines: [] };
    LU.events.emit('job:review', ev);
    // 그 자리에서 있었던 일(가면 시스템이 적은 문장)을 평가 결과보다 먼저
    for (const l of ev.lines) ctx.report(l.key, l.vars || null, l.level || 'info');
    if (ev.collapse) return collapsed(J, d, V, ctx, ev.hard);
    // 정년이 가까우면 면담은 성과보다 나갈 날 이야기로 흐른다
    const push = retirePush(J.field, J.rank);
    if (push) ctx.report('job.retirePush', { left: push.left });
    const g = gradeOf(J.period, push ? push.cut : 0, J);
    J.grade = g;
    J.period = freshPeriod();
    if (LU.workplace) LU.workplace.reviewed(J, g, d, ctx);
    if (LU.labour) LU.labour.reviewed(J, g, d, ctx);
    if (g === 'D') {
      J.dRun += 1;
      J.warnings += 1;
      if (J.dRun >= 2) {
        J.dRun = 0;
        if (J.rank === 0) {
          fire(J, V, ctx, 'job.firedReview');
          return true;
        }
        J.rank -= 1;
        J.rankSince = d;
        J.rankShifts = 0;
        J.step = 0;
        setPosition(J);
        ctx.report('job.demoted', { job: jobName(J.field, J.rank) }, 'warn');
        return false;
      }
      if (J.warnings >= RULE.fireAt) {
        fire(J, V, ctx, 'job.fired');
        return true;
      }
      ctx.report('job.reviewD', { warnings: J.warnings, max: RULE.fireAt }, 'warn');
      return false;
    }
    J.dRun = 0;
    // 진급 심사
    const p = promotion(J, d);
    const eligible = p && !p.miss.length;
    if (eligible) {
      if (LU.rng.random() < openingChance(J.field, p.to, g, J.waited) * (LU.workplace ? LU.workplace.openingMul(J) : 1)) {
        J.rank += 1;
        J.rankSince = d;
        J.rankShifts = 0;
        J.step = 0;
        J.waited = 0;
        st().best[J.field] = Math.max(st().best[J.field] || 0, J.rank);
        setPosition(J);
        ctx.report('job.promoted', { job: jobName(J.field, J.rank), wage: LU.game.money(payRate(J)), grade: g });
        LU.events.emit('job:promoted', { field: J.field, rank: J.rank });
        return false;
      }
      J.waited += 1;
      ctx.report('job.noOpening', { grade: g, job: jobName(J.field, p.to) });
    }
    const raise = Math.max(0, Math.min(RULE.raise[g], RULE.stepMax - (J.step || 0)));
    J.step = (J.step || 0) + raise;
    if (!eligible) {
      ctx.report(raise > 0 ? 'job.review' : 'job.reviewNoRaise', { grade: g, raise, wage: LU.game.money(payRate(J, d)) });
      if (p && p.miss.indexOf('qual') >= 0) ctx.report('job.needQualFor', { job: jobName(J.field, p.to), req: p.req.filter((q) => !hasQual(q)).map(qualText).join(', ') });
    }
    return false;
  }

  /** 인사평가 면담에서 무너졌다: D, 강등(평판이 높았거나 직위가 높으면 두 단계), 맨 아래·수습이면 해고 */
  function collapsed(J, d, V, ctx, hard) {
    J.period = freshPeriod();
    J.grade = 'D';
    J.dRun = 0;
    J.waited = 0;
    if (J.rank === 0 || d < J.probation) {
      fire(J, V, ctx, 'job.firedCollapse');
      return true;
    }
    J.rank = Math.max(0, J.rank - (hard && J.rank >= 2 ? 2 : 1));
    J.rankSince = d;
    J.rankShifts = 0;
    J.step = 0;
    setPosition(J);
    ctx.report('job.collapseDemoted', { job: jobName(J.field, J.rank) }, 'warn');
    return false;
  }

  /* ---------- 정산 (work 단계) ---------- */
  LU.settle.on('work', (ctx) => {
    const s = st();
    const J = s.job;
    if (!J) {
      s.layoff = null;
      s.purge = null;
      return;
    }
    if (!JOBS[J.field]) {
      // 없어진 직업(개발 중 세이브): 조용히 정리
      s.job = null;
      setPosition(null);
      return;
    }
    const V = typeof State !== 'undefined' ? State.variables : {};
    const d = today();
    const F = JOBS[J.field];
    if (!J.period) J.period = freshPeriod();
    // 학교를 떠났다: 시간제 근무표가 정규 근무로 바뀐다(어제까지는 옛 근무표로 셌다)
    if (adult() && !J.full) {
      J.full = true;
      J.checked = Math.max(J.checked, d - 1);
      ctx.report('job.fullTime', { job: jobName(J.field, J.rank), hours: hoursText(F) });
    }
    // 일터·회식에서 무너진 뒤 경고가 꽉 찼다
    if (J.fireNext) {
      const key = typeof J.fireNext === 'string' ? J.fireNext : 'job.firedCollapse';
      delete J.fireNext;
      fire(J, V, ctx, key);
      return;
    }
    // 전과 결격: 금고 이상 형(직업마다 기준)이 확정되면 당연퇴직
    if (barred(J.field)) {
      fire(J, V, ctx, 'job.firedRecord');
      return;
    }
    // 숙청(도시 권력): 새로 앉은 사람이 공직을 털거나, 버린 패트론이 이름을 돌린다
    if (s.purge) {
      const U = s.purge;
      s.purge = null;
      if ((!U.fields || U.fields.indexOf(J.field) >= 0) && LU.rng.random() < U.share) {
        fire(J, V, ctx, U.why === 'blacklist' ? 'job.firedBlacklist' : 'job.firedPurge');
        return;
      }
    }
    // 정리해고(도시: 경기가 나쁠 때 그 분야 공장·회사가 사람을 자른다). 수습 중이거나 직급이 낮을수록 먼저
    if (s.layoff && s.layoff.sector === F.sector) {
      const L = s.layoff;
      s.layoff = null;
      // 노조(labour.js): 조합원은 반만
      const p = L.share * (d < J.probation ? 2 : 1) * (1.3 - 0.6 * (top(J.field) ? J.rank / top(J.field) : 0)) * (LU.labour ? LU.labour.layoffMul(J) : 1);
      if (F.place !== HOME && LU.rng.random() < p) {
        fire(J, V, ctx, 'job.laidOff');
        LU.events.emit('city:laidOff', { field: J.field });
        return;
      }
    }
    s.layoff = null;
    // 정년: 그 직급 정년 나이가 되면 물러난다(쌓인 급여는 그때 준다)
    if (pastRetire(J.field, J.rank)) {
      const name = jobName(J.field, J.rank);
      const years = Math.floor((d - J.since) / 365.2425);
      const pay = leave('retired', V);
      ctx.report('job.retired', { job: name, age: DATA.retireAge(J.field, J.rank), years, pay: LU.game.money(pay) });
      return;
    }
    // 어제까지의 근무일 중 빠진 날
    const from = J.checked + 1;
    const to = d - 1;
    if (to >= from) {
      const scheduled = countDays(from, to, shiftDays(F));
      const worked = J.worked.filter((x) => x >= from && x <= to).length;
      let missed = Math.max(0, scheduled - worked);
      J.checked = to;
      // 병가: 아파서 못 나왔고 진단서(진료·입원 뒤 RULE.noteDays일)가 있으면 무단결근이 아니다. 급여는 없다.
      // 1년(입사일부터 365일마다 새로)에 RULE.sickMax일을 넘기면 권고사직, 수습 중이면 RULE.sickProbation일까지만
      if (missed > 0 && unfit() && s.note != null && s.note >= from) {
        const yr = Math.floor((d - J.since) / 365);
        if (J.sickYear !== yr) {
          J.sickYear = yr;
          J.sickUsed = 0;
        }
        J.sickUsed += missed;
        J.period.sick = (J.period.sick || 0) + missed;
        if (from < J.probation && J.sickUsed > RULE.sickProbation) {
          fire(J, V, ctx, 'job.probationSick');
          return;
        }
        if (J.sickUsed > RULE.sickMax) {
          fire(J, V, ctx, 'job.firedSick');
          return;
        }
        ctx.report('job.sickLeave', { n: missed, used: J.sickUsed, max: from < J.probation ? RULE.sickProbation : RULE.sickMax }, 'warn');
        missed = 0;
      } else if (missed > 0 && unfit()) ctx.report('job.missedNoNote');
      if (missed > 0) {
        J.warnings += missed;
        J.streak = 0;
        J.period.missed += missed;
        J.perf = Math.max(0, J.perf - 10 * missed);
        if (from < J.probation) {
          fire(J, V, ctx, 'job.probationFired'); // 수습 중 무단결근: 채용 취소
          return;
        }
        if (J.warnings >= RULE.fireAt) {
          fire(J, V, ctx, 'job.fired');
          return;
        }
        ctx.report('job.missed', { n: missed, warnings: J.warnings, max: RULE.fireAt }, 'warn');
      }
    }
    J.worked = J.worked.filter((x) => d - x < 14);
    if (d >= J.probation && !J.probationDone) {
      J.probationDone = true;
      ctx.report('job.probationEnd', { job: jobName(J.field, J.rank), wage: LU.game.money(payRate(J, d)) });
    }
    // 인사평가: 입사일부터 4주마다. 여러 번 밀렸으면 한 번에 평가한다
    const due = Math.floor((d - J.since) / RULE.reviewEvery);
    if (due > J.reviews) {
      J.reviews = due;
      if (review(J, d, V, ctx)) return;
    }
    // 급여: 지난번 지급 뒤로 금요일이 지났으면 쌓인 급여를 준다
    if (countDays(J.paidUntil + 1, d, [RULE.payDay]) > 0) {
      J.paidUntil = d;
      if (J.owed > 0) {
        const owed = J.owed;
        J.owed = 0;
        // 일터(workplace.js): 업종에 따라 급여를 떼먹고(체불), 밀린 돈을 돌려주기도 한다
        let pay = LU.workplace ? LU.workplace.payday(J, owed, ctx) : owed;
        if (LU.labour) pay = LU.labour.payday(J, pay, ctx); // 조합비
        if (pay <= 0) return;
        const how = LU.pay.income(pay, V, 'wage');
        ctx.report(how === 'account' ? 'job.paidAccount' : 'job.paidCash', { amount: LU.game.money(pay) });
      }
    }
  });

  // 진단서: 병원에서 진료(부상 치료·진단)를 받거나 입원하면 그날부터 RULE.noteDays일 동안 병가를 낼 수 있다
  // 뼈가 부러졌거나 크게 다쳐 몸 쓰는 일을 못 하는 몸(body.labour 0.5 밑)이면 깁스를 푸는 날까지 noteLong일, 입원하면 noteHospital일
  const noted = (days) => {
    try {
      const n = LU.mod.value('body.labour', 1) < 0.5 ? Math.max(days, RULE.noteLong) : days;
      st().note = Math.max(st().note || 0, today() + n);
    } catch (err) {
      console.error('[LU] 진단서 실패', err);
    }
  };
  LU.events.on('med:treat', (e) => {
    if (e && e.injuries) noted(RULE.noteDays);
  });
  LU.events.on('med:hospitalized', () => noted(RULE.noteHospital));
  LU.events.on('drink:detox', () => noted(RULE.noteDays)); // 해독 입원 5일: 퇴원하며 진단서를 받는다

  // 근무로 쳐 주는 날(특수부대 선발·작전처럼 부대가 보낸 날). e = { field, from, to }(절대 날짜, 둘 다 포함). 급여는 없다
  LU.events.on('job:excused', (e) => {
    try {
      const J = st().job;
      if (!J || !e || J.field !== e.field) return;
      for (let d = e.from; d <= e.to && d - e.from < 31; d++) if (J.worked.indexOf(d) < 0) J.worked.push(d);
    } catch (err) {
      console.error('[LU] 근무 면제 실패', err);
    }
  });

  // 일터·회식에서 무너졌다(가면 시스템): 경고, 그 기간 평가 점수 깎임. 경고가 꽉 차면 다음 정산에서 해고
  LU.events.on('mask:collapse', (e) => {
    try {
      const J = st().job;
      if (!e || !J || (e.where !== 'work' && e.where !== 'hoesik')) return;
      if (!J.period) J.period = freshPeriod();
      J.warnings += e.where === 'hoesik' ? 2 : 1;
      J.streak = 0;
      J.period.score = Math.max(0, J.period.score - 40);
      J.perf = Math.max(0, J.perf - 20);
      if (J.warnings >= RULE.fireAt) J.fireNext = true;
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });

  // 사채업자가 일터로 전화했다(빚 시스템): 경고 한 번, 이번 평가 점수가 깎인다
  LU.events.on('debt:harass', (e) => {
    try {
      const J = st().job;
      if (!e || e.where !== 'work' || !J) return;
      e.job = true;
      if (!J.period) J.period = freshPeriod();
      J.warnings += 1;
      J.period.score = Math.max(0, J.period.score - 20);
      J.perf = Math.max(0, J.perf - 10);
      if (J.warnings >= RULE.fireAt) J.fireNext = true;
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });

  // 신분을 바꿨다(신분 시스템): 옛 이름으로 다니던 곳에는 다음 날부터 안 나간다. 쌓인 급여는 그 자리에서 받은 셈
  LU.events.on('identity:changed', () => {
    try {
      if (st().job) leave('vanished');
    } catch (err) {
      console.error('[LU] 신분 바꾸기(직업) 실패', err);
    }
  });
  // 지하 연구소에 끌려갔다(연구소 시스템): 다음 날부터 안 나간다. 일터는 무단결근으로 처리하고 자리를 비운다
  LU.events.on('lab:taken', () => {
    try {
      if (st().job) leave('vanished');
    } catch (err) {
      console.error('[LU] 연구소 이송(직업) 실패', err);
    }
  });
  // 기술 칩 자격이 들켰거나 칩 자격이 꺼진 채 지나갔다(칩 시스템): 다음 정산에 잘린다
  // 기업 전속 계약의 품위 조항(contract.js): 기업이 계약을 끊으면 회사도 다음 정산에 자른다
  LU.events.on('corp:dismissed', (e) => {
    try {
      const J = st().job;
      if (J && (!e || !e.field || e.field === J.field)) J.fireNext = 'job.firedCorp';
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  LU.events.on('chip:caught', (e) => {
    try {
      const J = st().job;
      if (J && (!e || !e.field || e.field === J.field)) J.fireNext = e && e.why === 'lapsed' ? 'job.firedChipLapse' : 'job.firedChip';
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 위조 서류가 들켰다: 그 서류로 들어간 곳이면 다음 정산에 잘린다
  LU.events.on('identity:exposed', () => {
    try {
      const J = st().job;
      if (J) J.fireNext = 'job.firedForgery';
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });

  // 도시의 정리해고 소식: 다음 정산(work 단계)에서 그 분야면 잘릴 수 있다
  LU.events.on('city:layoffs', (e) => {
    try {
      if (e && e.sector) st().layoff = { sector: e.sector, share: Math.max(0, Math.min(1, e.share || 0.2)) };
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });

  // 도시 권력의 숙청: 다음 정산(work 단계)에서 그 직업(fields, null이면 아무 직업)이면 share 확률로 잘린다
  LU.events.on('power:purge', (e) => {
    try {
      if (!e) return;
      const s = st();
      const p = Math.max(0, Math.min(1, e.share || 0));
      if (!s.purge || p > s.purge.share) s.purge = { fields: e.fields || null, share: p, why: e.why || 'purge' };
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });

  /* ---------- 링크 ---------- */
  const requires = { [BOARD.lobby]: BOARD.lobbyExit };
  for (const p of Object.keys(DATA.EXITS)) requires[p] = DATA.EXITS[p];
  for (const p of Object.keys(DATA.MOD_PLACES)) requires[DATA.MOD_PLACES[p].from] = DATA.MOD_PLACES[p].fromExit;

  function hoursText(F) {
    return shiftDays(F)
      .sort((a, b) => ((a + 5) % 7) - ((b + 5) % 7)) // 월요일부터
      .map((wd) => LU.t('wd.' + wd) + ' ' + hoursOf(F)[wd][0] + '~' + hoursOf(F)[wd][1] + LU.t('time.h'))
      .join(', ');
  }

  function entryText(f) {
    const e = JOBS[f].entry;
    const parts = [];
    if (e.cert) parts.push(LU.t('edu.course.' + e.cert) + ' ' + LU.t('job.certWord'));
    if (e.diploma) parts.push(qualText({ diploma: e.diploma }));
    if (e.avg != null) parts.push(LU.t('job.avgWord', { grade: LU.game.gradeLetter(e.avg) }));
    for (const k of Object.keys(e.grade || {})) parts.push(LU.t('edu.subject.' + k) + ' ' + LU.game.gradeLetter(e.grade[k]));
    return parts.length ? parts.join(', ') : LU.t('job.entryNone');
  }

  /** 직급표 한 줄씩: 이름, 시급, 근속, 자격 */
  function ladderRows(f) {
    const rows = [];
    for (let r = 0; r <= top(f); r++) {
      const vars = { n: r + 1, job: jobName(f, r), wage: LU.game.money(wage(f, r)) };
      let key = 'job.ladderFirst';
      if (r > 0) {
        const t = tenure(f, r);
        vars.years = yearsText(t.days);
        const q = qualsOf(f, r);
        vars.req = q.length ? q.map(qualText).join(', ') : '';
        key = q.length ? 'job.ladderRowReq' : 'job.ladderRow';
        if ((JOBS[f].hire || []).indexOf(r) >= 0) key += 'Hire';
      }
      rows.push({ label: key, note: true, vars });
    }
    return rows;
  }

  /** 일수를 "2년 6개월"처럼 */
  function yearsText(days) {
    const y = Math.floor(days / 365);
    const m = Math.round((days - y * 365) / 30.4);
    if (y && m) return LU.t('time.ym', { y, m });
    if (y) return LU.t('time.y', { y });
    return LU.t('time.m', { m: Math.max(1, m) });
  }

  /** 지금 직급에서 쓸 수 있는 권한 (화면용 목록) */
  function powers(J) {
    const F = JOBS[J.field];
    const out = [];
    const sev = J.rank / top(J.field);
    if (J.rank > 0) {
      for (const p of F.power) {
        const v = p.mul != null ? Math.round(Math.abs(p.mul - 1) * sev * 100) : Math.round(p.add * sev);
        out.push(LU.t('power.' + p.stat, { v }));
      }
    }
    for (const p of F.perks) if (J.rank >= p.rank) out.push(LU.t('perk.' + p.id));
    if (J.rank >= delegateRank(F, J.field)) out.push(LU.t('power.delegate'));
    if (F.remote != null && J.rank >= F.remote) out.push(LU.t('power.remote'));
    return out;
  }

  // 게시판에서 펼친 분야·직업 (화면 상태, 저장 안 함)
  const browse = { sector: null, job: null };

  function boardRows(V, now) {
    const s = st();
    const out = [];
    if (s.job) {
      const J = s.job;
      // 수습 동안은 게시판에 적힌 시급의 90%만 나온다. 그 까닭을 같은 줄에 적는다
      const onProb = now.dayIndex != null && now.dayIndex < J.probation;
      out.push({ label: onProb ? 'job.currentProbation' : 'job.current', note: true, vars: { job: jobName(J.field, J.rank), field: LU.t('field.' + J.field), wage: LU.game.money(payRate(J, now.dayIndex)), days: onProb ? J.probation - now.dayIndex : 0 } });
    }
    const fb = firedBias();
    if (!s.job && fb > 0) out.push({ label: 'job.firedRecord', note: true, vars: { n: Math.round(fb / RULE.firedPer), pct: Math.round(fb * 100) } });
    for (const sec of DATA.SECTORS) {
      const list = Object.keys(JOBS).filter((f) => JOBS[f].sector === sec);
      out.push({ id: 'jobSector', arg: sec, minutes: 0, label: 'job.sectorRow', vars: { sector: LU.t('sector.' + sec), n: list.length, open: browse.sector === sec ? '▾' : '▸' } });
      if (browse.sector !== sec) continue;
      for (const f of list) {
        const F = JOBS[f];
        out.push({ id: 'jobField', arg: f, minutes: 0, label: 'job.fieldRow', vars: { field: LU.t('field.' + f), job: jobName(f, startRank(f)), n: ranksOf(f), wage: LU.game.money(wage(f, startRank(f))) } });
        if (browse.job !== f) continue;
        out.push({ label: 'job.fieldInfo', note: true, vars: { place: LU.t('place.' + f), hours: hoursText(F), entry: entryText(f), dept: LU.t('edu.dept.' + F.dept) } });
        for (const r of ladderRows(f)) out.push(r);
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
    }
    if (s.job) out.push({ id: 'jobQuit', minutes: 5, label: 'job.quit', vars: { job: jobName(s.job.field, s.job.rank) } });
    out.push({ label: 'job.leaveBoard', to: BOARD.lobby, minutes: 1, last: true });
    return out;
  }

  LU.actions.register({
    ids: ['jobSector', 'jobField', 'jobApply', 'jobQuit', 'jobWork', 'jobDelegate', 'jobPerk'],
    requires,
    available(passage, V, now) {
      const s = st();
      if (passage === BOARD.place) return boardRows(V, now);
      const out = [];
      const decent = LU.actions.decent(V);
      if (passage === BOARD.lobby && decent) out.push({ label: 'job.board', to: BOARD.place, minutes: 2 });
      // 모드 근무지로 들어가는 길, 나가는 길
      for (const p of Object.keys(DATA.MOD_PLACES)) {
        const M = DATA.MOD_PLACES[p];
        if (passage === M.from && decent) out.push({ label: 'job.enter.' + p.replace(/^LU /, '').replace(/ /g, ''), to: p, minutes: M.minutes });
      }
      const mod = DATA.MOD_PLACES[passage];
      const J = s.job;
      if (J && decent && JOBS[J.field]) {
        const F = JOBS[J.field];
        const atWork = F.place === passage || (F.place === HOME && LU.actions.isHome(passage));
        const atHome = LU.actions.isHome(passage) && F.place !== HOME && F.remote != null && J.rank >= F.remote;
        if (atWork || atHome) {
          const sh = shiftNow(F, now);
          if (sh && J.worked.indexOf(now.dayIndex) < 0) {
            const vars = { job: jobName(J.field, J.rank) };
            const w = { id: 'jobWork', minutes: sh.minutes, label: atHome ? 'job.workHome' : sh.late ? 'job.workLate' : 'job.work', vars };
            if (!atHome && injured(J.field)) {
              // 다친 데가 없어도 폐렴·심장 손상 같은 것이 body.labour를 깎는다. 가장 크게 깎는 까닭을 적는다
              const worst = LU.mod.list('body.labour').filter((m) => m.mul != null).sort((a, b) => a.mul - b.mul)[0];
              w.disabled = worst ? 'job.unfitFor' : 'job.injured';
              if (worst) w.disabledVars = { why: worst.label ? LU.t(worst.label) : LU.t('cond.' + String(worst.src).split(':')[0]) };
            }
            // 지쳐서 아침에 몸이 안 움직인 날(labour.js 번아웃)
            if (!w.disabled && LU.labour && LU.labour.frozen(J, now.dayIndex)) w.disabled = 'lbr.why.frozen';
            out.push(w);
            if (atWork && J.rank >= delegateRank(F, J.field)) out.push({ id: 'jobDelegate', minutes: 15, label: 'job.delegate', vars });
          }
          if (atWork && J.perkDay !== now.dayIndex) {
            for (const p of F.perks) if (J.rank >= p.rank) out.push({ id: 'jobPerk', arg: p.id, minutes: PERKS[p.id].minutes, label: 'perk.' + p.id });
          }
        }
      }
      if (mod) out.push({ label: 'job.leavePlace', to: mod.from, minutes: mod.minutes, last: true });
      return out;
    },
    run(id, arg, V, now) {
      const s = st();
      if (id === 'jobSector') {
        browse.sector = browse.sector === arg ? null : arg;
        browse.job = null;
        return null;
      }
      if (id === 'jobField') {
        browse.job = browse.job === arg ? null : arg;
        return null;
      }
      if (id === 'jobApply') {
        if (s.job || !JOBS[arg] || blocker(arg, V)) return null;
        if (s.retry[arg] != null && now.dayIndex < s.retry[arg]) return null;
        if (LU.rng.random() < hireChance(arg, V)) {
          const rank = hire(arg, now.dayIndex);
          delete s.retry[arg];
          browse.job = null;
          return { key: 'job.done.hired', vars: { job: jobName(arg, rank), place: LU.t('place.' + arg), hours: hoursText(JOBS[arg]) } };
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
      if (!J || !JOBS[J.field]) return null;
      const F = JOBS[J.field];
      if (id === 'jobPerk') {
        const p = F.perks.find((x) => x.id === arg);
        if (!p || J.rank < p.rank || J.perkDay === now.dayIndex) return null;
        const P = PERKS[p.id];
        J.perkDay = now.dayIndex;
        if (P.food) LU.events.emit('food:consumed', Object.assign({ V }, P.food));
        for (const k of Object.keys(P.stats || {})) LU.game.add(k, P.stats[k], V);
        return { key: 'perk.done.' + p.id };
      }
      const sh = shiftNow(F, now);
      if (!sh || J.worked.indexOf(now.dayIndex) >= 0) return null;
      if (id === 'jobWork' && LU.labour && LU.labour.frozen(J, now.dayIndex)) return null;
      if (id === 'jobDelegate') {
        if (J.rank < delegateRank(F, J.field)) return null;
        // 부하에게 맡기면 근무로 치고 관리 수당만 받는다(평가 점수는 그대로 반영되지 않는다)
        const pay = Math.round(((sh.end - sh.start) / 60) * payRate(J, now.dayIndex) * 0.6);
        J.owed += pay;
        J.worked.push(now.dayIndex);
        J.shifts += 1;
        J.rankShifts += 1;
        return { key: 'job.done.delegate', vars: { pay: LU.game.money(pay), owed: LU.game.money(J.owed) } };
      }
      if (id === 'jobWork') {
        const home = LU.actions.isHome(LU.actions.passage()) && JOBS[J.field].place !== HOME && F.remote != null && J.rank >= F.remote;
        if (!home && injured(J.field)) return null;
        const hours = sh.work / 60;
        J.worked.push(now.dayIndex);
        J.shifts += 1;
        J.rankShifts += 1;
        // 근무 점수: 집중력(배고픔·목마름·탈진이 깎는다), 지각, 그날 운
        // 다친 곳·감기는 body.workPerf로 일 솜씨를 깎는다
        const focus = LU.mod.value('mind.focus', 1) * LU.mod.value('body.workPerf', 1);
        const luck = (LU.rng.random() - 0.5) * 12;
        let score = Math.max(0, Math.min(100, 100 * focus - (sh.late ? 30 : 0) + luck));
        let pay = Math.round(hours * payRate(J, now.dayIndex));
        // 일터(workplace.js): 업종 일·팁·실적·상사·야근 요청
        const ex = LU.workplace ? LU.workplace.shift(J, { hours, pay, score, late: sh.late, home }, V) : null;
        if (ex) {
          pay = ex.pay;
          score = ex.score;
        }
        J.owed += pay;
        // 노동(labour.js): 지침이 쌓이고, 파업 중이면 피켓 줄을 지나 들어간다
        const lx = LU.labour ? LU.labour.shift(J, { hours, home }, V) : [];
        J.perf = Math.round(J.perf * 0.75 + score * 0.25);
        if (!J.period) J.period = freshPeriod();
        J.period.n += 1;
        J.period.score += score;
        if (sh.late) {
          J.period.late += 1;
          J.streak = 0;
        } else if (++J.streak % RULE.forgiveEvery === 0 && J.warnings > 0) J.warnings -= 1;
        LU.game.add('tiredness', RULE.tiredPerHour * hours, V);
        LU.game.add('stress', RULE.stressPerHour * hours, V);
        LU.events.emit('food:consumed', { V, thirst: Math.round(RULE.waterPerHour * hours) });
        // 몸 쓰는 일이면 다칠 확률과 부상 종류를 같이 보낸다(몸 시스템이 받는다). 재택은 안전
        const risk = !home && DATA.RISK[J.field];
        LU.events.emit('job:worked', { field: J.field, hours, risk: risk ? risk.rate : 0, kinds: risk ? risk.kinds : null });
        return { key: sh.late ? 'job.done.workLate' : 'job.done.work', vars: { job: jobName(J.field, J.rank), pay: LU.game.money(pay), owed: LU.game.money(J.owed) }, more: (ex ? ex.lines : []).concat(lx) };
      }
      return null;
    },
  });

  // 생활 창: 일 칸
  LU.panel.add({
    id: 'career',
    icon: 'case',
    order: 30,
    html(V, esc) {
      const s = st();
      const now = LU.actions.nowInfo();
      let h = '<h4>' + esc(LU.t('job.title')) + '</h4>';
      if (!s.job || !JOBS[s.job.field]) return h + '<p class="lu-muted">' + esc(LU.t('job.none')) + '</p>' + (LU.workplace ? LU.workplace.panel(null, esc) : '') + (LU.labour ? LU.labour.panel(null, esc) : '');
      const J = s.job;
      const F = JOBS[J.field];
      const d = now ? now.dayIndex : today();
      h += '<p>' + esc(LU.t('field.' + J.field)) + ' · ' + LU.art.insignia(J.field, J.rank, ranksOf(J.field)) + ' <span class="gold">' + esc(jobName(J.field, J.rank)) + '</span> (' + (J.rank + 1) + '/' + ranksOf(J.field) + ') · ' +
        esc(LU.t('job.hourly', { wage: LU.game.money(payRate(J, d)) })) + '</p>';
      if (d < J.probation) h += '<p class="lu-warn">' + esc(LU.t('job.probation', { days: J.probation - d })) + '</p>';
      h += '<p class="lu-muted">' + esc(LU.t('place.' + J.field)) + ' · ' + esc(hoursText(F)) + '</p>';
      const n = now && nextShift(F, now);
      if (n) h += '<p class="lu-muted">' + esc(LU.t(n.inDays === 0 ? 'job.nextToday' : 'job.next', { wd: LU.t('wd.' + n.weekDay), from: n.from, to: n.to, days: n.inDays })) + '</p>';
      h += '<p class="lu-muted">' + esc(LU.t('job.stats', { perf: J.perf, owed: LU.game.money(J.owed) })) + '</p>';
      const nextReview = J.since + (J.reviews + 1) * RULE.reviewEvery - d;
      h += '<p class="lu-muted">' + esc(LU.t('job.reviewInfo', { days: Math.max(0, nextReview), grade: J.grade || LU.t('core.none'), step: J.step || 0 })) + '</p>';
      if (J.warnings) h += '<p class="lu-warn">' + esc(LU.t('job.warnings', { n: J.warnings, max: RULE.fireAt })) + '</p>';
      const p = promotion(J, d);
      if (p) {
        h += '<p class="lu-muted">' + esc(LU.t('job.nextRank', {
          job: jobName(J.field, p.to), wage: LU.game.money(wage(J.field, p.to)),
          days: Math.min(p.days, p.need.days), needDays: p.need.days,
          shifts: Math.min(J.rankShifts, p.need.shifts), need: p.need.shifts, grade: p.need.grade,
        })) + '</p>';
        if (p.req.length) h += '<p class="lu-muted">' + esc(LU.t('job.nextQual', { req: p.req.map((q) => (hasQual(q) ? '✓ ' : '✗ ') + qualText(q)).join(', ') })) + '</p>';
      } else {
        h += '<p class="lu-muted">' + esc(LU.t('job.topRank')) + '</p>';
      }
      const ra = DATA.retireAge(J.field, J.rank);
      if (ra != null) h += '<p class="lu-muted">' + esc(LU.t('job.retireInfo', { age: ra, left: Math.max(0, ra - age()) })) + '</p>';
      const pw = powers(J);
      h += '<p>' + esc(LU.t('job.powers')) + ': ' + esc(pw.length ? pw.join(', ') : LU.t('core.none')) + '</p>';
      if (LU.workplace) h += LU.workplace.panel(J, esc);
      if (LU.labour) h += LU.labour.panel(J, esc);
      return h;
    },
  });

  LU.career = { JOBS, FIELDS: JOBS, RULE, PERKS, wage, payRate, hireChance, firedBias, blocker, barred, countDays, shiftNow, nextShift, hoursOf, fullHours, unfit, promotion, tenure, openingChance, powers, startRank, ranksOf, move, _sys: sys };
})(globalThis.LU);
