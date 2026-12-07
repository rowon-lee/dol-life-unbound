// 강화학습 실험용 환경: 원본 DoL 없이 모드(src/)만 Node에서 돌리고, 원본이 하던 일 몇 가지(시간 흐름에 따른 피로,
// 잠, 기절, 베일리 집세)는 여기서 흉내 낸다. 시험 틀(test/harness.mjs)과 같은 방식으로 모드를 불러온다.
//
//   const env = new LifeEnv({ seed: 1, days: 84 });
//   env.reset();
//   const acts = env.actions();          // 지금 할 수 있는 일 [{ key, label, ... }]
//   const r = env.step(acts[0]);         // { reward, done, log }
//
// 할 수 있는 일은 모드가 장소마다 붙이는 동작 링크를 그대로 모은다(LU.actions.available).
// 펼침 메뉴(구인 게시판 분야 → 직업 등)는 환경이 열어 보고 안쪽 링크까지 모은다.
// 장소를 옮기면 이동 시간(TRAVEL분)이 든다. 잠·쉬기는 환경이 더한 동작이다.
import { PLANS, PLAN, PLAN_MAX } from './plans.mjs';

// 시험 틀(test/harness.mjs)의 dol()과 같은 시각 흉내
const START = 86400 * 738400 + 25200; // 아무 날 07:00
const dol = (hours, sleepStat) => ({ startDate: START, timeStamp: Math.round(hours * 3600), sleepStat });

/** boot(새 전역) → 모드를 올린다. 씨앗은 init 전에 넣는다(시험 틀과 같음) */
export function loadMod(boot, seed) {
  const g = { console, performance, Math, State: { variables: {} } };
  g.globalThis = g;
  boot(g, g.State);
  g.State.variables.lu = { schema: g.LU.state.SCHEMA, core: { rng: seed >>> 0 }, sys: {}, conds: [] };
  g.LU.state.ensure();
  return g;
}

const TRAVEL = 10; // 다른 장소로 갈 때 드는 분
const MIN_STEP = 5; // 한 번 누를 때 적어도 드는 분
const STALL = 60; // 헛걸음한 계획을 다시 고를 수 없는 분
const FATIGUE_MAX = 2000;
const RENT = 10000; // 베일리 집세 £100 (원본 처음 값), 7일마다

// 원본 장소(모드 동작이 붙는 곳)와 모드 장소
export const PLACES = [
  'Bedroom', 'Kitchen', 'Bathroom', 'LU Home',
  'Office Lobby', 'LU Bank', 'LU Jobs', 'LU Training', 'LU Realty', 'LU Clinic',
  'Supermarket', 'Ocean Breeze', 'Pharmacy', 'Hospital Foyer', 'Town Hall', 'Police Station', 'LU Court',
  'Docks', 'LU Base', 'LU Fire Station', 'Pub', 'Museum', 'Spa', 'Dance Studio', 'Hairdressers', 'Pet Shop',
  'Cosmetics Store', 'Tailor Shop', 'Furniture Shop', 'Clothing Shop', 'Shopping Centre', 'Toy Shop',
  'Tattoo Parlour', 'Farmers Centre', 'Riding School', 'Bus Station', 'Soup Kitchen', 'Pound', 'Beach', 'Park',
  'Mer Pier', 'Arcade', 'Industrial Alleyways', 'LU Den', 'LU Pawnshop', 'LU Garage', 'LU Shop', 'LU Backroom',
  'LU Broker', 'Hallways', 'LU School Office',
  'High Street', 'Cliff Street', 'Oxford Street', 'Mer Street', 'Barb Street', 'Harvest Street', 'Danube Street',
  'Wolf Street', 'Starfish Street', 'Domus Street', 'Nightingale Street', 'Elk Street',
  'LU Scene', 'LU Mask Scene',
];

export const PLACE_KO = {
  Bedroom: '고아원 방', Kitchen: '고아원 부엌', Bathroom: '고아원 화장실', 'LU Home': '내 집',
  'Office Lobby': '사무실 로비', 'LU Bank': '은행', 'LU Jobs': '구인 게시판', 'LU Training': '시립 전문학교',
  'LU Realty': '부동산', 'LU Clinic': '3층 의원', Supermarket: '슈퍼마켓', 'Ocean Breeze': '오션 브리즈 카페',
  Pharmacy: '약국', 'Hospital Foyer': '병원 로비', 'Town Hall': '시청', 'Police Station': '경찰서', 'LU Court': '지방법원',
  Docks: '부두', 'LU Base': '해군 기지', 'LU Fire Station': '소방서', Pub: '술집', Museum: '박물관', Spa: '스파',
  'Dance Studio': '댄스 교습소', Hairdressers: '미용실', 'Pet Shop': '애완동물 가게', 'Cosmetics Store': '화장품 가게',
  'Tailor Shop': '양복점', 'Furniture Shop': '가구점', 'Clothing Shop': '옷 가게', 'Shopping Centre': '쇼핑센터',
  'Toy Shop': '장난감 가게', 'Tattoo Parlour': '타투 가게', 'Farmers Centre': '농민 센터', 'Riding School': '승마 학교',
  'Bus Station': '버스 터미널', 'Soup Kitchen': '무료 급식소', Pound: '유기견 보호소', Beach: '해변', Park: '공원',
  'Mer Pier': '메르 부두', Arcade: '오락실', 'Industrial Alleyways': '공장 골목', 'LU Den': '컨테이너 사무실',
  'LU Pawnshop': '전당포', 'LU Garage': '중고차 매매상', 'LU Shop': '내 가게', 'LU Backroom': '뒷골목 시술소',
  'LU Broker': '위조 브로커', Hallways: '학교 복도', 'LU School Office': '교무실',
  'High Street': '하이 거리', 'Cliff Street': '클리프 거리', 'Oxford Street': '옥스퍼드 거리', 'Mer Street': '메르 거리',
  'Barb Street': '바브 거리', 'Harvest Street': '하베스트 거리', 'Danube Street': '다뉴브 거리', 'Wolf Street': '울프 거리',
  'Starfish Street': '스타피시 거리', 'Domus Street': '도무스 거리', 'Nightingale Street': '나이팅게일 거리',
  'Elk Street': '엘크 거리', 'LU Scene': '장면', 'LU Mask Scene': '장면', 'Hospital Bed': '병원 침대',
};

// 누르면 시간 없이 메뉴만 펼치는 링크. 환경이 열어 보고 안쪽 링크를 모은다
const TOGGLES = new Set([
  'jobSector', 'jobField', 'eduBrowse', 'houseBrowse', 'hsMenu', 'itemOpen', 'powerOpen', 'vehMenu', 'bizOffice',
  'bizStaffMenu', 'maskKit', 'socPhone', 'socPerson', 'marketOpen', 'undyingDesk', 'pastSee', 'policeHide',
  'schoolQuitAsk', 'houseLeaveAsk', 'labStance', 'labEndure',
]);

// 고를 거리에서 빼는 링크: 소지품을 가방↔집으로 옮기기는 실제 게임에서 시간이 안 드는 정리 동작인데,
// 실험판에서는 5분짜리 '아무것도 안 하기'가 되어 학습 AI가 수만 번 누르며 시간을 버렸다(3차 학습)
const SKIP = new Set(['itemMove']);

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const CRIMES = ['assault', 'coercion', 'destruction', 'exposure', 'obstruction', 'prostitution', 'resisting', 'thievery', 'petty', 'trespassing'];
const OUTSIDE = /Street$|Alleyways|Beach|Park|Pier|Docks/;
const SCENE = 'LU Scene';
const START_POWER = 100 * (0.5 * 291 / 1000 + 0.5 * 3500 / 12000); // 원본 시작 몸의 힘

export class LifeEnv {
  constructor({ boot, seed = 1, days = 84, money = 500, plans = false } = {}) {
    this.boot = boot;
    this.plans = plans; // true면 학습 AI는 링크 대신 하루 계획(plans.mjs)을 고른다
    this.seed = seed;
    this.days = days;
    this.startMoney = money;
  }

  reset(seed = this.seed) {
    this.seed = seed;
    const ctx = loadMod(this.boot, seed);
    this.ctx = ctx;
    this.LU = ctx.LU;
    this.V = ctx.State.variables;
    this.minutes = 0; // 시작부터 흐른 분
    this.sleep = 0;
    this.here = 'Bedroom';
    Object.assign(this.V, dol(0, 0), {
      money: this.startMoney, tiredness: 300, stress: 1000, stressmax: 10000, trauma: 0, traumamax: 5000,
      hunger: 300, thirst: 300, hygiene: 200, pain: 0, renttime: 7, rentmoney: RENT, crime: {},
      sciencetrait: 0, mathstrait: 0, englishtrait: 0, historytrait: 0,
      // 원본 시작 몸: 근력 3500 / 체격 최대 12000(보통 몸), 체력 = 근력 비율 × 1000
      physique: 3500, physiquesize: 12000, physiqueuse: 0, athletics: 291,
    });
    // 원본 범죄 수치 $crime[종류] (경찰 수배가 이 합계로 오른다)
    for (const k of CRIMES) this.V.crime[k] = { current: 0, history: 0, daily: 0, count: 0 };
    this.scene = null; // 경찰 장면(원본 :passagerender가 화면을 바꾸는 것 흉내)
    this.tick('Bedroom');
    this.stats = { passouts: 0, rentMissed: 0, rentPaid: 0, arrests: 0, stops: 0, jailDays: 0 };
    this.score = this.growth();
    this.lastDay = 0;
    this.lastPlace = 'Bedroom';
    this._acts = null;
    this._plans = null;
    this._stall = {};
    return this;
  }

  /** 원본처럼 시간을 흘리고 모드 틱을 돌린다 */
  pass(min, { asleep = false } = {}) {
    const V = this.V;
    let left = Math.round(min);
    while (left > 0) {
      const step = Math.min(left, 60);
      left -= step;
      this.minutes += step;
      if (asleep) {
        this.sleep += step / 60;
        V.tiredness = clamp(V.tiredness - 4.2 * step, 0, FATIGUE_MAX); // 원본: 잔 한 시간에 250
      } else {
        V.tiredness = clamp(V.tiredness + step, 0, FATIGUE_MAX); // 원본: 1분에 1
      }
      // 원본: 불안 특성이 없으면 스트레스가 최대 밑일 때 1분에 1씩 준다(깨어 있든 자든)
      if (V.stress < V.stressmax) V.stress = clamp(V.stress - step, 0, V.stressmax);
      V.pain = clamp(V.pain - step / 2, 0, 200); // 원본: 고통은 한 시간에 30씩 준다(부상 고통 바닥은 몸 시스템이 다시 올린다)
      Object.assign(V, dol(this.minutes / 60, Math.floor(this.sleep)));
      this.LU.clock.tick(V);
      this.dailyOriginal();
    }
  }

  tick(passage) {
    this.ctx.State.passage = passage;
    this.V.outside = OUTSIDE.test(passage) ? 1 : 0; // 원본 패시지가 맨 앞에서 $outside를 정한다
    this.LU.clock.tick(this.V);
    this.LU.events.emit('passage:end', this.V);
  }

  /** 원본이 자정마다 하던 일 흉내: 베일리 집세 */
  dailyOriginal() {
    const day = Math.floor((this.minutes + 7 * 60) / 1440);
    if (day === this.lastDay) return;
    const n = day - this.lastDay;
    this.lastDay = day;
    const V = this.V;
    for (let i = 0; i < n; i++) {
      V.renttime -= 1;
      if (V.renttime > 0) continue;
      V.renttime = 7;
      if (V.money >= V.rentmoney) {
        V.money -= V.rentmoney;
        this.stats.rentPaid++;
        this.note('베일리가 집세 £' + V.rentmoney / 100 + '를 걷어 갔다.');
      } else {
        // 원본에서는 베일리가 벌을 준다. 여기서는 가진 돈을 다 뺏기고 스트레스·트라우마·고통을 받는다
        this.stats.rentMissed++;
        V.money = 0;
        V.stress = clamp(V.stress + 4000, 0, V.stressmax);
        V.trauma = clamp(V.trauma + 400, 0, V.traumamax);
        V.pain = 100;
        this.note('집세를 못 냈다. 베일리가 가진 돈을 다 가져가고 벌을 줬다.');
      }
    }
  }

  note(text) {
    (this.notes = this.notes || []).push(text);
  }

  /** 기절: 원본은 병원 침대에서 깨운다(배고픔·목마름·피로·위생 0). 모드가 응급 청구서를 낸다 */
  checkPassout() {
    const V = this.V;
    if (V.tiredness < FATIGUE_MAX && V.stress < V.stressmax) return false;
    this.stats.passouts++;
    this.note(V.stress >= V.stressmax ? '스트레스를 못 버티고 쓰러졌다. 병원 침대에서 깼다.' : '너무 지쳐 쓰러졌다. 병원 침대에서 깼다.');
    this.pass(8 * 60, { asleep: true });
    Object.assign(this.V, { hunger: 0, thirst: 0, tiredness: 0, hygiene: 0 });
    V.stress = Math.min(V.stress, V.stressmax * 0.6);
    V.trauma = clamp(V.trauma + 200, 0, V.traumamax);
    this.here = 'Hospital Bed';
    this.tick('Hospital Bed');
    return true;
  }

  /** 원본 판결실 흉내(Police Cell 주석의 규칙): 범죄 수치 합계로 사회봉사·공개 처벌·감옥을 정하고 수치를 지운다 */
  cell() {
    const { LU, V } = this;
    this.stats.arrests++;
    this.tick('Police Cell'); // 법이 범죄 수치를 적어 두고, 경찰 수배가 풀린다
    this.pass(60);
    const total = LU.game.crimes(V).total;
    const prior = this.stats.sentenced || 0;
    this.stats.sentenced = prior + 1;
    let kind = 'community';
    if (total > 5000 && prior > 0) kind = 'prison';
    else if (total >= 2500) kind = 'pillory';
    const passage = { community: 'Police Community Start', pillory: 'Police Pillory Start', prison: 'Police Prison Intro' }[kind];
    for (const k of CRIMES) V.crime[k].current = 0; // 원본 <<crimeClear>>
    this.tick(passage); // 법이 전과·벌금을 적는다
    if (kind === 'community') {
      this.pass(120);
      V.stress = clamp(V.stress + 300, 0, V.stressmax);
      this.note('사회봉사 명령을 받고 풀려났다.');
      this.here = 'Barb Street';
    } else if (kind === 'pillory') {
      this.pass(6 * 60);
      V.stress = clamp(V.stress + 3000, 0, V.stressmax);
      V.trauma = clamp(V.trauma + 300, 0, V.traumamax);
      this.note('시청 앞 칼에 여섯 시간 묶여 사람들 앞에 서 있었다.');
      this.here = 'Cliff Street';
    } else {
      const days = clamp(Math.ceil(total / 250), 1, 60);
      for (let d = 0; d < days; d++) {
        this.pass(1440);
        Object.assign(V, { hunger: 300, thirst: 300, tiredness: 200 });
        V.hygiene = Math.max(V.hygiene, 600);
        V.stress = clamp(V.stress + 150, 0, V.stressmax);
        V.trauma = clamp(V.trauma + 40, 0, V.traumamax);
      }
      this.stats.jailDays += days;
      this.note('감옥에서 ' + days + '일을 살고 부두로 나왔다.');
      this.here = 'Docks';
    }
  }

  /** 지금 직장 패시지(없으면 null) */
  workplace() {
    const job = (this.LU.state.sys('career') || {}).job;
    return job ? this.LU.career.JOBS[job.field].place : null;
  }

  home() {
    const h = this.LU.state.sys('housing');
    return h && h.home ? 'LU Home' : 'Bedroom';
  }

  /** 성장 점수: 순자산(£) + 직급·자격증·졸업장 + 힘이 오른 만큼 × 10 + 싸움판 순위 한 칸에 20 */
  growth() {
    const LU = this.LU;
    const sys = (id) => LU.state.sys(id) || {};
    const e = sys('economy');
    let net = this.V.money;
    if (e.bank) net += e.bank.balance || 0;
    if (e.loan) net -= e.loan.owed || 0;
    for (const b of sys('med').bills || []) net -= b.amount || 0;
    for (const f of sys('law').fines || []) net -= f.amount || 0;
    net -= sys('crew').debt || 0;
    const h = sys('housing').home;
    if (h) net += (h.deposit || 0) - (h.arrears || 0);
    const job = sys('career').job;
    if (job) net += job.owed || 0; // 일하고 아직 못 받은 급여(금요일에 들어온다)도 내 돈이다
    const ed = sys('education');
    const rank = job ? job.rank + 1 : 0;
    // 점수는 진급한 만큼(직급 × 100)과 수습을 넘긴 직장(+50)만 센다. 붙기만 해도 +100이면 AI가 지원만 되풀이한다(5차에서 찾음)
    const kept = job && LU.state.core().day >= job.probation ? 50 : 0;
    const certs = (ed.certs || []).length;
    const dips = (ed.diplomas || []).length;
    const fit = LU.body.fitness ? LU.body.fitness(this.V) : 0; // 단련한 몸 0~1
    // 힘(끝이 없음): 시작 몸(약 29)에서 오른 만큼. 싸움판 순위: 순위 밖 0, 1위 = 60칸
    const power = LU.body.power ? LU.body.power(this.V) : 0;
    const ring = (LU.state.sys('body') || {}).ring;
    const climb = ring ? Math.max(0, LU.body.RING.size + 1 - ring.rank) : 0;
    // 정예 부대 등급: 교육생 1 ~ 팀장 5, 한 단계에 150
    const so = LU.specops ? LU.specops.st() : null;
    const spec = so && so.tier != null ? so.tier + 1 : 0;
    this.parts = { net: net / 100, rank, certs, dips, fit: Math.round(fit * 100) / 100, power: Math.round(power), ring: ring ? ring.rank : null, spec, wage: job ? LU.career.wage(job.field, job.rank) / 100 : 0 };
    return net / 100 + (job ? job.rank * 100 : 0) + kept + certs * 50 + dips * 300 + (power - START_POWER) * 10 + climb * 20 + spec * 150;
  }

  /** 쓰러지기 전 경고 신호(퍼텐셜 보상 성형): 피로·스트레스가 차오를수록 낮다.
   * 잠·쉬기로 내려가면 그만큼 돌려받으니 최적 행동은 바뀌지 않고 배우는 속도만 빨라진다.
   * 끝까지 차면 응급 청구서(약 £450)만큼 */
  potential() {
    const V = this.V;
    const over = (x) => Math.max(0, x - 0.5) / 0.5;
    const t = over(V.tiredness / FATIGUE_MAX);
    const s = over(V.stress / V.stressmax);
    return -450 * (t * t + s * s);
  }

  now() {
    return this.LU.actions.nowInfo(this.V);
  }

  /** 지금 고를 수 있는 것: 계획 모드면 하루 계획(장면 화면에서는 그 화면의 링크), 아니면 링크 */
  actions() {
    if (!this.plans || this.scene || this.here === SCENE) return this.prims();
    if (this._plans) return this._plans;
    const out = [];
    for (const P of PLANS) {
      if ((this._stall[P.id] || 0) > this.minutes) continue;
      let ok = false;
      try {
        ok = P.available(this);
      } catch (e) {
        ok = false;
      }
      if (ok) out.push({ key: 'plan|' + P.id, id: 'plan', arg: P.id, minutes: 0, label: P.label, passage: this.here });
    }
    this._plans = out;
    return out;
  }

  /** 지금 장소에서 누를 수 있는 링크 */
  prims() {
    if (this._acts) return this._acts;
    const { LU, V } = this;
    const now = this.now();
    const out = [];
    // 경찰 장면: 고를 것만 있다(원본 화면이 통째로 바뀐다)
    if (this.scene) {
      for (const o of LU.police.options(this.scene.kind, V)) {
        if (o.disabled) continue;
        let label = o.label;
        try {
          label = LU.t(o.label, o.vars);
        } catch (e) {}
        out.push({ key: 'police|' + o.arg, passage: this.here, id: 'police', arg: o.arg, minutes: MIN_STEP, label });
      }
      this._acts = out;
      return out;
    }
    const seen = new Set();
    const push = (passage, a) => {
      const key = passage + '|' + a.id + '|' + (a.arg == null ? '' : typeof a.arg === 'object' ? JSON.stringify(a.arg) : a.arg);
      if (seen.has(key)) return;
      seen.add(key);
      let label = '';
      try {
        label = LU.t(a.label, a.vars);
      } catch (e) {
        label = a.label;
      }
      // 직장에서 하는 일은 직업이 달라도 같은 이름으로 배운다
      const k = passage === this.workplace() ? '직장|' + key.slice(passage.length + 1) : key;
      out.push({ key: k, passage, id: a.id, arg: a.arg, minutes: a.minutes || 0, to: a.to, wiki: a.wiki || '', label });
    };
    const leaves = (passage, depth) => {
      const list = LU.actions.available(passage, V, now);
      for (const a of list) {
        if (!a.id || a.disabled || a.note || SKIP.has(a.id)) continue;
        if (TOGGLES.has(a.id)) {
          if (depth >= 2) continue;
          const before = JSON.stringify(list.map((x) => x.id + ':' + x.arg));
          LU.actions.run(a.id, a.arg, V, now);
          const after = LU.actions.available(passage, V, now);
          if (JSON.stringify(after.map((x) => x.id + ':' + x.arg)) !== before) {
            for (const b of after) {
              if (!b.id || b.disabled || b.note || list.some((x) => x.id === b.id && x.arg === b.arg)) continue;
              if (TOGGLES.has(b.id)) {
                const inner = LU.actions.available(passage, V, now);
                LU.actions.run(b.id, b.arg, V, now);
                for (const c of LU.actions.available(passage, V, now)) {
                  if (!c.id || c.disabled || c.note || TOGGLES.has(c.id)) continue;
                  if (inner.some((x) => x.id === c.id && x.arg === c.arg)) continue;
                  push(passage, c);
                }
                LU.actions.run(b.id, b.arg, V, now); // 닫기
              } else push(passage, b);
            }
          }
          LU.actions.run(a.id, a.arg, V, now); // 닫기
          continue;
        }
        push(passage, a);
      }
    };
    leaves(this.here, 0);
    // 장면 화면(체포·판결 등)에서는 나가는 링크만 있다
    if (this.here === SCENE && out.length) {
      this._acts = out;
      return out;
    }
    // 다른 장소로 가기(이동 시간이 든다)
    for (const p of PLACES) {
      if (p === this.here || /^LU (Scene|Mask Scene)$/.test(p)) continue;
      if (p === 'LU Home' && this.home() !== 'LU Home') continue;
      out.push({ key: 'go|' + (p === this.workplace() ? '직장' : p === this.home() ? '집' : p), passage: p, id: 'go', minutes: TRAVEL, label: (PLACE_KO[p] || p) + '(으)로 간다' });
    }
    // 환경이 더한 동작
    const home = this.home();
    if (this.here === home) {
      out.push({ key: 'sleep8', passage: home, id: 'sleep', arg: 8, minutes: 480, label: '8시간 잔다' });
      out.push({ key: 'sleep4', passage: home, id: 'sleep', arg: 4, minutes: 240, label: '4시간 잔다' });
    }
    out.push({ key: 'wait', passage: this.here, id: 'wait', arg: 1, minutes: 60, label: '한 시간 쉰다' });
    // 원본 고아원 화장실의 샤워(위생 0). 모드 링크가 아니라 실험판이 흉내 낸다
    if (this.here === 'Bathroom') out.push({ key: 'Bathroom|shower|', passage: 'Bathroom', id: 'shower', minutes: 20, label: '샤워한다' });
    this._acts = out;
    return out;
  }

  /** 펼침 메뉴를 열고 동작을 누른다(실제 게임에서처럼) */
  press(a) {
    const { LU, V } = this;
    const now = this.now();
    const list = LU.actions.available(a.passage, V, now);
    if (list.some((x) => x.id === a.id && x.arg === a.arg)) return LU.actions.run(a.id, a.arg, V, now);
    // 메뉴 안쪽이면 메뉴를 연다
    for (const t of list) {
      if (!TOGGLES.has(t.id)) continue;
      LU.actions.run(t.id, t.arg, V, now);
      const l2 = LU.actions.available(a.passage, V, now);
      if (l2.some((x) => x.id === a.id && x.arg === a.arg)) return LU.actions.run(a.id, a.arg, V, now);
      for (const u of l2) {
        if (!TOGGLES.has(u.id) || list.some((x) => x.id === u.id && x.arg === u.arg)) continue;
        LU.actions.run(u.id, u.arg, V, now);
        if (LU.actions.available(a.passage, V, now).some((x) => x.id === a.id && x.arg === a.arg)) return LU.actions.run(a.id, a.arg, V, now);
        LU.actions.run(u.id, u.arg, V, now);
      }
      LU.actions.run(t.id, t.arg, V, now);
    }
    return null;
  }

  step(a) {
    if (a.id === 'plan') return this.runPlan(a);
    return this.stepPrim(a);
  }

  /** 계획 하나를 링크 여러 개로 풀어 누른다. 장면이 뜨거나 계획이 끝나면 멈춘다 */
  runPlan(a) {
    const P = PLAN[a.arg];
    const before = this.score;
    const t0 = this.minutes;
    const logs = [];
    const memo = {};
    let done = false;
    for (let i = 0; i < PLAN_MAX; i++) {
      if (this.scene || this.here === SCENE) break;
      const prim = P.next(this, this.prims(), memo);
      if (!prim) break;
      const r = this.stepPrim(prim);
      r.log.plan = P.label;
      logs.push(r.log);
      if (r.done) {
        done = true;
        break;
      }
    }
    // 길만 걷고 아무것도 못 했으면 그 계획은 한 시간 동안 고를 수 없다(헛걸음 되풀이 막기)
    if (logs.every((l) => l.id === 'go')) this._stall[P.id] = this.minutes + STALL;
    // 아무것도 못 했으면 15분을 쓴다(못 하는 계획을 공짜로 되풀이하지 않게)
    if (!logs.length) {
      const r = this.stepPrim({ key: 'idle', id: 'idle', arg: 15, minutes: 15, passage: this.here, label: P.label + ' (할 수 없었다)' });
      r.log.plan = P.label;
      logs.push(r.log);
      done = r.done;
    }
    const last = logs[logs.length - 1];
    const log = Object.assign({}, last, { t: t0, act: P.label, key: a.key, result: logs.map((l) => l.result).filter(Boolean).slice(-2).join(' '), notes: [].concat(...logs.map((l) => l.notes)) });
    return { reward: this.score - before, done, log, logs };
  }

  stepPrim(a) {
    const { LU, V } = this;
    this.notes = [];
    const t0 = this.minutes;
    const before = this.score;
    let result = '';
    if (a.id === 'go') {
      this.pass(TRAVEL);
      this.here = a.passage;
      result = (PLACE_KO[a.passage] || a.passage) + '에 왔다.';
    } else if (a.id === 'sleep') {
      this.pass(a.arg * 60, { asleep: true });
      result = '잤다.';
      // 원본 <<sleepeffects>>: 자는 동안 스트레스가 끝까지 찼으면 2000 내리고 트라우마
      if (V.stress >= V.stressmax) {
        V.stress -= 2000;
        V.trauma = clamp(V.trauma + 10, 0, V.traumamax);
        this.note('자는 동안 스트레스가 끝까지 찼다가 내려갔다. 트라우마가 올랐다.');
      }
    } else if (a.id === 'wait') {
      this.pass(60);
      result = '쉬었다.';
    } else if (a.id === 'shower') {
      this.pass(20);
      V.hygiene = 0;
      result = '샤워를 했다.';
    } else if (a.id === 'idle') {
      this.pass(Math.max(MIN_STEP, a.arg));
      result = '';
    } else if (a.id === 'police') {
      const back = this.scene.back;
      this.scene = null;
      LU.police.choose(a.arg, V, back);
      result = a.label;
      this.pass(MIN_STEP);
    } else {
      const r = this.press(a);
      if (r && r.key) {
        try {
          result = LU.t(r.key, r.vars);
        } catch (e) {
          result = r.key;
        }
      }
      // 링크 안의 원본 <<pass N>>(은신처 3일, 연구소 버티기 등)도 시간을 흘린다
      let extra = 0;
      for (const m of String(a.wiki || '').matchAll(/<<pass (\d+)>>/g)) extra += Number(m[1]);
      this.pass(Math.max(MIN_STEP, a.minutes) + extra); // 시간 없이 누르는 링크도 몇 분은 든다(같은 자리에서 맴돌지 않게)
      if (a.to && !/^LU (Scene|Mask Scene)$/.test(a.to)) this.here = a.to;
      else if (a.to) this.tick(a.to);
    }
    // 법·경찰이 장면을 남겼으면 그 화면으로(체포·검문 결과·재판). 판결실이면 원본 형벌 흉내
    const law = LU.state.sys('law');
    if (law && law.scene && this.here !== SCENE) this.here = SCENE;
    if (this.here === 'Police Cell') this.cell();
    if (this.here === SCENE && !(law && law.scene)) this.here = this.lastPlace || 'Barb Street';
    if (this.here !== SCENE) this.lastPlace = this.here;
    this.tick(this.here);
    this.checkPassout();
    // 원본 :passagerender 흉내: 경찰이 이 화면을 검문·잠복 장면으로 바꾼다
    if (!this.scene && LU.police) {
      const kind = LU.police.takeover(this.here, V, this.now());
      if (kind) {
        LU.police.begin(kind);
        this.scene = { kind, back: this.here };
        this.stats.stops++;
        this.note(kind === 'stake' ? '집 앞에 경찰이 기다리고 있었다.' : '경찰이 불러 세웠다.');
      }
    }
    this._acts = null;
    this._plans = null;
    this.score = this.growth();
    const day = this.minutes / 1440;
    const done = day >= this.days;
    const reward = this.score - before;
    const log = {
      t: t0, end: this.minutes, place: PLACE_KO[a.passage] || a.passage, act: a.label, key: a.key, id: a.id, result, notes: this.notes,
      score: Math.round(this.score), money: Math.round(this.parts.net), parts: { ...this.parts },
    };
    return { reward, done, log };
  }

  /** 학습 AI가 보는 상태(0~1 숫자들) */
  features() {
    const { LU, V } = this;
    const now = this.now();
    const job = (LU.state.sys('career') || {}).job;
    const p = this.parts || {};
    const f = [];
    const hour = now.hour;
    for (let b = 0; b < 6; b++) f.push(Math.floor(hour / 4) === b ? 1 : 0); // 시간대
    f.push(now.weekDay === 1 || now.weekDay === 7 ? 1 : 0); // 주말
    const lv = (x, max) => clamp(x / max, 0, 1);
    for (const [x, max] of [[V.hunger, 2000], [V.thirst, 2000], [V.tiredness, 2000], [V.hygiene, 2000], [V.stress, V.stressmax]]) {
      const v = lv(x, max);
      f.push(v, v > 0.6 ? 1 : 0);
    }
    const money = Math.max(0, p.net || 0);
    for (const m of [10, 50, 100, 300, 1000, 5000]) f.push(money >= m ? 1 : 0);
    f.push(job ? 1 : 0);
    let onShift = 0;
    try {
      onShift = job && LU.career.shiftNow(LU.career.JOBS[job.field], now) ? 1 : 0;
    } catch (e) {
      onShift = 0;
    }
    f.push(onShift);
    f.push(clamp((p.rank || 0) / 5, 0, 1), clamp((p.certs || 0) / 4, 0, 1), p.dips ? 1 : 0);
    f.push(V.renttime <= 1 ? 1 : 0, V.money >= V.rentmoney ? 1 : 0);
    const e = LU.state.sys('economy') || {};
    f.push(e.bank ? 1 : 0, (p.net || 0) < 0 ? 1 : 0);
    f.push(this.here === this.home() ? 1 : 0);
    // 몸: 체력·근력·근육통·단련, 경찰 수배 단계, 장면 화면
    f.push(clamp((V.athletics || 0) / 1000, 0, 1), clamp((V.physique || 0) / (V.physiquesize || 12000), 0, 1));
    f.push(LU.conditions.has('sore') ? 1 : 0, p.fit || 0, clamp((p.power || 0) / 300, 0, 1), p.ring ? clamp((LU.body.RING.size + 1 - p.ring) / LU.body.RING.size, 0, 1) : 0);
    f.push(LU.police ? clamp(LU.police.level() / 5, 0, 1) : 0, this.scene || this.here === SCENE ? 1 : 0);
    // 정예 부대: 등급, 출동 호출이 와 있는지
    const so = LU.specops ? LU.specops.st() : null;
    f.push(so && so.tier != null ? (so.tier + 1) / 5 : 0, so && so.call ? 1 : 0);
    // 학교를 떠났는지(정규 근무), 다쳐서 일할 몸이 아닌지(병가)
    f.push(LU.conditions.has('graduate') || LU.conditions.has('dropout') ? 1 : 0, LU.mod.value('body.labour', 1) < 0.5 ? 1 : 0);
    // 하루 계획에 쓰는 것: 근무가 3시간 안에 있는지, 아파서 일할 몸이 아닌지, 정예 부대에 지원할 수 있는지, 밤(싸움판·뒷골목)
    let soon = 0;
    try {
      if (job) {
        const F = LU.career.JOBS[job.field];
        const h = LU.career.hoursOf(F)[now.weekDay];
        soon = job.worked.indexOf(now.dayIndex) < 0 && h && now.minuteOfDay < h[1] * 60 - 60 && h[0] * 60 - now.minuteOfDay <= 180 ? 1 : 0;
      }
    } catch (e) {
      soon = 0;
    }
    let open = 0;
    if (LU.specops) for (const u of Object.keys(LU.specops.UNITS)) if (LU.specops.eligible(u)) open = 1;
    f.push(soon, LU.career.unfit() ? 1 : 0, open, hour >= 21 || hour < 4 ? 1 : 0, clamp((V.money || 0) / 100 / 1000, 0, 1));
    f.push(1); // 편향
    return f;
  }
}
