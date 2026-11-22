/* 의료 동작: 병원 로비(Hospital Foyer)와 약국(Pharmacy).
 *   로비   진료 받기(부상 치료·감기·검사·처방). 돈이 모자라면 외상(청구서)으로. 미납이 너무 많거나 추심까지 갔으면 외상을 안 받아 준다.
 *          집중 치료(항생제가 듣는 병), 상담 치료(우울증), 청구서 내기.
 *   약국   진통제, 감기약, 처방약(처방전이 있을 때). 약사가 내쫓은 날($daily.pharm.closed)은 없음.
 * 돈은 LU.pay로만 낸다. 몸 치료는 이벤트(med:treat)로 몸에 맡긴다. */
(function (LU) {
  'use strict';
  const M = LU.med;
  const st = () => LU.state.sys('med');

  function pharmacyOpen(V) {
    return !(V.daily && V.daily.pharm && V.daily.pharm.closed);
  }

  const has = (pred) => st().ills.some(pred);
  const money = (p) => LU.game.money(p);

  LU.actions.register({
    ids: ['medClinic', 'medClinicBill', 'medIntensive', 'medTherapy', 'medPay', 'painkiller', 'coldMeds', 'medDrug'],
    requires: { 'Hospital Foyer': 'Hospital front', Pharmacy: 'Hospital Foyer' },
    available(passage, V) {
      const s = st();
      const out = [];
      if (!LU.actions.decent(V)) return out;
      if (passage === 'Hospital Foyer') {
        const q = M.quote();
        if (q.total) {
          if (LU.pay.canPay(q.total, V)) out.push({ id: 'medClinic', minutes: 60, label: 'act.medClinic', vars: { price: money(q.total) } });
          else {
            const a = { id: 'medClinicBill', minutes: 60, label: 'act.medClinicBill', vars: { price: money(q.total) } };
            if (!M.creditOk(q.total)) a.disabled = 'med.refused';
            out.push(a);
          }
        }
        if (has((x) => x.dx && M.ILL[x.id].drug === 'antibiotics' && x.sev >= 0.3)) {
          const p = LU.pay.price(M.FEE.intensive);
          const a = { id: 'medIntensive', minutes: 180, label: 'act.medIntensive', vars: { price: money(p) } };
          if (!LU.pay.canPay(p, V) && !M.creditOk(p)) a.disabled = 'med.refused';
          out.push(a);
        }
        if (has((x) => x.dx && x.id === 'depression')) {
          const p = LU.pay.price(M.FEE.therapy);
          const a = { id: 'medTherapy', minutes: 60, label: 'act.medTherapy', vars: { price: money(p) } };
          if (!LU.pay.canPay(p, V)) a.disabled = 'econ.notEnough';
          out.push(a);
        }
        for (const b of s.bills.slice(0, 4)) {
          const a = { id: 'medPay', arg: b.n, minutes: 5, label: 'act.medPay', vars: { n: b.n, price: money(b.amount) } };
          if (!LU.pay.canPay(b.amount, V)) a.disabled = 'econ.notEnough';
          out.push(a);
        }
      } else if (passage === 'Pharmacy' && pharmacyOpen(V)) {
        const pk = LU.pay.price(M.OTC.painkiller);
        const a = { id: 'painkiller', minutes: 2, label: 'act.painkiller', vars: { price: money(pk) } };
        if (LU.conditions.has('painkiller')) a.disabled = 'body.painkillerActive';
        else if (!LU.pay.canPay(pk, V)) a.disabled = 'econ.notEnough';
        out.push(a);
        const flu = LU.conditions.get('flu');
        if (flu && flu.care !== 'meds') {
          const cm = LU.pay.price(M.OTC.coldMeds);
          const c = { id: 'coldMeds', minutes: 2, label: 'act.coldMeds', vars: { price: money(cm) } };
          if (!LU.pay.canPay(cm, V)) c.disabled = 'econ.notEnough';
          out.push(c);
        }
        for (const d of Object.keys(M.DRUG)) {
          if (!s.rx[d]) continue;
          const p = LU.pay.price(M.DRUG[d].price);
          const x = { id: 'medDrug', arg: d, minutes: 5, label: 'act.medDrug', vars: { drug: LU.t('med.drug.' + d), price: money(p), days: M.DRUG[d].days } };
          if (!LU.pay.canPay(p, V)) x.disabled = 'econ.notEnough';
          out.push(x);
        }
      }
      return out;
    },
    run(id, arg, V) {
      const s = st();
      if (id === 'medClinic' || id === 'medClinicBill') {
        const q = M.quote();
        if (!q.total) return null;
        let how;
        if (id === 'medClinic') {
          how = LU.pay.charge(q.total, V, 'medical');
          if (!how) return null;
        } else {
          if (LU.pay.canPay(q.total, V) || !M.creditOk(q.total)) return null;
          M.bill(q.total, 'clinic');
          how = 'bill';
        }
        const r = M.treat();
        const found = r.found.map((x) => M.illName(x, true)).join(', ');
        const key = 'act.done.medClinic' + (how === 'bill' ? 'Bill' : '') + (r.cast ? 'Cast' : '');
        return { key: found ? key + 'Found' : key, vars: { price: money(q.total), found } };
      }
      if (id === 'medIntensive') {
        const p = LU.pay.price(M.FEE.intensive);
        if (LU.pay.charge(p, V, 'medical')) {
          M.intensive();
          return { key: 'act.done.medIntensive', vars: { price: money(p) } };
        }
        if (!M.creditOk(p)) return null;
        M.bill(p, 'intensive');
        M.intensive();
        return { key: 'act.done.medIntensiveBill', vars: { price: money(p) } };
      }
      if (id === 'medTherapy') {
        const p = LU.pay.price(M.FEE.therapy);
        if (!LU.pay.charge(p, V, 'medical') || !M.therapy()) return null;
        LU.events.emit('med:therapy', {});
        return { key: 'act.done.medTherapy', vars: { price: money(p) } };
      }
      if (id === 'medPay') {
        const b = s.bills.find((x) => x.n === arg);
        if (!b) return null;
        const amount = b.amount;
        return M.payBill(arg, V) ? { key: 'act.done.medPay', vars: { n: arg, price: money(amount) } } : null;
      }
      if (id === 'painkiller') {
        const p = LU.pay.price(M.OTC.painkiller);
        if (LU.conditions.has('painkiller') || !LU.pay.charge(p, V, 'pharmacy')) return null;
        LU.conditions.apply('painkiller', { severity: 1, until: LU.clock.now() + M.RULE.painkillerMinutes, src: 'med' });
        LU.game.add('pain', -30, V);
        M.dose();
        return { key: 'act.done.painkiller', vars: { price: money(p) } };
      }
      if (id === 'coldMeds') {
        const p = LU.pay.price(M.OTC.coldMeds);
        const flu = LU.conditions.get('flu');
        if (!flu || flu.care === 'meds' || !LU.pay.charge(p, V, 'pharmacy')) return null;
        LU.events.emit('med:treat', { flu: true });
        return { key: 'act.done.coldMeds', vars: { price: money(p) } };
      }
      if (id === 'medDrug') {
        if (!M.DRUG[arg] || !s.rx[arg]) return null;
        const p = LU.pay.price(M.DRUG[arg].price);
        if (!LU.pay.charge(p, V, 'pharmacy')) return null;
        M.takeDrug(arg);
        return { key: 'act.done.medDrug', vars: { drug: LU.t('med.drug.' + arg), price: money(p), days: M.DRUG[arg].days } };
      }
      return null;
    },
  });

  // 훔친 진통제(법률 시스템의 약국 절도): 산 것과 똑같이 듣는다
  LU.events.on('law:stolen', (e) => {
    try {
      if (!e || e.item !== 'painkiller') return;
      const V = typeof State !== 'undefined' ? State.variables : null;
      LU.conditions.apply('painkiller', { severity: 1, until: LU.clock.now() + M.RULE.painkillerMinutes, src: 'med' });
      if (V) LU.game.add('pain', -30, V);
      M.dose();
    } catch (err) {
      console.error('[LU] 훔친 진통제 처리 실패', err);
    }
  });
})(globalThis.LU);
