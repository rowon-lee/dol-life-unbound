/* 빚 동작: 거리 전봇대 사채 전단(빌리기·갚기), 경찰서 불법 사채 신고, 지방법원 개인파산 신청. 생활 창 칸과 사이드바 줄.
 * 거리는 부업 앱과 같은 평소 갈래(다른 거리로 가는 링크가 둘 이상), 경찰서는 바브 거리 링크가 있을 때만 붙인다. */
(function (LU) {
  'use strict';

  const D = () => LU.debt;
  const R = () => LU.debt.RULE;
  const st = () => LU.state.sys('debt');
  const today = () => LU.state.core().day;
  const money = (p) => LU.game.money(p);
  const STATION = 'Police Station';
  const COURT = 'LU Court';
  const MAP = () => (LU.vehicleData && LU.vehicleData.MAP) || {};

  function requires(passage, content) {
    const M = MAP();
    if (M[passage]) {
      let n = 0;
      for (const a of content.querySelectorAll('[data-passage]')) {
        const to = a.getAttribute('data-passage');
        if (to !== passage && M[to]) n++;
        if (n >= 2) return true;
      }
      return false;
    }
    if (passage === STATION) return !!content.querySelector('[data-passage="Barb Street"]');
    return true;
  }

  function streetRows(V) {
    const s = st();
    const out = [];
    if (!D().tempted(V)) return out;
    const sh = s.shark;
    out.push({ id: 'debtOpen', minutes: 0, label: sh ? 'debt.act.menuOwed' : 'debt.act.menu', vars: { open: s.open ? '▾' : '▸', amount: sh ? money(sh.owed) : '' } });
    if (!s.open) return out;
    if (sh) {
      const p = D().interest();
      const late = sh.late != null;
      out.push({ label: late ? 'debt.note.late' : 'debt.note.due', note: true, vars: { amount: money(sh.owed), days: Math.max(0, sh.due - today()), late: late ? today() - sh.late : 0 } });
      const a = { id: 'debtInterest', minutes: 15, label: 'debt.act.interest', vars: { amount: money(p) } };
      if (!LU.pay.canPay(p, V)) a.disabled = 'econ.notEnough';
      out.push(a);
      const b = { id: 'debtPayAll', minutes: 15, label: 'debt.act.payAll', vars: { amount: money(sh.owed) } };
      if (!LU.pay.canPay(sh.owed, V)) b.disabled = 'econ.notEnough';
      out.push(b);
    }
    if (LU.conditions.has('noPhone')) {
      out.push({ label: 'debt.why.noPhone', note: true });
      return out;
    }
    const offers = D().offers();
    if (!offers.length) {
      out.push({ label: sh ? 'debt.why.maxed' : 'debt.why.noOffer', note: true });
      return out;
    }
    for (const amt of offers) {
      out.push({ id: 'debtBorrow', arg: amt, minutes: 30, label: 'debt.act.borrow', vars: { amount: money(amt), got: money(Math.round((amt * (1 - R().shark.upfront)) / 100) * 100), back: money(Math.round(amt * (1 + R().shark.weekly))) } });
    }
    return out;
  }

  function courtRows(V, now) {
    const s = st();
    const out = [];
    if (s.bk) {
      out.push({ label: 'debt.note.filed', note: true, vars: { days: Math.max(0, s.bk.decide - today()), amount: money(s.bk.total) } });
      return out;
    }
    const q = D().tally();
    if (!(q.total > 0)) return out;
    const fee = D().feeOf(q);
    const a = { id: 'debtFile', minutes: 120, label: fee ? 'debt.act.file' : 'debt.act.fileFree', vars: { price: money(fee), amount: money(q.total) } };
    const why = D().bkBlocked(now);
    if (why) {
      a.disabled = why;
      a.disabledVars = { min: money(R().bk.min * LU.pay.level()), days: s.denied != null ? Math.max(0, R().bk.retry - (today() - s.denied)) : 0 };
    } else if (fee && !LU.pay.canPay(fee, V)) a.disabled = 'econ.notEnough';
    out.push(a);
    return out;
  }

  LU.actions.register({
    ids: ['debtOpen', 'debtBorrow', 'debtInterest', 'debtPayAll', 'debtReport', 'debtFile'],
    requires,
    available(passage, V, now) {
      const s = st();
      if (!s || !LU.actions.decent(V) || LU.conditions.has('inLab')) return [];
      if (MAP()[passage]) return streetRows(V);
      if (passage === STATION && s.shark && !s.shark.told) return [{ id: 'debtReport', minutes: 60, label: 'debt.act.report' }];
      if (passage === COURT) return courtRows(V, now);
      return [];
    },
    run(id, arg, V) {
      const s = st();
      if (!s) return null;
      if (id === 'debtOpen') {
        s.open = !s.open;
        return null;
      }
      if (id === 'debtBorrow') {
        const first = !s.loans;
        const got = D().borrow(Number(arg), V);
        if (got == null) return null;
        s.open = false;
        return { key: first ? 'debt.done.borrowFirst' : 'debt.done.borrow', vars: { amount: money(Number(arg)), got: money(got), days: R().shark.term } };
      }
      if (id === 'debtInterest') {
        const p = D().payInterest(V);
        if (p == null) return null;
        return { key: 'debt.done.interest', vars: { amount: money(p), owed: money(s.shark ? s.shark.owed : 0) } };
      }
      if (id === 'debtPayAll') {
        const p = D().payAll(V);
        if (p == null) return null;
        s.open = false;
        return { key: 'debt.done.payAll', vars: { amount: money(p), paid: money(s.paid) } };
      }
      if (id === 'debtReport') {
        const r = D().report(V);
        if (!r) return null;
        return { key: r === 'bust' ? 'debt.done.bust' : 'debt.done.told' };
      }
      if (id === 'debtFile') {
        const bk = D().file(V);
        if (!bk) return null;
        return { key: bk.fee ? 'debt.done.file' : 'debt.done.fileFree', vars: { price: money(bk.fee), days: bk.decide - today() } };
      }
      return null;
    },
  });

  /* ---------- 화면 ---------- */
  LU.panel.row({
    id: 'debt',
    icon: 'phone',
    order: 22.7,
    get() {
      const s = st();
      if (!s || today() == null || !s.shark) return null;
      const sh = s.shark;
      const late = sh.late != null ? today() - sh.late : -1;
      const label = LU.t('debt.label');
      if (late >= 0) return { label, desc: LU.t('debt.row.late', { days: late }), level: late >= R().shark.steps.beat ? 6 : late >= R().shark.steps.contacts ? 5 : 4, fill: Math.min(1, 0.4 + late / 14) };
      return { label, desc: LU.t('debt.row.owed', { amount: money(sh.owed) }), level: 3, fill: 0.35 };
    },
  });

  LU.panel.add({
    id: 'debt',
    icon: 'phone',
    order: 20.5, // 돈 다음, 집 앞
    html(V, esc) {
      const s = st();
      if (!s || today() == null) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const rows = [];
      const sh = s.shark;
      if (sh) {
        const late = sh.late != null ? today() - sh.late : -1;
        rows.push(li(late >= 0 ? 'red' : 'orange', LU.t('debt.panel.shark', { amount: money(sh.owed) }), late >= 0 ? LU.t('debt.panel.late', { days: late }) : LU.t('debt.panel.due', { days: Math.max(0, sh.due - today()) })));
      }
      if (s.bk) rows.push(li('', LU.t('debt.panel.filed', { amount: money(s.bk.total) }), LU.t('debt.panel.decide', { days: Math.max(0, s.bk.decide - today()) })));
      if (LU.conditions.has('bankrupt')) {
        const c = LU.conditions.get('bankrupt');
        const left = c && c.until ? Math.max(0, Math.ceil((c.until - LU.clock.now()) / 1440)) : 0;
        rows.push(li('orange', LU.t('debt.panel.bankrupt'), LU.t('debt.panel.bankruptDesc', { days: left })));
      }
      if (!rows.length) return '';
      return '<h4>' + esc(LU.t('debt.title')) + '</h4><ul class="lu-conds">' + rows.join('') + '</ul>';
    },
  });
})(globalThis.LU);
