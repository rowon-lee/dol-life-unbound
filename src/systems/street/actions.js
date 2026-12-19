/* 거리 평판·해결사 동작.
 *   엘크 거리(Elk Street, 평소 갈래: 다른 거리 링크 둘 이상) → "닫힌 오락실 2층"(LU Fixer), 19~5시.
 *   LU Fixer: 해결사 소개 줄, 일감 게시판(셋), 엘크 거리로 나가기. */
(function (LU) {
  'use strict';
  const S = () => LU.street;
  const st = () => LU.state.sys('street');
  const money = (p) => LU.game.money(p);
  const FIXER = 'LU Fixer';
  const STREET = 'Elk Street';

  function requires(passage, content) {
    if (passage !== STREET) return true;
    const MAP = LU.vehicleData && LU.vehicleData.MAP;
    if (!MAP) return true;
    let n = 0;
    for (const a of content.querySelectorAll('[data-passage]')) {
      const to = a.getAttribute('data-passage');
      if (to !== passage && MAP[to]) n++;
      if (n >= 2) return true;
    }
    return false;
  }

  function tierName() {
    return LU.t('street.tier.' + S().TIERS[S().tier()]);
  }

  function fixerRows(V, now) {
    const x = S();
    const s = st();
    const out = [];
    const exit = { label: 'street.exit.street', to: STREET, minutes: 3, last: true };
    if (x.rat()) return [{ label: 'street.ratDoor', note: true }, exit];
    if (!x.open(now)) return [{ label: 'street.closed', note: true }, exit];
    const fx = x.fixer();
    out.push({ label: 'street.fixerDesc', note: true, vars: { nick: LU.t('street.nick.' + fx.nick), tier: tierName(), rep: Math.round(s.rep), cut: Math.round(x.cutOf() * 100) } });
    const list = x.board();
    if (!list.length) out.push({ label: 'street.boardEmpty', note: true });
    for (const g of list) {
      const G = x.GIGS[g.k];
      const a = {
        id: 'streetGig', arg: g.n, minutes: G.minutes, label: 'street.gig.' + g.k, to: 'LU Scene',
        vars: { pay: money(x.payOf(g)), corp: g.corp ? LU.t('corp.' + g.corp) : '', odds: Math.round(x.odds(g, V) * 100) },
      };
      const why = x.blocked(g, now);
      if (why) a.disabled = why;
      out.push(a);
    }
    out.push(exit);
    return out;
  }

  LU.actions.register({
    ids: ['streetGig'],
    requires,
    available(passage, V, now) {
      if (!S() || !st()) return [];
      if (passage === FIXER) return fixerRows(V, now);
      if (passage === STREET && LU.actions.decent(V)) {
        const a = { label: 'street.fixer', to: FIXER, minutes: 5 };
        if (S().rat()) a.disabled = 'street.why.rat';
        else if (!S().open(now)) a.disabled = 'street.why.closed';
        return [a];
      }
      return [];
    },
    run(id, arg, V, now) {
      if (id !== 'streetGig') return null;
      const r = S().work(arg, V, now);
      if (!r) return null;
      if (!r.lines.length) return null;
      return { key: 'street.after', vars: { text: r.lines.map((l) => LU.t(l.key, l.vars)).join(' ') } };
    },
  });

  /* ---------- 화면 ---------- */
  LU.panel.row({
    id: 'street',
    icon: 'star',
    order: 42.2,
    get() {
      const s = st();
      if (!s || LU.state.core().day == null) return null;
      if (S().rat()) return { label: LU.t('street.label'), desc: LU.t('street.row.rat'), level: 6, fill: 1 };
      if (s.rep < S().RULE.repAt) return null;
      return { label: LU.t('street.label'), desc: tierName(), level: Math.min(6, 1 + S().tier()), fill: s.rep / 100 };
    },
  });

  LU.panel.add({
    id: 'street',
    icon: 'star',
    order: 17.2, // 뒷골목 다음
    html(V, esc) {
      const s = st();
      if (!s || LU.state.core().day == null) return '';
      if (!s.rep && !s.gigs && !S().rat()) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const rows = [];
      rows.push(li(s.rep >= S().RULE.repAt ? 'orange' : '', LU.t('street.panel.rep', { tier: tierName(), rep: Math.round(s.rep) }), LU.t('street.panel.repDesc.' + S().TIERS[S().tier()])));
      if (s.gigs) rows.push(li('', LU.t('street.panel.gigs', { n: s.gigs, failed: s.failed }), LU.t('street.panel.earned', { amount: money(s.earned) })));
      if (s.fx) rows.push(li('', LU.t('street.panel.fixer', { nick: LU.t('street.nick.' + s.fx.nick) }), LU.t('street.panel.trust', { trust: Math.round(s.fx.trust), cut: Math.round(S().cutOf() * 100) })));
      if (S().rat()) rows.push(li('red', LU.t('cond.streetRat'), LU.t('street.panel.ratDesc', { days: s.rat - LU.state.core().day })));
      return '<h4>' + esc(LU.t('street.title')) + '</h4><ul class="lu-conds">' + rows.join('') + '</ul>';
    },
  });
})(globalThis.LU);
