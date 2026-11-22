/* 화면. 원본 게임 화면에 녹아들게 붙인다.
 *   1) 사이드바: 원본 상태 줄(고통·피로·스트레스…) 아래에 배고픔·목마름·위생 줄을 원본과 같은 모양으로
 *   2) 사이드바 버튼 줄(특성·사회…)에 "생활" 버튼 → 생활 창(상태와 그 영향, 돈, 최근 요약, 설정)
 *   3) 밤사이 요약 창
 * 원본 사이드바는 수시로 다시 그려지므로, 바뀔 때마다 빠진 부분만 다시 붙인다(MutationObserver).
 * 원본 DOM은 id(#statmeters, #overlayButtons)로만 찾는다. 글자로 찾지 않으니 번역 모드와 부딪히지 않는다. */
(function (LU) {
  'use strict';
  if (typeof document === 'undefined') return; // Node 테스트에서는 건너뜀

  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  // 원본 사이드바 색 단계 (좋음 → 나쁨). 원본 CSS 클래스 이름 그대로
  const COLORS = ['green', 'teal', 'lblue', 'blue', 'purple', 'pink', 'red'];

  let panel, overlay, fab;
  let open = false;

  function el(tag, cls, html) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }

  function vars() {
    return typeof State !== 'undefined' && State.variables ? State.variables : null;
  }

  /* ---------- 1) 사이드바 상태 줄 ---------- */
  const NEED_ICON = { hunger: 'bowl', thirst: 'drop', hygiene: 'soap' };
  function needRow(key, V) {
    const val = LU.game.get(key, V);
    const lv = LU.survival.level(val);
    const c = COLORS[lv];
    const w = Math.max(0, Math.min(100, Math.round((val / 2000) * 100)));
    return (
      '<div id="lu-' + key + 'caption" data-lu-icon="' + NEED_ICON[key] + '" title="' + esc(LU.t('survival.' + key)) + ': ' + Math.round(val) + '">' +
      '<div>' + esc(LU.t('survival.' + key)) + ': <span class="' + c + '">' + esc(LU.t('need.' + key + '.' + lv)) + '</span></div>' +
      '<div class="meter">' + (w > 0 ? '<div class="' + c + 'bar" style="width:' + w + '%"></div>' : '') + '</div></div>'
    );
  }

  /** 시스템이 등록한 상태 줄(기분·몸 등): { id, label, desc, level, fill, title? } */
  function extraRow(r) {
    const c = COLORS[Math.max(0, Math.min(6, r.level | 0))];
    const w = Math.max(0, Math.min(100, Math.round((r.fill || 0) * 100)));
    return (
      '<div id="lu-' + esc(r.id) + 'caption"' + (r.icon ? ' data-lu-icon="' + esc(r.icon) + '"' : '') + ' title="' + esc(r.title || r.label + ': ' + r.desc) + '">' +
      '<div>' + esc(r.label) + ': <span class="' + c + '">' + esc(r.desc) + '</span></div>' +
      '<div class="meter">' + (w > 0 ? '<div class="' + c + 'bar" style="width:' + w + '%"></div>' : '') + '</div></div>'
    );
  }

  function renderSidebar() {
    const V = vars();
    const meters = document.getElementById('statmeters');
    if (!V || !meters || !LU.clock.current()) return;
    let box = document.getElementById('lu-needs');
    if (!box || box.parentNode !== meters) {
      box = el('div');
      box.id = 'lu-needs';
      meters.appendChild(box);
    }
    let html = needRow('hunger', V) + needRow('thirst', V) + needRow('hygiene', V);
    for (const r of LU.panel.rows(V)) html += extraRow(r);
    // 브라우저가 innerHTML을 다르게 직렬화할 수 있어서, 마지막으로 넣은 글을 따로 기억해 비교한다
    if (box._luHtml !== html) {
      box.innerHTML = html;
      box._luHtml = html;
    }
  }

  function renderSidebarButton() {
    const bar = document.getElementById('overlayButtons');
    if (!bar) return false;
    let b = document.getElementById('lu-life-button');
    if (!b || !bar.contains(b)) {
      b = el('button', 'link-internal macro-button lu-life-button');
      b.id = 'lu-life-button';
      b.type = 'button';
      b.addEventListener('click', () => {
        open = !open;
        render();
      });
      // 원본 버튼 줄의 맨 위(특성 버튼 앞)
      bar.insertBefore(b, bar.firstChild);
    }
    const label = LU.t('core.lifeButton');
    if (b.textContent !== label) b.textContent = label;
    return true;
  }

  /* ---------- 2) 생활 창 ---------- */
  function effectText(c) {
    const def = LU.conditions.def(c.id);
    if (!def) return '';
    return def.effects
      .map((e) => {
        const name = LU.t('stat.' + e.stat);
        if (e.mul != null) return name + ' ×' + (1 + (e.mul - 1) * c.severity).toFixed(2);
        if (e.add != null) {
          const v = e.add * c.severity;
          // 1보다 작은 값(확률 등)은 퍼센트로
          const txt = Math.abs(e.add) < 1 ? Math.round(v * 100) + '%' : String(Math.round(v));
          return name + ' ' + (v > 0 ? '+' : '') + txt;
        }
        return '';
      })
      .filter(Boolean)
      .join(', ');
  }

  function renderPanel() {
    const core = LU.state.core();
    const V = vars();
    const cur = LU.clock.current();
    // 자격증·직위 같은 숨김 상태는 몸 상태 목록에 넣지 않는다(각 시스템 칸에서 보여 준다)
    const conds = LU.conditions.all().filter((c) => !(LU.conditions.def(c.id) || {}).hidden);
    let h = '<div class="lu-head"><h3>' + esc(LU.t('core.lifeTitle')) + '</h3>' +
      '<button type="button" class="lu-x" data-lu="close-panel" aria-label="' + esc(LU.t('core.close')) + '">×</button></div>';
    if (!core.clockSource) h += '<p class="lu-warn">' + esc(LU.t('core.clockMissing')) + '</p>';
    if (cur) h += '<p class="lu-muted">' + esc(LU.t('core.now', { day: cur.gameDay, time: LU.clock.hhmm(cur.minuteOfDay) })) + '</p>';

    // 몸 상태와 그 영향
    h += '<h4>' + esc(LU.t('core.conditions')) + '</h4>';
    if (conds.length) {
      h += '<ul class="lu-conds">' + conds.map((c) =>
        '<li><span class="lu-cond">' + esc(LU.t('cond.' + c.id) + (c.part ? ' (' + LU.t('part.' + c.part) + ')' : '')) + '</span> <span class="lu-muted">' + esc(effectText(c)) + '</span></li>').join('') + '</ul>';
    } else {
      h += '<p class="lu-muted">' + esc(LU.t('core.none')) + '</p>';
    }

    // 시스템 칸 (돈, 일, 학업 …): LU.panel
    h += LU.panel.html(V);

    // 최근 요약
    if (core.history.length) {
      h += '<h4>' + esc(LU.t('core.recent')) + '</h4><div class="lu-history">';
      for (const sum of core.history.slice(0, 7)) {
        h += '<div><b>' + esc(LU.t('core.dayN', { day: sum.day })) + '</b> ' +
          sum.lines.map((l) => '<span class="lu-' + esc(l.level) + '">' + esc(LU.t(l.key, l.vars)) + '</span>').join(' ') + '</div>';
      }
      h += '</div>';
    }

    // 설정 (언어, 개발용 정보는 접어 둔다)
    h += '<h4>' + esc(LU.t('core.settings')) + '</h4>';
    h += '<div class="lu-row">' + esc(LU.t('core.language')) + ': ' +
      LU.i18n.languages().map((l) => '<button type="button" data-lu="lang:' + l + '"' + (l === core.lang ? ' class="lu-on"' : '') + '>' + l.toUpperCase() + '</button>').join(' ') +
      '</div>';
    if (LU.theme) {
      h += '<div class="lu-row"><label><input type="checkbox" data-lu="theme"' + (LU.theme.prefs.theme ? ' checked' : '') + '> ' +
        esc(LU.t('theme.toggle')) + '</label></div>';
    }
    h += '<details class="lu-dev"><summary>' + esc(LU.t('core.devInfo')) + '</summary>' +
      '<p class="lu-muted">' + esc(LU.t('core.clock')) + ': ' + esc(core.clockSource || '-') +
      ' · ' + esc(LU.t('core.settleMs')) + ': ' + core.perf.settleMs + 'ms' +
      ' · ' + esc(LU.t('core.saveSize')) + ': ' + (LU.state.size() / 1024).toFixed(1) + 'KB · v' + esc(LU.version) + '</p>' +
      '<div class="lu-row"><button type="button" data-lu="settle">' + esc(LU.t('core.runSettle')) + '</button></div></details>';
    if (LU.gameVersion) {
      h += '<p class="lu-warn">' + esc(LU.t('core.gameVersionMismatch', { target: LU.TARGET_GAME_VERSION, actual: LU.gameVersion })) + '</p>';
    }
    // 다시 그려도 접힘 상태를 유지
    const wasOpen = panel.querySelector('details.lu-dev') && panel.querySelector('details.lu-dev').open;
    panel.innerHTML = h;
    if (wasOpen) panel.querySelector('details.lu-dev').open = true;
  }

  /* ---------- 3) 밤사이 요약 ---------- */
  function renderSummary() {
    const sum = LU.state.core().summary;
    if (!sum) {
      overlay.style.display = 'none';
      return;
    }
    let h = '<div class="lu-card"><h3>' + esc(LU.t('core.morningSummary', { day: sum.day })) + '</h3><ul>';
    if (sum.days > 1) h += '<li>' + esc(LU.t('core.daysPassed', { days: sum.days })) + '</li>';
    for (const l of sum.lines) h += '<li class="lu-' + esc(l.level) + '">' + esc(LU.t(l.key, l.vars)) + '</li>';
    h += '</ul><button type="button" class="macro-button link-internal" data-lu="close-summary">' + esc(LU.t('core.close')) + '</button></div>';
    overlay.innerHTML = h;
    overlay.style.display = 'flex';
  }

  /* ---------- 공통 ---------- */
  function onAction(ev) {
    const a = ev.target && ev.target.getAttribute && ev.target.getAttribute('data-lu');
    if (!a) return;
    const core = LU.state.core();
    if (a === 'settle') {
      const cur = LU.clock.current();
      LU.settle.run({ day: cur ? cur.gameDay : core.day, days: 1 });
    } else if (a === 'close-summary') core.summary = null;
    else if (a === 'close-panel') open = false;
    else if (a === 'theme') LU.theme.set(ev.target.checked);
    else if (a.indexOf('lang:') === 0) {
      core.lang = a.slice(5);
      core.langChosen = true;
    }
    render();
  }

  function mount() {
    if (panel) return;
    panel = el('div', 'lu-panel');
    overlay = el('div', 'lu-overlay');
    // 사이드바 버튼을 못 붙일 때(사이드바를 접었을 때 등) 쓰는 작은 버튼
    fab = el('button', 'lu-toggle', '♥');
    fab.type = 'button';
    fab.addEventListener('click', () => {
      open = !open;
      render();
    });
    document.body.appendChild(fab);
    document.body.appendChild(panel);
    document.body.appendChild(overlay);
    panel.addEventListener('click', onAction);
    overlay.addEventListener('click', onAction);
    // 원본이 사이드바를 다시 그리면 우리 줄과 버튼을 다시 붙인다
    const bar = document.getElementById('ui-bar') || document.body;
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        try {
          renderSidebar();
          fab.style.display = renderSidebarButton() ? 'none' : 'block';
          if (LU.theme) LU.theme.apply();
          if (LU.mobile) LU.mobile.apply();
        } catch (e) {
          /* 다음 갱신 때 다시 */
        }
      });
    }).observe(bar, { childList: true, subtree: true });
  }

  function render() {
    try {
      mount();
      renderSidebar();
      fab.style.display = renderSidebarButton() ? 'none' : 'block';
      const btn = document.getElementById('lu-life-button');
      if (btn) btn.classList.toggle('lu-on', open);
      panel.style.display = open ? 'block' : 'none';
      if (open) renderPanel();
      renderSummary();
      if (LU.theme) LU.theme.apply();
      if (LU.mobile) LU.mobile.apply();
    } catch (e) {
      console.error('[LU] 화면 그리기 실패', e);
    }
  }

  LU.ui = {
    render,
    isOpen: () => open,
    /** 생활 창 열기·닫기. on을 안 주면 뒤집는다 */
    toggle(on) {
      const next = on == null ? !open : !!on;
      if (next === open) return;
      open = next;
      render();
    },
  };
})(globalThis.LU);
