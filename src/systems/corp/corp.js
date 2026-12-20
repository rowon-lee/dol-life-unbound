/* 기업 지배 (사이버펑크 묶음 13).
 *
 * 도시의 기업 여섯(도시 corp.<id>와 같은 id)마다 힘 pw 0~100(50을 향하는 OU, 180일 시간 상수, 흔들림 15).
 * 도시 위탁 계약: 91일마다 힘이 가장 센 기업이 도시 일을 맡는다(바뀌면 신문). 숨은 상태 contract_<기업>:
 *   아르겐트 메디컬 부품 값(tech.repair ×1.15)·기분 −1 / 핼시온 금융 대출 금리 +3%p·신용 −20 / 베일 시큐리티 치안(law.heat ×1.15, city.mug ×0.9)
 *   / 오르카 해운 항만 독점(물가 +1%p/년) / 노바 식품 급식(econ.priceMul ×1.05) / 볼타 전력 요금·정전(스트레스 +1/시간, 물가 ×1.02).
 * 기업의 눈 heat[기업] 0~100(120일 시간 상수): 그 기업을 건드리면 오른다.
 *   넷 침입(net:done의 corp, 뚫으면 +20·막혀도 +8), 해결사 기업 일감(street:paid의 corp는 의뢰인: 다른 기업 하나가 표적, +15),
 *   한탕(heist:done 은행 → 핼시온 +25, 현금 수송차 → 베일 +25). 건드릴 때마다 그 기업 힘도 조금 깎인다.
 *   30 위 날마다 눈/100 × 2%로 민사 소송(corp:sued → 법), 50 위 corpBlacklist(채용 −0.25, 신용 −40),
 *   60 위 날마다 눈/100 × 3%로 보안팀 폭행(city:assaulted why corp, 응급 구조 치명 6%),
 *   85 위 날마다 4%로 지우러 옴(city:assaulted why corp, lethal 0.35) 뒤 눈 −40.
 *   이름을 바꿔도 기업은 얼굴과 지문으로 찾는다: 눈 ×0.6만 줄어든다.
 * 기업 거주 카드(핼시온 발급): 사무실 건물 로비 평일 9~18시, 졸업·자퇴 뒤, 전과 0.3 밑, 모든 기업 눈 30 밑.
 *   28일마다 £400 × 물가(정산 economy, 못 내면 끊김), 숨은 상태 corpCitizen(law.heat ×0.85, 인상 ×1.05, 신용 +30, 채용 +0.05).
 *   law:convicted·눈 30 위·못 냄이면 취소, 180일 다시 못 받음.
 * 시험에서는 harness loadMod가 RULE.off로 위탁·보복·힘 흔들림을 끄고 liveCorp로 켠다. 자기 씨앗 s.rng(시험은 LU.corp.rand). */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const has = (id) => LU.conditions.has(id);
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  const CORPS = ['argent', 'halcyon', 'orca', 'veil', 'nova', 'volta'];
  const CONTRACT = {
    argent: [M('tech.repair', 1.15), A('mind.mood', -1)],
    halcyon: [A('econ.loanRate', 0.03), A('econ.creditBonus', -20)],
    veil: [M('law.heat', 1.15), M('city.mug', 0.9)],
    orca: [A('econ.inflation', 0.01)],
    nova: [M('econ.priceMul', 1.05), M('food.block', 0.75)],
    volta: [A('mind.stressPerHour', 1), M('econ.priceMul', 1.02)],
  };

  const RULE = {
    off: false,
    pw: { tau: 180, sd: 15, hit: 3 },
    term: 91,
    tau: 120,
    hit: { netOk: 20, netFail: 8, gig: 15, heist: 25 },
    heist: { bank: 'halcyon', armored: 'veil' },
    sue: { at: 30, odds: 0.02, amount: [200000, 800000] },
    black: 50,
    beat: { at: 60, odds: 0.03, kinds: { bruise: 3, cut: 2, fracture: 0.8 } },
    kill: { at: 85, odds: 0.04, lethal: 0.35, kinds: { cut: 3, fracture: 1.5, concussion: 1 }, after: 40 },
    wash: 0.6,
    card: { fee: 40000, every: 28, record: 0.3, heat: 30, ban: 180, hours: [9, 18] },
  };

  for (const c of CORPS) LU.conditions.define({ id: 'contract_' + c, hidden: true, effects: CONTRACT[c] });
  LU.conditions.define({ id: 'corpBlacklist', effects: [A('career.hire', -0.25), A('econ.creditBonus', -40), A('mind.mood', -3)] });
  LU.conditions.define({ id: 'corpCitizen', hidden: true, effects: [M('law.heat', 0.85), M('social.impression', 1.05), A('econ.creditBonus', 30), A('career.hire', 0.05)] });

  const st = () => LU.state.sys('corp');
  const today = () => LU.state.core().day;
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);
  const sev = (id) => {
    const c = LU.conditions.get(id);
    return c ? (c.severity == null ? 1 : c.severity) : 0;
  };

  function rand() {
    if (LU.corp && LU.corp.rand) return LU.corp.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x0c0a9b17) >>> 0;
    return LU.rng._next(s);
  }
  function gauss() {
    const u = Math.max(1e-9, rand());
    const v = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  function fresh() {
    const pw = {};
    const heat = {};
    for (const c of CORPS) {
      pw[c] = 50;
      heat[c] = 0;
    }
    return { rng: null, pw, heat, contract: null, next: null, card: null, ban: null, sued: 0, beaten: 0, kills: 0, log: [] };
  }

  const top = () => {
    const s = st();
    return CORPS.reduce((a, c) => (s.heat[c] > s.heat[a] ? c : a), CORPS[0]);
  };
  const maxHeat = () => Math.max(...CORPS.map((c) => st().heat[c]));
  function strongest() {
    const s = st();
    return CORPS.reduce((a, c) => (s.pw[c] > s.pw[a] ? c : a), CORPS[0]);
  }

  /** 기업을 건드렸다: 눈이 오르고 힘이 조금 깎인다 */
  function hit(c, n, why) {
    const s = st();
    if (RULE.off || !s || !s.heat || s.heat[c] == null || has('inLab')) return 0;
    const before = s.heat[c];
    s.heat[c] = Math.round(clamp(before + n, 0, 100) * 10) / 10;
    s.pw[c] = Math.round(clamp(s.pw[c] - RULE.pw.hit * (n / 20), 0, 100) * 10) / 10;
    if (before < RULE.black && s.heat[c] >= RULE.black) s.log.push({ key: 'corp.report.blacklisted', vars: { corp: LU.t('corp.' + c) }, level: 'bad' });
    LU.events.emit('corp:noticed', { corp: c, add: n, why: why || null });
    sync();
    return s.heat[c];
  }

  /* ---------- 거주 카드 ---------- */
  const cardFee = () => Math.round(LU.pay.price(RULE.card.fee) / 100) * 100;
  function cardBlocked(V) {
    const s = st();
    if (!s) return 'corp.why.none';
    if (s.card) return 'corp.why.have';
    if (!has('graduate') && !has('dropout')) return 'corp.why.student';
    if (s.ban != null && today() < s.ban) return 'corp.why.ban';
    if (sev('record') >= RULE.card.record) return 'corp.why.record';
    if (maxHeat() >= RULE.card.heat) return 'corp.why.heat';
    if (!LU.pay.canPay(cardFee(), vars(V))) return 'corp.why.cash';
    return null;
  }
  function getCard(V) {
    const s = st();
    if (cardBlocked(V)) return 0;
    const fee = cardFee();
    if (!LU.pay.charge(fee, vars(V), 'corpCard')) return 0;
    s.card = { since: today(), next: today() + RULE.card.every };
    sync();
    LU.events.emit('corp:card', { on: true });
    return fee;
  }
  function dropCard(why) {
    const s = st();
    if (!s.card) return false;
    s.card = null;
    if (why !== 'quit') s.ban = today() + RULE.card.ban;
    if (why !== 'quit') s.log.push({ key: 'corp.report.cardLost.' + why, level: 'bad' });
    sync();
    LU.events.emit('corp:card', { on: false, why });
    if (why !== 'quit') LU.events.emit('corp:cardLost', { why });
    return true;
  }

  /* ---------- 정산 ---------- */
  function drift(days) {
    const s = st();
    const e = Math.exp(-days / RULE.pw.tau);
    const sd = RULE.pw.sd * Math.sqrt(1 - e * e);
    for (const c of CORPS) s.pw[c] = Math.round(clamp(50 + (s.pw[c] - 50) * e + sd * gauss(), 0, 100) * 10) / 10;
  }
  function award(ctx) {
    const s = st();
    const c = strongest();
    const old = s.contract;
    s.contract = c;
    s.next = today() + RULE.term;
    if (old && old !== c) {
      LU.events.emit('news:item', { key: 'news.corp.contract.' + c, vars: { corp: LU.t('corp.' + c), old: LU.t('corp.' + old) }, w: 3 });
      if (ctx) ctx.report('corp.report.contract', { corp: LU.t('corp.' + c), what: LU.t('corp.contract.' + c) }, 'warn');
    }
    LU.events.emit('corp:contract', { corp: c, old });
    return c;
  }
  function retaliate(ctx, V) {
    const s = st();
    const days = Math.min(ctx.days, 30);
    const c = top();
    const h = s.heat[c];
    const p = (odds) => 1 - Math.pow(1 - odds, days);
    const name = LU.t('corp.' + c);
    const shield = LU.mod.value('corp.shield', 1); // 이름난 기자는 함부로 못 건드린다
    if (h >= RULE.kill.at && rand() < p(RULE.kill.odds * shield)) {
      s.kills += 1;
      s.heat[c] = Math.max(0, h - RULE.kill.after);
      LU.events.emit('city:assaulted', { kinds: RULE.kill.kinds, why: 'corp', lethal: RULE.kill.lethal });
      LU.events.emit('corp:hit', { corp: c, kind: 'kill' });
      ctx.report('corp.report.kill', { corp: name }, 'bad');
      return 'kill';
    }
    if (h >= RULE.beat.at && rand() < p((h / 100) * RULE.beat.odds * shield)) {
      s.beaten += 1;
      LU.events.emit('city:assaulted', { kinds: RULE.beat.kinds, why: 'corp' });
      LU.events.emit('corp:hit', { corp: c, kind: 'beat' });
      ctx.report('corp.report.beat', { corp: name }, 'bad');
      return 'beat';
    }
    if (h >= RULE.sue.at && rand() < p((h / 100) * RULE.sue.odds)) {
      s.sued += 1;
      const [a, b] = RULE.sue.amount;
      const amount = Math.round(LU.pay.price(a + (b - a) * rand()) / 1000) * 1000;
      LU.events.emit('corp:sued', { creditor: 'corp_' + c, amount });
      LU.events.emit('corp:hit', { corp: c, kind: 'sue' });
      return 'sue';
    }
    return null;
  }

  function sync() {
    const s = st();
    if (!s) return;
    for (const c of CORPS) {
      const id = 'contract_' + c;
      if (!RULE.off && s.contract === c) LU.conditions.apply(id, { severity: 1, src: 'corp' });
      else if (has(id)) LU.conditions.remove(id);
    }
    if (maxHeat() >= RULE.black) LU.conditions.apply('corpBlacklist', { severity: 1, src: 'corp' });
    else if (has('corpBlacklist')) LU.conditions.remove('corpBlacklist');
    if (s.card) LU.conditions.apply('corpCitizen', { severity: 1, src: 'corp' });
    else if (has('corpCitizen')) LU.conditions.remove('corpCitizen');
  }

  LU.registerSystem({ id: 'corp', init: fresh });

  const safe = (f) => (e) => {
    try {
      if (!st()) return;
      f(e || {});
    } catch (err) {
      console.error('[LU] 기업 처리 실패', err);
    }
  };
  LU.events.on('net:done', safe((e) => {
    if (e.corp) hit(e.corp, e.ok ? RULE.hit.netOk : RULE.hit.netFail, 'net');
  }));
  LU.events.on('street:paid', safe((e) => {
    if (!e.corp) return;
    const others = CORPS.filter((c) => c !== e.corp);
    hit(others[Math.floor(rand() * others.length)], RULE.hit.gig, 'gig');
  }));
  LU.events.on('heist:done', safe((e) => {
    const c = RULE.heist[e.k];
    if (c) hit(c, RULE.hit.heist, 'heist');
  }));
  // 기자: 기사·방송이 기업의 눈을 올리고 힘을 깎는다, 입막음 돈을 받으면 눈이 내려간다, 위탁 기업을 묻는 질의
  LU.events.on('media:pressed', safe((e) => {
    const s = st();
    if (!e.corp || s.pw[e.corp] == null) return;
    if (e.heat > 0) hit(e.corp, e.heat, 'media');
    if (e.pw > 0 && !RULE.off) s.pw[e.corp] = Math.round(clamp(s.pw[e.corp] - e.pw, 0, 100) * 10) / 10;
  }));
  LU.events.on('media:hushed', safe((e) => {
    const s = st();
    if (e.corp && s.heat[e.corp] != null) s.heat[e.corp] = Math.max(0, s.heat[e.corp] - (e.heat || 0));
    sync();
  }));
  // 전속 계약(contract.js): 계약을 깨거나 빼돌려지면 그 기업의 눈이 오른다
  LU.events.on('corp:crossed', safe((e) => {
    const s = st();
    if (!e.corp || s.heat[e.corp] == null) return;
    if (e.heat > 0) hit(e.corp, e.heat, 'contract');
  }));
  // 떠돌이 일가를 따라 도시 밖에 나가 있었다: 기업의 눈이 식는다
  LU.events.on('nomad:away', safe((e) => {
    const s = st();
    const m = e.corp || 1;
    for (const c of CORPS) s.heat[c] = Math.round(s.heat[c] * m * 10) / 10;
    sync();
  }));
  // 기업 힘(주식이 읽는다)
  LU.events.on('corp:power', (q) => {
    const s = st();
    if (q && s && s.pw) q.pw = Object.assign({}, s.pw);
  });
  LU.events.on('corp:info', (q) => {
    const s = st();
    if (q && s && !RULE.off) q.contract = s.contract;
  });
  LU.events.on('identity:changed', safe(() => {
    const s = st();
    for (const c of CORPS) s.heat[c] = Math.round(s.heat[c] * RULE.wash * 10) / 10;
    if (s.card) dropCard('name');
    sync();
  }));
  LU.events.on('law:convicted', safe(() => {
    if (st().card) dropCard('record');
  }));
  LU.events.on('passage:end', safe(() => sync()));

  LU.settle.on('npc', (ctx) => {
    const s = st();
    if (!s) return;
    for (const l of s.log.splice(0)) ctx.report(l.key, l.vars, l.level);
    for (const c of CORPS) s.heat[c] = Math.round(s.heat[c] * Math.exp(-ctx.days / RULE.tau) * 10) / 10;
    if (s.card && maxHeat() >= RULE.card.heat) dropCard('heat');
    for (const l of s.log.splice(0)) ctx.report(l.key, l.vars, l.level);
    if (!RULE.off) {
      drift(ctx.days);
      if (s.next == null || today() >= s.next) award(s.next == null ? null : ctx);
      if (!has('inLab')) retaliate(ctx, vars());
    }
    sync();
  });
  LU.settle.on('economy', (ctx) => {
    const s = st();
    if (!s || !s.card || today() < s.card.next) return;
    const fee = cardFee();
    if (LU.pay.charge(fee, vars(), 'corpCard')) {
      s.card.next = today() + RULE.card.every;
      ctx.report('corp.report.cardPaid', { amount: LU.game.money(fee) });
    } else dropCard('unpaid');
    for (const l of s.log.splice(0)) ctx.report(l.key, l.vars, l.level);
    sync();
  });

  LU.corp = { CORPS, CONTRACT, RULE, hit, top, maxHeat, strongest, cardFee, cardBlocked, getCard, dropCard, drift, award, retaliate, sync, rand: null };
})(globalThis.LU);
