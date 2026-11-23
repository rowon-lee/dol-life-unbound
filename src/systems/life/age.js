/* 인생 장기 진행: 나이.
 *
 * 원본 DoL에는 나이가 없고 생일($birthmonth, $birthday, 기본 9월 3일)만 있다.
 * 원본 학교 이야기가 이어지는 동안은 나이를 START_AGE(18)에 멈춰 둔다. 원본 사건이 깨지지 않게 하려는 것이다.
 * 학업 시스템이 졸업(graduate)이나 자퇴(dropout) 상태를 걸면 그날부터 나이가 흐른다.
 *   생일    원본 생일이 지날 때마다 한 살. 흐른 날짜를 한 번에 세서 빨리감기에도 맞다(규칙 5).
 *   몸      나이가 들어도 몸은 늙지 않는다(사용자 결정 2026-11-22 외형, 2026-11-23 몸 전체): 모습·묘사·체력·병치레 어느 것도
 *           나이로 바꾸지 않는다. 늙고 죽는 건 도시의 다른 사람들뿐이다(인간관계·도시 권력). 나이는 서류·정년의 숫자로만 쓴다.
 * 다른 시스템에는 상태와 보정치로만 알린다:
 *   age (숨김)          보정치 life.age = 나이. 직업 정년·채용이 읽는다
 *   age_<단계> (숨김)    청년·장년·중년·노년 같은 생애 단계. 이름표일 뿐 몸에 거는 효과는 없다(몸은 늙지 않는다)
 *   이벤트 life:birthday { age, n }, life:stage { from, to }, life:flowStart { age }
 * 안 늙는 얼굴로 나이 드는 비용(속 나이, 서류와 얼굴의 어긋남)은 aging.js(같은 시스템). */
(function (LU) {
  'use strict';

  const LIFE = { startAge: 18, ageCap: 10000 }; // ageCap: 상태 심각도(0~1)에 나이를 싣는 눈금. 판타지 수명 대비
  // 생애 단계(위에서부터 나이 하한). 몸은 늙지 않으므로 effects에 몸(body.*·need.*)·외형을 넣지 않는다(시험이 지킨다)
  const STAGES = [
    { key: 'elder', min: 80, effects: [] },
    { key: 'senior', min: 65, effects: [] },
    { key: 'middle', min: 50, effects: [] },
    { key: 'prime', min: 35, effects: [] },
    { key: 'young', min: 18, effects: [] },
    { key: 'teen', min: 0, effects: [] },
  ];

  LU.conditions.define({ id: 'age', hidden: true, effects: [{ stat: 'life.age', add: LIFE.ageCap }] });
  for (const g of STAGES) LU.conditions.define({ id: 'age_' + g.key, hidden: true, effects: g.effects });

  const st = () => LU.state.sys('life');
  const flowingNow = () => LU.conditions.has('graduate') || LU.conditions.has('dropout');
  const stageOf = (age) => STAGES.find((g) => age >= g.min);

  function vars(V) {
    return V || (typeof State !== 'undefined' && State.variables ? State.variables : {});
  }

  /** 날짜 from~to(둘 다 포함) 사이에 생일이 몇 번 있는지 */
  function birthdaysIn(from, to, bd) {
    if (to < from) return 0;
    let n = 0;
    const y1 = LU.clock.date(to).year;
    for (let y = LU.clock.date(from).year; y <= y1; y++) {
      const b = LU.clock.dayOf(y, bd.month, bd.day);
      if (b >= from && b <= to) n++;
    }
    return n;
  }

  /** 날짜 d부터 다음 생일까지 남은 날 (오늘이면 0) */
  function daysToBirthday(d, bd) {
    const y = LU.clock.date(d).year;
    let b = LU.clock.dayOf(y, bd.month, bd.day);
    if (b < d) b = LU.clock.dayOf(y + 1, bd.month, bd.day);
    return b - d;
  }

  /** 나이·생애 단계 상태를 저장된 나이에 맞춘다 */
  function refresh() {
    const s = st();
    const sev = s.age / LIFE.ageCap;
    const c = LU.conditions.get('age');
    if (!c || Math.abs(c.severity - sev) > 1e-12) LU.conditions.apply('age', { severity: sev, src: 'life' });
    const g = stageOf(s.age);
    for (const x of STAGES) {
      const id = 'age_' + x.key;
      if (x === g && !LU.conditions.has(id)) LU.conditions.apply(id, { severity: 1, src: 'life' });
      else if (x !== g && LU.conditions.has(id)) LU.conditions.remove(id);
    }
    if (s.stage !== g.key) {
      const from = s.stage;
      s.stage = g.key;
      if (from) LU.events.emit('life:stage', { from, to: g.key });
    }
  }

  /** 학교를 떠났으면 나이가 흐르기 시작한다 */
  function start(day) {
    const s = st();
    if (s.flowing || !flowingNow()) return false;
    s.flowing = true;
    s.since = day;
    s.upto = day - 1; // 오늘이 생일이면 오늘부터 센다
    LU.events.emit('life:flowStart', { age: s.age });
    return true;
  }

  const sys = LU.registerSystem({
    id: 'life',
    LIFE,
    init() {
      // 나머지 칸(속 나이 시작점·알림·의심 횟수·먼저 간 동년배)은 aging.js의 fill이 채운다
      return { age: LIFE.startAge, flowing: false, since: null, upto: null, stage: null, onset: {}, oldSeen: {}, stopAt: null, doubts: 0, peers: 0, log: [] };
    },
    migrate(s) {
      // 17: 안 늙는 얼굴로 나이 들기(aging.js) 칸
      if (LU.life && LU.life.aging) LU.life.aging.fill(s);
    },
  });

  // 졸업·자퇴 상태가 생기면 바로 (자퇴는 낮에 하므로 그날부터)
  LU.events.on('condition:added', (c) => {
    if (!c || (c.id !== 'graduate' && c.id !== 'dropout')) return;
    try {
      const day = LU.state.core().day;
      if (day != null) start(day);
    } catch (e) {
      /* 상태가 아직 없음 */
    }
  });

  LU.events.on('passage:end', () => {
    try {
      const day = LU.state.core().day;
      if (day != null) start(day);
      refresh();
    } catch (e) {
      /* 세이브가 아직 없음 */
    }
  });

  /* ---------- 정산 (social 단계): 생일 ---------- */
  LU.settle.on('social', (ctx) => {
    const s = st();
    const d = LU.state.core().day;
    const bd = LU.game.birthday(vars());
    start(d);
    if (s.upto == null) s.upto = d - ctx.days;
    const n = birthdaysIn(s.upto + 1, d, bd);
    const today = daysToBirthday(d, bd) === 0;
    s.upto = d;
    if (n > 0) {
      if (s.flowing) {
        s.age += n;
        ctx.report(today && n === 1 ? 'life.report.birthday' : 'life.report.aged', { age: s.age });
        LU.events.emit('life:birthday', { age: s.age, n });
      } else if (today) {
        ctx.report('life.report.birthdayFrozen', { age: s.age });
      }
    }
    refresh();
  });

  // 생활 창: 나이 칸 (맨 위)
  LU.panel.add({
    id: 'life',
    icon: 'hourglass',
    order: 5,
    html(V, esc) {
      const s = st();
      const bd = LU.game.birthday(vars(V));
      let h = '<h4>' + esc(LU.t('life.title')) + '</h4>';
      h += '<p><span class="gold">' + esc(LU.t('life.age', { age: s.age })) + '</span> · ' + esc(LU.t('life.stage.' + stageOf(s.age).key)) + '</p>';
      const d = LU.state.core().day;
      if (d != null) {
        const left = daysToBirthday(d, bd);
        h += '<p class="lu-muted">' + esc(LU.t(left === 0 ? 'life.birthdayToday' : 'life.birthday', { m: bd.month, d: bd.day, mon: LU.t('month.' + bd.month), left })) + '</p>';
      }
      h += '<p class="lu-muted">' + esc(LU.t(s.flowing ? 'life.flowing' : 'life.frozen', { date: s.since != null ? LU.clock.dateText(s.since) : '' })) + '</p>';
      if (LU.life.aging) h += LU.life.aging.panelHtml(esc);
      return h;
    },
  });

  LU.life = { LIFE, STAGES, stageOf, birthdaysIn, daysToBirthday, refresh, _sys: sys };
})(globalThis.LU);
