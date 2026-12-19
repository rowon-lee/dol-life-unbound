/* 기자·여론 동작과 화면: 사무실 건물 로비 세이블 일보 편집국(평일 9~18시), 집 취재 자료(맞춰 보기·해적 방송·입막음 돈), 생활 창 칸. */
(function (LU) {
  'use strict';
  const X = () => LU.media;
  const st = () => LU.state.sys('media');
  const money = (p) => LU.game.money(p);
  const pct = (q) => Math.round(q * 100);
  const after = (lines) => ({ key: 'media.after', vars: { text: lines.map((l) => LU.t(l.key, l.vars)).join(' ') } });

  function paperRows(V, now) {
    const x = X();
    const s = st();
    if (!s.leads.length) return [];
    const [a, b] = x.RULE.paper.hours;
    const head = { id: 'mediaPaperMenu', minutes: 0, label: 'media.paper.menu', vars: { open: s.menuPaper ? '▾' : '▸' } };
    if (!(now.weekDay >= 2 && now.weekDay <= 6 && now.hour >= a && now.hour < b)) {
      head.disabled = 'media.why.closed';
      return [head];
    }
    const out = [head];
    if (!s.menuPaper) return out;
    for (const l of s.leads) {
      const r = { id: 'mediaPitch', arg: l.id, minutes: 60, label: 'media.paper.pitch', vars: { lead: x.leadText(l), q: pct(l.q), pay: money(x.payFor(l)) } };
      const why = x.paperBlocked(l.id);
      if (why) r.disabled = why;
      out.push(r);
    }
    return out;
  }

  function homeRows() {
    const x = X();
    const s = st();
    const out = [];
    if (s.offer) {
      const l = x.find(s.offer.id);
      out.push({ id: 'mediaHushTake', minutes: 10, label: 'media.hush.take', vars: { corp: LU.t('corp.' + s.offer.c), amount: money(s.offer.amount), lead: l ? x.leadText(l) : '' } });
      out.push({ id: 'mediaHushRefuse', minutes: 5, label: 'media.hush.refuse' });
    }
    if (!s.leads.length) return out;
    out.push({ id: 'mediaDeskMenu', minutes: 0, label: 'media.desk.menu', vars: { open: s.menuDesk ? '▾' : '▸' } });
    if (!s.menuDesk) return out;
    for (const l of s.leads) {
      const d = { id: 'mediaDig', arg: l.id, minutes: x.RULE.dig.minutes, label: 'media.desk.dig', vars: { lead: x.leadText(l), q: pct(l.q) } };
      const dw = x.digBlocked(l.id);
      if (dw) d.disabled = dw;
      out.push(d);
      const f = { id: 'mediaFeed', arg: l.id, minutes: 60, label: 'media.desk.feed', vars: { lead: x.leadText(l) } };
      const fw = x.feedBlocked(l.id);
      if (fw) f.disabled = fw;
      out.push(f);
    }
    return out;
  }

  LU.actions.register({
    ids: ['mediaPaperMenu', 'mediaPitch', 'mediaDeskMenu', 'mediaDig', 'mediaFeed', 'mediaHushTake', 'mediaHushRefuse'],
    requires: { 'Office Lobby': 'High Street' },
    available(passage, V, now) {
      if (!X() || !st() || LU.conditions.has('inLab') || !LU.actions.decent(V)) return [];
      if (passage === 'Office Lobby') return paperRows(V, now);
      if (LU.actions.isHome(passage)) return homeRows();
      return [];
    },
    run(id, arg, V) {
      const x = X();
      const s = st();
      if (id === 'mediaPaperMenu') {
        s.menuPaper = !s.menuPaper;
        return null;
      }
      if (id === 'mediaDeskMenu') {
        s.menuDesk = !s.menuDesk;
        return null;
      }
      if (id === 'mediaPitch') {
        const r = x.pitch(arg, V);
        return r ? after(r.lines) : null;
      }
      if (id === 'mediaDig') {
        const r = x.dig(arg);
        if (!r) return null;
        return { key: r.noticed ? 'media.done.digNoticed' : 'media.done.dig', vars: { q: pct(r.q) } };
      }
      if (id === 'mediaFeed') {
        const r = x.feed(arg);
        return r ? after(r.lines) : null;
      }
      if (id === 'mediaHushTake') {
        const o = x.takeHush(V);
        return o ? { key: 'media.done.hush', vars: { corp: LU.t('corp.' + o.c), amount: money(o.amount) } } : null;
      }
      if (id === 'mediaHushRefuse') return x.refuseHush() ? { key: 'media.done.refuse' } : null;
      return null;
    },
  });

  LU.panel.add({
    id: 'media',
    icon: 'idcard',
    order: 17.35, // 기업 다음
    html(V, esc) {
      const s = st();
      const x = X();
      if (!s || LU.state.core().day == null) return '';
      if (!s.leads.length && !s.pubs && s.fame < 1 && !s.offer) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const out = [li(s.fame >= x.RULE.known ? 'green' : '', LU.t('media.panel.name', { fame: Math.round(s.fame), cred: Math.round(s.cred) }), LU.t(s.fame >= x.RULE.known ? 'media.panel.known' : 'media.panel.unknown'))];
      for (const l of s.leads) out.push(li(l.q >= x.RULE.paper.weak ? '' : 'orange', x.leadText(l), LU.t('media.panel.lead', { w: Math.round(l.w), q: pct(l.q) })));
      if (s.offer) out.push(li('red', LU.t('media.panel.offer', { corp: LU.t('corp.' + s.offer.c), amount: money(s.offer.amount) }), LU.t('media.panel.offerDesc', { day: Math.max(0, s.offer.until - LU.state.core().day) })));
      return '<h4>' + esc(LU.t('media.title')) + '</h4><ul class="lu-conds">' + out.join('') + '</ul>';
    },
  });
})(globalThis.LU);
