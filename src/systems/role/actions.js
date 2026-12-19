/* 역할과 특기 화면: 생활 창 칸(주 역할·등급·특기, 다른 역할 경험)과 사이드바 줄. 동작 링크는 없다. */
(function (LU) {
  'use strict';
  const R = () => LU.role;
  const st = () => LU.state.sys('role');

  LU.panel.row({
    id: 'role',
    icon: 'idcard',
    order: 30.5,
    get() {
      const s = st();
      if (!s || !s.main) return null;
      const k = R().rankOf(s.main);
      return { label: LU.t('role.label'), desc: LU.t('role.row', { role: LU.t('role.name.' + s.main), rank: k }), level: 0, fill: k / R().RULE.max };
    },
  });

  LU.panel.add({
    id: 'role',
    icon: 'idcard',
    order: 30.5, // 일 다음, 특수부대 앞
    html(V, esc) {
      const s = st();
      if (!s || LU.state.core().day == null) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const rows = [];
      if (s.main) {
        const k = R().rankOf(s.main);
        const next = R().nextAt(s.main);
        rows.push(li('green', LU.t('role.panel.main', { role: LU.t('role.name.' + s.main), rank: k }), LU.t('role.panel.skill', { skill: LU.t('role.skill.' + s.main) })));
        rows.push('<li><span class="lu-muted">' + esc(LU.t('role.panel.desc.' + s.main) + ' ' + (next == null ? LU.t('role.panel.top') : LU.t('role.panel.next', { left: Math.ceil(next - s.xp[s.main]) }))) + '</span></li>');
      }
      const others = R().ROLES.filter((r) => r !== s.main && s.xp[r] > 0).sort((a, b) => s.xp[b] - s.xp[a]);
      if (others.length) rows.push(li('', LU.t('role.panel.others'), others.slice(0, 4).map((r) => LU.t('role.panel.other', { role: LU.t('role.name.' + r), rank: R().rankOf(r) })).join(', ')));
      if (!rows.length) return '';
      return '<h4>' + esc(LU.t('role.title')) + '</h4><ul class="lu-conds">' + rows.join('') + '</ul>';
    },
  });
})(globalThis.LU);
