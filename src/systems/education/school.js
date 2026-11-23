/* 학업: 고등학교(원본 학교) 졸업·유급·자퇴.
 *
 * 원본 DoL의 학교는 끝나지 않는다(학기와 방학만 돈다). 모드가 학적만 매긴다:
 *   학년 말   여름 학기 마지막 날(7월 첫 월요일 앞 금요일, 원본 학기 계산과 같다)이 지나면 심사한다.
 *            처음 본 세이브는 다가오는 학년 말에 심사한다.
 *   졸업      이번 학년 결석이 MISS_LIMIT 이하이고, F 과목이 FAIL_F개보다 적으면 졸업.
 *   유급      아니면 한 해 더 다닌다(졸업 예정이 한 해 밀림).
 *   자퇴      학기 중 평일 낮에 복도에서 교무실(모드 패시지 "LU School Office")로 가서 자퇴서를 낸다. 되돌릴 수 없다.
 * 졸업·자퇴 뒤:
 *   상태 graduate / dropout(숨김)을 건다. 인생 시스템이 이 상태를 보고 나이를 흘리기 시작한다.
 *   dropout은 career.hire −10% (고등학교 졸업장이 없다).
 *   원본은 여전히 결석을 세지만 모드 학적부는 세지 않고, 원본 결석 벌점($lessonmissed)과
 *   "어제 수업을 빠졌다" 줄($lessonmissedtext)은 패시지마다 비운다(LU.game 어댑터).
 *   원본 학교 이야기(수업·인물·사건)는 그대로 남아서 원하면 계속 찾아갈 수 있다. */
(function (LU) {
  'use strict';

  const PLACE = { name: 'LU School Office', hall: 'Hallways', hallExit: 'School Front Courtyard' };
  const MISS_LIMIT = 300; // 한 학년 수업 약 950번 중 3분의 1 (수업일수 3분의 2 출석)
  const FAIL_F = 3; // F가 이만큼이면 유급
  const NO_SCHOOL = ['early', 'late', 'earlynoschool', 'latenoschool', 'daynoschool'];

  LU.conditions.define({ id: 'graduate', hidden: true, effects: [] });
  LU.conditions.define({ id: 'dropout', hidden: true, effects: [{ stat: 'career.hire', add: -0.1 }] });

  const school = () => LU.education.fill(LU.state.sys('education')).school;
  const today = () => LU.state.core().day;

  /** y년 여름 학기 마지막 날(금요일)의 날짜 인덱스 */
  function lastSchoolDay(y) {
    return LU.clock.firstWeekday(y, 7, 2) - 3;
  }

  /** 날짜 d에 다니고 있으면 언제 졸업 심사를 받는지 */
  function gradYearFor(d) {
    const y = LU.clock.date(d).year;
    return d <= lastSchoolDay(y) ? y : y + 1;
  }

  function vars() {
    return typeof State !== 'undefined' && State.variables ? State.variables : null;
  }

  /** 졸업·자퇴 뒤 원본 결석 벌점을 비운다 */
  function clearAbsence(V) {
    const S = school();
    if (S.status === 'enrolled' || !V) return;
    if (LU.game.get('lessonmissed', V) > 0) LU.game.add('lessonmissed', -LU.game.get('lessonmissed', V), V);
    if (LU.game.get('lessonmissedtext', V) > 0) LU.game.add('lessonmissedtext', -LU.game.get('lessonmissedtext', V), V);
  }

  /** 상태를 학적에 맞춘다 */
  function syncConds() {
    const S = school();
    const want = S.status === 'graduated' ? 'graduate' : S.status === 'dropout' ? 'dropout' : null;
    for (const id of ['graduate', 'dropout']) {
      if (id === want && !LU.conditions.has(id)) LU.conditions.apply(id, { severity: 1, src: 'education' });
      else if (id !== want && LU.conditions.has(id)) LU.conditions.remove(id);
    }
  }

  function finish(status, day, V) {
    const S = school();
    S.status = status;
    S.doneDay = day;
    syncConds();
    if (LU.conditions.has('truant')) LU.conditions.remove('truant');
    clearAbsence(V);
  }

  LU.events.on('passage:end', (V) => {
    try {
      const S = school();
      if (S.status === 'enrolled' && S.gradYear == null && LU.state.core().day != null) S.gradYear = gradYearFor(today());
      syncConds();
      clearAbsence(V);
    } catch (e) {
      /* 세이브가 아직 없음 */
    }
  });

  // 원본 사이드바(StoryCaption)가 "어제 수업을 빠졌다"를 그리기 전에 비운다.
  // SugarCube 순서: :passagestart → 패시지 본문(잠자기 등에서 자정이 지남) → :passagerender → :passagedisplay
  // → UIBar.update(StoryCaption) → :passageend. 그래서 본문 뒤, 사이드바 앞인 :passagedisplay에서 한다.
  if (typeof jQuery !== 'undefined' && typeof document !== 'undefined') {
    jQuery(document).on(':passagedisplay', () => {
      try {
        const V = vars();
        if (V && V.lu && V.lu.sys && V.lu.sys.education) clearAbsence(V);
      } catch (e) {
        /* 무시 */
      }
    });
  }

  /* ---------- 정산 (work 단계, 학적부 다음): 학년 말 심사 ---------- */
  LU.settle.on('work', (ctx) => {
    const S = school();
    if (S.status !== 'enrolled') return;
    const d = today();
    if (S.gradYear == null) S.gradYear = gradYearFor(d - ctx.days);
    const V = vars() || {};
    let guard = 0;
    while (S.status === 'enrolled' && d > lastSchoolDay(S.gradYear) && guard++ < 100) {
      const g = LU.game.grades(V);
      const fails = LU.game.SUBJECTS.filter((k) => g[k] < 0).length;
      const why = S.yearMissed > MISS_LIMIT ? 'absent' : fails >= FAIL_F ? 'grades' : null;
      if (why) {
        const missed = S.yearMissed;
        S.retained += 1;
        S.gradYear += 1;
        S.yearMissed = 0;
        ctx.report('school.retained.' + why, { missed, limit: MISS_LIMIT, date: LU.clock.dateText(lastSchoolDay(S.gradYear)) }, 'warn');
        LU.events.emit('edu:retained', { why });
      } else {
        finish('graduated', lastSchoolDay(S.gradYear), V);
        ctx.report('school.graduated', { grades: LU.education.gradeText(g), missed: S.yearMissed });
        LU.events.emit('edu:schoolGraduated', { grades: g });
      }
    }
  });

  /* ---------- 링크: 복도 → 교무실 ---------- */
  let asking = false; // 자퇴 확인 중 (화면 상태, 저장 안 함)

  function officeOpen(V, now) {
    if (typeof V.schoolstate === 'string' && NO_SCHOOL.indexOf(V.schoolstate) >= 0) return false;
    return now.weekDay >= 2 && now.weekDay <= 6 && now.hour >= 8 && now.hour < 17;
  }

  LU.actions.register({
    ids: ['schoolQuitAsk', 'schoolQuit'],
    requires: { [PLACE.hall]: PLACE.hallExit },
    available(passage, V, now) {
      const S = school();
      if (passage === PLACE.hall) {
        if (S.status !== 'enrolled' || !LU.actions.decent(V)) return [];
        if (!officeOpen(V, now)) return [{ label: 'school.office', disabled: 'school.officeClosed', minutes: 0 }];
        return [{ label: 'school.office', to: PLACE.name, minutes: 2 }];
      }
      if (passage !== PLACE.name) return [];
      const leave = { label: 'school.leaveOffice', to: PLACE.hall, minutes: 2, last: true };
      if (S.status !== 'enrolled') return [{ label: 'school.notStudent', note: true }, leave];
      const gy = S.gradYear != null ? S.gradYear : gradYearFor(now.dayIndex);
      const out = [
        { label: 'school.officeStatus', note: true, vars: { date: LU.clock.dateText(lastSchoolDay(gy)) } },
        { label: 'school.officeMissed', note: true, vars: { missed: S.yearMissed, limit: MISS_LIMIT } },
      ];
      if (!asking) out.push({ id: 'schoolQuitAsk', minutes: 0, label: 'school.quitAsk' });
      else {
        out.push({ label: 'school.quitWarn', note: true });
        out.push({ id: 'schoolQuit', minutes: 30, label: 'school.quit' });
        out.push({ id: 'schoolQuitAsk', minutes: 0, label: 'school.quitCancel' });
      }
      return out.concat(leave);
    },
    run(id, arg, V, now) {
      const S = school();
      if (id === 'schoolQuitAsk') {
        asking = !asking && S.status === 'enrolled';
        return null;
      }
      if (id === 'schoolQuit') {
        if (!asking || S.status !== 'enrolled') return null;
        asking = false;
        finish('dropout', now.dayIndex, V);
        LU.events.emit('edu:dropout', {});
        return { key: 'school.done.quit' };
      }
      return null;
    },
  });

  // 생활 창: 고등학교 칸 (학업 칸 바로 위)
  LU.panel.add({
    id: 'school',
    icon: 'book',
    order: 39,
    html(V, esc) {
      const S = school();
      let h = '<h4>' + esc(LU.t('school.title')) + '</h4>';
      if (S.status === 'enrolled') {
        const gy = S.gradYear != null ? S.gradYear : gradYearFor(today() || 0);
        h += '<p>' + esc(LU.t('school.enrolled', { date: LU.clock.dateText(lastSchoolDay(gy)) })) + '</p>';
        h += '<p class="lu-muted' + (S.yearMissed > MISS_LIMIT * 0.8 ? ' lu-warn' : '') + '">' + esc(LU.t('school.yearMissed', { missed: S.yearMissed, limit: MISS_LIMIT })) + '</p>';
        if (S.retained) h += '<p class="lu-warn">' + esc(LU.t('school.retainedCount', { n: S.retained })) + '</p>';
      } else {
        // 날짜가 없는 학적(옛 세이브·다른 길로 졸업 처리된 경우)은 "1년 1월 1일"을 찍지 않고 상태만 쓴다
        const grad = S.status === 'graduated';
        h += '<p>' + esc(S.doneDay == null ? LU.t(grad ? 'school.graduatedPlain' : 'school.droppedPlain') : LU.t(grad ? 'school.graduatedOn' : 'school.droppedOn', { date: LU.clock.dateText(S.doneDay) })) + '</p>';
      }
      return h;
    },
  });

  LU.school = { PLACE, MISS_LIMIT, FAIL_F, lastSchoolDay, gradYearFor, officeOpen };
})(globalThis.LU);
