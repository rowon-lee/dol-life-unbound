/* 한탕 정의 데이터(저장하지 않는다). 시스템 코드는 heist.js, 동작은 heist/actions.js.
 *   TARGETS  표적. place 사전 조사·실행하는 패시지, need 그 패시지의 평소 갈래 확인 링크(없으면 null),
 *            hours 실행할 수 있는 시각 [시작, 끝)(끝이 작으면 밤을 넘김), take 훔치는 돈 [최소, 최대](펜스, 물가 1),
 *            loot cash(현금, marked면 일련번호가 적힌 지폐) | goods(장물, 되팔아야 돈), sec 경비(0~1), vault 금고를 열어야 함,
 *            crew 데려갈 수 있는 공범 수, crime·pts 원본 범죄 종류·수치(경찰 수배가 이걸로 오른다), guard 경비원과 마주칠 확률
 *   ROLES    공범 역할. driver 도주, muscle 제압, cracker 금고
 *   GEAR     장비. price(펜스, 물가 1), 효과는 heist.js가 읽는다
 *   RULE     수치 */
(function (LU) {
  'use strict';

  const TARGETS = {
    pawn: { place: 'LU Pawnshop', need: null, hours: [1, 4], take: [40000, 120000], loot: 'cash', sec: 0.15, vault: true, crew: 1, crime: 'thievery', pts: 250, guard: 0 },
    pharmacy: { place: 'Pharmacy', need: 'Hospital Foyer', hours: [1, 4], take: [60000, 150000], loot: 'goods', sec: 0.3, vault: false, crew: 2, crime: 'thievery', pts: 350, guard: 0.3 },
    jewelry: { place: 'Shopping Centre', need: null, hours: [9, 11], take: [150000, 400000], loot: 'goods', sec: 0.35, vault: false, crew: 2, crime: 'assault', pts: 500, guard: 0.5 },
    mansion: { place: 'Danube Street', need: 'Forest', hours: [22, 3], take: [200000, 600000], loot: 'goods', sec: 0.4, vault: true, crew: 2, crime: 'thievery', pts: 450, guard: 0.25 },
    armored: { place: 'High Street', need: null, hours: [8, 10], take: [300000, 800000], loot: 'marked', sec: 0.5, vault: false, crew: 3, crime: 'assault', pts: 800, guard: 0.7 },
    bank: { place: 'Office Lobby', need: 'High Street', hours: [2, 4], take: [500000, 1500000], loot: 'marked', sec: 0.6, vault: true, crew: 3, crime: 'thievery', pts: 900, guard: 0.35 },
  };

  const ROLES = ['driver', 'muscle', 'cracker'];

  const GEAR = {
    mask: { price: 2000 }, // 얼굴 가리개: 원본 범죄 수치(목격) 반, 수배 전단 안 바뀜
    gloves: { price: 800 }, // 장갑: 나중에 지문으로 잡힐 확률을 없앰
    drill: { price: 12000 }, // 금고 드릴: 금고 +0.2
    van: { price: 25000 }, // 훔친 승합차: 도주 +0.15
    scanner: { price: 9000 }, // 경찰 무전 스캐너: 매복을 미리 알아챔
  };

  const RULE = {
    planRank: 0.5, // crewMember 심각도(서열 / 4) 이만큼부터 큰 건 의논(행동대원부터)
    planDays: 21, // 계획이 이만큼 지나면 흐지부지(조사가 쓸모없어짐)
    cooldown: 30, // 한 건 끝나고 다음 계획까지
    caseGain: 25, // 사전 조사 한 번에 정보 +
    caseMinutes: 60,
    caseSeen: 0.12, // 조사하다 눈에 띌 확률(표적 경비 × 2를 더함) → 경계 +
    alert: 0.15, // 눈에 띌 때마다 표적 경계가 오르는 몫
    roster: 4, // 사무실에 있는 공범 후보 수, 7일마다 바뀜
    rosterDays: 7,
    cut: [0.12, 0.3], // 공범 몫
    skill: [0.3, 0.9],
    entry: { base: 0.55, intel: 0.4, muscle: 0.1 },
    vault: { base: 0.4, drill: 0.2, cracker: 0.4, sec: 0.5, partial: 0.3 },
    escape: { base: 0.55, driver: 0.3, van: 0.15, heat: 0.3, wanted: 0.3, ambush: 0.4, scanner: 0.5 },
    blood: 0.35, // 경비원과 마주치고 들어가기에 실패하면 다칠 확률(제압 공범이 있으면 더)
    flake: 0.3, // 믿음이 낮은 공범이 안 나올 확률
    rat: 0.15, // 믿음이 이 밑이면 경찰에 미리 흘림(매복)
    talk: { left: 0.6, days: [3, 20] }, // 잡힌 공범·버리고 온 공범이 불 확률(믿음 낮을수록), 부는 데 걸리는 날
    blackmail: { odds: 0.35, share: [0.3, 0.6], due: 7 }, // 믿음 낮은 공범이 입막음 돈을 요구
    plate: 0.5, // 내 이름으로 된 차로 도망치면 번호판으로 잡힐 확률
    prints: 0.35, // 장갑 없이 하면 나중에 지문으로 잡힐 확률(날이 지나며)
    printDays: [5, 40],
    marked: { days: 60, trace: 0.004, spend: 0.02 }, // 일련번호 지폐: 하루 확률 + 쓴 £100당
    launder: 0.3, // 조직에 세탁을 맡기면 떼어 가는 몫
    fence: { den: 0.35, pawn: 0.45, pawnRisk: 0.15 }, // 장물 되팔기: 받는 몫, 전당포 뒷문이 걸릴 확률
    stress: 800,
    guiltDays: 365,
    hurtKinds: { bruise: 2, cut: 2, fracture: 0.6, concussion: 0.4 },
  };

  LU.heistData = { TARGETS, ROLES, GEAR, RULE };
})(globalThis.LU);
