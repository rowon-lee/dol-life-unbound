/* 넷 침입 동작과 화면.
 *   집(LU.actions.isHome)과 해결사 뒷방(LU Fixer, 19~5시)에서 "신경 포트로 접속" 펼침 → 표적 여섯(LU Scene).
 *   LU Fixer에서 모은 자료 넘기기. 생활 창 칸(솜씨·추적·자료)과 추적이 높을 때 사이드바 줄. */
(function (LU) {
  'use strict';
  const N = () => LU.net;
  const st = () => LU.state.sys('net');
  const money = (p) => LU.game.money(p);
  const FIXER = 'LU Fixer';
  const FIXER_HOURS = [19, 5];

  function fixerOpen(now) {
    const h = now ? now.hour : 0;
    return (h >= FIXER_HOURS[0] || h < FIXER_HOURS[1]) && !LU.conditions.has('streetRat');
  }
  function where(passage) {
    return passage === FIXER ? 'fixer' : 'home';
  }

  function rows(passage, V, now) {
    const x = N();
    const s = st();
    const out = [];
    if (passage === FIXER && s.data.length) {
      out.push({ id: 'netSell', minutes: 10, label: 'net.sell', vars: { n: s.data.length, amount: money(Math.round(x.dataTotal() * (1 - x.RULE.sellCut))) } });
    }
    if (!x.canJack() && !s.menu) return out;
    out.push({ id: 'netMenu', minutes: 0, label: passage === FIXER ? 'net.menuFixer' : 'net.menu', vars: { open: s.menu ? '▾' : '▸', skill: Math.round(x.skill()), trace: Math.round(s.trace) } });
    if (!s.menu) return out;
    for (const t of Object.keys(x.TARGETS)) {
      const T = x.TARGETS[t];
      const a = {
        id: 'netRun', arg: t, minutes: T.minutes, to: 'LU Scene', label: 'net.target.' + t,
        vars: { corp: T.corp ? LU.t('corp.' + T.corp) : '', sec: T.sec, odds: Math.round(x.odds(t) * 100) },
      };
      const why = x.blocked(t);
      if (why) {
        a.disabled = why;
        delete a.to;
      }
      out.push(a);
    }
    return out;
  }

  LU.actions.register({
    ids: ['netMenu', 'netRun', 'netSell'],
    available(passage, V, now) {
      if (!N() || !st() || !LU.actions.decent(V) || LU.conditions.has('inLab')) return [];
      if (passage === FIXER) return fixerOpen(now) ? rows(passage, V, now) : [];
      if (LU.actions.isHome(passage)) return rows(passage, V, now);
      return [];
    },
    run(id, arg, V) {
      const s = st();
      if (id === 'netMenu') {
        s.menu = !s.menu;
        return null;
      }
      if (id === 'netSell') {
        const got = N().sell(V);
        return got ? { key: 'net.done.sold', vars: { amount: money(got) } } : null;
      }
      if (id === 'netRun') {
        const passage = LU.actions.passage();
        const r = N().run(arg, where(passage), V);
        s.menu = false;
        if (!r) return null;
        LU.events.emit('law:scene', { title: 'net.scene', lines: r.lines, exits: [{ label: 'net.exit.back', to: passage, minutes: 1 }] });
      }
      return null;
    },
  });

  LU.panel.row({
    id: 'net',
    icon: 'chip',
    order: 42.4,
    get() {
      const s = st();
      if (!s || s.trace < N().RULE.show) return null;
      return { label: LU.t('net.label'), desc: LU.t('net.row', { trace: Math.round(s.trace) }), level: s.trace >= 80 ? 6 : 4, fill: s.trace / 100 };
    },
  });

  LU.panel.add({
    id: 'net',
    icon: 'chip',
    order: 11.85, // 개조 다음, 마음 앞
    html(V, esc) {
      const s = st();
      if (!s || LU.state.core().day == null) return '';
      if (!s.runs && !LU.conditions.has('cw_port')) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const rows = [];
      rows.push(li('', LU.t('net.panel.skill', { skill: Math.round(N().skill()) }), LU.t(N().canJack() ? 'net.panel.skillDesc' : 'net.panel.noPort')));
      if (s.trace > 0) rows.push(li(s.trace >= 50 ? 'red' : 'orange', LU.t('net.panel.trace', { trace: Math.round(s.trace) }), LU.t('net.panel.traceDesc')));
      if (s.data.length) rows.push(li('', LU.t('net.panel.data', { n: s.data.length, amount: money(N().dataTotal()) }), LU.t('net.panel.dataDesc')));
      if (s.runs) rows.push(li('', LU.t('net.panel.runs', { runs: s.runs, burned: s.burned, caught: s.caught })));
      if (LU.conditions.has('neuralBurn')) rows.push(li('red', LU.t('cond.neuralBurn'), LU.t('net.panel.burnDesc')));
      return '<h4>' + esc(LU.t('net.title')) + '</h4><ul class="lu-conds">' + rows.join('') + '</ul>';
    },
  });
})(globalThis.LU);
