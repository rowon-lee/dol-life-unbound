/* 신분 동작: 울프 스트리트 골목 안쪽 인쇄소 뒷방(LU Broker). 20~4시, 현금만.
 *   서류 맞추기(셋 중 하나) → 말투 교정·사망 위조 덧붙이기 → 다 되면 받기 → 옛 이름을 버린다.
 *   울프 스트리트는 평소 갈래(원본 Temple 링크가 있을 때)에만 문이 보인다. */
(function (LU) {
  'use strict';
  const I = () => LU.identity;
  const st = () => LU.state.sys('identity');
  const money = (p) => LU.game.money(p);
  const cash = (V) => LU.game.get('money', V);

  const PLACE = { broker: 'LU Broker', street: 'Wolf Street', check: 'Temple' };

  function brokerRows(V, now) {
    const s = st();
    const d = LU.state.core().day;
    const out = [{ label: 'identity.brokerDesc', note: true }];
    const isOpen = I().open(now);
    const row = (a, price) => {
      if (!isOpen) a.disabled = 'identity.closed';
      else if (price != null && cash(V) < price) a.disabled = 'identity.cashOnly';
      out.push(a);
    };
    const o = s.order;
    if (!I().independent()) out.push({ label: 'identity.needIndependence', note: true });
    else if (!o) {
      for (const t of I().TIERS) {
        const price = I().tierPrice(t);
        row({ id: 'identityOrder', arg: t, minutes: 40, label: 'identity.act.order.' + t, vars: { price: money(price), days: I().TIER[t].days } }, price);
      }
    } else if (o.status === 'making') {
      if (d < o.ready) out.push({ label: 'identity.act.waiting', note: true, vars: { days: o.ready - d } });
      else row({ id: 'identityPickup', minutes: 20, label: 'identity.act.pickup' });
      if (!o.voice) {
        const price = I().priceOf(I().RULE.voice.price);
        row({ id: 'identityVoice', minutes: 120, label: 'identity.act.voice', vars: { price: money(price), days: I().RULE.voice.days } }, price);
      }
      if (!o.death && LU.conditions.has('undying')) {
        const price = I().priceOf(I().RULE.death.price);
        row({ id: 'identityDeath', minutes: 60, label: 'identity.act.death', vars: { price: money(price), days: I().RULE.death.days } }, price);
      }
    } else if (o.status === 'held') {
      out.push({ label: 'identity.act.heldNote', note: true, vars: { days: Math.max(0, o.until - d) } });
      row({ id: 'identitySwitch', minutes: 180, label: o.death ? 'identity.act.switchDeath' : 'identity.act.switch' });
    }
    out.push({ label: 'identity.brokerExit', to: PLACE.street, minutes: 3, last: true });
    return out;
  }

  LU.actions.register({
    ids: ['identityOrder', 'identityPickup', 'identityVoice', 'identityDeath', 'identitySwitch'],
    requires: { [PLACE.street]: PLACE.check },
    available(passage, V, now) {
      if (!st()) return [];
      if (passage === PLACE.broker) return brokerRows(V, now);
      if (passage === PLACE.street && LU.actions.decent(V)) {
        const a = { label: 'identity.broker', to: PLACE.broker, minutes: 4 };
        if (!I().open(now)) a.disabled = 'identity.closed';
        return [a];
      }
      return [];
    },
    run(id, arg, V, now) {
      if (!I().open(now)) return null;
      if (id === 'identityOrder') {
        const o = I().order(arg, V);
        return o ? { key: 'identity.done.order.' + arg, vars: { price: money(o.paid), days: o.ready - LU.state.core().day } } : null;
      }
      if (id === 'identityVoice') {
        const p = I().addVoice(V);
        return p ? { key: 'identity.done.voice', vars: { price: money(p) } } : null;
      }
      if (id === 'identityDeath') {
        const p = I().addDeath(V);
        return p ? { key: 'identity.done.death', vars: { price: money(p) } } : null;
      }
      if (id === 'identityPickup') return I().pickup();
      if (id === 'identitySwitch') return I().switchTo(V);
      return null;
    },
  });

  LU.identity.PLACE = PLACE;
})(globalThis.LU);
