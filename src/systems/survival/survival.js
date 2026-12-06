/* 생활·생존 (P1 첫 단계): 배고픔, 목마름, 위생, 그리고 이것들이 피로·스트레스에 주는 영향.
 *
 * 수치는 모두 원본 변수를 그대로 쓴다(0~2000, 클수록 나쁨). 모드 전용 포만도는 스키마 3에서 없앴다.
 *   배고픔 $hunger, 목마름 $thirst, 위생 $hygiene, 피로 $tiredness, 스트레스 $stress
 * 원본은 시간이 흘러도 배고픔·목마름·위생을 올리지 않는다. 모드는 흐른 시간만큼 올리는 일만 한다.
 * 목욕·샤워(원본이 $hygiene을 0으로), 병원(셋 다 0), 장면 속 먹기(<<hunger -N>>)는 원본 그대로 동작한다.
 *
 * 시간과 수면은 원본 그대로다. 행동마다 원본이 흘린 시간(minutes)과 그중 잔 시간(ctx.sleptMinutes)만 읽는다.
 * 먹고 마시는 동작은 actions.js 가 원본 부엌·화장실 패시지 아래에 링크로 붙인다. */
(function (LU) {
  'use strict';

  // 원본 위젯(hunger_description, thirst, hygiene)과 같은 경계. 단계 0~6
  const LEVELS = [1, 400, 800, 1200, 1600, 2000];
  const level = (v) => LEVELS.filter((t) => v >= t).length;

  const RATE = {
    // 깨어 있을 때 한 시간에 오르는 양
    perHour: { hunger: 80, thirst: 110, hygiene: 12 },
    // 자는 동안은 이만큼만 (배고픔 절반, 목마름 60%, 위생 절반)
    sleepFactor: { hunger: 0.5, thirst: 0.6, hygiene: 0.5 },
    exhaustedAt: 0.85, // 원본 피로가 최대치의 85% 이상이면 탈진
    // 굶주림·탈수가 이어지면 몸이 버티지 못한다: grace시간 뒤부터 한 시간마다 스트레스가 per × (지난 시간 − grace)씩(최대 max) 더 쌓인다.
    // 자는 동안에도 쌓이고, 원본은 스트레스가 끝까지 차면 쓰러뜨려 병원으로 보낸다(배고픔·목마름 0, 응급 청구서).
    // 스트레스 최대 10000 기준으로 물을 못 마신 지 사흘쯤, 못 먹은 지 닷새쯤이면 쓰러진다
    wasting: { hunger: { grace: 48, per: 15, max: 600 }, thirst: { grace: 24, per: 30, max: 1000 } },
  };

  /** 굶주림·탈수가 이어진 동안(분 from → to) 몸이 더 받는 스트레스. 시간을 나눠 세도 한 번에 세도 같다 */
  function wasting(kind, from, to) {
    const W = RATE.wasting[kind];
    const cap = W.max / W.per; // 이 시간(grace 뒤)부터 시간당 max로 평평하다
    const total = (m) => {
      const t = m / 60 - W.grace;
      if (t <= 0) return 0;
      return t <= cap ? (W.per * t * t) / 2 : (W.per * cap * cap) / 2 + W.max * (t - cap);
    };
    return Math.max(0, total(to) - total(from));
  }

  // 상태와 보정치. 한 시간당 피로·스트레스 증가량은 보정치 합으로 계산한다(출처가 남는다).
  LU.conditions.define({
    id: 'hungry',
    effects: [
      { stat: 'mind.focus', mul: 0.85 },
      { stat: 'body.tirednessPerHour', add: 10 },
      { stat: 'mind.mood', add: -8 },
    ],
  });
  LU.conditions.define({
    id: 'starving',
    effects: [
      { stat: 'body.moveEfficiency', mul: 0.7 },
      { stat: 'mind.focus', mul: 0.7 },
      { stat: 'body.tirednessPerHour', add: 40 },
      { stat: 'mind.stressPerHour', add: 30 },
      { stat: 'body.healRate', mul: 0.5 },
      { stat: 'mind.mood', add: -25 },
    ],
  });
  LU.conditions.define({
    id: 'thirsty',
    effects: [
      { stat: 'mind.focus', mul: 0.85 },
      { stat: 'body.tirednessPerHour', add: 15 },
      { stat: 'mind.mood', add: -8 },
    ],
  });
  LU.conditions.define({
    id: 'dehydrated',
    effects: [
      { stat: 'body.moveEfficiency', mul: 0.6 },
      { stat: 'mind.focus', mul: 0.6 },
      { stat: 'body.tirednessPerHour', add: 60 },
      { stat: 'mind.stressPerHour', add: 40 },
      { stat: 'body.healRate', mul: 0.5 },
      { stat: 'mind.mood', add: -25 },
    ],
  });
  LU.conditions.define({
    id: 'smelly',
    effects: [
      { stat: 'social.impression', mul: 0.9 },
      { stat: 'mind.mood', add: -4 },
    ],
  });
  LU.conditions.define({
    id: 'filthy',
    effects: [
      { stat: 'social.impression', mul: 0.7 },
      { stat: 'mind.stressPerHour', add: 10 },
      { stat: 'body.illness', mul: 1.3 },
      { stat: 'mind.mood', add: -12 },
    ],
  });
  LU.conditions.define({
    id: 'exhausted',
    effects: [
      { stat: 'body.moveEfficiency', mul: 0.8 },
      { stat: 'mind.focus', mul: 0.6 },
      { stat: 'body.injuryRisk', mul: 2 },
      { stat: 'body.illness', mul: 1.5 },
      { stat: 'mind.mood', add: -12 },
    ],
  });

  function sync(id, active, severity) {
    if (active) LU.conditions.apply(id, { severity: Math.max(0.2, Math.min(1, severity)), src: 'survival' });
    else if (LU.conditions.has(id)) LU.conditions.remove(id);
  }

  /** 원본 수치에서 상태를 다시 맞춘다. 먹거나 씻은 직후에도 부른다. */
  function refresh(V) {
    const hunger = LU.game.get('hunger', V);
    const thirst = LU.game.get('thirst', V);
    const hygiene = LU.game.get('hygiene', V);
    sync('hungry', hunger >= 800 && hunger < 2000, (hunger - 800) / 1200);
    sync('starving', hunger >= 2000, 1);
    sync('thirsty', thirst >= 1200 && thirst < 2000, (thirst - 1200) / 800);
    sync('dehydrated', thirst >= 2000, 1);
    sync('smelly', hygiene >= 1200 && hygiene < 2000, (hygiene - 1200) / 800);
    sync('filthy', hygiene >= 2000, 1);
    if (V.tiredness != null) {
      const fatigue = LU.game.get('tiredness', V) / LU.game.max('tiredness', V);
      const f = RATE.exhaustedAt;
      sync('exhausted', fatigue >= f, (fatigue - f) / (1 - f));
    }
  }

  const sys = LU.registerSystem({
    id: 'survival',
    RATE,
    init() {
      return { starvingDays: 0, dehydratedDays: 0, sleptMinutes: 0, meal: null, snacks: null, starveMin: 0, thirstMin: 0 };
    },
    migrate(s, from) {
      if (from < 2) delete s.rest; // 스키마 2: 모드 전용 휴식 수치를 원본 피로로 대체
      if (from < 3) {
        // 스키마 3: 모드 전용 포만도(0~100, 클수록 배부름)를 원본 $hunger(0~2000, 클수록 배고픔)로 옮긴다
        if (typeof s.satiety === 'number') {
          const V = typeof State !== 'undefined' && State.variables;
          if (V && !(V.hunger > 0)) V.hunger = Math.round((100 - s.satiety) * 20);
          delete s.satiety;
        }
        if (s.dehydratedDays == null) s.dehydratedDays = 0;
        if (s.meal === undefined) s.meal = null;
        if (s.snacks === undefined) s.snacks = null;
      }
    },
    onTick(minutes, ctx) {
      const s = ctx.state;
      const V = ctx.vars;
      const sleep = Math.min(minutes, ctx.sleptMinutes || 0);
      const awakeH = (minutes - sleep) / 60;
      const sleepH = sleep / 60;
      // 오르는 속도 보정치: 체온(추우면 배고픔, 더우면 목마름·땀) 등. need.hungerRate·need.thirstRate·need.hygieneRate
      const before = { hunger: LU.game.get('hunger', V), thirst: LU.game.get('thirst', V) };
      const inc = {};
      for (const k of ['hunger', 'thirst', 'hygiene']) {
        const rate = LU.mod.value('need.' + k + 'Rate', 1);
        inc[k] = RATE.perHour[k] * rate * (awakeH + sleepH * RATE.sleepFactor[k]);
        LU.game.add(k, inc[k], V);
      }
      s.sleptMinutes += sleep;
      refresh(V);
      // 굶주림·탈수·불결의 영향: 깨어 있는 동안만 피로와 스트레스가 더 쌓인다
      const tired = LU.mod.value('body.tirednessPerHour', 0) * awakeH;
      const stress = LU.mod.value('mind.stressPerHour', 0) * awakeH;
      // 스트레스는 기분이 좋으면 줄 수도 있다(보정치 합이 음수)
      if (tired > 0) LU.game.add('tiredness', tired, V);
      if (stress) LU.game.add('stress', stress, V);
      // 오래 굶거나 못 마시면 자는 동안에도 몸이 무너진다
      let waste = 0;
      for (const [kind, id, key] of [['hunger', 'starving', 'starveMin'], ['thirst', 'dehydrated', 'thirstMin']]) {
        const from = s[key] || 0;
        if (LU.conditions.has(id)) {
          // 이번에 처음 굶주림·탈수가 됐으면 2000을 넘긴 뒤의 시간만 센다
          const fresh = from > 0 || before[kind] >= 2000 || !(inc[kind] > 0) ? 1 : Math.max(0, Math.min(1, (before[kind] + inc[kind] - 2000) / inc[kind]));
          s[key] = from + minutes * fresh;
          waste += wasting(kind, from, s[key]);
        } else s[key] = 0;
      }
      if (waste > 0) LU.game.add('stress', waste, V);
      if (tired > 0) refresh(V); // 탈진 여부 갱신
    },
  });

  LU.settle.on('body', (ctx) => {
    const s = LU.state.sys('survival');
    const V = typeof State !== 'undefined' ? State.variables : null;
    s.starvingDays = LU.conditions.has('starving') ? s.starvingDays + ctx.days : 0;
    s.dehydratedDays = LU.conditions.has('dehydrated') ? s.dehydratedDays + ctx.days : 0;
    if (V) {
      // 하루 끝 몸 상태: 배고픔·목마름은 '배고프다' 이상, 위생은 '냄새' 이상일 때만 적는다
      const lh = level(LU.game.get('hunger', V));
      const lt = level(LU.game.get('thirst', V));
      const lg = level(LU.game.get('hygiene', V));
      if (lh >= 3) ctx.report('need.hunger.' + lh, null, lh >= 5 ? 'warn' : 'info');
      if (lt >= 3) ctx.report('need.thirst.' + lt, null, lt >= 5 ? 'warn' : 'info');
      if (lg >= 4) ctx.report('need.hygiene.' + lg, null, lg >= 5 ? 'warn' : 'info');
    }
    ctx.report('survival.dailySleep', { hours: Math.round((s.sleptMinutes / 60) * 10) / 10 });
    if (s.starvingDays > 0) ctx.report('survival.starvingDays', { days: s.starvingDays }, 'warn');
    if (s.dehydratedDays > 0) ctx.report('survival.dehydratedDays', { days: s.dehydratedDays }, 'warn');
    if (LU.conditions.has('exhausted')) ctx.report('survival.exhausted', null, 'warn');
    const W = RATE.wasting;
    if ((s.starveMin || 0) > W.hunger.grace * 60 || (s.thirstMin || 0) > W.thirst.grace * 60) ctx.report('survival.wasting', null, 'warn');
    s.sleptMinutes = 0;
  });

  LU.survival = {
    wasting,
    LEVELS,
    level,
    refresh,
    /** 먹기: 배고픔을 amount만큼 줄인다. diet는 식단 질(0~1, 아이템 시스템이 받는다. 없으면 보통) */
    eat(amount, V, diet) {
      LU.game.add('hunger', -amount, V);
      refresh(V || State.variables);
      LU.events.emit('survival:ate', { amount, diet });
    },
    /** 마시기: 목마름을 amount만큼 줄인다 */
    drink(amount, V) {
      LU.game.add('thirst', -amount, V);
      refresh(V || State.variables);
      LU.events.emit('survival:drank', { amount });
    },
    /** 씻기: 위생 수치를 amount만큼 줄인다 */
    clean(amount, V) {
      LU.game.add('hygiene', -amount, V);
      refresh(V || State.variables);
      LU.events.emit('survival:washed', { amount });
    },
    _sys: sys,
  };
})(globalThis.LU);
