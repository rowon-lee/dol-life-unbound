/* 개조 거부 공동체 동작: 도무스 거리(평소 갈래 확인 Orphanage) 10~21시 "맨몸회 마당" 펼침. 생활 창 칸. */
(function (LU) {
  'use strict';
  const X = () => LU.purist;
  const st = () => LU.state.sys('purist');
  const money = (p) => LU.game.money(p);
  let open = false;

  const dis = (a, why) => {
    if (why) a.disabled = why;
    return a;
  };

  function rows(V, now) {
    const x = X();
    const s = st();
    const h = now.hour;
    if (!x.inHours(h, x.RULE.hours)) return [];
    const out = [{ id: 'puristOpen', minutes: 0, label: open ? 'purist.close' : 'purist.open' }];
    if (!open) return out;
    if (s.cast != null && LU.state.core().day < s.cast) {
      out.push({ label: 'purist.castNote', note: true, vars: { days: s.cast - LU.state.core().day } });
      return out;
    }
    const w = x.wired();
    out.push({ label: s.member ? 'purist.descMember' : w.n > 0 ? 'purist.descWired' : 'purist.desc', note: true, vars: { trust: Math.round(s.trust), need: x.RULE.join } });
    const R = x.RULE;
    out.push(dis({ id: 'puristMeet', minutes: R.meet.minutes, label: 'purist.act.meet' }, x.blocked('meet', h)));
    out.push(dis({ id: 'puristMeal', minutes: R.meal.minutes, label: 'purist.act.meal' }, x.blocked('meal', h)));
    out.push(dis({ id: 'puristFarm', minutes: R.farm.minutes, label: 'purist.act.farm', vars: { pay: money(Math.round((R.farm.pay * LU.pay.level()) / 100) * 100) } }, x.blocked('farm', h)));
    for (const id of w.ids) out.push(dis({ id: 'puristStrip', arg: id, minutes: R.strip.minutes, label: 'purist.act.strip', vars: { ware: LU.t('cyber.ware.' + id), pct: Math.round(R.strip.infect * 100) } }, x.blocked('strip', h, id)));
    if (s.member) out.push({ id: 'puristLeave', minutes: 10, label: 'purist.act.leave' });
    else out.push(dis({ id: 'puristJoin', minutes: 30, label: 'purist.act.join' }, x.blocked('join', h)));
    return out;
  }

  LU.actions.register({
    ids: ['puristOpen', 'puristMeet', 'puristMeal', 'puristFarm', 'puristStrip', 'puristJoin', 'puristLeave'],
    requires(passage, content) {
      if (typeof content === 'string') return true;
      return !!content.querySelector('[data-passage="' + X().RULE.check + '"]');
    },
    available(passage, V, now) {
      const x = X();
      if (!x || !st() || passage !== x.RULE.place || LU.conditions.has('inLab') || !LU.actions.decent(V)) return [];
      return rows(V, now);
    },
    run(id, arg, V, now) {
      const x = X();
      const h = now ? now.hour : 12;
      if (id === 'puristOpen') {
        open = !open;
        return null;
      }
      if (id === 'puristMeet') {
        const r = x.meet(V, h);
        return r ? { key: r.wired ? 'purist.done.meetWired' : 'purist.done.meet' } : null;
      }
      if (id === 'puristMeal') return x.meal(V, h) ? { key: 'purist.done.meal' } : null;
      if (id === 'puristFarm') {
        const r = x.farm(V, h);
        return r ? { key: 'purist.done.farm', vars: { pay: money(r.pay) } } : null;
      }
      if (id === 'puristStrip') {
        const r = x.strip(arg, V, h);
        if (!r) return null;
        return { key: r.infect ? 'purist.done.stripInfect' : 'purist.done.strip', vars: { ware: LU.t('cyber.ware.' + r.id) } };
      }
      if (id === 'puristJoin') return x.join(h) ? { key: 'purist.done.join' } : null;
      if (id === 'puristLeave') return x.leave() ? { key: 'purist.done.leave' } : null;
      return null;
    },
  });

  LU.panel.add({
    id: 'purist',
    icon: 'heart',
    order: 20.95, // 반려 로봇 다음
    html(V, esc) {
      const s = st();
      if (!s || (!s.member && s.trust < 1 && s.cast == null)) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const day = LU.state.core().day;
      const out = [];
      if (s.cast != null && day < s.cast) out.push(li('red', LU.t('purist.panel.cast'), LU.t('purist.panel.castDesc', { days: s.cast - day })));
      else if (s.member) out.push(li('green', LU.t('purist.panel.member'), LU.t('purist.panel.memberDesc', { n: s.stripped })));
      else out.push(li('', LU.t('purist.panel.trust', { trust: Math.round(s.trust) }), LU.t('purist.panel.trustDesc', { need: X().RULE.join })));
      return '<h4>' + esc(LU.t('purist.title')) + '</h4><ul class="lu-conds">' + out.join('') + '</ul>';
    },
  });
})(globalThis.LU);
