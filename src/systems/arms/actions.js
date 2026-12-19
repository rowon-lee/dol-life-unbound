/* 야시장·무기 동작과 화면.
 *   메르 거리(평소 갈래 확인 'Docks') → 부두 컨테이너 야시장(LU Night Market, 21~4시).
 *   야시장: 오늘의 물건(무기·조끼, 등급), 탄, 고치기, 되팔기, 메르 거리로 나가기.
 *   경찰서(평소 갈래 확인 'Barb Street', 평일 9~18시): 총포 소지 허가 신청.
 *   생활 창 칸(무기·조끼·허가)과 사이드바 줄(무기를 지님). */
(function (LU) {
  'use strict';
  const X = () => LU.arms;
  const st = () => LU.state.sys('arms');
  const money = (p) => LU.game.money(p);
  const STATION = 'Police Station';

  function itemVars(x) {
    return { w: LU.t(x.id === 'vest' ? 'arms.vest' : 'arms.w.' + x.id), g: LU.t('arms.g.' + x.g), price: money(x.price) };
  }

  function marketRows(V) {
    const x = X();
    const s = st();
    const out = [{ label: 'arms.marketDesc', note: true }];
    const list = x.stock();
    list.forEach((it, i) => {
      const W = x.WEAPONS[it.id];
      const a = { id: 'armsBuy', arg: i, minutes: 10, label: it.id === 'vest' ? 'arms.buyVest' : 'arms.buy.' + (W.cls === 'gun' ? 'gun' : 'melee'), vars: Object.assign(itemVars(it), { power: W ? Math.round(W.power * x.GRADES[it.g].power) : 0 }) };
      const why = x.buyBlocked(i, V);
      if (why) a.disabled = why;
      out.push(a);
    });
    if (s.w && x.WEAPONS[s.w.id].ammo) {
      const a = { id: 'armsAmmo', minutes: 5, label: 'arms.ammo', vars: { n: x.WEAPONS[s.w.id].ammo.n, price: money(x.ammoPrice()), have: s.w.rounds } };
      const why = x.ammoBlocked(V);
      if (why) a.disabled = why;
      out.push(a);
    }
    for (const which of ['w', 'vest']) {
      const it = which === 'vest' ? s.vest : s.w;
      if (!it) continue;
      const name = LU.t(which === 'vest' ? 'arms.vest' : 'arms.w.' + it.id);
      const rp = x.repairPrice(which);
      if (rp) {
        const a = { id: 'armsRepair', arg: which, minutes: 30, label: 'arms.repair', vars: { w: name, d: Math.round(it.d), price: money(rp) } };
        if (LU.game.get('money', V) < rp) a.disabled = 'arms.why.cash';
        out.push(a);
      }
      out.push({ id: 'armsSell', arg: which, minutes: 10, label: 'arms.sell', vars: { w: name, price: money(x.sellPrice(which)) } });
    }
    out.push({ label: 'arms.exit', to: x.RULE.street, minutes: 3, last: true });
    return out;
  }

  LU.actions.register({
    ids: ['armsBuy', 'armsAmmo', 'armsRepair', 'armsSell', 'armsPermit'],
    requires: { 'Mer Street': 'Docks', [STATION]: 'Barb Street' },
    available(passage, V, now) {
      const x = X();
      if (!x || !st() || LU.conditions.has('inLab')) return [];
      if (passage === x.RULE.place) return marketRows(V);
      if (!LU.actions.decent(V)) return [];
      if (passage === x.RULE.street) {
        const a = { label: 'arms.market', to: x.RULE.place, minutes: 5 };
        if (!x.open(now.hour)) a.disabled = 'arms.why.closedMarket';
        return [a];
      }
      if (passage === STATION) {
        const s = st();
        const P = x.RULE.permit;
        if (x.permitted()) return [{ label: 'arms.permitHave', vars: { days: s.permit - LU.state.core().day }, note: true }];
        if (s.applied != null) return [{ label: 'arms.permitWait', vars: { days: s.applied - LU.state.core().day }, note: true }];
        const a = { id: 'armsPermit', minutes: 60, label: 'arms.permit', vars: { price: money(x.permitFee()) } };
        const open = now.weekDay >= 2 && now.weekDay <= 6 && now.hour >= P.hours[0] && now.hour < P.hours[1];
        const why = open ? x.permitBlocked() : 'arms.why.closedDesk';
        if (why) a.disabled = why;
        return [a];
      }
      return [];
    },
    run(id, arg, V) {
      const x = X();
      if (id === 'armsBuy') {
        const it = x.buy(arg, V);
        return it ? { key: it.id === 'vest' ? 'arms.done.vest' : 'arms.done.' + (x.WEAPONS[it.id].cls === 'gun' ? 'gun' : 'melee'), vars: itemVars(it) } : null;
      }
      if (id === 'armsAmmo') {
        const p = x.buyAmmo(V);
        return p ? { key: 'arms.done.ammo', vars: { price: money(p), have: st().w.rounds } } : null;
      }
      if (id === 'armsRepair') {
        const p = x.repair(arg, V);
        return p ? { key: 'arms.done.repair', vars: { price: money(p) } } : null;
      }
      if (id === 'armsSell') {
        const p = x.sell(arg, V);
        return { key: 'arms.done.sell', vars: { price: money(p) } };
      }
      if (id === 'armsPermit') {
        return x.applyPermit(V) ? { key: 'arms.done.permit', vars: { days: x.RULE.permit.days } } : null;
      }
      return null;
    },
  });

  LU.panel.row({
    id: 'arms',
    icon: 'knife',
    order: 42.6,
    get() {
      const s = st();
      if (!s || !s.w) return null;
      const W = X().WEAPONS[s.w.id];
      const desc = W.ammo ? LU.t('arms.rowGun', { w: LU.t('arms.w.' + s.w.id), n: s.w.rounds }) : LU.t('arms.w.' + s.w.id);
      return { label: LU.t('arms.label'), desc, level: W.cls === 'gun' && !X().permitted() ? 5 : 3, fill: s.w.d / 100 };
    },
  });

  LU.panel.add({
    id: 'arms',
    icon: 'knife',
    order: 11.95, // 거리 약 다음
    html(V, esc) {
      const s = st();
      const x = X();
      if (!s || LU.state.core().day == null) return '';
      if (!s.w && !s.vest && !s.permit && !s.fights) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const rows = [];
      if (s.w) {
        const W = x.WEAPONS[s.w.id];
        const legal = W.cls === 'legal' || (s.w.id === 'pistol' && x.permitted());
        rows.push(li(s.w.d < x.RULE.worn ? 'orange' : '', LU.t('arms.panel.weapon', { w: LU.t('arms.w.' + s.w.id), g: LU.t('arms.g.' + s.w.g), d: Math.round(s.w.d), power: Math.round(x.weaponPower()) }), LU.t(W.ammo ? 'arms.panel.ammo' : 'arms.panel.melee', { n: s.w.rounds })));
        rows.push(li(legal ? '' : 'red', LU.t(legal ? 'arms.panel.legal' : W.cls === 'gun' ? 'arms.panel.illegalGun' : 'arms.panel.illegalBlade')));
      }
      if (s.vest) rows.push(li(s.vest.d < x.RULE.worn ? 'orange' : 'green', LU.t('arms.panel.vest', { g: LU.t('arms.g.' + s.vest.g), d: Math.round(s.vest.d) }), LU.t('arms.panel.vestDesc')));
      if (x.permitted()) rows.push(li('green', LU.t('arms.panel.permit', { days: s.permit - LU.state.core().day })));
      if (s.fights) rows.push(li('', LU.t('arms.panel.stats', { fights: s.fights, shots: s.shots, jams: s.jams })));
      return '<h4>' + esc(LU.t('arms.title')) + '</h4><ul class="lu-conds">' + rows.join('') + '</ul>';
    },
  });
})(globalThis.LU);
