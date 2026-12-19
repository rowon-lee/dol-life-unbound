/* 야시장·장비 등급·무기 (사이버펑크 묶음 10).
 *
 * 무기 WEAPONS 여섯: 쇠파이프 pipe(합법)·잭나이프 knife·전기 충격기 stun(가벼운 불법 light)·권총 pistol·산탄총 shotgun·기관단총 smg(총 gun).
 *   무기마다 힘 power, 값, 숨기기 어려움 conceal(상태 armed 심각도: city.mug ×0.7·law.heat ×1.3·인상), 총은 탄 한 상자 ammo·한 판에 쓰는 탄 perFight.
 * 등급 GRADES: 싸구려 cheap(값 ×0.5, 힘 ×0.7, 총이 걸림 15%, 닳음 ×2)·보통 std(걸림 3%)·군용 유출 mil(값 ×2.2, 힘 ×1.25, 걸림 1%, 닳음 ×0.5).
 * 방탄 조끼 vest: 상태 vestOn(심각도 = 등급 × 내구): body.lethal ×0.6·body.injuryRisk ×0.85·인상 ×0.95·땀.
 *   맞을 때(city:assaulted, 부상이 있는 body:hurt)마다 닳는다.
 * 무기는 하나, 조끼 하나(s.w = { id, g, d, rounds }, s.vest = { g, d }).
 * 싸움: 다른 시스템이 body:power 질의에 fight: true를 실으면(원수와 싸우기·해결사 힘 일감·개조 대응반) 무기 힘을 q.power에 더한다.
 *   내구 30 밑이면 힘 ×0.6, 0이면 없음. 총은 탄이 perFight만큼 있어야(없으면 개머리로 +5), 굴려 걸리면 0.
 *   dry가 아니면 닳고(4 × 등급 닳음) 탄을 쓰고, 총을 쏘면 arms:fired → 경찰 주목. 싸움판(링)은 맨주먹이라 안 더한다.
 * 야시장 LU Night Market(메르 거리, 평소 갈래 확인 Docks, 21~4시): 날마다 물건 목록 s.stock(값은 0.85~1.2배 흔들림,
 *   군용 유출은 가끔만), 탄, 조끼, 고치기, 되팔기 30%. 현금만.
 * 총포 소지 허가(경찰서, 평일 9~18시, £300): 서류 나이 21살, 전과·약 의존·술 의존·위기 신호·경찰 수배가 없어야.
 *   14일 신원 조회(거리 평판 40 넘으면 거절), 1년. 권총만 허가. 정산에서 결격이 생기면 취소.
 * 경찰 가방 수색(item:search): 허가 없는 총은 gun(무거운 혐의 arms_gun), 칼·충격기는 blade(arms_blade). 압수.
 * 자기 씨앗 s.rng(시험은 LU.arms.rand), 정산 npc, 기분 기억 arms:*. */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const has = (id) => LU.conditions.has(id);
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  // power 힘, price 펜스, cls legal|light|gun, conceal 0~1, ammo { n, price }, perFight
  const WEAPONS = {
    pipe: { power: 8, price: 1500, cls: 'legal', conceal: 0.5 },
    knife: { power: 12, price: 4000, cls: 'light', conceal: 0.15 },
    stun: { power: 15, price: 9000, cls: 'light', conceal: 0.25 },
    pistol: { power: 35, price: 60000, cls: 'gun', conceal: 0.5, ammo: { n: 12, price: 3000 }, perFight: 1 },
    shotgun: { power: 50, price: 90000, cls: 'gun', conceal: 1, ammo: { n: 8, price: 4000 }, perFight: 1 },
    smg: { power: 60, price: 180000, cls: 'gun', conceal: 0.9, ammo: { n: 30, price: 6000 }, perFight: 3 },
  };
  const GRADES = {
    cheap: { price: 0.5, power: 0.7, jam: 0.15, wear: 2, vest: 0.5 },
    std: { price: 1, power: 1, jam: 0.03, wear: 1, vest: 0.8 },
    mil: { price: 2.2, power: 1.25, jam: 0.01, wear: 0.5, vest: 1 },
  };
  const VEST = { price: 40000 };

  const RULE = {
    hours: [21, 4],
    place: 'LU Night Market',
    street: 'Mer Street',
    stock: { std: 0.7, mil: 0.15, swing: [0.85, 1.2] },
    wear: 4, // 한 판마다 내구(× 등급 닳음)
    worn: 30, // 이 밑이면 힘 ×0.6
    wornMul: 0.6,
    butt: 5, // 탄이 없을 때 총으로 때리는 힘
    maxRounds: 60,
    sell: 0.3,
    repair: 0.25,
    vestHit: 12, // 맞을 때 조끼 내구
    permit: { fee: 30000, days: 14, years: 1, age: 21, rep: 0.4, deny: ['record', 'drugDep', 'alcDep', 'crisisSigns', 'policeWanted'], hours: [9, 18] },
  };

  LU.conditions.define({ id: 'armed', hidden: true, effects: [M('city.mug', 0.7), M('law.heat', 1.3), M('social.impression', 0.95)] });
  LU.conditions.define({ id: 'vestOn', effects: [M('body.lethal', 0.6), M('body.injuryRisk', 0.85), M('social.impression', 0.95), M('need.hygieneRate', 1.15)] });
  LU.conditions.define({ id: 'gunPermit', hidden: true, effects: [] });

  const st = () => LU.state.sys('arms');
  const today = () => LU.state.core().day;
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);

  function rand() {
    if (LU.arms && LU.arms.rand) return LU.arms.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x6a2b5f13) >>> 0;
    return LU.rng._next(s);
  }

  function fresh() {
    return { rng: null, w: null, vest: null, stock: [], stockDay: null, permit: null, applied: null, fights: 0, shots: 0, jams: 0, menu: false, log: [] };
  }

  function open(hour) {
    const [a, b] = RULE.hours;
    return hour >= a || hour < b;
  }

  /* ---------- 물건 ---------- */
  function basePrice(id, g) {
    return (id === 'vest' ? VEST.price : WEAPONS[id].price) * GRADES[g].price;
  }
  /** 오늘의 물건(그날 처음 볼 때 정한다) */
  function stock() {
    const s = st();
    if (s.stockDay === today()) return s.stock;
    const out = [];
    const sw = RULE.stock.swing;
    for (const id of Object.keys(WEAPONS).concat(['vest'])) {
      const grades = ['cheap'];
      if (rand() < RULE.stock.std) grades.push('std');
      if ((id === 'vest' || WEAPONS[id].cls !== 'legal') && rand() < RULE.stock.mil) grades.push('mil');
      for (const g of grades) {
        const m = sw[0] + rand() * (sw[1] - sw[0]);
        out.push({ id, g, price: Math.round(LU.pay.price(basePrice(id, g) * m) / 100) * 100 });
      }
    }
    s.stock = out;
    s.stockDay = today();
    return out;
  }
  function buyBlocked(i, V) {
    const s = st();
    const x = stock()[i];
    if (!x) return 'arms.why.gone';
    if (x.id === 'vest' ? s.vest : s.w) return x.id === 'vest' ? 'arms.why.haveVest' : 'arms.why.haveWeapon';
    if (LU.game.get('money', vars(V)) < x.price) return 'arms.why.cash';
    return null;
  }
  /** i번째 물건을 산다 → 산 물건 */
  function buy(i, V) {
    const s = st();
    if (buyBlocked(i, V)) return null;
    const x = s.stock.splice(i, 1)[0];
    LU.game.add('money', -x.price, vars(V));
    if (x.id === 'vest') s.vest = { g: x.g, d: 100 };
    else s.w = { id: x.id, g: x.g, d: 100, rounds: 0 };
    sync();
    LU.events.emit('arms:bought', { id: x.id, g: x.g, price: x.price });
    return x;
  }
  function ammoPrice() {
    const s = st();
    const W = s.w && WEAPONS[s.w.id];
    return W && W.ammo ? Math.round(LU.pay.price(W.ammo.price) / 100) * 100 : 0;
  }
  function ammoBlocked(V) {
    const s = st();
    const W = s.w && WEAPONS[s.w.id];
    if (!W || !W.ammo) return 'arms.why.noGun';
    if (s.w.rounds + W.ammo.n > RULE.maxRounds) return 'arms.why.fullAmmo';
    if (LU.game.get('money', vars(V)) < ammoPrice()) return 'arms.why.cash';
    return null;
  }
  function buyAmmo(V) {
    const s = st();
    if (ammoBlocked(V)) return 0;
    const p = ammoPrice();
    LU.game.add('money', -p, vars(V));
    s.w.rounds += WEAPONS[s.w.id].ammo.n;
    return p;
  }
  function sellPrice(which) {
    const s = st();
    const x = which === 'vest' ? s.vest : s.w;
    if (!x) return 0;
    return Math.round((LU.pay.price(basePrice(which === 'vest' ? 'vest' : x.id, x.g)) * RULE.sell * x.d) / 100 / 100) * 100;
  }
  function sell(which, V) {
    const s = st();
    const p = sellPrice(which);
    if (!(which === 'vest' ? s.vest : s.w)) return 0;
    if (which === 'vest') s.vest = null;
    else s.w = null;
    LU.game.add('money', p, vars(V));
    sync();
    return p;
  }
  function repairPrice(which) {
    const s = st();
    const x = which === 'vest' ? s.vest : s.w;
    if (!x || x.d >= 100) return 0;
    return Math.max(100, Math.round((LU.pay.price(basePrice(which === 'vest' ? 'vest' : x.id, x.g)) * RULE.repair * (100 - x.d) * LU.mod.value('tech.repair', 1)) / 100 / 100) * 100);
  }
  function repair(which, V) {
    const s = st();
    const x = which === 'vest' ? s.vest : s.w;
    const p = repairPrice(which);
    if (!x || !p || LU.game.get('money', vars(V)) < p) return 0;
    LU.game.add('money', -p, vars(V));
    x.d = 100;
    sync();
    return p;
  }

  /* ---------- 싸움 ---------- */
  /** 지금 무기가 싸움에 더하는 힘(굴림 없이) */
  function weaponPower() {
    const s = st();
    if (!s || !s.w || s.w.d <= 0) return 0;
    const W = WEAPONS[s.w.id];
    if (W.cls === 'gun' && s.w.rounds < W.perFight) return RULE.butt;
    return W.power * GRADES[s.w.g].power * (s.w.d < RULE.worn ? RULE.wornMul : 1);
  }
  /** 한 판 싸운다(body:power 질의 fight). → 더하는 힘 */
  function fight(dry) {
    const s = st();
    if (!s || !s.w || s.w.d <= 0 || has('inLab')) return 0;
    const W = WEAPONS[s.w.id];
    const G = GRADES[s.w.g];
    let p = weaponPower();
    if (dry) return p;
    s.fights += 1;
    s.w.d = Math.max(0, s.w.d - RULE.wear * G.wear);
    if (W.cls === 'gun' && s.w.rounds >= W.perFight) {
      if (rand() < G.jam) {
        s.jams += 1;
        s.log.push({ key: 'arms.report.jammed', vars: { w: LU.t('arms.w.' + s.w.id) }, level: 'bad' });
        LU.events.emit('arms:jammed', { id: s.w.id });
        p = 0;
      } else {
        s.w.rounds -= W.perFight;
        s.shots += W.perFight;
        LU.events.emit('arms:fired', { id: s.w.id, n: W.perFight });
      }
    }
    if (s.w.d <= 0) {
      s.log.push({ key: 'arms.report.broke', vars: { w: LU.t('arms.w.' + s.w.id) }, level: 'warn' });
      LU.events.emit('arms:broke', { id: s.w.id });
    }
    sync();
    return p;
  }

  /* ---------- 허가 ---------- */
  function permitted() {
    const s = st();
    return !!s && s.permit != null && s.permit > today();
  }
  function permitBlocked() {
    const s = st();
    if (permitted()) return 'arms.why.permitted';
    if (s.applied != null) return 'arms.why.applied';
    if (LU.mod.value('life.age', 0) < RULE.permit.age) return 'arms.why.young';
    for (const id of RULE.permit.deny) if (has(id)) return 'arms.why.deny.' + id;
    return null;
  }
  function permitFee() {
    return Math.round(LU.pay.price(RULE.permit.fee) / 100) * 100;
  }
  function applyPermit(V) {
    const s = st();
    if (permitBlocked()) return false;
    if (!LU.pay.charge(permitFee(), vars(V), 'permit')) return false;
    s.applied = today() + RULE.permit.days;
    return true;
  }

  function sync() {
    const s = st();
    if (!s) return;
    const set = (id, on, sev) => {
      if (on) LU.conditions.apply(id, { severity: sev, src: 'arms' });
      else if (has(id)) LU.conditions.remove(id);
    };
    const W = s.w && WEAPONS[s.w.id];
    const legal = W && s.w.id === 'pistol' && permitted() ? 0.5 : 1; // 허가 있는 권총은 숨기지 않아도 된다
    set('armed', !!W, W ? W.conceal * legal : 0);
    set('vestOn', !!s.vest && s.vest.d > 0, s.vest ? GRADES[s.vest.g].vest * (s.vest.d < RULE.worn ? 0.5 : 1) : 0);
    set('gunPermit', permitted(), 1);
  }

  LU.registerSystem({ id: 'arms', init: fresh });

  // 다른 시스템이 힘을 묻는다(몸이 먼저 q.power를 채운다). fight: true면 무기 힘을 더한다
  LU.events.on('body:power', (q) => {
    try {
      if (!q || !q.fight || typeof q.power !== 'number') return;
      const p = fight(!!q.dry);
      if (p > 0) {
        q.power += p;
        q.armed = st().w ? st().w.id : null;
      }
    } catch (e) {
      console.error('[LU] 무기 힘 실패', e);
    }
  });
  // 맞으면 조끼가 닳는다
  function hit() {
    const s = st();
    if (!s || !s.vest) return;
    s.vest.d = Math.max(0, s.vest.d - RULE.vestHit * GRADES[s.vest.g].wear);
    if (s.vest.d <= 0) {
      s.vest = null;
      s.log.push({ key: 'arms.report.vestBroke', level: 'warn' });
    }
    sync();
  }
  LU.events.on('city:assaulted', () => hit());
  LU.events.on('body:hurt', (e) => {
    if (e && e.kinds && Object.keys(e.kinds).length) hit();
  });
  // 경찰이 가방을 뒤진다
  LU.events.on('item:search', (q) => {
    try {
      const s = st();
      if (!s || !q || !s.w) return;
      const W = WEAPONS[s.w.id];
      if (W.cls === 'legal') return;
      if (s.w.id === 'pistol' && permitted()) return;
      q.found = q.found || [];
      q.found.push({ k: W.cls === 'gun' ? 'gun' : 'blade', n: 1, value: Math.round(LU.pay.price(basePrice(s.w.id, s.w.g)) * RULE.sell), name: LU.t('arms.w.' + s.w.id) });
      if (q.seize) {
        s.w = null;
        sync();
      }
    } catch (e) {
      console.error('[LU] 무기 수색 실패', e);
    }
  });
  LU.events.on('law:convicted', () => {
    const s = st();
    if (s && (permitted() || s.applied != null)) {
      s.permit = null;
      s.applied = null;
      s.log.push({ key: 'arms.report.revoked', level: 'warn' });
      sync();
    }
  });
  LU.events.on('lab:taken', () => {
    const s = st();
    if (!s) return;
    s.w = null;
    s.vest = null;
    sync();
  });
  LU.events.on('identity:changed', () => {
    const s = st();
    if (!s) return;
    s.permit = null;
    s.applied = null;
    sync();
  });

  LU.settle.on('npc', (ctx) => {
    const s = st();
    if (!s) return;
    const d = today();
    // 허가 신원 조회
    if (s.applied != null && d >= s.applied) {
      s.applied = null;
      const bad = RULE.permit.deny.find((id) => has(id));
      if (bad || ((LU.conditions.get('streetRep') || {}).severity || 0) >= RULE.permit.rep) {
        ctx.report('arms.report.permitDenied', null, 'warn');
        LU.events.emit('arms:permit', { ok: false });
      } else {
        s.permit = d + 365 * RULE.permit.years;
        ctx.report('arms.report.permitGranted', null, 'good');
        LU.events.emit('arms:permit', { ok: true });
      }
    }
    // 결격이 생기면 취소
    if (permitted() && RULE.permit.deny.some((id) => has(id))) {
      s.permit = null;
      ctx.report('arms.report.revoked', null, 'warn');
    }
    if (s.permit != null && !permitted()) {
      s.permit = null;
      ctx.report('arms.report.permitExpired', null, 'warn');
    }
    for (const l of s.log.splice(0)) ctx.report(l.key, l.vars, l.level);
    sync();
  });

  LU.arms = { WEAPONS, GRADES, VEST, RULE, open, stock, buyBlocked, buy, ammoPrice, ammoBlocked, buyAmmo, sellPrice, sell, repairPrice, repair, weaponPower, fight, permitted, permitBlocked, permitFee, applyPermit, sync, rand: null };
})(globalThis.LU);
