/* 아이템 동작.
 *   가게      슈퍼마켓(먹을 것·재료·반짇고리·온도계·싸구려 배낭), 약국(거즈·구급상자), 가구점(각목·공구·압력솥·난로·수납함, 집으로 배달),
 *             쇼핑센터(휴대폰·배낭), 옷가게(무지 가방·브랜드 가방). 원본 패시지 아래 "장보기" 목록을 펼친다.
 *   집        고아원 방·부엌, 모드 집(LU Home): 짐 정리, 먹고 마시기, 만들기(부목·증류기·술밑·증류·짝퉁 가방), 고치기(테이프·접착제·고물로 뜯기),
 *             응급처치(구급상자·거즈·부목은 다친 데가 있을 때만 바로 보인다).
 *   전당포    하베스트 스트리트(평소 갈래 확인 Farm Road 1) → LU Pawnshop. 낮(일요일 빼고 9~19시): 중고 사기, 팔기, 전당 잡히기·찾기, 수리, 고물.
 *             밤(21~3시) 뒷문: 가짜 상표·훔친 휴대폰 사기, 밀주·짝퉁 넘기기(법이 걸렸는지 정한다: law:offense → LU Scene). */
(function (LU) {
  'use strict';
  const I = LU.items;
  const D = LU.itemData;
  const { GOODS, SHOPS, PAWN, RECIPES, RULE } = D;
  const PLACE = { pawn: 'LU Pawnshop', scene: 'LU Scene' };
  const money = (p) => LU.game.money(p);
  const today = () => LU.state.core().day;
  const st = () => LU.state.sys('items');
  const STOVE = ['banjiha', 'oneroom', 'officetel', 'apartment']; // 가스레인지가 있는 집(쪽방·고시원은 전기포트뿐, 펜트하우스는 배달만)
  const KETTLE = ['ramen', 'coffee']; // 뜨거운 물만 있으면 되는 것

  // 펼친 목록: 패시지가 바뀌면 닫는다
  const browse = { where: null, open: null };
  function opened(passage, key) {
    if (browse.where !== passage) {
      browse.where = passage;
      browse.open = null;
    }
    return browse.open === key;
  }
  const toggle = (key, label, vars) => ({ id: 'itemOpen', arg: key, minutes: 0, label, vars: Object.assign({ open: browse.open === key ? '▾' : '▸' }, vars || {}) });

  function inHours(h, [a, b]) {
    return a < b ? h >= a && h < b : h >= a || h < b;
  }
  const label = (k, q) => I.name({ k, q: q || 'std' });
  const qty = (x) => (I.isStack(x.k) ? LU.t('item.' + x.k) + ' ×' + x.n : I.name(x) + ' ' + Math.round(x.d) + '/' + Math.round(x.cap));
  function unitPrice(k, q) {
    const G = GOODS[k];
    const block = G && G.food && G.food.block ? LU.mod.value('food.block', 1) : 1; // 노바 식품 위탁 계약이면 단백질 블록이 싸진다
    return LU.pay.price(Math.round(I.newPrice(k, q) * block));
  }

  /* ---------- 가게 ---------- */
  function shopOpen(passage, V, now) {
    const S = SHOPS[passage];
    if (!S || !inHours(now.hour, S.hours)) return false;
    if (passage === 'Pharmacy' && V.daily && V.daily.pharm && V.daily.pharm.closed) return false;
    return true;
  }
  function buyBlock(k, q, price, V) {
    const G = GOODS[k];
    if (G.home) {
      if (!I.homeType()) return 'item.why.noHome';
      if (I.weight('home') + G.w > I.homeCap()) return 'item.why.homeFull';
    }
    if (!LU.pay.canPay(price, V)) return 'econ.notEnough';
    return null;
  }
  function shopRows(passage, V) {
    const S = SHOPS[passage];
    const out = [toggle('shop', 'item.shopOpen')];
    if (!opened(passage, 'shop')) return out;
    for (const [k, q] of S.sells) {
      const G = GOODS[k];
      const p = unitPrice(k, q);
      const a = { id: 'itemBuy', arg: k + ':' + (q || ''), minutes: 2, label: G.home ? 'item.buyHome' : 'item.buy', vars: { item: label(k, q), pack: G.stack && G.pack > 1 ? ' ×' + G.pack : '', price: money(p) } };
      const why = buyBlock(k, q, p, V);
      if (why) a.disabled = why;
      out.push(a);
    }
    return out;
  }
  function buy(k, q, V, opts) {
    const G = GOODS[k];
    if (!G) return null;
    const p = opts && opts.price != null ? LU.pay.price(opts.price) : unitPrice(k, q);
    if (buyBlock(k, q, p, V) || !LU.pay.charge(p, V, 'shop')) return null;
    if (G.stack) I.add(k, G.pack || 1, { at: G.home ? 'home' : 'bag' });
    else I.add(k, 1, Object.assign({ q: q || 'std', at: G.home ? 'home' : 'bag' }, opts && opts.used ? { d: opts.used.d, cap: opts.used.cap } : {}));
    I.sync(V);
    return { key: G.home ? 'item.done.delivered' : 'item.done.buy', vars: { item: label(k, q), price: money(p) } };
  }

  /* ---------- 집 ---------- */
  function canCook(k) {
    const G = GOODS[k];
    if (!G.hot) return true;
    const t = I.homeType();
    if (t === 'orphanage' || STOVE.indexOf(t) >= 0) return true;
    if (KETTLE.indexOf(k) >= 0) return t !== 'penthouse' || I.count('cooker', ['home']) > 0;
    return I.count('cooker', ['home']) > 0;
  }
  const consumable = (k) => !!(GOODS[k].food || GOODS[k].vitamin || GOODS[k].drink);

  function eatRows(V) {
    const s = st();
    const out = [];
    const seen = {};
    for (const x of I.list().filter((y) => y.at !== 'pawn' && consumable(y.k))) {
      if (seen[x.k]) continue;
      seen[x.k] = true;
      const n = I.count(x.k);
      const a = { id: 'itemEat', arg: x.k, minutes: GOODS[x.k].hot ? 15 : x.k === 'vitamin' ? 1 : 5, label: 'item.eat.' + x.k, vars: { n } };
      if (!canCook(x.k)) a.disabled = 'item.why.noStove';
      else if (x.k === 'vitamin' && s.vitDay === today()) a.disabled = 'item.why.vitaminToday';
      out.push(a);
    }
    return out;
  }

  /** 다친 데가 있을 때만 보이는 응급처치 */
  function aidRows() {
    const out = [];
    const conds = LU.conditions.all();
    const bleeding = LU.conditions.has('bleeding');
    const open = conds.some((c) => /^(bruise|cut|burn|sprain|concussion)_/.test(c.id) && (c.care || 'none') === 'none');
    const fracture = conds.some((c) => /^fracture_/.test(c.id) && c.care !== 'cast' && c.care !== 'splint');
    if (I.count('kit') && (open || bleeding)) out.push({ id: 'itemAid', arg: 'kit', minutes: 15, label: 'item.aid.kit', vars: { n: I.count('kit') } });
    if (I.count('gauze') && bleeding) out.push({ id: 'itemAid', arg: 'gauze', minutes: 5, label: 'item.aid.gauze', vars: { n: I.count('gauze') } });
    if (I.count('splint') && fracture) out.push({ id: 'itemAid', arg: 'splint', minutes: 20, label: 'item.aid.splint' });
    return out;
  }

  /** 만들기 막는 이유 */
  function recipeBlock(r) {
    const R = RECIPES[r];
    const s = st();
    if (R.brew && s.brew) return { key: 'item.why.brewing' };
    if (R.distill && (!s.brew || s.brew.ready > today())) return { key: s.brew ? 'item.why.brewWait' : 'item.why.noMash', vars: { days: s.brew ? s.brew.ready - today() : 0 } };
    const miss = [];
    for (const [k, n] of R.need) if (I.count(k) < n) miss.push(LU.t('item.' + k) + (n > 1 ? ' ×' + n : ''));
    for (const k of R.tool) if (!I.count(k)) miss.push(LU.t('item.' + k));
    if (miss.length) return { key: 'item.why.need', vars: { what: miss.join(', ') } };
    const out = R.make && GOODS[R.make[0]];
    if (out && out.home && I.weight('home') + out.w - (R.need.some(([k]) => k === 'cooker') ? GOODS.cooker.w : 0) > I.homeCap()) return { key: 'item.why.homeFull' };
    return null;
  }
  function makeRows() {
    const out = [];
    for (const r of Object.keys(RECIPES)) {
      const R = RECIPES[r];
      const need = R.need.map(([k, n]) => LU.t('item.' + k) + (n > 1 ? ' ×' + n : '')).concat(R.tool.map((k) => LU.t('item.' + k))).join(', ');
      const a = { id: 'itemMake', arg: r, minutes: R.minutes, label: 'item.make.' + r, vars: { need } };
      const why = recipeBlock(r);
      if (why) {
        a.disabled = why.key;
        a.disabledVars = why.vars;
      }
      out.push(a);
    }
    return out;
  }

  function fixRows() {
    const out = [];
    for (const x of I.list().filter((y) => y.at !== 'pawn' && !I.isStack(y.k))) {
      const junk = x.cap < RULE.junkCap;
      if (junk || x.d <= 0) out.push({ id: 'itemScrap', arg: x.id, minutes: 20, label: 'item.scrapRow', vars: { item: qty(x) } });
      if (junk || x.d >= x.cap) continue;
      for (const how of x.k === 'phone' ? ['glue'] : ['tape', 'glue']) {
        const P = RULE.patch[how];
        const a = { id: 'itemPatch', arg: x.id + ':' + how, minutes: how === 'tape' ? 15 : 20, label: 'item.patch.' + how, vars: { item: qty(x), cap: Math.max(0, Math.round(x.cap - P.cap)) } };
        if (!I.count(how)) a.disabled = 'item.why.noMat';
        out.push(a);
      }
    }
    return out;
  }

  function bagRows() {
    const out = [];
    const cap = I.homeCap();
    for (const x of I.list().filter((y) => y.at === 'bag' || y.at === 'home')) {
      const a = { id: 'itemMove', arg: x.id, minutes: 1, label: x.at === 'bag' ? 'item.toHome' : 'item.toBag', vars: { item: qty(x) } };
      if (x.at === 'bag' && I.weight('home') + GOODS[x.k].w * (x.n || 1) > cap) a.disabled = 'item.why.homeFull';
      if (x.at === 'home' && GOODS[x.k].home) a.disabled = 'item.why.fixed';
      out.push(a);
    }
    return out;
  }

  function homeRows(passage, V) {
    const s = st();
    const out = aidRows();
    const hasFood = I.list().some((x) => x.at !== 'pawn' && consumable(x.k));
    if (hasFood) {
      out.push(toggle('eat', 'item.eatOpen'));
      if (opened(passage, 'eat')) out.push(...eatRows(V));
    }
    if (passage === 'Kitchen') return out; // 고아원 부엌에서는 먹고 마시기만
    out.push(toggle('bag', 'item.bagOpen', { w: I.weight('bag'), cap: I.carryCap(), hw: I.weight('home'), hcap: I.homeCap() }));
    if (opened(passage, 'bag')) out.push(...bagRows());
    out.push(toggle('make', 'item.makeOpen'));
    if (opened(passage, 'make')) out.push(...makeRows());
    if (I.list().some((x) => x.at !== 'pawn' && !I.isStack(x.k) && x.d < x.cap)) {
      out.push(toggle('fix', 'item.fixOpen'));
      if (opened(passage, 'fix')) out.push(...fixRows());
    }
    if (s.brew) out.push({ label: s.brew.ready <= today() ? 'item.brewReady' : 'item.brewing', note: true, vars: { days: Math.max(0, s.brew.ready - today()) } });
    return out;
  }

  function eat(k, V) {
    const s = st();
    const G = GOODS[k];
    if (!G || !consumable(k) || !canCook(k)) return null;
    if (k === 'vitamin' && s.vitDay === today()) return null;
    const got = I.take(k, 1);
    if (!got) return null;
    const bad = got.some((g) => g.bad);
    if (G.food) LU.events.emit('food:consumed', Object.assign({ V }, G.food, G.diet != null ? { diet: G.diet } : {}));
    if (k === 'vitamin') {
      s.vitDay = today();
      I.vitamin();
    }
    if (G.drink) {
      I.drank(G.drink);
      LU.game.add('drunk', 60 * G.drink, V); // 원본 취기(한 잔 = <<drunk 60>>). 술 시스템이 이걸로 마신 잔을 센다
      LU.game.add('stress', -150 * G.drink, V);
      if (G.bottle) I.add('bottle', 1, { at: 'bag' });
    }
    if (k === 'moonshine' && bad) {
      I.methanol(V);
      I.sync(V);
      return { key: 'item.done.methanol' };
    }
    I.sync(V);
    return { key: 'item.done.eat.' + k };
  }

  function make(r, V) {
    const s = st();
    const R = RECIPES[r];
    if (!R || recipeBlock(r)) return null;
    for (const k of R.tool) I.wear(I.best(k, 'bag') || I.best(k, 'home'), GOODS[k].wear.use);
    if (R.distill) return distill(V);
    for (const [k, n] of R.need) I.take(k, n);
    if (R.brew) {
      s.brew = { ready: today() + RULE.brewDays, n: RULE.brewMake };
      I.sync(V);
      return { key: 'item.done.mash', vars: { days: RULE.brewDays } };
    }
    const [k, n, q] = R.make;
    I.add(k, n, { q: q || 'cheap', at: GOODS[k].home ? 'home' : 'bag', cap: k === 'still' ? 70 : 100, d: k === 'still' ? 70 : undefined });
    s.made = (s.made || 0) + 1;
    I.sync(V);
    LU.events.emit('item:crafted', { r });
    return { key: 'item.done.make.' + r };
  }

  /** 증류: 터질 수 있고, 배치가 메탄올로 썩을 수 있다(아무도 모른다) */
  function distill(V) {
    const s = st();
    const still = I.best('still', 'home') || I.best('still', 'bag');
    if (!still || !s.brew) return null;
    const E = RULE.explode;
    const pBoom = E.base + E.worn * (1 - still.d / 100) + E.worn * (1 - still.cap / 100);
    if (LU.rng.random() < pBoom) {
      // 터졌다: 술밑도 날아가고 화상, 모드 집이면 불이 번질 수 있다
      s.brew = null;
      still.d = 0;
      LU.events.emit('item:broke', { k: 'still', why: 'boom' });
      LU.events.emit('body:hurt', { kinds: { burn: 3, cut: 1 }, src: 'still' });
      if (LU.conditions.has('movedOut') && LU.rng.random() < RULE.fireOnExplode) {
        I.note('item.fire.still', null, 'warn');
        LU.events.emit('item:fire', { why: 'still' });
        I.sync(V);
        return { key: 'item.done.stillFire' };
      }
      I.sync(V);
      return { key: 'item.done.stillBoom' };
    }
    I.take('bottle', s.brew.n);
    const thermo = I.best('thermometer', 'bag') || I.best('thermometer', 'home');
    if (thermo) I.wear(thermo, GOODS.thermometer.wear.use);
    const bad = LU.rng.random() < (thermo ? RULE.methanol.thermo : RULE.methanol.base);
    I.add('moonshine', s.brew.n, { at: 'home', bad });
    const n = s.brew.n;
    s.brew = null;
    s.made = (s.made || 0) + 1;
    I.sync(V);
    LU.events.emit('item:crafted', { r: 'distill' });
    return { key: 'item.done.distill', vars: { n } };
  }

  /* ---------- 전당포 ---------- */
  function pawnDay(now) {
    return now.weekDay !== 1 && inHours(now.hour, PAWN.day);
  }
  function pawnNight(now) {
    return inHours(now.hour, PAWN.night);
  }
  const offer = (x) => LU.pay.price(I.worth(x));
  // 전당: 그 자리에서 파는 값보다 덜 빌려 준다
  const loanOf = (x) => Math.round(offer(x) * RULE.pawnLoan / 10) * 10;

  function pawnRows(passage, V, now) {
    const out = [];
    const bag = I.list('bag').filter((x) => !I.isStack(x.k) && x.q !== 'fake'); // 짝퉁은 낮 가게에서 받지 않는다(뒷문으로)
    if (pawnDay(now)) {
      out.push({ label: 'item.pawn.dayNote', note: true });
      out.push(toggle('used', 'item.pawn.usedOpen'));
      if (opened(passage, 'used')) {
        for (const u of PAWN.used) {
          const p = LU.pay.price(u.price);
          const a = { id: 'itemUsed', arg: u.k + ':' + (u.q || ''), minutes: 5, label: 'item.buyUsed', vars: { item: label(u.k, u.q), pack: GOODS[u.k].stack && GOODS[u.k].pack > 1 ? ' ×' + GOODS[u.k].pack : '', price: money(p), d: u.d != null ? ' ' + u.d + '/' + u.cap : '' } };
          const why = buyBlock(u.k, u.q, p, V);
          if (why) a.disabled = why;
          out.push(a);
        }
      }
      if (bag.length) {
        out.push(toggle('sell', 'item.pawn.sellOpen'));
        if (opened(passage, 'sell')) {
          for (const x of bag) {
            const p = offer(x);
            const a = { id: 'itemSell', arg: x.id, minutes: 5, label: p > 0 ? 'item.sellRow' : 'item.sellRowNone', vars: { item: qty(x), price: money(p) } };
            if (p <= 0) a.disabled = 'item.why.worthless';
            out.push(a);
          }
        }
        out.push(toggle('pledge', 'item.pawn.pledgeOpen'));
        if (opened(passage, 'pledge')) {
          for (const x of bag) {
            const loan = loanOf(x);
            if (loan <= 0) continue;
            const a = { id: 'itemPledge', arg: x.id, minutes: 10, label: 'item.pledgeRow', vars: { item: qty(x), amount: money(loan), days: RULE.pawnDays } };
            out.push(a);
          }
        }
        const broken = bag.filter((x) => x.d < x.cap);
        if (broken.length) {
          out.push(toggle('repair', 'item.pawn.repairOpen'));
          if (opened(passage, 'repair')) {
            for (const x of broken) {
              const c = I.repairCost(x);
              if (!c) continue;
              const a = { id: 'itemRepair', arg: x.id, minutes: 30, label: 'item.repairRow', vars: { item: qty(x), price: c.cost ? money(c.cost) : '-' } };
              if (c.refuse) a.disabled = 'item.why.refuse.' + c.refuse;
              else if (!LU.pay.canPay(c.cost, V)) a.disabled = 'econ.notEnough';
              out.push(a);
            }
          }
        }
      }
      for (const x of I.list('pawn')) {
        const a = { id: 'itemRedeem', arg: x.id, minutes: 5, label: 'item.redeemRow', vars: { item: I.name(x), amount: money(x.pawn.owe), days: Math.max(0, x.pawn.due - today()) } };
        if (!LU.pay.canPay(x.pawn.owe, V)) a.disabled = 'econ.notEnough';
        out.push(a);
      }
      const kg = I.count('scrap', ['bag']);
      if (kg > 0) out.push({ id: 'itemScrapSell', minutes: 5, label: 'item.sellScrap', vars: { kg, price: money(LU.pay.price(kg * PAWN.scrapPerKg)) } });
    } else if (pawnNight(now)) {
      out.push({ label: 'item.pawn.nightNote', note: true });
      for (const u of PAWN.back) {
        const p = LU.pay.price(u.price);
        const a = { id: 'itemBack', arg: u.k + ':' + (u.q || ''), minutes: 5, label: 'item.buyBack.' + u.k, vars: { price: money(p) } };
        if (!LU.pay.canPay(p, V)) a.disabled = 'econ.notEnough';
        out.push(a);
      }
      const ms = I.count('moonshine');
      if (ms) out.push({ id: 'itemFence', arg: 'moonshine', minutes: 15, label: 'item.fence.moonshine', vars: { n: ms, price: money(LU.pay.price(PAWN.fence.moonshine * ms)) }, to: PLACE.scene });
      const fakes = I.list().filter((x) => x.k === 'handbag' && x.q === 'fake' && x.at !== 'pawn' && x.d > 0);
      if (fakes.length) out.push({ id: 'itemFence', arg: 'handbag', minutes: 15, label: 'item.fence.handbag', vars: { n: fakes.length, price: money(LU.pay.price(PAWN.fence.handbag * fakes.length)) }, to: PLACE.scene });
    } else out.push({ label: 'item.pawn.closed', note: true });
    out.push({ label: 'item.pawn.leave', to: PAWN.street, minutes: PAWN.walk, last: true });
    return out;
  }

  /** 뒷문에 넘기기: 걸렸는지는 법이 정한다(law:offense) */
  function fence(k, V) {
    const s = st();
    const R = RULE.fence;
    let n;
    let bad = 0;
    let base;
    if (k === 'moonshine') {
      n = I.count('moonshine');
      if (!n) return null;
      for (const x of I.list().filter((y) => y.k === 'moonshine' && y.at !== 'pawn')) if (x.bad) bad += x.n;
      base = R.base + R.perBottle * n;
    } else {
      n = I.list().filter((x) => x.k === 'handbag' && x.q === 'fake' && x.at !== 'pawn' && x.d > 0).length;
      if (!n) return null;
      base = R.bag;
    }
    if (s.traced != null && s.traced >= today()) base *= R.traced;
    const price = LU.pay.price(PAWN.fence[k] * n);
    const e = {
      V, base, price, pts: 40, caughtPts: 150, crime: 'petty', why: k === 'moonshine' ? 'bootleg' : 'counterfeit',
      okKey: 'item.fenced.' + k, okVars: { n, price: money(price) }, caughtKey: 'item.fenceCaught.' + k, caughtVars: { n },
      back: PLACE.pawn, exitLabel: 'item.pawn.backOut', warnKey: 'item.fenceWarn', title: 'item.scene.fence',
    };
    LU.events.emit('law:offense', e);
    // 물건은 어느 쪽이든 손을 떠난다(팔리거나 압수되거나)
    if (k === 'moonshine') I.take('moonshine', n);
    else for (const x of I.list().filter((y) => y.k === 'handbag' && y.q === 'fake' && y.at !== 'pawn' && y.d > 0)) I.remove(x);
    const caught = !!(e.result && e.result.caught);
    if (!caught) LU.pay.income(price, V, 'fence');
    if (bad && LU.rng.random() < RULE.victimNews) s.victims.push(today() + 1 + Math.floor(LU.rng.random() * 4));
    I.sync(V);
    return { caught, price: caught ? 0 : price, n };
  }

  function pledge(x, V) {
    if (!x || x.at !== 'bag' || I.isStack(x.k) || x.q === 'fake') return null;
    const loan = loanOf(x);
    if (loan <= 0) return null;
    x.at = 'pawn';
    x.pawn = { due: today() + RULE.pawnDays, owe: Math.round(loan * (1 + RULE.pawnFee)) };
    LU.pay.income(loan, V, 'pawn');
    I.sync(V);
    return { key: 'item.done.pledge', vars: { item: I.name(x), amount: money(loan), owe: money(x.pawn.owe), days: RULE.pawnDays } };
  }
  function redeem(x, V) {
    if (!x || x.at !== 'pawn' || !LU.pay.charge(x.pawn.owe, V, 'pawn')) return null;
    const owe = x.pawn.owe;
    delete x.pawn;
    x.at = 'bag';
    I.sync(V);
    return { key: 'item.done.redeem', vars: { item: I.name(x), amount: money(owe) } };
  }
  function sell(x, V) {
    if (!x || x.at !== 'bag' || I.isStack(x.k) || x.q === 'fake') return null;
    const p = offer(x);
    if (p <= 0) return null;
    I.remove(x);
    LU.pay.income(p, V, 'pawn');
    I.sync(V);
    return { key: 'item.done.sell', vars: { item: I.name(x), price: money(p) } };
  }

  /* ---------- 등록 ---------- */
  const requires = { [PAWN.street]: PAWN.check };
  for (const p of Object.keys(SHOPS)) requires[p] = SHOPS[p].check;

  LU.actions.register({
    ids: ['itemOpen', 'itemBuy', 'itemEat', 'itemAid', 'itemMake', 'itemPatch', 'itemScrap', 'itemMove', 'itemUsed', 'itemSell', 'itemPledge', 'itemRedeem', 'itemRepair', 'itemScrapSell', 'itemBack', 'itemFence'],
    requires,
    available(passage, V, now) {
      const s = st();
      if (!s) return [];
      if (passage === PLACE.pawn) return pawnRows(passage, V, now);
      if (!LU.actions.decent(V)) return [];
      if (I.atHome(passage)) return homeRows(passage, V);
      if (SHOPS[passage]) return shopOpen(passage, V, now) ? shopRows(passage, V) : [];
      if (passage === PAWN.street) return [{ label: 'item.pawn.enter', to: PLACE.pawn, minutes: PAWN.walk }];
      return [];
    },
    run(id, arg, V, now) {
      const s = st();
      if (id === 'itemOpen') {
        browse.open = browse.open === arg ? null : arg;
        return null;
      }
      const p = LU.actions.passage();
      if (id === 'itemBuy') {
        const [k, q] = String(arg).split(':');
        if (p && SHOPS[p] && (!shopOpen(p, V, now) || !SHOPS[p].sells.some(([a, b]) => a === k && (b || '') === q))) return null;
        return buy(k, q || null, V);
      }
      if (id === 'itemEat') return eat(arg, V);
      if (id === 'itemAid') {
        const e = { kind: arg };
        if (!I.count(arg)) return null;
        LU.events.emit('body:aid', e);
        if (!e.done) return null;
        I.take(arg, 1);
        return { key: 'item.done.aid.' + arg };
      }
      if (id === 'itemMake') return make(arg, V);
      if (id === 'itemPatch') {
        const [xid, how] = String(arg).split(':');
        const x = I.patch(I.byId(Number(xid)), how, V);
        return x ? { key: 'item.done.patch.' + how, vars: { item: I.name(x), cap: Math.round(x.cap) } } : null;
      }
      if (id === 'itemScrap') {
        const x = I.byId(arg);
        const kg = x && I.scrap(x, V);
        return kg ? { key: 'item.done.scrap', vars: { item: I.name(x), kg } } : null;
      }
      if (id === 'itemMove') {
        const x = I.move(I.byId(arg), V);
        return x ? { key: x.at === 'home' ? 'item.done.toHome' : 'item.done.toBag', vars: { item: LU.t('item.' + x.k) } } : null;
      }
      // 여기부터 전당포
      if (id === 'itemUsed') {
        if (!pawnDay(now)) return null;
        const [k, q] = String(arg).split(':');
        const u = PAWN.used.find((y) => y.k === k && (y.q || '') === q);
        return u ? buy(k, u.q, V, { price: u.price, used: u.d != null ? u : null }) : null;
      }
      if (id === 'itemBack') {
        if (!pawnNight(now)) return null;
        const [k, q] = String(arg).split(':');
        const u = PAWN.back.find((y) => y.k === k && (y.q || '') === q);
        if (!u) return null;
        const r = buy(k, u.q, V, { price: u.price, used: u.d != null ? u : null });
        return r ? { key: 'item.done.back.' + k, vars: r.vars } : null;
      }
      if (id === 'itemSell') return pawnDay(now) ? sell(I.byId(arg), V) : null;
      if (id === 'itemPledge') return pawnDay(now) ? pledge(I.byId(arg), V) : null;
      if (id === 'itemRedeem') return pawnDay(now) ? redeem(I.byId(arg), V) : null;
      if (id === 'itemRepair') {
        if (!pawnDay(now)) return null;
        const x = I.byId(arg);
        const cost = I.repair(x, V);
        return cost ? { key: 'item.done.repair', vars: { item: I.name(x), price: money(cost) } } : null;
      }
      if (id === 'itemScrapSell') {
        if (!pawnDay(now)) return null;
        const kg = I.count('scrap', ['bag']);
        if (!kg) return null;
        I.take('scrap', kg, ['bag']);
        const price = LU.pay.price(kg * PAWN.scrapPerKg);
        LU.pay.income(price, V, 'scrap');
        I.sync(V);
        return { key: 'item.done.scrapSell', vars: { kg, price: money(price) } };
      }
      if (id === 'itemFence') {
        if (!pawnNight(now)) return null;
        fence(arg, V);
        return null;
      }
      return null;
    },
  });

  Object.assign(LU.items, { SHOPS, PAWN, PLACE, buy, eat, make, distill, fence, pledge, redeem, sell, canCook, recipeBlock, pawnDay, pawnNight });
})(globalThis.LU);
