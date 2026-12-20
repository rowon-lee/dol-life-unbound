/* 개조와 인간성 (사이버펑크 TRPG 묶음 1·2).
 *
 * 몸에 기계를 넣으면 힘·집중·기분이 오르는 대신 사람다움(인간성 hum 0~100)이 깎이고, 기계 값은 계약으로 몸에 묶인다.
 *   개조     WARE 열넷(ware.js). 등급 GRADE: 싸구려(값 45%, 효과 60%, 1.8배 빨리 닳고 하루에 2%로 그날 멈춤)·보통·고급(값 2.4배, 효과 1.4배(cwTop_<id>),
 *            0.6배로 닳고 인간성 손실 −2). 병원은 보통·고급, 시술소는 싸구려·보통. 뇌 칩·반사 신경 가속기는 신경 포트가, 팔 속 총은 강화 의수가 먼저 있어야 한다.
 *            겉치레 개조는 180일이 지나면 유행이 지나(cwDated) 인상이 깎이고, 정비(새 무늬)로 되돌린다. 팔·다리·눈은 원래 몸을 잘라 내고 넣는다. 잘 돌면 상태 cw_<id>(효과 on),
 *            잠기거나 고장 나면 cwOff_<id>(효과 off). 떼어 내면 잘린 자리가 남는다(limbLost_<자리>). 기본 의수·의족·의안(BASIC)이 메우기만 한다.
 *   인간성   넣을 때마다 주사위를 굴려 깎인다(암시장은 한 번 더). 넣은 개조마다 최대치(cap)가 3씩 영영 줄고,
 *            상담(psych:therapy)과 연인·배우자만 최대치까지 되돌린다.
 *            70 밑 hollow(기분·인상), 50 밑이면 7일마다 사람들 친밀도가 깎이고(cyber:cold → 사람),
 *            30 밑이면 날마다 확률로 발작(cyber:episode → 위기 점수): 거리에서 사람을 때림(폭행 수치·기소), 기억 없이 다른 곳에서 깸(지갑),
 *            집 물건을 부숨. 0에 닿으면 법원 명령으로 무기 개조(팔·반사 신경)를 떼어 낸다(cyber:lost).
 *            20 밑에서 거리 발작이면 개조 이상 대응반이 온다: 힘(body:power)으로 따돌릴 확률을 굴려, 잡히면 뼈가 부러지고 무기 개조를 그 자리에서 뜯기며
 *            기소(cyber_psycho), 따돌리면 30일 쫓김(cwHunted: law.heat, 날마다 8%로 다시 옴) + 폭행 수치.
 *   값       병원(Hospital Foyer, 평일 9~18시, 심리 평가 인간성 50 이상, 반사 신경 가속기는 안 판다):
 *              일시불 / 구독(계약금 10%, 28일마다 24번, 총 1.35배, 해마다 40%로 약관이 바뀌어 15% 오름(세 번까지)) /
 *              회사 지원(직장이 내고 3년 근속, 그 전에 그만두거나 잘리면 남은 몫을 회사가 소송, 파업하는 동안 원격으로 꺼짐).
 *            구독료가 두 번 밀리면 원격 잠금(cyber:locked), 잠긴 채 56일이면 회수(cyber:repossessed: 떼어 가고 남은 돈 소송 → 은행 점수).
 *            도둑맞거나 떼어 가도 계약은 남아 돈이 나간다. 파산하면 담보라 회수된다. 이름을 바꾸면 계약자가 사라져 바로 잠긴다.
 *            암시장(LU Backroom, 21~4시, 현금, 35%): 무엇이든 넣지만 등록이 없다(무기 개조는 검문 수색에서 불법 개조 기소),
 *              감염, 조악한 부품(반쯤 닳은 채), 두 배 빨리 닳음, 펌웨어가 풀려 있어 몸값 요구(3일 안에 안 내면 그 개조가 망가짐).
 *   닳음     wear 0~1(개조마다 날수, 죽지 않는 몸은 세 배). 다 닳으면 고장(cwOff). 병원(등록 개조)·시술소에서 정비.
 *   밤 강도  밤에 강도를 당하면(city:mugged) 6%로 팔·다리·눈 개조를 뜯어 간다(cyber:ripped).
 *   등록     병원 개조는 위치 기록이 경찰에 넘어간다(cwTracked: law.heat). 무기 개조가 등록 없이 들어 있으면 cwUnreg(채용).
 * 다른 시스템과는 상태·보정치·이벤트로만 엮인다:
 *   보정치  body.power(힘), police.flee(경찰 따돌리기) 등 개조 효과
 *   보내는 것 cyber:installed { id, src, plan, lost }, cyber:surgery { id, src, infect }, cyber:locked { id, why }, cyber:repossessed { id, owed },
 *            cyber:ripped { id }, cyber:removed { id, why }, cyber:episode { kind, severe }, cyber:cold { amount }, cyber:lost,
 *            cyber:ransom { id, amount }, cyber:fine { amount, why }, cyber:charge { why }, cyber:sued { creditor, amount }, news:item, body:hurt, law:crime
 *   받는 것 psych:therapy, job:quit|fired|retired, job:struck, job:strikeWon|strikeLost, identity:changed, debt:tally, debt:discharged,
 *           item:search(질의), city:mugged */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const D = () => LU.cyberData;
  const R = () => LU.cyberData.RULE;
  const st = () => LU.state.sys('cyber');
  const today = () => LU.state.core().day;
  const money = (p) => LU.game.money(p);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const r2 = (x) => Math.round(x * 100) / 100;
  const has = (id) => LU.conditions.has(id);

  function rand() {
    if (LU.cyber && LU.cyber.rand) return LU.cyber.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x2f6b3c1d) >>> 0;
    return LU.rng._next(s);
  }
  function vars(V) {
    return V || (typeof State !== 'undefined' && State.variables ? State.variables : null);
  }
  function roll(d) {
    let t = d[2] || 0;
    for (let i = 0; i < d[0]; i++) t += 1 + Math.floor(rand() * d[1]);
    return t;
  }

  /* ---------- 상태 정의 ---------- */
  const WARE = LU.cyberData.WARE;
  const GRADE = LU.cyberData.GRADE;
  for (const id of Object.keys(WARE)) {
    LU.conditions.define({ id: 'cw_' + id, effects: WARE[id].on });
    LU.conditions.define({ id: 'cwOff_' + id, effects: WARE[id].off });
    // 고급: 효과를 0.4배 더 (mul은 1에서 떨어진 만큼)
    const ex = GRADE.top.extra;
    LU.conditions.define({
      id: 'cwTop_' + id,
      hidden: true,
      effects: WARE[id].on.map((e) => (e.mul != null ? { stat: e.stat, mul: 1 + (e.mul - 1) * ex } : { stat: e.stat, add: e.add * ex })),
    });
  }
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });
  LU.conditions.define({ id: 'limbLost_arm', effects: [M('body.labour', 0.4), M('body.workPerf', 0.8), M('body.strength', 0.6), M('social.impression', 0.9), A('mind.mood', -8)] });
  LU.conditions.define({ id: 'limbLost_legs', effects: [M('body.labour', 0.3), A('police.flee', -0.3), M('body.workPerf', 0.8), A('mind.mood', -10)] });
  LU.conditions.define({ id: 'limbLost_eye', effects: [M('body.workPerf', 0.88), M('mind.focus', 0.9), A('mind.mood', -4)] });
  LU.conditions.define({ id: 'cwBasic', effects: [M('social.impression', 0.95), M('body.workPerf', 0.95)] });
  LU.conditions.define({ id: 'phantom', effects: [M('mind.focus', 0.9), A('mind.stressPerHour', 3), A('body.painFloor', 10)] });
  LU.conditions.define({ id: 'hollow', effects: [A('mind.mood', -8), M('social.impression', 0.8), A('career.review', -4)] });
  LU.conditions.define({ id: 'cwRansom', effects: [A('mind.mood', -6), A('mind.stressPerHour', 5)] });
  LU.conditions.define({ id: 'cwCorp', effects: [A('career.review', R().corp.review), A('mind.stressPerHour', 2)] });
  LU.conditions.define({ id: 'cwTracked', hidden: true, effects: [M('law.heat', 1.1)] });
  LU.conditions.define({ id: 'cwUnreg', hidden: true, effects: [A('career.hire', -0.1)] });
  LU.conditions.define({ id: 'cwDated', effects: [M('social.impression', 0.9), A('mind.mood', -2)] });
  LU.conditions.define({ id: 'cwHunted', effects: [M('law.heat', R().squad.heat), A('mind.stressPerHour', 6), A('mind.mood', -6)] });
  LU.conditions.define({ id: 'cwBackroom', hidden: true, effects: [] }); // 부두 뒷골목 시술소를 들었다(영생 시스템이 머 거리 링크를 보여 준다)

  function fresh() {
    return {
      rng: null, // 자기 씨앗: 처음 굴릴 때 잡는다(다른 시스템 난수 순서를 안 건드림)
      hum: 100,
      cap: 100,
      low: 100, // 가장 낮았던 인간성
      ware: {}, // id → { tier, grade, src, plan, price, since, styled, wear, broke, glitch, reg, jail, bond, strike }
      subs: [], // 구독 계약 { id, fee, left, owe, next, lockAt, raiseAt, raises, orphan }
      lost: {}, // 잘린 자리 → 날
      ransom: null, // { id, due, amount }
      coldAt: null,
      episodes: 0,
      ordered: 0, // 법원 명령으로 떼어 낸 횟수
      seen: false, // 병원 센터에 가 봤다
      hunted: null, // 개조 이상 대응반이 쫓는 마지막 날
      squads: 0,
    };
  }

  /* ---------- 값 ---------- */
  const isBasic = (id) => id.indexOf('basic_') === 0;
  const slotOf = (id) => (isBasic(id) ? id.slice(6) : id);
  const gradeOf = (x) => (x && GRADE[x.grade] ? x.grade : 'std');
  const okGrade = (src, g) => R().grades[src === 'black' ? 'black' : 'hospital'].indexOf(g) >= 0;
  function priceOf(id, src, grade) {
    const base = isBasic(id) ? D().BASIC[slotOf(id)].price : WARE[id].price * GRADE[grade || 'std'].price;
    const mul = src === 'black' ? (isBasic(id) ? R().black.basicMul : R().black.mul) : 1;
    return Math.round(LU.pay.price(base * mul) / 1000) * 1000; // £10 단위
  }
  function feeOf(id, grade) {
    const S = R().sub;
    return Math.round((priceOf(id, 'hospital', grade) * S.mul) / S.n / 100) * 100; // £1 단위
  }
  function downOf(id, grade) {
    return Math.round((priceOf(id, 'hospital', grade) * R().sub.down) / 100) * 100;
  }
  function servicePrice(id) {
    const x = st().ware[id];
    if (!x) return 0;
    return Math.round(LU.pay.price(WARE[id].price * GRADE[gradeOf(x)].price * (x.reg ? R().hospital.serviceMul : R().black.serviceMul) * LU.mod.value('tech.repair', 1)) / 100) * 100;
  }
  /** 겉치레 개조가 유행이 지났나 */
  function dated(id) {
    const x = st().ware[id];
    if (!x || id !== 'glow' || x.tier !== 'full') return false;
    return today() - (x.styled != null ? x.styled : x.since) > R().dated.days;
  }
  /** 직장(직위 상태 pos_<직업>) */
  function jobField() {
    const c = LU.conditions.all().find((x) => x.id.indexOf('pos_') === 0);
    return c ? c.id.slice(4) : null;
  }
  const adult = () => has('graduate') || has('dropout');
  const fullCount = () => Object.keys(st().ware).filter((k) => st().ware[k].tier === 'full').length;
  const subOf = (id) => st().subs.find((c) => c.id === id && !c.gone && !c.ghost);
  /** 구독 계약에 남은 돈(밀린 돈 + 남은 회차) */
  const debtOf = (c) => c.owe + c.left * c.fee;

  /** 넣을 수 없는 까닭(없으면 null). tier: full | basic. id는 개조 id 또는 basic 자리(arm·legs·eye). grade 없으면 보통 */
  function blocked(id, src, plan, V, grade) {
    const s = st();
    if (!s) return 'cyber.why.none';
    if (!adult()) return 'cyber.why.student';
    if (plan === 'basic') {
      if (!s.lost[id]) return 'cyber.why.noStump';
      return null;
    }
    const W = WARE[id];
    if (!W) return 'cyber.why.none';
    const x = s.ware[id];
    if (x && x.tier === 'full') return 'cyber.why.have';
    if (!okGrade(src, grade || 'std')) return 'cyber.why.grade';
    if (W.needs && !(s.ware[W.needs] && s.ware[W.needs].tier === 'full')) return 'cyber.why.need.' + W.needs;
    if (src === 'hospital') {
      if (!W.legal) return 'cyber.why.illegal';
      if (s.hum < R().evalMin) return 'cyber.why.eval';
      if (plan === 'corp' && !jobField()) return 'cyber.why.noJob';
      if (plan === 'corp' && s.ware && Object.values(s.ware).some((w) => w.bond)) return 'cyber.why.oneCorp';
      if (plan === 'sub' && has('bankrupt')) return 'cyber.why.bankrupt';
    }
    return null;
  }

  /* ---------- 인간성 ---------- */
  function lose(n) {
    const s = st();
    s.hum = r2(Math.max(0, s.hum - n));
    s.low = Math.min(s.low, s.hum);
  }
  function gain(n) {
    const s = st();
    if (!(n > 0)) return 0;
    const before = s.hum;
    s.hum = r2(Math.min(s.cap, s.hum + n));
    return r2(s.hum - before);
  }

  /* ---------- 넣기 ---------- */
  /** 넣는다. opts { src: hospital|black, plan: cash|sub|corp|basic, grade: cheap|std|top }. 돈은 여기서 낸다. 결과 { lost, infect, junk, paid } 또는 null */
  function install(id, opts, V) {
    V = vars(V);
    const s = st();
    const src = opts.src === 'black' ? 'black' : 'hospital';
    const plan = opts.plan || 'cash';
    const basic = plan === 'basic';
    const grade = basic ? 'std' : opts.grade || 'std';
    if (blocked(id, src, plan, V, grade)) return null;
    const key = basic ? 'basic_' + id : id;
    // 돈
    let paid = 0;
    if (opts.free) {
      paid = 0; // 패거리가 공짜로 넣어 준다(gang:gift)
    } else if (src === 'black') {
      paid = priceOf(key, 'black', grade);
      if ((LU.game.get('money', V) || 0) < paid) return null;
      LU.game.add('money', -paid, V);
    } else if (plan === 'cash' || basic) {
      paid = priceOf(key, 'hospital', grade);
      if (!LU.pay.charge(paid, V, 'medical')) return null;
    } else if (plan === 'sub') {
      paid = downOf(id, grade);
      if (!LU.pay.charge(paid, V, 'medical')) return null;
    }
    const slot = basic ? id : WARE[id].slot;
    // 같은 자리에 있던 기본 의수 등은 빼낸다
    if (!basic && s.ware[id] && s.ware[id].tier === 'basic') delete s.ware[id];
    const x = { tier: basic ? 'basic' : 'full', grade, src, plan: basic ? 'cash' : plan, price: priceOf(key, 'hospital', grade), since: today(), wear: 0, broke: false, reg: src === 'hospital', jail: src === 'black', bond: null, strike: false };
    const out = { lost: 0, infect: false, junk: false, paid };
    if (src === 'black' && !basic && rand() < R().black.junk) {
      x.wear = R().black.junkWear;
      out.junk = true;
    }
    if (plan === 'sub') {
      const S = R().sub;
      s.subs.push({ id, fee: feeOf(id, grade), left: S.n, owe: 0, next: today() + S.every, lockAt: null, raiseAt: today() + S.raise.every, raises: 0, orphan: false });
      x.plan = 'sub';
    }
    if (plan === 'corp') x.bond = { field: jobField(), until: today() + R().corp.bond, share: x.price };
    s.ware[id] = x;
    if (s.lost[slot]) delete s.lost[slot];
    // 인간성
    let n = roll(basic ? D().BASIC[id].hum : WARE[id].hum);
    if (src === 'black') n += roll(R().black.extraHum);
    if (!basic) n = Math.max(1, n + GRADE[grade].hum);
    s.cap = Math.max(0, s.cap - (basic ? R().cap.basic : R().cap.full));
    lose(n);
    out.lost = n;
    out.infect = rand() < (src === 'black' ? R().black.infect : R().hospital.infect);
    sync();
    LU.events.emit('cyber:installed', { id, src, plan, lost: n, basic, grade });
    LU.events.emit('cyber:surgery', { id, src, infect: out.infect });
    return out;
  }

  /** 떼어 낸다. why: repo | ripped | court | ransom | bankrupt | strip(개조 거부 공동체). 잘린 자리가 남는다(팔·다리·눈) */
  function remove(id, why) {
    const s = st();
    const x = s.ware[id];
    if (!x) return false;
    delete s.ware[id];
    const slot = WARE[id] ? WARE[id].slot : id;
    if (slot === 'arm' || slot === 'legs' || slot === 'eye') s.lost[slot] = today();
    if (x.tier === 'full') LU.conditions.apply('phantom', { severity: 1, until: LU.clock.now() + 120 * DAY, src: 'cyber' });
    if (s.ransom && s.ransom.id === id) s.ransom = null;
    // 몸에서 빠져도 계약은 남는다(회수는 bill이 계약을 닫는다)
    for (const c of s.subs) if (c.id === id && !c.gone) c.ghost = true;
    sync();
    LU.events.emit('body:hurt', { kinds: R().hurtOnRemove, src: 'cyber' });
    LU.events.emit('cyber:removed', { id, why });
    // 팔 속 총은 의수 안에 있다: 의수가 빠지면 같이 빠진다
    if (id === 'arm' && s.ware.gun) remove('gun', why);
    return true;
  }

  /* ---------- 구독 ---------- */
  function lock(c, why) {
    if (c.lockAt != null) return;
    c.lockAt = today();
    sync();
    LU.events.emit('cyber:locked', { id: c.id, why });
  }
  /** 밀린 구독료를 낸다 → 풀린다. 이름이 바뀐 계약(orphan)은 받지 않는다 */
  const anySub = (id) => st().subs.find((c) => c.id === id && !c.gone && !c.ghost) || st().subs.find((c) => c.id === id && !c.gone);
  function payArrears(id, V) {
    const c = anySub(id);
    if (!c || !(c.owe > 0) || c.orphan) return null;
    const amt = c.owe;
    if (!LU.pay.charge(amt, vars(V), 'medical')) return null;
    c.owe = 0;
    c.lockAt = null;
    sync();
    return amt;
  }
  /** 계약을 끝까지 다 갚는다(일시 상환) */
  function payOff(id, V) {
    const c = anySub(id);
    if (!c || c.orphan) return null;
    const amt = debtOf(c);
    if (!LU.pay.charge(amt, vars(V), 'medical')) return null;
    c.owe = 0;
    c.left = 0;
    c.lockAt = null;
    closeSub(c);
    return amt;
  }
  function closeSub(c) {
    c.gone = true;
    const x = st().ware[c.id];
    if (!c.ghost && x && x.plan === 'sub') x.plan = 'own';
    st().subs = st().subs.filter((y) => !y.gone);
    sync();
  }

  function bill(ctx, V) {
    const s = st();
    const S = R().sub;
    const d = today();
    for (const c of s.subs.slice()) {
      // 약관 변경
      while (c.raiseAt <= d && c.left > 0) {
        c.raiseAt += S.raise.every;
        if (c.raises < S.raise.max && rand() < S.raise.odds) {
          c.raises++;
          c.fee = Math.round((c.fee * (1 + S.raise.by)) / 100) * 100;
          ctx.report('cyber.report.raise', { ware: LU.t('cyber.ware.' + c.id), fee: money(c.fee) }, 'warn');
        }
      }
      // 회차
      let due = 0;
      while (c.next <= d && c.left > 0) {
        c.next += S.every;
        c.left--;
        c.owe += c.fee;
        due++;
      }
      if (due > 0 && !c.orphan && c.owe > 0) {
        if (LU.pay.charge(c.owe, V, 'medical')) {
          c.owe = 0;
          if (c.lockAt != null) c.lockAt = null;
        }
      }
      if (c.owe >= S.lockAt * c.fee && c.lockAt == null) {
        lock(c, 'late');
        if (!c.ghost && s.ware[c.id]) ctx.report('cyber.report.locked', { ware: LU.t('cyber.ware.' + c.id), amount: money(c.owe) }, 'bad');
      } else if (due > 0 && c.owe > 0) ctx.report('cyber.report.late', { ware: LU.t('cyber.ware.' + c.id), amount: money(c.owe) }, 'warn');
      // 회수
      if (c.lockAt != null && d - c.lockAt >= S.repoDays) {
        const owed = Math.round(c.owe + c.left * c.fee * 0.5);
        const had = !c.ghost && !!s.ware[c.id];
        if (had) remove(c.id, 'repo');
        c.gone = true;
        if (owed > 0) LU.events.emit('cyber:sued', { creditor: 'cyberCorp', amount: owed });
        LU.events.emit('cyber:repossessed', { id: c.id, owed, had });
        ctx.report(had ? 'cyber.report.repo' : 'cyber.report.repoGhost', { ware: LU.t('cyber.ware.' + c.id), amount: money(owed) }, 'bad');
        continue;
      }
      if (c.left <= 0 && c.owe <= 0) {
        closeSub(c);
        ctx.report('cyber.report.paidOff', { ware: LU.t('cyber.ware.' + c.id) }, 'good');
      }
    }
    s.subs = s.subs.filter((c) => !c.gone);
  }

  /* ---------- 정비 ---------- */
  function service(id, src, V) {
    V = vars(V);
    const x = st().ware[id];
    if (!x || x.tier !== 'full' || x.bricked) return null;
    if (src === 'hospital' && !x.reg) return null;
    const p = servicePrice(id);
    if (src === 'black') {
      if ((LU.game.get('money', V) || 0) < p) return null;
      LU.game.add('money', -p, V);
    } else if (!LU.pay.charge(p, V, 'medical')) return null;
    x.wear = 0;
    x.broke = false;
    if (id === 'glow') x.styled = today();
    sync();
    return p;
  }

  /* ---------- 몸값 요구 ---------- */
  function payRansom(V) {
    const s = st();
    const r = s.ransom;
    if (!r) return null;
    if (!LU.pay.charge(r.amount, vars(V), 'cyber')) return null;
    const again = rand() < R().ransom.again;
    s.ransom = again ? { id: r.id, due: today() + R().ransom.days, amount: Math.round(r.amount * 1.5) } : null;
    sync();
    return { paid: r.amount, again };
  }

  /* ---------- 상태 맞추기 ---------- */
  function working(id) {
    const s = st();
    const x = s.ware[id];
    if (!x || x.tier !== 'full') return false;
    if (x.broke || x.strike || x.glitch === today()) return false;
    const c = subOf(id);
    return !(c && c.lockAt != null);
  }
  function sync() {
    const s = st();
    if (!s) return;
    for (const id of Object.keys(WARE)) {
      const x = s.ware[id];
      const on = x && x.tier === 'full' && working(id);
      const off = x && x.tier === 'full' && !on;
      const g = on ? gradeOf(x) : null;
      if (on) LU.conditions.apply('cw_' + id, { severity: GRADE[g].sev, src: 'cyber' });
      else if (has('cw_' + id)) LU.conditions.remove('cw_' + id);
      if (on && g === 'top') LU.conditions.apply('cwTop_' + id, { severity: 1, src: 'cyber' });
      else if (has('cwTop_' + id)) LU.conditions.remove('cwTop_' + id);
      if (off) LU.conditions.apply('cwOff_' + id, { severity: 1, src: 'cyber' });
      else if (has('cwOff_' + id)) LU.conditions.remove('cwOff_' + id);
    }
    for (const slot of ['arm', 'legs', 'eye']) {
      if (s.lost[slot] != null) LU.conditions.apply('limbLost_' + slot, { severity: 1, src: 'cyber' });
      else if (has('limbLost_' + slot)) LU.conditions.remove('limbLost_' + slot);
    }
    const ids = Object.keys(s.ware);
    const basics = ids.filter((k) => s.ware[k].tier === 'basic').length;
    if (basics) LU.conditions.apply('cwBasic', { severity: clamp(basics / 2, 0.5, 1), src: 'cyber' });
    else if (has('cwBasic')) LU.conditions.remove('cwBasic');
    const H = R().hum;
    if (s.hum < H.hollow) LU.conditions.apply('hollow', { severity: clamp((H.hollow - s.hum) / H.hollow, 0.15, 1), src: 'cyber' });
    else if (has('hollow')) LU.conditions.remove('hollow');
    if (s.ransom) LU.conditions.apply('cwRansom', { severity: 1, src: 'cyber' });
    else if (has('cwRansom')) LU.conditions.remove('cwRansom');
    const corp = ids.some((k) => s.ware[k].bond);
    if (corp) LU.conditions.apply('cwCorp', { severity: 1, src: 'cyber' });
    else if (has('cwCorp')) LU.conditions.remove('cwCorp');
    const tracked = ids.some((k) => s.ware[k].reg && s.ware[k].tier === 'full');
    if (tracked) LU.conditions.apply('cwTracked', { severity: 1, src: 'cyber' });
    else if (has('cwTracked')) LU.conditions.remove('cwTracked');
    const unreg = ids.some((k) => s.ware[k].tier === 'full' && !s.ware[k].reg && WARE[k].weapon);
    if (unreg) LU.conditions.apply('cwUnreg', { severity: 1, src: 'cyber' });
    else if (has('cwUnreg')) LU.conditions.remove('cwUnreg');
    if (dated('glow')) LU.conditions.apply('cwDated', { severity: 1, src: 'cyber' });
    else if (has('cwDated')) LU.conditions.remove('cwDated');
    if (s.hunted != null && s.hunted >= today()) LU.conditions.apply('cwHunted', { severity: 1, src: 'cyber' });
    else if (has('cwHunted')) LU.conditions.remove('cwHunted');
    if ((ids.length || s.seen) && !has('cwBackroom')) LU.conditions.apply('cwBackroom', { severity: 1, src: 'cyber' });
  }

  /* ---------- 발작 ---------- */
  function pickKind() {
    const K = R().episode.kinds;
    let x = rand();
    for (const [k, w] of K) {
      x -= w;
      if (x < 0) return k;
    }
    return K[K.length - 1][0];
  }
  function episode(ctx, V, kind) {
    const s = st();
    const E = R().episode;
    kind = kind || pickKind();
    s.episodes++;
    LU.game.add('stress', E.stress, V);
    LU.game.add('trauma', E.trauma, V);
    let amount = 0;
    let charged = false;
    if (kind === 'street') {
      LU.events.emit('law:crime', { crime: 'assault', pts: E.assault, V });
      if (s.hum < R().squad.at) {
        LU.events.emit('cyber:episode', { kind, severe: true });
        squad(ctx, V, true);
        return;
      }
      if (rand() < E.charge) {
        charged = true;
        LU.events.emit('cyber:charge', { why: 'cyber_assault' });
      }
      LU.events.emit('news:item', { key: 'news.cyber.episode', vars: {}, w: 2 });
    } else if (kind === 'blank') {
      const cash = LU.game.get('money', V) || 0;
      if (cash > 0) amount = LU.pay.lose(Math.round(cash * (E.blankTake[0] + rand() * (E.blankTake[1] - E.blankTake[0]))), V, 'cyber');
    }
    LU.events.emit('cyber:episode', { kind, severe: false });
    ctx.report('cyber.report.episode.' + kind + (charged ? 'Charged' : ''), { amount: money(amount) }, 'bad');
  }
  /** 개조 이상 대응반. first: 발작 현장(따돌릴 수 있다), 아니면 쫓기다 다시 걸림 */
  function squad(ctx, V, first) {
    const s = st();
    const Q = R().squad;
    s.squads++;
    const q = { V, fight: true }; // 대응반과는 무기로도 맞선다
    LU.events.emit('body:power', q);
    const power = q.power || 0;
    const esc = 1 / (1 + Math.exp(-(power - Q.power) / Q.spread));
    if (rand() < esc) {
      s.hunted = today() + Q.huntDays;
      LU.events.emit('law:crime', { crime: 'resisting', pts: Q.escapePts, V });
      LU.events.emit('news:item', { key: 'news.cyber.squadEscaped', vars: {}, w: 3 });
      LU.events.emit('cyber:squad', { caught: false });
      ctx.report(first ? 'cyber.report.squadEscaped' : 'cyber.report.squadAgainEscaped', { days: Q.huntDays }, 'bad');
      sync();
      return false;
    }
    s.hunted = null;
    const gone = [];
    for (const id of Object.keys(s.ware)) if (s.ware[id] && WARE[id] && WARE[id].weapon && s.ware[id].tier === 'full') if (remove(id, 'squad')) gone.push(LU.t('cyber.ware.' + id));
    LU.events.emit('city:assaulted', { kinds: Q.kinds, src: 'cyber' });
    LU.events.emit('cyber:charge', { why: 'cyber_psycho' });
    LU.events.emit('news:item', { key: 'news.cyber.squad', vars: {}, w: 3 });
    LU.events.emit('cyber:squad', { caught: true });
    ctx.report(gone.length ? 'cyber.report.squad' : 'cyber.report.squadNone', { ware: gone.join(', ') }, 'bad');
    sync();
    return true;
  }

  function courtOrder(ctx) {
    const s = st();
    s.ordered++;
    const gone = [];
    for (const id of Object.keys(s.ware)) if (WARE[id] && WARE[id].weapon && s.ware[id].tier === 'full') if (remove(id, 'court')) gone.push(LU.t('cyber.ware.' + id));
    s.hum = R().hum.floor;
    LU.events.emit('cyber:episode', { kind: 'lost', severe: true });
    LU.events.emit('cyber:lost', {});
    LU.events.emit('news:item', { key: 'news.cyber.lost', vars: {}, w: 3 });
    ctx.report(gone.length ? 'cyber.report.court' : 'cyber.report.courtNone', { ware: gone.join(', ') }, 'bad');
  }

  LU.registerSystem({ id: 'cyber', init: fresh });

  /* ---------- 정산 ---------- */
  const paused = () => has('inLab');
  // body: 닳음·인간성 회복
  LU.settle.on('body', (ctx) => {
    const s = st();
    if (!s || paused()) return;
    const undying = has('undying');
    for (const id of Object.keys(s.ware)) {
      const x = s.ware[id];
      if (x.tier !== 'full' || x.broke) continue;
      const mul = (x.src === 'black' ? R().black.wearMul : 1) * (undying ? R().undyingWear : 1) * GRADE[gradeOf(x)].wear;
      const before = x.wear;
      x.wear = r2(Math.min(1, x.wear + (ctx.days * mul) / WARE[id].wear));
      if (x.wear >= 1) {
        x.broke = true;
        ctx.report('cyber.report.broke', { ware: LU.t('cyber.ware.' + id) }, 'bad');
        LU.events.emit('cyber:locked', { id, why: 'broke' });
      } else if (before < 0.8 && x.wear >= 0.8) ctx.report('cyber.report.worn', { ware: LU.t('cyber.ware.' + id), pct: Math.round(x.wear * 100) }, 'warn');
    }
    if (has('married') || has('inLove')) gain(R().hum.partner * ctx.days);
    sync();
  });
  // npc: 발작·몸값 요구·사람들과 멀어짐
  LU.settle.on('npc', (ctx) => {
    const s = st();
    if (!s || paused()) return;
    const V = vars();
    const H = R().hum;
    const d = today();
    // 멀어짐
    if (s.hum < H.cold) {
      if (s.coldAt == null) s.coldAt = d;
      const weeks = Math.floor((d - s.coldAt) / 7);
      if (weeks > 0) {
        s.coldAt += weeks * 7;
        const per = H.cold7[0] + (H.cold7[1] - H.cold7[0]) * clamp((H.cold - s.hum) / H.cold, 0, 1);
        LU.events.emit('cyber:cold', { amount: Math.round(per * Math.min(weeks, 4)) });
        ctx.report('cyber.report.cold', null, 'warn');
      }
    } else s.coldAt = null;
    // 싸구려 부품: 그날 멈춤
    for (const id of Object.keys(s.ware)) {
      const x = s.ware[id];
      const gl = GRADE[gradeOf(x)].glitch;
      if (x.tier !== 'full' || !gl || x.broke) continue;
      if (rand() < 1 - Math.pow(1 - gl, Math.min(ctx.days, 30))) {
        x.glitch = d;
        ctx.report('cyber.report.glitch', { ware: LU.t('cyber.ware.' + id) }, 'warn');
      }
    }
    // 대응반에 쫓기는 중
    if (s.hunted != null) {
      if (s.hunted < d) {
        s.hunted = null;
        ctx.report('cyber.report.huntOver', null, 'good');
      } else if (V && rand() < 1 - Math.pow(1 - R().squad.again, Math.min(ctx.days, 30))) squad(ctx, V, false);
    }
    // 0에 닿음
    if (s.hum <= 0) {
      courtOrder(ctx);
    } else if (s.hum < H.episode && V) {
      const reflex = s.ware.reflex && working('reflex') ? 1 + H.reflexMul : 1;
      const p = Math.min(0.9, H.episodeOdds * ((H.episode - s.hum) / H.episode) * reflex);
      if (rand() < 1 - Math.pow(1 - p, Math.min(ctx.days, 14))) episode(ctx, V);
    }
    // 몸값 요구
    if (s.ransom && d > s.ransom.due) {
      const id = s.ransom.id;
      s.ransom = null;
      if (s.ware[id]) {
        s.ware[id].broke = true;
        s.ware[id].bricked = true;
        ctx.report('cyber.report.bricked', { ware: LU.t('cyber.ware.' + id) }, 'bad');
        LU.events.emit('cyber:locked', { id, why: 'ransom' });
      }
    } else if (!s.ransom) {
      const jail = Object.keys(s.ware).filter((k) => s.ware[k].jail && s.ware[k].tier === 'full' && !s.ware[k].bricked);
      if (jail.length && !has('noPhone') && rand() < 1 - Math.pow(1 - R().ransom.odds * jail.length, ctx.days)) {
        const id = jail[Math.floor(rand() * jail.length)];
        s.ransom = { id, due: d + R().ransom.days, amount: LU.pay.price(R().ransom.amount) };
        LU.events.emit('cyber:ransom', { id, amount: s.ransom.amount });
        ctx.report('cyber.report.ransom', { ware: LU.t('cyber.ware.' + id), amount: money(s.ransom.amount), days: R().ransom.days }, 'bad');
      }
    }
    sync();
  });
  // economy: 구독료
  LU.settle.on('economy', (ctx) => {
    const s = st();
    if (!s || !s.subs.length) return;
    bill(ctx, vars());
    sync();
  });

  /* ---------- 다른 시스템에서 ---------- */
  const safe = (f) => (e) => {
    try {
      if (!st()) return;
      f(e);
    } catch (err) {
      console.error('[LU] 개조 처리 실패', err);
    }
  };
  // 상담이 줄인 우울증 날수만큼 인간성이 돌아온다
  LU.events.on('psych:therapy', safe((e) => {
    const n = e && e.days > 0 ? e.days * R().hum.therapy : 2;
    gain(n);
    sync();
  }));
  // 회사 지원 개조: 3년 안에 그 직장을 떠나면 남은 몫을 회사가 청구한다
  for (const ev of ['job:quit', 'job:fired', 'job:retired']) {
    LU.events.on(ev, safe((e) => {
      const s = st();
      for (const id of Object.keys(s.ware)) {
        const x = s.ware[id];
        if (!x.bond || (e && e.field && x.bond.field !== e.field)) continue;
        const left = x.bond.until - today();
        const owed = left > 0 && ev !== 'job:retired' ? Math.round((x.bond.share * left) / R().corp.bond) : 0;
        x.bond = null;
        x.strike = false;
        x.plan = 'own';
        if (owed > 0) LU.events.emit('cyber:sued', { creditor: 'employer', amount: owed });
      }
      sync();
    }));
  }
  // 파업하는 동안 회사가 회사 지원 개조를 원격으로 끈다
  LU.events.on('job:struck', safe((e) => {
    const s = st();
    for (const id of Object.keys(s.ware)) {
      const x = s.ware[id];
      if (x.bond && (!e || !e.field || x.bond.field === e.field)) x.strike = true;
    }
    sync();
  }));
  for (const ev of ['job:strikeWon', 'job:strikeLost']) {
    LU.events.on(ev, safe(() => {
      for (const x of Object.values(st().ware)) x.strike = false;
      sync();
    }));
  }
  // 이름을 바꿨다: 구독 계약자가 사라져 바로 잠기고, 일련번호로 회수팀이 찾아온다
  LU.events.on('identity:changed', safe(() => {
    for (const c of st().subs) {
      c.orphan = true;
      c.owe += c.fee;
      if (c.lockAt == null) lock(c, 'name');
    }
    st().ransom = null;
    sync();
  }));
  // 파산: 구독 개조는 담보라서 남은 계약이 빚에 들어가고, 면책되면 떼어 간다
  LU.events.on('debt:tally', safe((q) => {
    const total = st().subs.reduce((a, c) => a + debtOf(c), 0);
    if (q && total > 0) q.claims.push({ creditor: 'cyberCorp', amount: total });
  }));
  LU.events.on('debt:discharged', safe(() => {
    const s = st();
    for (const c of s.subs) {
      if (s.ware[c.id]) remove(c.id, 'bankrupt');
      c.gone = true;
    }
    s.subs = [];
    sync();
  }));
  // 경찰이 몸을 뒤진다: 등록 없는 무기 개조
  LU.events.on('item:search', safe((q) => {
    if (!q) return;
    q.found = q.found || [];
    const s = st();
    for (const id of Object.keys(s.ware)) {
      const x = s.ware[id];
      if (x.tier === 'full' && !x.reg && WARE[id].weapon) q.found.push({ k: 'cyberware', n: 1, value: 0, name: LU.t('cyber.ware.' + id) });
    }
  }));
  // 고철장 재조립(고철장 시스템): 집에서 가장 닳은 개조를 손본다(질의). dry면 고칠 것이 있는지만. 실패면 fail만큼 더 닳는다
  LU.events.on('cyber:mend', safe((q) => {
    const s = st();
    let best = null;
    for (const id of Object.keys(s.ware || {})) {
      const x = s.ware[id];
      if (!x || x.tier !== 'full' || x.bricked || x.broke || !(x.wear > 0.1)) continue;
      if (!best || x.wear > s.ware[best].wear) best = id;
    }
    if (!best) return;
    q.id = best;
    if (q.dry) return;
    const x = s.ware[best];
    if (q.fail) x.wear = Math.min(0.99, Math.round((x.wear + q.fail) * 100) / 100);
    else x.wear = Math.round(x.wear * (1 - (q.cut || 0)) * 100) / 100;
    q.done = true;
    sync();
  }));
  // 개조 패거리: 몇 개 넣었나(질의), 공짜 개조(질의, 싸구려·암시장), 적이 된 패거리가 뜯어 감
  LU.events.on('cyber:count', safe((q) => {
    q.n = fullCount();
    q.ids = Object.keys(st().ware).filter((k) => st().ware[k].tier === 'full');
  }));
  // 개조 거부 공동체: 모임이 인간성을 조금 되돌리고(최대치까지), 공동체 의사가 개조를 떼어 낸다(질의)
  LU.events.on('purist:meeting', safe((e) => {
    gain(e.hum || 0);
    sync();
  }));
  LU.events.on('cyber:strip', safe((q) => {
    if (!q.id || !st().ware[q.id] || st().ware[q.id].tier !== 'full') return;
    q.done = remove(q.id, 'strip');
  }));
  LU.events.on('cyber:gift', safe((q) => {
    const V = vars(q.V);
    for (const id of q.ids || []) {
      const why = blocked(id, 'black', 'cash', V, 'cheap');
      if (why) {
        if (why === 'cyber.why.student') q.why = why; // 학생이면 어느 개조도 안 된다
        continue;
      }
      if (q.dry) {
        q.id = id;
        return;
      }
      const out = install(id, { src: 'black', plan: 'cash', grade: 'cheap', free: true }, V);
      if (out) {
        q.id = id;
        q.out = out;
      }
      return;
    }
  }));
  LU.events.on('gang:rip', safe((q) => {
    const s = st();
    const can = R().rip.slots.filter((id) => s.ware[id] && s.ware[id].tier === 'full');
    if (!can.length) return;
    const id = can[Math.floor(rand() * can.length)];
    remove(id, 'ripped');
    LU.events.emit('cyber:ripped', { id, by: 'gang' });
    q.id = id;
  }));
  // 밤에 강도를 당하면 값나가는 개조를 뜯어 간다(구독 계약은 남는다)
  LU.events.on('city:mugged', safe(() => {
    const s = st();
    const T = LU.clock.now();
    const hour = Math.floor((((T % DAY) + DAY) % DAY) / 60);
    if (!(hour >= 21 || hour < 5) || has('crewMember')) return;
    const can = R().rip.slots.filter((id) => s.ware[id] && s.ware[id].tier === 'full');
    for (const id of can) {
      if (rand() >= R().rip.odds) continue;
      remove(id, 'ripped');
      LU.events.emit('cyber:ripped', { id });
      const c = subOf(id);
      LU.actions.noteNow([LU.t(c ? 'cyber.ripped.sub' : 'cyber.ripped', { ware: LU.t('cyber.ware.' + id) })], 'red');
      break;
    }
  }));

  LU.cyber = {
    WARE, GRADE, priceOf, feeOf, downOf, servicePrice, blocked, install, remove, payArrears, payOff, service, payRansom, working, sync, episode, courtOrder, squad,
    jobField, debtOf, subOf, fullCount, gain, lose, gradeOf, dated, rand: null,
  };
})(globalThis.LU);
