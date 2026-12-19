/* 공기와 물 동작과 화면.
 *   약국(Pharmacy, 의료와 같은 평소 갈래) "호흡기·정수 용품" 펼침: 천 마스크·방독면·필터·기관지 흡입기·정수 필터.
 *   부두 컨테이너 야시장(LU Night Market, 21~4시) "중고 방독면" 펼침: 중고 방독면·싸구려 필터(현금).
 *   생활 창 칸(지수·마스크·폐·물)과 지수가 높거나 폐가 상했을 때 사이드바 줄. */
(function (LU) {
  'use strict';
  const X = () => LU.air;
  const st = () => LU.state.sys('air');
  const money = (p) => LU.game.money(p);
  const DAY = 1440;
  const MARKET = 'LU Night Market';
  const inH = (h, w) => (w[0] < w[1] ? h >= w[0] && h < w[1] : h >= w[0] || h < w[1]);
  let open = null; // 펼친 곳

  function row(kind, V) {
    const a = { id: 'airBuy', arg: kind, minutes: kind === 'inhaler' ? 10 : 5, label: 'air.buy.' + kind, vars: { price: money(X().priceOf(kind)) } };
    const why = X().blocked(kind, V);
    if (why) a.disabled = why;
    return a;
  }

  LU.actions.register({
    ids: ['airOpen', 'airBuy'],
    requires: { Pharmacy: 'Hospital Foyer' },
    available(passage, V, now) {
      const s = st();
      if (!X() || !s || !LU.actions.decent(V) || LU.conditions.has('inLab')) return [];
      if (passage === 'Pharmacy') {
        if (V.daily && V.daily.pharm && V.daily.pharm.closed) return [];
        const out = [{ id: 'airOpen', arg: 'pharm', minutes: 0, label: 'air.open.pharm', vars: { open: open === 'pharm' ? '▾' : '▸' } }];
        if (open !== 'pharm') return out;
        out.push({ label: 'air.desc.pharm', note: true, vars: { aqi: Math.round(s.aqi) } });
        for (const k of ['cloth', 'gas', 'filter', 'inhaler', 'water']) out.push(row(k, V));
        return out;
      }
      if (passage === MARKET && inH(now.hour, [21, 4])) {
        const out = [{ id: 'airOpen', arg: 'market', minutes: 0, label: 'air.open.market', vars: { open: open === 'market' ? '▾' : '▸' } }];
        if (open !== 'market') return out;
        out.push({ label: 'air.desc.market', note: true });
        for (const k of ['used', 'usedFilter']) out.push(row(k, V));
        return out;
      }
      return [];
    },
    run(id, arg, V) {
      if (id === 'airOpen') {
        open = open === arg ? null : arg;
        return null;
      }
      if (id === 'airBuy') {
        const p = X().buy(arg, V);
        return p ? { key: 'air.done.' + arg, vars: { price: money(p) } } : null;
      }
      return null;
    },
  });

  function lungWord(s) {
    const R = X().RULE;
    if (s.lung >= R.copd) return 'cond.copd';
    if (s.lung >= R.damaged) return 'cond.lungDamaged';
    if (s.lung >= R.irritated) return 'cond.lungIrritated';
    return null;
  }

  LU.panel.add({
    id: 'air',
    icon: 'gasmask',
    order: 11.07, // 응급 구조 다음, 정신 치료 앞
    html(V, esc) {
      const s = st();
      if (!s || LU.state.core().day == null) return '';
      const R = X().RULE;
      const now = LU.clock.now();
      const li = (cls, t, d) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(t) + '</span>' + (d ? ' <span class="lu-muted">' + esc(d) + '</span>' : '') + '</li>';
      const rows = [];
      const here = X().local(V);
      const aq = Math.round(s.aqi);
      rows.push(li(aq >= R.alert ? 'red' : aq >= R.smogDay ? 'orange' : '', LU.t('air.panel.aqi', { aqi: aq, here: Math.round(here) }), LU.t('air.panel.aqiDesc', { safe: R.safe })));
      if (s.gas) {
        const left = s.gas.filter != null ? Math.max(0, Math.ceil((s.gas.filter - now) / DAY)) : 0;
        rows.push(li(left > 0 ? '' : 'orange', LU.t('air.panel.gas.' + s.gas.kind, { days: left }), LU.t(left > 0 ? 'air.panel.gasDesc' : 'air.panel.gasEmpty')));
      }
      if (s.cloth != null && now < s.cloth) rows.push(li('', LU.t('air.panel.cloth')));
      const w = lungWord(s);
      if (w) rows.push(li(s.lung >= R.damaged ? 'red' : 'orange', LU.t(w) + ' · ' + LU.t('air.panel.lung', { pct: Math.round(s.lung * 100) }), LU.t(s.lung >= R.copd ? 'air.panel.copdDesc' : s.lung >= R.heal.below ? 'air.panel.noHeal' : 'air.panel.heal')));
      if (s.water != null && s.water >= LU.state.core().day) rows.push(li('', LU.t('air.panel.water', { days: s.water - LU.state.core().day })));
      else rows.push(li('', LU.t('air.panel.tap'), LU.t('air.panel.tapDesc')));
      if (LU.conditions.has('waterSick')) rows.push(li('red', LU.t('cond.waterSick'), LU.t('air.panel.sickDesc')));
      return '<h4>' + esc(LU.t('air.title')) + '</h4><ul class="lu-conds">' + rows.join('') + '</ul>';
    },
  });

  LU.panel.row({
    id: 'air',
    icon: 'gasmask',
    order: 22.2, // 병 다음, 정신 치료 앞
    get(V) {
      const s = st();
      if (!s || LU.state.core().day == null) return null;
      const R = X().RULE;
      const label = LU.t('air.label');
      if (s.lung >= R.irritated) {
        const lv = s.lung >= R.copd ? 6 : s.lung >= R.damaged ? 5 : 3;
        return { label, desc: LU.t(lungWord(s)), level: lv, fill: Math.min(1, s.lung) };
      }
      const here = X().isOutside(V) ? X().local(V) : s.aqi;
      if (here < R.smogDay * 0.8) return null;
      const lv = here >= R.alert ? 5 : here >= R.smogDay ? 4 : 2;
      return { label, desc: LU.t('air.row.aqi', { aqi: Math.round(here) }), level: lv, fill: Math.min(1, here / R.aqi.max) };
    },
  });
})(globalThis.LU);
