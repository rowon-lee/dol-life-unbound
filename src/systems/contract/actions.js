/* 기업 전속 계약 동작과 화면: 사무실 건물 로비(평일 9~18시) "전속 계약 창구"(받기·거절·사들이기),
 * 부두 뒷골목 시술소(LU Backroom 21~4시) 사원 칩 빼기, 엘크 거리 해결사(LU Fixer 19~5시) 빼내기 받기. 생활 창 칸. */
(function (LU) {
  'use strict';
  const X = () => LU.contract;
  const st = () => LU.state.sys('contract');
  const money = (p) => LU.game.money(p);
  const cname = (c) => LU.t('corp.' + c);
  const today = () => LU.state.core().day;

  function lobbyRows(V, now) {
    const x = X();
    const s = st();
    const [a, b] = x.RULE.lobby.hours;
    const open = now.weekDay >= 2 && now.weekDay <= 6 && now.hour >= a && now.hour < b;
    const out = [];
    if (s.offer && s.offer.until >= today()) {
      const O = s.offer;
      out.push({ label: 'contract.offerDesc', note: true, vars: { corp: cname(O.c), bonus: money(O.bonus), years: Math.round(x.RULE.term / 365), share: Math.round(x.RULE.retainer.share * 100), days: Math.max(0, O.until - today()) } });
      const row = { id: 'contractSign', minutes: 60, label: 'contract.sign', vars: { corp: cname(O.c), bonus: money(O.bonus) } };
      const why = open ? x.blocked('sign', V) : 'contract.why.closed';
      if (why) row.disabled = why;
      out.push(row, { id: 'contractDecline', minutes: 10, label: 'contract.decline' });
    }
    if (s.bound) {
      const p = x.penalty();
      const row = { id: 'contractBuyout', minutes: 60, label: 'contract.buyout', vars: { corp: cname(s.bound.c), amount: money(p) } };
      const why = open ? x.blocked('buyout', V) : 'contract.why.closed';
      if (why) row.disabled = why;
      out.push(row);
    }
    return out;
  }

  function backroomRows(V, now) {
    const x = X();
    const s = st();
    if (!s.chip) return [];
    const row = { id: 'contractChip', minutes: x.RULE.remove.minutes, label: 'contract.removeChip', vars: { price: money(x.RULE.remove.price) } };
    const why = x.blocked('remove', V, now.hour);
    if (why) row.disabled = why;
    return [{ label: s.bound ? 'contract.removeWarn' : 'contract.removeFree', note: true, vars: { corp: s.bound ? cname(s.bound.c) : '' } }, row];
  }

  function fixerRows(V, now) {
    const x = X();
    const s = st();
    if (!s.bound || !s.poach || s.poach.until < today() || !x.inHours(now.hour, x.RULE.poach.hours)) return [];
    const P = s.poach;
    return [
      { label: s.chip ? 'contract.poachDescChip' : 'contract.poachDesc', note: true, vars: { corp: cname(P.c), old: cname(s.bound.c), cash: money(P.cash), kill: Math.round(x.RULE.poach.kill * 100), sue: Math.round(x.RULE.poach.sueAnyway * 100) } },
      { id: 'contractDefect', minutes: 120, label: 'contract.defect', vars: { corp: cname(P.c), cash: money(P.cash) }, to: 'LU Scene' },
      { id: 'contractRefuse', minutes: 5, label: 'contract.refuse' },
    ];
  }

  LU.actions.register({
    ids: ['contractSign', 'contractDecline', 'contractBuyout', 'contractChip', 'contractDefect', 'contractRefuse'],
    requires: { 'Office Lobby': 'High Street' },
    available(passage, V, now) {
      const x = X();
      const s = st();
      if (!x || !s || LU.conditions.has('inLab') || !LU.actions.decent(V)) return [];
      if (passage === 'Office Lobby') return lobbyRows(V, now);
      if (passage === 'LU Backroom') return backroomRows(V, now);
      if (passage === 'LU Fixer') return fixerRows(V, now);
      return [];
    },
    run(id, arg, V) {
      const x = X();
      const s = st();
      if (id === 'contractSign') {
        const c = s.offer && s.offer.c;
        const b = x.sign(V);
        return b ? { key: 'contract.done.sign', vars: { corp: cname(c), bonus: money(b) } } : null;
      }
      if (id === 'contractDecline') return x.decline() ? { key: 'contract.done.decline' } : null;
      if (id === 'contractBuyout') {
        const c = s.bound && s.bound.c;
        const p = x.buyout(V);
        return p ? { key: 'contract.done.buyout', vars: { corp: cname(c), amount: money(p) } } : null;
      }
      if (id === 'contractChip') {
        const bound = !!s.bound;
        const p = x.removeChip(V);
        return p ? { key: bound ? 'contract.done.chipBound' : 'contract.done.chip', vars: { price: money(p) } } : null;
      }
      if (id === 'contractRefuse') {
        if (!s.poach) return null;
        s.poach = null;
        return { key: 'contract.done.refuse' };
      }
      if (id === 'contractDefect') {
        const r = x.defect(V);
        if (!r) return null;
        const lines = [{ key: 'contract.result.defect', vars: { corp: cname(r.to), old: cname(r.from), cash: money(r.cash) } }];
        if (r.shocked) lines.push({ key: 'contract.result.shock', vars: { old: cname(r.from) } });
        if (r.sued) lines.push({ key: 'contract.result.sued', vars: { old: cname(r.from), amount: money(r.amount) } });
        LU.events.emit('law:scene', { title: 'contract.scene', lines, exits: [{ label: 'contract.exit', to: 'LU Fixer', minutes: 1 }] });
      }
      return null;
    },
  });

  LU.panel.add({
    id: 'contract',
    icon: 'idcard',
    order: 17.32, // 기업 다음, 기자 앞
    html(V, esc) {
      const s = st();
      if (!s || (!s.bound && !s.offer && !s.chip && !LU.conditions.has('nonCompete'))) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const out = [];
      const d = today();
      if (s.bound) {
        out.push(li('orange', LU.t('contract.panel.bound', { corp: cname(s.bound.c) }), LU.t('contract.panel.boundDesc', { days: Math.max(0, s.bound.until - d), amount: money(X().penalty()) })));
      }
      if (s.chip) out.push(li('red', LU.t('contract.panel.chip'), LU.t(s.bound ? 'contract.panel.chipDesc' : 'contract.panel.chipLeft')));
      if (s.offer) out.push(li('', LU.t('contract.panel.offer', { corp: cname(s.offer.c) }), LU.t('contract.panel.offerDesc', { days: Math.max(0, s.offer.until - d) })));
      if (s.poach) out.push(li('', LU.t('contract.panel.poach', { corp: cname(s.poach.c) }), LU.t('contract.panel.poachDesc', { days: Math.max(0, s.poach.until - d) })));
      if (LU.conditions.has('nonCompete')) out.push(li('red', LU.t('cond.nonCompete'), LU.t('contract.panel.nonCompete')));
      return '<h4>' + esc(LU.t('contract.title')) + '</h4><ul class="lu-conds">' + out.join('') + '</ul>';
    },
  });
})(globalThis.LU);
