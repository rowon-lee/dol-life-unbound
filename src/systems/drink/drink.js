/* 술: 마신 만큼 몸이 술을 기다리게 된다.
 *
 * 마신 술은 원본 취기($drunk, 0~1000, 1분에 1씩 깬다)가 오른 만큼으로 센다. 술집·파티·장면에서 원본이 먹인 술도,
 * 모드 소주(소지품이 같은 취기를 올린다)도 같은 길로 들어온다. 원본 <<drunk 60>>이 한 잔이다.
 *   하루 평균   최근 하루 평균 잔 수 load(7일 시간 상수). 2잔이 넘는 만큼 의존 dep(0~100)이 쌓인다(하루 6잔이면 한 달 반쯤에 금단이 오는 30).
 *   의존        끊으면(하루 평균 1잔 밑) 240일 시간 상수로 빠지지만, 가장 높았던 의존의 40%는 안 빠진다.
 *               30 위면 상태 alcDep(기분·집중·인상·평가). 다시 마시면 그 바닥에서 시작해 가장 높았던 곳까지 세 배 빨리 돌아온다.
 *   금단        의존 30 위에서 마지막 잔 뒤 8시간이 지나면 시작해 36시간에 가장 심하고 5일이면 끝난다.
 *               손이 떨리고(가면이 읽음) 깨어 있는 동안 스트레스가 쌓인다. 한 잔이면 바로 멈춘다.
 *               의존 60 위면 24~72시간 사이 발작(drink:seizure → 의료 구급차 청구서), 80 위면 48~96시간 사이
 *               진전섬망(drink:emergency → 의료 집중 치료 3일·입원).
 *   간          보통 몸만. 하루 평균 3잔이 넘는 만큼 간 손상 liver(0~1)가 쌓인다. 0.15 지방간·0.35 간염·0.6 간경화.
 *               간경화 밑에서는 끊으면 1년 시간 상수로 돌아오고, 간경화부터는 0.6 밑으로 안 내려간다.
 *               1에 닿으면 간부전으로 쓰러져 중환자실 5일(drink:emergency)이고 0.9로 돌아온다. 검사 전에는 증상으로만 보인다.
 *               죽지 않는 몸은 간이 굳지 않는 대신 영생 시스템의 간 손상이 영구로 쌓인다(drink:liver { add }).
 *   필름        취기 700 위에서 하루 한 번, 35%로 기억이 끊긴다: 지갑 현금 20~80%가 사라지고(drink:blackout) 연인·배우자가 멀어진다.
 *   치료        병원 로비 간 검사(진단·처방전), 해독 입원 5일(금단을 병원이 넘겨 주고 의존 −8, 그동안 배고픔·목마름이 거의 안 오름),
 *               약국 날트렉손(28일, 마신 잔을 60%만 침), 사원 금주 모임(화·금 19~21시, 스트레스 −, 다니는 동안 의존이 두 배 빨리 빠짐).
 *
 * 다른 시스템과는 상태·이벤트로만 엮인다:
 *   상태    alcDep, alcWithdrawal, liverDisease(검사 전엔 증상 이름), tipsy·drunkNow(숨김, 지금 취함), detoxWard(숨김, 입원 중), rx_naltrexone
 *   보내는 것 drink:seizure, drink:emergency { why: dt | liver, days }, drink:liver { add }, drink:blackout { lost }, drink:detox, drink:meeting, drink:sober { days }
 *   받는 것 없음(원본 취기만 읽는다) */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const r3 = (x) => Math.round(x * 1000) / 1000;
  const st = () => LU.state.sys('drink');
  const today = () => LU.state.core().day;
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  const RULE = {
    perDrink: 60, // 원본 <<drunk 60>> = 한 잔
    loadTau: 7, // 하루 평균 잔 수의 시간 상수(일)
    safe: 2, // 하루 평균이 이보다 적으면 의존이 안 쌓인다
    depGain: 0.25, // safe를 넘는 한 잔마다 하루에 쌓이는 의존(하루 6잔이면 한 달 반쯤에 금단 문턱)
    relapse: 3, // 가장 높았던 의존 밑에서 다시 쌓일 때는 이만큼 빨리
    soberLoad: 1, // 하루 평균이 이보다 적으면 끊은 것으로 본다
    depTau: 240, // 끊은 뒤 의존이 빠지는 시간 상수(일)
    floor: 0.4, // 가장 높았던 의존의 이만큼은 안 빠진다
    depShow: 30, // 이 위면 alcDep(금단이 오는 문턱과 같다)
    wdAt: 30, // 이 위면 금단이 온다
    wd: { start: 8, peak: 36, end: 120 }, // 마지막 잔 뒤 시간
    wdStress: 30, // 금단 심각도 1일 때 깨어 있는 한 시간마다 스트레스
    seizure: { at: 60, from: 24, to: 72, perHour: 0.006 },
    dt: { at: 80, from: 48, to: 96, perHour: 0.004, days: 3 },
    liver: { at: 3, gain: 0.0012, heal: 365, fatty: 0.15, hepatitis: 0.35, cirrhosis: 0.6, failDays: 5, after: 0.9, scarStep: 0.02 },
    tipsy: 120, // 원본 취기 이 위면 알딸딸
    drunk: 400, // 이 위면 취함(근무·인상·냄새)
    blackout: { at: 700, odds: 0.35, lose: [0.2, 0.8] },
    detox: { minutes: 5 * DAY, fee: 150000, cut: 8 },
    check: { minutes: 40, fee: 21000 },
    nal: { price: 4500, days: 28, mul: 0.6 },
    meeting: { days: [3, 6], from: 19, to: 21, minutes: 90, stress: 400, fast: 2, keep: 7 },
    milestones: [7, 30, 90, 365, 1000],
  };

  LU.conditions.define({ id: 'alcDep', effects: [A('mind.mood', -14), M('mind.focus', 0.85), M('social.impression', 0.9), A('career.review', -6), M('body.healRate', 0.9)] });
  LU.conditions.define({ id: 'alcWithdrawal', effects: [A('mind.mood', -18), M('mind.focus', 0.6), M('body.workPerf', 0.7), A('body.tirednessPerHour', 10), M('social.impression', 0.85)] });
  LU.conditions.define({ id: 'liverDisease', effects: [M('body.healRate', 0.6), M('body.illness', 1.5), A('body.tirednessPerHour', 12), A('mind.mood', -8), M('need.hungerRate', 0.8)] });
  LU.conditions.define({ id: 'tipsy', hidden: true, effects: [A('mind.mood', 8), M('mind.focus', 0.85)] });
  LU.conditions.define({ id: 'drunkNow', hidden: true, effects: [M('body.workPerf', 0.7), M('social.impression', 0.85), M('mind.focus', 0.6)] });
  LU.conditions.define({ id: 'detoxWard', hidden: true, effects: [M('body.labour', 0.3), M('need.hungerRate', 0.05), M('need.thirstRate', 0.05), M('need.hygieneRate', 0.3), A('mind.stressPerHour', -30), A('body.tirednessPerHour', -200), A('mind.mood', -10)] });
  LU.conditions.define({ id: 'rx_naltrexone', effects: [A('mind.mood', -2)] });

  function vars(V) {
    return V || (typeof State !== 'undefined' && State.variables ? State.variables : null);
  }
  const has = (id) => LU.conditions.has(id);
  function set(id, on, severity, extra) {
    if (on) LU.conditions.apply(id, Object.assign({ severity: clamp(severity, 0.05, 1), src: 'drink' }, extra || {}));
    else if (has(id)) LU.conditions.remove(id);
  }

  function fresh() {
    return {
      last: null, // 지난 틱에 본 원본 취기
      pend: 0, // 정산 전까지 마신 잔
      load: 0, // 하루 평균 잔
      dep: 0, // 의존 0~100
      peak: 0, // 가장 높았던 의존
      liver: 0, // 간 손상(보통 몸) 0~1
      scar: 0, // 죽지 않는 몸: 아직 넘기지 않은 간 손상
      dx: false, // 간 검사를 받았다
      rx: false, // 처방전(검사·해독 입원 뒤)
      lastDrink: null, // 마지막 잔(분)
      day: null, // 오늘 마신 잔: { day, n }
      n: 0,
      ep: null, // 이번 금단에서 일어난 일: { seizure, dt }
      black: null, // 필름이 끊긴 날
      detox: null, // 해독 입원이 끝나는 분
      nal: null, // 날트렉손이 끝나는 날
      meet: null, // 마지막 금주 모임 날
      meets: 0,
      mile: 0, // 이번에 끊고 넘긴 고비(일)
      fails: 0, // 간부전으로 쓰러진 횟수
      log: [],
    };
  }

  /** 지금 금단 심각도(0~1). 의존과 마지막 잔 뒤 시간으로 */
  function withdrawal(s, now) {
    if (s.dep < RULE.wdAt || s.lastDrink == null) return 0;
    if (s.detox != null && now < s.detox) return 0;
    const h = (now - s.lastDrink) / 60;
    const W = RULE.wd;
    let x = 0;
    if (h >= W.start && h < W.peak) x = (h - W.start) / (W.peak - W.start);
    else if (h >= W.peak && h < W.end) x = 1 - (h - W.peak) / (W.end - W.peak);
    if (x <= 0) return 0;
    const scale = 0.3 + 0.7 * clamp((s.dep - RULE.wdAt) / (100 - RULE.wdAt), 0, 1);
    return r3(clamp(x * scale, 0, 1));
  }

  function liverStage(x) {
    const L = RULE.liver;
    if (x >= L.cirrhosis) return 'cirrhosis';
    if (x >= L.hepatitis) return 'hepatitis';
    if (x >= L.fatty) return 'fatty';
    return null;
  }

  /** 상태를 지금 값에 맞춘다 */
  function sync(V) {
    const s = st();
    if (!s) return;
    V = vars(V);
    const now = LU.clock.now();
    set('alcDep', s.dep >= RULE.depShow, s.dep / 100);
    const w = now != null ? withdrawal(s, now) : 0;
    set('alcWithdrawal', w > 0.02, w);
    const stage = liverStage(s.liver);
    // 지방간은 아무 느낌이 없다. 간염부터 몸이 알아채고, 검사 전에는 증상으로만 보인다
    const showLiver = !!stage && stage !== 'fatty';
    set('liverDisease', showLiver, (s.liver - RULE.liver.hepatitis) / (1 - RULE.liver.hepatitis) + 0.3);
    const lc = LU.conditions.get('liverDisease');
    if (lc) {
      if (s.dx) delete lc.label;
      else lc.label = 'drink.sx.' + stage;
    }
    const d = V && typeof V.drunk === 'number' ? V.drunk : 0;
    // 의존이 깊으면 술이 기분을 띄우지 못하고 금단만 막는다
    set('tipsy', d >= RULE.tipsy && s.dep < 60 && !has('rx_naltrexone'), 1 - s.dep / 60);
    set('drunkNow', d >= RULE.drunk, (d - RULE.drunk) / (1000 - RULE.drunk) + 0.5);
    set('detoxWard', s.detox != null && now != null && now < s.detox, 1, s.detox != null ? { until: s.detox } : null);
    set('rx_naltrexone', s.nal != null && s.nal >= today(), 1);
  }

  /** 정산 전에 마신 잔을 센다(시험·다른 시스템이 바로 부를 수도 있다) */
  function drank(n, V) {
    const s = st();
    if (!(n > 0)) return;
    const now = LU.clock.now();
    const mul = s.nal != null && s.nal >= today() ? RULE.nal.mul : 1;
    s.pend += n * mul;
    if (s.day !== today()) {
      s.day = today();
      s.n = 0;
    }
    s.n = Math.round((s.n + n) * 10) / 10;
    s.lastDrink = now;
    s.ep = null;
    if (s.mile > 0) s.log.push({ key: 'drink.report.relapse', vars: { days: s.mile }, level: 'bad' });
    s.mile = 0;
    sync(V);
  }

  function blackout(s, V) {
    const B = RULE.blackout;
    s.black = today();
    const cash = LU.game.get('money', V) || 0;
    const lost = cash > 0 ? LU.pay.lose(Math.round(cash * (B.lose[0] + LU.rng.random() * (B.lose[1] - B.lose[0]))), V, 'blackout') : 0;
    const lines = [LU.t(lost > 0 ? 'drink.blackout.lost' : 'drink.blackout.none', { amount: LU.game.money(lost) })];
    s.log.push({ key: lost > 0 ? 'drink.report.blackout' : 'drink.report.blackoutNone', vars: { amount: LU.game.money(lost) }, level: 'bad' });
    LU.events.emit('drink:blackout', { lost });
    if (LU.actions && LU.actions.noteNow) LU.actions.noteNow(lines, 'red');
  }

  const sys = LU.registerSystem({
    id: 'drink',
    RULE,
    init: fresh,
    onTick(minutes, ctx) {
      const s = ctx.state;
      const V = ctx.vars;
      if (!s) return;
      const cur = V && typeof V.drunk === 'number' && isFinite(V.drunk) ? V.drunk : 0;
      // 원본은 1분에 1씩 깬다: 그만큼 빠졌어야 할 값보다 높으면 그 차이를 마셨다(처음 보는 틱은 0에서 올랐다고 본다)
      const expected = Math.max(0, (s.last || 0) - minutes);
      s.last = cur;
      const intake = cur - expected;
      if (intake >= RULE.perDrink / 6) drank(intake / RULE.perDrink, V);
      const now = LU.clock.now();
      const lab = has('inLab');
      // 금단: 깨어 있는 동안 스트레스가 쌓이고, 깊은 의존이면 발작·진전섬망
      const w = withdrawal(s, now);
      const awake = Math.max(0, minutes - (ctx.sleptMinutes || 0));
      if (w > 0 && awake > 0) LU.game.add('stress', RULE.wdStress * w * (awake / 60), V);
      if (w > 0 && !lab && s.lastDrink != null) {
        const h = (now - s.lastDrink) / 60;
        const hrs = Math.min(minutes, 24 * 60) / 60;
        s.ep = s.ep || {};
        const S = RULE.seizure;
        if (!s.ep.seizure && s.dep >= S.at && h >= S.from && h - hrs < S.to) {
          const rate = S.perHour * (0.5 + (s.dep - S.at) / (100 - S.at));
          if (LU.rng.random() < 1 - Math.pow(1 - rate, hrs)) {
            s.ep.seizure = true;
            LU.game.add('pain', 40, V);
            LU.game.add('tiredness', 300, V);
            s.log.push({ key: 'drink.report.seizure', level: 'bad' });
            LU.events.emit('drink:seizure', {});
            if (LU.actions && LU.actions.noteNow) LU.actions.noteNow([LU.t('drink.seizureNow')], 'red');
          }
        }
        const T = RULE.dt;
        if (!s.ep.dt && s.dep >= T.at && h >= T.from && h - hrs < T.to) {
          const rate = T.perHour * (0.5 + (s.dep - T.at) / (100 - T.at));
          if (LU.rng.random() < 1 - Math.pow(1 - rate, hrs)) {
            s.ep.dt = true;
            s.detox = now + T.days * DAY; // 병원이 금단을 넘겨 준다
            s.log.push({ key: 'drink.report.dt', level: 'bad' });
            LU.events.emit('drink:emergency', { why: 'dt', days: T.days });
          }
        }
      }
      // 필름이 끊김
      if (cur >= RULE.blackout.at && awake > 0 && s.black !== today() && !lab) {
        if (LU.rng.random() < RULE.blackout.odds) blackout(s, V);
        else s.black = today();
      }
      sync(V);
    },
  });

  /* ---------- 정산 (body) ---------- */
  LU.settle.on('body', (ctx) => {
    const s = st();
    if (!s) return;
    const V = vars();
    const days = ctx.days;
    const k = 1 - Math.exp(-days / RULE.loadTau);
    s.load = r3(s.load + (s.pend / days - s.load) * k);
    s.pend = 0;
    // 의존
    if (s.load > RULE.safe) {
      const g = (s.load - RULE.safe) * RULE.depGain * days;
      s.dep = r3(s.dep < s.peak ? Math.min(s.peak, s.dep + g * RULE.relapse) : Math.min(100, s.dep + g));
      s.peak = Math.max(s.peak, s.dep);
    } else if (s.load < RULE.soberLoad) {
      const floor = s.peak * RULE.floor;
      const fast = s.meet != null && today() - s.meet <= RULE.meeting.keep ? RULE.meeting.fast : 1;
      if (s.dep > floor) s.dep = r3(floor + (s.dep - floor) * Math.exp((-days * fast) / RULE.depTau));
    }
    // 간
    const L = RULE.liver;
    const over = s.load - L.at;
    if (has('undying')) {
      if (over > 0) s.scar += over * L.gain * days * LU.mod.value('drink.liver', 1);
      if (s.scar >= L.scarStep) {
        LU.events.emit('drink:liver', { add: r3(s.scar) });
        s.scar = 0;
      }
    } else if (over > 0) {
      const before = liverStage(s.liver);
      s.liver = r3(Math.min(1, s.liver + over * L.gain * days * LU.mod.value('drink.liver', 1)));
      const after = liverStage(s.liver);
      if (after && after !== before && after !== 'fatty') ctx.report(s.dx ? 'drink.report.liver.' + after : 'drink.report.liverSx', null, 'warn');
      if (s.liver >= 1) {
        s.liver = L.after;
        s.fails++;
        s.dx = true;
        s.detox = LU.clock.now() + L.failDays * DAY;
        ctx.report('drink.report.liverFail', null, 'bad');
        LU.events.emit('drink:emergency', { why: 'liver', days: L.failDays });
      }
    } else if (s.load < RULE.soberLoad && s.liver > 0) {
      const floor = s.liver >= L.cirrhosis ? L.cirrhosis : 0;
      s.liver = r3(floor + (s.liver - floor) * Math.exp(-days / L.heal));
    }
    // 끊고 넘긴 고비
    if (s.lastDrink != null && s.peak >= RULE.depShow) {
      const sober = Math.floor((LU.clock.now() - s.lastDrink) / DAY);
      for (const m of RULE.milestones) {
        if (sober >= m && s.mile < m) {
          s.mile = m;
          ctx.report('drink.report.sober', { days: m });
          LU.events.emit('drink:sober', { days: m });
        }
      }
    }
    if (s.dep >= RULE.wdAt && s.lastDrink != null) {
      const h = (LU.clock.now() - s.lastDrink) / 60;
      if (h >= RULE.wd.start && h < RULE.wd.end && !(s.detox != null && LU.clock.now() < s.detox)) ctx.report('drink.report.withdrawal', null, 'warn');
    }
    for (const l of s.log) ctx.report(l.key, l.vars || null, l.level);
    s.log = [];
    if (s.detox != null && LU.clock.now() >= s.detox) s.detox = null;
    if (s.nal != null && s.nal < today()) s.nal = null;
    sync(V);
  });

  /* ---------- 동작이 부르는 것 ---------- */
  function check(V) {
    const s = st();
    s.dx = true;
    s.rx = true;
    sync(V);
    return { stage: liverStage(s.liver), dep: s.dep };
  }
  function detox(V) {
    const s = st();
    const now = LU.clock.now();
    s.detox = now + RULE.detox.minutes;
    // 병동에서 먹고 잔다: 들어가는 때에 배고픔·목마름·피로를 비운다(나올 때 discharge가 원본 <<pass>>가 올린 피로를 다시 비운다)
    const VV = vars(V);
    if (VV && VV.statFreeze !== true) for (const k of ['hunger', 'thirst', 'tiredness']) LU.game.add(k, -2000, VV);
    s.dep = r3(Math.max(s.peak * RULE.floor, s.dep - RULE.detox.cut));
    s.rx = true;
    s.dx = true;
    s.ep = { seizure: true, dt: true };
    sync(V);
    LU.events.emit('drink:detox', { fee: LU.pay.price(RULE.detox.fee) });
  }
  /** 해독 병동에서 나온다(<<pass>> 바로 뒤): 원본은 흐른 시간만큼 피로를 올리지만 병동에서는 밤마다 잤다 */
  function discharge(V) {
    const VV = vars(V);
    if (VV && VV.statFreeze !== true) LU.game.add('tiredness', -2000, VV);
  }
  function startNal(V) {
    const s = st();
    s.nal = today() + RULE.nal.days;
    sync(V);
  }
  function meeting(V) {
    const s = st();
    s.meet = today();
    s.meets++;
    LU.game.add('stress', -RULE.meeting.stress, V);
    LU.events.emit('drink:meeting', {});
  }
  /** 지금 끊은 날수(마신 적 없으면 null) */
  function soberDays() {
    const s = st();
    if (!s || s.lastDrink == null) return null;
    return Math.floor((LU.clock.now() - s.lastDrink) / DAY);
  }

  LU.drink = { RULE, withdrawal, liverStage, sync, drank, check, detox, discharge, startNal, meeting, soberDays, sys };
})(globalThis.LU);
