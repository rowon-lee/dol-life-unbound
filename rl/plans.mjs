// 하루 계획(묶음 행동): 학습 AI가 5분·10분짜리 링크 수천 개 대신 "출근한다", "단련한다", "치료받는다" 같은
// 계획 하나를 고르면, 환경이 그 계획을 실제 링크 여러 개로 풀어 누른다(사람이 "오늘은 일 가야지" 하고 길을 찾아가듯).
// 계획 안에서도 모드 링크만 누르고, 링크가 없으면 계획은 그만둔다. 경찰 장면·법 장면이 뜨면 계획을 멈추고 AI가 직접 고른다.
//
// 계획 = { id, label, available(env) → bool, next(env, prims) → 누를 링크 | null(끝) }
// prims는 env.prims()(지금 장소의 링크 + 다른 장소로 가기 + 잠·쉬기)다.

const pick = (prims, re) => prims.find((a) => re.test(a.key));
const PARK_HOURS = [6, 21];
const NEED = { thirst: 500, hunger: 500, hygiene: 900 };
const SICK = ['flu', 'pneumonia', 'infection', 'sepsis', 'bleeding'];

/** 그 장소로 가는 링크(직장·집은 묶인 이름) */
function goTo(env, prims, place) {
  if (env.here === place) return null;
  const key = place === env.workplace() ? '직장' : place === env.home() ? '집' : place;
  return pick(prims, new RegExp('^go\\|' + key.replace(/[|\\]/g, '\\$&') + '$'));
}

/** 그 장소의 링크가 있으면 누르고, 아니면 그리로 간다. 이미 갔는데 없으면 null */
function at(env, prims, place, re) {
  if (env.here === place) return pick(prims, re) || null;
  return goTo(env, prims, place);
}

const sys = (env, id) => env.LU.state.sys(id) || {};
const job = (env) => sys(env, 'career').job;
const has = (env, id) => env.LU.conditions.has(id);
const now = (env) => env.now();

/** 지금 근무 중이거나 곧(분) 시작하는 근무 */
function shift(env) {
  const J = job(env);
  if (!J) return null;
  const { LU } = env;
  const F = LU.career.JOBS[J.field];
  const n = now(env);
  if (J.worked.indexOf(n.dayIndex) >= 0) return null;
  const s = LU.career.shiftNow(F, n);
  if (s) return { now: true };
  const h = LU.career.hoursOf(F)[n.weekDay];
  if (!h) return null;
  const wait = h[0] * 60 - LU.career.RULE.earlyMin - n.minuteOfDay;
  return wait > 0 && wait <= 180 ? { now: false, wait } : null;
}

/** 지원할 수 있는 정예 부대 */
function openUnit(env) {
  const S = env.LU.specops;
  if (!S) return null;
  for (const u of Object.keys(S.UNITS)) if (S.eligible(u) && !S.applyBlock(u, env.V)) return u;
  return null;
}

// 직업 찾기는 정예 부대로 가는 바탕 직업 다섯과 쉬운 일 둘
export const HUNT = ['army', 'police', 'fire', 'coastguard', 'security', 'docks', 'cleaner'];

export const PLANS = [
  {
    id: 'care',
    label: '먹고 마시고 씻는다',
    available: (env) => env.V.thirst > NEED.thirst || env.V.hunger > NEED.hunger || env.V.hygiene > NEED.hygiene,
    next(env, prims, t) {
      const V = env.V;
      const tried = (t.tried = t.tried || new Set());
      const want = [];
      if (V.thirst > 100) want.push(/\|(water|houseWater)\|/);
      if (V.hunger > 150) want.push(/\|(meal|dish|houseCook|itemEat|snack)\|/);
      if (V.hygiene > 300) want.push(/\|(shower|houseWash)\|/, /\|washUp\|/);
      if (!want.length) return null;
      for (const re of want) {
        const a = pick(prims, re);
        if (a && !(t.done && t.done.has(a.key))) {
          (t.done = t.done || new Set()).add(a.key);
          return a;
        }
      }
      // 여기서 더 할 게 없으면 고아원은 부엌 → 화장실, 모드 집은 집에서 다 한다
      for (const p of env.home() === 'Bedroom' ? ['Kitchen', 'Bathroom'] : [env.home()]) {
        if (tried.has(p) || p === env.here) continue;
        tried.add(p);
        const g = goTo(env, prims, p);
        if (g) return g;
      }
      return null;
    },
  },
  {
    id: 'sleep',
    label: '집에 가서 잔다',
    available: (env) => env.V.tiredness > 400 || now(env).hour >= 22 || now(env).hour < 6,
    next(env, prims, t) {
      if (t.slept) return null;
      const s = pick(prims, /^sleep8$/);
      if (s) {
        t.slept = true;
        return s;
      }
      return goTo(env, prims, env.home());
    },
  },
  {
    id: 'work',
    label: '출근해서 일한다',
    available: (env) => !!shift(env),
    next(env, prims, t) {
      if (t.worked) {
        // 일을 마치면 근무지 권한(직원 식사·커피·휴게실)을 한 번 쓴다
        const p = !t.perk && pick(prims, /^직장\|jobPerk\|/);
        if (p) t.perk = true;
        return p || null;
      }
      const wp = env.workplace();
      if (!wp) return null;
      if (env.here !== wp) return goTo(env, prims, wp);
      const w = pick(prims, /^직장\|jobWork\|/);
      if (w) {
        t.worked = true;
        return w;
      }
      const s = shift(env);
      if (s && !s.now && !t.waited) {
        t.waited = true;
        return { key: 'idle', id: 'idle', arg: s.wait, minutes: s.wait, passage: env.here, label: '근무 시작을 기다린다' };
      }
      return null;
    },
  },
  {
    id: 'train',
    label: '몸을 단련한다',
    available: (env) => !env.LU.body.trainBlocked(env.V) && env.V.tiredness < 1300,
    next(env, prims, t) {
      if (t.trained) return null;
      const h = now(env).hour;
      const park = h >= PARK_HOURS[0] && h < PARK_HOURS[1];
      const a = park ? at(env, prims, 'Park', /\|train\|park$/) : at(env, prims, env.home(), /\|train\|home$/);
      if (a && /\|train\|/.test(a.key)) t.trained = true;
      return a;
    },
  },
  {
    id: 'doctor',
    label: '병원에서 치료받는다',
    available: (env) => env.LU.career.unfit() || SICK.some((id) => has(env, id)),
    next(env, prims, t) {
      if (t.seen) return null;
      const a = at(env, prims, 'Hospital Foyer', /\|medClinic(Bill)?\|/);
      if (a && /medClinic/.test(a.key)) {
        // 진료는 하루 한 번: 받은 날은 자정까지 다시 고를 수 없다
        t.seen = true;
        env._stall.doctor = env.minutes + 1440 - now(env).minuteOfDay;
      }
      return a;
    },
  },
  ...HUNT.map((f) => ({
    id: 'hunt|' + f,
    label: '구인 게시판에서 지원한다',
    available(env) {
      const { LU } = env;
      if (job(env)) return false;
      const s = sys(env, 'career');
      if (s.retry && s.retry[f] != null && now(env).dayIndex < s.retry[f]) return false;
      return !LU.career.blocker(f, env.V);
    },
    next(env, prims, t) {
      if (t.applied) return null;
      const a = at(env, prims, 'LU Jobs', new RegExp('\\|jobApply\\|' + f + '$'));
      if (a && /jobApply/.test(a.key)) t.applied = true;
      return a;
    },
  })),
  {
    id: 'quitSchool',
    label: '학교를 그만둔다',
    available: (env) => ((sys(env, 'education').school || {}).status || 'enrolled') === 'enrolled',
    next(env, prims, t) {
      if (t.quit) return null;
      const a = at(env, prims, 'LU School Office', /\|schoolQuit\|$/);
      if (a && /schoolQuit/.test(a.key)) t.quit = true;
      return a;
    },
  },
  {
    id: 'specops',
    label: '정예 부대 일을 한다',
    available(env) {
      const S = env.LU.specops;
      if (!S) return false;
      const s = S.st();
      if (s.call) return true;
      if (s.unit && s.tier === 0) return !S.drillBlock(env.V);
      return !s.unit && !!openUnit(env);
    },
    next(env, prims, t) {
      if (t.did) return null;
      const S = env.LU.specops;
      const s = S.st();
      const unit = s.unit || openUnit(env);
      if (!unit) return null;
      const place = S.UNITS[unit].place;
      const re = s.call ? /\|specopsOp\|/ : s.unit ? /\|specopsDrill\|/ : new RegExp('\\|specopsApply\\|' + unit + '$');
      const a = at(env, prims, place, re);
      if (a && /specops/.test(a.key)) t.did = true;
      return a;
    },
  },
  {
    id: 'ring',
    label: '싸움판에 나간다',
    available: (env) => {
      const h = now(env).hour;
      return (h >= 21 || h < 4) && env.V.tiredness < 1300;
    },
    next(env, prims, t) {
      if (t.fought) return null;
      const a = at(env, prims, 'Industrial Alleyways', /\|ring\|(defend|next|enter|up1|one)/) || (env.here === 'Industrial Alleyways' ? pick(prims, /\|ring\|/) : null);
      if (a && /\|ring\|/.test(a.key)) t.fought = true;
      return a;
    },
  },
  {
    id: 'gig',
    label: '부업 앱으로 배달한다',
    available: (env) => !has(env, 'noPhone') && !has(env, 'gigBanned') && env.V.tiredness < 1300,
    next(env, prims, t) {
      if (t.done) return null;
      const a = at(env, prims, 'High Street', /\|hsGig\|(delivery|flyer)$/);
      if (a && /hsGig/.test(a.key)) t.done = true;
      return a;
    },
  },
  {
    id: 'bank',
    label: '현금을 통장에 넣는다',
    available: (env) => env.V.money >= 5000,
    next(env, prims, t) {
      if (t.done) return null;
      const a = at(env, prims, 'LU Bank', /\|bank(Open|Deposit)\|/);
      if (a && /bankDeposit/.test(a.key)) t.done = true;
      return a;
    },
  },
  {
    id: 'crew',
    label: '뒷골목 일을 받는다',
    available: (env) => {
      const h = now(env).hour;
      return h >= 18 || h < 6;
    },
    next(env, prims, t) {
      if (t.done) return null;
      const a = at(env, prims, 'LU Den', /\|crewGig\|/);
      if (a && /crewGig/.test(a.key)) t.done = true;
      return a;
    },
  },
  {
    id: 'wait',
    label: '한 시간 쉰다',
    available: () => true,
    next(env, prims, t) {
      if (t.done) return null;
      t.done = true;
      return pick(prims, /^wait$/);
    },
  },
];

export const PLAN = Object.fromEntries(PLANS.map((p) => [p.id, p]));
// 계획 하나에서 누를 링크 수 상한(길을 못 찾고 맴도는 것 막기)
export const PLAN_MAX = 12;
