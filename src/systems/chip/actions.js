/* 기술 칩 동작: 사무실 건물 로비(Office Lobby) "기술 칩 대여"(평일 9~18시), 부두 컨테이너 야시장(LU Night Market) 불법 복제 칩,
 * 집에서 꽂기·빼기. 생활 창 칸. */
(function (LU) {
  'use strict';
  const X = () => LU.chip;
  const st = () => LU.state.sys('chip');
  const money = (p) => LU.game.money(p);
  const PLACE = { lobby: 'Office Lobby', lobbyExit: 'High Street', market: 'LU Night Market' };
  const dept = (d) => LU.t('edu.dept.' + d);
  const DEPTS = () => Object.keys((LU.education && LU.education.DEPTS) || {});

  let open = null; // 펼친 곳: lobby | market | home

  function fold(where, label) {
    return { id: 'chipOpen', arg: where, minutes: 0, label, vars: { open: open === where ? '▾' : '▸' } };
  }

  function shopRows(where, kind, V, now) {
    const x = X();
    const out = [fold(where, kind === 'legal' ? 'chip.shop' : 'chip.market')];
    if (open !== where) return out;
    out.push({ label: kind === 'legal' ? 'chip.shopDesc' : 'chip.marketDesc', note: true, vars: { every: x.RULE.legal.every } });
    for (const d of DEPTS()) {
      if (st().owned[d]) continue;
      const a = { id: 'chipBuy', arg: d + ':' + kind, minutes: 15, label: kind === 'legal' ? 'chip.rent' : 'chip.buyBlack', vars: { dept: dept(d), price: money(x.priceOf(d, kind)), every: x.RULE.legal.every } };
      const why = x.buyBlocked(d, kind, V, now);
      if (why) a.disabled = why;
      out.push(a);
    }
    return out;
  }

  function homeRows() {
    const s = st();
    const owned = Object.keys(s.owned);
    if (!owned.length) return [];
    const out = [fold('home', 'chip.home')];
    if (open !== 'home') return out;
    if (!LU.conditions.has('cw_port')) out.push({ label: 'chip.noPort', note: true });
    for (const d of owned) {
      if (s.slot === d) out.push({ id: 'chipSlot', arg: '', minutes: X().RULE.swap, label: 'chip.unslot', vars: { dept: dept(d) } });
      else out.push({ id: 'chipSlot', arg: d, minutes: X().RULE.swap, label: 'chip.slot', vars: { dept: dept(d), kind: LU.t('chip.kind.' + s.owned[d].kind) } });
    }
    return out;
  }

  LU.actions.register({
    ids: ['chipOpen', 'chipBuy', 'chipSlot'],
    requires: { [PLACE.lobby]: PLACE.lobbyExit },
    available(passage, V, now) {
      if (!X() || !st() || LU.conditions.has('inLab')) return [];
      if (passage === PLACE.lobby && LU.actions.decent(V)) {
        if (now.weekDay === 1 || now.weekDay === 7 || !X().inHours(now.hour, X().RULE.legal.hours)) return [];
        return shopRows('lobby', 'legal', V, now);
      }
      if (passage === PLACE.market) {
        if (!X().inHours(now.hour, X().RULE.black.hours)) return [];
        return shopRows('market', 'black', V, now);
      }
      if (LU.actions.isHome(passage) && LU.actions.decent(V)) return homeRows();
      return [];
    },
    run(id, arg, V, now) {
      const x = X();
      if (id === 'chipOpen') {
        open = open === arg ? null : arg;
        return null;
      }
      if (id === 'chipBuy') {
        const [d, kind] = String(arg || '').split(':');
        const r = x.buy(d, kind, V, now);
        if (!r) return null;
        open = null;
        return { key: kind === 'legal' ? 'chip.done.rent' : 'chip.done.black', vars: { dept: dept(d), price: money(r.price), every: x.RULE.legal.every } };
      }
      if (id === 'chipSlot') {
        const d = arg ? String(arg) : null;
        if (!x.slot(d)) return null;
        return d ? { key: 'chip.done.slot', vars: { dept: dept(d) } } : { key: 'chip.done.unslot' };
      }
      return null;
    },
  });

  LU.panel.add({
    id: 'chip',
    icon: 'chip',
    order: 11.87, // 넷 침입 다음, 거리 약 앞
    html(V, esc) {
      const s = st();
      const x = X();
      if (!s || !x || (!Object.keys(s.owned).length && !LU.conditions.has('chipFog') && !LU.conditions.has('chipRecord'))) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const out = [];
      if (s.slot) out.push(li(x.active() ? 'green' : 'red', LU.t('chip.panel.slot', { dept: dept(s.slot) }), LU.t(x.active() ? 'chip.panel.on' : 'chip.panel.off')));
      for (const d of Object.keys(s.owned)) {
        const o = s.owned[d];
        if (o.kind === 'legal') out.push(li('', LU.t('chip.panel.rent', { dept: dept(d), days: Math.max(0, o.paid - LU.state.core().day) }), ''));
      }
      out.push(li(s.wear > x.RULE.wear.burn ? 'red' : '', LU.t('chip.panel.wear', { pct: Math.round(s.wear) }), LU.t('chip.panel.wearDesc', { fog: x.RULE.wear.fog })));
      if (s.reliant) out.push(li('', LU.t('chip.panel.reliant'), LU.t('chip.panel.reliantDesc', { days: x.RULE.lapse })));
      return '<h4>' + esc(LU.t('chip.title')) + '</h4><ul class="lu-conds">' + out.join('') + '</ul>';
    },
  });
})(globalThis.LU);
