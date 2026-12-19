/* 기자·여론 (사이버펑크 묶음 14).
 *
 * 취재거리 leads: 기업과 부딪친 일이 기사 감이 된다(기업 c, 무게 w, 근거 q 0~1). 60일 시간 상수로 무게가 빠지고 5 밑이면 사라진다. 여섯까지.
 *   넷 침입 성공(net:done의 corp) w30 q.6 · 해결사 기업 일감(street:paid의 corp = 의뢰인) w25 q.5 · 기업 보안팀 폭행(corp:hit) w20 q.35
 *   · 개조 회수(cyber:repossessed → 아르겐트) w15 q.3 · 은행 추심(bank:collections → 핼시온) w10 q.3 · 연구소 탈출(lab:escaped → 아르겐트) w80 q.7
 *   · 언론 직업 근무(job:worked field journalist·photo·producer)마다 6%로 아무 기업 w20 q.4. 같은 기업·같은 종류면 합쳐서 무게 +5.
 * 자료 맞춰 보기(집, 2시간, 취재거리마다 하루 한 번): 근거 +0.15(기자 특기 role_media 심각도만큼 더), 20%로 기업이 알아챔(기업의 눈 +5).
 * 세이블 일보 편집국(사무실 건물 로비 평일 9~18시, 하루 한 번): 근거 0.3 밑이면 안 받는다. 도시 위탁을 맡은 기업 기사는 50% 묻힌다.
 *   실리면 원고료 w × £8 × 물가 × (1 + 신뢰/100) × (언론 직업이면 1.5), 이름 fame +w/4, 신뢰 +4(근거 0.5 밑이면 +1),
 *   기업의 눈 +w × 0.8·힘 −w/4(media:pressed → 기업), 신문. 근거 0.5 밑이면 (0.5 − 근거) × 1.5로 명예훼손 소송(media:sued → 법, w × £150)·신뢰 −15.
 * 해적 방송(집, 휴대폰이나 신경 포트, 하루 한 번): 돈 없음, 이름 없이 신뢰 +2, 기업의 눈 +w × 0.3·힘 −w/6. 15%로 추적돼 이름이 드러남(눈 +w × 0.8, 이름 +w/4, 근거가 약하면 소송도).
 * 입막음 돈: 무게 40 넘는 취재거리가 있으면 날마다 5%로 그 기업이 돈을 내밀어 옴(w × £25 × 물가, 3일). 받으면 현금·취재거리 지움·신뢰 −10·기업의 눈 −10(media:hushed).
 * 이름 fame 0~100(365일 시간 상수) 20 위면 숨은 상태 knownJournalist(인상 +0.05, 기업 보복 폭행·암살 확률 ×0.6 corp.shield).
 * 이름을 바꾸면 이름·신뢰가 처음으로. 연구소 안에서는 취재거리가 생기지 않는다. 자기 씨앗 s.rng(시험은 LU.media.rand). */
(function (LU) {
  'use strict';

  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const has = (id) => LU.conditions.has(id);
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });
  const CORPS = ['argent', 'halcyon', 'orca', 'veil', 'nova', 'volta'];

  const RULE = {
    tau: 60,
    min: 5,
    max: 6,
    merge: 5,
    src: {
      net: { w: 30, q: 0.6 },
      gig: { w: 25, q: 0.5 },
      beaten: { w: 20, q: 0.35 },
      repo: { w: 15, q: 0.3, c: 'argent' },
      debt: { w: 10, q: 0.3, c: 'halcyon' },
      lab: { w: 80, q: 0.7, c: 'argent' },
      job: { w: 20, q: 0.4, odds: 0.06, jobs: ['journalist', 'photo', 'producer'] },
    },
    dig: { minutes: 120, add: 0.15, notice: 0.2, heat: 5 },
    paper: { hours: [9, 18], minQ: 0.3, bury: 0.5, pay: 800, jobMul: 1.5, fame: 0.25, cred: 4, credWeak: 1, heat: 0.8, pw: 0.25, weak: 0.5, sueMul: 1.5, sue: 15000, credSued: 15, jobs: ['journalist', 'photo', 'producer', 'announcer', 'writer'] },
    feed: { cred: 2, heat: 0.3, pw: 1 / 6, trace: 0.15 },
    hush: { need: 40, odds: 0.05, pay: 2500, days: 3, cred: 10, heat: 10 },
    fameTau: 365,
    known: 20,
    cred0: 30,
  };

  LU.conditions.define({ id: 'knownJournalist', hidden: true, effects: [A('social.impression', 0.05), M('corp.shield', 0.6)] });

  const st = () => LU.state.sys('media');
  const today = () => LU.state.core().day;
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);
  const sev = (id) => {
    const c = LU.conditions.get(id);
    return c ? (c.severity == null ? 1 : c.severity) : 0;
  };
  const round1 = (x) => Math.round(x * 10) / 10;
  const price = (p) => Math.round(LU.pay.price(p) / 100) * 100;

  function rand() {
    if (LU.media && LU.media.rand) return LU.media.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x3ed1a7c5) >>> 0;
    return LU.rng._next(s);
  }

  function fresh() {
    return { rng: null, leads: [], n: 0, fame: 0, cred: RULE.cred0, offer: null, pitched: null, fed: null, pubs: 0, job: null, log: [] };
  }

  /** 취재거리를 더한다 */
  function addLead(k, c, w, q) {
    const s = st();
    if (!s || has('inLab') || CORPS.indexOf(c) < 0) return null;
    const same = s.leads.find((l) => l.c === c && l.k === k);
    if (same) {
      same.w = round1(Math.max(same.w, w) + RULE.merge);
      same.q = Math.max(same.q, q);
      return same;
    }
    const l = { id: ++s.n, k, c, w, q, day: today(), dug: null };
    s.leads.push(l);
    s.leads.sort((a, b) => b.w - a.w);
    if (s.leads.length > RULE.max) s.leads.length = RULE.max;
    if (s.leads.indexOf(l) >= 0) s.log.push({ key: 'media.report.lead', vars: { lead: leadText(l) } });
    return s.leads.indexOf(l) >= 0 ? l : null;
  }
  const leadText = (l) => LU.t('media.lead.' + l.k, { corp: LU.t('corp.' + l.c) });
  const find = (id) => st().leads.find((l) => l.id === id) || null;
  const drop = (id) => {
    const s = st();
    s.leads = s.leads.filter((l) => l.id !== id);
    if (s.offer && s.offer.id === id) s.offer = null;
  };
  function mediaJob() {
    const s = st();
    return s.job && RULE.paper.jobs.indexOf(s.job) >= 0;
  }
  function contractHolder() {
    const q = { contract: null };
    LU.events.emit('corp:info', q);
    return q.contract;
  }
  function phoneOk() {
    return !has('noPhone') || has('cw_port');
  }

  /* ---------- 자료 맞춰 보기 ---------- */
  function digBlocked(id) {
    const l = find(id);
    if (!l) return 'media.why.none';
    if (l.dug === today()) return 'media.why.dugToday';
    if (l.q >= 1) return 'media.why.full';
    return null;
  }
  function dig(id) {
    const l = find(id);
    if (!l || digBlocked(id)) return null;
    l.dug = today();
    const add = RULE.dig.add * (1 + sev('role_media'));
    l.q = Math.min(1, Math.round((l.q + add) * 100) / 100);
    const noticed = rand() < RULE.dig.notice;
    if (noticed) LU.events.emit('media:pressed', { corp: l.c, heat: RULE.dig.heat, pw: 0, why: 'dig' });
    return { q: l.q, noticed };
  }

  /* ---------- 신문사 ---------- */
  function payFor(l) {
    const s = st();
    return price(l.w * RULE.paper.pay * (1 + s.cred / 100) * (mediaJob() ? RULE.paper.jobMul : 1));
  }
  function paperBlocked(id) {
    const s = st();
    const l = find(id);
    if (!l) return 'media.why.none';
    if (s.pitched === today()) return 'media.why.pitched';
    if (l.q < RULE.paper.minQ) return 'media.why.thin';
    return null;
  }
  /** 실린 뒤: 이름·신뢰·기업·소송 */
  function aftermath(l, named, lines) {
    const s = st();
    const P = RULE.paper;
    if (named) s.fame = round1(clamp(s.fame + l.w * P.fame, 0, 100));
    if (named && l.q < P.weak && rand() < (P.weak - l.q) * P.sueMul) {
      const amount = price(l.w * P.sue);
      s.cred = clamp(s.cred - P.credSued, 0, 100);
      LU.events.emit('media:sued', { creditor: 'corp_' + l.c, amount });
      lines.push({ key: 'media.after.sued', vars: { corp: LU.t('corp.' + l.c), amount: LU.game.money(amount) } });
    }
    sync();
  }
  function pitch(id, V) {
    const s = st();
    const l = find(id);
    if (!l || paperBlocked(id)) return null;
    s.pitched = today();
    const lines = [];
    if (l.c === contractHolder() && rand() < RULE.paper.bury) {
      lines.push({ key: 'media.paper.buried', vars: { corp: LU.t('corp.' + l.c) } });
      return { ok: false, lines };
    }
    const pay = payFor(l);
    LU.pay.income(pay, vars(V), 'story');
    s.cred = clamp(s.cred + (l.q >= RULE.paper.weak ? RULE.paper.cred : RULE.paper.credWeak), 0, 100);
    s.pubs += 1;
    lines.push({ key: 'media.paper.ok', vars: { corp: LU.t('corp.' + l.c), pay: LU.game.money(pay) } });
    LU.events.emit('media:pressed', { corp: l.c, heat: Math.round(l.w * RULE.paper.heat), pw: round1(l.w * RULE.paper.pw), why: 'paper' });
    LU.events.emit('news:item', { key: 'news.media.story.' + l.c, vars: { corp: LU.t('corp.' + l.c) }, w: 3 });
    LU.events.emit('media:published', { corp: l.c, w: l.w, named: true });
    drop(id);
    aftermath(l, true, lines);
    return { ok: true, pay, lines };
  }

  /* ---------- 해적 방송 ---------- */
  function feedBlocked(id) {
    const s = st();
    if (!find(id)) return 'media.why.none';
    if (!phoneOk()) return 'media.why.phone';
    if (s.fed === today()) return 'media.why.fed';
    return null;
  }
  function feed(id) {
    const s = st();
    const l = find(id);
    if (!l || feedBlocked(id)) return null;
    s.fed = today();
    const lines = [];
    const traced = rand() < RULE.feed.trace;
    s.cred = clamp(s.cred + RULE.feed.cred, 0, 100);
    const heat = traced ? RULE.paper.heat : RULE.feed.heat;
    LU.events.emit('media:pressed', { corp: l.c, heat: Math.round(l.w * heat), pw: round1(l.w * RULE.feed.pw), why: 'feed' });
    LU.events.emit('news:item', { key: 'news.media.pirate', vars: { corp: LU.t('corp.' + l.c) }, w: 2 });
    LU.events.emit('media:published', { corp: l.c, w: l.w, named: traced });
    lines.push({ key: 'media.feed.ok', vars: { corp: LU.t('corp.' + l.c) } });
    if (traced) lines.push({ key: 'media.feed.traced', vars: { corp: LU.t('corp.' + l.c) } });
    drop(id);
    aftermath(l, traced, lines);
    return { traced, lines };
  }

  /* ---------- 입막음 돈 ---------- */
  function takeHush(V) {
    const s = st();
    const o = s.offer;
    if (!o || today() > o.until) return null;
    LU.game.add('money', o.amount, vars(V)); // 봉투에 든 현금
    s.cred = clamp(s.cred - RULE.hush.cred, 0, 100);
    drop(o.id);
    s.offer = null;
    LU.events.emit('media:hushed', { corp: o.c, heat: RULE.hush.heat });
    sync();
    return o;
  }
  function refuseHush() {
    const s = st();
    if (!s.offer) return false;
    s.offer = null;
    return true;
  }

  function sync() {
    const s = st();
    if (!s) return;
    if (s.fame >= RULE.known) LU.conditions.apply('knownJournalist', { severity: 1, src: 'media' });
    else if (has('knownJournalist')) LU.conditions.remove('knownJournalist');
  }

  LU.registerSystem({ id: 'media', init: fresh });

  const safe = (f) => (e) => {
    try {
      if (!st()) return;
      f(e || {});
    } catch (err) {
      console.error('[LU] 기자 처리 실패', err);
    }
  };
  const R = RULE.src;
  LU.events.on('net:done', safe((e) => {
    if (e.ok && e.corp) addLead('net', e.corp, R.net.w, R.net.q);
  }));
  LU.events.on('street:paid', safe((e) => {
    if (e.corp) addLead('gig', e.corp, R.gig.w, R.gig.q);
  }));
  LU.events.on('corp:hit', safe((e) => {
    if (e.corp && e.kind !== 'sue') addLead('beaten', e.corp, R.beaten.w, R.beaten.q);
  }));
  LU.events.on('cyber:repossessed', safe(() => addLead('repo', R.repo.c, R.repo.w, R.repo.q)));
  LU.events.on('bank:collections', safe(() => addLead('debt', R.debt.c, R.debt.w, R.debt.q)));
  LU.events.on('lab:escaped', safe(() => addLead('lab', R.lab.c, R.lab.w, R.lab.q)));
  LU.events.on('job:worked', safe((e) => {
    st().job = e.field || null;
    if (R.job.jobs.indexOf(e.field) >= 0 && rand() < R.job.odds) addLead('job', CORPS[Math.floor(rand() * CORPS.length)], R.job.w, R.job.q);
  }));
  for (const ev of ['job:quit', 'job:fired', 'job:retired']) LU.events.on(ev, safe(() => (st().job = null)));
  LU.events.on('identity:changed', safe(() => {
    const s = st();
    s.fame = 0;
    s.cred = RULE.cred0;
    s.offer = null;
    sync();
  }));
  LU.events.on('passage:end', safe(() => sync()));

  LU.settle.on('npc', (ctx) => {
    const s = st();
    if (!s) return;
    const e = Math.exp(-ctx.days / RULE.tau);
    for (const l of s.leads) l.w = round1(l.w * e);
    s.leads = s.leads.filter((l) => l.w >= RULE.min);
    if (s.offer && (today() > s.offer.until || !find(s.offer.id))) s.offer = null;
    s.fame = round1(s.fame * Math.exp(-ctx.days / RULE.fameTau));
    if (!s.offer && !has('inLab')) {
      const big = s.leads.find((l) => l.w >= RULE.hush.need);
      if (big && rand() < 1 - Math.pow(1 - RULE.hush.odds, Math.min(ctx.days, 30))) {
        s.offer = { id: big.id, c: big.c, amount: price(big.w * RULE.hush.pay), until: today() + RULE.hush.days };
        ctx.report('media.report.hush', { corp: LU.t('corp.' + big.c), amount: LU.game.money(s.offer.amount), lead: leadText(big) }, 'warn');
      }
    }
    for (const l of s.log.splice(0)) ctx.report(l.key, l.vars, l.level);
    sync();
  });

  LU.media = { RULE, CORPS, addLead, leadText, find, digBlocked, dig, payFor, paperBlocked, pitch, feedBlocked, feed, takeHush, refuseHush, mediaJob, phoneOk, sync, rand: null };
})(globalThis.LU);
