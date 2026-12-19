/* 감각 녹화 체험물·중독 (사이버펑크 묶음 11).
 *
 * 체험 칩 CHIPS: 남의 감각(보고 듣고 느낀 것)을 녹화한 칩을 머리로 다시 겪는다. 집에서만, 헤드셋(쇼핑센터에서 산다)이나
 *   신경 포트(cw_port, 효과 ×1.3·되먹임 ×1.5)가 있어야 한다.
 *   합법 넷(쇼핑센터 전자 매장 9~20시): 바다 휴양지 travel·누군가와 함께 date·스턴트 action·명상 calm.
 *   검은 칩 둘(부두 컨테이너 야시장 21~4시, 현금): 실제 강도 녹화 crime·죽어 가는 사람의 마지막 녹화 death(트라우마).
 *   칩은 종류마다 하나만 갖고 다시 틀 수 있지만, 같은 칩은 틀 때마다 효과가 0.6배(최소 0.2): s.lib[칩] = 튼 횟수(30일 시간 상수로 빠짐).
 *   효과: 스트레스 −, 피로 −(명상), 기분 기억 sense:played, 함께 칩은 외로울 때 senseCompany 12시간(기분 +12).
 * 의존 dep 0~100: 틀 때마다 gain(외로우면 ×2, 가장 높았던 값 밑이면 ×2). 3일 넘게 안 틀면 150일 시간 상수로 빠지고 30%는 남음.
 *   30 위 senseDep(현실이 밋밋함: 기분·인상·평가), 마지막으로 튼 뒤 2~10일이면 senseWithdrawal(기분·스트레스).
 *   60 위에서 금단이면 날마다 (dep − 50) / 50 × 40%로 밤새 칩을 돌림(피로 +800, sense:binge).
 * 되먹임: 검은 칩은 4%(죽음 칩 8%) × 포트 1.5로 신경이 탐 → body:hurt { concussion, src: sense, lethal 0.03 }, feedbackBurn 7일.
 * 녹화: 신경 포트가 있으면 녹화를 켤 수 있다(s.rec). 켜 둔 채 큰일(한탕·싸움판 승리·특수부대 출동·경찰 따돌리기·
 *   해결사 일감·원수 끝내기·되살아남·과다 복용·개조 발작·넷 침입)을 겪으면 녹화 s.recs에 쌓인다(값, 범죄면 hot, 30일 시간 상수로 값이 떨어짐).
 *   야시장 녹화 수집상에게 판다. 범죄 녹화는 팔 때마다 15%로 사는 사람이 경찰에 넘김 → sense:charge sense_evidence(법 기소)·social:tipoff.
 * 이름을 바꾸면 녹화를 버림, 연구소에 끌려가면 칩·헤드셋을 잃음. 자기 씨앗 s.rng(시험은 LU.sense.rand), 정산 body. */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const r1 = (x) => Math.round(x * 10) / 10;
  const has = (id) => LU.conditions.has(id);
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  // price 펜스, black 야시장, minutes 트는 시간, stress·tired 줄이는 양, trauma 더하는 양, gain 의존, burn 되먹임
  const CHIPS = {
    travel: { price: 1500, minutes: 60, stress: 400, gain: 2 },
    date: { price: 2500, minutes: 60, stress: 300, gain: 4, company: true },
    action: { price: 2000, minutes: 60, stress: 350, gain: 3 },
    calm: { price: 1200, minutes: 45, stress: 250, tired: 200, gain: 2 },
    crime: { price: 6000, minutes: 60, stress: 600, gain: 6, black: true, trauma: 50, burn: 0.04 },
    death: { price: 12000, minutes: 30, stress: 900, gain: 10, black: true, trauma: 200, burn: 0.08 },
  };
  // 녹화가 생기는 일: v 값(펜스), hot 범죄 녹화
  const RECS = {
    heist: { v: 30000, hot: true },
    ring: { v: 4000 },
    specops: { v: 20000 },
    fled: { v: 8000, hot: true },
    fixer: { v: 6000, hot: true },
    enemy: { v: 6000 },
    saved: { v: 15000 },
    overdose: { v: 8000 },
    episode: { v: 10000, hot: true },
    net: { v: 5000, hot: true },
  };

  const RULE = {
    shop: { place: 'Shopping Centre', check: 'High Street', hours: [9, 20] },
    market: { place: 'LU Night Market', hours: [21, 4] },
    headset: 15000,
    port: { effect: 1.3, burn: 1.5 },
    replay: 0.6,
    replayMin: 0.2,
    libTau: 30, // 같은 칩에 질린 정도가 빠지는 시간 상수(일)
    dep: { at: 30, binge: 60, lonely: 2, relapse: 2, rest: 3, tau: 150, floor: 0.3, withdrawFrom: 2, withdrawTo: 10 },
    binge: { odds: 0.4, tired: 800, stress: 200 },
    burn: { days: 7, lethal: 0.03 },
    company: 12, // 시간
    recTau: 30,
    leak: 0.15,
    tip: 20,
    maxRecs: 10,
  };

  LU.conditions.define({ id: 'senseDep', effects: [A('mind.mood', -5), M('social.impression', 0.95), A('career.review', -5)] });
  LU.conditions.define({ id: 'senseWithdrawal', effects: [A('mind.mood', -10), A('mind.stressPerHour', 6), M('mind.focus', 0.9)] });
  LU.conditions.define({ id: 'senseCompany', hidden: true, effects: [A('mind.mood', 12)] });
  LU.conditions.define({ id: 'feedbackBurn', effects: [M('mind.focus', 0.85), A('mind.mood', -4), M('body.workPerf', 0.9)] });

  const st = () => LU.state.sys('sense');
  const today = () => LU.state.core().day;
  const now = () => LU.clock.now();
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);

  function rand() {
    if (LU.sense && LU.sense.rand) return LU.sense.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x5e45ec11) >>> 0;
    return LU.rng._next(s);
  }

  function fresh() {
    return { rng: null, headset: false, chips: {}, lib: {}, dep: 0, peak: 0, last: null, plays: 0, burns: 0, rec: false, recs: [], sold: 0, leaks: 0, menu: false, log: [] };
  }

  function canPlay() {
    const s = st();
    return !!s && (s.headset || has('cw_port')) && !has('inLab');
  }
  function chipCount() {
    const s = st();
    return s ? Object.keys(s.chips).reduce((a, k) => a + (s.chips[k] || 0), 0) : 0;
  }
  function inHours(h, [a, b]) {
    return a < b ? h >= a && h < b : h >= a || h < b;
  }
  function priceOf(k) {
    return Math.round(LU.pay.price(CHIPS[k].price) / 100) * 100;
  }
  function headsetPrice() {
    return Math.round(LU.pay.price(RULE.headset) / 100) * 100;
  }
  /** 같은 칩을 다시 틀수록 줄어드는 효과 */
  function freshness(k) {
    const s = st();
    return Math.max(RULE.replayMin, Math.pow(RULE.replay, s.lib[k] || 0));
  }

  /* ---------- 사기 ---------- */
  function buyBlocked(k, V) {
    const s = st();
    if (!CHIPS[k]) return 'sense.why.none';
    if (s.chips[k] > 0) return 'sense.why.owned';
    if (CHIPS[k].black) {
      if (LU.game.get('money', vars(V)) < priceOf(k)) return 'sense.why.cash';
    } else if (!LU.pay.canPay(priceOf(k), vars(V))) return 'sense.why.cash';
    return null;
  }
  function buy(k, V) {
    const s = st();
    if (buyBlocked(k, V)) return 0;
    const p = priceOf(k);
    if (CHIPS[k].black) LU.game.add('money', -p, vars(V));
    else if (!LU.pay.charge(p, vars(V), 'shop')) return 0;
    s.chips[k] = (s.chips[k] || 0) + 1;
    return p;
  }
  function buyHeadset(V) {
    const s = st();
    if (s.headset || !LU.pay.charge(headsetPrice(), vars(V), 'shop')) return 0;
    s.headset = true;
    return headsetPrice();
  }

  /* ---------- 틀기 ---------- */
  function withdrawing(T) {
    const s = st();
    if (s.dep < RULE.dep.at || s.last == null) return false;
    const gap = (T - s.last) / DAY;
    return gap >= RULE.dep.withdrawFrom && gap < RULE.dep.withdrawTo;
  }
  function burnOdds(k) {
    const C = CHIPS[k];
    return (C.burn || 0) * (has('cw_port') ? RULE.port.burn : 1);
  }
  /** 칩 하나를 튼다 → { fresh, burned } 또는 null */
  function play(k, V, why) {
    const s = st();
    if (!s || !CHIPS[k] || !(s.chips[k] > 0) || !canPlay()) return null;
    V = vars(V);
    const C = CHIPS[k];
    const f = freshness(k) * (has('cw_port') ? RULE.port.effect : 1);
    if (V) {
      LU.game.add('stress', -Math.round(C.stress * f), V);
      if (C.tired) LU.game.add('tiredness', -Math.round(C.tired * f), V);
      if (C.trauma) LU.game.add('trauma', C.trauma, V);
    }
    if (C.company && has('lonely')) LU.conditions.apply('senseCompany', { severity: clamp(f, 0, 1), until: now() + RULE.company * 60, src: 'sense' });
    s.lib[k] = (s.lib[k] || 0) + 1;
    let g = C.gain;
    if (has('lonely')) g *= RULE.dep.lonely;
    if (s.dep < s.peak) g *= RULE.dep.relapse;
    s.dep = r1(clamp(s.dep + g, 0, 100));
    s.peak = Math.max(s.peak, s.dep);
    s.last = now();
    s.plays += 1;
    let burned = false;
    if (rand() < burnOdds(k)) {
      burned = true;
      s.burns += 1;
      LU.conditions.apply('feedbackBurn', { severity: 1, until: now() + RULE.burn.days * DAY, src: 'sense' });
      LU.events.emit('body:hurt', { kinds: { concussion: 1 }, part: 'head', src: 'sense', lethal: RULE.burn.lethal });
      LU.events.emit('sense:feedback', { chip: k });
    }
    sync();
    LU.events.emit('sense:played', { chip: k, black: !!C.black, why: why || 'play' });
    return { fresh: f, burned };
  }

  /* ---------- 녹화 ---------- */
  function record(kind) {
    const s = st();
    const R = RECS[kind];
    if (!s || !R || !s.rec || !has('cw_port') || has('inLab')) return false;
    s.recs.push({ k: kind, v: Math.round(LU.pay.price(R.v)), day: today(), hot: !!R.hot });
    if (s.recs.length > RULE.maxRecs) s.recs.shift();
    LU.events.emit('sense:recorded', { kind });
    return true;
  }
  function recValue(r) {
    return Math.round(r.v * Math.exp(-(today() - r.day) / RULE.recTau));
  }
  function recTotal() {
    const s = st();
    return s ? s.recs.reduce((a, r) => a + recValue(r), 0) : 0;
  }
  /** 녹화를 모두 판다 → { amount, leaked } */
  function sellRecs(V) {
    const s = st();
    if (!s || !s.recs.length) return null;
    const amount = recTotal();
    const hot = s.recs.filter((r) => r.hot).length;
    s.recs = [];
    s.sold += 1;
    LU.game.add('money', amount, vars(V));
    let leaked = false;
    if (hot && rand() < 1 - Math.pow(1 - RULE.leak, hot)) {
      leaked = true;
      s.leaks += 1;
      LU.events.emit('sense:charge', { why: 'sense_evidence' });
      LU.events.emit('social:tipoff', { heat: RULE.tip, who: 'sense' });
      LU.events.emit('sense:leaked', {});
    }
    LU.events.emit('sense:sold', { amount, hot });
    return { amount, leaked };
  }

  function sync() {
    const s = st();
    if (!s) return;
    const set = (id, on, sev) => {
      if (on) LU.conditions.apply(id, { severity: sev, src: 'sense' });
      else if (has(id)) LU.conditions.remove(id);
    };
    set('senseDep', s.dep >= RULE.dep.at, s.dep / 100);
    set('senseWithdrawal', withdrawing(now()), Math.max(0.3, s.dep / 100));
  }

  LU.registerSystem({ id: 'sense', init: fresh });

  LU.events.on('passage:end', () => {
    try {
      if (st()) sync();
    } catch (e) {
      console.error('[LU] 체험 동기화 실패', e);
    }
  });
  const on = (ev, kind, test) =>
    LU.events.on(ev, (e) => {
      try {
        if (!test || test(e || {})) record(kind);
      } catch (err) {
        console.error('[LU] 녹화 실패', err);
      }
    });
  on('heist:done', 'heist');
  on('body:fought', 'ring', (e) => e.win);
  on('specops:op', 'specops');
  on('police:fled', 'fled');
  on('street:paid', 'fixer');
  on('origin:enemyEnd', 'enemy');
  on('rescue:saved', 'saved');
  on('drugs:overdose', 'overdose');
  on('cyber:episode', 'episode');
  on('net:done', 'net', (e) => e.ok);

  LU.events.on('identity:changed', () => {
    const s = st();
    if (s) s.recs = [];
  });
  LU.events.on('lab:taken', () => {
    const s = st();
    if (!s) return;
    s.chips = {};
    s.headset = false;
    s.recs = [];
  });

  LU.settle.on('body', (ctx) => {
    const s = st();
    if (!s) return;
    const T = now();
    for (const l of s.log.splice(0)) ctx.report(l.key, l.vars, l.level);
    // 금단이면 밤새 칩을 돌린다
    if (s.dep >= RULE.dep.binge && withdrawing(T) && chipCount() > 0 && canPlay()) {
      const p = 1 - Math.pow(1 - RULE.binge.odds * ((s.dep - 50) / 50), Math.min(ctx.days, 7));
      if (rand() < p) {
        const k = Object.keys(s.chips).find((id) => s.chips[id] > 0);
        const V = vars();
        play(k, V, 'binge');
        if (V) {
          LU.game.add('tiredness', RULE.binge.tired, V);
          LU.game.add('stress', RULE.binge.stress, V);
        }
        LU.events.emit('sense:binge', { chip: k });
        ctx.report('sense.report.binge', { chip: LU.t('sense.chip.' + k) }, 'bad');
      }
    }
    // 안 틀면 의존이 빠진다
    if (s.dep > 0 && s.last != null && T - s.last >= RULE.dep.rest * DAY) {
      const floor = s.peak * RULE.dep.floor;
      if (s.dep > floor) s.dep = r1(floor + (s.dep - floor) * Math.exp(-ctx.days / RULE.dep.tau));
    }
    for (const k of Object.keys(s.lib)) {
      s.lib[k] = Math.round(s.lib[k] * Math.exp(-ctx.days / RULE.libTau) * 100) / 100;
      if (s.lib[k] < 0.05) delete s.lib[k];
    }
    s.recs = s.recs.filter((r) => recValue(r) >= r.v * 0.05);
    sync();
    if (has('senseWithdrawal')) ctx.report('sense.report.withdrawal', null, 'warn');
  });

  LU.sense = { CHIPS, RECS, RULE, canPlay, chipCount, inHours, priceOf, headsetPrice, freshness, buyBlocked, buy, buyHeadset, withdrawing, burnOdds, play, record, recValue, recTotal, sellRecs, sync, rand: null };
})(globalThis.LU);
