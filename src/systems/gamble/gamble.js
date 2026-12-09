/* 도박: 사설 토토 앱, 뒷골목 하우스, 복권, 그리고 도박 중독.
 *
 *   토토   휴대폰이 있으면 평범한 거리에서 건다(10분). 이길 확률 46%, 이기면 건 돈의 1.95배.
 *          불법 사이트라 거는 판마다 계좌 추적(단속 law.heat)으로 도박죄 벌금, 큰돈(£900 넘게)을 따면
 *          15%는 사이트가 출금을 막고 사라진다(딴 돈을 못 받는다).
 *   하우스 뒷골목 사무실(LU Den) 21~5시, 현금만, 한 판 1시간. 이길 확률 42%, 2.1배. 판마다 8%는 짜고 치는 판이라 무조건 잃는다.
 *          판마다 단속 3% × law.heat: 판돈 압수, 벌금(의존 60 넘으면 상습도박 기소).
 *   복권   슈퍼마켓, 한 장 £2, 한 주에 열 장까지. 토요일 정산에 추첨(1등 £2,000,000 · 2등 £5,000 · 3등 £50 · 4등 £5).
 *
 *   중독   dep 0~100. 판마다 건 돈이 가진 돈에 비해 클수록 오르고(√(건 돈 / 가진 돈) × 3, 많아야 4),
 *          그날 잃은 채로 다시 걸면(쫓아가기) 1.5배, 처음 한 달 안에 딴 판은 2배(처음 딴 기억이 오래 남는다).
 *          7일 넘게 안 걸면 300일 시간 상수로 빠지고, 가장 높았던 값의 35%는 남는다. 단도박 모임에 7일 안에 갔으면 두 배 빨리 빠진다.
 *          30 위면 상태 gambleDep(기분·스트레스·집중·평가·인상). 60 위면 날마다 확률로 몰래 걸어 지갑을 비운다(binge):
 *          지갑 현금 30~90%를 잃고, 연인·배우자는 거짓말을 알게 된다(gamble:binge → 사람).
 *          차단 프로그램(병원 로비 상담, 180일)을 깔면 토토 앱이 막힌다. 지우면 의존 +5. 하우스는 막지 못한다.
 *
 * 다른 시스템과는 상태·이벤트로만 엮인다:
 *   상태    gambleDep
 *   보내는 것 gamble:bet { stake }, gamble:won { amount, big }, gamble:lost { amount }(빚이 낭비로 센다), gamble:binge { lost },
 *           gamble:scammed, gamble:raided, gamble:fine { amount, why }, gamble:charge { why }, gamble:jackpot { tier, amount }, gamble:meeting, news:item
 *   받는 것 identity:changed(사이트 계정·차단 기록을 버림) */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const st = () => LU.state.sys('gamble');
  const today = () => LU.state.core().day;
  const money = (p) => LU.game.money(p);
  const rand = () => (LU.gamble && LU.gamble.rand ? LU.gamble.rand() : LU.rng.random());
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  const RULE = {
    toto: { stakes: [500, 2000, 10000, 50000], win: 0.46, pay: 1.95, minutes: 10, trace: 0.004, fine: 50000, scamAt: 90000, scam: 0.15 },
    house: { place: 'LU Den', hours: [21, 5], stakes: [5000, 20000, 100000], win: 0.42, pay: 2.1, minutes: 60, rigged: 0.08, raid: 0.03, fine: 100000 },
    lotto: { place: 'Supermarket', price: 200, perWeek: 10, day: 7, tiers: [[1 / 8000000, 200000000], [1 / 100000, 500000], [1 / 1000, 5000], [1 / 50, 500]] },
    dep: { gain: 3, cap: 4, chase: 1.5, early: 2, earlyDays: 30, quiet: 7, tau: 300, floor: 0.35, meetFast: 2, meetKeep: 7, show: 30 },
    binge: { at: 60, odds: 0.12, take: [0.3, 0.9] },
    ban: { days: 180, unban: 5 },
    counsel: { minutes: 60, hours: [9, 18], cut: 3, cutAgain: 1, every: 7 },
    meeting: { days: [2, 5], from: 19, to: 21, minutes: 90, stress: 300 },
  };

  LU.conditions.define({ id: 'gambleDep', effects: [A('mind.mood', -8), A('mind.stressPerHour', 6), M('mind.focus', 0.88), A('career.review', -8), M('social.impression', 0.95)] });

  function vars(V) {
    return V || (typeof State !== 'undefined' && State.variables ? State.variables : null);
  }

  function fresh() {
    return {
      dep: 0,
      peak: 0,
      first: null, // 처음 건 날
      last: null, // 마지막으로 건 날
      day: null, // 오늘(netDay)의 날짜
      net: 0, // 오늘 딴 돈 − 건 돈
      bets: 0,
      wagered: 0,
      won: 0,
      biggest: 0,
      ban: null, // 차단 프로그램 끝나는 날
      counsel: null, // 마지막 상담 날
      meet: null, // 마지막 모임 날
      meets: 0,
      tickets: 0, // 이번 주 복권
      draw: null, // 다음 추첨 날
      open: false,
      log: [],
    };
  }

  /* ---------- 중독 ---------- */
  function wealth(V) {
    return Math.max(5000, LU.game.get('money', vars(V)) || 0);
  }
  function addDep(s, x) {
    s.dep = clamp(s.dep + x, 0, 100);
    s.peak = Math.max(s.peak, s.dep);
    sync();
  }
  function gainFor(s, stake, V, won) {
    const D = RULE.dep;
    let g = Math.min(D.cap, D.gain * Math.sqrt(stake / wealth(V)));
    if (s.day === today() && s.net < 0) g *= D.chase;
    if (won && s.first != null && today() - s.first < D.earlyDays) g *= D.early;
    return g;
  }
  function note(s, stake) {
    const d = today();
    if (s.first == null) s.first = d;
    if (s.day !== d) {
      s.day = d;
      s.net = 0;
    }
    s.last = d;
    s.bets++;
    s.wagered += stake;
  }

  /* ---------- 토토 ---------- */
  function banned() {
    const s = st();
    return !!(s && s.ban != null && today() < s.ban);
  }
  function toto(stake, V) {
    const s = st();
    const T = RULE.toto;
    if (T.stakes.indexOf(stake) < 0 || banned() || LU.conditions.has('noPhone')) return null;
    if (!LU.pay.charge(stake, vars(V), 'gamble')) return null;
    const r = { stake, won: false, got: 0, scammed: false, fined: false };
    const win = rand() < T.win;
    const before = s.day === today() ? s.net : 0;
    note(s, stake);
    LU.events.emit('gamble:bet', { stake });
    if (win) {
      const got = Math.round(stake * T.pay);
      if (got >= T.scamAt && rand() < T.scam) {
        r.scammed = true;
        s.net -= stake;
        LU.events.emit('gamble:scammed', { amount: got });
        LU.events.emit('gamble:lost', { amount: stake });
      } else {
        r.won = true;
        r.got = got;
        LU.pay.income(got, vars(V), 'gamble');
        s.net += got - stake;
        s.won += got;
        s.biggest = Math.max(s.biggest, got);
        LU.events.emit('gamble:won', { amount: got, big: got >= stake * 1.5 && got >= 20000 });
      }
    } else {
      s.net -= stake;
      LU.events.emit('gamble:lost', { amount: stake });
    }
    addDep(s, gainFor(Object.assign({}, s, { net: before }), stake, V, r.won));
    if (rand() < T.trace * LU.mod.value('law.heat', 1)) {
      r.fined = true;
      LU.events.emit('gamble:fine', { amount: LU.pay.price(T.fine), why: 'gamble_online' });
    }
    return r;
  }

  /* ---------- 하우스 ---------- */
  function houseOpen(now) {
    const H = RULE.house.hours;
    return now.hour >= H[0] || now.hour < H[1];
  }
  function house(stake, V) {
    const s = st();
    const H = RULE.house;
    V = vars(V);
    if (H.stakes.indexOf(stake) < 0 || (LU.game.get('money', V) || 0) < stake) return null;
    const r = { stake, won: false, got: 0, rigged: false, raided: false };
    const before = s.day === today() ? s.net : 0;
    note(s, stake);
    LU.game.add('money', -stake, V);
    LU.events.emit('gamble:bet', { stake });
    if (rand() < H.raid * LU.mod.value('law.heat', 1)) {
      r.raided = true;
      s.net -= stake;
      LU.events.emit('gamble:raided', {});
      LU.events.emit('gamble:lost', { amount: stake });
      if (s.dep >= RULE.binge.at) LU.events.emit('gamble:charge', { why: 'gamble_habit' });
      else LU.events.emit('gamble:fine', { amount: LU.pay.price(H.fine), why: 'gamble_house' });
      addDep(s, gainFor(Object.assign({}, s, { net: before }), stake, V, false));
      return r;
    }
    r.rigged = rand() < H.rigged;
    if (!r.rigged && rand() < H.win) {
      r.won = true;
      r.got = Math.round(stake * H.pay);
      LU.game.add('money', r.got, V);
      s.net += r.got - stake;
      s.won += r.got;
      s.biggest = Math.max(s.biggest, r.got);
      LU.events.emit('gamble:won', { amount: r.got, big: r.got >= 20000 });
    } else {
      s.net -= stake;
      LU.events.emit('gamble:lost', { amount: stake });
    }
    addDep(s, gainFor(Object.assign({}, s, { net: before }), stake, V, r.won));
    return r;
  }

  /* ---------- 복권 ---------- */
  function nextDraw(d) {
    // 다음 토요일(weekDay 7). 오늘이 토요일이면 오늘 밤 지나 정산에서 추첨(그다음 날)
    for (let i = 0; i < 7; i++) if (LU.clock.weekDay(d + i) === RULE.lotto.day) return d + i + 1;
    return d + 7;
  }
  function lotto(V) {
    const s = st();
    const L = RULE.lotto;
    if (s.draw != null && s.draw < today()) s.tickets = 0;
    if (s.tickets >= L.perWeek) return null;
    const p = LU.pay.price(L.price);
    if (!LU.pay.charge(p, vars(V), 'gamble')) return null;
    if (s.tickets === 0 || s.draw == null || s.draw < today()) s.draw = nextDraw(today());
    s.tickets++;
    addDep(s, 0.1);
    return { tickets: s.tickets, draw: s.draw };
  }
  function drawLotto(s, ctx, V) {
    const n = s.tickets;
    s.tickets = 0;
    s.draw = null;
    let best = -1;
    let total = 0;
    for (let i = 0; i < n; i++) {
      const x = rand();
      let acc = 0;
      for (let t = 0; t < RULE.lotto.tiers.length; t++) {
        acc += RULE.lotto.tiers[t][0];
        if (x < acc) {
          total += LU.pay.price(RULE.lotto.tiers[t][1]);
          if (best < 0 || t < best) best = t;
          break;
        }
      }
    }
    if (total > 0) {
      LU.pay.income(total, V, 'lotto');
      LU.events.emit('gamble:jackpot', { tier: best + 1, amount: total });
      ctx.report('gamble.report.lotto' + (best + 1), { amount: money(total), n }, best <= 1 ? 'good' : 'info');
      if (best === 0) LU.events.emit('news:item', { key: 'news.gamble.jackpot', vars: { amount: money(total) }, w: 5 });
    } else ctx.report('gamble.report.lottoNone', { n });
  }

  /* ---------- 치료 ---------- */
  function counsel() {
    const s = st();
    const C = RULE.counsel;
    const fresh = s.counsel == null || today() - s.counsel >= C.every;
    s.counsel = today();
    addDep(s, -(fresh ? C.cut : C.cutAgain));
    return fresh;
  }
  function installBan() {
    const s = st();
    s.ban = today() + RULE.ban.days;
    return s.ban;
  }
  function removeBan() {
    const s = st();
    if (!banned()) return false;
    s.ban = null;
    addDep(s, RULE.ban.unban);
    return true;
  }
  function meeting(V) {
    const s = st();
    s.meet = today();
    s.meets++;
    LU.game.add('stress', -RULE.meeting.stress, vars(V));
    LU.events.emit('gamble:meeting', {});
  }
  function quietDays() {
    const s = st();
    return s.last == null ? null : today() - s.last;
  }

  function sync() {
    const s = st();
    if (!s) return;
    if (s.dep >= RULE.dep.show) LU.conditions.apply('gambleDep', { severity: clamp(s.dep / 100, 0.3, 1), src: 'gamble' });
    else if (LU.conditions.has('gambleDep')) LU.conditions.remove('gambleDep');
  }

  LU.registerSystem({ id: 'gamble', RULE, init: fresh });

  LU.events.on('identity:changed', () => {
    try {
      const s = st();
      s.ban = null;
      s.tickets = 0;
      s.draw = null;
    } catch (e) {
      /* 상태가 아직 없음 */
    }
  });

  /* ---------- 정산 ---------- */
  // body: 의존이 빠진다(오래 안 걸었을 때만)
  LU.settle.on('body', (ctx) => {
    const s = st();
    if (!s) return;
    const D = RULE.dep;
    const q = quietDays();
    if (q != null && q > D.quiet && s.dep > 0) {
      const floor = s.peak * D.floor;
      const fast = s.meet != null && today() - s.meet <= D.meetKeep ? D.meetFast : 1;
      const days = Math.min(ctx.days, q - D.quiet);
      if (s.dep > floor) s.dep = floor + (s.dep - floor) * Math.exp((-days * fast) / D.tau);
    }
    sync();
  });
  // npc: 몰래 걸기(binge)
  LU.settle.on('npc', (ctx) => {
    const s = st();
    if (!s) return;
    const B = RULE.binge;
    if (s.dep >= B.at && !LU.conditions.has('inLab')) {
      const odds = 1 - Math.pow(1 - B.odds * ((s.dep - 50) / 50), Math.min(ctx.days, 7));
      const V = vars();
      const cash = V ? LU.game.get('money', V) || 0 : 0;
      if (cash >= 2000 && rand() < odds) {
        const lost = LU.pay.lose(Math.round(cash * (B.take[0] + rand() * (B.take[1] - B.take[0]))), V, 'gamble');
        if (lost > 0) {
          s.last = today();
          s.bets++;
          s.wagered += lost;
          LU.events.emit('gamble:binge', { lost });
          LU.events.emit('gamble:lost', { amount: lost });
          ctx.report('gamble.report.binge', { amount: money(lost) }, 'bad');
        }
      }
    }
    sync();
  });
  // economy: 복권 추첨
  LU.settle.on('economy', (ctx) => {
    const s = st();
    if (!s) return;
    if (s.tickets > 0 && s.draw != null && today() >= s.draw) drawLotto(s, ctx, vars());
    if (s.ban != null && today() >= s.ban) {
      s.ban = null;
      ctx.report('gamble.report.banEnded');
    }
  });

  LU.gamble = { RULE, toto, house, houseOpen, lotto, counsel, installBan, removeBan, banned, meeting, quietDays, sync, rand: null };
})(globalThis.LU);
