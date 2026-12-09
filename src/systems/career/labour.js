/* 노동 (직업 시스템 안, workplace.js 다음): 노조·파업, 이직 제안, 연차, 번아웃.
 *
 *   노조     업종마다 노조 힘 UNION[sector](공공 .7, 의료·노무 .6 … 음식 0, 혼자 하는 일은 없음). 수습이 끝나면 근무지에서 가입한다.
 *           가입하면 상사가 안다(꼰대·갑질은 눈 밖). 조합비는 급여의 1%. 조합원은 정리해고 확률 반, 괴롭힘 신고 +25%p,
 *           임금 체불 진정 +20%p.
 *   파업     노조가 있는 곳은 한 해에 힘 × 0.5번쯤(불황 1.5배·위기 2배·호황 0.7배) 파업을 3일 앞두고 알린다(3~10일).
 *           조합원은 알리는 날 파업에 넣어 그 근무일을 근무로 친다(급여 없음). 나가지 않고 출근하면(불참) 노조에서 쫓겨나고
 *           상사 눈에 들지만 180일 동안 `scabbed`(동료가 멀어짐). 조합원이 아니어도 파업에 나갈 수 있다(상사 눈 밖).
 *           파업 중 일하러 들어가면 근무마다 스트레스. 피켓에 나가면(하루 한 번 3시간) 이길 확률이 조금 오르고, 8% 몸싸움.
 *           끝나면 이길 확률 0.35 + 0.3 × 힘(+피켓, 경기): 이기면 모두 호봉 +4%(파업에 안 나간 사람도, 맨 위 + 25%p까지), 지면 나간 사람이
 *           상사 눈 밖·징계 경고·보복 해고(조합원 10%, 아니면 30%). 조합원에게는 끝날 때 파업 기금(못 받은 급여의 30%).
 *   이직 제안 인사평가 S·A(직급 1 이상, 공공 업종 아님, 그 회사 1년 이상, 다음 직급 자격·나이가 되고 그 직급 근속 연한의
 *           절반을 채움)면 25%·10%로 같은 직업 다른 회사가 한 직급 위를 제안한다(5일, 맨 위 직급은 없음). 옮기면 수습부터 다시, 상사·라이벌·노조·연차는 새로. 회사에 알려 붙잡기: S 60%·아니면 50%로 호봉 +5
 *           (상사 눈 −10, 호봉은 맨 위 + 10%p까지), 못 붙잡으면 상사 눈 −25이고 40%는 제안도 거둬진다.
 *   연차     정규 근무(졸업·자퇴 뒤)이고 수습이 끝나면 근속 한 해마다 15일 + 2년마다 1일(최대 25일). 내일·한 주(7일 안 근무일)·
 *           오늘(당일 통보) 쓸 수 있고 근무로 쳐 급여가 나온다. 상사 눈이 깎인다(꼰대는 더). 해가 바뀌면 남은 연차는
 *           공공·사무·의료는 수당으로 받고, 나머지는 사라진다.
 *   번아웃    지침 s.burn(0~100)이 근무 시간 × 업종 스트레스(갑질 ×1.3, 꼰대 ×1.1, 재택 ×0.6), 야근(×2), 스트레스가 높은 채 일함으로
 *           오르고 10일 시간 상수로 빠진다. 65 넘으면 상태 `burnout`(기분·집중·평가·스트레스), 55 밑이면 풀린다.
 *           85 넘으면 날마다 (지침 − 80) / 20 × 30%로 아침에 몸이 안 움직여 그날 근무를 못 한다(오늘 연차를 쓰면 결근이 아니다).
 *           직장을 옮기거나 그만둬도 지침은 남는다.
 * 난수는 자기 씨앗 s.lrng(시험은 LU.labour.rand). 저장: J.lab, s.burn.
 * 보내는 것: job:excused, job:scabbed, job:struck, job:strikeWon, job:strikeLost, job:offer, body:hurt, news:item. */
(function (LU) {
  'use strict';
  const C = LU.career;
  const JOBS = C.JOBS;
  const HOME = 'Bedroom';
  const st = () => LU.state.sys('career');
  const today = () => LU.state.core().day;
  const money = (p) => LU.game.money(p);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const chance = (p, days) => 1 - Math.pow(1 - clamp(p, 0, 1), days);
  const jobName = (f, r) => LU.t('job.' + f + '.' + r);
  function rand() {
    if (LU.labour && LU.labour.rand) return LU.labour.rand();
    const s = st();
    if (!s.lrng) s.lrng = { rng: (LU.state.core().rng ^ 0x165667b1) >>> 0 };
    return LU.rng._next(s.lrng);
  }

  // 업종 노조 힘(0이면 노조가 없다)
  const UNION = { public: 0.7, health: 0.6, labor: 0.6, media: 0.3, office: 0.2, shop: 0.2, culture: 0.1, food: 0 };
  // 해가 바뀔 때 남은 연차를 수당으로 주는 업종
  const LEAVE_PAY = { public: true, office: true, health: true };
  const RULE = {
    off: false, // 시험에서 끈다(harness quietWorkplace)
    union: { dues: 0.01, fav: { fair: 0, kkondae: 8, results: 5, abusive: 12, absent: 0 }, layoff: 0.5, report: 0.25, arrears: 0.2, ban: 365 },
    strike: {
      perYear: 0.5, econ: { econ_boom: 0.7, econ_slump: 1.5, econ_crisis: 2 }, notice: 3, len: [3, 10], gap: 120,
      win: 0.35, winPer: 0.3, picketWin: 0.02, picketMax: 0.15, econWin: { econ_boom: 0.1, econ_slump: -0.1, econ_crisis: -0.15 },
      raise: 4, stepCap: 25, joinFav: 10, crossFav: 10, lostFav: 15, warn: 0.2, warnOther: 0.35, fireMember: 0.1, fireOther: 0.3, fund: 0.3,
      scabStress: 150, scabDays: 180, picket: { minutes: 180, tired: 250, stress: -150, clash: 0.08, clashStress: 300 },
    },
    offer: { odds: { S: 0.25, A: 0.1 }, days: 5, step: 3, stay: 365, tenure: 0.5, counter: { S: 0.6, A: 0.5 }, counterStep: 5, counterCap: 10, counterFav: 10, failFav: 25, lapse: 0.4 },
    leave: { base: 15, per2y: 1, max: 25, fav: { today: 4, day: 1, week: 3 }, kkondae: 2.5, results: 1.5 },
    burn: { perHour: 0.5, tau: 10, ot: 2, abusive: 1.3, kkondae: 1.1, home: 0.6, stressed: 3, on: 65, off: 55, freeze: 85, freezeOdds: 0.3 },
  };

  LU.conditions.define({ id: 'burnout', effects: [{ stat: 'mind.mood', add: -16 }, { stat: 'mind.focus', mul: 0.8 }, { stat: 'mind.stressPerHour', add: 6 }, { stat: 'career.review', add: -5 }, { stat: 'social.impression', mul: 0.95 }] });
  LU.conditions.define({ id: 'scabbed', effects: [{ stat: 'mind.mood', add: -6 }, { stat: 'social.impression', mul: 0.95 }] });

  const F_ = (J) => JOBS[J.field];
  const sector = (J) => F_(J).sector;
  const freelance = (J) => F_(J).place === HOME;
  const strength = (J) => (freelance(J) ? 0 : UNION[sector(J)] || 0);
  function ensure(J) {
    if (!J.lab) J.lab = { union: false, ban: null, strike: null, last: null, offer: null, lv: null, frozen: null };
    return J.lab;
  }
  const member = (J) => !!(J && J.lab && J.lab.union);
  function bossFav(J, x) {
    if (J.boss) J.boss.fav = clamp(J.boss.fav + x, 0, 100);
  }
  function econ(map) {
    for (const k of Object.keys(map)) if (LU.conditions.has(k)) return map[k];
    return null;
  }
  /** 근무일 목록(from~to, 둘 다 포함) */
  function shiftDays(J, from, to) {
    const h = C.hoursOf(F_(J));
    const out = [];
    for (let d = from; d <= to; d++) if (h[LU.clock.weekDay(d)]) out.push(d);
    return out;
  }
  const hoursOn = (J, d) => {
    const h = C.hoursOf(F_(J))[LU.clock.weekDay(d)];
    return h ? h[1] - h[0] : 0;
  };

  /* ---------- 번아웃 ---------- */
  function burnNow() {
    const s = st();
    const d = today();
    if (!s.burn) s.burn = { v: 0, at: d };
    if (d > s.burn.at) {
      s.burn.v *= Math.exp(-(d - s.burn.at) / RULE.burn.tau);
      s.burn.at = d;
    }
    return s.burn;
  }
  function addBurn(x) {
    if (RULE.off || !(x > 0)) return;
    const B = burnNow();
    B.v = clamp(B.v + x, 0, 100);
    burnCond();
  }
  function burnCond() {
    const v = burnNow().v;
    const R = RULE.burn;
    if (v >= R.on || (v >= R.off && LU.conditions.has('burnout'))) LU.conditions.apply('burnout', { severity: clamp((v - 40) / 50, 0.3, 1), src: 'career' });
    else if (LU.conditions.has('burnout')) LU.conditions.remove('burnout');
  }
  const frozen = (J, d) => !RULE.off && !!J && !!J.lab && J.lab.frozen === d;

  /* ---------- 근무(career.js jobWork) ---------- */
  function shift(J, o, V) {
    if (RULE.off) return [];
    const L = ensure(J);
    const K = LU.workplace ? LU.workplace.CULTURE[sector(J)] || LU.workplace.CULTURE.office : { stress: 1 };
    const R = RULE.burn;
    let x = o.hours * R.perHour * K.stress;
    if (J.boss && J.boss.t === 'abusive') x *= R.abusive;
    else if (J.boss && J.boss.t === 'kkondae') x *= R.kkondae;
    if (o.home) x *= R.home;
    const smax = V && typeof V.stressmax === 'number' && V.stressmax > 0 ? V.stressmax : 10000;
    if (V && typeof V.stress === 'number' && V.stress / smax > 0.7) x += R.stressed;
    addBurn(x);
    const lines = [];
    // 파업 중에 일하러 들어갔다
    const S = L.strike;
    const d = today();
    if (S && S.choice !== 'join' && d >= S.from && d <= S.to && !o.home) {
      LU.game.add('stress', RULE.strike.scabStress, V);
      lines.push({ key: 'lbr.scabShift' });
    }
    return lines;
  }

  /* ---------- 정리해고·급여·평가(career.js) ---------- */
  const layoffMul = (J) => (RULE.off || !member(J) ? 1 : RULE.union.layoff);
  const reportBonus = (J) => (RULE.off || !member(J) ? 0 : RULE.union.report);
  const arrearsBonus = (A) => (RULE.off || !A || !A.union ? 0 : RULE.union.arrears);
  function payday(J, pay, ctx) {
    if (RULE.off || !member(J) || pay <= 0) return pay;
    const dues = Math.round(pay * RULE.union.dues);
    if (dues > 0) ctx.report('lbr.dues', { amount: money(dues) });
    return pay - dues;
  }
  function reviewed(J, g, d, ctx) {
    if (RULE.off) return;
    const L = ensure(J);
    const p = RULE.offer.odds[g];
    if (!p || L.offer || freelance(J) || sector(J) === 'public' || J.rank < 1 || d < J.probation) return;
    // 한 회사에 한 해는 있어야 하고(철새는 안 부른다), 다음 직급 자격·나이가 되고, 그 직급 근속 연한의 절반은 채웠어야 한다
    if (d - J.since < RULE.offer.stay) return;
    const P = C.promotion(J, d);
    if (!P || P.miss.indexOf('qual') >= 0 || P.miss.indexOf('age') >= 0 || P.days < P.need.days * RULE.offer.tenure) return;
    if (rand() >= p) return;
    L.offer = { to: P.to, step: RULE.offer.step, until: d + RULE.offer.days, countered: false, g };
    ctx.report('lbr.offer', { job: jobName(J.field, P.to), days: RULE.offer.days });
    LU.events.emit('job:offer', {});
  }

  /* ---------- 파업 ---------- */
  function joinDays(J, S, from) {
    for (const x of shiftDays(J, Math.max(from, S.from), S.to)) if (J.worked.indexOf(x) < 0) J.worked.push(x);
  }
  function unjoinDays(J, S, from) {
    const a = Math.max(from, S.from);
    J.worked = J.worked.filter((x) => x < a || x > S.to);
  }
  function endStrike(J, S, V, ctx) {
    const L = J.lab;
    L.strike = null;
    L.last = today();
    const R = RULE.strike;
    const p = clamp(R.win + R.winPer * strength(J) + Math.min(R.picketMax, R.picketWin * (S.pk || 0)) + (econ(R.econWin) || 0), 0.05, 0.95);
    const won = rand() < p;
    const joined = S.choice === 'join';
    LU.events.emit('news:item', { key: won ? 'news.strike.won' : 'news.strike.lost', vars: { place: LU.t('place.' + J.field) }, w: 2 });
    // 파업 기금: 못 받은 급여의 30%(조합원)
    if (joined && S.member && L.union) {
      const hours = shiftDays(J, S.from, S.to).reduce((a, x) => a + hoursOn(J, x), 0);
      const fund = Math.round(C.payRate(J, today()) * hours * R.fund);
      if (fund > 0) {
        LU.pay.income(fund, V, 'union');
        ctx.report('lbr.fund', { amount: money(fund) });
      }
    }
    if (won) {
      J.step = Math.max(J.step || 0, Math.min(C.RULE.stepMax + R.stepCap, (J.step || 0) + R.raise));
      ctx.report(joined ? 'lbr.strikeWon' : 'lbr.strikeWonScab', { raise: R.raise, wage: money(C.payRate(J, today())) }, 'good');
      if (joined) LU.events.emit('job:strikeWon', {});
      return;
    }
    if (!joined) {
      ctx.report('lbr.strikeLostOut', null);
      return;
    }
    LU.events.emit('job:strikeLost', {});
    bossFav(J, -R.lostFav);
    const mem = L.union;
    if (rand() < (mem ? R.fireMember : R.fireOther)) {
      J.fireNext = 'job.firedStrike';
      ctx.report('lbr.strikeLost', null, 'bad');
      return;
    }
    if (rand() < (mem ? R.warn : R.warnOther)) {
      J.warnings += 1;
      if (J.warnings >= C.RULE.fireAt) J.fireNext = 'job.firedStrike';
      ctx.report('lbr.strikeDiscipline', { n: J.warnings, max: C.RULE.fireAt }, 'bad');
      return;
    }
    ctx.report('lbr.strikeLost', null, 'warn');
  }

  /* ---------- 연차 ---------- */
  function leaveInfo(J, d) {
    if (freelance(J) || !J.full || d < J.probation) return null;
    const L = ensure(J);
    const yr = Math.floor((d - J.since) / 365);
    if (!L.lv || L.lv.yr !== yr) L.lv = { yr, used: 0 };
    const total = Math.min(RULE.leave.max, RULE.leave.base + Math.floor(yr / 2) * RULE.leave.per2y);
    return { total, used: L.lv.used, left: Math.max(0, total - L.lv.used) };
  }
  /** 해가 바뀌었다: 남은 연차 정리 */
  function leaveYear(J, d, ctx) {
    const L = ensure(J);
    if (!L.lv || freelance(J)) return;
    const yr = Math.floor((d - J.since) / 365);
    if (L.lv.yr === yr) return;
    const total = Math.min(RULE.leave.max, RULE.leave.base + Math.floor(L.lv.yr / 2) * RULE.leave.per2y);
    const left = Math.max(0, total - L.lv.used);
    L.lv = { yr, used: 0 };
    if (!left) return;
    if (LEAVE_PAY[sector(J)]) {
      const h = C.hoursOf(F_(J));
      const keys = Object.keys(h);
      const avg = keys.reduce((a, k) => a + (h[k][1] - h[k][0]), 0) / Math.max(1, keys.length);
      const amt = Math.round(C.payRate(J, d) * avg * left);
      J.owed += amt;
      ctx.report('lbr.leavePaid', { n: left, amount: money(amt) });
    } else ctx.report('lbr.leaveLost', { n: left }, 'warn');
  }
  function leaveFav(J, kind, n) {
    const B = J.boss;
    if (!B) return;
    const m = B.t === 'kkondae' ? RULE.leave.kkondae : B.t === 'results' ? RULE.leave.results : B.t === 'absent' ? 0 : 1;
    bossFav(J, -RULE.leave.fav[kind] * m * (kind === 'week' ? 1 : n));
  }
  /** 연차로 쓸 근무일: today(오늘) / day(내일) / week(내일부터 7일 안) */
  function leaveTargets(J, kind, now) {
    const d = now.dayIndex;
    if (kind === 'today') {
      const sh = C.shiftNow(F_(J), now);
      const h = C.hoursOf(F_(J))[now.weekDay];
      return h && J.worked.indexOf(d) < 0 && (sh || now.minuteOfDay < h[0] * 60) ? [d] : [];
    }
    const to = kind === 'day' ? d + 1 : d + 7;
    return shiftDays(J, d + 1, to).filter((x) => J.worked.indexOf(x) < 0);
  }

  /* ---------- 정산 (work 단계, career.js·workplace.js 다음) ---------- */
  LU.settle.on('work', (ctx) => {
    if (RULE.off) return;
    burnNow();
    burnCond();
    const s = st();
    const d = today();
    const V = typeof State !== 'undefined' ? State.variables : {};
    const J = s.job;
    if (!J || !JOBS[J.field]) return;
    const L = ensure(J);
    // 몸이 안 움직이는 아침
    const v = s.burn.v;
    if (v >= RULE.burn.freeze && C.hoursOf(F_(J))[LU.clock.weekDay(d)] && rand() < ((v - 80) / 20) * RULE.burn.freezeOdds) {
      L.frozen = d;
      ctx.report('lbr.frozen', null, 'bad');
    }
    leaveYear(J, d, ctx);
    leaveInfo(J, d); // 올해 연차 칸(정규직·수습 뒤)
    // 이직 제안이 끝났다
    if (L.offer && d > L.offer.until) {
      L.offer = null;
      ctx.report('lbr.offerLapsed', null);
    }
    // 파업
    const S = L.strike;
    if (S) {
      if (d > S.to) endStrike(J, S, V, ctx);
      else if (d === S.from) ctx.report(S.choice === 'join' ? 'lbr.strikeStartJoin' : 'lbr.strikeStart', null, 'warn');
      return;
    }
    const str = strength(J);
    if (!str || (L.last != null && d - L.last < RULE.strike.gap)) return;
    const p = (str * RULE.strike.perYear * (econ(RULE.strike.econ) || 1)) / 365;
    if (rand() >= chance(p, ctx.days)) return;
    const [a, b] = RULE.strike.len;
    const len = a + Math.floor(rand() * (b - a + 1));
    const from = d + RULE.strike.notice;
    const N = { from, to: from + len - 1, choice: null, member: L.union, pk: 0, pkDay: null };
    L.strike = N;
    if (L.union) {
      N.choice = 'join';
      joinDays(J, N, d);
      LU.events.emit('job:struck', { field: J.field });
    }
    ctx.report(L.union ? 'lbr.strikeCalledMember' : 'lbr.strikeCalled', { days: RULE.strike.notice, len }, 'warn');
    LU.events.emit('news:item', { key: 'news.strike.called', vars: { place: LU.t('place.' + J.field), len }, w: 2 });
  });

  /* ---------- 동작 ---------- */
  const requires = {};
  for (const p of Object.keys(LU.careerData.EXITS)) requires[p] = LU.careerData.EXITS[p];
  const isHome = (p) => LU.actions.isHome(p);
  const atWork = (J, p) => F_(J).place === p && F_(J).place !== HOME;

  LU.actions.register({
    ids: ['labJoin', 'labQuit', 'labStrike', 'labCross', 'labPicket', 'labOfferTake', 'labOfferCounter', 'labOfferDecline', 'labLeave'],
    requires,
    available(passage, V, now) {
      const out = [];
      const s = st();
      if (!s || RULE.off || !LU.actions.decent(V)) return out;
      const J = s.job;
      if (!J || !JOBS[J.field]) return out;
      const L = ensure(J);
      const d = now.dayIndex;
      const work = atWork(J, passage);
      const home = isHome(passage);
      if (!work && !home) return out;
      if (L.frozen === d) out.push({ label: 'lbr.note.frozen', note: true });
      // 이직 제안(집·근무지)
      if (L.offer) {
        const o = L.offer;
        out.push({ label: 'lbr.note.offer', note: true, vars: { job: jobName(J.field, o.to), days: Math.max(0, o.until - d) } });
        out.push({ id: 'labOfferTake', minutes: 60, label: 'lbr.act.offerTake', vars: { job: jobName(J.field, o.to) } });
        if (!o.countered && work) out.push({ id: 'labOfferCounter', minutes: 30, label: 'lbr.act.offerCounter' });
        out.push({ id: 'labOfferDecline', minutes: 5, label: 'lbr.act.offerDecline' });
      }
      // 연차(집·근무지)
      const lv = leaveInfo(J, d);
      if (lv) {
        for (const k of ['today', 'day', 'week']) {
          if (k === 'today' && L.frozen !== d && !work) continue; // 당일 연차는 근무지에 와서 말하거나, 몸이 안 움직이는 날 전화로
          const t = leaveTargets(J, k, now);
          if (!t.length) continue;
          const r = { id: 'labLeave', arg: k, minutes: 5, label: 'lbr.act.leave.' + k, vars: { n: t.length, left: lv.left } };
          if (lv.left < t.length) r.disabled = 'lbr.why.noLeave';
          out.push(r);
        }
      }
      if (!work) return out;
      // 노조
      const str = strength(J);
      if (str > 0) {
        if (L.union) out.push({ id: 'labQuit', minutes: 5, label: 'lbr.act.unionQuit' });
        else {
          const r = { id: 'labJoin', minutes: 20, label: 'lbr.act.unionJoin', vars: { pct: Math.round(RULE.union.dues * 100) } };
          if (d < J.probation) r.disabled = 'lbr.why.probation';
          else if (L.ban != null && d < L.ban) r.disabled = 'lbr.why.banned';
          out.push(r);
        }
      }
      // 파업
      const S = L.strike;
      if (S && d <= S.to) {
        out.push({ label: d < S.from ? 'lbr.note.strikeSoon' : 'lbr.note.strikeOn', note: true, vars: { days: Math.max(0, S.from - d), left: S.to - d + 1 } });
        if (S.choice === 'join') {
          if (d >= S.from && S.pkDay !== d) out.push({ id: 'labPicket', minutes: RULE.strike.picket.minutes, label: 'lbr.act.picket' });
          if (L.union) out.push({ id: 'labCross', minutes: 10, label: 'lbr.act.cross' });
        } else if (S.choice !== 'cross' || !L.union) out.push({ id: 'labStrike', minutes: 10, label: 'lbr.act.strike' });
      }
      return out;
    },
    run(id, arg, V, now) {
      const s = st();
      const J = s.job;
      if (!J || !JOBS[J.field]) return null;
      const L = ensure(J);
      const d = now.dayIndex;
      if (id === 'labJoin') {
        if (L.union || !strength(J) || d < J.probation || (L.ban != null && d < L.ban)) return null;
        L.union = true;
        const B = J.boss;
        if (B) bossFav(J, -RULE.union.fav[B.t]);
        return { key: 'lbr.done.join' + (B && RULE.union.fav[B.t] >= 8 ? 'Hostile' : '') };
      }
      if (id === 'labQuit') {
        if (!L.union) return null;
        L.union = false;
        return { key: 'lbr.done.unionQuit' };
      }
      if (id === 'labStrike') {
        const S = L.strike;
        if (!S || S.choice === 'join' || d > S.to) return null;
        S.choice = 'join';
        joinDays(J, S, d);
        if (!L.union) bossFav(J, -RULE.strike.joinFav);
        LU.events.emit('job:struck', { field: J.field });
        return { key: L.union ? 'lbr.done.strikeBack' : 'lbr.done.strike' };
      }
      if (id === 'labCross') {
        const S = L.strike;
        if (!S || S.choice !== 'join' || !L.union || d > S.to) return null;
        S.choice = 'cross';
        // 오늘부터 남은 파업 날은 다시 근무일이다(오늘 근무를 이미 했으면 그대로)
        unjoinDays(J, S, d);
        L.union = false;
        L.ban = d + RULE.union.ban;
        bossFav(J, RULE.strike.crossFav);
        LU.conditions.apply('scabbed', { severity: 1, until: LU.clock.now() + RULE.strike.scabDays * 1440, src: 'career' });
        LU.events.emit('job:scabbed', { field: J.field });
        return { key: 'lbr.done.cross', vars: { days: RULE.strike.scabDays } };
      }
      if (id === 'labPicket') {
        const S = L.strike;
        if (!S || S.choice !== 'join' || d < S.from || d > S.to || S.pkDay === d) return null;
        const P = RULE.strike.picket;
        S.pkDay = d;
        S.pk = (S.pk || 0) + 1;
        LU.game.add('tiredness', P.tired, V);
        if (rand() < P.clash) {
          LU.game.add('stress', P.clashStress, V);
          LU.events.emit('body:hurt', { kinds: { bruise: 2 }, src: 'picket' });
          return { key: 'lbr.done.picketClash' };
        }
        LU.game.add('stress', P.stress, V);
        return { key: 'lbr.done.picket' };
      }
      if (id === 'labOfferTake') {
        const o = L.offer;
        if (!o) return null;
        const from = jobName(J.field, J.rank);
        C.move(J.field, o.to, o.step, V);
        return { key: 'lbr.done.offerTake', vars: { from, job: jobName(J.field, o.to), days: C.RULE.probationDays } };
      }
      if (id === 'labOfferCounter') {
        const o = L.offer;
        if (!o || o.countered) return null;
        o.countered = true;
        // 호봉은 맨 위(stepMax) + counterCap까지만 올려 준다. 더 못 올려 주면 붙잡지 않는다
        const raise = Math.min(RULE.offer.counterStep, C.RULE.stepMax + RULE.offer.counterCap - (J.step || 0));
        if (raise > 0 && rand() < (RULE.offer.counter[o.g] || RULE.offer.counter.A)) {
          J.step = (J.step || 0) + raise;
          bossFav(J, -RULE.offer.counterFav);
          L.offer = null;
          return { key: 'lbr.done.counterWon', vars: { raise, wage: money(C.payRate(J, d)) } };
        }
        bossFav(J, -RULE.offer.failFav);
        if (rand() < RULE.offer.lapse) {
          L.offer = null;
          return { key: 'lbr.done.counterLostAll' };
        }
        return { key: 'lbr.done.counterLost' };
      }
      if (id === 'labOfferDecline') {
        if (!L.offer) return null;
        L.offer = null;
        return { key: 'lbr.done.offerDecline' };
      }
      if (id === 'labLeave') {
        const lv = leaveInfo(J, d);
        if (!lv || ['today', 'day', 'week'].indexOf(arg) < 0) return null;
        if (arg === 'today' && L.frozen !== d && !atWork(J, LU.actions.passage())) return null;
        const t = leaveTargets(J, arg, now);
        if (!t.length || lv.left < t.length) return null;
        let pay = 0;
        for (const x of t) {
          J.worked.push(x);
          pay += Math.round(C.payRate(J, x) * hoursOn(J, x));
        }
        J.owed += pay;
        L.lv.used += t.length;
        leaveFav(J, arg, t.length);
        return { key: 'lbr.done.leave.' + arg, vars: { n: t.length, pay: money(pay), left: lv.left - t.length } };
      }
      return null;
    },
  });

  // 사람: 파업에 같이 나가면 동료와 가까워지고, 혼자 들어가면 멀어진다(사람 시스템이 받는다)

  /** 일 칸에 덧붙일 줄 */
  function panel(J, esc) {
    if (RULE.off) return '';
    const s = st();
    let h = '';
    const v = s.burn ? s.burn.v * Math.exp(-(today() - s.burn.at) / RULE.burn.tau) : 0;
    if (J && JOBS[J.field]) {
      const L = ensure(J);
      const d = today();
      const str = strength(J);
      if (str > 0) h += '<p class="lu-muted">' + esc(LU.t(L.union ? 'lbr.panel.member' : 'lbr.panel.union', { power: LU.t('lbr.power.' + (str >= 0.6 ? 'strong' : str >= 0.3 ? 'mid' : 'weak')) })) + '</p>';
      const S = L.strike;
      if (S) h += '<p class="lu-warn">' + esc(LU.t('lbr.panel.strike.' + (S.choice || 'none'), { from: Math.max(0, S.from - d), left: Math.max(0, S.to - d + 1) })) + '</p>';
      if (L.offer) h += '<p class="gold">' + esc(LU.t('lbr.panel.offer', { job: jobName(J.field, L.offer.to), days: Math.max(0, L.offer.until - d) })) + '</p>';
      const lv = leaveInfo(J, d);
      if (lv) h += '<p class="lu-muted">' + esc(LU.t('lbr.panel.leave', { left: lv.left, total: lv.total })) + '</p>';
    }
    if (v >= 20) {
      const band = v >= RULE.burn.freeze ? 'frozen' : v >= RULE.burn.on ? 'burnt' : v >= 45 ? 'worn' : 'tired';
      h += '<p class="' + (v >= RULE.burn.on ? 'lu-warn' : 'lu-muted') + '">' + esc(LU.t('lbr.panel.burn.' + band)) + '</p>';
    }
    return h;
  }

  LU.labour = { UNION, LEAVE_PAY, RULE, ensure, member, strength, shift, layoffMul, reportBonus, arrearsBonus, payday, reviewed, frozen, addBurn, burn: () => burnNow().v, leaveInfo, panel, rand: null };
})(globalThis.LU);
