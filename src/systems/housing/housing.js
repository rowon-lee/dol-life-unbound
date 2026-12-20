/* 주거 (생활·생존): 고아원을 나와 쪽방·고시원 → 반지하 → 원룸 → 오피스텔 → 아파트 → 펜트하우스로 옮겨 가는 사다리.
 *
 *   독립      졸업(graduate)이나 자퇴(dropout) 상태가 있어야 나갈 수 있다. 베일리에게 밀린 집세가 있어도 못 나간다.
 *   부동산    하이 스트리트 사무실 건물 로비(Office Lobby) → 모드 패시지 "LU Realty". 일요일 빼고 9~19시.
 *             월세(보증금 + 4주마다 월세·관리비) 또는 전세(큰 보증금 + 관리비만). 처음 낼 돈 = 보증금 + 첫 달 월세·관리비 + 중개수수료 + 이삿짐.
 *             오피스텔 위로는 최근 28일 급여로 심사한다.
 *   집        집이 있는 원본 거리에서 "LU Home"으로 들어간다. 원본 수면 위젯으로 자고(LU Home Sleep), 씻고, 먹고, 일한다.
 *             원본 $location은 "lu_home"이라 고아원 밤 사건(로빈·베일리)이 일어나지 않는다.
 *   월세      납부일마다 결제 창구(LU.pay)로 자동으로 빠진다. 못 내면 밀린 돈에 연체료가 붙는다.
 *             4주짜리 방(쪽방·고시원)은 7일 안에 못 갚으면, 계약한 집은 두 번 연속 밀리면 쫓겨난다(보증금에서 밀린 돈을 뺀다).
 *   계약 만료 집주인이 월세를 올리거나(욕심 많은 집주인은 10~30%), 들어와 살겠다며 28일 안에 나가라고 한다.
 *             전세 사기꾼 집주인은 만기에 보증금을 돌려주지 않고 사라진다(계약 중에도 드물게).
 *   위험      쪽방: 도난·빈대·겨울 외풍·소음. 고시원: 도난·빈대·화재·소음. 반지하: 침수(큰비·장마)·곰팡이·창밖 시선.
 *             펜트하우스: 외로우면(lonely) 넓은 집이 더 비어 보인다.
 *   베일리    모드 집에 사는 동안에는 원본 집세 기한($renttime)을 7일로 붙잡아 둔다(LU.game 어댑터).
 *             고아원 침대에서 다시 자면 붙잡지 않아서 베일리가 다시 걷으러 온다. 쫓겨나면 고아원으로 돌아간다.
 *
 * 다른 시스템과는 상태·보정치·이벤트로만 엮인다:
 *   상태 home_<집>(기분·인상·감기·신용), movedOut(숨김: 생존이 고아원 공짜 밥을 끊는다), rentOverdue, bedbugs, mold, flooded, drafty, emptyHouse
 *   이벤트 housing:moved, housing:evicted { why, debt }(은행 신용점수), housing:fraud, housing:robbed, housing:flooded, housing:fire, housing:rentLate, housing:intrusion
 * 정산: economy 단계(월세·계약), npc 단계(집주인·도둑·날씨). 납부일·사건은 지난 일수로 한 번에 계산한다. */
(function (LU) {
  'use strict';

  const D = LU.housingData;
  const { HOMES, ORDER, WASH, COOK, LANDLORDS, LANDLORD_ODDS, RULE } = D;
  const PLACE = { realty: 'LU Realty', home: 'LU Home', bed: 'LU Home Bed', sleep: 'LU Home Sleep', lobby: 'Office Lobby', lobbyExit: 'High Street' };
  const money = (p) => LU.game.money(p);
  const r10 = (x) => Math.round(x / 10) * 10;
  // 집값은 보기 좋게 유효숫자 몇 자리로 (보증금 둘, 월세 셋), 최소 £1 단위
  const nice = (x, sig) => {
    if (!(x > 0)) return 0;
    const u = Math.max(100, Math.pow(10, Math.floor(Math.log10(x)) - ((sig || 3) - 1)));
    return Math.round(x / u) * u;
  };
  const today = () => LU.state.core().day;
  const st = () => LU.state.sys('housing');
  // 방값 주기와 밀린 뒤 남는 날: 캡슐은 7일·1일, 나머지는 28일·7일
  const cycleOf = (type) => (HOMES[type] && HOMES[type].cycle) || RULE.cycle;
  const graceOf = (type) => (HOMES[type] && HOMES[type].grace != null ? HOMES[type].grace : RULE.grace);
  // 단백질 블록 값은 노바 식품 위탁 계약 같은 보정치 food.block을 곱한다
  const cookPrice = (c) => LU.pay.price(Math.round(COOK[c].price * (COOK[c].food.block ? LU.mod.value('food.block', 1) : 1)));
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  // 사는 집이 거는 상태. 화면 목록에도 보인다
  const HOME_EFFECTS = {
    capsule: [A('mind.mood', -12), M('social.impression', 0.85), M('body.illness', 1.2), M('need.hygieneRate', 1.2), { stat: 'mind.stressPerHour', add: 3 }],
    jjokbang: [A('mind.mood', -14), M('social.impression', 0.85), M('body.illness', 1.4), M('need.hygieneRate', 1.3)],
    gosiwon: [A('mind.mood', -10), M('social.impression', 0.92), M('body.illness', 1.15), { stat: 'mind.stressPerHour', add: 2 }],
    mega: [A('mind.mood', -5), M('social.impression', 0.95), M('body.illness', 1.1), { stat: 'mind.stressPerHour', add: 1 }],
    banjiha: [A('mind.mood', -6), M('social.impression', 0.95), M('body.illness', 1.25)],
    oneroom: [A('mind.mood', 2)],
    officetel: [A('mind.mood', 4), M('social.impression', 1.03)],
    apartment: [A('mind.mood', 8), M('social.impression', 1.08), { stat: 'econ.creditBonus', add: 20 }],
    penthouse: [A('mind.mood', 12), M('social.impression', 1.25), { stat: 'econ.creditBonus', add: 60 }],
  };
  for (const t of ORDER) LU.conditions.define({ id: 'home_' + t, effects: HOME_EFFECTS[t] });
  LU.conditions.define({ id: 'movedOut', hidden: true, effects: [] });
  LU.conditions.define({ id: 'rentOverdue', effects: [{ stat: 'mind.stressPerHour', add: 10 }, A('mind.mood', -12)] });
  LU.conditions.define({ id: 'bedbugs', effects: [A('mind.mood', -8), M('social.impression', 0.95), { stat: 'mind.stressPerHour', add: 3 }] });
  LU.conditions.define({ id: 'mold', effects: [M('body.illness', 2.5), A('mind.mood', -8)] });
  LU.conditions.define({ id: 'flooded', effects: [M('body.illness', 1.6), M('need.hygieneRate', 1.5), A('mind.mood', -15)] });
  LU.conditions.define({ id: 'drafty', effects: [M('body.illness', 1.5), M('need.hungerRate', 1.15), A('mind.mood', -5)] });
  LU.conditions.define({ id: 'emptyHouse', effects: [A('mind.mood', -18)] });

  function fresh() {
    return {
      home: null, // { type, kind: 'monthly'|'jeonse', deposit, rent, fee, since, due, end, landlord, arrears, run, evictOn, notice, mold }
      squat: false, // 집이 있는데 고아원에서 잤다: 베일리 집세를 붙잡지 않는다
      wages: [], // 최근 28일 급여 [{ day, amount }] (입주 심사)
      lastStreet: null, // 마지막으로 산 집의 거리(쫓겨난 뒤 문 앞에서 돌아갈 곳)
      moves: 0,
    };
  }

  const sys = LU.registerSystem({
    id: 'housing',
    init: fresh,
    onTick(minutes, ctx) {
      const s = ctx.state;
      const V = ctx.vars;
      if (!(ctx.sleptMinutes > 0) || !s.home) return;
      if (V.location === RULE.location) sleptAtHome(s, V, ctx.sleptMinutes);
      else if (V.location === 'home' && !s.squat) {
        // 고아원 침대에서 잤다: 베일리가 다시 셈을 시작한다
        s.squat = true;
        LU.actions.noteNow([LU.t('housing.squat')], 'lu-warn');
      }
    },
  });

  /** 모드 집에서 잔 효과: 집마다 덜 쉬거나 더 쉬고, 소음에 깨고, 빈대·물난리가 잠을 깎는다 */
  function sleptAtHome(s, V, sleptMinutes) {
    const H = HOMES[s.home.type];
    const hours = sleptMinutes / 60;
    let extra = H.sleepTired * hours;
    const lines = [];
    if (LU.conditions.has('bedbugs')) {
      extra += RULE.bedbugTired * hours;
      lines.push(LU.t('housing.sleepBedbugs'));
    }
    if (LU.conditions.has('flooded')) extra += RULE.floodTired * hours;
    if (H.noise > 0 && LU.rng.random() < H.noise) {
      extra += RULE.noiseTired;
      LU.game.add('stress', RULE.stressNoise, V);
      lines.push(LU.t('housing.noise.' + s.home.type));
    }
    if (extra) LU.game.add('tiredness', Math.round(extra), V);
    // 집에서 다시 자고 베일리에게 갚았으면 다시 붙잡는다
    if (s.squat && !(typeof V.renttime === 'number' && V.renttime <= 0)) s.squat = false;
    if (lines.length) LU.actions.noteNow(lines, 'lu-warn');
  }

  /* ---------- 베일리 집세 붙잡기 ---------- */
  LU.events.on('passage:end', (V) => {
    try {
      const s = st();
      if (!s || !s.home || s.squat || !V || typeof V.renttime !== 'number') return;
      if (V.renttime < 7) LU.game.add('renttime', 7 - V.renttime, V);
    } catch (e) {
      /* 상태가 아직 없음 */
    }
  });

  // 입주 심사용 급여 기록
  LU.events.on('pay:income', (p) => {
    try {
      if (!p || p.why !== 'wage') return;
      st().wages.push({ day: today(), amount: p.amount });
    } catch (e) {
      /* 상태가 아직 없음 */
    }
  });

  /* ---------- 상태 맞추기 ---------- */
  function sync() {
    const s = st();
    const cur = s.home ? s.home.type : null;
    for (const t of ORDER) {
      const id = 'home_' + t;
      if (t === cur) {
        if (!LU.conditions.has(id)) LU.conditions.apply(id, { severity: 1, src: 'housing' });
      } else if (LU.conditions.has(id)) LU.conditions.remove(id);
    }
    if (cur && !LU.conditions.has('movedOut')) LU.conditions.apply('movedOut', { severity: 1, src: 'housing' });
    if (!cur && LU.conditions.has('movedOut')) LU.conditions.remove('movedOut');
    const h = s.home;
    const owed = h ? h.arrears : 0;
    if (owed > 0) LU.conditions.apply('rentOverdue', { severity: Math.min(1, 0.5 + 0.5 * (h.run || 0) / RULE.evictRun), src: 'housing' });
    else if (LU.conditions.has('rentOverdue')) LU.conditions.remove('rentOverdue');
    if (h && h.mold >= RULE.moldShow) LU.conditions.apply('mold', { severity: Math.min(1, h.mold), src: 'housing' });
    else if (LU.conditions.has('mold')) LU.conditions.remove('mold');
    if (!h) for (const id of ['flooded', 'drafty', 'emptyHouse']) if (LU.conditions.has(id)) LU.conditions.remove(id);
  }

  const independent = () => LU.conditions.has('graduate') || LU.conditions.has('dropout');
  const wages28 = (s) => s.wages.filter((w) => today() - w.day < 28).reduce((a, w) => a + w.amount, 0);

  /** 지금 물가로 계산한 계약 조건 */
  function terms(type, kind) {
    const H = HOMES[type];
    const lvl = LU.pay.level();
    const jeonse = kind === 'jeonse';
    const deposit = nice((jeonse ? H.jeonse : H.deposit) * lvl, 2);
    // 시장 노선(도시 권력: 재개발)이 보정치 housing.rent로 곱한다
    const rent = jeonse ? 0 : nice(H.rent * lvl * LU.mod.value('housing.rent', 1));
    const fee = nice(H.fee * lvl);
    const agent = H.term ? nice(jeonse ? deposit * RULE.agentJeonse : rent * RULE.agentRent) : 0;
    const move = nice(H.move * lvl);
    return { deposit, rent, fee, agent, move, upfront: deposit + rent + fee + agent + move, monthly: rent + fee };
  }

  /** 지금 집에서 나가면 돌려받을 보증금(가장 나쁜 경우: 집주인이 최대로 떼어 감) */
  function refundWorst(h, early) {
    if (!h || h.vanished) return 0;
    const L = LANDLORDS[h.landlord] || LANDLORDS.decent;
    return Math.max(0, Math.round(h.deposit * (1 - L.keep[1]) - h.arrears - (early ? penalty(h) : 0)));
  }
  const penalty = (h) => (h.kind === 'jeonse' ? r10(h.deposit * RULE.earlyJeonse) : h.rent * RULE.earlyRent);
  const isEarly = (h) => h.end != null && today() < h.end && h.notice == null;

  /** 입주를 막는 이유(키) 또는 null */
  function blocker(type, kind, V) {
    const s = st();
    const H = HOMES[type];
    if (!H || (kind === 'jeonse' && !H.jeonse)) return 'housing.noJeonse';
    if (!independent()) return 'housing.needIndependence';
    if (!s.home && typeof V.renttime === 'number' && V.renttime <= 0) return 'housing.baileyOwed';
    if (s.home && s.home.type === type && s.home.kind === kind) return 'housing.already';
    if (s.home && s.home.arrears > 0) return 'housing.payArrearsFirst';
    const T = terms(type, kind);
    if (H.screen > 0 && wages28(s) < H.screen * T.monthly) return 'housing.screenFail';
    const back = s.home ? refundWorst(s.home, isEarly(s.home)) : 0;
    if (!LU.pay.canPay(Math.max(0, T.upfront - back), V)) return 'econ.notEnough';
    return null;
  }

  function pickLandlord(tier) {
    const o = LANDLORD_ODDS[tier] || LANDLORD_ODDS[3];
    const r = LU.rng.random();
    return r < o[0] ? 'decent' : r < o[0] + o[1] ? 'greedy' : 'fraud';
  }
  const between = (a) => a[0] + (a[1] - a[0]) * LU.rng.random();

  /** 지금 집에서 나간다. 돌려받은 보증금을 계좌(없으면 지갑)로 받는다. → { back, kept, early } */
  function moveOut(V, why) {
    const s = st();
    const h = s.home;
    if (!h) return { back: 0, kept: 0, early: 0 };
    const L = LANDLORDS[h.landlord] || LANDLORDS.decent;
    const early = why === 'move' || why === 'orphanage' ? (isEarly(h) ? penalty(h) : 0) : 0;
    const kept = h.vanished ? h.deposit : r10(h.deposit * between(L.keep));
    const back = h.vanished ? 0 : Math.max(0, h.deposit - kept - h.arrears - early);
    if (back > 0) LU.pay.income(back, V, 'deposit');
    s.lastStreet = HOMES[h.type].street;
    s.home = null;
    s.squat = false;
    // 빈대는 짐에 묻어 따라온다(절반)
    if (LU.conditions.has('bedbugs') && LU.rng.random() < 0.5) LU.conditions.remove('bedbugs');
    sync();
    return { back, kept: Math.min(kept, h.deposit), early };
  }

  function sign(type, kind, V) {
    const s = st();
    if (blocker(type, kind, V)) return null;
    const H = HOMES[type];
    const T = terms(type, kind);
    const from = s.home ? s.home.type : 'orphanage';
    const out = s.home ? moveOut(V, 'move') : { back: 0 };
    const how = LU.pay.charge(T.upfront, V, 'housing');
    if (!how) {
      // 돌려받은 돈이 지갑과 계좌로 갈라져서 한 번에 못 냈다: 새 집 없이 고아원으로
      return { key: 'housing.done.signFail', vars: { back: money(out.back) } };
    }
    const day = today();
    s.home = {
      type,
      kind,
      deposit: T.deposit,
      rent: T.rent,
      fee: T.fee,
      since: day,
      due: day + cycleOf(type),
      end: H.term ? day + H.term : null,
      landlord: pickLandlord(H.tier),
      arrears: 0,
      run: 0,
      evictOn: null,
      notice: null,
      mold: 0,
      vanished: false,
    };
    s.moves += 1;
    s.squat = false;
    s.lastStreet = H.street;
    sync();
    LU.events.emit('housing:moved', { type, tier: H.tier, from, kind });
    const vars = { home: LU.t('housing.name.' + type), price: money(T.upfront), back: money(out.back) };
    return { key: out.back > 0 ? 'housing.done.signBack' : 'housing.done.sign', vars };
  }

  /** 쫓겨남: 고아원으로 돌아간다. why = arrears | fraud | fire */
  function evict(V, why, ctx) {
    const s = st();
    const h = s.home;
    if (!h) return;
    const debt = why === 'arrears' ? Math.max(0, h.arrears - h.deposit) : 0;
    const back = why === 'arrears' ? Math.max(0, h.deposit - h.arrears) : 0;
    if (back > 0) LU.pay.income(back, V, 'deposit');
    const name = LU.t('housing.name.' + h.type);
    s.lastStreet = HOMES[h.type].street;
    s.home = null;
    s.squat = false;
    sync();
    LU.events.emit('housing:evicted', { why, debt });
    if (why === 'fraud') LU.events.emit('housing:fraud', { lost: h.deposit });
    if (ctx) ctx.report('housing.evicted.' + why + (debt > 0 ? 'Debt' : ''), { home: name, back: money(back), debt: money(debt), lost: money(h.deposit) }, 'warn');
  }

  // 집 안에서 난 불(아이템 시스템: 싸구려 난로, 터진 증류기 / 뒷골목: 밀고자 집에 지른 불). 집이 타고 고아원으로 돌아간다
  const homeFire = (why) => (e) => {
    try {
      const s = st();
      if (!s || !s.home) return;
      if (e) e.burned = true;
      const V = typeof State !== 'undefined' ? State.variables : null;
      LU.game.add('stress', RULE.stressInspect * 3, V);
      LU.events.emit('housing:fire', { why });
      evict(V, 'fire', null);
    } catch (err) {
      console.error('[LU] 집 불(주거) 실패', err);
    }
  };
  LU.events.on('item:fire', homeFire('item'));
  LU.events.on('crew:torched', homeFire('crew'));

  // 탈것: 집이 있는 거리(집 앞 주차). 모드 집이 없으면 비워 둔다(고아원 도무스 거리)
  LU.events.on('housing:where', (q) => {
    const s = st();
    if (q && s && s.home && HOMES[s.home.type]) {
      q.street = HOMES[s.home.type].street;
      q.type = s.home.type;
    }
  });
  // 메가빌딩: 관리 회사가 재개발한다며 나가라고 통보한다(계약 기간이 남아도 보증금만 돌려준다)
  LU.events.on('mega:condemned', (e) => {
    const s = st();
    const h = s && s.home;
    if (!h || h.type !== 'mega' || h.notice != null) return;
    h.notice = today() + ((e && e.days) || RULE.notice);
    h.end = null; // 계약 중간에 나가도 위약금 없음
    if (e) e.date = h.notice;
  });
  // 메가빌딩: 관리비 인상
  LU.events.on('mega:feeHike', (e) => {
    const s = st();
    const h = s && s.home;
    if (!h || h.type !== 'mega' || !e || !e.mul) return;
    h.fee = nice(h.fee * e.mul);
    e.fee = h.fee;
  });

  /* ---------- 신분 (신분 시스템) ----------
   * 이름을 바꾸면 옛 이름으로 계약한 집은 그냥 버린다(보증금도 밀린 월세도 옛 이름 몫). 브로커가 다른 구역의 바닥 방(e.room)을
   * 4주 선불로 잡아 두었다. 입주 심사는 없고, 들킬 일(housing:moved)도 보내지 않는다. 급여 기록은 새 이름에 없다 */
  LU.events.on('identity:changed', (e) => {
    try {
      const s = st();
      const V = typeof State !== 'undefined' ? State.variables : null;
      if (s.home) s.lastStreet = HOMES[s.home.type].street;
      // 버린 집의 보증금은 옛 이름 앞으로 남는다(상속 재산이 되면 집주인에게서 받아 낸다)
      if (s.home && (s.home.deposit > 0 || s.home.arrears > 0)) {
        if (!s.past) s.past = [];
        s.past.push({ gen: ((e && e.gen) || 1) - 1, deposit: s.home.deposit, arrears: s.home.arrears, landlord: s.home.landlord, kind: s.home.kind });
        if (s.past.length > 6) s.past.shift();
      }
      s.home = null;
      s.squat = false;
      s.wages = [];
      const type = e && e.room;
      if (type && HOMES[type]) {
        const T = terms(type, 'monthly');
        const day = today();
        s.home = {
          type, kind: 'monthly', deposit: 0, rent: T.rent, fee: T.fee, since: day, due: day + cycleOf(type), end: null,
          landlord: pickLandlord(HOMES[type].tier), arrears: 0, run: 0, evictOn: null, notice: null, mold: 0, vanished: false,
        };
        s.lastStreet = HOMES[type].street;
        s.moves += 1;
        if (V && typeof V.renttime === 'number' && V.renttime < 7) LU.game.add('renttime', 7 - V.renttime, V);
      }
      sync();
    } catch (err) {
      console.error('[LU] 신분 바꾸기(주거) 실패', err);
    }
  });

  /* ---------- 상속(연금·상속 시스템) ----------
   * 옛 이름 집의 보증금에서 밀린 월세를 빼고 돌려받는다. 사기꾼 집주인은 상속인에게 한 푼도 안 돌려준다. 밀린 돈이 더 크면 빚이다 */
  const pastOf = (gen) => (st().past || []).find((p) => p.gen === gen);
  LU.events.on('estate:open', (e) => {
    try {
      const p = e && pastOf(e.gen);
      if (!p) return;
      const back = p.landlord === 'fraud' ? 0 : p.deposit - p.arrears;
      if (back > 0) {
        e.assets += back;
        e.parts.push({ what: 'deposit', amount: back });
      } else if (p.arrears > p.deposit) e.claims.push({ creditor: 'housing', amount: p.arrears - p.deposit });
      p.deposit = 0;
      p.arrears = back < 0 ? p.arrears : 0;
    } catch (err) {
      console.error('[LU] 상속 재산(주거) 실패', err);
    }
  });
  LU.events.on('estate:paid', (e) => {
    try {
      const p = e && e.creditor === 'housing' && pastOf(e.gen);
      if (p) p.arrears = Math.max(0, p.arrears - Math.round(e.amount || 0));
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });

  /* ---------- 정산: 월세와 계약 (economy 단계) ---------- */
  function payCycle(h, V, ctx) {
    if (h.arrears > 0) h.arrears += Math.max(100, Math.round((h.arrears * RULE.lateFee) / 100) * 100);
    const amount = h.rent + h.fee;
    if (amount <= 0) return;
    if (LU.pay.charge(amount, V, 'rent')) {
      h.run = 0;
      // 밀린 돈도 낼 수 있으면 같이
      if (h.arrears > 0 && LU.pay.charge(h.arrears, V, 'rent')) {
        h.arrears = 0;
        h.evictOn = null;
      }
      return;
    }
    h.arrears += amount;
    h.run += 1;
    if (h.evictOn == null && !h.end) h.evictOn = h.due + graceOf(h.type);
    LU.events.emit('housing:rentLate', { amount: h.arrears });
    ctx.report(h.end ? 'housing.rentMissed' : h.type === 'capsule' ? 'housing.rentMissedCapsule' : 'housing.rentMissedRoom', { amount: money(amount), owed: money(h.arrears), run: h.run }, 'warn');
  }

  function contractEnd(h, V, ctx) {
    const L = LANDLORDS[h.landlord] || LANDLORDS.decent;
    const H = HOMES[h.type];
    const name = LU.t('housing.name.' + h.type);
    if (h.landlord === 'fraud' && h.kind === 'jeonse') {
      h.vanished = true;
      evict(V, 'fraud', ctx);
      return;
    }
    if (LU.rng.random() < L.kickOut) {
      h.notice = today() + RULE.notice;
      h.end = null;
      ctx.report('housing.kickOut', { home: name, date: LU.clock.dateText(h.notice) }, 'warn');
      return;
    }
    // 재개발 노선(housing.rent)이면 갱신 때 그 절반만큼 더 올린다
    const pct = between(L.hike) + Math.max(0, LU.mod.value('housing.rent', 1) - 1) / 2;
    if (h.kind === 'jeonse') {
      const more = nice(h.deposit * pct, 2);
      if (!LU.pay.charge(more, V, 'housing')) {
        h.notice = today() + RULE.notice;
        h.end = null;
        ctx.report('housing.jeonseHikeFail', { home: name, amount: money(more), date: LU.clock.dateText(h.notice) }, 'warn');
        return;
      }
      h.deposit += more;
      ctx.report('housing.renewedJeonse', { home: name, amount: money(more), pct: Math.round(pct * 100) }, pct >= 0.1 ? 'bad' : 'info');
    } else {
      h.rent = nice(h.rent * (1 + pct));
      ctx.report('housing.renewed', { home: name, rent: money(h.rent), pct: Math.round(pct * 100) }, pct >= 0.1 ? 'bad' : 'info');
    }
    h.fee = nice(h.fee * (1 + pct / 2));
    h.end = today() + H.term;
  }

  LU.settle.on('economy', (ctx) => {
    const s = st();
    const V = State.variables;
    s.wages = s.wages.filter((w) => today() - w.day < 28);
    const h = s.home;
    if (!h) return;
    const day = today();
    let n = 0;
    while (s.home === h && h.due <= day && n < 120) {
      n += 1;
      payCycle(h, V, ctx);
      h.due += cycleOf(h.type);
    }
    if (h.end && h.run >= RULE.evictRun) evict(V, 'arrears', ctx);
    else if (!h.end && h.notice == null && h.arrears > 0 && h.evictOn != null && day >= h.evictOn) evict(V, 'arrears', ctx);
    if (s.home !== h) return;
    if (h.notice != null && day >= h.notice) {
      const out = moveOut(V, 'notice');
      ctx.report('housing.noticeOut', { home: LU.t('housing.name.' + h.type), back: money(out.back), kept: money(out.kept) }, 'warn');
      return;
    }
    if (h.end != null && day >= h.end) contractEnd(h, V, ctx);
    sync();
  });

  /* ---------- 정산: 집주인·도둑·날씨 (npc 단계) ---------- */
  const chance = (q, days) => 1 - Math.pow(1 - q, Math.max(1, days));
  const roll = (q, days) => q > 0 && LU.rng.random() < chance(q, days);

  LU.settle.on('npc', (ctx) => {
    const s = st();
    const V = State.variables;
    const h = s.home;
    if (!h) return;
    const H = HOMES[h.type];
    const Z = H.hazards;
    const L = LANDLORDS[h.landlord] || LANDLORDS.decent;
    const name = LU.t('housing.name.' + h.type);
    const days = ctx.days;
    const now = LU.clock.now();
    const month = LU.clock.date(today()).month;

    // 전세 사기: 계약 중에도 집주인이 사라지고 집이 경매로 넘어간다
    if (h.kind === 'jeonse' && L.vanish && roll(L.vanish, days)) {
      h.vanished = true;
      evict(V, 'fraud', ctx);
      return;
    }
    if (Z.fire && roll(Z.fire, days)) {
      LU.game.add('stress', RULE.stressInspect * 3, V);
      LU.events.emit('housing:fire', {});
      evict(V, 'fire', ctx);
      return;
    }
    if (Z.theft && roll(Z.theft * LU.mod.value('housing.theft', 1), days)) {
      const cash = LU.game.get('money', V);
      if (cash >= 500) {
        const take = Math.max(100, Math.round(cash * (0.2 + 0.3 * LU.rng.random())));
        LU.pay.charge(Math.min(take, cash), V, 'theft');
        LU.events.emit('housing:robbed', { amount: take });
        ctx.report('housing.robbed', { home: name, amount: money(take) }, 'warn');
      }
    }
    if (Z.bedbugs && !LU.conditions.has('bedbugs') && roll(Z.bedbugs, days)) {
      LU.conditions.apply('bedbugs', { severity: 1, src: 'housing', until: now + RULE.bedbugDays * 1440 });
      ctx.report('housing.bedbugs', { home: name }, 'warn');
    }
    if (Z.draft && RULE.draftMonths.indexOf(month) >= 0) LU.conditions.apply('drafty', { severity: 1, src: 'housing' });
    else if (LU.conditions.has('drafty')) LU.conditions.remove('drafty');
    if (Z.peep && roll(Z.peep, days)) {
      LU.game.add('stress', RULE.stressPeep, V);
      LU.events.emit('housing:intrusion', { kind: 'peep' });
      ctx.report('housing.peep', {}, 'warn');
    }
    if (Z.flood) {
      const w = LU.game.weather(V);
      const storm = w && ['heavyPrecipitation', 'storm', 'thunderstorm'].indexOf(w.name) >= 0;
      const q = storm ? RULE.floodRain : month === 7 || month === 8 ? RULE.floodSummer : RULE.floodOther;
      if (!LU.conditions.has('flooded') && LU.rng.random() < (storm ? q : chance(q, days))) {
        LU.conditions.apply('flooded', { severity: 1, src: 'housing', until: now + RULE.floodDays * 1440 });
        h.mold = Math.min(1, h.mold + 0.3);
        const bill = nice(RULE.floodRepair * LU.pay.level());
        const paid = !!LU.pay.charge(bill, V, 'housing');
        if (!paid) h.arrears += bill;
        LU.events.emit('housing:flooded', {});
        ctx.report(paid ? 'housing.flooded' : 'housing.floodedOwed', { amount: money(bill) }, 'warn');
      }
    }
    if (Z.mold) h.mold = Math.min(1, h.mold + Z.mold * days);
    if (L.inspect && roll(L.inspect, days)) {
      LU.game.add('stress', RULE.stressInspect, V);
      LU.events.emit('housing:intrusion', { kind: 'landlord' });
      ctx.report('housing.inspect', { home: name }, 'warn');
    }
    if (h.type === 'penthouse' && LU.conditions.has('lonely')) LU.conditions.apply('emptyHouse', { severity: 1, src: 'housing' });
    else if (LU.conditions.has('emptyHouse')) LU.conditions.remove('emptyHouse');
    sync();
  });

  /* ---------- 동작 ---------- */
  const browse = { open: null, leave: false };
  const requires = { [PLACE.lobby]: PLACE.lobbyExit };
  for (const t of ORDER) requires[HOMES[t].street] = HOMES[t].check;

  function realtyOpen(now) {
    return now.weekDay !== 1 && now.hour >= RULE.realtyHours[0] && now.hour < RULE.realtyHours[1];
  }

  function signRows(type, kind, V) {
    const T = terms(type, kind);
    const vars = { deposit: money(T.deposit), rent: money(T.rent), fee: money(T.fee), total: money(T.upfront) };
    const what = kind === 'jeonse' ? 'jeonse' : HOMES[type].term ? 'monthly' : type === 'capsule' ? 'capsule' : 'room';
    const a = { id: 'houseSign', arg: type + ':' + kind, minutes: 60, label: 'housing.sign.' + what, vars };
    const why = blocker(type, kind, V);
    if (why) {
      a.disabled = why;
      if (why === 'housing.screenFail') a.disabledVars = { need: money(HOMES[type].screen * T.monthly) };
    }
    return [{ label: 'housing.terms.' + what, note: true, vars }, a];
  }

  function realtyRows(V) {
    const s = st();
    const out = [];
    const h = s.home;
    out.push({ label: h ? 'housing.realtyNow' : 'housing.realtyOrphan', note: true, vars: h ? { home: LU.t('housing.name.' + h.type) } : {} });
    if (!independent()) out.push({ label: 'housing.realtyStudent', note: true });
    for (const t of ORDER) {
      const H = HOMES[t];
      const open = browse.open === t;
      out.push({ id: 'houseBrowse', arg: t, minutes: 0, label: 'housing.listing', vars: { home: LU.t('housing.name.' + t), street: LU.t('housing.street.' + t), open: open ? '▾' : '▸' } });
      if (!open) continue;
      out.push({ label: 'housing.desc.' + t, note: true });
      out.push(...signRows(t, 'monthly', V));
      if (H.jeonse) out.push(...signRows(t, 'jeonse', V));
    }
    if (h) {
      if (h.arrears > 0) out.push(arrearsRow(h, V));
      if (!browse.leave) out.push({ id: 'houseLeaveAsk', minutes: 0, label: 'housing.leaveAsk' });
      else {
        const early = isEarly(h);
        out.push({ label: early ? 'housing.leaveWarnEarly' : 'housing.leaveWarn', note: true, vars: { penalty: money(penalty(h)) } });
        out.push({ id: 'houseLeave', minutes: 60, label: 'housing.leave' });
        out.push({ id: 'houseLeaveAsk', minutes: 0, label: 'housing.leaveCancel' });
      }
    }
    out.push({ label: 'housing.realtyExit', to: PLACE.lobby, minutes: 2, last: true });
    return out;
  }

  function arrearsRow(h, V) {
    const a = { id: 'housePayArrears', minutes: 5, label: 'housing.payArrears', vars: { amount: money(h.arrears) } };
    if (!LU.pay.canPay(h.arrears, V)) a.disabled = 'econ.notEnough';
    return a;
  }

  function homeRows(V) {
    const s = st();
    const h = s.home;
    if (!h) {
      const street = s.lastStreet || 'Domus Street';
      return [{ label: 'housing.lockedOut', note: true }, { label: 'housing.goOut', to: street, minutes: 1, last: true }];
    }
    const H = HOMES[h.type];
    const out = [{ label: 'housing.bed', to: PLACE.bed, minutes: 0 }];
    const W = WASH[H.wash];
    out.push({ id: 'houseWash', minutes: W.minutes, label: 'housing.wash.' + H.wash });
    out.push({ id: 'houseWater', minutes: 1, label: 'housing.water' });
    for (const c of H.cook) {
      const p = cookPrice(c);
      const a = { id: 'houseCook', arg: c, minutes: COOK[c].minutes, label: 'housing.cook.' + c, vars: { price: money(p) } };
      if (!LU.pay.canPay(p, V)) a.disabled = 'econ.notEnough';
      out.push(a);
    }
    if (h.mold >= RULE.moldShow) {
      const p = LU.pay.price(300);
      out.push({ id: 'houseMold', minutes: 30, label: 'housing.cleanMold', vars: { price: money(p) }, disabled: LU.pay.canPay(p, V) ? null : 'econ.notEnough' });
    }
    if (LU.conditions.has('bedbugs')) {
      const p = LU.pay.price(4000);
      out.push({ id: 'houseBugs', minutes: 60, label: 'housing.fumigate', vars: { price: money(p) }, disabled: LU.pay.canPay(p, V) ? null : 'econ.notEnough' });
    }
    if (h.arrears > 0) out.push(arrearsRow(h, V));
    out.push({ label: 'housing.goOut', to: H.street, minutes: H.walk, last: true });
    return out;
  }

  LU.actions.register({
    ids: ['houseBrowse', 'houseSign', 'houseLeaveAsk', 'houseLeave', 'housePayArrears', 'houseWash', 'houseWater', 'houseCook', 'houseMold', 'houseBugs'],
    requires,
    available(passage, V, now) {
      const s = st();
      if (!s) return [];
      if (passage === PLACE.realty) return realtyRows(V);
      if (passage === PLACE.home) return homeRows(V);
      if (!LU.actions.decent(V)) return [];
      const out = [];
      if (passage === PLACE.lobby) {
        const a = { label: 'housing.realty', to: PLACE.realty, minutes: 2 };
        if (!realtyOpen(now)) a.disabled = 'housing.realtyClosed';
        out.push(a);
      }
      const h = s.home;
      if (h && HOMES[h.type].street === passage) out.push({ label: 'housing.goHome', vars: { home: LU.t('housing.name.' + h.type) }, to: PLACE.home, minutes: HOMES[h.type].walk });
      return out;
    },
    run(id, arg, V, now) {
      const s = st();
      const h = s.home;
      if (id === 'houseBrowse') {
        browse.open = browse.open === arg ? null : arg;
        return null;
      }
      if (id === 'houseSign') {
        const [type, kind] = String(arg).split(':');
        browse.open = null;
        browse.leave = false;
        return sign(type, kind, V);
      }
      if (id === 'houseLeaveAsk') {
        browse.leave = !browse.leave && !!h;
        return null;
      }
      if (id === 'houseLeave') {
        if (!h || !browse.leave) return null;
        browse.leave = false;
        const out = moveOut(V, 'orphanage');
        LU.events.emit('housing:moved', { type: 'orphanage', tier: 0, from: h.type });
        return { key: 'housing.done.leave', vars: { back: money(out.back), kept: money(out.kept + out.early) } };
      }
      if (id === 'housePayArrears') {
        if (!h || !(h.arrears > 0) || !LU.pay.charge(h.arrears, V, 'rent')) return null;
        const paid = h.arrears;
        h.arrears = 0;
        h.run = 0;
        h.evictOn = null;
        sync();
        return { key: 'housing.done.paid', vars: { amount: money(paid) } };
      }
      if (!h) return null;
      const H = HOMES[h.type];
      if (id === 'houseWash') {
        const W = WASH[H.wash];
        const cold = W.cold && LU.rng.random() < W.cold;
        const amount = cold ? Math.round(W.hygiene / 2) : W.hygiene;
        LU.events.emit('food:consumed', { V, hygiene: LU.conditions.has('flooded') ? Math.round(amount * 0.6) : amount });
        return { key: cold ? 'housing.done.washCold' : 'housing.done.wash.' + H.wash };
      }
      if (id === 'houseWater') {
        LU.events.emit('food:consumed', { V, thirst: 700 });
        LU.events.emit('water:tap', { V, home: h.type });
        return { key: 'housing.done.water' + (h.type === 'banjiha' || h.type === 'jjokbang' ? '.bad' : '') };
      }
      if (id === 'houseCook') {
        const C = COOK[arg];
        if (!C || H.cook.indexOf(arg) < 0) return null;
        const p = cookPrice(arg);
        if (!LU.pay.charge(p, V, 'shop')) return null;
        LU.events.emit('food:consumed', Object.assign({ V }, C.food));
        return { key: 'housing.done.cook.' + arg, vars: { price: money(p) } };
      }
      if (id === 'houseMold') {
        const p = LU.pay.price(300);
        if (h.mold < RULE.moldShow || !LU.pay.charge(p, V, 'shop')) return null;
        h.mold = Math.max(0, h.mold - 0.4);
        sync();
        return { key: h.mold >= RULE.moldShow ? 'housing.done.moldSome' : 'housing.done.mold' };
      }
      if (id === 'houseBugs') {
        const p = LU.pay.price(4000);
        if (!LU.conditions.has('bedbugs') || !LU.pay.charge(p, V, 'shop')) return null;
        LU.conditions.remove('bedbugs');
        return { key: 'housing.done.bugs', vars: { price: money(p) } };
      }
      return null;
    },
  });

  // 모드 집도 "집"이다: 원격 근무·연락 같은 집에서 하는 일이 여기서도 된다
  LU.actions.addHome(PLACE.home);

  /* ---------- 패시지에서 쓰는 글 ---------- */
  function placeName() {
    const h = st().home;
    return h ? LU.t('housing.place.' + h.type) : LU.t('housing.place.none');
  }
  function describe() {
    const s = st();
    const h = s.home;
    if (!h) return LU.t('housing.room.none');
    let t = LU.t('housing.room.' + h.type);
    if (LU.conditions.has('flooded')) t += ' ' + LU.t('housing.room.flooded');
    else if (h.mold >= RULE.moldShow) t += ' ' + LU.t('housing.room.mold');
    if (LU.conditions.has('bedbugs')) t += ' ' + LU.t('housing.room.bedbugs');
    if (LU.conditions.has('drafty')) t += ' ' + LU.t('housing.room.drafty');
    if (LU.conditions.has('emptyHouse')) t += ' ' + LU.t('housing.room.empty');
    if (h.arrears > 0) t += ' ' + LU.t('housing.room.arrears');
    if (h.notice != null) t += ' ' + LU.t('housing.room.notice', { date: LU.clock.dateText(h.notice) });
    return t;
  }
  function bedText() {
    const h = st().home;
    return LU.t('housing.bedText.' + (h ? h.type : 'none'));
  }
  function wakeText() {
    const h = st().home;
    return LU.t('housing.wake.' + (h ? h.type : 'none'));
  }

  /* ---------- 생활 창 ---------- */
  LU.panel.add({
    id: 'housing',
    icon: 'house',
    order: 21,
    html(V, esc) {
      const s = st();
      if (!s) return '';
      const h = s.home;
      let out = '<h4>' + esc(LU.t('housing.title')) + '</h4>';
      if (!h) {
        out += '<p>' + esc(LU.t(independent() ? 'housing.panelOrphanFree' : 'housing.panelOrphan')) + '</p>';
        return out;
      }
      const name = LU.t('housing.name.' + h.type) + ' · ' + LU.t('housing.street.' + h.type);
      out += '<p>' + esc(name) + ' · ' + esc(LU.t(h.kind === 'jeonse' ? 'housing.kind.jeonse' : 'housing.kind.monthly')) + '</p>';
      const vars = { rent: money(h.rent), fee: money(h.fee), deposit: money(h.deposit), date: LU.clock.dateText(h.due) };
      out += '<p class="lu-muted">' + esc(LU.t(h.kind === 'jeonse' ? 'housing.panelJeonse' : h.type === 'capsule' ? 'housing.panelCapsule' : 'housing.panelMonthly', vars)) + '</p>';
      if (h.end != null) out += '<p class="lu-muted">' + esc(LU.t('housing.panelEnd', { date: LU.clock.dateText(h.end) })) + '</p>';
      if (h.arrears > 0) out += '<p class="lu-warn">' + esc(LU.t('housing.panelArrears', { amount: money(h.arrears) })) + '</p>';
      if (h.notice != null) out += '<p class="lu-warn">' + esc(LU.t('housing.panelNotice', { date: LU.clock.dateText(h.notice) })) + '</p>';
      if (s.squat) out += '<p class="lu-warn">' + esc(LU.t('housing.panelSquat')) + '</p>';
      return out;
    },
  });

  // 사이드바 줄: 월세가 밀렸거나 나가라는 통보를 받았을 때만
  LU.panel.row({
    id: 'housing',
    icon: 'house',
    order: 25,
    get() {
      const s = st();
      const h = s && s.home;
      if (!h || (!(h.arrears > 0) && h.notice == null)) return null;
      if (h.arrears > 0) {
        const r = h.end ? h.run / RULE.evictRun : 0.5 + 0.5 * Math.min(1, h.run);
        return { label: LU.t('housing.label'), desc: LU.t('housing.rowArrears', { amount: money(h.arrears) }), level: r >= 0.5 ? 6 : 5, fill: Math.min(1, r) };
      }
      return { label: LU.t('housing.label'), desc: LU.t('housing.rowNotice'), level: 4, fill: 0.6 };
    },
  });

  LU.housing = { PLACE, hasHome: () => !!st().home, terms, blocker, sign, moveOut, evict, refundWorst, placeName, describe, bedText, wakeText, sync, independent, _browse: browse, _sys: sys };
})(globalThis.LU);
