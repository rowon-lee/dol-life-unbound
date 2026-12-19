/* 메가빌딩 동작: 메가빌딩 집(LU Home)에서 "층 사람들" 펼침(복도에서 어울리기·공동 부엌·야간 층 순찰).
 * 생활 창 칸(층·승강기·정전·이웃 사이·층 패거리). */
(function (LU) {
  'use strict';
  const X = () => LU.mega;
  const st = () => LU.state.sys('mega');
  const money = (p) => LU.game.money(p);
  let open = false;
  let shown = [];
  let shownAt = null;

  LU.actions.register({
    ids: ['megaOpen', 'megaHang', 'megaMeal', 'megaPatrol'],
    available(passage, V, now) {
      const s = st();
      if (!X() || !s || !s.floor || passage !== 'LU Home') return [];
      if (LU.conditions.has('inLab') || !X().livesHere()) return [];
      const out = [];
      // 막 들어선 참이면 계단·스캐너를 이 화면에서 보여 준다(밤사이 요약에는 다시 안 씀)
      if (!s.inside) {
        X().arrive(V);
        shown = s.notes || [];
        shownAt = LU.clock.now();
        s.notes = [];
      }
      if (shownAt !== LU.clock.now()) shown = [];
      for (const n of shown) out.push({ label: n.key, note: true, vars: n.vars });
      out.push({ id: 'megaOpen', minutes: 0, label: 'mega.open', vars: { open: open ? '▾' : '▸', floor: s.floor } });
      if (!open) return out;
      out.push({ label: 'mega.desc', note: true, vars: { floor: s.floor, nb: Math.round(s.nb) } });
      const R = X().RULE;
      const h = { id: 'megaHang', minutes: R.hang.minutes, label: 'mega.act.hang' };
      const hw = X().hangBlocked();
      if (hw) h.disabled = hw;
      out.push(h);
      const m = { id: 'megaMeal', minutes: R.meal.minutes, label: 'mega.act.meal', vars: { price: money(LU.pay.price(R.meal.price)) } };
      const mw = X().mealBlocked(V);
      if (mw) m.disabled = mw;
      out.push(m);
      const p = { id: 'megaPatrol', minutes: R.patrol.minutes, label: 'mega.act.patrol' };
      const pw = X().patrolBlocked(now);
      if (pw) {
        p.disabled = pw;
        p.disabledVars = { need: R.patrol.need };
      }
      out.push(p);
      return out;
    },
    run(id, arg, V, now) {
      const x = X();
      shown = [];
      if (id === 'megaOpen') {
        open = !open;
        return null;
      }
      if (id === 'megaHang') {
        const r = x.hang(V);
        return r ? { key: 'mega.done.hang', vars: { floor: st().floor } } : null;
      }
      if (id === 'megaMeal') {
        const r = x.meal(V);
        return r ? { key: 'mega.done.meal', vars: { price: money(r.price) } } : null;
      }
      if (id === 'megaPatrol') {
        const r = x.patrol(V, now);
        if (!r) return null;
        return { key: r.fight ? 'mega.done.patrolFight' : 'mega.done.patrol' };
      }
      return null;
    },
  });

  LU.panel.add({
    id: 'mega',
    icon: 'shop',
    order: 21.2, // 주거 다음
    html(V, esc) {
      const s = st();
      if (!s || !s.floor) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const has = (id) => LU.conditions.has(id);
      const out = [li('', LU.t('mega.panel.floor', { floor: s.floor }), LU.t(has('liftDown') ? 'mega.panel.liftDown' : 'mega.panel.liftOk'))];
      if (has('megaOutage')) out.push(li('orange', LU.t('cond.megaOutage')));
      if (has('megaGangFloor')) out.push(li('red', LU.t('cond.megaGangFloor'), LU.t('mega.panel.gangDesc')));
      out.push(li(has('megaKin') ? '' : 'lu-muted', LU.t('mega.panel.nb', { nb: Math.round(s.nb) }), LU.t(has('megaKin') ? 'mega.panel.kin' : 'mega.panel.nbDesc', { kin: X().RULE.nb.kin })));
      return '<h4>' + esc(LU.t('mega.title')) + '</h4><ul class="lu-conds">' + out.join('') + '</ul>';
    },
  });
})(globalThis.LU);
