/* 특수 직업 동작·화면. 부대 장소에서 지원·훈련·출동·나가기. 결과 장면은 LU Scene(law:scene). */
(function (LU) {
  'use strict';
  const S = () => LU.specops;
  const SCENE = 'LU Scene';
  const UNITS = LU.specopsData.UNITS;
  const units = Object.keys(UNITS);

  function scene(u, lines) {
    LU.events.emit('law:scene', { title: 'specops.unit.' + u, lines, exits: [{ label: 'specops.exit', to: UNITS[u].place, minutes: 30 }] });
  }

  LU.actions.register({
    ids: ['specopsApply', 'specopsDrill', 'specopsOp', 'specopsQuit'],
    // 원본 장소는 평소 갈래의 나가는 길(career EXITS)이 그려졌을 때만
    requires(passage, content) {
      if (!units.some((u) => UNITS[u].place === passage)) return true;
      const ex = LU.careerData && LU.careerData.EXITS[passage];
      return !ex || !!content.querySelector('[data-passage="' + ex + '"]');
    },
    available(passage, V, now) {
      const P = S();
      if (!LU.actions.decent(V) || V.statFreeze === true) return [];
      const s = P.st();
      const out = [];
      if (s.tier != null) {
        const u = s.unit;
        if (UNITS[u].place !== passage) return [];
        out.push({ label: 'specops.status', note: true, vars: { unit: P.unitName(u), tier: P.tierName(u, s.tier), ready: Math.round(s.ready), ops: s.ops, wins: s.wins } });
        if (s.call) {
          const O = UNITS[u].ops[s.call.k];
          const a = { id: 'specopsOp', minutes: O.hours * 60, label: 'specops.go', to: SCENE, vars: { op: LU.t('specops.' + u + '.opName.' + s.call.k), pct: Math.round(P.opOdds(V, s.call.k) * 100) } };
          if (LU.mod.value('body.labour', 1) < 0.5) a.disabled = 'specops.why.hurt';
          out.push(a);
        }
        if (UNITS[u].drill) {
          const d = { id: 'specopsDrill', minutes: P.RULE.drillMinutes, label: s.tier === 0 ? 'specops.drillCourse' : 'specops.' + u + '.drill', vars: { n: s.drills, need: P.RULE.course.drills } };
          const why = P.drillBlock(V, now);
          if (why) d.disabled = why;
          out.push(d);
        }
        out.push({ id: 'specopsQuit', minutes: 10, label: 'specops.quit', vars: { unit: P.unitName(u) } });
        return out;
      }
      for (const u of units) {
        if (UNITS[u].place !== passage || !P.eligible(u)) continue;
        const a = { id: 'specopsApply', arg: u, minutes: UNITS[u].select.minutes, label: 'specops.apply', to: SCENE, vars: { unit: P.unitName(u), pct: Math.round(P.selectOdds(u, V) * 100) } };
        const why = P.applyBlock(u, V);
        if (why) {
          a.disabled = why.key;
          a.disabledVars = why.vars || {};
          a.label = 'specops.applyOff';
        }
        out.push(a);
      }
      return out;
    },
    run(id, arg, V, now) {
      const P = S();
      if (id === 'specopsApply') {
        const r = P.select(arg, V);
        if (r) scene(arg, r.lines);
        return null;
      }
      if (id === 'specopsOp') {
        const u = P.st().unit;
        const r = P.operate(V);
        if (r) scene(u, r.lines);
        return null;
      }
      if (id === 'specopsDrill') {
        const r = P.drill(V, now);
        if (!r) return null;
        if (r.promoted) return { key: 'specops.done.course', vars: { tier: P.tierName(P.st().unit, 1) } };
        return { key: r.out.hurt ? 'specops.done.drillHurt' : 'specops.done.drill', vars: { ready: Math.round(r.ready), what: r.out.hurt || '' } };
      }
      if (id === 'specopsQuit') {
        const s = P.st();
        if (s.tier == null) return null;
        const name = P.unitName(s.unit);
        P.leave('quit');
        return { key: 'specops.done.quit', vars: { unit: name, days: P.RULE.dropWait } };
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
      const label = S().unitName(s.unit);
      if (s.call) return { label, desc: LU.t('specops.row.call', { op: LU.t('specops.' + s.unit + '.opName.' + s.call.k), days: Math.max(0, s.call.due - d) }), level: 6, fill: 1 };
      return { label, desc: LU.t('specops.row.ready', { tier: S().tierName(s.unit, s.tier), ready: Math.round(s.ready) }), level: s.ready < S().RULE.ready.warn ? 5 : 2, fill: s.ready / 100 };
    },
  });

  LU.panel.add({
    id: 'specops',
    icon: 'scope',
    order: 31, // 일 다음
    html(V, esc) {
      const s = S().st();
      const tried = s && Object.keys(s.tries || {}).length > 0;
      if (!s || (s.tier == null && !tried)) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      let h = '<h4>' + esc(s.tier != null ? S().unitName(s.unit) : LU.t('specops.title')) + '</h4><ul class="lu-conds">';
      if (s.tier != null) {
        h += li('gold', S().tierName(s.unit, s.tier), UNITS[s.unit].drill ? LU.t('specops.panelReady', { ready: Math.round(s.ready) }) : '');
        h += li('', LU.t('specops.panelOps', { ops: s.ops, wins: s.wins }), '');
      } else {
        h += li('', LU.t('specops.panelOut'), s.outWhy ? LU.t('specops.outWhy.' + s.outWhy, { unit: S().unitName(s.outUnit) }) : '');
      }
      const loss = [];
      if (s.kills) loss.push(LU.t('specops.panelKills', { n: s.kills }));
      if (s.saved) loss.push(LU.t('specops.panelSaved', { n: s.saved }));
      if (s.mates) loss.push(LU.t('specops.panelMates', { n: s.mates }));
      if (loss.length) h += li('', loss.join(', '), '');
      return h + '</ul>';
    },
  });
})(globalThis.LU);
