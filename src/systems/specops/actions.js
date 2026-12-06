/* 특수부대 동작·화면. 해군 기지(LU Base)에서 지원·훈련·작전 출동·나가기. 결과 장면은 LU Scene(law:scene). */
(function (LU) {
  'use strict';
  const S = () => LU.specops;
  const SCENE = 'LU Scene';

  function scene(lines) {
    LU.events.emit('law:scene', { title: 'specops.scene', lines, exits: [{ label: 'specops.exit', to: S().PLACE, minutes: 30 }] });
  }

  LU.actions.register({
    ids: ['specopsApply', 'specopsDrill', 'specopsOp', 'specopsQuit'],
    available(passage, V, now) {
      const P = S();
      if (passage !== P.PLACE || !LU.actions.decent(V) || V.statFreeze === true) return [];
      const s = P.st();
      const inArmy = s.army || LU.conditions.has('pos_army');
      if (!inArmy && s.tier == null) return [];
      const out = [];
      if (s.tier == null) {
        const a = { id: 'specopsApply', minutes: P.RULE.select.minutes, label: 'specops.apply', to: SCENE, vars: { pct: Math.round(P.selectOdds(V) * 100) } };
        const why = P.applyBlock(V);
        if (why) {
          a.disabled = why.key;
          a.disabledVars = why.vars || {};
          a.label = 'specops.applyOff';
        }
        out.push(a);
        return out;
      }
      out.push({ label: 'specops.status', note: true, vars: { tier: LU.t('specops.tier.' + P.TIERS[s.tier]), ready: Math.round(s.ready), ops: s.ops, wins: s.wins } });
      if (s.call) {
        const O = P.OPS[s.call.k];
        const a = { id: 'specopsOp', minutes: O.hours * 60, label: 'specops.go', to: SCENE, vars: { op: LU.t('specops.opName.' + s.call.k), pct: Math.round(P.opOdds(V, s.call.k) * 100) } };
        if (LU.mod.value('body.labour', 1) < 0.5) a.disabled = 'specops.why.hurt';
        out.push(a);
      }
      const d = { id: 'specopsDrill', minutes: 240, label: s.tier === 0 ? 'specops.drillCourse' : 'specops.drill', vars: { n: s.drills, need: P.RULE.course.drills } };
      const why = P.drillBlock(V, now);
      if (why) d.disabled = why;
      out.push(d);
      out.push({ id: 'specopsQuit', minutes: 10, label: 'specops.quit' });
      return out;
    },
    run(id, arg, V, now) {
      const P = S();
      if (id === 'specopsApply') {
        const r = P.select(V);
        if (r) scene(r.lines);
        return null;
      }
      if (id === 'specopsOp') {
        const r = P.operate(V);
        if (r) scene(r.lines);
        return null;
      }
      if (id === 'specopsDrill') {
        const r = P.drill(V, now);
        if (!r) return null;
        if (r.promoted) return { key: 'specops.done.course' };
        return { key: r.out.hurt ? 'specops.done.drillHurt' : 'specops.done.drill', vars: { ready: Math.round(r.ready), what: r.out.hurt || '' } };
      }
      if (id === 'specopsQuit') {
        if (P.st().tier == null) return null;
        P.leave('quit');
        return { key: 'specops.done.quit', vars: { days: P.RULE.dropWait } };
      }
      return null;
    },
  });

  /* ---------- 화면 ---------- */
  LU.panel.row({
    id: 'specops',
    icon: 'scope',
    order: 44.5,
    get() {
      const s = S().st();
      if (!s || s.tier == null || LU.state.core().day == null) return null;
      const d = LU.state.core().day;
      const tier = LU.t('specops.tier.' + S().TIERS[s.tier]);
      if (s.call) return { label: LU.t('specops.label'), desc: LU.t('specops.row.call', { op: LU.t('specops.opName.' + s.call.k), days: Math.max(0, s.call.due - d) }), level: 6, fill: 1 };
      return { label: LU.t('specops.label'), desc: LU.t('specops.row.ready', { tier, ready: Math.round(s.ready) }), level: s.ready < S().RULE.ready.warn ? 5 : 2, fill: s.ready / 100 };
    },
  });

  LU.panel.add({
    id: 'specops',
    icon: 'scope',
    order: 31, // 일 다음
    html(V, esc) {
      const s = S().st();
      if (!s || (s.tier == null && !s.tries)) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      let h = '<h4>' + esc(LU.t('specops.title')) + '</h4><ul class="lu-conds">';
      if (s.tier != null) {
        h += li('gold', LU.t('specops.tier.' + S().TIERS[s.tier]), LU.t('specops.panelReady', { ready: Math.round(s.ready) }));
        h += li('', LU.t('specops.panelOps', { ops: s.ops, wins: s.wins }), LU.t('specops.panelLoss', { mates: s.mates, kills: s.kills }));
      } else {
        h += li('', LU.t('specops.panelOut'), s.outWhy ? LU.t('specops.outWhy.' + s.outWhy) : LU.t('specops.panelTries', { n: s.tries }));
      }
      return h + '</ul>';
    },
  });
})(globalThis.LU);
