/* 의료 보험 구독(사이버펑크 네 번째 묶음 33).
 *
 * 아르겐트 메디컬 건강 보험. 병원 로비(Hospital Foyer, 평일 9~18시) "건강 보험 창구" 펼침.
 *   요금제 PLANS: 기본(보장 50%·자기부담 £200·한 해 한도 £5,000·서류 거절 25%) / 표준(70%·£100·£20,000·15%) / 골드(90%·0·£100,000·8%).
 *   보험료 = 28일 값 × 물가 × 가산(돈을 받아 간 청구마다 +10%, 2.5배까지) × 나이(30살 넘은 해마다 +2%)
 *     × 직장 단체 할인(직위 상태 pos_* 0.75) × 건강 기록을 판 사람(dataHealth 1.3). 정산 economy LU.pay, 못 내면 14일 안에 내야 하고 넘기면 해지.
 *   가입 때 건강 검진: 기존 질환(간 liverDisease·alcDep / 폐 copd·lungDamaged / 정신 depression·ptsd·crisisSigns)이 있으면 그 갈래 청구는 안 받는다(excl).
 *     숨기고 가입하면(보험료 그대로) 그 갈래 청구마다 60% 조사 → 고지 의무 위반으로 계약이 무효, 그동안 받은 돈 전부를
 *     병원이 돌려받으러 청구서를 냄(insure:clawback → 의료 청구서 insureBack), 365일 가입 거절.
 *   검진에 쓴 피는 기록으로 남는다: insure:screened → 죽지 않는 몸이면 병원 기록 +1.
 * 청구: 의료 청구서(med:billed { n, amount, why })마다 가입 30일 뒤(면책 기간)부터 14~28일 심사.
 *   임상시험·구조 약관 위반·보험 반환 청구는 약관에서 빠짐. 서류 거절은 30일 안에 창구에서 한 번 이의 제기(14일, 40%).
 *   지급 = min(한 해 남은 한도, (청구액 − 자기부담) × 보장) → insure:paid { n, amount }: 의료가 그 청구서를 깎고,
 *   이미 낸 청구서면 돈으로 돌려받음(LU.pay.income why insurance).
 * 보험 사기: LU Backroom(21~4시) 가짜 진료 영수증 £300 현금(90일에 한 번, 면책 기간 뒤). £3,000 × 물가 청구,
 *   35%로 들켜 계약 무효·insure:charge { why: insure_fraud }(법 기소)·365일 거절, 아니면 보통 청구처럼 돈이 나옴.
 * 이름을 바꾸면 계약이 옛 이름에 남아 끝나고, 연구소에 끌려가도 끝난다.
 * 자기 씨앗 s.rng(시험은 LU.insure.rand). */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const has = (id) => LU.conditions.has(id);

  const PLANS = {
    basic: { price: 8000, share: 0.5, deduct: 20000, cap: 500000, deny: 0.25 },
    standard: { price: 22000, share: 0.7, deduct: 10000, cap: 2000000, deny: 0.15 },
    gold: { price: 60000, share: 0.9, deduct: 0, cap: 10000000, deny: 0.08 },
  };
  const PRE = {
    liver: { conds: ['liverDisease', 'alcDep'], whys: ['liver', 'alcohol', 'detox', 'seizure'] },
    lung: { conds: ['copd', 'lungDamaged'], whys: ['lung'] },
    psych: { conds: ['depression', 'ptsd', 'crisisSigns'], whys: ['psych', 'psychHold'] },
  };
  const RULE = {
    every: 28,
    wait: 30,
    review: [14, 28],
    grace: 14,
    surcharge: { by: 0.1, max: 2.5 },
    age: { from: 30, per: 0.02 },
    group: 0.75,
    dataHealth: 1.3,
    excluded: ['trial', 'clawback', 'insureBack', 'backup'],
    investigate: 0.6,
    appeal: { within: 30, days: 14, odds: 0.4 },
    ban: 365,
    fake: { cost: 30000, claim: 300000, caught: 0.35, every: 90 },
  };

  LU.conditions.define({ id: 'insured', hidden: true, effects: [{ stat: 'mind.stressPerHour', add: -0.5 }] });

  const st = () => LU.state.sys('insure');
  const today = () => LU.state.core().day;
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);
  const r100 = (x) => Math.round(x / 100) * 100;

  function rand() {
    if (LU.insure && LU.insure.rand) return LU.insure.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x1a5b0c33) >>> 0;
    return LU.rng._next(s);
  }

  function fresh() {
    return { rng: null, plan: null, since: null, paid: null, late: null, sur: 1, excl: [], hid: [], claims: [], yr: null, used: 0, got: 0, ban: null, fake: null, nextFake: null };
  }

  /** 지금 몸에 있는 기존 질환 갈래 */
  function preNow() {
    return Object.keys(PRE).filter((g) => PRE[g].conds.some((id) => has(id)));
  }
  function groupOf(why) {
    for (const g of Object.keys(PRE)) if (PRE[g].whys.indexOf(why) >= 0) return g;
    return null;
  }
  function onJob() {
    return LU.conditions.all().some((c) => c.id.indexOf('pos_') === 0);
  }

  const deductOf = (plan) => r100(LU.pay.level() * PLANS[plan].deduct);
  const capOf = (plan) => r100(LU.pay.level() * PLANS[plan].cap);

  /** 28일 보험료 */
  function price(plan) {
    const s = st();
    const P = PLANS[plan];
    if (!P) return 0;
    const age = LU.mod.value('life.age', 18);
    let mul = (s ? s.sur : 1) * (1 + Math.max(0, age - RULE.age.from) * RULE.age.per);
    if (onJob()) mul *= RULE.group;
    if (has('dataHealth')) mul *= RULE.dataHealth;
    return r100(LU.pay.level() * P.price * mul);
  }

  function sync() {
    const s = st();
    if (!s) return;
    if (s.plan && s.late == null) LU.conditions.apply('insured', { severity: 1, src: 'insure' });
    else if (has('insured')) LU.conditions.remove('insured');
  }

  function joinBlocked(plan, V) {
    const s = st();
    if (!s || !PLANS[plan]) return 'insure.why.none';
    if (has('inLab')) return 'insure.why.lab';
    if (s.ban != null && today() < s.ban) return 'insure.why.banned';
    if (s.plan === plan) return 'insure.why.same';
    if (s.late != null) return 'insure.why.late';
    if (!LU.pay.canPay(price(plan), vars(V))) return 'econ.notEnough';
    return null;
  }

  /** 가입·요금제 바꾸기. hide면 기존 질환을 숨김 → { pre, hidden } | null */
  function join(plan, V, hide) {
    const s = st();
    V = vars(V);
    if (joinBlocked(plan, V)) return null;
    const p = price(plan);
    if (!LU.pay.charge(p, V, 'insurance')) return null;
    const first = !s.plan;
    if (first) {
      const pre = preNow();
      s.since = today();
      s.excl = hide ? [] : pre;
      s.hid = hide ? pre : [];
      s.got = 0;
      LU.events.emit('insure:screened', {});
    }
    s.plan = plan;
    s.paid = today() + RULE.every;
    sync();
    LU.events.emit('insure:joined', { plan, first });
    return { plan, price: p, pre: s.excl.slice(), hidden: s.hid.slice(), first };
  }

  function end(why) {
    const s = st();
    if (!s || !s.plan) return;
    s.plan = null;
    s.paid = null;
    s.late = null;
    s.since = null;
    s.excl = [];
    s.hid = [];
    s.claims = [];
    s.fake = null;
    sync();
    LU.events.emit('insure:ended', { why });
  }
  function quit() {
    if (!st() || !st().plan) return null;
    end('quit');
    return true;
  }

  /** 밀린 보험료 내기 */
  function payLate(V) {
    const s = st();
    V = vars(V);
    if (!s || !s.plan || s.late == null) return null;
    const p = price(s.plan);
    if (!LU.pay.charge(p, V, 'insurance')) return null;
    s.late = null;
    s.paid = today() + RULE.every;
    sync();
    return { price: p };
  }

  /** 계약 무효(고지 의무 위반·사기). back이면 받은 돈 전부를 돌려내야 한다 */
  function voidIt(why, back) {
    const s = st();
    const got = s.got;
    end(why);
    s.ban = today() + RULE.ban;
    if (back && got > 0) LU.events.emit('insure:clawback', { amount: got });
    LU.events.emit('insure:voided', { why, amount: got });
    return got;
  }

  /** 한 해 한도에서 남은 돈 */
  function capLeft() {
    const s = st();
    const y = Math.floor(today() / 365);
    if (s.yr !== y) {
      s.yr = y;
      s.used = 0;
    }
    return Math.max(0, capOf(s.plan) - s.used);
  }

  function reviewDays() {
    return RULE.review[0] + Math.floor(rand() * (RULE.review[1] - RULE.review[0] + 1));
  }

  // 의료 청구서가 나오면 심사에 올린다
  LU.events.on('med:billed', (e) => {
    try {
      const s = st();
      if (!s || !s.plan || !e || !(e.amount > 0)) return;
      if (RULE.excluded.indexOf(e.why) >= 0) return;
      s.claims.push({ n: e.n, amount: Math.round(e.amount), why: e.why, day: today(), at: today() + reviewDays(), state: 'wait' });
    } catch (err) {
      console.error('[LU] 보험 청구(보험) 실패', err);
    }
  });

  /** 지급 → 실제로 준 돈 */
  function payOut(c, V, ctx) {
    const s = st();
    const P = PLANS[s.plan];
    const pay = Math.round(Math.min(capLeft(), Math.max(0, c.amount - deductOf(s.plan)) * P.share));
    if (pay <= 0) {
      c.state = 'denied';
      c.reason = c.amount <= deductOf(s.plan) ? 'deduct' : 'cap';
      ctx.report('insure.report.denied.' + c.reason, { amount: LU.game.money(c.amount) }, 'warn');
      return 0;
    }
    s.used += pay;
    s.got += pay;
    s.sur = Math.min(RULE.surcharge.max, Math.round((s.sur + RULE.surcharge.by) * 100) / 100);
    c.state = 'paid';
    const e = { n: c.n, amount: pay, left: pay };
    if (c.n != null) LU.events.emit('insure:paid', e);
    if (e.left > 0) LU.pay.income(e.left, V, 'insurance');
    ctx.report(e.left === pay ? 'insure.report.paidCash' : 'insure.report.paid', { amount: LU.game.money(pay), claim: LU.game.money(c.amount) }, 'good');
    LU.events.emit('insure:settled', { paid: pay });
    return pay;
  }

  /** 심사 하나 */
  function decide(c, V, ctx) {
    const s = st();
    if (c.fake) {
      if (rand() < RULE.fake.caught) {
        voidIt('fraud', true);
        LU.events.emit('insure:charge', { why: 'insure_fraud' });
        ctx.report('insure.report.fakeCaught', null, 'bad');
        return 'void';
      }
      return payOut(c, V, ctx);
    }
    const g = groupOf(c.why);
    if (g && s.excl.indexOf(g) >= 0) {
      c.state = 'denied';
      c.reason = 'pre';
      ctx.report('insure.report.denied.pre', { amount: LU.game.money(c.amount), group: LU.t('insure.group.' + g) }, 'warn');
      return 0;
    }
    if (g && s.hid.indexOf(g) >= 0 && rand() < RULE.investigate) {
      const got = voidIt('hidden', true);
      ctx.report(got > 0 ? 'insure.report.voidBack' : 'insure.report.void', { group: LU.t('insure.group.' + g), amount: LU.game.money(got) }, 'bad');
      return 'void';
    }
    if (c.state === 'appeal') {
      if (rand() < RULE.appeal.odds) return payOut(c, V, ctx);
      c.state = 'final';
      ctx.report('insure.report.appealLost', { amount: LU.game.money(c.amount) }, 'bad');
      return 0;
    }
    if (rand() < PLANS[s.plan].deny) {
      c.state = 'denied';
      c.reason = 'paper';
      c.day = today();
      ctx.report('insure.report.denied.paper', { amount: LU.game.money(c.amount) }, 'warn');
      return 0;
    }
    return payOut(c, V, ctx);
  }

  function appealable() {
    const s = st();
    if (!s || !s.plan) return [];
    return s.claims.filter((c) => c.state === 'denied' && c.reason === 'paper' && !c.appealed && today() - c.day <= RULE.appeal.within);
  }
  function appeal(i) {
    const c = appealable()[i || 0];
    if (!c) return null;
    c.appealed = true;
    c.state = 'appeal';
    c.at = today() + RULE.appeal.days;
    return { amount: c.amount };
  }

  function fakeBlocked(V) {
    const s = st();
    if (!s || !s.plan) return 'insure.why.none';
    if (s.late != null) return 'insure.why.late';
    if (today() - s.since < RULE.wait) return 'insure.why.wait';
    if (s.nextFake != null && today() < s.nextFake) return 'insure.why.fakeSoon';
    const p = LU.pay.level() * RULE.fake.cost;
    if (LU.game.get('money', vars(V)) < p) return 'econ.notEnough';
    return null;
  }
  /** 가짜 진료 영수증을 사서 청구 → { cost, claim } | null */
  function fake(V) {
    const s = st();
    V = vars(V);
    if (fakeBlocked(V)) return null;
    const cost = r100(LU.pay.level() * RULE.fake.cost);
    const claim = r100(LU.pay.level() * RULE.fake.claim);
    LU.game.add('money', -cost, V);
    s.nextFake = today() + RULE.fake.every;
    s.claims.push({ n: null, amount: claim, why: 'fake', day: today(), at: today() + reviewDays(), state: 'wait', fake: true });
    return { cost, claim };
  }

  LU.registerSystem({ id: 'insure', init: fresh });

  // 보험료(28일)와 심사
  LU.settle.on('economy', (ctx) => {
    const s = st();
    if (!s || !s.plan) return;
    const V = vars();
    let n = 0;
    while (s.plan && s.late == null && s.paid != null && s.paid <= today() && n < 40) {
      n += 1;
      if (!LU.pay.charge(price(s.plan), V, 'insurance')) {
        s.late = s.paid;
        ctx.report('insure.report.late', { price: LU.game.money(price(s.plan)), days: RULE.grace }, 'warn');
        break;
      }
      s.paid += RULE.every;
    }
    if (s.plan && s.late != null && today() - s.late > RULE.grace) {
      end('unpaid');
      ctx.report('insure.report.lapsed', null, 'bad');
      sync();
      return;
    }
    for (const c of s.claims.slice()) {
      if (!s.plan) break;
      if ((c.state !== 'wait' && c.state !== 'appeal') || c.at > today()) continue;
      if (s.late != null) {
        c.state = 'final';
        ctx.report('insure.report.denied.late', { amount: LU.game.money(c.amount) }, 'warn');
        continue;
      }
      if (!c.fake && c.day - s.since < RULE.wait) {
        c.state = 'final';
        ctx.report('insure.report.denied.wait', { amount: LU.game.money(c.amount), days: RULE.wait }, 'warn');
        continue;
      }
      decide(c, V, ctx);
    }
    if (s.plan) s.claims = s.claims.filter((c) => c.state === 'wait' || c.state === 'appeal' || (c.state === 'denied' && today() - c.day <= RULE.appeal.within));
    sync();
  });

  LU.events.on('passage:end', () => {
    try {
      if (st()) sync();
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  const stop = (why) => () => {
    try {
      if (st()) end(why);
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  };
  LU.events.on('identity:changed', stop('identity'));
  LU.events.on('lab:taken', stop('lab'));

  LU.insure = { PLANS, PRE, RULE, price, deductOf, capOf, preNow, join, joinBlocked, quit, payLate, appealable, appeal, fake, fakeBlocked, capLeft, sync, rand: null };
})(globalThis.LU);
