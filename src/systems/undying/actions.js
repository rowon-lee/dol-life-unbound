/* 죽지 않는 몸 동작: 고치러 가는 곳 둘.
 *   병원 로비(Hospital Foyer)  "장기 이식 창구"를 펼친다. 대기 등록(검사비) → 장기가 나오면 7일 안에 수술. 면역억제제(14일치).
 *                              값은 한 번에 다 낸다(외상 없음).
 *   머 스트리트(Mer Street)    죽지 않는 몸이거나 고친 부위가 있으면 "뒷골목 시술소"(LU Backroom)가 보인다. 21~4시만.
 *                              암시장 장기 이식, 기계 부품, 정비, 싼 면역억제제. 현금만 받는다. */
(function (LU) {
  'use strict';
  const U = () => LU.undying;
  const st = () => LU.state.sys('undying');
  const money = (p) => LU.game.money(p);
  const name = (p) => LU.t('undying.part.' + p);

  const PLACE = { backroom: 'LU Backroom', street: 'Mer Street' };
  let deskOpen = false;

  function backroomOpen(now) {
    const h = U().REPAIR.backroomHours;
    return now.hour >= h[0] || now.hour < h[1];
  }
  const cash = (V) => LU.game.get('money', V);
  const parts = () => st().parts || {};
  const wait = () => st().wait || {};
  const grafts = () => Object.keys(parts()).filter((p) => parts()[p].kind === 'graft');
  const mechs = () => Object.keys(parts()).filter((p) => parts()[p].kind === 'mech');
  /** 고칠 거리가 있는 부위(이미 이식·기계가 들어간 곳은 뺀다) */
  const broken = (table) => Object.keys(table).filter((p) => !parts()[p] && U().worth(p));
  const involved = () => st().undying || Object.keys(parts()).length > 0 || Object.keys(wait()).length > 0;

  function deskRows(V) {
    const out = [{ label: 'undying.deskDesc', note: true }];
    for (const p of Object.keys(U().GRAFT)) {
      if (parts()[p]) continue;
      const w = wait()[p];
      const d = LU.state.core().day;
      if (!w) {
        if (!U().worth(p) || !st().undying) continue;
        const fee = LU.pay.price(U().REPAIR.registerFee);
        const a = { id: 'undyingRegister', arg: p, minutes: 90, label: 'undying.act.register', vars: { part: name(p), price: money(fee) } };
        if (!LU.pay.canPay(fee, V)) a.disabled = 'econ.notEnough';
        out.push(a);
      } else if (d < w.ready) {
        out.push({ label: 'undying.act.waiting', note: true, vars: { part: name(p), days: w.ready - d } });
      } else {
        const price = U().graftPrice(p, 'hospital');
        const a = { id: 'undyingGraft', arg: p, minutes: U().REPAIR.surgeryMinutes.hospital, label: 'undying.act.graft', vars: { part: name(p), price: money(price), days: w.until - d + 1 } };
        if (!LU.pay.canPay(price, V)) a.disabled = 'undying.noCredit';
        out.push(a);
      }
    }
    if (grafts().length) out.push(suppRow('hospital', V));
    return out;
  }

  function suppRow(src, V) {
    const price = LU.pay.price(U().REPAIR.suppPrice[src]);
    const a = { id: 'undyingSupp', arg: src, minutes: src === 'hospital' ? 20 : 5, label: 'undying.act.supp.' + src, vars: { price: money(price), days: U().REPAIR.suppDays } };
    if (src === 'black' ? cash(V) < price : !LU.pay.canPay(price, V)) a.disabled = src === 'black' ? 'undying.cashOnly' : 'econ.notEnough';
    return a;
  }

  function backroomRows(V, now) {
    const out = [{ label: 'undying.backroomDesc', note: true }];
    const open = backroomOpen(now);
    const row = (a, price) => {
      if (!open) a.disabled = 'undying.backroomClosed';
      else if (cash(V) < price) a.disabled = 'undying.cashOnly';
      out.push(a);
    };
    for (const p of broken(U().GRAFT)) {
      const price = U().graftPrice(p, 'black');
      row({ id: 'undyingBlack', arg: p, minutes: U().REPAIR.surgeryMinutes.black, label: 'undying.act.black', vars: { part: name(p), price: money(price) } }, price);
    }
    for (const p of broken(U().MECH)) {
      const price = U().mechPrice(p);
      row({ id: 'undyingMech', arg: p, minutes: U().REPAIR.surgeryMinutes.mech, label: 'undying.act.mech.' + p, vars: { price: money(price) } }, price);
    }
    for (const p of mechs()) {
      const price = U().servicePrice(p);
      row({ id: 'undyingService', arg: p, minutes: U().REPAIR.surgeryMinutes.service, label: 'undying.act.service', vars: { part: name(p), price: money(price), pct: Math.round(parts()[p].wear * 100) } }, price);
    }
    if (grafts().length) {
      const a = suppRow('black', V);
      if (!open) a.disabled = 'undying.backroomClosed';
      out.push(a);
    }
    out.push({ label: 'undying.backroomExit', to: PLACE.street, minutes: 3, last: true });
    return out;
  }

  LU.actions.register({
    ids: ['undyingDesk', 'undyingRegister', 'undyingGraft', 'undyingSupp', 'undyingBlack', 'undyingMech', 'undyingService'],
    requires: { 'Hospital Foyer': 'Hospital front', 'Mer Street': 'Docks' },
    available(passage, V, now) {
      const s = st();
      if (!s) return [];
      if (passage === PLACE.backroom) return backroomRows(V, now);
      if (!LU.actions.decent(V)) return [];
      // 개조 시스템이 시술소를 알려 주면(상태 cwBackroom) 죽지 않는 몸이 아니어도 머 거리에서 보인다
      if (passage === PLACE.street && !involved() && LU.conditions.has('cwBackroom')) {
        const a = { label: 'undying.backroom', to: PLACE.backroom, minutes: 5 };
        if (!backroomOpen(now)) a.disabled = 'undying.backroomClosed';
        return [a];
      }
      if (!involved()) return [];
      if (passage === 'Hospital Foyer') {
        const ready = Object.keys(wait()).some((p) => LU.state.core().day >= wait()[p].ready);
        const out = [{ id: 'undyingDesk', minutes: 0, label: deskOpen ? 'undying.deskClose' : ready ? 'undying.deskReady' : 'undying.desk' }];
        if (deskOpen) out.push(...deskRows(V));
        return out;
      }
      if (passage === PLACE.street) {
        const a = { label: 'undying.backroom', to: PLACE.backroom, minutes: 5 };
        if (!backroomOpen(now)) a.disabled = 'undying.backroomClosed';
        return [a];
      }
      return [];
    },
    run(id, arg, V, now) {
      if (id === 'undyingDesk') {
        deskOpen = !deskOpen;
        return null;
      }
      if (id === 'undyingRegister') {
        const fee = LU.pay.price(U().REPAIR.registerFee);
        if (!st().undying || !U().GRAFT[arg] || wait()[arg] || !U().worth(arg) || !LU.pay.charge(fee, V, 'medical')) return null;
        const days = U().register(arg);
        return { key: 'undying.done.register', vars: { part: name(arg), price: money(fee), days } };
      }
      if (id === 'undyingGraft') {
        const w = wait()[arg];
        const d = LU.state.core().day;
        if (!w || d < w.ready || d > w.until) return null;
        const price = U().graftPrice(arg, 'hospital');
        if (!LU.pay.charge(price, V, 'medical')) return null;
        U().transplant(arg, 'hospital');
        deskOpen = false;
        return { key: 'undying.done.graft.hospital', vars: { part: name(arg), price: money(price) } };
      }
      if (id === 'undyingSupp') {
        const src = arg === 'black' ? 'black' : 'hospital';
        if (!grafts().length) return null;
        if (src === 'black' && !backroomOpen(now)) return null;
        const price = LU.pay.price(U().REPAIR.suppPrice[src]);
        if (src === 'black' && cash(V) < price) return null;
        if (!LU.pay.charge(price, V, 'medical')) return null;
        U().buySupp(src);
        return { key: 'undying.done.supp.' + src, vars: { price: money(price), days: U().REPAIR.suppDays } };
      }
      if (!backroomOpen(now)) return null;
      if (id === 'undyingBlack') {
        if (!U().GRAFT[arg] || parts()[arg] || !U().worth(arg)) return null;
        const price = U().graftPrice(arg, 'black');
        if (cash(V) < price || !LU.pay.charge(price, V, 'medical')) return null;
        const r = U().transplant(arg, 'black');
        return { key: 'undying.done.graft.' + (r.scam ? 'scam' : 'black'), vars: { part: name(arg), price: money(price) } };
      }
      if (id === 'undyingMech') {
        if (!U().MECH[arg] || parts()[arg] || !U().worth(arg)) return null;
        const price = U().mechPrice(arg);
        if (cash(V) < price || !LU.pay.charge(price, V, 'medical')) return null;
        U().implant(arg);
        return { key: 'undying.done.mech.' + arg, vars: { price: money(price) } };
      }
      if (id === 'undyingService') {
        const x = parts()[arg];
        if (!x || x.kind !== 'mech') return null;
        const price = U().servicePrice(arg);
        if (cash(V) < price || !LU.pay.charge(price, V, 'medical')) return null;
        U().service(arg);
        return { key: 'undying.done.service', vars: { part: name(arg), price: money(price) } };
      }
      return null;
    },
  });

  LU.undying.PLACE = PLACE;
  LU.undying.backroomOpen = backroomOpen;
})(globalThis.LU);
