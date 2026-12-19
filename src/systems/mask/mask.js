/* 가면·이중생활: 겉으로 멀쩡한 척하는 데 드는 비용.
 *
 * 속은 다른 시스템이 이미 망가뜨리고 있다(피로, 금단, 우울, 굶주림, 냄새, 통증, 병). 가면 시스템은 그걸
 * 남들 눈에 보이는 "티"로 읽고, 돈으로 산 가리개(약·화장·향수·보정 정장)가 그 티를 얼마나 덮는지 계산한다.
 *   티      tired 피로 · tremor 손떨림 · smell 냄새 · gloom 어두운 얼굴 · hunger 굶주림 · pain 통증 · sick 아파 보임
 *           (상태와 원본 수치에서 계산. 외형 그림은 그대로 두고 글로만 보여 준다)
 *   한계    티 합(가리개를 뺀 나머지)이 클수록 낮다. 약효가 떨어지면 그 순간 한계가 무너진다.
 *   버틸 힘  밖에 있는 동안 티만큼 닳고(0.5 + 4 × 티 / 시간), 집에서 쉬거나 자면 찬다.
 *   가면    = min(버틸 힘, 한계). 0~100.
 *   평판    "보이는 나". 가면을 쓴 채 일하고 회식·파티를 버티면 쌓인다(상태 respected: 인사평가·채용·인상·신용).
 *
 * 가면이 낮은 채로 중요한 자리에 서면 무너진다(금단 발작·구토·폭언).
 *   인사평가 면담(직업이 job:review를 보내면 그 자리에서), 회식(근무 뒤 초대, 하베스트 스트리트 펍),
 *   저택 파티(평판이 높으면 토요일 밤 초대, 다뉴브 스트리트), 그리고 근무 중(확률은 낮게).
 *   무너지면 평판이 0이 되고 낙인(disgraced)이 남는다. mask:collapse { where, kind, field, standing, rank, hard }를 보내면
 *   직업(강등·해고·경고), 사람(동료·지인 친밀도, 뒷말), 의료(발작이면 구급차 청구서), 기분(기억)이 각자 받는다.
 *
 * 가리개
 *   클리닉 약(사무실 건물 로비 → LU Clinic, 비급여 처방): 각성제·식욕억제제·항우울제·신경안정제. 진료비는 그날 한 번.
 *     각성제·신경안정제는 자주 먹으면 의존, 끊기면 금단. 각성제는 약효가 끝나면 반동. 항우울제는 닷새 넘게 먹다 끊으면 중단 증상.
 *   화장품 가게(Cosmetics Store): 컨실러·파운데이션, 향수·데오드란트(쓸 때마다 하나씩).
 *   양복점(Tailor Shop): 보정 속옷과 맞춤 정장(56일 입으면 헤짐).
 *   의료의 진통제(painkiller)·처방 항우울제(rx_antidepressant) 상태도 가리개로 친다(읽기만).
 *   나이(인생 시스템)의 속 나이 old_joint·old_heart·old_heal도 통증·피로·병색 티로 읽는다. 얼굴은 젊어도 걸음과 숨은 늙는다.
 *   손질은 집·고아원 화장실·쇼핑센터 화장실·사무실 로비 화장실에서(actions.js). */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const clamp01 = (x) => clamp(x, 0, 1);
  const round1 = (x) => Math.round(x * 10) / 10;

  // 티의 무게(가면을 깎는 정도)
  const TELLS = { tired: 1, tremor: 1.2, smell: 1.2, gloom: 0.9, hunger: 0.8, pain: 0.7, sick: 0.8 };
  // 가리개가 가리는 티와 비율. 여러 개면 곱으로 겹친다
  const COVER = {
    makeup: { tired: 0.6, sick: 0.4, gloom: 0.2 },
    perfume: { smell: 0.6 },
    suit: { hunger: 0.3, pain: 0.3 },
    stim: { tired: 1, sick: 0.3 },
    diet: { hunger: 0.85 },
    ssri: { gloom: 0.6 },
    benzo: { tremor: 0.9 },
    painkiller: { pain: 0.8 }, // 의료·몸의 진통제 상태
    rx_antidepressant: { gloom: 0.6 }, // 의료의 처방 항우울제
  };
  // 클리닉 약: 값(펜스, 물가 1), 한 봉투 알 수, 약효 시간, 의존 여부
  const DRUG = {
    stim: { price: 4500, pack: 7, hours: 8, dep: true },
    diet: { price: 3500, pack: 14, hours: 16 },
    ssri: { price: 5000, pack: 14, hours: 26 },
    benzo: { price: 4000, pack: 7, hours: 8, dep: true },
  };
  // 가게 물건
  const GOODS = {
    makeup: { price: 2800, uses: 10, hours: 12, minutes: 15 },
    perfume: { price: 1800, uses: 12, hours: 8, minutes: 2 },
    suit: { price: 18000, days: 56 },
  };
  const DRUGS = Object.keys(DRUG);
  const INJURY_RE = /^(bruise|cut|burn|sprain|concussion|fracture)_/;

  const RULE = {
    ceilAt: 2.5, // 티 합이 이만큼이면 한계 0
    drainBase: 0.5, // 밖에 있을 때 한 시간에 닳는 버틸 힘 = drainBase + drainPer × 티
    drainPer: 4,
    restPerHour: 6, // 집에서 깨어 있을 때 차는 버틸 힘
    sleepPerHour: 8,
    actingAt: 0.15, // 티가 이만큼 넘으면 밖에서 연기 중(스트레스·피로)
    consult: 3000, // 클리닉 진료비(그날 한 번)
    clinicHours: { 2: [9, 19], 3: [9, 19], 4: [9, 19], 5: [9, 19], 6: [9, 19], 7: [9, 13] }, // 요일(1 = 일) → 시간
    stimTired: -600, // 각성제 한 알이 당장 덜어 주는 피로
    crashHours: 6,
    depDecay: 4, // 복용 부담이 줄어드는 시간 상수(일)
    depSafe: 3.5, // 부담이 이만큼 넘으면 의존이 쌓인다
    depRate: 0.05,
    depAt: 0.4, // 이만큼부터 의존
    withdrawAfter: 14 * 60, // 의존 중 마지막 복용 뒤 이만큼 지나면 금단(분)
    ssriStreak: 5, // 이만큼(일) 넘게 먹다가 끊으면 중단 증상
    ssriStopHours: 48,
    benzoStress: -300,
    standingBase: 15, // 평판은 이 값을 향해 천천히 돌아간다
    standingTau: 60,
    gain: { work: 1, hoesik: 6, party: 10, promoted: 6 },
    loss: { fired: 15, convicted: 30, evicted: 10, exposed: 30, missedHoesik: 6, missedParty: 8, fake: 12, scandal: 15 },
    workAt: 55, // 이 가면 이상으로 근무하면 평판 +
    hoesikChance: 0.18, // 근무 뒤 회식 초대(직급이 높을수록 + 0.3 × 직위)
    hoesikFee: 2500,
    hoesikHours: [19, 23],
    partyAt: 50, // 평판 이 이상이면 토요일 파티 초대
    partyChance: 0.6,
    partyHours: [20, 24],
    disgraceDays: 28, // 낙인 기간 = 이 값 + 잃은 평판 / 3
    // 무너질 확률: 가면 구간별 기본값 × 자리 무게
    breakAt: [[0, 0.9], [15, 0.5], [30, 0.2], [45, 0.05]],
    where: { review: 1.1, party: 1, hoesik: 1, work: 0.35 },
    drunk: 0.08,
  };

  const E = (stat, v) => (stat.indexOf('PerHour') > 0 || stat === 'mind.mood' || stat.indexOf('career.') === 0 || stat === 'econ.creditBonus' ? { stat, add: v } : { stat, mul: v });

  LU.conditions.define({ id: 'acting', effects: [E('mind.stressPerHour', 18), E('body.tirednessPerHour', 6)] });
  LU.conditions.define({ id: 'respected', hidden: true, effects: [E('career.review', 6), E('career.hire', 0.15), E('social.impression', 1.15), E('econ.creditBonus', 40)] });
  LU.conditions.define({ id: 'disgraced', effects: [E('career.review', -15), E('career.hire', -0.35), E('social.impression', 0.55), E('mind.mood', -18), E('econ.creditBonus', -40)] });
  LU.conditions.define({ id: 'stimOn', hidden: true, effects: [E('mind.focus', 1.15), E('body.workPerf', 1.08), E('mind.stressPerHour', 4)] });
  LU.conditions.define({ id: 'stimCrash', effects: [E('body.tirednessPerHour', 70), E('mind.mood', -10), E('mind.focus', 0.8)] });
  LU.conditions.define({ id: 'stimWithdrawal', effects: [E('mind.mood', -16), E('body.tirednessPerHour', 25), E('mind.focus', 0.7), E('mind.stressPerHour', 15)] });
  LU.conditions.define({ id: 'dietOn', hidden: true, effects: [E('mind.stressPerHour', 5), E('body.healRate', 0.85), E('mind.mood', 6)] });
  LU.conditions.define({ id: 'ssriOn', hidden: true, effects: [E('mind.mood', 7), E('social.impression', 0.97)] });
  LU.conditions.define({ id: 'ssriStop', effects: [E('mind.mood', -12), E('mind.focus', 0.85)] });
  LU.conditions.define({ id: 'benzoOn', hidden: true, effects: [E('mind.stressPerHour', -20), E('mind.focus', 0.88), E('body.workPerf', 0.95)] });
  LU.conditions.define({ id: 'benzoWithdrawal', effects: [E('mind.stressPerHour', 35), E('mind.mood', -15), E('body.tirednessPerHour', 10)] });
  LU.conditions.define({ id: 'suited', hidden: true, effects: [E('social.impression', 1.05)] });

  const st = () => LU.state.sys('mask');
  const now = () => LU.clock.now();
  const today = () => LU.state.core().day;
  const started = () => LU.state.core().lastStamp != null;

  function vars(V) {
    return V || (typeof State !== 'undefined' && State.variables ? State.variables : null);
  }

  // 남의 눈이 없는 곳. 집(고아원 방·모드 집)과 고아원 안, 잠자리
  const PRIVATE = ['Bathroom', 'Kitchen', 'Orphanage', 'LU Home Bed', 'LU Home Sleep'];
  function isPrivate(passage) {
    if (!passage) return true;
    return LU.actions.isHome(passage) || PRIVATE.indexOf(passage) >= 0;
  }

  const on = (k) => {
    const s = st();
    return s.on[k] != null && s.on[k] > now();
  };
  const sev = (id) => {
    const c = LU.conditions.get(id);
    return c ? (c.severity == null ? 1 : c.severity) : 0;
  };
  const has = (id) => LU.conditions.has(id);

  /** 직위(직업 시스템의 pos_* 상태 심각도 = 직급/맨 위). 없으면 0 */
  function rankSev() {
    let r = 0;
    for (const c of LU.conditions.all()) if (c.id.indexOf('pos_') === 0) r = Math.max(r, c.severity || 0);
    return r;
  }

  /** 지금 쓰고 있는 가리개 이름 목록 */
  function covers() {
    const s = st();
    const out = [];
    for (const k of ['makeup', 'perfume', 'stim', 'diet', 'ssri', 'benzo']) if (on(k)) out.push(k);
    if (s.suit != null && s.suit > today()) out.push('suit');
    if (has('painkiller')) out.push('painkiller');
    if (has('rx_antidepressant')) out.push('rx_antidepressant');
    return out;
  }

  /** 티의 날값(0~1). 상태와 원본 수치에서 */
  function rawTells(V) {
    V = vars(V) || {};
    const fat = typeof V.tiredness === 'number' ? V.tiredness / LU.game.max('tiredness', V) : 0;
    const sr = typeof V.stress === 'number' && V.stressmax > 0 ? V.stress / V.stressmax : 0;
    let inj = 0;
    for (const c of LU.conditions.all()) if (INJURY_RE.test(c.id)) inj = Math.max(inj, 0.3 + 0.5 * (c.severity == null ? 1 : c.severity));
    return {
      tired: clamp01(Math.max((fat - 0.3) / 0.55, has('insomnia') ? 0.45 : 0, has('exhausted') ? 1 : 0, has('stimCrash') ? 0.7 : 0, has('drugCrash_boost') ? 0.7 : 0, has('feedbackBurn') ? 0.5 : 0, 0.6 * sev('bloodLoss'), 0.5 * sev('old_heart'))), // 피를 판 뒤의 빈혈, 늙은 심장의 숨참
      tremor: clamp01(Math.max(
        has('withdrawal') ? 0.6 + 0.4 * sev('withdrawal') : 0,
        has('alcWithdrawal') ? 0.5 + 0.5 * sev('alcWithdrawal') : 0, // 술 금단: 아침마다 손이 떨린다
        has('stimWithdrawal') ? 0.9 : 0, has('benzoWithdrawal') ? 1 : 0, has('stimCrash') ? 0.4 : 0,
        has('drugWithdrawal') ? 0.6 + 0.4 * sev('drugWithdrawal') : 0, has('overdosed') ? 0.7 : 0, // 거리 약 금단·과다 복용 뒤
        has('ssriStop') ? 0.3 : 0, has('dietOn') ? 0.15 : 0, (sr - 0.7) / 0.3,
        sev('scar_nerve'), // 죽지 않는 몸: 신경 손상
      )),
      smell: clamp01(Math.max(has('filthy') ? 1 : has('smelly') ? 0.3 + 0.5 * sev('smelly') : 0, 0.5 * sev('scar_liver'), 0.4 * sev('mech'), has('drunkNow') ? 0.9 : has('tipsy') ? 0.4 : 0, 0.35 * sev('alcDep'))), // 간 손상, 몸속 쇠붙이의 쇠·기름 냄새, 술 냄새(어제 마신 술도 땀으로 난다)
      gloom: clamp01(Math.max(has('depressed') ? 0.7 + 0.3 * sev('depressed') : 0, has('gloomy') ? 0.3 + 0.3 * sev('gloomy') : 0, has('depression') ? 0.5 : 0, 0.5 * sev('lonely'))),
      hunger: clamp01(Math.max(has('starving') ? 1 : 0, has('hungry') ? 0.2 + 0.5 * sev('hungry') : 0, has('malnutrition') ? 0.7 : 0, has('dehydrated') ? 0.6 : 0)),
      pain: clamp01(Math.max(inj, (typeof V.pain === 'number' ? V.pain : 0) / 100, has('chronicPain') ? 0.5 : 0, 0.7 * Math.max(sev('scar_knee'), sev('scar_spine'), sev('scar_hand')), 0.6 * sev('old_joint'))), // 늙은 관절
      sick: clamp01(Math.max(has('flu') ? 0.3 + 0.4 * sev('flu') : 0, has('pneumonia') ? 0.8 : 0, has('infection') ? 0.5 : 0, has('sepsis') ? 1 : 0, 0.5 * Math.max(sev('scar_heart'), sev('scar_lung')), has('immunoSupp') ? 0.25 : 0, 0.7 * sev('bloodLoss'), 0.3 * sev('old_heal'), 0.8 * sev('liverDisease'))), // 누렇게 뜬 간병 얼굴, 빈혈로 하얗게 뜬 얼굴, 낫지 않고 끄는 잔병
    };
  }

  /** 티와 가리개: { tells: { 티: { raw, shown, by[] } }, x(가린 뒤 티 합), ceil(한계 0~100) } */
  function read(V) {
    const raw = rawTells(V);
    const cv = covers();
    const tells = {};
    let x = 0;
    for (const k of Object.keys(TELLS)) {
      let left = 1;
      const by = [];
      for (const c of cv) {
        let h = COVER[c][k];
        if (!h) continue;
        if (c === 'perfume' && has('filthy')) h *= 0.5; // 찌든 냄새는 향수로 절반밖에 못 덮는다
        left *= 1 - h;
        by.push(c);
      }
      const shown = raw[k] * left;
      tells[k] = { raw: round1(raw[k] * 100) / 100, shown: Math.round(shown * 100) / 100, by };
      x += TELLS[k] * shown;
    }
    x = Math.round(x * 1000) / 1000;
    return { tells, x, ceil: Math.round(100 * clamp01(1 - x / RULE.ceilAt)) };
  }

  /** 지금 가면 값 */
  function value(V) {
    return Math.round(Math.min(st().stock, read(V).ceil));
  }

  /** 가면 구간: 0 멀쩡 ~ 4 무너지기 직전 */
  function band(m) {
    return m >= 70 ? 0 : m >= 45 ? 1 : m >= 25 ? 2 : m > 0 ? 3 : 4;
  }

  /** 그 자리에서 무너질 확률 */
  function breakChance(where, m, drunk) {
    let base = 0;
    for (const [at, p] of RULE.breakAt) {
      if (at === 0 ? m <= 0 : m < at) {
        base = p;
        break;
      }
    }
    return clamp01(base * (RULE.where[where] || 1) + (drunk && base > 0 ? RULE.drunk : 0));
  }

  /* ---------- 약 ---------- */
  /** 상태를 가리개·약에 맞춘다 */
  function sync() {
    const s = st();
    const T = now();
    const set = (id, active, opts) => {
      if (active) LU.conditions.apply(id, Object.assign({ severity: 1, src: 'mask' }, opts || {}));
      else if (has(id)) LU.conditions.remove(id);
    };
    set('stimOn', on('stim'));
    set('stimCrash', !on('stim') && s.crashUntil != null && s.crashUntil > T);
    set('dietOn', on('diet'));
    set('ssriOn', on('ssri'));
    set('ssriStop', !on('ssri') && s.ssriStopUntil != null && s.ssriStopUntil > T);
    set('benzoOn', on('benzo'));
    set('suited', s.suit != null && s.suit > today());
    for (const k of ['stim', 'benzo']) {
      const d = s.dep[k];
      const w = d.dep >= RULE.depAt && !on(k) && d.last != null && T - d.last >= RULE.withdrawAfter;
      set(k + 'Withdrawal', w, { severity: Math.max(0.3, d.dep) });
    }
    // 기본 평판(아무도 모르는 사람)은 아무 영향이 없다. 그 위로 쌓인 만큼만
    const up = (s.standing - RULE.standingBase) / (100 - RULE.standingBase);
    if (up >= 0.05) LU.conditions.apply('respected', { severity: clamp01(up), src: 'mask' });
    else if (has('respected')) LU.conditions.remove('respected');
  }

  /** 약 한 알을 먹는다. 가방에 없으면 false */
  function take(k, V) {
    const s = st();
    if (!DRUG[k] || !(s.bag[k] > 0)) return false;
    s.bag[k] -= 1;
    const T = now();
    if (k === 'ssri' && !on('ssri') && s.ssriSince == null) s.ssriSince = T;
    s.on[k] = T + DRUG[k].hours * 60;
    if (DRUG[k].dep) {
      s.dep[k].load = round1(s.dep[k].load + 1);
      s.dep[k].last = T;
    }
    if (k === 'stim') {
      s.crashUntil = s.on.stim + RULE.crashHours * 60;
      LU.events.emit('food:consumed', { V: vars(V), tiredness: RULE.stimTired });
    }
    if (k === 'benzo') LU.game.add('stress', RULE.benzoStress, vars(V));
    sync();
    LU.events.emit('mask:dosed', { drug: k });
    return true;
  }

  /** 화장·향수를 쓴다 */
  function apply(k) {
    const s = st();
    if (!GOODS[k] || !GOODS[k].uses || !(s.bag[k] > 0)) return false;
    s.bag[k] -= 1;
    s.on[k] = now() + GOODS[k].hours * 60;
    return true;
  }

  /** 산 것을 가방에 넣는다(값은 actions가 받는다) */
  function stock(k) {
    const s = st();
    if (DRUG[k]) s.bag[k] = (s.bag[k] || 0) + DRUG[k].pack;
    else if (k === 'suit') s.suit = Math.max(s.suit || 0, today()) + GOODS.suit.days;
    else if (GOODS[k]) s.bag[k] = (s.bag[k] || 0) + GOODS[k].uses;
    sync();
  }

  /* ---------- 평판 ---------- */
  function standing(delta) {
    const s = st();
    s.standing = round1(clamp(s.standing + delta, 0, 100));
    sync();
    return s.standing;
  }

  /* ---------- 무너짐 ---------- */
  /** 어떻게 무너지는지: 금단·떨림이면 발작, 빈속·병·술이면 구토, 아니면 폭언 */
  function kindOf(V, drunk) {
    const R = read(V).tells;
    const sr = (() => {
      V = vars(V) || {};
      return typeof V.stress === 'number' && V.stressmax > 0 ? V.stress / V.stressmax : 0;
    })();
    const withdraw = has('withdrawal') || has('stimWithdrawal') || has('benzoWithdrawal') || has('alcWithdrawal') || has('drugWithdrawal');
    const score = {
      seizure: R.tremor.raw * 1.2 + (withdraw ? 2 : 0), // 금단이면 거의 늘 발작
      vomit: R.hunger.raw + R.sick.raw + (drunk ? 0.5 : 0) + (on('diet') ? 0.3 : 0),
      outburst: R.gloom.raw + R.tired.raw * 0.6 + sr,
    };
    let best = 'outburst';
    for (const k of Object.keys(score)) if (score[k] > score[best]) best = k;
    return best;
  }

  /** 무너진다. where: review | hoesik | party | work. 돌려주는 값 { kind, lost } */
  function collapse(where, V, opts) {
    opts = opts || {};
    V = vars(V);
    const s = st();
    const kind = opts.kind || kindOf(V, opts.drunk);
    const lost = Math.round(s.standing);
    const rank = rankSev();
    s.standing = 0;
    s.stock = 0;
    s.collapses += 1;
    s.last = { day: today(), where, kind, lost };
    LU.conditions.apply('disgraced', { severity: 1, until: now() + Math.round((RULE.disgraceDays + lost / 3) * DAY), src: 'mask' });
    if (V) {
      LU.game.add('stress', 0.25 * LU.game.max('stress', V), V);
      LU.game.add('tiredness', 300, V);
    }
    sync();
    const e = { where, kind, field: s.field, standing: lost, rank, hard: lost >= 70 || rank >= 0.5 };
    LU.events.emit('mask:collapse', e);
    if (lost >= 50 || rank >= 0.4) LU.events.emit('news:item', { key: 'news.mask.' + where + '.' + kind, vars: { field: s.field ? LU.t('field.' + s.field) : LU.t('mask.someone') }, w: 2 });
    return { kind, lost };
  }

  /** 중요한 자리에서 굴린다. 무너지면 { kind, lost }, 버티면 null */
  function test(where, V, opts) {
    opts = opts || {};
    const m = value(V);
    if (LU.rng.random() < breakChance(where, m, opts.drunk)) return collapse(where, V, opts);
    return null;
  }

  const sys = LU.registerSystem({
    id: 'mask',
    RULE,
    init() {
      return {
        stock: 80, standing: RULE.standingBase, on: {}, bag: {}, suit: null,
        dep: { stim: { load: 0, dep: 0, last: null }, benzo: { load: 0, dep: 0, last: null } },
        crashUntil: null, ssriSince: null, ssriStopUntil: null, consultDay: null,
        field: null, invite: null, pending: null, collapses: 0, last: null, scene: null,
        fresh: [], log: [],
      };
    },
    onTick(minutes, ctx) {
      const s = ctx.state;
      const V = ctx.vars;
      if (V && V.statFreeze === true) return;
      if (!started()) return;
      const T = now();
      const d = minutes / DAY;
      const passage = LU.actions.passage();
      const priv = isPrivate(passage);
      // 약효가 다 됐다
      for (const k of Object.keys(s.on)) {
        if (s.on[k] > T) continue;
        if (k === 'ssri' && s.ssriSince != null) {
          if (s.on[k] - s.ssriSince >= RULE.ssriStreak * DAY) s.ssriStopUntil = s.on[k] + RULE.ssriStopHours * 60;
          s.ssriSince = null;
        }
        delete s.on[k];
        if (!priv) s.fresh.push({ key: 'mask.note.off.' + k });
      }
      // 의존: 부담이 줄고, 쌓이면 의존이 오른다
      for (const k of ['stim', 'benzo']) {
        const x = s.dep[k];
        x.load *= Math.exp(-d / RULE.depDecay);
        if (x.load > RULE.depSafe) x.dep = Math.min(1, x.dep + RULE.depRate * (x.load - RULE.depSafe) * d);
        else if (x.load < 1) x.dep = Math.max(0, x.dep - 0.03 * d);
        x.load = Math.round(x.load * 1000) / 1000;
        x.dep = Math.round(x.dep * 1000) / 1000;
      }
      sync();
      // 버틸 힘
      const sleep = Math.min(minutes, ctx.sleptMinutes || 0);
      const awakeH = (minutes - sleep) / 60;
      const R = read(V);
      if (priv) s.stock += RULE.restPerHour * awakeH;
      else s.stock -= (RULE.drainBase + RULE.drainPer * R.x) * awakeH;
      s.stock += RULE.sleepPerHour * (sleep / 60);
      s.stock = round1(clamp(s.stock, 0, 100));
      // 밖에서 티를 가리느라 연기한다
      if (!priv && awakeH > 0 && R.x >= RULE.actingAt) LU.conditions.apply('acting', { severity: clamp01(R.x / 2), src: 'mask' });
      else if (has('acting')) LU.conditions.remove('acting');
      // 방금 끝난 근무(job:worked): 근무 시간만큼 닳은 뒤에 굴린다
      if (s.pending) {
        const P = s.pending;
        s.pending = null;
        const m = value(V);
        const r = test('work', V);
        if (r) {
          s.fresh.push({ key: 'mask.collapse.' + r.kind + '.work' });
          s.fresh.push({ key: 'mask.aftermath', vars: { lost: r.lost } });
        } else {
          if (m >= RULE.workAt) standing(RULE.gain.work);
          if (m < 30) s.fresh.push({ key: 'mask.note.workHeld' });
          inviteAfterWork(P);
        }
      }
      // 놓친 초대
      const I = s.invite;
      if (I) {
        const info = LU.actions.nowInfo(V);
        if (info && (info.dayIndex > I.day || (info.dayIndex === I.day && info.hour >= I.to))) {
          s.invite = null;
          const k = I.kind === 'party' ? 'missedParty' : 'missedHoesik';
          standing(-RULE.loss[k]);
          s.log.push({ key: 'mask.report.missed.' + I.kind, level: 'warn' });
          LU.events.emit('mask:missed', { kind: I.kind });
        }
      }
    },
  });

  /** 근무 뒤 회식 초대 */
  function inviteAfterWork() {
    const s = st();
    if (s.invite || !s.field) return;
    if (LU.rng.random() >= RULE.hoesikChance + 0.3 * rankSev()) return;
    const info = LU.actions.nowInfo();
    if (!info) return;
    const day = info.hour < RULE.hoesikHours[1] - 2 ? info.dayIndex : info.dayIndex + 1;
    s.invite = { kind: 'hoesik', day, from: RULE.hoesikHours[0], to: RULE.hoesikHours[1] };
    s.fresh.push({ key: 'mask.note.invite.hoesik', vars: { from: RULE.hoesikHours[0], when: LU.t(day === info.dayIndex ? 'mask.tonight' : 'mask.tomorrow') } });
  }

  /* ---------- 다른 시스템의 일 ---------- */
  const safe = (fn) => (e) => {
    try {
      fn(e || {});
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  };
  LU.events.on('job:hired', safe((e) => (st().field = e.field)));
  LU.events.on('job:worked', safe((e) => {
    const s = st();
    s.field = e.field;
    s.pending = { hours: e.hours || 0 };
  }));
  LU.events.on('job:promoted', safe(() => standing(RULE.gain.promoted)));
  LU.events.on('job:fired', safe(() => {
    st().field = null;
    standing(-RULE.loss.fired);
  }));
  LU.events.on('job:quit', safe(() => (st().field = null)));
  LU.events.on('job:retired', safe(() => (st().field = null)));
  LU.events.on('law:convicted', safe(() => standing(-RULE.loss.convicted)));
  // 신분을 바꿨다(신분 시스템): 새 이름에는 평판도 낙인도 없다. 바닥(기본값)에서 다시 쌓는다
  LU.events.on('identity:changed', safe(() => {
    const s = st();
    s.standing = RULE.standingBase;
    s.field = null;
    s.invite = null;
    s.pending = null;
    if (has('disgraced')) LU.conditions.remove('disgraced');
    sync();
  }));
  LU.events.on('identity:exposed', safe(() => standing(-RULE.loss.exposed)));
  LU.events.on('housing:evicted', safe(() => standing(-RULE.loss.evicted)));
  // 들고 다닌 브랜드 가방이 짝퉁인 게 들켰다(아이템 시스템)
  LU.events.on('item:fakeSpotted', safe(() => standing(-RULE.loss.fake)));
  // 공연으로 이름이 난 뒤 숨긴 것이 기사로 나면 평판이 깎인다
  LU.events.on('stage:scandal', safe(() => standing(-RULE.loss.scandal)));

  // 인사평가 면담: 그 자리에서 무너지면 직업이 강등·해고한다(e.collapse, e.hard)
  LU.events.on('job:review', safe((e) => {
    const s = st();
    const V = vars();
    const m = value(V);
    const r = test('review', V);
    if (r) {
      e.collapse = true;
      e.hard = r.lost >= 70 || rankSev() >= 0.5;
      const out = Array.isArray(e.lines) ? e.lines : s.log;
      out.push({ key: 'mask.collapse.' + r.kind + '.review', level: 'warn' });
      out.push({ key: 'mask.aftermath', vars: { lost: r.lost }, level: 'warn' });
    } else if (m < 45) (Array.isArray(e.lines) ? e.lines : s.log).push({ key: 'mask.report.reviewHeld' });
  }));

  /* ---------- 정산 ---------- */
  // social 단계: 평판이 기본값으로 돌아가고, 파티 초대, 하루 요약
  LU.settle.on('social', (ctx) => {
    const s = st();
    const base = RULE.standingBase;
    if (s.standing > base) s.standing = round1(base + (s.standing - base) * Math.exp(-ctx.days / RULE.standingTau));
    // 평판이 높으면 토요일 밤 파티에 불린다
    const d = today();
    if (!s.invite && s.standing >= RULE.partyAt && !has('disgraced') && LU.clock.weekDay(d) === 7 && LU.rng.random() < RULE.partyChance) {
      s.invite = { kind: 'party', day: d, from: RULE.partyHours[0], to: RULE.partyHours[1] };
      ctx.report('mask.report.partyInvite', { from: RULE.partyHours[0] });
    }
    for (const x of s.log) ctx.report(x.key, x.vars || null, x.level || 'info');
    s.log = [];
    for (const k of ['stim', 'benzo']) if (has(k + 'Withdrawal')) ctx.report('mask.report.withdrawal.' + k, null, 'warn');
    if (has('ssriStop')) ctx.report('mask.report.ssriStop', null, 'warn');
    const m = value();
    if (m < 25) ctx.report('mask.report.cracking', null, 'warn');
    if (s.suit != null && s.suit <= d && s.suit > d - ctx.days) ctx.report('mask.report.suitWorn');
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
      console.error('[LU] 가면 갱신 실패', e);
    }
  });

  /* ---------- 장면 (회식·파티 한 화면: 모드 패시지 LU Mask Scene) ---------- */
  function sceneTitle() {
    const S = st().scene;
    return S ? LU.t(S.title) : '';
  }
  function sceneText() {
    const S = st().scene;
    if (!S) return '';
    return S.lines.map((l) => LU.t(l.key, l.vars)).join('<br><br>');
  }

  /* ---------- 화면 ---------- */
  function bandWord(m) {
    return LU.t('mask.band.' + band(m));
  }

  /** 티 하나를 글로: 얼마나 보이는지(가린 뒤)와 무엇으로 가렸는지 */
  function tellText(k, t) {
    const lv = t.raw >= 0.75 ? 2 : t.raw >= 0.4 ? 1 : 0;
    let s = LU.t('mask.tell.' + k + '.' + lv);
    if (t.by.length) s += ' · ' + LU.t(t.shown < 0.1 ? 'mask.hidden' : 'mask.partly', { by: t.by.map((c) => LU.t('mask.cover.' + c)).join('·') });
    return s;
  }

  LU.panel.row({
    id: 'mask',
    icon: 'mask',
    order: 12,
    get(V) {
      if (!started()) return null;
      const m = value(V);
      const b = band(m);
      return { label: LU.t('mask.label'), desc: bandWord(m), level: [0, 1, 3, 5, 6][b], fill: 1 - m / 100, title: LU.t('mask.label') + ': ' + m };
    },
  });

  LU.panel.add({
    id: 'mask',
    icon: 'mask',
    order: 13,
    html(V, esc) {
      if (!started()) return '';
      const s = st();
      const R = read(V);
      const m = Math.round(Math.min(s.stock, R.ceil));
      let h = '<h4>' + esc(LU.t('mask.title')) + '</h4>';
      h += '<p' + (m < 25 ? ' class="lu-warn"' : '') + '>' + esc(LU.t('mask.line', { band: bandWord(m), mask: m, standing: Math.round(s.standing) })) + '</p>';
      h += '<p class="lu-muted">' + esc(LU.t('mask.line2', { stock: Math.round(s.stock), ceil: R.ceil })) + '</p>';
      const seen = Object.keys(TELLS).filter((k) => R.tells[k].raw >= 0.15).sort((a, b) => R.tells[b].raw - R.tells[a].raw);
      if (seen.length) {
        h += '<p class="lu-muted">' + esc(LU.t('mask.seen')) + '</p><ul class="lu-conds">';
        for (const k of seen) {
          const t = R.tells[k];
          h += '<li><span class="lu-cond' + (t.shown >= 0.4 ? ' red' : '') + '">' + esc(LU.t('mask.tellName.' + k)) + '</span> <span class="lu-muted">' + esc(tellText(k, t)) + '</span></li>';
        }
        h += '</ul>';
      } else h += '<p class="lu-muted">' + esc(LU.t('mask.nothing')) + '</p>';
      // 쓰고 있는 것
      const T = now();
      const live = [];
      for (const k of Object.keys(s.on)) if (s.on[k] > T) live.push(LU.t('mask.on', { what: LU.t('mask.cover.' + k), h: Math.max(1, Math.ceil((s.on[k] - T) / 60)) }));
      if (s.suit != null && s.suit > today()) live.push(LU.t('mask.suitLeft', { days: s.suit - today() }));
      if (live.length) h += '<p class="lu-muted">' + esc(live.join(' · ')) + '</p>';
      const bag = [];
      for (const k of ['makeup', 'perfume'].concat(DRUGS)) if (s.bag[k] > 0) bag.push(LU.t('mask.bagItem.' + k, { n: s.bag[k] }));
      if (bag.length) h += '<p class="lu-muted">' + esc(LU.t('mask.bag', { list: bag.join(', ') })) + '</p>';
      for (const k of ['stim', 'benzo']) {
        if (s.dep[k].dep >= RULE.depAt) h += '<p class="lu-warn">' + esc(LU.t('mask.dep.' + k)) + '</p>';
        else if (s.dep[k].load > RULE.depSafe) h += '<p class="lu-muted">' + esc(LU.t('mask.tolerance.' + k)) + '</p>';
      }
      if (s.invite) h += '<p class="lu-warn">' + esc(LU.t('mask.invite.' + s.invite.kind, { from: s.invite.from, to: s.invite.to, when: LU.t(s.invite.day === today() ? 'mask.today' : 'mask.tomorrow') })) + '</p>';
      const D = LU.conditions.get('disgraced');
      if (D && s.last) h += '<p class="lu-warn">' + esc(LU.t('mask.disgraced', { where: LU.t('mask.where.' + s.last.where), days: Math.max(1, Math.ceil(((D.until || T) - T) / DAY)) })) + '</p>';
      return h;
    },
  });

  LU.mask = {
    TELLS, COVER, DRUG, GOODS, RULE, DRUGS,
    rawTells, read, value, band, breakChance, covers, sync, take, apply, stock, standing, collapse, test, kindOf,
    isPrivate, rankSev, sceneTitle, sceneText, inviteAfterWork, on,
    _sys: sys,
  };
})(globalThis.LU);
