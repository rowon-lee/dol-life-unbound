/* 기업 지배 동작과 화면: 사무실 건물 로비(평일 9~18시) 기업 거주 카드 창구, 생활 창 칸, 기업의 눈 사이드바 줄. */
(function (LU) {
  'use strict';
  const C = () => LU.corp;
  const st = () => LU.state.sys('corp');
  const money = (p) => LU.game.money(p);
  const cname = (c) => LU.t('corp.' + c);

  LU.actions.register({
    ids: ['corpCard', 'corpCardDrop'],
    requires: { 'Office Lobby': 'High Street' },
    available(passage, V, now) {
      const x = C();
      const s = st();
      if (passage !== 'Office Lobby' || !x || !s || LU.conditions.has('inLab') || !LU.actions.decent(V)) return [];
      const [a, b] = x.RULE.card.hours;
      const open = now.weekDay >= 2 && now.weekDay <= 6 && now.hour >= a && now.hour < b;
      if (s.card) return [{ id: 'corpCardDrop', minutes: 10, label: 'corp.cardDrop', vars: { day: s.card.next - LU.state.core().day } }];
      const row = { id: 'corpCard', minutes: 30, label: 'corp.card', vars: { fee: money(x.cardFee()) } };
      const why = open ? x.cardBlocked(V) : 'corp.why.closed';
      if (why) row.disabled = why;
      return [row];
    },
    run(id, arg, V) {
      const x = C();
      if (id === 'corpCard') {
        const fee = x.getCard(V);
        return fee ? { key: 'corp.done.card', vars: { fee: money(fee) } } : null;
      }
      if (id === 'corpCardDrop') return x.dropCard('quit') ? { key: 'corp.done.cardDrop' } : null;
      return null;
    },
  });

  LU.panel.row({
    id: 'corp',
    icon: 'idcard',
    order: 42.2,
    get() {
      const s = st();
      if (!s || !s.heat) return null;
      const h = C().maxHeat();
      if (h < C().RULE.sue.at) return null;
      return { label: LU.t('corp.label'), desc: LU.t('corp.row', { corp: cname(C().top()) }), level: h >= C().RULE.beat.at ? 6 : 5, fill: h / 100 };
    },
  });

  LU.panel.add({
    id: 'corp',
    icon: 'idcard',
    order: 17.3, // 패거리 다음
    html(V, esc) {
      const s = st();
      const x = C();
      if (!s || !s.heat || LU.state.core().day == null) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const out = [];
      if (s.contract) out.push(li('', LU.t('corp.panel.contract', { corp: cname(s.contract) }), LU.t('corp.contract.' + s.contract)));
      for (const c of x.CORPS) {
        const h = s.heat[c];
        if (h < 5) continue;
        const lv = h >= x.RULE.beat.at ? 'beat' : h >= x.RULE.black ? 'black' : h >= x.RULE.sue.at ? 'sue' : 'watch';
        out.push(li(lv === 'watch' ? 'orange' : 'red', LU.t('corp.panel.heat', { corp: cname(c) }), LU.t('corp.panel.' + lv)));
      }
      if (s.card) out.push(li('green', LU.t('corp.panel.card'), LU.t('corp.panel.cardDesc', { day: Math.max(0, s.card.next - LU.state.core().day) })));
      if (!out.length) return '';
      return '<h4>' + esc(LU.t('corp.title')) + '</h4><ul class="lu-conds">' + out.join('') + '</ul>';
    },
  });
})(globalThis.LU);
