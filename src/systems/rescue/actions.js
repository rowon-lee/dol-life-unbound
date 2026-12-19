/* 응급 구조 동작과 화면.
 *   병원 로비(평일 9~18시): 아르겐트 응급 구조 창구. 가입·바꾸기·정지 풀기·해지.
 *   쓰러진 장면: 치명상(pend)이 있으면 다음 평범한 화면(전투·노출·모드 장면·경찰서·병원 침대가 아닐 때)을 바꾼다.
 *     고른 결과는 LU Scene(law:scene). 죽었으면 그다음부터 모든 화면이 사망 화면이 된다.
 *   생활 창 칸. */
(function (LU) {
  'use strict';

  const R = () => LU.rescue;
  const st = () => LU.state.sys('rescue');
  const today = () => LU.state.core().day;
  const money = (p) => LU.game.money(p);
  const FOYER = 'Hospital Foyer';

  let desk = false; // 창구 목록을 펼쳤는지

  function deskRows(V, now) {
    const s = st();
    const out = [{ label: 'rescue.deskDesc', note: true }];
    if (R().banned()) {
      out.push({ label: 'rescue.banned', note: true, vars: { days: s.ban - today() } });
      return out;
    }
    const closed = !R().deskOpen(now);
    const M = R().RULE.desk.minutes;
    if (s.sub && s.sub.late != null) {
      const fee = R().feeOf(s.sub.tier);
      const a = { id: 'rsPay', minutes: M, label: 'rescue.act.pay', vars: { amount: money(fee) } };
      if (!LU.pay.canPay(fee, V)) a.disabled = 'econ.notEnough';
      out.push(a);
    }
    for (const t of R().TIER_IDS) {
      if (s.sub && s.sub.tier === t) continue;
      const fee = R().feeOf(t);
      const a = { id: 'rsJoin', arg: t, minutes: M, label: s.sub ? 'rescue.act.change' : 'rescue.act.join', vars: { tier: LU.t('rescue.tier.' + t), amount: money(fee) } };
      if (closed) a.disabled = 'rescue.why.closed';
      else if (!LU.pay.canPay(fee, V)) a.disabled = 'econ.notEnough';
      out.push(a);
      out.push({ label: 'rescue.tierDesc.' + t, note: true });
    }
    if (s.sub) out.push({ id: 'rsQuit', minutes: 10, label: 'rescue.act.quit', vars: { tier: LU.t('rescue.tier.' + s.sub.tier) } });
    if (R().surchargeMul() > 1) out.push({ label: 'rescue.surcharge', note: true, vars: { pct: Math.round((R().surchargeMul() - 1) * 100) } });
    return out;
  }

  LU.actions.register({
    ids: ['rsDesk', 'rsJoin', 'rsQuit', 'rsPay'],
    requires: { [FOYER]: 'Hospital front' },
    available(passage, V, now) {
      const s = st();
      if (!s || passage !== FOYER || !LU.actions.decent(V) || LU.conditions.has('inLab')) return [];
      const out = [{ id: 'rsDesk', minutes: 0, label: desk ? 'rescue.act.deskClose' : 'rescue.act.desk' }];
      return desk ? out.concat(deskRows(V, now)) : out;
    },
    run(id, arg, V) {
      if (id === 'rsDesk') {
        desk = !desk;
        return null;
      }
      if (id === 'rsJoin') {
        const r = R().join(arg, V);
        return r ? { key: 'rescue.done.join', vars: { tier: LU.t('rescue.tier.' + r.tier), amount: money(r.fee) } } : null;
      }
      if (id === 'rsPay') {
        const r = R().payLate(V);
        return r ? { key: 'rescue.done.pay', vars: { amount: money(r.fee) } } : null;
      }
      if (id === 'rsQuit') {
        const r = R().quit();
        return r ? { key: 'rescue.done.quit', vars: { tier: LU.t('rescue.tier.' + r.tier) } } : null;
      }
      return null;
    },
  });

  /* ---------- 쓰러진 장면 ---------- */
  const SKIP = /^(LU (Scene|Mask Scene|Lab.*)|Police .*|Hospital Bed)$/;
  /** 이 화면을 쓰러진 장면으로 바꿀지 */
  function takeover(passage, V) {
    const s = st();
    if (!s || !s.pend || !V || !passage || SKIP.test(passage)) return false;
    if (V.combat === 1 || V.statFreeze === true || V.location === 'prison') return false;
    if (typeof V.exposed === 'number' && V.exposed >= 1) return false;
    if (LU.conditions.has('inLab')) return false;
    return true;
  }
  /** 장면 링크: 고른 결과를 LU Scene에 띄운다 */
  function pick(arg, back) {
    const r = R().choose(arg, null, LU.actions.nowInfo(), back);
    if (!r) return;
    LU.events.emit('law:scene', { title: 'rescue.scene.title', lines: r.lines, exits: r.exits });
  }

  if (typeof document !== 'undefined' && typeof jQuery !== 'undefined') {
    jQuery(document).on(':passagerender', (ev) => {
      try {
        if (LU.state.core().lastStamp == null || !st()) return;
        const name = ev.passage && ev.passage.title;
        const V = State.variables;
        const s = st();
        if (s.dead) {
          // 죽었다: 어느 화면이든 사망 화면
          State.temporary.luDead = s.dead.lines.concat(R().obituary()).map((l) => LU.t(l.key, l.vars));
          let w = '<span class="lu-place"><<print LU.t("rescue.dead.title")>></span><br><br>';
          w += '<<for _i to 0; _i lt _luDead.length; _i++>><<print _luDead[_i]>><br><br><</for>><div class="lu-actions">';
          w += '<<link `LU.t("rescue.dead.load")`>><<run LU.rescue.openSaves()>><</link>><br>';
          w += '<<link `LU.t("rescue.dead.restart")`>><<run Engine.restart()>><</link>><br></div>';
          LU.actions.replaceContent(ev.content, w);
          return;
        }
        if (!takeover(name, V)) return;
        const opts = R().options(V, LU.actions.nowInfo(V));
        State.temporary.luRescue = opts.map((o) => ({ label: LU.t(o.label, o.vars), arg: o.arg, why: o.disabled ? LU.t(o.disabled) : '' }));
        State.temporary.luRescueBack = name;
        const why = s.pend.why;
        const key = LU.i18n.has('rescue.text.' + why) ? 'rescue.text.' + why : 'rescue.text.any';
        let w = '<span class="lu-place"><<print LU.t("rescue.scene.title")>></span><br><br><<print LU.t("' + key + '")>><br><br>';
        if (LU.conditions.has('policeWanted')) w += '<<print LU.t("rescue.text.wanted")>><br><br>';
        w += '<div class="lu-actions">';
        opts.forEach((o, i) => {
          if (o.disabled) w += '<span class="lu-muted"><<print _luRescue[' + i + '].label + " · " + _luRescue[' + i + '].why>></span><br>';
          else w += '<<link `_luRescue[' + i + '].label` "LU Scene">><<run LU.rescue.pick(_luRescue[' + i + '].arg, _luRescueBack)>><</link>><br>';
        });
        w += '</div>';
        LU.actions.replaceContent(ev.content, w);
      } catch (e) {
        console.error('[LU] 쓰러진 장면 실패', e);
      }
    });
  }

  /** 사망 화면에서 원본 저장 창을 연다(원본 사이드바 마지막 버튼) */
  function openSaves() {
    try {
      const box = document.getElementById('overlayButtons');
      const all = box ? [...box.querySelectorAll('button')].filter((b) => !b.id || b.id.indexOf('lu-') !== 0) : [];
      if (all.length) all[all.length - 1].click();
      else if (typeof UI !== 'undefined' && UI.saves) UI.saves();
    } catch (e) {
      console.error('[LU] 저장 창 열기 실패', e);
    }
  }

  /* ---------- 생활 창 ---------- */
  LU.panel.add({
    id: 'rescue',
    icon: 'pulse',
    order: 11.05, // 병 다음
    html(V, esc) {
      const s = st();
      const d = today();
      if (!s || d == null) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const rows = [];
      if (s.sub) {
        const late = s.sub.late != null;
        rows.push(li(late ? 'red' : '', LU.t('rescue.panel.sub', { tier: LU.t('rescue.tier.' + s.sub.tier) }),
          late ? LU.t('rescue.panel.late', { days: Math.max(0, R().RULE.cancelAfter - (d - s.sub.late)) }) : LU.t('rescue.panel.next', { amount: money(R().feeOf(s.sub.tier)), days: Math.max(0, s.sub.next - d) })));
      }
      if (R().surchargeMul() > 1) rows.push(li('orange', LU.t('rescue.panel.surcharge', { pct: Math.round((R().surchargeMul() - 1) * 100) }), LU.t('rescue.panel.surchargeDesc')));
      if (s.claws.length) rows.push(li('red', LU.t('rescue.panel.claw'), LU.t('rescue.panel.clawDesc', { days: Math.max(0, s.claws[0].day - d) })));
      if (R().banned()) rows.push(li('red', LU.t('rescue.panel.ban'), LU.t('rescue.panel.banDesc', { days: s.ban - d })));
      if (s.anoxia > 0) rows.push(li('red', LU.t('cond.anoxic'), LU.t('rescue.panel.anoxia', { pct: Math.round(s.anoxia * 100), n: s.flats })));
      if (LU.conditions.has('bledOut')) rows.push(li('orange', LU.t('cond.bledOut'), LU.t('rescue.panel.bled', { days: Math.max(1, s.bled - d) })));
      if (!rows.length) return '';
      return '<h4>' + esc(LU.t('rescue.title')) + '</h4><ul class="lu-conds">' + rows.join('') + '</ul>';
    },
  });

  LU.rescue.takeover = takeover;
  LU.rescue.pick = pick;
  LU.rescue.openSaves = openSaves;
})(globalThis.LU);
