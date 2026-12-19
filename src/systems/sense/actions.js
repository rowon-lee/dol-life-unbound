/* 감각 녹화 체험물 동작과 화면.
 *   쇼핑센터(평소 갈래 확인 'High Street', 9~20시): "체험 칩 매장" 펼침 → 헤드셋·합법 칩 넷.
 *   부두 컨테이너 야시장(21~4시): 검은 칩 둘, 녹화 팔기.
 *   집: "체험 칩 틀기" 펼침(가진 칩), 신경 포트가 있으면 녹화 켜기·끄기.
 *   생활 창 칸(칩·의존·녹화)과 금단 사이드바 줄. */
(function (LU) {
  'use strict';
  const X = () => LU.sense;
  const st = () => LU.state.sys('sense');
  const money = (p) => LU.game.money(p);

  function buyRow(k, V) {
    const x = X();
    const a = { id: 'senseBuy', arg: k, minutes: 10, label: 'sense.buy.' + k, vars: { price: money(x.priceOf(k)) } };
    const why = x.buyBlocked(k, V);
    if (why) a.disabled = why;
    return a;
  }

  function shopRows(V, now) {
    const x = X();
    const s = st();
    if (!x.inHours(now.hour, x.RULE.shop.hours)) return [];
    const out = [{ id: 'senseShop', minutes: 0, label: 'sense.shop', vars: { open: s.shop ? '▾' : '▸' } }];
    if (!s.shop) return out;
    if (!s.headset) {
      const a = { id: 'senseHeadset', minutes: 10, label: 'sense.headset', vars: { price: money(x.headsetPrice()) } };
      if (!LU.pay.canPay(x.headsetPrice(), V)) a.disabled = 'sense.why.cash';
      out.push(a);
    }
    for (const k of Object.keys(x.CHIPS)) if (!x.CHIPS[k].black) out.push(buyRow(k, V));
    return out;
  }

  function marketRows(V, now) {
    const x = X();
    const s = st();
    if (!x.inHours(now.hour, x.RULE.market.hours)) return [];
    const out = [];
    for (const k of Object.keys(x.CHIPS)) if (x.CHIPS[k].black) out.push(buyRow(k, V));
    if (s.recs.length) out.push({ id: 'senseSell', minutes: 15, label: s.recs.some((r) => r.hot) ? 'sense.sellRecsHot' : 'sense.sellRecs', vars: { amount: money(x.recTotal()) } });
    return out;
  }

  function homeRows() {
    const x = X();
    const s = st();
    const out = [];
    if (LU.conditions.has('cw_port')) out.push({ id: 'senseRec', minutes: 0, label: s.rec ? 'sense.recOff' : 'sense.recOn' });
    const n = x.chipCount();
    if (!n) return out;
    out.push({ id: 'senseMenu', minutes: 0, label: 'sense.menu', vars: { open: s.menu ? '▾' : '▸' } });
    if (!s.menu) return out;
    for (const k of Object.keys(x.CHIPS)) {
      if (!(s.chips[k] > 0)) continue;
      const a = { id: 'sensePlay', arg: k, minutes: x.CHIPS[k].minutes, label: 'sense.play', vars: { chip: LU.t('sense.chip.' + k), fresh: Math.round(x.freshness(k) * 100) } };
      if (!x.canPlay()) a.disabled = 'sense.why.noGear';
      out.push(a);
    }
    return out;
  }

  LU.actions.register({
    ids: ['senseShop', 'senseHeadset', 'senseBuy', 'senseSell', 'senseRec', 'senseMenu', 'sensePlay'],
    requires: { 'Shopping Centre': 'High Street' },
    available(passage, V, now) {
      const x = X();
      if (!x || !st() || LU.conditions.has('inLab') || !LU.actions.decent(V)) return [];
      if (passage === x.RULE.shop.place) return shopRows(V, now);
      if (passage === x.RULE.market.place) return marketRows(V, now);
      if (LU.actions.isHome(passage)) return homeRows();
      return [];
    },
    run(id, arg, V) {
      const x = X();
      const s = st();
      if (id === 'senseShop') {
        s.shop = !s.shop;
        return null;
      }
      if (id === 'senseMenu') {
        s.menu = !s.menu;
        return null;
      }
      if (id === 'senseRec') {
        s.rec = !s.rec;
        return { key: s.rec ? 'sense.done.recOn' : 'sense.done.recOff' };
      }
      if (id === 'senseHeadset') {
        const p = x.buyHeadset(V);
        return p ? { key: 'sense.done.headset', vars: { price: money(p) } } : null;
      }
      if (id === 'senseBuy') {
        const p = x.buy(arg, V);
        return p ? { key: x.CHIPS[arg].black ? 'sense.done.boughtBlack' : 'sense.done.bought', vars: { chip: LU.t('sense.chip.' + arg), price: money(p) } } : null;
      }
      if (id === 'senseSell') {
        const r = x.sellRecs(V);
        return r ? { key: 'sense.done.sold', vars: { amount: money(r.amount) } } : null;
      }
      if (id === 'sensePlay') {
        const r = x.play(arg, V);
        if (!r) return null;
        return { key: r.burned ? 'sense.done.burned' : 'sense.done.played.' + arg };
      }
      return null;
    },
  });

  LU.panel.row({
    id: 'sense',
    icon: 'chip',
    order: 42.7,
    get() {
      const s = st();
      if (!s || !LU.conditions.has('senseWithdrawal')) return null;
      return { label: LU.t('sense.label'), desc: LU.t('sense.row', { dep: Math.round(s.dep) }), level: s.dep >= 60 ? 6 : 4, fill: s.dep / 100 };
    },
  });

  LU.panel.add({
    id: 'sense',
    icon: 'chip',
    order: 11.97, // 무기 다음
    html(V, esc) {
      const s = st();
      const x = X();
      if (!s || LU.state.core().day == null) return '';
      if (!s.plays && !x.chipCount() && !s.headset && !s.recs.length) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const rows = [];
      const own = Object.keys(x.CHIPS).filter((k) => s.chips[k] > 0).map((k) => LU.t('sense.chip.' + k));
      rows.push(li('', LU.t(s.headset ? 'sense.panel.headset' : LU.conditions.has('cw_port') ? 'sense.panel.port' : 'sense.panel.noGear'), own.length ? own.join(', ') : LU.t('sense.panel.noChips')));
      if (s.dep >= 1) rows.push(li(s.dep >= 60 ? 'red' : s.dep >= 30 ? 'orange' : '', LU.t('sense.panel.dep', { dep: Math.round(s.dep) }), LU.t('sense.panel.depDesc')));
      if (s.rec && LU.conditions.has('cw_port')) rows.push(li('orange', LU.t('sense.panel.rec'), LU.t('sense.panel.recDesc')));
      if (s.recs.length) rows.push(li('', LU.t('sense.panel.recs', { amount: money(x.recTotal()) }), LU.t('sense.panel.recsDesc')));
      if (LU.conditions.has('feedbackBurn')) rows.push(li('red', LU.t('cond.feedbackBurn'), LU.t('sense.panel.burnDesc')));
      if (s.plays) rows.push(li('', LU.t('sense.panel.stats', { plays: s.plays, burns: s.burns, leaks: s.leaks })));
      return '<h4>' + esc(LU.t('sense.title')) + '</h4><ul class="lu-conds">' + rows.join('') + '</ul>';
    },
  });
})(globalThis.LU);
