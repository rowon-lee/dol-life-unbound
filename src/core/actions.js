/* 원본 패시지 아래에 붙는 동작 링크(먹기, 사기 등)의 공통 틀.
 * 원본 패시지를 고치지 않고 SugarCube의 :passagerender 때 링크를 덧붙인다.
 * 위치는 패시지 이름(코드)으로만 찾으므로 번역 모드와 충돌하지 않는다.
 * 링크는 원본 방식 그대로 <<pass N>>로 시간을 흘린다.
 *
 * 시스템은 동작 묶음을 등록한다:
 *   LU.actions.register({
 *     ids: ['meal', ...],
 *     requires?: { 'Office Lobby': 'High Street' },   // 이 패시지에서는 이 링크가 보일 때만 붙인다
 *                (함수면 requires(passage, content) → 붙일지. 거리처럼 패시지마다 확인할 링크가 다를 때)
 *     available(passage, V, now) → [{ id, arg?, minutes, label, vars?, wiki?, disabled?, to?, last?, note? }],
 *     run(id, arg, V, now) → { key, vars?, more? } | null,   // 결과 문장 키(more: 덧붙는 줄 [{ key, vars }]), 실패면 null
 *   })
 *   to: 다른 패시지로 가는 링크(기본은 같은 패시지를 다시 그림). last: 맨 아래(나가기 등).
 *   note: 링크 대신 안내 한 줄(라벨 키). disabled: 링크 대신 흐린 글 + 이유 키(disabledVars: 이유 글의 값).
 *   minutes 0이고 id가 있으면 시간 없이 같은 패시지를 다시 그린다(목록 펼치기 등).
 * requires는 원본 패시지가 이벤트·기절·노출 같은 다른 갈래로 그려졌을 때 링크를 붙이지 않으려는 것이다.
 * 평소 갈래에만 있는 원본 링크(나가는 길)의 대상 패시지 이름으로 확인한다.
 * now = { day(게임 일차), dayIndex, hour, minuteOfDay, weekDay(1~7 = 일~토) }.
 * available/run은 DOM 없이 돌아서 Node 테스트로 검사한다. */
(function (LU) {
  'use strict';
  const providers = [];
  const byId = {};

  /** 지금 시각. 마지막 틱 값이 아니라 원본 변수를 바로 읽는다:
   * 링크를 누르면 원본이 <<pass>>로 시간을 먼저 흘리고 다음 패시지를 그리는데(:passagerender),
   * 모드의 틱(:passageend)은 그 뒤라서 마지막 틱 값은 링크에 걸린 시간만큼 늦다. */
  function nowInfo(V) {
    let cur = null;
    try {
      V = V || (typeof State !== 'undefined' ? State.variables : null);
      cur = V ? LU.clock.readGame(V) : null;
      if (cur) LU.clock.syncWeekDay(cur);
    } catch (e) {
      cur = null;
    }
    cur = cur || LU.clock.current();
    if (!cur) return null;
    return {
      day: cur.gameDay,
      dayIndex: cur.dayIndex,
      hour: Math.floor(cur.minuteOfDay / 60),
      minuteOfDay: cur.minuteOfDay,
      weekDay: LU.clock.weekDay(cur.dayIndex), // 1~7 = 일~토
    };
  }

  /** content(DOM)가 있으면 provider.requires 를 확인한다. Node 테스트에서는 content 없이 부른다 */
  function allowed(p, passage, content) {
    if (typeof p.requires === 'function') return !content || !content.querySelector || !!p.requires(passage, content);
    const need = p.requires && p.requires[passage];
    if (!need || !content || !content.querySelector) return true;
    return !!content.querySelector('[data-passage="' + String(need).replace(/"/g, '\\"') + '"]');
  }

  function available(passage, V, now, content) {
    V = V || State.variables;
    now = now || nowInfo(V);
    if (!now) return [];
    const out = [];
    const tail = [];
    for (const p of providers) {
      if (!allowed(p, passage, content)) continue;
      for (const a of p.available(passage, V, now) || []) (a.last ? tail : out).push(a);
    }
    return out.concat(tail);
  }

  function run(id, arg, V, now) {
    V = V || State.variables;
    now = now || nowInfo(V);
    const p = byId[id];
    if (!p || !now) return null;
    return p.run(id, arg, V, now);
  }

  /** 원본이 노출·기절 같은 상태일 때는 가게·은행 동작을 막는다 */
  function decent(V) {
    if (!V) return false;
    if (typeof V.exposed === 'number' && V.exposed >= 1) return false;
    if (typeof V.stressmax === 'number' && typeof V.stress === 'number' && V.stress >= V.stressmax) return false;
    return true;
  }

  let flash = null; // 다음 화면에 한 번 보여줄 결과 문장

  // "집" 패시지: 고아원 방과 모드 집(주거 시스템이 더한다). 원격 근무·연락 같은 집에서 하는 일이 읽는다
  const homes = ['Bedroom'];

  /** 지금 화면 아래에 알림 줄을 바로 붙인다(:passageend 뒤에 생긴 일: 부상, 응급 청구서 등). DOM이 없으면 아무것도 안 한다 */
  function noteNow(lines, cls) {
    if (typeof document === 'undefined' || !lines || !lines.length) return false;
    const box = document.querySelector('#passages .passage');
    if (!box) return false;
    const d = document.createElement('div');
    d.className = 'lu-actions lu-body-note';
    for (const t of lines) {
      const span = document.createElement('span');
      span.className = 'lu-actions-msg' + (cls ? ' ' + cls : '');
      span.textContent = t;
      d.appendChild(span);
      d.appendChild(document.createElement('br'));
    }
    box.appendChild(d);
    return true;
  }

  /** 화면 본문을 통째로 바꾼다(:passagerender의 ev.content). 원본 창 틀(#customOverlayContainer: 저장·옵션 창)은
   *  패시지 안에 있어서 같이 지우면 저장·특성 버튼이 오류를 낸다. 그 틀만 떼어 두었다가 다시 붙인다 */
  function replaceContent(content, wikiText) {
    const $c = jQuery(content);
    const keep = $c.find('#customOverlayContainer').detach();
    $c.empty().append(jQuery('<div>').wiki(wikiText).contents());
    if (keep.length) $c.append(keep);
  }

  LU.actions = {
    replaceContent,
    register(p) {
      for (const id of p.ids) {
        if (byId[id]) throw new Error('[LU] 동작 id 중복: ' + id);
        byId[id] = p;
      }
      providers.push(p);
    },
    available,
    run,
    nowInfo,
    decent,
    noteNow,
    /** 집 패시지 더하기 */
    addHome(passage) {
      if (homes.indexOf(passage) < 0) homes.push(passage);
    },
    /** 이 패시지가 집인지(고아원 방 또는 모드 집) */
    isHome(passage) {
      return homes.indexOf(passage) >= 0;
    },
    /** 지금 패시지 이름(SugarCube State.passage). 없으면 null */
    passage() {
      try {
        return (typeof State !== 'undefined' && State && State.passage) || null;
      } catch (e) {
        return null;
      }
    },
    /** 링크에서 부른다 */
    click(id, arg) {
      flash = run(id, arg);
    },
  };

  if (typeof document === 'undefined' || typeof jQuery === 'undefined') return;

  const hm = (m) => (m > 0 ? ' (' + Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0') + ')' : '');

  jQuery(document).on(':passagerender', (ev) => {
    try {
      const name = ev.passage && ev.passage.title;
      const acts = available(name, State.variables, null, ev.content);
      const msg = flash;
      flash = null;
      if (!acts.length && !msg) return;
      // 링크 글자는 임시 변수로 넘겨서 따옴표·특수문자 걱정을 없앤다
      State.temporary.luActs = acts.map((a) => ({ text: LU.t(a.label, a.vars) + hm(a.minutes), to: a.to || name }));
      let w = '<div class="lu-actions">';
      if (msg) w += '<span class="lu-actions-msg"><<print LU.t(' + JSON.stringify(msg.key) + ', ' + JSON.stringify(msg.vars || {}) + ')>></span><br>';
      // 결과에 덧붙는 줄(msg.more: [{ key, vars }])
      if (msg && msg.more) for (const m of msg.more) w += '<span class="lu-actions-msg"><<print LU.t(' + JSON.stringify(m.key) + ', ' + JSON.stringify(m.vars || {}) + ')>></span><br>';
      acts.forEach((a, i) => {
        if (a.note) {
          w += '<span class="lu-actions-note"><<print _luActs[' + i + '].text>></span><br>';
          return;
        }
        if (a.disabled) {
          w += '<span class="lu-actions-off"><<print _luActs[' + i + '].text>> · <<print LU.t(' + JSON.stringify(a.disabled) + ', ' + JSON.stringify(a.disabledVars || {}) + ')>></span><br>';
          return;
        }
        const click = a.id ? '<<run LU.actions.click(' + JSON.stringify(a.id) + ', ' + JSON.stringify(a.arg == null ? null : a.arg) + ')>>' : '';
        w += '<<link `_luActs[' + i + '].text` `_luActs[' + i + '].to`>>' + click +
          (a.wiki || '') + (a.minutes > 0 ? '<<pass ' + a.minutes + '>>' : '') + '<</link>><br>';
      });
      w += '</div>';
      jQuery(ev.content).append(jQuery('<div>').wiki(w).children());
    } catch (e) {
      console.error('[LU] 동작 링크 붙이기 실패', e);
    }
  });
})(globalThis.LU);
