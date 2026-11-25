/* 한탕(계획 범죄, GTA급 묶음 3). 조직 행동대원부터(crewMember 심각도 0.5) 컨테이너 사무실에서 큰 건을 의논한다.
 *
 *   계획     표적 여섯(전당포 금고·병원 약국 창고·쇼핑센터 금은방·다뉴브 거리 저택·현금 수송차·은행 지점 금고) 가운데
 *            하나를 잡으면 21일 안에 해치워야 한다. 한 건 끝나면 30일은 새 계획이 없다.
 *   사전 조사 표적 자리에서 한 시간씩 살핀다(정보 +25). 경비가 셀수록 눈에 띄기 쉽고, 눈에 띄면 표적 경계가 오른다.
 *   공범     사무실에 후보 넷(7일마다 바뀜): 역할(운전·제압·금고), 솜씨, 몫. 믿음(숨김)이 낮으면 안 나오거나,
 *            경찰에 미리 흘리거나(매복), 나중에 입막음 돈을 요구하거나, 잡혀서 분다.
 *   장비     가리개(목격 반), 장갑(지문), 드릴(금고), 승합차(도주), 무전 스캐너(매복을 미리 앎). 현금으로 산다.
 *   실행     표적 자리, 표적 시각에. 들어가기(정보·제압·경계) → 금고(드릴·금고 공범) → 도주(운전·승합차 − 단속·수배·매복).
 *            들어가다 경비원과 부딪히면 사람이 다칠 수 있다(heistBlood 1년·신문, 혐의가 무거워짐).
 *            도주에 실패하면 법이 바로 처리한다(law:book serious). 성공하면 공범 몫을 떼고 받는다:
 *            현금(전당포) · 일련번호 지폐(수송차·은행: 60일 동안 쓰면 쓸수록 추적, 사무실에서 30% 떼고 세탁) ·
 *            장물(약국·금은방·저택: 사무실 35%, 전당포 뒷문 45%(걸릴 수 있음)).
 *   뒤처리   장갑 없이 했으면 지문, 버리고 온·잡힌 공범은 분다 → heist:charge(법 기소) + 원본 범죄 수치(경찰 수배).
 *            입막음 돈을 7일 안에 못 주면 분다.
 * 정산은 npc 단계. 원본 범죄 수치는 law:crime으로 법이 올린다. 자기 씨앗 s.rng(시험은 LU.heist.rand). */
(function (LU) {
  'use strict';
  const { TARGETS, ROLES, GEAR, RULE } = LU.heistData;
  const A = (stat, add) => ({ stat, add });
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  LU.conditions.define({ id: 'heistBlood', effects: [A('mind.mood', -12), A('mind.stressPerHour', 3)] });
  LU.conditions.define({ id: 'hotMoney', effects: [A('mind.stressPerHour', 3)] });

  function R() {
    if (LU.heist && LU.heist.rand) return LU.heist.rand();
    const s = st();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x165667b1) >>> 0;
    return LU.rng._next(s);
  }
  const randInt = (a, b) => a + Math.floor(R() * (b - a + 1));
  const between = (a, b) => a + R() * (b - a);
  const st = () => LU.state.sys('heist');
  const today = () => LU.state.core().day;
  const money = (p) => LU.game.money(p);
  const round100 = (p) => Math.round(p / 100) * 100;
  const vars = (V) => V || (typeof State !== 'undefined' && State.variables ? State.variables : null);
  const cash = (V) => LU.game.get('money', vars(V));
  const chance = (p, days) => 1 - Math.pow(1 - clamp(p, 0, 1), days);

  const sys = LU.registerSystem({
    id: 'heist',
    TARGETS,
    RULE,
    init() {
      return { plan: null, roster: { day: null, list: [] }, next: 1, last: null, alert: {}, hot: null, goods: 0, threats: [], blackmail: null, done: 0, earned: 0, log: [], rng: null };
    },
  });

  /* ---------- 계획 ---------- */
  const canPlan = () => ((LU.conditions.get('crewMember') || {}).severity || 0) >= RULE.planRank && !LU.conditions.has('crewMarked');

  function planBlocked() {
    const s = st();
    if (!canPlan()) return 'heist.why.rank';
    if (s.plan) return 'heist.why.planning';
    if (s.last != null && today() - s.last < RULE.cooldown) return 'heist.why.cooldown';
    return null;
  }

  function startPlan(k) {
    const s = st();
    if (!TARGETS[k] || planBlocked()) return null;
    s.plan = { k, day: today(), intel: 0, crew: [], gear: {} };
    return s.plan;
  }

  function dropPlan() {
    const s = st();
    if (!s.plan) return false;
    s.plan = null;
    return true;
  }

  /** 사전 조사: 정보 +, 경비만큼 눈에 띄어 경계 + */
  function caseIt() {
    const s = st();
    const p = s.plan;
    if (!p) return null;
    const T = TARGETS[p.k];
    p.intel = Math.min(100, p.intel + RULE.caseGain);
    const seen = R() < RULE.caseSeen + T.sec * 0.5;
    if (seen) s.alert[p.k] = Math.min(0.6, (s.alert[p.k] || 0) + RULE.alert);
    return { intel: p.intel, seen };
  }

  /* ---------- 공범 ---------- */
  function rollRoster() {
    const s = st();
    const list = [];
    const used = new Set((s.plan ? s.plan.crew : []).map((x) => x.nick)); // 같은 별명이 두 번 나오지 않게
    for (let i = 0; i < RULE.roster; i++) {
      let nick = randInt(0, 15);
      while (used.has(nick)) nick = (nick + 1) % 16;
      used.add(nick);
      list.push({ n: s.next++, nick, role: ROLES[randInt(0, ROLES.length - 1)], skill: Math.round(between(RULE.skill[0], RULE.skill[1]) * 100) / 100, cut: Math.round(between(RULE.cut[0], RULE.cut[1]) * 100) / 100, loyal: Math.round(R() * 100) / 100 });
    }
    s.roster = { day: today(), list };
    return list;
  }
  function roster() {
    const s = st();
    if (s.roster.day == null || today() - s.roster.day >= RULE.rosterDays) rollRoster();
    return s.roster.list;
  }

  function hire(n) {
    const s = st();
    const p = s.plan;
    if (!p) return null;
    const i = s.roster.list.findIndex((x) => x.n === n);
    if (i < 0 || p.crew.length >= TARGETS[p.k].crew) return null;
    const x = s.roster.list.splice(i, 1)[0];
    p.crew.push(x);
    return x;
  }
  function fire(n) {
    const p = st().plan;
    if (!p) return null;
    const i = p.crew.findIndex((x) => x.n === n);
    return i < 0 ? null : p.crew.splice(i, 1)[0];
  }

  function gearPrice(g) {
    return round100(LU.pay.price(GEAR[g].price));
  }
  function buyGear(g, V) {
    const p = st().plan;
    if (!p || !GEAR[g] || p.gear[g]) return null;
    const price = gearPrice(g);
    if (cash(V) < price) return null;
    LU.pay.lose(price, vars(V), 'heist');
    p.gear[g] = true;
    return { price };
  }

  /* ---------- 실행 ---------- */
  function inHours(k, hour) {
    const [a, b] = TARGETS[k].hours;
    return a < b ? hour >= a && hour < b : hour >= a || hour < b;
  }

  function goBlocked(now) {
    const p = st().plan;
    if (!p) return 'heist.why.noPlan';
    if (!inHours(p.k, now.hour)) return 'heist.why.hours';
    return null;
  }

  const roleOf = (crew, role) => crew.filter((x) => x.role === role).reduce((a, x) => Math.max(a, x.skill), 0);

  /** 한 번에 굴린다. → { out: clean | partial | caught, lines, take, ... } */
  function execute(V, back) {
    const s = st();
    V = vars(V);
    const p = s.plan;
    if (!p) return null;
    const T = TARGETS[p.k];
    const lines = [{ key: 'heist.go.' + p.k }];
    // 안 나온 공범, 미리 흘린 공범
    const crew = [];
    let rat = null;
    for (const x of p.crew) {
      if (x.loyal < RULE.rat && !rat) rat = x;
      if (x.loyal < 0.35 && R() < RULE.flake) {
        lines.push({ key: 'heist.flake', vars: { nick: nick(x), role: LU.t('heist.role.' + x.role) } });
        x.flaked = true;
        continue;
      }
      crew.push(x);
    }
    const ambush = !!rat;
    if (ambush && p.gear.scanner && R() < RULE.escape.scanner) {
      lines.push({ key: 'heist.scannerAbort' });
      s.plan = null;
      s.last = today();
      LU.events.emit('heist:aborted', { k: p.k });
      return { out: 'abort', lines };
    }
    const alert = s.alert[p.k] || 0;
    // 들어가기
    const E = RULE.entry;
    const entryP = clamp(E.base + (E.intel * p.intel) / 100 + (roleOf(crew, 'muscle') ? E.muscle : 0) - T.sec * 0.5 - alert, 0.05, 0.95);
    const inOk = R() < entryP;
    let blood = false;
    if (!inOk) {
      lines.push({ key: 'heist.entryRough' });
      if (R() < T.guard && R() < RULE.blood + 0.2 * roleOf(crew, 'muscle')) blood = true;
    } else lines.push({ key: 'heist.entryClean' });
    // 금고
    let share = inOk ? 1 : 0.6;
    if (T.vault) {
      const Vt = RULE.vault;
      const vp = clamp(Vt.base + (p.gear.drill ? Vt.drill : 0) + Vt.cracker * roleOf(crew, 'cracker') - Vt.sec * T.sec, 0.05, 0.95);
      if (R() < vp) lines.push({ key: 'heist.vaultOpen' });
      else {
        share *= Vt.partial;
        lines.push({ key: 'heist.vaultShut' });
      }
    }
    if (blood) lines.push({ key: 'heist.blood' });
    // 도주
    const X = RULE.escape;
    const heat = Math.max(0, LU.mod.value('law.heat', 1) - 1);
    const wanted = (LU.conditions.get('policeWanted') || {}).severity || 0;
    // 내 차로 도망칠 수 있다(탈것 시스템 질의). 훔친 승합차를 따로 샀으면 그걸 쓴다
    const car = {};
    if (!p.gear.van) LU.events.emit('vehicle:getaway', car);
    if (car.bonus) lines.push({ key: car.traceable ? 'heist.ownCar' : 'heist.stolenCar' });
    const escP = clamp(X.base + X.driver * roleOf(crew, 'driver') + (p.gear.van ? X.van : car.bonus || 0) - X.heat * heat - X.wanted * wanted - (ambush ? X.ambush : 0) - (inOk ? 0 : 0.1), 0.05, 0.92);
    const away = R() < escP;
    const pts = Math.round(T.pts * (p.gear.mask ? 0.5 : 1) * (blood ? 1.5 : 1));
    s.plan = null;
    s.last = today();
    s.done += 1;
    LU.game.add('stress', RULE.stress, V);
    if (blood) {
      LU.conditions.apply('heistBlood', { severity: 1, until: LU.clock.now() + RULE.guiltDays * 1440, src: 'heist' });
      LU.events.emit('news:item', { key: 'news.heist.blood', vars: { place: LU.t('heist.target.' + p.k) }, w: 4 });
      LU.events.emit('heist:blood', { k: p.k });
    }
    if (ambush) lines.push({ key: 'heist.ambush', vars: { nick: nick(rat) } });
    if (!away) {
      lines.push({ key: ambush ? 'heist.caughtAmbush' : 'heist.caught' });
      const r = { V, why: blood ? 'heist_blood' : 'heist_' + p.k, crime: T.crime, pts, serious: true, price: 0, pre: lines.slice(), caughtTitle: 'heist.scene' };
      LU.events.emit('law:book', r);
      // 같이 잡힌 공범은 나중에 분다(내 혐의가 무거워진다)
      for (const x of crew) if (R() < 1 - x.loyal) s.threats.push({ kind: 'talk', nick: x.nick, day: today() + randInt(RULE.talk.days[0], RULE.talk.days[1]), k: p.k });
      LU.events.emit('heist:caught', { k: p.k });
      return { out: 'caught', lines: r.pre, booked: r.result && r.result.out };
    }
    LU.events.emit('law:crime', { crime: T.crime, pts, V });
    lines.push({ key: roleOf(crew, 'driver') || p.gear.van || car.bonus ? 'heist.away' : 'heist.awayFoot' });
    // 나누기
    const gross = round100(LU.pay.price(randInt(T.take[0], T.take[1])) * share);
    const cuts = crew.reduce((a, x) => a + x.cut, 0);
    const mine = round100(gross * Math.max(0, 1 - cuts));
    lines.push({ key: 'heist.split', vars: { gross: money(gross), mine: money(mine), n: crew.length } });
    if (T.loot === 'goods') {
      s.goods += mine;
      lines.push({ key: 'heist.loot.goods', vars: { amount: money(mine) } });
    } else {
      LU.game.add('money', mine, V);
      s.earned += mine;
      if (T.loot === 'marked') {
        s.hot = { amount: (s.hot ? s.hot.amount : 0) + mine, until: today() + RULE.marked.days, cash: cash(V) };
        lines.push({ key: 'heist.loot.marked', vars: { days: RULE.marked.days } });
      } else lines.push({ key: 'heist.loot.cash' });
    }
    // 뒤처리: 지문, 입막음 돈, 안 나온 공범의 입
    // 내 이름 번호판은 카메라에 남는다
    if (car.traceable && R() < RULE.plate) s.threats.push({ kind: 'plate', day: today() + randInt(RULE.printDays[0], RULE.printDays[1]), k: p.k });
    if (!p.gear.gloves && R() < RULE.prints) s.threats.push({ kind: 'prints', day: today() + randInt(RULE.printDays[0], RULE.printDays[1]), k: p.k });
    for (const x of crew) {
      if (x.loyal < 0.4 && !s.blackmail && R() < RULE.blackmail.odds) {
        s.blackmail = { nick: x.nick, amount: round100(mine * between(RULE.blackmail.share[0], RULE.blackmail.share[1])), due: today() + RULE.blackmail.due, k: p.k, asked: false };
      }
    }
    for (const x of p.crew) if (x.flaked && R() < RULE.talk.left * (1 - x.loyal)) s.threats.push({ kind: 'talk', nick: x.nick, day: today() + randInt(RULE.talk.days[0], RULE.talk.days[1]), k: p.k });
    if (!inOk) lines.push({ key: 'heist.messy' });
    LU.events.emit('news:item', { key: 'news.heist.' + p.k, w: 3 });
    LU.events.emit('heist:done', { k: p.k, mine, blood });
    sync();
    return { out: inOk ? 'clean' : 'partial', lines, gross, mine };
  }

  function nick(x) {
    return LU.t('heist.nick.' + (x ? x.nick : 0));
  }

  /* ---------- 돈 ---------- */
  function launderCost() {
    const h = st().hot;
    return h ? round100(h.amount * RULE.launder) : 0;
  }
  /** 일련번호 지폐를 조직에 맡겨 세탁: 30%를 떼고 추적이 끝난다(지갑에서 그만큼 나간다) */
  function launder(V) {
    const s = st();
    if (!s.hot) return null;
    const fee = launderCost();
    if (cash(V) < fee) return null;
    LU.pay.lose(fee, vars(V), 'heist');
    s.hot = null;
    sync();
    return { fee };
  }

  /** 장물 되팔기. where = den(사무실, 안전) | pawn(전당포 뒷문, 더 받지만 걸릴 수 있음) */
  function fence(where, V) {
    const s = st();
    if (!(s.goods > 0)) return null;
    const F = RULE.fence;
    const got = round100(s.goods * (where === 'pawn' ? F.pawn : F.den));
    if (where === 'pawn' && R() < F.pawnRisk) {
      const r = { V: vars(V), why: 'heist_fence', crime: 'thievery', pts: 150, serious: true, price: 0, pre: [{ key: 'heist.fenceCaught' }], caughtTitle: 'heist.scene' };
      s.goods = 0;
      LU.events.emit('law:book', r);
      return { caught: true };
    }
    s.goods = 0;
    LU.game.add('money', got, vars(V));
    s.earned += got;
    return { got };
  }

  function payBlackmail(V) {
    const s = st();
    const b = s.blackmail;
    if (!b || cash(V) < b.amount) return null;
    LU.pay.lose(b.amount, vars(V), 'heist');
    s.blackmail = null;
    return { amount: b.amount };
  }

  function sync() {
    const s = st();
    if (s.hot) LU.conditions.apply('hotMoney', { severity: 1, src: 'heist' });
    else if (LU.conditions.has('hotMoney')) LU.conditions.remove('hotMoney');
  }

  /** 들킨 일: 법 기소 + 원본 범죄 수치(경찰 수배) */
  function exposed(why, k, ctx, key, vars2) {
    const T = TARGETS[k] || TARGETS.pawn;
    LU.events.emit('heist:charge', { why: 'heist_' + k });
    LU.events.emit('law:crime', { crime: T.crime, pts: Math.round(T.pts * 0.6) });
    LU.events.emit('heist:exposed', { why, k });
    if (ctx) ctx.report(key, vars2, 'warn');
  }

  /* ---------- 정산 ---------- */
  LU.settle.on('npc', (ctx) => {
    const s = st();
    const d = today();
    for (const l of s.log.splice(0)) ctx.report(l.key, l.vars, l.level);
    if (LU.conditions.has('inLab')) return;
    const V = vars();
    if (s.plan && d - s.plan.day > RULE.planDays) {
      s.plan = null;
      ctx.report('heist.report.lapsed', null, 'info');
    }
    // 경계는 천천히 풀린다
    for (const k of Object.keys(s.alert)) {
      s.alert[k] = Math.round(s.alert[k] * Math.exp(-ctx.days / 30) * 100) / 100;
      if (s.alert[k] < 0.02) delete s.alert[k];
    }
    // 일련번호 지폐: 날마다 + 쓴 만큼
    if (s.hot) {
      const now = cash(V);
      const spent = Math.max(0, (s.hot.cash || 0) - now);
      s.hot.cash = now;
      const p = 1 - (1 - chance(RULE.marked.trace, ctx.days)) * Math.pow(1 - RULE.marked.spend, spent / 10000);
      if (R() < p) {
        const k = 'bank';
        s.hot = null;
        exposed('marked', k, ctx, 'heist.report.traced');
      } else if (d >= s.hot.until) {
        s.hot = null;
        ctx.report('heist.report.cooled', null, 'info');
      }
    }
    // 지문·공범의 입
    for (const t of s.threats.slice()) {
      if (d < t.day) continue;
      s.threats.splice(s.threats.indexOf(t), 1);
      if (t.kind === 'prints') exposed('prints', t.k, ctx, 'heist.report.prints', { place: LU.t('heist.target.' + t.k) });
      else if (t.kind === 'plate') exposed('plate', t.k, ctx, 'heist.report.plate', { place: LU.t('heist.target.' + t.k) });
      else exposed('talk', t.k, ctx, 'heist.report.talked', { nick: LU.t('heist.nick.' + t.nick) });
    }
    // 입막음 돈
    const b = s.blackmail;
    if (b) {
      if (!b.asked) {
        b.asked = true;
        ctx.report('heist.report.blackmail', { nick: LU.t('heist.nick.' + b.nick), amount: money(b.amount), days: Math.max(0, b.due - d) }, 'warn');
      } else if (d > b.due) {
        s.blackmail = null;
        exposed('blackmail', b.k, ctx, 'heist.report.talked', { nick: LU.t('heist.nick.' + b.nick) });
      }
    }
    sync();
  });

  LU.events.on('lab:taken', () => {
    if (st()) st().plan = null;
  });
  // 사업체가 일련번호 지폐를 장부 매출로 섞는다(질의): q.cap까지 추적이 끝난다. q.dry면 섞을 돈이 있는지만 본다
  LU.events.on('heist:launder', (q) => {
    const s = st();
    if (!q || !s || !s.hot) return;
    const take = Math.min(s.hot.amount, q.dry ? s.hot.amount : q.cap || 0);
    if (!(take > 0)) return;
    q.done = take;
    if (q.dry) return;
    s.hot.amount -= take;
    if (s.hot.amount <= 0) s.hot = null;
    sync();
  });
  // 이름을 바꾸면 지문·공범의 입은 옛 이름 몫으로 남는다(새 이름까지 오지는 않는다)
  LU.events.on('identity:changed', () => {
    if (!st()) return;
    const s = st();
    s.threats = s.threats.filter((t) => t.kind !== 'prints' && t.kind !== 'plate');
    s.plan = null;
  });

  LU.heist = {
    TARGETS, ROLES, GEAR, RULE, canPlan, planBlocked, startPlan, dropPlan, caseIt, roster, rollRoster, hire, fire, gearPrice, buyGear,
    inHours, goBlocked, execute, nick, launderCost, launder, fence, payBlackmail, sync, rand: null, _sys: sys,
  };
})(globalThis.LU);
