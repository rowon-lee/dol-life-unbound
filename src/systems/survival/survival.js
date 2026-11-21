/* 생존 욕구 (P0 최소판): 포만도와 휴식.
 * P1에서 영양소·수분·체온·위생으로 넓힌다.
 *
 * 수면 감지는 P0 임시 규칙이다: 밤 시간대에 한 번에 3시간 이상 흐르면 잠으로 본다.
 * DoL의 수면 동작을 확인하면 그 훅으로 바꾼다. 음식도 지금은 디버그 버튼과 LU.survival.eat 뿐이다. */
(function (LU) {
  'use strict';
  const RATE = {
    satietyPerHour: 100 / 24, // 하루 꼬박 굶으면 0
    restPerHourAwake: 100 / 18, // 18시간 깨어 있으면 0
    restPerHourSleep: 12.5, // 8시간 자면 회복
    sleepSatietyFactor: 0.5, // 자는 동안 배고픔은 절반 속도
    sleepMinJump: 180,
    nightFrom: 21 * 60,
    nightTo: 6 * 60 + 30,
  };
  const isNight = (m) => m >= RATE.nightFrom || m < RATE.nightTo;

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

  function refreshConditions(s) {
    sync('hungry', s.satiety < 30 && s.satiety >= 5, (30 - s.satiety) / 25);
    sync('starving', s.satiety < 5, 1);
    sync('exhausted', s.rest < 15, (15 - s.rest) / 15);
  }
  function sync(id, active, severity) {
    if (active) LU.conditions.apply(id, { severity: Math.max(0.2, severity), src: 'survival' });
    else if (LU.conditions.has(id)) LU.conditions.remove(id);
  }

  const sys = LU.registerSystem({
    id: 'survival',
    RATE,
    init() {
      return { satiety: 80, rest: 80, starvingDays: 0, sleptMinutes: 0 };
    },
    onTick(minutes, ctx) {
      const s = ctx.state;
      const hours = minutes / 60;
      const asleep = minutes >= RATE.sleepMinJump && isNight(ctx.fromMinute);
      if (asleep) {
        s.satiety = clamp(s.satiety - RATE.satietyPerHour * RATE.sleepSatietyFactor * hours);
        s.rest = clamp(s.rest + RATE.restPerHourSleep * hours);
        s.sleptMinutes += minutes;
      } else {
        s.satiety = clamp(s.satiety - RATE.satietyPerHour * hours);
        s.rest = clamp(s.rest - RATE.restPerHourAwake * hours);
      }
      refreshConditions(s);
    },
  });

  LU.settle.on('body', (ctx) => {
    const s = LU.state.sys('survival');
    s.starvingDays = s.satiety < 5 ? s.starvingDays + ctx.days : 0;
    ctx.report('survival.dailySatiety', { value: Math.round(s.satiety) });
    ctx.report('survival.dailySleep', { hours: Math.round((s.sleptMinutes / 60) * 10) / 10 });
    if (s.starvingDays > 0) ctx.report('survival.starvingDays', { days: s.starvingDays }, 'warn');
    if (s.rest < 15) ctx.report('survival.exhausted', null, 'warn');
    s.sleptMinutes = 0;
  });

  LU.survival = {
    /** 먹기. 나중에 DoL 음식 동작과 아이템 시스템이 이걸 부른다 */
    eat(amount) {
      const s = LU.state.sys('survival');
      s.satiety = clamp(s.satiety + amount);
      refreshConditions(s);
      LU.events.emit('survival:ate', { amount });
    },
    _sys: sys,
  };
})(globalThis.LU);
