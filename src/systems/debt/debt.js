/* 빚의 끝: 사채와 개인파산.
 *
 *   사채   은행이 안 빌려주는 사람에게 전봇대 전단 번호가 빌려준다. 휴대폰이 있어야 하고, 빚에 몰렸거나(진료비·대출 연체·
 *          벌금·집세·급여 압류) 지갑이 바닥일 때 거리에서 전단이 눈에 들어온다.
 *          빌릴 수 있는 돈 = 최근 28일 급여의 1.5배(없으면 £500, 많아야 £3,000). 선이자 20%를 떼고 준다.
 *          한 주 뒤 갚는 날에 이자 30%. 이자만 내면 한 주 미뤄 주고, 아무것도 안 내면 이자가 원금에 붙는다(원금의 10배까지).
 *          밀린 날수만큼 추심이 세진다: 1일 문자·전화(sharkHounded), 3일 직장에 전화(debt:harass work → 직업 평가),
 *          5일 아는 사람 모두에게 연락(debt:harass contacts → 사람 친밀도·뒷말), 7일 집 앞, 10일부터 7일마다 찾아와 때리고
 *          지갑을 턴다(city:assaulted, LU.pay.lose). 상태 sharkDebt는 몸값 시장이 빚 압박으로 읽는다.
 *          경찰서에 불법 사채로 신고할 수 있다: 40%는 업자가 잡혀 빚이 없어지지만(그중 30%는 며칠 뒤 패거리가 보복),
 *          나머지는 업자가 신고한 걸 알고 바로 찾아온다.
 *   파산   지방법원(LU Court, 평일)에서 개인파산·면책을 신청한다. 갚을 빚(debt:tally 질의: 진료비·은행 대출·민사 판결·
 *          차 할부)이 £2,000 넘고 가진 돈(지갑·계좌)이 그 절반 밑이어야 한다. 신청 비용 £300(가진 돈이 £300 밑이면 법률구조로 무료).
 *          60~90일 뒤 결정: 10%는 불허가(최근 90일 안에 은행 대출을 받았으면 +25%, 뒷골목 식구면 +20%), 1년 뒤 다시.
 *          허가되면 지갑·계좌에서 £300 넘는 돈과 차를 가져가고(debt:liquidate), 빚을 지운다(debt:discharged).
 *          벌금과 사채는 안 지워진다. 5년 동안 상태 bankrupt(대출 막힘·채용·인상).
 *
 * 다른 시스템과는 상태·이벤트로만 엮인다:
 *   상태    sharkDebt, sharkHounded, bankrupt
 *   보내는 것 debt:tally(질의), debt:liquidate { keep }, debt:discharged, debt:harass { where, job? }, debt:borrowed, debt:beaten,
 *           debt:busted, debt:bankrupt { granted }, city:assaulted
 *   받는 것 pay:income(why wage), identity:changed(사채업자는 옛 이름을 못 찾는다) */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const st = () => LU.state.sys('debt');
  const today = () => LU.state.core().day;
  const money = (p) => LU.game.money(p);
  const round100 = (x) => Math.round(x / 100) * 100;
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  const RULE = {
    shark: {
      amounts: [20000, 50000, 100000, 300000],
      base: 50000, // 급여가 없을 때 빌려주는 돈
      wageMul: 1.5, // 최근 28일 급여의 이만큼
      max: 300000,
      upfront: 0.2, // 선이자
      weekly: 0.3, // 주 이자
      term: 7,
      cap: 10, // 원금의 이 배까지만 붙는다
      steps: { hound: 1, work: 3, contacts: 5, home: 7, beat: 10 },
      beatEvery: 7,
      beatTake: [0.5, 1],
      pressure: ['medicalDebt', 'debtOverdue', 'fineOverdue', 'rentOverdue', 'garnish'],
      broke: 3000, // 지갑이 이 밑이면 전단이 보인다
      report: { bust: 0.4, revenge: 0.3, revengeDays: [1, 5] },
    },
    bk: {
      min: 200000, // 갚을 빚이 이만큼은 넘어야
      assets: 0.5, // 가진 돈이 빚의 이 몫 밑이어야
      fee: 30000,
      free: 30000, // 가진 돈이 이 밑이면 법률구조(무료)
      days: [60, 90],
      deny: 0.1,
      denyLoan: 0.25,
      loanDays: 90, // 신청 전 이 날수 안에 은행 대출을 받았으면
      denyCrew: 0.2,
      denyGamble: 0.3, // 최근 1년 도박으로 잃은 돈이 이만큼 넘으면 낭비로 본다
      gambleLoss: 200000,
      keep: 30000, // 남겨 주는 현금
      mark: 1825, // bankrupt 상태 날수
      retry: 365,
      hours: [10, 16],
    },
  };

  LU.conditions.define({ id: 'sharkDebt', effects: [A('mind.mood', -8), A('mind.stressPerHour', 4)] });
  LU.conditions.define({ id: 'sharkHounded', effects: [A('mind.mood', -14), A('mind.stressPerHour', 8), A('career.review', -10), M('social.impression', 0.9), M('mind.focus', 0.85)] });
  LU.conditions.define({ id: 'bankrupt', effects: [A('econ.creditBonus', -300), M('career.hire', 0.85), M('social.impression', 0.95), A('mind.mood', -4)] });

  function vars(V) {
    return V || (typeof State !== 'undefined' && State.variables ? State.variables : null);
  }

  function fresh() {
    return {
      wages: [], // 최근 급여 [{ day, amount }]
      shark: null, // { owed, principal, due, late(첫 연체일), stage, beat, told }
      loans: 0,
      open: false, // 거리 전단 펼침
      paid: 0, // 사채업자에게 낸 돈 누계
      revenge: null, // 보복 날
      bk: null, // { filed, decide, fee }
      denied: null, // 불허가 날
      bankLoan: null, // 마지막으로 은행 대출을 받은 날
      lost: [], // 도박으로 잃은 돈 [{ day, amount }] (최근 1년)
      granted: null, // 면책 날
      log: [],
    };
  }

  /* ---------- 사채 ---------- */
  function wage28() {
    const s = st();
    const d = today();
    return s.wages.filter((w) => d - w.day < 28).reduce((a, w) => a + w.amount, 0);
  }
  /** 빌려줄 수 있는 돈(펜스, 이미 빌린 원금을 뺀다) */
  function limit() {
    const S = RULE.shark;
    const w = wage28();
    const cap = w > 0 ? Math.min(S.max, Math.max(S.base, w * S.wageMul)) : S.base;
    const s = st();
    return Math.max(0, round100(cap - (s.shark ? s.shark.principal : 0)));
  }
  /** 지금 전단이 눈에 들어오는지 */
  function tempted(V) {
    const s = st();
    if (s.shark) return true;
    if (LU.conditions.has('noPhone')) return false;
    if (RULE.shark.pressure.some((id) => LU.conditions.has(id))) return true;
    return LU.game.get('money', vars(V)) < RULE.shark.broke * LU.pay.level();
  }
  function offers() {
    const L = limit();
    return RULE.shark.amounts.filter((a) => a <= L);
  }

  function borrow(amount, V) {
    const s = st();
    const S = RULE.shark;
    if (offers().indexOf(amount) < 0 || LU.conditions.has('noPhone')) return null;
    const got = round100(amount * (1 - S.upfront));
    if (s.shark) {
      s.shark.principal += amount;
      s.shark.owed += amount;
    } else s.shark = { owed: amount, principal: amount, due: today() + S.term, late: null, stage: 0, beat: null, told: false };
    s.loans++;
    LU.game.add('money', got, vars(V)); // 현금으로 건넨다(장부 밖의 돈)
    LU.events.emit('debt:borrowed', { amount, got });
    sync();
    return got;
  }

  /** 이자 30% (한 주 미루는 값) */
  function interest() {
    const s = st();
    return s.shark ? round100(s.shark.owed * RULE.shark.weekly) : 0;
  }
  function payInterest(V) {
    const s = st();
    const sh = s.shark;
    if (!sh) return null;
    const p = interest();
    if (!LU.pay.charge(p, vars(V), 'shark')) return null;
    s.paid += p;
    const d = today();
    sh.due = Math.max(sh.due, d) + RULE.shark.term;
    sh.late = null;
    sh.stage = 0;
    sync();
    return p;
  }
  function payAll(V) {
    const s = st();
    const sh = s.shark;
    if (!sh) return null;
    const p = sh.owed;
    if (!LU.pay.charge(p, vars(V), 'shark')) return null;
    s.paid += p;
    s.shark = null;
    sync();
    return p;
  }

  /** 경찰서 신고: 잡히면 빚이 없어지고, 아니면 업자가 안다 */
  function report(V) {
    const s = st();
    const sh = s.shark;
    if (!sh || sh.told) return null;
    const R = RULE.shark.report;
    if (LU.rng.random() < R.bust) {
      s.shark = null;
      if (LU.rng.random() < R.revenge) s.revenge = today() + R.revengeDays[0] + Math.floor(LU.rng.random() * (R.revengeDays[1] - R.revengeDays[0] + 1));
      LU.events.emit('debt:busted', {});
      sync();
      return 'bust';
    }
    sh.told = true;
    // 신고한 걸 안다: 바로 집 앞까지 찾아오는 단계로
    if (sh.late == null) sh.late = today() - RULE.shark.steps.beat;
    else sh.late = Math.min(sh.late, today() - RULE.shark.steps.beat);
    sh.beat = null;
    sync();
    return 'told';
  }

  function beat(s, V, ctx) {
    const sh = s.shark;
    sh.beat = today();
    const T = RULE.shark.beatTake;
    const cash = LU.game.get('money', V) || 0;
    const took = cash > 0 ? LU.pay.lose(round100(cash * (T[0] + LU.rng.random() * (T[1] - T[0]))), V, 'shark') : 0;
    if (took > 0) {
      sh.owed = Math.max(0, sh.owed - took);
      s.paid += took;
    }
    LU.events.emit('city:assaulted', { kinds: ['bruise', 'bruise', 'cut'], why: 'shark' });
    LU.events.emit('debt:beaten', { took });
    ctx.report(took > 0 ? 'debt.report.beaten' : 'debt.report.beatenBroke', { amount: money(took) }, 'bad');
    if (sh.owed <= 0) s.shark = null;
  }

  /* ---------- 파산 ---------- */
  /** 갚을 빚과 가진 돈: 각 시스템이 채운다 */
  function tally() {
    const q = { claims: [], cash: 0, bank: 0, car: 0 };
    const V = vars();
    q.cash = V ? LU.game.get('money', V) || 0 : 0;
    LU.events.emit('debt:tally', q);
    q.total = q.claims.reduce((a, c) => a + c.amount, 0);
    q.assets = q.cash + q.bank;
    return q;
  }
  /** 최근 1년 도박으로 잃은 돈 */
  function gambleLoss() {
    const s = st();
    const d = today();
    return (s.lost || []).filter((x) => d - x.day < 365).reduce((a, x) => a + x.amount, 0);
  }
  /** 신청을 막는 까닭(없으면 null) */
  function bkBlocked(now) {
    const s = st();
    const B = RULE.bk;
    if (s.bk) return 'debt.why.filed';
    if (s.granted != null && LU.conditions.has('bankrupt')) return 'debt.why.bankrupt';
    if (s.denied != null && today() - s.denied < B.retry) return 'debt.why.denied';
    if (now && (now.weekDay === 1 || now.weekDay === 7 || now.hour < B.hours[0] || now.hour >= B.hours[1])) return 'debt.why.courtClosed';
    const q = tally();
    if (q.total < B.min * LU.pay.level()) return 'debt.why.small';
    if (q.assets >= q.total * B.assets) return 'debt.why.rich';
    return null;
  }
  function feeOf(q) {
    return q.assets < RULE.bk.free * LU.pay.level() ? 0 : LU.pay.price(RULE.bk.fee);
  }
  function file(V) {
    const s = st();
    if (bkBlocked(null)) return null;
    const q = tally();
    const fee = feeOf(q);
    if (fee > 0 && !LU.pay.charge(fee, vars(V), 'court')) return null;
    const B = RULE.bk;
    const D = B.days;
    s.bk = { filed: today(), decide: today() + D[0] + Math.floor(LU.rng.random() * (D[1] - D[0] + 1)), fee, total: q.total, loan: s.bankLoan != null && today() - s.bankLoan < B.loanDays, gambled: gambleLoss() >= B.gambleLoss * LU.pay.level() };
    sync();
    return s.bk;
  }
  function decide(s, ctx, V) {
    const B = RULE.bk;
    const bk = s.bk;
    s.bk = null;
    let deny = B.deny + (bk.loan ? B.denyLoan : 0) + (LU.conditions.has('crewMember') ? B.denyCrew : 0) + (bk.gambled ? B.denyGamble : 0);
    if (LU.rng.random() < deny) {
      s.denied = today();
      ctx.report(bk.gambled ? 'debt.report.deniedGamble' : 'debt.report.denied', null, 'bad');
      LU.events.emit('debt:bankrupt', { granted: false });
      return;
    }
    const q = tally();
    // 파산관재인이 남은 돈을 가져간다
    const keep = B.keep * LU.pay.level();
    const cash = LU.game.get('money', V) || 0;
    const took = cash > keep ? LU.pay.lose(cash - keep, V, 'bankrupt') : 0;
    const liq = { keep: Math.max(0, keep - (LU.game.get('money', V) || 0)), taken: took, car: false };
    LU.events.emit('debt:liquidate', liq);
    LU.events.emit('debt:discharged', { total: q.total });
    s.granted = today();
    LU.conditions.apply('bankrupt', { severity: 1, src: 'debt', until: LU.clock.now() + B.mark * DAY });
    ctx.report('debt.report.granted', { amount: money(q.total), taken: money(liq.taken) }, 'warn');
    if (liq.car) ctx.report('debt.report.carTaken', null, 'warn');
    LU.events.emit('debt:bankrupt', { granted: true });
  }

  function sync() {
    const s = st();
    if (!s) return;
    const sh = s.shark;
    if (sh) LU.conditions.apply('sharkDebt', { severity: sh.late != null ? 1 : 0.5, src: 'debt' });
    else if (LU.conditions.has('sharkDebt')) LU.conditions.remove('sharkDebt');
    const late = sh && sh.late != null ? today() - sh.late : -1;
    if (late >= RULE.shark.steps.hound) LU.conditions.apply('sharkHounded', { severity: clamp(0.3 + late / 14, 0.3, 1), src: 'debt' });
    else if (LU.conditions.has('sharkHounded')) LU.conditions.remove('sharkHounded');
  }

  LU.registerSystem({ id: 'debt', RULE, init: fresh });

  LU.events.on('pay:income', (p) => {
    try {
      if (!p || p.why !== 'wage') return;
      const s = st();
      s.wages.push({ day: today(), amount: p.amount });
      if (s.wages.length > 60) s.wages.splice(0, s.wages.length - 60);
    } catch (e) {
      /* 상태가 아직 없음 */
    }
  });
  LU.events.on('gamble:lost', (e) => {
    try {
      const s = st();
      if (!e || !(e.amount > 0)) return;
      if (!s.lost) s.lost = [];
      const d = today();
      const last = s.lost[s.lost.length - 1];
      if (last && last.day === d) last.amount += e.amount;
      else s.lost.push({ day: d, amount: e.amount });
      while (s.lost.length && d - s.lost[0].day >= 365) s.lost.shift();
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  LU.events.on('bank:loan', () => {
    try {
      st().bankLoan = today();
    } catch (e) {
      /* 상태가 아직 없음 */
    }
  });
  // 이름을 바꾸면 사채업자는 옛 이름을 못 찾는다(빚도 옛 이름에 남는다). 파산 기록은 옛 이름 몫
  LU.events.on('identity:changed', () => {
    try {
      const s = st();
      s.shark = null;
      s.bk = null;
      s.revenge = null;
      if (LU.conditions.has('bankrupt')) LU.conditions.remove('bankrupt');
      sync();
    } catch (e) {
      /* 상태가 아직 없음 */
    }
  });

  /* ---------- 정산 (npc: 추심, economy: 파산 결정) ---------- */
  LU.settle.on('npc', (ctx) => {
    const s = st();
    if (!s) return;
    const V = vars();
    const d = today();
    const S = RULE.shark;
    if (s.revenge != null && d >= s.revenge) {
      s.revenge = null;
      if (!LU.conditions.has('inLab')) {
        LU.events.emit('city:assaulted', { kinds: ['bruise', 'cut'], why: 'shark' });
        ctx.report('debt.report.revenge', null, 'bad');
      }
    }
    const sh = s.shark;
    if (!sh) return sync();
    // 갚는 날이 지났다: 이자가 원금에 붙고 다음 주로
    let rolled = 0;
    while (d >= sh.due && rolled < 600) {
      if (sh.late == null) sh.late = sh.due;
      sh.owed = Math.min(sh.principal * S.cap, round100(sh.owed * (1 + S.weekly)));
      sh.due += S.term;
      rolled++;
    }
    if (rolled) ctx.report('debt.report.rolled', { amount: money(sh.owed) }, 'warn');
    if (sh.late == null || LU.conditions.has('inLab')) return sync();
    const late = d - sh.late;
    const T = S.steps;
    const step = late >= T.beat ? 5 : late >= T.home ? 4 : late >= T.contacts ? 3 : late >= T.work ? 2 : late >= T.hound ? 1 : 0;
    for (let k = sh.stage + 1; k <= Math.min(step, 4); k++) {
      if (k === 1) ctx.report('debt.report.hound', null, 'warn');
      if (k === 2) {
        const e = { where: 'work', job: false };
        LU.events.emit('debt:harass', e);
        ctx.report(e.job ? 'debt.report.work' : 'debt.report.workNone', null, 'warn');
      }
      if (k === 3) {
        LU.events.emit('debt:harass', { where: 'contacts' });
        ctx.report('debt.report.contacts', null, 'bad');
      }
      if (k === 4) {
        LU.events.emit('debt:harass', { where: 'home' });
        ctx.report('debt.report.home', null, 'bad');
      }
    }
    sh.stage = Math.max(sh.stage, Math.min(step, 4));
    if (step >= 5 && (sh.beat == null || d - sh.beat >= S.beatEvery)) beat(s, V, ctx);
    sync();
  });

  LU.settle.on('economy', (ctx) => {
    const s = st();
    if (!s) return;
    if (s.bk && today() >= s.bk.decide) decide(s, ctx, vars());
    if (s.granted != null && !LU.conditions.has('bankrupt') && today() - s.granted >= RULE.bk.mark && !s.restored) {
      s.restored = true;
      ctx.report('debt.report.restored');
    }
    for (const l of s.log) ctx.report(l.key, l.vars || null, l.level);
    s.log = [];
    sync();
  });

  LU.debt = { RULE, limit, offers, tempted, borrow, interest, payInterest, payAll, report, tally, bkBlocked, feeOf, file, sync, wage28, gambleLoss };
})(globalThis.LU);
