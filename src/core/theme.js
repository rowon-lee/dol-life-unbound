/* 원본 화면 다듬기 (html.lu-theme). 원본 파일은 고치지 않고 그려진 화면에만 손댄다.
 *   - 문단 끝 선택지 링크를 버튼 모양(a.lu-choice)으로, 걸리는 시간 "(0:01)"은 배지로
 *   - 모바일 상태 줄의 한 글자 이름을 두 글자로, 배고픔·목마름·위생 칸 추가
 *   - 사이드바 상태 줄 접기(접으면 신경 쓸 줄만 남김)
 * 켜고 끄기는 기기별 설정(localStorage 'lu.theme', 기본 켬). 세이브에는 넣지 않는다. */
(function (LU) {
  'use strict';
  const COLORS = ['green', 'teal', 'lblue', 'blue', 'purple', 'pink', 'red'];
  const OK = ['green', 'teal'];

  function load(key, def) {
    try {
      const v = localStorage.getItem(key);
      return v == null ? def : v === '1';
    } catch (e) {
      return def;
    }
  }
  function save(key, on) {
    try {
      localStorage.setItem(key, on ? '1' : '0');
    } catch (e) {
      /* 저장 못 해도 이번 화면에는 적용 */
    }
  }

  const prefs = { theme: load('lu.theme', true), folded: load('lu.statsFolded', false) };

  /** 모바일 상태 줄 이름: 원본(번역된) 이름 → 두 글자. 없으면 앞 두 글자 */
  const SHORT = { 고통: '고통', 흥분: '흥분', 피로: '피로', 스트레스: '스트', 트라우마: '트마', 통제력: '통제', 매력: '매력', 배고픔: '허기', 목마름: '갈증' };
  function shortName(label) {
    label = String(label).trim();
    return SHORT[label] || label.slice(0, 2);
  }

  /** 링크가 문단 끝 선택지인지: 앞쪽(아이콘·공백 제외)이 줄의 시작이면 선택지 */
  function isChoice(a) {
    let n = a.previousSibling;
    while (n) {
      if (n.nodeType === 3 && !n.textContent.trim()) n = n.previousSibling;
      else if (n.nodeType === 1 && (n.tagName === 'IMG' || (n.tagName === 'SPAN' && !n.textContent.trim() && n.querySelector('img')))) n = n.previousSibling;
      else break;
    }
    if (!n) {
      const p = a.parentElement;
      return !!p && (p.classList.contains('passage') || /^(DIV|P|LI|TD)$/.test(p.tagName));
    }
    return n.nodeType === 1 && (n.tagName === 'BR' || /^(DIV|P|UL|OL|TABLE|HR)$/.test(n.tagName));
  }

  const TIME_RE = /\s*\((\d{1,2}:\d{2})\)\s*$/;
  function decorateLinks(root) {
    for (const a of root.querySelectorAll('a.link-internal')) {
      if (a.classList.contains('lu-choice') || a.closest('.lu-actions-off')) continue;
      if (!isChoice(a)) continue;
      a.classList.add('lu-choice');
      // 마지막 글자 덩어리의 "(0:01)"을 배지로
      const last = a.lastChild;
      if (last && last.nodeType === 3) {
        const m = last.textContent.match(TIME_RE);
        if (m) {
          last.textContent = last.textContent.replace(TIME_RE, '');
          const t = document.createElement('span');
          t.className = 'lu-time';
          t.textContent = m[1];
          a.appendChild(t);
        }
      }
    }
  }

  function needStats(V) {
    if (!V || !LU.survival || !LU.clock.current()) return '';
    return ['hunger', 'thirst', 'hygiene']
      .map((k) => {
        const val = LU.game.get(k, V);
        const lv = LU.survival.level(val);
        return '<div class="stat ' + COLORS[lv] + ' lu-stat"><mouse class="tooltip-centertop lu-short">' +
          LU.t('mobile.' + k) + '<span>' + LU.t('survival.' + k) + ': ' + LU.t('need.' + k + '.' + lv) + '</span></mouse></div>';
      })
      .join('');
  }

  function decorateMobile() {
    const box = document.getElementById('mobileStats');
    if (!box) return;
    for (const m of box.querySelectorAll('.stat:not(.lu-stat) > mouse')) {
      if (m.classList.contains('lu-short')) continue;
      const tip = m.querySelector('span');
      const first = m.firstChild;
      if (!tip || !first || first.nodeType !== 3) continue;
      const label = tip.textContent.split(':')[0];
      if (!/[가-힣]/.test(label)) continue; // 영어일 때는 원본 그대로
      first.textContent = shortName(label);
      m.classList.add('lu-short');
    }
    const html = needStats(typeof State !== 'undefined' ? State.variables : null);
    let mine = box.querySelector('.lu-needs-m');
    if (!mine) {
      mine = document.createElement('div');
      mine.className = 'lu-needs-m';
      mine.style.display = 'contents';
      box.appendChild(mine);
    }
    if (mine._luHtml !== html) {
      mine.innerHTML = html;
      mine._luHtml = html;
    }
  }

  function decorateFold() {
    const meters = document.getElementById('statmeters');
    if (!meters) return;
    let btn = meters.previousElementSibling;
    if (!btn || !btn.classList.contains('lu-fold')) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'lu-fold';
      btn.addEventListener('click', () => {
        prefs.folded = !prefs.folded;
        save('lu.statsFolded', prefs.folded);
        decorateFold();
      });
      meters.parentNode.insertBefore(btn, meters);
    }
    const label = prefs.folded ? '▸ ' + LU.t('theme.showAll') : '▾ ' + LU.t('theme.onlyIssues');
    if (btn.textContent !== label) btn.textContent = label;
    meters.classList.toggle('lu-folded', prefs.folded);
    // 각 줄이 괜찮은지(초록·청록) 표시. 원본 줄은 #statmeters 바로 아래, 모드 줄은 #lu-needs 아래
    const rows = [...meters.children].filter((r) => r.id !== 'lu-needs');
    const needs = document.getElementById('lu-needs');
    if (needs) rows.push(...needs.children);
    for (const r of rows) {
      const span = r.querySelector('span[class]');
      const ok = !!span && OK.some((c) => span.classList.contains(c));
      r.classList.toggle('lu-ok', ok);
    }
  }

  function apply() {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle('lu-theme', prefs.theme);
    if (!prefs.theme) return;
    try {
      const pass = document.getElementById('passages');
      if (pass) decorateLinks(pass);
      decorateMobile();
      decorateFold();
    } catch (e) {
      console.error('[LU] 화면 다듬기 실패', e);
    }
  }

  LU.theme = {
    prefs,
    apply,
    set(on) {
      prefs.theme = !!on;
      save('lu.theme', prefs.theme);
      apply();
    },
    _isChoice: isChoice,
    _shortName: shortName,
  };
})(globalThis.LU);
