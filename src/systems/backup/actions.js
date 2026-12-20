/* 인격 백업 동작: 3층 의원(LU Clinic) "의식 백업 상담" 펼침(첫 스캔·다시 뜨기·보관 해지),
 * 부두 뒷골목 시술소(LU Backroom) "백업 조각" 펼침(조각 사기·다시 뜨기). 생활 창 칸. */
(function (LU) {
  'use strict';
  const X = () => LU.backup;
  const st = () => LU.state.sys('backup');
  const money = (p) => LU.game.money(p);
  const PLACE = { clinic: 'LU Clinic', black: 'LU Backroom' };

  let open = null;

  function rows(kind, V, now) {
    const x = X();
    const s = st();
    const on = open === kind;
    const out = [{ id: 'backupOpen', arg: kind, minutes: 0, label: on ? 'backup.close.' + kind : 'backup.open.' + kind }];
    if (!on) return out;
    const R = x.RULE;
    if (kind === 'clinic') out.push({ label: 'backup.desc.clinic', note: true, vars: { fee: money(x.cost('clinic', 'fee')), odds: Math.round(x.legalOdds() * 100), bill: money(Math.round((R.legal.bill * LU.pay.level()) / 100) * 100), vat: R.vat } });
    else out.push({ label: 'backup.desc.black', note: true, vars: { odds: Math.round(R.black.work * 100), bad: Math.round(R.black.bad * 100) } });
    const has = kind === 'clinic' ? s.sub && !s.sub.lapse : !!s.shard;
    if (has) {
      const last = kind === 'clinic' ? s.sub.last : s.shard.last;
      out.push({ label: 'backup.last', note: true, vars: { days: Math.max(0, LU.state.core().day - last) } });
    } else if (kind === 'clinic' && s.sub && s.sub.lapse) {
      out.push({ label: 'backup.lapsedNote', note: true, vars: { days: Math.max(0, s.sub.lapse + R.clinic.grace - LU.state.core().day) } });
    }
    const what = has ? 'resync' : 'scan';
    const a = { id: 'backupDo', arg: kind + ':' + what, minutes: R[kind][what + 'Min'], label: 'backup.act.' + what + '.' + kind, vars: { price: money(x.cost(kind, what)) } };
    const why = x.blocked(kind, what, V, now);
    if (why) a.disabled = why;
    out.push(a);
    if (kind === 'clinic' && s.sub) out.push({ id: 'backupCancel', minutes: 10, label: 'backup.act.cancel' });
    return out;
  }

  LU.actions.register({
    ids: ['backupOpen', 'backupDo', 'backupCancel'],
    available(passage, V, now) {
      if (!X() || !st() || LU.conditions.has('inLab') || LU.conditions.has('undying')) return [];
      if (!LU.conditions.has('cw_port') && !st().sub && !st().shard) return [];
      if (passage === PLACE.clinic) return rows('clinic', V, now);
      if (passage === PLACE.black) return rows('black', V, now);
      return [];
    },
    run(id, arg, V, now) {
      const x = X();
      if (id === 'backupOpen') {
        open = open === arg ? null : arg;
        return null;
      }
      if (id === 'backupCancel') {
        if (!x.cancel()) return null;
        open = null;
        return { key: 'backup.done.cancel' };
      }
      if (id === 'backupDo') {
        const [kind, what] = String(arg || '').split(':');
        if (kind !== 'clinic' && kind !== 'black') return null;
        const r = what === 'resync' ? x.resync(kind, V, now) : x.scan(kind, V, now);
        if (!r) return null;
        open = null;
        return { key: 'backup.done.' + (what === 'resync' ? 'resync' : 'scan') + '.' + kind, vars: { price: money(r.price) } };
      }
      return null;
    },
  });

  LU.panel.add({
    id: 'backup',
    icon: 'chip',
    order: 20.85, // 현상금 사냥 다음
    html(V, esc) {
      const s = st();
      if (!s || (!s.sub && !s.shard && !s.copies)) return '';
      const day = LU.state.core().day;
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const out = [];
      if (s.sub && !s.sub.lapse) out.push(li('green', LU.t('backup.panel.sub'), LU.t('backup.panel.subDesc', { days: day - s.sub.last, pay: Math.max(0, s.sub.paid - day) })));
      if (s.sub && s.sub.lapse) out.push(li('red', LU.t('backup.panel.lapsed'), LU.t('backup.panel.lapsedDesc', { days: Math.max(0, s.sub.lapse + X().RULE.clinic.grace - day) })));
      if (s.shard) out.push(li('', LU.t('backup.panel.shard'), LU.t('backup.panel.shardDesc', { days: day - s.shard.last })));
      if (s.copies) out.push(li('red', LU.t('backup.panel.copies', { n: s.copies }), LU.t('backup.panel.copiesDesc')));
      return '<h4>' + esc(LU.t('backup.title')) + '</h4><ul class="lu-conds">' + out.join('') + '</ul>';
    },
  });
})(globalThis.LU);
