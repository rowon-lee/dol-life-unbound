/* 뒷골목 동작.
 *   인더스트리얼 골목(Industrial Alleyways, 평소 갈래 확인 'Bus Station Back Entrance') → "컨테이너 사무실"(LU Den), 18~6시.
 *   LU Den: 일거리 칠판(셋), 명의 빌려주기, 식구 되기, 빚 갚기, 총대 받기·거절, 손 씻기.
 *   경찰서(Police Station): 조직 일을 털어놓기(밀고). */
(function (LU) {
  'use strict';
  const C = () => LU.crew;
  const st = () => LU.state.sys('crew');
  const money = (p) => LU.game.money(p);
  const DEN = 'LU Den';
  const ALLEY = 'Industrial Alleyways';
  const STATION = 'Police Station';
  const cash = (V) => LU.game.get('money', V);

  function denRows(V, now) {
    const c = C();
    const s = st();
    const out = [];
    const exit = { label: 'crew.exit.alley', to: ALLEY, minutes: 3, last: true };
    if (c.marked()) return [{ label: 'crew.denMarked', note: true }, exit];
    if (!c.denOpen(now)) return [{ label: 'crew.closed', note: true }, exit];
    out.push({ label: c.member() ? 'crew.denDescMember' : 'crew.denDesc', note: true, vars: { rank: c.rankName(), rep: Math.round(s.rep) } });
    if (s.fall) {
      out.push({ label: 'crew.fallDesc', note: true, vars: { amount: money(s.fall.pay), days: Math.max(0, s.fall.until - now.dayIndex) } });
      out.push({ id: 'crewFall', arg: 'take', minutes: 30, label: 'crew.fallTake', to: DEN });
      out.push({ id: 'crewFall', arg: 'refuse', minutes: 10, label: 'crew.fallRefuse' });
    }
    if (s.debt > 0) {
      const a = { id: 'crewPayDebt', minutes: 5, label: 'crew.payDebt', vars: { amount: money(Math.min(s.debt, cash(V))), debt: money(s.debt) } };
      if (cash(V) <= 0) a.disabled = 'crew.why.cashOnly';
      out.push(a);
    }
    const list = c.board();
    if (!list.length) out.push({ label: 'crew.boardEmpty', note: true });
    for (const g of list) {
      const a = { id: 'crewGig', arg: g.n, minutes: c.GIGS[g.k].minutes, label: 'crew.gig.' + g.k, vars: { pay: money(c.payOf(g)) }, to: 'LU Scene' };
      const why = c.blocked(g, now);
      if (why) a.disabled = why;
      out.push(a);
    }
    for (const k of Object.keys(c.NAMES)) {
      if (s.named[k]) continue;
      if (s.rank < c.NAMES[k].rank) continue;
      const a = { id: 'crewLend', arg: k, minutes: 30, label: 'crew.name.' + k, vars: { pay: money(c.namePay(k)) } };
      const why = c.nameBlocked(k);
      if (why) a.disabled = why;
      out.push(a);
    }
    if (!c.member()) {
      if (c.canJoin()) out.push({ id: 'crewJoin', minutes: 60, label: 'crew.join' });
      else if (s.left != null && now.dayIndex - s.left < c.RULE.leave.banDays) out.push({ label: 'crew.joinBanned', note: true, vars: { days: c.RULE.leave.banDays - (now.dayIndex - s.left) } });
      else out.push({ label: 'crew.joinNeed', note: true, vars: { rep: Math.round(s.rep), needRep: c.RULE.joinRep, gigs: s.gigs, needGigs: c.RULE.joinGigs } });
    } else {
      const fee = c.leaveFee();
      const a = { id: 'crewLeave', arg: 'pay', minutes: 30, label: 'crew.leavePay', vars: { amount: money(fee) } };
      if (s.debt > 0) a.disabled = 'crew.why.debt';
      else if (cash(V) < fee) a.disabled = 'crew.why.cashOnly';
      out.push(a);
      if (!s.finger) out.push({ id: 'crewLeave', arg: 'finger', minutes: 60, label: 'crew.leaveFinger' });
    }
    out.push(exit);
    return out;
  }

  LU.actions.register({
    ids: ['crewGig', 'crewLend', 'crewJoin', 'crewPayDebt', 'crewFall', 'crewLeave', 'crewSnitch'],
    requires: { [ALLEY]: 'Bus Station Back Entrance', [STATION]: 'Barb Street' },
    available(passage, V, now) {
      const c = C();
      if (!c || !st()) return [];
      if (passage === DEN) return denRows(V, now);
      if (!LU.actions.decent(V)) return [];
      if (passage === ALLEY) {
        const a = { label: 'crew.den', to: DEN, minutes: 3 };
        if (c.marked()) a.disabled = 'crew.denMarkedShort';
        else if (!c.denOpen(now)) a.disabled = 'crew.denClosed';
        return [a];
      }
      if (passage === STATION && c.canSnitch()) return [{ id: 'crewSnitch', minutes: 60, label: 'crew.snitch' }];
      return [];
    },
    run(id, arg, V, now) {
      const c = C();
      const s = st();
      if (id === 'crewSnitch') {
        const r = c.snitch(V);
        if (!r) return null;
        return { key: r.dropped ? 'crew.done.snitchDropped' : 'crew.done.snitchFee', vars: { amount: money(r.fee) } };
      }
      if (!c.denOpen(now) || c.marked()) return null;
      if (id === 'crewGig') {
        const r = c.work(arg, V, now);
        if (!r || !r.lines.length) return null;
        return { key: 'crew.after', vars: { text: r.lines.map((l) => LU.t(l.key, l.vars)).join(' ') } };
      }
      if (id === 'crewLend') {
        const r = c.lend(arg, V);
        return r ? { key: 'crew.done.lend.' + arg, vars: { pay: money(r.pay) } } : null;
      }
      if (id === 'crewJoin') {
        const r = c.join();
        return r ? { key: 'crew.done.join' } : null;
      }
      if (id === 'crewPayDebt') {
        const paid = c.payDebt(s.debt, V);
        return paid ? { key: s.debt > 0 ? 'crew.done.payDebtPart' : 'crew.done.payDebt', vars: { amount: money(paid), left: money(s.debt) } } : null;
      }
      if (id === 'crewFall') {
        if (arg === 'take') {
          const r = c.takeFall(V);
          return r ? { key: 'crew.done.fallTake', vars: { amount: money(r.pay) } } : null;
        }
        const r = c.refuseFall(V, null);
        return r ? { key: r.beaten ? 'crew.done.fallRefuseBeat' : 'crew.done.fallRefuse' } : null;
      }
      if (id === 'crewLeave') {
        const r = c.leave(arg, V);
        return r ? { key: 'crew.done.leave.' + arg } : null;
      }
      return null;
    },
  });

  /* ---------- 화면 ---------- */
  function heatWord(h) {
    return LU.t('crew.heat.' + (h < 10 ? 0 : h < 30 ? 1 : h < 60 ? 2 : 3));
  }

  LU.panel.row({
    id: 'crew',
    icon: 'knife',
    order: 42,
    get() {
      const c = C();
      const s = st();
      if (!s || LU.state.core().day == null) return null;
      if (c.marked()) return { label: LU.t('crew.label'), desc: LU.t('crew.row.marked'), level: 6, fill: 1 };
      if (s.fall) return { label: LU.t('crew.label'), desc: LU.t('crew.row.fall'), level: 5, fill: 0.85 };
      if (s.debt > 0) return { label: LU.t('crew.label'), desc: LU.t('crew.row.debt', { amount: money(s.debt) }), level: s.debt >= c.RULE.debtWork ? 6 : 4, fill: Math.min(1, s.debt / c.RULE.debtWork) };
      if (s.war && c.member()) return { label: LU.t('crew.label'), desc: LU.t('crew.row.war'), level: 4, fill: 0.6 };
      if (c.member()) return { label: LU.t('crew.label'), desc: c.rankName(), level: 2, fill: s.rank / 4 };
      return null;
    },
  });

  LU.panel.add({
    id: 'crew',
    icon: 'knife',
    order: 17,
    html(V, esc) {
      const c = C();
      const s = st();
      const d = LU.state.core().day;
      if (!s || d == null) return '';
      if (!c.member() && !s.gigs && !s.debt && !c.marked() && !Object.keys(s.named).length) return '';
      let h = '<h4>' + esc(LU.t('crew.title')) + '</h4><ul class="lu-conds">';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      if (c.marked()) h += li('red', LU.t('crew.panelMarked'), LU.t('crew.panelMarkedDesc'));
      else h += li('', c.rankName(), LU.t('crew.panelRank', { rep: Math.round(s.rep), gigs: s.gigs, heat: heatWord(s.heat) }));
      if (c.member()) h += li('', LU.t('crew.panelDues'), LU.t('crew.panelDuesDesc', { amount: money(Math.round(LU.pay.price(c.RANKS[s.rank].dues) / 100) * 100) }));
      if (s.debt > 0) h += li('red', LU.t('crew.panelDebt', { amount: money(s.debt) }), LU.t('crew.panelDebtDesc', { days: Math.max(0, c.RULE.debtGrace - (d - (s.debtSince || d))) }));
      if (s.fall) h += li('red', LU.t('crew.panelFall'), LU.t('crew.panelFallDesc', { days: Math.max(0, s.fall.until - d) }));
      if (s.promise) h += li('', LU.t('crew.panelPromise', { amount: money(s.promise.amount) }), LU.t(s.promise.served != null ? 'crew.panelPromiseServed' : 'crew.panelPromiseWait'));
      if (s.war && c.member()) h += li('red', LU.t('crew.panelWar'), LU.t('crew.panelWarDesc', { days: Math.max(0, s.war.until - d) }));
      for (const k of Object.keys(s.named)) {
        const x = s.named[k];
        h += li(x.hit != null ? 'red' : '', LU.t('crew.panelName.' + k), LU.t(x.hit != null ? 'crew.panelNameHit' : 'crew.panelNameLent', { days: d - x.day }));
      }
      if (s.earned > 0) h += li('', LU.t('crew.panelEarned'), money(s.earned));
      return h + '</ul>';
    },
  });

  LU.crew.DEN = DEN;
})(globalThis.LU);
