/* 탈것 정의 데이터(저장하지 않는다). 시스템 코드는 vehicle.js, 동작은 vehicle/actions.js.
 *   MODELS  탈것. cls bike(서류 없음) | moped(원동기 면허) | car(자동차 면허), price 중고 값 [최소, 최대](펜스, 물가 1, 상태 100 기준),
 *           hop 거리 한 칸에 걸리는 분(걸으면 5분), fuel 한 칸 기름값, insure 28일 보험료 기본, tax 1년 자동차세,
 *           steal 밖에 세워 둔 하루 도난 확률(구역 범죄율 0.35 기준), chase 추격을 따돌리는 힘, crash 사고 배수,
 *           show 사람들이 보는 인상(보정치 social.impression), getaway 한탕 도주에 보탬
 *   MAP     원본 거리와 그 거리에서 걸어서 갈 수 있는 거리(원본 Travel 링크, 0.5.12.13에서 뽑음)
 *   PAID    낮에 주차 단속을 하는 거리
 *   RULE    수치 */
(function (LU) {
  'use strict';

  const MODELS = {
    bike: { cls: 'bike', price: [6000, 18000], hop: 3.5, fuel: 0, insure: 0, tax: 0, steal: 0.05, chase: 0, crash: 1.4, show: 0, getaway: 0 },
    scooter: { cls: 'moped', price: [40000, 120000], hop: 2, fuel: 120, insure: 2500, tax: 1500, steal: 0.012, chase: 0.25, crash: 1.5, show: 0, getaway: 0.05 },
    hatch: { cls: 'car', price: [120000, 300000], hop: 1.5, fuel: 300, insure: 5000, tax: 3000, steal: 0.006, chase: 0.1, crash: 1, show: 0, getaway: 0.1 },
    sedan: { cls: 'car', price: [300000, 700000], hop: 1.4, fuel: 450, insure: 7000, tax: 5000, steal: 0.008, chase: 0.2, crash: 0.9, show: 0.05, getaway: 0.12 },
    van: { cls: 'car', price: [250000, 550000], hop: 1.7, fuel: 550, insure: 6500, tax: 5000, steal: 0.007, chase: 0.05, crash: 1.1, show: 0, getaway: 0.15 },
    sports: { cls: 'car', price: [1500000, 3000000], hop: 1.1, fuel: 900, insure: 20000, tax: 12000, steal: 0.02, chase: 0.4, crash: 1.6, show: 0.15, getaway: 0.2 },
  };

  const MAP = {
    'Barb Street': ['Cliff Street', 'Connudatus Street', 'Domus Street'],
    'Cliff Street': ['Barb Street', 'Connudatus Street', 'High Street', 'Starfish Street'],
    'Connudatus Street': ['Barb Street', 'Cliff Street', 'Danube Street', 'Wolf Street'],
    'Danube Street': ['Connudatus Street', 'Domus Street', 'Wolf Street'],
    'Domus Street': ['Barb Street', 'Danube Street'],
    'Elk Street': ['Harvest Street', 'Nightingale Street', 'Oxford Street'],
    'Harvest Street': ['Elk Street', 'Mer Street'],
    'High Street': ['Cliff Street', 'Nightingale Street', 'Starfish Street', 'Wolf Street'],
    'Mer Street': ['Harvest Street', 'Oxford Street', 'Starfish Street'],
    'Nightingale Street': ['Elk Street', 'High Street', 'Oxford Street', 'Wolf Street'],
    'Oxford Street': ['Elk Street', 'Mer Street', 'Nightingale Street', 'Starfish Street'],
    'Starfish Street': ['Cliff Street', 'High Street', 'Mer Street', 'Oxford Street'],
    'Wolf Street': ['Connudatus Street', 'Danube Street', 'High Street', 'Nightingale Street'],
  };

  const PAID = ['High Street', 'Cliff Street', 'Connudatus Street', 'Oxford Street', 'Nightingale Street'];

  const RULE = {
    lot: 4, // 매매상에 세워 둔 차 수, 7일마다 바뀜
    lotDays: 7,
    lotModels: ['bike', 'bike', 'scooter', 'scooter', 'hatch', 'hatch', 'hatch', 'sedan', 'sedan', 'van', 'van', 'sports'],
    cond: [30, 90], // 매매상 차 상태
    lemon: 0.25, // 속인 차(숨은 결함): 빨리 닳고 검사에 떨어짐
    sell: 0.55, // 매매상이 되사는 값
    finance: { deposit: 0.3, n: 12, every: 28, interest: 0.25, miss: 2 }, // 할부: 계약금, 횟수, 28일마다, 총이자, 두 번 거르면 회수
    hours: [9, 19], // 매매상(일요일 휴무)
    hall: [9, 17], // 시청 면허 시험·세금(평일)
    test: { theory: 2500, moped: 4000, car: 6000, theoryPass: 0.6, mopedPass: [0.4, 0.5], carPass: [0.15, 0.7], minutes: 60 },
    lesson: { price: 3500, gain: 0.12, minutes: 60 },
    skillPerDrive: 0.01,
    points: { ban: 12, banDays: 180, duiDays: 365, keep: 1095 },
    insure: { young: 25, youngMul: 1.8, claimMul: 0.25, recordMul: 0.6, every: 28, payout: 0.7, excess: 10000 },
    inspect: { price: 4500, pass: 45, every: 365 },
    repair: 0.5, // 고치는 값 = 값 × 망가진 몫 × 이만큼
    taxClamp: 60, // 세금을 이만큼 밀리면 바퀴에 족쇄
    clampFee: 10000,
    wear: { drive: [1, 3], day: 0.03, lemon: 2, gig: 0.6, gigCrash: 15 }, // gig: 부업(배달) 한 시간마다, gigCrash: 배달 중 사고
    breakAt: 30, // 상태가 이 밑이면 고장(밑으로 갈수록 자주)
    tow: { fee: 15000, paid: 2, any: 10 }, // 견인비, 단속 거리에서 2일·그 밖은 10일 넘게 세워 두면 견인
    impound: { fee: 15000, perDay: 2000, days: 28 }, // 보관소: 찾는 값, 하루, 28일 지나면 경매
    ticket: { perDay: 0.6, amount: 3500 },
    breakIn: 0.02,
    stop: { base: 0.035, wanted: 2, reported: 8, drunk: 1.5, minutes: 20 },
    crash: { base: 0.012, drunk: 3, night: 1.3, rain: 1.6, snow: 2.2, storm: 2, worn: 1.5, dent: 0.6, hurt: 0.88 },
    drunk: 60, // 원본 $drunk 이만큼이면 음주운전
    chase: { base: 0.3, skill: 0.2, cond: 0.2, wanted: 0.3, drunk: 0.15 },
    fines: { unlicensed: 10000, uninsured: 30000, tax: 8000, inspect: 6000, papers: 15000 },
    victim: [300000, 1500000], // 보험 없이 사람을 치면 물어 줄 돈
    other: [30000, 120000], // 보험 없이 남의 차를 받으면 물어 줄 돈
    hitrun: { daily: 0.03, evidence: 2, cold: 60, garage: 0.35 },
    hot: { days: 30, daily: 0.08 }, // 따돌린 차: 번호판이 찍혀 30일 동안 찾아다님
    steal: { base: 0.25, pts: 60, caughtPts: 200, hours: [1, 12], found: 0.15, prints: 0.3, models: ['hatch', 'hatch', 'sedan', 'sedan', 'van', 'sports'] },
    chop: 0.15, // 조직 폐차장이 쳐주는 값
    fraud: { days: 14, caught: 0.3 }, // 내 차를 넘기고 도난 신고: 14일 뒤 보험금, 들킬 확률
    quietFix: 0.8, // 조직 정비소는 정식보다 비싸다
    guilt: { stay: 120, flee: 365 },
    hurtKinds: { bruise: 2, cut: 1.5, fracture: 0.6, concussion: 0.5 },
  };

  LU.vehicleData = { MODELS, MAP, PAID, RULE };
})(globalThis.LU);
