/* 얼굴 고치기 동작: 3층 의원(LU Clinic)·부두 뒷골목 시술소(LU Backroom)의 "얼굴 고치기" 펼침,
 * 시청(Town Hall)에서 신분증 사진 바꾸기. 생활 창 칸. */
(function (LU) {
  'use strict';
  const X = () => LU.sculpt;
  const st = () => LU.state.sys('sculpt');
  const money = (p) => LU.game.money(p);
  const PLACE = { clinic: 'LU Clinic', black: 'LU Backroom', hall: 'Town Hall', hallCheck: 'Cliff Street' };

  let open = null; // 목록을 펼친 곳(의원·시술소 따로)

  function deskRows(where, V, now) {
    const x = X();
    const on = open === where;
    const out = [{ id: 'sculptOpen', arg: where, minutes: 0, label: on ? 'sculpt.close' : 'sculpt.open' }];
    if (!on) return out;
    const o = x.odds(where);
    out.push({ label: 'sculpt.desc.' + where, note: true, vars: { numb: Math.round(o.numb * 100), infect: Math.round(o.infect * 100), botch: Math.round(o.botch * 100), days: x.RULE[where].swell } });
    for (const aged of [false, true]) {
      const a = { id: 'sculptDo', arg: where + ':' + (aged ? 'aged' : 'new'), minutes: x.RULE[where].minutes, label: aged ? 'sculpt.act.aged' : 'sculpt.act.new', vars: { price: money(x.cost(where, aged)), years: x.RULE.agedAdd } };
      const why = x.blocked(where, aged, V, now);
      if (why) a.disabled = why;
      out.push(a);
    }
    return out;
  }

  function hallRows(V, now) {
    const s = st();
    if (!s.face || s.papers) return [];
    const x = X();
    const a = { id: 'sculptRenew', minutes: x.RULE.renew.minutes, label: 'sculpt.act.renew', vars: { price: money(Math.round(LU.pay.price(x.RULE.renew.price) / 100) * 100) } };
    const why = x.renewBlocked(V, now);
    if (why) a.disabled = why;
    return [{ label: s.legal ? 'sculpt.renewDesc' : 'sculpt.renewDescBlack', note: true }, a];
  }

  LU.actions.register({
    ids: ['sculptOpen', 'sculptDo', 'sculptRenew'],
    requires: { [PLACE.hall]: PLACE.hallCheck },
    available(passage, V, now) {
      if (!X() || !st() || LU.conditions.has('inLab')) return [];
      if (passage === PLACE.clinic) return deskRows('clinic', V, now);
      if (passage === PLACE.black) return deskRows('black', V, now);
      if (passage === PLACE.hall && LU.actions.decent(V)) return hallRows(V, now);
      return [];
    },
    run(id, arg, V, now) {
      const x = X();
      if (id === 'sculptOpen') {
        open = open === arg ? null : arg;
        return null;
      }
      if (id === 'sculptDo') {
        const [where, kind] = String(arg || '').split(':');
        if (where !== 'clinic' && where !== 'black') return null;
        const r = x.sculpt(where, kind === 'aged', V, now);
        if (!r) return null;
        open = null;
        const lines = [LU.t(where === 'clinic' ? 'sculpt.result.clinic' : 'sculpt.result.black', { price: money(r.price), days: x.RULE[where].swell })];
        if (r.aged) lines.push(LU.t('sculpt.result.aged', { years: x.RULE.agedAdd }));
        if (r.numb) lines.push(LU.t('sculpt.result.numb'));
        if (r.infect) lines.push(LU.t('sculpt.result.infect'));
        if (r.botched) lines.push(LU.t('sculpt.result.botched'));
        lines.push(LU.t('sculpt.result.papers'));
        return { key: 'sculpt.after', vars: { text: lines.join(' ') } };
      }
      if (id === 'sculptRenew') {
        const r = x.renew(V, now);
        if (!r) return null;
        return { key: r.tipped ? 'sculpt.done.renewTipped' : 'sculpt.done.renew', vars: { price: money(r.price) } };
      }
      return null;
    },
  });

  LU.panel.add({
    id: 'sculpt',
    icon: 'idcard',
    order: 17.45, // 떠돌이 일가 다음
    html(V, esc) {
      const s = st();
      if (!s || !s.face) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const out = [li('', LU.t('sculpt.panel.face', { n: s.count }), LU.t('sculpt.panel.faceDesc'))];
      out.push(s.papers ? li('green', LU.t('sculpt.panel.papersOk'), '') : li('red', LU.t('sculpt.panel.papersBad'), LU.t('sculpt.panel.papersBadDesc')));
      return '<h4>' + esc(LU.t('sculpt.title')) + '</h4><ul class="lu-conds">' + out.join('') + '</ul>';
    },
  });
})(globalThis.LU);
