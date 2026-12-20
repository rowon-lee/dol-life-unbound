/* 죽지 않는 몸 (P5 영생, 1차): 원본 변신이 끝을 넘어가면 몸이 죽는 법을 잊는다.
 *
 * 얻는 길
 *   원본 변신(늑대·고양이·소·하피·여우·천사·타락천사·악마)은 단계가 끝(6, 타락천사 4)에 닿아도 쌓임 수치
 *   ($wolfbuild 등, 0~100)가 계속 오른다. 모드는 끝 단계에서 쌓임이 "선"(완성 문턱 + 20)을 넘은 만큼을 넘침으로 읽고,
 *   그 넘침이 하루하루 몸에 남는 양을 변이(drift, 0~100)로 쌓는다. 변신이 여럿 겹치면 더 빨리 쌓인다.
 *     25  돌아오지 않는 몸(상태 tfDrift): 더 먹고, 덜 앓고, 기분이 가라앉는다
 *     60  되돌릴 수 없는 선. 그 아래에서는 넘침이 없으면 천천히 빠지지만, 넘으면 다시는 줄지 않는다
 *     100 죽지 않는 몸(상태 undying, 영구). 변신이 풀려도 남는다
 *   원본 변신 설정을 꺼 두면(단계가 0) 이 길도 없다. 원본 변수는 LU.game.transforms로 읽기만 한다.
 *
 * 죽지 않는다는 것
 *   죽었어야 할 일이 생기면 몸은 다시 깨어난다(revive). 대신 고쳐지지 않는 손상(dmg, 부위별 0~1)이 남는다.
 *     hospital 원본에서 기절해 병원 침대로 실려 옴(med:hospitalized)   → 심장·뇌·폐. 병원 기록(records)도 하나 남는다
 *     sepsis   패혈증이 끝까지 감(의료가 undying:revived를 받고 패혈증을 지운다) → 신장·간·뇌
 *     starve   굶주림(starving)이 RULE.starveHours 넘게 이어짐           → 위장·간·심장
 *     cold     체온이 RULE.coldBody 밑으로 RULE.coldMinutes 넘게         → 손·신경·귀
 *   죽지는 않아도 몸이 틀어지는 일(wound): 깁스 없이도 너무 빨리 붙는 골절(body:healed) → 무릎·허리·손,
 *     맞음(city:assaulted) → 허리·무릎·눈·귀·신장, 사람들 앞 발작(mask:collapse seizure) → 뇌·신경.
 *   겉은 늙지 않아도 속은 닳는다: 1년에 RULE.wearPerYear번쯤 관절·감각·신경 어딘가가 조금씩(정산 body 단계, 빨리감기도 한 번에).
 *   손상은 줄지 않는다. 장기 이식·기계 부품은 다음 차례(P5 나머지).
 *   부위 손상은 상태 scar_<부위>(심각도 = 손상)로 걸고, 효과는 보정치로만(몸 쓰는 일·솜씨·집중·고통 바닥·생존 속도).
 *   가면은 scar_nerve(손떨림)·관절(통증)·scar_liver(냄새)를 티로 읽는다. 외형 그림은 그대로 두고 글로만 보여 준다.
 * 몸값 시장(market)이 market:check로 몸을 묻고(질의 객체에 dmg·fixed를 채워 줌), market:cut { part, add | to }로 떼어 간 만큼 손상을 더한다.
 * 이벤트: undying:drift { stage }, undying:gained, undying:revived { cause, deaths, parts }, undying:wounded { why, parts } */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const r3 = (x) => Math.round(x * 1000) / 1000;

  // 원본 변신: 단계 변수, 쌓임 변수, 끝 단계, 끝 단계가 되는 쌓임(원본 <<wolfTransform>> 등에서 확인)
  const TF = {
    wolf: { level: 'wolfgirl', build: 'wolfbuild', max: 6, full: 30 },
    cat: { level: 'cat', build: 'catbuild', max: 6, full: 50 },
    cow: { level: 'cow', build: 'cowbuild', max: 6, full: 30 },
    harpy: { level: 'harpy', build: 'birdbuild', max: 6, full: 30 },
    fox: { level: 'fox', build: 'foxbuild', max: 6, full: 30 },
    angel: { level: 'angel', build: 'angelbuild', max: 6, full: 50 },
    // 타락천사는 원본이 끝 단계(4)부터 쌓임을 더 올리지 않는다(30쯤에서 멈춤). 그래서 끝 단계로 지낸 날수로 넘침을 센다(byDays)
    fallen: { level: 'fallenangel', build: 'fallenbuild', max: 4, full: 30, byDays: true },
    demon: { level: 'demon', build: 'demonbuild', max: 6, full: 30 },
  };

  const E = (stat, v) => (stat.indexOf('PerHour') > 0 || stat === 'mind.mood' || stat === 'body.painFloor' ? { stat, add: v } : { stat, mul: v });

  // 부위 손상(심각도 1 = 그 기능을 잃음). 묶음은 화면 순서
  const PART = {
    heart: { group: 'organ', effects: [E('body.tirednessPerHour', 20), E('body.labour', 0.5), E('mind.stressPerHour', 6)] },
    lung: { group: 'organ', effects: [E('body.tirednessPerHour', 12), E('body.illness', 1.8), E('body.labour', 0.6)] },
    liver: { group: 'organ', effects: [E('body.healRate', 0.6), E('need.hygieneRate', 1.4), E('mind.mood', -6)] },
    kidney: { group: 'organ', effects: [E('need.thirstRate', 1.6), E('body.tirednessPerHour', 8)] },
    gut: { group: 'organ', effects: [E('need.hungerRate', 1.7), E('mind.mood', -5)] },
    knee: { group: 'joint', effects: [E('body.labour', 0.5), E('body.moveEfficiency', 0.7), E('body.injuryRisk', 1.6), E('body.painFloor', 8)] },
    spine: { group: 'joint', effects: [E('body.labour', 0.4), E('body.workPerf', 0.85), E('body.painFloor', 10)] },
    hand: { group: 'joint', effects: [E('body.workPerf', 0.6), E('body.painFloor', 5)] },
    nerve: { group: 'nerve', effects: [E('body.workPerf', 0.75), E('mind.stressPerHour', 4)] },
    brain: { group: 'nerve', effects: [E('mind.focus', 0.55), E('edu.studyGain', 0.5), E('mind.mood', -8)] },
    eye: { group: 'sense', effects: [E('mind.focus', 0.8), E('body.injuryRisk', 1.5), E('edu.studyGain', 0.7)] },
    ear: { group: 'sense', effects: [E('social.impression', 0.8), E('body.workPerf', 0.92)] },
    taste: { group: 'sense', effects: [E('mind.mood', -10)] },
  };
  const PARTS = Object.keys(PART);
  const GROUPS = ['organ', 'joint', 'nerve', 'sense'];

  // 죽었다 깨어나는 일: 손상되는 부위 후보, 한 부위에 남는 손상 범위
  const CAUSE = {
    hospital: { parts: ['heart', 'brain', 'lung'], hit: [0.12, 0.25] },
    sepsis: { parts: ['kidney', 'liver', 'brain'], hit: [0.2, 0.35] },
    starve: { parts: ['gut', 'liver', 'heart'], hit: [0.15, 0.3] },
    cold: { parts: ['hand', 'nerve', 'ear'], hit: [0.12, 0.25] },
    // 지하 연구소가 재려고 죽였다 살린다(lab:killed). 한 번은 가볍고, 횟수가 많다
    lab: { parts: ['heart', 'brain', 'lung', 'nerve'], hit: [0.03, 0.08] },
    // 특수 직업 현장에서 죽었다(specops:killed): 총·불·물·폭발
    duty: { parts: ['heart', 'lung', 'gut', 'brain', 'eye'], hit: [0.15, 0.3] },
    // 치명상으로 피가 다 빠져 죽었다(응급 구조 시스템 rescue:died)
    mortal: { parts: ['heart', 'brain', 'kidney', 'lung'], hit: [0.15, 0.3] },
  };
  // 죽지는 않아도 몸이 틀어지는 일
  const WOUND = {
    bone: { hit: [0.1, 0.25] }, // 부위는 골절 자리에서(BONE)
    beaten: { parts: ['spine', 'knee', 'eye', 'ear', 'kidney'], hit: [0.08, 0.2] },
    seizure: { parts: ['brain', 'nerve'], hit: [0.1, 0.2] },
    wear: { parts: ['knee', 'spine', 'hand', 'eye', 'ear', 'taste', 'nerve'], hit: [0.02, 0.06] },
  };
  const BONE = { legL: 'knee', legR: 'knee', torso: 'spine', armL: 'hand', armR: 'hand', head: 'brain' };

  const RULE = {
    lineOver: 20, // 끝 단계 완성 문턱 + 이만큼이 "선". 쌓임이 선을 넘은 비율이 넘침(0~1)
    // 날수로 세는 변신(타락천사): 끝 단계로 daysGrace일을 지나면 넘침이 생기고, daysRamp일 뒤 1.
    // 다른 변신이 완성 뒤 하루 +1씩 쌓여 선(+20)을 넘고 100에 닿는 속도와 같게 맞춘 값
    daysGrace: 20,
    daysRamp: 50,
    driftPerDay: 1.5, // 넘침 1이면 하루에 쌓이는 변이
    stackBonus: 0.5, // 끝을 넘은 변신이 하나 더 있을 때마다 배수 +
    driftTau: 40, // 넘침이 없을 때 변이가 빠지는 시간 상수(일), 선 아래에서만
    stage1: 25,
    lockAt: 60, // 되돌릴 수 없는 선
    gainAt: 100,
    starveHours: 96,
    coldBody: 34.5,
    coldMinutes: 60,
    twoParts: 0.4, // 깨어날 때 두 부위가 상할 확률
    wearPerYear: 2,
    mild: 0.35, // 손상 단계 경계(화면)
    grave: 0.7,
    showAt: 0.05, // 이만큼부터 상태로 건다
    newsRecords: 3, // 병원 기록이 이만큼 쌓이면 신문에 난다
  };

  LU.conditions.define({ id: 'tfDrift', effects: [E('need.hungerRate', 1.5), E('body.illness', 0.6), E('mind.mood', -8)] });
  LU.conditions.define({ id: 'undying', effects: [E('body.healRate', 2.5), E('body.illness', 0.5), E('mind.mood', -6)] });
  for (const p of PARTS) LU.conditions.define({ id: 'scar_' + p, effects: PART[p].effects });

  const st = () => LU.state.sys('undying');
  const now = () => LU.clock.now();
  const started = () => LU.state.core().lastStamp != null;
  const isUndying = () => LU.conditions.has('undying');

  function vars(V) {
    return V || (typeof State !== 'undefined' && State.variables ? State.variables : null);
  }

  function rnd(a, b) {
    return a + (b - a) * LU.rng.random();
  }

  /** 끝을 넘은 변신들: [{ id, over(0~1) }] (넘침이 0인 것은 뺀다) */
  function overflow(V) {
    const T = LU.game.transforms(vars(V) || {});
    const out = [];
    for (const id of Object.keys(TF)) {
      const d = TF[id];
      const x = T[id];
      if (!x || x.level < d.max) continue;
      let over;
      if (d.byDays) over = clamp01(((st().fallenDays || 0) - RULE.daysGrace) / RULE.daysRamp);
      else {
        const line = d.full + RULE.lineOver;
        over = clamp01((x.build - line) / (100 - line));
      }
      if (over > 0) out.push({ id, over: r3(over) });
    }
    return out;
  }

  /** 넘침이 하루에 남기는 변이 */
  function driftRate(V) {
    const o = overflow(V);
    if (!o.length) return 0;
    const sum = o.reduce((a, x) => a + x.over, 0);
    return RULE.driftPerDay * sum * (1 + RULE.stackBonus * (o.length - 1));
  }

  function stageOf(drift) {
    return drift >= RULE.gainAt ? 3 : drift >= RULE.lockAt ? 2 : drift >= RULE.stage1 ? 1 : 0;
  }

  /** 손상 단계: 0 없음, 1 금이 감, 2 망가짐, 3 기능을 잃음 */
  function level(x) {
    return x >= RULE.grave ? 3 : x >= RULE.mild ? 2 : x >= RULE.showAt ? 1 : 0;
  }

  /** 상태를 저장된 값에 맞춘다 */
  function sync() {
    const s = st();
    if (s.undying) {
      if (!isUndying()) LU.conditions.apply('undying', { severity: 1, src: 'undying' });
      if (LU.conditions.has('tfDrift')) LU.conditions.remove('tfDrift');
    } else if (s.drift >= RULE.stage1) {
      LU.conditions.apply('tfDrift', { severity: clamp01(s.drift / RULE.gainAt), src: 'undying' });
    } else if (LU.conditions.has('tfDrift')) LU.conditions.remove('tfDrift');
    for (const p of PARTS) {
      const x = s.dmg[p] || 0;
      const id = 'scar_' + p;
      if (x >= RULE.showAt) {
        const c = LU.conditions.get(id);
        if (!c || Math.abs(c.severity - x) > 1e-9) LU.conditions.apply(id, { severity: clamp01(x), src: 'undying' });
      } else if (LU.conditions.has(id)) LU.conditions.remove(id);
    }
  }

  /** 변이를 더한다. 문턱을 넘으면 알리고, 100이면 죽지 않는 몸이 된다. 넘은 단계를 돌려준다 */
  function addDrift(n, report) {
    const s = st();
    if (s.undying || !n) return 0;
    const before = stageOf(s.drift);
    s.drift = Math.round(Math.max(s.locked ? RULE.lockAt : 0, Math.min(RULE.gainAt, s.drift + n)) * 100) / 100;
    if (s.drift >= RULE.lockAt) s.locked = true;
    const after = stageOf(s.drift);
    if (after > before) {
      for (let k = before + 1; k <= after; k++) {
        if (k === 3) gain(report);
        else {
          (report || ((key, v, lv) => s.log.push({ key, level: lv })))('undying.report.stage' + k, null, 'warn');
          LU.events.emit('undying:drift', { stage: k });
        }
      }
    }
    sync();
    return after;
  }

  /** 죽지 않는 몸이 된다 */
  function gain(report) {
    const s = st();
    if (s.undying) return false;
    s.undying = true;
    s.drift = RULE.gainAt;
    s.locked = true;
    s.since = LU.state.core().day;
    (report || ((key, v, lv) => s.log.push({ key, level: lv })))('undying.report.gained', null, 'warn');
    sync();
    LU.events.emit('undying:gained', {});
    return true;
  }

  /** 부위들에 손상을 남긴다. 이미 기능을 잃은 부위면 같은 후보 안에서 아직 남은 곳으로 번진다. [{ part, add }] */
  function damage(candidates, range, n) {
    const s = st();
    const out = [];
    const pool = candidates.slice();
    for (let i = 0; i < n && pool.length; i++) {
      let left = pool.filter((p) => (s.dmg[p] || 0) < 1);
      if (!left.length) break;
      const p = left[Math.floor(LU.rng.random() * left.length)];
      pool.splice(pool.indexOf(p), 1);
      const before = s.dmg[p] || 0;
      s.dmg[p] = r3(Math.min(1, before + rnd(range[0], range[1])));
      const add = r3(s.dmg[p] - before);
      // 이식한 장기·기계 부품이 있는 자리면 그 바탕 손상도 같이 오른다(repair.js)
      if (s.parts && s.parts[p]) s.parts[p].base = r3(Math.min(1, s.parts[p].base + add));
      out.push({ part: p, add });
    }
    sync();
    return out;
  }

  /** 죽었어야 할 일 뒤에 다시 깨어난다. 죽지 않는 몸이 아니면 아무 일도 없다(null) */
  function revive(cause, opts) {
    opts = opts || {};
    const s = st();
    const C = CAUSE[cause];
    if (!s.undying || !C) return null;
    const T = now();
    if (s.lastRevive[cause] != null && T - s.lastRevive[cause] < 60) return null;
    s.lastRevive[cause] = T;
    s.deaths += 1;
    const parts = damage(C.parts, C.hit, LU.rng.random() < RULE.twoParts ? 2 : 1);
    if (cause === 'hospital') s.records += 1;
    s.fresh.push({ key: 'undying.revive.' + cause });
    for (const x of parts) s.fresh.push({ key: 'undying.hurt.' + level(s.dmg[x.part]), vars: { part: LU.t('undying.part.' + x.part), pct: left(x.part) } });
    s.log.push({ key: 'undying.report.revived.' + cause, vars: { n: s.deaths, parts: partNames(parts) }, level: 'warn' });
    LU.events.emit('undying:revived', { cause, deaths: s.deaths, parts: parts.map((x) => x.part) });
    if (cause === 'hospital' && s.records >= RULE.newsRecords) LU.events.emit('news:item', { key: 'news.undying.hospital', vars: {}, w: 1 + Math.min(2, s.records / 5) });
    return { cause, deaths: s.deaths, parts };
  }

  /** 연구소에서 n번 죽였다 살렸다(빨리감기라 한꺼번에). 줄 하나만 남긴다 */
  function killed(cause, n) {
    const s = st();
    const C = CAUSE[cause];
    if (!s.undying || !C || !(n > 0)) return null;
    n = Math.min(60, Math.floor(n));
    s.deaths += n;
    const parts = [];
    for (let i = 0; i < n; i++) parts.push(...damage(C.parts, C.hit, 1));
    LU.events.emit('undying:revived', { cause, deaths: s.deaths, parts: parts.map((x) => x.part), n });
    return parts;
  }

  /** 죽지는 않았지만 몸이 틀어진다(골절이 제멋대로 붙음, 맞음, 발작, 닳음) */
  function wound(why, opts) {
    opts = opts || {};
    const s = st();
    const W = WOUND[why];
    if (!s.undying || !W) return null;
    let cands = W.parts;
    if (why === 'bone') cands = [BONE[opts.part] || 'spine'];
    const hit = why === 'bone' && opts.care === 'cast' ? [W.hit[0] / 2, W.hit[1] / 2] : W.hit;
    const parts = damage(cands, hit, opts.n || 1);
    if (!parts.length) return null;
    if (why !== 'wear') for (const x of parts) s.fresh.push({ key: 'undying.wound.' + why, vars: { part: LU.t('undying.part.' + x.part), pct: left(x.part) } });
    LU.events.emit('undying:wounded', { why, parts: parts.map((x) => x.part) });
    return parts;
  }

  /** 부위에 남은 기능(%) */
  function left(p) {
    return Math.max(0, Math.round((1 - (st().dmg[p] || 0)) * 100));
  }

  /** 상한 부위 이름을 "심장·폐"처럼(겹치면 한 번) */
  function partNames(parts) {
    const ids = [];
    for (const x of parts) if (ids.indexOf(x.part) < 0) ids.push(x.part);
    return ids.map((p) => LU.t('undying.part.' + p)).join('·');
  }

  /** 손상 합(0~부위 수) */
  function total() {
    const s = st();
    return PARTS.reduce((a, p) => a + (s.dmg[p] || 0), 0);
  }

  const sys = LU.registerSystem({
    id: 'undying',
    RULE,
    init() {
      return {
        drift: 0, locked: false, undying: false, since: null, deaths: 0, records: 0,
        dmg: {}, starveH: 0, coldMin: 0, lastRevive: {}, fresh: [], log: [], fallenDays: 0,
        parts: {}, wait: {}, supp: null,
      };
    },
    migrate(s, from) {
      // 13: 타락천사 끝 단계로 지낸 날수
      if (from < 13 && s.fallenDays == null) s.fallenDays = 0;
      // 14: 이식·기계 부품(parts), 이식 대기(wait), 면역억제제(supp)
      if (from < 14) {
        if (!s.parts) s.parts = {};
        if (!s.wait) s.wait = {};
        if (s.supp === undefined) s.supp = null;
      }
    },
    onTick(minutes, ctx) {
      const s = ctx.state;
      const V = ctx.vars;
      if (V && V.statFreeze === true) return;
      if (!started() || !s.undying) return;
      // 굶어 죽었어야 할 만큼 굶었다(지하 연구소에 갇혀 있으면 굶기고 얼리는 것도 실험 일정대로만: 연구소 시스템이 센다)
      const lab = LU.conditions.has('inLab');
      if (LU.conditions.has('starving') && !lab) {
        s.starveH = Math.round((s.starveH + minutes / 60) * 100) / 100;
        if (s.starveH >= RULE.starveHours) {
          s.starveH = 0;
          revive('starve');
        }
      } else s.starveH = 0;
      // 얼어 죽었어야 할 만큼 식었다
      const W = LU.game.weather(V);
      if (!lab && W && typeof W.body === 'number' && W.body < RULE.coldBody) {
        s.coldMin += minutes;
        if (s.coldMin >= RULE.coldMinutes) {
          s.coldMin = 0;
          revive('cold');
        }
      } else s.coldMin = 0;
    },
  });

  /* ---------- 다른 시스템의 일 ---------- */
  const safe = (fn) => (e) => {
    try {
      fn(e || {});
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  };
  LU.events.on('med:hospitalized', safe((e) => {
    // 정신과 입원은 죽을 뻔한 일이 아니다. 치명상에서 심장이 안 멎고 실려 온 것(wound)도
    if (e.why !== 'psych' && e.why !== 'wound') revive('hospital');
  }));
  LU.events.on('body:healed', safe((e) => {
    if (e.type === 'fracture') wound('bone', { part: e.part, care: e.care });
  }));
  LU.events.on('city:assaulted', safe(() => wound('beaten')));
  // 병원에서 개조 수술을 받으면(개조 시스템) 검사 기록이 남는다
  LU.events.on('cyber:surgery', safe((e) => {
    if (e && e.src === 'hospital' && st().undying) st().records += 1;
  }));
  // 의원에서 얼굴을 고쳐도 검사 기록이 남는다(얼굴 고치기 시스템)
  LU.events.on('sculpt:done', safe((e) => {
    if (e && e.legal && st().undying) st().records += 1;
  }));
  // 기억 지우기: 의원 시술은 진료 기록이 남는다
  LU.events.on('wipe:done', safe((e) => {
    if (e && e.legal && st().undying) st().records += 1;
  }));
  // 내 정보 팔기: 건강 기록을 팔면 되살아난 기록도 같이 넘어간다
  LU.events.on('data:sold', safe((e) => {
    if (e && e.kind === 'health' && st().undying) st().records += 1;
  }));
  // 의료 보험 가입 검진: 피 검사가 기록으로 남는다
  LU.events.on('insure:screened', safe(() => {
    if (st().undying) st().records += 1;
  }));
  // 임상시험: 검사에 쓴 피와 조직이 기록으로 남는다
  LU.events.on('trial:sampled', safe(() => {
    if (st().undying) st().records += 1;
  }));
  LU.events.on('mask:collapse', safe((e) => {
    if (e.kind === 'seizure') wound('seizure');
  }));
  // 몸값 시장: 팔 만한 몸인지 묻는다(부위 손상, 이식·기계가 들어간 자리는 내 것이 아님)
  LU.events.on('market:check', safe((q) => {
    const s = st();
    q.undying = !!s.undying;
    q.dmg = Object.assign({}, s.dmg);
    q.fixed = {};
    for (const p of Object.keys(s.parts || {})) q.fixed[p] = s.parts[p].kind;
  }));
  // 몸값 시장: 떼어 간 만큼 그 부위 손상이 영구로 남는다(add 더함, to 그 값까지)
  LU.events.on('market:cut', safe((e) => {
    const s = st();
    if (!s.undying || !PART[e.part]) return;
    const x = s.dmg[e.part] || 0;
    const add = e.to != null ? Math.max(0, e.to - x) : Math.max(0, e.add || 0);
    if (add > 0) damage([e.part], [add, add], 1);
  }));

  // 지하 연구소: 떼어 간 만큼(lab:cut, 몸값 시장과 같은 꼴), 죽였다 살린 만큼(lab:killed)
  LU.events.on('lab:cut', safe((e) => {
    const s = st();
    if (!s.undying || !PART[e.part]) return;
    const x = s.dmg[e.part] || 0;
    const add = e.to != null ? Math.max(0, e.to - x) : Math.max(0, e.add || 0);
    if (add > 0) damage([e.part], [add, add], 1);
  }));
  // 술(술 시스템): 굳지 않는 간 대신 손상이 영구로 쌓이고, 금단 발작은 다른 발작처럼 몸을 틀어 놓는다
  LU.events.on('drink:liver', safe((e) => {
    const s = st();
    if (s.undying && e.add > 0) damage(['liver'], [e.add, e.add], 1);
  }));
  // 스모그(공기와 물): 낫지 않는 폐 대신 영생 폐 손상이 영구로 쌓인다
  LU.events.on('air:lung', safe((e) => {
    const s = st();
    if (s.undying && e.add > 0) damage(['lung'], [e.add, e.add], 1);
  }));
  LU.events.on('drink:seizure', safe(() => wound('seizure')));
  LU.events.on('specops:killed', safe(() => revive('duty')));
  LU.events.on('rescue:died', safe((e) => {
    if (e.undying) revive('mortal');
  }));
  LU.events.on('lab:killed', safe((e) => killed(e.cause, e.n || 1)));

  /* ---------- 정산 (body 단계) ---------- */
  LU.settle.on('body', (ctx) => {
    const s = st();
    const V = vars();
    if (V && V.statFreeze === true) return;
    // 타락천사 끝 단계로 지낸 날수(죽지 않는 몸이 된 뒤에도 센다)
    const T = LU.game.transforms(V || {});
    s.fallenDays = T.fallen.level >= TF.fallen.max ? (s.fallenDays || 0) + ctx.days : 0;
    if (!s.undying) {
      const rate = driftRate(V);
      if (rate > 0) addDrift(rate * ctx.days, ctx.report);
      else if (!s.locked && s.drift > 0) {
        s.drift = Math.round(s.drift * Math.exp(-ctx.days / RULE.driftTau) * 100) / 100;
        if (s.drift < 1) s.drift = 0;
      }
      if (s.drift >= RULE.stage1 && !s.undying) ctx.report('undying.report.drifting.' + stageOf(s.drift), null, 'warn');
    } else {
      // 패혈증이 끝까지 갔다: 의료가 받고 패혈증을 지운다
      const sep = LU.conditions.get('sepsis');
      if (sep && sep.severity >= 0.95) revive('sepsis');
      // 겉은 그대로인데 속은 닳는다
      const want = (RULE.wearPerYear * ctx.days) / 365;
      let n = Math.floor(want);
      if (LU.rng.random() < want - n) n += 1;
      const worn = [];
      for (let i = 0; i < n; i++) worn.push(...(wound('wear') || []));
      if (worn.length) ctx.report('undying.report.wear', { parts: partNames(worn) }, 'warn');
    }
    for (const x of s.log) ctx.report(x.key, x.vars || null, x.level || 'info');
    s.log = [];
    sync();
  });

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
      console.error('[LU] 죽지 않는 몸 갱신 실패', e);
    }
  });

  /* ---------- 화면 ---------- */
  LU.panel.row({
    id: 'undying',
    icon: 'pulse',
    order: 14,
    get() {
      if (!started()) return null;
      const s = st();
      if (s.undying) {
        const t = total();
        const lv = Math.min(6, 2 + Math.round(t * 2));
        return { label: LU.t('undying.label'), desc: LU.t('undying.rowDesc.' + Math.min(3, Math.ceil(t))), level: lv, fill: clamp01(t / 4) };
      }
      if (s.drift < RULE.stage1) return null;
      const g = stageOf(s.drift);
      return { label: LU.t('undying.driftLabel'), desc: LU.t('undying.stage.' + g), level: g === 2 ? 5 : 3, fill: s.drift / RULE.gainAt };
    },
  });

  LU.panel.add({
    id: 'undying',
    icon: 'pulse',
    order: 11.5, // 병 다음, 마음 앞
    html(V, esc) {
      if (!started()) return '';
      const s = st();
      const o = s.undying ? [] : overflow(V);
      if (!s.undying && s.drift <= 0 && !o.length) return '';
      let h = '';
      if (!s.undying) {
        h += '<h4>' + esc(LU.t('undying.driftTitle')) + '</h4>';
        const g = stageOf(s.drift);
        h += '<p' + (g >= 2 ? ' class="lu-warn"' : '') + '>' + esc(LU.t('undying.stageText.' + g)) + '</p>';
        if (o.length) h += '<p class="lu-muted">' + esc(LU.t('undying.over', { list: o.map((x) => LU.t('undying.tf.' + x.id)).join(', ') })) + '</p>';
        else if (s.drift > 0) h += '<p class="lu-muted">' + esc(LU.t(s.locked ? 'undying.lockedIdle' : 'undying.fading')) + '</p>';
        return h;
      }
      h += '<h4>' + esc(LU.t('undying.title')) + '</h4>';
      h += '<p class="lu-warn">' + esc(LU.t(s.deaths ? 'undying.deaths' : 'undying.noDeaths', { n: s.deaths })) + '</p>';
      const hurt = PARTS.filter((p) => level(s.dmg[p] || 0) > 0);
      if (hurt.length) {
        h += '<ul class="lu-conds">';
        for (const g of GROUPS) {
          for (const p of hurt.filter((q) => PART[q].group === g).sort((a, b) => s.dmg[b] - s.dmg[a])) {
            const lv = level(s.dmg[p]);
            h += '<li><span class="lu-cond' + (lv >= 2 ? ' red' : '') + '">' + esc(LU.t('undying.part.' + p)) + ' · ' + esc(LU.t('undying.lvPct', { lv: LU.t('undying.lv.' + lv), pct: left(p) })) + '</span> <span class="lu-muted">' + esc((LU.undying.partText && LU.undying.partText(p)) || LU.t('undying.partText.' + p)) + '</span>' + (LU.undying.partTag ? LU.undying.partTag(p, esc) : '') + '</li>';
          }
        }
        h += '</ul>';
      } else h += '<p class="lu-muted">' + esc(LU.t('undying.intact')) + '</p>';
      if (s.records > 0) h += '<p class="lu-muted">' + esc(LU.t('undying.records', { n: s.records })) + '</p>';
      if (LU.undying.panelExtra) h += LU.undying.panelExtra(esc);
      return h;
    },
  });

  LU.undying = {
    TF, PART, PARTS, CAUSE, WOUND, BONE, RULE,
    overflow, driftRate, stageOf, level, sync, addDrift, gain, damage, revive, killed, wound, total,
    _sys: sys,
  };
})(globalThis.LU);
