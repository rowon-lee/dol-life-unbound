/* 인생 장기 진행: 안 늙는 얼굴로 나이 들기 (P5).
 *
 * 그림과 묘사는 끝까지 젊다(사용자 결정: 몸은 계속 안 늙는다). 나이는 숫자로만 흐르고, 그 숫자가 만드는 비용을 여기서 계산한다.
 *
 * 속 나이 (old_<부위>)
 *   죽지 않는 몸이 아니면 겉은 그대로인 채 속만 늙는다. 부위마다 시작 나이(onset)를 세이브마다 한 번 굴려 두고,
 *   심각도 = (나이 − 시작 나이) / 기간. 나이에서 바로 계산하니 빨리감기에도 맞다(규칙 5). 줄지 않는다.
 *   죽지 않는 몸이 되면 그때 나이(stopAt)에서 멈춘다. 그 뒤로 닳는 건 죽지 않는 몸 시스템의 몫이다.
 *   겉이 젊어서 남들이 알아주지 않는다: 몸 쓰는 일터에서는 가장 무거운 짐이 오고(strain: 근무 뒤 피로·고통),
 *   가면은 관절·심장·회복력을 통증·피로·병색 티로 읽는다.
 *
 * 서류와 얼굴 (ageDoubt)
 *   서류 나이(보정치 life.age: 신분 시스템의 paperAge가 깎은 값) − 얼굴 나이(FACE)가 벌어질수록 의심을 산다.
 *   채용(career.hire)·신용(econ.creditBonus)·인상·단속(law.heat)이 깎이고, 서류를 내미는 자리마다 다시 확인당한다:
 *     입사(job:hired)·계좌(bank:opened) 확인 수수료, 입원(med:hospitalized) 접수 지연, 거리 신원 확인(정산, law.heat).
 *   그때마다 life:doubted { where }를 보낸다(신분 시스템이 위조 서류면 한 번 더 굴린다, 기분이 기억한다).
 *
 * 다른 시스템에 알리는 것: 상태 old_*, ageDoubt, realAge(숨김, 보정치 life.realAge = 진짜 나이. 사람 시스템이 동년배를 센다),
 *   이벤트 life:doubted { where }, life:strain, life:aged { part, level }. 받는 것: job:worked, job:hired, bank:opened,
 *   med:hospitalized, social:peerDied(먼저 간 동년배 수). */
(function (LU) {
  'use strict';

  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const chance = (p, days) => 1 - Math.pow(1 - clamp01(p), days);
  const E = (stat, v) => (stat.indexOf('PerHour') > 0 || stat === 'mind.mood' || stat === 'body.painFloor' ? { stat, add: v } : { stat, mul: v });

  const FACE = 20; // 얼굴 나이. 그림은 이 언저리에서 멈춰 있다

  // 속 나이: 시작 나이 범위, 끝까지 가는 데 걸리는 해. 화면 순서
  const OLD = {
    heal: { onset: [30, 40], span: 40, effects: [E('body.healRate', 0.45), E('body.illness', 1.8)] },
    eye: { onset: [40, 48], span: 30, effects: [E('mind.focus', 0.8), E('body.workPerf', 0.9), E('edu.studyGain', 0.8)] },
    joint: { onset: [38, 52], span: 35, effects: [E('body.labour', 0.5), E('body.moveEfficiency', 0.75), E('body.injuryRisk', 1.7), E('body.painFloor', 10)] },
    heart: { onset: [45, 60], span: 30, effects: [E('body.tirednessPerHour', 16), E('body.labour', 0.6), E('mind.stressPerHour', 4)] },
    ear: { onset: [50, 65], span: 30, effects: [E('social.impression', 0.85), E('body.workPerf', 0.93)] },
    mind: { onset: [62, 78], span: 25, effects: [E('mind.focus', 0.6), E('edu.studyGain', 0.5), E('mind.mood', -8)] },
  };
  const PARTS = Object.keys(OLD);

  const RULE = {
    showAt: 0.05, // 이 심각도부터 상태가 보인다(그 밑은 효과가 화면에서 ×1.00으로 보인다)
    halfAt: 0.5, // 두 번째 알림
    doubt: { from: 12, span: 38 }, // 서류 − 얼굴이 from살 넘게 벌어지면 의심, from + span이면 꽉 참
    hire: 0.6, // 입사·계좌 때 다시 확인당할 확률(의심 1 기준)
    bank: 0.6,
    hospital: 0.5,
    police: 0.01, // 하루에 거리에서 신원 확인 당할 확률(의심 1, law.heat 1 기준)
    fee: 1500, // 서류 확인 수수료(펜스, 물가 1): 원본 증명서·공증
    strain: 0.35, // 몸 쓰는 일 한 번에 무리가 올 확률(관절·심장 중 큰 쪽 1 기준)
    strainTired: 300,
    strainPain: 25,
  };

  for (const k of PARTS) LU.conditions.define({ id: 'old_' + k, effects: OLD[k].effects });
  LU.conditions.define({
    id: 'ageDoubt',
    effects: [{ stat: 'career.hire', add: -0.3 }, { stat: 'econ.creditBonus', add: -60 }, { stat: 'social.impression', mul: 0.85 }, { stat: 'law.heat', mul: 1.3 }],
  });
  LU.conditions.define({ id: 'realAge', hidden: true, effects: [{ stat: 'life.realAge', add: LU.life.LIFE.ageCap }] });

  const st = () => LU.state.sys('life');
  const sev = (id) => {
    const c = LU.conditions.get(id);
    return c ? (c.severity == null ? 1 : c.severity) : 0;
  };
  function vars(V) {
    return V || (typeof State !== 'undefined' && State.variables ? State.variables : null);
  }

  /** 저장 칸 채우기 (새 세이브·옛 세이브) */
  function fill(s) {
    if (!s.onset || typeof s.onset !== 'object') s.onset = {};
    if (!s.oldSeen || typeof s.oldSeen !== 'object') s.oldSeen = {};
    if (s.stopAt === undefined) s.stopAt = null;
    if (typeof s.doubts !== 'number') s.doubts = 0;
    if (typeof s.peers !== 'number') s.peers = 0;
    if (!Array.isArray(s.log)) s.log = [];
    return s;
  }

  /** 부위마다 속이 늙기 시작하는 나이 (처음 필요할 때 한 번 굴림) */
  function onsets() {
    const s = fill(st());
    for (const k of PARTS) {
      if (typeof s.onset[k] === 'number') continue;
      const [a, b] = OLD[k].onset;
      s.onset[k] = a + Math.floor(LU.rng.random() * (b - a + 1));
    }
    return s.onset;
  }

  /** 속 나이: 죽지 않는 몸이면 그렇게 된 나이에서 멈춘다 */
  function innerAge() {
    const s = st();
    return s.stopAt != null ? Math.min(s.age, s.stopAt) : s.age;
  }

  /** 부위 심각도 0~1 */
  function oldness(k, age) {
    const o = onsets()[k];
    return clamp01((age - o) / OLD[k].span);
  }

  /** 서류 나이와 얼굴 나이가 벌어진 정도 → 의심 0~1 */
  function doubtOf(docAge) {
    return clamp01((docAge - faceAge() - RULE.doubt.from) / RULE.doubt.span);
  }
  /** 얼굴 나이: 얼굴을 나이 들어 보이게 고쳤으면(보정치 life.faceAge) 더 많다 */
  const faceAge = () => Math.round(LU.mod.value('life.faceAge', FACE));
  const docAge = () => Math.round(LU.mod.value('life.age', 0));

  function setCond(id, s) {
    if (s > 0) {
      const c = LU.conditions.get(id);
      if (!c || Math.abs(c.severity - s) > 1e-6) LU.conditions.apply(id, { severity: s, src: 'life' });
    } else if (LU.conditions.has(id)) LU.conditions.remove(id);
  }

  /** 상태를 나이에 맞춘다. 새로 드러난 쇠퇴는 log에 남긴다(정산 때 알림) */
  function sync() {
    const s = fill(st());
    if (LU.conditions.has('undying') && s.stopAt == null) s.stopAt = s.age;
    setCond('realAge', s.age / LU.life.LIFE.ageCap);
    const age = innerAge();
    for (const k of PARTS) {
      const v = oldness(k, age);
      setCond('old_' + k, v >= RULE.showAt ? Math.round(v * 1000) / 1000 : 0);
      const lvl = v >= RULE.halfAt ? 2 : v >= RULE.showAt ? 1 : 0;
      if (lvl > (s.oldSeen[k] || 0)) {
        s.oldSeen[k] = lvl;
        s.log.push({ key: 'life.old.' + k + '.' + (lvl - 1), level: lvl > 1 ? 'warn' : 'info' });
        LU.events.emit('life:aged', { part: k, level: lvl });
      }
    }
    const d = doubtOf(docAge());
    setCond('ageDoubt', d >= 0.02 ? Math.round(d * 1000) / 1000 : 0);
  }

  /** 서류를 다시 확인당함. 수수료가 있으면 낸다 */
  function doubted(where, fee) {
    const s = fill(st());
    s.doubts += 1;
    let paid = null;
    if (fee) {
      const price = LU.pay.price(fee);
      paid = LU.pay.charge(price, vars(), 'doubt') ? LU.game.money(price) : null;
    }
    s.log.push({ key: 'life.doubt.' + where + (fee && !paid ? '.broke' : ''), vars: { doc: docAge(), fee: paid || '' }, level: 'warn' });
    LU.events.emit('life:doubted', { where });
  }

  const ready = () => {
    try {
      return LU.state.core().day != null && st().flowing;
    } catch (e) {
      return false;
    }
  };
  const safe = (fn) => (e) => {
    try {
      if (ready()) fn(e);
    } catch (err) {
      console.error('[LU] 나이 들기 처리 실패', err);
    }
  };

  // 서류를 내미는 자리
  LU.events.on('job:hired', safe(() => { if (LU.rng.random() < RULE.hire * sev('ageDoubt')) doubted('hire', RULE.fee); }));
  LU.events.on('bank:opened', safe(() => { if (LU.rng.random() < RULE.bank * sev('ageDoubt')) doubted('bank', RULE.fee); }));
  LU.events.on('med:hospitalized', safe(() => { if (LU.rng.random() < RULE.hospital * sev('ageDoubt')) doubted('hospital'); }));

  // 몸 쓰는 일: 스무 살로 보이는 사람에게 가장 무거운 짐이 온다
  LU.events.on('job:worked', safe((e) => {
    if (!e || !(e.risk > 0)) return;
    const w = Math.max(sev('old_joint'), sev('old_heart'));
    if (!(w > 0) || LU.rng.random() >= RULE.strain * w) return;
    const V = vars();
    LU.game.add('tiredness', RULE.strainTired, V);
    LU.game.add('pain', RULE.strainPain, V);
    st().log.push({ key: sev('old_joint') >= sev('old_heart') ? 'life.strain.joint' : 'life.strain.heart', level: 'warn' });
    LU.events.emit('life:strain', {});
  }));

  LU.events.on('social:peerDied', safe(() => { fill(st()).peers += 1; }));

  LU.events.on('passage:end', () => {
    try {
      if (ready()) sync();
    } catch (e) {
      /* 세이브가 아직 없음 */
    }
  });

  /* ---------- 정산 (social 단계, 생일 다음): 속 나이·의심, 거리 신원 확인 ---------- */
  LU.settle.on('social', (ctx) => {
    const s = fill(st());
    if (!s.flowing) return;
    sync();
    const dv = sev('ageDoubt');
    if (dv > 0) {
      const heat = Math.max(0.2, LU.mod.value('law.heat', 1));
      if (LU.rng.random() < chance(RULE.police * dv * heat, ctx.days)) doubted('police');
    }
    for (const x of s.log) ctx.report(x.key, x.vars || null, x.level || 'info');
    s.log = [];
  });

  /** 생활 창 나이 칸 아래에 붙는 줄 */
  function panelHtml(esc) {
    const s = fill(st());
    if (!s.flowing) return '';
    let h = '';
    const doc = docAge();
    const face = faceAge();
    if (doc - face >= 5) {
      const dv = sev('ageDoubt');
      const band = dv <= 0 ? 0 : dv < 0.35 ? 1 : dv < 0.7 ? 2 : 3;
      h += '<p>' + esc(LU.t('life.face', { face, doc })) + '</p>';
      h += '<p class="lu-muted">' + esc(LU.t('life.doubtBand.' + band)) + '</p>';
    }
    const worn = PARTS.filter((k) => LU.conditions.has('old_' + k)).map((k) => LU.t('cond.old_' + k));
    if (worn.length) h += '<p class="lu-muted">' + esc(LU.t(s.stopAt != null ? 'life.innerStopped' : 'life.inner', { list: worn.join(', '), age: s.stopAt != null ? s.stopAt : s.age })) + '</p>';
    if (s.peers > 0) h += '<p class="lu-muted">' + esc(LU.t('life.peers', { n: s.peers })) + '</p>';
    return h;
  }

  LU.life.aging = { FACE, faceAge, OLD, PARTS, RULE, fill, onsets, innerAge, oldness, doubtOf, sync, doubted, panelHtml };
})(globalThis.LU);
