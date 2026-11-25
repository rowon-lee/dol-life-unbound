/* 탈것 동작.
 *   거리(평소 갈래: 다른 거리로 가는 링크가 둘 이상): 차가 서 있으면 "운전해서 가기" 펼침 → 갈 거리마다 한 줄(LU Drive).
 *     밤(22~4시)에 차가 없으면 차 훔치기(공구함). 엘크 거리에서 중고차 매매상(LU Garage)으로.
 *   매매상(9~19시, 일요일 휴무): 사기(현금·할부), 되팔기, 보험, 정기검사, 수리, 운전 연수.
 *   시청(평일 9~17시): 필기·원동기·자동차 시험, 자동차세·족쇄 풀기.
 *   경찰서: 보관소에서 차 찾기.
 *   컨테이너 사무실(LU Den, 사람이 있는 시각): 폐차장에 열쇠 넘기기, 넘기고 도난 신고(보험 사기), 몰래 고치기.
 *   LU Drive: 몰고 난 뒤 갈 곳(도착한 거리 또는 장면)으로 바로 넘긴다. */
(function (LU) {
  'use strict';
  const VH = () => LU.vehicle;
  const st = () => LU.state.sys('vehicle');
  const money = (p) => LU.game.money(p);
  const GARAGE = 'LU Garage';
  const DRIVE = 'LU Drive';
  const SCENE = 'LU Scene';
  const HALL = 'Town Hall';
  const STATION = 'Police Station';
  const DEN = 'LU Den';
  const ELK = 'Elk Street';
  const street = (p) => LU.t('vehicle.street.' + p);
  const model = (k) => LU.t('vehicle.model.' + k);
  const pct = (x) => Math.round(x * 100);

  /** 평소 갈래인지: 거리면 다른 거리로 가는 링크가 둘 이상, 시청·경찰서는 원본 나가는 길 */
  function requires(passage, content) {
    const MAP = LU.vehicleData.MAP;
    if (MAP[passage]) {
      let n = 0;
      for (const a of content.querySelectorAll('[data-passage]')) {
        const to = a.getAttribute('data-passage');
        if (to !== passage && MAP[to]) n++;
        if (n >= 2) return true;
      }
      return false;
    }
    const need = { [HALL]: 'Cliff Street', [STATION]: 'Barb Street' }[passage];
    if (!need) return true;
    return !!content.querySelector('[data-passage="' + need + '"]');
  }

  const garageOpen = (now) => now.weekDay !== 1 && now.hour >= VH().RULE.hours[0] && now.hour < VH().RULE.hours[1];
  const hallOpen = (now) => now.weekDay >= 2 && now.weekDay <= 6 && now.hour >= VH().RULE.hall[0] && now.hour < VH().RULE.hall[1];
  function denOpen(now) {
    const C = LU.crewData && LU.crewData.RULE;
    if (!C || LU.conditions.has('crewMarked')) return false;
    const [a, b] = C.hours;
    return now.hour >= a || now.hour < b;
  }

  function streetRows(passage, V, now) {
    const h = VH();
    const s = st();
    const v = s.v;
    const out = [];
    if (passage === ELK) {
      const a = { label: 'vehicle.garage', to: GARAGE, minutes: 3 };
      if (!garageOpen(now)) a.disabled = 'vehicle.why.garageClosed';
      out.push(a);
    }
    if (v && v.at === passage) {
      if (v.clamp) {
        out.push({ label: 'vehicle.clampNote', note: true, vars: { car: model(v.k) } });
        return out;
      }
      const why = h.driveBlocked(V);
      out.push({ id: 'vehMenu', minutes: 0, label: 'vehicle.menu', vars: { car: model(v.k), cond: Math.round(v.d), open: s.menu ? '▾' : '▸' } });
      if (why) out.push({ label: why, note: true });
      else if (s.menu) {
        const home = h.homeStreet();
        const dests = Object.keys(h.MAP)
          .filter((x) => x !== passage)
          .sort((a, b) => h.hops(passage, a) - h.hops(passage, b));
        for (const d of dests) {
          const n = h.hops(passage, d);
          const fuel = h.fuelFor(v.k, n);
          const a = { id: 'vehDrive', arg: d, minutes: h.minutesFor(v.k, n), label: d === home ? 'vehicle.driveHome' : fuel ? 'vehicle.driveTo' : 'vehicle.rideTo', vars: { place: street(d), fuel: money(fuel) }, to: DRIVE };
          if (fuel > 0 && !LU.pay.canPay(fuel, V)) {
            a.disabled = 'econ.notEnough';
            delete a.to;
          }
          out.push(a);
        }
      }
    }
    if (!v && (now.hour >= 22 || now.hour < 4)) {
      const a = { id: 'vehSteal', minutes: 20, label: 'vehicle.steal', to: SCENE };
      const why = h.stealBlocked(V, now.hour);
      if (why) {
        a.disabled = why;
        delete a.to;
      }
      out.push(a);
    }
    return out;
  }

  function garageRows(V, now) {
    const h = VH();
    const s = st();
    const v = s.v;
    const out = [];
    const exit = { label: 'vehicle.leaveGarage', to: ELK, minutes: 3, last: true };
    if (!garageOpen(now)) return [{ label: 'vehicle.garageClosedNote', note: true }, exit];
    out.push({ label: 'vehicle.lotNote', note: true });
    for (const x of h.lot()) {
      const price = h.priceOf(x);
      const a = { id: 'vehBuy', arg: x.n, minutes: 30, label: 'vehicle.buy', vars: { car: model(x.k), cond: x.d, price: money(price) } };
      const why = h.buyBlocked(x, 'cash') || (LU.pay.canPay(price, V) ? null : 'econ.notEnough');
      if (why) a.disabled = why;
      out.push(a);
      if (h.MODELS[x.k].cls !== 'bike') {
        const t = h.financeTerms(x);
        const f = { id: 'vehFinance', arg: x.n, minutes: 45, label: 'vehicle.buyFin', vars: { car: model(x.k), deposit: money(t.deposit), pay: money(t.pay), n: h.RULE.finance.n } };
        const why2 = h.buyBlocked(x, 'finance') || (LU.pay.canPay(t.deposit, V) ? null : 'econ.notEnough');
        if (why2) f.disabled = why2;
        out.push(f);
      }
    }
    if (v) {
      const here = v.at === ELK || v.at === 'garage';
      if (v.at === 'garage') {
        const price = h.repairPrice(false);
        const a = { id: 'vehRepair', minutes: 120, label: 'vehicle.pickUp', vars: { car: model(v.k), price: money(price) } };
        if (!LU.pay.canPay(price, V)) a.disabled = 'econ.notEnough';
        out.push(a);
      } else if (here && h.repairPrice(false) > 0) {
        const price = h.repairPrice(false);
        const a = { id: 'vehRepair', minutes: 120, label: 'vehicle.repair', vars: { car: model(v.k), cond: Math.round(v.d), price: money(price) } };
        if (!LU.pay.canPay(price, V)) a.disabled = 'econ.notEnough';
        out.push(a);
      }
      if (v.doc && !v.stolen && here && v.at !== 'garage') {
        const d = LU.state.core().day;
        const a = { id: 'vehInspect', minutes: 60, label: d > v.inspectDue ? 'vehicle.inspectLate' : 'vehicle.inspect', vars: { price: money(h.inspectPrice()), days: Math.max(0, v.inspectDue - d) } };
        if (!LU.pay.canPay(h.inspectPrice(), V)) a.disabled = 'econ.notEnough';
        out.push(a);
      }
      if (h.MODELS[v.k].insure) {
        if (v.ins) out.push({ id: 'vehUninsure', minutes: 10, label: 'vehicle.uninsure' });
        else {
          const a = { id: 'vehInsure', minutes: 20, label: 'vehicle.insure', vars: { price: money(h.insPrice()) } };
          const why = h.insureBlocked() || (LU.pay.canPay(h.insPrice(), V) ? null : 'econ.notEnough');
          if (why) a.disabled = why;
          out.push(a);
        }
      }
      const sell = { id: 'vehSell', minutes: 30, label: 'vehicle.sell', vars: { car: model(v.k), price: money(h.sellPrice()) } };
      const why = h.sellBlocked();
      if (why) sell.disabled = why;
      out.push(sell);
    }
    const l = s.lic;
    const lesson = { id: 'vehLesson', minutes: h.RULE.lesson.minutes, label: 'vehicle.lesson', vars: { price: money(LU.pay.price(h.RULE.lesson.price)), skill: pct(l.skill) } };
    if (l.skill >= 1) lesson.disabled = 'vehicle.why.skillFull';
    else if (!LU.pay.canPay(LU.pay.price(h.RULE.lesson.price), V)) lesson.disabled = 'econ.notEnough';
    out.push(lesson);
    out.push(exit);
    return out;
  }

  function hallRows(V, now) {
    const h = VH();
    const s = st();
    const l = s.lic;
    const v = s.v;
    const out = [];
    if (!hallOpen(now)) return out;
    const test = (kind) => {
      const fee = h.testFee(kind);
      const a = { id: 'vehTest', arg: kind, minutes: h.RULE.test.minutes, label: 'vehicle.test.' + kind, vars: { price: money(fee), skill: pct(l.skill) } };
      if (kind !== 'theory' && h.banned()) a.disabled = 'vehicle.why.banned';
      else if (!LU.pay.canPay(fee, V)) a.disabled = 'econ.notEnough';
      out.push(a);
    };
    if (!l.theory) test('theory');
    else {
      if (!l.moped && !l.car) test('moped');
      if (!l.car) test('car');
    }
    if (v && h.taxBill() > 0) {
      const a = { id: 'vehTax', minutes: 20, label: v.clamp ? 'vehicle.payTaxClamp' : 'vehicle.payTax', vars: { price: money(h.taxBill()) } };
      if (!LU.pay.canPay(h.taxBill(), V)) a.disabled = 'econ.notEnough';
      out.push(a);
    }
    return out;
  }

  function stationRows(V) {
    const h = VH();
    const v = st().v;
    if (!v || v.at !== 'impound') return [];
    const price = h.impoundPrice();
    const a = { id: 'vehRelease', minutes: 45, label: 'vehicle.release', vars: { car: model(v.k), price: money(price), days: Math.max(0, h.RULE.impound.days - (LU.state.core().day - v.imp)) } };
    if (!LU.pay.canPay(price, V)) a.disabled = 'econ.notEnough';
    return [a];
  }

  function denRows(V, now) {
    const h = VH();
    const v = st().v;
    if (!v || !denOpen(now)) return [];
    const out = [];
    if (v.at !== 'impound' && v.at !== 'garage') {
      out.push({ id: 'vehChop', arg: 'keys', minutes: 20, label: v.stolen ? 'vehicle.chopStolen' : 'vehicle.chop', vars: { car: model(v.k), price: money(h.chopPrice()) } });
      if (!v.stolen && v.ins) out.push({ id: 'vehChop', arg: 'fraud', minutes: 60, label: 'vehicle.chopFraud', vars: { car: model(v.k), price: money(h.chopPrice()) } });
    }
    if (v.evidence && v.at !== 'impound') {
      const price = h.repairPrice(true);
      const a = { id: 'vehQuietFix', minutes: 30, label: 'vehicle.quietFix', vars: { price: money(price) } };
      if (!LU.pay.canPay(price, V)) a.disabled = 'econ.notEnough';
      out.push(a);
    }
    return out;
  }

  LU.actions.register({
    ids: ['vehMenu', 'vehDrive', 'vehSteal', 'vehBuy', 'vehFinance', 'vehSell', 'vehRepair', 'vehInspect', 'vehInsure', 'vehUninsure', 'vehLesson', 'vehTest', 'vehTax', 'vehRelease', 'vehChop', 'vehQuietFix'],
    requires,
    available(passage, V, now) {
      const h = VH();
      if (!h || !st() || !LU.actions.decent(V)) return [];
      if (passage === GARAGE) return garageRows(V, now);
      if (h.isStreet(passage)) return streetRows(passage, V, now);
      if (passage === HALL) return hallRows(V, now);
      if (passage === STATION) return stationRows(V);
      if (passage === DEN) return denRows(V, now);
      return [];
    },
    run(id, arg, V, now) {
      const h = VH();
      const s = st();
      if (id === 'vehMenu') {
        s.menu = !s.menu;
        return null;
      }
      if (id === 'vehDrive') {
        s.menu = false;
        const r = h.drive(arg, V, now.hour);
        if (!r) s.land = LU.actions.passage() || arg; // 못 갔으면 제자리
        return null;
      }
      if (id === 'vehSteal') {
        h.steal(LU.actions.passage(), V, now.hour);
        return null;
      }
      if (id === 'vehBuy' || id === 'vehFinance') {
        const r = h.buy(arg, id === 'vehFinance' ? 'finance' : 'cash', V);
        return r ? { key: id === 'vehFinance' ? 'vehicle.done.finance' : 'vehicle.done.buy', vars: { car: model(r.k), price: money(r.paid) } } : null;
      }
      if (id === 'vehSell') {
        const r = h.sell(V);
        return r ? { key: 'vehicle.done.sell', vars: { price: money(r.got) } } : null;
      }
      if (id === 'vehRepair') {
        const r = h.repair(V, false);
        return r ? { key: r.reported ? 'vehicle.done.repairReported' : 'vehicle.done.repair', vars: { price: money(r.price) } } : null;
      }
      if (id === 'vehQuietFix') {
        const r = h.repair(V, true);
        return r ? { key: 'vehicle.done.quietFix', vars: { price: money(r.price) } } : null;
      }
      if (id === 'vehInspect') {
        const r = h.inspect(V);
        return r ? { key: r.pass ? 'vehicle.done.inspectPass' : 'vehicle.done.inspectFail' } : null;
      }
      if (id === 'vehInsure') {
        const r = h.insure(V);
        return r ? { key: 'vehicle.done.insure', vars: { price: money(r.price) } } : null;
      }
      if (id === 'vehUninsure') return h.cancelInsurance() ? { key: 'vehicle.done.uninsure' } : null;
      if (id === 'vehLesson') {
        const r = h.lesson(V);
        return r ? { key: 'vehicle.done.lesson', vars: { skill: pct(r.skill) } } : null;
      }
      if (id === 'vehTest') {
        const r = h.takeTest(arg, V);
        return r ? { key: 'vehicle.done.test.' + (r.pass ? 'pass' : 'fail'), vars: { what: LU.t('vehicle.testName.' + arg) } } : null;
      }
      if (id === 'vehTax') {
        const r = h.payTax(V);
        return r ? { key: 'vehicle.done.tax', vars: { price: money(r.price) } } : null;
      }
      if (id === 'vehRelease') {
        const r = h.release(V);
        return r ? { key: 'vehicle.done.release', vars: { price: money(r.price) } } : null;
      }
      if (id === 'vehChop') {
        const r = h.chop(V, arg === 'fraud');
        return r ? { key: arg === 'fraud' ? 'vehicle.done.chopFraud' : 'vehicle.done.chop', vars: { price: money(r.got), days: h.RULE.fraud.days } } : null;
      }
      return null;
    },
  });

  /* ---------- 화면 ---------- */
  function where(v) {
    if (v.at === 'impound') return LU.t('vehicle.at.impound');
    if (v.at === 'garage') return LU.t('vehicle.at.garage');
    return street(v.at);
  }

  LU.panel.row({
    id: 'vehicle',
    icon: 'car',
    order: 44,
    get() {
      const s = st();
      if (!s || LU.state.core().day == null) return null;
      const v = s.v;
      const label = LU.t('vehicle.label');
      if (v && v.at === 'impound') return { label, desc: LU.t('vehicle.row.impound', { car: model(v.k) }), level: 5, fill: 1 };
      if (v && v.clamp) return { label, desc: LU.t('vehicle.row.clamp', { car: model(v.k) }), level: 5, fill: 1 };
      if (v && v.stolen) return { label, desc: LU.t('vehicle.row.stolen', { car: model(v.k) }), level: 5, fill: 0.8 };
      if (VH().banned()) return { label, desc: LU.t('vehicle.row.banned', { days: s.lic.ban - LU.state.core().day }), level: 4, fill: 0.7 };
      if (v && VH().MODELS[v.k].insure && !v.ins) return { label, desc: LU.t('vehicle.row.uninsured', { car: model(v.k) }), level: 4, fill: 0.6 };
      if (v && v.d < 40) return { label, desc: LU.t('vehicle.row.worn', { car: model(v.k), cond: Math.round(v.d) }), level: 3, fill: 1 - v.d / 100 };
      return null;
    },
  });

  LU.panel.add({
    id: 'vehicle',
    icon: 'car',
    order: 17.8, // 한탕 다음
    html(V, esc) {
      const s = st();
      const d = LU.state.core().day;
      if (!s || d == null) return '';
      const l = s.lic;
      const v = s.v;
      if (!v && !l.theory && !l.moped && !l.car && !s.fin && !s.drives) return '';
      const h = VH();
      let out = '<h4>' + esc(LU.t('vehicle.title')) + '</h4><ul class="lu-conds">';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      if (v) {
        out += li(v.stolen ? 'red' : '', LU.t('vehicle.panelCar', { car: model(v.k), cond: Math.round(v.d) }), LU.t('vehicle.panelWhere', { place: where(v) }));
        if (h.MODELS[v.k].insure) out += li(v.ins ? '' : 'red', LU.t(v.ins ? 'vehicle.panelIns' : 'vehicle.panelNoIns'), v.ins ? LU.t('vehicle.panelInsDesc', { days: Math.max(0, v.ins.due - d), price: money(h.insPrice()) }) : '');
        if (v.doc && !v.stolen) out += li(d > v.inspectDue ? 'red' : '', LU.t('vehicle.panelInspect'), LU.t(d > v.inspectDue ? 'vehicle.panelInspectLate' : 'vehicle.panelInspectDesc', { days: Math.abs(v.inspectDue - d) }));
        if (v.taxOwed > 0) out += li('red', LU.t('vehicle.panelTax', { amount: money(v.taxOwed) }), LU.t(v.clamp ? 'vehicle.panelClamp' : 'vehicle.panelTaxDesc'));
        if (v.evidence) out += li('red', LU.t('vehicle.panelEvidence'), LU.t('vehicle.panelEvidenceDesc'));
      }
      const lic = l.car ? 'car' : l.moped ? 'moped' : l.theory ? 'theory' : 'none';
      out += li(h.banned() ? 'red' : '', LU.t('vehicle.panelLic.' + lic), h.banned() ? LU.t('vehicle.panelBan', { days: l.ban - d }) : LU.t('vehicle.panelLicDesc', { points: h.pointsNow(), skill: pct(l.skill) }));
      if (s.fin) out += li('', LU.t('vehicle.panelFin', { amount: money(s.fin.owed) }), LU.t('vehicle.panelFinDesc', { pay: money(s.fin.pay), days: Math.max(0, s.fin.due - d), left: s.fin.left }));
      return out + '</ul>';
    },
  });
})(globalThis.LU);
