/* 기업 주식(사이버펑크 네 번째 묶음 34).
 *
 * 도시 기업 여섯(corp.<id>)의 주식. 사무실 건물 로비(Office Lobby, 평일 9~18시) "핼시온 증권 창구"에서 계좌를 튼다(은행 계좌 bank:has가 있어야).
 *   사고팔기는 장이 열린 평일 9~16시: 창구나, 휴대폰이 있으면 집(LU.actions.isHome)에서. 수수료 0.5%(최소 £1), 팔 때 거래세 0.25%.
 *   산 돈은 LU.pay.charge, 판 돈은 LU.pay.income why stock(계좌로).
 * 주가(펜스/주) = 기업마다 바탕값 BASE에서, 공정가 fair = 바탕 × (0.6 + 0.8 × 기업 힘/100) × 경기(호황 1.15·보통 1·불황 0.85·위기 0.65) × 물가로
 *   로그 OU(30일 시간 상수, 하루 흔들림 2.5%)로 따라감. 기업 힘은 corp:power 질의로 읽는다. 정산 economy.
 *   충격: 기사가 실리면(media:published { corp, w }) × (1 − w/400), 위탁 계약이 바뀌면(corp:contract) 새 기업 ×1.08·옛 기업 ×0.94,
 *   한탕(heist:done) 은행 → 핼시온 ×0.95·현금 수송차 → 베일 ×0.96.
 * 내부 정보: 기업 서버를 뚫으면(net:done { ok, corp }) 3~7일 뒤 발표될 소식(±12~30%)을 미리 안다(s.tips). 그 사이 그 주식을 사거나(오를 때)
 *   팔면(내릴 때) 내부자 거래 기록 → 발표 날 번 돈(또는 피한 손실)을 셈 → min(0.7, 0.15 + 번 돈/£20,000)로 20~60일 뒤 금융감독원 조사:
 *   stock:charge { why: stock_insider }(법 기소) + stock:fine { amount: 번 돈, why: stock_disgorge }(부당이득 환수 벌금) + 계좌 180일 동결.
 * 배당: 91일마다 기업 힘 50 넘는 기업은 들고 있는 값의 1% × 힘/50(why dividend).
 * 파산(debt:liquidate)이면 모두 팔아 가져가고, 이름을 바꾸면 옛 이름 계좌의 주식을 잃는다.
 * 자기 씨앗 s.rng(시험은 LU.stock.rand). */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const CORPS = ['argent', 'halcyon', 'orca', 'veil', 'nova', 'volta'];
  const BASE = { argent: 4200, halcyon: 6800, orca: 2500, veil: 3600, nova: 1800, volta: 3000 };
  const PHASE = { boom: 1.15, normal: 1, slump: 0.85, crisis: 0.65 };
  const RULE = {
    tau: 30,
    sd: 0.025,
    fee: 0.005,
    minFee: 100,
    tax: 0.0025,
    media: 400,
    contract: { win: 1.08, lose: 0.94 },
    heist: { bank: ['halcyon', 0.95], van: ['veil', 0.96] },
    tip: { lead: [3, 7], mag: [0.12, 0.3] },
    probe: { base: 0.15, per: 2000000, max: 0.7, days: [20, 60] },
    freeze: 180,
    dividend: { every: 91, rate: 0.01 },
    sizes: [10000, 100000, 1000000],
  };

  const st = () => LU.state.sys('stock');
  const today = () => LU.state.core().day;
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const r4 = (x) => Math.round(x * 10000) / 10000;

  function rand() {
    if (LU.stock && LU.stock.rand) return LU.stock.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x57a0c4e1) >>> 0;
    return LU.rng._next(s);
  }
  function gauss() {
    const u = Math.max(1e-9, rand());
    const v = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  function fresh() {
    return { rng: null, px: null, day: null, open: false, hold: {}, cost: {}, tips: [], ins: [], probes: [], frozen: null, div: null, lost: 0 };
  }

  function power() {
    const q = { pw: null };
    LU.events.emit('corp:power', q);
    return q.pw || {};
  }
  function phaseMul() {
    for (const p of Object.keys(PHASE)) if (LU.conditions.has('econ_' + p)) return PHASE[p];
    return 1;
  }
  function fair(c) {
    const pw = power()[c];
    return BASE[c] * (0.6 + 0.8 * (pw == null ? 50 : pw) / 100) * phaseMul() * LU.pay.level();
  }

  function ensure() {
    const s = st();
    if (!s) return null;
    if (!s.px) {
      s.px = {};
      for (const c of CORPS) s.px[c] = Math.round(fair(c));
      s.day = today();
    }
    return s;
  }
  function price(c) {
    const s = ensure();
    return s ? s.px[c] : 0;
  }
  function shock(c, mul) {
    const s = ensure();
    if (!s || !s.px[c]) return;
    s.px[c] = Math.max(1, Math.round(s.px[c] * mul));
  }

  /** 지난 날만큼 주가를 움직인다 */
  function drift(days) {
    const s = ensure();
    if (!s || days <= 0) return;
    const e = Math.exp(-days / RULE.tau);
    const sd = RULE.sd * Math.sqrt((RULE.tau / 2) * (1 - e * e));
    for (const c of CORPS) {
      const f = fair(c);
      const x = Math.log(s.px[c] / f);
      s.px[c] = Math.max(1, Math.round(f * Math.exp(clamp(x * e + sd * gauss(), -1.5, 1.5))));
    }
  }

  const value = (c) => (st().hold[c] || 0) * price(c);
  function total() {
    const s = st();
    if (!s) return 0;
    return CORPS.reduce((a, c) => a + value(c), 0);
  }

  function marketOpen(now) {
    return now.weekDay >= 2 && now.weekDay <= 6 && now.hour >= 9 && now.hour < 16;
  }

  function openBlocked() {
    const s = st();
    if (!s) return 'stock.why.none';
    if (s.open) return 'stock.why.have';
    const q = {};
    LU.events.emit('bank:has', q);
    if (!q.has) return 'stock.why.bank';
    return null;
  }
  function openAccount() {
    if (openBlocked()) return null;
    const s = ensure();
    s.open = true;
    if (s.div == null) s.div = today();
    LU.events.emit('stock:opened', {});
    return true;
  }

  const fee = (amount) => Math.max(RULE.minFee, Math.round(amount * RULE.fee));
  const isFrozen = () => st().frozen != null && today() < st().frozen;

  function tradeBlocked(now) {
    const s = st();
    if (!s || !s.open) return 'stock.why.noAccount';
    if (isFrozen()) return 'stock.why.frozen';
    if (now && !marketOpen(now)) return 'stock.why.closed';
    return null;
  }

  /** 지금 알고 있는(아직 발표 안 된) 내부 정보 */
  const tipOf = (c) => st().tips.find((t) => t.c === c && t.at > today());

  /** amount(펜스)어치 산다 → { shares, cost, fee } | null */
  function buy(c, amount, V, now) {
    const s = ensure();
    V = vars(V);
    if (!BASE[c] || tradeBlocked(now) || !(amount > 0)) return null;
    const f = fee(amount);
    if (!LU.pay.charge(amount + f, V, 'stock')) return null;
    const sh = r4(amount / s.px[c]);
    s.hold[c] = r4((s.hold[c] || 0) + sh);
    s.cost[c] = Math.round((s.cost[c] || 0) + amount + f);
    const t = tipOf(c);
    if (t && t.dir > 0) s.ins.push({ c, tip: t.id, sh, px: s.px[c], side: 'buy' });
    LU.events.emit('stock:traded', { c, side: 'buy', amount });
    return { shares: sh, cost: amount, fee: f };
  }

  /** share(0~1) 만큼 판다 → { got, fee, tax } | null */
  function sell(c, share, V, now) {
    const s = ensure();
    V = vars(V);
    if (!BASE[c] || tradeBlocked(now)) return null;
    const have = s.hold[c] || 0;
    if (!(have > 0)) return null;
    const sh = share >= 1 ? have : r4(have * clamp(share, 0, 1));
    if (!(sh > 0)) return null;
    const gross = Math.round(sh * s.px[c]);
    const f = fee(gross);
    const tax = Math.round(gross * RULE.tax);
    const got = Math.max(0, gross - f - tax);
    s.cost[c] = Math.round((s.cost[c] || 0) * (1 - sh / have));
    s.hold[c] = r4(have - sh);
    if (s.hold[c] <= 0.0001) {
      delete s.hold[c];
      delete s.cost[c];
    }
    const t = tipOf(c);
    if (t && t.dir < 0) s.ins.push({ c, tip: t.id, sh, px: s.px[c], side: 'sell' });
    if (got > 0) LU.pay.income(got, V, 'stock');
    LU.events.emit('stock:traded', { c, side: 'sell', amount: gross });
    return { got, fee: f, tax, gross };
  }

  LU.registerSystem({ id: 'stock', init: fresh });

  // 주가·내부 정보 발표·조사·배당
  LU.settle.on('economy', (ctx) => {
    const s = ensure();
    if (!s) return;
    const V = vars();
    const days = Math.max(0, today() - (s.day == null ? today() : s.day));
    s.day = today();
    drift(days);
    // 발표
    for (const t of s.tips.slice()) {
      if (t.at > today()) continue;
      s.tips.splice(s.tips.indexOf(t), 1);
      const before = s.px[t.c];
      shock(t.c, 1 + t.dir * t.mag);
      const after = s.px[t.c];
      LU.events.emit('news:item', { key: 'news.stock.' + (t.dir > 0 ? 'up' : 'down'), vars: { corp: LU.t('corp.' + t.c), pct: Math.round(t.mag * 100) }, w: 2 });
      let gain = 0;
      for (const x of s.ins.filter((y) => y.tip === t.id)) gain += x.side === 'buy' ? x.sh * (after - x.px) : x.sh * (x.px - after);
      s.ins = s.ins.filter((y) => y.tip !== t.id);
      gain = Math.round(Math.max(0, gain));
      if (gain > 0) {
        const odds = Math.min(RULE.probe.max, RULE.probe.base + gain / RULE.probe.per);
        if (rand() < odds) {
          const d = RULE.probe.days[0] + Math.floor(rand() * (RULE.probe.days[1] - RULE.probe.days[0] + 1));
          s.probes.push({ c: t.c, gain, at: today() + d });
        }
        ctx.report('stock.report.insiderGain', { corp: LU.t('corp.' + t.c), amount: LU.game.money(gain) }, 'good');
      } else if (s.hold[t.c] > 0) ctx.report('stock.report.' + (t.dir > 0 ? 'jump' : 'drop'), { corp: LU.t('corp.' + t.c), before: LU.game.money(before), after: LU.game.money(after) }, t.dir > 0 ? 'good' : 'bad');
    }
    // 조사
    for (const p of s.probes.slice()) {
      if (p.at > today()) continue;
      s.probes.splice(s.probes.indexOf(p), 1);
      s.frozen = today() + RULE.freeze;
      LU.events.emit('stock:charge', { why: 'stock_insider' });
      LU.events.emit('stock:fine', { amount: p.gain, why: 'stock_disgorge' });
      LU.events.emit('stock:probed', { corp: p.c, gain: p.gain });
      ctx.report('stock.report.probe', { corp: LU.t('corp.' + p.c), amount: LU.game.money(p.gain), days: RULE.freeze }, 'bad');
    }
    // 배당
    if (s.open) {
      if (s.div == null) s.div = today();
      const n = Math.floor((today() - s.div) / RULE.dividend.every);
      if (n > 0) {
        s.div += n * RULE.dividend.every;
        const pw = power();
        let pay = 0;
        for (const c of CORPS) {
          const w = pw[c] == null ? 50 : pw[c];
          if (w > 50 && s.hold[c] > 0) pay += value(c) * RULE.dividend.rate * (w / 50) * Math.min(n, 4);
        }
        pay = Math.round(pay);
        if (pay > 0) {
          LU.pay.income(pay, V, 'dividend');
          ctx.report('stock.report.dividend', { amount: LU.game.money(pay) }, 'good');
        }
      }
    }
    if (s.lost > 0) {
      ctx.report('stock.report.lost', { amount: LU.game.money(s.lost) }, 'bad');
      s.lost = 0;
    }
  });

  const safe = (fn) => (e) => {
    try {
      if (st()) fn(e || {});
    } catch (err) {
      console.error('[LU] 주식 처리 실패', err);
    }
  };
  LU.events.on('media:published', safe((e) => {
    if (BASE[e.corp] && e.w > 0) shock(e.corp, Math.max(0.5, 1 - e.w / RULE.media));
  }));
  LU.events.on('corp:contract', safe((e) => {
    if (BASE[e.corp]) shock(e.corp, RULE.contract.win);
    if (BASE[e.old] && e.old !== e.corp) shock(e.old, RULE.contract.lose);
  }));
  LU.events.on('heist:done', safe((e) => {
    const h = RULE.heist[e.k];
    if (h) shock(h[0], h[1]);
  }));
  // 기업 서버를 뚫었다: 아직 발표 안 된 소식을 안다
  LU.events.on('net:done', safe((e) => {
    if (!e.ok || !BASE[e.corp]) return;
    const s = ensure();
    if (s.tips.some((t) => t.c === e.corp && t.at > today())) return;
    const lead = RULE.tip.lead[0] + Math.floor(rand() * (RULE.tip.lead[1] - RULE.tip.lead[0] + 1));
    const mag = Math.round((RULE.tip.mag[0] + rand() * (RULE.tip.mag[1] - RULE.tip.mag[0])) * 100) / 100;
    const dir = rand() < 0.5 ? -1 : 1;
    s.tips.push({ id: (s.tipN = (s.tipN || 0) + 1), c: e.corp, dir, mag, at: today() + lead });
    LU.events.emit('stock:tip', { corp: e.corp, dir, mag, days: lead });
  }));
  LU.events.on('debt:liquidate', safe((e) => {
    const s = ensure();
    const v = Math.round(total());
    if (!(v > 0)) return;
    s.hold = {};
    s.cost = {};
    e.taken = (e.taken || 0) + v;
  }));
  LU.events.on('identity:changed', safe(() => {
    const s = ensure();
    s.lost += Math.round(total());
    s.hold = {};
    s.cost = {};
    s.open = false;
    s.tips = [];
    s.ins = [];
    s.probes = [];
    s.frozen = null;
  }));

  LU.stock = { CORPS, BASE, RULE, price, fair, total, value, marketOpen, openBlocked, openAccount, tradeBlocked, buy, sell, tipOf, fee, drift, rand: null };
})(globalThis.LU);
