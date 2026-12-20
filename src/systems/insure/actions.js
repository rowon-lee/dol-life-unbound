/* 의료 보험 동작: 병원 로비(평일 9~18시) "건강 보험 창구" 펼침(가입·검진 결과 숨기기·요금제 바꾸기·밀린 보험료·이의 제기·해지),
 * LU Backroom(21~4시) 가짜 진료 영수증. 생활 창 칸. */
(function (LU) {
  'use strict';
  const X = () => LU.insure;
  const st = () => LU.state.sys('insure');
  const money = (p) => LU.game.money(p);
  const FOYER = 'Hospital Foyer';
  const BACK = 'LU Backroom';
  const pct = (x) => Math.round(x * 100);
  const groups = (list) => list.map((g) => LU.t('insure.group.' + g)).join(', ');

  let desk = false;
  let hide = false;

  const deskOpen = (now) => now.weekDay >= 2 && now.weekDay <= 6 && now.hour >= 9 && now.hour < 18;
  const backOpen = (now) => now.hour >= 21 || now.hour < 4;

  function deskRows(V) {
    const x = X();
    const s = st();
    const out = [];
    if (s.plan) {
      const left = s.late != null ? 0 : Math.max(0, s.paid - LU.state.core().day);
      out.push({ label: 'insure.desc.on', note: true, vars: { plan: LU.t('insure.plan.' + s.plan), price: money(x.price(s.plan)), days: left } });
      if (s.excl.length) out.push({ label: 'insure.desc.excl', note: true, vars: { groups: groups(s.excl) } });
      if (s.late != null) {
        const a = { id: 'insPayLate', minutes: 5, label: 'insure.act.payLate', vars: { price: money(x.price(s.plan)) } };
        if (!LU.pay.canPay(x.price(s.plan), V)) a.disabled = 'econ.notEnough';
        out.push(a);
      }
      x.appealable().forEach((c, i) => out.push({ id: 'insAppeal', arg: i, minutes: 30, label: 'insure.act.appeal', vars: { amount: money(c.amount), days: x.RULE.appeal.days } }));
    } else {
      out.push({ label: 'insure.desc.off', note: true, vars: { days: x.RULE.wait } });
      const pre = x.preNow();
      if (pre.length) {
        out.push({ label: 'insure.desc.pre', note: true, vars: { groups: groups(pre) } });
        out.push({ id: 'insHide', minutes: 0, label: hide ? 'insure.act.hideOn' : 'insure.act.hideOff' });
      }
    }
    for (const plan of Object.keys(x.PLANS)) {
      if (plan === s.plan) continue;
      const P = x.PLANS[plan];
      const a = { id: 'insJoin', arg: plan, minutes: s.plan ? 10 : 40, label: 'insure.act.' + plan, vars: { price: money(x.price(plan)), share: pct(P.share), deduct: money(x.deductOf(plan)), cap: money(x.capOf(plan)) } };
      const why = x.joinBlocked(plan, V);
      if (why) a.disabled = why;
      out.push(a);
    }
    if (s.plan) out.push({ id: 'insQuit', minutes: 5, label: 'insure.act.quit', vars: { plan: LU.t('insure.plan.' + s.plan) } });
    return out;
  }

  LU.actions.register({
    ids: ['insDesk', 'insHide', 'insJoin', 'insPayLate', 'insAppeal', 'insQuit', 'insFake'],
    requires: { [FOYER]: 'Hospital front' },
    available(passage, V, now) {
      const s = st();
      if (!X() || !s || !LU.actions.decent(V) || LU.conditions.has('inLab')) return [];
      if (passage === FOYER && deskOpen(now)) {
        const out = [{ id: 'insDesk', minutes: 0, label: desk ? 'insure.close' : 'insure.open' }];
        return desk ? out.concat(deskRows(V)) : out;
      }
      if (passage === BACK && backOpen(now) && s.plan) {
        const a = { id: 'insFake', minutes: 20, label: 'insure.act.fake', vars: { price: money(Math.round(LU.pay.level() * X().RULE.fake.cost)), claim: money(Math.round(LU.pay.level() * X().RULE.fake.claim)) } };
        const why = X().fakeBlocked(V);
        if (why) {
          a.disabled = why;
          a.disabledVars = { days: X().RULE.wait };
        }
        return [a];
      }
      return [];
    },
    run(id, arg, V) {
      const x = X();
      if (id === 'insDesk') {
        desk = !desk;
        return null;
      }
      if (id === 'insHide') {
        hide = !hide;
        return null;
      }
      if (id === 'insJoin') {
        const r = x.join(arg, V, hide);
        if (!r) return null;
        hide = false;
        const plan = LU.t('insure.plan.' + r.plan);
        if (!r.first) return { key: 'insure.done.changed', vars: { plan, price: money(r.price) } };
        if (r.hidden.length) return { key: 'insure.done.joinHidden', vars: { plan, price: money(r.price), groups: groups(r.hidden) } };
        if (r.pre.length) return { key: 'insure.done.joinExcl', vars: { plan, price: money(r.price), groups: groups(r.pre) } };
        return { key: 'insure.done.join', vars: { plan, price: money(r.price), days: x.RULE.wait } };
      }
      if (id === 'insPayLate') {
        const r = x.payLate(V);
        return r ? { key: 'insure.done.payLate', vars: { price: money(r.price) } } : null;
      }
      if (id === 'insAppeal') {
        const r = x.appeal(arg);
        return r ? { key: 'insure.done.appeal', vars: { amount: money(r.amount), days: x.RULE.appeal.days } } : null;
      }
      if (id === 'insQuit') {
        const plan = st().plan;
        if (!x.quit()) return null;
        desk = false;
        return { key: 'insure.done.quit', vars: { plan: LU.t('insure.plan.' + plan) } };
      }
      if (id === 'insFake') {
        const r = x.fake(V);
        return r ? { key: 'insure.done.fake', vars: { price: money(r.cost), claim: money(r.claim) } } : null;
      }
      return null;
    },
  });

  LU.panel.add({
    id: 'insure',
    icon: 'pulse',
    order: 11.06, // 응급 구조 다음, 공기 앞
    html(V, esc) {
      const s = st();
      if (!s || !s.plan) return '';
      const x = X();
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const out = [];
      const fee = s.late != null ? LU.t('insure.panel.late') : LU.t('insure.panel.fee', { price: money(x.price(s.plan)), days: Math.max(0, s.paid - LU.state.core().day) });
      out.push(li(s.late != null ? 'red' : '', LU.t('insure.panel.plan', { plan: LU.t('insure.plan.' + s.plan) }), fee));
      out.push(li('', LU.t('insure.panel.cap', { left: money(x.capLeft()) }), s.sur > 1 ? LU.t('insure.panel.sur', { pct: pct(s.sur - 1) }) : ''));
      if (s.excl.length) out.push(li('', LU.t('insure.panel.excl', { groups: groups(s.excl) })));
      const wait = s.claims.filter((c) => c.state === 'wait' || c.state === 'appeal').length;
      if (wait) out.push(li('', LU.t('insure.panel.claims', { n: wait })));
      return '<h4>' + esc(LU.t('insure.title')) + '</h4><ul class="lu-conds">' + out.join('') + '</ul>';
    },
  });
})(globalThis.LU);
