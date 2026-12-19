/* 기억 지우기 동작: 3층 의원(LU Clinic) "외상 기억 치료"·부두 뒷골목 시술소(LU Backroom) "기억 지우기" 펼침,
 * 시술소에서 기억 사본 협박 돈 내기. 생활 창 칸. */
(function (LU) {
  'use strict';
  const X = () => LU.wipe;
  const st = () => LU.state.sys('wipe');
  const money = (p) => LU.game.money(p);

  let open = null; // 펼친 곳

  function deskRows(where, V, now) {
    const x = X();
    const R = x.RULE[where];
    const on = open === where;
    const out = [{ id: 'wipeOpen', arg: where, minutes: 0, label: on ? 'wipe.close.' + where : 'wipe.open.' + where }];
    if (!on) return out;
    out.push({ label: 'wipe.desc.' + where, note: true, vars: { cut: Math.round(R.cut * 100), gap: R.gap, wrong: Math.round(R.wrong * 100) } });
    for (const kind of R.kinds) {
      const a = { id: 'wipeDo', arg: where + ':' + kind, minutes: R.minutes, label: 'wipe.act.' + kind, vars: { price: money(x.cost(where)) } };
      const why = x.blocked(where, kind, V, now);
      if (why) a.disabled = why;
      out.push(a);
    }
    return out;
  }

  function threatRows(V, now) {
    const s = st();
    const t = s.threat;
    if (!t || t.due == null) return [];
    const a = { id: 'wipePay', minutes: 10, label: 'wipe.act.pay', vars: { amount: money(t.amount), days: Math.max(0, t.due - LU.state.core().day) } };
    if (!X().open('black', now)) a.disabled = 'undying.backroomClosed';
    else if ((Number(V && V.money) || 0) < t.amount) a.disabled = 'undying.cashOnly';
    return [a];
  }

  LU.actions.register({
    ids: ['wipeOpen', 'wipeDo', 'wipePay'],
    available(passage, V, now) {
      if (!X() || !st() || LU.conditions.has('inLab')) return [];
      if (passage === X().RULE.clinic.place) return deskRows('clinic', V, now);
      if (passage === X().RULE.black.place) return threatRows(V, now).concat(deskRows('black', V, now));
      return [];
    },
    run(id, arg, V, now) {
      const x = X();
      if (id === 'wipeOpen') {
        open = open === arg ? null : arg;
        return null;
      }
      if (id === 'wipeDo') {
        const [where, kind] = String(arg || '').split(':');
        if (!x.RULE[where]) return null;
        const r = x.wipe(where, kind, V, now);
        if (!r) return null;
        open = null;
        const lines = [LU.t('wipe.result.' + kind, { price: money(r.price) })];
        lines.push(LU.t('wipe.result.gap', { days: x.RULE[where].gap }));
        if (r.wrong) lines.push(LU.t('wipe.result.wrong'));
        if (r.copy) lines.push(LU.t('wipe.result.copy'));
        return { key: 'wipe.after', vars: { text: lines.join(' ') } };
      }
      if (id === 'wipePay') {
        const a = x.payThreat(V, now);
        if (a == null) return null;
        return { key: 'wipe.done.paid', vars: { amount: money(a) } };
      }
      return null;
    },
  });

  LU.panel.add({
    id: 'wipe',
    icon: 'chip',
    order: 11.09, // 임상시험 다음, 정신 치료 앞
    html(V, esc) {
      const s = st();
      if (!s || (!s.count && !s.threat)) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const out = [li('', LU.t('wipe.panel.count', { n: s.count }), LU.t('wipe.panel.countDesc', { fog: Math.round(Math.min(1, s.fog) * 100) }))];
      if (LU.conditions.has('wipeFog')) out.push(li('red', LU.t('cond.wipeFog'), LU.t('wipe.panel.fog')));
      if (s.threat && s.threat.due != null) out.push(li('red', LU.t('wipe.panel.threat', { amount: LU.game.money(s.threat.amount) }), LU.t('wipe.panel.threatDesc', { days: Math.max(0, s.threat.due - LU.state.core().day) })));
      return '<h4>' + esc(LU.t('wipe.title')) + '</h4><ul class="lu-conds">' + out.join('') + '</ul>';
    },
  });
})(globalThis.LU);
