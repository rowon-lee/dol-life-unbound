/* 경찰 수배 단계(GTA급 묶음 2). 저지른 범죄만큼 경찰 눈에 띄고, 단계가 오를수록 경찰이 먼저 찾아온다.
 *
 *   주목     원본 범죄 수치($crime 합계)가 오른 만큼 쌓인다(경과 시간과 상관없이 오른 양 / perPts).
 *            모드의 절도·뒷골목 일거리도 원본 범죄 수치를 올리므로 같이 센다. 달아나면 더 오른다.
 *            주목은 바닥(벌금 미납·구인장 수배 wanted면 45)을 향해 식고, 단계가 높을수록 천천히 식는다(tau).
 *            원본 판결실(Police Cell)에 들어가면 처리된 것으로 쳐서 0이 된다.
 *   단계     0~5(문턱 10·25·45·70·90). 상태 policeWanted(심각도 = 단계 / 5): 기분·스트레스, 단속(law.heat),
 *            체포 기준(law.arrest: 3단계부터 잡히면 바로 판결실), 채용(전단).
 *   검문     거리(평소 갈래, 밖)에서 시간당 단계별 확률 × law.heat로 경찰이 막아 선다. 다음 화면이 검문 장면이 된다.
 *            응한다: 3단계부터는 전단 얼굴과 닮은 만큼 알아보고 체포. 못 알아보거나 낮은 단계면 가방을 뒤진다:
 *            밀주·짝퉁(item:search 질의)이 나오면 법이 처리(law:book), 2단계부터 현금이 많으면 반을 압수한다.
 *            달아난다: 운동 능력·단계·짐·몸 상태로 굴린다. 성공하면 주목 +15, 실패하면 맞고 판결실로.
 *            찔러준다(3단계까지, 현금): 경찰서장 노선(도시 권력 pw_chief_*)대로 받는다. 안 받으면 뇌물 공여로 기소.
 *   전단     3단계가 되면 그때 겉모습(LU.game.look: 머리 색·길이·모양)으로 수배 전단이 붙는다(신문). 머리를 바꾸면 덜 알아본다.
 *   잠복     3단계부터 날마다 확률로 집 앞에 잠복이 붙는다(2~5일). 집(LU.actions.isHome)에 들어가면 그 자리에서 잡으러 온다.
 *   병원     3단계부터 입원하면(med:hospitalized) 병상으로 경찰이 온다.
 *   현상금   5단계면 현상금이 걸리고(신문), 밤거리에서 현상금 사냥꾼이 덮친다.
 *   벗어나기 경찰서에서 자수(판결실), 식구(crewMember)면 컨테이너 사무실에서 은신처(3일, 현금, 주목 ×0.6).
 * 정산은 npc 단계. 다른 시스템과는 상태·보정치·이벤트(law:book, law:scene, item:search, city:assaulted)로만 이어진다.
 * 자기 씨앗 s.rng으로 굴린다(시험은 LU.police.rand로 바꾼다). */
(function (LU) {
  'use strict';
  const DAY = 1440;
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  const RULE = {
    levels: [10, 25, 45, 70, 90], // 단계 문턱(주목)
    perPts: 20, // 원본 범죄 수치 이만큼 = 주목 1
    tau: [3, 5, 10, 20, 40, 60], // 단계별 식는 시간 상수(일)
    netWipe: 30, // 넷 침입으로 수배 서버 기록을 지우면 주목 −30
    gunshot: 8, // 총을 쏘면(무기 시스템 arms:fired) 주목 +8
    floorWanted: 45, // 구인장·벌금 미납 수배(law의 wanted)가 있으면
    stop: [0, 0.02, 0.05, 0.08, 0.12, 0.16], // 시간당 검문 확률(law.heat 1 기준)
    stopGap: 180, // 검문 뒤 이만큼(분)은 다시 안 막는다
    pendFor: 90, // 검문이 걸리고 이만큼(분) 안에 다음 화면이 그려져야 한다
    night: 0.7,
    recognize: { base: 0.35, sim: 0.6 }, // 3단계부터 응하면 알아볼 확률 = base + sim × 닮음
    stopLook: 0.3, // 전단과 하나도 안 닮았을 때 검문 확률 배수(닮을수록 1)
    cash: { over: 30000, take: 0.5 }, // 2단계부터 이만큼(£300, 물가) 넘는 현금은 반을 압수
    flee: { base: 0.5, athletics: 3000, perLevel: 0.07, heavy: 0.2, hurt: 0.2, heat: 15, pts: 80, failPts: 150, min: 0.05, max: 0.85 },
    fleeKind: { stop: 0, stake: -0.05, hospital: -0.3, bounty: -0.1 },
    bribe: { per: 5000, max: 3, base: 0.45, chief: { bribe: 1.6, lax: 1.2, crackdown: 0.4 }, patron: 0.3, cut: 10 },
    search: { heat: -5 }, // 아무것도 안 나오면
    stake: [0, 0, 0, 0.15, 0.3, 0.45], // 하루에 잠복이 붙을 확률
    stakeDays: [2, 5],
    bounty: { per: 2000, rate: 0.08 }, // 현상금 = 주목 × per(물가), 밤거리 사냥꾼 시간당
    hide: { days: 3, per: 3000, mul: 0.6 }, // 은신처: 3일, 단계 × £30(물가), 주목 × 0.6
    tackleKinds: { bruise: 3, cut: 1, concussion: 0.4, fracture: 0.3 },
    huntKinds: { bruise: 3, cut: 2, concussion: 0.6, fracture: 0.6 },
    stress: 300,
  };

  LU.conditions.define({
    id: 'policeWanted',
    effects: [A('mind.mood', -15), A('mind.stressPerHour', 10), M('law.heat', 1.5), A('law.arrest', 1), A('career.hire', -0.15)],
  });

  function R() {
    if (LU.police && LU.police.rand) return LU.police.rand();
    const s = st();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x27d4eb2f) >>> 0;
    return LU.rng._next(s);
  }
  const randInt = (a, b) => a + Math.floor(R() * (b - a + 1));
  const st = () => LU.state.sys('police');
  const today = () => LU.state.core().day;
  const now = () => LU.clock.now();
  const money = (p) => LU.game.money(p);
  const round100 = (p) => Math.round(p / 100) * 100;
  const vars = (V) => V || (typeof State !== 'undefined' && State.variables ? State.variables : null);
  const cash = (V) => LU.game.get('money', vars(V));

  const sys = LU.registerSystem({
    id: 'police',
    RULE,
    init() {
      return { heat: 0, total: null, seen: null, lastStop: null, pend: null, poster: null, stake: null, bounty: 0, fled: 0, stops: 0, log: [], rng: null };
    },
  });

  /* ---------- 단계 ---------- */
  function levelOf(h) {
    let l = 0;
    for (const t of RULE.levels) if (h >= t) l++;
    return l;
  }
  const level = () => levelOf(st().heat);
  const floor = () => (LU.conditions.has('wanted') ? RULE.floorWanted : 0);

  function sync() {
    const s = st();
    if (s.heat < floor()) s.heat = floor();
    const l = level();
    if (l > 0) LU.conditions.apply('policeWanted', { severity: l / 5, src: 'police' });
    else if (LU.conditions.has('policeWanted')) LU.conditions.remove('policeWanted');
    if (l >= 3 && !s.poster) {
      s.poster = { look: LU.game.look(vars()), day: today() };
      LU.events.emit('news:item', { key: 'news.police.poster', w: 3 });
      LU.events.emit('police:poster', {});
      s.log.push({ key: 'police.report.poster', level: 'warn' });
    }
    if (l < 3 && s.poster && s.heat < RULE.levels[1]) s.poster = null; // 한참 식으면 전단이 떨어진다
    if (l >= 5 && !s.bounty) {
      s.bounty = round100(LU.pay.price(s.heat * RULE.bounty.per));
      LU.events.emit('news:item', { key: 'news.police.bounty', vars: { amount: money(s.bounty) }, w: 4 });
      LU.events.emit('police:bounty', { amount: s.bounty });
      s.log.push({ key: 'police.report.bounty', vars: { amount: money(s.bounty) }, level: 'warn' });
    }
    if (l < 5) s.bounty = 0;
    if (l < 3) s.stake = null;
  }

  function addHeat(x) {
    const s = st();
    const before = level();
    s.heat = clamp(s.heat + x, 0, 100);
    sync();
    const after = level();
    if (after > before) LU.events.emit('police:level', { level: after });
    return after;
  }

  /** 처리됨(판결실): 주목·전단·잠복·현상금이 없어진다 */
  function processed(V) {
    const s = st();
    s.heat = 0;
    s.poster = null;
    s.stake = null;
    s.bounty = 0;
    s.pend = null;
    s.total = LU.game.crimes(vars(V)).total;
    sync();
  }

  /** 전단과 지금 얼굴이 닮은 정도 0~1(머리 색·길이·뒷머리·앞머리) */
  function likeness(V) {
    const p = st().poster;
    if (!p) return 1;
    const a = p.look;
    const b = LU.game.look(vars(V));
    let x = 0;
    x += a.colour === b.colour ? 0.35 : 0;
    x += 0.25 * (1 - Math.min(1, Math.abs(a.length - b.length) / 2));
    x += a.style === b.style ? 0.2 : 0;
    x += a.fringe === b.fringe ? 0.2 : 0;
    return clamp(x * LU.game.faceMul(a, b), 0, 1);
  }

  /* ---------- 거리 ---------- */
  const STREET = /Street$/;
  const SKIP = /^(LU (Scene|Mask Scene|Lab.*)|Police .*|Hospital Bed)$/;

  /** 원본 거리가 평소 갈래로 그려졌는지(다른 거리 링크가 둘 이상). DOM이 없으면(시험) 그렇다고 본다 */
  function plainStreet(passage) {
    if (typeof document === 'undefined' || !document.querySelectorAll) return true;
    let n = 0;
    for (const a of document.querySelectorAll('#passages [data-passage]')) {
      const to = a.getAttribute('data-passage');
      if (to !== passage && STREET.test(to)) n++;
      if (n >= 2) return true;
    }
    return false;
  }

  /** 패시지가 끝날 때: 원본 범죄 수치가 오른 만큼 주목, 판결실이면 처리, 거리면 검문·현상금 사냥꾼을 굴린다 */
  function onPassage(V, passage) {
    const s = st();
    const T = now();
    const last = s.seen;
    s.seen = T;
    const total = LU.game.crimes(V).total;
    if (s.total == null) s.total = total;
    if (passage === 'Police Cell') {
      processed(V);
      return null;
    }
    if (total > s.total) addHeat((total - s.total) / RULE.perPts);
    s.total = total;
    sync();
    if (LU.conditions.has('inLab') || V.statFreeze === true || last == null) return null;
    if (s.pend || !V.outside || !STREET.test(passage || '') || !LU.actions.decent(V)) return null;
    if (s.lastStop != null && T - s.lastStop < RULE.stopGap) return null;
    const minutes = clamp(T - last, 0, 30);
    const l = level();
    if (minutes <= 0 || l <= 0) return null;
    const hour = Math.floor((((T % DAY) + DAY) % DAY) / 60);
    const night = hour >= 21 || hour < 5;
    let kind = null;
    if (l >= 5 && night && R() < 1 - Math.exp((-RULE.bounty.rate * minutes) / 60)) kind = 'bounty';
    else {
      const look = l >= 3 ? RULE.stopLook + (1 - RULE.stopLook) * likeness(V) : 1;
      const rate = RULE.stop[l] * LU.mod.value('law.heat', 1) * (night ? RULE.night : 1) * look;
      if (R() < 1 - Math.exp((-rate * minutes) / 60)) kind = 'stop';
    }
    if (!kind || !plainStreet(passage)) return null;
    s.pend = { kind, at: T };
    s.lastStop = T;
    return kind;
  }

  /** 이 화면을 경찰 장면으로 바꿀지: 'stop' | 'bounty' | 'stake' | 'hospital' | null */
  function takeover(passage, V, nowI) {
    const s = st();
    if (!s || !V || !passage || SKIP.test(passage)) return null;
    if (V.combat === 1 || V.statFreeze === true || V.location === 'prison' || !LU.actions.decent(V)) return null;
    if (LU.conditions.has('inLab')) return null;
    const P = s.pend;
    if (P && P.kind === 'hospital') return 'hospital';
    if (P && now() - P.at <= RULE.pendFor) return P.kind;
    if (P) s.pend = null;
    const day = nowI && nowI.dayIndex != null ? nowI.dayIndex : today();
    if (s.stake && day <= s.stake.until && LU.actions.isHome(passage)) return 'stake';
    return null;
  }

  /* ---------- 장면 ---------- */
  function fleeChance(kind, V) {
    const F = RULE.flee;
    let p = F.base + clamp(LU.game.get('athletics', V), 0, 2000) / F.athletics - F.perLevel * level() + (RULE.fleeKind[kind] || 0);
    if (LU.conditions.has('overloaded')) p -= F.heavy;
    if (LU.mod.value('body.labour', 1) < 0.6) p -= F.hurt;
    p += LU.mod.value('police.flee', 0); // 개조 다리·반사 신경, 잘린 다리
    return clamp(p, F.min, F.max);
  }

  function bribePrice() {
    return round100(LU.pay.price(RULE.bribe.per * Math.pow(Math.max(1, level()), 2)));
  }
  function bribeOdds() {
    const B = RULE.bribe;
    let p = B.base;
    for (const k of Object.keys(B.chief)) if (LU.conditions.has('pw_chief_' + k)) p *= B.chief[k];
    if (LU.conditions.has('patron_chief')) p += B.patron;
    return clamp(p, 0.02, 0.95);
  }

  /** 장면에서 고를 수 있는 것: [{ arg, label, vars, disabled? }] */
  function options(kind, V) {
    const out = [{ arg: 'comply', label: 'police.opt.comply.' + kind }, { arg: 'flee', label: 'police.opt.flee', vars: { pct: Math.round(fleeChance(kind, V) * 100) } }];
    if (kind === 'stop' && level() <= RULE.bribe.max) {
      const price = bribePrice();
      const o = { arg: 'bribe', label: 'police.opt.bribe', vars: { amount: money(price) } };
      if (cash(V) < price) o.disabled = 'police.why.cash';
      out.push(o);
    }
    return out;
  }

  const CELL = [{ label: 'law.exit.cell', to: 'Police Cell', minutes: 60, wiki: '<<endevent>>' }];

  function show(lines, exits) {
    LU.events.emit('law:scene', { title: 'police.scene.title', lines, exits });
  }

  function arrest(lines, V) {
    lines.push({ key: 'police.arrest' });
    LU.events.emit('police:arrested', {});
    show(lines, CELL);
    return 'arrest';
  }

  /** 검문에 응한다: 알아보면 체포, 아니면 가방·지갑을 뒤진다 */
  function comply(kind, V, back) {
    const s = st();
    const l = level();
    const lines = [{ key: 'police.comply.' + kind }];
    if (kind !== 'stop') return arrest(lines, V);
    s.stops += 1;
    LU.events.emit('police:stopped', {});
    if (l >= 3) {
      const sim = likeness(V);
      if (R() < RULE.recognize.base + RULE.recognize.sim * sim) {
        lines.push({ key: 'police.recognized' });
        return arrest(lines, V);
      }
      lines.push({ key: 'police.notRecognized' });
    }
    // 가방을 뒤진다
    const q = { V, seize: true, found: [] };
    LU.events.emit('item:search', q);
    if (q.found.length) {
      const value = q.found.reduce((a, x) => a + (x.value || 0), 0);
      const what = q.found.map((x) => x.name + (x.n > 1 ? ' ×' + x.n : '')).join(', ');
      const pre = lines.concat([{ key: 'police.found', vars: { what } }]);
      const moonshine = q.found.some((x) => x.k === 'moonshine');
      const chrome = q.found.some((x) => x.k === 'cyberware'); // 등록 없는 무기 개조(개조 시스템)
      const supply = q.found.some((x) => x.k === 'drugsSupply'); // 거리 약 여러 개(약물 시스템)
      const drugs = supply || q.found.some((x) => x.k === 'drugs');
      const gun = q.found.some((x) => x.k === 'gun'); // 허가 없는 총(무기 시스템)
      const blade = q.found.some((x) => x.k === 'blade'); // 칼·충격기
      const why = chrome ? 'cyber_illegal' : gun ? 'arms_gun' : supply ? 'drug_supply' : drugs ? 'drug_possession' : blade ? 'arms_blade' : moonshine ? 'bootleg' : 'counterfeit';
      const heavy = chrome || gun || supply;
      const r = { V, why, crime: chrome || gun ? 'assault' : 'petty', pts: heavy ? 120 : drugs ? 80 : 60, serious: heavy, price: value, pre, caughtTitle: 'police.scene.title', warnKey: 'police.warn', warnBrokeKey: 'police.warnBroke' };
      LU.events.emit('law:book', r);
      addHeat(3);
      LU.events.emit('police:searched', { found: true });
      return r.result ? r.result.out : 'charged';
    }
    // 현금
    const over = LU.pay.price(RULE.cash.over);
    if (l >= 2 && cash(V) > over) {
      const taken = LU.pay.lose(Math.round(cash(V) * RULE.cash.take), V, 'police');
      lines.push({ key: 'police.cashTaken', vars: { amount: money(taken) } });
    } else lines.push({ key: 'police.clean' });
    s.heat = Math.max(floor(), s.heat + RULE.search.heat);
    sync();
    LU.game.add('stress', RULE.stress, V);
    LU.events.emit('police:searched', { found: false });
    show(lines, [{ label: 'police.exit.go', to: back, minutes: 20 }]);
    return 'searched';
  }

  function flee(kind, V, back) {
    const s = st();
    const F = RULE.flee;
    const lines = [];
    if (R() < fleeChance(kind, V)) {
      s.fled += 1;
      LU.game.crime('resisting', F.pts, V);
      s.total = LU.game.crimes(V).total;
      addHeat(F.heat);
      lines.push({ key: 'police.fled.' + kind });
      LU.events.emit('police:fled', { kind });
      if (level() >= 4) LU.events.emit('news:item', { key: 'news.police.chase', w: 2 });
      // 집에서 달아나면 집에는 못 돌아간다(잠복이 그대로). 다른 곳은 그 자리로
      const to = kind === 'stake' || kind === 'hospital' ? (kind === 'hospital' ? 'Hospital front' : 'Domus Street') : back;
      show(lines, [{ label: 'police.exit.run', to, minutes: 15 }]);
      return 'fled';
    }
    LU.game.crime('resisting', F.failPts, V);
    s.total = LU.game.crimes(V).total;
    LU.events.emit('city:assaulted', { kinds: kind === 'bounty' ? RULE.huntKinds : RULE.tackleKinds, why: kind === 'bounty' ? 'bounty' : 'police' });
    LU.game.add('stress', RULE.stress * 2, V);
    LU.events.emit('police:tackled', { kind });
    lines.push({ key: 'police.tackled.' + kind });
    return arrest(lines, V);
  }

  function bribe(V, back) {
    const s = st();
    const price = bribePrice();
    if (level() > RULE.bribe.max || cash(V) < price) return null;
    LU.pay.lose(price, V, 'bribe');
    if (R() < bribeOdds()) {
      s.heat = Math.max(floor(), s.heat - RULE.bribe.cut);
      sync();
      LU.events.emit('police:bribed', { ok: true });
      show([{ key: 'police.bribe.ok', vars: { amount: money(price) } }], [{ label: 'police.exit.go', to: back, minutes: 10 }]);
      return 'bribed';
    }
    LU.events.emit('police:bribed', { ok: false });
    const r = { V, why: 'bribery', crime: 'coercion', pts: 100, serious: true, price: 0, pre: [{ key: 'police.bribe.no', vars: { amount: money(price) } }], caughtTitle: 'police.scene.title' };
    LU.events.emit('law:book', r);
    addHeat(5);
    return r.result ? r.result.out : 'charged';
  }

  /** 장면에서 하나를 골랐다. kind는 화면을 바꿀 때 정한 것, back은 돌아갈 패시지 */
  function choose(arg, V, back) {
    const s = st();
    V = vars(V);
    const kind = s.pend ? s.pend.kind : s.stake ? 'stake' : null;
    if (!kind) return null;
    s.pend = null;
    if (kind === 'stake') s.stake = null;
    back = back || 'Domus Street';
    if (arg === 'flee') return flee(kind, V, back);
    if (arg === 'bribe' && kind === 'stop') return bribe(V, back) || comply(kind, V, back);
    return comply(kind, V, back);
  }

  /** 화면을 바꿀 때: 잠복은 pend로 옮겨 둔다(고른 뒤 choose가 읽는다) */
  function begin(kind) {
    const s = st();
    if (kind === 'stake') s.pend = { kind: 'stake', at: now() };
    return kind;
  }

  /* ---------- 벗어나기 ---------- */
  function hidePrice() {
    return round100(LU.pay.price(RULE.hide.per * Math.max(1, level())));
  }
  function hide(V) {
    const s = st();
    const price = hidePrice();
    if (level() <= 0 || !LU.conditions.has('crewMember') || cash(V) < price) return null;
    LU.pay.lose(price, V, 'crew');
    s.heat = Math.max(floor(), s.heat * RULE.hide.mul);
    s.stake = null;
    sync();
    LU.events.emit('police:hid', {});
    return { price };
  }

  /* ---------- 이벤트 ---------- */
  LU.events.on('passage:end', (V) => {
    try {
      if (LU.state.core().lastStamp == null || !st()) return;
      onPassage(V, LU.actions.passage());
    } catch (e) {
      console.error('[LU] 경찰 갱신 실패', e);
    }
  });
  LU.events.on('med:hospitalized', () => {
    if (!st() || LU.conditions.has('inLab')) return;
    if (level() >= 3) st().pend = { kind: 'hospital', at: now() };
  });
  // 연구소가 데려가면 경찰은 사람을 잃는다. 이름을 바꾸면 전단 얼굴이 다른 사람이 된다
  LU.events.on('lab:taken', () => {
    if (!st()) return;
    st().pend = null;
    st().stake = null;
  });
  LU.events.on('identity:changed', (e) => {
    if (!st()) return;
    const s = st();
    s.heat = s.heat * (e && e.kind === 'death' ? 0.2 : 0.5);
    s.poster = null;
    s.stake = null;
    sync();
  });
  // 새 얼굴이 시청 주민 기록에 올라갔다(얼굴 고치기 시스템): 붙어 있던 전단을 새 얼굴로 다시 뽑는다
  LU.events.on('sculpt:registered', () => {
    const s = st();
    if (!s || !s.poster) return;
    s.poster = { look: LU.game.look(vars()), day: today() };
  });
  // 떠돌이 일가를 따라 도시 밖에 나가 있었다: 그동안 주목이 더 식는다
  LU.events.on('nomad:away', (e) => {
    if (!st()) return;
    const s = st();
    s.heat = Math.max(floor(), s.heat * ((e && e.heat) || 1));
    s.stake = null;
    sync();
  });
  LU.events.on('crew:killed', () => {
    if (st()) addHeat(30);
  });
  // 돌아선 친구가 경찰에 털어놓았다
  // 넷 침입으로 수배 서버 기록을 지웠다
  LU.events.on('net:wiped', (e) => {
    if (!e || e.what !== 'police' || !st()) return;
    const s = st();
    if (s.heat <= 0) return;
    s.heat = clamp(s.heat - RULE.netWipe, floor(), 100);
    sync();
    e.done = true;
  });
  // 총을 쏘면 신고가 들어온다(무기 시스템)
  LU.events.on('arms:fired', () => {
    if (st() && !LU.conditions.has('inLab')) addHeat(RULE.gunshot);
  });
  LU.events.on('social:tipoff', (e) => {
    if (st() && !LU.conditions.has('inLab')) addHeat((e && e.heat) || 20);
  });

  /* ---------- 정산 ---------- */
  LU.settle.on('npc', (ctx) => {
    const s = st();
    const d = today();
    for (const l of s.log.splice(0)) ctx.report(l.key, l.vars, l.level);
    if (LU.conditions.has('inLab')) return;
    const f = floor();
    const tau = RULE.tau[level()];
    if (s.heat > f) s.heat = Math.round((f + (s.heat - f) * Math.exp(-ctx.days / tau)) * 10) / 10;
    if (s.stake && d > s.stake.until) s.stake = null;
    sync();
    const l = level();
    if (l >= 3 && !s.stake && R() < 1 - Math.pow(1 - RULE.stake[l], ctx.days)) {
      s.stake = { until: d + randInt(RULE.stakeDays[0], RULE.stakeDays[1]) };
      LU.events.emit('police:stake', {});
    }
    for (const x of s.log.splice(0)) ctx.report(x.key, x.vars, x.level);
  });

  LU.police = {
    RULE, level, levelOf, floor, sync, addHeat, processed, likeness, onPassage, takeover, options, choose, begin,
    fleeChance, bribePrice, bribeOdds, hidePrice, hide, plainStreet, rand: null, _sys: sys,
  };
})(globalThis.LU);
