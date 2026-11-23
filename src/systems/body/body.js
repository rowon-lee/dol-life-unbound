/* 신체·생리 (P1 나머지): 부위 부상(타박상·베인 상처·화상·염좌·뇌진탕·골절)과 통증, 감기, 체온의 영향.
 *
 * 원본에 이미 있는 것은 그대로 쓰고 읽기만 한다.
 *   고통   $pain (0~200). 원본이 한 분에 0.5씩 줄인다. 모드는 부상이 있으면 그만큼 "바닥"을 두고(최대 30, 진료받으면 절반),
 *          원본 고통이 크게 오르면(맞거나 넘어지는 장면, 전투) 확률로 부상을 남긴다.
 *   체온   $player.bodyTemperature (원본 Weather.BodyTemperature가 옷·날씨·젖음으로 계산). 원본이 이미
 *          피로·고통·스트레스에 영향을 준다. 모드는 그 위에 배고픔·목마름·땀(위생)·감기·기분 영향만 더한다.
 *   날씨   원본 Weather (이름, 기온, 젖음).
 *
 * 부위: 머리, 몸통, 왼팔, 오른팔, 왼다리, 오른다리. 상태 id는 "종류_부위묶음"(fracture_leg), part는 실제 부위(legL).
 * 부상은 저장할 때 { t 종류, p 부위, left 남은 치유량(분), total, care 치료, bleed 출혈 남은 분 }만 둔다(규칙 6).
 * 낫는 속도: 치료(응급처치 1.4, 전문 응급처치 1.7, 진료 2, 골절은 깁스 1 / 안 하면 0.45), 잠 1.5배,
 *            보정치 body.healRate(굶주림·탈수가 절반으로).
 * 다른 시스템과는 보정치로만 이어진다:
 *   body.labour     몸 쓰는 일 가능 정도(골절·염좌가 깎는다, 0.5 밑이면 직업이 몸 쓰는 근무를 막는다)
 *   body.workPerf   일 솜씨(근무 점수)        mind.focus  집중력        mind.mood  기분 목표
 *   need.hungerRate·need.thirstRate·need.hygieneRate  생존 수치 오르는 속도(체온)
 *   body.injuryRisk 다칠 확률 배수(탈진이 올린다)   body.illness 감기 걸릴 확률 배수(추위·젖음·불결·탈진)
 * 이벤트: job:worked({ risk, kinds, hours })를 받아 근무 중 부상을 굴린다. body:injured / body:healed { type, part, care } / body:sick / body:recovered를 보낸다.
 *        med:treat { injuries?, flu? }(의료 시스템의 진료)를 받아 치료 상태를 바꾼다. 상태 인스턴스에 care를 적어 둔다.
 *        body:aid { kind: kit | gauze | splint }(아이템 시스템의 구급상자·거즈·부목)도 받는다(actions.js).
 *   body.painFloor  다른 시스템이 거는 고통 바닥(의료: 감염·만성 통증·금단) */
(function (LU) {
  'use strict';

  const DAY = 1440;
  // 부위 → 부위 묶음(효과가 같은 곳)
  const PARTS = { head: 'head', torso: 'torso', armL: 'arm', armR: 'arm', legL: 'leg', legR: 'leg' };
  const PART_WEIGHT = { head: 1, torso: 2, armL: 1.5, armR: 1.5, legL: 1.5, legR: 1.5 };

  // 부상 종류. days = 치료 없이 나을 때까지(속도 1). pain = 막 다쳤을 때 고통 바닥. level = 상태 줄 색 단계(0~6)
  const INJURY = {
    bruise: { days: 4, pain: 6, level: 2, regions: ['head', 'torso', 'arm', 'leg'] },
    cut: { days: 6, pain: 8, level: 3, bleed: 120, regions: ['head', 'torso', 'arm', 'leg'] },
    burn: { days: 9, pain: 12, level: 3, regions: ['torso', 'arm', 'leg'] },
    sprain: { days: 14, pain: 14, level: 4, regions: ['arm', 'leg'] },
    concussion: { days: 7, pain: 10, level: 4, regions: ['head'] },
    fracture: { days: 56, pain: 24, level: 6, regions: ['torso', 'arm', 'leg'] },
  };

  // 부위 묶음별 효과(심각도 1일 때). all은 어느 부위든
  const E = (stat, v) => (stat.indexOf('PerHour') > 0 || stat === 'mind.mood' ? { stat, add: v } : { stat, mul: v });
  const EFFECTS = {
    bruise: { head: [E('mind.focus', 0.95)], torso: [E('body.tirednessPerHour', 3)], arm: [E('body.workPerf', 0.95)], leg: [E('body.moveEfficiency', 0.9)], all: [E('mind.mood', -2)] },
    cut: { head: [E('mind.focus', 0.95)], torso: [], arm: [E('body.workPerf', 0.9)], leg: [E('body.moveEfficiency', 0.9)], all: [E('mind.mood', -3)] },
    burn: { torso: [E('body.tirednessPerHour', 3)], arm: [E('body.workPerf', 0.85)], leg: [E('body.moveEfficiency', 0.9)], all: [E('mind.mood', -5)] },
    sprain: { arm: [E('body.labour', 0.3), E('body.workPerf', 0.85)], leg: [E('body.labour', 0.3), E('body.moveEfficiency', 0.6)], all: [E('mind.mood', -5)] },
    concussion: { head: [E('mind.focus', 0.7), E('body.workPerf', 0.8), E('edu.studyGain', 0.7)], all: [E('mind.mood', -6)] },
    fracture: {
      torso: [E('body.labour', 0.3), E('body.tirednessPerHour', 10), E('body.workPerf', 0.85)],
      arm: [E('body.labour', 0.1), E('body.workPerf', 0.6)],
      leg: [E('body.labour', 0.2), E('body.moveEfficiency', 0.4), E('body.workPerf', 0.85)],
      all: [E('mind.mood', -10)],
    },
  };

  const RULE = {
    maxInjuries: 8,
    painCap: 30, // 부상이 두는 고통 바닥의 최대(원본은 20부터 눈물이 고이고 40부터 흐른다)
    treatedPain: 0.5, // 진료·깁스를 받으면 고통 바닥이 이만큼으로
    splintPain: 0.8, // 부목만 대면
    painkillerMul: 0.3, // 진통제를 먹으면 바닥이 이만큼으로
    painkillerMinutes: 360,
    sleepHeal: 1.5,
    spikeMin: 15, // 원본 고통이 한 번에 이만큼 이상 올라야 부상 판정
    combatShare: 0.6, // 전투가 끝나면 전투 중 오른 고통의 이만큼으로 한 번 판정
    fluPerHour: 0.0005, // 평소 감기 걸릴 확률(시간당). body.illness 배수가 곱해진다
    fluDays: [3, 6],
    fluImmuneDays: 14,
    fluMedsSpeed: 1.6,
  };
  const CARE = { none: 1, aid: 1.4, aidPro: 1.7, clinic: 2, cast: 1, splint: 0.7 }; // splint: 집에서 만든 부목(골절만)
  const FRACTURE_UNSET = 0.45; // 깁스 안 한 골절이 낫는 속도

  /* ---------- 상태 정의 ---------- */
  for (const t of Object.keys(INJURY)) {
    for (const r of INJURY[t].regions) {
      LU.conditions.define({ id: t + '_' + r, effects: (EFFECTS[t][r] || []).concat(EFFECTS[t].all || []) });
    }
  }
  LU.conditions.define({ id: 'bleeding', effects: [E('body.tirednessPerHour', 25), E('mind.mood', -5)] });
  LU.conditions.define({
    id: 'flu',
    effects: [E('mind.focus', 0.8), E('body.workPerf', 0.85), E('body.tirednessPerHour', 8), E('edu.studyGain', 0.85), E('mind.mood', -8)],
  });
  LU.conditions.define({ id: 'painkiller', effects: [] });
  // 체온 (원본 효과 경계와 같게: 36도 밑부터 추위, 38도 위부터 더위)
  LU.conditions.define({ id: 'chilled', effects: [E('need.hungerRate', 1.3), E('body.illness', 3), E('mind.mood', -6)] });
  LU.conditions.define({ id: 'freezing', effects: [E('need.hungerRate', 1.6), E('body.illness', 6), E('mind.focus', 0.8), E('mind.mood', -15)] });
  LU.conditions.define({ id: 'warm', effects: [E('need.thirstRate', 1.5), E('need.hygieneRate', 1.8), E('mind.mood', -3)] });
  LU.conditions.define({ id: 'overheated', effects: [E('need.thirstRate', 2.2), E('need.hygieneRate', 2.5), E('mind.focus', 0.8), E('mind.mood', -12)] });
  LU.conditions.define({ id: 'soaked', effects: [E('body.illness', 1.5), E('mind.mood', -4)] });

  const st = () => LU.state.sys('body');
  const nowStamp = () => LU.clock.now();
  const sevOf = (inj) => Math.max(0, Math.min(1, inj.left / inj.total));

  function vars(V) {
    return V || (typeof State !== 'undefined' ? State.variables : null);
  }

  function pickWeighted(weights) {
    const keys = Object.keys(weights).filter((k) => weights[k] > 0);
    let sum = 0;
    for (const k of keys) sum += weights[k];
    if (!(sum > 0)) return null;
    let r = LU.rng.random() * sum;
    for (const k of keys) {
      r -= weights[k];
      if (r < 0) return k;
    }
    return keys[keys.length - 1];
  }

  function pickPart(type) {
    const regions = INJURY[type].regions;
    const w = {};
    for (const p of Object.keys(PARTS)) if (regions.indexOf(PARTS[p]) >= 0) w[p] = PART_WEIGHT[p];
    return pickWeighted(w);
  }

  function speedOf(inj) {
    if (inj.t === 'fracture') return inj.care === 'cast' ? CARE.cast : inj.care === 'splint' ? CARE.splint : FRACTURE_UNSET;
    return CARE[inj.care] || 1;
  }

  /** 부상 상태(Condition)를 저장된 부상 목록에 맞춘다 */
  function syncConditions() {
    const s = st();
    // 지금 있어야 할 (id, part) 목록
    const want = {};
    for (const inj of s.injuries) {
      const id = inj.t + '_' + PARTS[inj.p];
      const k = id + '|' + inj.p;
      want[k] = Math.max(want[k] || 0, sevOf(inj));
    }
    for (const c of LU.conditions.all().slice()) {
      if (!/_(head|torso|arm|leg)$/.test(c.id) || !INJURY[c.id.split('_')[0]]) continue;
      if (want[c.id + '|' + c.part] == null) LU.conditions.remove(c.id, c.part);
    }
    for (const k of Object.keys(want)) {
      const [id, part] = k.split('|');
      const c = LU.conditions.apply(id, { part, severity: Math.max(0.05, want[k]), src: 'body' });
      // 치료 상태를 상태 인스턴스에도 적어 둔다(의료 시스템이 진료비를 셈할 때 읽는다)
      const inj = s.injuries.find((i) => i.t + '_' + PARTS[i.p] === id && i.p === part);
      c.care = inj ? inj.care : 'none';
    }
    const bleed = s.injuries.reduce((m, i) => Math.max(m, i.bleed || 0), 0);
    if (bleed > 0) LU.conditions.apply('bleeding', { severity: Math.max(0.3, bleed / INJURY.cut.bleed), src: 'body' });
    else if (LU.conditions.has('bleeding')) LU.conditions.remove('bleeding');
    if (s.flu) LU.conditions.apply('flu', { severity: Math.max(0.3, s.flu.left / s.flu.total), src: 'body' }).care = s.flu.care;
    else if (LU.conditions.has('flu')) LU.conditions.remove('flu');
  }

  /** 다치기. type·part를 안 주면 고른다. opts.severity 0~1(남은 치유량 비율) */
  function injure(type, part, opts) {
    opts = opts || {};
    const T = INJURY[type];
    if (!T) return null;
    part = part || pickPart(type);
    if (!part || T.regions.indexOf(PARTS[part]) < 0) return null;
    const s = st();
    const total = T.days * DAY;
    const sev = opts.severity != null ? Math.max(0.05, Math.min(1, opts.severity)) : 0.6 + 0.4 * LU.rng.random();
    let inj = s.injuries.find((i) => i.t === type && i.p === part);
    if (inj) {
      // 같은 곳을 또 다치면 더 심한 쪽으로, 치료는 처음부터
      if (total * sev > inj.left) {
        inj.left = Math.round(total * sev);
        inj.care = 'none';
      }
    } else {
      inj = { t: type, p: part, left: Math.round(total * sev), total, care: 'none' };
      s.injuries.push(inj);
      if (s.injuries.length > RULE.maxInjuries) {
        // 가장 가벼운 것부터 잊는다
        s.injuries.sort((a, b) => INJURY[b.t].level * sevOf(b) - INJURY[a.t].level * sevOf(a));
        s.injuries.length = RULE.maxInjuries;
      }
    }
    if (T.bleed) inj.bleed = T.bleed;
    s.fresh.push({ t: type, p: part, src: opts.src || null });
    s.log.injured.push({ t: type, p: part });
    syncConditions();
    LU.events.emit('body:injured', { type, part, src: opts.src || null });
    return inj;
  }

  /** 원본 고통이 delta만큼 확 올랐을 때 부상 판정 */
  function rollFromPain(delta, src) {
    if (!(delta >= RULE.spikeMin)) return null;
    const p = Math.min(0.6, (delta - 10) / 120) * LU.mod.value('body.injuryRisk', 1);
    if (LU.rng.random() >= p) return null;
    const big = Math.min(1, delta / 120);
    const type = pickWeighted({ bruise: 3, cut: 1.2, sprain: 1.2 * big, concussion: 0.4 * big, fracture: 0.5 * big * big });
    return injure(type, null, { severity: 0.5 + 0.5 * Math.min(1, delta / 150) * (0.5 + 0.5 * LU.rng.random()), src: src || 'pain' });
  }

  /** 근무 중 부상: 시간당 확률 risk, 종류 가중치 kinds */
  function rollFromWork(p) {
    if (!p || !(p.risk > 0) || !p.kinds) return null;
    const chance = 1 - Math.exp(-p.risk * (p.hours || 1) * LU.mod.value('body.injuryRisk', 1));
    if (LU.rng.random() >= chance) return null;
    const type = pickWeighted(p.kinds);
    return type ? injure(type, null, { src: 'work' }) : null;
  }

  /** 감기 걸리기 */
  function catchFlu(days) {
    const s = st();
    if (s.flu) return s.flu;
    const [a, b] = RULE.fluDays;
    const d = days != null ? days : a + (b - a) * LU.rng.random();
    s.flu = { left: Math.round(d * DAY), total: Math.round(d * DAY), care: 'none' };
    s.log.sick = true;
    syncConditions();
    LU.events.emit('body:sick', {});
    return s.flu;
  }

  function sync(id, active, severity) {
    if (active) LU.conditions.apply(id, { severity: Math.max(0.2, Math.min(1, severity)), src: 'body' });
    else if (LU.conditions.has(id)) LU.conditions.remove(id);
  }

  /** 체온·젖음 상태를 원본 값에 맞춘다 */
  function syncWeather(V) {
    const w = LU.game.weather(V);
    const B = w ? w.body : 37;
    sync('freezing', B < 34.5, (34.5 - B) / 1.5);
    sync('chilled', B >= 34.5 && B < 36, (36 - B) / 1.5);
    sync('warm', B > 38 && B <= 39, (B - 38) / 1);
    sync('overheated', B > 39, (B - 39) / 2);
    sync('soaked', !!w && w.wet >= 0.4, w ? w.wet : 0);
    return w;
  }

  /** 부상이 두는 고통 바닥 */
  function painFloor() {
    const s = st();
    let f = 0;
    for (const inj of s.injuries) f += INJURY[inj.t].pain * sevOf(inj) * (inj.care === 'clinic' || inj.care === 'cast' ? RULE.treatedPain : inj.care === 'splint' ? RULE.splintPain : 1);
    // 의료 시스템의 병(감염·만성 통증·금단)이 거는 고통 바닥(보정치 body.painFloor)
    f = Math.min(RULE.painCap, f + LU.mod.value('body.painFloor', 0));
    if (LU.conditions.has('painkiller')) f *= RULE.painkillerMul;
    return Math.round(f);
  }

  /** 패시지가 끝날 때: 고통이 확 올랐으면 부상 판정, 그다음 부상 고통 바닥 */
  function onPassage(V) {
    V = vars(V);
    if (!V || V.statFreeze === true) return;
    const s = st();
    if (typeof V.pain === 'number') {
      if (s.lastPain != null) {
        const delta = V.pain - s.lastPain;
        if (V.combat === 1) {
          if (delta > 0) s.combatPain += delta;
        } else {
          if (s.combatPain > 0) {
            rollFromPain(s.combatPain * RULE.combatShare, 'combat');
            s.combatPain = 0;
          }
          if (delta > 0) rollFromPain(delta, 'pain');
        }
      }
      const floor = V.gamemode === 'soft' ? 0 : painFloor();
      if (floor > V.pain) LU.game.add('pain', floor - V.pain, V);
      s.lastPain = V.pain;
    }
    syncWeather(V);
  }

  const sys = LU.registerSystem({
    id: 'body',
    INJURY,
    RULE,
    init() {
      return { injuries: [], flu: null, immune: null, lastPain: null, combatPain: 0, fresh: [], log: { injured: [], healed: [], sick: false, recovered: false } };
    },
    onTick(minutes, ctx) {
      const s = ctx.state;
      const V = ctx.vars;
      if (V && V.statFreeze === true) return;
      const sleep = Math.min(minutes, ctx.sleptMinutes || 0);
      const heal = (minutes - sleep + sleep * RULE.sleepHeal) * LU.mod.value('body.healRate', 1);
      // 부상: 한 번에 계산 (빨리감기 대비)
      for (let i = s.injuries.length - 1; i >= 0; i--) {
        const inj = s.injuries[i];
        inj.left -= heal * speedOf(inj);
        if (inj.bleed) {
          inj.bleed -= minutes;
          if (inj.bleed <= 0) delete inj.bleed;
        }
        if (inj.left <= 0) {
          s.injuries.splice(i, 1);
          s.log.healed.push({ t: inj.t, p: inj.p });
          LU.events.emit('body:healed', { type: inj.t, part: inj.p, care: inj.care });
        } else inj.left = Math.round(inj.left);
      }
      const now = nowStamp();
      // 감기: 앓는 중이면 낫고, 아니면 확률로 걸린다
      if (s.flu) {
        s.flu.left -= heal * (s.flu.care === 'meds' ? RULE.fluMedsSpeed : 1);
        if (s.flu.left <= 0) {
          s.flu = null;
          s.immune = now + RULE.fluImmuneDays * DAY;
          s.log.recovered = true;
          LU.events.emit('body:recovered', {});
        } else s.flu.left = Math.round(s.flu.left);
      } else if (s.immune == null || now >= s.immune) {
        syncWeather(V); // 이번에 흐른 시간 동안의 체온·젖음으로
        const rate = RULE.fluPerHour * LU.mod.value('body.illness', 1);
        if (LU.rng.random() < 1 - Math.exp(-rate * (minutes / 60))) catchFlu();
      }
      syncConditions();
    },
  });

  LU.events.on('passage:end', (V) => {
    try {
      LU.conditions.expire(LU.clock.now()); // 진통제 같은 시간제 상태
      onPassage(V);
      syncConditions();
    } catch (e) {
      console.error('[LU] 몸 상태 갱신 실패', e);
    }
  });
  LU.events.on('job:worked', (p) => rollFromWork(p));
  // 거리에서 맞았다(도시: 강도). kinds = 부상 종류 가중치
  LU.events.on('city:assaulted', (p) => {
    try {
      const type = p && p.kinds ? pickWeighted(p.kinds) : null;
      if (type) injure(type, null, { src: 'assault' });
    } catch (e) {
      console.error('[LU] 폭행 부상 실패', e);
    }
  });

  // 사고로 다쳤다(아이템: 터진 증류기 등). kinds = 부상 종류 가중치, part = 부위(없으면 무작위)
  LU.events.on('body:hurt', (p) => {
    try {
      const type = p && p.kinds ? pickWeighted(p.kinds) : null;
      if (type) injure(type, p.part || null, { src: p.src || 'accident' });
    } catch (e) {
      console.error('[LU] 사고 부상 실패', e);
    }
  });

  /** 병원 진료(의료 시스템이 보낸다): 부상은 진료·깁스, 감기는 약 */
  function treat(p) {
    const s = st();
    if (p && p.injuries) {
      for (const inj of s.injuries) {
        inj.care = inj.t === 'fracture' ? 'cast' : 'clinic';
        delete inj.bleed;
      }
    }
    if (p && p.flu && s.flu) s.flu.care = 'meds';
    syncConditions();
  }
  LU.events.on('med:treat', (p) => {
    try {
      treat(p);
    } catch (e) {
      console.error('[LU] 진료 반영 실패', e);
    }
  });

  /** 화면용: "왼다리 골절" */
  function injuryName(inj) {
    return LU.t('injury.name', { part: LU.t('part.' + inj.p), type: LU.t('injury.' + inj.t) });
  }
  /** 남은 날 (올림) */
  function daysLeft(inj) {
    return Math.max(1, Math.ceil(inj.left / speedOf(inj) / DAY));
  }
  function worst() {
    const s = st();
    let best = null;
    for (const inj of s.injuries) {
      const v = INJURY[inj.t].level * (0.5 + 0.5 * sevOf(inj));
      if (!best || v > best.v) best = { inj, v };
    }
    return best;
  }

  LU.settle.on('body', (ctx) => {
    const s = LU.state.sys('body');
    for (const x of s.log.injured) ctx.report('body.report.injured', { what: injuryName(x) }, x.t === 'fracture' ? 'warn' : 'info');
    for (const x of s.log.healed) ctx.report('body.report.healed', { what: injuryName(x) });
    if (s.log.sick) ctx.report('body.report.sick', null, 'warn');
    if (s.log.recovered) ctx.report('body.report.recovered');
    // 깁스 안 한 골절은 매일 알린다
    for (const inj of s.injuries) {
      if (inj.t === 'fracture' && inj.care !== 'cast') ctx.report(inj.care === 'splint' ? 'body.report.splint' : 'body.report.unset', { what: injuryName(inj) }, 'warn');
    }
    s.log = { injured: [], healed: [], sick: false, recovered: false };
  });

  // 사이드바 줄: 몸
  LU.panel.row({
    id: 'body',
    icon: 'bone',
    order: 20,
    get() {
      const s = st();
      const w = worst();
      if (!w && !s.flu) return { label: LU.t('body.label'), desc: LU.t('body.fine'), level: 0, fill: 0 };
      let level = w ? Math.round(w.v) : 0;
      let desc = w ? injuryName(w.inj) : '';
      if (s.flu && level < 3) {
        level = 3;
        desc = LU.t('cond.flu');
      }
      const more = s.injuries.length + (s.flu ? 1 : 0) > 1;
      const all = s.injuries.map(injuryName).concat(s.flu ? [LU.t('cond.flu')] : []);
      return { label: LU.t('body.label'), desc: more ? LU.t('body.andMore', { what: desc }) : desc, level, fill: level / 6, title: all.join(', ') };
    },
  });

  // 생활 창: 몸 칸
  LU.panel.add({
    id: 'body',
    icon: 'bone',
    order: 10,
    html(V, esc) {
      const s = st();
      let h = '<h4>' + esc(LU.t('body.title')) + '</h4>';
      const w = LU.game.weather(V);
      if (w) {
        const wk = LU.mobile ? LU.mobile.weatherKey(w.name, w.snow) : null;
        h += '<p class="lu-muted">' + esc(LU.t('body.weatherLine', {
          body: w.body.toFixed(1), air: Math.round(w.air), where: LU.t(w.outside ? 'body.outside' : 'body.inside'),
          weather: wk ? LU.t(wk) : '-',
        })) + '</p>';
      }
      if (!s.injuries.length && !s.flu) return h + '<p class="lu-muted">' + esc(LU.t('body.noInjury')) + '</p>';
      h += '<ul class="lu-conds">';
      for (const inj of s.injuries) {
        const care = inj.t === 'fracture' && inj.care !== 'cast' && inj.care !== 'splint' ? 'unset' : inj.care;
        h += '<li><span class="lu-cond">' + esc(injuryName(inj)) + '</span> <span class="lu-muted">' +
          esc(LU.t('body.care.' + care) + ' · ' + LU.t('body.daysLeft', { days: daysLeft(inj) }) + (inj.bleed ? ' · ' + LU.t('cond.bleeding') : '')) + '</span></li>';
      }
      if (s.flu) {
        const d = Math.max(1, Math.ceil(s.flu.left / (s.flu.care === 'meds' ? RULE.fluMedsSpeed : 1) / DAY));
        h += '<li><span class="lu-cond">' + esc(LU.t('cond.flu')) + '</span> <span class="lu-muted">' +
          esc(LU.t(s.flu.care === 'meds' ? 'body.care.meds' : 'body.care.none') + ' · ' + LU.t('body.daysLeft', { days: d })) + '</span></li>';
      }
      return h + '</ul>';
    },
  });

  LU.body = { PARTS, INJURY, EFFECTS, RULE, CARE, treat, injure, rollFromPain, rollFromWork, catchFlu, painFloor, syncConditions, syncWeather, onPassage, injuryName, daysLeft, speedOf, sevOf, _sys: sys };
})(globalThis.LU);
