/* 생활 창의 칸. 시스템이 자기 칸을 등록하면 core/ui.js가 순서대로 그린다.
 *   LU.panel.add({ id, order, icon?, html(V, esc) → string | '' })   icon은 LU.art.icon 이름
 * html은 제목(<h4>)까지 포함한 조각을 돌려준다. 빈 문자열이면 그리지 않는다.
 * DOM 없이 문자열만 만들기 때문에 Node 테스트에서도 부를 수 있다. */
(function (LU) {
  'use strict';
  const sections = [];
  const rows = [];
  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  LU.panel = {
    esc,
    add(sec) {
      if (!sec || !sec.id) throw new Error('[LU] panel id가 필요합니다');
      sections.push(Object.assign({ order: 50 }, sec));
      sections.sort((a, b) => a.order - b.order);
    },
    /** 모든 칸의 HTML */
    html(V) {
      let h = '';
      for (const s of sections) {
        try {
          let part = s.html(V, esc) || '';
          // 칸에 아이콘이 있으면 첫 제목(<h4>) 앞에 붙인다
          if (s.icon && LU.art && part.indexOf('<h4>') === 0) part = '<h4>' + LU.art.icon(s.icon) + part.slice(4);
          h += part;
        } catch (e) {
          console.error('[LU] 생활 창 칸 그리기 실패', s.id, e);
        }
      }
      return h;
    },
    ids: () => sections.map((s) => s.id),
    /** 사이드바 상태 줄(배고픔·목마름·위생 아래). 원본 줄과 같은 모양으로 그린다.
     *   LU.panel.row({ id, order, icon?, get(V) → { label, desc, level(0~6, 원본 색 단계), fill(0~1), title? } | null }) */
    row(r) {
      if (!r || !r.id) throw new Error('[LU] row id가 필요합니다');
      rows.push(Object.assign({ order: 50 }, r));
      rows.sort((a, b) => a.order - b.order);
    },
    /** 지금 그릴 줄 목록 */
    rows(V) {
      const out = [];
      for (const r of rows) {
        try {
          const x = r.get(V);
          if (x) out.push(Object.assign({ id: r.id, icon: r.icon }, x));
        } catch (e) {
          console.error('[LU] 상태 줄 읽기 실패', r.id, e);
        }
      }
      return out;
    },
  };
})(globalThis.LU);
