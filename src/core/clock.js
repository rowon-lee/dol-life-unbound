/* 시계. DoL 원본의 시간을 "읽기만" 하고, 흐른 시간을 각 시스템에 나눠준다.
 * 하루를 고정 슬롯으로 나누지 않는다. 원본처럼 행동마다 걸리는 시간이 다르고,
 * 모드는 패시지가 끝날 때마다 실제로 흐른 분만큼만 계산한다.
 *
 * DoL 내부 변수 이름은 버전마다 다를 수 있어서 어댑터가 여러 후보를 시도한다.
 * 어떤 후보를 썼는지는 디버그 패널의 "시간 출처"에 표시된다.
 * 원본 버전이 바뀌어 변수 이름이 달라지면 여기만 고치면 된다. */
(function (LU) {
  'use strict';

  /** DoL 상태에서 시각을 읽는다. 못 찾으면 null
   *
   * DoL 0.5.12.13 (기준) · 0.5.13.8 공통 (user script의 Time 객체로 확인):
   *   $startDate  게임 시작 시각. 서기 1년 1월 1일 0시부터의 초 (기본 2022-09-04 07:00)
   *   $timeStamp  $startDate부터 지난 초
   *   $sleepStat  지금까지 잔 시간의 누계 (<<sleephour>>가 한 시간마다 1씩 올림)
   *   $tiredness  피로 (0 ~ C.tiredness.max)
   * 그래서 절대 시각 = $startDate + $timeStamp 이고, 하루 경계는 이 값의 자정이다. */
  function readGame(V) {
    if (!V) return null;
    const num = (x) => typeof x === 'number' && isFinite(x);
    const sleepHours = num(V.sleepStat) ? V.sleepStat : null;
    // 원본 피로 0~1 ($tiredness / C.tiredness.max, 두 버전 모두 최대 2000)
    // C는 원본의 전역 상수 객체(전역 const라 globalThis에 없을 수 있음)
    const consts = typeof C === 'object' && C ? C : null;
    const fatigueMax = (consts && consts.tiredness && consts.tiredness.max) || 2000;
    const fatigue = num(V.tiredness) ? Math.max(0, Math.min(1, V.tiredness / fatigueMax)) : null;
    let abs = null; // 초
    let source = null;
    if (num(V.timeStamp) && num(V.startDate)) {
      // 타이틀 화면에서는 $timeStamp가 음수다. 아직 게임이 시작되지 않았으니 읽지 않는다.
      if (V.timeStamp < 0) return null;
      abs = V.startDate + V.timeStamp;
      source = 'startDate+timeStamp';
    } else if (num(V.timeStamp)) {
      abs = V.timeStamp; // 시작일을 모르면 하루 경계가 어긋날 수 있다
      source = 'timeStamp';
    } else if (num(V.days) && num(V.time)) {
      abs = (V.days * 1440 + V.time) * 60; // 옛 버전 DoL
      source = 'days+time';
    }
    if (abs == null) return null;
    const stamp = Math.floor(abs / 60);
    const minuteOfDay = ((stamp % 1440) + 1440) % 1440;
    const dayIndex = Math.floor(stamp / 1440); // 절대 날짜. 하루 경계 판정용
    // 화면에 보일 "며칠째": 시작일이 1일차
    const gameDay = num(V.startDate) ? dayIndex - Math.floor(V.startDate / 86400) + 1 : dayIndex;
    const epoch = num(V.startDate) ? V.startDate : null; // 새 게임을 시작하면 바뀐다
    return { stamp, minuteOfDay, dayIndex, gameDay, source, sleepHours, fatigue, epoch };
  }

  /** 화면용 시각 문자열 "07:05" */
  function hhmm(minuteOfDay) {
    const h = Math.floor(minuteOfDay / 60);
    const m = minuteOfDay % 60;
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  }

  /* 달력. 원본 DateTime과 같은 그레고리력(서기 1년 1월 1일 = 날짜 인덱스 0)이다.
   * 날짜 인덱스(dayIndex)는 절대 시각(초) / 86400 의 내림. 생일·학년 말 같은 날짜 계산에 쓴다. */
  const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const isLeap = (y) => y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  const yearStart = (y) => (y - 1) * 365 + Math.floor((y - 1) / 4) - Math.floor((y - 1) / 100) + Math.floor((y - 1) / 400);
  const monthDays = (y, m) => (m === 2 && isLeap(y) ? 29 : MONTH_DAYS[m - 1]);

  /** 연·월·일 → 날짜 인덱스. 일이 그 달보다 크면 말일로 (2월 29일 생일 → 평년 2월 28일) */
  function dayOf(y, m, d) {
    let n = yearStart(y);
    for (let i = 1; i < m; i++) n += monthDays(y, i);
    return n + Math.min(d, monthDays(y, m)) - 1;
  }

  /** 날짜 인덱스 → { year, month, day } */
  function date(dayIndex) {
    let y = Math.floor(dayIndex / 365.2425) + 1;
    while (yearStart(y) > dayIndex) y--;
    while (yearStart(y + 1) <= dayIndex) y++;
    let rest = dayIndex - yearStart(y);
    let m = 1;
    while (rest >= monthDays(y, m)) {
      rest -= monthDays(y, m);
      m++;
    }
    return { year: y, month: m, day: rest + 1 };
  }

  let last = null; // 마지막으로 읽은 값 (저장 안 함)
  let wdOffset = null; // 원본 Time.weekDay와 절대 날짜의 차이 (저장 안 함, 틱마다 다시 잼)

  /** 요일 1~7 (일~토, 원본 Time.weekDay와 같음).
   * 원본은 세이브마다 $weekDayOffset이 다를 수 있어서, 게임 안에서는 원본 Time.weekDay로 맞춘다.
   * 원본이 없으면(Node 테스트) 서기 1년 1월 1일 = 월요일로 계산한다. */
  function weekDay(dayIndex) {
    const off = wdOffset == null ? 1 : wdOffset;
    return ((((dayIndex + off) % 7) + 7) % 7) + 1;
  }

  function syncWeekDay(g) {
    try {
      if (typeof Time !== 'undefined' && Time && typeof Time.weekDay === 'number') {
        wdOffset = (((Time.weekDay - 1 - g.dayIndex) % 7) + 7) % 7;
      }
    } catch (e) {
      /* 원본 Time을 못 읽으면 계산값 */
    }
  }

  LU.clock = {
    readGame,
    hhmm,
    weekDay,
    dayOf,
    date,
    isLeap,
    monthDays,
    /** 화면용 날짜 "2023년 7월 7일" */
    dateText(dayIndex) {
      const t = date(dayIndex);
      return LU.t('date.full', { y: t.year, m: t.month, d: t.day, mon: LU.t('month.' + t.month) });
    },
    /** 그 달의 첫 번째 요일 wd(1~7 = 일~토)의 날짜 인덱스. 원본 getFirstWeekdayOfMonth와 같다 */
    firstWeekday(y, m, wd) {
      const first = dayOf(y, m, 1);
      return first + ((wd - weekDay(first) + 7) % 7);
    },
    /** 원본 Time.weekDay로 요일 기준을 맞춘다. g는 지금 원본 변수로 읽은 값이어야 한다 */
    syncWeekDay,
    /** 테스트용: 요일 기준 바꾸기 (null이면 계산값) */
    _setWeekOffset(o) {
      wdOffset = o;
    },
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
      syncWeekDay(g);
      core.clockSource = g.source;
      // 잔 시간: DoL의 수면 누계가 늘어난 만큼 (없으면 null → 시스템이 임시 규칙을 씀)
      let sleptMinutes = null;
      if (g.sleepHours != null) {
        if (core.lastSleepHours != null && g.sleepHours > core.lastSleepHours) {
          sleptMinutes = (g.sleepHours - core.lastSleepHours) * 60;
        } else {
          sleptMinutes = 0;
        }
        core.lastSleepHours = g.sleepHours;
      }
      if (g.epoch !== (core.epoch == null ? g.epoch : core.epoch)) {
        // 다른 게임(시작일이 다름)으로 바뀜: 이어서 계산하지 않고 기준만 다시 잡는다
        core.lastStamp = null;
      }
      core.epoch = g.epoch;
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
              vars: V, // 원본 변수. 쓰기는 LU.game 어댑터로만
              minuteOfDay: g.minuteOfDay, // 지금 시각(하루 기준 분)
              fromMinute: (((g.minuteOfDay - minutes) % 1440) + 1440) % 1440, // 흐르기 시작한 시각
              sleptMinutes: sleptMinutes == null ? null : Math.min(sleptMinutes, minutes),
              fatigue: g.fatigue, // 원본 피로 0~1 (없으면 null)
            });
          }
        }
      }
      let days = 0;
      if (g.dayIndex > core.day) {
        days = g.dayIndex - core.day;
        core.day = g.dayIndex;
        LU.settle.run({ day: g.gameDay, days });
      }
      return { ok: true, minutes, days };
    },
  };
})(globalThis.LU);
