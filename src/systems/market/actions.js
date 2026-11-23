/* 몸값 시장 동작.
 *   부두 뒷골목 시술소(LU Backroom)  수집상: 피 한 봉·골수·장기 팔기, 빚이 있으면 선금, 계약 봉투 갚기. 21~4시, 현금.
 *   3층 의원(LU Clinic)             혈장 채취. 낮에만(가면 시스템의 의원 시간). 검체 기록이 남는다.
 *   거리                            추적이 꼬리 단계를 넘으면 평범한 거리에서 끌려간다(밤, 사냥 단계면 낮에도).
 * 모두 죽지 않는 몸일 때만 보인다. 시술소 나가기 줄(영생 시스템)은 맨 아래에 그대로 둔다. */
(function (LU) {
  'use strict';
  const M = () => LU.market;
  const st = () => LU.state.sys('market');
  const money = (p) => LU.game.money(p);
  const DAY = 1440;

  const PLACE = { backroom: 'LU Backroom', clinic: 'LU Clinic' };
  let open = false; // 수집상 목록을 펼쳤는지

  function backroomOpen(now) {
    const h = M().RULE.hours;
    return now.hour >= h[0] || now.hour < h[1];
  }
  function clinicOpen(now) {
    const h = M().RULE.clinicHours[now.weekDay];
    return !!h && now.hour >= h[0] && now.hour < h[1];
  }
  const isUndying = () => LU.conditions.has('undying');

  function goodRow(what, B) {
    const G = M().GOODS[what];
    const why = M().refusal(what, B);
    const a = { id: 'marketSell', arg: what, minutes: G.minutes, label: 'market.act.' + what, vars: { price: money(M().price(what, 'black', B)) } };
    if (why) a.disabled = why;
    return a;
  }

  function backroomRows(V, now) {
    const s = st();
    const B = M().body();
    const out = [{ id: 'marketOpen', minutes: 0, label: open ? 'market.brokerClose' : 'market.broker' }];
    if (!open) return out;
    out.push({ label: 'market.brokerDesc', note: true });
    const closed = !backroomOpen(now);
    const push = (a) => {
      if (closed && !a.note) a.disabled = 'undying.backroomClosed';
      out.push(a);
    };
    if (s.contract) {
      const a = { id: 'marketDeliver', minutes: 40, label: 'market.act.deliver', vars: { bags: s.contract.bags, days: Math.max(0, s.contract.due - LU.state.core().day) } };
      const why = M().refusal('blood', B);
      if (why) a.disabled = why;
      push(a);
    } else if (M().pressure() >= M().RULE.offerAt) {
      push({ id: 'marketAdvance', minutes: 15, label: 'market.act.advance', vars: { amount: money(M().advanceAmount()), bags: M().RULE.bags, every: M().RULE.every } });
    }
    push(goodRow('blood', B));
    push(goodRow('marrow', B));
    for (const what of M().ORGANS) push(goodRow(what, B));
    return out;
  }

  function clinicRows(V, now) {
    const B = M().body();
    const out = [{ label: 'market.clinicDesc', note: true }];
    const a = { id: 'marketPlasma', minutes: 60, label: 'market.act.plasma', vars: { price: money(M().price('blood', 'clinic', B)) } };
    const why = M().refusal('blood', B);
    if (!clinicOpen(now)) a.disabled = 'mask.clinicClosed';
    else if (why) a.disabled = why;
    out.push(a);
    return out;
  }

  LU.actions.register({
    ids: ['marketOpen', 'marketSell', 'marketAdvance', 'marketDeliver', 'marketPlasma'],
    available(passage, V, now) {
      if (!st() || !isUndying()) return [];
      if (passage === PLACE.backroom) return backroomRows(V, now);
      if (passage === PLACE.clinic) return clinicRows(V, now);
      return [];
    },
    run(id, arg, V, now) {
      if (id === 'marketOpen') {
        open = !open;
        return null;
      }
      if (id === 'marketPlasma') {
        if (!clinicOpen(now)) return null;
        const r = M().sell('blood', 'clinic', V);
        return r ? { key: 'market.done.plasma', vars: { price: money(r.amount), n: st().file } } : null;
      }
      if (!backroomOpen(now)) return null;
      if (id === 'marketSell') {
        const r = M().sell(arg, 'black', V);
        if (!r) return null;
        let key = 'market.done.' + arg;
        if (r.cheated) key = 'market.done.cheated';
        const extra = [];
        if (r.thin) extra.push(LU.t('market.done.thin', { part: LU.t('undying.part.' + r.thin) }));
        if (r.infect) extra.push(LU.t('market.done.infect'));
        if (r.cheated) return { key, vars: { what: LU.t('market.what.' + arg), price: money(r.amount), more: extra.length ? ' ' + extra.join(' ') : '' } };
        return { key, vars: { price: money(r.amount), more: extra.length ? ' ' + extra.join(' ') : '' } };
      }
      if (id === 'marketAdvance') {
        const C = M().takeAdvance(V);
        return C ? { key: 'market.done.advance', vars: { amount: money(C.advance), bags: C.bags, every: M().RULE.every } } : null;
      }
      if (id === 'marketDeliver') {
        const r = M().deliver(V);
        if (!r) return null;
        return { key: r.left > 0 ? 'market.done.deliver' : 'market.done.paidOff', vars: { bags: r.left } };
      }
      return null;
    },
  });

  /* ---------- 거리에서 끌려감 ---------- */
  const STREET = /Street$/;
  /** 원본 거리가 평소 갈래로 그려졌는지: 다른 거리로 가는 링크가 둘 이상(도시 시스템의 강도와 같은 기준) */
  function plainStreet(passage) {
    if (typeof document === 'undefined' || !document.querySelectorAll) return true;
    let n = 0;
    for (const a of document.querySelectorAll('#passages [data-passage]')) {
      const to = a.getAttribute('data-passage');
      if (to !== passage && STREET.test(to)) n++;
      if (n >= 2) return true;
    }
    return false;
  }

  /** 패시지가 끝날 때: 밤거리에서 끌려간다 */
  function onPassage(V, passage) {
    const s = st();
    const T = LU.clock.now();
    const last = s.lastSeen;
    s.lastSeen = T;
    if (!V || V.statFreeze === true || !isUndying() || last == null) return null;
    if (!passage || !STREET.test(passage) || !V.outside || !LU.actions.decent(V)) return null;
    if (s.lastTaken != null && T - s.lastTaken < M().RULE.takeGap) return null;
    const minutes = Math.max(0, Math.min(30, T - last));
    if (minutes <= 0) return null;
    const hour = Math.floor((((T % DAY) + DAY) % DAY) / 60);
    const rate = M().takeRate(hour);
    if (!(rate > 0) || LU.rng.random() >= 1 - Math.exp(-rate * minutes)) return null;
    if (!plainStreet(passage)) return null;
    return M().taken(V, 'street');
  }

  // market.js의 passage:end가 먼저 돌고 나서 여기서 끌려가므로, 끌려간 줄은 여기서 바로 붙인다
  LU.events.on('passage:end', (V) => {
    try {
      if (LU.state.core().lastStamp == null) return;
      onPassage(V || (typeof State !== 'undefined' ? State.variables : null), LU.actions.passage());
      const s = st();
      if (s.fresh.length) {
        LU.actions.noteNow(s.fresh.map((n) => LU.t(n.key, n.vars)), 'red');
        s.fresh = [];
      }
    } catch (e) {
      console.error('[LU] 몸값 시장 거리 갱신 실패', e);
    }
  });

  LU.market.PLACE = PLACE;
  LU.market.onPassage = onPassage;
  LU.market.backroomOpen = backroomOpen;
})(globalThis.LU);
