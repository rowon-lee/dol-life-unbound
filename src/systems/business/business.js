/* 사업체(GTA급 묶음 5). 가게를 하나 차려 돌린다.
 *
 *   차리기   사무실 건물 로비 부동산(LU Realty, 일요일 빼고 9~19시)에 상가 매물 셋이 7일마다 바뀐다(노점·구멍가게·분식집·빨래방·술집).
 *            권리금 + 보증금 + 첫 월세를 한 번에 낸다. 매물에는 숨은 하자가 있을 수 있다(권리금 사기 = 매출이 장부의 60%,
 *            재개발 = 계약이 끝나면 못 늘리고 권리금도 못 받음, 누수 = 청결이 두 배로 떨어지고 불이 잘 남). 28일 지나면 드러난다.
 *            하우스(불법 도박장)는 식구 행동대원부터 컨테이너 사무실(LU Den)에서 차린다(부두 창고, 메르 거리).
 *   서류     시청(평일 9~17시)에서 사업자 등록, 음식 가게는 영업 신고(노점은 노점 허가), 술집은 주류 면허(7일, 전과가 무거우면 거절).
 *            등록하지 않으면 세금이 없지만, 점검·단속에 걸리면 벌금과 영업정지. 위조 서류면 등록할 때 신분이 들킬 수 있다.
 *   돌리기   가게 거리에서 내 가게(LU Shop)로. 하루 매출 = 기본 × 경기 × 평판 × 청결 × 일손(직원 솜씨 합 / 필요 인원) − 손님 도둑.
 *            재료값을 떼고 금고에 쌓인다. 주인이 4시간 가게를 보면 하루 매출의 40%가 더 들어오고 평판이 오른다(피로).
 *            직원은 7일마다 바뀌는 후보 셋에서 뽑고, 주마다 급여. 숨은 정직도가 낮으면 금고에서 몰래 뗀다.
 *            급여를 두 주 못 주면 다 그만두고 밀린 급여 소송. 월세를 두 번 못 내면 쫓겨나 보증금을 잃고, 모자란 돈은 건물주 소송.
 *   세금     91일마다 장부(매출 − 재료·공과금·월세·급여)의 20%. 장부를 줄여 적으면(30%·60%) 세금이 줄고 세무조사 확률이 오른다.
 *            조사에 걸리면 덜 낸 세금 × 1.4 벌금, 많이 줄였거나 더러운 돈을 섞었으면 조세 포탈·자금 세탁 기소.
 *   세탁     빨래방·술집·하우스·분식집·구멍가게는 한탕의 일련번호 지폐(heist:launder)를 장부 매출로 섞는다. 그만큼 세금이 붙고 조사가 늘어난다.
 *   점검     음식 가게는 위생 점검(청결이 낮으면 벌금·7일 영업정지·평판 −). 봉투를 준비해 두면 더 잘 넘어가지만 15%는 신고된다.
 *            허가 없는 노점은 단속(벌금, 40%는 수레를 뺏김). 술집 싸움은 평판을 깎고, 경찰이 오면 면허를 본다.
 *   자릿세   문을 연 지 7~20일 뒤 동네 사람들이 주마다 자릿세를 요구한다(식구·보스 보호·하우스는 면제). 안 내면
 *            유리창(수리비·평판·하루 휴업) → 주인 폭행 → 불. 경찰서에 신고하면 35%는 120일 조용해지고, 아니면 한 단계 앞당겨진다.
 *            도시 권력의 부두 보스가 바뀌면 자릿세가 오른다.
 *   불       공과금이 밀린 가게·더러운 주방·누수는 불이 잘 난다. 보험이 있으면 권리금의 70%. 컨테이너 사무실에 불을 맡기면
 *            14일 뒤 보험금, 보험 든 지 60일이 안 됐으면 더 잘 들켜 방화·보험 사기 기소.
 *   접기     폐업하면 다음 세입자에게 권리금(평판만큼)을 받고, 보증금에서 원상복구비·밀린 월세를 뗀다(욕심 많은 건물주는 30% 더).
 *            쫓겨남·불·단속·재개발로 끝나면 120일 동안 망한 기억(bizFailed).
 * 돈은 금고(till)에 모였다가 주인이 꺼낸다(현금). 나가는 돈은 금고에서 먼저, 모자라면 지갑·카드(LU.pay).
 * 법은 business:fine · business:charge · business:sued를 받는다. 정산은 npc(점검·자릿세·불·단속) · economy(매출·급여·월세·세금).
 * 자기 씨앗 s.rng(시험은 LU.business.rand). */
(function (LU) {
  'use strict';
  const { KINDS, RULE } = LU.bizData;
  const A = (stat, add) => ({ stat, add });
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  LU.conditions.define({ id: 'bizOwner', hidden: true, effects: [A('social.impression', 0.01)] });
  LU.conditions.define({ id: 'bizFailed', effects: [A('mind.mood', -8), A('mind.stressPerHour', 2)] });
  LU.conditions.define({ id: 'bizThreat', effects: [A('mind.mood', -4), A('mind.stressPerHour', 3)] });

  function R() {
    if (LU.business && LU.business.rand) return LU.business.rand();
    const s = st();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x51b2e7a3) >>> 0;
    return LU.rng._next(s);
  }
  const randInt = (a, b) => a + Math.floor(R() * (b - a + 1));
  const st = () => LU.state.sys('business');
  const today = () => LU.state.core().day;
  const money = (p) => LU.game.money(p);
  const round100 = (p) => Math.round(p / 100) * 100;
  const price = (x) => round100(LU.pay.price(x));
  const vars = (V) => V || (typeof State !== 'undefined' && State.variables ? State.variables : null);
  const chance = (p, days) => 1 - Math.pow(1 - clamp(p, 0, 1), days);
  const leftSchool = () => LU.conditions.has('graduate') || LU.conditions.has('dropout');
  const sev = (id) => (LU.conditions.get(id) || {}).severity || 0;
  const kindOf = (b) => KINDS[b.k];
  const name = (k) => LU.t('biz.kind.' + k);
  const street = (k) => LU.t('vehicle.street.' + KINDS[k].street);

  const sys = LU.registerSystem({
    id: 'business',
    KINDS,
    RULE,
    init() {
      return { b: null, list: { day: null, list: [] }, cand: { day: null, list: [] }, next: 1, claim: null, failed: null, owned: 0, quiet: null, log: [], rng: null };
    },
  });

  /* ---------- 시각 ---------- */
  function inHours(k, hour) {
    const [a, b] = KINDS[k].hours;
    if (a === 0 && b === 24) return true;
    return a < b ? hour >= a && hour < b : hour >= a || hour < b;
  }

  /* ---------- 매물 ---------- */
  function rollFlaw() {
    const F = RULE.flaws;
    let x = R();
    for (const k of Object.keys(F)) {
      if (x < F[k]) return k;
      x -= F[k];
    }
    return null;
  }
  function rollList() {
    const s = st();
    const list = [];
    // 한 판에 같은 가게가 두 번 나오면 이름만으로는 고를 수 없어서, 종류가 남아 있는 동안은 겹치지 않게 뽑는다
    let pool = [];
    for (let i = 0; i < RULE.listings; i++) {
      if (!pool.length) pool = RULE.listKinds.slice();
      const k = pool.splice(randInt(0, pool.length - 1), 1)[0];
      const K = KINDS[k];
      list.push({ n: s.next++, k, key: round100(K.key[0] + R() * (K.key[1] - K.key[0])), flaw: rollFlaw(), land: R() < RULE.landlord.decent ? 'decent' : 'greedy' });
    }
    s.list = { day: today(), list };
    return list;
  }
  function listings() {
    const s = st();
    if (s.list.day == null || today() - s.list.day >= RULE.listDays) rollList();
    return s.list.list;
  }
  /** 계약할 때 한 번에 내는 돈 */
  function terms(x) {
    const K = KINDS[x.k];
    const key = price(x.key);
    const deposit = price(K.deposit);
    const rent = price(K.rent);
    return { key, deposit, rent, total: key + deposit + rent };
  }
  function leaseBlocked(x) {
    const s = st();
    if (s.b) return 'biz.why.own';
    if (!leftSchool()) return 'biz.why.school';
    if (!x) return 'biz.why.gone';
    return null;
  }
  function fresh(k, x, extra) {
    const s = st();
    const d = today();
    const K = KINDS[k];
    return Object.assign(
      {
        id: s.next++, k, at: K.street, key: x.key, flaw: x.flaw || null, land: x.land || 'decent', revealed: false,
        deposit: price(K.deposit), rent: price(K.rent), lease: d + RULE.term, rentDue: d + RULE.every, rentMissed: 0, rentOwed: 0,
        open: true, shut: null, rep: RULE.rep.start, clean: RULE.clean.start, till: 0,
        books: { rev: 0, cost: 0, mixed: 0, from: d }, taxDue: d + RULE.tax.every, cook: 0,
        reg: false, permit: false, liquor: null, ins: null, envelope: false,
        staff: [], wageDue: d + RULE.staff.every, wagesOwed: 0, unpaid: 0,
        pro: null, proAt: d + randInt(RULE.protect.after[0], RULE.protect.after[1]),
        mixWin: { from: d, amt: 0 }, opened: d, earned: 0, last: null,
      },
      extra || {}
    );
  }
  /** 상가 계약. → { k, paid } | null */
  function lease(n, V) {
    const s = st();
    V = vars(V);
    const x = listings().find((y) => y.n === n);
    if (leaseBlocked(x)) return null;
    const t = terms(x);
    if (!LU.pay.charge(t.total, V, 'business')) return null;
    s.list.list = s.list.list.filter((y) => y !== x);
    s.b = fresh(x.k, { key: t.key, flaw: x.flaw, land: x.land });
    s.owned += 1;
    s.cand = { day: null, list: [] };
    LU.events.emit('business:opened', { k: x.k });
    sync();
    return { k: x.k, paid: t.total };
  }
  /* 하우스: 식구 행동대원부터, 컨테이너 사무실에서 */
  const denCost = () => price(KINDS.den.key[0]);
  function denBlocked() {
    if (st().b) return 'biz.why.own';
    if (LU.conditions.has('crewMarked') || sev('crewMember') < RULE.den.rank) return 'biz.why.rank';
    return null;
  }
  function openDen(V) {
    const s = st();
    V = vars(V);
    if (denBlocked()) return null;
    const cost = denCost();
    if (!LU.pay.charge(cost, V, 'business')) return null;
    s.b = fresh('den', { key: cost, flaw: null, land: 'crew' }, { deposit: 0, reg: false });
    s.b.pro = null;
    s.b.proAt = null;
    s.owned += 1;
    s.cand = { day: null, list: [] };
    LU.events.emit('business:opened', { k: 'den' });
    sync();
    return { paid: cost };
  }

  /* ---------- 돈 ---------- */
  /** 금고에서 먼저, 모자라면 지갑·카드. 다 못 내면 아무것도 안 낸다 */
  function payOut(b, amount, V, why) {
    if (!(amount > 0)) return true;
    const take = Math.min(b.till, amount);
    const rest = amount - take;
    if (rest > 0 && !LU.pay.canPay(rest, V)) return false;
    b.till -= take;
    if (rest > 0) LU.pay.charge(rest, V, why || 'business');
    return true;
  }
  function collect(V) {
    const b = st().b;
    if (!b || !(b.till > 0)) return null;
    const got = b.till;
    b.till = 0;
    LU.game.add('money', got, vars(V));
    return { got };
  }

  /* ---------- 매출 ---------- */
  function demand(k) {
    if (KINDS[k].illegal) return 1;
    for (const id of Object.keys(RULE.demand)) if (LU.conditions.has(id)) return RULE.demand[id];
    return 1;
  }
  const repMul = (b) => 0.5 + b.rep / 100;
  const cleanMul = (b) => (b.clean < RULE.clean.dirty ? 0.7 + (0.3 * b.clean) / RULE.clean.dirty : 1);
  /** 하루 매출(일손이 다 찼을 때) */
  function dayRev(b) {
    const K = kindOf(b);
    return price(K.base) * (b.flaw === 'fakeSales' ? RULE.fakeMul : 1) * demand(b.k) * repMul(b) * cleanMul(b) * (1 - K.thieves);
  }
  function cover(b) {
    const K = kindOf(b);
    if (!K.need) return 1;
    return Math.min(1, b.staff.reduce((a, x) => a + x.skill, 0) / K.need);
  }
  const shut = (b) => b.shut != null && today() < b.shut;
  /** 장사하는지(문 열고, 영업정지가 아니고) */
  const trading = (b) => !!b && b.open && !shut(b);
  /** 매출을 금고에 넣는다(재료값·조직 몫·직원 몰래 떼기를 빼고). 장부에도 적는다 */
  function take(b, rev) {
    const K = kindOf(b);
    if (rev <= 0) {
      // 하우스가 손님에게 잃은 날: 금고, 모자라면 지갑 현금
      const loss = round100(-rev);
      const fromTill = Math.min(b.till, loss);
      b.till -= fromTill;
      if (loss > fromTill) LU.pay.lose(loss - fromTill, vars(), 'business');
      b.books.cost += loss;
      return -loss;
    }
    const cost = rev * K.cost;
    const cut = K.crewCut ? rev * K.crewCut : 0;
    let skim = 0;
    for (const x of b.staff) if (x.honest < RULE.staff.skim) skim += (rev / Math.max(1, b.staff.length)) * (RULE.staff.skim - x.honest) * RULE.staff.skimRate;
    const net = round100(rev - cost - cut - skim);
    b.till += net;
    b.books.rev += Math.round(rev);
    b.books.cost += Math.round(cost + cut);
    b.skimmed = (b.skimmed || 0) + Math.round(skim);
    b.earned += net;
    return net;
  }

  /* ---------- 주인이 하는 일 ---------- */
  function shiftBlocked(V, hour) {
    const b = st().b;
    if (!b) return 'biz.why.none';
    if (shut(b)) return 'biz.why.shut';
    if (!b.open) return 'biz.why.closed';
    if (!inHours(b.k, hour)) return 'biz.why.hours';
    if (LU.game.get('tiredness', vars(V)) > 1600) return 'biz.why.tired';
    return null;
  }
  /** 4시간 가게 보기 → { net } */
  function shift(V, hour) {
    const b = st().b;
    V = vars(V);
    if (shiftBlocked(V, hour)) return null;
    const rev = dayRev(b) * RULE.shiftShare * (1 + (R() * 2 - 1) * RULE.noise);
    const sw = kindOf(b).swing;
    const net = take(b, sw ? rev * (1 + (R() * 2 - 1) * sw * 1.5) : rev);
    b.rep = Math.min(RULE.rep.max, b.rep + RULE.rep.shift);
    b.clean = Math.max(0, b.clean - 3);
    LU.game.add('tiredness', RULE.shiftTired, V);
    b.last = today();
    return { net };
  }
  const cleanPrice = () => price(RULE.clean.supplies);
  function scrub(V) {
    const b = st().b;
    if (!b || b.clean >= 100) return null;
    if (!payOut(b, cleanPrice(), vars(V), 'business')) return null;
    b.clean = Math.min(100, b.clean + RULE.clean.gain);
    LU.game.add('tiredness', 120, vars(V));
    return { clean: Math.round(b.clean) };
  }
  function toggleOpen() {
    const b = st().b;
    if (!b) return null;
    b.open = !b.open;
    return { open: b.open };
  }
  function cycleCook() {
    const b = st().b;
    if (!b || !b.reg) return null;
    const i = RULE.cook.indexOf(b.cook);
    b.cook = RULE.cook[(i + 1) % RULE.cook.length];
    return { cook: b.cook };
  }
  function toggleEnvelope() {
    const b = st().b;
    if (!b || !kindOf(b).food) return null;
    b.envelope = !b.envelope;
    return { on: b.envelope };
  }

  /* ---------- 직원 ---------- */
  const maxStaff = (b) => kindOf(b).need + (kindOf(b).need ? RULE.staff.spare : 0);
  function candidates() {
    const s = st();
    if (!s.b || !kindOf(s.b).need) return [];
    if (s.cand.day == null || today() - s.cand.day >= RULE.staff.rollDays) {
      const S = RULE.staff;
      const list = [];
      for (let i = 0; i < S.roll; i++) {
        list.push({ n: s.next++, nick: randInt(0, S.nicks - 1), wage: round100(S.wage[0] + R() * (S.wage[1] - S.wage[0])), skill: Math.round((S.skill[0] + R() * (S.skill[1] - S.skill[0])) * 100) / 100, honest: Math.round(R() * 100) / 100 });
      }
      s.cand = { day: today(), list };
    }
    return s.cand.list;
  }
  const wageOf = (x) => price(x.wage);
  function hireBlocked(x) {
    const b = st().b;
    if (!b || !x) return 'biz.why.none';
    if (b.staff.length >= maxStaff(b)) return 'biz.why.fullStaff';
    if (b.unpaid > 0) return 'biz.why.unpaid';
    return null;
  }
  function hire(n) {
    const s = st();
    const x = candidates().find((y) => y.n === n);
    if (hireBlocked(x)) return null;
    s.cand.list = s.cand.list.filter((y) => y !== x);
    s.b.staff.push(Object.assign({ since: today() }, x));
    return x;
  }
  function dismiss(n) {
    const b = st().b;
    if (!b) return null;
    const x = b.staff.find((y) => y.n === n);
    if (!x) return null;
    b.staff = b.staff.filter((y) => y !== x);
    return x;
  }

  /* ---------- 서류 ---------- */
  const registerFee = () => price(RULE.register);
  const permitFee = () => price(RULE.foodPermit);
  const liquorFee = () => price(RULE.liquor.fee);
  function register(V) {
    const b = st().b;
    if (!b || b.reg || kindOf(b).illegal) return null;
    if (!LU.pay.charge(registerFee(), vars(V), 'business')) return null;
    b.reg = true;
    b.books = { rev: 0, cost: 0, mixed: 0, from: today() };
    b.taxDue = today() + RULE.tax.every;
    LU.events.emit('business:registered', { k: b.k });
    return { price: registerFee() };
  }
  function permit(V) {
    const b = st().b;
    if (!b || !b.reg || b.permit || !kindOf(b).food) return null;
    if (!LU.pay.charge(permitFee(), vars(V), 'business')) return null;
    b.permit = true;
    return { price: permitFee() };
  }
  /** 주류 면허 신청: 7일 뒤 나온다, 전과가 무거우면 거절(수수료는 돌려주지 않는다) */
  function applyLiquor(V) {
    const b = st().b;
    if (!b || !b.reg || kindOf(b).licence !== 'liquor' || b.liquor != null) return null;
    if (!LU.pay.charge(liquorFee(), vars(V), 'business')) return null;
    if (sev('record') >= RULE.liquor.record) return { refused: true };
    b.liquor = today() + RULE.liquor.days;
    return { days: RULE.liquor.days };
  }
  const liquorOk = (b) => b.liquor != null && today() >= b.liquor;

  /* ---------- 보험 ---------- */
  const insPrice = () => (st().b ? price(kindOf(st().b).insure) : 0);
  function insure(V) {
    const b = st().b;
    if (!b || b.ins || !kindOf(b).insure) return null;
    if (!payOut(b, insPrice(), vars(V), 'insurance')) return null;
    b.ins = { since: today(), due: today() + RULE.every };
    return { price: insPrice() };
  }
  function uninsure() {
    const b = st().b;
    if (!b || !b.ins) return null;
    b.ins = null;
    return true;
  }

  /* ---------- 세탁 ---------- */
  function mixCap(b) {
    const K = kindOf(b);
    if (!K.mix || (!b.reg && !K.illegal)) return 0;
    if (today() - b.mixWin.from >= 28) b.mixWin = { from: today(), amt: 0 };
    return Math.max(0, Math.round(price(K.base) * 28 * K.mix - b.mixWin.amt));
  }
  /** 한탕의 일련번호 지폐를 장부 매출로 섞는다(heist:launder 질의). → { amount } */
  function launder() {
    const b = st().b;
    if (!b) return null;
    const cap = mixCap(b);
    if (!(cap > 0)) return null;
    const q = { cap, done: 0 };
    LU.events.emit('heist:launder', q);
    if (!(q.done > 0)) return null;
    b.mixWin.amt += q.done;
    b.books.rev += q.done;
    b.books.mixed += q.done;
    LU.events.emit('business:laundered', { amount: q.done });
    return { amount: q.done };
  }
  function hasDirty() {
    const q = { cap: 0, dry: true, done: 0 };
    LU.events.emit('heist:launder', q);
    return q.done > 0;
  }

  /* ---------- 자릿세 ---------- */
  function exempt(b) {
    if (kindOf(b).illegal || !kindOf(b).protect) return true;
    if (LU.conditions.has('crewMember') || LU.conditions.has('shielded')) return true;
    const q = st().quiet;
    return q != null && today() < q;
  }
  function togglePay() {
    const b = st().b;
    if (!b || !b.pro) return null;
    b.pro.pay = !b.pro.pay;
    return { pay: b.pro.pay };
  }
  /** 경찰서에 자릿세 신고 → { ok } */
  function report() {
    const s = st();
    const b = s.b;
    if (!b || !b.pro) return null;
    const p = clamp(RULE.protect.police * LU.mod.value('law.heat', 1), 0.05, 0.8);
    if (R() < p) {
      b.pro = null;
      b.proAt = null;
      s.quiet = today() + RULE.protect.quiet;
      LU.events.emit('business:reported', { ok: true });
      sync();
      return { ok: true };
    }
    b.pro.stage += 1;
    b.pro.amount = round100(b.pro.amount * RULE.protect.raise);
    b.pro.due = today();
    b.pro.pay = false;
    LU.events.emit('business:reported', { ok: false });
    sync();
    return { ok: false };
  }

  /* ---------- 값·접기 ---------- */
  function worth(b) {
    if (!b || kindOf(b).illegal) return 0;
    const [lo, hi] = RULE.worth;
    return round100(b.key * (lo + (hi * b.rep) / 100) * (b.flaw === 'fakeSales' && b.revealed ? RULE.fakeMul : 1));
  }
  /** 폐업할 때 받는 돈: 권리금 + 보증금 − 원상복구비 − 밀린 월세 − 밀린 급여 */
  function exitTerms(b) {
    const key = b.flaw === 'redevelop' && today() >= b.lease - 60 ? 0 : worth(b);
    const restore = round100(b.deposit * (RULE.restore + (b.land === 'greedy' ? RULE.greedyKeep : 0)));
    const back = Math.max(0, b.deposit - restore - b.rentOwed);
    return { key, back, wages: b.wagesOwed, total: Math.max(0, key + back - b.wagesOwed + b.till) };
  }
  function sell(V) {
    const s = st();
    const b = s.b;
    if (!b) return null;
    const t = exitTerms(b);
    if (t.total > 0) LU.pay.income(t.total, vars(V), 'business');
    close('sold', null);
    return t;
  }
  /** 가게가 끝났다. 망한 끝이면 120일 bizFailed */
  function close(why, ctx) {
    const s = st();
    const b = s.b;
    if (!b) return;
    s.b = null;
    s.lastAt = b.at;
    s.cand = { day: null, list: [] };
    if (why !== 'sold') s.failed = today() + RULE.failDays;
    LU.events.emit('business:closed', { why, k: b.k });
    if (ctx) ctx.report('biz.report.closed.' + why, { shop: name(b.k) }, 'warn');
    sync();
  }
  /** 불: 보험이 있으면(28일 넘게) 권리금의 70%, 내가 맡긴 불이면 14일 뒤 조사 */
  function burn(why, ctx, V) {
    const s = st();
    const b = s.b;
    if (!b) return;
    const insured = b.ins && today() - b.ins.since >= RULE.fire.minIns;
    const amount = insured ? round100(worth(b) * RULE.fire.payout) : 0;
    LU.events.emit('business:fire', { why, k: b.k });
    LU.events.emit('news:item', { key: 'news.biz.fire', vars: { shop: name(b.k), place: street(b.k) }, w: 2 });
    if (why === 'arson') {
      const young = b.ins && today() - b.ins.since < RULE.arson.freshDays;
      s.claim = { day: today() + RULE.arson.days, amount, risk: RULE.arson.caught + (young ? RULE.arson.fresh : 0) };
    } else if (amount > 0) {
      LU.pay.income(amount, V, 'insurance');
      if (ctx) ctx.report('biz.report.insPaid', { amount: money(amount) }, 'info');
    }
    close('fire', ctx);
  }
  /* 컨테이너 사무실에 불을 맡긴다(보험이 있어야) */
  const arsonFee = () => price(RULE.arson.fee);
  function arsonBlocked() {
    const b = st().b;
    if (!b || kindOf(b).illegal) return 'biz.why.none';
    if (!b.ins) return 'biz.why.noIns';
    return null;
  }
  function orderArson(V) {
    const b = st().b;
    V = vars(V);
    if (arsonBlocked()) return null;
    if (LU.game.get('money', V) < arsonFee()) return null;
    LU.pay.lose(arsonFee(), V, 'business');
    b.arson = true;
    return { price: arsonFee() };
  }

  /* ---------- 상태 ---------- */
  function sync() {
    const s = st();
    if (!s) return;
    const b = s.b;
    const show = b ? kindOf(b).show : 0;
    if (show > 0) LU.conditions.apply('bizOwner', { severity: show / 0.01, src: 'business' });
    else if (LU.conditions.has('bizOwner')) LU.conditions.remove('bizOwner');
    if (s.failed != null && today() < s.failed) LU.conditions.apply('bizFailed', { severity: 1, src: 'business' });
    else if (LU.conditions.has('bizFailed')) LU.conditions.remove('bizFailed');
    if (b && b.pro && b.pro.stage > 0) LU.conditions.apply('bizThreat', { severity: 1, src: 'business' });
    else if (LU.conditions.has('bizThreat')) LU.conditions.remove('bizThreat');
  }

  /* ---------- 정산: 점검·자릿세·불·단속 ---------- */
  /** 벌금(물가 1 기준 값) */
  function fine(amount, why) {
    fineAt(price(amount), why);
  }
  /** 벌금(이미 물가를 곱한 값) */
  function fineAt(amount, why) {
    if (amount > 0) LU.events.emit('business:fine', { amount: round100(amount), why });
  }
  function suspend(b, days) {
    b.shut = Math.max(b.shut || 0, today() + days);
  }

  LU.settle.on('npc', (ctx) => {
    const s = st();
    const d = today();
    const V = vars();
    for (const l of s.log.splice(0)) ctx.report(l.key, l.vars, l.level);
    const days = ctx.days;
    // 맡긴 불의 보험금 조사
    if (s.claim && d >= s.claim.day) {
      const c = s.claim;
      s.claim = null;
      if (R() < c.risk) {
        LU.events.emit('business:charge', { why: 'biz_arson' });
        LU.events.emit('law:crime', { crime: 'destruction', pts: RULE.arson.pts, V });
        ctx.report('biz.report.arsonCaught', null, 'warn');
      } else if (c.amount > 0) {
        LU.pay.income(c.amount, V, 'insurance');
        ctx.report('biz.report.insPaid', { amount: money(c.amount) }, 'info');
      } else ctx.report('biz.report.arsonNoPay', null, 'warn');
    }
    const b = s.b;
    if (!b || LU.conditions.has('inLab')) return sync();
    const K = kindOf(b);
    if (b.shut != null && d >= b.shut) {
      b.shut = null;
      ctx.report('biz.report.reopen', { shop: name(b.k) }, 'info');
    }
    // 하자가 드러난다
    if (!b.revealed && b.flaw && d - b.opened >= RULE.reveal) {
      b.revealed = true;
      ctx.report('biz.report.flaw.' + b.flaw, { shop: name(b.k) }, 'warn');
    }
    // 평판은 제자리로, 청결은 떨어진다
    b.rep = Math.round((RULE.rep.home + (b.rep - RULE.rep.home) * Math.exp(-days / RULE.rep.tau)) * 10) / 10;
    b.clean = Math.max(0, Math.round((b.clean - K.decay * days * (b.flaw === 'leak' ? 2 : 1)) * 10) / 10);
    // 맡긴 불
    if (b.arson) return burn('arson', ctx, V);
    // 불
    const fireP = K.fire * (b.clean < RULE.clean.dirty ? RULE.fire.dirty : 1) * (b.flaw === 'leak' ? RULE.fire.leak : 1);
    if (R() < chance(fireP, days)) {
      ctx.report('biz.report.fire', { shop: name(b.k) }, 'warn');
      return burn('accident', ctx, V);
    }
    // 하우스 단속
    if (K.illegal && R() < chance(K.raid * LU.mod.value('law.heat', 1), days)) {
      const lost = b.till;
      b.till = 0;
      LU.events.emit('business:charge', { why: 'biz_gambling' });
      LU.events.emit('law:crime', { crime: 'petty', pts: RULE.den.pts, V });
      LU.events.emit('business:raided', { k: b.k });
      LU.events.emit('news:item', { key: 'news.biz.raid', w: 2 });
      ctx.report('biz.report.raid', { amount: money(lost) }, 'warn');
      return close('raid', ctx);
    }
    if (trading(b)) {
      // 허가 없는 노점 단속
      if (b.k === 'stall' && !b.permit && R() < chance(RULE.vend.rate * LU.mod.value('law.heat', 1), days)) {
        fine(RULE.vend.fine, 'biz_vending');
        if (R() < RULE.vend.seize) {
          ctx.report('biz.report.cartSeized', null, 'warn');
          return close('seized', ctx);
        }
        ctx.report('biz.report.vendFined', null, 'warn');
      }
      // 위생 점검
      if (K.food && b.k !== 'stall' && R() < chance(RULE.inspect.rate, days)) inspect(b, ctx);
      // 술집 싸움
      if (K.fights && R() < chance(K.fights, days)) {
        b.rep = Math.max(0, b.rep - RULE.fight.rep);
        if (R() < RULE.fight.police && !liquorOk(b)) {
          fine(RULE.fight.fine, 'biz_liquor');
          suspend(b, RULE.fight.shut);
          ctx.report('biz.report.fightLicence', { days: RULE.fight.shut }, 'warn');
        } else ctx.report('biz.report.fight', null, 'info');
      }
    }
    // 금고 털이
    if (b.till > 0 && R() < chance(RULE.burglary * (LU.conditions.has('crewMember') ? 0.4 : 1), days)) {
      const lost = Math.round(b.till / 2);
      b.till -= lost;
      LU.events.emit('business:burgled', { amount: lost });
      ctx.report('biz.report.burgled', { amount: money(lost) }, 'warn');
    }
    // 직원이 그만둔다
    for (const x of b.staff.slice()) {
      if (R() < chance(RULE.staff.quit, days)) {
        b.staff = b.staff.filter((y) => y !== x);
        ctx.report('biz.report.quit', { who: LU.t('biz.nick.' + x.nick) }, 'info');
      }
    }
    protection(b, d, ctx, V);
    sync();
  });

  function inspect(b, ctx) {
    const I = RULE.inspect;
    if (!b.reg || !b.permit) {
      fine(RULE.unregistered.fine, 'biz_unregistered');
      suspend(b, RULE.unregistered.shut);
      LU.events.emit('business:inspected', { pass: false });
      ctx.report('biz.report.unregistered', { days: RULE.unregistered.shut }, 'warn');
      return;
    }
    let p = I.pass[0] + I.pass[1] * b.clean;
    if (b.envelope) {
      payOut(b, price(I.envelope), vars(), 'business');
      if (R() < I.caught) {
        LU.events.emit('business:charge', { why: 'biz_bribery' });
        ctx.report('biz.report.envelopeCaught', null, 'warn');
        return;
      }
      p += I.help;
    }
    if (R() < clamp(p, 0, 0.97)) {
      LU.events.emit('business:inspected', { pass: true });
      ctx.report('biz.report.inspectPass', null, 'info');
      return;
    }
    fine(I.fine, 'biz_hygiene');
    suspend(b, I.shut);
    b.rep = Math.max(0, b.rep - I.rep);
    LU.events.emit('business:inspected', { pass: false });
    ctx.report('biz.report.inspectFail', { days: I.shut }, 'warn');
  }

  function protection(b, d, ctx, V) {
    const P = RULE.protect;
    const K = kindOf(b);
    if (exempt(b)) {
      if (b.pro) {
        b.pro = null;
        ctx.report('biz.report.proOff', null, 'info');
      }
      return;
    }
    if (!b.pro) {
      if (b.proAt == null) b.proAt = d + randInt(P.after[0], P.after[1]);
      if (d < b.proAt) return;
      b.pro = { amount: price(K.protect), due: d + P.every, stage: 0, pay: true };
      LU.events.emit('business:threatened', {});
      ctx.report('biz.report.proStart', { amount: money(b.pro.amount) }, 'warn');
      return;
    }
    const pro = b.pro;
    while (b.pro === pro && d >= pro.due) {
      pro.due += P.every;
      if (pro.pay && payOut(b, pro.amount, V, 'business')) continue;
      pro.stage += 1;
      if (pro.stage === 1) {
        payOut(b, price(P.window), V, 'business');
        b.rep = Math.max(0, b.rep - P.windowRep);
        suspend(b, 1);
        LU.events.emit('business:threatened', { stage: 1 });
        ctx.report('biz.report.proWindow', null, 'warn');
      } else if (pro.stage === 2) {
        LU.events.emit('city:assaulted', { kinds: { bruise: 3, cut: 2, fracture: 0.5 }, why: 'racket' });
        LU.events.emit('business:threatened', { stage: 2 });
        ctx.report('biz.report.proBeaten', null, 'warn');
      } else {
        ctx.report('biz.report.proFire', null, 'warn');
        burn('gang', ctx, V);
        return;
      }
    }
  }

  /* ---------- 정산: 매출·급여·월세·세금 ---------- */
  LU.settle.on('economy', (ctx) => {
    const s = st();
    const d = today();
    const V = vars();
    const b = s.b;
    if (!b || LU.conditions.has('inLab')) return;
    const K = kindOf(b);
    const days = ctx.days;
    // 매출
    if (trading(b)) {
      let rev = dayRev(b) * cover(b) * days * (1 + ((R() * 2 - 1) * RULE.noise) / Math.sqrt(days));
      if (K.swing) rev *= 1 + ((R() * 2 - 1) * K.swing * 1.5) / Math.sqrt(days);
      if (rev !== 0) take(b, rev);
    }
    // 공과금
    const util = price(K.util) * days;
    if (!payOut(b, util, V, 'business')) b.till = 0;
    b.books.cost += util;
    // 급여
    if (b.staff.length && d >= b.wageDue) {
      const weeks = Math.floor((d - b.wageDue) / RULE.staff.every) + 1;
      b.wageDue += weeks * RULE.staff.every;
      const due = b.staff.reduce((a, x) => a + wageOf(x), 0) * weeks + b.wagesOwed;
      if (payOut(b, due, V, 'wage')) {
        b.books.cost += due;
        b.wagesOwed = 0;
        b.unpaid = 0;
      } else {
        b.wagesOwed = due;
        b.unpaid += weeks;
        ctx.report('biz.report.wagesLate', { amount: money(due) }, 'warn');
        if (b.unpaid >= RULE.staff.unpaid) {
          LU.events.emit('business:sued', { creditor: 'staff', amount: b.wagesOwed });
          b.staff = [];
          b.wagesOwed = 0;
          b.unpaid = 0;
          ctx.report('biz.report.staffWalk', null, 'warn');
        }
      }
    } else if (!b.staff.length) b.wageDue = d + RULE.staff.every;
    // 보험
    if (b.ins && d >= b.ins.due) {
      if (payOut(b, insPrice(), V, 'insurance')) b.ins.due = d + RULE.every;
      else {
        b.ins = null;
        ctx.report('biz.report.insLapsed', null, 'warn');
      }
    }
    // 월세
    if (b.rent > 0 && d >= b.rentDue) {
      const n = Math.floor((d - b.rentDue) / RULE.every) + 1;
      b.rentDue += n * RULE.every;
      const due = b.rent * n + b.rentOwed;
      if (payOut(b, due, V, 'rent')) {
        b.books.cost += due;
        b.rentOwed = 0;
        b.rentMissed = 0;
      } else {
        b.rentOwed = due;
        b.rentMissed += n;
        ctx.report('biz.report.rentLate', { amount: money(due) }, 'warn');
        if (b.rentMissed >= RULE.rentMiss) return evict(b, ctx);
      }
    }
    // 계약 만료
    if (b.rent > 0 && d >= b.lease) {
      if (b.flaw === 'redevelop') {
        b.revealed = true;
        const back = Math.max(0, b.deposit - b.rentOwed);
        if (back + b.till > 0) LU.pay.income(back + b.till, V, 'business');
        ctx.report('biz.report.redevelop', { amount: money(back) }, 'warn');
        return close('redevelop', ctx);
      }
      const [lo, hi] = RULE.renew;
      b.rent = round100(LU.mod.value('housing.rent', b.rent * (lo + R() * (hi - lo))));
      b.lease = d + RULE.term;
      ctx.report('biz.report.renew', { amount: money(b.rent) }, 'info');
    }
    // 세금
    if (b.reg && d >= b.taxDue) tax(b, ctx, V);
    else if (!b.reg) b.taxDue = d + RULE.tax.every;
    sync();
  });

  function evict(b, ctx) {
    const left = b.rentOwed - b.deposit;
    if (b.wagesOwed > 0) LU.events.emit('business:sued', { creditor: 'staff', amount: b.wagesOwed });
    if (left > 0) LU.events.emit('business:sued', { creditor: 'landlord', amount: left });
    LU.events.emit('business:evicted', { owed: Math.max(0, left) });
    return close('evicted', ctx);
  }

  /** 분기 세금. 줄여 적은 만큼 세금이 줄고, 조사에 걸리면 벌금·기소 */
  function tax(b, ctx, V) {
    const T = RULE.tax;
    const profit = b.books.rev - b.books.cost;
    const owe = Math.max(0, round100(profit * (1 - b.cook) * T.rate));
    const hidden = Math.max(0, round100(profit * b.cook * T.rate));
    const mixShare = b.books.rev > 0 ? b.books.mixed / b.books.rev : 0;
    const p = clamp(T.audit + T.cook * b.cook + T.mixed * mixShare * (b.k === 'laundry' ? 0.6 : 1), 0, 0.9);
    b.books = { rev: 0, cost: 0, mixed: 0, from: today() };
    b.taxDue = today() + T.every;
    if (owe > 0) {
      if (payOut(b, owe, V, 'tax')) ctx.report('biz.report.tax', { amount: money(owe) }, 'info');
      else {
        fineAt(owe, 'biz_tax_unpaid');
        ctx.report('biz.report.taxUnpaid', { amount: money(owe) }, 'warn');
      }
    }
    if ((hidden > 0 || mixShare > 0) && R() < p) {
      LU.events.emit('business:audited', {});
      if (hidden > 0) fineAt(hidden * T.back, 'biz_tax');
      const heavy = b.cook >= RULE.cook[2] || mixShare > 0.25;
      if (heavy && R() < T.charge + mixShare) {
        LU.events.emit('business:charge', { why: mixShare > 0.25 ? 'biz_laundering' : 'biz_tax_evasion' });
        LU.events.emit('news:item', { key: 'news.biz.audit', vars: { shop: name(b.k) }, w: 1 });
      }
      ctx.report('biz.report.audit', { amount: money(round100(hidden * T.back)) }, 'warn');
    }
  }

  /* ---------- 다른 시스템 ---------- */
  // 도시 권력: 부두 보스가 바뀌면 새 사람이 자릿세를 올린다
  LU.events.on('power:seated', (e) => {
    const s = st();
    if (!e || e.seat !== 'boss' || !s || !s.b || !s.b.pro) return;
    s.b.pro.amount = round100(s.b.pro.amount * RULE.protect.boss);
    s.log.push({ key: 'biz.report.proBoss', vars: { amount: money(s.b.pro.amount) }, level: 'warn' });
  });
  // 이름을 바꾸면 옛 이름으로 등록한 가게는 버린다(보증금·권리금도)
  LU.events.on('identity:changed', () => {
    const s = st();
    if (!s || !s.b) return;
    s.claim = null;
    s.log.push({ key: 'biz.report.abandoned', vars: { shop: name(s.b.k) }, level: 'warn' });
    close('vanished', null);
  });
  // 연구소에 끌려가면 가게는 주인 없이 남는다(월세가 밀려 끝남): 바로 버린 것으로 친다
  LU.events.on('lab:taken', () => {
    const s = st();
    if (!s || !s.b) return;
    s.log.push({ key: 'biz.report.abandoned', vars: { shop: name(s.b.k) }, level: 'warn' });
    close('vanished', null);
  });

  /* ---------- LU Shop 글 ---------- */
  const here = () => st() && (st().b ? st().b.k : null);
  const outdoor = () => here() === 'stall';
  const placeKey = () => (here() ? 'biz.place.' + here() : 'biz.place.none');
  const descKey = () => (here() ? 'biz.desc.' + here() : 'biz.desc.none');

  LU.business = {
    outdoor, placeKey, descKey,
    KINDS, RULE, inHours, listings, rollList, terms, leaseBlocked, lease, denCost, denBlocked, openDen, payOut, collect, demand, dayRev, cover,
    trading, shiftBlocked, shift, cleanPrice, scrub, toggleOpen, cycleCook, toggleEnvelope, maxStaff, candidates, wageOf, hireBlocked, hire, dismiss,
    registerFee, permitFee, liquorFee, register, permit, applyLiquor, liquorOk, insPrice, insure, uninsure, mixCap, launder, hasDirty, exempt,
    togglePay, report, worth, exitTerms, sell, close, arsonFee, arsonBlocked, orderArson, sync, rand: null, _sys: sys,
  };
})(globalThis.LU);
