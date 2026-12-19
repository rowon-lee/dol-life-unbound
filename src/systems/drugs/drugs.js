/* 거리·전투 약물 (사이버펑크 묶음 9).
 *
 * 약 넷 DRUGS: 근육 촉진 흡입기 boost(힘 body.power +25·경찰 도주, 끝나면 피로가 몰려옴)·통증 차단 주사 numb(치명상 확률
 *   body.lethal ×0.75·고통 바닥 −30, 끝나면 상처가 늦게 낫고 아픔)·집중 패치 focus(mind.focus +0.3·street.hack +0.1,
 *   끝나면 머리가 멍함)·진정 연기 calm(스트레스 −300·기분 +10, 끝나면 기분이 떨어짐).
 *   쓰면 상태 drug_<약>이 시간(hours)만큼, 끝나면 drugCrash_<약>이 crash시간만큼. 효과 심각도 = 1 − 0.5 × 의존 / 100(내성).
 * 사는 곳: LU Den(18~6시, 값 ×0.85, 불량 12%)·LU Backroom(21~4시, 불량 5%), 현금만. 가방 s.stash, 불량 s.bad.
 * 과다 복용: 같은 약이 아직 돌 때 20%, 다른 약이 돌 때마다 +6%, 불량이면 (기본 + 2%) × 3, 의존만큼 × (1 + 의존 / 100).
 *   스트레스·피로·고통, 상태 overdosed 2일, body:hurt { src: overdose, lethal 0.3 }(응급 구조 치명상 굴림), drugs:overdose.
 * 의존 dep[약] 0~100: 쓸 때마다 gain(금단 중이면 ×1.5, 가장 높았던 값 밑이면 ×2). 3일 넘게 안 쓰면 200일 시간 상수로
 *   빠지고 가장 높았던 값의 30%는 남음. 30 위 drugDep, 30 위인 약을 12시간~7일 안 쓰면 금단 drugWithdrawal.
 *   60 위에서 금단이면 날마다 (의존 − 50) / 50 × 40%로 가방의 그 약을 참지 못하고 씀(drugs:binge).
 * 경찰 가방 수색(item:search): 약을 찾으면 k 'drugs'(다섯 개 넘으면 판매 목적), 압수.
 * 연구소에 끌려가면 가방을 잃음. 자기 씨앗 s.rng(시험은 LU.drugs.rand), 정산 body(의존·금단·참지 못함). */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const r1 = (x) => Math.round(x * 10) / 10;
  const has = (id) => LU.conditions.has(id);
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  // price 펜스(물가 곱함), hours 효과, crash 끝난 뒤, gain 한 번 쓸 때 의존, now 쓰자마자(원본 수치)
  const DRUGS = {
    boost: {
      price: 6000, hours: 6, crash: 8, gain: 6, now: { tiredness: -400 },
      on: [A('body.power', 25), A('police.flee', 0.1), M('body.injuryRisk', 1.2), A('mind.stressPerHour', 4)],
      off: [A('body.tirednessPerHour', 60), A('mind.mood', -8), M('body.labour', 0.8)],
    },
    numb: {
      price: 9000, hours: 6, crash: 12, gain: 8, now: { pain: -60 },
      on: [M('body.lethal', 0.75), A('body.painFloor', -30), A('mind.mood', 4), M('mind.focus', 0.9)],
      off: [M('body.healRate', 0.7), A('body.painFloor', 8), A('mind.mood', -6)],
    },
    focus: {
      price: 4500, hours: 8, crash: 10, gain: 4, now: {},
      on: [A('mind.focus', 0.3), A('street.hack', 0.1), A('mind.stressPerHour', 3), M('need.hungerRate', 0.7)],
      off: [M('mind.focus', 0.8), A('mind.mood', -6), A('body.tirednessPerHour', 20)],
    },
    calm: {
      price: 2500, hours: 4, crash: 6, gain: 5, now: { stress: -300 },
      on: [A('mind.mood', 10), A('mind.stressPerHour', -15), M('mind.focus', 0.85), M('body.workPerf', 0.9)],
      off: [A('mind.mood', -10), A('mind.stressPerHour', 6)],
    },
  };

  const RULE = {
    tolerance: 0.5, // 의존 100이면 효과가 절반
    shops: {
      'LU Den': { hours: [18, 6], mul: 0.85, bad: 0.12 },
      'LU Backroom': { hours: [21, 4], mul: 1, bad: 0.05 },
    },
    od: { stack: 0.2, mix: 0.06, bad: 3, badBase: 0.02, stress: 800, tired: 600, pain: 60, days: 2, lethal: 0.3 },
    dep: { at: 30, binge: 60, withdrawAfter: 12 * 60, withdrawEnd: 7 * DAY, rest: 3, tau: 200, floor: 0.3, inWithdrawal: 1.5, relapse: 2 },
    binge: 0.4,
    supply: 5, // 이만큼 넘게 들고 있으면 판매 목적
    useMinutes: 5,
    max: 10, // 한 가지 약을 가방에 이만큼까지
  };

  for (const k of Object.keys(DRUGS)) {
    LU.conditions.define({ id: 'drug_' + k, effects: DRUGS[k].on });
    LU.conditions.define({ id: 'drugCrash_' + k, effects: DRUGS[k].off });
  }
  LU.conditions.define({ id: 'overdosed', effects: [A('mind.mood', -10), M('body.labour', 0.6), M('body.workPerf', 0.7), A('body.tirednessPerHour', 20)] });
  LU.conditions.define({ id: 'drugDep', effects: [A('mind.mood', -4), A('career.review', -5), M('social.impression', 0.95)] });
  LU.conditions.define({ id: 'drugWithdrawal', effects: [A('mind.mood', -12), A('mind.stressPerHour', 10), M('mind.focus', 0.8), A('body.tirednessPerHour', 15), M('body.workPerf', 0.85)] });

  const st = () => LU.state.sys('drugs');
  const today = () => LU.state.core().day;
  const now = () => LU.clock.now();
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);

  function rand() {
    if (LU.drugs && LU.drugs.rand) return LU.drugs.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x0d5e9a77) >>> 0;
    return LU.rng._next(s);
  }

  function fresh() {
    const o = { rng: null, stash: {}, bad: {}, on: {}, crash: {}, dep: {}, peak: {}, last: {}, used: 0, ods: 0, menu: false, shop: false, log: [] };
    for (const k of Object.keys(DRUGS)) {
      o.stash[k] = 0;
      o.bad[k] = 0;
      o.dep[k] = 0;
      o.peak[k] = 0;
      o.last[k] = null;
    }
    return o;
  }

  function active(k) {
    const s = st();
    return !!s && s.on[k] != null && s.on[k] > now();
  }
  function stashTotal() {
    const s = st();
    return s ? Object.keys(DRUGS).reduce((a, k) => a + (s.stash[k] || 0), 0) : 0;
  }
  function maxDep() {
    const s = st();
    return s ? Math.max(0, ...Object.keys(DRUGS).map((k) => s.dep[k] || 0)) : 0;
  }
  function withdrawing(k, T) {
    const s = st();
    const d = s.dep[k] || 0;
    if (d < RULE.dep.at || s.last[k] == null || active(k)) return false;
    const gap = T - s.last[k];
    return gap >= RULE.dep.withdrawAfter && gap < RULE.dep.withdrawEnd;
  }
  function tolerance(k) {
    return clamp(1 - (RULE.tolerance * (st().dep[k] || 0)) / 100, 0.3, 1);
  }

  /** 상태를 지금 시각에 맞춘다 */
  function sync() {
    const s = st();
    if (!s) return;
    const T = now();
    const set = (id, on, opts) => {
      if (on) LU.conditions.apply(id, Object.assign({ severity: 1, src: 'drugs' }, opts || {}));
      else if (has(id)) LU.conditions.remove(id);
    };
    let wd = 0;
    for (const k of Object.keys(DRUGS)) {
      const on = active(k);
      set('drug_' + k, on, { severity: s.sev && s.sev[k] != null ? s.sev[k] : 1 });
      set('drugCrash_' + k, !on && s.crash[k] != null && s.crash[k] > T);
      if (withdrawing(k, T)) wd = Math.max(wd, s.dep[k] / 100);
    }
    set('drugWithdrawal', wd > 0, { severity: Math.max(0.3, wd) });
    const md = maxDep();
    set('drugDep', md >= RULE.dep.at, { severity: md / 100 });
  }

  /* ---------- 사기 ---------- */
  function shopOpen(passage, hour) {
    const sh = RULE.shops[passage];
    if (!sh) return false;
    const [a, b] = sh.hours;
    return a < b ? hour >= a && hour < b : hour >= a || hour < b;
  }
  function priceOf(k, passage) {
    const sh = RULE.shops[passage] || { mul: 1 };
    return Math.round(LU.pay.price(DRUGS[k].price * sh.mul) / 100) * 100;
  }
  function buyBlocked(k, passage, V) {
    const s = st();
    if (!DRUGS[k] || !RULE.shops[passage]) return 'drugs.why.closed';
    if ((s.stash[k] || 0) >= RULE.max) return 'drugs.why.full';
    if (LU.game.get('money', vars(V)) < priceOf(k, passage)) return 'drugs.why.cash';
    return null;
  }
  /** 한 개 산다(현금). 불량인지는 가게마다 굴린다 → 낸 돈 */
  function buy(k, passage, V) {
    const s = st();
    if (buyBlocked(k, passage, V)) return 0;
    const p = priceOf(k, passage);
    LU.game.add('money', -p, vars(V));
    s.stash[k] += 1;
    if (rand() < RULE.shops[passage].bad) s.bad[k] += 1;
    LU.events.emit('drugs:bought', { drug: k, price: p });
    return p;
  }

  /* ---------- 쓰기 ---------- */
  function odOdds(k, bad) {
    const s = st();
    let p = active(k) ? RULE.od.stack : 0;
    for (const o of Object.keys(DRUGS)) if (o !== k && active(o)) p += RULE.od.mix;
    if (bad) p = (p + RULE.od.badBase) * RULE.od.bad;
    return clamp(p * (1 + (s.dep[k] || 0) / 100), 0, 0.95);
  }

  /** 하나 쓴다. why: use | binge → { od, bad } 또는 null */
  function use(k, V, why) {
    const s = st();
    if (!s || !DRUGS[k] || !(s.stash[k] > 0) || has('inLab')) return null;
    V = vars(V);
    const T = now();
    const D = DRUGS[k];
    const bad = s.bad[k] > 0 && rand() < s.bad[k] / s.stash[k];
    const od = rand() < odOdds(k, bad);
    s.stash[k] -= 1;
    if (bad) s.bad[k] -= 1;
    s.bad[k] = Math.min(s.bad[k], s.stash[k]);
    // 의존
    let g = D.gain;
    if (withdrawing(k, T)) g *= RULE.dep.inWithdrawal;
    if (s.dep[k] < s.peak[k]) g *= RULE.dep.relapse;
    s.dep[k] = r1(clamp(s.dep[k] + g, 0, 100));
    s.peak[k] = Math.max(s.peak[k], s.dep[k]);
    s.last[k] = T;
    s.used += 1;
    // 효과(내성만큼 약하다)
    s.sev = s.sev || {};
    s.sev[k] = Math.round(tolerance(k) * 100) / 100;
    s.on[k] = T + D.hours * 60;
    s.crash[k] = s.on[k] + D.crash * 60;
    if (V) for (const stat of Object.keys(D.now)) LU.game.add(stat, Math.round(D.now[stat] * s.sev[k]), V);
    if (od) overdose(k, V);
    sync();
    LU.events.emit('drugs:used', { drug: k, why: why || 'use', od, bad });
    return { od, bad };
  }

  function overdose(k, V) {
    const s = st();
    s.ods += 1;
    if (V) {
      LU.game.add('stress', RULE.od.stress, V);
      LU.game.add('tiredness', RULE.od.tired, V);
      LU.game.add('pain', RULE.od.pain, V);
    }
    LU.conditions.apply('overdosed', { severity: 1, until: now() + RULE.od.days * DAY, src: 'drugs' });
    LU.events.emit('drugs:overdose', { drug: k });
    LU.events.emit('body:hurt', { kinds: {}, src: 'overdose', lethal: RULE.od.lethal });
  }

  LU.registerSystem({ id: 'drugs', init: fresh });

  LU.events.on('passage:end', () => {
    try {
      if (st()) sync();
    } catch (e) {
      console.error('[LU] 약물 동기화 실패', e);
    }
  });

  // 경찰이 가방을 뒤진다
  LU.events.on('item:search', (q) => {
    try {
      const s = st();
      if (!s || !q) return;
      q.found = q.found || [];
      const n = stashTotal();
      if (!n) return;
      const value = Object.keys(DRUGS).reduce((a, k) => a + priceOf(k, 'LU Backroom') * (s.stash[k] || 0), 0);
      q.found.push({ k: n > RULE.supply ? 'drugsSupply' : 'drugs', n, value: Math.round(value * 0.5), name: LU.t('drugs.found') });
      if (q.seize) for (const k of Object.keys(DRUGS)) {
        s.stash[k] = 0;
        s.bad[k] = 0;
      }
    } catch (e) {
      console.error('[LU] 약물 수색 실패', e);
    }
  });
  LU.events.on('lab:taken', () => {
    const s = st();
    if (!s) return;
    for (const k of Object.keys(DRUGS)) {
      s.stash[k] = 0;
      s.bad[k] = 0;
    }
  });

  LU.settle.on('body', (ctx) => {
    const s = st();
    if (!s) return;
    const T = now();
    for (const l of s.log.splice(0)) ctx.report(l.key, l.vars, l.level);
    for (const k of Object.keys(DRUGS)) {
      // 참지 못하고 쓴다
      if (s.dep[k] >= RULE.dep.binge && withdrawing(k, T) && s.stash[k] > 0 && !has('inLab')) {
        const p = 1 - Math.pow(1 - RULE.binge * ((s.dep[k] - 50) / 50), Math.min(ctx.days, 7));
        if (rand() < p) {
          const r = use(k, null, 'binge');
          LU.events.emit('drugs:binge', { drug: k });
          ctx.report(r && r.od ? 'drugs.report.bingeOd' : 'drugs.report.binge', { drug: LU.t('drugs.name.' + k) }, 'bad');
          continue;
        }
      }
      // 안 쓰면 의존이 빠진다(가장 높았던 값의 30%는 남는다)
      if (s.dep[k] > 0 && s.last[k] != null && T - s.last[k] >= RULE.dep.rest * DAY) {
        const floor = s.peak[k] * RULE.dep.floor;
        if (s.dep[k] > floor) s.dep[k] = r1(floor + (s.dep[k] - floor) * Math.exp(-ctx.days / RULE.dep.tau));
      }
    }
    sync();
    if (has('drugWithdrawal')) ctx.report('drugs.report.withdrawal', null, 'warn');
  });

  LU.drugs = { DRUGS, RULE, active, stashTotal, maxDep, withdrawing, tolerance, sync, shopOpen, priceOf, buyBlocked, buy, odOdds, use, overdose, rand: null };
})(globalThis.LU);
