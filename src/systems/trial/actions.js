/* 임상시험 알바 동작: 3층 의원(LU Clinic) 게시판 "임상시험 모집" 펼침, 외래 시험 검진. 생활 창 칸. */
(function (LU) {
  'use strict';
  const X = () => LU.trial;
  const st = () => LU.state.sys('trial');
  const money = (p) => LU.game.money(p);
  const price = (p) => Math.round(LU.pay.price(p) / 100) * 100;
  const PLACE = 'LU Clinic';
  const DAY = 1440;

  let open = false;

  function boardRows(V, now) {
    const x = X();
    const out = [{ id: 'trialOpen', minutes: 0, label: open ? 'trial.close' : 'trial.open' }];
    if (!open) return out;
    out.push({ label: 'trial.desc', note: true });
    for (const k of x.KINDS) {
      const R = x.RULE.studies[k];
      const a = { id: 'trialJoin', arg: k, minutes: k === 'blood' ? R.minutes : 0, label: 'trial.act.' + k, vars: { pay: money(price(R.pay)), days: R.days || 0 } };
      if (R.days && !R.visits) a.wiki = '<<pass ' + R.days * DAY + '>><<run LU.trial.discharge()>>';
      const why = x.blocked(k, V, now);
      if (why) {
        a.disabled = why.key;
        a.disabledVars = why.vars || {};
        delete a.wiki;
      }
      out.push(a);
    }
    return out;
  }

  function visitRows(now) {
    const x = X();
    const c = st().cur;
    if (!c || !c.visits) return [];
    const i = x.visitDue();
    if (i < 0) {
      const d = LU.state.core().day - c.start;
      const vs = x.RULE.studies[c.k].visits;
      const next = vs.find((v, j) => !c.visits[j] && v - x.RULE.window > d);
      return next == null ? [] : [{ label: 'trial.nextVisit', note: true, vars: { days: next - x.RULE.window - d } }];
    }
    const a = { id: 'trialVisit', minutes: x.RULE.visitMinutes, label: 'trial.act.visit', vars: { n: i + 1, total: c.visits.length } };
    const why = x.visitBlocked(now);
    if (why) a.disabled = why;
    return [a];
  }

  LU.actions.register({
    ids: ['trialOpen', 'trialJoin', 'trialVisit'],
    available(passage, V, now) {
      if (passage !== PLACE || !X() || !st() || LU.conditions.has('inLab')) return [];
      return visitRows(now).concat(boardRows(V, now));
    },
    run(id, arg, V, now) {
      const x = X();
      if (id === 'trialOpen') {
        open = !open;
        return null;
      }
      if (id === 'trialJoin') {
        const r = x.enroll(arg, V, now);
        if (!r) return null;
        open = false;
        if (arg === 'blood') return { key: 'trial.done.blood', vars: { pay: money(r.pay) } };
        if (arg === 'drug') return { key: 'trial.done.drug', vars: { pay: money(price(x.RULE.studies.drug.visitPay)) } };
        // 병동: 부작용은 들어갈 때 이미 정해졌다. 나오는 길에 받는 결과를 미리 적는다
        const c = st().cur;
        const lines = [LU.t('trial.result.ward', { days: x.RULE.studies[arg].days, pay: money(price(x.RULE.studies[arg].pay)) })];
        lines.push(LU.t(c && c.side ? 'trial.result.side.' + c.side : 'trial.result.clean'));
        if (c && c.placebo) lines.push(LU.t('trial.result.placebo'));
        return { key: 'trial.after', vars: { text: lines.join(' ') } };
      }
      if (id === 'trialVisit') {
        const r = x.visit(V, now);
        if (!r) return null;
        if (r.result === 'dirty') return { key: 'trial.done.dirty', vars: { paid: money(r.paid) } };
        if (r.result === 'done') return { key: r.placebo ? 'trial.done.endPlacebo' : 'trial.done.end', vars: { pay: money(r.pay) } };
        return { key: 'trial.done.visit', vars: { pay: money(r.pay) } };
      }
      return null;
    },
  });

  LU.panel.add({
    id: 'trial',
    icon: 'flask',
    order: 11.08, // 공기 다음, 정신 치료 앞
    html(V, esc) {
      const s = st();
      if (!s || (!s.cur && !s.count && !s.lastBlood && !LU.conditions.has('trialScar'))) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const out = [];
      if (s.cur) {
        const d = LU.state.core().day - s.cur.start;
        out.push(li('yellow', LU.t('trial.panel.cur.' + s.cur.k), s.cur.visits ? LU.t('trial.panel.visits', { done: s.cur.visits.filter(Boolean).length, total: s.cur.visits.length, day: d }) : ''));
      }
      out.push(li('', LU.t('trial.panel.count', { n: s.count }), LU.t('trial.panel.countDesc')));
      if (LU.conditions.has('trialWorn')) out.push(li('red', LU.t('cond.trialWorn'), LU.t('trial.panel.worn')));
      if (LU.conditions.has('trialScar')) out.push(li('red', LU.t('cond.trialScar'), LU.t('trial.panel.scar')));
      return '<h4>' + esc(LU.t('trial.title')) + '</h4><ul class="lu-conds">' + out.join('') + '</ul>';
    },
  });
})(globalThis.LU);
