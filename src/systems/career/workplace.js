/* 일터 (직업 시스템 안, career.js 다음): 업종마다 다른 일터 문화, 상사·라이벌 동료(사내 정치), 업종별 돈.
 *
 *   업종 문화  CULTURE[sector]: 근무 스트레스 배수, 야근을 시킬 확률과 야근 수당(0이면 공짜 야근), 임금 체불 확률,
 *             인사평가 성과급(4주 급여의 몇 배), 근무 중 생기는 일(EVENTS)의 가중치. 근무마다 25%로 그 업종 일이 하나 생긴다.
 *   팁·실적    TIPS 직업은 근무마다 현금 팁, COMMISSION 직업은 근무마다 계약 확률(성사되면 시급 × 시간 × 4~12배, 급여일에).
 *             실적 직업이 4주 동안 계약 0건이면 인사평가 −10.
 *   상사       BOSSES 다섯(공정·꼰대·성과주의·갑질·무관심, 14일 뒤에 드러남). 눈에 든 정도 fav 0~100이
 *             인사평가 점수(±10, 무관심 ×0.4)와 진급 자리 확률(×0.5~1.5)을 바꾼다. 2년쯤마다 바뀐다.
 *             갑질 상사는 근무마다 스트레스, 가끔 모욕(트라우마). 괴롭힘 신고: 35% 상사가 바뀌고, 아니면 보복(눈 밖, 8주 평가 −10).
 *   라이벌     첫 인사평가 뒤 동기 한 명. 상사 눈에 든 정도를 겨루고(라이벌이 앞서면 진급 자리 ×0.6), 앞서 있으면 먼저 진급한다.
 *             적대심만큼 날마다 상사에게 내 실수를 이른다(평가 −12). 공 가로채기(7일에 한 번): 60% 평가 +10, 들키면 경고 하나.
 *   야근       업종 확률로 근무 뒤 야근을 시킨다(2시간). 하면 상사 눈에 들고, 안 하면 다음 날 눈 밖에 난다(꼰대는 두 배).
 *   임금 체불   급여일마다 업종 확률로 급여를 안 준다(s.arrears). 다음 급여일에 반쯤 돌려준다. 시청(평일 9~17시) 노동청
 *             진정: 14~30일 뒤 70% 받아 내고, 아니면 사장이 문을 닫아 못 받는다. 그만둬도 받을 돈은 남는다.
 * 난수는 자기 씨앗 s.wrng(시험은 LU.workplace.rand). 저장: J.boss, J.rival, J.wp, s.arrears.
 * 보내는 것: body:hurt(병원 폭행), job:humiliated, job:overtaken, job:bossChanged(기분 기억). */
(function (LU) {
  'use strict';
  const C = LU.career;
  const JOBS = C.JOBS;
  const HOME = 'Bedroom';
  const DAY = 1440;
  const st = () => LU.state.sys('career');
  const today = () => LU.state.core().day;
  const money = (p) => LU.game.money(p);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const chance = (p, days) => 1 - Math.pow(1 - clamp(p, 0, 1), days);
  function rand() {
    if (LU.workplace && LU.workplace.rand) return LU.workplace.rand();
    const s = st();
    if (!s.wrng) s.wrng = { rng: (LU.state.core().rng ^ 0x27d4eb2f) >>> 0 };
    return LU.rng._next(s.wrng);
  }
  function pick(w) {
    const keys = Object.keys(w);
    let t = 0;
    for (const k of keys) t += w[k];
    let r = rand() * t;
    for (const k of keys) if ((r -= w[k]) < 0) return k;
    return keys[keys.length - 1];
  }

  const CULTURE = {
    public: { stress: 1.2, ot: 0.08, otPay: 1.5, arrears: 0, bonus: { S: 0.3, A: 0.3, B: 0.3, C: 0.3 }, favMul: 0.5, ev: { civil: 3, audit: 2, meeting: 2 } },
    office: { stress: 1.2, ot: 0.3, otPay: 0, arrears: 0.01, bonus: { S: 1, A: 0.5, B: 0.15 }, favMul: 1, ev: { scrapped: 3, meeting: 3, audit: 1 } },
    media: { stress: 1.3, ot: 0.25, otPay: 0, arrears: 0.04, bonus: { S: 0.5 }, favMul: 1, ev: { deadline: 3, scoop: 1, scrapped: 2 } },
    health: { stress: 1.5, ot: 0.2, otPay: 1.5, arrears: 0.005, bonus: { S: 0.3, A: 0.2 }, favMul: 0.8, ev: { assault: 2, nightcall: 3, death: 1 } },
    culture: { stress: 0.9, ot: 0.15, otPay: 0, arrears: 0.05, bonus: {}, favMul: 1, ev: { passion: 3, customer: 1 } },
    shop: { stress: 1.3, ot: 0.1, otPay: 1, arrears: 0.03, bonus: { S: 0.2 }, favMul: 1, ev: { customer: 4, quota: 2 } },
    food: { stress: 1.2, ot: 0.15, otPay: 1, arrears: 0.07, bonus: {}, favMul: 1, ev: { customer: 3, rush: 3, bigTip: 1 } },
    labor: { stress: 1.1, ot: 0.15, otPay: 1.5, arrears: 0.06, bonus: {}, favMul: 1, ev: { foreman: 3, docked: 2, nearMiss: 2 } },
  };
  // 근무 중 생기는 일: score 그날 점수, stress·tired·trauma 원본 수치, fav 상사 눈, pay 그날 급여 배수, unpaid 공짜로 더 일한 시간, tips 팁 배수, hurt 부상
  const EVENTS = {
    civil: { stress: 300 },
    audit: { score: [-8, 8] },
    meeting: { tired: 150 },
    scrapped: { stress: 200, score: -6 },
    deadline: { stress: 300, score: -10 },
    scoop: { score: 15, fav: 6 },
    assault: { stress: 400, hurt: { bruise: 3, cut: 1 } },
    nightcall: { tired: 300 },
    death: { stress: 500, trauma: 80 },
    passion: { unpaid: 1, tired: 70 },
    customer: { stress: 400 },
    quota: { score: -6 },
    rush: { tired: 200, score: 4 },
    bigTip: { tips: 3 },
    foreman: { stress: 300 },
    docked: { pay: 0.8 },
    nearMiss: { stress: 200, hurt: { bruise: 2, sprain: 1 } },
  };
  // 팁: 한 시간에 [최소, 최대] 펜스(물가 곱함), 현금
  const TIPS = { bartender: [150, 600], barista: [50, 250], hair: [100, 400], tattoo: [200, 800], spa: [100, 300], musician: [200, 1200], courier: [50, 200], chef: [0, 80] };
  // 실적: 근무마다 계약이 될 확률
  const COMMISSION = { insurance: 0.12, realtor: 0.07, adplanner: 0.06, fashion: 0.05 };
  const BOSSES = { fair: 2, kkondae: 3, results: 2, abusive: 1.5, absent: 1.5 };
  const RULE = {
    off: false, // 시험에서 일터를 끈다(harness quietWorkplace)
    evOdds: 0.25,
    boss: { reveal: 14, life: 700, review: 0.2, minMul: 0.5, absentMul: 0.4, flatter: { fair: 2, kkondae: 5, results: 1, abusive: 4, absent: 1 }, flatterStress: 100, abuseStress: 200, humiliate: 0.1, humiliateStress: 400, humiliateTrauma: 60 },
    score: { good: 80, goodFav: 1, late: -3, missed: -5 },
    ot: { minutes: 120, fav: 4, kkondae: 1.6, skip: 3, tired: 140, stress: 80, review: 3 },
    rival: { odds: 0.7, drift: 12, lead: 5, cut: 0.6, promote: 0.25, promoteFav: 70, sabotage: 0.01, sabotageScore: 12, sabotageFav: 4 },
    steal: { every: 7, odds: 0.6, score: 10, fav: 4, rivalFav: 8, failFav: 10 },
    report: { odds: 0.35, revenge: 56, revengeScore: 10 },
    arrears: { back: 0.5, freelance: 0.08, caseDays: [14, 30], win: 0.7, hours: [9, 17] },
    noSales: 10,
  };

  /** 일터 상태: 없으면 만든다. 혼자 하는 일(집이 근무지)은 상사가 없다 */
  function ensure(J) {
    if (!J.wp) J.wp = { ot: null, otDone: 0, flat: null, steal: null, sales: 0, reported: false, revenge: null };
    if (J.boss === undefined) J.boss = JOBS[J.field].place === HOME ? null : newBoss(J.since);
    return J.wp;
  }
  function newBoss(d) {
    return { t: pick(BOSSES), fav: 50, since: d };
  }
  const culture = (J) => CULTURE[JOBS[J.field].sector] || CULTURE.office;
  const known = (B) => B && today() - B.since >= RULE.boss.reveal;
  const freelance = (J) => JOBS[J.field].place === HOME;
  const favMul = (J) => (J.boss && J.boss.t === 'absent' ? RULE.boss.absentMul : 1) * culture(J).favMul;
  const nameOf = (R) => LU.t('npc.name.' + R.g + '.' + R.n);
  function bossFav(J, x) {
    if (J.boss) J.boss.fav = clamp(J.boss.fav + x, 0, 100);
  }

  /** 근무 한 번(career.js jobWork가 부른다): 업종 일, 팁, 실적, 야근 요청, 상사. o = { hours, pay, score, late, home } → { pay, score, lines } */
  function shift(J, o, V) {
    if (RULE.off) return { pay: o.pay, score: o.score, lines: [] };
    ensure(J);
    const W = J.wp;
    const K = culture(J);
    const lines = [];
    let pay = o.pay;
    let score = o.score;
    // 업종 스트레스(career.js가 기본 30/h를 이미 올렸다)
    if (K.stress > 1) LU.game.add('stress', C.RULE.stressPerHour * (K.stress - 1) * o.hours, V);
    let tipMul = 1;
    if (!o.home && rand() < RULE.evOdds) {
      const id = pick(K.ev);
      const E = EVENTS[id];
      if (E.score) score += Array.isArray(E.score) ? E.score[0] + (E.score[1] - E.score[0]) * rand() : E.score;
      if (E.stress) LU.game.add('stress', E.stress, V);
      if (E.tired) LU.game.add('tiredness', E.tired, V);
      if (E.trauma) LU.game.add('trauma', E.trauma, V);
      if (E.fav) bossFav(J, E.fav);
      if (E.pay) pay = Math.round(pay * E.pay);
      if (E.unpaid) pay = Math.max(0, pay - Math.round((E.unpaid * pay) / Math.max(1, o.hours + E.unpaid)));
      if (E.tips) tipMul = E.tips;
      if (E.hurt) LU.events.emit('body:hurt', { kinds: E.hurt, src: 'work' });
      lines.push({ key: 'wp.ev.' + id + (id === 'audit' ? (score >= o.score ? 'Good' : 'Bad') : '') });
    }
    // 팁(현금)
    const T = !o.home && TIPS[J.field];
    if (T) {
      const tip = Math.round((T[0] + (T[1] - T[0]) * rand()) * o.hours * tipMul * LU.pay.level());
      if (tip > 0) {
        LU.game.add('money', tip, V);
        lines.push({ key: 'wp.tips', vars: { amount: money(tip) } });
      }
    }
    // 실적(급여일에)
    const P = COMMISSION[J.field];
    if (P && rand() < P) {
      const c = Math.round(C.payRate(J) * o.hours * (4 + 8 * rand()));
      pay += c;
      W.sales = (W.sales || 0) + 1;
      lines.push({ key: 'wp.sale', vars: { amount: money(c) } });
    }
    // 상사
    const B = J.boss;
    if (B) {
      if (score >= RULE.score.good) bossFav(J, RULE.score.goodFav);
      if (o.late) bossFav(J, RULE.score.late);
      if (B.t === 'abusive' && !o.home) {
        LU.game.add('stress', RULE.boss.abuseStress, V);
        if (rand() < RULE.boss.humiliate) {
          LU.game.add('stress', RULE.boss.humiliateStress, V);
          LU.game.add('trauma', RULE.boss.humiliateTrauma, V);
          LU.events.emit('job:humiliated', {});
          lines.push({ key: 'wp.humiliated' });
        }
      }
      // 야근 요청
      if (!o.home && rand() < K.ot * (B.t === 'kkondae' ? RULE.ot.kkondae : 1)) {
        W.ot = today();
        lines.push({ key: K.otPay ? 'wp.otAsk' : 'wp.otAskFree', vars: { h: RULE.ot.minutes / 60 } });
      }
    }
    return { pay, score: clamp(score, 0, 100), lines };
  }

  /** 인사평가 점수에 더할 것(career.js gradeOf) */
  function reviewAdj(J) {
    if (RULE.off) return 0;
    ensure(J);
    let v = 0;
    if (J.boss) v += (J.boss.fav - 50) * RULE.boss.review * favMul(J);
    if (J.wp.revenge != null && today() <= J.wp.revenge) v -= RULE.report.revengeScore;
    if (COMMISSION[J.field] && !J.wp.sales) v -= RULE.noSales;
    v += Math.min(3, J.wp.otDone || 0) * RULE.ot.review;
    return v;
  }
  /** 진급 자리 확률 배수(career.js review) */
  function openingMul(J) {
    if (RULE.off) return 1;
    ensure(J);
    let m = 1;
    if (J.boss) m *= clamp(1 + ((J.boss.fav - 50) / 100) * favMul(J), RULE.boss.minMul, 1.5);
    if (J.rival && J.boss && J.rival.fav > J.boss.fav + RULE.rival.lead) m *= RULE.rival.cut;
    return m;
  }
  /** 인사평가 뒤(career.js review): 성과급, 라이벌, 실적 초기화 */
  function reviewed(J, g, d, ctx) {
    if (RULE.off) return;
    ensure(J);
    const K = culture(J);
    const share = g !== 'D' && K.bonus[g];
    if (share) {
      const F = JOBS[J.field];
      const h = C.hoursOf(F);
      const week = Object.keys(h).reduce((a, k) => a + (h[k][1] - h[k][0]), 0);
      const amt = Math.round(C.payRate(J, d) * week * 4 * share);
      if (amt > 0) {
        J.owed += amt;
        ctx.report('wp.bonus', { amount: money(amt), grade: g });
      }
    }
    if (COMMISSION[J.field] && !J.wp.sales) ctx.report('wp.noSales', null, 'warn');
    J.wp.sales = 0;
    J.wp.otDone = 0;
    if (freelance(J)) return;
    // 라이벌이 생기거나, 겨루거나, 먼저 진급해 떠난다
    if (!J.rival) {
      if (rand() < RULE.rival.odds) {
        J.rival = { g: rand() < 0.5 ? 'm' : 'f', n: Math.floor(rand() * 30), fav: 45 + 15 * rand(), hostile: 0.3 + 0.5 * rand(), since: d };
        ctx.report('wp.rivalNew', { name: nameOf(J.rival) });
      }
      return;
    }
    const R = J.rival;
    R.fav = clamp(R.fav + (rand() - 0.4) * RULE.rival.drift, 0, 100);
    if (J.boss && R.fav >= RULE.rival.promoteFav && R.fav > J.boss.fav && rand() < RULE.rival.promote) {
      ctx.report('wp.rivalPromoted', { name: nameOf(R) }, 'warn');
      LU.events.emit('job:overtaken', {});
      J.rival = null;
    }
  }
  /** 급여일(career.js): 줄 돈 pay 중 실제로 주는 돈. 체불이면 s.arrears에 쌓는다 */
  function payday(J, pay, ctx) {
    if (RULE.off) return pay;
    ensure(J);
    const s = st();
    const A = s.arrears;
    let out = pay;
    // 밀린 돈을 반쯤 돌려준다(같은 곳에 다닐 때)
    if (A && A.field === J.field && !A.gone && !A.case && rand() < RULE.arrears.back) {
      out += A.amount;
      ctx.report('wp.arrearsBack', { amount: money(A.amount) });
      s.arrears = null;
    }
    const p = freelance(J) ? RULE.arrears.freelance : culture(J).arrears;
    if (pay > 0 && rand() < p) {
      out -= pay;
      if (!s.arrears) s.arrears = { amount: 0, field: J.field, since: today(), n: 0, case: null, gone: false };
      s.arrears.amount += pay;
      s.arrears.n += 1;
      ctx.report('wp.arrears', { amount: money(pay), total: money(s.arrears.amount) }, 'warn');
    }
    return out;
  }

  /* ---------- 정산 (work 단계, career.js 다음) ---------- */
  LU.settle.on('work', (ctx) => {
    if (RULE.off) return;
    const s = st();
    const d = today();
    const V = typeof State !== 'undefined' ? State.variables : {};
    // 노동청 진정 결과
    const A = s.arrears;
    if (A && A.case && d >= A.case) {
      s.arrears = null;
      if (rand() < RULE.arrears.win + (LU.labour ? LU.labour.arrearsBonus(A) : 0)) {
        LU.pay.income(A.amount, V, 'wage');
        ctx.report('wp.caseWon', { amount: money(A.amount) });
      } else ctx.report('wp.caseLost', { amount: money(A.amount) }, 'bad');
    }
    const J = s.job;
    if (!J || !JOBS[J.field]) {
      if (s.arrears) s.arrears.gone = true;
      return;
    }
    if (s.arrears && s.arrears.field !== J.field) s.arrears.gone = true;
    ensure(J);
    const W = J.wp;
    const B = J.boss;
    if (!B) return;
    // 야근을 안 했다
    if (W.ot != null && W.ot < d) {
      W.ot = null;
      bossFav(J, -RULE.ot.skip * (B.t === 'kkondae' ? 2 : 1));
      if (B.t === 'kkondae') ctx.report('wp.otSkipped', null, 'warn');
    }
    // 결근: career.js가 이미 경고를 줬다. 상사 눈 밖
    if (J.period && J.period.missed > (W.seenMissed || 0)) {
      bossFav(J, RULE.score.missed * (J.period.missed - (W.seenMissed || 0)));
      W.seenMissed = J.period.missed;
    } else if (J.period && J.period.missed < (W.seenMissed || 0)) W.seenMissed = J.period.missed;
    // 상사가 드러난다
    if (!W.revealed && known(B)) {
      W.revealed = true;
      ctx.report('wp.bossKnown.' + B.t, null, B.t === 'abusive' ? 'warn' : 'info');
    }
    // 상사가 바뀐다
    if (d > B.since && rand() < chance(1 / RULE.boss.life, ctx.days)) {
      J.boss = newBoss(d);
      W.revealed = false;
      W.reported = false;
      W.revenge = null;
      ctx.report('wp.bossChanged', null);
      LU.events.emit('job:bossChanged', {});
    }
    // 라이벌이 상사에게 이른다
    const R = J.rival;
    if (R && J.period && rand() < chance(RULE.rival.sabotage * R.hostile, ctx.days)) {
      J.period.score = Math.max(0, J.period.score - RULE.rival.sabotageScore);
      bossFav(J, -RULE.rival.sabotageFav);
      R.fav = clamp(R.fav + 2, 0, 100);
      ctx.report('wp.sabotage', { name: nameOf(R) }, 'warn');
    }
  });

  /* ---------- 동작 ---------- */
  const requires = { 'Town Hall': 'Cliff Street' };
  for (const p of Object.keys(LU.careerData.EXITS)) requires[p] = LU.careerData.EXITS[p];

  function atWork(J, passage) {
    const F = JOBS[J.field];
    return F.place === passage && F.place !== HOME;
  }
  LU.actions.register({
    ids: ['wpFlatter', 'wpOvertime', 'wpSteal', 'wpReport', 'wpArrears'],
    requires,
    available(passage, V, now) {
      const s = st();
      const out = [];
      if (!s || RULE.off || !LU.actions.decent(V)) return out;
      const d = now.dayIndex;
      if (passage === 'Town Hall' && s.arrears && !s.arrears.case) {
        const [a, b] = RULE.arrears.hours;
        const open = now.weekDay >= 2 && now.weekDay <= 6 && now.hour >= a && now.hour < b;
        const r = { id: 'wpArrears', minutes: 60, label: 'wp.act.arrears', vars: { amount: money(s.arrears.amount) } };
        if (!open) r.disabled = 'wp.why.hallClosed';
        out.push(r);
      }
      const J = s.job;
      if (!J || !JOBS[J.field] || !atWork(J, passage)) return out;
      ensure(J);
      const W = J.wp;
      const B = J.boss;
      if (!B) return out;
      // 사내 일은 그날 근무를 마친 뒤에만(퇴근길)
      const worked = J.worked.indexOf(d) >= 0;
      if (!worked) return out;
      if (W.ot === d) out.push({ id: 'wpOvertime', minutes: RULE.ot.minutes, label: culture(J).otPay ? 'wp.act.ot' : 'wp.act.otFree' });
      const f = { id: 'wpFlatter', minutes: 15, label: 'wp.act.flatter' };
      if (W.flat === d) f.disabled = 'wp.why.today';
      out.push(f);
      if (J.rival) {
        const st7 = { id: 'wpSteal', minutes: 20, label: 'wp.act.steal', vars: { name: nameOf(J.rival) } };
        if (W.steal != null && d - W.steal < RULE.steal.every) st7.disabled = 'wp.why.stealSoon';
        out.push(st7);
      }
      if (B.t === 'abusive' && known(B) && !W.reported) out.push({ id: 'wpReport', minutes: 30, label: 'wp.act.report' });
      return out;
    },
    run(id, arg, V, now) {
      const s = st();
      const d = now.dayIndex;
      if (id === 'wpArrears') {
        const A = s.arrears;
        if (!A || A.case) return null;
        const [a, b] = RULE.arrears.caseDays;
        const days = a + Math.floor(rand() * (b - a + 1));
        A.case = d + days;
        A.union = !!(LU.labour && LU.labour.member(s.job)); // 노조가 진정을 같이 낸다
        return { key: 'wp.done.arrears', vars: { amount: money(A.amount), days } };
      }
      const J = s.job;
      if (!J || !JOBS[J.field]) return null;
      ensure(J);
      const W = J.wp;
      const B = J.boss;
      if (!B) return null;
      if (id === 'wpOvertime') {
        if (W.ot !== d || J.worked.indexOf(d) < 0) return null;
        const K = culture(J);
        const pay = Math.round(C.payRate(J, d) * (RULE.ot.minutes / 60) * K.otPay);
        J.owed += pay;
        W.ot = null;
        W.otDone = (W.otDone || 0) + 1;
        bossFav(J, RULE.ot.fav * (B.t === 'kkondae' ? 2 : 1));
        LU.game.add('tiredness', RULE.ot.tired, V);
        LU.game.add('stress', RULE.ot.stress, V);
        if (LU.labour) LU.labour.addBurn((RULE.ot.minutes / 60) * LU.labour.RULE.burn.perHour * K.stress * LU.labour.RULE.burn.ot);
        return pay > 0 ? { key: 'wp.done.ot', vars: { pay: money(pay) } } : { key: 'wp.done.otFree' };
      }
      if (J.worked.indexOf(d) < 0) return null;
      if (id === 'wpFlatter') {
        if (W.flat === d) return null;
        W.flat = d;
        bossFav(J, RULE.boss.flatter[B.t]);
        LU.game.add('stress', RULE.boss.flatterStress, V);
        return { key: 'wp.done.flatter.' + (known(B) ? B.t : 'unknown') };
      }
      if (id === 'wpSteal') {
        const R = J.rival;
        if (!R || (W.steal != null && d - W.steal < RULE.steal.every)) return null;
        W.steal = d;
        if (!J.period) return null;
        if (rand() < RULE.steal.odds) {
          J.period.score += RULE.steal.score;
          bossFav(J, RULE.steal.fav);
          R.fav = clamp(R.fav - RULE.steal.rivalFav, 0, 100);
          R.hostile = clamp(R.hostile + 0.2, 0, 1);
          return { key: 'wp.done.steal', vars: { name: nameOf(R) } };
        }
        bossFav(J, -RULE.steal.failFav);
        R.hostile = clamp(R.hostile + 0.3, 0, 1);
        J.warnings += 1;
        if (J.warnings >= C.RULE.fireAt) J.fireNext = 'job.firedSteal';
        return { key: 'wp.done.stealCaught', vars: { name: nameOf(R), n: J.warnings, max: C.RULE.fireAt } };
      }
      if (id === 'wpReport') {
        if (B.t !== 'abusive' || W.reported) return null;
        W.reported = true;
        if (rand() < RULE.report.odds + (LU.labour ? LU.labour.reportBonus(J) : 0)) {
          J.boss = newBoss(d);
          W.revealed = false;
          W.reported = false;
          LU.events.emit('job:bossChanged', {});
          return { key: 'wp.done.reportWon' };
        }
        B.fav = 10;
        W.revenge = d + RULE.report.revenge;
        return { key: 'wp.done.reportLost', vars: { weeks: Math.round(RULE.report.revenge / 7) } };
      }
      return null;
    },
  });

  /** 일 칸에 덧붙일 줄 */
  function panel(J, esc) {
    const s = st();
    let h = '';
    if (J && JOBS[J.field]) {
      ensure(J);
      const B = J.boss;
      if (B) {
        const band = B.fav >= 75 ? 'high' : B.fav >= 55 ? 'good' : B.fav >= 40 ? 'mid' : B.fav >= 20 ? 'low' : 'bad';
        h += '<p class="lu-muted">' + esc(LU.t('wp.panel.boss', { type: LU.t('wp.boss.' + (known(B) ? B.t : 'unknown')), fav: LU.t('wp.fav.' + band) })) + '</p>';
      }
      if (J.rival) h += '<p class="lu-muted">' + esc(LU.t('wp.panel.rival', { name: nameOf(J.rival), lead: LU.t(B && J.rival.fav > B.fav + RULE.rival.lead ? 'wp.rival.ahead' : 'wp.rival.behind') })) + '</p>';
      if (J.wp.ot === today()) h += '<p class="lu-warn">' + esc(LU.t('wp.panel.ot')) + '</p>';
      if (J.wp.revenge != null && today() <= J.wp.revenge) h += '<p class="lu-warn">' + esc(LU.t('wp.panel.revenge', { days: J.wp.revenge - today() })) + '</p>';
      if (COMMISSION[J.field]) h += '<p class="lu-muted">' + esc(LU.t('wp.panel.sales', { n: J.wp.sales || 0 })) + '</p>';
    }
    if (s.arrears) h += '<p class="lu-warn">' + esc(LU.t(s.arrears.case ? 'wp.panel.arrearsCase' : 'wp.panel.arrears', { amount: money(s.arrears.amount), days: s.arrears.case ? Math.max(0, s.arrears.case - today()) : 0 })) + '</p>';
    return h;
  }

  LU.workplace = { CULTURE, EVENTS, TIPS, COMMISSION, BOSSES, RULE, ensure, shift, reviewAdj, openingMul, reviewed, payday, panel, rand: null };
})(globalThis.LU);
