/* 가면 동작: 사는 곳, 손질하는 곳, 버텨야 하는 자리.
 *   클리닉   사무실 건물 로비(Office Lobby) → 모드 패시지 LU Clinic. 평일 9~19시, 토요일 9~13시. 진료비는 그날 한 번.
 *   화장품   원본 Cosmetics Store(평소 갈래의 나가는 길 Shopping Centre Top이 있을 때): 컨실러·파운데이션, 향수·데오드란트
 *   양복점   원본 Tailor Shop: 보정 속옷과 맞춤 정장
 *   손질     집(Bedroom·LU Home), 고아원 화장실(Bathroom), 쇼핑센터 화장실, 사무실 로비 화장실. "가면 손질"을 펼쳐서 쓴다
 *   회식     초대받은 날 하베스트 스트리트 펍(Pub), 19~23시
 *   파티     초대받은 토요일 밤 다뉴브 스트리트(Danube Street), 20~24시
 * 회식·파티는 모드 패시지 LU Mask Scene 한 화면으로 보여 주고, 나가면 그 거리로 돌아간다. */
(function (LU) {
  'use strict';
  const M = () => LU.mask;
  const st = () => LU.state.sys('mask');
  const money = (p) => LU.game.money(p);

  const PLACE = { clinic: 'LU Clinic', scene: 'LU Mask Scene', lobby: 'Office Lobby' };
  const FIX = ['Bathroom', 'Shopping Centre Restroom', 'Office Lobby'];
  const VENUE = { hoesik: { at: 'Pub', exit: 'Harvest Street', minutes: 150 }, party: { at: 'Danube Street', exit: 'Danube Street', minutes: 180 } };
  const requires = {
    'Office Lobby': 'High Street',
    'Cosmetics Store': 'Shopping Centre Top',
    'Tailor Shop': 'Shopping Centre Top',
    'Shopping Centre Restroom': 'Shopping Centre',
    Pub: 'Harvest Street',
    'Danube Street': 'Forest',
  };
  let kitOpen = false;

  function clinicOpen(now) {
    const h = M().RULE.clinicHours[now.weekDay];
    return !!h && now.hour >= h[0] && now.hour < h[1];
  }

  /** 오늘 진료비를 이미 냈는지 */
  const consulted = (now) => st().consultDay === now.dayIndex;

  function clinicRows(V, now) {
    const s = st();
    const out = [{ label: 'mask.clinicDesc', note: true }];
    if (s.dep.stim.dep >= M().RULE.depAt || s.dep.benzo.dep >= M().RULE.depAt) out.push({ label: 'mask.clinicDep', note: true });
    const fee = consulted(now) ? 0 : LU.pay.price(M().RULE.consult);
    if (fee) out.push({ label: 'mask.clinicFee', note: true, vars: { fee: money(fee) } });
    for (const k of M().DRUGS) {
      const D = M().DRUG[k];
      const price = LU.pay.price(D.price);
      out.push({ label: 'mask.drugDesc.' + k, note: true });
      const a = { id: 'maskBuy', arg: k, minutes: 10, label: 'mask.buy.drug', vars: { drug: LU.t('mask.cover.' + k), n: D.pack, price: money(price) } };
      if (!clinicOpen(now)) a.disabled = 'mask.clinicClosed';
      else if (!LU.pay.canPay(price + fee, V)) a.disabled = 'econ.notEnough';
      out.push(a);
    }
    out.push({ label: 'mask.clinicExit', to: PLACE.lobby, minutes: 2, last: true });
    return out;
  }

  function shopRow(k, V) {
    const G = M().GOODS[k];
    const price = LU.pay.price(G.price);
    const a = { id: 'maskBuy', arg: k, minutes: 5, label: 'mask.buy.' + k, vars: { n: G.uses || 0, days: G.days || 0, price: money(price) } };
    if (!LU.pay.canPay(price, V)) a.disabled = 'econ.notEnough';
    return a;
  }

  /** 가진 게 있으면 손질 줄 */
  function kitRows() {
    const s = st();
    const own = ['makeup', 'perfume'].concat(M().DRUGS).filter((k) => s.bag[k] > 0);
    if (!own.length) return [];
    const out = [{ id: 'maskKit', minutes: 0, label: 'mask.kit', vars: { open: kitOpen ? '▾' : '▸' } }];
    if (!kitOpen) return out;
    for (const k of own) {
      const minutes = M().GOODS[k] ? M().GOODS[k].minutes : 1;
      out.push({ id: 'maskUse', arg: k, minutes, label: 'mask.use.' + k, vars: { n: s.bag[k] } });
    }
    return out;
  }

  function inviteRow(passage, now, V) {
    const I = st().invite;
    if (!I) return null;
    const P = VENUE[I.kind];
    if (P.at !== passage || I.day !== now.dayIndex || now.hour < I.from || now.hour >= I.to) return null;
    const fee = I.kind === 'hoesik' ? LU.pay.price(M().RULE.hoesikFee) : 0;
    const a = { id: 'maskAttend', minutes: P.minutes, label: 'mask.go.' + I.kind, vars: { fee: money(fee) }, to: PLACE.scene };
    if (fee && !LU.pay.canPay(fee, V)) a.disabled = 'econ.notEnough';
    return a;
  }

  /** 회식·파티: 버티거나 무너진다. 장면을 적어 두고 LU Mask Scene으로 간다 */
  function attend(V) {
    const s = st();
    const I = s.invite;
    if (!I) return null;
    const P = VENUE[I.kind];
    const fee = I.kind === 'hoesik' ? LU.pay.price(M().RULE.hoesikFee) : 0;
    if (fee && !LU.pay.charge(fee, V, 'social')) return null;
    s.invite = null;
    const lines = [];
    const suited = M().covers().indexOf('suit') >= 0;
    if (I.kind === 'party' && !suited) {
      lines.push({ key: 'mask.party.noSuit' });
      s.stock = Math.max(0, s.stock - 20);
    }
    // 술과 안주(파티는 카나페와 샴페인)
    LU.events.emit('food:consumed', { V, hunger: I.kind === 'hoesik' ? 900 : 400, thirst: 300 });
    const r = M().test(I.kind, V, { drunk: true });
    let title;
    if (r) {
      title = 'mask.collapseTitle.' + r.kind;
      lines.push({ key: 'mask.collapse.' + r.kind + '.' + I.kind });
      lines.push({ key: 'mask.aftermath', vars: { lost: r.lost } });
    } else {
      const m = M().value(V);
      title = 'mask.sceneTitle.' + I.kind;
      lines.push({ key: (m < 30 ? 'mask.heldBarely.' : 'mask.held.') + I.kind });
      const gain = M().RULE.gain[I.kind] * (I.kind === 'party' && !suited ? 0.5 : 1);
      M().standing(gain);
      s.stock = Math.max(0, s.stock - 15);
      lines.push({ key: 'mask.heldStanding', vars: { standing: Math.round(s.standing) } });
      LU.events.emit('mask:held', { kind: I.kind });
    }
    s.scene = { title, lines, exit: P.exit };
    return null;
  }

  LU.actions.register({
    ids: ['maskBuy', 'maskKit', 'maskUse', 'maskAttend'],
    requires,
    available(passage, V, now) {
      const s = st();
      if (!s) return [];
      if (passage === PLACE.scene) return [{ label: 'mask.sceneExit', to: (s.scene && s.scene.exit) || 'High Street', minutes: 0, last: true }];
      if (passage === PLACE.clinic) return clinicRows(V, now);
      if (!LU.actions.decent(V)) return [];
      const out = [];
      if (passage === PLACE.lobby) {
        const a = { label: 'mask.clinic', to: PLACE.clinic, minutes: 3 };
        if (!clinicOpen(now)) a.disabled = 'mask.clinicClosed';
        out.push(a);
      }
      if (passage === 'Cosmetics Store') out.push(shopRow('makeup', V), shopRow('perfume', V));
      if (passage === 'Tailor Shop') out.push(shopRow('suit', V));
      if (LU.actions.isHome(passage) || FIX.indexOf(passage) >= 0) out.push(...kitRows());
      const inv = inviteRow(passage, now, V);
      if (inv) out.push(inv);
      return out;
    },
    run(id, arg, V, now) {
      const s = st();
      if (id === 'maskKit') {
        kitOpen = !kitOpen;
        return null;
      }
      if (id === 'maskBuy') {
        const drug = !!M().DRUG[arg];
        const G = drug ? M().DRUG[arg] : M().GOODS[arg];
        if (!G) return null;
        if (drug && !clinicOpen(now)) return null;
        const fee = drug && !consulted(now) ? LU.pay.price(M().RULE.consult) : 0;
        const price = LU.pay.price(G.price) + fee;
        if (!LU.pay.canPay(price, V) || !LU.pay.charge(price, V, drug ? 'medical' : 'shop')) return null;
        if (drug) s.consultDay = now.dayIndex;
        M().stock(arg);
        return { key: 'mask.done.buy.' + arg, vars: { n: drug ? G.pack : G.uses || 0, days: G.days || 0, price: money(price) } };
      }
      if (id === 'maskUse') {
        const ok = M().DRUG[arg] ? M().take(arg, V) : M().apply(arg);
        if (!ok) return null;
        if (!s.bag[arg]) kitOpen = kitOpen && ['makeup', 'perfume'].concat(M().DRUGS).some((k) => s.bag[k] > 0);
        return { key: 'mask.done.' + arg };
      }
      if (id === 'maskAttend') {
        if (!inviteRow(LU.actions.passage() || VENUE[(s.invite || {}).kind || 'hoesik'].at, now, V)) return null;
        return attend(V);
      }
      return null;
    },
  });

  LU.mask.attend = attend;
  LU.mask.clinicOpen = clinicOpen;
  LU.mask.PLACE = PLACE;
})(globalThis.LU);
