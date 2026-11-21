/* 화면. DoL의 DOM 구조에 기대지 않도록, 모드 전용 떠 있는 버튼·패널·요약 창을 따로 붙인다.
 * 나중에 원본 구석 UI(사이드바) 안으로 옮길 수 있다. */
(function (LU) {
  'use strict';
  if (typeof document === 'undefined') return; // Node 테스트에서는 건너뜀

  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  let btn, panel, overlay;
  let open = false;

  function el(tag, cls, html) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }

  function mount() {
    if (btn) return;
    btn = el('button', 'lu-toggle', 'LU');
    btn.type = 'button';
    btn.title = 'Life Unbound';
    btn.addEventListener('click', () => {
      open = !open;
      render();
    });
    panel = el('div', 'lu-panel');
    overlay = el('div', 'lu-overlay');
    document.body.appendChild(btn);
    document.body.appendChild(panel);
    document.body.appendChild(overlay);
    panel.addEventListener('click', onAction);
    overlay.addEventListener('click', onAction);
  }

  function onAction(ev) {
    const a = ev.target && ev.target.getAttribute && ev.target.getAttribute('data-lu');
    if (!a) return;
    const core = LU.state.core();
    if (a === 'settle') {
      const cur = LU.clock.current();
      LU.settle.run({ day: cur ? cur.gameDay : core.day, days: 1 });
    }
    else if (a === 'close-summary') core.summary = null;
    else if (a.indexOf('lang:') === 0) {
      core.lang = a.slice(5);
      core.langChosen = true;
    }
    render();
  }

  function bar(label, value, note) {
    const v = Math.max(0, Math.min(100, Math.round(value)));
    const cls = v >= 80 ? ' lu-bad' : v >= 60 ? ' lu-mid' : '';
    return (
      '<div class="lu-bar"><span>' + esc(label) + '</span><span class="lu-bar-track">' +
      '<span class="lu-bar-fill' + cls + '" style="width:' + v + '%"></span></span><b>' + v + '</b></div>' +
      (note ? '<div class="lu-bar-note">' + esc(note) + '</div>' : '')
    );
  }

  // 원본 수치(0~2000, 클수록 나쁨)를 막대로: 단계 문장도 같이 보여준다
  function needBar(key, V) {
    const val = LU.game.get(key, V);
    return bar(LU.t('survival.' + key), (val / 2000) * 100, LU.t('need.' + key + '.' + LU.survival.level(val)));
  }

  function renderPanel() {
    const core = LU.state.core();
    const V = State.variables;
    const cur = LU.clock.current();
    const conds = LU.conditions.all();
    let h = '<h3>' + esc(LU.t('core.title')) + ' <small>' + esc(LU.version) + '</small></h3>';
    if (!core.clockSource) h += '<p class="lu-warn">' + esc(LU.t('core.clockMissing')) + '</p>';
    if (cur) h += '<p>' + esc(LU.t('core.now', { day: cur.gameDay, time: LU.clock.hhmm(cur.minuteOfDay) })) + '</p>';
    h += needBar('hunger', V) + needBar('thirst', V) + needBar('hygiene', V);
    if (cur && cur.fatigue != null) h += bar(LU.t('survival.fatigue'), cur.fatigue * 100);
    if (V.stress != null) h += bar(LU.t('survival.stress'), (LU.game.get('stress', V) / LU.game.max('stress', V)) * 100);
    const eco = LU.state.sys('economy');
    if (typeof V.money === 'number') {
      h += '<p>' + esc(LU.t('econ.money')) + ': <b>' + esc(LU.game.money(V.money)) + '</b> · ' +
        esc(LU.t('econ.cpi')) + ' ' + (eco.cpi * 100).toFixed(1) + '</p>';
      h += '<p class="lu-muted">' + esc(LU.t('econ.today', { in: LU.game.money(eco.today.in), out: LU.game.money(eco.today.out) })) + '</p>';
    }
    h += '<p>' + esc(LU.t('core.conditions')) + ': ';
    h += conds.length
      ? conds.map((c) => '<span class="lu-chip">' + esc(LU.t('cond.' + c.id)) + ' ' + Math.round(c.severity * 100) + '%</span>').join(' ')
      : esc(LU.t('core.none'));
    h += '</p>';
    // 보정치: 왜 이 수치인지 출처와 함께
    const why = (stat) => ' (' + LU.mod.list(stat).map((m) => esc(LU.t('cond.' + m.src.split(':')[0]))).join(', ') + ')';
    if (LU.mod.list('mind.focus').length) {
      h += '<p class="lu-muted">' + esc(LU.t('stat.mind.focus')) + ' ×' + LU.mod.value('mind.focus', 1).toFixed(2) + why('mind.focus') + '</p>';
    }
    for (const stat of ['body.tirednessPerHour', 'mind.stressPerHour']) {
      if (LU.mod.list(stat).length) {
        h += '<p class="lu-muted">' + esc(LU.t('stat.' + stat)) + ' +' + Math.round(LU.mod.value(stat, 0)) + why(stat) + '</p>';
      }
    }
    h += '<div class="lu-row">' +
      '<button type="button" data-lu="settle">' + esc(LU.t('core.runSettle')) + '</button></div>';
    h += '<div class="lu-row">' + esc(LU.t('core.language')) + ': ' +
      LU.i18n.languages().map((l) => '<button type="button" data-lu="lang:' + l + '"' + (l === core.lang ? ' class="lu-on"' : '') + '>' + l.toUpperCase() + '</button>').join(' ') +
      '</div>';
    h += '<p class="lu-muted">' + esc(LU.t('core.clock')) + ': ' + esc(core.clockSource || '-') +
      ' · ' + esc(LU.t('core.settleMs')) + ': ' + core.perf.settleMs + 'ms' +
      ' · ' + esc(LU.t('core.saveSize')) + ': ' + (LU.state.size() / 1024).toFixed(1) + 'KB</p>';
    if (LU.gameVersion) {
      h += '<p class="lu-warn">' + esc(LU.t('core.gameVersionMismatch', { target: LU.TARGET_GAME_VERSION, actual: LU.gameVersion })) + '</p>';
    }
    panel.innerHTML = h;
  }

  function renderSummary() {
    const sum = LU.state.core().summary;
    if (!sum) {
      overlay.style.display = 'none';
      return;
    }
    let h = '<div class="lu-card"><h3>' + esc(LU.t('core.morningSummary', { day: sum.day })) + '</h3><ul>';
    if (sum.days > 1) h += '<li>' + esc(LU.t('core.daysPassed', { days: sum.days })) + '</li>';
    for (const l of sum.lines) h += '<li class="lu-' + esc(l.level) + '">' + esc(LU.t(l.key, l.vars)) + '</li>';
    h += '</ul><button type="button" data-lu="close-summary">' + esc(LU.t('core.close')) + '</button></div>';
    overlay.innerHTML = h;
    overlay.style.display = 'flex';
  }

  function render() {
    try {
      mount();
      panel.style.display = open ? 'block' : 'none';
      if (open) renderPanel();
      renderSummary();
    } catch (e) {
      console.error('[LU] 화면 그리기 실패', e);
    }
  }

  LU.ui = { render };
})(globalThis.LU);
