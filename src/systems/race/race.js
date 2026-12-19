/* 불법 거리 경주(사이버펑크 세 번째 묶음 28).
 *
 * 스타피시 거리(평소 갈래: 다른 거리 링크 둘 이상) 22~4시에 내 탈것(스쿠터·차, vehicle:ride 질의)이 그 거리에 서 있으면 "거리 경주" 펼침.
 *   판 TIERS: 동네(판돈 £50)·도시(£200, 이름 20)·전설(£1,000, 이름 50)·차 걸기(이름 40, 지면 내 차를 넘김 vehicle:forfeit,
 *     이기면 상대 차를 주최 측이 사 줘 현금). 판돈은 현금. 하룻밤 한 판, 30분, 결과는 LU Scene(law:scene).
 *   이길 확률 = 로지스틱((내 점수 − 상대) / 12). 내 점수 = 차 속도 SPEED[모델] + 25 × 솜씨 + 튜닝 + 질소 12 + (상태 − 70) / 3
 *     + 2 × 떠돌이 등급(role:rank) − 취기 15. 상대는 판마다 범위에서 굴림.
 *   이기면 판돈 × 2 × 0.9(주최 몫 10%), 이름 rep +판마다(지면 1/3), race:done → 역할 떠돌이·거리 평판.
 *   사고: 5% × 판 배수 × 보정치 vehicle.crash × 취기 2 × 비 1.5 × 낡은 차(상태 40 밑) 1.5 × 질소 1.3 → 지고, vehicle:used { crash }로 찌그러지고
 *     body:hurt { src: race }(응급 구조 치명 5%, 범죄 부상). 사고의 10%는 구경꾼을 침: 원본 트라우마 +150, raceGuilt 1년, 신문,
 *     60% race:charge race_death(법 기소).
 *   단속: 판마다 6% × law.heat × (1 + 이름/100) → 차를 견인(vehicle:seize), 법 law:book(race_street, 판돈은 압수).
 * 튜닝(LU Night Market 21~4시 "튜닝 부품" 펼침, 현금): 엔진 손보기 세 단계(+8씩, 그 차에만, £1,200 × 단계), 질소 한 통(£300, 셋까지, 한 판에 하나).
 * 이름 rep 0~100은 180일 시간 상수로 잊힘(그날 오른 날 빼고). 30 위 raceKnown(기분 +2, law.heat ×1.1). 전설 판을 처음 이기면 신문.
 * 이름을 바꾸면 이름이 0. 연구소에 끌려가면 질소를 잃음. 자기 씨앗 s.rng(시험은 LU.race.rand). */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const has = (id) => LU.conditions.has(id);
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  const TIERS = {
    local: { stake: 5000, opp: [25, 55], need: 0, rep: 3, crash: 1 },
    city: { stake: 20000, opp: [45, 75], need: 20, rep: 5, crash: 1.2 },
    legend: { stake: 100000, opp: [70, 105], need: 50, rep: 10, crash: 1.5 },
    pink: { stake: 0, opp: [55, 95], need: 40, rep: 8, crash: 1.5, prize: [600000, 2500000] },
  };
  const SPEED = { scooter: 25, hatch: 40, sedan: 50, van: 30, sports: 75 };
  const RULE = {
    street: 'Starfish Street',
    hours: [22, 4],
    minutes: 30,
    k: 12,
    skill: 25,
    cond: { at: 70, div: 3 },
    nomad: 2,
    drunk: { at: 60, minus: 15, crash: 2 },
    cut: 0.1,
    lose: 1 / 3,
    crash: { base: 0.05, rain: 1.5, worn: 1.5, wornAt: 40, nitro: 1.3, max: 0.5, kinds: { bruise: 2, cut: 1.5, fracture: 0.8, concussion: 0.6 } },
    spectator: { odds: 0.1, trauma: 150, guilt: 365, charge: 0.6 },
    raid: { base: 0.06, max: 0.4, pts: 60 },
    tune: { per: 8, max: 3, price: 120000 },
    nitro: { bonus: 12, price: 30000, max: 3 },
    market: { place: 'LU Night Market', hours: [21, 4] },
    tau: 180,
    known: 30,
  };

  LU.conditions.define({ id: 'raceKnown', effects: [A('mind.mood', 2), M('law.heat', 1.1)] });
  LU.conditions.define({ id: 'raceGuilt', effects: [A('mind.mood', -8), A('mind.stressPerHour', 3)] });

  const st = () => LU.state.sys('race');
  const today = () => LU.state.core().day;
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const logistic = (x) => 1 / (1 + Math.exp(-x));
  const r1 = (x) => Math.round(x * 10) / 10;

  function rand() {
    if (LU.race && LU.race.rand) return LU.race.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x5a3e4ace) >>> 0;
    return LU.rng._next(s);
  }

  function fresh() {
    return { rng: null, rep: 0, repDay: null, night: null, tune: null, nitro: 0, wins: 0, races: 0, legend: false, guilt: 0 };
  }

  const inHours = (h, [a, b]) => (a <= b ? h >= a && h < b : h >= a || h < b);
  /** 그날 밤(자정 넘으면 전날) */
  const nightOf = (now) => {
    const d = now && typeof now.day === 'number' ? now.day : today();
    return now && now.hour < 12 ? d - 1 : d;
  };

  /** 그 거리에 세워 둔 내 탈것 */
  function ride(at) {
    const q = { at: at || RULE.street };
    LU.events.emit('vehicle:ride', q);
    return q.k && SPEED[q.k] != null ? q : null;
  }
  function rank(id) {
    const q = { id, rank: 0 };
    LU.events.emit('role:rank', q);
    return q.rank || 0;
  }
  function tuneOf(car) {
    const s = st();
    return car && s.tune && s.tune.id === car.id ? s.tune.lvl : 0;
  }
  const drunkNow = (V) => (Number(V && V.drunk) || 0) >= RULE.drunk.at;

  /** 내 점수(질소 빼고) */
  function score(V, car) {
    car = car || ride();
    if (!car) return 0;
    let x = SPEED[car.k] + RULE.skill * (car.skill || 0) + RULE.tune.per * tuneOf(car) + ((car.d == null ? 70 : car.d) - RULE.cond.at) / RULE.cond.div;
    x += RULE.nomad * rank('nomad');
    if (drunkNow(V)) x -= RULE.drunk.minus;
    return Math.round(x * 10) / 10;
  }
  /** 대략 이길 확률(상대 범위 가운데) */
  function expect(tier, V, nitro) {
    const T = TIERS[tier];
    const opp = (T.opp[0] + T.opp[1]) / 2;
    return logistic((score(V) + (nitro ? RULE.nitro.bonus : 0) - opp) / RULE.k);
  }

  function crashOdds(tier, V, car, nitro) {
    const C = RULE.crash;
    const w = LU.game.weather(V);
    const wet = w && (/Precipitation|storm/i.test(w.name || '') || w.wet > 0.5);
    let p = C.base * TIERS[tier].crash * LU.mod.value('vehicle.crash', 1);
    if (drunkNow(V)) p *= RULE.drunk.crash;
    if (wet) p *= C.rain;
    if (car && car.d != null && car.d < C.wornAt) p *= C.worn;
    if (nitro) p *= C.nitro;
    return clamp(p, 0, C.max);
  }
  const raidOdds = () => clamp(RULE.raid.base * LU.mod.value('law.heat', 1) * (1 + st().rep / 100), 0, RULE.raid.max);

  function blocked(tier, V, now) {
    const s = st();
    V = vars(V);
    const T = TIERS[tier];
    if (!s || !T || has('inLab')) return 'race.why.lab';
    if (!inHours(now.hour, RULE.hours)) return 'race.why.hours';
    const car = ride();
    if (!car) return 'race.why.noCar';
    if (s.night === nightOf(now)) return 'race.why.tonight';
    if (s.rep < T.need) return 'race.why.rep';
    if (tier === 'pink' && car.stolen) return 'race.why.stolen';
    if (T.stake > 0 && (Number(V && V.money) || 0) < LU.pay.price(T.stake)) return 'race.why.cash';
    return null;
  }

  function addRep(n) {
    const s = st();
    s.rep = r1(clamp(s.rep + n, 0, 100));
    s.repDay = today();
  }

  /** 한 판 → { won, crash, raided, lines, pay, lost } | null */
  function run(tier, V, now, useNitro) {
    const s = st();
    V = vars(V);
    if (blocked(tier, V, now)) return null;
    const T = TIERS[tier];
    const car = ride();
    const stake = LU.pay.price(T.stake);
    const nitro = !!useNitro && s.nitro > 0;
    if (nitro) s.nitro -= 1;
    s.night = nightOf(now);
    s.races += 1;
    if (stake > 0) LU.game.add('money', -stake, V);
    const lines = [{ key: 'race.line.start.' + tier, vars: { stake: LU.game.money(stake) } }];
    const out = { won: false, crash: false, raided: false, lines, pay: 0, lost: false, spectator: false };

    // 단속: 경주가 끝나기 전에 경찰이 길을 막는다
    if (rand() < raidOdds()) {
      out.raided = true;
      LU.events.emit('vehicle:seize', {});
      lines.push({ key: 'race.line.raid' });
      LU.events.emit('race:done', { tier, won: false, crash: false, raided: true });
      LU.events.emit('law:book', { V, why: 'race_street', crime: 'petty', pts: RULE.raid.pts, serious: false, price: 0, warnBrokeKey: 'race.raid.warn', pre: lines, caughtTitle: 'race.scene' });
      return out;
    }

    const opp = T.opp[0] + rand() * (T.opp[1] - T.opp[0]);
    const mine = score(V, car) + (nitro ? RULE.nitro.bonus : 0);
    if (rand() < crashOdds(tier, V, car, nitro)) {
      out.crash = true;
      lines.push({ key: 'race.line.crash' });
      LU.events.emit('vehicle:used', { hours: 0, crash: true });
      LU.events.emit('vehicle:used', { hours: 0, crash: true });
      LU.events.emit('body:hurt', { kinds: RULE.crash.kinds, src: 'race' });
      if (rand() < RULE.spectator.odds) {
        out.spectator = true;
        const G = RULE.spectator;
        lines.push({ key: 'race.line.spectator' });
        if (V && V.statFreeze !== true) LU.game.add('trauma', G.trauma, V);
        LU.conditions.apply('raceGuilt', { severity: 1, src: 'race', until: LU.clock.now() + G.guilt * DAY });
        LU.events.emit('news:item', { key: 'news.race.spectator', vars: {}, w: 3 });
        if (rand() < G.charge) {
          LU.events.emit('race:charge', { why: 'race_death' });
          lines.push({ key: 'race.line.charged' });
        }
      }
      addRep(T.rep * RULE.lose);
    } else {
      out.won = rand() < logistic((mine - opp) / RULE.k);
      if (out.won) {
        s.wins += 1;
        addRep(T.rep);
        if (tier === 'pink') {
          const P = T.prize;
          out.pay = Math.round(LU.pay.price(P[0] + rand() * (P[1] - P[0])) / 100) * 100;
          lines.push({ key: 'race.line.wonPink', vars: { pay: LU.game.money(out.pay) } });
        } else {
          out.pay = Math.round((stake * 2 * (1 - RULE.cut)) / 100) * 100;
          lines.push({ key: 'race.line.won', vars: { pay: LU.game.money(out.pay) } });
        }
        if (V) LU.game.add('money', out.pay, V);
        if (tier === 'legend' && !s.legend) {
          s.legend = true;
          LU.events.emit('news:item', { key: 'news.race.legend', vars: {}, w: 2 });
        }
      } else {
        addRep(T.rep * RULE.lose);
        lines.push({ key: 'race.line.lost' });
      }
    }
    if (tier === 'pink' && !out.won) {
      const e = { id: car.id };
      LU.events.emit('vehicle:forfeit', e);
      if (e.done) {
        out.lost = true;
        s.tune = null;
        lines.push({ key: 'race.line.forfeit' });
        LU.events.emit('race:lostCar', {});
      }
    }
    if (nitro) lines.push({ key: 'race.line.nitro', vars: { left: s.nitro } });
    sync();
    LU.events.emit('race:done', { tier, won: out.won, crash: out.crash, raided: false });
    return out;
  }

  /* ---------- 튜닝 ---------- */
  function marketOpen(now) {
    return inHours(now.hour, RULE.market.hours);
  }
  function tuneBlocked(V, now) {
    if (!marketOpen(now)) return 'race.why.market';
    const car = anyCar();
    if (!car) return 'race.why.noCarAny';
    const lvl = tuneOf(car);
    if (lvl >= RULE.tune.max) return 'race.why.tuneMax';
    if ((Number(V && V.money) || 0) < nextTune()) return 'undying.cashOnly';
    return null;
  }
  /** 차가 어디 서 있든 내 차(지도 거리마다 묻는다) */
  function anyCar() {
    const MAP = (LU.vehicleData && LU.vehicleData.MAP) || {};
    for (const at of Object.keys(MAP)) {
      const c = ride(at);
      if (c) return c;
    }
    return null;
  }
  function nextTune() {
    const car = anyCar();
    return LU.pay.price(RULE.tune.price * (tuneOf(car) + 1));
  }
  function tune(V, now) {
    const s = st();
    V = vars(V);
    if (tuneBlocked(V, now)) return null;
    const car = anyCar();
    const price = nextTune();
    LU.game.add('money', -price, V);
    const lvl = tuneOf(car) + 1;
    s.tune = { id: car.id, lvl };
    return { price, lvl };
  }
  function nitroBlocked(V, now) {
    const s = st();
    if (!marketOpen(now)) return 'race.why.market';
    if (s.nitro >= RULE.nitro.max) return 'race.why.nitroMax';
    if ((Number(V && V.money) || 0) < LU.pay.price(RULE.nitro.price)) return 'undying.cashOnly';
    return null;
  }
  function buyNitro(V, now) {
    const s = st();
    V = vars(V);
    if (nitroBlocked(V, now)) return null;
    const price = LU.pay.price(RULE.nitro.price);
    LU.game.add('money', -price, V);
    s.nitro += 1;
    return { price, n: s.nitro };
  }

  function sync() {
    const s = st();
    if (!s) return;
    if (s.rep >= RULE.known) LU.conditions.apply('raceKnown', { severity: s.rep / 100, src: 'race' });
    else if (has('raceKnown')) LU.conditions.remove('raceKnown');
  }

  LU.registerSystem({ id: 'race', init: fresh });

  // 이름은 천천히 잊힌다
  LU.settle.on('npc', (ctx) => {
    const s = st();
    if (!s) return;
    const days = Math.max(0, ctx.days - (s.repDay === today() ? 1 : 0));
    if (s.rep > 0 && days > 0) s.rep = r1(s.rep * Math.exp(-days / RULE.tau));
    sync();
  });

  const safe = (fn) => (e) => {
    try {
      if (st()) fn(e);
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  };
  LU.events.on('identity:changed', safe(() => {
    st().rep = 0;
    sync();
  }));
  LU.events.on('lab:taken', safe(() => {
    st().nitro = 0;
  }));

  LU.race = { TIERS, SPEED, RULE, ride, score, expect, crashOdds, raidOdds, blocked, run, tuneOf, anyCar, nextTune, tuneBlocked, tune, nitroBlocked, buyNitro, marketOpen, inHours, sync, rand: null };
})(globalThis.LU);
