/* 내 시술소 동작과 화면: 메르 거리(평소 갈래 확인 Docks)에서 빈 방을 꾸리거나 시술소로 들어가기,
 * 시술소(LU Ripper)에서 환자 수술·문 닫기, 야시장(LU Night Market)에서 부품·새 장비 사기. 생활 창 칸. */
(function (LU) {
  'use strict';
  const X = () => LU.ripper;
  const st = () => LU.state.sys('ripper');
  const money = (p) => LU.game.money(p);
  const pct = (x) => Math.round(x * 100);
  let marketOpen = false;

  function streetRows(V, now) {
    const x = X();
    const s = st();
    if (s.open) {
      const a = { label: 'ripper.go', to: x.RULE.place, minutes: 5 };
      if (!x.inHours(now.hour, x.RULE.hours)) a.disabled = 'ripper.why.closed';
      return [a];
    }
    if (!LU.conditions.has('graduate') && !LU.conditions.has('dropout')) return [];
    const a = { id: 'ripperSetup', minutes: 240, label: 'ripper.setup', vars: { price: money(x.RULE.setup) } };
    const why = x.blocked('setup', V);
    if (why === 'ripper.why.skill') return [];
    if (why) a.disabled = why;
    return [{ label: 'ripper.setupDesc', note: true, vars: { rent: money(LU.pay.price(x.RULE.rent.price)) } }, a];
  }

  function clinicRows(V, now) {
    const x = X();
    const s = st();
    const exit = { label: 'ripper.exit', to: x.RULE.street, minutes: 3, last: true };
    if (!s.open) return [{ label: 'ripper.gone', note: true }, exit];
    const O = s.open;
    const out = [{ label: 'ripper.status', note: true, vars: { rep: Math.round(O.rep), tools: Math.round(O.tools), parts: O.parts } }];
    if (!s.queue.length) out.push({ label: 'ripper.empty', note: true });
    for (const p of s.queue) {
      const k = x.KINDS[p.k];
      const a = { id: 'ripperOp', arg: String(p.id), minutes: k.minutes, label: 'ripper.op.' + p.k, vars: { pay: money(p.pay), odds: pct(x.odds(p.k, V)) } };
      const why = x.opBlocked(p, V, now.hour);
      if (why) a.disabled = why;
      out.push(a);
    }
    out.push({ id: 'ripperShut', minutes: 60, label: 'ripper.shut', vars: { amount: money(Math.round((x.RULE.setup * x.RULE.sell * O.tools) / 100 / 100) * 100) } });
    out.push(exit);
    return out;
  }

  function marketRows(V) {
    const x = X();
    const s = st();
    if (!s.open) return [];
    const out = [{ id: 'ripperMarket', minutes: 0, label: 'ripper.market', vars: { open: marketOpen ? '▾' : '▸' } }];
    if (!marketOpen) return out;
    out.push({ label: 'ripper.marketDesc', note: true, vars: { bad: pct(x.RULE.part.bad) } });
    for (const item of ['part', 'tools']) {
      const price = item === 'part' ? x.RULE.part.price : x.RULE.tools.price;
      const a = { id: 'ripperBuy', arg: item, minutes: 10, label: 'ripper.buy.' + item, vars: { price: money(price) } };
      const why = x.buyBlocked(item, V);
      if (why) a.disabled = why;
      out.push(a);
    }
    return out;
  }

  LU.actions.register({
    ids: ['ripperSetup', 'ripperOp', 'ripperShut', 'ripperMarket', 'ripperBuy'],
    requires: { 'Mer Street': 'Docks' },
    available(passage, V, now) {
      const x = X();
      if (!x || !st() || LU.conditions.has('inLab') || !LU.actions.decent(V)) return [];
      if (passage === x.RULE.street) return streetRows(V, now);
      if (passage === x.RULE.place) return clinicRows(V, now);
      if (passage === 'LU Night Market') return marketRows(V);
      return [];
    },
    run(id, arg, V, now) {
      const x = X();
      if (id === 'ripperSetup') {
        const p = x.setup(V);
        return p ? { key: 'ripper.done.setup', vars: { price: money(p) } } : null;
      }
      if (id === 'ripperMarket') {
        marketOpen = !marketOpen;
        return null;
      }
      if (id === 'ripperBuy') {
        const p = x.buy(arg, V);
        return p ? { key: 'ripper.done.buy.' + arg, vars: { price: money(p) } } : null;
      }
      if (id === 'ripperShut') {
        const got = x.shut('sell', V);
        return { key: 'ripper.done.shut', vars: { amount: money(got) } };
      }
      if (id === 'ripperOp') {
        const r = x.operate(Number(arg), V, now ? now.hour : null);
        if (!r) return null;
        const lines = [LU.t(r.ok ? 'ripper.result.ok.' + r.kind : 'ripper.result.fail', { pay: money(r.pay) })];
        if (r.badPart) lines.push(LU.t('ripper.result.badPart'));
        if (r.tip) lines.push(LU.t('ripper.result.tip'));
        if (r.died) lines.push(LU.t(r.gang ? 'ripper.result.diedGang' : 'ripper.result.died'));
        if (r.charged) lines.push(LU.t('ripper.result.charged'));
        return { key: 'ripper.after', vars: { text: lines.join(' ') } };
      }
      return null;
    },
  });

  LU.panel.add({
    id: 'ripper',
    icon: 'pulse',
    order: 17.92, // 가게 다음
    html(V, esc) {
      const s = st();
      if (!s || !s.open) return '';
      const O = s.open;
      const d = LU.state.core().day;
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const out = [
        li('', LU.t('ripper.panel.rep', { rep: Math.round(O.rep) }), LU.t('ripper.panel.repDesc')),
        li(O.tools < 30 ? 'red' : '', LU.t('ripper.panel.tools', { tools: Math.round(O.tools), parts: O.parts }), LU.t('ripper.panel.toolsDesc')),
        li(O.missed ? 'red' : '', LU.t('ripper.panel.rent', { days: Math.max(0, O.rentAt - d), amount: money(LU.pay.price(X().RULE.rent.price)) }), O.missed ? LU.t('ripper.panel.rentLate') : ''),
        li('', LU.t('ripper.panel.queue', { n: s.queue.length }), LU.t('ripper.panel.ops', { ops: s.ops, deaths: s.deaths })),
      ];
      return '<h4>' + esc(LU.t('ripper.title')) + '</h4><ul class="lu-conds">' + out.join('') + '</ul>';
    },
  });
})(globalThis.LU);
