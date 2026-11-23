/* 지하 연구소 (P5 영생): 죽지 않는 몸을 연구 재료로 가두는 곳. 다뉴브 스트리트 노화 주사 클리닉 지하 3층.
 *
 * 들어가는 길(모두 죽지 않는 몸만)
 *   taken   몸값 시장의 표적(market의 상태 marked)이 되면 재생의학 연구재단이 데리러 온다. 하루 RULE.foundationRate.
 *   signed  표적이 되면 받은 명함 번호로 집에서 전화할 수 있다. 사례금(RULE.signPay)을 먼저 받고 이틀 뒤 차가 온다.
 *           동의서의 기간은 2년이지만 문은 밖에서만 열린다.
 *   arrest  형사에게 잡혔을 때(identity:arrested { undying, files, records, years, held }) 증거가 무거울수록 그 자리에서 넘겨진다
 *           (e.held = true). 넘겨지지 않으면 법원에 "연구 대상 심리"를 청구한다.
 *   court   lab:petition { why, weight } → 법이 사건(research)을 연다. 재판에서 지거나 안 나가면 law:committed → 이송.
 *           청구 근거: 신고(identity:outed), 위조가 들켰는데 미제 파일이 있음(identity:exposed), 병원에서 죽었다 깬 기록이 쌓임.
 *   데려가는 자리: 급한 이송(arrest·법정)은 아무 평범한 화면에서, 나머지는 밤의 평범한 거리나 집에서(actions.js가 화면을 바꾼다).
 *
 * 안에서(status 'held')
 *   실험 프로토콜(PROTO)이 RULE.protoLen 동안 하나씩 돈다. 정산 body 단계에서 지난 날수만큼 한 번에 계산한다(구간마다).
 *     bleed 채혈(피 빠짐), harvest 적출(lab:cut → 영구 손상, 떼어 낸 자리 감염 undying:surgery),
 *     death 죽였다 살리기(lab:killed { cause: 'lab', n }), cold 냉각(lab:killed { cause: 'cold', n }),
 *     pain 통증 역치(신경 손상·고통·트라우마), drug 약물(동선 기억이 지워짐), graft 이종 조직(거부 반응 열)
 *   급식은 굶어 죽지 않을 만큼만(배고픔·목마름·위생을 정해진 값으로 붙잡음, 상태 inLab이 생존 속도를 0으로).
 *   태도(stance): comply 순응(경비가 느슨해지고 직원과 가까워짐) / watch 관찰(동선을 익힘 obs).
 *   경비(sec)는 해가 갈수록 느슨해지고(RULE.secDrift), 탈출에 실패하거나 다시 잡혀 오면 조인다.
 *   기회(opp): 정전·이송·화재·파업·감사. 도시 사건(비리 소식·위기·불황)이 잦게 한다. 30일 시간 상수로 식는다.
 *   직원(staff): 몇 년마다 바뀐다. 마음이 무른 사람(soft)이면 순응과 말 걸기로 믿음(trust)이 쌓이고,
 *     RULE.offerAt을 넘으면 문을 열어 주겠다고 한다. 그중 RULE.mole은 시험이다(밀고).
 *   탈출 확률 = (기본 + (obs − sec) × k + 기회 × 동선을 아는 만큼) × 다리(무릎·허리 손상). 실패하면 힘줄을 자르고(lab:cut knee),
 *     동선 기억 절반, 경비 +20, 30일 결박, 목덜미 칩.
 *
 * 나온 뒤(status 'out')
 *   추적(hunt 0~100, RULE.huntTau일 시간 상수, 칩이 있으면 바닥 RULE.chipFloor). 30을 넘으면 날마다 다시 잡힐 수 있다(recapture).
 *   칩은 부두 뒷골목 시술소에서 뺀다(신경 손상·감염). 신분을 바꾸면 추적이 식는다(칩 바닥은 남는다).
 *   상태 labSurvivor는 영구다.
 * 이벤트: lab:taken { how, stays }, lab:escaped { days, how }, lab:punished, lab:betrayed, lab:recaptured, lab:petition { why, weight },
 *   lab:cut { part, add }, lab:killed { cause, n }, lab:chipOut. 받는 것: identity:arrested·outed·exposed·changed, law:committed,
 *   market:marked, undying:revived. 몸은 market:check로 묻는다(죽지 않는 몸이 dmg·fixed를 채운다). */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const clamp01 = (x) => clamp(x, 0, 1);
  const r2 = (x) => Math.round(x * 100) / 100;

  // 실험: 구간 길이(일), 몇 날마다 한 번(every), 고를 무게(w), 한 번에 오르는 고통·스트레스·트라우마
  const PROTO = {
    bleed: { len: [21, 42], every: 1, w: 3, pain: 10, stress: 60, trauma: 5 },
    harvest: { len: [14, 28], every: 10, w: 2, pain: 90, stress: 600, trauma: 60 },
    death: { len: [14, 28], every: 6, w: 2, pain: 60, stress: 500, trauma: 80 },
    cold: { len: [14, 28], every: 7, w: 1, pain: 40, stress: 400, trauma: 40 },
    pain: { len: [21, 35], every: 3, w: 2, pain: 120, stress: 500, trauma: 50 },
    drug: { len: [21, 42], every: 1, w: 2, pain: 0, stress: 40, trauma: 10 },
    graft: { len: [28, 56], every: 14, w: 1, pain: 50, stress: 300, trauma: 30 },
  };
  const PROTOS = Object.keys(PROTO);
  // 적출 후보: 부위(죽지 않는 몸의 손상 이름), 한 번에 더하는 손상(to면 그 값으로)
  const HARVEST = {
    kidney: { add: 0.5 },
    liver: { add: 0.3 },
    lung: { add: 0.4 },
    eye: { add: 0.5 },
    spine: { add: 0.1, cap: 0.6 }, // 골수(허리뼈에 바늘). 걷지 못하게 되면 재료로도 못 쓰니 0.6에서 멈춘다
    heart: { to: 1 },
  };
  // 기회: 세기(탈출 확률에 더함)
  const OPP = { outage: 0.12, transfer: 0.15, fire: 0.2, strike: 0.1, audit: 0.08 };
  const OPPS = Object.keys(OPP);
  const ROLES = ['nurse', 'tech', 'guard', 'researcher'];
  const HOW = ['taken', 'signed', 'arrest', 'court', 'recapture'];

  const RULE = {
    foundationRate: 0.006, // 표적이 된 뒤 연구재단이 데리러 올 확률(하루), 추적(hunted) 심각도만큼 더
    signPay: 800000, // 동의서 사례금(물가 1)
    signDelay: 2,
    petitionGap: 180, // 청구가 기각되면 이만큼 지나야 다시
    revivalsAt: 6, // 병원에서 죽었다 깬 기록이 이만큼이면 청구
    // 체포 자리에서 넘겨질 확률 = 기본 + 파일·기록·햇수 + 표적이면
    arrest: { base: 0.3, file: 0.08, record: 0.04, year: 0.01, marked: 0.2, max: 0.9 },
    // 급식으로 붙잡는 값(원본 0~2000, 클수록 나쁨)
    fed: { hunger: 1000, thirst: 800, hygiene: 1400 },
    // 경비·동선
    secStart: 70,
    secBack: 20, // 다시 잡혀 오면 더함
    secFloor: 25,
    secDrift: 1.5, // 해마다 느슨해짐
    stanceSec: { comply: -0.25, watch: 0.15 }, // 30일마다
    stanceObs: { comply: 0.3, watch: 1.2 }, // 30일마다
    drugObs: 1.5, // 약물 구간 30일마다 지워지는 동선 기억
    obsNeed: 30, // 기회가 없을 때 탈출을 꾀하려면
    // 탈출 확률
    escBase: 0.02,
    escObs: 0.006, // (obs − sec)마다
    escMin: 0.005,
    escMax: 0.85,
    legLoss: 0.7, // 무릎·허리 손상 1이면 다리가 이만큼 덜 쓴다
    legMin: 0.25,
    fail: { knee: 0.25, sec: 20, obs: 0.5, restrain: 30 },
    // 기회
    oppPerYear: 1,
    oppTau: 30,
    oppMin: 0.02,
    oppCity: { ev_scandal: 3, ev_epidemic: 1.5, econ_crisis: 2, econ_slump: 1.3 },
    // 직원
    staffYears: [3, 8],
    soft: 0.3,
    trust: { comply: 2.5, watch: 0.8 }, // 30일마다
    talk: 3,
    coldCap: 50, // 마음이 굳은 직원은 믿음이 이만큼 넘지 않는다
    offerAt: 70,
    offerRate: 0.35, // 30일마다
    offerDays: 60,
    mole: 0.3,
    insiderEsc: 0.8,
    // 실험
    harvestInfect: 0.25,
    killCap: 30, // 한 번 정산에 죽였다 살리는 횟수 상한(빨리감기)
    stressCap: 0.85, // 진정제로 붙잡는 스트레스(한계 대비)
    // 나온 뒤
    huntStart: 60,
    huntChip: 30,
    huntTau: 240,
    chipFloor: 45,
    huntAt: 30,
    recaptureRate: 0.004, // 하루, 추적 100 기준
    washCool: 0.5,
    deathCool: 0.3,
    chipPrice: 60000, // 시술소에서 칩 빼기(현금, 물가 1)
    chipInfect: 0.4,
    chipNerve: 0.08,
    newsYears: 5, // 이만큼 갇혀 있으면 실종 기사
  };

  const E = (stat, v) => (stat.indexOf('PerHour') > 0 || stat === 'mind.mood' ? { stat, add: v } : { stat, mul: v });
  LU.conditions.define({
    id: 'inLab',
    effects: [E('need.hungerRate', 0), E('need.thirstRate', 0), E('need.hygieneRate', 0), E('mind.mood', -30), E('body.healRate', 0.7)],
  });
  LU.conditions.define({ id: 'labGraft', effects: [E('body.illness', 2), E('body.tirednessPerHour', 10), E('mind.mood', -6)] });
  LU.conditions.define({ id: 'labHunted', effects: [E('mind.stressPerHour', 5), E('mind.mood', -10)] });
  LU.conditions.define({ id: 'labChip', effects: [E('mind.mood', -4)] });
  LU.conditions.define({ id: 'labSurvivor', effects: [E('mind.mood', -10), E('mind.stressPerHour', 2), E('social.impression', 0.85), E('mind.focus', 0.9)] });

  const st = () => LU.state.sys('lab');
  const today = () => LU.state.core().day;
  const started = () => LU.state.core().lastStamp != null;
  const isUndying = () => LU.conditions.has('undying');
  const randInt = (a, b) => a + Math.floor(LU.rng.random() * (b - a + 1));
  const pick = (list) => list[Math.floor(LU.rng.random() * list.length)];

  function vars(V) {
    return V || (typeof State !== 'undefined' && State.variables ? State.variables : null);
  }

  /** 몸 상태를 죽지 않는 몸에 묻는다(몸값 시장과 같은 질의) */
  function body() {
    const q = { undying: false, dmg: {}, fixed: {} };
    LU.events.emit('market:check', q);
    return q;
  }

  const sys = LU.registerSystem({
    id: 'lab',
    RULE,
    init() {
      return {
        status: null, how: null, since: null, days: 0, stays: 0, pending: null, petitioned: null, revivals: 0,
        proto: null, protoUntil: null, stance: 'comply', obs: 0, sec: RULE.secStart, opp: null, staff: null,
        restrained: null, attempts: 0, chip: false, hunt: 0, escapes: 0, recaptured: 0, outDay: null, foundation: false,
        tally: { harvest: 0, deaths: 0, bags: 0, trials: 0 }, talked: null, scene: null, fresh: [], log: [], told: [],
      };
    },
  });

  /* ---------- 상태 ---------- */
  function setCond(id, on, sev) {
    if (on) {
      const c = LU.conditions.get(id);
      if (!c || Math.abs((c.severity == null ? 1 : c.severity) - sev) > 1e-6) LU.conditions.apply(id, { severity: sev, src: 'lab' });
    } else if (LU.conditions.has(id)) LU.conditions.remove(id);
  }

  function sync() {
    const s = st();
    const held = s.status === 'held';
    setCond('inLab', held, 1);
    setCond('labGraft', held && s.proto === 'graft', 1);
    setCond('labHunted', s.status === 'out' && s.hunt >= RULE.huntAt, clamp01(s.hunt / 100));
    setCond('labChip', s.status === 'out' && s.chip, 1);
    setCond('labSurvivor', s.stays > 0 && !held, 1);
  }

  /** 요약 줄: 정산 중이면 그 요약, 아니면 다음 정산에 */
  function say(report, key, v, level) {
    if (report) report(key, v || null, level || 'warn');
    else st().log.push({ key, vars: v, level: level || 'warn' });
  }

  /* ---------- 들어가는 길 ---------- */
  /** 데리러 올 사람을 정한다. urgent면 아무 평범한 화면에서, 아니면 밤거리·집에서. after: 이 날부터 */
  function summon(how, urgent, after) {
    const s = st();
    if (s.status === 'held' || !isUndying() || HOW.indexOf(how) < 0) return false;
    if (s.pending && s.pending.urgent && !urgent) return false;
    s.pending = { how, urgent: !!urgent, after: after != null ? after : today() };
    return true;
  }

  /** 법원에 연구 대상 심리를 청구한다(법이 사건을 연다) */
  function petition(why, weight) {
    const s = st();
    if (s.status === 'held' || !isUndying()) return false;
    if (s.petitioned != null && today() - s.petitioned < RULE.petitionGap) return false;
    s.petitioned = today();
    LU.events.emit('lab:petition', { why, weight: r2(weight || 0) });
    return true;
  }

  /** 체포된 죽지 않는 몸을 그 자리에서 넘겨받을 확률 */
  function arrestOdds(e) {
    const A = RULE.arrest;
    const marked = LU.conditions.has('marked') ? A.marked : 0;
    return clamp(A.base + A.file * (e.files || 0) + A.record * (e.records || 0) + A.year * (e.years || 0) + marked, 0, A.max);
  }

  function newProto(d, skip) {
    const s = st();
    const list = PROTOS.filter((p) => p !== skip);
    const total = list.reduce((a, p) => a + PROTO[p].w, 0);
    let r = LU.rng.random() * total;
    let p = list[list.length - 1];
    for (const id of list) {
      r -= PROTO[id].w;
      if (r < 0) {
        p = id;
        break;
      }
    }
    s.proto = p;
    s.protoUntil = d + randInt(PROTO[p].len[0], PROTO[p].len[1]);
    return p;
  }

  function newStaff(d) {
    const soft = LU.rng.random() < RULE.soft;
    const s = st();
    s.staff = { f: randInt(0, 23), l: randInt(0, 23), role: pick(ROLES), soft, trust: 0, since: d, until: d + randInt(RULE.staffYears[0] * 365, RULE.staffYears[1] * 365), offered: false, offerUntil: null, mole: false };
    return s.staff;
  }

  /** 끌려 들어간다(장면에서 부른다). 장면 줄을 돌려준다 */
  function intake(V) {
    V = vars(V);
    const s = st();
    if (s.status === 'held') return null;
    const how = (s.pending && s.pending.how) || 'taken';
    const back = how === 'recapture' || s.stays > 0;
    const d = today();
    s.pending = null;
    s.status = 'held';
    s.how = how;
    s.since = d;
    s.stays += 1;
    s.stance = 'comply';
    s.opp = null;
    s.restrained = null;
    if (back) {
      s.recaptured += how === 'recapture' ? 1 : 0;
      s.obs = r2(s.obs * 0.3);
      s.sec = clamp(Math.max(s.sec, RULE.secStart) + RULE.secBack, 0, 95);
      s.chip = true;
    } else {
      s.obs = 0;
      s.sec = RULE.secStart;
    }
    s.hunt = 0;
    feed(V); // 첫 급식: 굶주린 채 들어와도 여기서부터는 굶어 죽지 않을 만큼
    newProto(d);
    if (!s.staff || s.staff.until <= d) newStaff(d);
    const lines = [{ key: 'lab.intake.' + how }, { key: back ? 'lab.intake.back' : 'lab.intake.first' }];
    s.scene = { title: 'lab.scene.intake', lines, exits: [{ label: 'lab.exit.cell', to: 'LU Lab' }] };
    LU.events.emit('lab:taken', { how, stays: s.stays });
    if (how === 'recapture') LU.events.emit('lab:recaptured', {});
    LU.events.emit('news:item', { key: 'news.lab.missing', vars: {}, w: 2 });
    sync();
    return lines;
  }

  /* ---------- 안에서 ---------- */
  /** 다리: 무릎 손상(허리는 절반)이 클수록 덜 뛴다 */
  function legs(B) {
    B = B || body();
    const worst = Math.max(B.dmg.knee || 0, 0.5 * (B.dmg.spine || 0));
    return Math.max(RULE.legMin, 1 - RULE.legLoss * worst);
  }

  /** 기회가 탈출 확률에 더하는 몫(동선을 아는 만큼만 알아본다) */
  function oppBonus() {
    const s = st();
    if (!s.opp) return 0;
    return s.opp.power * (0.3 + 0.7 * (s.obs / 100));
  }

  function escapeOdds(B) {
    const s = st();
    const p = (RULE.escBase + RULE.escObs * (s.obs - s.sec) + oppBonus()) * legs(B);
    return r2(clamp(p, RULE.escMin, RULE.escMax));
  }

  /** 탈출을 꾀할 수 있는지: null이면 된다, 아니면 이유 키 */
  function cantEscape() {
    const s = st();
    if (s.status !== 'held') return 'lab.why.notHeld';
    if (s.restrained != null && today() < s.restrained) return 'lab.why.restrained';
    if (s.obs < RULE.obsNeed && !s.opp) return 'lab.why.noRoute';
    return null;
  }

  /** 실패: 힘줄, 기억, 경비, 결박, 칩 */
  function punish(lines, why) {
    const s = st();
    const F = RULE.fail;
    LU.events.emit('lab:cut', { part: 'knee', add: F.knee, why: 'punish' });
    s.obs = r2(s.obs * F.obs);
    s.sec = clamp(s.sec + F.sec, 0, 95);
    s.restrained = today() + F.restrain;
    s.opp = null;
    lines.push({ key: 'lab.punish.' + why });
    lines.push({ key: s.chip ? 'lab.punish.tendon' : 'lab.punish.chip' });
    s.chip = true;
    LU.events.emit('lab:punished', { why });
  }

  /** 문밖으로 나간다 */
  function getOut(lines, route, V) {
    const s = st();
    const days = today() - s.since;
    s.days += days;
    s.status = 'out';
    s.outDay = today();
    s.escapes += 1;
    s.hunt = RULE.huntStart + (s.chip ? RULE.huntChip : 0);
    s.restrained = null;
    s.opp = null;
    s.proto = null;
    s.foundation = false;
    lines.push({ key: 'lab.escape.out.' + route });
    lines.push({ key: 'lab.escape.after', vars: { years: Math.floor(days / 365), days } });
    if (s.chip) lines.push({ key: 'lab.escape.chip' });
    if (V) {
      LU.game.add('tiredness', 600, V);
      LU.game.add('pain', 40, V);
    }
    LU.events.emit('lab:escaped', { days, how: route });
    LU.events.emit('news:item', { key: 'news.lab.escaped.' + route, vars: {}, w: 3 });
    sync();
  }

  /** 혼자 탈출을 꾀한다 → 장면 { ok, lines } */
  function attempt(V) {
    V = vars(V);
    const s = st();
    if (cantEscape()) return null;
    const B = body();
    const p = escapeOdds(B);
    const kind = s.opp ? s.opp.kind : 'route';
    s.attempts += 1;
    const lines = [{ key: 'lab.escape.try.' + kind }];
    let ok = false;
    if (LU.rng.random() < p) {
      ok = true;
      getOut(lines, kind, V);
    } else punish(lines, 'caught');
    s.scene = { title: 'lab.scene.escape', lines, exits: ok ? [{ label: 'lab.exit.street', to: 'Danube Street' }] : [{ label: 'lab.exit.back', to: 'LU Lab' }] };
    sync();
    return { ok, lines, p };
  }

  /** 직원의 제안대로 나간다 */
  function insider(V) {
    V = vars(V);
    const s = st();
    const S = s.staff;
    if (s.status !== 'held' || !S || !S.offered) return null;
    s.attempts += 1;
    const name = staffName(S);
    const lines = [{ key: 'lab.insider.go', vars: { name } }];
    let ok = false;
    if (S.mole) {
      lines.push({ key: 'lab.insider.mole', vars: { name } });
      punish(lines, 'betrayed');
      LU.events.emit('lab:betrayed', {});
      S.offered = false;
      S.trust = 0;
      S.soft = false;
    } else if (LU.rng.random() < RULE.insiderEsc * legs()) {
      ok = true;
      getOut(lines, 'insider', V);
      s.staff = null; // 그 사람은 다음 날부터 안 나온다
    } else {
      lines.push({ key: 'lab.insider.caught', vars: { name } });
      punish(lines, 'caught');
      s.staff = null;
      newStaff(today());
    }
    s.scene = { title: 'lab.scene.escape', lines, exits: ok ? [{ label: 'lab.exit.street', to: 'Danube Street' }] : [{ label: 'lab.exit.back', to: 'LU Lab' }] };
    sync();
    return { ok, lines };
  }

  function setStance(x) {
    const s = st();
    if (s.status !== 'held' || (x !== 'comply' && x !== 'watch')) return null;
    s.stance = x;
    return x;
  }

  /** 직원에게 말을 건다(하루 한 번) */
  function talk() {
    const s = st();
    const S = s.staff;
    if (s.status !== 'held' || !S || s.talked === today()) return null;
    s.talked = today();
    S.trust = r2(Math.min(S.soft ? 100 : RULE.coldCap, S.trust + RULE.talk * (S.soft ? 1 : 0.5)));
    const band = S.trust >= RULE.offerAt ? 3 : S.trust >= 40 ? 2 : S.trust >= 15 ? 1 : 0;
    return { key: 'lab.talk.' + (S.soft ? 'soft' : 'cold') + band, vars: { name: staffName(S) } };
  }

  function staffName(S) {
    if (!S) return '';
    return LU.t('identity.first.' + S.f) + ' ' + LU.t('identity.last.' + S.l);
  }

  /** 실험 하나를 n번 한다 */
  function runProto(p, n, days, B, V, agg) {
    const s = st();
    const P = PROTO[p];
    if (n <= 0 && p !== 'bleed' && p !== 'drug' && p !== 'graft') return;
    if (p === 'bleed') {
      s.tally.bags += Math.round(days);
      if (LU.conditions.def('bloodLoss')) {
        const c = LU.conditions.get('bloodLoss');
        LU.conditions.apply('bloodLoss', { severity: Math.max(c ? c.severity : 0, 0.75), src: 'lab' });
      }
    } else if (p === 'harvest') {
      const got = [];
      for (let i = 0; i < Math.min(n, 12); i++) {
        const list = Object.keys(HARVEST).filter((x) => !B.fixed[x] && (B.dmg[x] || 0) < (HARVEST[x].cap || 0.95));
        if (!list.length) break;
        const part = pick(list);
        const H = HARVEST[part];
        LU.events.emit('lab:cut', { part, add: H.add, to: H.to, why: 'harvest' });
        LU.events.emit('undying:surgery', { part, kind: 'harvest', src: 'lab', infect: LU.rng.random() < RULE.harvestInfect });
        B.dmg[part] = H.to != null ? H.to : Math.min(1, (B.dmg[part] || 0) + H.add);
        s.tally.harvest += 1;
        agg.harvest += 1;
        if (got.indexOf(part) < 0) got.push(part);
      }
      for (const x of got) if (agg.parts.indexOf(x) < 0) agg.parts.push(x);
    } else if (p === 'death' || p === 'cold') {
      const k = Math.min(n, RULE.killCap);
      if (k > 0) {
        LU.events.emit('lab:killed', { cause: p === 'cold' ? 'cold' : 'lab', n: k });
        s.tally.deaths += k;
        agg[p] += k;
      }
    } else if (p === 'pain') {
      if (n > 0) LU.events.emit('lab:cut', { part: 'nerve', add: r2(Math.min(0.3, 0.015 * n)), why: 'pain' });
    } else if (p === 'drug') {
      s.obs = r2(Math.max(0, s.obs - (RULE.drugObs * days) / 30));
      if (days >= 7) LU.events.emit('lab:cut', { part: 'brain', add: r2(Math.min(0.15, 0.002 * days)), why: 'drug' });
    } else if (p === 'graft') {
      s.tally.trials += Math.max(1, n);
      if (n > 0) LU.events.emit('undying:surgery', { part: 'gut', kind: 'graft', src: 'lab', infect: LU.rng.random() < RULE.harvestInfect });
    }
    if (V) {
      const times = p === 'bleed' || p === 'drug' ? Math.min(days, 14) : Math.min(n, 10);
      LU.game.add('trauma', Math.round(P.trauma * times), V);
    }
  }

  /** 떼어 간 것 이름: 허리뼈 바늘은 골수로 */
  function partName(p) {
    return p === 'spine' ? LU.t('market.what.marrow') : LU.t('undying.part.' + p);
  }

  /** 굶어 죽지 않을 만큼만 먹이고, 호스로 씻긴다 */
  function feed(V) {
    if (!V) return;
    for (const k of Object.keys(RULE.fed)) {
      const cur = LU.game.get(k, V);
      if (cur > RULE.fed[k]) LU.game.add(k, RULE.fed[k] - cur, V);
    }
  }

  /** 갇혀 지낸 날들(정산 body 단계) */
  function stayDays(days, V, report) {
    const s = st();
    const B = body();
    let left = days;
    let d0 = today() - days;
    let last = s.proto;
    let guard = 0;
    const agg = { parts: [], harvest: 0, death: 0, cold: 0 };
    while (left > 0 && guard++ < 200) {
      if (s.protoUntil == null || s.protoUntil <= d0) {
        newProto(d0, last);
        last = s.proto;
      }
      const span = Math.min(left, Math.max(1, s.protoUntil - d0));
      const P = PROTO[s.proto];
      const want = span / P.every;
      let n = Math.floor(want);
      if (LU.rng.random() < want - n) n += 1;
      runProto(s.proto, n, span, B, V, agg);
      left -= span;
      d0 += span;
    }
    if (agg.harvest) say(report, 'lab.report.harvest', { parts: agg.parts.map(partName).join('·'), n: agg.harvest });
    if (agg.death) say(report, 'lab.report.death', { n: agg.death });
    if (agg.cold) say(report, 'lab.report.cold', { n: agg.cold });
    // 동선·경비·직원
    const months = days / 30;
    const restrained = s.restrained != null && today() < s.restrained;
    if (!restrained) s.obs = r2(clamp(s.obs + RULE.stanceObs[s.stance] * months, 0, 100));
    const secFloor = RULE.secFloor + 10 * s.recaptured;
    s.sec = r2(clamp(s.sec - (RULE.secDrift * days) / 365 + RULE.stanceSec[s.stance] * months, secFloor, 95));
    staffDays(days, report);
    oppDays(days, report);
    if (s.restrained != null && today() >= s.restrained) s.restrained = null;
    // 마지막 구간의 고통·스트레스
    if (V) {
      const P = PROTO[s.proto];
      const pain = LU.game.get('pain', V);
      if (pain < P.pain) LU.game.add('pain', P.pain - pain, V);
      // 쓸 만한 재료로 두려고 진정제로 붙잡는다: 스트레스는 한계의 RULE.stressCap까지만(그 위면 깎는다)
      const cap = LU.game.max('stress', V) * RULE.stressCap;
      const cur = LU.game.get('stress', V);
      const want = Math.min(cap, cur + P.stress);
      if (want !== cur) LU.game.add('stress', want - cur, V);
    }
    feed(V);
    const inside = today() - s.since;
    const years = Math.floor(inside / 365.2425);
    if (years >= RULE.newsYears && s.told.indexOf(years) < 0 && years % RULE.newsYears === 0) {
      s.told.push(years);
      LU.events.emit('news:item', { key: 'news.lab.years', vars: { years }, w: 1 });
    }
  }

  function staffDays(days, report) {
    const s = st();
    const d = today();
    if (!s.staff || s.staff.until <= d) {
      const had = s.staff;
      newStaff(d);
      if (had) say(report, 'lab.report.staff', { name: staffName(s.staff), role: LU.t('lab.role.' + s.staff.role) }, 'info');
    }
    const S = s.staff;
    const months = days / 30;
    S.trust = r2(Math.min(S.soft ? 100 : RULE.coldCap, S.trust + RULE.trust[s.stance] * months * (S.soft ? 1 : 0.5)));
    if (S.offered && S.offerUntil != null && d > S.offerUntil) {
      S.offered = false;
      S.offerUntil = null;
      S.trust = Math.max(0, S.trust - 20);
      say(report, 'lab.report.offerLapsed', { name: staffName(S) });
    }
    if (S.soft && !S.offered && S.trust >= RULE.offerAt && LU.rng.random() < 1 - Math.pow(1 - RULE.offerRate, months)) {
      S.offered = true;
      S.offerUntil = d + RULE.offerDays;
      S.mole = LU.rng.random() < RULE.mole;
      say(report, 'lab.report.offer', { name: staffName(S), days: RULE.offerDays });
    }
  }

  function oppDays(days, report) {
    const s = st();
    if (s.opp) {
      s.opp.power = r2(s.opp.power * Math.exp(-days / RULE.oppTau));
      if (s.opp.power < RULE.oppMin) s.opp = null;
    }
    let rate = RULE.oppPerYear;
    for (const id of Object.keys(RULE.oppCity)) if (LU.conditions.has(id)) rate *= RULE.oppCity[id];
    const p = 1 - Math.exp(-(rate * days) / 365);
    if (LU.rng.random() < p) {
      const kind = pick(OPPS);
      const age = LU.rng.random() * days; // 정산 구간 안 어디쯤 생겼는지
      const power = r2(OPP[kind] * Math.exp(-age / RULE.oppTau));
      if (power >= RULE.oppMin && (!s.opp || power > s.opp.power)) {
        s.opp = { kind, power, day: today() };
        say(report, 'lab.report.opp.' + kind, { days: Math.round(age) });
      }
    }
  }

  /* ---------- 나온 뒤 ---------- */
  function outDays(days, report) {
    const s = st();
    const floor = s.chip ? RULE.chipFloor : 0;
    s.hunt = r2(s.hunt > floor ? floor + (s.hunt - floor) * Math.exp(-days / RULE.huntTau) : floor);
    if (s.hunt < 1) s.hunt = 0;
    if (s.pending || !isUndying() || s.hunt < RULE.huntAt) return;
    const rate = RULE.recaptureRate * ((s.hunt - RULE.huntAt) / (100 - RULE.huntAt) + 0.25);
    if (LU.rng.random() < 1 - Math.pow(1 - rate, days)) {
      summon('recapture', false);
      say(report, 'lab.report.closing');
    }
  }

  /** 시술소에서 칩을 뺀다 */
  function chipPrice() {
    return Math.round(LU.pay.price(RULE.chipPrice) / 1000) * 1000;
  }
  function removeChip(V) {
    V = vars(V);
    const s = st();
    if (!s.chip || s.status === 'held') return null;
    const price = chipPrice();
    if (LU.game.get('money', V) < price || !LU.pay.charge(price, V, 'backroom')) return null;
    s.chip = false;
    const infect = LU.rng.random() < RULE.chipInfect;
    LU.events.emit('lab:cut', { part: 'nerve', add: RULE.chipNerve, why: 'chip' });
    LU.events.emit('undying:surgery', { part: 'nerve', kind: 'chip', src: 'black', infect });
    LU.events.emit('lab:chipOut', {});
    if (V) LU.game.add('pain', 50, V);
    sync();
    return { price, infect };
  }

  /** 명함 번호로 전화한다: 사례금을 받고 이틀 뒤 차가 온다 */
  function signPay() {
    return Math.round(LU.pay.price(RULE.signPay) / 1000) * 1000;
  }
  function sign(V) {
    V = vars(V);
    const s = st();
    if (s.status === 'held' || s.pending || !isUndying() || !LU.conditions.has('marked')) return null;
    const amount = signPay();
    LU.pay.income(amount, V, 'lab');
    summon('signed', false, today() + RULE.signDelay);
    return { amount, days: RULE.signDelay };
  }

  /* ---------- 정산 ---------- */
  LU.settle.on('body', (ctx) => {
    const s = st();
    const V = vars();
    if (V && V.statFreeze === true) return;
    if (s.status !== 'held') return;
    stayDays(ctx.days, V, ctx.report);
    for (const x of s.log) ctx.report(x.key, x.vars || null, x.level || 'info');
    s.log = [];
    sync();
  });

  LU.settle.on('npc', (ctx) => {
    const s = st();
    const V = vars();
    if (V && V.statFreeze === true) return;
    for (const x of s.log) ctx.report(x.key, x.vars || null, x.level || 'info');
    s.log = [];
    if (s.status === 'held') return;
    if (s.status === 'out') outDays(ctx.days, ctx.report);
    if (!isUndying()) return;
    // 표적이 된 몸은 연구재단이 데리러 온다
    if (!s.pending && LU.conditions.has('marked')) {
      const h = (LU.conditions.get('hunted') || {}).severity || 0;
      const rate = RULE.foundationRate * (1 + h);
      if (LU.rng.random() < 1 - Math.pow(1 - rate, ctx.days)) {
        summon('taken', false);
        say(ctx.report, 'lab.report.foundation');
      }
    }
    // 병원 기록이 쌓이면 청구
    if (s.revivals >= RULE.revivalsAt) {
      if (petition('records', s.revivals / 10)) s.revivals = 0;
    }
    sync();
  });

  /* ---------- 다른 시스템의 일 ---------- */
  const safe = (fn) => (e) => {
    try {
      if (started()) fn(e || {});
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  };
  // 형사에게 잡혔다(신분 시스템). 넘겨받으면 e.held = true
  LU.events.on('identity:arrested', safe((e) => {
    if (!e.undying || !isUndying() || st().status === 'held') return;
    if (LU.rng.random() < arrestOdds(e)) {
      e.held = true;
      summon('arrest', true);
    } else petition('arrest', (e.files || 0) * 0.2 + (e.records || 0) * 0.1);
  }));
  LU.events.on('identity:outed', safe(() => petition('outed', 0.5)));
  LU.events.on('identity:exposed', safe((e) => {
    if (e.undying && e.files > 0) petition('exposed', e.files * 0.2);
  }));
  LU.events.on('identity:changed', safe((e) => {
    const s = st();
    if (s.status !== 'out') return;
    const floor = s.chip ? RULE.chipFloor : 0;
    s.hunt = r2(Math.max(floor, s.hunt * (e.kind === 'death' ? RULE.deathCool : RULE.washCool)));
    if (s.pending && s.pending.how === 'recapture' && s.hunt < RULE.huntAt) s.pending = null;
    sync();
  }));
  LU.events.on('law:committed', safe((e) => summon('court', !e.absent)));
  LU.events.on('market:marked', safe(() => {
    st().foundation = true;
  }));
  LU.events.on('undying:revived', safe((e) => {
    if (e.cause === 'hospital') st().revivals += 1;
  }));

  LU.events.on('passage:end', () => {
    try {
      if (!started()) return;
      sync();
      const s = st();
      if (s.fresh.length) {
        LU.actions.noteNow(s.fresh.map((n) => LU.t(n.key, n.vars)), 'red');
        s.fresh = [];
      }
    } catch (e) {
      console.error('[LU] 연구소 갱신 실패', e);
    }
  });

  /* ---------- 화면 글 ---------- */
  // 화면 글은 한 해를 365일로 센다(햇수와 남은 날수가 어긋나지 않게)
  const yearsOf = (days) => Math.floor(days / 365);
  /** 갇힌 기간: 들어온 날이 1일째. 해가 안 찼으면 날만 쓴다(0년 0일째 같은 말을 피한다) */
  const heldFor = (inside) => {
    const y = yearsOf(inside);
    const d = inside - y * 365 + 1;
    return y > 0 ? LU.t('lab.held.years', { years: y, days: d }) : LU.t('lab.held.days', { days: d });
  };
  /** 짧게: 해가 찼으면 해만, 아니면 날만 */
  const heldShort = (days) => (days >= 365 ? LU.t('lab.held.yrs', { years: yearsOf(days) }) : LU.t('lab.held.d', { days: Math.max(0, Math.floor(days)) }));
  const obsBand = (x) => (x >= 70 ? 3 : x >= 40 ? 2 : x >= RULE.obsNeed - 10 ? 1 : 0);
  const secBand = (x) => (x >= 80 ? 3 : x >= 55 ? 2 : x >= 35 ? 1 : 0);
  const trustBand = (S) => (!S ? 0 : S.offered ? 4 : S.trust >= 40 ? 3 : S.trust >= 15 ? 2 : 1);
  const huntBand = (h) => (h >= 70 ? 3 : h >= RULE.huntAt ? 2 : h > 0 ? 1 : 0);

  /** 수용실이 그려지기 전에 지난 시간을 먼저 셈한다. 원래 모드 틱은 화면이 다 그려진 뒤(:passageend)라서,
   * 한 해를 버티고 나면 본문·링크가 한 해 전 프로토콜·날짜를 보여 준다. 뒤따르는 틱은 흐른 시간이 0이라 두 번 세지 않는다 */
  function catchUp() {
    try {
      if (typeof State === 'undefined' || !State.variables) return '';
      LU.state.ensure();
      LU.clock.tick(State.variables);
    } catch (e) {
      console.error('[LU] 연구소 시간 셈 실패', e);
    }
    return '';
  }

  /** 수용실 본문 */
  function cellText() {
    const s = st();
    if (s.status !== 'held') return LU.t('lab.cell.empty');
    const inside = today() - s.since;
    const parts = [LU.t('lab.cell.time', { held: heldFor(inside) }), LU.t('lab.proto.' + s.proto)];
    if (s.restrained != null && today() < s.restrained) parts.push(LU.t('lab.cell.restrained', { days: s.restrained - today() }));
    if (s.opp) parts.push(LU.t('lab.cell.opp.' + s.opp.kind));
    return parts.join('<br><br>');
  }
  function sceneTitle() {
    const sc = st().scene;
    return LU.t(sc ? sc.title : 'lab.scene.intake');
  }
  function sceneText() {
    const sc = st().scene;
    if (!sc) return LU.t('lab.scene.empty');
    return sc.lines.map((l) => LU.t(l.key, l.vars)).join('<br><br>');
  }

  LU.panel.row({
    id: 'lab',
    icon: 'flask',
    order: 14.7,
    get() {
      if (!started()) return null;
      const s = st();
      if (s.status === 'held') return { label: LU.t('lab.label'), desc: LU.t('lab.rowHeld', { held: heldShort(today() - s.since) }), level: 6, fill: 1 };
      if (s.status === 'out' && (s.hunt >= RULE.huntAt || s.chip)) return { label: LU.t('lab.huntLabel'), desc: LU.t('lab.hunt.' + huntBand(s.hunt)), level: [1, 3, 5, 6][huntBand(s.hunt)], fill: s.hunt / 100 };
      return null;
    },
  });

  LU.panel.add({
    id: 'lab',
    icon: 'flask',
    order: 11.7, // 몸값 다음
    html(V, esc) {
      if (!started()) return '';
      const s = st();
      if (!s.status && !s.pending) return '';
      let h = '<h4>' + esc(LU.t('lab.title')) + '</h4>';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      if (s.status === 'held') {
        const inside = today() - s.since;
        h += '<p class="lu-warn">' + esc(LU.t('lab.heldLine', { held: heldFor(inside), proto: LU.t('lab.protoName.' + s.proto) })) + '</p>';
        let ul = '';
        ul += li('', LU.t('lab.stance.' + s.stance), LU.t('lab.stanceDesc.' + s.stance));
        ul += li(obsBand(s.obs) >= 2 ? 'gold' : '', LU.t('lab.obs.' + obsBand(s.obs)), LU.t('lab.obsDesc'));
        ul += li(secBand(s.sec) >= 2 ? 'red' : '', LU.t('lab.sec.' + secBand(s.sec)), LU.t('lab.secDesc'));
        if (s.staff) ul += li(s.staff.offered ? 'gold' : '', LU.t('lab.staffLine', { name: staffName(s.staff), role: LU.t('lab.role.' + s.staff.role) }), LU.t('lab.trust.' + trustBand(s.staff)));
        if (s.opp) ul += li('gold', LU.t('lab.oppName.' + s.opp.kind), LU.t('lab.oppDesc'));
        if (!cantEscape()) ul += li('', LU.t('lab.odds', { pct: Math.round(escapeOdds() * 100) }), '');
        h += '<ul class="lu-conds">' + ul + '</ul>';
      } else if (s.status === 'out') {
        let ul = li(huntBand(s.hunt) >= 2 ? 'red' : '', LU.t('lab.hunt.' + huntBand(s.hunt)), LU.t('lab.huntDesc', { days: today() - s.outDay }));
        if (s.chip) ul += li('red', LU.t('lab.chipLine'), LU.t('lab.chipDesc'));
        h += '<ul class="lu-conds">' + ul + '</ul>';
      }
      if (s.pending && s.status !== 'held') h += '<p class="lu-warn">' + esc(LU.t('lab.pendingLine.' + s.pending.how)) + '</p>';
      const T = s.tally;
      if (s.stays) h += '<p class="lu-muted">' + esc(LU.t('lab.tallyLine', { held: heldShort(s.days + (s.status === 'held' ? today() - s.since : 0)), harvest: T.harvest, deaths: T.deaths, bags: T.bags })) + '</p>';
      return h;
    },
  });

  LU.lab = {
    PROTO, PROTOS, HARVEST, OPP, OPPS, HOW, RULE,
    body, summon, petition, arrestOdds, intake, legs, oppBonus, escapeOdds, cantEscape, attempt, insider, setStance, talk, staffName,
    stayDays, outDays, removeChip, chipPrice, sign, signPay, sync, catchUp, cellText, sceneTitle, sceneText, newProto, newStaff,
    _sys: sys,
  };
})(globalThis.LU);
