/* 합성 반려동물(사이버펑크 네 번째 묶음 39).
 *
 * 진짜 동물은 도시에서 거의 사라졌다. 남은 건 볼타 전력이 만드는 반려 로봇이다. 한 마리만 키운다(s.p).
 *   쇼핑센터(평소 갈래 확인 High Street, 9~20시) "반려 로봇 매장": 합성 고양이 £1,800·합성 개 £3,500(LU.pay),
 *     28일마다 펌웨어 구독 £40·£60 × 물가 × 인상(정산 economy). 결제마다 1/13 × 40%로 15% 오름(1.52배까지),
 *     5%로 "성격 업데이트" → 정 절반(pet:reset). 못 내면 그날 원격 잠금(petLocked: 움직이지 않음), 밀린 돈을 내면 풀림,
 *     잠긴 채 56일이면 회수(pet:repossessed). 고치기(닳음·고장)·돌려주기(구독 해지)도 여기서.
 *   부두 컨테이너 야시장(LU Night Market, 21~4시) "중고 반려 로봇": 펌웨어를 뜯은 중고 £600 현금, 구독 없음.
 *     두 배 빨리 닳고, 날마다 3% 그날 멈춤(petGlitch), 1% 주인을 물어 body:hurt { cut, src: pet }. 야시장에서 고치고 넘김(30%).
 * 집(LU.actions.isHome, 사는 집)에서 하루 한 번 쓰다듬기(15분): 스트레스 −(값 × (0.5 + 정/100)), 정 bond +5 / (1 + 정/50).
 *   움직이는데 사흘 넘게 안 만지면 날마다 정 −1(잠기거나 고장 난 동안은 그대로). 움직이는 동안 숨은 상태 pet_<모델>(심각도 0.4 + 0.6 × 정/100):
 *   기분 +·social.lonely ×(고양이 0.7·개 0.75·중고 0.85), 개는 housing.theft ×0.5(주거 도둑).
 * 닳음 w(날마다 고양이 0.15·개 0.2·중고 0.4) 100이면 고장. 잃을 때(회수·연구소·돌려주기) 정 30 넘었으면 petGrief 30일.
 * 이름을 바꾸면 계약자가 사라져 합법 로봇은 바로 잠기고 풀 수 없다(56일 뒤 회수). 자기 씨앗 s.rng(시험은 LU.pet.rand). */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  const MODELS = {
    cat: { price: 180000, fee: 4000, legal: true, mood: 4, lonely: 0.7, stress: 150, wear: 0.15 },
    dog: { price: 350000, fee: 6000, legal: true, mood: 3, lonely: 0.75, stress: 120, wear: 0.2, theft: 0.5 },
    stray: { price: 60000, fee: 0, legal: false, mood: 2, lonely: 0.85, stress: 100, wear: 0.4, glitch: 0.03, bite: 0.01 },
  };
  const RULE = {
    shop: { place: 'Shopping Centre', hours: [9, 20] },
    market: { place: 'LU Night Market', hours: [21, 4] },
    every: 28,
    hike: { odds: 0.4 / 13, by: 1.15, max: 1.52 },
    reset: 0.05,
    repo: 56,
    pet: { minutes: 15, gain: 5, idle: 3 },
    fix: { share: 0.3, broken: 1.5, min: 20 },
    sell: 0.3,
    grief: { at: 30, days: 30 },
    names: 8,
  };

  for (const id of Object.keys(MODELS)) {
    const m = MODELS[id];
    const fx = [A('mind.mood', m.mood), M('social.lonely', m.lonely)];
    if (m.theft) fx.push(M('housing.theft', m.theft));
    LU.conditions.define({ id: 'pet_' + id, hidden: true, effects: fx });
  }
  LU.conditions.define({ id: 'petLocked', effects: [A('mind.mood', -3)] });
  LU.conditions.define({ id: 'petGrief', effects: [A('mind.mood', -8), A('mind.stressPerHour', 2)] });
  LU.conditions.define({ id: 'petGlitch', hidden: true, effects: [] });

  const st = () => LU.state.sys('pet');
  const today = () => LU.state.core().day;
  const now = () => (LU.clock && LU.clock.now ? LU.clock.now() : 0);
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);
  const has = (id) => LU.conditions.has(id);
  const round100 = (x) => Math.round(x / 100) * 100;
  const cash = (V) => {
    const VV = vars(V);
    return VV ? Math.max(0, Number(VV.money) || 0) : 0;
  };
  const inHours = (h, [a, b]) => (a <= b ? h >= a && h < b : h >= a || h < b);

  function rand() {
    if (LU.pet && LU.pet.rand) return LU.pet.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x9e7ca700) >>> 0;
    return LU.rng._next(s);
  }

  function fresh() {
    return { rng: null, p: null, owned: 0 };
  }

  const pet = () => (st() ? st().p : null);
  const priceOf = (id) => (MODELS[id].legal ? round100(LU.pay.price(MODELS[id].price)) : round100(MODELS[id].price * LU.pay.level()));
  function feeOf() {
    const p = pet();
    if (!p || !MODELS[p.id].legal) return 0;
    return round100(LU.pay.price(MODELS[p.id].fee) * p.hike);
  }
  /** 움직이는지 */
  const alive = (p) => !!p && !p.broken && p.locked == null && p.glitch !== today();

  function sync() {
    const p = pet();
    for (const id of Object.keys(MODELS)) {
      const want = alive(p) && p.id === id;
      if (want) {
        const sev = 0.4 + (0.6 * p.bond) / 100;
        const c = LU.conditions.get('pet_' + id);
        if (!c || Math.abs(c.severity - sev) > 0.01) LU.conditions.apply('pet_' + id, { severity: sev, src: 'pet' });
      } else if (has('pet_' + id)) LU.conditions.remove('pet_' + id);
    }
    const locked = !!(p && p.locked != null);
    if (locked && !has('petLocked')) LU.conditions.apply('petLocked', { severity: 1, src: 'pet' });
    if (!locked && has('petLocked')) LU.conditions.remove('petLocked');
    const gl = !!(p && p.glitch === today());
    if (gl && !has('petGlitch')) LU.conditions.apply('petGlitch', { severity: 1, src: 'pet' });
    if (!gl && has('petGlitch')) LU.conditions.remove('petGlitch');
  }

  function lose(why) {
    const s = st();
    const p = s.p;
    if (!p) return;
    s.p = null;
    if (p.bond >= RULE.grief.at) LU.conditions.apply('petGrief', { severity: Math.min(1, p.bond / 100), until: now() + RULE.grief.days * DAY, src: 'pet' });
    LU.events.emit('pet:lost', { why, bond: p.bond, id: p.id });
    sync();
  }

  function buyBlocked(id, V) {
    const m = MODELS[id];
    if (!m) return 'pet.why.none';
    if (pet()) return 'pet.why.have';
    const p = priceOf(id);
    if (m.legal ? !LU.pay.canPay(p, vars(V)) : cash(V) < p) return m.legal ? 'econ.notEnough' : 'undying.cashOnly';
    return null;
  }
  function buy(id, V) {
    if (buyBlocked(id, V)) return null;
    const m = MODELS[id];
    const p = priceOf(id);
    if (m.legal) {
      if (!LU.pay.charge(p, vars(V), 'pet')) return null;
    } else LU.game.add('money', -p, V);
    const s = st();
    s.owned += 1;
    s.p = { id, name: Math.floor(rand() * RULE.names), bond: 10, w: 0, broken: false, petted: null, locked: null, owed: 0, paid: m.legal ? today() + RULE.every : null, hike: 1, since: today(), orphan: false, glitch: null };
    sync();
    LU.events.emit('pet:bought', { id, legal: m.legal });
    return { price: p, name: s.p.name };
  }

  function petBlocked() {
    const p = pet();
    if (!p) return 'pet.why.none';
    if (p.broken) return 'pet.why.broken';
    if (p.locked != null) return 'pet.why.locked';
    if (p.glitch === today()) return 'pet.why.glitch';
    if (p.petted === today()) return 'pet.why.petted';
    return null;
  }
  function stroke(V) {
    if (petBlocked()) return null;
    const p = pet();
    const m = MODELS[p.id];
    const relief = Math.round(m.stress * (0.5 + p.bond / 100));
    LU.game.add('stress', -relief, V);
    p.bond = Math.min(100, p.bond + RULE.pet.gain / (1 + p.bond / 50));
    p.petted = today();
    sync();
    return { relief, bond: Math.round(p.bond) };
  }

  /** 고칠 값 */
  function fixPrice() {
    const p = pet();
    if (!p) return 0;
    const m = MODELS[p.id];
    const base = m.legal ? LU.pay.price(m.price) : m.price * LU.pay.level();
    return round100(base * RULE.fix.share * (p.w / 100) * (p.broken ? RULE.fix.broken : 1) * LU.mod.value('tech.repair', 1));
  }
  /** where = shop | market */
  function fixBlocked(where, V) {
    const p = pet();
    if (!p) return 'pet.why.none';
    if (MODELS[p.id].legal !== (where === 'shop')) return 'pet.why.wrongShop';
    if (!p.broken && p.w < RULE.fix.min) return 'pet.why.fine';
    if (p.locked != null) return 'pet.why.locked';
    const c = fixPrice();
    if (where === 'shop' ? !LU.pay.canPay(c, vars(V)) : cash(V) < c) return where === 'shop' ? 'econ.notEnough' : 'undying.cashOnly';
    return null;
  }
  function fix(where, V) {
    if (fixBlocked(where, V)) return null;
    const c = fixPrice();
    if (where === 'shop') {
      if (!LU.pay.charge(c, vars(V), 'pet')) return null;
    } else LU.game.add('money', -c, V);
    const p = pet();
    p.w = 0;
    p.broken = false;
    sync();
    return { price: c };
  }

  function unlockBlocked(V) {
    const p = pet();
    if (!p || p.locked == null) return 'pet.why.notLocked';
    if (p.orphan) return 'pet.why.orphan';
    if (!LU.pay.canPay(p.owed, vars(V))) return 'econ.notEnough';
    return null;
  }
  function unlock(V) {
    if (unlockBlocked(V)) return null;
    const p = pet();
    const owed = p.owed;
    if (owed > 0 && !LU.pay.charge(owed, vars(V), 'pet')) return null;
    p.owed = 0;
    p.locked = null;
    p.paid = today() + RULE.every;
    sync();
    return { price: owed };
  }

  /** 합법 로봇 돌려주기(구독 해지). 밀린 돈은 안 받는다 */
  function giveBack() {
    const p = pet();
    if (!p || !MODELS[p.id].legal) return null;
    const r = { name: p.name, bond: Math.round(p.bond) };
    lose('returned');
    return r;
  }

  const sellPrice = () => {
    const p = pet();
    return p ? round100(MODELS[p.id].price * LU.pay.level() * RULE.sell * (1 - p.w / 100) * (p.broken ? 0.3 : 1)) : 0;
  };
  function sellBlocked() {
    const p = pet();
    if (!p) return 'pet.why.none';
    if (MODELS[p.id].legal) return 'pet.why.chipped';
    return null;
  }
  function sell(V) {
    if (sellBlocked()) return null;
    const c = sellPrice();
    LU.game.add('money', c, V);
    const name = pet().name;
    lose('sold');
    return { price: c, name };
  }

  LU.registerSystem({ id: 'pet', init: fresh });

  // 몸 단계: 닳음·고장, 정이 식음, 중고는 멈춤·물기
  LU.settle.on('body', (ctx) => {
    const s = st();
    const p = s && s.p;
    if (!p || has('inLab')) return;
    const m = MODELS[p.id];
    const days = ctx.days || 1;
    if (!p.broken && p.locked == null) {
      p.w = Math.min(100, p.w + m.wear * days);
      if (p.w >= 100) {
        p.broken = true;
        ctx.report('pet.report.broken', { name: LU.t('pet.name.' + p.name) }, 'bad');
        LU.events.emit('pet:broken', { id: p.id });
      }
    }
    const idle = today() - (p.petted == null ? p.since : p.petted) - RULE.pet.idle;
    if (idle > 0 && !p.broken && p.locked == null) p.bond = Math.max(0, p.bond - Math.min(idle, days));
    if (alive(p) && m.bite && rand() < 1 - Math.pow(1 - m.bite, days)) {
      LU.events.emit('body:hurt', { kinds: ['cut'], part: 'armL', src: 'pet' });
      LU.events.emit('pet:bit', {});
      ctx.report('pet.report.bit', { name: LU.t('pet.name.' + p.name) }, 'bad');
    }
    if (alive(p) && m.glitch && rand() < 1 - Math.pow(1 - m.glitch, days)) {
      p.glitch = today();
      ctx.report('pet.report.glitch', { name: LU.t('pet.name.' + p.name) }, 'warn');
    }
    sync();
  });

  // 경제 단계: 구독료, 인상·성격 업데이트, 잠금, 회수
  LU.settle.on('economy', (ctx) => {
    const s = st();
    const p = s && s.p;
    if (!p || !MODELS[p.id].legal) return;
    const V = vars();
    const d = today();
    const name = LU.t('pet.name.' + p.name);
    let n = 0;
    while (p.paid != null && p.paid <= d && n < 40) {
      n += 1;
      if (p.locked != null) {
        p.owed += feeOf();
        p.paid += RULE.every;
        continue;
      }
      if (rand() < RULE.hike.odds && p.hike < RULE.hike.max) {
        p.hike = Math.min(RULE.hike.max, Math.round(p.hike * RULE.hike.by * 100) / 100);
        ctx.report('pet.report.hike', { price: LU.game.money(feeOf()) }, 'warn');
      }
      if (!LU.pay.charge(feeOf(), V, 'pet')) {
        p.locked = d;
        p.owed = feeOf();
        p.paid += RULE.every;
        ctx.report('pet.report.locked', { name, days: RULE.repo }, 'bad');
        LU.events.emit('pet:locked', {});
        continue;
      }
      p.paid += RULE.every;
      if (rand() < RULE.reset) {
        p.bond = Math.round(p.bond / 2);
        ctx.report('pet.report.reset', { name }, 'warn');
        LU.events.emit('pet:reset', {});
      }
    }
    if (p.locked != null && d - p.locked >= RULE.repo) {
      ctx.report('pet.report.repossessed', { name }, 'bad');
      LU.events.emit('pet:repossessed', {});
      lose('repossessed');
      return;
    }
    sync();
  });

  const safe = (f) => (e) => {
    try {
      if (st()) f(e || {});
    } catch (err) {
      console.error('[LU] 반려 로봇 처리 실패', err);
    }
  };
  LU.events.on('identity:changed', safe(() => {
    const p = pet();
    if (!p || !MODELS[p.id].legal) return;
    p.orphan = true;
    if (p.locked == null) p.locked = today();
    sync();
  }));
  LU.events.on('lab:taken', safe(() => lose('lab')));
  LU.events.on('passage:end', safe(() => sync()));

  LU.pet = { MODELS, RULE, inHours, priceOf, feeOf, buyBlocked, buy, petBlocked, stroke, fixPrice, fixBlocked, fix, unlockBlocked, unlock, giveBack, sellPrice, sellBlocked, sell, sync, rand: null };
})(globalThis.LU);
