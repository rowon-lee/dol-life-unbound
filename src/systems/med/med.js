/* 의료 (P3): 병(합병증·만성병), 진단, 처방약, 진통제 의존, 진료비 청구서와 추심.
 *
 * 몸 시스템(P1)의 부상·감기는 몸이 맡고, 의료는 그 위에 얹힌다. 몸의 내부는 부르지 않는다.
 *   읽기   몸이 거는 상태(부상 cut_arm 등, flu)와 그 인스턴스의 care(치료 상태), 생존·기분 상태(starving, depressed 등).
 *   치료   이벤트 med:treat { injuries, flu } 를 보내면 몸이 치료 상태를 바꾼다.
 *
 * 병은 저절로 생기고, 대개 저절로 낫지 않는다(분위기: 바닥까지 망가지게).
 *   폐렴      감기를 약 없이 버티면, 추위·굶주림·불결이 겹치면 더 쉽게. 약 없으면 점점 나빠진다.
 *   상처 감염  치료 안 한 베인 상처·화상 + 더러운 몸. 약 없으면 나빠지다가 패혈증으로.
 *   패혈증    감염이 끝까지 가면. 피로·스트레스가 무섭게 쌓여 원본 기절로 이어진다.
 *   영양실조  굶주림이 사흘 넘게 쌓이면. 밥을 제대로 먹어야 아주 천천히 낫는다.
 *   우울증    우울한 날이 2주 넘게 쌓이면. 항우울제·상담 없이는 거의 낫지 않는다.
 *   불면증    스트레스가 닷새 넘게 높으면. 수면제나 스트레스가 내려가야 낫는다.
 *   만성 통증  골절이 깁스 없이 붙으면. 고통 바닥(body.painFloor)이 오래 남는다.
 *   외상 후 스트레스(ptsd)  원본 트라우마가 높은 날이 3주 쌓이면. 밤마다 악몽 스트레스, 트라우마 상담 없이는 거의 낫지 않는다.
 * 상담·입원·위기는 정신 치료 시스템(psych)이 맡고, 의료는 그 결과를 이벤트로 받는다:
 *   psych:therapy { kind: talk | trauma, days }  우울증·불면증(talk), 외상 후 스트레스(trauma)의 남은 날을 줄인다
 *   psych:admitted { fee, days, forced }  정신과 병동 입원비 청구서, 병 진단, 항우울제 투여, med:hospitalized { why: psych }
 *   psych:relapse  우울증이 다시 온다(진단된 채)
 *   항우울제 적응기(상태 adSide, 심각도 = 아직 안 듣는 정도) 동안은 약이 덜 듣는다.
 * 병은 진단 전에는 증상으로만 보인다. 병원 진료(검사)를 받아야 이름이 붙고 처방이 나온다.
 *
 * 처방약은 처방을 받고 약국에서 사야 듣는다. 항우울제·수면제는 다 먹으면 다시 사야 한다.
 * 진통제(약국)·마약성 진통제(처방)는 자주 먹으면 내성이 생기고 의존이 된다. 의존 중에 약이 끊기면 금단.
 *
 * 진료비는 비싸다. 돈이 없으면 외상(청구서)으로 진료를 받는다. 청구서는 14일 안에 내야 하고,
 * 늦으면 주마다 연체료 5%, 28일이 넘으면 추심(지갑에서 가져가고 신용점수를 깎는다: med:collections).
 * 원본에서 기절해 병원 침대(Hospital Bed)에서 깨면 응급 이송·입원비 청구서가 나온다.
 * 미납 진료비가 있으면 상태 medicalDebt(기분·스트레스).
 * 이벤트: med:billed, med:collections, med:diagnosed, med:hospitalized, med:sick { id } */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const E = (stat, v) => (stat.indexOf('PerHour') > 0 || stat === 'mind.mood' || stat === 'body.painFloor' ? { stat, add: v } : { stat, mul: v });

  // 병. days = 다 나을 때까지(속도 1), worsen = 약 없이 하루에 심해지는 정도, heal = 약 없이 낫는 속도, drug = 듣는 약
  const ILL = {
    pneumonia: {
      days: [14, 21], worsen: 0.08, heal: 0.25, drug: 'antibiotics', level: 5,
      effects: [E('body.tirednessPerHour', 25), E('mind.stressPerHour', 8), E('mind.focus', 0.6), E('body.labour', 0.4), E('body.workPerf', 0.6), E('edu.studyGain', 0.6), E('mind.mood', -18)],
    },
    infection: {
      days: [6, 10], worsen: 0.12, heal: 0.3, drug: 'antibiotics', level: 4, next: 'sepsis',
      effects: [E('body.tirednessPerHour', 12), E('body.healRate', 0.5), E('body.workPerf', 0.85), E('body.painFloor', 6), E('mind.mood', -10)],
    },
    sepsis: {
      days: [12, 16], worsen: 0.15, heal: 0, drug: 'antibiotics', level: 6,
      effects: [E('body.tirednessPerHour', 60), E('mind.stressPerHour', 40), E('mind.focus', 0.4), E('body.labour', 0.1), E('body.workPerf', 0.4), E('body.healRate', 0.3), E('mind.mood', -30)],
    },
    malnutrition: {
      days: [20, 30], worsen: 0, heal: 1, drug: null, level: 4,
      effects: [E('body.healRate', 0.6), E('body.illness', 1.8), E('mind.focus', 0.85), E('body.labour', 0.7), E('body.tirednessPerHour', 6), E('mind.mood', -8)],
    },
    depression: {
      days: [60, 90], worsen: 0, heal: 0.15, drug: 'antidepressant', level: 4,
      effects: [E('mind.mood', -20), E('mind.focus', 0.8), E('edu.studyGain', 0.8), E('body.workPerf', 0.85), E('body.tirednessPerHour', 6), E('social.impression', 0.9)],
    },
    insomnia: {
      days: [10, 20], worsen: 0, heal: 0.5, drug: 'sleeping', level: 3,
      effects: [E('body.tirednessPerHour', 10), E('mind.focus', 0.85), E('mind.mood', -6)],
    },
    chronicPain: {
      days: [120, 180], worsen: 0, heal: 1, drug: 'opioid', level: 3,
      effects: [E('body.painFloor', 10), E('body.workPerf', 0.9), E('body.labour', 0.8), E('mind.mood', -8)],
    },
    // 외상 후 스트레스: 약이 없다. 트라우마 상담(psych:therapy trauma)이 남은 날을 줄인다
    ptsd: {
      days: [90, 150], worsen: 0, heal: 0.05, drug: null, level: 4,
      effects: [E('mind.mood', -10), E('mind.focus', 0.85), E('mind.stressPerHour', 4), E('body.tirednessPerHour', 4), E('body.workPerf', 0.9)],
    },
  };
  // 처방약: 기본 값(펜스), 한 번 사면 듣는 날
  const DRUG = {
    antibiotics: { price: 4500, days: 10 },
    antidepressant: { price: 6000, days: 14 },
    sleeping: { price: 3500, days: 7 },
    opioid: { price: 4000, days: 7 },
  };
  // 진료비(펜스, 물가 1 기준). 실제 사설 병원 수준으로 무겁게
  const FEE = {
    consult: 6000, // 접수·진찰
    test: 15000, // 진단 안 된 병마다 검사(혈액·엑스레이)
    bruise: 4000, cut: 12000, burn: 18000, sprain: 25000, concussion: 40000, fracture: 120000,
    flu: 4000,
    intensive: 90000, // 집중 치료(수액·주사 항생제)
    emergency: 45000, // 기절해서 실려 와 하룻밤 입원
    seizure: 25000, // 사람들 앞에서 발작해 구급차로 응급실, 검사 몇 개
  };
  const OTC = { painkiller: 400, coldMeds: 600 };
  const INJURY_RE = /^(bruise|cut|burn|sprain|concussion|fracture)_/;

  const RULE = {
    billDue: 14, // 청구서 납부 기한(일)
    sepsisCollapse: 1, // 패혈증이 이만큼 심해지면 보통 몸은 쓰러져 중환자실로
    icuDays: 3, // 그때 붙는 집중 치료비 날수
    lateRate: 0.05, // 주마다 연체료(처음 청구액 기준)
    lateCap: 0.2, // 연체료 합계 상한(처음 청구액 기준). 추심으로 넘어가면 더 안 붙는다
    collectAfter: 28, // 기한이 지나고 이만큼 지나면 추심
    creditCap: 500000, // 외상 한도(미납 합계, 물가 1 기준)
    debtScale: 300000, // 미납 이만큼이면 medicalDebt 심각도 1
    // 병이 생기는 확률
    pneumoniaPerDay: 0.06, // 감기를 약 없이 버틴 날마다
    infectionPerHour: 0.004, // 치료 안 한 베인 상처·화상 하나마다(더러우면 더)
    starveHours: 72, // 굶주림 누적 이만큼이면 영양실조
    lowDays: 14, // 우울한 날 누적
    stressDays: 5, // 스트레스 높은 날 누적
    stressHigh: 0.7,
    // 진통제 내성·의존
    pkDecay: 5, // 복용 부담이 줄어드는 시간 상수(일)
    pkSafe: 3, // 부담이 이만큼 넘으면 의존이 쌓인다
    depAt: 0.5, // 의존 이만큼부터 의존 상태
    withdrawAfter: 12 * 60, // 의존 중 약이 끊기고 이만큼 지나면 금단(분)
    intensiveCut: 0.4, // 집중 치료가 줄이는 심각도
    traumaHigh: 0.35, // 원본 트라우마 비율이 이만큼 넘는 날이 쌓이면 외상 후 스트레스
    traumaDays: 21,
    nightmare: 250, // 외상 후 스트레스가 있으면 밤마다 원본 스트레스 × 심각도
    adMul: 0.4, // 항우울제가 다 들으면 우울증·불면증 효과가 이만큼으로
    wardDrug: 7, // 병동에서 나올 때 들려 보내는 항우울제(일)
    drugMul: 2.5, // 약을 먹는 동안 낫는 속도
    painkillerMinutes: 360, // 진통제 한 번이 듣는 시간(몸의 고통 바닥을 낮춘다)
  };

  for (const id of Object.keys(ILL)) LU.conditions.define({ id, hidden: true, effects: ILL[id].effects });
  LU.conditions.define({ id: 'dependence', hidden: true, effects: [] });
  LU.conditions.define({ id: 'withdrawal', effects: [E('mind.mood', -18), E('mind.stressPerHour', 25), E('body.tirednessPerHour', 10), E('mind.focus', 0.7), E('body.painFloor', 10)] });
  LU.conditions.define({ id: 'medicalDebt', effects: [E('mind.mood', -15), E('mind.stressPerHour', 10)] });
  for (const d of Object.keys(DRUG)) LU.conditions.define({ id: 'rx_' + d, hidden: true, effects: [] });

  const st = () => LU.state.sys('med');
  const today = () => LU.state.core().day;
  const now = () => LU.clock.now();
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const chance = (perDay, days) => 1 - Math.pow(1 - Math.min(1, perDay), days);

  function vars(V) {
    return V || (typeof State !== 'undefined' ? State.variables : null);
  }

  const drugOn = (d) => {
    const s = st();
    return s.drugs[d] != null && s.drugs[d] > now();
  };

  function illOf(id) {
    return st().ills.find((x) => x.id === id);
  }

  /** 항우울제가 아직 안 듣는 정도(0 = 다 듣는다, 1 = 막 먹기 시작). 정신 치료 시스템의 적응기 상태 adSide */
  function adWait() {
    const c = LU.conditions.get('adSide');
    return c ? Math.max(0, Math.min(1, c.severity || 0)) : 0;
  }

  /** 병 상태를 저장된 병 목록에 맞춘다. 약을 먹는 동안 우울증·불면증은 효과가 약해진다 */
  function sync() {
    const s = st();
    // 처방전: 진단된 병에 듣는 약을 지금 먹고 있지 않으면 약국에서 살 수 있다(반복 처방)
    s.rx = {};
    for (const x of s.ills) {
      const d = ILL[x.id].drug;
      if (x.dx && d && !drugOn(d)) s.rx[d] = true;
    }
    for (const id of Object.keys(ILL)) {
      const x = illOf(id);
      if (!x) {
        if (LU.conditions.has(id)) LU.conditions.remove(id);
        continue;
      }
      let sev = Math.max(0.15, x.sev);
      if (drugOn(ILL[id].drug) && id === 'insomnia') sev *= RULE.adMul;
      if (drugOn(ILL[id].drug) && id === 'depression') sev *= RULE.adMul + (1 - RULE.adMul) * adWait();
      const c = LU.conditions.apply(id, { severity: sev, src: 'med' });
      // 진단 전에는 기분 까닭 같은 곳에 병 이름 대신 증상으로 보인다
      if (x.dx) delete c.label;
      else c.label = 'med.symShort.' + id;
    }
    for (const d of Object.keys(DRUG)) {
      if (drugOn(d)) LU.conditions.apply('rx_' + d, { severity: 1, until: s.drugs[d], src: 'med' });
      else if (LU.conditions.has('rx_' + d)) LU.conditions.remove('rx_' + d);
    }
    // 진통제 의존·금단
    const pk = s.pk;
    if (pk.dep >= RULE.depAt) {
      LU.conditions.apply('dependence', { severity: pk.dep, src: 'med' });
      const relief = LU.conditions.has('painkiller');
      const lastDose = pk.last == null ? -Infinity : pk.last;
      if (!relief && now() - lastDose >= RULE.withdrawAfter) LU.conditions.apply('withdrawal', { severity: pk.dep, src: 'med' });
      else if (LU.conditions.has('withdrawal')) LU.conditions.remove('withdrawal');
    } else {
      if (LU.conditions.has('dependence')) LU.conditions.remove('dependence');
      if (LU.conditions.has('withdrawal')) LU.conditions.remove('withdrawal');
    }
    // 미납 진료비
    const owed = owedTotal();
    if (owed > 0) {
      const overdue = s.bills.some((b) => today() > b.due);
      LU.conditions.apply('medicalDebt', { severity: clamp01(owed / (RULE.debtScale * LU.pay.level()) + (overdue ? 0.3 : 0)), src: 'med' });
    } else if (LU.conditions.has('medicalDebt')) LU.conditions.remove('medicalDebt');
  }

  /** 병에 걸린다(이미 있으면 그대로). opts.sev 처음 심각도 */
  function fall(id, opts) {
    opts = opts || {};
    const s = st();
    const D = ILL[id];
    if (!D) return null;
    let x = illOf(id);
    if (x) return x;
    const d = opts.days != null ? opts.days : D.days[0] + (D.days[1] - D.days[0]) * LU.rng.random();
    x = { id, left: Math.round(d * DAY), total: Math.round(d * DAY), sev: opts.sev != null ? opts.sev : 0.4, dx: !!opts.dx, since: now() };
    s.ills.push(x);
    if (!opts.quiet) s.log.sick.push(id);
    sync();
    LU.events.emit('med:sick', { id });
    return x;
  }

  /** 병이 낫는다. quiet면 "나았다"고 알리지 않는다(더 나쁜 병으로 넘어갈 때) */
  function cure(id, quiet) {
    const s = st();
    const i = s.ills.findIndex((x) => x.id === id);
    if (i < 0) return;
    s.ills.splice(i, 1);
    if (!quiet) s.log.cured.push(id);
    sync();
    if (!quiet) LU.events.emit('med:cured', { id });
  }

  /* ---------- 청구서 ---------- */
  function owedTotal() {
    return st().bills.reduce((a, b) => a + b.amount, 0);
  }

  /** 청구서를 낸다(외상). amount는 이미 물가가 곱해진 값 */
  function bill(amount, why) {
    const s = st();
    amount = Math.round(amount);
    if (!(amount > 0)) return null;
    const d = today();
    const b = { n: s.nextBill++, amount, base: amount, fees: 0, why, day: d, due: d + RULE.billDue, weeks: 0, collected: false };
    s.bills.push(b);
    s.log.billed.push({ amount, why });
    sync();
    LU.events.emit('med:billed', { n: b.n, amount, why });
    return b;
  }

  // 의료 보험이 청구서 몫을 냈다: 그 청구서를 깎고 남는 돈은 e.left로 돌려준다(이미 낸 청구서면 전부)
  LU.events.on('insure:paid', (e) => {
    try {
      if (!e || !(e.amount > 0) || !st()) return;
      const b = st().bills.find((x) => x.n === e.n);
      if (!b) return;
      const cut = Math.min(b.amount, e.amount);
      b.amount -= cut;
      e.left = e.amount - cut;
      if (b.amount <= 0) st().bills.splice(st().bills.indexOf(b), 1);
      sync();
    } catch (err) {
      console.error('[LU] 보험금(의료) 실패', err);
    }
  });
  // 고지 의무 위반·보험 사기로 계약이 무효: 받은 보험금을 병원이 다시 청구한다
  LU.events.on('insure:clawback', (e) => {
    try {
      if (e && e.amount > 0) bill(e.amount, 'insureBack');
    } catch (err) {
      console.error('[LU] 보험금 반환 청구(의료) 실패', err);
    }
  });

  // 넷 침입으로 병원 청구 서버를 건드렸다: 추심 안 간 가장 큰 청구서가 절반
  LU.events.on('net:wiped', (e) => {
    try {
      if (!e || e.what !== 'bill' || !st()) return;
      const b = st().bills.filter((x) => !x.collected).sort((a, c) => c.amount - a.amount)[0];
      if (!b) return;
      b.amount = Math.round(b.amount * 0.5);
      sync();
      e.done = true;
    } catch (err) {
      console.error('[LU] 청구서 지우기(의료) 실패', err);
    }
  });

  /** 청구서 하나 내기 */
  function payBill(n, V) {
    const s = st();
    const b = s.bills.find((x) => x.n === n);
    if (!b || !LU.pay.charge(b.amount, V, 'medical')) return false;
    s.bills.splice(s.bills.indexOf(b), 1);
    sync();
    return true;
  }

  /** 외상 진료를 받아 주는지: 추심까지 간 청구서가 없고 한도 안 */
  function creditOk(extra) {
    const s = st();
    if (s.bills.some((b) => b.collected)) return false;
    return owedTotal() + (extra || 0) <= RULE.creditCap * LU.pay.level();
  }

  /* ---------- 진료비 계산 (몸 상태 읽기) ---------- */
  function needsCare(c) {
    if (INJURY_RE.test(c.id)) return c.id.indexOf('fracture_') === 0 ? c.care !== 'cast' : c.care !== 'clinic';
    if (c.id === 'flu') return c.care !== 'meds';
    return false;
  }

  /** 진료 견적: { total, items: [{ key, amount }], tests } (물가·할인 반영). 부상마다 정해진 값 */
  function quote() {
    const s = st();
    const items = [];
    for (const c of LU.conditions.all()) {
      if (!needsCare(c)) continue;
      // 정해진 값(진료 시각과 링크를 그린 시각 사이에 상처가 조금 나아도 값이 그대로다)
      const t = c.id === 'flu' ? 'flu' : c.id.split('_')[0];
      items.push({ key: t, amount: LU.pay.price(FEE[t]) });
    }
    const tests = s.ills.filter((x) => !x.dx).length;
    if (tests) items.push({ key: 'test', amount: LU.pay.price(FEE.test * tests) });
    if (!items.length) return { total: 0, items: [], tests: 0 };
    items.unshift({ key: 'consult', amount: LU.pay.price(FEE.consult) });
    return { total: items.reduce((a, x) => a + x.amount, 0), items, tests };
  }

  /** 진료: 부상 치료(몸에 맡김), 병 진단, 처방. how는 'pay' | 'bill' */
  function treat() {
    const s = st();
    let cast = false;
    for (const c of LU.conditions.all()) if (c.id.indexOf('fracture_') === 0 && c.care !== 'cast') cast = true;
    LU.events.emit('med:treat', { injuries: true, flu: true });
    const found = [];
    for (const x of s.ills) {
      if (!x.dx) {
        x.dx = true;
        found.push(x.id);
      }
    }
    if (found.length) LU.events.emit('med:diagnosed', { ids: found });
    sync();
    return { cast, found };
  }

  /** 약국에서 처방약을 산 뒤 */
  function takeDrug(d) {
    const s = st();
    s.drugs[d] = Math.max(now(), s.drugs[d] || 0) + DRUG[d].days * DAY;
    LU.events.emit('med:drug', { drug: d, until: s.drugs[d] });
    if (d === 'opioid') {
      s.pk.load += 2;
      s.pk.last = now();
      LU.conditions.apply('painkiller', { severity: 1, until: now() + RULE.painkillerMinutes, src: 'med' });
    }
    sync();
  }

  /** 진통제를 한 번 먹었다(약국 진통제) */
  function dose() {
    const s = st();
    s.pk.load += 1;
    s.pk.last = now();
    sync();
  }

  /** 집중 치료: 약이 듣는 병의 심각도를 확 줄이고 항생제를 처방·투여한다 */
  function intensive() {
    const s = st();
    for (const x of s.ills) {
      if (ILL[x.id].drug === 'antibiotics') {
        x.sev = Math.max(0.1, x.sev - RULE.intensiveCut);
        x.dx = true;
      }
    }
    s.drugs.antibiotics = Math.max(s.drugs.antibiotics || 0, now() + 3 * DAY);
    sync();
  }

  const sys = LU.registerSystem({
    id: 'med',
    ILL,
    RULE,
    init() {
      return {
        ills: [], bills: [], nextBill: 1, rx: {}, drugs: {},
        pk: { load: 0, dep: 0, last: null },
        starveH: 0, lowDays: 0, stressDays: 0, traumaDays: 0, fluDays: 0, bed: null, fresh: [],
        log: { sick: [], cured: [], worse: [], billed: [], collected: [], late: [] },
        past: [], // 버린 이름 앞으로 남은 청구서(신분 시스템)
      };
    },
    migrate(s, from) {
      if (from < 16 && !s.past) s.past = [];
      if (from < 37 && s.traumaDays == null) s.traumaDays = 0;
    },
    onTick(minutes, ctx) {
      const s = ctx.state;
      const V = ctx.vars;
      if (V && V.statFreeze === true) return;
      const h = minutes / 60;
      const d = minutes / DAY;
      // 굶주림 누적 → 영양실조
      if (LU.conditions.has('starving')) s.starveH += h;
      else if (LU.conditions.has('hungry')) s.starveH += h * 0.4;
      else s.starveH = Math.max(0, s.starveH - h * 0.5);
      if (s.starveH >= RULE.starveHours) fall('malnutrition', { sev: 0.5 });
      // 치료 안 한 상처 + 더러움 → 감염
      if (!illOf('infection') && !illOf('sepsis')) {
        const dirty = LU.conditions.has('filthy') ? 3 : LU.conditions.has('smelly') ? 1.8 : 1;
        let wounds = 0;
        for (const c of LU.conditions.all()) if (/^(cut|burn)_/.test(c.id) && (c.care == null || c.care === 'none')) wounds++;
        if (wounds && LU.rng.random() < 1 - Math.exp(-RULE.infectionPerHour * wounds * dirty * h)) fall('infection', { sev: 0.3 });
      }
      // 병의 진행: 약이 있으면 빨리 낫고, 없으면 대개 심해진다
      for (const x of s.ills.slice()) {
        const D = ILL[x.id];
        const on = D.drug && drugOn(D.drug);
        let speed = on ? RULE.drugMul : D.heal;
        if (on && x.id === 'depression') speed = D.heal + (RULE.drugMul - D.heal) * (1 - adWait());
        if (x.id === 'malnutrition') speed = LU.conditions.has('hungry') || LU.conditions.has('starving') ? 0 : 1;
        if (x.id === 'insomnia' && !on && V && typeof V.stress === 'number' && V.stressmax > 0 && V.stress / V.stressmax > 0.5) speed = 0;
        if (x.id === 'depression' && !on && (LU.conditions.has('depressed') || LU.conditions.has('gloomy'))) speed = 0;
        x.left -= minutes * speed;
        if (!on && D.worsen) {
          x.sev = Math.min(1, x.sev + D.worsen * d);
          if (x.sev >= 1 && D.next) {
            s.log.worse.push(x.id);
            cure(x.id, true);
            fall(D.next, { sev: 0.5, quiet: true });
            continue;
          }
        } else if (on) x.sev = Math.max(0.1, x.sev - 0.15 * d);
        if (x.left <= 0) cure(x.id);
        else x.left = Math.round(x.left);
      }
      // 진통제 부담·의존
      const pk = s.pk;
      pk.load *= Math.exp(-d / RULE.pkDecay);
      if (drugOn('opioid')) pk.load += 2 * d;
      if (pk.load > RULE.pkSafe) pk.dep = Math.min(1, pk.dep + 0.1 * (pk.load - RULE.pkSafe) * d);
      else if (pk.load < 1) pk.dep = Math.max(0, pk.dep - 0.05 * d);
      pk.load = Math.round(pk.load * 1000) / 1000;
      pk.dep = Math.round(pk.dep * 1000) / 1000;
      sync();
    },
  });

  /* ---------- 정산 ---------- */
  // body 단계: 하루 단위로 쌓이는 병(폐렴·우울증·불면증)
  LU.settle.on('body', (ctx) => {
    const s = st();
    const V = vars();
    const days = ctx.days;
    // 감기를 약 없이 버틴 날
    const flu = LU.conditions.get('flu');
    if (flu && flu.care !== 'meds') {
      s.fluDays += days;
      let p = RULE.pneumoniaPerDay;
      if (LU.conditions.has('freezing') || LU.conditions.has('chilled')) p *= 2.5;
      if (LU.conditions.has('starving') || illOf('malnutrition')) p *= 2;
      if (LU.conditions.has('filthy')) p *= 1.5;
      if (s.fluDays >= 3 && LU.rng.random() < chance(p, days)) fall('pneumonia', { sev: 0.35 });
    } else if (!flu) s.fluDays = 0;
    // 우울한 날
    if (LU.conditions.has('depressed')) s.lowDays += days;
    else if (LU.conditions.has('gloomy')) s.lowDays += days * 0.5;
    else s.lowDays = Math.max(0, s.lowDays - days);
    if (s.lowDays >= RULE.lowDays) fall('depression', { sev: 0.6 });
    // 스트레스 높은 날
    const sr = V && typeof V.stress === 'number' && V.stressmax > 0 ? V.stress / V.stressmax : 0;
    if (sr >= RULE.stressHigh) s.stressDays += days;
    else s.stressDays = Math.max(0, s.stressDays - days);
    if (s.stressDays >= RULE.stressDays) fall('insomnia', { sev: 0.5 });
    // 트라우마가 높은 날 → 외상 후 스트레스. 있으면 밤마다 악몽
    const tr = V && typeof V.trauma === 'number' && V.traumamax > 0 ? V.trauma / V.traumamax : 0;
    if (tr >= RULE.traumaHigh) s.traumaDays = (s.traumaDays || 0) + days;
    else s.traumaDays = Math.max(0, (s.traumaDays || 0) - days * 0.5);
    if (s.traumaDays >= RULE.traumaDays) fall('ptsd', { sev: Math.min(1, 0.3 + tr) });
    const pt = illOf('ptsd');
    if (pt && V && !LU.conditions.has('inLab')) {
      LU.game.add('stress', Math.round(RULE.nightmare * Math.max(0.15, pt.sev) * Math.min(days, 30)), V);
      if (days >= 1) ctx.report('med.report.nightmare', { what: illName('ptsd', pt.dx) }, 'warn');
    }
    // 패혈증이 끝까지 갔다: 죽지 않는 몸은 영생 시스템이 맡는다. 보통 몸은 쓰러져 구급차로 중환자실에 실려 가고,
    // 응급 이송비에 집중 치료비 icuDays일치가 붙는다(진단서가 남아 직장에는 병가가 된다)
    const sep = s.ills.find((x) => x.id === 'sepsis');
    if (sep && sep.sev >= RULE.sepsisCollapse && !LU.conditions.has('undying')) {
      cure('sepsis', true);
      for (const x of s.ills) x.dx = true;
      const amount = LU.pay.price(FEE.emergency + FEE.intensive * RULE.icuDays);
      bill(amount, 'intensive');
      ctx.report('med.report.icu', { amount: LU.game.money(amount) }, 'bad');
      LU.events.emit('med:hospitalized', { why: 'sepsis' });
    }
    // 요약
    for (const id of s.log.sick) ctx.report('med.report.sick.' + id, null, 'warn');
    for (const id of s.log.worse) ctx.report('med.report.worse.' + id, null, 'warn');
    for (const id of s.log.cured) ctx.report('med.report.cured', { what: illName(id, true) });
    for (const x of s.ills) {
      const D = ILL[x.id];
      if (D.drug && !drugOn(D.drug) && D.worsen && x.sev >= 0.6) ctx.report('med.report.getting', { what: illName(x.id, x.dx) }, 'warn');
    }
    if (s.pk.dep >= RULE.depAt && LU.conditions.has('withdrawal')) ctx.report('med.report.withdrawal', null, 'warn');
    s.log.sick = [];
    s.log.cured = [];
    s.log.worse = [];
    sync();
  });

  // economy 단계: 청구서 연체료·추심
  LU.settle.on('economy', (ctx) => {
    const s = st();
    const d = today();
    const V = vars();
    for (const x of s.log.billed) ctx.report('med.report.billed', { amount: LU.game.money(x.amount), why: LU.t('med.why.' + x.why) }, 'warn');
    s.log.billed = [];
    for (const b of s.bills.slice()) {
      if (d <= b.due) continue;
      // 기한이 지난 주마다 연체료 (한 번에 계산)
      // 연체료는 처음 청구액의 lateRate씩(복리 아님), 추심으로 넘어가면 더 붙지 않는다(합계 최대 lateCap)
      const weeks = Math.floor((d - b.due - 1) / 7) + 1;
      if (weeks > b.weeks) {
        if (b.base == null) b.base = b.amount;
        const n = weeks - b.weeks;
        const room = Math.max(0, Math.round(b.base * RULE.lateCap) - (b.fees || 0));
        const fee = b.collected ? 0 : Math.min(room, Math.round(b.base * RULE.lateRate * n));
        b.amount += fee;
        b.fees = (b.fees || 0) + fee;
        b.weeks = weeks;
        if (fee > 0) ctx.report('med.report.late', { n: b.n, amount: LU.game.money(b.amount) }, 'warn');
      }
      // 추심: 기한 + 28일부터, 그 뒤로는 주마다 지갑에서 가져간다
      if (d - b.due >= RULE.collectAfter) {
        const first = !b.collected;
        const take = V ? Math.min(b.amount, Math.floor(LU.game.get('money', V))) : 0;
        if (first || weeks > (b.taken || 0)) {
          b.taken = weeks;
          if (take > 0 && LU.pay.charge(take, V, 'medical')) b.amount -= take;
          if (first) {
            b.collected = true;
            LU.events.emit('med:collections', { amount: b.amount + take });
          }
          ctx.report(first ? 'med.report.collections' : 'med.report.garnish', { n: b.n, take: LU.game.money(take), amount: LU.game.money(b.amount) }, 'warn');
        }
        if (b.amount <= 0) s.bills.splice(s.bills.indexOf(b), 1);
      }
    }
    sync();
  });

  // 개인파산(빚 시스템): 남은 청구서를 갚을 빚으로 알리고, 면책되면 지운다
  LU.events.on('debt:tally', (q) => {
    try {
      const n = owedTotal();
      if (q && n > 0) q.claims.push({ creditor: 'med', amount: n });
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  LU.events.on('debt:discharged', () => {
    try {
      st().bills = [];
      sync();
    } catch (err) {
      console.error('[LU] 파산 면책(의료) 실패', err);
    }
  });
  // 판결로 압류한 돈이 병원 청구서로 들어온다(법률 시스템). 오래된 청구서부터, 실제로 갚은 만큼 e.applied에 더한다
  LU.events.on('law:paid', (e) => {
    try {
      if (!e || e.creditor !== 'med') return;
      const s = st();
      let left = Math.round(e.amount || 0);
      for (const b of s.bills.slice()) {
        if (left <= 0) break;
        const n = Math.min(left, b.amount);
        b.amount -= n;
        left -= n;
        e.applied = (e.applied || 0) + n;
        if (b.amount <= 0) s.bills.splice(s.bills.indexOf(b), 1);
      }
      sync();
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });

  /* ---------- 원본 병원 침대: 기절해서 실려 오면 응급 청구서 ---------- */
  function onPassage(V, passage) {
    const s = st();
    if (passage === 'Hospital Bed' && (s.bed == null || now() - s.bed > 6 * 60)) {
      s.bed = now();
      const tests = s.ills.filter((x) => !x.dx).length;
      const amount = LU.pay.price(FEE.emergency + FEE.test * tests);
      for (const x of s.ills) x.dx = true; // 입원하면서 검사를 다 했다
      bill(amount, 'emergency');
      s.fresh = (s.fresh || []).concat([{ key: 'med.note.emergency', vars: { amount: LU.game.money(amount) } }]);
      LU.events.emit('med:hospitalized', {});
    }
  }

  LU.events.on('passage:end', (V) => {
    try {
      onPassage(V, LU.actions.passage());
      sync();
      const s = st();
      if (s.fresh && s.fresh.length) {
        LU.actions.noteNow(s.fresh.map((n) => LU.t(n.key, n.vars)), 'red');
        s.fresh = [];
      }
    } catch (e) {
      console.error('[LU] 의료 상태 갱신 실패', e);
    }
  });
  /* ---------- 정신 치료(psych) ---------- */
  LU.events.on('psych:therapy', (e) => {
    try {
      const n = Math.max(0, (e && e.days) || 0) * DAY;
      const ids = e && e.kind === 'trauma' ? ['ptsd'] : ['depression', 'insomnia'];
      for (const id of ids) {
        const x = illOf(id);
        if (!x) continue;
        x.left = Math.max(0, x.left - (id === 'insomnia' ? n / 2 : n));
        if (id === 'depression') st().lowDays = Math.max(0, st().lowDays - n / DAY);
        if (x.left <= 0) cure(id);
      }
      sync();
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 기억 지우기: 외상 기억을 지우면 외상 후 스트레스의 남은 날이 지운 양만큼 준다(넉 달 기준)
  LU.events.on('wipe:done', (e) => {
    try {
      if (!e || e.kind !== 'trauma') return;
      const x = illOf('ptsd');
      if (!x) return;
      x.left = Math.max(0, x.left - (e.cut || 0) * 120 * DAY);
      if (x.left <= 0) cure('ptsd');
      sync();
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  LU.events.on('psych:admitted', (e) => {
    try {
      const s = st();
      if (e && e.fee > 0) bill(e.fee, e.forced ? 'psychHold' : 'psych');
      for (const x of s.ills) x.dx = true; // 병동에서 검사를 다 했다
      const dep = illOf('depression');
      if (dep) dep.left = Math.max(DAY, dep.left - ((e && e.days) || 0) * 2 * DAY);
      if (illOf('insomnia')) cure('insomnia');
      s.lowDays = 0;
      if (dep || LU.conditions.has('crisisSigns')) {
        s.drugs.antidepressant = Math.max(s.drugs.antidepressant || 0, now() + (((e && e.days) || 0) + RULE.wardDrug) * DAY);
        LU.events.emit('med:drug', { drug: 'antidepressant', until: s.drugs.antidepressant });
      }
      sync();
      LU.events.emit('med:hospitalized', { why: 'psych' });
    } catch (err) {
      console.error('[LU] 정신과 입원(의료) 실패', err);
    }
  });
  LU.events.on('psych:relapse', () => {
    try {
      const x = fall('depression', { sev: 0.5, dx: true });
      if (x) x.dx = true; // 이미 다시 와 있었다면 그 병에 진단이 붙는다
      sync();
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });

  // 사람들 앞에서 발작했다(가면 시스템): 누군가 구급차를 불렀고, 청구서는 본인에게 온다
  LU.events.on('mask:collapse', (e) => {
    try {
      if (e && e.kind === 'seizure') bill(LU.pay.price(FEE.seizure), 'seizure');
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 술(술 시스템): 금단 발작은 구급차, 진전섬망·간부전은 응급 이송에 집중 치료 며칠, 해독 입원은 입원비
  LU.events.on('drink:seizure', () => {
    try {
      bill(LU.pay.price(FEE.seizure), 'seizure');
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  LU.events.on('drink:emergency', (e) => {
    try {
      bill(LU.pay.price(FEE.emergency + FEE.intensive * ((e && e.days) || 1)), e && e.why === 'liver' ? 'liver' : 'alcohol');
      LU.events.emit('med:hospitalized', { why: 'alcohol' });
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 호흡 부전(공기와 물): 응급 + 집중 치료
  LU.events.on('air:emergency', (e) => {
    try {
      bill(LU.pay.price(FEE.emergency + FEE.intensive * ((e && e.days) || 1)), 'lung');
      LU.events.emit('med:hospitalized', { why: 'lung' });
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 임상시험 심한 부작용(임상시험): 동의서대로 회사는 안 낸다. 응급 + 집중 치료
  LU.events.on('trial:emergency', (e) => {
    try {
      bill(LU.pay.price(FEE.emergency + FEE.intensive * ((e && e.days) || 1)), 'trial');
      LU.events.emit('med:hospitalized', { why: 'trial' });
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  LU.events.on('drink:detox', (e) => {
    try {
      if (e && e.fee > 0) bill(e.fee, 'detox');
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 치명상(응급 구조 시스템): 구조·이송·수술·집중 치료 청구서(구독이 낸 몫은 빼고), 약관 위반 청구.
  // 실려 오면 검사를 다 하고 부상은 진료·깁스. 심장이 멎었다 돌아왔으면 critical, 아니면 wound로 입원을 알린다
  LU.events.on('backup:billed', (e) => {
    try {
      if (e && e.amount > 0) bill(e.amount, 'backup');
      LU.events.emit('med:hospitalized', { why: 'backup' });
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  LU.events.on('rescue:billed', (e) => {
    try {
      if (e && e.amount > 0) bill(e.amount, e.why === 'clawback' ? 'clawback' : 'rescue');
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  LU.events.on('rescue:admitted', (e) => {
    try {
      const s = st();
      for (const x of s.ills) x.dx = true;
      s.bed = now();
      sync();
      LU.events.emit('med:treat', { injuries: true, flu: true });
      LU.events.emit('med:hospitalized', { why: e && e.flat ? 'critical' : 'wound' });
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 죽지 않는 몸이 패혈증 끝에서 다시 깨어났다(영생 시스템): 피가 한 번 멎고 나니 균도 같이 죽었다
  LU.events.on('undying:revived', (e) => {
    try {
      if (e && e.cause === 'sepsis' && illOf('sepsis')) cure('sepsis', true);
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 신분을 바꿨다(신분 시스템): 청구서는 옛 이름 앞으로 남는다. 들키면 기한을 넘긴 채 돌아온다(추심까지 갔던 건 그대로)
  LU.events.on('identity:changed', (e) => {
    try {
      const s = st();
      if (!s.past) s.past = [];
      const gen = ((e && e.gen) || 1) - 1;
      for (const b of s.bills) b.gen = gen; // 어느 이름 앞으로 남은 청구서인지(상속 정산)
      s.past = s.past.concat(s.bills);
      s.bills = [];
      sync();
    } catch (err) {
      console.error('[LU] 신분 바꾸기(의료) 실패', err);
    }
  });
  LU.events.on('identity:exposed', () => {
    try {
      const s = st();
      s.bills = s.bills.concat(s.past || []);
      s.past = [];
      sync();
    } catch (err) {
      console.error('[LU] 신분 들킴(의료) 실패', err);
    }
  });
  // 상속(연금·상속 시스템): 옛 이름의 상속 재산에서 그 이름 앞 청구서부터 갚는다
  LU.events.on('estate:open', (e) => {
    try {
      const n = (st().past || []).filter((b) => b.gen === e.gen).reduce((a, b) => a + b.amount, 0);
      if (n > 0) e.claims.push({ creditor: 'med', amount: n });
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  LU.events.on('estate:paid', (e) => {
    try {
      if (!e || e.creditor !== 'med') return;
      const s = st();
      let left = Math.round(e.amount || 0);
      for (const b of s.past || []) {
        if (b.gen !== e.gen || left <= 0) continue;
        const pay = Math.min(left, b.amount);
        b.amount -= pay;
        left -= pay;
      }
      s.past = (s.past || []).filter((b) => b.amount > 0);
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 이식·기계 부품 수술 자리, 썩은 이식 장기, 부서진 부품 자리가 곪는다(영생 시스템)
  LU.events.on('undying:surgery', (e) => {
    try {
      if (e && e.infect) fall('infection', { sev: e.kind === 'rot' || e.kind === 'break' ? 0.55 : 0.35 });
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 개조 수술(개조 시스템): 암시장은 자주 곪는다
  LU.events.on('cyber:surgery', (e) => {
    try {
      if (e && e.infect) fall('infection', { sev: 0.35 });
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 고철장에서 녹슨 쇠에 베임(고철장 시스템)
  LU.events.on('scrap:cut', (e) => {
    try {
      if (e && e.infect) fall('infection', { sev: 0.3 });
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 얼굴 고치기 수술(얼굴 고치기 시스템): 뒷골목은 자주 곪는다
  LU.events.on('sculpt:done', (e) => {
    try {
      if (e && e.infect) fall('infection', { sev: 0.35 });
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 깁스 없이 붙은 골절은 만성 통증이 된다
  LU.events.on('body:healed', (p) => {
    try {
      if (p && p.type === 'fracture' && p.care !== 'cast') fall('chronicPain', { sev: 0.8, dx: false });
    } catch (e) {
      /* 상태가 아직 없음 */
    }
  });

  /* ---------- 화면 ---------- */
  /** 진단됐으면 병 이름, 아니면 증상 */
  function illName(id, dx) {
    return LU.t((dx ? 'med.ill.' : 'med.sym.') + id);
  }
  function sevWord(x) {
    return LU.t('med.sev.' + (x.sev >= 0.75 ? 3 : x.sev >= 0.5 ? 2 : x.sev >= 0.25 ? 1 : 0));
  }

  LU.panel.row({
    id: 'med',
    icon: 'thermo',
    order: 22,
    get() {
      const s = st();
      const owed = owedTotal();
      if (!s.ills.length && !owed && !LU.conditions.has('withdrawal')) return null;
      let worst = null;
      for (const x of s.ills) {
        const v = ILL[x.id].level * (0.6 + 0.4 * x.sev);
        if (!worst || v > worst.v) worst = { x, v };
      }
      if (LU.conditions.has('withdrawal') && (!worst || worst.v < 5)) {
        return { label: LU.t('med.label'), desc: LU.t('cond.withdrawal'), level: 5, fill: 5 / 6 };
      }
      if (worst) {
        const lv = Math.min(6, Math.round(worst.v));
        const all = s.ills.map((x) => illName(x.id, x.dx));
        const short = (x) => LU.t((x.dx ? 'med.ill.' : 'med.symShort.') + x.id);
        return { label: LU.t('med.label'), desc: short(worst.x) + (s.ills.length > 1 ? LU.t('med.andMore') : ''), level: lv, fill: lv / 6, title: all.join(', ') };
      }
      const overdue = s.bills.some((b) => today() > b.due);
      return { label: LU.t('med.label'), desc: LU.t('med.owed', { amount: LU.game.money(owed) }), level: overdue ? 5 : 3, fill: overdue ? 5 / 6 : 0.5 };
    },
  });

  LU.panel.add({
    id: 'med',
    icon: 'cross',
    order: 11,
    html(V, esc) {
      const s = st();
      const lines = [];
      for (const x of s.ills) {
        const D = ILL[x.id];
        let care;
        if (!x.dx) care = LU.t('med.undiagnosed');
        else if (D.drug && drugOn(D.drug)) care = LU.t('med.onDrug', { drug: LU.t('med.drug.' + D.drug) });
        else if (D.drug && s.rx[D.drug]) care = LU.t('med.rxWaiting', { drug: LU.t('med.drug.' + D.drug) });
        else care = LU.t(D.drug ? 'med.noDrug' : 'med.selfCare.' + x.id);
        lines.push('<li><span class="lu-cond">' + esc(illName(x.id, x.dx)) + '</span> <span class="lu-muted">' + esc(sevWord(x) + ' · ' + care) + '</span></li>');
      }
      if (s.pk.dep >= RULE.depAt) lines.push('<li><span class="lu-cond">' + esc(LU.t('cond.dependence')) + '</span> <span class="lu-muted">' + esc(LU.t(LU.conditions.has('withdrawal') ? 'med.depWithdrawal' : 'med.depOk')) + '</span></li>');
      else if (s.pk.load > RULE.pkSafe) lines.push('<li><span class="lu-muted">' + esc(LU.t('med.tolerance')) + '</span></li>');
      // 청구서는 종이 쪽지 모양(lu-doc). 연체·추심이면 도장이 찍힌다
      const slips = s.bills.map((b) => {
        const late = today() > b.due;
        const stamp = b.collected ? LU.t('med.billCollected') : late ? LU.t('med.billLate', { days: today() - b.due }) : '';
        return '<div class="lu-doc' + (late || b.collected ? ' lu-doc-late' : '') + '">' + LU.art.icon('bill') +
          '<span class="lu-cond' + (late ? ' red' : '') + '">' + esc(LU.t('med.billLine', { n: b.n, amount: LU.game.money(b.amount), why: LU.t('med.why.' + b.why) })) + '</span>' +
          (stamp ? '<b class="lu-stamp">' + esc(stamp) + '</b>' : '<span class="lu-muted">' + esc(LU.t('med.billDue', { days: b.due - today() })) + '</span>') + '</div>';
      });
      if (!lines.length && !slips.length) return '';
      return '<h4>' + esc(LU.t('med.title')) + '</h4>' + (lines.length ? '<ul class="lu-conds">' + lines.join('') + '</ul>' : '') + slips.join('');
    },
  });

  LU.med = { ILL, DRUG, FEE, OTC, RULE, fall, cure, bill, payBill, owedTotal, creditOk, quote, treat, takeDrug, dose, intensive, drugOn, illName, sync, onPassage, _sys: sys };
})(globalThis.LU);
