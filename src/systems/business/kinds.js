/* 사업체 정의 데이터(GTA급 묶음 5). 저장하지 않는다.
 *   KINDS  가게 종류. 돈은 펜스(물가 1 기준, LU.pay.price로 곱함)
 *     street·check  가게가 있는 원본 거리와 평소 갈래 확인 링크
 *     key           권리금(넘겨받는 값) 범위, deposit 보증금, rent 28일 월세, util 하루 공과금
 *     need          가게를 돌리는 데 드는 사람 수(0이면 무인), base 하루 매출(사람이 다 찼을 때), cost 재료·물건 값 비율
 *     food          위생 점검 대상(영업 신고 필요), licence 따로 필요한 면허(liquor = 주류 면허)
 *     hours         주인이 가게를 보는 시각 [시작, 끝)(끝이 작으면 자정을 넘김)
 *     fire          하루 불날 확률, protect 주마다 뜯기는 자릿세, insure 28일 화재·도난 보험료
 *     mix           더러운 돈을 섞을 수 있는 양(28일 하루 매출 × 28 × mix), show 인상 보정치
 *     thieves       손님 도둑·좀도둑이 매출에서 떼어 가는 비율, fights 하루 싸움 확률(술집)
 *     illegal       불법 영업(하우스): 부동산이 아니라 컨테이너 사무실에서 차림, 단속 raid(하루), 조직 몫 crewCut, 하루 결과 흔들림 swing
 *   RULE   수치 */
(function (LU) {
  'use strict';
  const KINDS = {
    stall: { street: 'Harvest Street', check: 'Farm Road 1', key: [40000, 90000], deposit: 0, rent: 0, util: 300, need: 1, base: 7000, cost: 0.45, food: true, licence: null, hours: [17, 24], fire: 0.0003, protect: 1500, insure: 0, mix: 0, show: 0, thieves: 0.02, decay: 6 },
    shop: { street: 'Domus Street', check: 'Orphanage', key: [150000, 400000], deposit: 300000, rent: 60000, util: 600, need: 1, base: 20000, cost: 0.68, food: false, licence: null, hours: [7, 22], fire: 0.0002, protect: 3000, insure: 3000, mix: 0.5, show: 0.03, thieves: 0.06, decay: 2 },
    diner: { street: 'Nightingale Street', check: 'Hospital front', key: [300000, 700000], deposit: 500000, rent: 90000, util: 1200, need: 2, base: 22000, cost: 0.5, food: true, licence: null, hours: [9, 21], fire: 0.0007, protect: 5000, insure: 5000, mix: 0.6, show: 0.04, thieves: 0.01, decay: 5 },
    laundry: { street: 'Barb Street', check: 'Police Station', key: [250000, 500000], deposit: 400000, rent: 70000, util: 1500, need: 0, base: 11000, cost: 0.2, food: false, licence: null, hours: [0, 24], fire: 0.0004, protect: 2500, insure: 4000, mix: 1.5, show: 0.02, thieves: 0.02, decay: 3 },
    bar: { street: 'Wolf Street', check: 'Temple', key: [500000, 1200000], deposit: 800000, rent: 140000, util: 2000, need: 2, base: 38000, cost: 0.4, food: true, licence: 'liquor', hours: [19, 3], fire: 0.0009, protect: 9000, insure: 8000, mix: 1, show: 0.03, thieves: 0.01, fights: 0.04, decay: 5 },
    den: { street: 'Mer Street', check: 'Docks', key: [600000, 600000], deposit: 0, rent: 30000, util: 800, need: 2, base: 60000, cost: 0.12, food: false, licence: null, hours: [21, 5], fire: 0.0005, protect: 0, insure: 0, mix: 2, show: 0, thieves: 0, decay: 4, illegal: true, raid: 0.012, crewCut: 0.3, swing: 0.9 },
  };

  const RULE = {
    realty: [9, 19], // 부동산 영업(일요일 휴무)
    hall: [9, 17], // 시청(평일)
    listings: 3,
    listDays: 7,
    listKinds: ['stall', 'shop', 'diner', 'laundry', 'bar'],
    // 숨은 하자: 권리금 사기(장부에 적힌 매출이 부풀려짐) · 재개발(계약이 끝나면 못 늘림) · 누수(청결이 두 배로 떨어지고 불이 잘 남)
    flaws: { fakeSales: 0.15, redevelop: 0.12, leak: 0.1 },
    fakeMul: 0.6,
    reveal: 28, // 이만큼 지나면 하자가 드러난다
    landlord: { decent: 0.6, greedy: 0.4 }, // 욕심 많은 건물주는 나갈 때 보증금의 30%를 원상복구비로 더 뗀다
    greedyKeep: 0.3,
    restore: 0.1, // 원상복구비(보증금 비율)
    term: 730,
    renew: [1.05, 1.25], // 재계약 인상(도시 권력 housing.rent 보정치를 곱함)
    every: 28, // 월세·보험
    rentMiss: 2, // 월세를 두 번 못 내면 쫓겨난다
    rep: { start: 35, home: 35, tau: 30, shift: 2, max: 100 },
    demand: { econ_boom: 1.2, econ_slump: 0.8, econ_crisis: 0.6 },
    noise: 0.2,
    shiftShare: 0.4, // 주인이 4시간 가게를 보면 하루 매출의 이만큼
    shiftMinutes: 240,
    shiftTired: 250,
    clean: { start: 70, gain: 45, minutes: 120, supplies: 1000, dirty: 40 },
    staff: { wage: [10000, 16000], skill: [0.6, 1.2], roll: 3, rollDays: 7, every: 7, quit: 0.006, skim: 0.35, skimRate: 0.5, unpaid: 2, nicks: 12, spare: 1 },
    tax: { every: 91, rate: 0.2, audit: 0.05, cook: 0.6, mixed: 0.8, back: 1.4, charge: 0.45 },
    cook: [0, 0.3, 0.6], // 장부에서 매출을 줄여 적는 비율
    register: 5000, // 사업자 등록
    foodPermit: 8000, // 영업 신고·위생 교육(노점은 노점 허가)
    liquor: { fee: 30000, days: 7, record: 0.4 },
    inspect: { rate: 1 / 40, pass: [0.2, 0.01], fine: 20000, shut: 7, rep: 15, envelope: 5000, help: 0.35, caught: 0.15 },
    unregistered: { fine: 30000, shut: 14 },
    vend: { rate: 0.03, seize: 0.4, fine: 10000 }, // 허가 없는 노점 단속
    fight: { rep: 4, police: 0.25, fine: 25000, shut: 14 },
    protect: { after: [7, 20], every: 7, window: 15000, windowRep: 8, police: 0.35, quiet: 120, raise: 1.5, boss: 1.3 },
    burglary: 0.005, // 밤사이 금고 털이(하루), 금고의 반
    fire: { dirty: 2, leak: 2, payout: 0.7, minIns: 28 },
    arson: { fee: 20000, days: 14, caught: 0.3, fresh: 0.25, freshDays: 60, pts: 300 },
    worth: [0.3, 0.9], // 권리금 = 넘겨받은 값 × (0.3 + 평판 비율 × 0.9)
    den: { rank: 0.5, pts: 150 },
    failDays: 120,
  };

  LU.bizData = { KINDS, RULE };
})(globalThis.LU);
