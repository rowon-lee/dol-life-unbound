/* 기업 주식 동작: 사무실 건물 로비(평일 9~18시) "핼시온 증권 창구"(계좌 트기·사고팔기), 집에서 휴대폰 "주식 앱"(사고팔기). 생활 창 칸. */
(function (LU) {
  'use strict';
  const X = () => LU.stock;
  const st = () => LU.state.sys('stock');
  const money = (p) => LU.game.money(p);
  const LOBBY = 'Office Lobby';
  const corpName = (c) => LU.t('corp.' + c);

  let open = false;
  let pick = null;

  const deskOpen = (now) => now.weekDay >= 2 && now.weekDay <= 6 && now.hour >= 9 && now.hour < 18;

  function livesHere(passage) {
    if (passage !== 'LU Home') return true;
    const q = {};
    LU.events.emit('housing:where', q);
    return !!q.street;
  }

  function tradeRows(V, now) {
    const x = X();
    const s = st();
    const out = [];
    const why = x.tradeBlocked(now);
    if (why) {
      out.push({ label: 'stock.note.' + why.split('.').pop(), note: true, vars: { days: Math.max(0, (s.frozen || 0) - LU.state.core().day) } });
      if (why !== 'stock.why.closed') return out;
    }
    for (const c of x.CORPS) {
      const have = s.hold[c] > 0;
      out.push({ id: 'stkPick', arg: c, minutes: 0, label: have ? 'stock.act.pickHave' : 'stock.act.pick', vars: { corp: corpName(c), price: money(x.price(c)), value: money(Math.round(x.value(c))) } });
      if (pick !== c) continue;
      const t = x.tipOf(c);
      if (t) out.push({ label: t.dir > 0 ? 'stock.note.tipUp' : 'stock.note.tipDown', note: true, vars: { corp: corpName(c), days: t.at - LU.state.core().day } });
      for (const a of x.RULE.sizes) {
        const r = { id: 'stkBuy', arg: c + ':' + a, minutes: 5, label: 'stock.act.buy', vars: { amount: money(a), fee: money(x.fee(a)) } };
        if (why) r.disabled = why;
        else if (!LU.pay.canPay(a + x.fee(a), V)) r.disabled = 'econ.notEnough';
        out.push(r);
      }
      if (have) {
        for (const part of [0.5, 1]) {
          const r = { id: 'stkSell', arg: c + ':' + part, minutes: 5, label: part >= 1 ? 'stock.act.sellAll' : 'stock.act.sellHalf', vars: { value: money(Math.round(x.value(c) * part)) } };
          if (why) r.disabled = why;
          out.push(r);
        }
      }
    }
    return out;
  }

  LU.actions.register({
    ids: ['stkOpen', 'stkAccount', 'stkPick', 'stkBuy', 'stkSell'],
    requires: { [LOBBY]: 'High Street' },
    available(passage, V, now) {
      const x = X();
      const s = st();
      if (!x || !s || !LU.actions.decent(V) || LU.conditions.has('inLab')) return [];
      const lobby = passage === LOBBY && deskOpen(now);
      const home = s.open && LU.actions.isHome(passage) && livesHere(passage) && !LU.conditions.has('noPhone');
      if (!lobby && !home) return [];
      const out = [{ id: 'stkOpen', minutes: 0, label: open ? 'stock.close' : lobby ? 'stock.openDesk' : 'stock.openApp' }];
      if (!open) return out;
      if (!s.open) {
        out.push({ label: 'stock.desc', note: true });
        const a = { id: 'stkAccount', minutes: 20, label: 'stock.act.account' };
        const why = x.openBlocked();
        if (why) a.disabled = why;
        out.push(a);
        return out;
      }
      out.push({ label: 'stock.desc.total', note: true, vars: { value: money(Math.round(x.total())) } });
      return out.concat(tradeRows(V, now));
    },
    run(id, arg, V, now) {
      const x = X();
      if (id === 'stkOpen') {
        open = !open;
        if (!open) pick = null;
        return null;
      }
      if (id === 'stkAccount') return x.openAccount() ? { key: 'stock.done.account' } : null;
      if (id === 'stkPick') {
        pick = pick === arg ? null : arg;
        return null;
      }
      const [c, v] = String(arg).split(':');
      if (id === 'stkBuy') {
        const r = x.buy(c, Number(v), V, now);
        return r ? { key: 'stock.done.buy', vars: { corp: corpName(c), amount: money(r.cost), fee: money(r.fee), shares: r.shares.toFixed(2) } } : null;
      }
      if (id === 'stkSell') {
        const r = x.sell(c, Number(v), V, now);
        return r ? { key: 'stock.done.sell', vars: { corp: corpName(c), got: money(r.got), fee: money(r.fee + r.tax) } } : null;
      }
      return null;
    },
  });

  LU.panel.add({
    id: 'stock',
    icon: 'coin',
    order: 20.1, // 돈 다음, 도박 앞
    html(V, esc) {
      const s = st();
      const x = X();
      if (!s || !s.open) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const out = [];
      for (const c of x.CORPS) {
        if (!(s.hold[c] > 0)) continue;
        const v = Math.round(x.value(c));
        const cost = s.cost[c] || 0;
        out.push(li(v < cost ? 'red' : 'green', LU.t('stock.panel.hold', { corp: corpName(c), value: money(v) }), LU.t('stock.panel.cost', { cost: money(cost) })));
      }
      if (!out.length) out.push(li('', LU.t('stock.panel.empty')));
      if (s.frozen != null && LU.state.core().day < s.frozen) out.push(li('red', LU.t('stock.panel.frozen', { days: s.frozen - LU.state.core().day })));
      return '<h4>' + esc(LU.t('stock.title')) + '</h4><ul class="lu-conds">' + out.join('') + '</ul>';
    },
  });
})(globalThis.LU);
