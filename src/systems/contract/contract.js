/* 기업 전속 계약 (사이버펑크 두 번째 묶음 21).
 *
 * 졸업·자퇴 뒤, 직급 1 이상(직위 상태 pos_<직업>)으로 90일 넘게 다닌 사람에게 그 업종을 쥔 기업이 전속 계약을 제안한다
 *   (업종 → 기업 SECTOR_CORP: 의료 아르겐트·사무 핼시온·노무 오르카·상점·음식 노바·언론 볼타, 공공·문화는 없음).
 *   정산 work에서 날마다 0.4%, 거절하거나 기한(7일)이 지나면 180일 쉼.
 * 사무실 건물 로비(평일 9~18시) "전속 계약 창구"에서 받으면: 계약금 = 최근 28일 급여 × 2(최소 £1,500 × 물가),
 *   5년 동안 28일마다 전속 수당 = 최근 28일 급여 × 25%(pay:income why retainer, 연금에 안 셈), 목덜미에 사원 칩(corpChip).
 *   상태 corpBound(기분 −2·인상 ×1.05·단속 ×1.1: 칩 기록을 경찰과 나눔·강도 ×0.8: 기업 경비).
 * 위약: 기한 안에 스스로 그만두거나(이직 제안으로 옮기기도) 잘리면(정리해고·병으로 잘림은 빼고) 위약금 = 계약금 × 3 × 남은 기간 비율(최소 계약금)
 *   → corp:sued { creditor: corp_<기업> }(법 민사)와 경업 금지 nonCompete 365일(채용 −0.5).
 * 품위 조항: 유죄(law:convicted) 50%·파업 참가(job:struck) 60%·조직 식구(crewMember) 날마다 2%·칩을 뺀 뒤 1~3일이면 반드시
 *   → 기업이 해고(corp:dismissed → 직업이 다음 정산에 job.firedCorp) + 위약금 + 경업 금지 + 기업의 눈 +15(corp:crossed).
 * 사들이기: 로비 창구에서 지금 위약금을 내면(LU.pay) 계약이 끝나고 칩도 꺼 준다. 경업 금지 없음.
 * 칩 빼기: 뒷골목 시술소(LU Backroom 21~4시, £800 현금, 3시간). 계약 중이면 위약이 된다.
 * 빼내기: 계약 중 날마다 0.2%로 다른 기업이 해결사를 통해 빼내기를 제안(5일). 엘크 거리 해결사(LU Fixer 19~5시)에서 받으면
 *   현금 = 계약금 × 2, 옛 기업의 눈 +40(corp:crossed), 위약금은 새 기업이 막지만 30%는 옛 기업이 그래도 소송,
 *   칩이 그대로면 60%로 옛 기업이 칩을 태움: body:hurt { concussion, src: killswitch, lethal 0.04 }·chipShock 7일.
 *   그다음 새 기업과 5년 계약, 새 칩. 일터는 그대로.
 * 계약이 끝나면(기한·정년 퇴직) 칩을 꺼 준다. 이름을 바꾸거나 연구소에 끌려가면 계약은 사라지고, 칩이 남아 있으면 기업이 새 이름을 안다(눈 +20).
 * 자기 씨앗 s.rng(시험은 LU.contract.rand), 정산 work(제안·품위)·economy(수당). 기분 기억 contract:*. */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const YEAR = 365;
  const has = (id) => LU.conditions.has(id);
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  const SECTOR_CORP = { health: 'argent', office: 'halcyon', labor: 'orca', shop: 'nova', food: 'nova', media: 'volta' };
  const CORPS = ['argent', 'halcyon', 'orca', 'veil', 'nova', 'volta'];
  const RULE = {
    tenure: 90,
    offer: { daily: 0.004, days: 7, cool: 180, minBonus: 150000 },
    term: 5 * YEAR,
    bonusWeeks: 2, // 최근 28일 급여의 배수
    retainer: { every: 28, share: 0.25 },
    penalty: 3,
    nonCompete: 365,
    breach: { convicted: 0.5, struck: 0.6, crewDaily: 0.02, chipDays: [1, 3], heat: 15 },
    remove: { price: 80000, minutes: 180, hours: [21, 4], infect: 0.1 },
    poach: { daily: 0.002, days: 5, cash: 2, heat: 40, sueAnyway: 0.3, kill: 0.6, lethal: 0.04, shock: 7, hours: [19, 5] },
    vanish: 20,
    lobby: { hours: [9, 18] },
  };
  // 경업 금지·해고 사유가 아닌 것(잘렸어도 위약이 아님)
  const EXEMPT = ['job.laidOff', 'job.firedSick', 'job.probationSick', 'job.firedCorp'];

  LU.conditions.define({ id: 'corpBound', effects: [A('mind.mood', -2), M('social.impression', 1.05), M('law.heat', 1.1), M('city.mug', 0.8)] });
  LU.conditions.define({ id: 'corpChip', effects: [A('mind.mood', -1)] });
  LU.conditions.define({ id: 'nonCompete', effects: [A('career.hire', -0.5), A('mind.mood', -2)] });
  LU.conditions.define({ id: 'chipShock', effects: [M('mind.focus', 0.8), A('mind.mood', -6), M('body.workPerf', 0.9)] });

  const st = () => LU.state.sys('contract');
  const today = () => LU.state.core().day;
  const now = () => LU.clock.now();
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);
  const inHours = (h, w) => (w[0] < w[1] ? h >= w[0] && h < w[1] : h >= w[0] || h < w[1]);

  function rand() {
    if (LU.contract && LU.contract.rand) return LU.contract.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x0c0471ac) >>> 0;
    return LU.rng._next(s);
  }
  const daily = (p, days) => 1 - Math.pow(1 - p, Math.max(1, days));

  function fresh() {
    return { rng: null, job: null, wages: [], offer: null, cool: null, bound: null, chip: false, chipOut: null, poach: null, pend: null, deals: 0, log: [] };
  }

  /* ---------- 지금 직업 ---------- */
  function position() {
    for (const c of LU.conditions.all()) if (c.id.indexOf('pos_') === 0) return { field: c.id.slice(4), sev: c.severity };
    return null;
  }
  function corpFor(field) {
    const J = LU.careerData && LU.careerData.JOBS[field];
    return J ? SECTOR_CORP[J.sector] || null : null;
  }
  function wage28() {
    const s = st();
    const d = today();
    return (s.wages || []).filter((w) => w.day > d - 28).reduce((a, w) => a + w.amount, 0);
  }
  function bonusOf() {
    return Math.max(LU.pay.price(RULE.offer.minBonus), Math.round(wage28() * RULE.bonusWeeks));
  }
  /** 지금 위약금 */
  function penalty() {
    const s = st();
    const B = s && s.bound;
    if (!B) return 0;
    const left = Math.max(0, B.until - today()) / RULE.term;
    return Math.max(B.bonus, Math.round(B.bonus * RULE.penalty * left));
  }

  function sync() {
    const s = st();
    if (!s) return;
    if (s.bound) LU.conditions.apply('corpBound', { severity: 1, src: 'contract' });
    else if (has('corpBound')) LU.conditions.remove('corpBound');
    if (s.chip) LU.conditions.apply('corpChip', { severity: 1, src: 'contract' });
    else if (has('corpChip')) LU.conditions.remove('corpChip');
  }

  /* ---------- 받기·끝내기 ---------- */
  function blocked(kind, V, hour) {
    const s = st();
    if (!s || has('inLab')) return 'contract.why.lab';
    if (kind === 'sign') {
      if (!s.offer || s.offer.until < today()) return 'contract.why.noOffer';
      if (!position() || position().field !== s.offer.field) return 'contract.why.noJob';
      return null;
    }
    if (kind === 'buyout') {
      if (!s.bound) return 'contract.why.notBound';
      return LU.pay.canPay(penalty(), V) ? null : 'econ.notEnough';
    }
    if (kind === 'remove') {
      if (!s.chip) return 'contract.why.noChip';
      if (hour != null && !inHours(hour, RULE.remove.hours)) return 'contract.why.closed';
      const cash = Math.max(0, Number((vars(V) || {}).money) || 0);
      return cash < RULE.remove.price ? 'undying.cashOnly' : null;
    }
    if (kind === 'poach') {
      if (!s.bound || !s.poach || s.poach.until < today()) return 'contract.why.noPoach';
      return null;
    }
    return 'contract.why.lab';
  }

  function bind(c, bonus, field) {
    const s = st();
    const d = today();
    s.bound = { c, field, since: d, until: d + RULE.term, bonus, paid: d };
    s.chip = true;
    s.chipOut = null;
    s.deals += 1;
    sync();
  }
  /** 제안 받기 → 계약금 | 0 */
  function sign(V) {
    const s = st();
    V = vars(V);
    if (blocked('sign', V)) return 0;
    const O = s.offer;
    s.offer = null;
    bind(O.c, O.bonus, O.field);
    LU.pay.income(O.bonus, V, 'bonus');
    LU.events.emit('contract:signed', { corp: O.c, bonus: O.bonus });
    return O.bonus;
  }
  function decline() {
    const s = st();
    if (!s.offer) return false;
    s.offer = null;
    s.cool = today() + RULE.offer.cool;
    return true;
  }
  /** 끝(기한·퇴직·사들이기): 칩을 꺼 준다 */
  function release() {
    const s = st();
    s.bound = null;
    s.poach = null;
    s.chip = false;
    s.chipOut = null;
    sync();
  }
  function buyout(V) {
    const s = st();
    V = vars(V);
    if (blocked('buyout', V)) return 0;
    const p = penalty();
    if (!LU.pay.charge(p, V, 'contract')) return 0;
    const c = s.bound.c;
    release();
    LU.events.emit('contract:bought', { corp: c, amount: p });
    return p;
  }
  /** 위약: 위약금 소송·경업 금지 */
  function breach(why, ctx, opts) {
    const s = st();
    const B = s.bound;
    if (!B) return;
    const p = penalty();
    s.bound = null;
    s.poach = null;
    s.chipOut = null;
    if (!opts || !opts.noSue) LU.events.emit('corp:sued', { creditor: 'corp_' + B.c, amount: p, why: 'contract' });
    LU.conditions.apply('nonCompete', { severity: 1, until: now() + RULE.nonCompete * DAY, src: 'contract' });
    if (opts && opts.heat) LU.events.emit('corp:crossed', { corp: B.c, heat: opts.heat });
    if (opts && opts.dismiss) LU.events.emit('corp:dismissed', { corp: B.c, field: B.field, why });
    LU.events.emit('contract:breached', { corp: B.c, why, amount: p });
    if (ctx) ctx.report('contract.report.breach.' + why, { corp: LU.t('corp.' + B.c), amount: LU.game.money(p) }, 'bad');
    else s.log.push({ key: 'contract.report.breach.' + why, vars: { corp: LU.t('corp.' + B.c), amount: LU.game.money(p) } });
    sync();
  }
  /** 칩 빼기(시술소, 현금) */
  function removeChip(V) {
    const s = st();
    V = vars(V);
    if (blocked('remove', V)) return 0;
    LU.game.add('money', -RULE.remove.price, V);
    s.chip = false;
    if (s.bound) {
      const D = RULE.breach.chipDays;
      s.chipOut = today() + D[0] + Math.floor(rand() * (D[1] - D[0] + 1));
    }
    LU.events.emit('cyber:surgery', { infect: rand() < RULE.remove.infect, cause: 'backroom' });
    sync();
    return RULE.remove.price;
  }
  /** 빼내기 받기 → { cash, shocked } | null */
  function defect(V) {
    const s = st();
    V = vars(V);
    if (blocked('poach', V)) return null;
    const P = s.poach;
    const old = s.bound;
    const R = RULE.poach;
    const sued = rand() < R.sueAnyway;
    let shocked = false;
    if (s.chip && rand() < R.kill) {
      shocked = true;
      LU.events.emit('body:hurt', { kinds: { concussion: 1 }, src: 'killswitch', lethal: R.lethal });
      LU.conditions.apply('chipShock', { severity: 1, until: now() + R.shock * DAY, src: 'contract' });
    }
    const p = penalty();
    if (sued) LU.events.emit('corp:sued', { creditor: 'corp_' + old.c, amount: p, why: 'contract' });
    LU.events.emit('corp:crossed', { corp: old.c, heat: R.heat });
    LU.game.add('money', P.cash, V);
    s.poach = null;
    bind(P.c, Math.round(P.cash / R.cash), old.field);
    LU.events.emit('contract:defected', { from: old.c, to: P.c, cash: P.cash, shocked, sued });
    return { cash: P.cash, shocked, sued, amount: p, from: old.c, to: P.c };
  }

  /* ---------- 듣기 ---------- */
  LU.events.on('pay:income', (e) => {
    try {
      const s = st();
      if (!s || !e || e.why !== 'wage' || !(e.amount > 0)) return;
      const d = today();
      s.wages = (s.wages || []).filter((w) => w.day > d - 28);
      s.wages.push({ day: d, amount: e.amount });
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  LU.events.on('job:hired', (e) => {
    try {
      const s = st();
      if (!s) return;
      s.job = { field: e.field, since: today() };
      if (s.offer && s.offer.field !== e.field) s.offer = null;
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  function ended(e, kind) {
    const s = st();
    if (!s) return;
    s.job = null;
    s.offer = null;
    if (!s.bound) return;
    if (kind === 'retired') return release();
    if (kind === 'quit' && e && e.why === 'vanished') return; // 이름·연구소 쪽에서 따로 지움
    if (kind === 'fired' && e && EXEMPT.indexOf(e.key) >= 0) {
      if (e.key !== 'job.firedCorp') release();
      return;
    }
    breach(kind === 'quit' ? 'quit' : 'fired', null);
  }
  LU.events.on('job:quit', (e) => ended(e, 'quit'));
  LU.events.on('job:fired', (e) => ended(e, 'fired'));
  LU.events.on('job:retired', (e) => ended(e, 'retired'));
  LU.events.on('law:convicted', () => {
    const s = st();
    if (s && s.bound && rand() < RULE.breach.convicted) s.pend = 'convicted';
  });
  LU.events.on('job:struck', () => {
    const s = st();
    if (s && s.bound && rand() < RULE.breach.struck) s.pend = 'struck';
  });
  LU.events.on('identity:changed', () => {
    const s = st();
    if (!s) return;
    const c = s.bound ? s.bound.c : null;
    s.bound = null;
    s.offer = null;
    s.poach = null;
    s.chipOut = null;
    if (s.chip && c) LU.events.emit('corp:crossed', { corp: c, heat: RULE.vanish });
    sync();
  });
  LU.events.on('lab:taken', () => {
    const s = st();
    if (!s) return;
    s.bound = null;
    s.offer = null;
    s.poach = null;
    sync();
  });

  LU.registerSystem({ id: 'contract', init: fresh });

  /* ---------- 정산 ---------- */
  LU.settle.on('work', (ctx) => {
    const s = st();
    if (!s || has('inLab')) return;
    const d = today();
    for (const l of s.log.splice(0)) ctx.report(l.key, l.vars, 'bad');
    const pos = position();
    if (pos && (!s.job || s.job.field !== pos.field)) s.job = { field: pos.field, since: d };
    if (s.offer && s.offer.until < d) {
      s.offer = null;
      s.cool = d + RULE.offer.cool;
    }
    if (s.poach && s.poach.until < d) s.poach = null;
    const B = s.bound;
    if (B) {
      // 품위 조항
      let why = s.pend || null;
      s.pend = null;
      if (!why && s.chipOut != null && d >= s.chipOut) why = 'chip';
      if (!why && has('crewMember') && rand() < daily(RULE.breach.crewDaily, ctx.days)) why = 'crew';
      if (why) breach(why, ctx, { dismiss: true, heat: RULE.breach.heat });
      else if (d >= B.until) {
        release();
        ctx.report('contract.report.ended', { corp: LU.t('corp.' + B.c) }, 'info');
      } else if (!s.poach && rand() < daily(RULE.poach.daily, ctx.days)) {
        const others = CORPS.filter((c) => c !== B.c);
        const c2 = others[Math.floor(rand() * others.length)];
        s.poach = { c: c2, until: d + RULE.poach.days, cash: B.bonus * RULE.poach.cash };
        ctx.report('contract.report.poach', { corp: LU.t('corp.' + c2), old: LU.t('corp.' + B.c), amount: LU.game.money(s.poach.cash), days: RULE.poach.days }, 'info');
      }
    } else if (!s.offer && pos && s.job && d - s.job.since >= RULE.tenure && (s.cool == null || d >= s.cool) && (has('graduate') || has('dropout')) && !has('nonCompete')) {
      const c = corpFor(pos.field);
      if (c && rand() < daily(RULE.offer.daily, ctx.days)) {
        s.offer = { c, field: pos.field, until: d + RULE.offer.days, bonus: bonusOf() };
        ctx.report('contract.report.offer', { corp: LU.t('corp.' + c), amount: LU.game.money(s.offer.bonus), days: RULE.offer.days }, 'info');
      }
    }
    sync();
  });
  LU.settle.on('economy', (ctx) => {
    const s = st();
    if (!s || !s.bound || has('inLab')) return;
    const B = s.bound;
    const d = today();
    const n = Math.floor((d - B.paid) / RULE.retainer.every);
    if (n <= 0) return;
    B.paid += n * RULE.retainer.every;
    const amt = Math.round(wage28() * RULE.retainer.share) * n;
    if (amt > 0) {
      LU.pay.income(amt, vars(), 'retainer');
      ctx.report('contract.report.retainer', { corp: LU.t('corp.' + B.c), amount: LU.game.money(amt) }, 'good');
    }
  });

  LU.contract = { RULE, SECTOR_CORP, position, corpFor, wage28, bonusOf, penalty, blocked, sign, decline, buyout, breach, removeChip, defect, sync, inHours, rand: null };
})(globalThis.LU);
