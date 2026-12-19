/* AI 동반자 구독(사이버펑크 세 번째 묶음 27).
 *
 * 휴대폰 앱 속 AI가 말동무가 된다. 집(LU.actions.isHome)에서 휴대폰이 있으면(noPhone 아님) "AI 동반자" 펼침.
 *   요금제 TIERS: 무료(광고, 대화 기록을 팔아 맞춤 가격 aiLogged econ.priceMul ×1.03, 효과 반)·기본 £30·프리미엄 £120 (28일마다 × 물가 × 인상, 정산 economy LU.pay).
 *   대화(하루 한 번, 30분): 스트레스 −(150·300·450), 숨은 상태 aiCompany 12시간(기분 +, 보정치 social.lonely ×0.6 → 사람의 외로움이 덜 쌓임).
 *     정 bond가 오름(+4 / (1 + bond/50)). 연인·배우자가 있으면(inLove·married) 대화마다 4%로 기록을 봄 → companion:caught(사람: 연인·배우자 −12).
 *   정 60 넘으면 aiAttached: 7일마다 companion:cold { amount: 3 }(사람 모두 친밀도 −3), 이틀 넘게 말을 못 걸면 aiMissing(기분 −5).
 *   유료 요금은 결제 때마다 1/13 × 40%로 25% 오름(처음 값의 두 배까지). 결제마다 5%로 "성격 업데이트" → 정 절반, companion:reset.
 *   못 내거나 해지하면 끝. 정 30 넘었으면 aiWithdrawal 14일(기분 −6, 스트레스).
 *   유출: 날마다 0.1%(무료 0.3%) 대화 기록이 샘 → 숨긴 것(crewMember·policeWanted·hotMoney·drugDep·gambleDep·alcDep)이 있으면
 *     social:tipoff { heat: 10 }, 어느 쪽이든 companion:breach.
 * 연구소에 끌려가면 휴대폰과 함께 끝. 이름을 바꿔도 계정은 남지만 정은 그대로다(앱은 사람 이름을 안 본다).
 * 자기 씨앗 s.rng(시험은 LU.companion.rand). */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const has = (id) => LU.conditions.has(id);
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  const TIERS = {
    free: { price: 0, stress: 150, mood: 3, mul: 0.5, breach: 0.003 },
    basic: { price: 3000, stress: 300, mood: 6, mul: 1, breach: 0.001 },
    premium: { price: 12000, stress: 450, mood: 9, mul: 1, breach: 0.001 },
  };
  const RULE = {
    every: 28,
    talkMinutes: 30,
    company: 12 * 60,
    gain: 4,
    attached: 60,
    cold: { every: 7, amount: 3 },
    missing: 2,
    caught: 0.04,
    hike: { odds: 0.4 / 13, by: 1.25, max: 2 },
    reset: 0.05,
    withdrawal: { at: 30, days: 14 },
    secrets: ['crewMember', 'policeWanted', 'hotMoney', 'drugDep', 'gambleDep', 'alcDep'],
    tipHeat: 10,
    names: 6,
  };

  LU.conditions.define({ id: 'aiCompany', hidden: true, effects: [A('mind.mood', 8), M('social.lonely', 0.6)] });
  LU.conditions.define({ id: 'aiLogged', hidden: true, effects: [M('econ.priceMul', 1.03)] });
  LU.conditions.define({ id: 'aiAttached', effects: [M('social.impression', 0.95), A('mind.mood', 2)] });
  LU.conditions.define({ id: 'aiMissing', effects: [A('mind.mood', -5), A('mind.stressPerHour', 3)] });
  LU.conditions.define({ id: 'aiWithdrawal', effects: [A('mind.mood', -6), A('mind.stressPerHour', 4)] });

  const st = () => LU.state.sys('companion');
  const today = () => LU.state.core().day;
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);
  const r1 = (x) => Math.round(x * 10) / 10;

  function rand() {
    if (LU.companion && LU.companion.rand) return LU.companion.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x2a11ce07) >>> 0;
    return LU.rng._next(s);
  }

  function fresh() {
    return { rng: null, tier: null, name: null, bond: 0, hike: 1, paid: null, talked: null, seen: null, cold: null, notes: [] };
  }

  /** 28일 요금(물가·인상) */
  function price(tier) {
    const s = st();
    const T = TIERS[tier];
    if (!T || !T.price) return 0;
    return Math.round((LU.pay.price(T.price) * (s ? s.hike : 1)) / 100) * 100;
  }

  function sync() {
    const s = st();
    if (!s) return;
    const on = !!s.tier;
    if (on && s.tier === 'free') LU.conditions.apply('aiLogged', { severity: 1, src: 'companion' });
    else if (has('aiLogged')) LU.conditions.remove('aiLogged');
    if (on && s.bond >= RULE.attached) LU.conditions.apply('aiAttached', { severity: Math.min(1, s.bond / 100), src: 'companion' });
    else if (has('aiAttached')) LU.conditions.remove('aiAttached');
    const miss = on && s.bond >= RULE.attached && s.seen != null && today() - s.seen > RULE.missing;
    if (miss) LU.conditions.apply('aiMissing', { severity: 1, src: 'companion' });
    else if (has('aiMissing')) LU.conditions.remove('aiMissing');
  }

  /** 가입 → true | null */
  function subscribe(tier, V) {
    const s = st();
    V = vars(V);
    if (!s || !TIERS[tier] || has('noPhone') || has('inLab')) return null;
    if (s.tier === tier) return null;
    const p = price(tier);
    if (p > 0 && !LU.pay.charge(p, V, 'companion')) return null;
    if (!s.name) s.name = Math.floor(rand() * RULE.names);
    if (!s.tier) {
      s.cold = today();
      s.seen = today();
    }
    s.tier = tier;
    s.paid = today() + RULE.every;
    if (has('aiWithdrawal')) LU.conditions.remove('aiWithdrawal');
    sync();
    LU.events.emit('companion:subscribed', { tier });
    return true;
  }
  function subscribeBlocked(tier, V) {
    const s = st();
    if (!s || has('inLab')) return 'companion.why.lab';
    if (has('noPhone')) return 'companion.why.phone';
    if (s.tier === tier) return 'companion.why.same';
    const p = price(tier);
    if (p > 0 && !LU.pay.canPay(p, vars(V))) return 'econ.notEnough';
    return null;
  }

  function end(why) {
    const s = st();
    if (!s.tier) return;
    const bond = s.bond;
    s.tier = null;
    s.paid = null;
    if (bond >= RULE.withdrawal.at) LU.conditions.apply('aiWithdrawal', { severity: 1, src: 'companion', until: LU.clock.now() + RULE.withdrawal.days * DAY });
    s.bond = 0;
    sync();
    LU.events.emit('companion:ended', { why, bond });
  }
  function cancel() {
    if (!st() || !st().tier) return null;
    end('cancel');
    return true;
  }

  function talkBlocked() {
    const s = st();
    if (!s || !s.tier) return 'companion.why.none';
    if (has('noPhone')) return 'companion.why.phone';
    if (s.talked === today()) return 'companion.why.today';
    return null;
  }
  /** 대화 → { stress, caught } | null */
  function talk(V) {
    const s = st();
    V = vars(V);
    if (talkBlocked()) return null;
    const T = TIERS[s.tier];
    s.talked = today();
    s.seen = today();
    if (V && V.statFreeze !== true) LU.game.add('stress', -T.stress, V);
    LU.conditions.apply('aiCompany', { severity: T.mul, src: 'companion', until: LU.clock.now() + RULE.company });
    s.bond = r1(Math.min(100, s.bond + (RULE.gain * T.mul) / (1 + s.bond / 50)));
    let caught = false;
    if ((has('inLove') || has('married')) && rand() < RULE.caught) {
      caught = true;
      LU.events.emit('companion:caught', {});
    }
    sync();
    LU.events.emit('companion:talked', { tier: s.tier, bond: s.bond });
    return { stress: T.stress, caught };
  }

  LU.registerSystem({ id: 'companion', init: fresh });

  // 정이 깊으면 사람들과 멀어지고, 기록이 샌다
  LU.settle.on('npc', (ctx) => {
    const s = st();
    if (!s || !s.tier) return;
    const days = Math.max(1, ctx.days);
    if (s.bond >= RULE.attached) {
      if (s.cold == null) s.cold = today();
      const n = Math.floor((today() - s.cold) / RULE.cold.every);
      if (n > 0) {
        s.cold += n * RULE.cold.every;
        LU.events.emit('companion:cold', { amount: RULE.cold.amount * Math.min(n, 8) });
      }
    } else s.cold = today();
    const p = 1 - Math.pow(1 - TIERS[s.tier].breach, days);
    if (rand() < p) {
      const secret = RULE.secrets.some((id) => has(id));
      if (secret) LU.events.emit('social:tipoff', { heat: RULE.tipHeat, who: 'companion' });
      LU.events.emit('companion:breach', { secret });
      ctx.report(secret ? 'companion.report.breachSecret' : 'companion.report.breach', null, 'bad');
    }
    sync();
  });

  // 요금: 28일마다. 못 내면 끝. 인상·성격 업데이트
  LU.settle.on('economy', (ctx) => {
    const s = st();
    if (!s || !s.tier) return;
    const V = vars();
    let n = 0;
    while (s.tier && s.paid != null && s.paid <= today() && n < 40) {
      n += 1;
      if (s.tier !== 'free') {
        if (rand() < RULE.hike.odds && s.hike < RULE.hike.max) {
          s.hike = Math.min(RULE.hike.max, Math.round(s.hike * RULE.hike.by * 100) / 100);
          ctx.report('companion.report.hike', { price: LU.game.money(price(s.tier)) }, 'warn');
        }
        if (!LU.pay.charge(price(s.tier), V, 'companion')) {
          end('unpaid');
          ctx.report('companion.report.unpaid', null, 'bad');
          break;
        }
      }
      s.paid += RULE.every;
      if (s.bond > 10 && rand() < RULE.reset) {
        s.bond = r1(s.bond / 2);
        LU.events.emit('companion:reset', {});
        ctx.report('companion.report.reset', null, 'bad');
      }
    }
    sync();
  });

  LU.events.on('passage:end', () => {
    try {
      const s = st();
      if (s) sync();
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  LU.events.on('lab:taken', () => {
    try {
      if (st()) end('lab');
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });

  LU.companion = { TIERS, RULE, price, subscribe, subscribeBlocked, cancel, talk, talkBlocked, sync, rand: null };
})(globalThis.LU);
