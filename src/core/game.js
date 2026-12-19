/* 원본 변수 어댑터. 모드가 원본 $ 변수에 쓰는 곳은 여기 한 군데뿐이다(규칙 2).
 * 쓸 수 있는 변수와 범위를 LIMITS에 적어 두고, 범위를 넘지 않게 자른다.
 *
 * DoL 0.5.12.13에는 배고픔·목마름·위생 변수가 이미 있다(0~2000, 클수록 나쁨).
 *   $hunger  : <<hunger N>> 위젯과 몇몇 장면(새 탑, 목장)이 쓴다. 시간이 흘러도 원본은 올리지 않는다.
 *   $thirst  : 몇몇 장면에서 줄어들기만 한다.
 *   $hygiene : 장면에서 더러워지면 오르고, 목욕·샤워·병원에서 0이 된다. <<drench>>는 3000으로 둔다.
 * 모드는 이 값들을 그대로 쓰고, 시간에 따라 오르는 부분만 더한다.
 * $statFreeze 가 켜져 있으면(원본 디버그 기능) 아무것도 바꾸지 않는다. */
(function (LU) {
  'use strict';

  function consts() {
    // C는 원본의 전역 상수 객체(전역 const라 globalThis에 없을 수 있음)
    return typeof C === 'object' && C ? C : null;
  }

  const LIMITS = {
    hunger: () => [0, 2000],
    thirst: () => [0, 2000],
    hygiene: () => [0, 3000],
    tiredness: () => {
      const c = consts();
      return [0, (c && c.tiredness && c.tiredness.max) || 2000];
    },
    money: () => [0, Infinity], // 펜스 단위 (£1 = 100)
    stress: (V) => [0, typeof V.stressmax === 'number' && V.stressmax > 0 ? V.stressmax : 10000],
    pain: () => [0, 200], // 원본 painClamp와 같은 범위
    // 학교를 떠난 뒤(졸업·자퇴) 원본 결석 벌점($lessonmissed 50 이상이면 비행·평판 감점)과
    // "어제 수업 N개를 빠졌다" 줄이 생기지 않게 비우는 데만 쓴다(학업 시스템)
    lessonmissed: () => [0, 75],
    lessonmissedtext: () => [0, 5],
    // 고아원을 나가 모드 집에 사는 동안 원본 베일리 집세 기한을 7일로 붙잡아 두는 데만 쓴다(주거 시스템)
    renttime: () => [-1000, 7],
    // 지하 연구소의 실험이 남기는 트라우마(연구소 시스템만 쓴다). 원본 <<trauma>>처럼 traumamax까지
    // 몸 단련(몸 시스템): 원본 <<physique>>·<<athletics>>처럼 근력·운동량·체력을 올리고, 오래 쉬면 내린다
    physique: (V) => [0, typeof V.physiquesize === 'number' && V.physiquesize > 0 ? V.physiquesize : 12000],
    physiqueuse: () => [0, 1000],
    athletics: () => [0, 1000],
    // 술(소지품의 소주·밀주): 원본 <<drunk>>처럼 취기를 올린다. 원본이 1분에 1씩 깎는다
    drunk: () => [0, 1000],
    trauma: (V) => [0, typeof V.traumamax === 'number' && V.traumamax > 0 ? V.traumamax : 5000],
  };

  // 원본 범죄 수치 $crime[종류].current (0~C.crime.max = 10000, 종류는 setup.crimeNames).
  // 원본 <<crimeUp>>·<<crimeDown>>처럼 current·history·daily·count를 함께 바꾼다(법률 시스템, 그리고 경찰을 피해 달아난 공무집행방해(resisting)만 경찰 시스템):
  //   올리기: 모드가 잡은 범죄(약국 절도 등), 벌금 미납 수배(obstruction), 법정 구속(원본 감옥 형기 = 합계 / 250일)
  //   내리기: 수배를 걸었던 벌금을 낸 뒤, 모드가 올린 몫만큼만
  const CRIMES = ['assault', 'coercion', 'destruction', 'exposure', 'obstruction', 'prostitution', 'resisting', 'thievery', 'petty', 'trespassing'];
  const CRIME_MAX = 10000;

  function vars(V) {
    if (V) return V;
    if (typeof State === 'undefined' || !State.variables) throw new Error('[LU] SugarCube State가 아직 없습니다');
    return State.variables;
  }

  function num(x) {
    return typeof x === 'number' && isFinite(x) ? x : 0;
  }

  /** 펜스 → "£12.50". 원본 formatMoney와 같은 모양이지만 원본 임시 변수를 건드리지 않는다 */
  function money(p) {
    p = Math.round(p);
    const sign = p < 0 ? '-' : '';
    const a = Math.abs(p);
    const pounds = Math.floor(a / 100);
    const pence = a % 100;
    return sign + '£' + pounds.toLocaleString('en-GB') + (pence && pounds <= 9999 ? '.' + String(pence).padStart(2, '0') : '');
  }

  // 원본 과목 등급($sciencetrait 등): -1 F, 0 D, 1 C, 2 B, 3 A, 4 A* (원본 <<historyrequired>> 표기)
  const SUBJECTS = ['science', 'maths', 'english', 'history'];
  const GRADE = { '-1': 'F', 0: 'D', 1: 'C', 2: 'B', 3: 'A', 4: 'A*' };

  /** 원본 과목 등급. { science, maths, english, history, avg } (avg는 소수 한 자리) */
  function grades(V) {
    V = vars(V);
    const out = {};
    let sum = 0;
    for (const k of SUBJECTS) {
      const t = V[k + 'trait'];
      out[k] = typeof t === 'number' && isFinite(t) ? Math.max(-1, Math.min(4, Math.round(t))) : 0;
      sum += out[k];
    }
    out.avg = Math.round((sum / SUBJECTS.length) * 10) / 10;
    return out;
  }

  /** 원본이 센 빠진 수업 수 합계($schoolLessonsMissed). 없으면 null */
  function lessonsMissed(V) {
    V = vars(V);
    const m = V.schoolLessonsMissed;
    if (!m || typeof m !== 'object') return typeof V.lessonmissed === 'number' ? V.lessonmissed : null;
    let n = 0;
    for (const k of Object.keys(m)) if (typeof m[k] === 'number' && m[k] > 0) n += m[k];
    return n;
  }

  const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

  /** 원본 생일($birthmonth "september", $birthday 3). 원본 기본값도 9월 3일이다 */
  function birthday(V) {
    V = vars(V);
    let m = MONTHS.indexOf(String(V.birthmonth || '').toLowerCase()) + 1;
    if (!m && typeof V.birthmonth === 'number' && V.birthmonth >= 1 && V.birthmonth <= 12) m = Math.floor(V.birthmonth);
    let d = typeof V.birthday === 'number' && isFinite(V.birthday) ? Math.floor(V.birthday) : 0;
    if (!m) m = 9;
    if (d < 1 || d > 31) d = 3;
    return { month: m, day: d };
  }

  // 원본 날씨 이름(Weather.name): clear, lightClouds, heavyClouds, lightPrecipitation, heavyPrecipitation, storm, thunderstorm
  /** 원본 날씨·기온·체온을 읽는다(읽기만). 원본 Weather가 없으면(Node 테스트) V.luWeather 흉내값을 쓴다.
   *  { name, snow, air(지금 있는 곳 기온), outside, body(체온 °C), wet(0~1) } 또는 null */
  function weather(V) {
    V = vars(V);
    if (V.luWeather && typeof V.luWeather === 'object') return Object.assign({ outside: true, wet: 0, snow: false }, V.luWeather);
    try {
      if (typeof Weather === 'undefined' || !Weather) return null;
      const outside = !!V.outside;
      const body = V.player && typeof V.player.bodyTemperature === 'number' && isFinite(V.player.bodyTemperature) ? V.player.bodyTemperature : 37;
      return {
        name: Weather.name,
        snow: !!Weather.isSnow,
        air: outside ? Weather.apparentTemperature : Weather.insideTemperature,
        outside,
        body,
        wet: Math.max(0, Math.min(1, Number(Weather.wetness) || 0)),
      };
    } catch (e) {
      return null;
    }
  }

  /** 원본 범죄 수치 { total, types: { 종류: current } }. 원본 값이 없으면 0 */
  function crimes(V) {
    V = vars(V);
    const out = { total: 0, types: {} };
    const c = V.crime && typeof V.crime === 'object' ? V.crime : null;
    for (const k of CRIMES) {
      const x = c && c[k] && typeof c[k].current === 'number' && isFinite(c[k].current) ? c[k].current : 0;
      out.types[k] = x;
      out.total += x;
    }
    return out;
  }

  /** 원본 범죄 수치를 올리거나(delta > 0) 내린다. 실제로 바뀐 양을 돌려준다 */
  function crime(type, delta, V) {
    V = vars(V);
    if (V.statFreeze === true || !delta || CRIMES.indexOf(type) < 0) return 0;
    const c = V.crime && V.crime[type];
    if (!c || typeof c.current !== 'number') return 0;
    const n = (k) => (typeof c[k] === 'number' && isFinite(c[k]) ? c[k] : 0);
    if (delta > 0) {
      const d = Math.min(Math.round(delta), CRIME_MAX - c.current);
      if (d <= 0) return 0;
      c.current += d;
      c.history = n('history') + d;
      c.daily = n('daily') + d;
      c.count = n('count') + 1;
      c.countHistory = n('countHistory') + 1;
      return d;
    }
    const d = Math.min(Math.round(-delta), c.current);
    if (d <= 0) return 0;
    c.current -= d;
    c.daily = Math.max(0, n('daily') - d);
    if (c.current === 0) c.count = 0;
    return -d;
  }

  // 원본 변신 단계·쌓임 변수(읽기만). 단계 0~6(타락천사 0~4), 쌓임 0~100(원본 <<transform>>이 자른다)
  const TRANSFORMS = {
    wolf: ['wolfgirl', 'wolfbuild'], cat: ['cat', 'catbuild'], cow: ['cow', 'cowbuild'], harpy: ['harpy', 'birdbuild'],
    fox: ['fox', 'foxbuild'], angel: ['angel', 'angelbuild'], fallen: ['fallenangel', 'fallenbuild'], demon: ['demon', 'demonbuild'],
  };

  /** 원본 변신 { 변신: { level, build } }. 원본 값이 없으면 0 */
  function transforms(V) {
    V = vars(V);
    const out = {};
    for (const k of Object.keys(TRANSFORMS)) {
      const [lv, b] = TRANSFORMS[k];
      out[k] = { level: Math.max(0, num(V[lv])), build: Math.max(0, Math.min(100, num(V[b]))) };
    }
    return out;
  }

  /** 원본 겉모습(읽기만): 머리 색 $haircolour, 길이 $hairlength(0~1000), 뒷머리 $hairtype, 앞머리 $fringetype.
   *  신분 시스템이 미제 파일 사진과 지금 얼굴이 얼마나 닮았는지 볼 때 쓴다. 길이는 200 단위 칸으로.
   *  face = 얼굴을 고친 번호(look:face 질의, 얼굴 고치기 시스템이 채움, 없으면 0) */
  function look(V) {
    V = vars(V);
    const str = (x) => (typeof x === 'string' ? x : '');
    const q = { face: 0 };
    if (LU.events) LU.events.emit('look:face', q);
    return { colour: str(V.haircolour), length: Math.max(0, Math.min(5, Math.floor(num(V.hairlength) / 200))), style: str(V.hairtype), fringe: str(V.fringetype), face: q.face || 0 };
  }
  /** 얼굴을 고친 번호가 다른 두 겉모습이면 닮음에 곱하는 값(뼈가 달라 머리가 같아도 잘 못 알아본다) */
  const FACE_MUL = 0.35;
  const faceMul = (a, b) => (((a && a.face) || 0) === ((b && b.face) || 0) ? 1 : FACE_MUL);

  LU.game = {
    money,
    look,
    FACE_MUL,
    faceMul,
    transforms,
    CRIMES,
    crimes,
    crime,
    weather,
    SUBJECTS,
    grades,
    lessonsMissed,
    birthday,
    /** 등급 숫자 → 글자 (원본 표기) */
    gradeLetter(t) {
      return GRADE[Math.max(-1, Math.min(4, Math.round(t)))];
    },
    LIMITS,
    get(name, V) {
      return num(vars(V)[name]);
    },
    max(name, V) {
      return LIMITS[name](vars(V))[1];
    },
    /** 더하고 범위로 자른다. 원본이 이미 최대치를 넘겨 둔 값(예: $hygiene 3000)은 더 올리지만 않는다. */
    add(name, delta, V) {
      V = vars(V);
      if (!LIMITS[name]) throw new Error('[LU] 쓸 수 없는 원본 변수: ' + name);
      if (V.statFreeze === true || !delta) return num(V[name]);
      const [lo, hi] = LIMITS[name](V);
      const cur = num(V[name]);
      let next = cur + delta;
      if (delta > 0) next = Math.min(next, Math.max(hi, cur));
      next = Math.max(lo, next);
      V[name] = next;
      return next;
    },
    /** 원본 음식 보관함($foodstuff)에서 하나 꺼낸다. 성공하면 true */
    takeFood(key, V) {
      V = vars(V);
      const f = V.foodstuff && V.foodstuff[key];
      if (!f || !(f.amount > 0)) return false;
      f.amount -= 1;
      return true;
    },
  };
})(globalThis.LU);
