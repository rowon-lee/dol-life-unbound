/* 기술 칩(사이버펑크 두 번째 묶음 18).
 *
 * 신경 포트(개조 상태 cw_port)에 학과 하나의 기술 칩을 꽂으면, 꽂혀 있는 동안 그 학과 졸업장과 과목 자격증이 있는 것으로 친다
 * (상태 chipCred part=학과 심각도 1, chipCert part=과목). 직업은 입사·진급·직위 자격에서 학업의 credential·cert와 함께 이것을 읽는다.
 * 칩은 학과마다 하나 갖고, 한 번에 하나만 꽂는다(집에서 바꿔 꽂기 5분).
 *   정식 칩(Office Lobby "기술 칩 대여", 평일 9~18시): 28일마다 대여료(학과 RULE.legal.price × 물가, 정산 economy에서 LU.pay, 못 내면 대여가 끝나 칩이 꺼짐).
 *     칩 자격으로 들어간 일터는 칩 자격자로 안다(chipLicensed: 인사평가 −4).
 *   불법 복제 칩(LU Night Market 21~4시, 현금 RULE.black.price): 한 번 사면 끝이지만 뇌가 2.5배 닳고, 하루 3%로 그날 칩이 튐(chipGlitch: 근무 점수 ×0.6·집중 −0.2, 자격도 그날 꺼짐).
 *     칩 자격으로 들어간 일터는 입사 때 10%, 근무마다 1.5%로 신경 검사에 걸림 → chip:caught { why: black } → 직업이 다음 정산에 해고(job.firedChip), 칩 압수, chipRecord 365일(채용 −0.1).
 * 칩 자격으로 들어간 일터에서 칩 자격이 7일 넘게 꺼져 있으면(뺐거나·포트가 꺼졌거나·대여가 끝남) 자격 미달로 잘림(chip:caught { why: lapsed } → job.firedChipLapse).
 * 뇌 닳음 wear 0~100: 꽂혀 켜진 날마다 정식 0.5·불법 1.25(경과 날만큼 한 번에), 안 꽂은 날 0.4씩 빠짐.
 *   40 넘으면 chipBurn(기분 −4·집중 −0.15, 35 밑이면 풀림). 80에 닿을 때마다 기억이 깎여 chipFog 심각도 +0.25(공부 효율 ×0.7·집중 −0.1, 안 돌아옴), 닳음은 60으로.
 * 이름을 바꾸면 정식 대여는 옛 이름 것이라 끝난다. 연구소에 끌려가면 칩을 모두 잃는다. 자기 씨앗 s.rng(시험은 LU.chip.rand). */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const has = (id, part) => LU.conditions.has(id, part);
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  const RULE = {
    legal: { price: 40000, every: 28, wear: 0.5, hours: [9, 18] },
    black: { price: 90000, wear: 1.25, glitch: 0.03, hire: 0.1, scan: 0.015, hours: [21, 4] },
    pricey: { health: 1.5, law: 1.5, it: 1.3 }, // 비싼 학과
    swap: 5,
    wear: { decay: 0.4, burn: 40, burnOff: 35, fog: 80, after: 60, fogStep: 0.25 },
    lapse: 7,
    record: 365,
  };

  LU.conditions.define({ id: 'chipCred', hidden: true, effects: [] });
  LU.conditions.define({ id: 'chipCert', hidden: true, effects: [] });
  LU.conditions.define({ id: 'chipLicensed', hidden: true, effects: [A('career.review', -4)] });
  LU.conditions.define({ id: 'chipBurn', effects: [A('mind.mood', -4), A('mind.focus', -0.15)] });
  LU.conditions.define({ id: 'chipFog', effects: [M('edu.studyGain', 0.7), A('mind.focus', -0.1)] });
  LU.conditions.define({ id: 'chipGlitch', effects: [M('body.workPerf', 0.6), A('mind.focus', -0.2)] });
  LU.conditions.define({ id: 'chipRecord', effects: [A('career.hire', -0.1)] });

  const st = () => LU.state.sys('chip');
  const today = () => LU.state.core().day;
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);
  const cash = (V) => {
    const VV = vars(V);
    return VV ? Math.max(0, Number(VV.money) || 0) : 0;
  };
  const inHours = (h, w) => (w[0] < w[1] ? h >= w[0] && h < w[1] : h >= w[0] || h < w[1]);
  const DEPTS = () => (LU.education && LU.education.DEPTS) || {};
  const deptOf = (field) => {
    const J = LU.careerData && LU.careerData.JOBS[field];
    return J ? J.dept : null;
  };
  /** 공부로 딴 졸업장인지(칩 말고) */
  const realDiploma = (d) => ((LU.conditions.get('credential', d) || {}).severity || 0) >= 1 - 1e-9;

  function rand() {
    if (LU.chip && LU.chip.rand) return LU.chip.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x0c41b5ad) >>> 0;
    return LU.rng._next(s);
  }

  function fresh() {
    return { rng: null, owned: {}, slot: null, wear: 0, reliant: null, off: null, glitch: null, last: null, log: [] };
  }

  /** 값: kind legal(28일 대여료, 물가) | black(현금 한 번) */
  function priceOf(dept, kind) {
    const m = RULE.pricey[dept] || 1;
    if (kind === 'legal') return Math.round(LU.pay.price(RULE.legal.price * m) / 100) * 100;
    return Math.round((RULE.black.price * m) / 100) * 100;
  }

  /** 꽂힌 칩이 지금 켜져 있나(포트·대여·튐) */
  function active() {
    const s = st();
    if (!s || !s.slot || !s.owned[s.slot]) return false;
    if (!has('cw_port') || has('inLab')) return false;
    if (s.glitch === today()) return false;
    return true;
  }

  function buyBlocked(dept, kind, V, now) {
    const s = st();
    if (!s || has('inLab')) return 'chip.why.lab';
    if (!DEPTS()[dept]) return 'chip.why.none';
    if (s.owned[dept]) return 'chip.why.owned';
    if (now) {
      if (kind === 'legal' && (now.weekDay === 1 || now.weekDay === 7 || !inHours(now.hour, RULE.legal.hours))) return 'chip.why.shopClosed';
      if (kind === 'black' && !inHours(now.hour, RULE.black.hours)) return 'chip.why.marketClosed';
    }
    const p = priceOf(dept, kind);
    if (kind === 'black' ? cash(V) < p : !LU.pay.canPay(p, vars(V))) return kind === 'black' ? 'undying.cashOnly' : 'econ.notEnough';
    return null;
  }

  /** 칩 사기·빌리기 → 비어 있으면 바로 꽂는다 */
  function buy(dept, kind, V, now) {
    const s = st();
    V = vars(V);
    if (buyBlocked(dept, kind, V, now)) return null;
    const p = priceOf(dept, kind);
    if (kind === 'black') LU.game.add('money', -p, V);
    else if (!LU.pay.charge(p, V, 'chip')) return null;
    s.owned[dept] = kind === 'legal' ? { kind, paid: today() + RULE.legal.every } : { kind };
    if (!s.slot) s.slot = dept;
    sync();
    LU.events.emit('chip:bought', { dept, kind });
    return { price: p, slotted: s.slot === dept };
  }

  /** 꽂기(dept) / 빼기(null) */
  function slot(dept) {
    const s = st();
    if (!s || has('inLab')) return false;
    if (dept != null && !s.owned[dept]) return false;
    if (s.slot === dept) return false;
    s.slot = dept;
    sync();
    return true;
  }

  /** 칩 자격 상태를 맞춘다 */
  function syncCreds() {
    const s = st();
    const on = active();
    const D = DEPTS();
    for (const d of Object.keys(D)) {
      const want = on && s.slot === d;
      if (want) {
        if (!has('chipCred', d)) LU.conditions.apply('chipCred', { part: d, severity: 1, src: 'chip' });
        for (const c of D[d].courses) if (!has('chipCert', c)) LU.conditions.apply('chipCert', { part: c, severity: 1, src: 'chip' });
      } else {
        if (has('chipCred', d)) LU.conditions.remove('chipCred', d);
        for (const c of D[d].courses) {
          // 다른 학과 칩이 같은 과목(컴퓨터 등)을 주고 있으면 남긴다
          const keep = on && s.slot && D[s.slot] && D[s.slot].courses.indexOf(c) >= 0;
          if (!keep && has('chipCert', c)) LU.conditions.remove('chipCert', c);
        }
      }
    }
  }

  function sync() {
    const s = st();
    if (!s) return;
    syncCreds();
    const lic = !!(s.reliant && s.owned[s.reliant.dept] && s.owned[s.reliant.dept].kind === 'legal');
    if (lic) LU.conditions.apply('chipLicensed', { severity: 1, src: 'chip' });
    else if (has('chipLicensed')) LU.conditions.remove('chipLicensed');
    if (s.wear > RULE.wear.burn) LU.conditions.apply('chipBurn', { severity: 1, src: 'chip' });
    else if (has('chipBurn') && s.wear < RULE.wear.burnOff) LU.conditions.remove('chipBurn');
    if (s.glitch === today()) {
      if (!has('chipGlitch')) LU.conditions.apply('chipGlitch', { severity: 1, src: 'chip', until: (today() + 1) * DAY });
    } else if (has('chipGlitch')) LU.conditions.remove('chipGlitch');
  }

  /** 들켰다: 칩을 빼앗고 기록이 남는다 */
  function caught(why) {
    const s = st();
    const r = s.reliant;
    if (why === 'black' && r && s.owned[r.dept]) {
      delete s.owned[r.dept];
      if (s.slot === r.dept) s.slot = null;
    }
    s.reliant = null;
    s.off = null;
    LU.conditions.apply('chipRecord', { severity: 1, src: 'chip', until: LU.clock.now() + RULE.record * DAY });
    LU.events.emit('chip:caught', { why, field: r ? r.field : null });
    s.log.push({ key: why === 'black' ? 'chip.report.caught' : 'chip.report.lapsed', vars: null, level: 'bad' });
    sync();
  }

  /** 뇌 닳음을 경과 날만큼 */
  function wearDays(days) {
    const s = st();
    if (!days) return;
    if (active()) {
      const k = s.owned[s.slot].kind;
      s.wear += (k === 'black' ? RULE.black.wear : RULE.legal.wear) * days;
      while (s.wear >= RULE.wear.fog) {
        const c = LU.conditions.get('chipFog');
        LU.conditions.apply('chipFog', { severity: Math.min(1, (c ? c.severity : 0) + RULE.wear.fogStep), src: 'chip' });
        s.wear -= RULE.wear.fog - RULE.wear.after;
        s.log.push({ key: 'chip.report.fog', vars: null, level: 'bad' });
        LU.events.emit('chip:fog', {});
      }
    } else s.wear = Math.max(0, s.wear - RULE.wear.decay * days);
    s.wear = Math.round(s.wear * 100) / 100;
  }

  LU.registerSystem({ id: 'chip', init: fresh });

  const safe = (f) => (e) => {
    try {
      if (!st()) return;
      f(e || {});
    } catch (err) {
      console.error('[LU] 기술 칩 처리 실패', err);
    }
  };
  LU.events.on('passage:end', safe(() => sync()));

  // 칩 자격으로 들어갔는지 적는다. 불법 칩은 입사 신경 검사에 걸릴 수 있다
  LU.events.on('job:hired', safe((e) => {
    const s = st();
    const d = deptOf(e.field);
    s.reliant = null;
    s.off = null;
    if (!d || s.slot !== d || !active() || realDiploma(d)) return sync();
    s.reliant = { field: e.field, dept: d, since: today() };
    if (s.owned[d].kind === 'black' && rand() < RULE.black.hire) caught('black');
    else sync();
  }));
  LU.events.on('job:worked', safe((e) => {
    const s = st();
    const r = s.reliant;
    if (!r || r.field !== e.field || !s.owned[r.dept] || s.owned[r.dept].kind !== 'black') return;
    if (s.slot === r.dept && rand() < RULE.black.scan) caught('black');
  }));
  const quit = safe(() => {
    st().reliant = null;
    st().off = null;
    sync();
  });
  for (const ev of ['job:quit', 'job:fired', 'job:retired']) LU.events.on(ev, quit);
  // 정식 대여는 이름에 묶여 있다
  LU.events.on('identity:changed', safe(() => {
    const s = st();
    for (const d of Object.keys(s.owned)) if (s.owned[d].kind === 'legal') delete s.owned[d];
    if (s.slot && !s.owned[s.slot]) s.slot = null;
    s.reliant = null;
    s.off = null;
    sync();
  }));
  LU.events.on('lab:taken', safe(() => {
    const s = st();
    s.owned = {};
    s.slot = null;
    s.reliant = null;
    s.off = null;
    sync();
  }));

  // 몸: 뇌 닳음, 불법 칩이 튀는 날
  LU.settle.on('body', (ctx) => {
    const s = st();
    if (!s || has('inLab')) return;
    wearDays(ctx.days);
    if (s.slot && s.owned[s.slot] && s.owned[s.slot].kind === 'black' && has('cw_port')) {
      if (rand() < RULE.black.glitch) {
        s.glitch = today();
        s.log.push({ key: 'chip.report.glitch', vars: { dept: LU.t('edu.dept.' + s.slot) }, level: 'warn' });
      }
    }
    sync();
  });
  // 일: 칩 자격으로 들어간 일터에서 자격이 꺼져 있는 날을 센다
  LU.settle.on('work', (ctx) => {
    const s = st();
    if (!s || !s.reliant) return;
    const r = s.reliant;
    const on = active() && s.slot === r.dept;
    if (on || s.glitch === today()) s.off = null; // 튄 날은 하루라 넘어간다
    else {
      if (s.off == null) s.off = today() - Math.max(0, ctx.days - 1);
      if (today() - s.off >= RULE.lapse) caught('lapsed');
      else s.log.push({ key: 'chip.report.off', vars: { days: RULE.lapse - (today() - s.off) }, level: 'warn' });
    }
  });
  // 돈: 정식 대여료
  LU.settle.on('economy', (ctx) => {
    const s = st();
    if (!s) return;
    const V = vars();
    for (const d of Object.keys(s.owned)) {
      const o = s.owned[d];
      if (o.kind !== 'legal') continue;
      let n = 0;
      while (o.paid <= today() && n < 40) {
        n += 1;
        const p = priceOf(d, 'legal');
        if (LU.pay.charge(p, V, 'chip')) o.paid += RULE.legal.every;
        else {
          delete s.owned[d];
          if (s.slot === d) s.slot = null;
          s.log.push({ key: 'chip.report.cancelled', vars: { dept: LU.t('edu.dept.' + d) }, level: 'bad' });
          break;
        }
      }
    }
    for (const l of s.log.splice(0)) ctx.report(l.key, l.vars, l.level);
    sync();
  });

  LU.chip = { RULE, priceOf, active, buyBlocked, buy, slot, sync, caught, inHours, rand: null };
})(globalThis.LU);
