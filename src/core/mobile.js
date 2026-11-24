/* 모바일 화면 틀 (html.lu-mobile). 화면 다듬기가 켜져 있고 폭이 800px 이하일 때만.
 *   위 상태바: 시각·요일, 날씨·기온, 돈 / 신경 쓸 상태 칩(원본 사이드바 줄을 그대로 읽음). 칩을 누르면 캐릭터 서랍
 *   아래 탭: 생활(모드 창) · 캐릭터(원본 사이드바를 서랍으로) · 특성 · 사회 · 저장 · 더보기(나머지 원본 버튼, 모드 관리)
 * ModLoader 관리 화면(ModLoaderGui)을 여는 왼쪽 아래 버튼(#startBannerModLoaderGui, 첫 화면에만 보임)은 탭을 가리므로
 * 숨기고 더보기의 "모드 관리"가 대신 누른다. 관리 창(iframe#MyConfig)은 화면 전체로 띄운다.
 * 원본 버튼은 새로 만들지 않고 원본 사이드바의 버튼을 대신 눌러 준다. 순서(위치)로 찾으니 번역 모드와 부딪히지 않는다.
 * 원본 사이드바 버튼 순서(0.5.12.13): 특성, 사회, 성향, 일지, 능력치, 업적, (치트), 옵션, 저장 */
(function (LU) {
  'use strict';

  const OK = ['green', 'teal'];
  const COLORS = ['green', 'teal', 'lblue', 'blue', 'purple', 'pink', 'red'];

  /** 원본 날씨 이름 → 번역 키. 눈이 오는 중이면 비 대신 눈 */
  function weatherKey(name, isSnow) {
    if (!name) return null;
    if (isSnow && /Precipitation|storm/i.test(name)) return 'weather.snow.' + name;
    return 'weather.' + name;
  }

  /** 사이드바 상태 줄 "이름: 설명" + 색 → 칩. 괜찮은 줄(초록·청록)은 빼고, 나쁜 순서로 */
  function chipsFrom(rows) {
    return rows
      .filter((r) => r.label && r.color && !OK.includes(r.color))
      .map((r) => ({ label: LU.theme ? LU.theme._shortName(r.label) : r.label, full: r.label + ': ' + r.desc, color: r.color, icon: r.icon || null }))
      .sort((a, b) => COLORS.indexOf(b.color) - COLORS.indexOf(a.color));
  }

  /** 상태바 얼굴로 자를 곳(사이드바 그림 256×256 안). 얼굴 초상이 있는 그림 모드면 초상을 자른다 */
  const CROPS = { vanilla: { x: 84, y: 22, size: 72 }, closeup: { x: 152, y: 28, size: 80 } };
  const CLOSEUP_MODS = ['LifeUnbound-Art'];
  function faceCrop(mods) {
    return (mods || []).some((m) => CLOSEUP_MODS.includes(m)) ? CROPS.closeup : CROPS.vanilla;
  }
  let modNames = null;
  function artMods() {
    if (modNames) return modNames;
    try {
      modNames = typeof modUtils !== 'undefined' && modUtils.getModListName ? modUtils.getModListName() : [];
    } catch (e) {
      modNames = [];
    }
    return modNames;
  }

  if (typeof document === 'undefined') {
    LU.mobile = { weatherKey, chipsFrom, faceCrop, CROPS, apply() {} };
    return;
  }

  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const mq = typeof matchMedia === 'function' ? matchMedia('(max-width: 800px)') : null;
  let hud, nav, sheet, back;
  let sheetOpen = false;

  /** ModLoader 관리 화면을 여닫는 원본 버튼. 숨겨 둬도 click()은 듣는다 */
  function modLoaderButton() {
    return document.getElementById('startBannerModLoaderGui');
  }

  /** 관리 창은 열 때마다 새 iframe으로 만들어진다. 안쪽 둥근 버튼·칸을 네모로, 글 칸은 화면 폭 안으로 */
  const SQUARE = '*, *::before, *::after { border-radius: 0 !important; } textarea, input[type="text"] { max-width: 100%; box-sizing: border-box; }';
  function squareFrame(frame) {
    try {
      const doc = frame.contentDocument;
      if (!doc || !doc.head || doc.getElementById('lu-square')) return;
      const st = doc.createElement('style');
      st.id = 'lu-square';
      st.textContent = SQUARE;
      doc.head.appendChild(st);
    } catch (e) {
      /* 다른 출처면 못 건드림 */
    }
  }
  function watchModLoader() {
    new MutationObserver((recs) => {
      for (const r of recs)
        for (const n of r.addedNodes)
          if (n.nodeType === 1 && n.tagName === 'IFRAME' && n.id === 'MyConfig') {
            n.addEventListener('load', () => squareFrame(n));
            squareFrame(n);
          }
    }).observe(document.body, { childList: true });
  }

  function uiBar() {
    return typeof UIBar !== 'undefined' ? UIBar : null;
  }
  function drawerOpen() {
    const bar = document.getElementById('ui-bar');
    return !!bar && !bar.classList.contains('stowed');
  }
  function setDrawer(on) {
    const U = uiBar();
    if (!U) return;
    if (on) U.unstow();
    else U.stow();
    sync();
  }

  /** 원본 사이드바 버튼(모드 버튼 제외)을 순서대로 */
  function originalButtons() {
    const box = document.getElementById('overlayButtons');
    if (!box) return [];
    return [...box.querySelectorAll('button')].filter((b) => !b.id || b.id.indexOf('lu-') !== 0);
  }

  function readRows() {
    const meters = document.getElementById('statmeters');
    if (!meters) return [];
    const rows = [...meters.children].filter((r) => r.id !== 'lu-needs');
    const needs = document.getElementById('lu-needs');
    if (needs) rows.push(...needs.children);
    return rows.map((r) => {
      const span = r.querySelector('span[class]');
      const text = (r.firstElementChild || r).textContent || '';
      const i = text.indexOf(':');
      return {
        label: i > 0 ? text.slice(0, i).trim() : '',
        desc: span ? span.textContent.trim() : '',
        color: span ? COLORS.find((c) => span.classList.contains(c)) || null : null,
        icon: (r.dataset && r.dataset.luIcon) || null,
      };
    });
  }

  function renderHud() {
    const V = typeof State !== 'undefined' ? State.variables : null;
    const cur = LU.clock.current();
    let top = '';
    if (cur) {
      top += '<span class="lu-clock">' + LU.clock.hhmm(cur.minuteOfDay) + '</span>';
      try {
        top += '<span>' + esc(LU.t('weekday.' + Time.weekDay)) + '</span>';
      } catch (e) {
        /* 요일 없음 */
      }
      try {
        const k = weatherKey(Weather.name, Weather.isSnow);
        if (k) top += '<span>' + esc(LU.t(k)) + ' ' + Math.round(Weather.temperature) + '°</span>';
      } catch (e) {
        /* 날씨 없음 */
      }
    }
    top += '<span class="lu-grow"></span>';
    if (V && typeof V.money === 'number') top += '<span class="gold">' + esc(LU.game.money(V.money)) + '</span>';
    const chips = chipsFrom(readRows());
    const list = chips.length
      ? chips.map((c) => '<span class="lu-chip-s ' + c.color + '" title="' + esc(c.full) + '">' + ((c.icon && LU.art && LU.art.icon(c.icon)) || '<i></i>') + esc(c.label) + '</span>').join('')
      : '<span class="lu-chip-s green"><i></i>' + esc(LU.t('mobile.allOk')) + '</span>';
    const html = '<div class="lu-hud-top">' + top + '</div><div class="lu-chips" data-lu-m="drawer">' + list + '</div>';
    if (!hudBody) {
      face = document.createElement('canvas');
      face.className = 'lu-face';
      face.width = FACE.size;
      face.height = FACE.size;
      face.setAttribute('data-lu-m', 'drawer');
      hudBody = document.createElement('div');
      hudBody.className = 'lu-hud-body';
      hud.appendChild(face);
      hud.appendChild(hudBody);
    }
    if (hudBody._luHtml !== html) {
      hudBody.innerHTML = html;
      hudBody._luHtml = html;
      document.documentElement.style.setProperty('--lu-hud-h', hud.offsetHeight + 'px');
    }
    drawFace();
  }

  /* 상태바 얼굴: 원본 사이드바 캐릭터 그림(256×256)의 머리 부분을 잘라 그린다.
   * 그림 모드(LifeUnbound-Art, Goose)가 있으면 오른쪽 위 얼굴 초상을 자른다.
   * 원본 그림은 그림 파일을 다 읽은 뒤에 그려지므로 조금 뒤에 한 번 더 그린다. */
  const FACE = { size: 72 };
  let face, hudBody, faceTimer;
  function drawFace() {
    if (!face) return;
    const src = document.querySelector('#img canvas.mainCanvas');
    const ctx = face.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, FACE.size, FACE.size);
    if (src && src.width) {
      const r = faceCrop(artMods());
      ctx.imageSmoothingEnabled = false;
      try {
        ctx.drawImage(src, r.x, r.y, r.size, r.size, 0, 0, FACE.size, FACE.size);
      } catch (e) {
        /* 그림을 못 읽으면 빈칸 */
      }
    }
    clearTimeout(faceTimer);
    if (!face._luRetry) {
      face._luRetry = true;
      faceTimer = setTimeout(() => {
        face._luRetry = false;
        drawFace();
      }, 1200);
    } else face._luRetry = false;
  }

  /* 선택지 앞 원본 아이콘을 버튼 안으로 옮긴다(그림만 옮기고 링크 동작은 그대로) */
  function iconsIntoChoices() {
    const pass = document.getElementById('passages');
    if (!pass) return;
    for (const a of pass.querySelectorAll('a.lu-choice:not(.lu-has-ico)')) {
      a.classList.add('lu-has-ico');
      let n = a.previousSibling;
      const icons = [];
      while (n) {
        if (n.nodeType === 3 && !n.textContent.trim()) n = n.previousSibling;
        else if (n.nodeType === 1 && ((n.tagName === 'IMG' && n.classList.contains('icon')) || (n.tagName === 'SPAN' && !n.textContent.trim() && n.querySelector('img.icon')))) {
          icons.unshift(n);
          n = n.previousSibling;
        } else break;
      }
      if (!icons.length) continue;
      const box = document.createElement('span');
      box.className = 'lu-ico';
      for (const i of icons) box.appendChild(i);
      a.insertBefore(box, a.firstChild);
    }
  }

  const TABS = [
    { id: 'life', icon: 'heart', key: 'core.lifeButton' },
    { id: 'drawer', icon: 'person', key: 'mobile.character' },
    { id: 'btn:0', icon: 'star', orig: 0 },
    { id: 'btn:1', icon: 'people', orig: 1 },
    { id: 'save', icon: 'save', key: 'mobile.save' },
    { id: 'more', icon: 'more', key: 'mobile.more' },
  ];

  function renderNav() {
    const btns = originalButtons();
    const panelOn = LU.ui && LU.ui.isOpen();
    const html = TABS.map((t) => {
      const label = t.key ? LU.t(t.key) : btns[t.orig] ? btns[t.orig].textContent.trim() : '';
      const on = (t.id === 'life' && panelOn) || (t.id === 'drawer' && drawerOpen()) || (t.id === 'more' && sheetOpen);
      return '<button type="button" data-lu-m="' + t.id + '"' + (on ? ' class="lu-on"' : '') + '><b>' + LU.art.icon(t.icon) + '</b>' + esc(label) + '</button>';
    }).join('');
    if (nav._luHtml !== html) {
      nav.innerHTML = html;
      nav._luHtml = html;
    }
  }

  function renderSheet() {
    sheet.style.display = sheetOpen ? 'block' : 'none';
    if (!sheetOpen) return;
    // 특성·사회·저장은 탭에 있으니 나머지(성향, 일지, 능력치, 업적, 옵션…)만
    const btns = originalButtons();
    let h = '<div class="lu-head"><h3>' + esc(LU.t('mobile.more')) + '</h3>' +
      '<button type="button" class="lu-x" data-lu-m="close">×</button></div>';
    btns.forEach((b, i) => {
      if (i < 2 || i === btns.length - 1) return;
      h += '<button type="button" class="lu-menu-item" data-lu-m="btn:' + i + '">' + esc(b.textContent.trim()) + '</button>';
    });
    if (modLoaderButton()) h += '<button type="button" class="lu-menu-item" data-lu-m="modloader">' + esc(LU.t('mobile.modManager')) + '</button>';
    sheet.innerHTML = h;
  }

  function sync() {
    if (!hud) return;
    renderHud();
    renderNav();
    renderSheet();
    const panelOn = LU.ui && LU.ui.isOpen();
    back.classList.toggle('lu-open', drawerOpen() || sheetOpen || !!panelOn);
  }

  function onTap(ev) {
    const t = ev.target.closest && ev.target.closest('[data-lu-m]');
    if (!t) return;
    const a = t.getAttribute('data-lu-m');
    const wasSheet = sheetOpen;
    sheetOpen = false;
    if (a === 'life') {
      if (drawerOpen()) setDrawer(false);
      LU.ui.toggle();
    } else if (a === 'drawer') {
      LU.ui.toggle(false);
      setDrawer(!drawerOpen());
    } else if (a === 'more') {
      LU.ui.toggle(false);
      if (drawerOpen()) setDrawer(false);
      sheetOpen = !wasSheet;
    } else if (a === 'modloader') {
      closeAll();
      const b = modLoaderButton();
      if (b) b.click();
    } else if (a === 'save') {
      // 원본 사이드바의 마지막 버튼이 저장
      closeAll();
      const all = originalButtons();
      if (all.length) all[all.length - 1].click();
    } else if (a.indexOf('btn:') === 0) {
      closeAll();
      const b = originalButtons()[+a.slice(4)];
      if (b) b.click();
    }
    sync();
  }

  function closeAll() {
    sheetOpen = false;
    if (LU.ui) LU.ui.toggle(false);
    if (drawerOpen()) setDrawer(false);
  }

  /* ---------- 전투 화면 ----------
   * 원본 전투(기본 "Radio" 조작)는 부위마다 라디오 버튼을 " | "로 이어 붙여서 좁은 화면에서 읽기 어렵다.
   * 구분선 글자만 지우고(나머지는 CSS로 칩 모양) 아래 "다음"·"전투 메뉴"를 탭 자리에 크게 둔다. */
  const PIPE = /^[\s\u00a0]*\|[\s\u00a0]*$/;
  function decorateCombat() {
    const list = document.querySelector('#passages #listContainer');
    document.documentElement.classList.toggle('lu-combat', !!list);
    if (!list) return;
    const roots = [list, document.getElementById('replaceAction')].filter(Boolean);
    for (const root of roots) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const dead = [];
      for (let n = walker.nextNode(); n; n = walker.nextNode()) if (PIPE.test(n.textContent)) dead.push(n);
      for (const n of dead) n.remove();
    }
  }

  function mount() {
    if (hud) return;
    hud = document.createElement('div');
    hud.className = 'lu-hud';
    nav = document.createElement('nav');
    nav.className = 'lu-nav';
    sheet = document.createElement('div');
    sheet.className = 'lu-sheet';
    back = document.createElement('div');
    back.className = 'lu-sheet-back';
    for (const e of [back, hud, nav, sheet]) {
      document.body.appendChild(e);
      e.addEventListener('click', onTap);
    }
    back.addEventListener('click', () => {
      closeAll();
      sync();
    });
    if (mq && mq.addEventListener) mq.addEventListener('change', apply);
    watchModLoader();
    // 전투 중 행동 종류를 바꾸면(대체·순종·반항) 원본이 패시지 이동 없이 목록을 다시 그린다
    const story = document.getElementById('story') || document.body;
    let queued = false;
    new MutationObserver(() => {
      if (queued || !document.documentElement.classList.contains('lu-mobile')) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        try {
          decorateCombat();
        } catch (e) {
          /* 다음 갱신 때 다시 */
        }
      });
    }).observe(story, { childList: true, subtree: true });
  }

  function apply() {
    const on = !!(LU.theme && LU.theme.prefs.theme && mq && mq.matches);
    const root = document.documentElement;
    const was = root.classList.contains('lu-mobile');
    root.classList.toggle('lu-mobile', on);
    if (!on) {
      if (back) back.classList.remove('lu-open');
      root.classList.remove('lu-combat');
      return;
    }
    try {
      mount();
      // 모바일 틀로 처음 바뀔 때는 서랍을 닫아 둔다
      if (!was && drawerOpen()) setDrawer(false);
      decorateCombat();
      iconsIntoChoices();
      sync();
    } catch (e) {
      console.error('[LU] 모바일 화면 실패', e);
    }
  }

  // 다른 패시지로 넘어가면 열려 있던 서랍·시트를 닫는다
  LU.events.on('passage:end', () => {
    if (hud && document.documentElement.classList.contains('lu-mobile')) {
      sheetOpen = false;
      if (drawerOpen()) setDrawer(false);
    }
  });

  LU.mobile = { weatherKey, chipsFrom, faceCrop, CROPS, apply, closeAll };
})(globalThis.LU);
