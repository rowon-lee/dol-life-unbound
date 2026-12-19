/* 출신 경로 (사이버펑크 묶음 7).
 *
 * 고아원에 오기 전의 삶을 한 번 굴린다(첫 정산, 자기 씨앗). 고르지 않는다.
 *   출신 BACKGROUNDS 여덟: 몰락한 기업 간부 집안·조직 빚을 진 집안·떠돌이 일가·거리·기업 연구소 실험 아동·
 *     경찰 집안·병원 집안·의문사한 기자 집안. 출신마다 역할 경험 씨앗(origin:rolled → 역할이 받음)과 숨은 상태 bg_<id>의
 *     작은 보정치, 원수·은인이 나올 가능성이 다르다.
 *   원수 ENEMIES 넷(조직원·고아원 시절 원수·기업 보안 요원·빚 수금원): 미움 hate 0~100이 RULE.hateTau일 시간 상수로
 *     목표(종류마다)를 향해 오르고, 날마다 hate/100 × RULE.strike로 손을 쓴다(밤길 폭행 city:assaulted why enemy,
 *     경찰 제보 social:tipoff, 지갑 털기 LU.pay.lose, 일터 소문 debt:harass where work). 손을 쓰면 미움 −30.
 *     원수 자리(ENEMIES[].place)에서 끝내기: 싸움(힘 body:power, 이기면 원수 끝·원본 폭행 수치, 지면 폭행)·화해(고아원 원수)·
 *     입막음 돈(기업 보안 요원)·빚 갚기(수금원). 해마다 RULE.enemyGone로 저절로 사라지고, 이름을 바꾸면 미움 × 0.3(기업은 0.7).
 *   은인 ALLIES 셋(간호사 이모·은퇴 경찰·술집 주인): 지갑과 계좌가 £20 밑인 정산에 180일에 한 번 현금을 건넨다
 *     (pay:income why ally). 20~40일 뒤 은인이 대가를 부탁한다(은인 자리에서 7일 안, 4시간: 가방 맡기 = 법 law:offense).
 *     안 들어주면 은인을 잃고(origin:allyLost) 기분 기억.
 *   인생 목표 GOALS 일곱(돈·이름·복수·가족·지킬 사람·최고 등급·빚 없는 삶): 이벤트·정산으로 이룸을 확인.
 *     이루면 상태 goalMet 30일(기분 +) 뒤 새 목표. 10년 넘게 못 이루면 goalLost(기분 −) 상태가 남는다.
 * 정산 npc(원수·은인·목표), 자기 씨앗 s.rng(시험은 LU.origin.rand), 기분 기억 origin:*. */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });
  const has = (id) => LU.conditions.has(id);

  // role 역할 경험 씨앗, mods 숨은 상태 보정치, enemy 원수 종류 가중치, ally 은인이 있을 확률
  const BACKGROUNDS = {
    corpKid: { role: 'exec', xp: 60, mods: [A('econ.creditBonus', -30)], enemy: { corp: 3, collector: 2 }, ally: 0.4 },
    gangDebt: { role: 'solo', xp: 40, mods: [M('city.mug', 0.85)], enemy: { gang: 4, collector: 3 }, ally: 0.5 },
    nomadClan: { role: 'nomad', xp: 60, mods: [M('vehicle.crash', 0.85)], enemy: { gang: 1, rival: 2 }, ally: 0.6 },
    streetKid: { role: 'fixer', xp: 40, mods: [M('city.mug', 0.8)], enemy: { gang: 2, rival: 3 }, ally: 0.5 },
    labChild: { role: 'hacker', xp: 50, mods: [A('mind.focus', 0.05), A('mind.mood', -3)], enemy: { corp: 4 }, ally: 0.3 },
    copFamily: { role: 'lawman', xp: 60, mods: [M('law.heat', 0.9)], enemy: { gang: 3, rival: 1 }, ally: 0.7 },
    medicFamily: { role: 'medic', xp: 60, mods: [M('body.healRate', 1.05)], enemy: { rival: 2, collector: 2 }, ally: 0.7 },
    mediaFamily: { role: 'media', xp: 60, mods: [A('social.impression', 0.05)], enemy: { corp: 3, rival: 1 }, ally: 0.5 },
  };

  // place 끝내러 가는 곳, check 평소 갈래 확인 링크, hours [시작, 끝), end 끝내는 방법, target 미움이 향하는 곳, strike 손쓰는 방법 가중치
  const ENEMIES = {
    gang: { place: 'Industrial Alleyways', check: 'Bus Station Back Entrance', hours: [21, 4], end: 'fight', diff: 90, target: 70, strike: { assault: 3, rob: 2 } },
    rival: { place: 'Domus Street', check: 'Orphanage', hours: [8, 22], end: 'talk', target: 45, strike: { rumor: 3, rob: 1, assault: 1 } },
    corp: { place: 'Office Lobby', check: 'High Street', hours: [9, 18], end: 'hush', hush: 200000, target: 60, strike: { tip: 3, rumor: 2 } },
    collector: { place: 'Harvest Street', check: 'Farm Road 1', hours: [9, 20], end: 'pay', debt: [150000, 600000], target: 55, strike: { rob: 3, rumor: 1, assault: 1 } },
  };

  const ALLIES = {
    nurse: { place: 'Hospital Foyer', check: 'Hospital front' },
    oldcop: { place: 'Barb Street', check: 'Police Station' },
    barkeep: { place: 'Pub', check: 'Harvest Street' },
  };

  // 빚 장부(debt:tally)에 안 잡히는 빚: 사채·벌금·밀린 월세·압류
  const DEBT_CONDS = ['sharkDebt', 'fineOverdue', 'rentOverdue', 'garnish', 'medicalDebt', 'debtOverdue'];

  const GOALS = ['money', 'name', 'revenge', 'family', 'protect', 'master', 'debtFree'];

  const RULE = {
    hateTau: 120, // 미움이 목표로 가는 시간 상수(일)
    strike: 0.03, // 미움 100일 때 하루에 손쓸 확률
    strikeCut: 30,
    enemyGone: 0.05, // 한 해에 원수가 저절로 사라질 확률
    rob: [0.3, 0.7], // 지갑에서 털어 가는 몫
    tip: 15, // 경찰 제보 주목
    fight: 20, // 싸움 로지스틱 폭
    fightPts: 40, // 이기면 원본 폭행 수치
    talk: { ok: 0.5, cut: 50, gone: 20 },
    hushGone: 0.7,
    ally: { broke: 2000, every: 180, gift: [20000, 60000], ask: [20, 40], askDays: 7, minutes: 240, base: 0.15, pts: 40, caughtPts: 200 },
    goal: { money: 5000000, metDays: 30, lostYears: 10, debtFreeDays: 365 },
    off: false, // 시험용: 출신을 굴리지 않고 정산도 안 한다
  };

  for (const [k, B] of Object.entries(BACKGROUNDS)) LU.conditions.define({ id: 'bg_' + k, hidden: true, effects: B.mods });
  LU.conditions.define({ id: 'goalMet', effects: [A('mind.mood', 10)] });
  LU.conditions.define({ id: 'goalLost', effects: [A('mind.mood', -6)] });
  LU.conditions.define({ id: 'hunted_enemy', effects: [A('mind.mood', -3), A('mind.stressPerHour', 2)] });

  const st = () => LU.state.sys('origin');
  const today = () => LU.state.core().day;
  const now = () => LU.clock.now();
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);
  const money = (p) => LU.game.money(p);

  function rand() {
    if (LU.origin && LU.origin.rand) return LU.origin.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x0a17b9e5) >>> 0;
    return LU.rng._next(s);
  }
  const randInt = (a, b) => a + Math.floor(rand() * (b - a + 1));
  function pick(w) {
    const ks = Object.keys(w);
    let x = rand() * ks.reduce((a, k) => a + w[k], 0);
    for (const k of ks) {
      x -= w[k];
      if (x < 0) return k;
    }
    return ks[ks.length - 1];
  }

  function fresh() {
    return { rng: null, bg: null, enemy: null, ally: null, goal: null, met: [], log: [] };
  }

  /** 출신을 굴린다(한 번) */
  function roll(force) {
    const s = st();
    if (!s || (s.bg && !force)) return null;
    const keys = Object.keys(BACKGROUNDS);
    s.bg = force || keys[Math.floor(rand() * keys.length)];
    const B = BACKGROUNDS[s.bg];
    const ek = pick(B.enemy);
    s.enemy = { k: ek, hate: 20, since: today() };
    if (ek === 'collector') s.enemy.debt = Math.round(randInt(ENEMIES.collector.debt[0], ENEMIES.collector.debt[1]) / 1000) * 1000;
    s.ally = rand() < B.ally ? { k: Object.keys(ALLIES)[Math.floor(rand() * 3)], last: null, ask: null } : null;
    newGoal();
    sync();
    LU.events.emit('origin:rolled', { bg: s.bg, role: B.role, xp: B.xp });
    return s.bg;
  }
  function newGoal() {
    const s = st();
    const open = GOALS.filter((g) => !s.met.includes(g) && !(g === 'revenge' && !s.enemy));
    const g = open.length ? open[Math.floor(rand() * open.length)] : GOALS[Math.floor(rand() * GOALS.length)];
    s.goal = { k: g, since: today() };
  }
  function meet(g) {
    const s = st();
    if (!s || !s.goal || s.goal.k !== g) return false;
    s.met.push(g);
    LU.conditions.apply('goalMet', { severity: 1, until: now() + RULE.goal.metDays * DAY, src: 'origin' });
    if (has('goalLost')) LU.conditions.remove('goalLost');
    s.log.push({ key: 'origin.report.goalMet.' + g, level: 'good' });
    LU.events.emit('origin:goalMet', { goal: g });
    newGoal();
    return true;
  }

  /* ---------- 원수 ---------- */
  function enemyOpen(nowI) {
    const s = st();
    if (!s || !s.enemy || !nowI) return false;
    const [a, b] = ENEMIES[s.enemy.k].hours;
    return a < b ? nowI.hour >= a && nowI.hour < b : nowI.hour >= a || nowI.hour < b;
  }
  function endEnemy(how) {
    const s = st();
    const k = s.enemy.k;
    s.enemy = null;
    s.log.push({ key: 'origin.report.enemyEnd.' + how, vars: { who: LU.t('origin.enemy.' + k) }, level: how === 'gone' ? 'info' : 'good' });
    LU.events.emit('origin:enemyEnd', { k, how });
    if (how !== 'gone') meet('revenge');
    else if (st().goal && st().goal.k === 'revenge') newGoal();
    sync();
  }
  /** 끝내기. → { key, vars, scene? } */
  function confront(V, nowI) {
    const s = st();
    if (!s || !s.enemy || !enemyOpen(nowI)) return null;
    V = vars(V);
    const E = ENEMIES[s.enemy.k];
    const who = LU.t('origin.enemy.' + s.enemy.k);
    if (E.end === 'fight') {
      const q = { V, fight: true }; // 무기가 있으면 더한다
      LU.events.emit('body:power', q);
      const p = typeof q.power === 'number' ? q.power : 50;
      const win = rand() < 1 / (1 + Math.exp(-(p - E.diff) / RULE.fight));
      if (win) {
        LU.events.emit('law:crime', { crime: 'assault', pts: RULE.fightPts, V });
        endEnemy('beat');
        return { key: 'origin.done.fightWin', vars: { who } };
      }
      s.enemy.hate = clamp(s.enemy.hate + 15, 0, 100);
      LU.events.emit('city:assaulted', { kinds: { bruise: 3, cut: 2, fracture: 0.5 }, why: 'enemy' });
      return { key: 'origin.done.fightLose', vars: { who } };
    }
    if (E.end === 'talk') {
      if (rand() < RULE.talk.ok) {
        s.enemy.hate = Math.max(0, s.enemy.hate - RULE.talk.cut);
        if (s.enemy.hate < RULE.talk.gone) {
          endEnemy('made');
          return { key: 'origin.done.talkEnd', vars: { who } };
        }
        return { key: 'origin.done.talkOk', vars: { who } };
      }
      s.enemy.hate = clamp(s.enemy.hate + 10, 0, 100);
      if (V) LU.game.add('stress', 300, V);
      return { key: 'origin.done.talkBad', vars: { who } };
    }
    if (E.end === 'hush') {
      const fee = LU.pay.price(E.hush);
      if (!LU.pay.charge(fee, V, 'origin')) return null;
      if (rand() < RULE.hushGone) {
        endEnemy('paid');
        return { key: 'origin.done.hushOk', vars: { amount: money(fee) } };
      }
      s.enemy.hate = clamp(s.enemy.hate + 10, 0, 100);
      return { key: 'origin.done.hushBad', vars: { amount: money(fee) } };
    }
    const debt = LU.pay.price(s.enemy.debt || 0);
    if (!LU.pay.charge(debt, V, 'origin')) return null;
    endEnemy('paid');
    return { key: 'origin.done.payDebt', vars: { amount: money(debt) } };
  }
  function hushFee() {
    return LU.pay.price(ENEMIES.corp.hush);
  }
  function debtFee() {
    const s = st();
    return s && s.enemy && s.enemy.debt ? LU.pay.price(s.enemy.debt) : 0;
  }

  function strike(ctx, V) {
    const s = st();
    const E = ENEMIES[s.enemy.k];
    const how = pick(E.strike);
    const who = LU.t('origin.enemy.' + s.enemy.k);
    s.enemy.hate = Math.max(0, s.enemy.hate - RULE.strikeCut);
    if (how === 'assault') LU.events.emit('city:assaulted', { kinds: { bruise: 3, cut: 2, fracture: 0.4 }, why: 'enemy' });
    else if (how === 'rob') {
      const got = LU.pay.lose ? LU.pay.lose(RULE.rob[0] + rand() * (RULE.rob[1] - RULE.rob[0]), vars(V)) : 0;
      ctx.report('origin.report.strike.rob', { who, amount: money(got || 0) }, 'bad');
      LU.events.emit('origin:struck', { how });
      return;
    } else if (how === 'tip') LU.events.emit('social:tipoff', { heat: RULE.tip, who: 'enemy' });
    else if (how === 'rumor') LU.events.emit('debt:harass', { where: 'work', why: 'enemy' });
    ctx.report('origin.report.strike.' + how, { who }, 'bad');
    LU.events.emit('origin:struck', { how });
  }

  /* ---------- 은인 ---------- */
  function allyOpen(passage) {
    const s = st();
    return !!(s && s.ally && s.ally.ask && ALLIES[s.ally.k].place === passage);
  }
  /** 은인의 부탁을 들어준다(4시간). 가방을 맡는 일이라 법이 잡을 수 있다 */
  function favor(V) {
    const s = st();
    if (!s || !s.ally || !s.ally.ask) return null;
    V = vars(V);
    const R = RULE.ally;
    const e = {
      V, base: R.base, price: 0, pts: R.pts, caughtPts: R.caughtPts, crime: 'petty', why: 'origin_favor',
      title: 'origin.scene', okKey: 'origin.favor.ok.' + s.ally.k, caughtKey: 'origin.favor.caught.' + s.ally.k,
      back: ALLIES[s.ally.k].place, exitLabel: 'origin.exit.back', result: null,
    };
    LU.events.emit('law:offense', e);
    s.ally.ask = null;
    LU.events.emit('origin:favor', { caught: !!(e.result && e.result.caught) });
    return { caught: !!(e.result && e.result.caught) };
  }

  /* ---------- 상태 ---------- */
  function sync() {
    const s = st();
    if (!s) return;
    for (const k of Object.keys(BACKGROUNDS)) {
      const id = 'bg_' + k;
      if (k === s.bg) {
        if (!has(id)) LU.conditions.apply(id, { severity: 1, src: 'origin' });
      } else if (has(id)) LU.conditions.remove(id);
    }
    const hunted = !!(s.enemy && s.enemy.hate >= 60);
    if (hunted && !has('hunted_enemy')) LU.conditions.apply('hunted_enemy', { severity: 1, src: 'origin' });
    else if (!hunted && has('hunted_enemy')) LU.conditions.remove('hunted_enemy');
  }

  LU.registerSystem({ id: 'origin', init: fresh });

  const safe = (fn) => (e) => {
    try {
      if (st()) fn(e || {});
    } catch (err) {
      console.error('[LU] 출신 경로 처리 실패', err);
    }
  };
  LU.events.on('street:rose', safe((e) => {
    if (e.tier >= 4) meet('name');
  }));
  LU.events.on('social:parentFound', safe(() => meet('family')));
  LU.events.on('social:married', safe(() => meet('protect')));
  LU.events.on('social:child', safe(() => meet('protect')));
  LU.events.on('role:ranked', safe((e) => {
    if (e.rank >= 10) meet('master');
  }));
  LU.events.on('identity:changed', safe(() => {
    const s = st();
    if (s.enemy) s.enemy.hate *= s.enemy.k === 'corp' ? 0.7 : 0.3;
    if (s.ally) s.ally.ask = null;
    sync();
  }));

  /* ---------- 정산 ---------- */
  LU.settle.on('npc', (ctx) => {
    const s = st();
    if (!s || RULE.off) return;
    const V = vars(ctx.vars);
    const d = today();
    if (!s.bg) {
      roll();
      ctx.report('origin.intro.' + s.bg, null, 'info');
      if (s.enemy) ctx.report('origin.intro.enemy', { who: LU.t('origin.enemy.' + s.enemy.k) }, 'warn');
      if (s.ally) ctx.report('origin.intro.ally', { who: LU.t('origin.ally.' + s.ally.k) }, 'info');
      ctx.report('origin.intro.goal', { goal: LU.t('origin.goal.' + s.goal.k) }, 'info');
    }
    if (has('inLab')) return;
    // 원수
    if (s.enemy) {
      const E = ENEMIES[s.enemy.k];
      s.enemy.hate = E.target + (s.enemy.hate - E.target) * Math.exp(-ctx.days / RULE.hateTau);
      if (rand() < 1 - Math.pow(1 - RULE.enemyGone, ctx.days / 365)) endEnemy('gone');
      else if (rand() < 1 - Math.pow(1 - (s.enemy.hate / 100) * RULE.strike, Math.min(ctx.days, 30))) strike(ctx, V);
    }
    // 은인: 빈털터리면 돕고, 얼마 뒤 대가를 부탁한다
    if (s.ally) {
      const R = RULE.ally;
      if (s.ally.ask && d > s.ally.ask.until) {
        ctx.report('origin.report.allyLost', { who: LU.t('origin.ally.' + s.ally.k) }, 'bad');
        LU.events.emit('origin:allyLost', {});
        s.ally = null;
      } else if (!s.ally.ask && s.ally.due != null && d >= s.ally.due) {
        s.ally.due = null;
        s.ally.ask = { until: d + R.askDays };
        ctx.report('origin.report.allyAsk.' + s.ally.k, { days: R.askDays }, 'warn');
      } else if (V && (s.ally.last == null || d - s.ally.last >= R.every)) {
        const q = { claims: [], cash: LU.game.get('money', V) || 0, bank: 0, car: 0 };
        LU.events.emit('debt:tally', q);
        if (q.cash + q.bank < LU.pay.price(R.broke)) {
          const gift = Math.round(LU.pay.price(randInt(R.gift[0], R.gift[1])) / 1000) * 1000;
          LU.game.add('money', gift, V);
          s.ally.last = d;
          s.ally.due = d + randInt(R.ask[0], R.ask[1]);
          ctx.report('origin.report.allyGift.' + s.ally.k, { amount: money(gift) }, 'good');
          LU.events.emit('origin:helped', { amount: gift });
        }
      }
    }
    // 목표
    if (s.goal) {
      const g = s.goal.k;
      if (g === 'money' && V) {
        const q = { claims: [], cash: LU.game.get('money', V) || 0, bank: 0, car: 0 };
        LU.events.emit('debt:tally', q);
        if (q.cash + q.bank >= LU.pay.price(RULE.goal.money)) meet('money');
      } else if (g === 'debtFree' && V) {
        const q = { claims: [], cash: 0, bank: 0, car: 0 };
        LU.events.emit('debt:tally', q);
        if (q.claims.length || DEBT_CONDS.some(has)) s.goal.clean = null;
        else if (s.goal.clean == null) s.goal.clean = d;
        else if (d - s.goal.clean >= RULE.goal.debtFreeDays) meet('debtFree');
      } else if (g === 'revenge' && !s.enemy) newGoal();
      if (s.goal && d - s.goal.since >= RULE.goal.lostYears * 365 && !has('goalLost')) {
        LU.conditions.apply('goalLost', { severity: 1, src: 'origin' });
        ctx.report('origin.report.goalLost', { goal: LU.t('origin.goal.' + s.goal.k) }, 'bad');
      }
    }
    for (const l of s.log) ctx.report(l.key, l.vars || null, l.level);
    s.log = [];
    sync();
  });

  LU.origin = { BACKGROUNDS, ENEMIES, ALLIES, GOALS, RULE, roll, meet, newGoal, enemyOpen, confront, hushFee, debtFee, allyOpen, favor, sync, rand: null };
})(globalThis.LU);
