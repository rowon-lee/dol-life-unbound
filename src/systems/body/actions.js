/* 몸 동작: 다친 곳 돌보기.
 *   고아원 화장실(Bathroom)  응급처치 (구급상자. 응급처치 자격증이 있으면 더 잘 낫는다)
 *   병원 로비(Hospital Foyer) 진료 받기 (돈. 골절은 깁스, 감기는 약 처방)
 *   병원 약국(Pharmacy)       진통제, 감기약
 * 막 다친 직후에는 지금 화면 아래에 한 줄로 알린다(전투 중에는 미룬다).
 * 돈은 LU.pay로만 낸다. */
(function (LU) {
  'use strict';
  const B = LU.body;

  // 진료비(펜스, 물가 1 기준). 부상 하나마다, 감기는 따로
  const FEE = { bruise: 1500, cut: 2500, burn: 3000, sprain: 4000, concussion: 6000, fracture: 15000, flu: 2000 };
  const DRUG = { painkiller: 400, coldMeds: 600 };

  const st = () => LU.state.sys('body');
  const treatable = (inj) => (inj.t === 'fracture' ? inj.care !== 'cast' : inj.care !== 'clinic');
  const aidable = (inj) => inj.t !== 'fracture' && inj.care === 'none';

  function clinicFee() {
    const s = st();
    let base = 0;
    for (const inj of s.injuries) if (treatable(inj)) base += FEE[inj.t] || 0;
    if (s.flu && s.flu.care !== 'meds') base += FEE.flu;
    return base ? LU.pay.price(base) : 0;
  }

  function pharmacyOpen(V) {
    return !(V.daily && V.daily.pharm && V.daily.pharm.closed);
  }

  /** 막 다친 것 알림 문장 키 목록을 꺼낸다(한 번만). 전투 중에는 미룬다 */
  function takeNotes(V) {
    const s = st();
    if (!s || !s.fresh.length || (V && V.combat === 1)) return [];
    const out = s.fresh.map((x) => ({ key: 'body.note.' + (x.src === 'work' ? 'work' : 'hurt'), vars: { what: B.injuryName(x) } }));
    s.fresh = [];
    return out;
  }

  // 부상 판정은 패시지가 다 그려진 뒤(:passageend)라서, 지금 화면 아래에 바로 한 줄 붙인다
  if (typeof document !== 'undefined') {
    LU.events.on('passage:end', (V) => {
      try {
        const notes = takeNotes(V);
        const box = notes.length && document.querySelector('#passages .passage');
        if (!box) return;
        const d = document.createElement('div');
        d.className = 'lu-actions lu-body-note';
        for (const n of notes) {
          const span = document.createElement('span');
          span.className = 'lu-actions-msg red';
          span.textContent = LU.t(n.key, n.vars);
          d.appendChild(span);
          d.appendChild(document.createElement('br'));
        }
        box.appendChild(d);
      } catch (e) {
        console.error('[LU] 부상 알림 실패', e);
      }
    });
  }

  LU.actions.register({
    ids: ['firstAid', 'clinic', 'painkiller', 'coldMeds'],
    requires: { 'Hospital Foyer': 'Hospital front', Pharmacy: 'Hospital Foyer' },
    available(passage, V, now) {
      const s = st();
      const out = [];
      if (passage === 'Bathroom') {
        if (s.injuries.some(aidable) || s.injuries.some((i) => i.bleed)) out.push({ id: 'firstAid', minutes: 15, label: 'act.firstAid' });
      } else if (passage === 'Hospital Foyer' && LU.actions.decent(V)) {
        const fee = clinicFee();
        if (fee) {
          const a = { id: 'clinic', minutes: 60, label: 'act.clinic', vars: { price: LU.game.money(fee) } };
          if (!LU.pay.canPay(fee, V)) a.disabled = 'econ.notEnough';
          out.push(a);
        }
      } else if (passage === 'Pharmacy' && LU.actions.decent(V) && pharmacyOpen(V)) {
        const pk = LU.pay.price(DRUG.painkiller);
        const a = { id: 'painkiller', minutes: 2, label: 'act.painkiller', vars: { price: LU.game.money(pk) } };
        if (LU.conditions.has('painkiller')) a.disabled = 'body.painkillerActive';
        else if (!LU.pay.canPay(pk, V)) a.disabled = 'econ.notEnough';
        out.push(a);
        if (s.flu && s.flu.care !== 'meds') {
          const cm = LU.pay.price(DRUG.coldMeds);
          const c = { id: 'coldMeds', minutes: 2, label: 'act.coldMeds', vars: { price: LU.game.money(cm) } };
          if (!LU.pay.canPay(cm, V)) c.disabled = 'econ.notEnough';
          out.push(c);
        }
      }
      return out;
    },
    run(id, arg, V) {
      const s = st();
      if (id === 'firstAid') {
        const list = s.injuries.filter((i) => aidable(i) || i.bleed);
        if (!list.length) return null;
        const pro = LU.conditions.has('cert', 'firstAid');
        for (const inj of list) {
          if (aidable(inj)) inj.care = pro ? 'aidPro' : 'aid';
          delete inj.bleed;
        }
        B.syncConditions();
        return { key: pro ? 'act.done.firstAidPro' : 'act.done.firstAid' };
      }
      if (id === 'clinic') {
        const fee = clinicFee();
        if (!fee || !LU.pay.charge(fee, V, 'clinic')) return null;
        let cast = false;
        for (const inj of s.injuries) {
          if (inj.t === 'fracture') {
            if (inj.care !== 'cast') cast = true;
            inj.care = 'cast';
          } else inj.care = 'clinic';
          delete inj.bleed;
        }
        if (s.flu) s.flu.care = 'meds';
        B.syncConditions();
        return { key: cast ? 'act.done.clinicCast' : 'act.done.clinic', vars: { price: LU.game.money(fee) } };
      }
      if (id === 'painkiller') {
        const p = LU.pay.price(DRUG.painkiller);
        if (LU.conditions.has('painkiller') || !LU.pay.charge(p, V, 'pharmacy')) return null;
        LU.conditions.apply('painkiller', { severity: 1, until: LU.clock.now() + B.RULE.painkillerMinutes, src: 'body' });
        LU.game.add('pain', -30, V);
        return { key: 'act.done.painkiller', vars: { price: LU.game.money(p) } };
      }
      if (id === 'coldMeds') {
        const p = LU.pay.price(DRUG.coldMeds);
        if (!s.flu || s.flu.care === 'meds' || !LU.pay.charge(p, V, 'pharmacy')) return null;
        s.flu.care = 'meds';
        return { key: 'act.done.coldMeds', vars: { price: LU.game.money(p) } };
      }
      return null;
    },
  });

  B.FEE = FEE;
  B.DRUG = DRUG;
  B.clinicFee = clinicFee;
  B.takeNotes = takeNotes;
})(globalThis.LU);
