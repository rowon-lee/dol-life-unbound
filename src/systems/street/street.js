/* 거리 평판·해결사 (사이버펑크 묶음 5).
 *
 * 거리 평판 rep (0~100, 단계 = rep / 20: 아무도 아님·아는 얼굴·이름·전문가·전설)
 *   거리에서 눈에 띈 일로 오른다: 한탕 성공(heist:done, 피를 봤으면 더), 싸움판 승리·1위(body:fought),
 *   뒷골목 서열(crew:promoted), 경찰 따돌리기(police:fled)·현상금(police:bounty), 대응반 따돌리기(cyber:squad caught false),
 *   쓰러진 사람 살리기(hustle:saved), 특수부대 등급(specops:promoted), 해결사 일감.
 *   일감을 망치면 깎이고, 밀고가 들키면(crew:expelled snitch) 40 깎이고 1년 동안 밀고자 소문(streetRat).
 *   한동안 아무 일도 없으면 천천히 잊힌다(RULE.decayTau일 시간 상수). 이름을 바꾸면 처음부터.
 *   평판 20부터 상태 streetRep(심각도 = rep / 100): 강도가 덜 건드리고(city.mug), 경찰이 더 눈여겨보고(law.heat),
 *   회사 채용이 깎인다(career.hire).
 * 해결사 (엘크 거리 → LU Fixer, 19~5시)
 *   일감 게시판: 3일마다 셋, 평판 단계에 맞는 것만. 의뢰인은 조직·시민·기업(기업 이름은 도시의 corp.<id>).
 *   맡으면 그 자리에서 시간이 흐르고(<<pass>>), 일이 됐는지 먼저 굴린다(check: 힘 body:power 질의, 집중 mind.focus,
 *   신경 포트 cw_port, 운전 vehicle:ride 질의). 범죄 일감은 그다음 법의 law:offense 질의로 잡혔는지 정한다.
 *   보수는 현금, 해결사 몫(20% − 신뢰만큼, 최소 10%)을 뗀다. 기업 일감은 끝난 뒤 의뢰인이 입을 막으러 올 수 있다
 *   (betray: 보수 없이 city:assaulted { why: cleanup } → 응급 구조가 치명상을 굴린다).
 *   일하다 다칠 수 있다(body:hurt { src: fixer | guard }). 해결사는 가끔 잡혀가거나 죽어 사라진다(신뢰 0부터 새로).
 * 자기 씨앗 s.rng(시험은 LU.street.rand). 정산 npc(잊힘·해결사·게시판). 기분 기억 street:*. */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const r1 = (x) => Math.round(x * 10) / 10;
  const has = (id) => LU.conditions.has(id);
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  const TIERS = ['nobody', 'known', 'name', 'pro', 'legend'];
  const CORPS = ['argent', 'halcyon', 'orca', 'veil', 'nova', 'volta'];

  // 일감. tier 받을 수 있는 평판 단계, client 의뢰인, minutes 걸리는 시간, pay 보수(펜스, 물가 1),
  // check 일이 되는지(none | power | focus | port | drive), diff 기준 힘, night 밤에만(22~4시),
  // crime이 있으면 범죄: base 잡힐 확률, crime 원본 범죄 종류, pts·caughtPts, serious, why 혐의
  // hurt 다칠 확률과 종류(src), betray 기업 의뢰인이 입을 막으러 올 확률, rep 평판, stress 원본 스트레스
  const GIGS = {
    parcel: { tier: 0, client: 'gang', minutes: 120, pay: [8000, 15000], check: 'none', crime: { base: 0.08, crime: 'petty', pts: 30, caughtPts: 120, why: 'fx_parcel' }, hurt: { odds: 0.06, kinds: { bruise: 3, cut: 1 } }, rep: 3 },
    find: { tier: 0, client: 'citizen', minutes: 300, pay: [10000, 20000], check: 'focus', hurt: { odds: 0.04, kinds: { bruise: 2 } }, rep: 3, stress: 200, grim: 0.3 },
    guard: { tier: 1, client: 'citizen', minutes: 360, pay: [20000, 35000], check: 'power', diff: 80, legal: true, hurt: { odds: 0.25, kinds: { bruise: 3, cut: 2, fracture: 0.3 } }, rep: 4 },
    retrieve: { tier: 1, client: 'gang', minutes: 180, pay: [25000, 45000], check: 'power', diff: 100, crime: { base: 0.12, crime: 'assault', pts: 50, caughtPts: 200, why: 'fx_retrieve' }, hurt: { odds: 0.3, kinds: { bruise: 3, cut: 2 } }, rep: 5, stress: 300 },
    datajack: { tier: 2, client: 'corp', minutes: 240, pay: [60000, 120000], check: 'port', crime: { base: 0.15, crime: 'thievery', pts: 80, caughtPts: 300, serious: true, why: 'fx_datajack' }, betray: 0.08, rep: 7 },
    sabotage: { tier: 2, client: 'corp', minutes: 240, pay: [50000, 90000], check: 'none', night: true, crime: { base: 0.18, crime: 'destruction', pts: 100, caughtPts: 350, serious: true, why: 'fx_sabotage' }, betray: 0.06, rep: 6, news: true },
    escort: { tier: 3, client: 'gang', minutes: 480, pay: [120000, 200000], check: 'power', diff: 150, crime: { base: 0.1, crime: 'petty', pts: 60, caughtPts: 300, serious: true, why: 'fx_escort' }, hurt: { odds: 0.4, kinds: { cut: 3, fracture: 1, concussion: 0.5 }, lethal: 0.06 }, rep: 8, stress: 400 },
    extract: { tier: 4, client: 'corp', minutes: 600, pay: [400000, 800000], check: 'drive', diff: 180, crime: { base: 0.2, crime: 'assault', pts: 150, caughtPts: 500, serious: true, why: 'fx_extract' }, hurt: { odds: 0.5, kinds: { cut: 3, fracture: 1.5, concussion: 1 }, lethal: 0.1 }, betray: 0.15, rep: 12, stress: 600, news: true },
  };

  const RULE = {
    hours: [19, 5], // 해결사가 사무실에 있는 시각
    night: [22, 4],
    board: 3,
    boardDays: 3,
    tierAt: 20, // 평판 이만큼마다 한 단계
    repAt: 20, // 이만큼부터 streetRep 상태
    decayTau: 540,
    cut: { base: 0.2, min: 0.1 }, // 해결사 몫 = base − 0.1 × 신뢰/100
    trust: { ok: 4, fail: -5, quiet: 6, max: 100 },
    fail: -3, // 일을 망치면 평판
    caught: -2,
    check: { none: 0.85, power: 25, focusBase: 0.25, focusMul: 0.5, port: [0.3, 0.8], car: 0.15, repBonus: 500 },
    grimStress: 600, // 찾던 사람이 죽어 있었다
    fixerGone: 0.002, // 하루에 해결사가 잡혀가거나 죽을 확률
    rat: { cut: 40, days: 365 },
    gain: { heist: 12, heistBlood: 8, fightWin: 2, champ: 10, crewRank: 5, fled: 3, bounty: 8, squad: 6, saved: 2, specops: 4, net: 4, protest: 2, raceWin: 1, raceLegend: 4, hunt: 3 },
    news: [60, 80], // 이 평판을 처음 넘으면 신문
  };

  LU.conditions.define({
    id: 'streetRep',
    effects: [M('city.mug', 0.4), M('law.heat', 1.4), A('career.hire', -0.15), A('mind.mood', 3)],
  });
  LU.conditions.define({ id: 'streetRat', effects: [M('city.mug', 1.6), A('mind.mood', -8), A('mind.stressPerHour', 3)] });

  const st = () => LU.state.sys('street');
  const today = () => LU.state.core().day;
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);
  const money = (p) => LU.game.money(p);

  function rand() {
    if (LU.street && LU.street.rand) return LU.street.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x1f83d9ab) >>> 0;
    return LU.rng._next(s);
  }
  const randInt = (a, b) => a + Math.floor(rand() * (b - a + 1));

  function newFixer() {
    return { nick: Math.floor(rand() * 8), trust: 0, since: today() };
  }
  function fresh() {
    return { rng: null, rep: 0, peak: 0, last: null, fx: null, board: { day: null, list: [], n: 1 }, gigs: 0, failed: 0, earned: 0, rat: null, newsAt: 0 };
  }

  /* ---------- 평판 ---------- */
  function tier() {
    return clamp(Math.floor(st().rep / RULE.tierAt), 0, TIERS.length - 1);
  }
  function gain(x, why) {
    const s = st();
    if (!s || !(x !== 0)) return;
    if (x > 0) x *= LU.mod.value('street.fame', 1); // 공연가 특기
    const before = tier();
    s.rep = r1(clamp(s.rep + x, 0, 100));
    s.peak = Math.max(s.peak, s.rep);
    if (x > 0) s.last = today();
    const after = tier();
    if (after > before) LU.events.emit('street:rose', { tier: after, why: why || null });
    for (const at of RULE.news) {
      if (s.rep >= at && s.newsAt < at) {
        s.newsAt = at;
        LU.events.emit('news:item', { key: 'news.street.' + at, w: 3 });
      }
    }
    sync();
  }
  function rat() {
    const s = st();
    return s.rat != null && today() < s.rat;
  }

  /* ---------- 해결사 ---------- */
  function fixer() {
    const s = st();
    if (!s.fx) s.fx = newFixer();
    return s.fx;
  }
  function cutOf() {
    return Math.max(0.05, Math.max(RULE.cut.min, RULE.cut.base - 0.1 * (fixer().trust / 100)) + LU.mod.value('street.cut', 0));
  }
  function open(nowI) {
    const [a, b] = RULE.hours;
    return !!nowI && (nowI.hour >= a || nowI.hour < b);
  }
  function nightOk(nowI) {
    const [a, b] = RULE.night;
    return !!nowI && (nowI.hour >= a || nowI.hour < b);
  }
  /** 게시판(3일마다 새로) */
  function board() {
    const s = st();
    const d = today();
    if (s.board.day == null || d - s.board.day >= RULE.boardDays || !s.board.list.length) {
      const t = tier();
      const pool = Object.keys(GIGS).filter((k) => GIGS[k].tier <= t);
      const list = [];
      let left = pool.slice();
      for (let i = 0; i < RULE.board && pool.length; i++) {
        // 같은 일감은 가능하면 한 번만, 높은 단계 일감이 더 자주 나온다
        if (!left.length) left = pool.slice();
        const w = left.map((k) => 1 + GIGS[k].tier);
        let x = rand() * w.reduce((a, b) => a + b, 0);
        let k = left[left.length - 1];
        for (let j = 0; j < left.length; j++) {
          x -= w[j];
          if (x < 0) {
            k = left[j];
            break;
          }
        }
        left = left.filter((x2) => x2 !== k);
        const G = GIGS[k];
        const g = { n: s.board.n++, k, pay: Math.round(randInt(G.pay[0], G.pay[1]) / 100) * 100 };
        if (G.client === 'corp') g.corp = CORPS[Math.floor(rand() * CORPS.length)];
        list.push(g);
      }
      s.board = { day: d, list, n: s.board.n };
    }
    return s.board.list;
  }
  function payOf(g) {
    return Math.round(LU.pay.price(g.pay) / 100) * 100;
  }

  /** 일이 될 확률. use면 실제로 하는 것(무기가 닳고 탄을 쓴다), 아니면 보여 주기만 */
  function odds(g, V, use) {
    const G = GIGS[g.k];
    const C = RULE.check;
    const bonus = st().rep / C.repBonus;
    if (G.check === 'none') return clamp(C.none + bonus, 0.05, 0.97);
    if (G.check === 'focus') return clamp(C.focusBase + C.focusMul * LU.mod.value('mind.focus', 1) + bonus, 0.05, 0.95);
    if (G.check === 'port') return clamp((has('cw_port') ? C.port[1] : C.port[0]) + bonus + LU.mod.value('street.hack', 0), 0.05, 0.95);
    const q = { V: vars(V), fight: G.check === 'power', dry: !use }; // 힘 일감은 무기도 쓴다
    LU.events.emit('body:power', q);
    const p = typeof q.power === 'number' ? q.power : 50;
    let x = 1 / (1 + Math.exp(-(p - (G.diff || 0)) / C.power)) + bonus;
    if (G.check === 'drive') {
      const r = { at: 'Elk Street' };
      LU.events.emit('vehicle:ride', r);
      if (r.k) x += C.car;
    }
    return clamp(x, 0.03, 0.95);
  }

  /** 맡을 수 없는 까닭(없으면 null) */
  function blocked(g, nowI) {
    if (rat()) return 'street.why.rat';
    if (!open(nowI)) return 'street.why.closed';
    if (GIGS[g.k].night && !nightOk(nowI)) return 'street.why.night';
    return null;
  }

  /** 일감 하나. → { lines(덧붙는 줄), scene(직접 띄운 장면이면 true), ok, caught } */
  function work(n, V, nowI) {
    const s = st();
    V = vars(V);
    const g = board().find((x) => x.n === n);
    if (!g || blocked(g, nowI)) return null;
    const G = GIGS[g.k];
    const fx = fixer();
    s.board.list = s.board.list.filter((x) => x !== g);
    s.gigs += 1;
    const pay = payOf(g);
    const vv = { corp: g.corp ? LU.t('corp.' + g.corp) : '', pay: money(pay) };
    const more = [];
    if (G.stress && V) LU.game.add('stress', G.stress, V);
    // 일하다 다침
    if (G.hurt && rand() < G.hurt.odds) {
      LU.events.emit('body:hurt', { kinds: G.hurt.kinds, src: G.crime ? 'fixer' : 'guard', lethal: G.hurt.lethal });
      more.push({ key: 'street.after.hurt.' + g.k });
    }
    const exits = [{ label: 'street.exit.back', to: 'LU Fixer', minutes: 20 }];
    // 일이 됐나
    if (rand() >= odds(g, V, true)) {
      s.failed += 1;
      fx.trust = clamp(fx.trust + RULE.trust.fail, 0, RULE.trust.max);
      gain(RULE.fail);
      LU.events.emit('street:failed', { k: g.k });
      LU.events.emit('law:scene', { title: 'street.scene', lines: [{ key: 'street.fail.' + g.k, vars: vv }], exits });
      return { ok: false, caught: false, lines: more };
    }
    // 범죄면 법이 정한다(장면도 법이 만든다)
    if (G.crime) {
      const C = G.crime;
      const e = {
        V, base: C.base, price: pay, pts: C.pts, caughtPts: C.caughtPts, crime: C.crime, why: C.why, serious: !!C.serious,
        title: 'street.scene', okKey: 'street.ok.' + g.k, okVars: vv, caughtKey: 'street.caught.' + g.k,
        back: 'LU Fixer', exitLabel: 'street.exit.back', result: null,
      };
      LU.events.emit('law:offense', e);
      const r = e.result || { caught: false };
      if (r.caught) {
        gain(RULE.caught);
        if (r.out === 'charged' || r.out === 'arrest') {
          fx.trust = clamp(fx.trust + RULE.trust.quiet, 0, RULE.trust.max);
          more.push({ key: 'street.after.quiet' });
        }
        LU.events.emit('street:caught', { k: g.k });
        return { ok: true, caught: true, out: r.out || null, lines: more };
      }
    } else {
      LU.events.emit('law:scene', { title: 'street.scene', lines: [{ key: 'street.ok.' + g.k, vars: vv }], exits });
    }
    // 기업 의뢰인이 입을 막으러 왔다
    if (G.betray && rand() < G.betray) {
      more.push({ key: 'street.after.betray', vars: vv });
      LU.events.emit('city:assaulted', { kinds: { bruise: 2, cut: 3, fracture: 1 }, why: 'cleanup' });
      LU.events.emit('street:betrayed', { corp: g.corp || null });
      gain(Math.round(G.rep / 2));
      return { ok: true, caught: false, betrayed: true, lines: more };
    }
    // 찾던 사람이 이미 죽어 있었다
    if (G.grim && rand() < G.grim) {
      if (V) LU.game.add('stress', RULE.grimStress, V);
      more.push({ key: 'street.after.grim' });
    }
    const cut = Math.round((pay * cutOf()) / 100) * 100;
    const got = pay - cut;
    if (V) LU.game.add('money', got, V);
    s.earned += got;
    fx.trust = clamp(fx.trust + RULE.trust.ok, 0, RULE.trust.max);
    more.push({ key: 'street.after.paid', vars: { got: money(got), cut: money(cut) } });
    if (G.news) LU.events.emit('news:item', { key: 'news.street.' + g.k, vars: { corp: vv.corp }, w: 2 });
    gain(G.rep, 'gig');
    LU.events.emit('street:paid', { k: g.k, amount: got, corp: g.corp || null });
    return { ok: true, caught: false, got, cut, lines: more };
  }

  /* ---------- 상태 ---------- */
  function sync() {
    const s = st();
    if (!s) return;
    if (s.rep >= RULE.repAt) {
      const sev = clamp(s.rep / 100, 0.05, 1);
      const c = LU.conditions.get('streetRep');
      if (!c || Math.abs(c.severity - sev) > 1e-6) LU.conditions.apply('streetRep', { severity: sev, src: 'street' });
    } else if (has('streetRep')) LU.conditions.remove('streetRep');
    if (rat()) {
      if (!has('streetRat')) LU.conditions.apply('streetRat', { severity: 1, src: 'street' });
    } else if (has('streetRat')) LU.conditions.remove('streetRat');
  }

  LU.registerSystem({ id: 'street', init: fresh });

  const safe = (fn) => (e) => {
    try {
      if (st()) fn(e || {});
    } catch (err) {
      console.error('[LU] 거리 평판 처리 실패', err);
    }
  };
  const G2 = RULE.gain;
  LU.events.on('heist:done', safe((e) => gain(G2.heist + (e.blood ? G2.heistBlood : 0), 'heist')));
  LU.events.on('body:fought', safe((e) => {
    if (!e.win) return;
    const s = st();
    gain(G2.fightWin, 'fight');
    if (e.champ && !s.champ) {
      s.champ = true;
      gain(G2.champ, 'champ');
    }
  }));
  LU.events.on('crew:promoted', safe(() => gain(G2.crewRank, 'crew')));
  LU.events.on('police:fled', safe(() => gain(G2.fled, 'fled')));
  LU.events.on('police:bounty', safe(() => gain(G2.bounty, 'bounty')));
  LU.events.on('cyber:squad', safe((e) => {
    if (e.caught === false) gain(G2.squad, 'squad');
  }));
  LU.events.on('hustle:saved', safe(() => gain(G2.saved, 'saved')));
  // 보안 4 넘는 기업 서버를 끝까지 뚫으면 이름이 돈다
  LU.events.on('net:done', safe((e) => {
    if (e.ok && e.sec >= 4) gain(G2.net, 'net');
  }));
  LU.events.on('specops:promoted', safe(() => gain(G2.specops, 'specops')));
  LU.events.on('stage:protest', safe(() => gain(G2.protest, 'protest')));
  // 현상금 사냥: 3단계부터 잡으면 이름이 돈다
  LU.events.on('bounty:caught', safe((e) => {
    if ((e.level || 0) >= 3) gain(G2.hunt, 'hunt');
  }));
  LU.events.on('race:done', safe((e) => {
    if (e && e.won) gain(e.tier === 'legend' || e.tier === 'pink' ? G2.raceLegend : G2.raceWin, 'race');
  }));
  LU.events.on('crew:expelled', safe((e) => {
    if (e.why !== 'snitch') return;
    const s = st();
    s.rat = today() + RULE.rat.days;
    gain(-RULE.rat.cut);
    LU.events.emit('street:ratted', {});
  }));
  // 새 이름은 아무도 모른다
  LU.events.on('identity:changed', safe(() => {
    const s = st();
    s.rep = 0;
    s.peak = 0;
    s.last = null;
    s.rat = null;
    s.champ = false;
    s.newsAt = 0;
    if (s.fx) s.fx.trust = 0;
    sync();
  }));

  /* ---------- 정산 ---------- */
  LU.settle.on('npc', (ctx) => {
    const s = st();
    if (!s) return;
    const d = today();
    // 잊힘: 마지막으로 눈에 띈 뒤 하루가 지날 때마다
    if (s.rep > 0 && (s.last == null || d > s.last)) {
      const before = tier();
      s.rep = r1(s.rep * Math.exp(-ctx.days / RULE.decayTau));
      if (s.rep < 0.5) s.rep = 0;
      if (tier() < before) ctx.report('street.report.faded', { tier: LU.t('street.tier.' + TIERS[tier()]) });
    }
    // 해결사가 사라짐
    if (s.fx && !has('inLab') && rand() < 1 - Math.pow(1 - RULE.fixerGone, Math.min(ctx.days, 365))) {
      const why = rand() < 0.5 ? 'jailed' : 'dead';
      s.fx = newFixer();
      s.board = { day: null, list: [], n: s.board.n };
      ctx.report('street.report.fixer.' + why, null, 'warn');
      LU.events.emit('news:item', { key: 'news.street.fixer.' + why, w: 1 });
    }
    if (s.rat != null && d >= s.rat) s.rat = null;
    sync();
  });

  LU.street = { GIGS, TIERS, RULE, tier, gain, rat, fixer, cutOf, open, board, payOf, odds, blocked, work, sync, rand: null };
})(globalThis.LU);
