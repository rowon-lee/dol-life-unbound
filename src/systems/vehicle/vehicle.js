/* 탈것(GTA급 묶음 4). 자전거·스쿠터·중고차를 한 대 가질 수 있다.
 *
 *   사기     엘크 거리 중고차 매매상(LU Garage). 세워 둔 차 넷이 7일마다 바뀌고, 넷에 하나는 결함을 숨긴 차다
 *            (빨리 닳고 정기검사에 떨어진다). 현금이나 할부(계약금 30%, 28일마다 12번, 두 번 거르면 차를 가져가고
 *            남은 돈은 소송 → 은행 신용점수). 되팔면 값의 55%.
 *   면허     시청에서 필기(모든 면허의 앞), 원동기·자동차 실기. 실기 합격은 연수(매매상)로 쌓은 솜씨만큼.
 *            벌점 12점이면 180일 정지, 음주운전은 365일. 면허 없이도 몰 수는 있다(걸리면 벌금·기소).
 *   보험·세금·검사  보험은 28일마다 자동으로 낸다(못 내면 끊김). 젊은 나이·사고·벌점·전과가 값을 올린다.
 *            자동차세는 1년마다, 60일 밀리면 바퀴에 족쇄(시청에서 내고 풀기). 정기검사는 1년마다, 상태 45 밑이면 떨어진다.
 *   몰기     차가 서 있는 거리에서 다른 거리로(원본 Travel 지도로 칸 수를 센다). 기름값, 닳음, 솜씨 +.
 *            고장(상태 30 밑) → 견인, 검문(단속·수배·도난 신고·음주) → 세운다 / 밟는다, 사고(피로·술·날씨·밤·상태·솜씨)
 *            → 찌그러짐 · 다침 · 사람을 침(멈춘다 / 달아난다: 뺑소니는 365일 죄책감, 날마다 추적, 정비소에 맡기면 신고).
 *   세워 두기 집 앞이 아니면 단속 거리 딱지(낮), 오래 두면 견인 → 경찰서 보관소(하루 보관료, 28일 지나면 경매).
 *            밖에서는 도난(구역 범죄율, 식구면 덜)·차 털이. 보험이 있으면 도난 보험금 70%(할부는 그대로 갚아야 함).
 *   훔치기   밤 거리에서 차를 훔친다(공구함, 법 law:offense). 몇 시간 뒤 도난 신고가 들어가 검문에 걸리면 바로 처리.
 *            컨테이너 사무실 폐차장에 열쇠를 넘기면 값의 15%. 내 차를 넘기고 도난 신고하면 14일 뒤 보험금(들키면 기소).
 * 원본 범죄 수치는 law:crime, 벌금은 vehicle:fine, 기소는 vehicle:charge, 소송은 vehicle:sued로 법이 받는다.
 * 정산은 npc(세워 둔 차) · economy(보험·세금·할부). 자기 씨앗 s.rng(시험은 LU.vehicle.rand). */
(function (LU) {
  'use strict';
  const { MODELS, MAP, PAID, RULE } = LU.vehicleData;
  const A = (stat, add) => ({ stat, add });
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const SCENE = 'LU Scene';
  const STATION_STREET = 'Barb Street';
  const GARAGE_STREET = 'Elk Street';

  LU.conditions.define({ id: 'crashGuilt', effects: [A('mind.mood', -10), A('mind.stressPerHour', 2)] });
  LU.conditions.define({ id: 'licenceBanned', effects: [A('mind.mood', -2)] });
  LU.conditions.define({ id: 'ownsCar', hidden: true, effects: [A('social.impression', 0.05)] });

  function R() {
    if (LU.vehicle && LU.vehicle.rand) return LU.vehicle.rand();
    const s = st();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x2c1b3c6d) >>> 0;
    return LU.rng._next(s);
  }
  const randInt = (a, b) => a + Math.floor(R() * (b - a + 1));
  const st = () => LU.state.sys('vehicle');
  const today = () => LU.state.core().day;
  const money = (p) => LU.game.money(p);
  const round100 = (p) => Math.round(p / 100) * 100;
  const vars = (V) => V || (typeof State !== 'undefined' && State.variables ? State.variables : null);
  const chance = (p, days) => 1 - Math.pow(1 - clamp(p, 0, 1), days);

  const sys = LU.registerSystem({
    id: 'vehicle',
    MODELS,
    RULE,
    init() {
      return {
        v: null,
        lic: { theory: false, moped: false, car: false, skill: 0, points: [], ban: null },
        claims: 0,
        fin: null,
        lot: { day: null, list: [] },
        next: 1,
        land: null,
        pend: null,
        menu: false,
        fraud: null,
        guilt: null,
        drives: 0,
        crashes: 0,
        log: [],
        rng: null,
      };
    },
  });

  /* ---------- 지도 ---------- */
  const isStreet = (p) => !!MAP[p];
  /** 두 거리 사이 칸 수(원본 Travel 지도에서 가장 짧은 길) */
  function hops(a, b) {
    if (a === b) return 0;
    const seen = { [a]: 0 };
    const q = [a];
    while (q.length) {
      const x = q.shift();
      for (const y of MAP[x] || []) {
        if (seen[y] != null) continue;
        seen[y] = seen[x] + 1;
        if (y === b) return seen[y];
        q.push(y);
      }
    }
    return 6;
  }
  const minutesFor = (k, n) => Math.max(2, Math.round(n * MODELS[k].hop) + 2);
  const fuelFor = (k, n) => (MODELS[k].fuel > 0 ? round100(LU.pay.price(MODELS[k].fuel * n)) : 0);
  /** 집이 있는 거리(주거 시스템이 채움, 없으면 고아원 도무스 거리) */
  function homeStreet() {
    const q = { street: null };
    LU.events.emit('housing:where', q);
    return q.street || 'Domus Street';
  }

  /* ---------- 값 ---------- */
  const value = (x) => LU.pay.price(x.value * (0.4 + (0.6 * x.d) / 100));
  const priceOf = (x) => round100(value(x));
  const drunk = (V) => LU.game.get('drunk', V) >= RULE.drunk;

  /* ---------- 면허 ---------- */
  function pointsNow() {
    const s = st();
    return s.lic.points.filter((p) => today() - p.day < RULE.points.keep).reduce((a, p) => a + p.n, 0);
  }
  const banned = () => {
    const b = st().lic.ban;
    return b != null && today() < b;
  };
  function licensed(cls) {
    const l = st().lic;
    if (cls === 'bike') return true;
    if (banned()) return false;
    return cls === 'moped' ? l.moped || l.car : l.car;
  }
  function ban(days) {
    const s = st();
    s.lic.ban = Math.max(s.lic.ban || 0, today() + days);
    s.lic.points = [];
    LU.events.emit('vehicle:banned', { days });
    sync();
  }
  /** 벌점. 12점이 차면 정지 */
  function addPoints(n, lines) {
    const s = st();
    if (!(n > 0)) return;
    s.lic.points.push({ n, day: today() });
    if (pointsNow() >= RULE.points.ban) {
      ban(RULE.points.banDays);
      if (lines) lines.push({ key: 'vehicle.line.banned', vars: { days: RULE.points.banDays } });
    } else if (lines) lines.push({ key: 'vehicle.line.points', vars: { n, total: pointsNow() } });
  }
  function testFee(kind) {
    return LU.pay.price(RULE.test[kind]);
  }
  /** 필기·실기(moped | car). → { pass } | null(돈 없음·조건 안 됨) */
  function takeTest(kind, V) {
    const s = st();
    const l = s.lic;
    if (kind !== 'theory' && !l.theory) return null;
    if (kind === 'theory' && l.theory) return null;
    if (kind !== 'theory' && (l[kind] || banned())) return null;
    if (!LU.pay.charge(testFee(kind), vars(V), 'licence')) return null;
    let p = RULE.test.theoryPass;
    if (kind === 'moped') p = RULE.test.mopedPass[0] + RULE.test.mopedPass[1] * l.skill;
    if (kind === 'car') p = RULE.test.carPass[0] + RULE.test.carPass[1] * l.skill;
    if (drunk(V)) p = 0;
    const pass = R() < p;
    if (pass) {
      if (kind === 'theory') l.theory = true;
      else l[kind] = true;
      LU.events.emit('vehicle:licensed', { kind });
    }
    return { pass };
  }
  function lesson(V) {
    const l = st().lic;
    if (l.skill >= 1) return null;
    const price = LU.pay.price(RULE.lesson.price);
    if (!LU.pay.charge(price, vars(V), 'licence')) return null;
    l.skill = Math.min(1, Math.round((l.skill + RULE.lesson.gain) * 100) / 100);
    return { price, skill: l.skill };
  }

  /* ---------- 매매상 ---------- */
  function rollLot() {
    const s = st();
    const list = [];
    for (let i = 0; i < RULE.lot; i++) {
      const k = RULE.lotModels[randInt(0, RULE.lotModels.length - 1)];
      const M = MODELS[k];
      list.push({ n: s.next++, k, d: randInt(RULE.cond[0], RULE.cond[1]), lemon: R() < RULE.lemon, value: round100(M.price[0] + R() * (M.price[1] - M.price[0])) });
    }
    s.lot = { day: today(), list };
    return list;
  }
  function lot() {
    const s = st();
    if (s.lot.day == null || today() - s.lot.day >= RULE.lotDays) rollLot();
    return s.lot.list;
  }
  function make(x, extra) {
    const s = st();
    return Object.assign(
      { id: s.next++, k: x.k, d: x.d, value: x.value, lemon: !!x.lemon, stolen: false, rep: null, doc: MODELS[x.k].cls !== 'bike', ins: null, taxDue: today(), taxOwed: 0, taxSince: null, inspectDue: today() + randInt(30, 365), at: GARAGE_STREET, since: today(), imp: null, clamp: false, hot: null, evidence: false, bill: 0, oldName: false },
      extra || {}
    );
  }
  function financeTerms(x) {
    const price = priceOf(x);
    const F = RULE.finance;
    const deposit = round100(price * F.deposit);
    const owed = round100((price - deposit) * (1 + F.interest));
    return { price, deposit, owed, pay: round100(owed / F.n) };
  }
  function buyBlocked(x, how) {
    const s = st();
    if (s.v) return 'vehicle.why.own';
    if (how === 'finance') {
      if (MODELS[x.k].cls === 'bike') return 'vehicle.why.noFinanceBike';
      if (s.fin) return 'vehicle.why.financing';
      if (LU.conditions.has('burnedName')) return 'vehicle.why.burned';
    }
    return null;
  }
  /** how: cash | finance */
  function buy(n, how, V) {
    const s = st();
    V = vars(V);
    const x = lot().find((y) => y.n === n);
    if (!x || buyBlocked(x, how)) return null;
    let paid;
    if (how === 'finance') {
      const t = financeTerms(x);
      if (!LU.pay.charge(t.deposit, V, 'vehicle')) return null;
      paid = t.deposit;
      s.v = make(x);
      s.fin = { vid: s.v.id, left: RULE.finance.n, pay: t.pay, owed: t.owed, due: today() + RULE.finance.every, missed: 0 };
    } else {
      paid = priceOf(x);
      if (!LU.pay.charge(paid, V, 'vehicle')) return null;
      s.v = make(x);
    }
    s.lot.list.splice(s.lot.list.indexOf(x), 1);
    LU.events.emit('vehicle:bought', { k: x.k, how });
    sync();
    return { k: x.k, paid, lemon: x.lemon };
  }
  /** 매매상에 되판다. 할부가 남았으면 판 돈으로 먼저 갚는다 */
  function sellPrice() {
    const v = st().v;
    return v ? round100(value(v) * RULE.sell) : 0;
  }
  function sellBlocked() {
    const s = st();
    const v = s.v;
    if (!v) return 'vehicle.why.none';
    if (v.stolen) return 'vehicle.why.stolenSell';
    if (v.oldName) return 'vehicle.why.oldName';
    if (v.at !== GARAGE_STREET && v.at !== 'garage') return 'vehicle.why.notHere';
    if (s.fin && s.fin.vid === v.id && sellPrice() < s.fin.owed) return 'vehicle.why.owed';
    return null;
  }
  function sell(V) {
    const s = st();
    if (sellBlocked()) return null;
    let got = sellPrice() - (s.v.bill || 0);
    if (s.fin && s.fin.vid === s.v.id) {
      got -= s.fin.owed;
      s.fin = null;
    }
    got = Math.max(0, got);
    if (got > 0) LU.pay.income(got, vars(V), 'vehicle');
    s.v = null;
    s.menu = false;
    LU.events.emit('vehicle:sold', {});
    sync();
    return { got };
  }

  /* ---------- 보험·검사·수리 ---------- */
  function insPrice() {
    const s = st();
    const v = s.v;
    if (!v || !MODELS[v.k].insure) return 0;
    const I = RULE.insure;
    const age = LU.mod.value('life.age', 0) || 18;
    const rec = (LU.conditions.get('record') || {}).severity || 0;
    const p = MODELS[v.k].insure * (age < I.young ? I.youngMul : 1) * (1 + I.claimMul * s.claims) * (1 + pointsNow() / RULE.points.ban) * (1 + I.recordMul * rec);
    return round100(LU.pay.price(p));
  }
  function insureBlocked() {
    const v = st().v;
    if (!v || !MODELS[v.k].insure) return 'vehicle.why.none';
    if (v.ins) return 'vehicle.why.insured';
    if (v.stolen || v.oldName) return 'vehicle.why.papers';
    return null;
  }
  function insure(V) {
    const v = st().v;
    if (insureBlocked()) return null;
    const price = insPrice();
    if (!LU.pay.charge(price, vars(V), 'insurance')) return null;
    v.ins = { due: today() + RULE.insure.every };
    LU.events.emit('vehicle:insured', {});
    return { price };
  }
  function cancelInsurance() {
    const v = st().v;
    if (!v || !v.ins) return false;
    v.ins = null;
    return true;
  }
  const inspectPrice = () => LU.pay.price(RULE.inspect.price);
  function inspect(V) {
    const v = st().v;
    if (!v || !v.doc || v.stolen) return null;
    if (!LU.pay.charge(inspectPrice(), vars(V), 'vehicle')) return null;
    const pass = v.d >= RULE.inspect.pass && !(v.lemon && R() < 0.5);
    if (pass) v.inspectDue = today() + RULE.inspect.every;
    return { pass };
  }
  function repairPrice(quiet) {
    const v = st().v;
    if (!v) return 0;
    const top = v.lemon ? 85 : 95;
    const p = v.value * Math.max(0, top - v.d) / 100 * RULE.repair * (quiet ? 1 + RULE.quietFix : 1) * LU.mod.value('tech.repair', 1);
    return round100(LU.pay.price(p)) + (v.bill || 0);
  }
  /** 정식 정비소(매매상) 수리. 뺑소니 흔적이 있으면 정비공이 신고할 수 있다. quiet: 조직 정비소(비싸고 신고 없음) */
  function repair(V, quiet) {
    const s = st();
    const v = s.v;
    if (!v) return null;
    const price = repairPrice(quiet);
    if (price <= 0) return null;
    if (!LU.pay.charge(price, vars(V), 'vehicle')) return null;
    v.d = Math.max(v.d, v.lemon ? 85 : 95);
    v.bill = 0;
    if (v.at === 'garage') v.at = GARAGE_STREET;
    let reported = false;
    if (v.evidence) {
      if (!quiet && R() < RULE.hitrun.garage) {
        reported = true;
        hitrunFound(null);
      }
      v.evidence = false;
    }
    return { price, reported };
  }

  /* ---------- 몰기 ---------- */
  function driveBlocked(V) {
    const s = st();
    const v = s.v;
    if (!v) return 'vehicle.why.none';
    if (!isStreet(v.at)) return 'vehicle.why.notHere';
    if (v.clamp) return 'vehicle.why.clamp';
    if (v.d < 5) return 'vehicle.why.wreck';
    return null;
  }
  function wantedSev() {
    return (LU.conditions.get('policeWanted') || {}).severity || 0;
  }
  function weatherMul(V) {
    const w = LU.game.weather(V);
    if (!w) return 1;
    const C = RULE.crash;
    if (w.name === 'storm' || w.name === 'thunderstorm') return C.storm;
    if (w.snow) return C.snow;
    if (/Precipitation/.test(w.name || '') || w.wet > 0.5) return C.rain;
    return 1;
  }
  function stopChance(V) {
    const v = st().v;
    const S = RULE.stop;
    if (!v || MODELS[v.k].cls === 'bike') return 0;
    const reported = v.stolen && v.rep != null && LU.clock.now() >= v.rep;
    return clamp(S.base * LU.mod.value('law.heat', 1) * (1 + S.wanted * wantedSev()) * (reported || v.hot ? S.reported : 1) * (drunk(V) ? S.drunk : 1), 0, 0.9);
  }
  function crashChance(V, hour) {
    const s = st();
    const v = s.v;
    const C = RULE.crash;
    const tired = clamp(LU.game.get('tiredness', V) / 1000, 0, 2);
    const night = hour != null && (hour >= 21 || hour < 5) ? C.night : 1;
    return clamp(C.base * MODELS[v.k].crash * (1 + tired) * (drunk(V) ? C.drunk : 1) * weatherMul(V) * night * (1.4 - 0.6 * s.lic.skill) * (v.d < 40 ? C.worn : 1) * LU.mod.value('vehicle.crash', 1), 0, 0.6);
  }
  function chaseChance(V) {
    const s = st();
    const v = s.v;
    const C = RULE.chase;
    return clamp(C.base + MODELS[v.k].chase + C.skill * s.lic.skill + (C.cond * v.d) / 100 - C.wanted * wantedSev() - (drunk(V) ? C.drunk : 0), 0.05, 0.85);
  }

  function show(lines, exits) {
    LU.events.emit('law:scene', { title: 'vehicle.scene', lines, exits });
  }
  const choice = (arg, label, minutes, vars2) => ({ label, vars: vars2, to: SCENE, minutes, wiki: '<<run LU.vehicle.choose(' + JSON.stringify(arg) + ')>>' });
  const walkMin = (from, to) => hops(from, to) * 5;

  /** dest 거리로 몬다. → 'arrived' | 'broke' | 'stop' | 'crash' | 'ped' | null. 도착하면 s.land = dest(LU Drive가 그리로 보냄),
   *  아니면 장면(LU Scene) */
  function drive(dest, V, hour) {
    const s = st();
    V = vars(V);
    const v = s.v;
    if (driveBlocked(V) || !isStreet(dest) || dest === v.at) return null;
    const n = hops(v.at, dest);
    const fuel = fuelFor(v.k, n);
    if (fuel > 0 && !LU.pay.charge(fuel, V, 'fuel')) return null;
    const from = v.at;
    s.drives += 1;
    s.lic.skill = Math.min(1, Math.round((s.lic.skill + RULE.skillPerDrive) * 1000) / 1000);
    v.d = Math.max(0, v.d - randInt(RULE.wear.drive[0], RULE.wear.drive[1]) * (v.lemon ? RULE.wear.lemon : 1));
    s.land = null;
    s.pend = null;
    // 고장
    if (v.d < RULE.breakAt && R() < (RULE.breakAt - v.d) / 100) {
      v.at = 'garage';
      v.bill = (v.bill || 0) + round100(LU.pay.price(RULE.tow.fee));
      LU.events.emit('vehicle:broke', {});
      show([{ key: 'vehicle.broke', vars: { fee: money(v.bill) } }], [{ label: 'vehicle.exit.walk', vars: { place: LU.t('vehicle.street.' + dest) }, to: dest, minutes: Math.ceil(walkMin(from, dest) / 2) }]);
      return 'broke';
    }
    // 검문
    if (R() < stopChance(V)) {
      s.pend = { kind: 'stop', dest, from };
      LU.events.emit('vehicle:stopped', {});
      show(
        [{ key: v.stolen && v.rep != null && LU.clock.now() >= v.rep ? 'vehicle.stop.reported' : 'vehicle.stop.text' }],
        [choice('pull', 'vehicle.opt.pull', RULE.stop.minutes), choice('run', 'vehicle.opt.run', 10, { pct: Math.round(chaseChance(V) * 100) })]
      );
      return 'stop';
    }
    // 사고
    if (R() < crashChance(V, hour)) {
      s.crashes += 1;
      const r = R();
      if (r < RULE.crash.dent) return crashDent(dest, V);
      if (r < RULE.crash.hurt) return crashHurt(dest, from, V);
      s.pend = { kind: 'ped', dest, from };
      v.d = Math.max(0, v.d - 10);
      show([{ key: 'vehicle.ped.text' }], [choice('stay', 'vehicle.opt.stay', 120), choice('flee', 'vehicle.opt.flee', 5)]);
      return 'ped';
    }
    park(dest);
    s.land = dest;
    return 'arrived';
  }
  function park(street) {
    const v = st().v;
    if (!v) return;
    v.at = street;
    v.since = today();
  }
  /** LU Drive가 부른다: 갈 곳(도착했으면 그 거리, 아니면 장면) */
  function landing() {
    const s = st();
    const to = s && s.land;
    if (s) s.land = null;
    return to || SCENE;
  }

  function crashDent(dest, V) {
    const s = st();
    const v = s.v;
    v.d = Math.max(0, v.d - 20);
    const lines = [{ key: 'vehicle.crash.dent' }];
    if (v.ins) {
      s.claims += 1;
      lines.push({ key: 'vehicle.crash.claim' });
    } else {
      const cost = round100(LU.pay.price(randInt(RULE.other[0], RULE.other[1])));
      if (LU.pay.charge(cost, V, 'vehicle')) lines.push({ key: 'vehicle.crash.paid', vars: { amount: money(cost) } });
      else {
        LU.events.emit('vehicle:sued', { creditor: 'driver', amount: cost });
        lines.push({ key: 'vehicle.crash.sued', vars: { amount: money(cost) } });
      }
    }
    LU.events.emit('vehicle:crash', { kind: 'dent' });
    park(dest);
    show(lines, [{ label: 'vehicle.exit.on', vars: { place: LU.t('vehicle.street.' + dest) }, to: dest, minutes: 30 }]);
    return 'crash';
  }
  function crashHurt(dest, from, V) {
    const v = st().v;
    v.d = Math.max(0, v.d - 35);
    LU.events.emit('body:hurt', { kinds: RULE.hurtKinds, src: 'crash' });
    LU.events.emit('vehicle:crash', { kind: 'hurt' });
    const lines = [{ key: MODELS[v.k].cls === 'car' ? 'vehicle.crash.hurt' : 'vehicle.crash.hurtOpen' }];
    if (v.d < RULE.breakAt) {
      v.at = 'garage';
      v.bill = (v.bill || 0) + round100(LU.pay.price(RULE.tow.fee));
      lines.push({ key: 'vehicle.crash.towed', vars: { fee: money(v.bill) } });
    } else park(dest);
    show(lines, [{ label: 'vehicle.exit.limp', vars: { place: LU.t('vehicle.street.' + dest) }, to: dest, minutes: Math.max(20, walkMin(from, dest)) }]);
    return 'crash';
  }

  /** 검문·사고에서 고른 것 */
  function choose(arg, V) {
    const s = st();
    V = vars(V);
    const P = s.pend;
    s.pend = null;
    if (!P || !s.v) return null;
    if (P.kind === 'stop') return arg === 'run' ? runAway(P, V) : pullOver(P, V);
    if (P.kind === 'ped') return arg === 'flee' ? fleeScene(P, V) : stayScene(P, V);
    return null;
  }

  function impound(lines) {
    const v = st().v;
    if (!v) return;
    if (v.stolen) {
      // 훔친 차는 주인에게 돌아간다
      st().v = null;
      st().menu = false;
      if (lines) lines.push({ key: 'vehicle.line.returned' });
      sync();
      return;
    }
    v.at = 'impound';
    v.imp = today();
    LU.events.emit('vehicle:impounded', {});
    if (lines) lines.push({ key: 'vehicle.line.impound' });
  }
  /** 무거운 혐의로 법에 넘긴다(법이 장면을 만든다) */
  function bookIt(why, crime, pts, lines, V) {
    LU.events.emit('law:book', { V, why, crime, pts, serious: true, price: 0, pre: lines, caughtTitle: 'vehicle.scene' });
  }
  function fine(amount, why) {
    LU.events.emit('vehicle:fine', { amount: round100(LU.pay.price(amount)), why });
  }

  function pullOver(P, V) {
    const s = st();
    const v = s.v;
    const F = RULE.fines;
    const lines = [{ key: 'vehicle.pull' }];
    const cls = MODELS[v.k].cls;
    const reported = v.stolen && v.rep != null && LU.clock.now() >= v.rep;
    if (reported || (v.stolen && R() < 0.5)) {
      lines.push({ key: 'vehicle.pull.stolen' });
      impound(lines);
      bookIt('vehicle_theft', 'thievery', 200, lines, V);
      return 'booked';
    }
    if (LU.mod.value('law.arrest', 0) >= 0.6) {
      lines.push({ key: 'vehicle.pull.wanted' });
      if (v.hot) impound(lines);
      bookIt(v.hot ? 'vehicle_evade' : 'vehicle_wanted', 'resisting', 100, lines, V);
      return 'booked';
    }
    if (drunk(V)) {
      lines.push({ key: 'vehicle.pull.drunk', vars: { days: RULE.points.duiDays } });
      ban(RULE.points.duiDays);
      impound(lines);
      bookIt('vehicle_dui', 'petty', 120, lines, V);
      return 'booked';
    }
    if (cls !== 'bike' && banned()) {
      lines.push({ key: 'vehicle.pull.banned' });
      impound(lines);
      bookIt('vehicle_banned', 'obstruction', 100, lines, V);
      return 'booked';
    }
    let ok = true;
    let seize = false;
    if (v.oldName && R() < 0.5) {
      lines.push({ key: 'vehicle.pull.papers' });
      fine(F.papers, 'vehicle_papers');
      seize = true;
      ok = false;
    }
    if (!licensed(cls)) {
      lines.push({ key: 'vehicle.pull.unlicensed' });
      fine(F.unlicensed, 'vehicle_unlicensed');
      ok = false;
    }
    if (MODELS[v.k].insure && !v.ins) {
      lines.push({ key: 'vehicle.pull.uninsured' });
      fine(F.uninsured, 'vehicle_uninsured');
      addPoints(6, lines);
      seize = true;
      ok = false;
    }
    if (v.taxOwed > 0) {
      lines.push({ key: 'vehicle.pull.tax' });
      fine(F.tax, 'vehicle_tax');
      ok = false;
    }
    if (v.doc && today() > v.inspectDue) {
      lines.push({ key: 'vehicle.pull.inspect' });
      fine(F.inspect, 'vehicle_inspect');
      ok = false;
    }
    if (ok) lines.push({ key: 'vehicle.pull.clean' });
    LU.events.emit('vehicle:pulled', { ok });
    if (seize) {
      impound(lines);
      show(lines, [{ label: 'vehicle.exit.walk', vars: { place: LU.t('vehicle.street.' + P.dest) }, to: P.dest, minutes: walkMin(P.from, P.dest) }]);
      return 'seized';
    }
    park(P.dest);
    show(lines, [{ label: 'vehicle.exit.on', vars: { place: LU.t('vehicle.street.' + P.dest) }, to: P.dest, minutes: 5 }]);
    return ok ? 'clean' : 'fined';
  }

  function runAway(P, V) {
    const s = st();
    const v = s.v;
    const lines = [{ key: 'vehicle.run' }];
    if (R() < chaseChance(V)) {
      v.d = Math.max(0, v.d - 10);
      if (!v.stolen) v.hot = today() + RULE.hot.days;
      LU.events.emit('law:crime', { crime: 'resisting', pts: 150, V });
      LU.events.emit('vehicle:escaped', {});
      lines.push({ key: v.stolen ? 'vehicle.run.lostStolen' : 'vehicle.run.lost', vars: { days: RULE.hot.days } });
      park(P.dest);
      show(lines, [{ label: 'vehicle.exit.on', vars: { place: LU.t('vehicle.street.' + P.dest) }, to: P.dest, minutes: 10 }]);
      return 'escaped';
    }
    v.d = Math.max(0, v.d - 40);
    LU.events.emit('body:hurt', { kinds: RULE.hurtKinds, src: 'crash' });
    LU.events.emit('vehicle:crash', { kind: 'chase' });
    lines.push({ key: 'vehicle.run.crashed' });
    impound(lines);
    bookIt(v && v.stolen ? 'vehicle_theft' : 'vehicle_evade', 'resisting', 250, lines, V);
    return 'caught';
  }

  function guilt(days) {
    const s = st();
    s.guilt = Math.max(s.guilt || 0, today() + days);
    sync();
  }

  function stayScene(P, V) {
    const s = st();
    const v = s.v;
    const cls = MODELS[v.k].cls;
    const lines = [{ key: 'vehicle.stay' }];
    guilt(RULE.guilt.stay);
    LU.events.emit('vehicle:ped', { fled: false });
    LU.events.emit('news:item', { key: 'news.vehicle.ped', w: 2 });
    if (drunk(V) || v.stolen || (cls !== 'bike' && !licensed(cls))) {
      lines.push({ key: 'vehicle.stay.charged' });
      if (drunk(V)) ban(RULE.points.duiDays);
      impound(lines);
      bookIt('vehicle_injury', 'assault', 200, lines, V);
      return 'booked';
    }
    if (v.ins) {
      s.claims += 2;
      lines.push({ key: 'vehicle.stay.insured' });
    } else {
      const cost = round100(LU.pay.price(randInt(RULE.victim[0], RULE.victim[1])));
      LU.events.emit('vehicle:sued', { creditor: 'victim', amount: cost });
      lines.push({ key: 'vehicle.stay.sued', vars: { amount: money(cost) } });
      if (MODELS[v.k].insure) {
        fine(RULE.fines.uninsured, 'vehicle_uninsured');
        addPoints(6, lines);
      }
    }
    park(P.dest);
    show(lines, [{ label: 'vehicle.exit.on', vars: { place: LU.t('vehicle.street.' + P.dest) }, to: P.dest, minutes: 10 }]);
    return 'stayed';
  }

  function fleeScene(P, V) {
    const s = st();
    const v = s.v;
    guilt(RULE.guilt.flee);
    v.evidence = true;
    s.hitrun = today();
    LU.events.emit('law:crime', { crime: 'assault', pts: 300, V });
    LU.events.emit('vehicle:ped', { fled: true });
    LU.events.emit('news:item', { key: 'news.vehicle.hitrun', w: 3 });
    park(P.dest);
    show([{ key: 'vehicle.flee' }], [{ label: 'vehicle.exit.on', vars: { place: LU.t('vehicle.street.' + P.dest) }, to: P.dest, minutes: 5 }]);
    return 'fled';
  }

  /** 뺑소니가 밝혀졌다: 기소, 면허 정지, 차 압수 */
  function hitrunFound(ctx) {
    const s = st();
    s.hitrun = null;
    LU.events.emit('vehicle:charge', { why: 'vehicle_hitrun' });
    LU.events.emit('law:crime', { crime: 'assault', pts: 200 });
    ban(RULE.points.duiDays);
    if (s.v) {
      s.v.evidence = false;
      impound(null);
    }
    LU.events.emit('vehicle:exposed', { why: 'hitrun' });
    if (ctx) ctx.report('vehicle.report.hitrun', null, 'warn');
    else s.log.push({ key: 'vehicle.report.hitrun', level: 'warn' });
  }

  /* ---------- 보관소·세금 ---------- */
  function impoundPrice() {
    const v = st().v;
    if (!v || v.at !== 'impound') return 0;
    return round100(LU.pay.price(RULE.impound.fee + RULE.impound.perDay * Math.max(0, today() - v.imp)));
  }
  function release(V) {
    const s = st();
    const v = s.v;
    if (!v || v.at !== 'impound') return null;
    const price = impoundPrice();
    if (!LU.pay.charge(price, vars(V), 'fine')) return null;
    v.imp = null;
    v.hot = null;
    park(STATION_STREET);
    return { price };
  }
  function taxBill() {
    const v = st().v;
    if (!v) return 0;
    return v.taxOwed + (v.clamp ? round100(LU.pay.price(RULE.clampFee)) : 0);
  }
  function payTax(V) {
    const v = st().v;
    const bill = taxBill();
    if (!(bill > 0)) return null;
    if (!LU.pay.charge(bill, vars(V), 'tax')) return null;
    v.taxOwed = 0;
    v.taxSince = null;
    v.clamp = false;
    return { price: bill };
  }

  /* ---------- 훔치기·폐차장 ---------- */
  function stealBlocked(V, hour) {
    if (st().v) return 'vehicle.why.own';
    if (!(hour >= 22 || hour < 4)) return 'vehicle.why.night';
    const q = { k: 'toolbox', dry: true, done: false };
    LU.events.emit('item:use', q);
    if (!q.done) return 'vehicle.why.tool';
    return null;
  }
  function steal(passage, V, hour) {
    const s = st();
    V = vars(V);
    if (stealBlocked(V, hour) || !isStreet(passage)) return null;
    LU.events.emit('item:use', { k: 'toolbox', done: false });
    const S = RULE.steal;
    const k = S.models[randInt(0, S.models.length - 1)];
    const M = MODELS[k];
    const e = { V, base: S.base, price: 0, pts: S.pts, caughtPts: S.caughtPts, crime: 'thievery', why: 'vehicle_theft', okKey: 'vehicle.steal.ok', okVars: { car: LU.t('vehicle.model.' + k) }, caughtKey: 'vehicle.steal.caught', back: passage, exitLabel: 'vehicle.exit.drive', title: 'vehicle.scene' };
    LU.events.emit('law:offense', e);
    if (!e.result || e.result.caught) return { caught: true };
    s.v = make({ k, d: randInt(40, 85), lemon: false, value: round100(M.price[0] + R() * (M.price[1] - M.price[0])) }, { stolen: true, rep: LU.clock.now() + randInt(S.hours[0], S.hours[1]) * 60, doc: false, at: passage });
    LU.events.emit('vehicle:stole', { k });
    sync();
    return { caught: false, k };
  }
  const chopPrice = () => (st().v ? round100(value(st().v) * RULE.chop) : 0);
  /** 조직 폐차장에 열쇠를 넘긴다. fraud: 내 차를 넘기고 도난 신고(보험이 있어야) */
  function chop(V, fraud) {
    const s = st();
    const v = s.v;
    if (!v) return null;
    if (fraud && (v.stolen || !v.ins)) return null;
    const got = chopPrice();
    LU.game.add('money', got, vars(V));
    if (fraud) s.fraud = { day: today() + RULE.fraud.days, amount: round100(value(v) * RULE.insure.payout) };
    s.v = null;
    s.menu = false;
    LU.events.emit('vehicle:chopped', { fraud: !!fraud, stolen: v.stolen });
    sync();
    return { got };
  }

  /** 한탕 도주에 쓸 차(질의). q.bonus, q.traceable(내 이름 번호판) */
  LU.events.on('vehicle:getaway', (q) => {
    const s = st();
    if (!q || !s || !s.v) return;
    const v = s.v;
    if (MODELS[v.k].cls === 'bike' || !isStreet(v.at) || v.clamp) return;
    q.bonus = MODELS[v.k].getaway;
    q.traceable = !v.stolen;
    q.k = v.k;
  });

  /** 부업이 묻는다(질의): 면허(q.licence), 이 거리(q.at)에 세워 둔 탈것(q.k, q.cls) */
  LU.events.on('vehicle:ride', (q) => {
    const s = st();
    if (!q || !s) return;
    q.licence = { moped: licensed('moped'), car: licensed('car') };
    const v = s.v;
    if (!v || v.at !== q.at || v.clamp) return;
    q.k = v.k;
    q.cls = MODELS[v.k].cls;
    q.id = v.id;
    q.d = v.d;
    q.skill = s.lic.skill;
    q.stolen = !!v.stolen;
    q.value = value(v);
  });
  /** 거리 경주(경주 시스템): 차를 걸고 졌다 → 차를 넘긴다. 할부는 남는다 */
  LU.events.on('vehicle:forfeit', (e) => {
    const s = st();
    if (!s || !s.v || (e && e.id != null && e.id !== s.v.id)) return;
    s.v = null;
    s.menu = false;
    sync();
    if (e) e.done = true;
  });
  /** 거리 경주 단속(경주 시스템): 차를 견인해 경찰서 보관소로 */
  /** 고철장 재조립(고철장 시스템): 내 손으로 손본다. max까지만, dry면 손볼 차가 있는지만 */
  LU.events.on('vehicle:mend', (e) => {
    const s = st();
    if (!s || !s.v || !e || s.v.at === 'impound' || s.v.d >= (e.max || 85)) return;
    e.done = true;
    if (e.dry) return;
    s.v.d = Math.min(e.max || 85, Math.round((s.v.d + (e.add || 0)) * 10) / 10);
    sync();
  });
  LU.events.on('vehicle:seize', (e) => {
    const s = st();
    if (!s || !s.v) return;
    impound(null);
    sync();
    if (e) e.done = true;
  });
  /** 부업(배달)에 탈것을 썼다: 시간만큼 닳고, 사고가 나면 더 찌그러진다 */
  LU.events.on('vehicle:used', (e) => {
    const s = st();
    const v = s && s.v;
    if (!v || !e) return;
    const wear = (e.hours || 1) * RULE.wear.gig * (v.lemon ? RULE.wear.lemon : 1) + (e.crash ? RULE.wear.gigCrash : 0);
    v.d = Math.max(0, Math.round((v.d - wear) * 10) / 10);
  });

  /** 개인파산(빚 시스템): 할부 남은 돈은 갚을 빚, 내 차는 파산관재인이 팔아 가져간다. 면책되면 할부가 지워진다 */
  LU.events.on('debt:tally', (q) => {
    const s = st();
    if (!q || !s) return;
    if (s.fin && s.fin.owed > 0) q.claims.push({ creditor: 'dealer', amount: s.fin.owed });
    if (s.v && !s.v.stolen) q.car += value(s.v);
  });
  LU.events.on('debt:liquidate', (e) => {
    const s = st();
    if (!e || !s || !s.v || s.v.stolen) return;
    s.v = null;
    s.menu = false;
    e.car = true;
    sync();
  });
  LU.events.on('debt:discharged', () => {
    const s = st();
    if (!s) return;
    s.fin = null;
    sync();
  });

  /* ---------- 상태 ---------- */
  function sync() {
    const s = st();
    if (!s) return;
    const d = today();
    if (s.guilt != null && d < s.guilt) LU.conditions.apply('crashGuilt', { severity: 1, src: 'vehicle' });
    else if (LU.conditions.has('crashGuilt')) LU.conditions.remove('crashGuilt');
    if (banned()) LU.conditions.apply('licenceBanned', { severity: 1, src: 'vehicle' });
    else if (LU.conditions.has('licenceBanned')) LU.conditions.remove('licenceBanned');
    const v = s.v;
    if (v && !v.stolen && MODELS[v.k].cls === 'car') LU.conditions.apply('ownsCar', { severity: 1 + MODELS[v.k].show / 0.05, src: 'vehicle' });
    else if (LU.conditions.has('ownsCar')) LU.conditions.remove('ownsCar');
  }

  /** 차를 잃었다(도난·경매·회수). 보험이 있고 도난이면 보험금 */
  function lose(why, ctx, V) {
    const s = st();
    const v = s.v;
    if (!v) return;
    s.v = null;
    s.menu = false;
    let paid = 0;
    if (why === 'stolen' && v.ins) {
      paid = round100(value(v) * RULE.insure.payout);
      s.claims += 1;
      LU.pay.income(paid, V, 'insurance');
    }
    LU.events.emit('vehicle:lost', { why });
    if (ctx) ctx.report('vehicle.report.lost.' + why, { car: LU.t('vehicle.model.' + v.k), amount: money(paid) }, 'warn');
  }

  /* ---------- 정산 ---------- */
  LU.settle.on('npc', (ctx) => {
    const s = st();
    const d = today();
    const V = vars();
    for (const l of s.log.splice(0)) ctx.report(l.key, l.vars, l.level);
    const days = ctx.days;
    // 벌점이 오래되면 지워진다, 정지가 끝난다
    s.lic.points = s.lic.points.filter((p) => d - p.day < RULE.points.keep);
    if (s.lic.ban != null && d >= s.lic.ban) {
      s.lic.ban = null;
      ctx.report('vehicle.report.unbanned', null, 'info');
    }
    // 보험 사기: 14일 뒤 보험금, 들키면 기소
    if (s.fraud && d >= s.fraud.day) {
      const f = s.fraud;
      s.fraud = null;
      if (R() < RULE.fraud.caught) {
        LU.events.emit('vehicle:charge', { why: 'vehicle_fraud' });
        LU.events.emit('vehicle:exposed', { why: 'fraud' });
        ctx.report('vehicle.report.fraudCaught', null, 'warn');
      } else {
        s.claims += 1;
        LU.pay.income(f.amount, V, 'insurance');
        ctx.report('vehicle.report.fraudPaid', { amount: money(f.amount) }, 'info');
      }
    }
    // 뺑소니 추적
    if (s.hitrun != null) {
      if (d - s.hitrun > RULE.hitrun.cold) s.hitrun = null;
      else if (R() < chance(RULE.hitrun.daily * (s.v && s.v.evidence ? RULE.hitrun.evidence : 1), days)) hitrunFound(ctx);
    }
    const v = s.v;
    if (v) {
      v.d = Math.max(0, Math.round((v.d - RULE.wear.day * days * (v.lemon ? RULE.wear.lemon : 1)) * 10) / 10);
      if (v.at === 'impound') {
        if (d - v.imp >= RULE.impound.days) lose('auction', ctx, V);
      } else if (isStreet(v.at)) parked(v, d, days, ctx, V);
    }
    sync();
  });

  /** 세워 둔 차: 도난 신고된 훔친 차, 번호판 찍힌 차, 딱지·견인, 도난·차 털이 */
  function parked(v, d, days, ctx, V) {
    const s = st();
    const home = v.at === homeStreet();
    if (v.stolen && v.rep != null && LU.clock.now() >= v.rep && R() < chance(RULE.steal.found, days)) {
      s.v = null;
      s.menu = false;
      ctx.report('vehicle.report.stolenFound', null, 'warn');
      if (R() < RULE.steal.prints) {
        LU.events.emit('vehicle:charge', { why: 'vehicle_theft' });
        ctx.report('vehicle.report.prints', null, 'warn');
      }
      return;
    }
    if (v.hot != null) {
      if (d >= v.hot) v.hot = null;
      else if (R() < chance(RULE.hot.daily, days)) {
        v.hot = null;
        impound(null);
        LU.events.emit('vehicle:charge', { why: 'vehicle_evade' });
        ctx.report('vehicle.report.hotFound', null, 'warn');
        return;
      }
    }
    const cls = MODELS[v.k].cls;
    if (!home && cls !== 'bike') {
      const away = d - v.since;
      if (PAID.indexOf(v.at) >= 0) {
        const n = Math.min(5, Math.floor(days * RULE.ticket.perDay + R()));
        if (n > 0) {
          fine(RULE.ticket.amount * n, 'vehicle_parking');
          ctx.report('vehicle.report.ticket', { n, place: LU.t('vehicle.street.' + v.at) }, 'warn');
        }
      }
      if (away >= (PAID.indexOf(v.at) >= 0 ? RULE.tow.paid : RULE.tow.any)) {
        impound(null);
        ctx.report('vehicle.report.towed', { place: LU.t('vehicle.street.' + v.at) }, 'warn');
        return;
      }
    }
    // 도난·차 털이
    const D = LU.city && LU.city.DISTRICTS; // 구역 정의 데이터(읽기만)
    let crime = 0.35;
    if (D) for (const k of Object.keys(D)) if (D[k].passage === v.at) crime = D[k].crime;
    const mul = (crime / 0.35) * (LU.conditions.has('crewMember') ? 0.4 : 1) * (home ? (cls === 'bike' ? 0 : 0.3) : 1);
    if (!v.stolen && R() < chance(MODELS[v.k].steal * mul, days)) {
      lose('stolen', ctx, V);
      return;
    }
    if (cls !== 'bike' && R() < chance(RULE.breakIn * mul, days)) {
      v.d = Math.max(0, v.d - 8);
      LU.events.emit('vehicle:brokenInto', {});
      ctx.report('vehicle.report.breakIn', { place: LU.t('vehicle.street.' + v.at) }, 'warn');
    }
  }

  LU.settle.on('economy', (ctx) => {
    const s = st();
    const d = today();
    const V = vars();
    const v = s.v;
    if (v && v.ins && d >= v.ins.due) {
      const price = insPrice();
      if (LU.pay.charge(price, V, 'insurance')) v.ins.due = d + RULE.insure.every;
      else {
        v.ins = null;
        ctx.report('vehicle.report.insLapsed', null, 'warn');
      }
    }
    if (v && v.doc && !v.stolen && MODELS[v.k].tax && d >= v.taxDue) {
      const tax = round100(LU.pay.price(MODELS[v.k].tax));
      v.taxDue = d + 365;
      if (LU.pay.charge(tax, V, 'tax')) ctx.report('vehicle.report.tax', { amount: money(tax) }, 'info');
      else {
        v.taxOwed += tax;
        if (v.taxSince == null) v.taxSince = d;
        ctx.report('vehicle.report.taxOwed', { amount: money(v.taxOwed) }, 'warn');
      }
    }
    if (v && v.taxSince != null && !v.clamp && d - v.taxSince >= RULE.taxClamp && isStreet(v.at)) {
      v.clamp = true;
      LU.events.emit('vehicle:clamped', {});
      ctx.report('vehicle.report.clamped', null, 'warn');
    }
    const f = s.fin;
    if (f && d >= f.due) {
      f.due = d + RULE.finance.every;
      if (LU.pay.charge(Math.min(f.pay, f.owed), V, 'loan')) {
        f.owed = Math.max(0, f.owed - f.pay);
        f.left -= 1;
        f.missed = 0;
        if (f.left <= 0 || f.owed <= 0) {
          s.fin = null;
          ctx.report('vehicle.report.finDone', null, 'info');
        }
      } else {
        f.missed += 1;
        ctx.report('vehicle.report.finMissed', { amount: money(f.pay) }, 'warn');
        if (f.missed >= RULE.finance.miss) {
          s.fin = null;
          let owed = f.owed;
          if (s.v && s.v.id === f.vid && s.v.at !== 'impound') {
            owed = Math.max(0, owed - round100(value(s.v) * RULE.sell));
            s.v = null;
            s.menu = false;
          }
          LU.events.emit('vehicle:repossessed', { owed });
          if (owed > 0) LU.events.emit('vehicle:sued', { creditor: 'dealer', amount: owed });
          ctx.report('vehicle.report.repossessed', { amount: money(owed) }, 'warn');
        }
      }
    }
    sync();
  });

  // 이름을 바꾸면 면허·보험·할부는 옛 이름에 남고, 차 서류는 옛 이름이라 검문에서 걸릴 수 있다
  LU.events.on('identity:changed', () => {
    const s = st();
    if (!s) return;
    s.lic = { theory: false, moped: false, car: false, skill: s.lic.skill, points: [], ban: null };
    s.claims = 0;
    s.fin = null;
    s.hitrun = null;
    s.fraud = null;
    if (s.v) {
      s.v.ins = null;
      if (s.v.doc) s.v.oldName = true;
    }
    sync();
  });

  LU.vehicle = {
    MODELS, MAP, PAID, RULE, isStreet, hops, minutesFor, fuelFor, homeStreet, value, priceOf, pointsNow, banned, licensed, addPoints,
    testFee, takeTest, lesson, lot, rollLot, financeTerms, buyBlocked, buy, sellPrice, sellBlocked, sell, insPrice, insureBlocked, insure,
    cancelInsurance, inspectPrice, inspect, repairPrice, repair, driveBlocked, stopChance, crashChance, chaseChance, drive, landing, choose,
    impoundPrice, release, taxBill, payTax, stealBlocked, steal, chopPrice, chop, sync, rand: null, _sys: sys,
  };
})(globalThis.LU);
