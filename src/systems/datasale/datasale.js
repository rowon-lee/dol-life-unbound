/* 내 정보 팔기(데이터 브로커, 사이버펑크 세 번째 묶음 30).
 *
 * 집(LU.actions.isHome)에서 휴대폰이 있으면(noPhone 아님) "내 정보 팔기" 펼침. 묶음 KINDS를 하나씩 판다(LU.pay.income why data):
 *   위치 기록 loc £40(dataLoc 365일: econ.priceMul ×1.02·surv.cover ×1.1) / 구매 기록 buy £30(dataBuy 365일: econ.priceMul ×1.04) /
 *   연락처 contacts £60(data:contacts { amount: 4 } → 사람 모두 친밀도 −4, dataContacts 180일) /
 *   건강 기록 health £120(dataHealth 365일: rescue.fee ×1.25·career.hire −0.05, 죽지 않는 몸이면 병원 기록 +1) /
 *   얼굴·생체 face £300(dataFace 영구: surv.cover ×1.25) / 뇌파 neural £800(신경 포트 cw_port가 있어야, dataNeural 영구: street.hack −0.05,
 *   net:watched { add: 10 } → 넷 감시국).
 *   같은 묶음은 90일에 한 번, 365일 안에 다시 팔면 값이 반. 영구 묶음은 한 번만.
 * 계속 공유(켜고 끄기): 28일마다 정산 economy에서 판 적 있는 묶음마다 £12(why data), 그동안 판 상태가 안 풀리고 노출 +2.
 * 노출 exposure 0~100(365일 시간 상수, 정산 npc): 팔 때마다 묶음 w만큼. 날마다 exposure/100 × 0.4%로 유출 →
 *   data:breach { score: −40 }(은행 신용점수), 50%는 피싱 문자로 지갑 10~30% LU.pay.lose, 얼굴·뇌파를 팔았으면 신문. 밤사이 요약.
 * 시청(Town Hall, 평소 갈래 확인 Cliff Street, 평일 9~17시) 개인정보 삭제 요청 £150 × 물가(28일에 한 번): 50%로 영구가 아닌
 *   판 상태를 모두 지우고 노출 절반, 아니면 거절(수수료는 냄). 얼굴·뇌파는 이미 학습에 쓰여 못 지움.
 * 이름을 바꾸면 노출 ×0.5(얼굴·뇌파는 그대로). 연구소 안에서는 못 함. 자기 씨앗 s.rng(시험은 LU.datasale.rand). */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const r1 = (x) => Math.round(x * 10) / 10;
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  const KINDS = {
    loc: { price: 4000, w: 5, days: 365, cond: 'dataLoc' },
    buy: { price: 3000, w: 3, days: 365, cond: 'dataBuy' },
    contacts: { price: 6000, w: 8, days: 180, cond: 'dataContacts' },
    health: { price: 12000, w: 10, days: 365, cond: 'dataHealth' },
    face: { price: 30000, w: 15, days: 0, cond: 'dataFace' },
    neural: { price: 80000, w: 20, days: 0, cond: 'dataNeural', needs: 'cw_port' },
  };
  const RULE = {
    every: 90,
    repeat: { within: 365, mul: 0.5 },
    contacts: 4,
    share: { every: 28, each: 1200, w: 2 },
    tau: 365,
    breach: { odds: 0.004, score: -40, phish: 0.5, lose: [0.1, 0.3] },
    erase: { price: 15000, every: 28, ok: 0.5 },
    hall: 'Town Hall',
    wash: 0.5,
    netWatch: 10,
  };

  LU.conditions.define({ id: 'dataLoc', effects: [M('econ.priceMul', 1.02), M('surv.cover', 1.1)] });
  LU.conditions.define({ id: 'dataBuy', effects: [M('econ.priceMul', 1.04)] });
  LU.conditions.define({ id: 'dataContacts', hidden: true, effects: [] });
  LU.conditions.define({ id: 'dataHealth', effects: [M('rescue.fee', 1.25), A('career.hire', -0.05)] });
  LU.conditions.define({ id: 'dataFace', effects: [M('surv.cover', 1.25)] });
  LU.conditions.define({ id: 'dataNeural', effects: [A('street.hack', -0.05)] });

  const st = () => LU.state.sys('datasale');
  const today = () => LU.state.core().day;
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);
  const has = (id) => LU.conditions.has(id);

  function rand() {
    if (LU.datasale && LU.datasale.rand) return LU.datasale.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x0da7a5a1) >>> 0;
    return LU.rng._next(s);
  }

  function fresh() {
    return { rng: null, sold: {}, times: {}, share: false, shareAt: null, exposure: 0, erased: -9999, breaches: 0, earned: 0 };
  }

  const permanent = (k) => !KINDS[k].days;

  function price(k) {
    const s = st();
    const K = KINDS[k];
    let p = K.price * LU.pay.level(); // 받는 돈: 물가만(가게 값 보정치는 안 곱함)
    const last = s.sold[k];
    if (last != null && today() - last < RULE.repeat.within) p *= RULE.repeat.mul;
    return Math.round(p / 100) * 100;
  }

  function blocked(k) {
    const s = st();
    const K = KINDS[k];
    if (!s || !K || has('inLab')) return 'datasale.why.lab';
    if (has('noPhone')) return 'datasale.why.phone';
    if (K.needs && !has(K.needs)) return 'datasale.why.port';
    const last = s.sold[k];
    if (last != null && permanent(k)) return 'datasale.why.once';
    if (last != null && today() - last < RULE.every) return 'datasale.why.recent';
    return null;
  }

  function mark(k) {
    const K = KINDS[k];
    const until = K.days ? LU.clock.now() + K.days * DAY : undefined;
    const opt = { severity: 1, src: 'datasale' };
    if (until) opt.until = until;
    LU.conditions.apply(K.cond, opt);
  }

  /** 판다 → { pay } | null */
  function sell(k, V) {
    const s = st();
    V = vars(V);
    if (blocked(k)) return null;
    const pay = price(k);
    s.sold[k] = today();
    s.times[k] = (s.times[k] || 0) + 1;
    s.exposure = r1(clamp(s.exposure + KINDS[k].w, 0, 100));
    s.earned += pay;
    mark(k);
    LU.pay.income(pay, V, 'data');
    if (k === 'contacts') LU.events.emit('data:contacts', { amount: RULE.contacts });
    if (k === 'neural') LU.events.emit('net:watched', { add: RULE.netWatch });
    LU.events.emit('data:sold', { kind: k, pay });
    return { pay };
  }

  function toggleShare() {
    const s = st();
    if (!s) return null;
    s.share = !s.share;
    if (s.share) s.shareAt = today() + RULE.share.every;
    return s.share;
  }
  const kindsSold = () => Object.keys(st().times || {}).filter((k) => st().times[k] > 0);

  /* ---------- 삭제 요청 ---------- */
  function eraseBlocked(V, now) {
    const s = st();
    if (!s || has('inLab')) return 'datasale.why.lab';
    if (now && (now.weekDay < 2 || now.weekDay > 6 || now.hour < 9 || now.hour >= 17)) return 'datasale.why.hall';
    if (today() - s.erased < RULE.erase.every) return 'datasale.why.erased';
    if (!Object.keys(KINDS).some((k) => !permanent(k) && has(KINDS[k].cond)) && s.exposure < 5) return 'datasale.why.clean';
    return LU.pay.canPay(LU.pay.price(RULE.erase.price), vars(V)) ? null : 'econ.notEnough';
  }
  function erase(V, now) {
    const s = st();
    V = vars(V);
    if (eraseBlocked(V, now)) return null;
    const p = LU.pay.price(RULE.erase.price);
    if (!LU.pay.charge(p, V, 'datasale')) return null;
    s.erased = today();
    const ok = rand() < RULE.erase.ok;
    if (ok) {
      for (const k of Object.keys(KINDS)) if (!permanent(k) && has(KINDS[k].cond)) LU.conditions.remove(KINDS[k].cond);
      s.exposure = r1(s.exposure / 2);
      s.share = false;
    }
    return { ok, price: p, kept: has('dataFace') || has('dataNeural') };
  }

  LU.registerSystem({ id: 'datasale', init: fresh });

  // 노출이 식고, 유출이 터진다
  LU.settle.on('npc', (ctx) => {
    const s = st();
    if (!s || has('inLab')) return;
    const days = Math.max(0, ctx.days);
    if (!days) return;
    s.exposure = r1(s.exposure * Math.exp(-days / RULE.tau));
    if (s.exposure <= 0) return;
    const B = RULE.breach;
    const odds = 1 - Math.pow(1 - (s.exposure / 100) * B.odds, days);
    if (rand() >= odds) return;
    s.breaches += 1;
    LU.events.emit('data:breach', { score: B.score });
    let lost = 0;
    if (rand() < B.phish && LU.pay.lose) {
      const V = vars(ctx.V);
      const cash = Number(V && V.money) || 0;
      lost = LU.pay.lose(cash * (B.lose[0] + rand() * (B.lose[1] - B.lose[0])), V, 'data') || 0;
    }
    if (has('dataFace') || has('dataNeural')) LU.events.emit('news:item', { key: 'news.datasale.breach', vars: {}, w: 1 });
    ctx.report(lost > 0 ? 'datasale.report.phished' : 'datasale.report.breach', { lost: LU.game.money(lost) }, 'bad');
  });

  // 계속 공유: 28일마다 적은 돈, 판 상태는 안 풀린다
  LU.settle.on('economy', (ctx) => {
    const s = st();
    if (!s || !s.share || has('inLab')) return;
    if (s.shareAt == null) s.shareAt = today() + RULE.share.every;
    if (today() < s.shareAt) return;
    const n = Math.floor((today() - s.shareAt) / RULE.share.every) + 1;
    s.shareAt += n * RULE.share.every;
    const sold = kindsSold();
    if (!sold.length) return;
    const pay = Math.round(RULE.share.each * LU.pay.level()) * sold.length * n;
    LU.pay.income(pay, vars(ctx.V), 'data');
    s.earned += pay;
    s.exposure = r1(clamp(s.exposure + RULE.share.w * n, 0, 100));
    for (const k of sold) if (!permanent(k)) mark(k);
    ctx.report('datasale.report.share', { pay: LU.game.money(pay), n: sold.length }, 'info');
  });

  const safe = (fn) => (e) => {
    try {
      if (st()) fn(e);
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  };
  LU.events.on('identity:changed', safe(() => {
    const s = st();
    s.exposure = r1(s.exposure * RULE.wash);
    s.share = false;
  }));

  LU.datasale = { KINDS, RULE, price, blocked, sell, toggleShare, kindsSold, eraseBlocked, erase, permanent, rand: null };
})(globalThis.LU);
