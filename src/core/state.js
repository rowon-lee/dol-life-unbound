/* 저장 데이터. 모드의 모든 상태는 State.variables.lu 하나에만 둔다.
 *   lu.schema   스키마 버전 (마이그레이션 기준)
 *   lu.core     시계, 난수, 언어, 요약, 기록
 *   lu.sys.<id> 시스템별 상태
 *   lu.conds    활성 상태(Condition) 목록
 * 정의 데이터(LU.data)는 코드에 있으므로 저장하지 않는다. */
(function (LU) {
  'use strict';
  const SCHEMA = 80;

  // 스키마가 바뀔 때마다 여기에 { to, up(lu) } 를 추가한다. 오래된 세이브도 살아남아야 한다.
  const migrations = [
    // 2: survival.rest 제거 (원본 피로로 대체). 실제 삭제는 survival.migrate 가 한다.
    { to: 2, up() {} },
    // 3: survival.satiety 제거 (원본 $hunger로 대체). 값 옮기기는 survival.migrate 가 한다.
    { to: 3, up() {} },
    // 4: 기본 언어를 한국어로. 패널에서 직접 고른 적이 없는 세이브는 한국어로 바꾼다.
    {
      to: 4,
      up(lu) {
        if (lu.core && !lu.core.langChosen) lu.core.lang = 'ko';
      },
    },
    // 5: 경제에 계좌·카드·대출·신용점수, 직업·학업 시스템 추가. 경제 칸 채우기는 economy.migrate 가 한다.
    { to: 5, up() {} },
    // 6: 몸(부위 부상·감기)과 마음(기분) 시스템 추가. 빈 칸은 각 시스템 init이 채운다.
    { to: 6, up() {} },
    // 7: 나이(인생 시스템 life)와 고등학교 학적(education.school) 추가. 빈 칸은 life.init·education.fill이 채운다.
    { to: 7, up() {} },
    // 8: 의료(med: 병·청구서·처방약)와 인간관계(social: 사람·관계·외로움) 추가. 빈 칸은 각 init이 채운다.
    { to: 8, up() {} },
    // 9: 법률(law: 전과·벌금·재판·판결 채무)과 도시(city: 구역 범죄율·경기·사건·신문) 추가. 빈 칸은 각 init이 채운다.
    { to: 9, up() {} },
    // 10: 주거(housing: 집·월세·전세·집주인) 추가. 빈 칸은 housing.init이 채운다.
    { to: 10, up() {} },
    // 11: 가면(mask: 버틸 힘·평판·가리개·약 의존·초대) 추가. 빈 칸은 mask.init이 채운다.
    { to: 11, up() {} },
    // 12: 죽지 않는 몸(undying: 변이·부위 손상·깨어난 횟수) 추가. 빈 칸은 undying.init이 채운다.
    { to: 12, up() {} },
    // 13: 죽지 않는 몸에 타락천사 끝 단계 날수(undying.fallenDays). 채우기는 undying.migrate가 한다.
    { to: 13, up() {} },
    // 14: 죽지 않는 몸에 이식 장기·기계 부품·이식 대기·면역억제제. 채우기는 undying.migrate가 한다.
    { to: 14, up() {} },
    // 15: 몸값 시장(market: 추적·검체 기록·시세·선금 계약·끌려간 횟수·표적) 추가. 빈 칸은 market.init이 채운다.
    { to: 15, up() {} },
    // 16: 신분(identity: 이름·위조 서류·미제 파일·형사·소문) 추가, 은행·의료·법·학업에 옛 이름 보관함(past). 빈 칸은 각 init·migrate가 채운다.
    { to: 16, up() {} },
    // 17: 아이템·제작(items: 소지품·식단·술밑·전당) 추가. 빈 칸은 items.init이 채운다(낡은 휴대폰 하나를 쥐여 준다).
    { to: 17, up() {} },
    // 18: 관계에 옛사람(left: 이름을 바꿀 때 버린 사람들의 그 뒤 삶)·남으로 가는 장례식·이름마다 남긴 얼굴, 아이(rel child). 채우기는 social.migrate가 한다.
    { to: 18, up() {} },
    // 19: 도시 권력(power: 자리·파벌·후보·줄·역대 자리) 추가. 빈 칸은 power.init이 채우고, 처음 도시는 다음 정산에 세운다.
    { to: 19, up() {} },
    // 20: 나이 들기(life: 속 나이 시작점·알림·멈춘 나이·의심 횟수·먼저 간 동년배). 채우기는 life.migrate가 한다.
    { to: 20, up() {} },
    // 21: 신분에 사건 기록(identity.case: 사진판·전담 형사·앞선 담당·퇴직 형사·체포). 처음 읽을 때 detective.js가 채운다.
    { to: 21, up() {} },
    // 22: 연금·상속(estate: 이름마다 연금 기록·수급·유언·상속 사건·브로커 계좌 넘기기) 추가, 주거에 옛 이름 보증금(past). 빈 칸은 estate.init이 채운다.
    { to: 22, up() {} },
    // 23: 지하 연구소(lab: 수용·실험·동선·경비·직원·기회·탈출 뒤 추적·칩) 추가. 빈 칸은 lab.init이 채운다.
    { to: 23, up() {} },
    // 24: 같은 고아원 사람이 17살로 생기던 것을 바로잡는다(모든 등장인물은 18살 이상). 고치기는 social.migrate가 한다.
    { to: 24, up() {} },
    // 25: 뒷골목(crew: 서열·신뢰·빚·일거리 판·명의·총대·밀고) 추가, 은행 계좌에 지급 정지(frozen). 빈 칸은 crew.init이 채운다.
    { to: 25, up() {} },
    // 26: 경찰 수배 단계(police: 주목·전단·잠복·현상금) 추가. 빈 칸은 police.init이 채운다.
    { to: 26, up() {} },
    // 27: 한탕(heist: 계획·공범·장비·일련번호 지폐·장물·입막음 돈·지문) 추가. 빈 칸은 heist.init이 채운다.
    { to: 27, up() {} },
    // 28: 탈것(vehicle: 차 한 대·면허·벌점·보험·할부·매매상·뺑소니·보험 사기) 추가. 빈 칸은 vehicle.init이 채운다.
    { to: 28, up() {} },
    // 29: 사업체(business: 가게 하나·직원·장부·자릿세·점검) 추가. 빈 칸은 business.init이 채운다.
    { to: 29, up() {} },
    // 30: 부업·거리 사건(hustle: 앱 평점·거리 사건·기소 위협·떼인 일당) 추가. 빈 칸은 hustle.init이 채운다.
    { to: 30, up() {} },
    // 31: 거리 사건 굴림 시각(hustle.lastRoll)·조용한 시간(hustle.quiet), 굶주림·탈수가 이어진 분(survival.starveMin·thirstMin). 없으면 처음 굴림·0으로 친다.
    { to: 31, up() {} },
    // 32: 특수부대 시스템(sys.specops). 없으면 init()이 채운다.
    { to: 32, up() {} },
    // 33: 직업 정규 근무(career.job.full)·병가(job.sickUsed·sickYear, career.note 진단서 기한), 몸 단련 그날 횟수(body.train.dayOf·today),
    //     병원 청구서 처음 청구액·연체료 합계(bill.base·fees, 없으면 다음 연체 때 지금 금액으로). 없으면 다음 정산에서
    //     학교를 떠난 사람은 정규 근무로 바뀐다는 알림을 한 번 받고, 병가는 0일부터 센다.
    { to: 33, up() {} },
    // 34: 술 시스템(sys.drink). 없으면 init()이 채우고, 첫 틱에 지금 원본 취기를 기준으로 잡는다.
    { to: 34, up() {} },
    // 35: 빚 시스템(sys.debt: 사채·개인파산). 없으면 init()이 채운다.
    { to: 35, up() {} },
    // 36: 도박 시스템(sys.gamble). 빚 시스템에 도박으로 잃은 돈 기록(sys.debt.lost)이 생긴다.
    { to: 36, up(lu) { if (lu.sys && lu.sys.debt && !lu.sys.debt.lost) lu.sys.debt.lost = []; } },
    // 41: 개조 시스템(sys.cyber: 개조·인간성·구독 계약). 없으면 init()이 채운다. (37~40은 각 시스템 migrate가 맡았다)
    { to: 41, up() {} },
    // 42: 개조 등급(ware.grade, 없던 개조는 보통)·대응반(hunted·squads).
    {
      to: 42,
      up(lu) {
        const c = lu.sys && lu.sys.cyber;
        if (!c) return;
        for (const x of Object.values(c.ware || {})) if (!x.grade) x.grade = 'std';
        if (c.hunted === undefined) c.hunted = null;
        if (c.squads == null) c.squads = 0;
      },
    },
    // 43: 도시 소개를 한 번 보였는지(sys.city.intro). 옛 세이브는 다음 정산에서 한 번 본다.
    { to: 43, up() {} },
    // 44: 응급 구조 시스템(sys.rescue: 구독·치명상·사망). 없으면 init()이 채운다.
    { to: 44, up() {} },
    // 45: 거리 평판·해결사(sys.street). 없으면 init()이 채운다.
    { to: 45, up() {} },
    // 46: 역할과 특기(sys.role). 없으면 init()이 채운다.
    { to: 46, up() {} },
    // 47: 출신 경로(sys.origin). 없으면 init()이 채운다. 첫 npc 정산이 출신을 굴린다.
    { to: 47, up() {} },
    // 48: 넷 침입(sys.net). 없으면 init()이 채운다.
    { to: 48, up() {} },
    // 49: 거리·전투 약물(sys.drugs). 없으면 init()이 채운다.
    { to: 49, up() {} },
    // 50: 야시장·무기(sys.arms). 없으면 init()이 채운다.
    { to: 50, up() {} },
    { to: 51, up() {} },
    { to: 52, up() {} },
    { to: 53, up() {} },
    { to: 54, up() {} },
    // 55: 캡슐 숙소·단백질 블록(sys.items.blocks). 없으면 0으로 본다.
    { to: 55, up() {} },
    // 56: 도시 밖 떠돌이 일가(sys.nomad). 없으면 init()이 채운다.
    { to: 56, up() {} },
    // 57: 얼굴 고치기(sys.sculpt). 없으면 init()이 채운다.
    { to: 57, up() {} },
    // 58: 기술 칩(sys.chip). 없으면 init()이 채운다.
    { to: 58, up() {} },
    // 59: 넷 장비·넷 감시국(sys.net의 deck·progs·watch). 없으면 net이 채운다.
    { to: 59, up() {} },
    // 60: 공기와 물(sys.air 새 시스템). init이 채운다.
    { to: 60, up() {} },
    // 61: 기업 전속 계약(sys.contract 새 시스템). init이 채운다.
    { to: 61, up() {} },
    // 62: 내가 차린 시술소(sys.ripper 새 시스템). init이 채운다.
    { to: 62, up() {} },
    // 63: 공연·클럽(sys.stage 새 시스템). init이 채운다.
    { to: 63, up() {} },
    { to: 64, up() {} },
    { to: 65, up() {} },
    { to: 66, up() {} },
    { to: 67, up() {} },
    { to: 68, up() {} },
    { to: 69, up() {} },
    { to: 70, up() {} }, // 내 정보 팔기(datasale)는 init으로 채움
    { to: 71, up() {} }, // 메가빌딩(mega)은 init으로 채움
    { to: 72, up() {} }, // 개인 경호 드론(drone)은 init으로 채움
    { to: 73, up() {} }, // 의료 보험(insure)은 init으로 채움
    { to: 74, up() {} }, // 기업 주식(stock)은 init으로 채움
    { to: 75, up() {} }, // 빚 노동 계약(bond)은 init으로 채움
    { to: 76, up() {} }, // 시위·폭동·통행금지(unrest)는 init으로 채움
    { to: 77, up() {} }, // 현상금 사냥(bounty)은 init으로 채움
    { to: 78, up() {} }, // 인격 백업(backup)은 init으로 채움
    { to: 79, up() {} }, // 합성 반려동물(pet)은 init으로 채움
    { to: 80, up() {} }, // 개조 거부 공동체(purist)는 init으로 채움
  ];

  function vars() {
    if (typeof State === 'undefined' || !State.variables) {
      throw new Error('[LU] SugarCube State가 아직 없습니다');
    }
    return State.variables;
  }

  function freshCore() {
    return {
      lang: 'ko', // 기본 한국어. 패널에서 바꿀 수 있다
      langChosen: false, // 사용자가 패널에서 직접 골랐는지
      rng: (Date.now() ^ 0x9e3779b9) >>> 0,
      lastStamp: null, // 마지막으로 본 게임 시각(분)
      day: null, // 마지막으로 정산한 날짜 인덱스
      epoch: null, // 마지막으로 본 $startDate
      lastSleepHours: null, // 마지막으로 본 DoL 수면 누계($sleepStat)
      clockSource: null,
      summary: null, // 아직 보여주지 않은 아침 요약
      history: [], // 최근 요약 (최대 HISTORY_MAX)
      perf: { settleMs: 0, bytes: 0 },
    };
  }

  function ensure() {
    const V = vars();
    let lu = V.lu;
    if (!lu || typeof lu !== 'object') {
      lu = V.lu = { schema: SCHEMA, core: freshCore(), sys: {}, conds: [] };
    }
    migrate(lu);
    // 빠진 키만 채운다. 객체를 새로 만들면 다른 곳이 들고 있는 참조가 끊긴다.
    const defaults = freshCore();
    lu.core = lu.core || {};
    for (const k of Object.keys(defaults)) if (lu.core[k] === undefined) lu.core[k] = defaults[k];
    lu.sys = lu.sys || {};
    lu.conds = lu.conds || [];
    for (const id of Object.keys(LU.systems)) {
      const sys = LU.systems[id];
      if (lu.sys[id] == null && sys.init) lu.sys[id] = sys.init();
    }
    return lu;
  }

  function migrate(lu) {
    if (lu.schema > SCHEMA) {
      console.warn('[LU] 세이브가 이 모드보다 새 버전입니다', lu.schema, '>', SCHEMA);
      return;
    }
    const from = lu.schema || 1;
    if (from === SCHEMA) return; // 대부분의 호출은 여기서 끝난다
    for (const m of migrations) {
      if (lu.schema < m.to) {
        m.up(lu);
        lu.schema = m.to;
      }
    }
    // 시스템별 마이그레이션: 스키마가 올라갈 때 한 번만 (from = 이전 스키마)
    for (const id of Object.keys(LU.systems)) {
      const sys = LU.systems[id];
      if (sys.migrate && lu.sys && lu.sys[id]) sys.migrate(lu.sys[id], from);
    }
    lu.schema = SCHEMA;
  }

  LU.state = {
    SCHEMA,
    HISTORY_MAX: 30,
    ensure,
    root() {
      return ensure();
    },
    core() {
      return ensure().core;
    },
    sys(id) {
      return ensure().sys[id];
    },
    /** 저장 크기 추정(바이트). 디버그 패널용 */
    size() {
      try {
        return JSON.stringify(vars().lu || {}).length;
      } catch (e) {
        return -1;
      }
    },
    _migrations: migrations,
  };
})(globalThis.LU);
