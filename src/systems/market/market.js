/* 몸값 시장 (P5 영생): 죽지 않는 몸의 피와 장기는 노화치료제 원료로 팔린다.
 *
 * 파는 곳
 *   부두 뒷골목 시술소(LU Backroom, 21~4시)의 수집상  피 한 봉·골수·눈·신장·간 한 조각·폐 한쪽·심장. 현금.
 *        값은 시세(demand) × 상태(그 부위에 남은 기능, 피는 묽은 정도) × 물가. 저울을 속여 덜 줄 때가 있고(cheat),
 *        장기를 떼어 낸 자리는 곪을 때가 있다(undying:surgery { kind: 'harvest', infect } → 의료가 감염).
 *   3층 의원(LU Clinic, 낮)  혈장만. 값은 싸고 속이지 않지만, 검체가 어디론가 간다: 검체 기록(file)이 남고 줄지 않는다.
 *   이식·기계 부품이 들어간 자리는 내 것이 아니라서 안 산다. 기능을 거의 잃은 부위(손상 RULE.refuseAt 넘게)도 안 산다.
 *   떼어 간 만큼 손상은 영구다: market:cut { part, add | to }를 죽지 않는 몸이 받아 부위 손상(dmg)에 더한다.
 *   피를 너무 자주 팔면(피 빠짐 bloodLoss가 RULE.thinAt 넘은 채로) 심장·신장에 손상이 조금씩 남는다.
 *
 * 빚
 *   의료비·은행 연체·벌금·집세가 밀려 있으면(빚 압박 = medicalDebt·debtOverdue·fineOverdue·rentOverdue 심각도 중 최대)
 *   수집상이 선금을 내민다(contract): 현금을 먼저 받고 7일마다 피 한 봉을 갚는다. 한 번 거르면 한 봉이 더 붙고,
 *   RULE.collectAt번 거르면 수금하러 온다: 밤사이 장기 하나를 가져가고 계약은 끝난다.
 *
 * 추적(heat 0~100)
 *   팔 때마다, 병원에서 죽었다 깨거나 수술받을 때마다 오른다. RULE.heatTau일 시간 상수로 바닥까지 식는다.
 *   바닥 = 검체 기록 × RULE.fileFloor(최대 RULE.floorMax) + 표적이면 RULE.markedFloor. 상태 hunted(심각도 = heat/100).
 *     25 소문   신문에 부두 혈액 봉투 기사가 난다
 *     50 꼬리   밤거리(평범한 거리)에서 끌려간다(taken): 장기 하나·피가 빠지고 주머니에 £20이 꽂혀 있다
 *     80 사냥   낮거리에서도, 밤사이 집에서도 끌려간다
 *     100 또는 끌려간 횟수 RULE.markTaken  표적(marked, 영구): 연구재단 명함. 지하 연구소 입구(연구소 자체는 다음 차례)
 *   신분을 바꾸면(identity:changed) 추적이 식는다. 검체 기록과 표적은 남는다: 피는 이름을 바꾸지 않는다.
 * 이벤트: market:sold { what, amount, src }, market:cut { part, add?, to?, why }, market:harvested { part, why },
 *   market:taken { part, where }, market:collected, market:contract { advance }, market:marked, market:exposed { why, heat } */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const r2 = (x) => Math.round(x * 100) / 100;

  // 파는 것: 손에 쥐는 값(펜스, 물가·시세·상태 1), 떼어 가는 부위와 남는 손상(add 더함, to 그 값으로), 피 빠짐, 추적, 걸리는 시간, 고통
  const GOODS = {
    blood: { price: 25000, loss: 0.45, heat: 2, minutes: 40 },
    marrow: { price: 300000, part: 'spine', add: 0.12, loss: 0.3, heat: 5, minutes: 120, pain: 50 },
    eye: { price: 500000, part: 'eye', add: 0.5, heat: 8, minutes: 90, pain: 40 },
    kidney: { price: 1500000, part: 'kidney', add: 0.5, heat: 10, minutes: 180, pain: 60 },
    liver: { price: 1200000, part: 'liver', add: 0.35, heat: 10, minutes: 180, pain: 60 },
    lung: { price: 1400000, part: 'lung', add: 0.5, heat: 10, minutes: 210, pain: 70 },
    heart: { price: 4000000, part: 'heart', to: 1, heat: 22, minutes: 300, pain: 90 },
  };
  const ORGANS = ['eye', 'kidney', 'liver', 'lung', 'heart'];
  // 끌려갔을 때 떼어 가는 후보(심장은 가져가지 않는다: 다음에 또 쓰려고)
  const TAKE = ['kidney', 'liver', 'lung', 'eye'];
  const DEBTS = ['medicalDebt', 'debtOverdue', 'fineOverdue', 'rentOverdue', 'sharkDebt'];

  const RULE = {
    clinicPrice: 12000, // 의원 혈장 사례비
    clinicLoss: 0.3,
    clinicHeat: 1,
    fileFloor: 2,
    floorMax: 40,
    markedFloor: 30,
    lossTau: 3 * DAY, // 피 빠짐이 가라앉는 시간 상수(분)
    thinAt: 0.5, // 피 빠짐이 이만큼 넘은 채로 팔면 심장·신장에 손상
    thinHit: [0.03, 0.06],
    bloodRefuse: 0.9, // 이만큼 넘으면 피를 안 산다
    refuseAt: 0.7, // 부위 손상이 이만큼이면 안 산다
    cheat: 0.2, // 수집상이 저울을 속일 확률
    cheatPay: [0.5, 0.8],
    infect: 0.35, // 장기를 떼어 낸 자리가 곪을 확률(골수는 절반)
    demandMean: 1,
    demandTau: 30, // 시세가 평균으로 돌아가는 시간 상수(일)
    demandSigma: 0.15,
    demandRange: [0.6, 1.6],
    phaseDemand: { boom: 0.2, normal: 0, slump: -0.1, crisis: -0.2 },
    heatTau: 120,
    rumorAt: 25,
    tailAt: 50,
    huntAt: 80,
    markAt: 100,
    markTaken: 3,
    takeRate: 0.0006, // 분당, heat 100·밤 기준
    dayTake: 0.3, // 사냥 단계에서 낮 비율
    homeTake: 0.05, // 하루에, heat 100 기준(사냥 단계부터)
    takeGap: 3 * DAY, // 끌려가고 이만큼은 다시 안 끌려간다
    takeHeat: 8,
    takeTip: 2000, // 주머니에 꽂아 두는 돈
    takeInfect: 0.5,
    takePain: 80,
    takeTired: 800,
    takeStress: 1000,
    offerAt: 0.25, // 빚 압박이 이만큼이면 선금을 내민다
    advance: 200000, // 선금(물가 1), × (1 + 빚 압박)
    bags: 8,
    every: 7,
    collectAt: 2,
    pitchEvery: 28, // 수집상이 다시 말을 거는 간격(일)
    hospitalHeat: 4, // 병원에서 죽었다 깸
    surgeryHeat: 3, // 병원 이식 수술
    pensionHeat: 25, // 연금 창구에서 지문으로 늙지 않았음을 증명
    pensionCheckHeat: 8, // 해마다 연금 실태조사
    washCool: 0.4, // 신분 세탁 뒤 추적 배수
    deathCool: 0.2, // 사망 위조 뒤
    hours: [21, 4], // 시술소(뒷골목) 시간, 영생 시스템의 시술소와 같다
    clinicHours: { 2: [9, 19], 3: [9, 19], 4: [9, 19], 5: [9, 19], 6: [9, 19], 7: [9, 13] }, // 3층 의원(가면 시스템)과 같다
  };

  const E = (stat, v) => (stat.indexOf('PerHour') > 0 || stat === 'mind.mood' ? { stat, add: v } : { stat, mul: v });
  LU.conditions.define({ id: 'bloodLoss', effects: [E('body.tirednessPerHour', 25), E('body.labour', 0.6), E('body.illness', 1.5), E('mind.focus', 0.85), E('mind.mood', -6)] });
  LU.conditions.define({ id: 'hunted', effects: [E('mind.stressPerHour', 8), E('mind.mood', -8)] });
  LU.conditions.define({ id: 'marked', effects: [E('mind.stressPerHour', 6), E('mind.mood', -10)] });
  LU.conditions.define({ id: 'bloodContract', effects: [E('mind.stressPerHour', 4), E('mind.mood', -4)] });

  const st = () => LU.state.sys('market');
  const now = () => LU.clock.now();
  const today = () => LU.state.core().day;
  const started = () => LU.state.core().lastStamp != null;
  const sev = (id) => {
    const c = LU.conditions.get(id);
    return c ? (c.severity == null ? 1 : c.severity) : 0;
  };
  const isUndying = () => LU.conditions.has('undying');

  function vars(V) {
    return V || (typeof State !== 'undefined' && State.variables ? State.variables : null);
  }
  function rnd(a, b) {
    return a + (b - a) * LU.rng.random();
  }
  function gauss() {
    const u = Math.max(1e-9, LU.rng.random());
    const v = LU.rng.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  /** 몸 상태를 죽지 않는 몸에 묻는다: { undying, dmg: {부위: 0~1}, fixed: {부위: graft|mech} } */
  function body() {
    const q = { undying: false, dmg: {}, fixed: {} };
    LU.events.emit('market:check', q);
    return q;
  }

  /** 빚 압박(0~1) */
  function pressure() {
    return DEBTS.reduce((a, id) => Math.max(a, sev(id)), 0);
  }

  /** 팔 수 있는지: null이면 된다, 아니면 이유 키 */
  function refusal(what, B) {
    B = B || body();
    if (!B.undying) return 'market.why.notUndying';
    const G = GOODS[what];
    if (!G) return 'market.why.none';
    if (G.loss && sev('bloodLoss') >= RULE.bloodRefuse) return 'market.why.thin';
    if (!G.part) return null;
    if (B.fixed[G.part]) return 'market.why.notYours';
    if ((B.dmg[G.part] || 0) >= RULE.refuseAt) return 'market.why.spent';
    return null;
  }

  /** 그 부위·피의 상태(0~1). 값에 곱한다 */
  function quality(what, B) {
    B = B || body();
    const G = GOODS[what];
    let q = G.loss ? 1 - 0.5 * sev('bloodLoss') : 1;
    if (G.part && what !== 'marrow') q *= 1 - (B.dmg[G.part] || 0);
    return clamp01(q);
  }

  /** 수집상이 부르는 값(펜스). src: black | clinic */
  function price(what, src, B) {
    const base = src === 'clinic' ? RULE.clinicPrice : GOODS[what].price;
    return Math.round((base * LU.pay.level() * st().demand * quality(what, B)) / 10) * 10;
  }

  /* ---------- 추적 ---------- */
  function floor() {
    const s = st();
    return Math.min(RULE.floorMax, s.file * RULE.fileFloor) + (s.marked ? RULE.markedFloor : 0);
  }

  function stageOf(h) {
    return h >= RULE.huntAt ? 3 : h >= RULE.tailAt ? 2 : h >= RULE.rumorAt ? 1 : 0;
  }

  /** 추적을 올린다. 단계를 넘으면 신문·요약, 100이면 표적 */
  function heat(n, report) {
    const s = st();
    if (!(n > 0)) return s.heat;
    const before = stageOf(s.heat);
    s.heat = r2(Math.min(100, s.heat + n));
    const after = stageOf(s.heat);
    for (let k = before + 1; k <= after; k++) {
      if (s.told.indexOf(k) < 0) {
        s.told.push(k);
        say(report, 'market.report.heat' + k, null);
        LU.events.emit('news:item', { key: 'news.market.heat' + k, vars: {}, w: 1 + k });
        if (k === 1) LU.events.emit('market:exposed', { why: 'rumor', heat: s.heat });
      }
    }
    if (s.heat >= RULE.markAt) mark(report);
    sync();
    return s.heat;
  }

  /** 요약 줄: 정산 중이면 그 요약, 아니면 다음 정산에 */
  function say(report, key, v) {
    if (report) report(key, v, 'warn');
    else st().log.push({ key, vars: v });
  }

  /** 표적이 된다(영구). 연구소 입구 */
  function mark(report) {
    const s = st();
    if (s.marked) return false;
    s.marked = true;
    s.markedDay = today();
    s.heat = Math.max(s.heat, floor());
    say(report, 'market.report.marked', null);
    s.fresh.push({ key: 'market.marked' });
    LU.events.emit('market:marked', {});
    LU.events.emit('market:exposed', { why: 'marked', heat: s.heat });
    sync();
    return true;
  }

  /** 상태를 저장된 값에 맞춘다 */
  function sync() {
    const s = st();
    if (s.heat >= RULE.rumorAt) LU.conditions.apply('hunted', { severity: clamp01(s.heat / 100), src: 'market' });
    else if (LU.conditions.has('hunted')) LU.conditions.remove('hunted');
    if (s.marked) {
      if (!LU.conditions.has('marked')) LU.conditions.apply('marked', { severity: 1, src: 'market' });
    } else if (LU.conditions.has('marked')) LU.conditions.remove('marked');
    if (s.contract) LU.conditions.apply('bloodContract', { severity: clamp01(0.4 + 0.3 * s.contract.missed), src: 'market' });
    else if (LU.conditions.has('bloodContract')) LU.conditions.remove('bloodContract');
  }

  /** 피가 빠진다 */
  function bleed(n) {
    const x = clamp01(sev('bloodLoss') + n);
    LU.conditions.apply('bloodLoss', { severity: x, src: 'market' });
    return x;
  }

  /* ---------- 팔기 ---------- */
  /** 판다. src: black(시술소) | clinic(의원 혈장). 결과 { amount, cheated, infect, thin, part } 또는 null */
  function sell(what, src, V) {
    V = vars(V);
    const s = st();
    const B = body();
    if (src === 'clinic' && what !== 'blood') return null;
    if (refusal(what, B)) return null;
    const G = GOODS[what];
    let amount = price(what, src, B);
    const out = { what, src, amount, cheated: false, infect: false, thin: false };
    if (src === 'black' && LU.rng.random() < RULE.cheat) {
      out.cheated = true;
      out.amount = Math.round((amount * rnd(RULE.cheatPay[0], RULE.cheatPay[1])) / 10) * 10;
    }
    // 피: 묽은 채로 또 뽑으면 심장·신장이 깎인다
    if (G.loss) {
      if (sev('bloodLoss') >= RULE.thinAt) {
        const p = LU.rng.random() < 0.5 ? 'heart' : 'kidney';
        if (!B.fixed[p]) out.thin = p;
        if (!B.fixed[p]) LU.events.emit('market:cut', { part: p, add: r2(rnd(RULE.thinHit[0], RULE.thinHit[1])), why: 'thin' });
      }
      bleed(src === 'clinic' ? RULE.clinicLoss : G.loss);
    }
    if (G.part) {
      LU.events.emit('market:cut', { part: G.part, add: G.add, to: G.to, why: 'sold' });
      out.part = G.part;
      out.infect = src === 'black' && LU.rng.random() < (what === 'marrow' ? RULE.infect / 2 : RULE.infect);
      LU.events.emit('undying:surgery', { part: G.part, kind: 'harvest', src: 'black', infect: out.infect });
      if (ORGANS.indexOf(what) >= 0) LU.events.emit('market:harvested', { part: G.part, why: 'sold' });
    }
    if (G.pain && V) LU.game.add('pain', G.pain, V);
    if (out.amount > 0 && V) LU.game.add('money', out.amount, V);
    s.sold[what] = (s.sold[what] || 0) + 1;
    s.earned += out.amount;
    if (src === 'clinic') {
      s.file += 1;
      heat(RULE.clinicHeat);
    } else heat(G.heat);
    LU.events.emit('market:sold', { what, amount: out.amount, src });
    sync();
    return out;
  }

  /* ---------- 선금 ---------- */
  function advanceAmount() {
    return Math.round((RULE.advance * LU.pay.level() * (1 + pressure())) / 10) * 10;
  }

  /** 선금을 받는다 */
  function takeAdvance(V) {
    V = vars(V);
    const s = st();
    if (s.contract || !isUndying() || pressure() < RULE.offerAt) return null;
    const advance = advanceAmount();
    s.contract = { day: today(), advance, bags: RULE.bags, due: today() + RULE.every, missed: 0 };
    if (V) LU.game.add('money', advance, V);
    LU.events.emit('market:contract', { advance });
    sync();
    return s.contract;
  }

  /** 계약 봉투를 갚는다(돈 없이 피만) */
  function deliver(V) {
    const s = st();
    const C = s.contract;
    if (!C || refusal('blood')) return null;
    const B = body();
    if (sev('bloodLoss') >= RULE.thinAt) {
      const p = LU.rng.random() < 0.5 ? 'heart' : 'kidney';
      if (!B.fixed[p]) LU.events.emit('market:cut', { part: p, add: r2(rnd(RULE.thinHit[0], RULE.thinHit[1])), why: 'thin' });
    }
    bleed(GOODS.blood.loss);
    C.bags -= 1;
    C.due = today() + RULE.every;
    heat(GOODS.blood.heat);
    LU.events.emit('market:sold', { what: 'blood', amount: 0, src: 'contract' });
    if (C.bags <= 0) {
      s.contract = null;
      s.paidOff += 1;
    }
    sync();
    return { left: C.bags };
  }

  /* ---------- 끌려감 ---------- */
  /** 끌려가서 떼인다. where: street | home | collect. 결과 { part } */
  function taken(V, where, report) {
    V = vars(V);
    const s = st();
    const B = body();
    if (!B.undying) return null;
    // 가장 쓸 만한 장기 하나(남의 장기·기계가 든 자리, 다 망가진 자리는 뺀다)
    let best = null;
    let bq = 0.3;
    for (const p of TAKE) {
      const part = GOODS[p].part;
      if (B.fixed[part] || (B.dmg[part] || 0) >= RULE.refuseAt) continue;
      const q = 1 - (B.dmg[part] || 0);
      if (q > bq) {
        best = p;
        bq = q;
      }
    }
    if (best) {
      const G = GOODS[best];
      LU.events.emit('market:cut', { part: G.part, add: G.add, to: G.to, why: where });
      LU.events.emit('market:harvested', { part: G.part, why: where });
      LU.events.emit('undying:surgery', { part: G.part, kind: 'harvest', src: 'black', infect: LU.rng.random() < RULE.takeInfect });
    }
    bleed(1);
    if (V) {
      LU.game.add('pain', RULE.takePain, V);
      LU.game.add('tiredness', RULE.takeTired, V);
      LU.game.add('stress', RULE.takeStress, V);
      LU.game.add('money', tip(), V);
    }
    s.taken += 1;
    s.lastTaken = now();
    const part = best ? GOODS[best].part : null;
    const lines = [{ key: 'market.taken.' + where }, { key: part ? 'market.taken.part' : 'market.taken.blood', vars: part ? { part: LU.t('market.what.' + best), tip: LU.game.money(tip()) } : { tip: LU.game.money(tip()) } }];
    if (report) for (const l of lines) report(l.key, l.vars || null, 'warn');
    else s.fresh.push(...lines);
    LU.events.emit('market:taken', { part, where });
    LU.events.emit('news:item', { key: 'news.market.missing', vars: {}, w: 3 });
    heat(RULE.takeHeat, report);
    LU.events.emit('market:exposed', { why: 'taken', heat: s.heat });
    if (s.taken >= RULE.markTaken) mark(report);
    sync();
    return { part, where };
  }

  /** 주머니에 꽂아 두는 돈(파운드 단위로 끊는다) */
  function tip() {
    return Math.max(100, Math.round((RULE.takeTip * LU.pay.level()) / 100) * 100);
  }

  /** 거리에서 끌려갈 확률(분당) */
  function takeRate(hour) {
    const s = st();
    if (s.heat < RULE.tailAt) return 0;
    const night = hour >= 21 || hour < 5;
    if (!night && s.heat < RULE.huntAt) return 0;
    return RULE.takeRate * ((s.heat - RULE.tailAt) / (100 - RULE.tailAt)) * (night ? 1 : RULE.dayTake) * (s.marked ? 1.5 : 1);
  }

  /* ---------- 시스템 ---------- */
  const sys = LU.registerSystem({
    id: 'market',
    RULE,
    init() {
      return {
        heat: 0, file: 0, demand: 1, taken: 0, lastTaken: null, marked: false, markedDay: null,
        contract: null, paidOff: 0, collected: 0, sold: {}, earned: 0, told: [], pitched: null,
        lastSeen: null, fresh: [], log: [],
      };
    },
    onTick(minutes, ctx) {
      const V = ctx.vars;
      if (V && V.statFreeze === true) return;
      if (!started()) return;
      const b = LU.conditions.get('bloodLoss');
      if (b) {
        const x = b.severity * Math.exp(-minutes / RULE.lossTau);
        if (x < 0.05) LU.conditions.remove('bloodLoss');
        else b.severity = Math.round(x * 1000) / 1000;
      }
    },
  });

  /* ---------- 다른 시스템의 일 ---------- */
  const safe = (fn) => (e) => {
    try {
      if (!started()) return;
      fn(e || {});
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  };
  // 병원에 남는 기록: 맥박 없이 실려 왔다가 걸어 나간 환자, 이식 수술
  LU.events.on('undying:revived', safe((e) => {
    if (e.cause === 'hospital') heat(RULE.hospitalHeat);
  }));
  LU.events.on('undying:surgery', safe((e) => {
    if (e.kind === 'graft' && e.src === 'hospital') heat(RULE.surgeryHeat);
  }));
  // 연금 공단에 남은 기록: 지문으로 증명한 늙지 않는 수급자, 해마다 실태조사(연금·상속 시스템)
  LU.events.on('pension:proved', safe(() => heat(RULE.pensionHeat)));
  LU.events.on('pension:checked', safe((e) => heat(RULE.pensionCheckHeat * (e.n || 1))));
  // 신분을 바꿨다(신분 세탁 시스템): 이름을 쫓던 사람은 놓치지만, 피를 쫓던 사람은 놓치지 않는다
  LU.events.on('identity:changed', safe((e) => {
    const s = st();
    s.heat = r2(Math.max(floor(), s.heat * (e.kind === 'death' ? RULE.deathCool : RULE.washCool)));
    s.told = s.told.filter((k) => k <= stageOf(s.heat));
    sync();
  }));

  // 지하 연구소가 데려갔다(연구소 시스템): 선금 계약은 거기서 끝난다. 봉투를 받을 사람이 더는 없다
  LU.events.on('lab:taken', safe(() => {
    st().contract = null;
    sync();
  }));

  /* ---------- 정산 ---------- */
  // 시세와 추적이 식는 것(economy 단계)
  LU.settle.on('economy', (ctx) => {
    const s = st();
    // 시세: 경기에 따라 평균이 움직이는 OU 과정(빨리감기도 한 번에)
    let mu = RULE.demandMean;
    for (const p of Object.keys(RULE.phaseDemand)) if (LU.conditions.has('econ_' + p)) mu += RULE.phaseDemand[p];
    const a = Math.exp(-ctx.days / RULE.demandTau);
    const before = s.demand;
    s.demand = r2(Math.max(RULE.demandRange[0], Math.min(RULE.demandRange[1], mu + (s.demand - mu) * a + RULE.demandSigma * Math.sqrt(1 - a * a) * gauss())));
    if (before < 1.3 && s.demand >= 1.3) LU.events.emit('news:item', { key: 'news.market.boom', vars: {}, w: 2 });
    // 추적은 바닥까지 식고, 바닥 밑으로는 내려가지 않는다
    const f = floor();
    s.heat = s.heat > f ? r2(f + (s.heat - f) * Math.exp(-ctx.days / RULE.heatTau)) : f;
    s.told = s.told.filter((k) => k <= stageOf(s.heat) + 1); // 한 단계 아래로 식으면 다시 알린다
    sync();
  });

  // 사람들이 움직이는 것(npc 단계): 수집상의 제안, 계약 수금, 밤사이 집으로 찾아옴
  LU.settle.on('npc', (ctx) => {
    const s = st();
    const V = vars();
    if (V && V.statFreeze === true) return;
    for (const x of s.log) ctx.report(x.key, x.vars || null, 'warn');
    s.log = [];
    if (!isUndying() || LU.conditions.has('inLab')) return; // 지하 연구소에 갇혀 있으면 수집상도 손을 못 댄다
    const d = today();
    // 빚에 쪼들리면 수집상이 먼저 말을 건다
    if (!s.contract && pressure() >= RULE.offerAt && (s.pitched == null || d - s.pitched >= RULE.pitchEvery)) {
      s.pitched = d;
      ctx.report('market.report.pitch', { amount: LU.game.money(advanceAmount()) }, 'warn');
    }
    // 계약: 거른 주마다 한 봉 더, collectAt번이면 수금
    const C = s.contract;
    if (C) {
      while (d > C.due && C.missed < RULE.collectAt) {
        C.missed += 1;
        C.bags += 1;
        C.due += RULE.every;
        ctx.report('market.report.missed', { n: C.missed, bags: C.bags }, 'warn');
      }
      if (C.missed >= RULE.collectAt) {
        s.contract = null;
        s.collected += 1;
        LU.events.emit('market:collected', {});
        taken(V, 'collect', ctx.report);
      } else if (d === C.due - 1) ctx.report('market.report.due', { bags: C.bags }, 'warn');
    }
    // 사냥 단계: 밤사이 집으로 찾아온다
    if (s.heat >= RULE.huntAt && (s.lastTaken == null || now() - s.lastTaken >= RULE.takeGap)) {
      const p = 1 - Math.exp(-RULE.homeTake * ((s.heat - RULE.huntAt) / (100 - RULE.huntAt) + (s.marked ? 0.5 : 0)) * ctx.days);
      if (LU.rng.random() < p) taken(V, 'home', ctx.report);
    }
    sync();
  });

  LU.events.on('passage:end', () => {
    try {
      if (!started()) return;
      sync();
      const s = st();
      if (s.fresh.length) {
        LU.actions.noteNow(s.fresh.map((n) => LU.t(n.key, n.vars)), 'red');
        s.fresh = [];
      }
    } catch (e) {
      console.error('[LU] 몸값 시장 갱신 실패', e);
    }
  });

  /* ---------- 화면 ---------- */
  function demandWord(x) {
    return LU.t('market.demand.' + (x >= 1.3 ? 3 : x >= 1.05 ? 2 : x >= 0.85 ? 1 : 0));
  }

  LU.panel.row({
    id: 'market',
    icon: 'bag',
    order: 14.5,
    get() {
      if (!started()) return null;
      const s = st();
      if (s.heat < RULE.rumorAt && !s.contract && !s.marked) return null;
      const g = stageOf(s.heat);
      const desc = s.marked ? LU.t('market.stage.marked') : LU.t('market.stage.' + g);
      return { label: LU.t('market.label'), desc, level: s.marked ? 6 : [1, 3, 5, 6][g], fill: s.heat / 100 };
    },
  });

  LU.panel.add({
    id: 'market',
    icon: 'bag',
    order: 11.6, // 죽지 않는 몸 다음
    html(V, esc) {
      if (!started()) return '';
      const s = st();
      if (!isUndying() && !s.heat && !s.marked) return '';
      let h = '<h4>' + esc(LU.t('market.title')) + '</h4>';
      h += '<p class="lu-muted">' + esc(LU.t('market.demandLine', { word: demandWord(s.demand), price: LU.game.money(price('blood', 'black')) })) + '</p>';
      const g = stageOf(s.heat);
      h += '<p' + (g >= 2 || s.marked ? ' class="lu-warn"' : '') + '>' + esc(LU.t(s.marked ? 'market.stageText.marked' : 'market.stageText.' + g)) + '</p>';
      if (s.contract) h += '<p class="lu-warn">' + esc(LU.t('market.contractLine', { bags: s.contract.bags, days: Math.max(0, s.contract.due - today()), missed: s.contract.missed })) + '</p>';
      if (s.file > 0) h += '<p class="lu-muted">' + esc(LU.t('market.fileLine', { n: s.file })) + '</p>';
      if (s.taken > 0) h += '<p class="lu-muted">' + esc(LU.t('market.takenLine', { n: s.taken })) + '</p>';
      if (s.earned > 0) h += '<p class="lu-muted">' + esc(LU.t('market.earnedLine', { amount: LU.game.money(s.earned) })) + '</p>';
      return h;
    },
  });

  LU.market = {
    GOODS, ORGANS, TAKE, RULE,
    body, pressure, refusal, quality, price, heat, mark, sync, bleed, sell, advanceAmount, takeAdvance, tip, deliver, taken, takeRate, stageOf, floor,
    _sys: sys,
  };
})(globalThis.LU);
