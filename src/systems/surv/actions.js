/* 감시망 동작과 화면.
 *   부두 컨테이너 야시장(LU Night Market, 21~4시) "얼굴 가리개" 펼침: 적외선 모자·위장 화장(현금).
 *   시청(Town Hall, 평소 갈래 확인 Cliff Street, 평일 9~17시) "동선 기록 삭제 요청".
 *   생활 창 칸(지금 구역 감시·동선 기록·장비)과 기록이 많거나 수배 중 카메라 밑일 때 사이드바 줄. */
(function (LU) {
  'use strict';
  const X = () => LU.surv;
  const st = () => LU.state.sys('surv');
  const money = (p) => LU.game.money(p);
  const DAY = 1440;
  const MARKET = 'LU Night Market';
  const HALL = 'Town Hall';
  let open = false;

  function coverWord(c) {
    if (c >= 0.8) return 'surv.cover.dense';
    if (c >= 0.5) return 'surv.cover.busy';
    if (c >= 0.25) return 'surv.cover.some';
    return 'surv.cover.thin';
  }

  LU.actions.register({
    ids: ['survOpen', 'survBuy', 'survErase'],
    requires: { [HALL]: 'Cliff Street' },
    available(passage, V, now) {
      const s = st();
      if (!X() || !s || !LU.actions.decent(V) || LU.conditions.has('inLab')) return [];
      if (passage === MARKET && X().inHours(now.hour, X().RULE.market.hours)) {
        const out = [{ id: 'survOpen', minutes: 0, label: 'surv.open', vars: { open: open ? '▾' : '▸' } }];
        if (!open) return out;
        out.push({ label: 'surv.desc.market', note: true });
        for (const k of ['cap', 'paint']) {
          const g = X().RULE.gear[k];
          const a = { id: 'survBuy', arg: k, minutes: 10, label: 'surv.buy.' + k, vars: { price: money(g.price), days: g.days } };
          const why = X().gearBlocked(k, V, now.hour);
          if (why) a.disabled = why;
          out.push(a);
        }
        return out;
      }
      if (passage === HALL) {
        if (s.trace < 5) return [];
        const R = X().RULE.erase;
        const a = { id: 'survErase', minutes: 40, label: 'surv.erase', vars: { price: money(LU.pay.price(R.price)), trace: Math.round(s.trace) } };
        const why = X().eraseBlocked(V, now);
        if (why) a.disabled = why;
        return [a];
      }
      return [];
    },
    run(id, arg, V, now) {
      if (id === 'survOpen') {
        open = !open;
        return null;
      }
      if (id === 'survBuy') {
        const p = X().buy(arg, V, now ? now.hour : null);
        return p ? { key: 'surv.done.' + arg, vars: { price: money(p), days: X().RULE.gear[arg].days } } : null;
      }
      if (id === 'survErase') {
        const r = X().erase(V, now);
        if (!r) return null;
        return { key: r.ok ? 'surv.done.erased' : 'surv.done.refused', vars: { price: money(r.price), cut: Math.round(r.cut) } };
      }
      return null;
    },
  });

  LU.panel.add({
    id: 'surv',
    icon: 'camera',
    order: 16.3, // 경찰 다음, 신분 앞
    html(V, esc) {
      const s = st();
      if (!s || LU.state.core().day == null) return '';
      const R = X().RULE;
      const li = (cls, t, d) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(t) + '</span>' + (d ? ' <span class="lu-muted">' + esc(d) + '</span>' : '') + '</li>';
      const rows = [];
      const c = X().cover();
      rows.push(li(c >= 0.8 ? 'orange' : '', LU.t(coverWord(c)), LU.t('surv.panel.coverDesc', { pct: Math.round(c * 100) })));
      const tr = Math.round(s.trace);
      rows.push(li(tr >= R.trace.at ? 'red' : tr >= R.trace.at / 2 ? 'orange' : '', LU.t('surv.panel.trace', { trace: tr }), LU.t(tr >= R.trace.at ? 'surv.panel.profiled' : 'surv.panel.traceDesc', { at: R.trace.at })));
      if (s.gear && s.gear.until > LU.clock.now()) {
        const left = Math.ceil((s.gear.until - LU.clock.now()) / DAY);
        rows.push(li('', LU.t('surv.panel.gear.' + s.gear.kind, { days: left }), LU.t('surv.panel.gearDesc')));
      }
      if (s.spotted) rows.push(li('', LU.t('surv.panel.spotted', { n: s.spotted })));
      return '<h4>' + esc(LU.t('surv.title')) + '</h4><ul class="lu-conds">' + rows.join('') + '</ul>';
    },
  });

  LU.panel.row({
    id: 'surv',
    icon: 'camera',
    order: 41.5, // 경찰 다음
    get(V) {
      const s = st();
      if (!s || LU.state.core().day == null) return null;
      const R = X().RULE;
      const label = LU.t('surv.label');
      const hot = LU.conditions.has('policeWanted') || LU.conditions.has('recognized');
      const c = X().cover();
      if (hot && c >= 0.5) return { label, desc: LU.t('surv.row.camera'), level: 5, fill: c };
      if (s.trace >= R.trace.at) return { label, desc: LU.t('cond.profiled'), level: 3, fill: Math.min(1, s.trace / 100) };
      return null;
    },
  });
})(globalThis.LU);
