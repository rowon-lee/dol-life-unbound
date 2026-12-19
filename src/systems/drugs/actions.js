/* 거리·전투 약물 동작과 화면.
 *   LU Den(18~6시, 쫓겨난 식구는 못 들어감)·LU Backroom(21~4시): "약 사기" 펼침 → 넷.
 *   가방에 약이 있으면 집·모드 장소·평범한 거리·공장 골목에서 "약 쓰기" 펼침.
 *   생활 창 칸(가방·의존·돌고 있는 약)과 금단·과다 복용 사이드바 줄. */
(function (LU) {
  'use strict';
  const D = () => LU.drugs;
  const st = () => LU.state.sys('drugs');
  const money = (p) => LU.game.money(p);
  const ALLEY = 'Industrial Alleyways';
  const NO_USE = ['LU Scene', 'LU Lab', 'LU Lab Bed', 'LU Lab Sleep', 'LU Lab Scene', 'LU Mask Scene', 'LU Drive'];

  function requires(passage, content) {
    const MAP = LU.vehicleData && LU.vehicleData.MAP;
    if (MAP && MAP[passage]) {
      let n = 0;
      for (const a of content.querySelectorAll('[data-passage]')) {
        const to = a.getAttribute('data-passage');
        if (to !== passage && MAP[to]) n++;
        if (n >= 2) return true;
      }
      return false;
    }
    if (passage === ALLEY) return !!content.querySelector('[data-passage="Bus Station Back Entrance"]');
    return true;
  }

  function usePlace(passage) {
    if (LU.actions.isHome(passage)) return true;
    if (NO_USE.indexOf(passage) >= 0) return false;
    if (passage.indexOf('LU ') === 0) return true;
    if (passage === ALLEY) return true;
    const MAP = LU.vehicleData && LU.vehicleData.MAP;
    return !!(MAP && MAP[passage]);
  }

  function shopRows(passage, V, now) {
    const x = D();
    const s = st();
    if (!x.shopOpen(passage, now.hour)) return [];
    if (passage === 'LU Den' && LU.conditions.has('crewMarked')) return [];
    const out = [{ id: 'drugShop', minutes: 0, label: 'drugs.shop', vars: { open: s.shop ? '▾' : '▸' } }];
    if (!s.shop) return out;
    for (const k of Object.keys(x.DRUGS)) {
      const a = { id: 'drugBuy', arg: k, minutes: 5, label: 'drugs.buy.' + k, vars: { price: money(x.priceOf(k, passage)), n: s.stash[k] } };
      const why = x.buyBlocked(k, passage, V);
      if (why) a.disabled = why;
      out.push(a);
    }
    return out;
  }

  function useRows() {
    const x = D();
    const s = st();
    const n = x.stashTotal();
    if (!n) return [];
    const out = [{ id: 'drugMenu', minutes: 0, label: 'drugs.menu', vars: { open: s.menu ? '▾' : '▸', n } }];
    if (!s.menu) return out;
    for (const k of Object.keys(x.DRUGS)) {
      if (!(s.stash[k] > 0)) continue;
      const od = x.odOdds(k, false);
      out.push({ id: 'drugUse', arg: k, minutes: x.RULE.useMinutes, label: od > 0 ? 'drugs.useRisk.' + k : 'drugs.use.' + k, vars: { n: s.stash[k], odds: Math.round(od * 100) } });
    }
    return out;
  }

  LU.actions.register({
    ids: ['drugShop', 'drugBuy', 'drugMenu', 'drugUse'],
    requires,
    available(passage, V, now) {
      if (!D() || !st() || !LU.actions.decent(V) || LU.conditions.has('inLab')) return [];
      const out = shopRows(passage, V, now);
      if (usePlace(passage)) out.push(...useRows());
      return out;
    },
    run(id, arg, V) {
      const s = st();
      if (id === 'drugShop') {
        s.shop = !s.shop;
        return null;
      }
      if (id === 'drugMenu') {
        s.menu = !s.menu;
        return null;
      }
      if (id === 'drugBuy') {
        const p = D().buy(arg, LU.actions.passage(), V);
        return p ? { key: 'drugs.done.bought', vars: { drug: LU.t('drugs.name.' + arg), price: money(p) } } : null;
      }
      if (id === 'drugUse') {
        const r = D().use(arg, V);
        if (!r) return null;
        if (!D().stashTotal()) s.menu = false;
        return { key: r.od ? 'drugs.done.od.' + arg : 'drugs.done.' + arg };
      }
      return null;
    },
  });

  LU.panel.row({
    id: 'drugs',
    icon: 'pulse',
    order: 42.5,
    get() {
      if (!st()) return null;
      if (LU.conditions.has('overdosed')) return { label: LU.t('drugs.label'), desc: LU.t('drugs.rowOd'), level: 6, fill: 1 };
      if (!LU.conditions.has('drugWithdrawal')) return null;
      const d = D().maxDep();
      return { label: LU.t('drugs.label'), desc: LU.t('drugs.rowWithdrawal', { dep: Math.round(d) }), level: d >= 60 ? 6 : 4, fill: d / 100 };
    },
  });

  LU.panel.add({
    id: 'drugs',
    icon: 'pulse',
    order: 11.9, // 넷 다음
    html(V, esc) {
      const s = st();
      const x = D();
      if (!s || LU.state.core().day == null) return '';
      if (!s.used && !x.stashTotal()) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const rows = [];
      for (const k of Object.keys(x.DRUGS)) {
        const name = LU.t('drugs.name.' + k);
        if (x.active(k)) rows.push(li('green', LU.t('drugs.panel.on', { drug: name }), LU.t('drugs.panel.onDesc.' + k)));
        else if (LU.conditions.has('drugCrash_' + k)) rows.push(li('orange', LU.t('drugs.panel.crash', { drug: name }), LU.t('drugs.panel.crashDesc.' + k)));
        const dep = s.dep[k] || 0;
        if (s.stash[k] > 0 || dep >= 1) rows.push(li(dep >= 60 ? 'red' : dep >= 30 ? 'orange' : '', LU.t('drugs.panel.item', { drug: name, n: s.stash[k] || 0, dep: Math.round(dep) })));
      }
      if (LU.conditions.has('drugWithdrawal')) rows.push(li('red', LU.t('cond.drugWithdrawal'), LU.t('drugs.panel.withdrawalDesc')));
      if (s.ods) rows.push(li('', LU.t('drugs.panel.ods', { n: s.ods })));
      return '<h4>' + esc(LU.t('drugs.title')) + '</h4><ul class="lu-conds">' + rows.join('') + '</ul>';
    },
  });
})(globalThis.LU);
