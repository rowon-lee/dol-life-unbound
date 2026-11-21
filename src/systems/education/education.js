/* 학업 (P2): 학적부와 직업훈련 강좌·자격증.
 *
 * 학교는 원본 DoL 것을 그대로 쓴다(수업, 성적, 결석, 비행). 모드는 읽기만 한다:
 *   학적부  원본이 세는 빠진 수업 수($schoolLessonsMissed 합계)가 늘어난 만큼을 4주 단위로 모은다.
 *           4주가 지나면 성적표(원본 과목 등급 $sciencetrait 등)와 결석 수를 요약에 알리고 기록한다.
 *           4주 동안 10번 넘게 빠지면 '무단결석' 상태 → 구인 때 불리하다(career.hire 보정).
 *   강좌    사무실 건물의 직업훈련원(모드 패시지 "LU Training"). 수강료를 내고 등록해서
 *           하루 한 번 2시간씩 수업을 듣는다. 집중력(mind.focus)이 낮으면 진도가 덜 나간다.
 *           진도가 다 차면 시험을 본다. 붙으면 자격증 상태가 생긴다(직업 시스템이 지원 자격·시급으로 읽는다).
 * 직업과는 상태(certComputer, certBookkeeping, truant)와 보정치로만 이어진다. */
(function (LU) {
  'use strict';

  const PLACE = { name: 'LU Training', lobby: 'Office Lobby', lobbyExit: 'High Street' };

  const COURSES = {
    computer: { fee: 3000, sessions: 5, minutes: 120, cert: 'certComputer', req: {} },
    bookkeeping: { fee: 5000, sessions: 6, minutes: 120, cert: 'certBookkeeping', req: { maths: 1 } },
  };
  const EXAM_MIN = 60;
  const PERIOD = 28; // 성적표 주기(일)
  const TRUANT_AT = 10; // 4주에 이만큼 빠지면 무단결석

  // 자격증·결석 상태. 자격증은 끝나지 않는다
  LU.conditions.define({ id: 'certComputer', effects: [] });
  LU.conditions.define({ id: 'certBookkeeping', effects: [{ stat: 'career.wage.office', mul: 1.15 }] });
  LU.conditions.define({ id: 'truant', effects: [{ stat: 'career.hire', add: -0.15 }] });

  const st = () => LU.state.sys('education');
  const today = () => LU.state.core().day;

  /** 직업훈련원: 월~금 17~21시, 토 10~16시 */
  function isOpen(now) {
    if (now.weekDay >= 2 && now.weekDay <= 6) return now.hour >= 17 && now.hour < 21;
    if (now.weekDay === 7) return now.hour >= 10 && now.hour < 16;
    return false;
  }

  const sys = LU.registerSystem({
    id: 'education',
    init() {
      return { courses: {}, certs: [], record: { lastMissed: null, missed: 0, period: null, cards: [] } };
    },
  });

  /** 자격증 상태가 빠져 있으면 다시 건다(세이브에 상태가 지워졌을 때 등) */
  function syncCerts() {
    const s = st();
    for (const id of s.certs) {
      const c = COURSES[id];
      if (c && !LU.conditions.has(c.cert)) LU.conditions.apply(c.cert, { severity: 1, src: 'education' });
    }
  }
  LU.events.on('passage:end', () => {
    try {
      syncCerts();
    } catch (e) {
      /* 세이브가 아직 없음 */
    }
  });

  function gradeText(g) {
    return LU.game.SUBJECTS.map((k) => LU.t('edu.subject.' + k) + ' ' + LU.game.gradeLetter(g[k])).join(' · ');
  }

  function blocker(id, V) {
    const r = COURSES[id].req;
    if (r.maths != null && LU.game.grades(V).maths < r.maths) return 'edu.needMaths';
    return null;
  }

  /* ---------- 정산 (work 단계): 학적부 ---------- */
  LU.settle.on('work', (ctx) => {
    const s = st();
    const R = s.record;
    const V = typeof State !== 'undefined' ? State.variables : null;
    if (!V) return;
    const n = LU.game.lessonsMissed(V);
    if (n == null) return; // 원본에 학교 기록이 없음
    if (R.lastMissed != null && n > R.lastMissed) R.missed += n - R.lastMissed;
    R.lastMissed = n;
    if (R.missed >= TRUANT_AT) LU.conditions.apply('truant', { severity: 1, src: 'education' });
    const period = Math.floor(today() / PERIOD);
    if (R.period == null) R.period = period;
    if (period !== R.period) {
      const g = LU.game.grades(V);
      R.cards.unshift({ day: ctx.day, g, missed: R.missed });
      if (R.cards.length > 12) R.cards.length = 12;
      ctx.report('edu.reportCard', { grades: gradeText(g), missed: R.missed }, R.missed >= TRUANT_AT ? 'warn' : 'info');
      if (R.missed < TRUANT_AT && LU.conditions.has('truant')) LU.conditions.remove('truant');
      R.missed = 0;
      R.period = period;
    }
  });

  /* ---------- 링크 ---------- */
  LU.actions.register({
    ids: ['eduEnroll', 'eduStudy', 'eduExam'],
    requires: { [PLACE.lobby]: PLACE.lobbyExit },
    available(passage, V, now) {
      const s = st();
      if (passage === PLACE.lobby) {
        if (!LU.actions.decent(V)) return [];
        if (!isOpen(now)) return [{ label: 'edu.enter', disabled: 'edu.closed', minutes: 0 }];
        return [{ label: 'edu.enter', to: PLACE.name, minutes: 2 }];
      }
      if (passage !== PLACE.name) return [];
      const out = [];
      const leave = { label: 'edu.leave', to: PLACE.lobby, minutes: 2, last: true };
      if (!isOpen(now)) return [{ label: 'edu.closedNow', note: true }, leave];
      for (const id of Object.keys(COURSES)) {
        const c = COURSES[id];
        const name = LU.t('edu.course.' + id);
        if (s.certs.indexOf(id) >= 0) {
          out.push({ label: 'edu.haveCert', note: true, vars: { course: name } });
          continue;
        }
        const e = s.courses[id];
        if (!e) {
          const fee = LU.pay.price(c.fee);
          const a = { id: 'eduEnroll', arg: id, minutes: 10, label: 'edu.enroll', vars: { course: name, fee: LU.game.money(fee), n: c.sessions } };
          const why = blocker(id, V);
          if (why) a.disabled = why;
          else if (!LU.pay.canPay(fee, V)) a.disabled = 'econ.notEnough';
          out.push(a);
          continue;
        }
        out.push({ label: 'edu.progress', note: true, vars: { course: name, pct: Math.min(100, e.progress) } });
        if (e.progress >= 100) {
          out.push({ id: 'eduExam', arg: id, minutes: EXAM_MIN, label: 'edu.exam', vars: { course: name } });
        } else {
          const a = { id: 'eduStudy', arg: id, minutes: c.minutes, label: 'edu.study', vars: { course: name } };
          if (e.last === now.dayIndex) a.disabled = 'edu.doneToday';
          out.push(a);
        }
      }
      return out.concat(leave);
    },
    run(id, arg, V, now) {
      const s = st();
      const c = COURSES[arg];
      if (!c || !isOpen(now) || s.certs.indexOf(arg) >= 0) return null;
      const name = LU.t('edu.course.' + arg);
      if (id === 'eduEnroll') {
        if (s.courses[arg] || blocker(arg, V)) return null;
        const fee = LU.pay.price(c.fee);
        const how = LU.pay.charge(fee, V, 'course');
        if (!how) return null;
        s.courses[arg] = { progress: 0, sessions: 0, since: now.dayIndex, last: null, tries: 0 };
        return { key: how === 'card' ? 'edu.done.enrollCard' : 'edu.done.enroll', vars: { course: name, fee: LU.game.money(fee) } };
      }
      const e = s.courses[arg];
      if (!e) return null;
      const focus = LU.mod.value('mind.focus', 1);
      if (id === 'eduStudy') {
        if (e.last === now.dayIndex || e.progress >= 100) return null;
        const gain = Math.round((100 / c.sessions) * Math.max(0.4, Math.min(1.1, focus)));
        e.progress = Math.min(100, e.progress + gain);
        e.sessions += 1;
        e.last = now.dayIndex;
        LU.game.add('tiredness', 50 * (c.minutes / 60), V);
        return { key: e.progress >= 100 ? 'edu.done.studyReady' : 'edu.done.study', vars: { course: name, pct: e.progress } };
      }
      if (id === 'eduExam') {
        if (e.progress < 100) return null;
        const g = LU.game.grades(V).avg;
        const p = Math.max(0.1, Math.min(0.95, 0.55 + 0.1 * g + (focus - 1) * 0.8));
        e.tries += 1;
        if (LU.rng.random() < p) {
          s.certs.push(arg);
          delete s.courses[arg];
          LU.conditions.apply(c.cert, { severity: 1, src: 'education' });
          LU.events.emit('edu:certified', { id: arg });
          return { key: 'edu.done.passed', vars: { course: name } };
        }
        e.progress = 80; // 한 번 더 듣고 다시 본다
        return { key: 'edu.done.failed', vars: { course: name } };
      }
      return null;
    },
  });

  // 생활 창: 학업 칸
  LU.panel.add({
    id: 'education',
    order: 40,
    html(V, esc) {
      const s = st();
      if (!V) return '';
      let h = '<h4>' + esc(LU.t('edu.title')) + '</h4>';
      if (LU.game.lessonsMissed(V) != null) {
        h += '<p>' + esc(gradeText(LU.game.grades(V))) + '</p>';
        h += '<p class="lu-muted' + (s.record.missed >= TRUANT_AT ? ' lu-warn' : '') + '">' + esc(LU.t('edu.missedPeriod', { n: s.record.missed })) + '</p>';
      }
      const certs = s.certs.map((id) => LU.t('edu.course.' + id));
      h += '<p class="lu-muted">' + esc(LU.t('edu.certs')) + ': ' + esc(certs.length ? certs.join(', ') : LU.t('core.none')) + '</p>';
      for (const id of Object.keys(s.courses)) {
        h += '<p class="lu-muted">' + esc(LU.t('edu.progress', { course: LU.t('edu.course.' + id), pct: Math.min(100, s.courses[id].progress) })) + '</p>';
      }
      return h;
    },
  });

  LU.education = { COURSES, PERIOD, TRUANT_AT, isOpen, _sys: sys };
})(globalThis.LU);
