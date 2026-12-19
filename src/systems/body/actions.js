/* 몸 동작: 다친 곳 돌보기.
 *   고아원 화장실(Bathroom)  응급처치 (구급상자. 응급처치 자격증이 있으면 더 잘 낫는다)
 * 병원 진료·약국은 의료 시스템(systems/med)이 맡는다(이벤트 med:treat로 치료 상태가 바뀐다).
 * 막 다친 직후에는 지금 화면 아래에 한 줄로 알린다(전투 중에는 미룬다). */
(function (LU) {
  'use strict';
  const B = LU.body;

  const st = () => LU.state.sys('body');
  const aidable = (inj) => inj.t !== 'fracture' && inj.care === 'none';

  /** 막 다친 것 알림 문장 키 목록을 꺼낸다(한 번만). 전투 중에는 미룬다 */
  function takeNotes(V) {
    const s = st();
    if (!s || !s.fresh.length || (V && V.combat === 1)) return [];
    const out = s.fresh.map((x) => ({ key: 'body.note.' + (x.src === 'work' ? 'work' : 'hurt'), vars: { what: B.injuryName(x) } }));
    s.fresh = [];
    return out;
  }

  // 부상 판정은 패시지가 다 그려진 뒤(:passageend)라서, 지금 화면 아래에 바로 한 줄 붙인다
  if (typeof document !== 'undefined') {
    LU.events.on('passage:end', (V) => {
      try {
        const notes = takeNotes(V);
        if (notes.length) LU.actions.noteNow(notes.map((n) => LU.t(n.key, n.vars)), 'red');
      } catch (e) {
        console.error('[LU] 부상 알림 실패', e);
      }
    });
  }

  /** 응급처치: kit 구급상자(상처 돌보기 + 지혈) · gauze 거즈(지혈만) · splint 부목(깁스 안 한 골절). 바뀐 게 있으면 true */
  function aid(kind) {
    const s = st();
    let n = 0;
    const pro = LU.conditions.has('cert', 'firstAid') || LU.conditions.has('chipCert', 'firstAid');
    for (const inj of s.injuries) {
      if (kind === 'splint') {
        if (inj.t === 'fracture' && inj.care !== 'cast' && inj.care !== 'splint') {
          inj.care = 'splint';
          n++;
        }
        continue;
      }
      if (inj.bleed) {
        delete inj.bleed;
        n++;
      }
      if (kind === 'kit' && aidable(inj)) {
        inj.care = pro ? 'aidPro' : 'aid';
        n++;
      }
    }
    if (n) B.syncConditions();
    return n > 0;
  }
  // 아이템 시스템이 보낸 응급처치. 결과는 e.done에 적는다
  LU.events.on('body:aid', (e) => {
    try {
      if (e && st()) e.done = aid(e.kind);
    } catch (err) {
      console.error('[LU] 응급처치 실패', err);
    }
  });

  LU.actions.register({
    ids: ['firstAid'],
    available(passage) {
      const s = st();
      if (passage !== 'Bathroom') return [];
      if (s.injuries.some(aidable) || s.injuries.some((i) => i.bleed)) return [{ id: 'firstAid', minutes: 15, label: 'act.firstAid' }];
      return [];
    },
    run(id) {
      const s = st();
      if (id !== 'firstAid') return null;
      const list = s.injuries.filter((i) => aidable(i) || i.bleed);
      if (!list.length) return null;
      const pro = LU.conditions.has('cert', 'firstAid') || LU.conditions.has('chipCert', 'firstAid');
      for (const inj of list) {
        if (aidable(inj)) inj.care = pro ? 'aidPro' : 'aid';
        delete inj.bleed;
      }
      B.syncConditions();
      return { key: pro ? 'act.done.firstAidPro' : 'act.done.firstAid' };
    },
  });

  B.takeNotes = takeNotes;
  B.aid = aid;
})(globalThis.LU);
