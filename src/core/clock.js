/* 시계. DoL 원본의 시간을 "읽기만" 하고, 흐른 시간을 각 시스템에 나눠준다.
 *
 * DoL 내부 변수 이름은 버전마다 다를 수 있어서 어댑터가 여러 후보를 시도한다.
 * 어떤 후보를 썼는지는 디버그 패널의 "시간 출처"에 표시된다.
 * 0.5.13.8 원본 소스에서 정확한 변수/위젯을 확인하면 여기만 고치면 된다. */
(function (LU) {
  'use strict';

  // 일과 슬롯 (하루 기준 분). 설정 데이터라서 교대 근무 등으로 바꿀 수 있다.
  LU.data.slots = [
    { id: 'wake', start: 6 * 60 + 30 },
    { id: 'morning', start: 7 * 60 },
    { id: 'out', start: 9 * 60 },
    { id: 'noon', start: 12 * 60 },
    { id: 'evening', start: 18 * 60 },
    { id: 'night', start: 23 * 60 },
  ];

  /** DoL 상태에서 시각을 읽는다. 못 찾으면 null */
  function readGame(V) {
    if (!V) return null;
    const num = (x) => typeof x === 'number' && isFinite(x);
    let stamp = null;
    let source = null;
    if (num(V.timeStamp)) {
      stamp = Math.floor(V.timeStamp / 60); // 초 → 분
      source = 'timeStamp';
    } else if (num(V.days) && num(V.time)) {
      stamp = V.days * 1440 + V.time;
      source = 'days+time';
    }
    if (stamp == null) return null;
    const minuteOfDay = num(V.time) ? V.time : ((stamp % 1440) + 1440) % 1440;
    const dayIndex = num(V.days) ? V.days : Math.floor(stamp / 1440);
    return { stamp, minuteOfDay, dayIndex, source };
  }

  function slotAt(minuteOfDay) {
    const slots = LU.data.slots;
    let cur = slots[slots.length - 1]; // 06:30 이전은 전날 밤 슬롯
    for (const s of slots) if (minuteOfDay >= s.start) cur = s;
    return cur.id;
  }

  let last = null; // 마지막으로 읽은 값 (저장 안 함)

  LU.clock = {
    readGame,
    slotAt,
    now() {
      const core = LU.state.core();
      return core.lastStamp == null ? 0 : core.lastStamp;
    },
    current() {
      return last;
    },
    /** 패시지가 끝날 때마다 호출. 흐른 시간을 시스템에 넘기고, 날짜가 바뀌면 정산한다. */
    tick(V) {
      const g = readGame(V);
      const core = LU.state.core();
      if (!g) {
        core.clockSource = null;
        return { ok: false };
      }
      last = g;
      core.clockSource = g.source;
      if (core.lastStamp == null || core.day == null) {
        core.lastStamp = g.stamp;
        core.day = g.dayIndex;
        return { ok: true, minutes: 0, days: 0 };
      }
      const minutes = g.stamp - core.lastStamp;
      if (minutes < 0) {
        // 시간이 거꾸로 감: 원본 쪽 리셋 등. 기준만 다시 잡는다.
        core.lastStamp = g.stamp;
        core.day = g.dayIndex;
        return { ok: true, minutes: 0, days: 0, rebased: true };
      }
      core.lastStamp = g.stamp;
      if (minutes > 0) {
        for (const id of Object.keys(LU.systems)) {
          const sys = LU.systems[id];
          if (sys.onTick) {
            sys.onTick(minutes, {
              state: LU.state.sys(id),
              slot: slotAt(g.minuteOfDay),
              fromMinute: (((g.minuteOfDay - minutes) % 1440) + 1440) % 1440, // 흐르기 시작한 시각
            });
          }
        }
      }
      let days = 0;
      if (g.dayIndex > core.day) {
        days = g.dayIndex - core.day;
        core.day = g.dayIndex;
        LU.settle.run({ day: g.dayIndex, days });
      }
      return { ok: true, minutes, days };
    },
  };
})(globalThis.LU);
