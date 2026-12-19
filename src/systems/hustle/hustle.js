/* 부업·거리 사건(GTA급 묶음 6).
 *
 *   부업     거리에서 휴대폰 부업 앱을 펼쳐 고른다.
 *            배달(8~2시, 3시간): 그 거리에 세워 둔 탈것이 있으면 그걸로(면허가 있어야), 없으면 걸어서. 비 오면 돈 ×1.3·사고 ×2,
 *              밤 ×1.2, 팁. 사고가 나면 다치고(body:hurt) 탈것이 찌그러지고(vehicle:used) 돈이 반, 평점이 깎인다.
 *            대리운전(21~3시, 2시간): 자동차 면허가 있어야, 취했으면 못 한다. 두 건. 취객에게 맞거나 항의를 받고,
 *              남의 차로 사고를 내면 손님이 소송(hustle:sued client).
 *            앱 평점은 4.7에서 시작해 늦으면·사고·항의로 깎인다. 4.3 밑이면 7일 정지, 세 번 정지되면 영구 정지.
 *            전단지(9~18시, 2시간, 현금): 8%는 불법 광고물 벌금.
 *            인력시장(인더스트리얼 골목, 5~7시, 8시간, 현금): 몸 쓰는 일(body.labour 0.5 이상). 60%만 뽑히고, 반장이 일당을
 *              떼먹으면 7일 뒤 40%만 받는다. 다칠 수 있다.
 *            고액 알바(구인 광고를 받아 둔 7일 안, 3시간, 현금 £150): 알고 보니 보이스피싱 현금 수거책이다. 한 번마다
 *              CCTV로 잡힐 확률이 오르고(10% + 6%씩), 잡히면 1~5일 뒤 기소와 피해자 소송.
 *   거리 사건 평범한 거리(평소 갈래)에 들어설 때마다 낮 10%·밤 16% × 구역 범죄율로 하나가 생긴다. 거리를 떠나면 사라진다.
 *            지갑 줍기·쓰러진 사람·시비·보이스피싱 전화·야바위·포교·노숙인·뺑소니 목격·고액 알바 광고.
 *            지갑을 챙기거나 쓰러진 사람의 지갑을 가져가면 CCTV로 며칠 뒤 기소될 수 있다. 쓰러진 사람을 지나치면 30일 동안 죄책감.
 * 법은 hustle:charge { why }·hustle:fine { amount, why }·hustle:sued { creditor, amount }를 받는다.
 * 정산 npc(기소 위협·떼인 일당·정지 풀림). 자기 씨앗 s.rng(시험은 LU.hustle.rand). */
(function (LU) {
  'use strict';
  const { GIGS, ENCOUNTERS, RULE } = LU.hustleData;
  const A = (stat, add) => ({ stat, add });
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  LU.conditions.define({ id: 'walkedPast', effects: [A('mind.mood', -5), A('mind.stressPerHour', 1)] });
  LU.conditions.define({ id: 'savedLife', effects: [A('mind.mood', 4)] });
  LU.conditions.define({ id: 'gigBanned', effects: [A('mind.mood', -2)] });

  function R() {
    if (LU.hustle && LU.hustle.rand) return LU.hustle.rand();
    const s = st();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x7a3f19c5) >>> 0;
    return LU.rng._next(s);
  }
  const randInt = (a, b) => a + Math.floor(R() * (b - a + 1));
  const st = () => LU.state.sys('hustle');
  const today = () => LU.state.core().day;
  const money = (p) => LU.game.money(p);
  const round100 = (p) => Math.round(p / 100) * 100;
  const price = (x) => round100(LU.pay.price(x));
  const vars = (V) => V || (typeof State !== 'undefined' && State.variables ? State.variables : null);
  const cash = (V) => LU.game.get('money', vars(V));

  const sys = LU.registerSystem({
    id: 'hustle',
    GIGS,
    ENCOUNTERS,
    RULE,
    init() {
      return { app: { rating: RULE.app.start, jobs: 0, ban: null, bans: 0, perm: false }, enc: null, lastKey: null, lastRoll: null, quiet: null, offer: null, mule: 0, owed: [], threats: [], earned: 0, gigs: 0, menu: false, rng: null };
    },
  });

  /* ---------- 공통 ---------- */
  const isStreet = (p) => !!(LU.vehicleData && LU.vehicleData.MAP[p]);
  function inHours(hour, h) {
    const [a, b] = h;
    return a < b ? hour >= a && hour < b : hour >= a || hour < b;
  }
  function rainy(V) {
    const w = LU.game.weather(vars(V));
    return !!w && (/Precipitation|storm/i.test(w.name || '') || w.wet > 0.5);
  }
  const tired = (V) => LU.game.get('tiredness', vars(V));
  const hasPhone = () => !LU.conditions.has('noPhone');
  const appBanned = () => {
    const a = st().app;
    return a.perm || (a.ban != null && today() < a.ban);
  };
  /** 거리의 범죄율(도시 구역 정의 데이터를 읽기만) */
  function crimeAt(passage) {
    const D = LU.city && LU.city.DISTRICTS;
    if (D) for (const k of Object.keys(D)) if (D[k].passage === passage) return D[k].crime;
    return 0.35;
  }
  function hurt(kinds, src) {
    LU.events.emit('body:hurt', { kinds, src: src || 'hustle' });
  }
  function threat(why, crime, pts, extra) {
    st().threats.push(Object.assign({ day: today() + randInt(RULE.threat[0], RULE.threat[1]), why, crime, pts }, extra || {}));
  }

  /* ---------- 앱 평점 ---------- */
  function rate(delta) {
    const a = st().app;
    a.rating = Math.round(clamp(a.rating + delta, 1, 5) * 100) / 100;
    if (a.rating < RULE.app.ban) {
      a.bans += 1;
      if (a.bans >= RULE.app.perm) a.perm = true;
      else a.ban = today() + RULE.app.banDays;
      a.rating = RULE.app.back;
      LU.events.emit('hustle:banned', { perm: a.perm });
      sync();
      return true;
    }
    return false;
  }

  /* ---------- 부업 ---------- */
  /** 이 거리에서 탈 것(질의). → { k, cls, licence } */
  function ride(passage) {
    const q = { at: passage, k: null, cls: null, licence: { moped: false, car: false } };
    LU.events.emit('vehicle:ride', q);
    return q;
  }
  function rideOf(q) {
    if (!q.k) return 'foot';
    if (q.cls === 'bike') return 'bike';
    return q.cls === 'moped' ? 'moped' : 'car';
  }
  function gigBlocked(id, passage, V, hour) {
    const G = GIGS[id];
    const s = st();
    if (G.app && !hasPhone()) return 'hustle.why.phone';
    if (G.app && appBanned()) return s.app.perm ? 'hustle.why.perm' : 'hustle.why.banned';
    if (!inHours(hour, G.hours)) return 'hustle.why.hours';
    if (tired(V) > RULE.tired) return 'hustle.why.tired';
    if (id === 'delivery') {
      const q = ride(passage);
      const r = rideOf(q);
      if ((r === 'moped' && !q.licence.moped) || (r === 'car' && !q.licence.car)) return 'hustle.why.licence';
    }
    if (id === 'driver') {
      if (!ride(passage).licence.car) return 'hustle.why.carLicence';
      if (LU.game.get('drunk', vars(V)) >= RULE.driver.drunk) return 'hustle.why.drunk';
    }
    if (id === 'labor' && LU.mod.value('body.labour', 1) < RULE.labor.labour) return 'hustle.why.labour';
    if (id === 'courier' && !(s.offer != null && today() < s.offer)) return 'hustle.why.offer';
    return null;
  }
  /** 단련한 몸 0~1 (몸 시스템의 상태 fit이 거는 보정치) */
  const strength = () => clamp(LU.mod.value('body.strength', 0), 0, 1);
  function paid(amount, V, how) {
    st().earned += amount;
    st().gigs += 1;
    if (how === 'cash') LU.game.add('money', amount, vars(V));
    else LU.pay.income(amount, vars(V), 'gig');
  }

  function delivery(passage, V, hour) {
    const D = RULE.delivery;
    const a = st().app;
    const q = ride(passage);
    const r = rideOf(q);
    const wet = rainy(V);
    const night = hour >= 22 || hour < 2;
    // 걸어서·자전거로 나르면 단련한 몸(body.strength 0~1)이 더 많은 건수를 뛴다
    const legs = r === 'foot' || r === 'bike' ? 1 + D.strength * strength() : 1;
    let pay = price(D.pay[r] * D.hours * (wet ? D.wet : 1) * (night ? D.night : 1) * legs * LU.mod.value('hustle.drive', 1));
    pay += round100(pay * R() * D.tip);
    const p = D.crash[r] * D.hours * (wet ? D.wetCrash : 1) * (tired(V) > RULE.app.tired ? 1.5 : 1);
    const crash = R() < p;
    let delta = RULE.app.up;
    if (crash) {
      pay = round100(pay / 2);
      delta -= RULE.app.crash;
      hurt(r === 'foot' ? { bruise: 3 } : { bruise: 3, cut: 2, fracture: r === 'moped' ? 0.6 : 0.3 }, 'gig');
    } else if ((wet || tired(V) > RULE.app.tired) && R() < RULE.app.lateP) delta -= RULE.app.late;
    if (q.k) LU.events.emit('vehicle:used', { hours: D.hours, crash });
    a.jobs += 1;
    paid(pay, V, 'app');
    LU.game.add('tiredness', D.tired, vars(V));
    const banned = rate(delta);
    LU.events.emit('hustle:worked', { gig: 'delivery', crash });
    return { pay, ride: r, crash, banned, rating: a.rating };
  }

  function driver(V) {
    const D = RULE.driver;
    const a = st().app;
    let pay = 0;
    let delta = 0;
    const lines = [];
    for (let i = 0; i < D.calls; i++) {
      if (R() < D.crash) {
        const amount = price(randInt(D.sue[0], D.sue[1]));
        hurt({ bruise: 3, cut: 1 }, 'gig');
        LU.events.emit('hustle:sued', { creditor: 'client', amount });
        delta -= RULE.app.crash;
        lines.push({ key: 'hustle.line.driverCrash', vars: { amount: money(amount) } });
        continue;
      }
      pay += price(randInt(D.pay[0], D.pay[1]) * LU.mod.value('hustle.drive', 1));
      if (R() < D.assault) {
        LU.events.emit('city:assaulted', { kinds: { bruise: 3 } });
        lines.push({ key: 'hustle.line.driverHit' });
      } else if (R() < D.complaint) {
        delta -= RULE.app.complaint;
        lines.push({ key: 'hustle.line.driverComplaint' });
      } else delta += RULE.app.up;
    }
    a.jobs += 1;
    if (pay > 0) paid(pay, V, 'app');
    LU.game.add('tiredness', D.tired, vars(V));
    const banned = rate(delta);
    LU.events.emit('hustle:worked', { gig: 'driver' });
    return { pay, lines, banned, rating: a.rating };
  }

  function flyer(V) {
    const F = RULE.flyer;
    const pay = price(F.pay);
    paid(pay, V, 'cash');
    LU.game.add('tiredness', F.tired, vars(V));
    let fined = false;
    if (R() < F.fine) {
      fined = true;
      LU.events.emit('hustle:fine', { amount: price(F.fineAmount), why: 'hustle_flyer' });
    }
    return { pay, fined };
  }

  function labor(V) {
    const L = RULE.labor;
    const s = st();
    // 반장은 몸 좋은 사람부터 고르고, 몸 좋은 사람에게 더 무거운 일(일당 더)을 준다
    const str = strength();
    if (R() >= Math.min(0.95, L.picked + L.strongPick * str)) return { picked: false };
    const pay = price(L.pay * (1 + L.strongPay * str) * (1 - L.fee));
    LU.game.add('tiredness', L.tired, vars(V));
    let hurtNow = false;
    if (R() < L.hurt) {
      hurtNow = true;
      hurt({ cut: 2, bruise: 2, fracture: 0.4 }, 'labor');
    }
    if (R() < L.theft) {
      s.owed.push({ day: today() + L.owedDays, amount: pay });
      return { picked: true, owed: true, pay, hurt: hurtNow };
    }
    paid(pay, V, 'cash');
    return { picked: true, owed: false, pay, hurt: hurtNow };
  }

  function courier(V) {
    const C = RULE.courier;
    const s = st();
    s.mule += 1;
    const pay = price(C.pay);
    paid(pay, V, 'cash');
    LU.game.add('tiredness', 150, vars(V));
    LU.events.emit('law:crime', { crime: 'petty', pts: Math.round(C.pts / 3), V: vars(V) });
    if (R() < C.caught + C.per * (s.mule - 1)) {
      threat('hustle_mule', 'petty', C.pts, { victims: price(C.victims * s.mule) });
      s.offer = null;
    }
    LU.events.emit('hustle:worked', { gig: 'courier' });
    return { pay, first: s.mule === 1 };
  }

  function work(id, passage, V, hour) {
    if (gigBlocked(id, passage, V, hour)) return null;
    if (id === 'delivery') return delivery(passage, V, hour);
    if (id === 'driver') return driver(V);
    if (id === 'flyer') return flyer(V);
    if (id === 'labor') return labor(V);
    if (id === 'courier') return courier(V);
    return null;
  }

  /* ---------- 거리 사건 ---------- */
  /** 거리에 들어설 때 굴린다. 같은 화면(같은 시각)을 다시 그리면 다시 굴리지 않는다.
   * 확률은 지난 굴림 뒤 흐른 시간만큼(한 시간이면 한 번 몫): 거리를 들락날락해도 사건이 더 자주 생기지 않는다.
   * 사건이 생기면 RULE.enc.quiet분 동안 새 사건이 없다 */
  function roll(passage, V, now) {
    const s = st();
    if (s.enc && s.enc.at !== passage) leave();
    if (!isStreet(passage) || LU.conditions.has('inLab')) return s.enc;
    const T = now.dayIndex * 1440 + now.minuteOfDay;
    const key = passage + '@' + T;
    if (s.enc || s.lastKey === key) return s.enc;
    s.lastKey = key;
    if (s.quiet != null && T < s.quiet) return null;
    const E = RULE.enc;
    const since = s.lastRoll == null || T < s.lastRoll ? E.window : clamp(T - s.lastRoll, 0, E.window);
    s.lastRoll = T;
    const night = inHours(now.hour, [E.nightFrom, E.nightTo]);
    const hourly = clamp((night ? E.night : E.day) * (crimeAt(passage) / 0.35), 0, 0.95);
    const p = 1 - Math.pow(1 - hourly, since / E.window);
    if (R() >= p) return null;
    s.quiet = T + E.quiet;
    const pool = Object.keys(ENCOUNTERS).filter((id) => {
      const E = ENCOUNTERS[id];
      if (E.night && !night) return false;
      if (E.day && night) return false;
      if (E.phone && !hasPhone()) return false;
      if (E.cash && cash(V) < price(E.cash)) return false;
      return true;
    });
    const total = pool.reduce((a, id) => a + ENCOUNTERS[id].w, 0);
    let x = R() * total;
    let id = pool[pool.length - 1];
    for (const k of pool) {
      x -= ENCOUNTERS[k].w;
      if (x < 0) {
        id = k;
        break;
      }
    }
    s.enc = { id, at: passage };
    return s.enc;
  }
  /** 거리를 떠났다: 쓰러진 사람을 두고 갔으면 죄책감 */
  function leave() {
    const s = st();
    const e = s.enc;
    s.enc = null;
    if (e && e.id === 'collapse') walkedPast();
  }
  function walkedPast() {
    st().guilt = today() + RULE.collapse.guiltDays;
    LU.events.emit('hustle:walkedPast', {});
    sync();
  }
  function saved() {
    st().saved = today() + RULE.collapse.savedDays;
    LU.events.emit('hustle:saved', {});
    LU.events.emit('news:item', { key: 'news.hustle.cpr', w: 1 });
    sync();
  }
  const athletics = (V) => clamp(LU.game.get('athletics', vars(V)), 0, 2000);

  /** 고른 대로 치른다. → { key, vars } */
  function choose(choice, V) {
    const s = st();
    const e = s.enc;
    if (!e || !ENCOUNTERS[e.id].choices[choice]) return null;
    s.enc = null;
    V = vars(V);
    const k = 'hustle.enc.' + e.id + '.' + choice;
    switch (e.id + '.' + choice) {
      case 'wallet.keep': {
        const W = RULE.wallet;
        const amount = price(randInt(W.amount[0], W.amount[1]));
        LU.game.add('money', amount, V);
        if (R() < W.cctv) threat('hustle_wallet', 'thievery', W.pts);
        return { key: k, vars: { amount: money(amount) } };
      }
      case 'wallet.police': {
        const W = RULE.wallet;
        LU.events.emit('hustle:honest', {});
        if (R() < W.reward) {
          const amount = price(randInt(W.amount[0], W.amount[1]) * W.rewardShare);
          LU.game.add('money', amount, V);
          return { key: k + 'Reward', vars: { amount: money(amount) } };
        }
        return { key: k };
      }
      case 'collapse.cpr':
      case 'collapse.call': {
        const C = RULE.collapse;
        if (R() < (choice === 'cpr' ? C.cpr : C.call)) {
          saved();
          return { key: k + 'Saved' };
        }
        LU.game.add('stress', C.stress, V);
        LU.events.emit('hustle:lost', {});
        return { key: k + 'Lost' };
      }
      case 'collapse.pass':
        walkedPast();
        return { key: k };
      case 'collapse.rob': {
        const C = RULE.collapse;
        const amount = price(randInt(C.rob[0], C.rob[1]));
        LU.game.add('money', amount, V);
        walkedPast();
        if (R() < C.cctv) threat('hustle_dying', 'thievery', C.pts);
        return { key: k, vars: { amount: money(amount) } };
      }
      case 'fight.sorry':
        LU.events.emit('hustle:humiliated', {});
        return { key: k };
      case 'fight.fight': {
        const F = RULE.fight;
        if (R() < F.win + athletics(V) / F.athletics) {
          LU.events.emit('law:crime', { crime: 'assault', pts: Math.round(F.pts / 2), V });
          if (R() < F.witness) threat('hustle_assault', 'assault', F.pts);
          return { key: k + 'Won' };
        }
        LU.events.emit('city:assaulted', { kinds: { bruise: 3, cut: 2, concussion: 0.3 }, why: 'brawl' });
        return { key: k + 'Lost' };
      }
      case 'fight.run': {
        const F = RULE.fight;
        if (R() < F.run + athletics(V) / F.athletics) return { key: k + 'Ok' };
        LU.events.emit('city:assaulted', { kinds: { bruise: 3 } });
        return { key: k + 'Caught' };
      }
      case 'scamcall.obey': {
        const amount = Math.min(cash(V), price(RULE.scamcall.take));
        LU.pay.lose(amount, V, 'hustle');
        LU.events.emit('hustle:phished', { amount });
        return { key: k, vars: { amount: money(amount) } };
      }
      case 'shell.bet': {
        const S = RULE.shell;
        const stake = price(S.stake);
        if (R() < S.police) {
          LU.pay.lose(stake, V, 'hustle');
          LU.events.emit('hustle:fine', { amount: price(S.fine), why: 'hustle_gambling' });
          return { key: k + 'Police', vars: { amount: money(stake) } };
        }
        if (R() < S.win) {
          LU.game.add('money', stake, V);
          return { key: k + 'Won', vars: { amount: money(stake) } };
        }
        LU.pay.lose(stake, V, 'hustle');
        return { key: k + 'Lost', vars: { amount: money(stake) } };
      }
      case 'cult.follow': {
        const amount = Math.min(cash(V), price(RULE.cult.donation));
        if (amount > 0) LU.pay.lose(amount, V, 'hustle');
        return { key: k, vars: { amount: money(amount) } };
      }
      case 'beggar.give': {
        const amount = Math.min(cash(V), price(RULE.beggar.give));
        if (amount > 0) LU.pay.lose(amount, V, 'hustle');
        LU.events.emit('hustle:gave', {});
        return { key: k, vars: { amount: money(amount) } };
      }
      case 'witness.statement':
        if (R() < RULE.witness.revenge) {
          s.revenge = today() + randInt(3, 14);
          return { key: k + 'Risk' };
        }
        return { key: k };
      case 'ad.take':
        s.offer = today() + RULE.courier.offerDays;
        return { key: k, vars: { days: RULE.courier.offerDays } };
      default:
        return { key: k };
    }
  }

  /* ---------- 상태 ---------- */
  function sync() {
    const s = st();
    if (!s) return;
    const d = today();
    const set = (id, on) => {
      if (on) LU.conditions.apply(id, { severity: 1, src: 'hustle' });
      else if (LU.conditions.has(id)) LU.conditions.remove(id);
    };
    set('walkedPast', s.guilt != null && d < s.guilt);
    set('savedLife', s.saved != null && d < s.saved);
    set('gigBanned', appBanned());
  }

  /* ---------- 정산 ---------- */
  LU.settle.on('npc', (ctx) => {
    const s = st();
    const d = today();
    const V = vars();
    if (LU.conditions.has('inLab')) return sync();
    // CCTV로 찾아온 경찰
    for (const t of s.threats.slice()) {
      if (d < t.day) continue;
      s.threats.splice(s.threats.indexOf(t), 1);
      LU.events.emit('hustle:charge', { why: t.why });
      LU.events.emit('law:crime', { crime: t.crime, pts: t.pts, V });
      if (t.victims) LU.events.emit('hustle:sued', { creditor: 'victims', amount: t.victims });
      ctx.report('hustle.report.' + t.why, null, 'warn');
    }
    // 떼인 일당
    for (const o of s.owed.slice()) {
      if (d < o.day) continue;
      s.owed.splice(s.owed.indexOf(o), 1);
      if (R() < RULE.labor.owedPaid) {
        LU.game.add('money', o.amount, V);
        ctx.report('hustle.report.owedPaid', { amount: money(o.amount) }, 'info');
      } else ctx.report('hustle.report.owedLost', { amount: money(o.amount) }, 'warn');
    }
    // 목격자 진술의 보복
    if (s.revenge != null && d >= s.revenge) {
      s.revenge = null;
      LU.events.emit('city:assaulted', { kinds: { bruise: 3, cut: 1 }, why: 'brawl' });
      ctx.report('hustle.report.revenge', null, 'warn');
    }
    const a = s.app;
    if (a.ban != null && d >= a.ban) {
      a.ban = null;
      ctx.report('hustle.report.unbanned', null, 'info');
    }
    sync();
  });

  // 이름을 바꾸면 옛 이름의 앱 계정·기소 위협은 옛 이름 몫
  LU.events.on('identity:changed', () => {
    const s = st();
    if (!s) return;
    s.app = { rating: RULE.app.start, jobs: 0, ban: null, bans: 0, perm: false };
    s.threats = [];
    s.offer = null;
    s.mule = 0;
    sync();
  });
  LU.events.on('lab:taken', () => {
    const s = st();
    if (!s) return;
    s.enc = null;
    s.offer = null;
  });

  LU.hustle = { GIGS, ENCOUNTERS, RULE, isStreet, inHours, rainy, appBanned, ride, gigBlocked, work, roll, leave, choose, sync, rand: null, _sys: sys };
})(globalThis.LU);
