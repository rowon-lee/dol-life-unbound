/* 뒷골목 (조직·일거리). 공단 골목 컨테이너 사무실(LU Den, 인더스트리얼 골목에서 18~6시)에서 일을 받는다.
 *
 *   일거리  날마다 셋이 칠판에 붙는다(서열에 맞는 것만). 망보기·운반·차 부품 털기·약 팔기·수금·빈집 털기·혼내 주기·
 *           불 지르기·밀수 하역. 한 건마다 법이 잡혔는지 정한다(law:offense 질의: 단속·손재주·전과대로 훈방·벌금·기소·체포).
 *           안 잡히면 현금(서열 배수). 물건이 모자라면(운반) 그 값이 빚이 되고, 잡혀서 압수되면(약) 물건값이 빚이 된다.
 *           수금·혼내 주기는 맞을 수 있고(body:hurt), 빈집에 사람이 있으면 폭행이 붙고, 불 속에 사람이 있었으면 죄책감이 1년 간다.
 *   서열    심부름꾼(밖의 사람) → 막내 → 행동대원 → 실장 → 부두목. 신뢰·한 일·지낸 날이 기준을 넘으면 정산 때 오른다.
 *           식구가 되면(막내부터) 주마다 상납금을 현금으로 낸다. 못 내면 1.5배가 빚이 되고, 빚은 주마다 8%씩 불어난다.
 *           빚을 14일 넘게 못 갚으면 수금하러 와서 지갑을 털고 때린다. 빚이 £3,000을 넘으면 일당이 빚부터 갚는다.
 *   주목    한 일만큼 조직이 경찰 눈에 띈다(heat, 30일 시간 상수). 단속이 나오면 서열이 높을수록 기소(범죄단체 활동).
 *           단속 뒤 조직이 대신 들어갈 사람을 찾으면(총대) 3일 안에 정한다: 받으면 유죄를 인정하는 기소(plead),
 *           형을 치르면 약속한 돈의 전부·절반·한 푼도 못 받고 서열이 오른다. 거절하면 신뢰가 깎이고 맞을 수 있다.
 *   명의    통장(계좌가 있어야)·휴대폰(가방에 있어야)·바지사장(막내부터, 28일마다 용돈)을 빌려준다. 날짜가 지나면 터진다:
 *           crew:nameUsed { kind, claim, charge } → 은행이 지급 정지·신용점수를 깎고, 법이 기소·피해자/통신사/세무서 소송을 건다.
 *   밀고    경찰서에서 조직 일을 털어놓으면 내 형사 사건 하나가 없어진다(crew:snitched). 날마다 들킬 확률이 쌓이고,
 *           들키면 쫓겨나고 낙인(crewMarked 1년), 맞고, 반쯤은 집에 불이 난다(crew:torched → 주거). 빚은 두 배로 남는다.
 *   손 씻기 탈퇴비(서열 × £500)를 내거나 손가락 하나를 내놓는다(fingerCut, 평생). 빚이 있으면 돈으로는 못 나간다.
 *   전쟁    가끔 다른 조직과 구역 다툼이 붙는다(10~25일): 일당 ×1.4, 다칠 확률 +, 식구는 밤길에서 맞을 수 있다.
 *   보스    도시 권력의 부두 보스 자리가 바뀌면(power:seated) 서열이 하나 내려가고 신뢰가 반이 된다. 실장 위는 충성 세금·폭행.
 * 정산은 npc 단계. 다른 시스템과는 상태·이벤트·결제 창구로만 이어진다. 돈은 현금으로 받고(LU.game) 상납·빚은 지갑에서 낸다. */
(function (LU) {
  'use strict';
  const { RANKS, GIGS, NAMES, RULE } = LU.crewData;
  const DAY = 1440;
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  /** 뒷골목의 난수: 저장된 자기 씨앗으로 굴린다(다른 시스템의 난수 순서를 건드리지 않는다). 시험은 LU.crew.rand로 바꾼다 */
  function R() {
    if (LU.crew && LU.crew.rand) return LU.crew.rand();
    const s = st();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x5bd1e995) >>> 0;
    return LU.rng._next(s);
  }
  const randInt = (a, b) => a + Math.floor(R() * (b - a + 1));
  const chance = (p, days) => 1 - Math.pow(1 - clamp(p, 0, 1), days);
  const st = () => LU.state.sys('crew');
  const today = () => LU.state.core().day;
  const money = (p) => LU.game.money(p);
  const round100 = (p) => Math.round(p / 100) * 100;
  const vars = (V) => V || (typeof State !== 'undefined' && State.variables ? State.variables : null);
  const cash = (V) => LU.game.get('money', vars(V));

  LU.conditions.define({ id: 'crewMember', effects: [M('city.mug', 0.4), A('career.hire', -0.05)] });
  LU.conditions.define({ id: 'crewDebt', effects: [A('mind.mood', -8), A('mind.stressPerHour', 6)] });
  LU.conditions.define({ id: 'crewMarked', effects: [A('mind.mood', -14), A('mind.stressPerHour', 8), M('city.mug', 2)] });
  LU.conditions.define({ id: 'crewWar', effects: [A('mind.mood', -3), A('mind.stressPerHour', 2)] });
  LU.conditions.define({ id: 'arsonGuilt', effects: [A('mind.mood', -10), A('mind.stressPerHour', 2)] });
  LU.conditions.define({ id: 'fingerCut', effects: [M('body.workPerf', 0.92), M('social.impression', 0.95)] });

  function fresh() {
    return {
      rank: 0, rep: 0, gigs: 0, joined: null, left: null,
      debt: 0, debtSince: null, lastCollect: null, duesPaid: null,
      heat: 0, board: { day: null, list: [] }, next: 1,
      named: {}, fall: null, promise: null, snitch: null, marked: null, war: null, finger: false,
      earned: 0, log: [], rng: null,
    };
  }

  const sys = LU.registerSystem({ id: 'crew', RANKS, GIGS, NAMES, RULE, init: fresh });

  /* ---------- 서열 ---------- */
  const member = () => st().rank >= 1;
  const rankOf = () => RANKS[st().rank] || RANKS[0];
  const rankName = (r) => LU.t('crew.rank.' + RANKS[r == null ? st().rank : r].id);
  const marked = () => LU.conditions.has('crewMarked');

  function sync() {
    const s = st();
    if (member()) LU.conditions.apply('crewMember', { severity: s.rank / 4, src: 'crew' });
    else if (LU.conditions.has('crewMember')) LU.conditions.remove('crewMember');
    if (s.debt > 0) LU.conditions.apply('crewDebt', { severity: clamp(s.debt / RULE.debtWork, 0.1, 1), src: 'crew' });
    else if (LU.conditions.has('crewDebt')) LU.conditions.remove('crewDebt');
    if (s.war && member()) LU.conditions.apply('crewWar', { severity: 1, src: 'crew' });
    else if (LU.conditions.has('crewWar')) LU.conditions.remove('crewWar');
  }

  function addDebt(amount) {
    const s = st();
    if (!(amount > 0)) return 0;
    if (!(s.debt > 0)) s.debtSince = today();
    s.debt = Math.min(RULE.debtMax, Math.round(s.debt + amount));
    sync();
    return amount;
  }

  /** 빚을 갚는다(지갑에서). 갚은 돈 */
  function payDebt(amount, V) {
    const s = st();
    amount = Math.min(Math.round(amount), s.debt, cash(V));
    if (!(amount > 0)) return 0;
    if (!LU.pay.charge(amount, vars(V), 'crew')) return 0;
    s.debt -= amount;
    if (s.debt <= 0) {
      s.debt = 0;
      s.debtSince = null;
    } else s.debtSince = today(); // 조금이라도 갚으면 수금은 다시 14일 뒤
    sync();
    return amount;
  }

  /** 맞는다: 부상·스트레스, 지갑을 털어 빚을 깎는다(take) */
  function beat(V, why, take) {
    const s = st();
    LU.events.emit('city:assaulted', { kinds: RULE.beatKinds, why: 'crew' });
    LU.game.add('stress', RULE.beatStress, vars(V));
    let taken = 0;
    if (take) {
      taken = LU.pay.lose(cash(V), vars(V), 'crew');
      if (taken > 0 && s.debt > 0) {
        s.debt = Math.max(0, s.debt - taken);
        if (s.debt === 0) s.debtSince = null;
      }
    }
    LU.events.emit('crew:beaten', { why });
    sync();
    return taken;
  }

  /* ---------- 일거리 판 ---------- */
  function boardKinds(rank) {
    return Object.keys(GIGS).filter((k) => GIGS[k].rank <= rank);
  }

  function rollBoard() {
    const s = st();
    const pool = boardKinds(s.rank);
    const list = [];
    while (list.length < RULE.board && pool.length) {
      const i = Math.floor(R() * pool.length);
      const k = pool.splice(i, 1)[0];
      const G = GIGS[k];
      list.push({ n: s.next++, k, pay: randInt(G.pay[0], G.pay[1]) });
    }
    s.board = { day: today(), list };
    return list;
  }

  function board() {
    const s = st();
    if (s.board.day !== today()) rollBoard();
    return s.board.list;
  }

  const inHours = (h, [a, b]) => (a < b ? h >= a && h < b : h >= a || h < b);
  const denOpen = (now) => inHours(now.hour, RULE.hours);

  /** 이 일의 일당(펜스): 물가·서열 배수·전쟁 */
  function payOf(g) {
    const s = st();
    return round100(LU.pay.price(g.pay) * rankOf().cut * (s.war ? RULE.war.pay : 1));
  }

  /** 일을 못 받는 까닭(i18n 키) 또는 null */
  function blocked(g, now) {
    const G = GIGS[g.k];
    if (!G) return 'crew.why.gone';
    if (G.night && !inHours(now.hour, RULE.nightHours)) return 'crew.why.night';
    if (G.tool) {
      const q = { k: G.tool, dry: true, done: false };
      LU.events.emit('item:use', q);
      if (!q.done) return 'crew.why.tool.' + G.tool;
    }
    return null;
  }

  /** 일 한 건. → { caught, out, lines: [{ key, vars }] } (결과 장면은 법이 LU Scene에 만든다) */
  function work(n, V, now) {
    const s = st();
    V = vars(V);
    const g = board().find((x) => x.n === n);
    if (!g || blocked(g, now)) return null;
    const G = GIGS[g.k];
    if (G.tool) LU.events.emit('item:use', { k: G.tool, done: false });
    const pay = payOf(g);
    const war = !!s.war;
    let base = G.base;
    let why = 'crew_' + g.k;
    let occupied = false;
    let death = false;
    if (G.occupied && R() < G.occupied) {
      occupied = true;
      base += 0.15;
      why = 'crew_burglaryAssault';
    }
    if (G.death && R() < G.death) {
      death = true;
      why = 'crew_arsonDeath';
    }
    const e = {
      V, base, price: pay, pts: G.pts, caughtPts: G.caughtPts, crime: G.crime, why,
      serious: !!G.serious, title: 'crew.scene', okKey: 'crew.gig.ok.' + g.k, okVars: { pay: money(pay) }, caughtKey: 'crew.gig.caught.' + g.k,
      back: 'LU Den', exitLabel: 'crew.exit.den', result: null,
    };
    LU.events.emit('law:offense', e);
    const r = e.result || { caught: false };
    s.board.list = s.board.list.filter((x) => x !== g);
    s.gigs += 1;
    const lines = [];
    if (occupied) {
      if (G.stress) LU.game.add('stress', G.stress, V);
      lines.push({ key: 'crew.after.occupied' });
    }
    if (death) {
      LU.conditions.apply('arsonGuilt', { severity: 1, until: LU.clock.now() + RULE.guiltDays * DAY, src: 'crew' });
      LU.events.emit('news:item', { key: 'news.crew.arsonDeath', w: 6 });
      LU.events.emit('crew:killed', {});
      lines.push({ key: r.caught ? 'crew.after.deathCaught' : 'crew.after.death' });
    }
    if (!r.caught) {
      s.rep = Math.min(100, s.rep + G.rep);
      s.heat = Math.min(100, s.heat + G.heat);
      let got = pay;
      if (s.debt >= RULE.debtWork) {
        const cut = Math.min(s.debt, pay);
        s.debt -= cut;
        got -= cut;
        if (s.debt <= 0) {
          s.debt = 0;
          s.debtSince = null;
        }
        lines.push({ key: 'crew.after.toDebt', vars: { amount: money(cut), left: money(s.debt) } });
      }
      if (got > 0) {
        LU.game.add('money', got, V);
        s.earned += got;
      }
      if (G.stress && !occupied) LU.game.add('stress', G.stress, V);
      const hurt = (G.hurt || 0) + (war && G.hurt ? RULE.war.hurt : 0);
      if (hurt && R() < hurt) {
        LU.events.emit('body:hurt', { kinds: RULE.hurtKinds, src: 'crewjob' });
        lines.push({ key: 'crew.after.hurt.' + g.k });
      }
      if (G.short && R() < G.short) {
        const d = round100(LU.pay.price(randInt(G.debt[0], G.debt[1])));
        addDebt(d);
        lines.push({ key: 'crew.after.short', vars: { amount: money(d) } });
      }
      if (g.k === 'burglary' || g.k === 'smuggle') LU.events.emit('news:item', { key: 'news.crew.' + g.k, w: 2 });
    } else {
      s.heat = Math.min(100, s.heat + G.heat * 3);
      if (G.seize) {
        const d = round100(LU.pay.price(randInt(G.seize[0], G.seize[1])));
        addDebt(d);
        lines.push({ key: 'crew.after.seized', vars: { amount: money(d) } });
      }
      if (r.out === 'charged' || r.out === 'arrest') {
        s.rep = Math.min(100, s.rep + RULE.quiet);
        lines.push({ key: 'crew.after.quiet' });
      }
    }
    LU.events.emit('crew:worked', { kind: g.k, caught: !!r.caught });
    sync();
    return { caught: !!r.caught, out: r.out || null, pay, lines };
  }

  /* ---------- 식구 되기·나가기 ---------- */
  function canJoin() {
    const s = st();
    if (member() || marked()) return false;
    if (s.left != null && today() - s.left < RULE.leave.banDays) return false;
    return s.rep >= RULE.joinRep && s.gigs >= RULE.joinGigs;
  }

  function join() {
    const s = st();
    if (!canJoin()) return null;
    s.rank = 1;
    s.joined = today();
    s.duesPaid = today();
    s.board.day = null; // 새 서열에 맞는 일거리
    LU.events.emit('crew:joined', {});
    sync();
    return { rank: s.rank };
  }

  const leaveFee = () => round100(LU.pay.price(RULE.leave.fee * st().rank));

  /** 손 씻기: how = 'pay' | 'finger' */
  function leave(how, V) {
    const s = st();
    if (!member()) return null;
    if (how === 'pay') {
      if (s.debt > 0) return null;
      const fee = leaveFee();
      if (cash(V) < fee || !LU.pay.charge(fee, vars(V), 'crew')) return null;
    } else if (how === 'finger') {
      if (s.finger) return null;
      s.finger = true;
      LU.conditions.apply('fingerCut', { severity: 1, src: 'crew' });
      LU.events.emit('body:hurt', { kinds: { cut: 1 }, part: 'armL', src: 'finger' });
      LU.game.add('stress', RULE.beatStress, vars(V));
    } else return null;
    const was = s.rank;
    s.rank = 0;
    s.rep = Math.min(s.rep, 10);
    s.joined = null;
    s.left = today();
    s.fall = null;
    s.board.day = null;
    LU.events.emit('crew:left', { how, rank: was });
    sync();
    return { how, rank: was };
  }

  /* ---------- 명의 ---------- */
  /** 명의를 빌려줄 수 있는지: 없으면 그 까닭 키 */
  function nameBlocked(kind) {
    const s = st();
    const N = NAMES[kind];
    if (!N) return 'crew.why.gone';
    if (s.named[kind]) return 'crew.why.lent';
    if (s.rank < N.rank) return 'crew.why.rank';
    if (N.needs === 'bank') {
      const q = { has: false, frozen: false };
      LU.events.emit('bank:has', q);
      if (!q.has) return 'crew.why.noAccount';
      if (q.frozen) return 'crew.why.frozen';
    }
    if (N.needs === 'phone') {
      const q = { k: 'phone', dry: true, done: false };
      LU.events.emit('item:handOver', q);
      if (!q.done) return 'crew.why.noPhone';
    }
    return null;
  }

  const namePay = (kind) => round100(LU.pay.price(NAMES[kind].pay || NAMES[kind].monthly));

  function lend(kind, V) {
    const s = st();
    if (nameBlocked(kind)) return null;
    const N = NAMES[kind];
    if (N.needs === 'phone') {
      const q = { k: 'phone', dry: false, done: false };
      LU.events.emit('item:handOver', q);
      if (!q.done) return null;
    }
    const d = today();
    const x = { day: d, at: d + randInt(N.fallout[0], N.fallout[1]), hit: null };
    const pay = namePay(kind);
    if (N.monthly) x.nextPay = d + 28;
    if (N.pay) {
      LU.game.add('money', pay, vars(V));
      s.earned += pay;
    }
    s.named[kind] = x;
    s.rep = Math.min(100, s.rep + 2);
    LU.events.emit('crew:lent', { kind });
    return { kind, pay };
  }

  function nameSettle(ctx, V) {
    const s = st();
    const d = today();
    for (const kind of Object.keys(s.named)) {
      const x = s.named[kind];
      const N = NAMES[kind];
      if (!N) {
        delete s.named[kind];
        continue;
      }
      if (x.hit != null) {
        if (d - x.hit > 60) delete s.named[kind];
        continue;
      }
      // 바지사장 용돈: 터지기 전까지 28일마다(밀린 만큼 한 번에)
      if (N.monthly && x.nextPay != null && d >= x.nextPay) {
        const until = Math.min(d, x.at);
        const k = until >= x.nextPay ? Math.floor((until - x.nextPay) / 28) + 1 : 0;
        if (k > 0) {
          const amt = namePay(kind) * k;
          LU.game.add('money', amt, V);
          s.earned += amt;
          x.nextPay += 28 * k;
          ctx.report('crew.report.ceoPay', { amount: money(amt) }, 'info');
        }
      }
      if (d >= x.at) {
        x.hit = d;
        const claim = round100(LU.pay.price(randInt(N.claim[0], N.claim[1])));
        const charged = R() < N.charge;
        LU.events.emit('crew:nameUsed', { kind, claim, charge: charged });
        LU.events.emit('news:item', { key: 'news.crew.name.' + kind, w: 3 });
        ctx.report('crew.report.name.' + kind + (charged ? '' : '.free'), { amount: money(claim) }, 'warn');
      }
    }
  }

  /* ---------- 총대 ---------- */
  function takeFall(V) {
    const s = st();
    const f = s.fall;
    if (!f || today() > f.until) return null;
    s.fall = null;
    s.promise = { amount: f.pay, served: null, day: today() };
    LU.events.emit('crew:charge', { why: 'crew_fall', plead: true });
    LU.events.emit('crew:fell', {});
    return { pay: f.pay };
  }

  function refuseFall(V, ctx) {
    const s = st();
    if (!s.fall) return null;
    s.fall = null;
    s.rep = Math.max(0, s.rep - 25);
    let beaten = false;
    if (R() < 0.4) {
      beat(V, 'refused', false);
      beaten = true;
    }
    if (ctx) ctx.report(beaten ? 'crew.report.fallRefusedBeat' : 'crew.report.fallRefused', null, 'warn');
    return { beaten };
  }

  function promiseSettle(ctx, V) {
    const s = st();
    const p = s.promise;
    if (!p || p.served == null) return;
    s.promise = null;
    const r = R();
    const amt = r < RULE.fallPaid.full ? p.amount : r < RULE.fallPaid.full + RULE.fallPaid.half ? round100(p.amount / 2) : 0;
    if (amt > 0) {
      LU.game.add('money', amt, V);
      s.earned += amt;
    }
    if (member() && s.rank < RANKS.length - 1) {
      s.rank += 1;
      s.board.day = null;
      LU.events.emit('crew:promoted', { rank: s.rank });
    }
    s.rep = Math.min(100, s.rep + 15);
    if (amt < p.amount) LU.events.emit('crew:stiffed', { owed: p.amount - amt });
    ctx.report(amt === p.amount ? 'crew.report.promiseFull' : amt > 0 ? 'crew.report.promiseHalf' : 'crew.report.promiseNone', { amount: money(amt), owed: money(p.amount), rank: rankName() }, amt === p.amount ? 'info' : 'warn');
    sync();
  }

  /* ---------- 밀고 ---------- */
  function canSnitch() {
    const s = st();
    return !marked() && !s.snitch && (member() || s.gigs >= 3);
  }

  function snitch(V) {
    const s = st();
    if (!canSnitch()) return null;
    const q = { dropped: false };
    LU.events.emit('crew:snitched', q);
    let fee = 0;
    if (!q.dropped) {
      fee = round100(LU.pay.price(RULE.snitch.fee));
      LU.game.add('money', fee, vars(V));
    }
    s.snitch = { day: today(), rank: s.rank };
    s.heat = Math.max(0, s.heat - RULE.snitch.heatCut);
    return { dropped: q.dropped, fee };
  }

  function caught(ctx, V) {
    const s = st();
    s.snitch = null;
    s.rank = 0;
    s.rep = 0;
    s.joined = null;
    s.fall = null;
    s.promise = null;
    s.board.day = null;
    s.marked = today();
    if (s.debt > 0) s.debt = Math.min(RULE.debtMax, s.debt * 2);
    LU.conditions.apply('crewMarked', { severity: 1, until: LU.clock.now() + RULE.marked.days * DAY, src: 'crew' });
    beat(V, 'snitch', true);
    const fire = { burned: false };
    if (R() < RULE.marked.torch) LU.events.emit('crew:torched', fire);
    const torched = fire.burned;
    LU.events.emit('crew:expelled', { why: 'snitch' });
    ctx.report(torched ? 'crew.report.snitchFoundFire' : 'crew.report.snitchFound', null, 'warn');
    sync();
  }

  /* ---------- 보스가 바뀜(도시 권력) ---------- */
  LU.events.on('power:seated', (e) => {
    try {
      if (!e || e.seat !== 'boss' || !st() || !member()) return;
      const s = st();
      const was = s.rank;
      s.rank = Math.max(1, s.rank - 1);
      s.rep = Math.round(s.rep / 2);
      s.board.day = null;
      let key = 'crew.report.newBoss';
      if (was >= 3) {
        addDebt(round100(LU.pay.price(RULE.boss.tax)));
        key = 'crew.report.newBossTax';
        if (R() < RULE.boss.beat) {
          beat(null, 'boss', false);
          key = 'crew.report.newBossBeat';
        }
      }
      s.log.push({ key, vars: { rank: rankName(), tax: money(round100(LU.pay.price(RULE.boss.tax))) }, level: 'warn' });
      sync();
    } catch (err) {
      console.error('[LU] 보스 교체(뒷골목) 실패', err);
    }
  });

  /* ---------- 형을 치렀다(총대 약속) ---------- */
  const served = () => {
    try {
      const s = st();
      if (s && s.promise && s.promise.served == null) s.promise.served = today();
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  };
  LU.events.on('law:convicted', served);
  LU.events.on('law:fined', served);

  // 이름을 바꾸면 빌려준 명의의 뒤처리는 옛 이름이 진다(은행·법이 옛 이름 보관함으로 옮긴다)
  LU.events.on('identity:changed', () => {
    try {
      const s = st();
      if (s) s.named = {};
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 연구소에 끌려가면 총대 제안·약속은 없던 일이 된다
  LU.events.on('lab:taken', () => {
    try {
      const s = st();
      if (!s) return;
      s.fall = null;
      s.promise = null;
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });

  /* ---------- 정산 ---------- */
  LU.settle.on('npc', (ctx) => {
    const s = st();
    const d = today();
    const days = ctx.days;
    const V = vars();
    for (const l of s.log.splice(0)) ctx.report(l.key, l.vars, l.level);
    if (LU.conditions.has('inLab')) return;
    // 주목이 식는다
    s.heat = Math.round(s.heat * Math.exp(-days / RULE.heatTau) * 10) / 10;
    // 빚 이자(이번에 새로 생긴 빚에는 아직 안 붙는다)
    if (s.debt > 0) s.debt = Math.min(RULE.debtMax, Math.round(s.debt * Math.pow(1 + RULE.debtRate, days / 7)));
    // 상납금: 주마다, 밀린 주는 한 번에
    if (member() && s.duesPaid != null) {
      const weeks = Math.floor((d - s.duesPaid) / 7);
      if (weeks > 0) {
        s.duesPaid += weeks * 7;
        const dues = round100(LU.pay.price(rankOf().dues));
        const can = Math.min(weeks, dues > 0 ? Math.floor(cash(V) / dues) : weeks);
        if (can > 0) LU.pay.charge(dues * can, V, 'crew');
        if (weeks > can) {
          addDebt(round100(dues * (weeks - can) * RULE.duesLate));
          ctx.report('crew.report.duesLate', { amount: money(dues * (weeks - can)) }, 'warn');
        }
      }
    }
    // 빚: 수금
    if (s.debt > 0) {
      if (s.debtSince != null && d - s.debtSince >= RULE.debtGrace && (s.lastCollect == null || d - s.lastCollect >= RULE.collectGap) && R() < chance(RULE.collectRate, days)) {
        s.lastCollect = d;
        const taken = beat(V, 'debt', true);
        ctx.report('crew.report.collected', { amount: money(taken), left: money(s.debt) }, 'warn');
      }
    }
    // 단속
    const raidP = (RULE.raid.base + (s.heat / 100) * RULE.raid.per) * LU.mod.value('law.heat', 1);
    if ((member() || s.gigs > 0) && R() < chance(raidP, days)) {
      s.heat = Math.round(s.heat / 2);
      LU.events.emit('news:item', { key: 'news.crew.raid', w: 4 });
      if (member() && R() < RULE.raid.arrest[s.rank] * LU.mod.value('law.heat', 1)) {
        LU.events.emit('crew:charge', { why: 'crew_gang' });
        ctx.report('crew.report.raidCharged', null, 'warn');
      } else if (member() && !s.fall && !s.promise && R() < RULE.raid.fall) {
        s.fall = { until: d + RULE.raid.fallDays, pay: round100(LU.pay.price(randInt(RULE.raid.fallPay[0], RULE.raid.fallPay[1]) * (s.rank + 1))) };
        ctx.report('crew.report.fallOffer', { days: RULE.raid.fallDays, amount: money(s.fall.pay) }, 'warn');
      } else ctx.report('crew.report.raid', null, 'info');
    }
    // 총대 제안을 기한 안에 안 받으면 거절로 친다
    if (s.fall && d > s.fall.until) refuseFall(V, ctx);
    promiseSettle(ctx, V);
    // 명의
    nameSettle(ctx, V);
    // 밀고가 들킨다
    if (s.snitch) {
      const p = RULE.snitch.base + RULE.snitch.perRank * s.snitch.rank;
      if (R() < chance(p, days)) caught(ctx, V);
    }
    // 낙인: 밤길에서 맞는다
    if (marked() && R() < chance(RULE.marked.beat, days)) {
      beat(V, 'marked', false);
      ctx.report('crew.report.markedBeat', null, 'warn');
    }
    // 구역 다툼
    if (s.war && d >= s.war.until) {
      s.war = null;
      ctx.report('crew.report.warOver', null, 'info');
    } else if (!s.war && R() < chance(RULE.war.rate, days)) {
      s.war = { since: d, until: d + randInt(RULE.war.days[0], RULE.war.days[1]) };
      LU.events.emit('news:item', { key: 'news.crew.war', w: 4 });
      if (member()) ctx.report('crew.report.war', { days: s.war.until - d }, 'warn');
    }
    if (s.war && member() && R() < chance(RULE.war.ambush, Math.min(days, s.war.until - s.war.since))) {
      beat(V, 'war', false);
      ctx.report('crew.report.ambush', null, 'warn');
    }
    // 서열이 오른다
    if (member() && s.rank < RANKS.length - 1) {
      const up = RANKS[s.rank + 1];
      if (s.rep >= up.rep && s.gigs >= up.gigs && d - s.joined >= up.days && R() < chance(RULE.promote, days)) {
        s.rank += 1;
        s.board.day = null;
        LU.events.emit('crew:promoted', { rank: s.rank });
        ctx.report('crew.report.promoted', { rank: rankName() }, 'info');
      }
    }
    sync();
  });

  LU.crew = {
    RANKS, GIGS, NAMES, RULE,
    member, marked, rankName, sync, addDebt, payDebt, beat, rollBoard, board, denOpen, inHours, payOf, blocked, work,
    canJoin, join, leave, leaveFee, nameBlocked, namePay, lend, takeFall, refuseFall, canSnitch, snitch, R, rand: null, _sys: sys,
  };
})(globalThis.LU);
