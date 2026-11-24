/* 연금·상속 동작
 *   시청(Town Hall, 평일 9~17시) 연금 창구: 청구하기. 늙지 않는 몸이 의심받은 날에는 지문으로 증명하기.
 *   지방법원(LU Court) 안 변호사 사무실(평일 10~16시): 브로커에게 서류를 맞춰 둔 동안 새 이름을 상속인으로 적은 유언 공증.
 *   인쇄소 뒷방(LU Broker, 20~4시): 같은 동안 옛 계좌 카드와 비밀번호를 브로커에게 맡기기. */
(function (LU) {
  'use strict';
  const E = () => LU.estate;
  const st = () => LU.state.sys('estate');
  const money = (p) => LU.game.money(p);

  const PLACE = { hall: 'Town Hall', hallCheck: 'Cliff Street', court: 'LU Court', broker: 'LU Broker' };
  const weekday = (now) => now.weekDay >= 2 && now.weekDay <= 6;
  const hallOpen = (now) => weekday(now) && now.hour >= E().PENSION.hours[0] && now.hour < E().PENSION.hours[1];
  const officeOpen = (now) => weekday(now) && now.hour >= E().ESTATE.hours[0] && now.hour < E().ESTATE.hours[1];
  const brokerOpen = (now) => {
    const h = E().ESTATE.broker.hours;
    return now.hour >= h[0] || now.hour < h[1];
  };

  function hallRows(V, now) {
    const s = st();
    const out = [];
    const a = { id: 'pensionClaim', minutes: 45, label: 'pension.act.claim' };
    // 청구 나이가 한참 먼 사람(서류 나이로 10살 넘게 남음)에게는 창구를 보이지 않는다. 받고 있는 중이면 아래에서 거른다
    if (!s.claim && E().paperAge() < E().PENSION.age - 10) return [];
    const why = E().blocker();
    if (!hallOpen(now)) a.disabled = 'pension.closed';
    else if (why === 'pension.why.already') return [];
    else if (why) {
      a.disabled = why;
      a.disabledVars = { age: E().PENSION.age, left: Math.max(0, E().PENSION.age - E().paperAge()) };
    } else if (s.doubt === LU.state.core().day) a.disabled = 'pension.why.doubtToday';
    out.push(a);
    if (hallOpen(now) && s.doubt === LU.state.core().day && !LU.conditions.has('alias') && !s.claim) {
      out.push({ id: 'pensionProve', minutes: 90, label: 'pension.act.prove' });
    }
    return out;
  }

  function officeRows(V, now) {
    const s = st();
    if (!s.ordered && !s.will) return [];
    if (s.will && s.will.gen === s.gen) return [{ label: 'estate.act.willDone', note: true }];
    const fee = E().willFee();
    const a = { id: 'estateWill', minutes: 90, label: 'estate.act.will', vars: { fee: money(fee) } };
    if (!officeOpen(now)) a.disabled = 'estate.officeClosed';
    else if (!LU.pay.canPay(fee, V)) a.disabled = 'econ.notEnough';
    return [a];
  }

  function brokerRows(V, now) {
    const s = st();
    if (!s.ordered) return [];
    if (s.handover && s.handover.gen === s.gen) return [{ label: 'estate.act.handoverDone', note: true }];
    const a = { id: 'estateHandover', minutes: 20, label: 'estate.act.handover', vars: { cut: Math.round(E().ESTATE.broker.cut * 100) } };
    if (!brokerOpen(now)) a.disabled = 'identity.closed';
    return [a];
  }

  LU.actions.register({
    ids: ['pensionClaim', 'pensionProve', 'estateWill', 'estateHandover'],
    requires: { [PLACE.hall]: PLACE.hallCheck },
    available(passage, V, now) {
      if (!st() || LU.state.core().lastStamp == null) return [];
      if (passage === PLACE.hall) return LU.actions.decent(V) ? hallRows(V, now) : [];
      if (passage === PLACE.court) return officeRows(V, now);
      if (passage === PLACE.broker) return brokerRows(V, now);
      return [];
    },
    run(id, arg, V, now) {
      if (id === 'pensionClaim') return hallOpen(now) ? E().claim() : null;
      if (id === 'pensionProve') return hallOpen(now) ? E().prove() : null;
      if (id === 'estateWill') {
        if (!officeOpen(now)) return null;
        const w = E().makeWill(V);
        return w ? { key: 'estate.done.will', vars: { fee: money(w.fee) } } : null;
      }
      if (id === 'estateHandover') {
        if (!brokerOpen(now)) return null;
        return E().handOver() ? { key: 'estate.done.handover', vars: { cut: Math.round(E().ESTATE.broker.cut * 100) } } : null;
      }
      return null;
    },
  });

  LU.estate.PLACE = PLACE;
})(globalThis.LU);
