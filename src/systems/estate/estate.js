/* 연금·상속 (P5 일생): 늙지 않는 몸은 연금을 못 받고, 이름을 바꾸며 넘긴 재산은 중간에서 샌다.
 *
 * 연금 (국민연금 흉내)
 *   급여를 받을 때마다(pay:income why 'wage') 지금 이름 앞으로 보험료가 쌓인다. 서류 나이 60살 전까지 가입자이고(상태 pensionInsured),
 *   급여의 4.5%를 원천징수한다(보정치 econ.withhold, 경제가 급여를 넣기 전에 뗀다). 기록은 이름(gen)마다 따로 남는다:
 *   보험료 총액(물가로 나눈 실질값 real)과 가입 날수(days). 이름을 바꾸면 옛 이름의 기록은 그 이름에 묶여 아무도 못 받는다.
 *   받는 조건은 서류 나이 65살, 가입 10년. 직업 정년은 60살이라 그 사이 5년은 소득이 없다.
 *   4주마다 받는 돈 = 가입 기간 평균 4주 급여 × 1% × 가입 연수(최대 40년) × 지금 물가.
 *   창구는 시청(Town Hall, 평일 9~17시).
 *
 * 늙지 않는 몸의 연금
 *   죽지 않는 몸은 65살 서류를 들고 와도 얼굴이 스무 살 언저리다. 창구는 명의 도용으로 본다(pension:doubted, 형사 의심이 조금 오른다).
 *   본명이면 지문으로 본인임을 증명할 수 있다. 그러면 연금은 나오지만 "늙지 않는 수급자"가 공단 기록에 남는다
 *   (pension:proved → 신분: 신고됨, 몸값 시장: 추적). 해마다 실태조사(pension:checked)가 다시 얼굴을 확인하고, 그때마다 추적이 붙는다.
 *   위조 이름이면 지문이 그 이름 어디에도 없어서 증명할 길이 없다. 서류를 깊게 맞춰 보다가 들킬 수도 있다(pension:claimed).
 *
 * 상속: 옛 이름의 재산을 새 이름으로
 *   지갑 현금은 몸에 붙어 넘어가지만, 은행은 하루에 찾을 수 있는 현금이 정해져 있고(은행 bank.js), 보증금과 연금 보험료는 현금으로 못 뺀다.
 *   길은 둘이다.
 *   변호사 유언(지방법원 LU Court 안 변호사 사무실, 평일 10~16시): 브로커에게 서류를 맞춰 둔 동안(identity:ordered) 새 이름을
 *     먼 친척 상속인으로 적은 유언을 공증한다. 이름을 바꾸면 사건이 열린다. 사망 위조면 바로, 그냥 사라졌으면 실종선고까지 5년.
 *     채권자 공고 90일이 지나면 정산: 옛 이름 계좌·보증금·연금 사망일시금(estate:open으로 각 시스템이 채운다) → 옛 이름 빚부터 갚고
 *     (estate:paid) → 상속세 → 변호사 보수 5% → 변호사가 떼는 몫(성격: 정직·부풀림·횡령, 숨김) → 상속인 확인(estate:claimed,
 *     위조 서류를 쓰는 자리) → 남은 돈이 새 이름으로. 변호사가 떼어 가도 따질 수 없다. 법정에 서면 상속인이 누구인지부터 말해야 한다.
 *   브로커 계좌 넘기기(인쇄소 뒷방): 옛 계좌 카드와 비밀번호를 넘기면, 이름을 바꾼 뒤 브로커가 계좌를 비워(estate:drain)
 *     반을 떼고 현금으로 준다. 빚도 세금도 안 거치지만 넷에 하나는 돈을 들고 사라지고, 죽은 사람 계좌에서 돈이 빠지면
 *     옛 이름을 찾는 손이 붙는다(estate:drained → 신분 추적).
 *   위조가 들키면(identity:exposed) 진행 중인 상속은 멈추고, 지금 이름 앞으로 낸 연금은 무효가 된다.
 *
 * 정산은 economy 단계(연금 지급, 상속 사건, 브로커 돈). 다른 시스템과는 상태·이벤트·결제 창구로만 이어진다. */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const randInt = (a, b) => a + Math.floor(LU.rng.random() * (b - a + 1));
  const YEAR = 365.2425;

  const PENSION = {
    rate: 0.09, // 보험료율(본인 4.5% + 회사 4.5%)
    worker: 0.045, // 급여에서 떼는 몫
    insureUntil: 60, // 서류 나이 이 나이 전까지 가입자
    age: 65, // 받기 시작하는 서류 나이
    minDays: 3652, // 가입 10년
    every: 28, // 4주마다 지급
    perYear: 0.01, // 가입 1년마다 평균 급여의 1%
    maxYears: 40,
    checkEvery: 365, // 실태조사
    lumpMul: 4, // 사망일시금 = 평균 4주 급여 × 4
    lumpMinDays: 365,
    hours: [9, 17],
  };

  const ESTATE = {
    willFee: 25000, // 유언 공증 £250 (물가 곱함)
    hours: [10, 16],
    missingDays: 1826, // 실종선고까지 5년
    noticeDays: 90, // 채권자 공고
    lawyerFee: 0.05,
    deduction: 200000, // 상속 공제 £2,000 (물가 곱함)
    // 상속세 누진(공제 뒤 과세표준, 펜스, 물가 1): 이 돈까지 이 세율
    tax: [
      [1000000, 0.1],
      [5000000, 0.2],
      [10000000, 0.3],
      [30000000, 0.4],
      [Infinity, 0.5],
    ],
    // 변호사 성격(숨김): 확률, 떼어 가는 몫 [최소, 최대]
    lawyers: { honest: { p: 0.45, skim: [0, 0] }, padded: { p: 0.4, skim: [0.1, 0.25] }, thief: { p: 0.15, skim: [0.5, 0.9] } },
    broker: { cut: 0.5, scam: 0.25, days: [5, 12], hours: [20, 4] },
    proveHeat: 25, // 지문으로 증명했을 때 몸값 시장 추적
    checkHeat: 8, // 해마다 실태조사
  };

  LU.conditions.define({ id: 'pensionInsured', hidden: true, effects: [{ stat: 'econ.withhold', add: PENSION.worker }] });
  LU.conditions.define({ id: 'pensioner', hidden: true, effects: [{ stat: 'mind.mood', add: 4 }] });
  LU.conditions.define({ id: 'pensionDoubted', effects: [{ stat: 'mind.mood', add: -6 }, { stat: 'mind.stressPerHour', add: 3 }] });

  const st = () => LU.state.sys('estate');
  const today = () => LU.state.core().day;
  const started = () => LU.state.core().lastStamp != null;
  const money = (p) => LU.game.money(p);
  const isUndying = () => LU.conditions.has('undying');
  const forged = () => LU.conditions.has('alias'); // 신분 시스템: 위조 서류를 쓰는 중
  const paperAge = () => Math.round(LU.mod.value('life.age', 0)); // 서류 나이(신분 시스템이 깎은 만큼 빠진 값)

  function vars(V) {
    return V || (typeof State !== 'undefined' && State.variables ? State.variables : null);
  }

  const sys = LU.registerSystem({
    id: 'estate',
    PENSION,
    ESTATE,
    init() {
      return {
        gen: 0, // 지금 이름(신분 시스템의 세대 번호를 이벤트로 따라간다)
        recs: {}, // 이름마다 연금 기록 { days, real, last, void, lumped }
        claim: null, // 받는 중 { gen, since, next, base, proved, checked, paid }
        doubt: null, // 창구에서 의심받은 날
        ordered: false, // 브로커에게 서류를 맞춰 둔 동안
        will: null, // { gen, day, trait, fee }
        handover: null, // { gen, day }
        cases: [], // 상속 사건 { n, gen, kind, trait, opens, noticeEnd, stage }
        payout: null, // 브로커가 줄 돈 { day, amount, taken, scam }
        next: 1,
        exposing: false,
        log: [],
        fresh: [],
      };
    },
  });

  /* ---------- 연금 기록 ---------- */
  function rec(gen) {
    const s = st();
    const k = String(gen == null ? s.gen : gen);
    if (!s.recs[k]) s.recs[k] = { days: 0, real: 0, last: null, void: false, lumped: false };
    return s.recs[k];
  }
  const recOf = (gen) => st().recs[String(gen)] || null;

  /** 가입자인지: 서류 나이 60살 전, 받는 중이 아님 */
  function insured() {
    const s = st();
    return !s.claim && paperAge() < PENSION.insureUntil && !(recOf(s.gen) || {}).void;
  }

  /** 가입 기간 평균 4주 급여(실질, 물가 1) */
  function avg28(r) {
    if (!r || !(r.days > 0)) return 0;
    return r.real / PENSION.rate / (r.days / PENSION.every);
  }

  /** 4주마다 받을 돈(실질, 물가 1) */
  function base28(r) {
    const years = Math.min(PENSION.maxYears, (r.days || 0) / YEAR);
    return Math.round(avg28(r) * PENSION.perYear * years);
  }

  const amountNow = (base) => Math.round(base * LU.pay.level());

  /** 지금 이름으로 받을 수 있는지. 안 되면 이유 키 */
  function blocker() {
    const s = st();
    const r = recOf(s.gen);
    if (s.claim) return 'pension.why.already';
    if (r && r.void) return 'pension.why.void';
    if (paperAge() < PENSION.age) return 'pension.why.young';
    if (!r || r.days < PENSION.minDays) return 'pension.why.short';
    return null;
  }

  function grant(proved) {
    const s = st();
    const r = rec(s.gen);
    const d = today();
    s.claim = { gen: s.gen, since: d, next: d + PENSION.every, base: base28(r), proved: !!proved, checked: d, paid: 0 };
    s.doubt = null;
    sync();
    LU.events.emit('pension:granted', { proved: !!proved, amount: amountNow(s.claim.base) });
    return s.claim;
  }

  /** 창구에서 연금을 청구한다 → { key, vars } */
  function claim() {
    const s = st();
    const why = blocker();
    if (why) return null;
    const r = rec(s.gen);
    // 위조 서류: 창구가 주민 기록을 깊게 맞춰 본다(신분 시스템이 들킬지 굴린다)
    if (forged()) {
      s.exposing = false;
      LU.events.emit('pension:claimed', { forged: true });
      if (s.exposing || r.void) {
        s.exposing = false;
        return { key: 'pension.done.exposed' };
      }
    }
    // 늙지 않는 얼굴: 65살 서류에 스무 살 얼굴
    if (isUndying()) {
      s.doubt = today();
      sync();
      LU.events.emit('pension:doubted', { forged: forged() });
      return { key: forged() ? 'pension.done.doubtForged' : 'pension.done.doubt', vars: { age: paperAge() } };
    }
    const c = grant(false);
    return { key: 'pension.done.granted', vars: { amount: money(amountNow(c.base)), years: Math.floor(r.days / YEAR) } };
  }

  /** 본명인 늙지 않는 몸이 지문으로 본인임을 증명한다 */
  function prove() {
    const s = st();
    if (s.doubt !== today() || forged() || !isUndying() || blocker()) return null;
    const r = rec(s.gen);
    const c = grant(true);
    LU.events.emit('pension:proved', { age: paperAge() });
    LU.events.emit('news:item', { key: 'news.pension.proved', vars: { age: paperAge() }, w: 3 });
    return { key: 'pension.done.proved', vars: { amount: money(amountNow(c.base)), years: Math.floor(r.days / YEAR), age: paperAge() } };
  }

  /* ---------- 상속 ---------- */
  function pickTrait() {
    const L = ESTATE.lawyers;
    let x = LU.rng.random();
    for (const k of Object.keys(L)) {
      if (x < L[k].p) return k;
      x -= L[k].p;
    }
    return 'honest';
  }

  const willFee = () => LU.pay.price(ESTATE.willFee);

  /** 유언 공증: 새 이름을 상속인으로. 브로커에게 서류를 맞춰 둔 동안만 */
  function makeWill(V) {
    const s = st();
    if (!s.ordered || (s.will && s.will.gen === s.gen)) return null;
    const fee = willFee();
    if (!LU.pay.charge(fee, vars(V), 'lawyer')) return null;
    s.will = { gen: s.gen, day: today(), trait: pickTrait(), fee };
    return s.will;
  }

  /** 브로커에게 옛 계좌를 맡긴다 */
  function handOver() {
    const s = st();
    if (!s.ordered || (s.handover && s.handover.gen === s.gen)) return null;
    s.handover = { gen: s.gen, day: today() };
    return s.handover;
  }

  /** 상속세(과세표준 x, 물가 곱한 구간) */
  function taxOf(x) {
    const lv = LU.pay.level();
    let left = x;
    let lo = 0;
    let tax = 0;
    for (const [cap, rate] of ESTATE.tax) {
      const hi = cap * lv;
      const part = Math.max(0, Math.min(left, hi - lo));
      tax += part * rate;
      left -= part;
      lo = hi;
      if (left <= 0) break;
    }
    return Math.round(tax);
  }

  /** 사건 정산: 재산 모으기 → 빚 → 세금 → 보수 → 떼어 감 → 상속인 확인 → 지급 */
  function settleCase(c, V, ctx) {
    const s = st();
    const e = { gen: c.gen, assets: 0, parts: [], claims: [] };
    // 연금 사망일시금(옛 이름 기록이 1년 넘으면)
    const r = recOf(c.gen);
    if (r && !r.void && !r.lumped && r.days >= PENSION.lumpMinDays) {
      const lump = Math.round(avg28(r) * PENSION.lumpMul * LU.pay.level());
      r.lumped = true;
      if (lump > 0) {
        e.assets += lump;
        e.parts.push({ what: 'pension', amount: lump });
      }
    }
    LU.events.emit('estate:open', e); // 은행 계좌·보증금, 빚(은행·의료·법·집)을 각 시스템이 채운다
    const assets = Math.round(e.assets);
    let left = assets;
    let debts = 0;
    for (const cl of e.claims) {
      const pay = Math.min(left, Math.round(cl.amount || 0));
      if (pay <= 0) continue;
      left -= pay;
      debts += pay;
      LU.events.emit('estate:paid', { gen: c.gen, creditor: cl.creditor, amount: pay });
    }
    const tax = taxOf(Math.max(0, left - Math.round(ESTATE.deduction * LU.pay.level())));
    left -= tax;
    const fee = Math.round(left * ESTATE.lawyerFee);
    left -= fee;
    const L = ESTATE.lawyers[c.trait] || ESTATE.lawyers.honest;
    const skim = Math.round(left * (L.skim[0] + (L.skim[1] - L.skim[0]) * LU.rng.random()));
    left -= skim;
    const parts = e.parts.map((p) => LU.t('estate.part.' + p.what) + ' ' + money(p.amount)).join(', ');
    c.stage = 'done';
    if (assets <= 0) {
      ctx.report('estate.report.empty', { n: c.n }, 'warn');
      LU.events.emit('estate:settled', { net: 0, skim: 0, empty: true });
      return;
    }
    // 상속인 확인: 새 이름의 서류를 내민다
    s.exposing = false;
    LU.events.emit('estate:claimed', { gen: c.gen, heir: s.gen });
    if (s.exposing) {
      s.exposing = false;
      ctx.report('estate.report.forfeit', { assets: money(assets), parts }, 'warn');
      LU.events.emit('estate:forfeited', { amount: left });
      return;
    }
    const sum = { assets: money(assets), parts, debts: money(debts), tax: money(tax), fee: money(fee), skim: money(skim), net: money(left) };
    if (left > 0) LU.pay.income(left, vars(V), 'estate');
    ctx.report('estate.report.paid', sum, left > 0 ? 'info' : 'warn');
    if (c.trait === 'thief') ctx.report('estate.report.thief', sum, 'warn');
    else if (c.trait === 'padded' && skim > 0) ctx.report('estate.report.padded', sum, 'warn');
    if (skim > 0) LU.events.emit('estate:skimmed', { amount: skim, trait: c.trait });
    LU.events.emit('estate:settled', { net: left, skim, empty: false });
    if (c.trait === 'thief') LU.events.emit('news:item', { key: 'news.estate.thief', w: 1 });
  }

  /* ---------- 상태 맞추기 ---------- */
  function setCond(id, on) {
    if (on && !LU.conditions.has(id)) LU.conditions.apply(id, { severity: 1, src: 'estate' });
    else if (!on && LU.conditions.has(id)) LU.conditions.remove(id);
  }
  function sync() {
    const s = st();
    setCond('pensionInsured', insured());
    setCond('pensioner', !!s.claim);
    setCond('pensionDoubted', s.doubt != null && !s.claim);
  }

  /* ---------- 다른 시스템의 일 ---------- */
  const safe = (fn) => (e) => {
    try {
      if (started()) fn(e || {});
    } catch (err) {
      console.error('[LU] 연금·상속 처리 실패', err);
    }
  };

  // 급여: 가입자면 보험료가 지금 이름 앞으로 쌓인다(회사 몫 포함, 물가로 나눠 실질로)
  LU.events.on('pay:income', safe((p) => {
    if (p.why !== 'wage' || !insured()) return;
    const r = rec();
    const d = today();
    const gap = r.last == null ? 7 : d - r.last;
    r.days += clamp(gap, 1, 7);
    r.real += (p.amount * PENSION.rate) / LU.pay.level();
    r.last = d;
  }));

  LU.events.on('identity:ordered', safe(() => {
    st().ordered = true;
  }));
  const orderGone = safe(() => {
    st().ordered = false;
  });
  LU.events.on('identity:scammed', orderGone);
  LU.events.on('identity:lapsed', orderGone);

  // 이름을 바꿨다: 연금은 옛 이름에 남고, 맡겨 둔 계좌는 브로커가 비우고, 유언이 있으면 상속 사건이 열린다
  LU.events.on('identity:changed', safe((e) => {
    const s = st();
    const old = s.gen;
    const d = today();
    s.ordered = false;
    if (s.claim) {
      s.log.push({ key: 'estate.report.pensionStops', level: 'warn' });
      s.claim = null;
    }
    s.doubt = null;
    s.gen = e.gen != null ? e.gen : old + 1;
    // 브로커: 옛 계좌를 비운다
    if (s.handover && s.handover.gen === old) {
      const q = { gen: old, taken: 0 };
      LU.events.emit('estate:drain', q);
      const B = ESTATE.broker;
      const taken = Math.round(q.taken);
      if (taken > 0) {
        s.payout = { day: d + randInt(B.days[0], B.days[1]), amount: Math.round(taken * (1 - B.cut)), taken, scam: LU.rng.random() < B.scam };
        LU.events.emit('estate:drained', { kind: e.kind, amount: taken });
      } else s.log.push({ key: 'estate.report.drainEmpty', level: 'warn' });
    }
    s.handover = null;
    // 변호사: 유언이 옛 이름 것이면 사건이 열린다
    if (s.will && s.will.gen === old) {
      const death = e.kind === 'death';
      s.cases.push({ n: s.next++, gen: old, kind: death ? 'death' : 'wash', trait: s.will.trait, opens: d + (death ? 0 : ESTATE.missingDays), noticeEnd: null, stage: 'wait' });
    }
    s.will = null;
    sync();
  }));

  // 위조가 들켰다: 지금 이름 연금은 무효, 진행 중인 상속은 멈춘다
  LU.events.on('identity:exposed', safe(() => {
    const s = st();
    s.exposing = true;
    if (s.gen > 0) rec(s.gen).void = true;
    if (s.claim) s.claim = null;
    const open = s.cases.filter((c) => c.stage !== 'done');
    if (open.length) s.log.push({ key: 'estate.report.casesVoid', vars: { n: open.length }, level: 'warn' });
    s.cases = s.cases.filter((c) => c.stage === 'done');
    s.will = null;
    s.handover = null;
    sync();
  }));

  // 급여가 나가는 work 단계 전에 가입 여부를 맞춘다(그날 60살이 됐으면 그날 급여부터 안 뗀다)
  LU.settle.on('body', () => sync());

  /* ---------- 정산 (economy 단계) ---------- */
  LU.settle.on('economy', (ctx) => {
    const s = st();
    const V = vars();
    const d = today();
    for (const x of s.log) ctx.report(x.key, x.vars || null, x.level || 'info');
    s.log = [];
    // 연금 지급: 지난 지급일 수만큼 한 번에
    const c = s.claim;
    if (c && d >= c.next) {
      const n = Math.floor((d - c.next) / PENSION.every) + 1;
      c.next += n * PENSION.every;
      const amount = amountNow(c.base) * n;
      if (amount > 0) {
        c.paid += amount;
        const how = LU.pay.income(amount, V, 'pension');
        ctx.report(how === 'account' ? 'pension.report.paidAccount' : 'pension.report.paidCash', { amount: money(amount) });
      }
    }
    // 실태조사: 늙지 않는 수급자는 해마다 얼굴을 다시 보여야 한다
    if (s.claim && d - s.claim.checked >= PENSION.checkEvery) {
      const n = Math.floor((d - s.claim.checked) / PENSION.checkEvery);
      s.claim.checked += n * PENSION.checkEvery;
      if (isUndying() && s.claim.proved) {
        ctx.report('pension.report.checked', { age: paperAge() }, 'warn');
        LU.events.emit('pension:checked', { undying: true, n });
        LU.events.emit('news:item', { key: 'news.pension.checked', vars: { age: paperAge() }, w: 1 });
      }
    }
    // 브로커가 줄 돈
    const P = s.payout;
    if (P && d >= P.day) {
      s.payout = null;
      if (P.scam) {
        ctx.report('estate.report.brokerGone', { taken: money(P.taken) }, 'warn');
        LU.events.emit('estate:scammed', { amount: P.taken });
      } else {
        if (V) LU.game.add('money', P.amount, V);
        ctx.report('estate.report.brokerPaid', { taken: money(P.taken), amount: money(P.amount) }, 'warn');
      }
    }
    // 상속 사건
    for (const k of s.cases) {
      if (k.stage === 'wait' && d >= k.opens) {
        k.stage = 'notice';
        k.noticeEnd = k.opens + ESTATE.noticeDays;
        ctx.report('estate.report.opened.' + k.kind, { n: k.n, days: ESTATE.noticeDays });
      }
      if (k.stage === 'notice' && d >= k.noticeEnd) settleCase(k, V, ctx);
    }
    s.cases = s.cases.filter((k) => k.stage !== 'done');
    sync();
  });

  LU.events.on('passage:end', () => {
    try {
      if (!started()) return;
      sync();
    } catch (e) {
      console.error('[LU] 연금·상속 갱신 실패', e);
    }
  });

  /* ---------- 화면 ---------- */
  const yearsText = (days) => {
    const y = Math.floor(days / YEAR);
    const m = Math.floor((days - y * YEAR) / 30.44);
    return LU.t('pension.years', { y, m });
  };

  LU.panel.add({
    id: 'estate',
    icon: 'coin',
    order: 21.5, // 집 다음
    html(V, esc) {
      if (!started()) return '';
      const s = st();
      const r = recOf(s.gen);
      const past = Object.keys(s.recs).filter((k) => Number(k) !== s.gen && s.recs[k].days > 0);
      if (!s.claim && !(r && r.days > 0) && !past.length && !s.will && !s.handover && !s.cases.length && !s.payout) return '';
      const d = today();
      let h = '<h4>' + esc(LU.t('estate.title')) + '</h4>';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      let ul = '';
      if (s.claim) ul += li('gold', LU.t('pension.receiving', { amount: money(amountNow(s.claim.base)) }), LU.t(s.claim.proved ? 'pension.receivingProved' : 'pension.receivingDesc'));
      else if (r && r.void) ul += li('red', LU.t('pension.voidLine'), LU.t('pension.voidDesc'));
      else if (r && r.days > 0) {
        const left = Math.max(0, PENSION.age - paperAge());
        ul += li('', LU.t('pension.paid', { span: yearsText(r.days) }), LU.t(r.days >= PENSION.minDays ? 'pension.from' : 'pension.fromShort', { age: PENSION.age, left, need: Math.ceil((PENSION.minDays - r.days) / YEAR) }));
      }
      if (s.doubt != null && !s.claim) ul += li('red', LU.t('pension.doubtLine'), LU.t('pension.doubtDesc'));
      for (const k of past) {
        const x = s.recs[k];
        ul += li('', LU.t('pension.pastLine', { n: Number(k) + 1, span: yearsText(x.days) }), LU.t(x.lumped ? 'pension.pastLumped' : x.void ? 'pension.pastVoid' : 'pension.pastDesc'));
      }
      if (s.will) ul += li('', LU.t('estate.willLine'), LU.t('estate.willDesc'));
      if (s.handover) ul += li('', LU.t('estate.handoverLine'), LU.t('estate.handoverDesc', { cut: Math.round(ESTATE.broker.cut * 100) }));
      if (s.payout) ul += li('', LU.t('estate.payoutLine', { amount: money(s.payout.taken) }), LU.t('estate.payoutDesc', { days: Math.max(0, s.payout.day - d) }));
      for (const k of s.cases) {
        if (k.stage === 'wait') ul += li('', LU.t('estate.caseWait.' + k.kind, { n: k.n }), LU.t('estate.caseWaitDesc', { days: Math.max(0, k.opens - d) }));
        else ul += li('gold', LU.t('estate.caseNotice', { n: k.n }), LU.t('estate.caseNoticeDesc', { days: Math.max(0, k.noticeEnd - d) }));
      }
      if (ul) h += '<ul class="lu-conds">' + ul + '</ul>';
      return h;
    },
  });

  LU.estate = {
    PENSION, ESTATE, insured, avg28, base28, amountNow, blocker, claim, prove, grant, makeWill, handOver, taxOf, willFee, rec, recOf, paperAge, sync,
    _sys: sys,
  };
})(globalThis.LU);
