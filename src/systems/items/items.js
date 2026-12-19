/* 아이템·제작: 가진 물건, 무게, 닳음과 고장, 싸구려로 때우기, 식단, 밀주·짝퉁.
 *
 * 물건은 썩지 않는다(사용자 결정). 망가지는 건 쓰는 물건과 그걸 쓰는 사람이다.
 *   소지품   inv = [{ id, k, q?, d?, cap?, n?, at: bag | home | pawn, bad?(메탄올 밀주), outed?(들킨 짝퉁), pawn?: { due, owe } }]
 *            개수로 세는 것(먹을 것·재료)은 n, 닳는 것은 내구도 d(0~cap)와 최대 내구도 cap(0~100).
 *   무게     가방에 든 무게가 들 수 있는 무게(주머니 4kg + 가방)를 넘으면 overloaded(이동·피로).
 *            집 보관은 사는 집(주거의 home_<집> 상태, 고아원이면 서랍 하나) + 수납함만큼.
 *   닳음     휴대폰은 쓰는 날마다, 가방은 무겁게 멘 날마다, 공구는 쓸 때마다, 난로는 켜고 잔 밤마다 닳는다.
 *            다치거나 맞으면 휴대폰을 떨어뜨리고, 밖에서 흠뻑 젖으면 물을 먹는다. 싸구려는 빨리 닳고 잘 깨진다.
 *   고치기   테이프·접착제로 때우면 내구도는 오르지만 최대 내구도가 깎인다. 최대 내구도가 20 밑이면 고물이다.
 *            전당포 수리는 최대 내구도를 지키지만(브랜드는 정품 부품으로 조금 올린다) 싸구려는 고칠 값이 안 나온다.
 *   식단     먹을 때마다(survival:ate의 diet. 음식을 주는 쪽이 food:consumed에 실어 보낸다. 없으면 0.5) 식단 질이 그쪽으로 움직인다. 라면·빵으로 때우면
 *            poorDiet(회복·감기·기분·집중), 채소·달걀을 챙기면 goodDiet. 비타민으로는 0.45 위로 못 올린다.
 *   밀주     설탕·효모·물로 술밑을 담그고 7일 뒤 증류기(압력솥·구리관·테이프로 만든 것)로 내린다.
 *            배치마다 메탄올이 섞일 수 있다(온도계가 있으면 덜). 마시면 시력이 영구히 깎이고(sightLoss),
 *            팔면 마신 사람이 신문에 나고 경찰이 출처를 쫓는다(traced). 증류기는 닳을수록 잘 터진다(화상·화재).
 *   짝퉁     무지 가방 + 가짜 상표 + 반짇고리. 들고 다니면 브랜드 가방처럼 인상을 올리지만, 평판이 쌓인 자리에서는
 *            들킨다(item:fakeSpotted → 가면 평판). 뒷문에 팔 수도 있다(법: law:offense).
 *
 * 다른 시스템과는 상태·이벤트로만 엮인다:
 *   상태    noPhone(사람: 방에서 연락 못 함), phoneCracked, overloaded, brandBag, poorDiet, goodDiet, warmRoom, methanol, sightLoss, hangover,
 *           crookedBone(부목으로 붙은 뼈, body:healed { care: splint }에서)
 *   받는 것 food:consumed(식단), body:injured·city:assaulted(휴대폰 떨어뜨림), city:mugged(빼앗김), housing:robbed·flooded·fire·evicted·moved,
 *           identity:changed(옛 집 짐을 버림), lab:taken(연구소가 가방째 압수)
 *   보내는 것 item:broke, item:stolen, item:lost, item:fire(주거가 집을 태운다), item:fakeSpotted(가면), item:methanol, item:pawnLost,
 *           body:aid { kind: gauze | kit | splint }(몸이 치료 상태를 바꾼다), body:hurt(증류기 화상), law:offense(법이 걸렸는지 정한다), news:item */
(function (LU) {
  'use strict';

  const D = LU.itemData;
  const { Q, GOODS, RULE } = D;
  const DAY = 1440;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const r1 = (x) => Math.round(x * 10) / 10;
  const st = () => LU.state.sys('items');
  const today = () => LU.state.core().day;
  const def = (k) => GOODS[k];
  const isStack = (k) => !!(GOODS[k] && GOODS[k].stack);
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  LU.conditions.define({ id: 'noPhone', effects: [A('mind.mood', -3)] });
  LU.conditions.define({ id: 'phoneCracked', effects: [A('mind.mood', -2), M('social.impression', 0.98)] });
  LU.conditions.define({ id: 'overloaded', effects: [M('body.moveEfficiency', 0.8), A('body.tirednessPerHour', 15), A('mind.mood', -3)] });
  LU.conditions.define({ id: 'brandBag', hidden: true, effects: [M('social.impression', 1.05)] });
  LU.conditions.define({ id: 'poorDiet', effects: [M('body.healRate', 0.8), M('body.illness', 1.3), A('mind.mood', -6), M('mind.focus', 0.92), M('need.hungerRate', 1.1)] });
  // 끼니 대부분이 단백질 블록: 맛이 없어 먹는 일이 고역이 되고 배가 빨리 꺼진다
  LU.conditions.define({ id: 'blockDiet', effects: [A('mind.mood', -4), M('need.hungerRate', 1.08)] });
  LU.conditions.define({ id: 'goodDiet', effects: [M('body.healRate', 1.1), M('body.illness', 0.9), A('mind.mood', 3)] });
  LU.conditions.define({ id: 'warmRoom', effects: [M('body.illness', 0.7), M('need.hungerRate', 0.92), A('mind.mood', 3)] });
  LU.conditions.define({ id: 'methanol', effects: [M('mind.focus', 0.6), M('body.workPerf', 0.8), A('mind.mood', -15), A('body.tirednessPerHour', 10)] });
  LU.conditions.define({ id: 'sightLoss', effects: [M('mind.focus', 0.8), M('body.workPerf', 0.8), M('edu.studyGain', 0.7), M('social.impression', 0.93)] });
  LU.conditions.define({ id: 'crookedBone', effects: [M('body.labour', 0.85), M('body.workPerf', 0.94), M('body.moveEfficiency', 0.95), A('mind.mood', -2)] });
  LU.conditions.define({ id: 'hangover', effects: [M('mind.focus', 0.85), A('mind.mood', -6), A('body.tirednessPerHour', 8)] });

  function vars(V) {
    return V || (typeof State !== 'undefined' && State.variables ? State.variables : null);
  }

  function fresh() {
    const p = RULE.startPhone;
    return {
      inv: [{ id: 1, k: p.k, q: p.q, d: p.d, cap: p.cap, at: 'bag' }],
      next: 2,
      diet: RULE.diet.start,
      blocks: 0, // 끼니 가운데 단백질 블록 비율(0~1)
      brew: null, // 술밑: { ready(일), n }
      drinks: null, // 오늘 마신 잔: { day, n }
      traced: null, // 경찰이 밀주 출처를 쫓는 마지막 날
      victims: [], // 메탄올 밀주를 마신 사람이 신문에 날 날
      log: [], // 정산 때 요약에 적을 줄 [{ key, vars, level }]
      made: 0,
    };
  }

  const sys = LU.registerSystem({
    id: 'items',
    init: fresh,
    onTick(minutes, ctx) {
      const s = ctx.state;
      const V = ctx.vars;
      // 밖에서 흠뻑 젖으면 가방 속 휴대폰이 물을 먹는다
      const w = LU.game.weather(V);
      if (w && w.outside && w.wet >= RULE.rainWet && minutes > 0) {
        const ph = best('phone', 'bag');
        const p = ph && RULE.rainBreak[ph.q];
        if (p && LU.rng.random() < 1 - Math.pow(1 - p, minutes / 60)) {
          ph.d = 0;
          broke(ph, 'rain');
        }
      }
      // 모드 집에서 추운 달에 난로를 켜고 잤다
      if (ctx.sleptMinutes > 0 && LU.conditions.has('movedOut') && homeType() && /^LU Home/.test(passage() || '')) heatNight(s, V, ctx.sleptMinutes);
      sync(V);
    },
  });

  function passage() {
    return LU.actions.passage();
  }

  /* ---------- 소지품 ---------- */
  function list(at) {
    const s = st();
    return at ? s.inv.filter((x) => x.at === at) : s.inv;
  }
  function byId(id) {
    return st().inv.find((x) => x.id === id) || null;
  }
  function remove(x) {
    const s = st();
    const i = s.inv.indexOf(x);
    if (i >= 0) s.inv.splice(i, 1);
  }
  const unitW = (x) => def(x.k).w * (isStack(x.k) ? x.n : 1);
  function weight(at) {
    return r1(list(at).reduce((a, x) => a + unitW(x), 0));
  }
  const working = (x) => !isStack(x.k) && x.d > 0;
  /** 그 자리에서 가장 성한 것 */
  function best(k, at) {
    let b = null;
    for (const x of list(at)) if (x.k === k && working(x) && (!b || x.d > b.d)) b = x;
    return b;
  }

  /** 넣기. 개수로 세는 건 같은 자리·같은 상태끼리 합친다 */
  function add(k, n, opts) {
    const s = st();
    const G = def(k);
    if (!G) throw new Error('[LU] 모르는 아이템: ' + k);
    opts = opts || {};
    const at = opts.at || (G.home ? 'home' : 'bag');
    if (G.stack) {
      const bad = !!opts.bad;
      const same = s.inv.find((x) => x.k === k && x.at === at && !!x.bad === bad);
      if (same) {
        same.n += n;
        return same;
      }
      const x = { id: s.next++, k, n, at };
      if (bad) x.bad = true;
      s.inv.push(x);
      return x;
    }
    let last = null;
    for (let i = 0; i < n; i++) {
      const cap = opts.cap != null ? opts.cap : 100;
      last = { id: s.next++, k, q: opts.q || 'std', d: opts.d != null ? opts.d : cap, cap, at };
      s.inv.push(last);
    }
    return last;
  }

  /** 개수(먹을 것·재료) 또는 쓸 수 있는 물건 수. where = 자리 목록(기본: 가방 + 집) */
  function count(k, where) {
    where = where || ['bag', 'home'];
    let n = 0;
    for (const x of st().inv) {
      if (x.k !== k || where.indexOf(x.at) < 0) continue;
      n += isStack(k) ? x.n : x.d > 0 ? 1 : 0;
    }
    return n;
  }

  /** 개수로 세는 것을 꺼내 쓴다. 가방 먼저. 꺼낸 묶음 목록 [{ n, bad }] */
  function take(k, n, where) {
    where = where || ['bag', 'home'];
    if (count(k, where) < n) return null;
    const out = [];
    for (const at of where) {
      for (const x of list(at).filter((y) => y.k === k)) {
        if (n <= 0) break;
        if (!isStack(k)) {
          if (!(x.d > 0)) continue;
          remove(x);
          out.push({ n: 1, x });
          n -= 1;
          continue;
        }
        const t = Math.min(n, x.n);
        x.n -= t;
        n -= t;
        out.push({ n: t, bad: !!x.bad });
        if (x.n <= 0) remove(x);
      }
    }
    return out;
  }

  /* ---------- 자리: 가방·집 ---------- */
  /** 사는 집 종류(주거의 home_<집> 상태). 고아원이면 'orphanage', 집 없이 나와 있으면 null */
  function homeType() {
    for (const c of LU.conditions.all()) if (c.id.indexOf('home_') === 0) return c.id.slice(5);
    return LU.conditions.has('movedOut') ? null : 'orphanage';
  }
  /** 이 패시지에서 집 보관함을 열 수 있는지 */
  function atHome(p) {
    const t = homeType();
    if (!t) return false;
    if (t === 'orphanage') return p === 'Bedroom' || p === 'Kitchen';
    return p === 'LU Home';
  }
  function carryCap() {
    let c = RULE.pockets;
    let extra = 0;
    for (const x of list('bag')) {
      const G = def(x.k);
      if (G.carry && working(x)) extra = Math.max(extra, G.carry[x.q] || 0);
    }
    return c + extra;
  }
  function homeCap() {
    const t = homeType();
    if (!t) return 0;
    let c = RULE.homeCap[t] || 0;
    for (const x of list('home')) if (def(x.k).store && working(x)) c += def(x.k).store;
    return c;
  }
  /** 짐을 지는 가방(들 수 있는 무게가 가장 큰 것) */
  function carriedBag() {
    let b = null;
    for (const x of list('bag')) {
      const G = def(x.k);
      if (G.cat === 'bag' && working(x) && (!b || (G.carry[x.q] || 0) > (def(b.k).carry[b.q] || 0))) b = x;
    }
    return b;
  }
  function looksBag() {
    return list('bag').find((x) => def(x.k).looks && working(x) && !x.outed) || null;
  }

  /** 물건 하나를 가방 ↔ 집으로 옮긴다. 집에 자리가 없으면 null */
  function move(x, V) {
    if (!x || x.at === 'pawn') return null;
    if (x.at === 'bag') {
      if (weight('home') + unitW(x) > homeCap()) return null;
      x.at = 'home';
    } else {
      if (def(x.k).home) return null;
      x.at = 'bag';
    }
    // 같은 자리 같은 묶음끼리 다시 합친다
    if (isStack(x.k)) {
      const same = st().inv.find((y) => y !== x && y.k === x.k && y.at === x.at && !!y.bad === !!x.bad);
      if (same) {
        same.n += x.n;
        remove(x);
      }
    }
    sync(V);
    return x;
  }

  /* ---------- 닳음·고장 ---------- */
  function note(key, vars, level) {
    st().log.push({ key, vars: vars || null, level: level || 'info' });
  }
  function name(x) {
    return isStack(x.k) ? LU.t('item.' + x.k) : LU.t('item.named', { q: x.q && x.q !== 'std' ? LU.t('item.q.' + x.q) : '', item: LU.t('item.' + x.k) }).trim();
  }
  function broke(x, why) {
    LU.events.emit('item:broke', { k: x.k, why });
    note('item.broke.' + (why || 'worn'), { item: name(x) }, 'warn');
    if (typeof document !== 'undefined' && why !== 'worn') LU.actions.noteNow([LU.t('item.broke.' + why, { item: name(x) })], 'red');
  }
  /** amount만큼 닳게 한다(품질 배수). 부서지면 true */
  function wear(x, amount) {
    if (!x || !(x.d > 0) || !(amount > 0)) return false;
    x.d = Math.max(0, r1(x.d - amount * Q[x.q || 'std'].wear));
    if (x.d <= 0) {
      broke(x, 'worn');
      return true;
    }
    return false;
  }
  /** 떨어뜨림: 휴대폰 */
  function drop(p) {
    const ph = best('phone', 'bag');
    if (!ph || LU.rng.random() >= p) return null;
    const hit = def('phone').drop * Q[ph.q].drop * (0.7 + 0.6 * LU.rng.random());
    ph.d = Math.max(0, r1(ph.d - hit));
    if (ph.d <= 0) broke(ph, 'drop');
    else if (ph.d < RULE.cracked) LU.events.emit('item:cracked', { k: 'phone' });
    sync();
    return ph;
  }

  /** 테이프·접착제로 때우기. 최대 내구도가 깎인다 */
  function patch(x, how, V) {
    const P = RULE.patch[how];
    if (!x || isStack(x.k) || !P || x.at === 'pawn' || x.cap < RULE.junkCap || x.d >= x.cap) return null;
    if (!take(how, 1)) return null;
    x.cap = Math.max(0, x.cap - P.cap);
    x.d = Math.min(x.cap, x.d + P.add);
    sync(V);
    LU.events.emit('item:patched', { k: x.k });
    return x;
  }

  /** 전당포 수리비. 고칠 수 없으면 null, 고칠 값이 안 나오면 { refuse } */
  function repairCost(x) {
    if (!x || isStack(x.k) || x.at === 'pawn' || x.d >= x.cap) return null;
    if (x.q === 'fake') return { refuse: 'fake' };
    if (x.cap < RULE.junkCap) return { refuse: 'junk' };
    const R = RULE.shopRepair;
    const base = newPrice(x.k, x.q);
    if (!base) return { refuse: 'junk' };
    const cost = LU.pay.price(base * (R.base + R.per * (1 - x.d / 100)) * LU.mod.value('tech.repair', 1)); // 기술자 특기가 깎는다
    if (x.q === 'cheap' && cost > LU.pay.price(base) * R.refuse) return { refuse: 'cheap', cost };
    return { cost };
  }
  function repair(x, V) {
    const c = repairCost(x);
    if (!c || c.refuse || !LU.pay.charge(c.cost, V, 'repair')) return null;
    if (x.q === 'brand') x.cap = Math.min(100, x.cap + RULE.shopRepair.brandCap);
    x.d = x.cap;
    sync(V);
    return c.cost;
  }
  /** 고물로 뜯기: 무게만큼 고물 */
  function scrap(x, V) {
    if (!x || isStack(x.k) || x.at === 'pawn' || x.cap >= RULE.junkCap && x.d > 0) return null;
    remove(x);
    const kg = Math.max(1, Math.round(def(x.k).w));
    add('scrap', kg, { at: x.at === 'home' ? 'home' : 'bag' });
    sync(V);
    return kg;
  }

  /* ---------- 값 ---------- */
  function newPrice(k, q) {
    const p = def(k).price;
    if (p == null) return 0;
    return typeof p === 'number' ? p : p[q || 'std'] || 0;
  }
  /** 전당포가 쳐 주는 값(물가 반영 전) */
  function worth(x) {
    if (isStack(x.k)) return 0;
    const base = newPrice(x.k, x.q) || (x.k === 'still' ? 1500 : 0);
    return Math.round(base * Q[x.q || 'std'].sell * (x.d / 100));
  }

  /* ---------- 상태 ---------- */
  function setCond(id, on, sev, opts) {
    if (on) LU.conditions.apply(id, Object.assign({ severity: clamp(sev == null ? 1 : sev, 0.2, 1), src: 'items' }, opts || {}));
    else if (LU.conditions.has(id)) LU.conditions.remove(id);
  }
  function sync(V) {
    const s = st();
    if (!s) return;
    const ph = best('phone', 'bag') || best('phone', 'home');
    setCond('noPhone', !ph, 1);
    setCond('phoneCracked', !!ph && ph.d < RULE.cracked, ph ? 1 - ph.d / RULE.cracked : 0);
    const over = weight('bag') - carryCap();
    setCond('overloaded', over > 0, over / 6);
    setCond('brandBag', !!looksBag(), 1);
    const R = RULE.diet;
    setCond('poorDiet', s.diet < R.poor, (R.poor - s.diet) / 0.22);
    setCond('goodDiet', s.diet >= R.good, (s.diet - R.good) / (1 - R.good));
  }

  /* ---------- 식단 ---------- */
  function eatDiet(p) {
    const s = st();
    if (!p || !(p.hunger > 0)) return;
    const q = typeof p.diet === 'number' ? clamp(p.diet, 0, 1) : RULE.diet.unknown;
    s.diet = Math.round((s.diet + (q - s.diet) * Math.min(1, p.hunger / RULE.diet.per)) * 1000) / 1000;
    sync();
  }
  /** 단백질 블록 끼니 비율. food:consumed에 block이 실려 오면 블록 끼니 */
  function eatBlock(p) {
    const s = st();
    if (!p || !(p.hunger > 0)) return;
    const R = RULE.block;
    const b = s.blocks || 0;
    s.blocks = Math.round((b + ((p.block ? 1 : 0) - b) * Math.min(1, p.hunger / R.per)) * 1000) / 1000;
    if (s.blocks >= R.on) LU.conditions.apply('blockDiet', { severity: clamp((s.blocks - R.off) / (1 - R.off), 0.2, 1), src: 'items' });
    else if (s.blocks < R.off && LU.conditions.has('blockDiet')) LU.conditions.remove('blockDiet');
  }
  function vitamin() {
    const s = st();
    const R = RULE.diet;
    if (s.diet < R.vitaminTo) s.diet = Math.round((s.diet + (R.vitaminTo - s.diet) * R.vitaminStep) * 1000) / 1000;
    sync();
  }

  /* ---------- 술 ---------- */
  function drank(n) {
    const s = st();
    if (!s.drinks || s.drinks.day !== today()) s.drinks = { day: today(), n: 0 };
    s.drinks.n += n;
  }
  /** 메탄올: 며칠 앓고, 시력은 영구히 깎인다 */
  function methanol(V) {
    const s = st();
    const now = LU.clock.now();
    LU.conditions.apply('methanol', { severity: 1, src: 'items', until: now + RULE.methanolDays * DAY });
    const c = LU.conditions.get('sightLoss');
    const sev = clamp((c ? c.severity : 0) + RULE.sightPer, 0, 1);
    LU.conditions.apply('sightLoss', { severity: sev, src: 'items' });
    LU.game.add('pain', 40, vars(V));
    LU.events.emit('item:methanol', { sight: sev });
    return sev;
  }

  /* ---------- 난로 ---------- */
  function heatNight(s, V, slept) {
    const month = LU.clock.date(today()).month;
    if (RULE.heaterMonths.indexOf(month) < 0) return;
    const h = best('heater', 'home');
    if (!h) return;
    const bill = LU.pay.price(RULE.heaterBill);
    if (!LU.pay.charge(bill, V, 'utility')) return; // 전기요금 낼 돈이 없으면 못 켠다
    const nights = Math.max(1, Math.round(slept / 360));
    LU.conditions.apply('warmRoom', { severity: 1, src: 'items', until: LU.clock.now() + 16 * 60 });
    const q = RULE.heaterFire[h.q] || 0;
    if (q && LU.rng.random() < 1 - Math.pow(1 - q * (1.5 - h.d / 200), nights)) {
      note('item.fire.heater', { item: name(h) }, 'warn');
      LU.events.emit('item:fire', { why: 'heater' });
      return;
    }
    wear(h, def('heater').wear.night * nights);
  }

  /* ---------- 다른 시스템이 보낸 일 ---------- */
  const safe = (fn) => (e) => {
    try {
      if (!LU.state.ensure().sys.items) return;
      fn(e || {});
    } catch (err) {
      console.error('[LU] 아이템 처리 실패', err);
    }
  };
  LU.events.on('survival:ate', safe((p) => eatDiet({ hunger: p.amount, diet: p.diet })));
  LU.events.on('food:consumed', safe((p) => eatBlock(p)));
  // 뒷골목 일거리가 공구를 쓴다(차 부품·빈집 털기). dry면 가방에 성한 게 있는지만. 쓰면 한 번 쓴 만큼 닳는다
  LU.events.on('item:use', safe((e) => {
    const x = best(e.k, 'bag');
    if (!x) return;
    e.done = true;
    if (!e.dry) {
      wear(x, (def(x.k).wear && def(x.k).wear.use) || 1);
      sync();
    }
  }));
  // 뒷골목에 명의(휴대폰)를 넘긴다. dry면 가방에 있는지만
  LU.events.on('item:handOver', safe((e) => {
    const x = best(e.k, 'bag');
    if (!x) return;
    e.done = true;
    if (!e.dry) {
      remove(x);
      sync();
    }
  }));
  // 경찰이 가방을 뒤진다: 밀주와 짝퉁 가방. seize면 압수한다. e.found = [{ k, n, value, name }] (value는 뒷문 값, 물가)
  LU.events.on('item:search', safe((e) => {
    e.found = e.found || [];
    for (const x of st().inv.slice()) {
      if (x.at !== 'bag') continue;
      const hot = x.k === 'moonshine' || (x.k === 'handbag' && x.q === 'fake');
      if (!hot) continue;
      const n = x.n || 1;
      e.found.push({ k: x.k, n, value: Math.round(LU.pay.price((D.PAWN.fence[x.k] || 0) * n)), name: name(x) });
      if (e.seize) remove(x);
    }
    if (e.seize && e.found.length) {
      sync();
      LU.events.emit('item:lost', { why: 'police', n: e.found.length });
    }
  }));
  LU.events.on('body:injured', safe(() => drop(RULE.dropOn.injured)));
  LU.events.on('city:assaulted', safe(() => drop(RULE.dropOn.assaulted)));
  LU.events.on('city:mugged', safe(() => {
    const lines = [];
    for (const x of [best('phone', 'bag'), looksBag()]) {
      if (!x || LU.rng.random() >= (RULE.muggedTake[x.q] || 0.5)) continue;
      remove(x);
      LU.events.emit('item:stolen', { k: x.k, by: 'mugger' });
      lines.push(LU.t('item.mugged', { item: name(x) }));
      note('item.mugged', { item: name(x) }, 'warn');
    }
    if (lines.length) LU.actions.noteNow(lines, 'red');
    sync();
  }));
  LU.events.on('housing:robbed', safe(() => {
    if (LU.rng.random() >= RULE.robbedTake) return;
    let top = null;
    for (const x of list('home')) if (!def(x.k).home && !isStack(x.k) && (!top || worth(x) > worth(top))) top = x;
    if (!top || worth(top) <= 0) return;
    remove(top);
    LU.events.emit('item:stolen', { k: top.k, by: 'burglar' });
    note('item.robbed', { item: name(top) }, 'warn');
    sync();
  }));
  LU.events.on('housing:flooded', safe(() => {
    const lost = [];
    for (const x of list('home').slice()) {
      if (RULE.floodRuin.indexOf(x.k) < 0) continue;
      if (isStack(x.k)) {
        remove(x);
        lost.push(LU.t('item.' + x.k));
      } else if (x.d > 0) {
        x.d = 0;
        lost.push(name(x));
      }
    }
    if (lost.length) note('item.flooded', { items: lost.join(', ') }, 'warn');
    sync();
  }));
  /** 집 짐을 잃는다(불, 쫓겨남, 이름 버림) */
  function loseHome(why) {
    const gone = list('home');
    const s = st();
    if (why === 'identity') for (const x of list('pawn')) gone.push(x);
    if (!gone.length) return 0;
    s.inv = s.inv.filter((x) => gone.indexOf(x) < 0);
    if (why !== 'identity' || gone.some((x) => x.at === 'home')) {
      LU.events.emit('item:lost', { why, n: gone.length });
      note('item.lostHome.' + why, { n: gone.length }, 'warn');
    }
    if (s.brew && why !== 'arrears') s.brew = null; // 술밑 통도 같이
    sync();
    return gone.length;
  }
  LU.events.on('housing:fire', safe(() => loseHome('fire')));
  LU.events.on('housing:evicted', safe((e) => {
    if (e.why === 'arrears') {
      loseHome('arrears');
      st().brew = null;
    } else if (e.why !== 'fire') settleOverflow('evicted');
  }));
  LU.events.on('housing:moved', safe(() => settleOverflow('moved')));
  LU.events.on('identity:changed', safe(() => loseHome('identity')));
  // 지하 연구소에 끌려가면 들고 있던 것은 접수대에서 전부 압수된다(집에 둔 짐은 남는다)
  LU.events.on('lab:taken', safe(() => {
    const s = st();
    const gone = list('bag');
    if (!gone.length) return;
    s.inv = s.inv.filter((x) => gone.indexOf(x) < 0);
    LU.events.emit('item:lost', { why: 'lab', n: gone.length });
    note('item.lostBag.lab', { n: gone.length }, 'warn');
    sync();
  }));
  // 부목만 대고 붙은 뼈는 비뚤게 굳는다(영구)
  LU.events.on('body:healed', safe((e) => {
    if (e.type !== 'fracture' || e.care !== 'splint' || LU.rng.random() >= RULE.crooked) return;
    LU.conditions.apply('crookedBone', { part: e.part, severity: 1, src: 'items' });
    note('item.crooked', { part: LU.t('part.' + e.part) }, 'warn');
  }));

  /** 새 집에 다 안 들어가면 값싼 것부터 버린다 */
  function settleOverflow(why) {
    const cap = homeCap();
    let w = weight('home');
    if (w <= cap) return 0;
    const lost = [];
    const order = list('home').slice().sort((a, b) => worth(a) / unitW(a) - worth(b) / unitW(b));
    for (const x of order) {
      if (w <= cap) break;
      w -= unitW(x);
      remove(x);
      lost.push(isStack(x.k) ? LU.t('item.' + x.k) : name(x));
    }
    if (lost.length) {
      LU.events.emit('item:lost', { why, n: lost.length });
      note('item.leftBehind', { items: lost.join(', ') }, 'warn');
    }
    sync();
    return lost.length;
  }

  /* ---------- 정산 ---------- */
  LU.settle.on('body', (ctx) => {
    const s = st();
    const V = vars();
    const days = ctx.days;
    // 쓰는 날마다 닳는다: 쓰는 휴대폰 하나, 메고 다닌 가방 하나(무거울 때)
    const ph = best('phone', 'bag') || best('phone', 'home');
    if (ph) wear(ph, def('phone').wear.day * days);
    // 가방: 들고 다니는 브랜드 가방은 날마다, 배낭은 무겁게 멘 날만(넘치면 두 배)
    const load = weight('bag') / Math.max(1, carryCap());
    const pack = carriedBag();
    if (pack && load > 0.5) wear(pack, def(pack.k).wear.day * days * (load > 1 ? 2 : 1));
    const shown = looksBag();
    if (shown && shown !== pack) wear(shown, def(shown.k).wear.day * days);
    // 지난날 많이 마셨으면 숙취
    if (s.drinks && s.drinks.day !== today()) {
      if (s.drinks.n > RULE.hangover && days === 1) {
        LU.conditions.apply('hangover', { severity: clamp((s.drinks.n - RULE.hangover) / 4, 0.3, 1), src: 'items', until: LU.clock.now() + 12 * 60 });
      }
      s.drinks = null;
    }
    // 짝퉁: 평판이 쌓인 자리에서 들킨다
    const fake = looksBag();
    if (fake && fake.q === 'fake' && LU.conditions.has('respected') && LU.rng.random() < 1 - Math.pow(1 - RULE.fakeSpot, days)) {
      fake.outed = true;
      LU.events.emit('item:fakeSpotted', {});
      ctx.report('item.fakeSpotted', null, 'warn');
    }
    if (LU.conditions.has('poorDiet')) ctx.report('item.report.poorDiet', null, 'warn');
    if (V) sync(V);
  });

  LU.settle.on('economy', (ctx) => {
    const s = st();
    const d = today();
    // 전당: 기한이 지나면 물건은 전당포 것이 된다
    for (const x of list('pawn')) {
      if (x.pawn && x.pawn.due < d) {
        remove(x);
        LU.events.emit('item:pawnLost', { k: x.k });
        ctx.report('item.pawnLost', { item: name(x) }, 'warn');
      }
    }
  });

  LU.settle.on('social', (ctx) => {
    const s = st();
    const d = today();
    // 메탄올 밀주를 마신 사람: 오늘 신문(news 단계)에 실리고, 경찰이 출처를 쫓는다
    const due = s.victims.filter((v) => v <= d);
    if (due.length) {
      s.victims = s.victims.filter((v) => v > d);
      LU.events.emit('news:item', { key: 'news.item.methanol', vars: { n: due.length * (2 + Math.floor(LU.rng.random() * 3)) }, w: 3 });
      s.traced = d + RULE.tracedDays;
    }
    for (const l of s.log) ctx.report(l.key, l.vars, l.level);
    s.log = [];
    sync();
  });

  /* ---------- 생활 창 ---------- */
  function durText(x) {
    if (isStack(x.k)) return '×' + x.n;
    if (x.cap < RULE.junkCap) return LU.t('item.junk') + ' ' + Math.round(x.d) + '/' + Math.round(x.cap);
    if (x.d <= 0) return LU.t('item.broken');
    return Math.round(x.d) + '/' + Math.round(x.cap);
  }
  function lineOf(x, esc) {
    const cls = !isStack(x.k) && x.d <= 0 ? 'red' : !isStack(x.k) && x.d < 30 ? 'orange' : '';
    return '<li>' + esc(isStack(x.k) ? LU.t('item.' + x.k) : name(x)) + ' <span class="lu-muted ' + cls + '">' + esc(durText(x)) + '</span></li>';
  }
  LU.panel.add({
    id: 'items',
    icon: 'bag',
    order: 22,
    html(V, esc) {
      const s = st();
      if (!s) return '';
      let h = '<h4>' + esc(LU.t('item.title')) + '</h4>';
      h += '<p>' + esc(LU.t('item.carry', { w: weight('bag'), cap: carryCap() }));
      const t = homeType();
      if (t) h += ' · ' + esc(LU.t('item.homeLoad', { w: weight('home'), cap: homeCap() }));
      h += '</p>';
      const bag = list('bag');
      if (bag.length) h += '<p class="lu-muted">' + esc(LU.t('item.inBag')) + '</p><ul class="lu-list">' + bag.map((x) => lineOf(x, esc)).join('') + '</ul>';
      const home = list('home');
      if (home.length) h += '<p class="lu-muted">' + esc(LU.t('item.atHome')) + '</p><ul class="lu-list">' + home.map((x) => lineOf(x, esc)).join('') + '</ul>';
      for (const x of list('pawn')) h += '<p class="lu-muted">' + esc(LU.t('item.pawnLine', { item: name(x), amount: LU.game.money(x.pawn.owe), days: Math.max(0, x.pawn.due - today()) })) + '</p>';
      h += '<p class="lu-muted">' + esc(LU.t('item.diet.' + (s.diet < RULE.diet.poor ? 'poor' : s.diet >= RULE.diet.good ? 'good' : 'plain'))) + '</p>';
      if (s.brew) h += '<p class="lu-muted">' + esc(LU.t(s.brew.ready <= today() ? 'item.brewReady' : 'item.brewing', { days: Math.max(0, s.brew.ready - today()) })) + '</p>';
      return h;
    },
  });

  LU.items = {
    D, RULE, GOODS, list, byId, add, take, count, remove, weight, best, carryCap, homeCap, homeType, atHome, move, wear, drop, patch,
    repairCost, repair, scrap, newPrice, worth, name, sync, eatDiet, vitamin, drank, methanol, heatNight, loseHome, settleOverflow,
    note, looksBag, isStack, _sys: sys,
  };
})(globalThis.LU);
