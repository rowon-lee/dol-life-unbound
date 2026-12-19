/* 신분 (P5 일생): 신분 세탁·도주와 사망 위조.
 *
 * 이름을 산다
 *   울프 스트리트 골목 안쪽 인쇄소 뒷방(LU Broker, 20~4시)에 브로커가 있다. 현금만 받는다.
 *   서류는 셋: 싸구려(cheap)·보통(plain)·정교한(clean). 값이 쌀수록 빨리 나오고, 브로커가 돈만 받고 사라질 확률이 높고(scam),
 *   쓸 때마다 들킬 확률(1 − q)이 크다. 덧붙일 수 있는 것: 말투 교정(voice, 목소리·억양이 옛 얼굴과 덜 닮는다),
 *   죽지 않는 몸이면 사망 위조(death: 무연고 시신을 사서 옛 이름으로 죽는다).
 *   서류가 나오면 받으러 가고(held, RULE.holdDays 안에 써야 한다), "옛 이름을 버린다"를 누르는 순간 바뀐다.
 *   성형은 없다. 이름·신분증·말투만 바뀌고, 머리는 원본 미용실에서 직접 바꾼다(모드는 원본 $haircolour 등을 읽기만 한다).
 *
 * 바꾸는 순간 끊기는 것(identity:changed { kind, gen, q, room, district, day, doubted }를 각 시스템이 받는다)
 *   직업: 말없이 그만둔 것(job:quit). 주거: 옛 집과 보증금·밀린 월세를 버리고, 브로커가 잡아 둔 다른 구역의 쪽방·고시원(room)
 *   4주 선불로 들어간다. 은행: 옛 이름 계좌·카드·대출이 묶이고(돈은 못 찾는다) 신용 기록 없는 이름이 된다.
 *   의료 청구서·법(전과·벌금·재판·판결·집행유예·수배)은 옛 이름에 남는다. 학업: 자격증·졸업장은 옛 이름 것이다.
 *   관계: 아는 사람 모두에게서 사라진다(사망이면 그 사람들이 장례식에 온다). 가면: 평판이 바닥에서 다시 시작한다.
 *   버린 사람들(옛사람)은 관계 시스템이 계속 굴린다. 그 사람이 길에서 얼굴을 알아보고 신고하면(social:recognized { told })
 *   들키고(recognized), 입을 다물면 옛 이름을 찾는 손만 붙는다. 말없이 사라진 사람을 찾아다니면(social:searching) 추적이 오른다.
 *
 * 들킨다(identity:exposed { gen, why, undying, files })
 *   위조 서류를 쓸 때마다(입사·계좌·입주 계약·경찰·병원) (1 − q) × RULE.use 확률로 들킨다. 옛 이름에 전과가 있으면 경찰에 잡혔을 때
 *   지문이 옛 기록과 맞는다(prints, 서류와 상관없다). 옛 이름을 찾는 손(trail: 채권자·수배·재판)도 날마다 조금씩 좁혀 온다.
 *   들키면 옛 이름의 빚·사건·수배가 돌아오고(각 시스템이 받는다) 공문서 위조 행사로 기소된다.
 *
 * 사망 위조와 미제 파일(죽지 않는 몸만)
 *   위조마다 시신이 하나 든다. 그 시신의 진짜 신원은 끝내 안 밝혀지고, 사건은 미제 파일로 쌓인다(files).
 *   파일에는 죽은 사람의 사진(그때 머리 색·길이·모양, 말투)이 붙는다. 형사 하나가 파일을 맡아, 지금 얼굴이 파일 사진과 닮을수록
 *   의심(heat)이 오른다. 40부터 형사가 얼굴을 안다(recognized), 80부터 길에서 불러 세운다(검문: 서류가 버티면 의심이 줄고, 못 버티면 들킨다).
 *   시신이 맞지 않으면(doubted) 사망 처리가 의심받아 옛 이름을 찾는 손도 남는다.
 *
 * 불로불사 괴물 소문(죽지 않는 몸만)
 *   한 이름으로 RULE.rumor.start년을 넘게 살면 이웃이 사진 속 얼굴이 그대로라는 걸 알아챈다(agelessRumor). loud년부터 신문에 나고,
 *   forced년부터는 날마다 신고가 들어온다. 이름을 바꾸기 전에는 멈추지 않는다. 본명으로 버티다 신고되면 identity:outed.
 *
 * 서류상 나이: 죽지 않는 몸은 새 이름의 나이를 RULE.paperAge로 젊게 만든다. 상태 paperAge가 보정치 life.age를 그만큼 깎아서
 *   직업 정년·채용이 서류 나이를 본다(실제 몸의 나이·노화는 인생 시스템이 그대로 센다).
 *
 * 정산은 npc 단계(세상이 움직이는 단계: 형사, 추적, 소문). 다른 시스템과는 상태·이벤트·결제 창구로만 이어진다. */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const clamp01 = (x) => clamp(x, 0, 1);
  const r2 = (x) => Math.round(x * 100) / 100;

  // 서류: 값(펜스, 물가 1), 품질 q(0~1), 만드는 날, 브로커가 사라질 확률
  const TIER = {
    cheap: { price: 60000, q: 0.35, days: 3, scam: 0.2 },
    plain: { price: 250000, q: 0.65, days: 7, scam: 0.06 },
    clean: { price: 900000, q: 0.88, days: 14, scam: 0.02 },
  };
  const TIERS = Object.keys(TIER);

  const RULE = {
    hours: [20, 4], // 브로커 문 여는 시각(20시~새벽 4시)
    voice: { price: 30000, days: 5 },
    death: { price: 600000, days: 7, doubt: 0.35 }, // 시신이 안 맞을 확률 = doubt × (1 − q)
    holdDays: 14, // 받은 서류를 이만큼 안 쓰면 브로커가 그 이름을 딴 데 판다
    // 서류를 쓸 때 들킬 확률 × (1 − q). prints: 옛 이름에 전과가 있을 때 경찰 지문(서류와 상관없음)
    // pension: 연금 창구가 주민 기록을 깊게 맞춰 본다, estate: 상속인 확인(연금·상속 시스템)
    use: { hire: 0.22, bank: 0.3, lease: 0.15, police: 0.45, hospital: 0.08, prints: 0.35, pension: 0.5, estate: 0.35, business: 0.25 },
    // 옛 이름을 찾는 손: 바꿀 때 걸려 있던 것들이 더하는 값, 줄어드는 시간 상수(일), 하루 들킬 확률(trail 50, q 0 기준)
    trail: { seen: 12, search: 8, base: 15, wanted: 30, onTrial: 20, garnish: 15, debtOverdue: 15, medicalDebt: 10, fineOverdue: 10, rentOverdue: 10, record: 10, death: 0, doubted: 30, tau: 400, day: 0.003, show: 25 },
    // 연금·상속 시스템이 보내는 것: 연금 창구 의심(형사 의심 +), 죽은/사라진 이름 계좌에서 돈이 빠짐(옛 이름 추적 +)
    pension: { doubtHeat: 10 },
    drained: { death: 25, wash: 10 },
    // 형사: 파일 하나가 더하는 의심(닮음 1 기준), 움직이는 시간 상수(일), 문턱, 검문 확률(하루, law.heat 1 기준), 검문을 버틴 뒤 줄어드는 의심
    heat: { perFile: 14, jump: 20, tau: 60, recognize: 40, stop: 80, stopRate: 0.02, pass: 20, rumor: 30, outed: 40, show: 15 },
    rumor: { start: 30, loud: 35, forced: 40, forcedRate: 0.004 }, // 년
    paperAge: [19, 23],
    // 닮음: 같으면 더한다
    sim: { colour: 0.35, length: 0.2, style: 0.15, fringe: 0.1, voice: 0.2 },
    names: { first: 24, last: 24 },
    rooms: ['jjokbang', 'gosiwon'], // 다시 시작하는 바닥
    ageCap: 10000, // 인생 시스템 age 상태의 눈금(나이 = 심각도 × ageCap)
  };

  LU.conditions.define({ id: 'alias', hidden: true, effects: [{ stat: 'mind.stressPerHour', add: 2 }] });
  LU.conditions.define({ id: 'paperAge', hidden: true, effects: [{ stat: 'life.age', add: -RULE.ageCap }] });
  LU.conditions.define({ id: 'trailed', effects: [{ stat: 'mind.mood', add: -6 }, { stat: 'mind.stressPerHour', add: 4 }] });
  LU.conditions.define({ id: 'recognized', effects: [{ stat: 'mind.mood', add: -12 }, { stat: 'mind.stressPerHour', add: 8 }] });
  LU.conditions.define({ id: 'agelessRumor', effects: [{ stat: 'social.impression', mul: 0.7 }, { stat: 'mind.mood', add: -10 }, { stat: 'mind.stressPerHour', add: 5 }] });
  LU.conditions.define({ id: 'burnedName', effects: [{ stat: 'career.hire', add: -0.3 }, { stat: 'econ.creditBonus', add: -60 }, { stat: 'mind.mood', add: -8 }] });

  const st = () => LU.state.sys('identity');
  const today = () => LU.state.core().day;
  const started = () => LU.state.core().lastStamp != null;
  const money = (p) => LU.game.money(p);
  const cash = (V) => LU.game.get('money', V);
  const randInt = (a, b) => a + Math.floor(LU.rng.random() * (b - a + 1));
  const isUndying = () => LU.conditions.has('undying');
  const independent = () => LU.conditions.has('graduate') || LU.conditions.has('dropout');
  /** 지금 쓰는 서류가 위조이고 아직 안 들켰는지 */
  const forged = () => {
    const s = st();
    return s.gen > 0 && !s.burned;
  };

  function vars(V) {
    return V || (typeof State !== 'undefined' && State.variables ? State.variables : null);
  }

  const sys = LU.registerSystem({
    id: 'identity',
    TIER,
    RULE,
    init() {
      return {
        gen: 0, name: null, q: 1, burned: false, voice: false, since: null, ageOffset: 0,
        order: null, past: [], files: [], trail: 0, heat: 0, detective: null, recognized: false, case: null,
        ageless: 0, rumor: 0, outed: false, stops: 0, exposures: 0, switching: false, fresh: [], log: [],
      };
    },
  });

  /* ---------- 이름 ---------- */
  function nameText(n) {
    if (!n) return LU.t('identity.birthName');
    return LU.t('identity.first.' + n.f) + ' ' + LU.t('identity.last.' + n.l);
  }
  const same = (a, b) => a && b && a.f === b.f && a.l === b.l;

  /** 써 본 적 없는 이름 */
  function newName() {
    const s = st();
    const used = [s.name].concat(s.past.map((p) => p.name)).filter(Boolean);
    for (let i = 0; i < 40; i++) {
      const n = { f: randInt(0, RULE.names.first - 1), l: randInt(0, RULE.names.last - 1) };
      if (!used.some((u) => same(u, n) || u.l === n.l)) return n;
    }
    return { f: randInt(0, RULE.names.first - 1), l: randInt(0, RULE.names.last - 1) };
  }

  /* ---------- 얼굴 ---------- */
  /** 파일 사진(그때 겉모습·말투)과 지금이 얼마나 닮았는지 0~1 */
  function similarity(file, V) {
    const L = LU.game.look(vars(V) || {});
    const W = RULE.sim;
    const f = file.look || {};
    let x = 0;
    if (f.colour === L.colour) x += W.colour;
    if (f.length === L.length) x += W.length;
    if (f.style === L.style) x += W.style;
    if (f.fringe === L.fringe) x += W.fringe;
    // 말투: 파일 속 사람이 교정 전 목소리였고 지금도 교정을 안 받았으면 같다
    if (!st().voice || file.voice) x += W.voice;
    return r2(clamp01(x) * LU.game.faceMul(f, L)); // 얼굴을 고쳤으면 덜 닮는다
  }

  function simMax(V) {
    return st().files.reduce((a, f) => Math.max(a, similarity(f, V)), 0);
  }

  /** 의심이 향하는 값: 파일마다 닮은 만큼 + 소문 + 신고당한 적 */
  function heatTarget(V) {
    const s = st();
    let t = 0;
    for (const f of s.files) t += RULE.heat.perFile * similarity(f, V) * (f.doubted ? 1.5 : 1);
    t += RULE.heat.rumor * (s.rumor / 3);
    if (s.outed) t += RULE.heat.outed;
    if (LU.identity && LU.identity.caseHeat) t += LU.identity.caseHeat(V); // 병원 사망 기록·가설·퇴직 형사(detective.js)
    return clamp(t, 0, 100);
  }

  /* ---------- 브로커 ---------- */
  function open(now) {
    return now.hour >= RULE.hours[0] || now.hour < RULE.hours[1];
  }
  const priceOf = (base) => Math.round(LU.pay.price(base) / 1000) * 1000; // 뒷방 값은 £10 단위 현금
  const tierPrice = (t) => priceOf(TIER[t].price);

  /** 서류를 맞춘다. 현금만. → 주문 | null */
  function order(tier, V) {
    const s = st();
    const T = TIER[tier];
    if (!T || s.order || !independent()) return null;
    const price = tierPrice(tier);
    if (cash(V) < price || !LU.pay.charge(price, V, 'broker')) return null;
    const d = today();
    s.order = { tier, paid: price, ready: d + T.days, voice: false, death: false, scam: LU.rng.random() < T.scam, status: 'making', told: false, until: null };
    LU.events.emit('identity:ordered', { tier });
    return s.order;
  }

  function addVoice(V) {
    const o = st().order;
    if (!o || o.status !== 'making' || o.voice) return null;
    const price = priceOf(RULE.voice.price);
    if (cash(V) < price || !LU.pay.charge(price, V, 'broker')) return null;
    o.voice = true;
    o.paid += price;
    o.ready += RULE.voice.days;
    return price;
  }

  function addDeath(V) {
    const o = st().order;
    if (!o || o.status !== 'making' || o.death || !isUndying()) return null;
    const price = priceOf(RULE.death.price);
    if (cash(V) < price || !LU.pay.charge(price, V, 'broker')) return null;
    o.death = true;
    o.paid += price;
    o.ready += RULE.death.days;
    return price;
  }

  /** 서류를 받으러 간다 → { key, vars } */
  function pickup() {
    const s = st();
    const o = s.order;
    const d = today();
    if (!o || o.status !== 'making' || d < o.ready) return null;
    if (o.scam) {
      s.order = null;
      LU.events.emit('identity:scammed', { lost: o.paid });
      return { key: 'identity.done.scam', vars: { amount: money(o.paid) } };
    }
    o.status = 'held';
    o.until = d + RULE.holdDays;
    return { key: o.death ? 'identity.done.pickupDeath' : 'identity.done.pickup', vars: { days: RULE.holdDays } };
  }

  /** 바꾸는 순간 옛 이름에 걸려 있던 것들로 정하는 추적 */
  function trailFrom(kind, doubted) {
    const T = RULE.trail;
    if (kind === 'death' && !doubted) return T.death;
    let x = T.base + (doubted ? T.doubted : 0);
    for (const id of ['wanted', 'onTrial', 'garnish', 'debtOverdue', 'medicalDebt', 'fineOverdue', 'rentOverdue']) if (LU.conditions.has(id)) x += T[id];
    const rec = LU.conditions.get('record');
    if (rec) x += T.record * (1 + rec.severity);
    return clamp(x, 0, 100);
  }

  /** 지금 사는 집과 다른 구역의 바닥 방 */
  function roomFor() {
    const H = LU.housingData ? LU.housingData.HOMES : {};
    const cur = Object.keys(H).find((t) => LU.conditions.has('home_' + t));
    const street = cur ? H[cur].street : null;
    const ok = RULE.rooms.filter((t) => H[t] && H[t].street !== street && t !== cur);
    const list = ok.length ? ok : RULE.rooms.filter((t) => H[t]);
    return list.length ? list[Math.floor(LU.rng.random() * list.length)] : null;
  }
  function districtOf(room) {
    const H = LU.housingData && LU.housingData.HOMES[room];
    const B = LU.city && LU.city.BY_PASSAGE; // 구역 정의 데이터(읽기만)
    return (H && B && B[H.street]) || null;
  }

  /** 옛 이름을 버린다 → { key, vars } */
  function switchTo(V) {
    V = vars(V);
    const s = st();
    const o = s.order;
    const d = today();
    if (!o || o.status !== 'held' || d > o.until) return null;
    const kind = o.death ? 'death' : 'wash';
    const T = TIER[o.tier];
    const look = LU.game.look(V || {});
    const doubted = kind === 'death' && LU.rng.random() < RULE.death.doubt * (1 - T.q);
    // 버리는 이름의 기록
    s.past.push({ gen: s.gen, name: s.name, from: s.since, to: d, kind, look, voice: s.voice, record: LU.conditions.has('record') || s.past.some((p) => p.record), burned: s.burned });
    if (s.past.length > 12) s.past.shift();
    if (kind === 'death') {
      s.files.push({ day: d, gen: s.gen, look, voice: s.voice, doubted });
      s.heat = clamp(s.heat + RULE.heat.jump, 0, 100);
    }
    const trail = trailFrom(kind, doubted);
    // 새 이름
    const realAge = Math.round(((LU.conditions.get('age') || {}).severity || 0) * RULE.ageCap);
    s.gen += 1;
    s.name = newName();
    s.q = T.q;
    s.burned = false;
    s.voice = o.voice;
    s.since = d;
    s.ageless = 0;
    s.rumor = 0;
    s.trail = Math.max(trail, kind === 'death' ? 0 : s.trail * 0.5);
    s.ageOffset = isUndying() ? Math.max(0, realAge - randInt(RULE.paperAge[0], RULE.paperAge[1])) : 0;
    s.order = null;
    const room = roomFor();
    const e = { kind, gen: s.gen, q: s.q, room, district: districtOf(room), day: d, doubted, voice: s.voice };
    s.switching = true;
    try {
      LU.events.emit('identity:changed', e);
    } finally {
      s.switching = false;
    }
    if (kind === 'death') LU.events.emit('news:item', { key: 'news.identity.death.' + (doubted ? 'doubted' : 'closed'), vars: { n: s.files.length }, w: 2 });
    sync();
    return {
      key: 'identity.done.switch.' + kind + (doubted ? 'Doubted' : ''),
      vars: { name: nameText(s.name), home: room ? LU.t('housing.name.' + room) : '', age: realAge - s.ageOffset },
    };
  }

  /* ---------- 들킴 ---------- */
  /** 위조가 드러난다. why: hire | bank | lease | police | prints | hospital | trail | detective | rumor */
  function expose(why) {
    const s = st();
    if (!forged()) return false;
    s.burned = true;
    s.exposures += 1;
    s.trail = 0;
    s.ageOffset = 0;
    s.log.push({ key: 'identity.report.exposed.' + why, vars: { name: nameText(s.name) }, level: 'warn' });
    s.fresh.push({ key: 'identity.fresh.exposed.' + why });
    LU.events.emit('identity:exposed', { gen: s.gen, why, undying: isUndying(), files: s.files.length });
    LU.events.emit('news:item', { key: 'news.identity.exposed.' + (s.files.length && isUndying() ? 'files' : 'plain'), vars: { n: s.files.length }, w: 3 });
    sync();
    return true;
  }

  /** 서류를 쓴다. 들키면 true */
  function use(kind) {
    const s = st();
    if (!forged() || s.switching) return false;
    if (kind === 'police' && s.past.some((x) => x.record) && LU.rng.random() < RULE.use.prints) return expose('prints');
    const p = (1 - s.q) * (RULE.use[kind] || 0);
    return p > 0 && LU.rng.random() < p ? expose(kind) : false;
  }

  /** 본명으로 버티던 죽지 않는 몸이 신고된다 */
  function outed() {
    const s = st();
    if (s.outed) return false;
    s.outed = true;
    s.heat = clamp(s.heat + RULE.heat.outed, 0, 100);
    s.log.push({ key: 'identity.report.outed', level: 'warn' });
    LU.events.emit('identity:outed', { why: 'rumor', undying: true });
    LU.events.emit('news:item', { key: 'news.identity.outed', w: 3 });
    return true;
  }

  /* ---------- 상태 맞추기 ---------- */
  function setCond(id, on, sev) {
    if (on) {
      const c = LU.conditions.get(id);
      if (!c || Math.abs(c.severity - sev) > 1e-6) LU.conditions.apply(id, { severity: sev, src: 'identity' });
    } else if (LU.conditions.has(id)) LU.conditions.remove(id);
  }

  function sync() {
    const s = st();
    setCond('alias', forged(), 1);
    setCond('paperAge', forged() && s.ageOffset > 0, clamp01(s.ageOffset / RULE.ageCap));
    setCond('trailed', forged() && s.trail >= RULE.trail.show, clamp01(s.trail / 100));
    setCond('recognized', s.heat >= RULE.heat.recognize, clamp01(s.heat / 100));
    setCond('agelessRumor', s.rumor > 0, s.rumor / 3);
    setCond('burnedName', s.gen > 0 && s.burned, 1);
  }

  /* ---------- 정산 (npc 단계): 서류, 추적, 형사, 소문 ---------- */
  LU.settle.on('npc', (ctx) => {
    const s = st();
    const V = vars();
    const d = today();
    const days = ctx.days;
    const chance = (p) => 1 - Math.pow(1 - clamp01(p), days);
    // 서류
    const o = s.order;
    if (o && o.status === 'making' && d >= o.ready && !o.told) {
      o.told = true;
      ctx.report('identity.report.ready');
    }
    if (o && o.status === 'held' && d > o.until) {
      s.order = null;
      ctx.report('identity.report.lapsed', { amount: money(o.paid) }, 'warn');
      LU.events.emit('identity:lapsed', {});
    }
    // 옛 이름을 찾는 손
    if (s.trail > 0) {
      s.trail = r2(s.trail * Math.exp(-days / RULE.trail.tau));
      if (s.trail < 1) s.trail = 0;
      if (forged() && !LU.conditions.has('inLab') && LU.rng.random() < chance(RULE.trail.day * Math.pow(s.trail / 50, 2) * (1 - s.q))) expose('trail');
    }
    // 소문: 죽지 않는 몸이 한 이름으로 오래 산다
    if (isUndying() && !s.burned) {
      s.ageless += days;
      const years = s.ageless / 365.2425;
      const R = RULE.rumor;
      const stage = years >= R.forced ? 3 : years >= R.loud ? 2 : years >= R.start ? 1 : 0;
      if (stage > s.rumor) {
        s.rumor = stage;
        ctx.report('identity.report.rumor.' + stage, { years: Math.floor(years) }, 'warn');
        LU.events.emit('identity:rumor', { stage });
        if (stage >= 2) LU.events.emit('news:item', { key: 'news.identity.rumor.' + stage, w: 2 });
      }
      if (s.rumor >= 3 && LU.rng.random() < chance(R.forcedRate)) {
        if (forged()) expose('rumor');
        else outed();
      }
    }
    // 형사
    if (s.files.length || s.rumor || s.outed) {
      const target = heatTarget(V);
      s.heat = r2(target + (s.heat - target) * Math.exp(-days / RULE.heat.tau));
      if (s.heat >= RULE.heat.show && !s.detective) s.detective = { f: randInt(0, RULE.names.first - 1), l: randInt(0, RULE.names.last - 1) };
      if (!s.recognized && s.heat >= RULE.heat.recognize) {
        s.recognized = true;
        ctx.report('identity.report.recognized', { name: nameText(s.detective), n: s.files.length }, 'warn');
        LU.events.emit('identity:recognized', { heat: s.heat });
      } else if (s.recognized && s.heat < RULE.heat.recognize - 10) s.recognized = false;
      if (forged() && s.heat >= RULE.heat.stop && !LU.conditions.has('inLab')) {
        const lawHeat = Math.max(0.2, LU.mod.value('law.heat', 1));
        const mul = LU.identity.stopMul ? LU.identity.stopMul() : 1; // 가설이 서면 더 자주(detective.js)
        if (LU.rng.random() < chance(RULE.heat.stopRate * lawHeat * mul)) {
          s.stops += 1;
          const pass = s.q * (1 - 0.5 * simMax(V));
          if (LU.rng.random() < pass) {
            s.heat = clamp(s.heat - RULE.heat.pass, 0, 100);
            ctx.report('identity.report.stopped', { name: nameText(s.detective) }, 'warn');
            LU.events.emit('identity:stopped', {});
          } else expose('detective');
        }
      }
    }
    for (const x of s.log) ctx.report(x.key, Object.assign({ detective: nameText(s.detective) }, x.vars || {}), x.level || 'info');
    s.log = [];
    sync();
  });

  /* ---------- 서류를 쓰는 자리 ---------- */
  const safe = (fn) => (e) => {
    try {
      if (started()) fn(e || {});
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  };
  LU.events.on('job:hired', safe(() => use('hire')));
  LU.events.on('bank:opened', safe(() => use('bank')));
  LU.events.on('housing:moved', safe(() => use('lease')));
  LU.events.on('business:registered', safe(() => use('business')));
  LU.events.on('law:charged', safe(() => use('police')));
  LU.events.on('law:convicted', safe(() => use('police')));
  LU.events.on('law:fined', safe(() => use('police')));
  LU.events.on('med:hospitalized', safe(() => use('hospital')));
  LU.events.on('pension:claimed', safe(() => use('pension')));
  LU.events.on('estate:claimed', safe(() => use('estate')));
  // 연금 창구에서 65살 서류에 스무 살 얼굴: 창구가 경찰에 명의 도용으로 알린다
  LU.events.on('pension:doubted', safe(() => {
    const s = st();
    s.heat = clamp(s.heat + RULE.pension.doubtHeat, 0, 100);
    sync();
  }));
  // 거리 카메라가 형사가 쫓는 얼굴을 찍었다(감시망)
  LU.events.on('surv:spotted', safe((e) => {
    if (!e || e.why !== 'file') return;
    const s = st();
    s.heat = clamp(s.heat + 3, 0, 100);
    sync();
  }));
  // 본명으로 지문까지 찍고 늙지 않았음을 증명했다: 신고된 것과 같다
  LU.events.on('pension:proved', safe(() => {
    if (!forged()) outed();
    sync();
  }));
  // 죽은 이름(또는 사라진 이름)의 계좌에서 돈이 빠졌다: 은행이 경찰에 알린다
  LU.events.on('estate:drained', safe((e) => {
    const s = st();
    s.trail = clamp(s.trail + (RULE.drained[e.kind] || RULE.drained.wash), 0, 100);
    sync();
  }));
  // 얼굴과 서류 나이가 안 맞아 다시 확인당하면(인생 시스템) 위조 서류는 한 번 더 들여다보인다
  LU.events.on('life:doubted', safe((e) => use(e && e.where)));
  // 버린 사람이 얼굴을 알아봤다(관계 시스템). 말하면 들키고, 입을 다물어도 옛 이름과 새 이름이 한 사람 머릿속에서 이어진다
  LU.events.on('social:recognized', safe((e) => {
    const s = st();
    if (e.told) {
      if (e.how === 'mourned' && s.files.length) s.heat = clamp(s.heat + RULE.heat.jump, 0, 100); // 묻힌 사람이 살아 있다
      expose('recognized');
    } else if (forged()) s.trail = clamp(s.trail + RULE.trail.seen, 0, 100);
    sync();
  }));
  // 말없이 사라진 사람을 아직 찾는다(실종 신고·전단·흥신소)
  LU.events.on('social:searching', safe(() => {
    if (forged()) st().trail = clamp(st().trail + RULE.trail.search, 0, 100);
    sync();
  }));

  LU.events.on('passage:end', () => {
    try {
      if (!started()) return;
      const s = st();
      if (s.since == null) s.since = today();
      sync();
      if (s.fresh.length) {
        LU.actions.noteNow(s.fresh.map((n) => LU.t(n.key, n.vars)), 'red');
        s.fresh = [];
      }
    } catch (e) {
      console.error('[LU] 신분 갱신 실패', e);
    }
  });

  /* ---------- 화면 ---------- */
  function paperBand() {
    const s = st();
    if (s.gen === 0) return 'birth';
    if (s.burned) return 'burned';
    return s.q >= TIER.clean.q ? 'clean' : s.q >= TIER.plain.q ? 'plain' : 'cheap';
  }
  const heatBand = (h) => (h >= RULE.heat.stop ? 3 : h >= RULE.heat.recognize ? 2 : h >= RULE.heat.show ? 1 : 0);
  const trailBand = (t) => (t >= 60 ? 2 : t >= RULE.trail.show ? 1 : 0);

  /** 서류상 나이(인생 시스템 나이 − 깎은 만큼) */
  function paperAge() {
    const real = Math.round(((LU.conditions.get('age') || {}).severity || 0) * RULE.ageCap);
    return real - (forged() ? st().ageOffset : 0);
  }

  LU.panel.row({
    id: 'identity',
    icon: 'idcard',
    order: 16,
    get(V) {
      if (!started()) return null;
      const s = st();
      const hb = heatBand(s.heat);
      if (s.rumor) return { label: LU.t('identity.label'), desc: LU.t('identity.rowDesc.rumor.' + s.rumor), level: 3 + s.rumor, fill: s.rumor / 3 };
      if (hb >= 2) return { label: LU.t('identity.label'), desc: LU.t('identity.rowDesc.heat.' + hb), level: hb === 3 ? 6 : 4, fill: s.heat / 100 };
      if (s.gen > 0 && s.burned) return { label: LU.t('identity.label'), desc: LU.t('identity.rowDesc.burned'), level: 5, fill: 1 };
      if (forged() && trailBand(s.trail)) return { label: LU.t('identity.label'), desc: LU.t('identity.rowDesc.trail.' + trailBand(s.trail)), level: 2 + trailBand(s.trail), fill: s.trail / 100 };
      return null;
    },
  });

  LU.panel.add({
    id: 'identity',
    icon: 'idcard',
    order: 16.5, // 법 다음
    html(V, esc) {
      if (!started()) return '';
      const s = st();
      if (!s.gen && !s.order && !s.files.length && !s.rumor && !s.outed) return '';
      const d = today();
      let h = '<h4>' + esc(LU.t('identity.title')) + '</h4>';
      h += '<p>' + esc(LU.t('identity.nameLine', { name: nameText(s.name), papers: LU.t('identity.papers.' + paperBand()), n: s.gen + 1 })) + '</p>';
      if (forged() && s.ageOffset > 0) h += '<p class="lu-muted">' + esc(LU.t('identity.paperAge', { age: paperAge() })) + '</p>';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      let ul = '';
      const o = s.order;
      if (o) {
        const extra = [o.voice ? LU.t('identity.withVoice') : '', o.death ? LU.t('identity.withDeath') : ''].filter(Boolean).join(' · ');
        const when = o.status === 'held' ? LU.t('identity.orderHeld', { days: Math.max(0, o.until - d) }) : d >= o.ready ? LU.t('identity.orderReady') : LU.t('identity.orderMaking', { days: o.ready - d });
        ul += li(o.status === 'held' ? 'gold' : '', LU.t('identity.order.' + o.tier) + (extra ? ' · ' + extra : ''), when);
      }
      if (forged() && trailBand(s.trail)) ul += li(trailBand(s.trail) >= 2 ? 'red' : '', LU.t('identity.trail.' + trailBand(s.trail)), LU.t('identity.trailDesc'));
      if (s.files.length) ul += li(heatBand(s.heat) >= 2 ? 'red' : '', LU.t('identity.files', { n: s.files.length }), LU.t('identity.heat.' + heatBand(s.heat), { name: nameText(s.detective) }));
      if (s.files.length && simMax(V) >= 0.6) ul += li('red', LU.t('identity.lookSame'), LU.t('identity.lookSameDesc'));
      if (s.rumor) ul += li('red', LU.t('identity.rumor.' + s.rumor), LU.t('identity.rumorDesc', { years: Math.floor(s.ageless / 365.2425) }));
      else if (isUndying() && s.ageless > 365 * 20) ul += li('', LU.t('identity.rumor.0'), LU.t('identity.rumorDesc', { years: Math.floor(s.ageless / 365.2425) }));
      if (s.outed) ul += li('red', LU.t('identity.outedLine'), '');
      if (ul) h += '<ul class="lu-conds">' + ul + '</ul>';
      if (s.past.length) h += '<p class="lu-muted">' + esc(LU.t('identity.pastLine', { list: s.past.slice(-4).map((p) => nameText(p.name) + (p.kind === 'death' ? LU.t('identity.pastDead') : '')).join(', ') })) + '</p>';
      return h;
    },
  });

  LU.identity = {
    TIER, TIERS, RULE, open, order, addVoice, addDeath, pickup, switchTo, expose, use, outed, similarity, heatTarget, nameText, paperAge, tierPrice, priceOf, forged, independent, sync,
    _sys: sys,
  };
})(globalThis.LU);
