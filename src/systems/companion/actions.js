/* AI 동반자 동작: 집에서 휴대폰으로 "AI 동반자" 펼침(가입·요금제 바꾸기·말 걸기·해지). 생활 창 칸. */
(function (LU) {
  'use strict';
  const X = () => LU.companion;
  const st = () => LU.state.sys('companion');
  const money = (p) => LU.game.money(p);
  const nameOf = (s) => LU.t('companion.name.' + (s.name || 0));

  let open = false;

  // 쫓겨나 잠긴 집 앞에서는 안 보임
  function livesHere(passage) {
    if (passage !== 'LU Home') return true;
    const q = {};
    LU.events.emit('housing:where', q);
    return !!q.street;
  }

  function rows(V) {
    const x = X();
    const s = st();
    const out = [{ id: 'aiOpen', minutes: 0, label: open ? 'companion.close' : 'companion.open' }];
    if (!open) return out;
    if (s.tier) {
      out.push({ label: 'companion.desc.on', note: true, vars: { name: nameOf(s), tier: LU.t('companion.tier.' + s.tier), bond: Math.round(s.bond) } });
      const t = { id: 'aiTalk', minutes: x.RULE.talkMinutes, label: 'companion.act.talk', vars: { name: nameOf(s) } };
      const why = x.talkBlocked();
      if (why) t.disabled = why;
      out.push(t);
    } else out.push({ label: 'companion.desc.off', note: true });
    for (const tier of Object.keys(x.TIERS)) {
      if (tier === s.tier) continue;
      const p = x.price(tier);
      const a = { id: 'aiSub', arg: tier, minutes: 5, label: 'companion.act.' + tier, vars: { price: money(p) } };
      const why = x.subscribeBlocked(tier, V);
      if (why) a.disabled = why;
      out.push(a);
    }
    if (s.tier) out.push({ id: 'aiCancel', minutes: 5, label: 'companion.act.cancel', vars: { name: nameOf(s) } });
    return out;
  }

  LU.actions.register({
    ids: ['aiOpen', 'aiSub', 'aiTalk', 'aiCancel'],
    available(passage, V) {
      if (!X() || !st() || LU.conditions.has('inLab') || LU.conditions.has('noPhone')) return [];
      if (!LU.actions.isHome(passage) || !livesHere(passage)) return [];
      return rows(V);
    },
    run(id, arg, V) {
      const x = X();
      if (id === 'aiOpen') {
        open = !open;
        return null;
      }
      if (id === 'aiSub') {
        const was = st().tier;
        if (!x.subscribe(arg, V)) return null;
        return { key: was ? 'companion.done.changed' : 'companion.done.sub', vars: { name: nameOf(st()), tier: LU.t('companion.tier.' + arg) } };
      }
      if (id === 'aiTalk') {
        const r = x.talk(V);
        if (!r) return null;
        const lines = [LU.t('companion.result.talk.' + st().tier, { name: nameOf(st()) })];
        if (r.caught) lines.push(LU.t('companion.result.caught'));
        return { key: 'companion.after', vars: { text: lines.join(' ') } };
      }
      if (id === 'aiCancel') {
        const name = nameOf(st());
        const bond = st().bond;
        if (!x.cancel()) return null;
        open = false;
        return { key: bond >= x.RULE.withdrawal.at ? 'companion.done.cancelSad' : 'companion.done.cancel', vars: { name } };
      }
      return null;
    },
  });

  LU.panel.add({
    id: 'companion',
    icon: 'phone',
    order: 14.1, // 사람 다음, 옛사람 앞
    html(V, esc) {
      const s = st();
      if (!s || !s.tier) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const out = [li('', LU.t('companion.panel.tier', { name: nameOf(s), tier: LU.t('companion.tier.' + s.tier) }), s.tier === 'free' ? LU.t('companion.panel.free') : LU.t('companion.panel.fee', { price: money(X().price(s.tier)), days: Math.max(0, s.paid - LU.state.core().day) }))];
      out.push(li(s.bond >= X().RULE.attached ? 'red' : '', LU.t('companion.panel.bond', { bond: Math.round(s.bond) }), s.bond >= X().RULE.attached ? LU.t('companion.panel.attached') : ''));
      return '<h4>' + esc(LU.t('companion.title')) + '</h4><ul class="lu-conds">' + out.join('') + '</ul>';
    },
  });
})(globalThis.LU);
