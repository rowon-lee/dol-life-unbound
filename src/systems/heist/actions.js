/* 한탕 동작.
 *   컨테이너 사무실(LU Den): 큰 건 의논(표적 고르기), 공범 고르기·빼기, 장비 사기, 계획 접기,
 *                            일련번호 지폐 세탁, 장물 넘기기, 입막음 돈 주기.
 *   표적 자리: 사전 조사(한 시간), 실행(표적 시각, LU Scene).
 *   전당포(LU Pawnshop) 밤 21~3시: 뒷문에 장물 넘기기. */
(function (LU) {
  'use strict';
  const H = () => LU.heist;
  const st = () => LU.state.sys('heist');
  const money = (p) => LU.game.money(p);
  const DEN = 'LU Den';
  const PAWN = 'LU Pawnshop';
  const SCENE = 'LU Scene';
  const cash = (V) => LU.game.get('money', V);
  const pct = (x) => Math.round(x * 100);

  function requires() {
    const out = {};
    for (const k of Object.keys(LU.heistData.TARGETS)) {
      const T = LU.heistData.TARGETS[k];
      if (T.need) out[T.place] = T.need;
    }
    return out;
  }

  function denRows(V, now) {
    const h = H();
    const s = st();
    const out = [];
    const d = now.dayIndex;
    if (h.canPlan() || s.plan) {
      const p = s.plan;
      if (!p) {
        const why = h.planBlocked();
        out.push({ label: 'heist.denNote', note: true });
        for (const k of Object.keys(h.TARGETS)) {
          const T = h.TARGETS[k];
          const a = { id: 'heistPlan', arg: k, minutes: 30, label: 'heist.plan', vars: { place: LU.t('heist.target.' + k), take: money(LU.pay.price(T.take[1])), crew: T.crew } };
          if (why) a.disabled = why === 'heist.why.cooldown' ? 'heist.why.cooldownDays' : why;
          if (why === 'heist.why.cooldown') a.disabledVars = { days: h.RULE.cooldown - (d - s.last) };
          out.push(a);
        }
      } else {
        const T = h.TARGETS[p.k];
        out.push({ label: 'heist.planNote', note: true, vars: { place: LU.t('heist.target.' + p.k), intel: p.intel, days: Math.max(0, h.RULE.planDays - (d - p.day)), hours: LU.t('heist.hours.' + p.k), crew: p.crew.length, max: T.crew } });
        for (const x of p.crew) out.push({ id: 'heistFire', arg: x.n, minutes: 10, label: 'heist.fire', vars: { nick: h.nick(x), role: LU.t('heist.role.' + x.role) } });
        if (p.crew.length < T.crew) {
          for (const x of h.roster()) out.push({ id: 'heistHire', arg: x.n, minutes: 20, label: 'heist.hire', vars: { nick: h.nick(x), role: LU.t('heist.role.' + x.role), skill: pct(x.skill), cut: pct(x.cut) } });
        }
        for (const g of Object.keys(h.GEAR)) {
          if (p.gear[g]) continue;
          const price = h.gearPrice(g);
          const a = { id: 'heistGear', arg: g, minutes: 15, label: 'heist.gear.' + g, vars: { price: money(price) } };
          if (cash(V) < price) a.disabled = 'heist.why.cash';
          out.push(a);
        }
        out.push({ id: 'heistDrop', minutes: 5, label: 'heist.drop' });
      }
    }
    if (s.hot) {
      const fee = h.launderCost();
      const a = { id: 'heistLaunder', minutes: 30, label: 'heist.launder', vars: { amount: money(s.hot.amount), fee: money(fee) } };
      if (cash(V) < fee) a.disabled = 'heist.why.cash';
      out.push(a);
    }
    if (s.goods > 0) out.push({ id: 'heistFence', arg: 'den', minutes: 30, label: 'heist.fenceDen', vars: { amount: money(Math.round(s.goods * h.RULE.fence.den)) } });
    if (s.blackmail && s.blackmail.asked) {
      const a = { id: 'heistHush', minutes: 15, label: 'heist.hush', vars: { nick: LU.t('heist.nick.' + s.blackmail.nick), amount: money(s.blackmail.amount) } };
      if (cash(V) < s.blackmail.amount) a.disabled = 'heist.why.cash';
      out.push(a);
    }
    return out;
  }

  function pawnNight(now) {
    return now.hour >= 21 || now.hour < 3;
  }

  LU.actions.register({
    ids: ['heistPlan', 'heistHire', 'heistFire', 'heistGear', 'heistDrop', 'heistCase', 'heistGo', 'heistLaunder', 'heistFence', 'heistHush'],
    requires: requires(),
    available(passage, V, now) {
      const h = H();
      const s = st();
      if (!h || !s || !LU.actions.decent(V)) return [];
      if (passage === DEN) {
        const [a, b] = LU.crewData.RULE.hours; // 사무실에 사람이 있는 시각(뒷골목 정의 데이터)
        if (!(now.hour >= a || now.hour < b) || LU.conditions.has('crewMarked')) return [];
        return denRows(V, now);
      }
      const out = [];
      if (passage === PAWN && s.goods > 0 && pawnNight(now)) out.push({ id: 'heistFence', arg: 'pawn', minutes: 30, label: 'heist.fencePawn', vars: { amount: money(Math.round(s.goods * h.RULE.fence.pawn)) } });
      const p = s.plan;
      if (p && h.TARGETS[p.k].place === passage) {
        const c = { id: 'heistCase', minutes: h.RULE.caseMinutes, label: 'heist.case', vars: { intel: p.intel } };
        if (p.intel >= 100) c.disabled = 'heist.why.intelFull';
        out.push(c);
        const g = { id: 'heistGo', minutes: 90, label: 'heist.go', vars: { place: LU.t('heist.target.' + p.k), crew: p.crew.length }, to: SCENE };
        const why = h.goBlocked(now);
        if (why) {
          g.disabled = why;
          delete g.to;
          if (why === 'heist.why.hours') g.disabledVars = { hours: LU.t('heist.hours.' + p.k) };
        }
        out.push(g);
      }
      return out;
    },
    run(id, arg, V, now) {
      const h = H();
      const s = st();
      if (id === 'heistPlan') return h.startPlan(arg) ? { key: 'heist.done.plan', vars: { place: LU.t('heist.target.' + arg), days: h.RULE.planDays } } : null;
      if (id === 'heistHire') {
        const x = h.hire(arg);
        return x ? { key: 'heist.done.hire', vars: { nick: h.nick(x) } } : null;
      }
      if (id === 'heistFire') {
        const x = h.fire(arg);
        return x ? { key: 'heist.done.fire', vars: { nick: h.nick(x) } } : null;
      }
      if (id === 'heistGear') {
        const r = h.buyGear(arg, V);
        return r ? { key: 'heist.done.gear', vars: { item: LU.t('heist.gearName.' + arg), price: money(r.price) } } : null;
      }
      if (id === 'heistDrop') return h.dropPlan() ? { key: 'heist.done.drop' } : null;
      if (id === 'heistCase') {
        const r = h.caseIt();
        return r ? { key: r.seen ? 'heist.done.caseSeen' : 'heist.done.case', vars: { intel: r.intel } } : null;
      }
      if (id === 'heistGo') {
        if (h.goBlocked(now)) return null;
        const r = h.execute(V, LU.actions.passage());
        if (!r) return null;
        if (r.out !== 'caught') {
          // 붙잡히지 않았으면 장면은 여기서 만든다(붙잡히면 법이 만든다)
          LU.events.emit('law:scene', { title: 'heist.scene', lines: r.lines, exits: [{ label: 'heist.exit.away', to: r.out === 'abort' ? LU.actions.passage() || DEN : DEN, minutes: 30 }] });
        }
        return null;
      }
      if (id === 'heistLaunder') {
        const r = h.launder(V);
        return r ? { key: 'heist.done.launder', vars: { fee: money(r.fee) } } : null;
      }
      if (id === 'heistFence') {
        const r = h.fence(arg, V);
        if (!r) return null;
        if (r.caught) return null;
        return { key: 'heist.done.fence', vars: { amount: money(r.got) } };
      }
      if (id === 'heistHush') {
        const r = h.payBlackmail(V);
        return r ? { key: 'heist.done.hush', vars: { amount: money(r.amount) } } : null;
      }
      return null;
    },
  });

  /* ---------- 화면 ---------- */
  LU.panel.row({
    id: 'heist',
    icon: 'safe',
    order: 43,
    get() {
      const s = st();
      if (!s || LU.state.core().day == null) return null;
      const d = LU.state.core().day;
      if (s.blackmail && s.blackmail.asked) return { label: LU.t('heist.label'), desc: LU.t('heist.row.blackmail', { days: Math.max(0, s.blackmail.due - d) }), level: 6, fill: 1 };
      if (s.hot) return { label: LU.t('heist.label'), desc: LU.t('heist.row.hot', { days: Math.max(0, s.hot.until - d) }), level: 5, fill: 0.8 };
      if (s.plan) return { label: LU.t('heist.label'), desc: LU.t('heist.row.plan', { place: LU.t('heist.target.' + s.plan.k), intel: s.plan.intel }), level: 3, fill: s.plan.intel / 100 };
      if (s.goods > 0) return { label: LU.t('heist.label'), desc: LU.t('heist.row.goods', { amount: money(s.goods) }), level: 3, fill: 0.5 };
      return null;
    },
  });

  LU.panel.add({
    id: 'heist',
    icon: 'safe',
    order: 17.5, // 뒷골목 다음
    html(V, esc) {
      const s = st();
      const d = LU.state.core().day;
      if (!s || d == null) return '';
      if (!s.plan && !s.hot && !s.goods && !s.blackmail && !s.done && !s.threats.length) return '';
      let h = '<h4>' + esc(LU.t('heist.title')) + '</h4><ul class="lu-conds">';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const p = s.plan;
      if (p) {
        h += li('', LU.t('heist.panelPlan', { place: LU.t('heist.target.' + p.k) }), LU.t('heist.panelPlanDesc', { intel: p.intel, days: Math.max(0, H().RULE.planDays - (d - p.day)), hours: LU.t('heist.hours.' + p.k) }));
        for (const x of p.crew) h += li('', H().nick(x), LU.t('heist.panelCrew', { role: LU.t('heist.role.' + x.role), skill: pct(x.skill), cut: pct(x.cut) }));
        const gear = Object.keys(p.gear).map((g) => LU.t('heist.gearName.' + g));
        if (gear.length) h += li('', LU.t('heist.panelGear'), gear.join(', '));
      }
      if (s.hot) h += li('red', LU.t('heist.panelHot', { amount: money(s.hot.amount) }), LU.t('heist.panelHotDesc', { days: Math.max(0, s.hot.until - d) }));
      if (s.goods > 0) h += li('', LU.t('heist.panelGoods', { amount: money(s.goods) }), LU.t('heist.panelGoodsDesc'));
      if (s.blackmail && s.blackmail.asked) h += li('red', LU.t('heist.panelBlackmail', { nick: LU.t('heist.nick.' + s.blackmail.nick), amount: money(s.blackmail.amount) }), LU.t('heist.panelBlackmailDesc', { days: Math.max(0, s.blackmail.due - d) }));
      if (s.done) h += li('', LU.t('heist.panelDone', { n: s.done }), LU.t('heist.panelEarned', { amount: money(s.earned) }));
      return h + '</ul>';
    },
  });
})(globalThis.LU);
