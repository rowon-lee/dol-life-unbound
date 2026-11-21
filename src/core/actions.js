/* 원본 패시지 아래에 붙는 동작 링크(먹기, 사기 등)의 공통 틀.
 * 원본 패시지를 고치지 않고 SugarCube의 :passagerender 때 링크를 덧붙인다.
 * 위치는 패시지 이름(코드)으로만 찾으므로 번역 모드와 충돌하지 않는다.
 * 링크는 원본 방식 그대로 <<pass N>>로 시간을 흘린다.
 *
 * 시스템은 동작 묶음을 등록한다:
 *   LU.actions.register({
 *     ids: ['meal', ...],
 *     available(passage, V, now) → [{ id, arg?, minutes, label, vars?, wiki?, disabled? }],
 *     run(id, arg, V, now) → { key, vars? } | null,   // 결과 문장 키, 실패면 null
 *   })
 * now = { day(게임 일차), hour }. available/run은 DOM 없이 돌아서 Node 테스트로 검사한다. */
(function (LU) {
  'use strict';
  const providers = [];
  const byId = {};

  function nowInfo() {
    const cur = LU.clock.current();
    if (!cur) return null;
    return { day: cur.gameDay, hour: Math.floor(cur.minuteOfDay / 60), minuteOfDay: cur.minuteOfDay };
  }

  function available(passage, V, now) {
    now = now || nowInfo();
    if (!now) return [];
    V = V || State.variables;
    const out = [];
    for (const p of providers) {
      for (const a of p.available(passage, V, now) || []) out.push(a);
    }
    return out;
  }

  function run(id, arg, V, now) {
    V = V || State.variables;
    now = now || nowInfo();
    const p = byId[id];
    if (!p || !now) return null;
    return p.run(id, arg, V, now);
  }

  let flash = null; // 다음 화면에 한 번 보여줄 결과 문장

  LU.actions = {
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
    /** 링크에서 부른다 */
    click(id, arg) {
      flash = run(id, arg);
    },
  };

  if (typeof document === 'undefined' || typeof jQuery === 'undefined') return;

  const hm = (m) => '(' + Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0') + ')';

  jQuery(document).on(':passagerender', (ev) => {
    try {
      const name = ev.passage && ev.passage.title;
      const acts = available(name, State.variables);
      const msg = flash;
      flash = null;
      if (!acts.length && !msg) return;
      // 링크 글자는 임시 변수로 넘겨서 따옴표·특수문자 걱정을 없앤다
      State.temporary.luActs = acts.map((a) => ({ text: LU.t(a.label, a.vars) + ' ' + hm(a.minutes), to: name }));
      let w = '<div class="lu-actions">';
      if (msg) w += '<span class="lu-actions-msg"><<print LU.t(' + JSON.stringify(msg.key) + ', ' + JSON.stringify(msg.vars || {}) + ')>></span><br>';
      acts.forEach((a, i) => {
        if (a.disabled) {
          w += '<span class="lu-actions-off"><<print _luActs[' + i + '].text>> · <<print LU.t(' + JSON.stringify(a.disabled) + ')>></span><br>';
          return;
        }
        w += '<<link `_luActs[' + i + '].text` `_luActs[' + i + '].to`>>' +
          '<<run LU.actions.click(' + JSON.stringify(a.id) + ', ' + JSON.stringify(a.arg == null ? null : a.arg) + ')>>' +
          (a.wiki || '') + '<<pass ' + a.minutes + '>><</link>><br>';
      });
      w += '</div>';
      jQuery(ev.content).append(jQuery('<div>').wiki(w).children());
    } catch (e) {
      console.error('[LU] 동작 링크 붙이기 실패', e);
    }
  });
})(globalThis.LU);
