/* 개조 패거리 동작과 화면: 패거리 땅 거리에서 펼침(어울리기·상납·일 돕기·녹슨 턱 공짜 개조), 생활 창 칸, 표적 사이드바 줄. */
(function (LU) {
  'use strict';
  const G = () => LU.gangs;
  const st = () => LU.state.sys('gangs');
  const money = (p) => LU.game.money(p);
  const gname = (g) => LU.t('gangs.g.' + g);

  // 거리 화면: 다른 구역으로 가는 원본 링크가 있으면 평소 갈래
  function requires(passage, content) {
    const BY = LU.city && LU.city.BY_PASSAGE;
    if (!BY || !BY[passage]) return false;
    for (const a of content.querySelectorAll('[data-passage]')) {
      const to = a.getAttribute('data-passage');
      if (to !== passage && BY[to]) return true;
    }
    return false;
  }

  function rows(g, V, now) {
    const x = G();
    const s = st();
    const out = [];
    const head = { id: 'gangMenu', minutes: 0, label: 'gangs.menu', vars: { open: s.menu ? '▾' : '▸', gang: gname(g), standing: LU.t('gangs.standing.' + x.standing(g)) } };
    if (!x.inHours(now.hour, x.GANGS[g].hours)) {
      head.disabled = 'gangs.why.away';
      return [head];
    }
    out.push(head);
    if (!s.menu) return out;
    const row = (id, kind, label, minutes, vars) => {
      const a = { id, arg: g, minutes, label, vars: vars || {} };
      const why = x.blocked(kind, g, V, now.hour);
      if (why) a.disabled = why;
      return a;
    };
    out.push(row('gangHang', 'hang', 'gangs.hang.' + g, x.RULE.hang.minutes));
    out.push(row('gangTribute', 'tribute', 'gangs.tribute', 10, { price: money(x.tributePrice()) }));
    const job = row('gangJob', 'job', 'gangs.job.' + g, x.GANGS[g].job.minutes, { war: x.atWar(g) ? LU.t('gangs.warPay') : '' });
    if (x.GANGS[g].job.crime) job.to = 'LU Scene'; // 범죄 일은 법이 장면을 만든다
    out.push(job);
    if (g === 'jaw' && s.rep.jaw >= x.RULE.gift.need) out.push(row('gangGift', 'gift', 'gangs.gift', 120));
    return out;
  }

  LU.actions.register({
    ids: ['gangMenu', 'gangHang', 'gangTribute', 'gangJob', 'gangGift'],
    requires,
    available(passage, V, now) {
      const x = G();
      if (!x || !st() || LU.conditions.has('inLab') || !LU.actions.decent(V)) return [];
      const g = x.ownerAt(passage);
      return g ? rows(g, V, now) : [];
    },
    run(id, arg, V, now) {
      const x = G();
      const s = st();
      if (id === 'gangMenu') {
        s.menu = !s.menu;
        return null;
      }
      if (id === 'gangHang') {
        const r = x.hang(arg, V);
        return r ? { key: 'gangs.done.hang.' + arg } : null;
      }
      if (id === 'gangTribute') {
        const p = x.tribute(arg, V);
        return p ? { key: 'gangs.done.tribute', vars: { gang: gname(arg), price: money(p) } } : null;
      }
      if (id === 'gangJob') {
        const r = x.job(arg, V, now.hour);
        if (!r) return null;
        if (r.caught) return null; // 법이 장면을 띄운다
        return { key: 'gangs.after', vars: { text: (r.scene ? [] : [LU.t('gangs.job.ok.' + arg)]).concat(r.lines.map((l) => LU.t(l.key, l.vars))).join(' ') } };
      }
      if (id === 'gangGift') {
        const r = x.gift(V);
        return r ? { key: 'gangs.done.gift', vars: { ware: LU.t('cyber.ware.' + r.id) } } : null;
      }
      return null;
    },
  });

  LU.panel.row({
    id: 'gangs',
    icon: 'knife',
    order: 42.25,
    get() {
      const s = st();
      if (!s || !LU.conditions.has('gangFoe')) return null;
      const foes = Object.keys(G().GANGS).filter((g) => s.rep[g] <= G().RULE.foe).map(gname);
      return { label: LU.t('gangs.label'), desc: LU.t('gangs.row', { gangs: foes.join(', ') }), level: 5, fill: Math.min(1, -Math.min(...Object.values(s.rep)) / 100) };
    },
  });

  LU.panel.add({
    id: 'gangs',
    icon: 'knife',
    order: 17.25, // 거리 평판 다음
    html(V, esc) {
      const s = st();
      const x = G();
      if (!s || LU.state.core().day == null) return '';
      const known = Object.keys(x.GANGS).filter((g) => Math.abs(s.rep[g]) >= 1);
      if (!known.length && !s.war) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const cls = { foe: 'red', cold: 'orange', none: '', known: '', ally: 'green', family: 'green' };
      const out = [];
      for (const g of Object.keys(x.GANGS)) {
        const where = x.turfOf(g).map((d) => LU.t('city.d.' + d)).join(', ');
        const stn = x.standing(g);
        out.push(li(cls[stn], LU.t('gangs.panel.gang', { gang: gname(g), standing: LU.t('gangs.standing.' + stn) }), LU.t('gangs.panel.turf', { where: where || LU.t('gangs.panel.noTurf') }) + ' ' + LU.t(stn === 'ally' || stn === 'family' ? 'gangs.panel.ally.' + g : 'gangs.panel.' + stn)));
      }
      if (s.war) out.push(li('red', LU.t('gangs.panel.war', { a: gname(s.war.a), b: gname(s.war.b), district: LU.t('city.d.' + s.war.d) }), LU.t('gangs.panel.warDesc', { days: Math.max(0, s.war.until - LU.state.core().day) })));
      return '<h4>' + esc(LU.t('gangs.title')) + '</h4><ul class="lu-conds">' + out.join('') + '</ul>';
    },
  });
})(globalThis.LU);
