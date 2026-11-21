/* 생존 욕구 (P0 최소판): 포만도.
 * P1에서 영양소·수분·체온·위생으로 넓힌다.
 *
 * 시간과 수면은 DoL 원본 그대로 쓴다. 모드는 원본 시각을 바꾸지 않고, 흐른 시간만 읽는다.
 *   - 잔 시간: 원본 수면 누계($sleepStat) 증가분 (ctx.sleptMinutes)
 *   - 피로: 원본 $tiredness 를 그대로 쓴다 (모드 전용 "휴식" 수치는 두지 않음)
 * 음식은 아직 디버그 버튼과 LU.survival.eat 뿐이다. */
(function (LU) {
  'use strict';
  const RATE = {
    satietyPerHour: 100 / 24, // 하루 꼬박 굶으면 0
    sleepSatietyFactor: 0.5, // 자는 동안 배고픔은 절반 속도
    exhaustedAt: 0.85, // 원본 피로가 최대치의 85% 이상이면 탈진 상태
  };

  LU.conditions.define({ id: 'hungry', effects: [{ stat: 'mind.focus', mul: 0.85 }] });
  LU.conditions.define({
    id: 'starving',
    effects: [
      { stat: 'body.moveEfficiency', mul: 0.7 },
      { stat: 'mind.focus', mul: 0.7 },
    ],
  });
  LU.conditions.define({
    id: 'exhausted',
    effects: [
      { stat: 'body.moveEfficiency', mul: 0.8 },
      { stat: 'mind.focus', mul: 0.6 },
    ],
  });

  const clamp = (x) => Math.max(0, Math.min(100, x));

  function refreshConditions(s, fatigue) {
    sync('hungry', s.satiety < 30 && s.satiety >= 5, (30 - s.satiety) / 25);
    sync('starving', s.satiety < 5, 1);
    if (fatigue != null) {
      const f = RATE.exhaustedAt;
      sync('exhausted', fatigue >= f, (fatigue - f) / (1 - f));
    }
  }
  function sync(id, active, severity) {
    if (active) LU.conditions.apply(id, { severity: Math.max(0.2, severity), src: 'survival' });
    else if (LU.conditions.has(id)) LU.conditions.remove(id);
  }

  const sys = LU.registerSystem({
    id: 'survival',
    RATE,
    init() {
      return { satiety: 80, starvingDays: 0, sleptMinutes: 0 };
    },
    migrate(s, from) {
      if (from < 2) delete s.rest; // 스키마 2: 모드 전용 휴식 수치를 원본 피로로 대체
    },
    onTick(minutes, ctx) {
      const s = ctx.state;
      const sleep = ctx.sleptMinutes || 0;
      const awakeH = (minutes - sleep) / 60;
      const sleepH = sleep / 60;
      s.satiety = clamp(s.satiety - RATE.satietyPerHour * (awakeH + sleepH * RATE.sleepSatietyFactor));
      s.sleptMinutes += sleep;
      refreshConditions(s, ctx.fatigue);
    },
  });

  LU.settle.on('body', (ctx) => {
    const s = LU.state.sys('survival');
    s.starvingDays = s.satiety < 5 ? s.starvingDays + ctx.days : 0;
    ctx.report('survival.dailySatiety', { value: Math.round(s.satiety) });
    ctx.report('survival.dailySleep', { hours: Math.round((s.sleptMinutes / 60) * 10) / 10 });
    if (s.starvingDays > 0) ctx.report('survival.starvingDays', { days: s.starvingDays }, 'warn');
    if (LU.conditions.has('exhausted')) ctx.report('survival.exhausted', null, 'warn');
    s.sleptMinutes = 0;
  });

  LU.survival = {
    /** 먹기. 나중에 DoL 음식 동작과 아이템 시스템이 이걸 부른다 */
    eat(amount) {
      const s = LU.state.sys('survival');
      s.satiety = clamp(s.satiety + amount);
      const cur = LU.clock.current();
      refreshConditions(s, cur ? cur.fatigue : null);
      LU.events.emit('survival:ate', { amount });
    },
    _sys: sys,
  };
})(globalThis.LU);
