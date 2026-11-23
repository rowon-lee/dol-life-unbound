/* 학업 (P2): 학적부와 시립 전문학교(학과·과목·자격증·졸업장).
 *
 * 고등학교는 원본 DoL 것을 그대로 쓴다(수업, 성적, 결석, 비행). 모드는 읽기만 한다:
 *   학적부  원본이 세는 빠진 수업 수($schoolLessonsMissed 합계)가 늘어난 만큼을 4주 단위로 모은다.
 *           4주가 지나면 성적표(원본 과목 등급 $sciencetrait 등)와 결석 수를 요약에 알리고 기록한다.
 *           4주 동안 10번 넘게 빠지면 '무단결석' 상태 → 구인 때 불리하다(career.hire 보정).
 *   전문학교 사무실 건물 위층의 시립 전문학교(모드 패시지 "LU Training"). 평일 저녁·토요일 낮 과정.
 *           학과 하나에 입학하면(입학금) 그 학과 과목을 들을 수 있다. 과목마다 수강료를 내고
 *           하루 한 번 2시간씩 수업, 진도가 차면 시험. 붙으면 그 과목 자격증.
 *           학과 과목을 다 따면 졸업장. 학과를 바꿔도 딴 자격증은 남는다.
 *           학과마다 입학 조건(원본 과목 등급)이 있다.
 * 다른 시스템과는 상태로만 이어진다:
 *   cert(part = 과목)          과목 자격증 (숨김 상태)
 *   credential(part = 학과)    그 학과 과목 중 딴 비율 = 심각도 (1이면 졸업장). 직업 승진 조건이 읽는다.
 *   truant                    무단결석 (career.hire −15%)
 * 수업 진도는 보정치 edu.studyGain(교육 분야 직위 등)과 집중력 mind.focus를 받는다. */
(function (LU) {
  'use strict';

  const PLACE = { name: 'LU Training', lobby: 'Office Lobby', lobbyExit: 'High Street' };

  // 과목: 수강료(펜스, 물가 1 기준), 수업 횟수. 여러 학과가 같은 과목을 쓸 수 있다(컴퓨터 활용)
  const COURSES = {
    computer: { fee: 3000, sessions: 5 },
    bookkeeping: { fee: 5000, sessions: 6 },
    marketing: { fee: 5000, sessions: 6 },
    programming: { fee: 6000, sessions: 7 },
    network: { fee: 6000, sessions: 6 },
    firstAid: { fee: 3000, sessions: 4 },
    anatomy: { fee: 5000, sessions: 6 },
    nursing: { fee: 7000, sessions: 8 },
    foodHygiene: { fee: 2500, sessions: 4 },
    cooking: { fee: 5000, sessions: 6 },
    menuPlanning: { fee: 5000, sessions: 5 },
    drawing: { fee: 3500, sessions: 5 },
    hairCare: { fee: 5000, sessions: 6 },
    styling: { fee: 5500, sessions: 6 },
    civics: { fee: 3500, sessions: 5 },
    adminPractice: { fee: 4500, sessions: 6 },
    criminalLaw: { fee: 6500, sessions: 7 },
    pedagogy: { fee: 4000, sessions: 5 },
    tutoring: { fee: 4500, sessions: 6 },
    counseling: { fee: 5500, sessions: 6 },
    forklift: { fee: 4000, sessions: 4 },
    logisticsMgmt: { fee: 5500, sessions: 6 },
    safety: { fee: 3000, sessions: 4 },
    localHistory: { fee: 3500, sessions: 5 },
    archiving: { fee: 4500, sessions: 5 },
    curation: { fee: 6000, sessions: 6 },
    photography: { fee: 4500, sessions: 5 },
    writing: { fee: 3500, sessions: 5 },
    broadcasting: { fee: 5500, sessions: 6 },
    animalCare: { fee: 3000, sessions: 4 },
    vetNursing: { fee: 6500, sessions: 7 },
    riding: { fee: 6000, sessions: 6 },
    coaching: { fee: 3500, sessions: 5 },
    dance: { fee: 4500, sessions: 6 },
    fitness: { fee: 4000, sessions: 5 },
  };

  // 학과: 과목 목록, 입학 조건(원본 과목 등급: -1 F … 4 A*), 입학금
  const DEPTS = {
    business: { courses: ['computer', 'bookkeeping', 'marketing'], req: {}, fee: 2000 },
    it: { courses: ['computer', 'programming', 'network'], req: { maths: 1 }, fee: 3000 },
    health: { courses: ['firstAid', 'anatomy', 'nursing'], req: { science: 1 }, fee: 3000 },
    culinary: { courses: ['foodHygiene', 'cooking', 'menuPlanning'], req: {}, fee: 2000 },
    design: { courses: ['drawing', 'hairCare', 'styling'], req: {}, fee: 2000 },
    law: { courses: ['civics', 'adminPractice', 'criminalLaw'], req: { history: 1 }, fee: 3000 },
    education: { courses: ['pedagogy', 'tutoring', 'counseling'], req: { english: 1 }, fee: 3000 },
    logistics: { courses: ['safety', 'forklift', 'logisticsMgmt'], req: {}, fee: 2000 },
    humanities: { courses: ['localHistory', 'archiving', 'curation'], req: { history: 0 }, fee: 2000 },
    media: { courses: ['writing', 'photography', 'broadcasting'], req: { english: 0 }, fee: 2500 },
    animal: { courses: ['animalCare', 'riding', 'vetNursing'], req: { science: 0 }, fee: 2500 },
    sports: { courses: ['fitness', 'coaching', 'dance'], req: {}, fee: 2000 },
  };

  const LESSON_MIN = 120;
  const EXAM_MIN = 60;
  const PERIOD = 28; // 성적표 주기(일)
  const TRUANT_AT = 10; // 4주에 이만큼 빠지면 무단결석

  LU.conditions.define({ id: 'cert', hidden: true, effects: [] });
  LU.conditions.define({ id: 'credential', hidden: true, effects: [] });
  LU.conditions.define({ id: 'truant', effects: [{ stat: 'career.hire', add: -0.15 }] });

  const st = () => LU.state.sys('education');

  /** 시립 전문학교: 월~금 17~21시, 토 10~16시 */
  function isOpen(now) {
    if (now.weekDay >= 2 && now.weekDay <= 6) return now.hour >= 17 && now.hour < 21;
    if (now.weekDay === 7) return now.hour >= 10 && now.hour < 16;
    return false;
  }

  function fresh() {
    return {
      dept: null,
      courses: {},
      certs: [],
      diplomas: [],
      record: { lastMissed: null, missed: 0, period: null, cards: [] },
      // 고등학교(원본 학교) 학적: enrolled 재학, graduated 졸업, dropout 자퇴. 학년 말·유급·자퇴는 school.js
      school: { status: 'enrolled', gradYear: null, yearMissed: 0, retained: 0, doneDay: null },
    };
  }

  const sys = LU.registerSystem({
    id: 'education',
    init: fresh,
  });

  function fill(s) {
    const d = fresh();
    for (const k of Object.keys(d)) if (s[k] === undefined) s[k] = d[k];
    for (const k of Object.keys(d.school)) if (s.school[k] === undefined) s.school[k] = d.school[k];
    return s;
  }

  /** 자격증·학과 진도 상태를 저장된 자격증 목록에 맞춘다 */
  function syncCreds() {
    const s = fill(st());
    for (const id of s.certs) if (!LU.conditions.has('cert', id)) LU.conditions.apply('cert', { part: id, severity: 1, src: 'education' });
    for (const d of Object.keys(DEPTS)) {
      const list = DEPTS[d].courses;
      const n = list.filter((c) => s.certs.indexOf(c) >= 0).length;
      const c = LU.conditions.get('credential', d);
      if (!n) {
        if (c) LU.conditions.remove('credential', d);
      } else if (!c || Math.abs(c.severity - n / list.length) > 1e-9) {
        LU.conditions.apply('credential', { part: d, severity: n / list.length, src: 'education' });
      }
    }
  }
  // 신분을 바꿨다(신분 시스템): 자격증·졸업장·수강 기록은 옛 이름 것이다. 고등학교 학적(졸업·자퇴)은 서류에 같이 꾸며 넣는다
  LU.events.on('identity:changed', () => {
    try {
      const s = fill(st());
      s.pastCerts = (s.pastCerts || []).concat(s.certs).slice(-40);
      s.certs = [];
      s.diplomas = [];
      s.dept = null;
      s.courses = {};
      LU.conditions.remove('cert');
      syncCreds();
    } catch (err) {
      console.error('[LU] 신분 바꾸기(학업) 실패', err);
    }
  });
  LU.events.on('passage:end', () => {
    try {
      syncCreds();
    } catch (e) {
      /* 세이브가 아직 없음 */
    }
  });

  function gradeText(g) {
    return LU.game.SUBJECTS.map((k) => LU.t('edu.subject.' + k) + ' ' + LU.game.gradeLetter(g[k])).join(' · ');
  }

  function reqText(req) {
    const keys = Object.keys(req);
    if (!keys.length) return LU.t('edu.reqNone');
    return keys.map((k) => LU.t('edu.subject.' + k) + ' ' + LU.game.gradeLetter(req[k])).join(', ') + LU.t('edu.reqOrBetter');
  }

  function admitBlocker(id, V) {
    const r = DEPTS[id].req;
    const g = LU.game.grades(V);
    for (const k of Object.keys(r)) if (g[k] < r[k]) return 'edu.needGrade';
    return null;
  }

  function deptDone(s, id) {
    return DEPTS[id].courses.every((c) => s.certs.indexOf(c) >= 0);
  }

  /* ---------- 정산 (work 단계): 학적부 ---------- */
  LU.settle.on('work', (ctx) => {
    const s = fill(st());
    const R = s.record;
    const V = typeof State !== 'undefined' ? State.variables : null;
    if (!V) return;
    const n = LU.game.lessonsMissed(V);
    if (n == null) return; // 원본에 학교 기록이 없음
    if (s.school.status !== 'enrolled') {
      // 졸업·자퇴 뒤에는 원본이 세는 결석을 학적부에 넣지 않는다(기준만 따라간다)
      R.lastMissed = n;
      R.missed = 0;
      if (LU.conditions.has('truant')) LU.conditions.remove('truant');
      return;
    }
    if (R.lastMissed != null && n > R.lastMissed) {
      R.missed += n - R.lastMissed;
      s.school.yearMissed += n - R.lastMissed;
    }
    R.lastMissed = n;
    if (R.missed >= TRUANT_AT) LU.conditions.apply('truant', { severity: 1, src: 'education' });
    const period = Math.floor(LU.state.core().day / PERIOD);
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
  let browse = null; // 학과 안내에서 고른 학과 (화면 상태, 저장 안 함)

  function courseRows(s, V, now) {
    const out = [];
    for (const id of DEPTS[s.dept].courses) {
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
        if (!LU.pay.canPay(fee, V)) a.disabled = 'econ.notEnough';
        out.push(a);
        continue;
      }
      out.push({ label: 'edu.progress', note: true, vars: { course: name, pct: Math.min(100, e.progress) } });
      if (e.progress >= 100) {
        out.push({ id: 'eduExam', arg: id, minutes: EXAM_MIN, label: 'edu.exam', vars: { course: name } });
      } else {
        const a = { id: 'eduStudy', arg: id, minutes: LESSON_MIN, label: 'edu.study', vars: { course: name } };
        if (e.last === now.dayIndex) a.disabled = 'edu.doneToday';
        out.push(a);
      }
    }
    return out;
  }

  LU.actions.register({
    ids: ['eduAdmit', 'eduBrowse', 'eduDrop', 'eduEnroll', 'eduStudy', 'eduExam'],
    requires: { [PLACE.lobby]: PLACE.lobbyExit },
    available(passage, V, now) {
      const s = fill(st());
      if (passage === PLACE.lobby) {
        if (!LU.actions.decent(V)) return [];
        if (!isOpen(now)) return [{ label: 'edu.enter', disabled: 'edu.closed', minutes: 0 }];
        return [{ label: 'edu.enter', to: PLACE.name, minutes: 2 }];
      }
      if (passage !== PLACE.name) return [];
      const out = [];
      const leave = { label: 'edu.leave', to: PLACE.lobby, minutes: 2, last: true };
      if (!isOpen(now)) return [{ label: 'edu.closedNow', note: true }, leave];
      // 내 학과
      if (s.dept) {
        out.push({ label: 'edu.myDept', note: true, vars: { dept: LU.t('edu.dept.' + s.dept) } });
        for (const r of courseRows(s, V, now)) out.push(r);
      }
      // 학과 안내
      out.push({ label: 'edu.deptsTitle', note: true });
      for (const id of Object.keys(DEPTS)) {
        if (id === s.dept) continue;
        const done = deptDone(s, id);
        out.push({ id: 'eduBrowse', arg: id, minutes: 0, label: done ? 'edu.deptRowDone' : 'edu.deptRow', vars: { dept: LU.t('edu.dept.' + id), courses: DEPTS[id].courses.map((c) => LU.t('edu.course.' + c)).join(', ') } });
        if (browse !== id) continue;
        const D = DEPTS[id];
        out.push({ label: 'edu.deptInfo', note: true, vars: { req: reqText(D.req), fee: LU.game.money(LU.pay.price(D.fee)) } });
        if (done) continue;
        const a = { id: 'eduAdmit', arg: id, minutes: 20, label: s.dept ? 'edu.switch' : 'edu.admit', vars: { dept: LU.t('edu.dept.' + id), fee: LU.game.money(LU.pay.price(D.fee)) } };
        const why = admitBlocker(id, V);
        if (why) a.disabled = why;
        else if (!LU.pay.canPay(LU.pay.price(D.fee), V)) a.disabled = 'econ.notEnough';
        out.push(a);
      }
      if (s.dept) out.push({ id: 'eduDrop', minutes: 5, label: 'edu.drop', vars: { dept: LU.t('edu.dept.' + s.dept) } });
      return out.concat(leave);
    },
    run(id, arg, V, now) {
      const s = fill(st());
      if (id === 'eduBrowse') {
        browse = browse === arg ? null : arg;
        return null;
      }
      if (!isOpen(now)) return null;
      if (id === 'eduAdmit') {
        const D = DEPTS[arg];
        if (!D || s.dept === arg || admitBlocker(arg, V)) return null;
        const fee = LU.pay.price(D.fee);
        const how = LU.pay.charge(fee, V, 'tuition');
        if (!how) return null;
        s.dept = arg;
        browse = null;
        return { key: 'edu.done.admit', vars: { dept: LU.t('edu.dept.' + arg), fee: LU.game.money(fee) } };
      }
      if (id === 'eduDrop') {
        if (!s.dept) return null;
        const name = LU.t('edu.dept.' + s.dept);
        // 듣던 과목 진도는 버린다(딴 자격증은 남는다)
        for (const c of DEPTS[s.dept].courses) delete s.courses[c];
        s.dept = null;
        return { key: 'edu.done.drop', vars: { dept: name } };
      }
      const c = COURSES[arg];
      if (!c || !s.dept || DEPTS[s.dept].courses.indexOf(arg) < 0 || s.certs.indexOf(arg) >= 0) return null;
      const name = LU.t('edu.course.' + arg);
      if (id === 'eduEnroll') {
        if (s.courses[arg]) return null;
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
        const base = (100 / c.sessions) * Math.max(0.4, Math.min(1.1, focus));
        const gain = Math.round(LU.mod.value('edu.studyGain', base));
        e.progress = Math.min(100, e.progress + gain);
        e.sessions += 1;
        e.last = now.dayIndex;
        LU.game.add('tiredness', 50 * (LESSON_MIN / 60), V);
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
          const dept = s.dept;
          syncCreds();
          LU.events.emit('edu:certified', { id: arg });
          if (deptDone(s, dept) && s.diplomas.indexOf(dept) < 0) {
            s.diplomas.push(dept);
            LU.events.emit('edu:graduated', { dept });
            return { key: 'edu.done.graduated', vars: { course: name, dept: LU.t('edu.dept.' + dept) } };
          }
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
    icon: 'book',
    order: 40,
    html(V, esc) {
      const s = fill(st());
      if (!V) return '';
      let h = '<h4>' + esc(LU.t('edu.title')) + '</h4>';
      if (LU.game.lessonsMissed(V) != null) {
        h += '<p>' + esc(gradeText(LU.game.grades(V))) + '</p>';
        if (s.school.status === 'enrolled') h += '<p class="lu-muted' + (s.record.missed >= TRUANT_AT ? ' lu-warn' : '') + '">' + esc(LU.t('edu.missedPeriod', { n: s.record.missed })) + '</p>';
      }
      if (s.dept) h += '<p>' + esc(LU.t('edu.myDept', { dept: LU.t('edu.dept.' + s.dept) })) + '</p>';
      if (s.diplomas.length) h += '<p class="lu-muted">' + esc(LU.t('edu.diplomas')) + ': ' + esc(s.diplomas.map((d) => LU.t('edu.dept.' + d)).join(', ')) + '</p>';
      const certs = s.certs.map((id) => LU.t('edu.course.' + id));
      h += '<p class="lu-muted">' + esc(LU.t('edu.certs')) + ': ' + esc(certs.length ? certs.join(', ') : LU.t('core.none')) + '</p>';
      for (const id of Object.keys(s.courses)) {
        h += '<p class="lu-muted">' + esc(LU.t('edu.progress', { course: LU.t('edu.course.' + id), pct: Math.min(100, s.courses[id].progress) })) + '</p>';
      }
      return h;
    },
  });

  LU.education = { COURSES, DEPTS, PERIOD, TRUANT_AT, isOpen, syncCreds, fill, gradeText, _sys: sys };
})(globalThis.LU);
