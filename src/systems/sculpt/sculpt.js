/* 얼굴 고치기(생체 조형, 사이버펑크 두 번째 묶음 17).
 *
 * 뼈와 살을 깎아 얼굴을 바꾼다. 얼굴 번호 face가 하나 오르고, 원본 겉모습(LU.game.look)에 face가 실린다(look:face 질의).
 * 얼굴 번호가 다른 사진·전단·기억은 닮음이 LU.game.FACE_MUL(0.35)배로 떨어진다(신분 파일·형사 사진판·수배 전단·옛사람).
 *   3층 의원(LU Clinic, 평일 9~19시·토요일 9~13시): £12,000 × 물가(LU.pay), 4시간. 감각 마비 5%·감염 3%, 붓기 14일.
 *     의원이 시청 주민 기록에 새 얼굴을 알린다(sculpt:registered): 경찰 전단이 새 얼굴로 바뀌고 형사 사진판에 붙는다.
 *     죽지 않는 몸이면 병원 기록 +1(sculpt:done { legal }).
 *   부두 뒷골목 시술소(LU Backroom, 21~4시): £3,500 현금, 3시간. 감각 마비 20%·감염 15%·망침 10%, 붓기 21일. 기록이 안 남는다.
 *   다시 고칠수록 마비·망침 확률이 한 번마다 +8%p.
 *   "나이 들어 보이게"(+£2,500 / +£800): 얼굴 나이 +15(상태 sculptAged, 보정치 life.faceAge → 나이 들기 의심이 줄어듦). 젊은 얼굴로는 못 돌아간다.
 * 고친 뒤 신분증 사진과 얼굴이 다르다(faceMismatch: 채용 −0.2·신용 −30·단속 ×1.15).
 *   시청(Town Hall, 평일 9~17시)에서 사진을 바꾼다(£60 × 물가). 의원 소견서가 있으면 바로 되고,
 *   뒷골목 얼굴은 30%로 직원이 경찰에 알린다(social:tipoff). 바꾸면 sculpt:registered.
 * 사람: 아는 사람이 모두 낯설어한다(sculpt:done → 사람 시스템: 연인·배우자 −15, 가족 −10, 나머지 −4). 기분 −8(망치면 −20).
 * 연구소 안에서는 못 한다. 자기 씨앗 s.rng(시험은 LU.sculpt.rand). */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const has = (id) => LU.conditions.has(id);
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  const RULE = {
    clinic: { price: 1200000, aged: 250000, minutes: 240, numb: 0.05, infect: 0.03, botch: 0, swell: 14, hours: { 2: [9, 19], 3: [9, 19], 4: [9, 19], 5: [9, 19], 6: [9, 19], 7: [9, 13] } },
    black: { price: 350000, aged: 80000, minutes: 180, numb: 0.2, infect: 0.15, botch: 0.1, swell: 21, hours: [21, 4] },
    repeat: 0.08, // 다시 고칠 때마다 마비·망침 확률 +
    agedAdd: 15,
    renew: { price: 6000, minutes: 60, hours: [9, 17], tip: 0.3, heat: 15 },
  };

  LU.conditions.define({ id: 'sculptSwelling', effects: [M('social.impression', 0.7), A('mind.mood', -3)] });
  LU.conditions.define({ id: 'sculptNumb', effects: [M('social.impression', 0.9), A('mind.mood', -2)] });
  LU.conditions.define({ id: 'sculptBotched', effects: [M('social.impression', 0.75), A('mind.mood', -5)] });
  LU.conditions.define({ id: 'sculptAged', effects: [A('life.faceAge', RULE.agedAdd)] });
  LU.conditions.define({ id: 'faceMismatch', effects: [A('career.hire', -0.2), A('econ.creditBonus', -30), M('law.heat', 1.15)] });

  const st = () => LU.state.sys('sculpt');
  const today = () => LU.state.core().day;
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);
  const price = (p) => Math.round(LU.pay.price(p) / 100) * 100;
  const cash = (V) => {
    const VV = vars(V);
    return VV ? Math.max(0, Number(VV.money) || 0) : 0;
  };
  const adult = () => has('graduate') || has('dropout');
  const inHours = (h, w) => (w[0] < w[1] ? h >= w[0] && h < w[1] : h >= w[0] || h < w[1]);

  function rand() {
    if (LU.sculpt && LU.sculpt.rand) return LU.sculpt.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x5c01f7ed) >>> 0;
    return LU.rng._next(s);
  }

  function fresh() {
    return { rng: null, face: 0, count: 0, aged: false, papers: true, legal: true, last: null, open: false };
  }

  function open(where, now) {
    if (!now) return true;
    if (where === 'clinic') {
      const h = RULE.clinic.hours[now.weekDay];
      return !!h && now.hour >= h[0] && now.hour < h[1];
    }
    return inHours(now.hour, RULE.black.hours);
  }
  function hallOpen(now) {
    if (!now) return true;
    return now.weekDay !== 1 && now.weekDay !== 7 && inHours(now.hour, RULE.renew.hours);
  }

  /** 값: where clinic|black, aged 나이 들어 보이게 */
  function cost(where, aged) {
    const R = RULE[where];
    const base = R.price + (aged ? R.aged : 0);
    return where === 'clinic' ? price(base) : base;
  }
  /** 이번에 굴릴 확률 */
  function odds(where) {
    const s = st();
    const R = RULE[where];
    const extra = RULE.repeat * (s ? s.count : 0);
    return { numb: Math.min(0.9, R.numb + extra), infect: R.infect, botch: R.botch > 0 ? Math.min(0.9, R.botch + extra) : 0 };
  }

  /** 못 하는 까닭 키 */
  function blocked(where, aged, V, now) {
    const s = st();
    if (!s || has('inLab')) return 'sculpt.why.lab';
    if (!adult()) return 'sculpt.why.student';
    if (has('sculptSwelling')) return 'sculpt.why.swelling';
    if (aged && s.aged) return 'sculpt.why.aged';
    if (!open(where, now)) return where === 'clinic' ? 'sculpt.why.clinicClosed' : 'undying.backroomClosed';
    const c = cost(where, aged);
    if (where === 'black' ? cash(V) < c : !LU.pay.canPay(c, vars(V))) return where === 'black' ? 'undying.cashOnly' : 'econ.notEnough';
    return null;
  }

  /** 얼굴을 고친다 → { face, numb, infect, botched, aged, price } | null */
  function sculpt(where, aged, V, now) {
    const s = st();
    V = vars(V);
    if (blocked(where, aged, V, now)) return null;
    const R = RULE[where];
    const c = cost(where, aged);
    if (where === 'black') LU.game.add('money', -c, V);
    else if (!LU.pay.charge(c, V, 'sculpt')) return null;
    const o = odds(where);
    const out = { face: 0, numb: false, infect: false, botched: false, aged: !!aged, price: c };
    s.count += 1;
    s.face += 1;
    out.face = s.face;
    s.last = today();
    s.legal = where === 'clinic';
    s.papers = false;
    if (aged) s.aged = true;
    if (rand() < o.numb) out.numb = true;
    if (rand() < o.infect) out.infect = true;
    if (o.botch && rand() < o.botch) out.botched = true;
    const t = LU.clock.now();
    LU.conditions.apply('sculptSwelling', { severity: 1, src: 'sculpt', until: t + R.swell * DAY });
    if (out.numb) {
      const prev = LU.conditions.get ? LU.conditions.get('sculptNumb') : null;
      LU.conditions.apply('sculptNumb', { severity: Math.min(1, (prev ? prev.severity : 0) + 0.5), src: 'sculpt' });
    }
    if (out.botched) LU.conditions.apply('sculptBotched', { severity: 1, src: 'sculpt' });
    sync();
    LU.events.emit('sculpt:done', { legal: s.legal, infect: out.infect, botched: out.botched, aged: out.aged, face: s.face });
    if (out.botched) LU.events.emit('sculpt:botched', {});
    // 의원은 시청 주민 기록에 새 얼굴을 알린다
    if (s.legal) LU.events.emit('sculpt:registered', { by: 'clinic', face: s.face });
    return out;
  }

  /** 시청에서 신분증 사진 바꾸기 → { tipped } | null */
  function renew(V, now) {
    const s = st();
    V = vars(V);
    if (!s || s.papers || has('inLab') || !hallOpen(now)) return null;
    const c = price(RULE.renew.price);
    if (!LU.pay.charge(c, V, 'sculptRenew')) return null;
    s.papers = true;
    let tipped = false;
    if (!s.legal && rand() < RULE.renew.tip) {
      tipped = true;
      LU.events.emit('social:tipoff', { heat: RULE.renew.heat, who: 'sculpt' });
    }
    sync();
    LU.events.emit('sculpt:registered', { by: 'hall', face: s.face, tipped });
    return { tipped, price: c };
  }
  function renewBlocked(V, now) {
    const s = st();
    if (!s || s.papers) return 'sculpt.why.papersOk';
    if (has('inLab')) return 'sculpt.why.lab';
    if (!hallOpen(now)) return 'sculpt.why.hallClosed';
    if (!LU.pay.canPay(price(RULE.renew.price), vars(V))) return 'econ.notEnough';
    return null;
  }

  function sync() {
    const s = st();
    if (!s) return;
    if (s.aged) LU.conditions.apply('sculptAged', { severity: 1, src: 'sculpt' });
    else if (has('sculptAged')) LU.conditions.remove('sculptAged');
    if (s.face > 0 && !s.papers) LU.conditions.apply('faceMismatch', { severity: 1, src: 'sculpt' });
    else if (has('faceMismatch')) LU.conditions.remove('faceMismatch');
  }

  LU.registerSystem({ id: 'sculpt', init: fresh });

  const safe = (f) => (e) => {
    try {
      if (!st()) return;
      f(e || {});
    } catch (err) {
      console.error('[LU] 얼굴 고치기 처리 실패', err);
    }
  };
  // 겉모습에 지금 얼굴 번호를 싣는다(core game.look)
  LU.events.on('look:face', (q) => {
    try {
      const s = st();
      if (s && q) q.face = s.face || 0;
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  LU.events.on('passage:end', safe(() => sync()));
  // 이름을 바꾸면 새 서류는 지금 얼굴로 만든다
  LU.events.on('identity:changed', safe(() => {
    st().papers = true;
    st().legal = true;
    sync();
  }));

  LU.sculpt = { RULE, open, hallOpen, cost, odds, blocked, sculpt, renew, renewBlocked, sync, rand: null };
})(globalThis.LU);
