/* 사업체 동작.
 *   부동산(LU Realty, 일요일 빼고 9~19시): 상가 매물 셋 계약.
 *   가게 거리(평소 갈래 확인 링크): 내 가게(LU Shop)로.
 *   LU Shop: 상태 한 줄, 가게 보기(4시간)·청소·금고 꺼내기·휴업/다시 열기, 직원 펼침(뽑기·내보내기), 사무 펼침(장부·봉투·보험·자릿세·세탁·폐업).
 *   시청(평일 9~17시): 사업자 등록, 영업 신고·노점 허가, 주류 면허.
 *   경찰서: 자릿세 신고.
 *   컨테이너 사무실(LU Den, 사람이 있는 시각): 하우스 차리기(식구 행동대원부터), 가게에 불 맡기기(보험이 있어야). */
(function (LU) {
  'use strict';
  const BZ = () => LU.business;
  const st = () => LU.state.sys('business');
  const money = (p) => LU.game.money(p);
  const SHOP = 'LU Shop';
  const REALTY = 'LU Realty';
  const HALL = 'Town Hall';
  const STATION = 'Police Station';
  const DEN = 'LU Den';
  const kind = (k) => LU.t('biz.kind.' + k);
  const street = (k) => LU.t('vehicle.street.' + LU.bizData.KINDS[k].street);
  const day = () => LU.state.core().day;

  function requires(passage, content) {
    const K = LU.bizData.KINDS;
    for (const k of Object.keys(K)) {
      if (K[k].street === passage) return !!content.querySelector('[data-passage="' + K[k].check + '"]');
    }
    const need = { [HALL]: 'Cliff Street', [STATION]: 'Barb Street' }[passage];
    if (!need) return true;
    return !!content.querySelector('[data-passage="' + need + '"]');
  }

  const realtyOpen = (now) => now.weekDay !== 1 && now.hour >= BZ().RULE.realty[0] && now.hour < BZ().RULE.realty[1];
  const hallOpen = (now) => now.weekDay >= 2 && now.weekDay <= 6 && now.hour >= BZ().RULE.hall[0] && now.hour < BZ().RULE.hall[1];
  function denOpen(now) {
    const C = LU.crewData && LU.crewData.RULE;
    if (!C || LU.conditions.has('crewMarked')) return false;
    const [a, b] = C.hours;
    return now.hour >= a || now.hour < b;
  }
  const cant = (a, why) => {
    if (why) {
      a.disabled = why;
      delete a.to;
    }
    return a;
  };

  function realtyRows(V, now) {
    const h = BZ();
    if (!realtyOpen(now)) return [];
    const out = [{ label: 'biz.listNote', note: true }];
    for (const x of h.listings()) {
      const t = h.terms(x);
      const a = { id: 'bizLease', arg: x.n, minutes: 60, label: 'biz.lease', vars: { shop: kind(x.k), place: street(x.k), key: money(t.key), deposit: money(t.deposit), rent: money(t.rent) } };
      cant(a, h.leaseBlocked(x) || (LU.pay.canPay(t.total, V) ? null : 'econ.notEnough'));
      out.push(a);
    }
    return out;
  }

  function streetRows(passage) {
    const b = st().b;
    if (!b || b.at !== passage) return [];
    return [{ label: 'biz.goShop', vars: { shop: kind(b.k) }, to: SHOP, minutes: 2 }];
  }

  function shopRows(V, now) {
    const h = BZ();
    const s = st();
    const b = s.b;
    const exit = { label: 'biz.leave', to: (b && b.at) || s.lastAt || 'High Street', minutes: 2, last: true };
    if (!b) return [{ label: 'biz.gone', note: true }, exit];
    const K = h.KINDS[b.k];
    const out = [];
    const state = h.trading(b) ? 'open' : b.open ? 'shut' : 'closed';
    out.push({ label: 'biz.status.' + state, note: true, vars: { shop: kind(b.k), rep: Math.round(b.rep), clean: Math.round(b.clean), till: money(b.till), days: Math.max(0, (b.shut || 0) - day()) } });
    if (b.flaw && b.revealed) out.push({ label: 'biz.flawNote.' + b.flaw, note: true });
    if (b.pro && b.pro.stage > 0) out.push({ label: 'biz.proNote', note: true, vars: { amount: money(b.pro.amount) } });
    out.push(cant({ id: 'bizShift', minutes: h.RULE.shiftMinutes, label: 'biz.shift.' + b.k }, h.shiftBlocked(V, now.hour)));
    const clean = { id: 'bizClean', minutes: h.RULE.clean.minutes, label: 'biz.clean.' + b.k, vars: { price: money(h.cleanPrice()), clean: Math.round(b.clean) } };
    out.push(cant(clean, b.clean >= 100 ? 'biz.why.spotless' : null));
    if (b.till > 0) out.push({ id: 'bizCollect', minutes: 5, label: 'biz.collect', vars: { amount: money(b.till) } });
    out.push({ id: 'bizOpen', minutes: 5, label: b.open ? 'biz.closeUp' : 'biz.reopen' });
    if (K.need) {
      out.push({ id: 'bizStaffMenu', minutes: 0, label: 'biz.staffMenu', vars: { n: b.staff.length, need: K.need, open: s.staffMenu ? '▾' : '▸' } });
      if (s.staffMenu) {
        for (const x of b.staff) out.push({ id: 'bizDismiss', arg: x.n, minutes: 10, label: 'biz.dismiss', vars: { who: LU.t('biz.nick.' + x.nick), wage: money(h.wageOf(x)) } });
        for (const x of h.candidates()) {
          const a = { id: 'bizHire', arg: x.n, minutes: 30, label: 'biz.hire', vars: { who: LU.t('biz.nick.' + x.nick), wage: money(h.wageOf(x)), skill: Math.round(x.skill * 100) } };
          out.push(cant(a, h.hireBlocked(x)));
        }
      }
    }
    out.push({ id: 'bizOffice', minutes: 0, label: 'biz.officeMenu', vars: { open: s.office ? '▾' : '▸' } });
    if (s.office) {
      if (b.reg) out.push({ id: 'bizCook', minutes: 5, label: 'biz.cook.' + h.RULE.cook.indexOf(b.cook) });
      if (K.food && b.k !== 'stall') out.push({ id: 'bizEnvelope', minutes: 5, label: b.envelope ? 'biz.envelopeOff' : 'biz.envelopeOn', vars: { price: money(Math.round(LU.pay.price(h.RULE.inspect.envelope) / 100) * 100) } });
      if (K.insure) {
        if (b.ins) out.push({ id: 'bizUninsure', minutes: 10, label: 'biz.uninsure' });
        else out.push(cant({ id: 'bizInsure', minutes: 20, label: 'biz.insure', vars: { price: money(h.insPrice()) } }, LU.pay.canPay(Math.max(0, h.insPrice() - b.till), V) ? null : 'econ.notEnough'));
      }
      if (b.pro) out.push({ id: 'bizPay', minutes: 5, label: b.pro.pay ? 'biz.proStop' : 'biz.proResume', vars: { amount: money(b.pro.amount) } });
      if (K.mix && h.hasDirty()) out.push(cant({ id: 'bizLaunder', minutes: 60, label: 'biz.launder', vars: { cap: money(h.mixCap(b)) } }, !b.reg && !K.illegal ? 'biz.why.unregistered' : h.mixCap(b) > 0 ? null : 'biz.why.mixFull'));
      const t = h.exitTerms(b);
      out.push({ id: 'bizSell', minutes: 60, label: K.illegal ? 'biz.foldDen' : 'biz.sell', vars: { amount: money(t.total) } });
    }
    out.push(exit);
    return out;
  }

  function hallRows(V, now) {
    const h = BZ();
    const b = st().b;
    if (!b || !hallOpen(now) || h.KINDS[b.k].illegal) return [];
    const out = [];
    if (!b.reg) out.push(cant({ id: 'bizRegister', minutes: 30, label: 'biz.register', vars: { shop: kind(b.k), price: money(h.registerFee()) } }, LU.pay.canPay(h.registerFee(), V) ? null : 'econ.notEnough'));
    else {
      if (h.KINDS[b.k].food && !b.permit) out.push(cant({ id: 'bizPermit', minutes: 120, label: b.k === 'stall' ? 'biz.permitStall' : 'biz.permit', vars: { price: money(h.permitFee()) } }, LU.pay.canPay(h.permitFee(), V) ? null : 'econ.notEnough'));
      if (h.KINDS[b.k].licence === 'liquor') {
        if (b.liquor == null) out.push(cant({ id: 'bizLiquor', minutes: 45, label: 'biz.liquor', vars: { price: money(h.liquorFee()), days: h.RULE.liquor.days } }, LU.pay.canPay(h.liquorFee(), V) ? null : 'econ.notEnough'));
        else if (!h.liquorOk(b)) out.push({ label: 'biz.liquorWait', note: true, vars: { days: b.liquor - day() } });
      }
    }
    return out;
  }

  function stationRows() {
    const b = st().b;
    if (!b || !b.pro) return [];
    return [{ id: 'bizReport', minutes: 60, label: 'biz.reportPro' }];
  }

  function denRows(V, now) {
    const h = BZ();
    if (!denOpen(now) || !LU.conditions.has('crewMember')) return [];
    const b = st().b;
    const out = [];
    if (!b) out.push(cant({ id: 'bizDen', minutes: 90, label: 'biz.openDen', vars: { price: money(h.denCost()) } }, h.denBlocked() || (LU.pay.canPay(h.denCost(), V) ? null : 'econ.notEnough')));
    else if (!h.KINDS[b.k].illegal && !b.arson) {
      const a = { id: 'bizArson', minutes: 30, label: 'biz.arson', vars: { shop: kind(b.k), price: money(h.arsonFee()) } };
      out.push(cant(a, h.arsonBlocked() || (LU.game.get('money', V) >= h.arsonFee() ? null : 'econ.notEnough')));
    }
    return out;
  }

  LU.actions.register({
    ids: ['bizLease', 'bizShift', 'bizClean', 'bizCollect', 'bizOpen', 'bizStaffMenu', 'bizHire', 'bizDismiss', 'bizOffice', 'bizCook', 'bizEnvelope', 'bizInsure', 'bizUninsure', 'bizPay', 'bizLaunder', 'bizSell', 'bizRegister', 'bizPermit', 'bizLiquor', 'bizReport', 'bizDen', 'bizArson'],
    requires,
    available(passage, V, now) {
      const h = BZ();
      if (!h || !st() || !LU.actions.decent(V)) return [];
      if (passage === SHOP) return shopRows(V, now);
      if (passage === REALTY) return realtyRows(V, now);
      if (passage === HALL) return hallRows(V, now);
      if (passage === STATION) return stationRows();
      if (passage === DEN) return denRows(V, now);
      return streetRows(passage);
    },
    run(id, arg, V, now) {
      const h = BZ();
      const s = st();
      const b = s.b;
      switch (id) {
        case 'bizLease': {
          const r = h.lease(arg, V);
          return r ? { key: 'biz.done.lease', vars: { shop: kind(r.k), place: street(r.k), price: money(r.paid) } } : null;
        }
        case 'bizDen': {
          const r = h.openDen(V);
          return r ? { key: 'biz.done.den', vars: { price: money(r.paid) } } : null;
        }
        case 'bizShift': {
          const r = h.shift(V, now.hour);
          if (!r) return null;
          return { key: r.net >= 0 ? 'biz.done.shift.' + b.k : 'biz.done.shiftLoss', vars: { amount: money(Math.abs(r.net)) } };
        }
        case 'bizClean': {
          const r = h.scrub(V);
          return r ? { key: 'biz.done.clean', vars: { clean: r.clean } } : null;
        }
        case 'bizCollect': {
          const r = h.collect(V);
          return r ? { key: 'biz.done.collect', vars: { amount: money(r.got) } } : null;
        }
        case 'bizOpen': {
          const r = h.toggleOpen();
          return r ? { key: r.open ? 'biz.done.reopen' : 'biz.done.closeUp' } : null;
        }
        case 'bizStaffMenu':
          s.staffMenu = !s.staffMenu;
          return null;
        case 'bizOffice':
          s.office = !s.office;
          return null;
        case 'bizHire': {
          const r = h.hire(arg);
          return r ? { key: 'biz.done.hire', vars: { who: LU.t('biz.nick.' + r.nick) } } : null;
        }
        case 'bizDismiss': {
          const r = h.dismiss(arg);
          return r ? { key: 'biz.done.dismiss', vars: { who: LU.t('biz.nick.' + r.nick) } } : null;
        }
        case 'bizCook': {
          const r = h.cycleCook();
          return r ? { key: 'biz.done.cook.' + h.RULE.cook.indexOf(r.cook) } : null;
        }
        case 'bizEnvelope': {
          const r = h.toggleEnvelope();
          return r ? { key: r.on ? 'biz.done.envelopeOn' : 'biz.done.envelopeOff' } : null;
        }
        case 'bizInsure': {
          const r = h.insure(V);
          return r ? { key: 'biz.done.insure', vars: { price: money(r.price) } } : null;
        }
        case 'bizUninsure':
          return h.uninsure() ? { key: 'biz.done.uninsure' } : null;
        case 'bizPay': {
          const r = h.togglePay();
          return r ? { key: r.pay ? 'biz.done.proResume' : 'biz.done.proStop' } : null;
        }
        case 'bizLaunder': {
          const r = h.launder();
          return r ? { key: 'biz.done.launder', vars: { amount: money(r.amount) } } : null;
        }
        case 'bizSell': {
          const k = b && b.k;
          const r = h.sell(V);
          return r ? { key: h.KINDS[k].illegal ? 'biz.done.foldDen' : 'biz.done.sell', vars: { amount: money(r.total) } } : null;
        }
        case 'bizRegister': {
          const r = h.register(V);
          return r ? { key: 'biz.done.register', vars: { price: money(r.price) } } : null;
        }
        case 'bizPermit': {
          const r = h.permit(V);
          return r ? { key: 'biz.done.permit' } : null;
        }
        case 'bizLiquor': {
          const r = h.applyLiquor(V);
          if (!r) return null;
          return { key: r.refused ? 'biz.done.liquorRefused' : 'biz.done.liquor', vars: { days: r.days } };
        }
        case 'bizReport': {
          const r = h.report();
          return r ? { key: r.ok ? 'biz.done.reportOk' : 'biz.done.reportBad' } : null;
        }
        case 'bizArson': {
          const r = h.orderArson(V);
          return r ? { key: 'biz.done.arson', vars: { price: money(r.price) } } : null;
        }
      }
      return null;
    },
  });

  /* ---------- 화면 ---------- */
  LU.panel.row({
    id: 'business',
    icon: 'shop',
    order: 45,
    get() {
      const s = st();
      if (!s || LU.state.core().day == null) return null;
      const b = s.b;
      const label = LU.t('biz.label');
      if (!b) return null;
      const d = day();
      if (b.shut != null && d < b.shut) return { label, desc: LU.t('biz.row.shut', { shop: kind(b.k), days: b.shut - d }), level: 5, fill: 1 };
      if (b.rentMissed > 0) return { label, desc: LU.t('biz.row.rent', { amount: money(b.rentOwed) }), level: 5, fill: 0.9 };
      if (b.pro && b.pro.stage > 0) return { label, desc: LU.t('biz.row.threat', { stage: b.pro.stage }), level: 4 + Math.min(1, b.pro.stage - 1), fill: 0.6 + 0.2 * b.pro.stage };
      if (b.unpaid > 0) return { label, desc: LU.t('biz.row.wages', { amount: money(b.wagesOwed) }), level: 4, fill: 0.7 };
      if (b.clean < BZ().RULE.clean.dirty && BZ().KINDS[b.k].food) return { label, desc: LU.t('biz.row.dirty', { clean: Math.round(b.clean) }), level: 3, fill: 1 - b.clean / 100 };
      return null;
    },
  });

  LU.panel.add({
    id: 'business',
    icon: 'shop',
    order: 17.9, // 탈것 다음
    html(V, esc) {
      const s = st();
      const d = LU.state.core().day;
      if (!s || d == null || !s.b) return '';
      const h = BZ();
      const b = s.b;
      const K = h.KINDS[b.k];
      const li = (cls, a, c) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (c ? ' <span class="lu-muted">' + esc(c) + '</span>' : '') + '</li>';
      let out = '<h4>' + esc(LU.t('biz.title')) + '</h4><ul class="lu-conds">';
      out += li(h.trading(b) ? '' : 'red', LU.t('biz.panelShop', { shop: kind(b.k), place: street(b.k) }), LU.t('biz.panelShopDesc', { rep: Math.round(b.rep), clean: Math.round(b.clean), till: money(b.till) }));
      if (K.need) out += li(b.staff.length * 1 < K.need ? 'red' : '', LU.t('biz.panelStaff', { n: b.staff.length, need: K.need }), b.staff.length ? LU.t('biz.panelStaffDesc', { wage: money(b.staff.reduce((a, x) => a + h.wageOf(x), 0)), days: Math.max(0, b.wageDue - d) }) : '');
      if (b.rent > 0) out += li(b.rentMissed ? 'red' : '', LU.t('biz.panelRent', { amount: money(b.rent) }), LU.t('biz.panelRentDesc', { days: Math.max(0, b.rentDue - d), lease: Math.max(0, b.lease - d) }));
      if (!K.illegal) {
        const papers = !b.reg ? 'none' : K.food && !b.permit ? 'noPermit' : K.licence && !h.liquorOk(b) ? 'noLiquor' : 'ok';
        out += li(papers === 'ok' ? '' : 'red', LU.t('biz.panelPapers.' + papers), b.reg ? LU.t('biz.panelTaxDesc', { days: Math.max(0, b.taxDue - d), cook: Math.round(b.cook * 100) }) : '');
      }
      if (b.pro) out += li(b.pro.stage ? 'red' : '', LU.t(b.pro.pay ? 'biz.panelPro' : 'biz.panelProRefused', { amount: money(b.pro.amount) }), b.pro.stage ? LU.t('biz.panelProStage', { stage: b.pro.stage }) : '');
      if (K.insure) out += li(b.ins ? '' : 'red', LU.t(b.ins ? 'biz.panelIns' : 'biz.panelNoIns'), b.ins ? LU.t('biz.panelInsDesc', { days: Math.max(0, b.ins.due - d), price: money(h.insPrice()) }) : '');
      return out + '</ul>';
    },
  });
})(globalThis.LU);
