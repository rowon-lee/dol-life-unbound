/* 정신 치료 동작: 병원 로비 상담·트라우마 상담·정신과 입원, 집에서 위기 상담 전화, 보호 입원 장면. 생활 창 칸과 사이드바 줄.
 * 병원 로비는 의료와 같은 평소 갈래(Hospital front 링크)에서만 붙인다. */
(function (LU) {
  'use strict';

  const P = () => LU.psych;
  const R = () => LU.psych.RULE;
  const st = () => LU.state.sys('psych');
  const today = () => LU.state.core().day;
  const money = (p) => LU.game.money(p);
  const has = (id) => LU.conditions.has(id);
  const FOYER = 'Hospital Foyer';

  function requires(passage, content) {
    if (passage === FOYER) return !!content.querySelector('[data-passage="Hospital front"]');
    return true;
  }

  /** 모드 집 문 앞에서 쫓겨나 잠겨 있으면 집이 아니다(주거 시스템에 묻는다) */
  function livesHere(passage) {
    if (passage !== 'LU Home') return true;
    const q = {};
    LU.events.emit('housing:where', q);
    return !!q.street;
  }

  function foyerRows(V, now) {
    const s = st();
    const out = [];
    const open = P().open(now);
    if (P().canTalk()) {
      const p = LU.pay.price(R().talk.price);
      const a = { id: 'psyTalk', minutes: R().talk.minutes, label: s.sessions ? 'psych.act.talkAgain' : 'psych.act.talk', vars: { price: money(p), n: s.sessions + 1 } };
      if (!open) a.disabled = 'psych.why.closed';
      else if (P().wait('talk') > 0) {
        a.disabled = 'psych.why.booked';
        a.disabledVars = { days: P().wait('talk') };
      } else if (!LU.pay.canPay(p, V)) a.disabled = 'econ.notEnough';
      out.push(a);
    }
    if (P().canTrauma(V)) {
      const p = LU.pay.price(R().trauma.price);
      const a = { id: 'psyTrauma', minutes: R().trauma.minutes, label: 'psych.act.trauma', vars: { price: money(p), n: s.tSessions + 1 } };
      if (!open) a.disabled = 'psych.why.closed';
      else if (P().wait('trauma') > 0) {
        a.disabled = 'psych.why.booked';
        a.disabledVars = { days: P().wait('trauma') };
      } else if (!LU.pay.canPay(p, V)) a.disabled = 'econ.notEnough';
      out.push(a);
    }
    if (has('crisisSigns') || LU.conditions.get('depression') || LU.conditions.get('ptsd')) {
      out.push({ id: 'psyWard', minutes: 0, wiki: '<<pass ' + R().ward.days * 1440 + '>><<run LU.psych.discharge()>>', label: 'psych.act.ward', vars: { price: money(P().wardFee()), days: R().ward.days } });
    }
    return out;
  }

  LU.actions.register({
    ids: ['psyTalk', 'psyTrauma', 'psyWard', 'psyCall'],
    requires,
    available(passage, V, now) {
      const s = st();
      if (!s || !LU.actions.decent(V) || has('inLab') || P().inWard()) return [];
      if (passage === FOYER) return foyerRows(V, now);
      if (LU.actions.isHome(passage) && livesHere(passage) && !has('noPhone') && (has('crisisSigns') || has('depression') || has('ptsd') || has('adStop'))) {
        const a = { id: 'psyCall', minutes: R().call.minutes, label: 'psych.act.call' };
        if (s.call === today()) a.disabled = 'psych.why.called';
        return [a];
      }
      return [];
    },
    run(id, arg, V) {
      const s = st();
      if (!s) return null;
      if (id === 'psyTalk') {
        const p = LU.pay.price(R().talk.price);
        if (!P().canTalk() || P().wait('talk') > 0 || !LU.pay.charge(p, V, 'medical')) return null;
        const r = P().talk(V);
        const key = r.n === 1 ? 'psych.done.talkFirst' : r.bond >= 0.6 ? 'psych.done.talkBond' : 'psych.done.talk';
        return { key, vars: { price: money(p), n: r.n } };
      }
      if (id === 'psyTrauma') {
        const p = LU.pay.price(R().trauma.price);
        if (!P().canTrauma(V) || P().wait('trauma') > 0 || !LU.pay.charge(p, V, 'medical')) return null;
        const r = P().trauma(V);
        return { key: r.exposure ? 'psych.done.traumaExpose' : 'psych.done.trauma', vars: { price: money(p), n: r.n } };
      }
      if (id === 'psyWard') {
        const r = P().ward();
        return r ? { key: 'psych.done.ward', vars: { price: money(r.fee), days: r.days } } : null;
      }
      if (id === 'psyCall') {
        return P().call(V) ? { key: 'psych.done.call' } : null;
      }
      return null;
    },
  });

  /* ---------- 보호 입원 장면 ---------- */
  const SKIP = /^(LU (Scene|Mask Scene|Lab.*)|Police .*|Hospital Bed|Hospital Foyer)$/;
  /** 이 화면을 보호 입원 장면으로 바꿀지 */
  function takeover(passage, V) {
    const s = st();
    if (!s || !s.hold || !V || !passage || SKIP.test(passage)) return false;
    if (V.combat === 1 || V.statFreeze === true || V.location === 'prison' || !LU.actions.decent(V)) return false;
    if (has('inLab') || P().inWard()) return false;
    return true;
  }
  /** 장면의 링크: 입원 처리 뒤 LU Scene에 병동 장면을 띄운다 */
  function goHold() {
    const r = P().hold();
    if (!r) return;
    LU.events.emit('law:scene', {
      title: 'psych.hold.title',
      lines: [{ key: 'psych.hold.after', vars: { price: money(r.fee), days: r.days } }],
      exits: [{ label: 'psych.hold.exit', to: FOYER, minutes: 0, wiki: '<<pass ' + r.days * 1440 + '>><<run LU.psych.discharge()>>' }],
    });
  }

  if (typeof document !== 'undefined' && typeof jQuery !== 'undefined') {
    jQuery(document).on(':passagerender', (ev) => {
      try {
        if (LU.state.core().lastStamp == null || !st()) return;
        const name = ev.passage && ev.passage.title;
        const V = State.variables;
        if (!takeover(name, V)) return;
        const who = st().who || 'friend';
        const w = '<span class="lu-place"><<print LU.t("psych.hold.title")>></span><br><br><<print LU.t("psych.hold.text.' + who + '")>><br><br><div class="lu-actions">' +
          '<<link `LU.t("psych.hold.go")` "LU Scene">><<run LU.psych.goHold()>><</link>><br></div>';
        jQuery(ev.content).empty().append(jQuery('<div>').wiki(w).contents());
      } catch (e) {
        console.error('[LU] 보호 입원 장면 실패', e);
      }
    });
  }

  /* ---------- 화면 ---------- */
  LU.panel.row({
    id: 'psych',
    icon: 'heart',
    order: 22.3, // 병 다음, 술 앞
    get() {
      const s = st();
      if (!s || LU.state.core().day == null) return null;
      const label = LU.t('psych.label');
      if (P().inWard()) return { label, desc: LU.t('psych.row.ward'), level: 4, fill: 0.6 };
      if (has('crisisSigns')) {
        const danger = s.cr >= R().crisis.danger;
        return { label, desc: LU.t(danger ? 'psych.row.danger' : 'psych.row.signs'), level: danger ? 6 : 5, fill: Math.min(1, s.cr / 100) };
      }
      if (has('adStop')) return { label, desc: LU.t('cond.adStop'), level: 4, fill: 0.5 };
      if (has('adSide')) return { label, desc: LU.t('cond.adSide'), level: 3, fill: 0.4 };
      return null;
    },
  });

  LU.panel.add({
    id: 'psych',
    icon: 'heart',
    order: 11.1, // 병 다음, 술 앞
    html(V, esc) {
      const s = st();
      if (!s || LU.state.core().day == null) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const rows = [];
      if (P().inWard()) rows.push(li('orange', LU.t('psych.panel.ward'), LU.t('psych.panel.wardDesc', { days: Math.max(1, Math.ceil((s.ward - LU.clock.now()) / 1440)) })));
      if (has('crisisSigns')) rows.push(li(s.cr >= R().crisis.danger ? 'red' : 'orange', LU.t('cond.crisisSigns'), LU.t(s.cr >= R().crisis.danger ? 'psych.panel.dangerDesc' : 'psych.panel.signsDesc')));
      if (s.sessions || s.tSessions) {
        const bondWord = LU.t('psych.bond.' + (s.bond >= 0.7 ? 3 : s.bond >= 0.4 ? 2 : s.bond >= 0.2 ? 1 : 0));
        rows.push(li('', LU.t('psych.panel.sessions', { n: s.sessions, t: s.tSessions }), bondWord));
        const w = Math.min(P().wait('talk'), s.tSessions ? P().wait('trauma') : Infinity);
        rows.push(li('', LU.t('psych.panel.next'), w > 0 ? LU.t('psych.panel.nextDays', { days: w }) : LU.t('psych.panel.nextNow')));
      }
      if (has('adSide')) rows.push(li('orange', LU.t('cond.adSide'), LU.t('psych.panel.adSideDesc', { days: Math.max(1, Math.ceil((s.ad.start + R().ad.onset * 1440 - LU.clock.now()) / 1440)) })));
      else if (s.ad.start != null && has('rx_antidepressant')) rows.push(li('', LU.t('psych.panel.adOn'), LU.t('psych.panel.adOnDesc', { days: Math.floor((LU.clock.now() - s.ad.start) / 1440) })));
      if (has('adStop')) rows.push(li('red', LU.t('cond.adStop'), LU.t('psych.panel.adStopDesc')));
      if (!rows.length) return '';
      if (has('crisisSigns')) rows.push('<li><span class="lu-muted">' + esc(LU.t('psych.panel.callHint')) + '</span></li>');
      return '<h4>' + esc(LU.t('psych.title')) + '</h4><ul class="lu-conds">' + rows.join('') + '</ul>';
    },
  });

  LU.psych.takeover = takeover;
  LU.psych.goHold = goHold;
})(globalThis.LU);
