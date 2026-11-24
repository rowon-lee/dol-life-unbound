/* 경찰 동작.
 *   검문·잠복·병상·현상금 사냥꾼: 걸리면 다음 화면(전투·노출·기절·모드 장면이 아닐 때)을 경찰 장면으로 바꾼다.
 *     고르는 것: 응한다 · 달아난다 · 찔러준다(검문, 3단계까지). 결과는 LU Scene(law:scene·law:book).
 *   경찰서(Police Station): 수배 단계가 있으면 자수(원본 판결실).
 *   컨테이너 사무실(LU Den): 식구면 은신처에서 3일 숨기. */
(function (LU) {
  'use strict';
  const P = () => LU.police;
  const st = () => LU.state.sys('police');
  const money = (p) => LU.game.money(p);
  const STATION = 'Police Station';
  const DEN = 'LU Den';

  LU.actions.register({
    ids: ['policeSurrender', 'policeHide'],
    requires: { [STATION]: 'Barb Street' },
    available(passage, V) {
      const p = P();
      if (!p || !st() || !LU.actions.decent(V)) return [];
      const l = p.level();
      if (l <= 0) return [];
      if (passage === STATION && !LU.conditions.has('wanted')) return [{ id: 'policeSurrender', minutes: 60, label: 'police.surrender', vars: { level: l }, to: 'Police Cell', wiki: '<<endevent>>' }];
      if (passage === DEN && LU.conditions.has('crewMember') && !LU.conditions.has('crewMarked')) {
        const price = p.hidePrice();
        const a = { id: 'policeHide', minutes: 0, label: 'police.hide', vars: { amount: money(price), days: p.RULE.hide.days }, to: DEN, wiki: '<<pass ' + p.RULE.hide.days * 1440 + '>>' };
        if (LU.game.get('money', V) < price) a.disabled = 'police.why.cash';
        return [a];
      }
      return [];
    },
    run(id, arg, V) {
      if (id === 'policeSurrender') {
        LU.events.emit('police:surrendered', {});
        return null; // 판결실에 들어가면 처리된다
      }
      if (id === 'policeHide') {
        const r = P().hide(V);
        return r ? { key: 'police.done.hide', vars: { amount: money(r.price) } } : null;
      }
      return null;
    },
  });

  /* ---------- 경찰 장면 ---------- */
  /** 바뀐 화면 본문 */
  function stopText(kind, V) {
    const p = P();
    const s = st();
    const vars = { level: p.level(), bounty: money(s.bounty || 0) };
    const lines = [LU.t('police.text.' + kind, vars)];
    if (kind === 'stop' && p.level() >= 3 && s.poster) lines.push(LU.t(p.likeness(V) >= 0.7 ? 'police.text.posterSame' : 'police.text.posterOff'));
    return lines.join('<br><br>');
  }

  if (typeof document !== 'undefined' && typeof jQuery !== 'undefined') {
    // 동작 링크(core/actions.js)가 붙은 뒤에 돈다: 화면을 통째로 바꾼다
    jQuery(document).on(':passagerender', (ev) => {
      try {
        if (LU.state.core().lastStamp == null || !st()) return;
        const name = ev.passage && ev.passage.title;
        const V = State.variables;
        const kind = P().takeover(name, V, LU.actions.nowInfo(V));
        if (!kind) return;
        P().begin(kind);
        const opts = P().options(kind, V);
        State.temporary.luPolice = opts.map((o) => ({ label: LU.t(o.label, o.vars), arg: o.arg, why: o.disabled ? LU.t(o.disabled) : '' }));
        State.temporary.luPoliceBack = name;
        let w = '<span class="lu-place"><<print LU.t("police.scene.title")>></span><br><br><<print LU.police.stopText(' + JSON.stringify(kind) + ')>><br><br><div class="lu-actions">';
        opts.forEach((o, i) => {
          if (o.disabled) w += '<span class="lu-muted"><<print _luPolice[' + i + '].label + " · " + _luPolice[' + i + '].why>></span><br>';
          else w += '<<link `_luPolice[' + i + '].label` "LU Scene">><<run LU.police.choose(_luPolice[' + i + '].arg, null, _luPoliceBack)>><</link>><br>';
        });
        w += '</div>';
        jQuery(ev.content).empty().append(jQuery('<div>').wiki(w).contents());
      } catch (e) {
        console.error('[LU] 경찰 장면 실패', e);
      }
    });
  }

  /* ---------- 화면 ---------- */
  LU.panel.row({
    id: 'police',
    icon: 'siren',
    order: 41,
    get() {
      const s = st();
      if (!s || LU.state.core().day == null) return null;
      const l = P().level();
      if (l <= 0) return null;
      const key = s.bounty ? 'police.row.bounty' : s.stake ? 'police.row.stake' : 'police.row.' + l;
      return { label: LU.t('police.label'), desc: LU.t(key, { amount: money(s.bounty || 0) }), level: Math.min(6, l + 1), fill: l / 5 };
    },
  });

  LU.panel.add({
    id: 'police',
    icon: 'siren',
    order: 16.2, // 법 다음
    html(V, esc) {
      const s = st();
      const d = LU.state.core().day;
      if (!s || d == null) return '';
      const l = P().level();
      if (l <= 0 && !s.fled && !s.stops) return '';
      let h = '<h4>' + esc(LU.t('police.title')) + '</h4><ul class="lu-conds">';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      h += li(l >= 3 ? 'red' : '', LU.t('police.panelLevel', { level: l }), LU.t('police.lvl.' + l));
      if (s.poster) h += li('red', LU.t('police.panelPoster'), LU.t('police.panelPosterDesc', { pct: Math.round(P().likeness(V) * 100) }));
      if (s.stake) h += li('red', LU.t('police.panelStake'), LU.t('police.panelStakeDesc', { days: Math.max(0, s.stake.until - d) }));
      if (s.bounty) h += li('red', LU.t('police.panelBounty', { amount: money(s.bounty) }), LU.t('police.panelBountyDesc'));
      if (l > 0) h += li('', LU.t('police.panelCool'), LU.t('police.panelCoolDesc', { days: P().RULE.tau[l] }));
      if (s.stops || s.fled) h += li('', LU.t('police.panelHistory'), LU.t('police.panelHistoryDesc', { stops: s.stops, fled: s.fled }));
      return h + '</ul>';
    },
  });

  LU.police.stopText = stopText;
})(globalThis.LU);
