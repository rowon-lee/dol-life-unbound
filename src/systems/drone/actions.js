/* 개인 경호 드론 동작과 화면.
 *   쇼핑센터(평소 갈래 확인 'High Street', 9~20시): "드론 매장" 펼침 → 감시·호위 드론, 합법 드론 고치기.
 *   부두 컨테이너 야시장(21~4시): 무장 드론, 무장 드론 고치기, 드론 넘기기.
 *   시청(평소 갈래 확인 'Cliff Street', 평일 9~17시): 드론 등록.
 *   집: 밖에 나갈 때 띄우기·안 띄우기.
 *   생활 창 칸(모델·배터리·닳음·등록). */
(function (LU) {
  'use strict';
  const X = () => LU.drone;
  const st = () => LU.state.sys('drone');
  const money = (p) => LU.game.money(p);
  const HALL = 'Town Hall';
  let shop = false;

  function buyRow(id, V) {
    const x = X();
    const a = { id: 'droneBuy', arg: id, minutes: 15, label: 'drone.buy.' + id, vars: { price: money(x.priceOf(id)) } };
    const why = x.buyBlocked(id, V);
    if (why) a.disabled = why;
    return a;
  }
  function fixRow(V) {
    const x = X();
    const s = st();
    if (!s.d) return null;
    const a = { id: 'droneFix', minutes: 30, label: s.d.broken ? 'drone.fixBroken' : 'drone.fix', vars: { price: money(x.fixPrice()), wear: Math.round(s.d.w) } };
    const why = x.fixBlocked(V);
    if (why === 'drone.why.fine') return null;
    if (why) a.disabled = why;
    return a;
  }

  function shopRows(V, now) {
    const x = X();
    const s = st();
    if (!x.inHours(now.hour, x.RULE.shop.hours)) return [];
    const out = [{ id: 'droneShop', minutes: 0, label: 'drone.shop', vars: { open: shop ? '▾' : '▸' } }];
    if (!shop) return out;
    out.push({ label: 'drone.shopDesc', note: true });
    for (const id of Object.keys(x.MODELS)) if (x.MODELS[id].legal) out.push(buyRow(id, V));
    if (s.d && x.MODELS[s.d.id].legal) {
      const f = fixRow(V);
      if (f) out.push(f);
    }
    return out;
  }

  function marketRows(V, now) {
    const x = X();
    const s = st();
    if (!x.inHours(now.hour, x.RULE.market.hours)) return [];
    const out = [buyRow('armed', V)];
    if (s.d && !x.MODELS[s.d.id].legal) {
      const f = fixRow(V);
      if (f) out.push(f);
    }
    if (s.d) out.push({ id: 'droneSell', minutes: 10, label: 'drone.sell', vars: { model: LU.t('drone.model.' + s.d.id), price: money(x.sellPrice()) } });
    return out;
  }

  function hallRows(V, now) {
    const x = X();
    const s = st();
    if (!s.d || !x.MODELS[s.d.id].legal || s.d.reg) return [];
    const a = { id: 'droneReg', minutes: 20, label: 'drone.reg', vars: { price: money(x.regPrice()) } };
    if (now.weekDay === 1 || now.weekDay === 7 || !x.inHours(now.hour, x.RULE.hall.hours)) a.disabled = 'drone.why.hall';
    else {
      const why = x.regBlocked(V);
      if (why) a.disabled = why;
    }
    return [a];
  }

  LU.actions.register({
    ids: ['droneShop', 'droneBuy', 'droneFix', 'droneSell', 'droneReg', 'droneToggle'],
    requires: { 'Shopping Centre': 'High Street', [HALL]: 'Cliff Street' },
    available(passage, V, now) {
      const x = X();
      const s = st();
      if (!x || !s || LU.conditions.has('inLab') || !LU.actions.decent(V)) return [];
      if (passage === x.RULE.shop.place) return shopRows(V, now);
      if (passage === x.RULE.market.place) return marketRows(V, now);
      if (passage === HALL) return hallRows(V, now);
      if (s.d && LU.actions.isHome(passage)) {
        return [{ id: 'droneToggle', minutes: 0, label: s.d.off ? 'drone.on' : 'drone.off', vars: { model: LU.t('drone.model.' + s.d.id) } }];
      }
      return [];
    },
    run(id, arg, V) {
      const x = X();
      if (id === 'droneShop') {
        shop = !shop;
        return null;
      }
      if (id === 'droneBuy') {
        const r = x.buy(arg, V);
        return r ? { key: 'drone.done.buy.' + arg, vars: { price: money(r.price) } } : null;
      }
      if (id === 'droneFix') {
        const r = x.fix(V);
        return r ? { key: 'drone.done.fix', vars: { price: money(r.price) } } : null;
      }
      if (id === 'droneSell') {
        const r = x.sell(V);
        return r ? { key: 'drone.done.sell', vars: { price: money(r.price) } } : null;
      }
      if (id === 'droneReg') {
        const r = x.register(V);
        return r ? { key: 'drone.done.reg', vars: { price: money(r.price) } } : null;
      }
      if (id === 'droneToggle') {
        const off = x.toggle(V);
        return off == null ? null : { key: off ? 'drone.done.off' : 'drone.done.on' };
      }
      return null;
    },
  });

  LU.panel.add({
    id: 'drone',
    icon: 'camera',
    order: 11.98, // 체험 칩 다음
    html(V, esc) {
      const s = st();
      if (!s || !s.d) return '';
      const d = s.d;
      const legal = X().MODELS[d.id].legal;
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const out = [li('', LU.t('drone.model.' + d.id), LU.t('drone.panel.desc.' + d.id))];
      const state = d.broken ? 'broken' : d.off ? 'off' : d.bat <= 0 ? 'empty' : 'ready';
      out.push(li(d.broken || d.bat <= 0 ? 'orange' : '', LU.t('drone.panel.state.' + state), LU.t('drone.panel.bat', { bat: Math.round(d.bat), wear: Math.round(d.w) })));
      if (legal) out.push(li(d.reg ? 'lu-muted' : 'orange', LU.t(d.reg ? 'drone.panel.reg' : 'drone.panel.unreg')));
      else out.push(li('red', LU.t('drone.panel.illegal')));
      return '<h4>' + esc(LU.t('drone.title')) + '</h4><ul class="lu-conds">' + out.join('') + '</ul>';
    },
  });
})(globalThis.LU);
