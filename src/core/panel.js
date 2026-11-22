/* 생활 창의 칸. 시스템이 자기 칸을 등록하면 core/ui.js가 순서대로 그린다.
 *   LU.panel.add({ id, order, html(V, esc) → string | '' })
 * html은 제목(<h4>)까지 포함한 조각을 돌려준다. 빈 문자열이면 그리지 않는다.
 * DOM 없이 문자열만 만들기 때문에 Node 테스트에서도 부를 수 있다. */
(function (LU) {
  'use strict';
  const sections = [];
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
          h += s.html(V, esc) || '';
        } catch (e) {
          console.error('[LU] 생활 창 칸 그리기 실패', s.id, e);
        }
      }
      return h;
    },
    ids: () => sections.map((s) => s.id),
  };
})(globalThis.LU);
