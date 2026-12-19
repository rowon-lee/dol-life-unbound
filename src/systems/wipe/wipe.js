/* 기억 지우기(사이버펑크 세 번째 묶음 26).
 *
 * 신경 자극으로 기억 일부를 지운다. 지울 기억만 골라 지울 수는 없다.
 *   3층 의원(LU Clinic, 평일 9~18시, 졸업·자퇴 뒤): "외상 기억 치료"만, £8,000 × 물가(LU.pay), 4시간.
 *     외상 후 스트레스(ptsd)·특수부대 dutyStress가 있거나 원본 트라우마가 최대치의 25% 넘어야 받아 준다.
 *     지우는 양 40%, 기억 구멍 3일, 엉뚱한 기억이 지워질 확률 3%. 병원 기록이 남는다(wipe:done { legal } → 죽지 않는 몸 기록 +1).
 *   부두 뒷골목 시술소(LU Backroom, 21~4시): 현금 £2,500, 3시간. 외상 기억·최근 나쁜 기억 둘 다.
 *     지우는 양 60%, 기억 구멍 7일, 엉뚱한 기억 15%, 시술소가 기억 사본을 남길 확률 12%.
 * 지우면:
 *   trauma: 원본 트라우마 − 최대치 × 지우는 양. wipe:done { kind, cut } → 의료가 외상 후 스트레스 남은 날을, 특수부대가 dutyStress를 줄임.
 *     30%는 30~90일 뒤 지운 기억이 돌아옴(트라우마 절반이 다시 오르고 스트레스 +600, wipe:relapse).
 *   recent: 기분이 나쁜 기억을 모두 지움(기분이 wipe:done을 받음), 원본 스트레스 −1000.
 *   둘 다: 함께 겪은 일을 잊어 아는 사람 모두 친밀도 −3(시술소 −6, wipe:done forget → 사람).
 *   엉뚱한 기억: 사람 얼굴과 이름을 잊음(친밀도 −15 더, wipe:forgot).
 * 기억 구멍 wipeGap(집중·기분·인상). 지울 때마다 흐림 fog가 쌓임(의원 0.15·시술소 0.25, 줄지 않음):
 *   0.5 넘으면 wipeFog(집중·공부 효율·기분, 영구).
 * 기억 사본: 10~40일 뒤 시술소가 사본을 들고 돈을 요구한다(£1,500 현금, 7일, LU Backroom에서 냄).
 *   안 내면 사본이 경찰에 넘어감(social:tipoff heat 20, wipe:leaked).
 * 연구소 안에서는 못 한다. 연구소에 끌려가면 협박도 사라진다. 자기 씨앗 s.rng(시험은 LU.wipe.rand). */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const has = (id) => LU.conditions.has(id);
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  const RULE = {
    clinic: { place: 'LU Clinic', hours: { 2: [9, 18], 3: [9, 18], 4: [9, 18], 5: [9, 18], 6: [9, 18] }, price: 800000, minutes: 240, kinds: ['trauma'], cut: 0.4, gap: 3, wrong: 0.03, copy: 0, fog: 0.15, forget: 3 },
    black: { place: 'LU Backroom', hours: [21, 4], price: 250000, minutes: 180, kinds: ['trauma', 'recent'], cut: 0.6, gap: 7, wrong: 0.15, copy: 0.12, fog: 0.25, forget: 6 },
    need: 0.25, // 의원: 원본 트라우마가 최대치의 이만큼은 돼야
    recentStress: 1000,
    wrongForget: 15,
    relapse: { odds: 0.3, days: [30, 90], back: 0.5, stress: 600 },
    fogAt: 0.5,
    threat: { days: [10, 40], due: 7, amount: 150000, heat: 20 },
  };
  const KINDS = ['trauma', 'recent'];

  LU.conditions.define({ id: 'wipeGap', effects: [M('mind.focus', 0.85), M('social.impression', 0.95), A('mind.mood', -2)] });
  LU.conditions.define({ id: 'wipeFog', effects: [M('mind.focus', 0.8), M('edu.studyGain', 0.7), A('mind.mood', -3)] });

  const st = () => LU.state.sys('wipe');
  const today = () => LU.state.core().day;
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);
  const price = (p) => Math.round(LU.pay.price(p) / 100) * 100;
  const cash = (V) => {
    const VV = vars(V);
    return VV ? Math.max(0, Number(VV.money) || 0) : 0;
  };
  const adult = () => has('graduate') || has('dropout');
  const inHours = (h, w) => (w[0] < w[1] ? h >= w[0] && h < w[1] : h >= w[0] || h < w[1]);
  const r3 = (x) => Math.round(x * 1000) / 1000;

  function rand() {
    if (LU.wipe && LU.wipe.rand) return LU.wipe.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x3e3a51f9) >>> 0;
    return LU.rng._next(s);
  }
  const between = (a, b) => a + Math.floor(rand() * (b - a + 1));

  function fresh() {
    return { rng: null, count: 0, fog: 0, relapse: null, threat: null, notes: [] };
  }

  function open(where, now) {
    if (!now) return true;
    if (where === 'clinic') {
      const h = RULE.clinic.hours[now.weekDay];
      return !!h && now.hour >= h[0] && now.hour < h[1];
    }
    return inHours(now.hour, RULE.black.hours);
  }

  /** 원본 트라우마 비율 0~1 */
  function traumaRatio(V) {
    const VV = vars(V);
    if (!VV) return 0;
    const max = typeof VV.traumamax === 'number' && VV.traumamax > 0 ? VV.traumamax : 5000;
    return Math.max(0, Math.min(1, (Number(VV.trauma) || 0) / max));
  }

  const cost = (where) => (where === 'clinic' ? price(RULE.clinic.price) : RULE.black.price);

  /** 못 하는 까닭 키 */
  function blocked(where, kind, V, now) {
    const s = st();
    const R = RULE[where];
    if (!s || !R || has('inLab')) return 'wipe.why.lab';
    if (!R.kinds.includes(kind)) return 'wipe.why.kind';
    if (!adult()) return 'wipe.why.student';
    if (!open(where, now)) return where === 'clinic' ? 'wipe.why.clinicClosed' : 'undying.backroomClosed';
    if (where === 'clinic' && !has('ptsd') && !has('dutyStress') && traumaRatio(V) < RULE.need) return 'wipe.why.noNeed';
    const c = cost(where);
    if (where === 'black' ? cash(V) < c : !LU.pay.canPay(c, vars(V))) return where === 'black' ? 'undying.cashOnly' : 'econ.notEnough';
    return null;
  }

  function sync() {
    const s = st();
    if (!s) return;
    if (s.fog > RULE.fogAt) LU.conditions.apply('wipeFog', { severity: Math.min(1, (s.fog - RULE.fogAt) / (1 - RULE.fogAt)), src: 'wipe' });
    else if (has('wipeFog')) LU.conditions.remove('wipeFog');
  }

  /** 기억을 지운다 → { kind, cut, wrong, copy, price } | null */
  function wipe(where, kind, V, now) {
    const s = st();
    V = vars(V);
    if (blocked(where, kind, V, now)) return null;
    const R = RULE[where];
    const c = cost(where);
    if (where === 'black') LU.game.add('money', -c, V);
    else if (!LU.pay.charge(c, V, 'wipe')) return null;
    const out = { kind, cut: 0, wrong: false, copy: false, price: c };
    const freeze = V && V.statFreeze === true;
    if (kind === 'trauma') {
      const max = typeof V.traumamax === 'number' && V.traumamax > 0 ? V.traumamax : 5000;
      const cut = Math.min(Number(V.trauma) || 0, Math.round(max * R.cut));
      if (!freeze && cut > 0) LU.game.add('trauma', -cut, V);
      out.cut = cut;
      if (rand() < RULE.relapse.odds) s.relapse = { day: today() + between(RULE.relapse.days[0], RULE.relapse.days[1]), back: Math.round(cut * RULE.relapse.back) };
    } else if (!freeze) LU.game.add('stress', -RULE.recentStress, V);
    s.count += 1;
    s.fog = r3(s.fog + R.fog);
    LU.conditions.apply('wipeGap', { severity: 1, src: 'wipe', until: LU.clock.now() + R.gap * DAY });
    if (rand() < R.wrong) out.wrong = true;
    if (R.copy && !s.threat && rand() < R.copy) {
      out.copy = true;
      s.threat = { day: today() + between(RULE.threat.days[0], RULE.threat.days[1]), due: null, amount: RULE.threat.amount };
    }
    sync();
    LU.events.emit('wipe:done', { kind, where, legal: where === 'clinic', cut: R.cut, forget: R.forget });
    if (out.wrong) LU.events.emit('wipe:forgot', { amount: RULE.wrongForget });
    return out;
  }

  /** 협박 돈을 낸다(시술소, 현금) → amount | null */
  function payThreat(V, now) {
    const s = st();
    V = vars(V);
    if (!s || !s.threat || s.threat.due == null || !open('black', now)) return null;
    if (cash(V) < s.threat.amount) return null;
    const a = s.threat.amount;
    LU.game.add('money', -a, V);
    s.threat = null;
    LU.events.emit('wipe:paid', { amount: a });
    return a;
  }

  LU.registerSystem({ id: 'wipe', init: fresh });

  LU.settle.on('npc', (ctx) => {
    const s = st();
    if (!s) return;
    const V = vars();
    const d = today();
    if (s.relapse && d >= s.relapse.day && !has('inLab')) {
      if (V && V.statFreeze !== true) {
        if (s.relapse.back > 0) LU.game.add('trauma', s.relapse.back, V);
        LU.game.add('stress', RULE.relapse.stress, V);
      }
      s.relapse = null;
      LU.events.emit('wipe:relapse', {});
      ctx.report('wipe.report.relapse', null, 'bad');
    }
    const t = s.threat;
    if (t && t.due == null && d >= t.day) {
      t.due = d + RULE.threat.due;
      ctx.report('wipe.report.threat', { amount: LU.game.money(t.amount), days: RULE.threat.due }, 'bad');
    } else if (t && t.due != null && d > t.due) {
      s.threat = null;
      LU.events.emit('social:tipoff', { heat: RULE.threat.heat, who: 'wipe' });
      LU.events.emit('wipe:leaked', {});
      ctx.report('wipe.report.leaked', null, 'bad');
    }
    sync();
  });

  const safe = (f) => (e) => {
    try {
      if (!st()) return;
      f(e || {});
    } catch (err) {
      console.error('[LU] 기억 지우기 처리 실패', err);
    }
  };
  LU.events.on('lab:taken', safe(() => {
    st().threat = null;
  }));

  LU.wipe = { RULE, KINDS, open, traumaRatio, cost, blocked, wipe, payThreat, sync, rand: null };
})(globalThis.LU);
