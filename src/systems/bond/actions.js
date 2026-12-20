/* 빚 노동 계약 동작: 사무실 건물 로비(평일 9~18시) "오르카 해운 채무 인수 상담"(계약·상태·한 번에 갚기),
 * 메르 거리(평소 갈래 확인 'Docks') 화물선에 오르기(배가 뜬 3일 안, 14일 <<pass>>). 생활 창 칸. */
(function (LU) {
  'use strict';
  const X = () => LU.bond;
  const st = () => LU.state.sys('bond');
  const money = (p) => LU.game.money(p);
  const LOBBY = 'Office Lobby';
  const STREET = 'Mer Street';
  const DAY = 1440;

  let open = false;
  const deskOpen = (now) => now.weekDay >= 2 && now.weekDay <= 6 && now.hour >= 9 && now.hour < 18;
  const today = () => LU.state.core().day;

  function deskRows(V) {
    const x = X();
    const s = st();
    const out = [];
    if (!s.on) {
      out.push({ label: 'bond.desc', note: true, vars: { markup: Math.round((x.RULE.markup - 1) * 100) } });
      const a = { id: 'bondSign', minutes: 40, label: 'bond.act.sign', vars: { advance: money(x.offer()), debt: money(Math.round(x.offer() * x.RULE.markup / 100) * 100) } };
      const why = x.signBlocked();
      if (why) a.disabled = why;
      if (why === 'bond.why.debt') a.disabledVars = { min: money(Math.round(x.RULE.minDebt * LU.pay.level() / 100) * 100) };
      out.push(a);
      return out;
    }
    out.push({ label: 'bond.desc.status', note: true, vars: { debt: money(s.debt), n: s.voyages, missed: s.missed } });
    const p = x.buyoutPrice();
    const b = { id: 'bondBuyout', minutes: 20, label: s.voyages < x.RULE.early.voyages ? 'bond.act.buyoutEarly' : 'bond.act.buyout', vars: { price: money(p) } };
    if (s.sea != null) b.disabled = 'bond.why.atSea';
    else if (!LU.pay.canPay(p, V)) b.disabled = 'econ.notEnough';
    out.push(b);
    return out;
  }

  function dockRows() {
    const x = X();
    const s = st();
    if (!s.on || s.call == null) return [];
    if (!x.boarding()) return [{ label: 'bond.note.next', note: true, vars: { days: Math.max(0, s.call - today()) } }];
    const r = { id: 'bondBoard', minutes: 0, label: 'bond.act.board', vars: { days: x.RULE.voyage.days, left: s.call + x.RULE.call.window - today() } };
    const why = x.boardBlocked();
    if (why) r.disabled = why;
    else r.wiki = '<<pass ' + x.RULE.voyage.days * DAY + '>><<run LU.bond.back()>>';
    return [r];
  }

  LU.actions.register({
    ids: ['bondOpen', 'bondSign', 'bondBuyout', 'bondBoard'],
    requires: { [LOBBY]: 'High Street', [STREET]: 'Docks' },
    available(passage, V, now) {
      const x = X();
      const s = st();
      if (!x || !s || !LU.actions.decent(V) || LU.conditions.has('inLab')) return [];
      if (passage === STREET) return dockRows();
      if (passage !== LOBBY || !deskOpen(now)) return [];
      const out = [{ id: 'bondOpen', minutes: 0, label: open ? 'bond.close' : 'bond.open' }];
      return open ? out.concat(deskRows(V)) : out;
    },
    run(id, arg, V) {
      const x = X();
      if (id === 'bondOpen') {
        open = !open;
        return null;
      }
      if (id === 'bondSign') {
        const r = x.sign(V);
        return r ? { key: 'bond.done.sign', vars: { advance: money(r.advance), debt: money(r.debt) } } : null;
      }
      if (id === 'bondBuyout') {
        const r = x.buyout(V);
        return r ? { key: 'bond.done.buyout', vars: { price: money(r.price) } } : null;
      }
      if (id === 'bondBoard') {
        const r = x.board(V);
        if (!r) return null;
        const lines = [LU.t('bond.sea.back', { days: x.RULE.voyage.days, pay: money(r.pay), minus: money(r.minus), interest: money(r.interest) })];
        if (r.cut) lines.push(LU.t('bond.sea.cut'));
        if (r.hurt) lines.push(LU.t('bond.sea.hurt'));
        if (r.lost) lines.push(LU.t('bond.sea.lost'));
        lines.push(LU.t(r.free ? 'bond.sea.free' : 'bond.sea.left', { debt: money(r.debt) }));
        return { key: 'bond.after', vars: { text: lines.join(' ') } };
      }
      return null;
    },
  });

  LU.panel.add({
    id: 'bond',
    icon: 'anchor',
    order: 20.6, // 빚 다음, 집 앞
    html(V, esc) {
      const s = st();
      const x = X();
      if (!s || !x || !s.on) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const out = [li('red', LU.t('bond.panel.debt', { debt: money(s.debt) }), LU.t('bond.panel.debtDesc'))];
      if (s.sea != null) out.push(li('', LU.t('bond.panel.sea'), ''));
      else if (x.boarding()) out.push(li('orange', LU.t('bond.panel.ship', { days: s.call + x.RULE.call.window - today() }), LU.t('bond.panel.shipDesc')));
      else if (s.call != null) out.push(li('', LU.t('bond.panel.next', { days: Math.max(0, s.call - today()) }), ''));
      out.push(li('', LU.t('bond.panel.voyages', { n: s.voyages, missed: s.missed }), ''));
      return '<h4>' + esc(LU.t('bond.title')) + '</h4><ul class="lu-conds">' + out.join('') + '</ul>';
    },
  });
})(globalThis.LU);
