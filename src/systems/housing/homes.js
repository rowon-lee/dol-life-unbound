/* 주거 정의 데이터 (LU.housingData). 저장하지 않는다(규칙 6).
 *
 * 값은 펜스(£1 = 100). 월세·관리비는 4주(28일)마다 낸다. 계약할 때의 물가(LU.pay.level)를 곱해 계약 기간 동안 고정한다.
 *   tier       사다리 단계(1 쪽방·고시원 → 6 펜트하우스)
 *   street     집이 있는 원본 거리, check는 그 거리가 평소 갈래로 그려졌을 때만 있는 원본 링크 대상(동작 틀 requires)
 *   deposit    월세 보증금, rent 월세, fee 관리비, jeonse 전세 보증금(null이면 전세 없음)
 *   term       계약 기간(일). 0이면 4주씩 이어지는 방(쪽방·고시원: 보증금이 없거나 작고, 밀리면 7일 뒤 쫓겨남)
 *   move       이삿짐 비용
 *   wash       씻는 곳: sink(공용 수돗가) shared(공용 샤워실) shower(샤워) bath(욕조)
 *   cook       먹는 방법: vend(자판기 단백질 블록) cup(컵라면) stove(라면 끓이기) delivery(배달)
 *   sleepTired 그 집에서 한 시간 잘 때 더해지는 피로(원본은 한 시간에 약 250 줄인다. 음수면 더 잘 쉼)
 *   noise      한 번 잘 때 소음에 깰 확률
 *   screen     입주 심사: 최근 28일 급여가 (월세+관리비)의 이 배수 이상이어야 한다(전세는 관리비 기준)
 *   cycle      방값을 내는 주기(일, 없으면 RULE.cycle 28일). grace는 밀린 뒤 쫓겨나기까지 남는 날(없으면 RULE.grace)
 *   hazards    하루 확률: theft(도난) bedbugs(빈대) fire(화재) peep(창밖 시선), flood·draft·mold는 따로 계산 */
(function (LU) {
  'use strict';

  const HOMES = {
    // 캡슐 숙소: 관 크기 칸을 일주일씩 빌린다. 보증금이 없고, 하루만 밀려도 칸 문 비밀번호가 바뀐다. 먹는 것은 복도 자판기 단백질 블록뿐
    capsule: { tier: 1, street: 'Elk Street', check: 'Nightingale Street', walk: 2, deposit: 0, rent: 4200, fee: 0, jeonse: null, term: 0, cycle: 7, grace: 1, move: 300, wash: 'shared', cook: ['vend'], sleepTired: 50, noise: 0.4, screen: 0, hazards: { theft: 0.04, bedbugs: 0.015 } },
    jjokbang: { tier: 1, street: 'Harvest Street', check: 'Farm Road 1', walk: 3, deposit: 0, rent: 16000, fee: 0, jeonse: null, term: 0, move: 1000, wash: 'sink', cook: ['cup'], sleepTired: 40, noise: 0.35, screen: 0, hazards: { theft: 0.03, bedbugs: 0.02, draft: true } },
    gosiwon: { tier: 1, street: 'Mer Street', check: 'Docks', walk: 4, deposit: 10000, rent: 24000, fee: 0, jeonse: null, term: 0, move: 1000, wash: 'shared', cook: ['cup'], sleepTired: 30, noise: 0.3, screen: 0, hazards: { theft: 0.015, bedbugs: 0.01, fire: 0.0006 } },
    // 메가빌딩 공동주택(스타피시 거리 바닷가): 80층에 한 층 수백 가구. 승강기·전기·물이 자주 끊기고 로비 스캐너가 드나드는 사람을 찍는다(메가빌딩 시스템)
    mega: { tier: 2, street: 'Starfish Street', check: 'Beach', walk: 3, deposit: 60000, rent: 26000, fee: 8000, jeonse: null, term: 730, move: 4000, wash: 'shower', cook: ['stove', 'vend'], sleepTired: 20, noise: 0.22, screen: 1, hazards: { theft: 0.006, bedbugs: 0.008, fire: 0.0004 } },
    banjiha: { tier: 2, street: 'Domus Street', check: 'Orphanage', walk: 3, deposit: 100000, rent: 32000, fee: 3000, jeonse: 2000000, term: 730, move: 6000, wash: 'shower', cook: ['stove'], sleepTired: 15, noise: 0.12, screen: 1, hazards: { flood: true, mold: 0.02, peep: 0.012 } },
    oneroom: { tier: 3, street: 'Barb Street', check: 'Police Station', walk: 3, deposit: 200000, rent: 48000, fee: 5000, jeonse: 4000000, term: 730, move: 8000, wash: 'shower', cook: ['stove'], sleepTired: 0, noise: 0.08, screen: 1.5, hazards: { theft: 0.002 } },
    officetel: { tier: 4, street: 'Nightingale Street', check: 'Hospital front', walk: 2, deposit: 500000, rent: 72000, fee: 12000, jeonse: 7000000, term: 730, move: 12000, wash: 'shower', cook: ['stove', 'delivery'], sleepTired: -10, noise: 0.05, screen: 2, hazards: {} },
    apartment: { tier: 5, street: 'Wolf Street', check: 'Temple', walk: 5, deposit: 2000000, rent: 140000, fee: 20000, jeonse: 16000000, term: 730, move: 25000, wash: 'bath', cook: ['stove', 'delivery'], sleepTired: -20, noise: 0.04, screen: 2.5, hazards: {} },
    penthouse: { tier: 6, street: 'Danube Street', check: 'Forest', walk: 5, deposit: 10000000, rent: 600000, fee: 120000, jeonse: null, term: 730, move: 60000, wash: 'bath', cook: ['delivery'], sleepTired: -35, noise: 0, screen: 3, hazards: {} },
  };
  const ORDER = Object.keys(HOMES);

  // 집에서 하는 일. 효과는 생존 시스템이 food:consumed로 받는다
  const WASH = {
    sink: { minutes: 10, hygiene: 400 },
    shared: { minutes: 20, hygiene: 1400, cold: 0.3 }, // 온수가 끊기면 반만 씻긴다
    shower: { minutes: 20, hygiene: 2000 },
    bath: { minutes: 40, hygiene: 3000 },
  };
  const COOK = {
    cup: { minutes: 10, price: 150, food: { hunger: 600, diet: 0.1 } },
    stove: { minutes: 20, price: 250, food: { hunger: 900, thirst: 100, diet: 0.25 } },
    vend: { minutes: 5, price: 150, food: { hunger: 650, diet: 0.08, block: true } }, // 자판기 단백질 블록(값은 보정치 food.block을 곱한다)
    delivery: { minutes: 45, price: 1400, food: { hunger: 1400, thirst: 300, diet: 0.45 } },
  };

  // 집주인 성격. 계약할 때 정해지고 화면에는 보이지 않는다
  const LANDLORDS = {
    decent: { hike: [0.03, 0.05], keep: [0, 0.03], inspect: 0, kickOut: 0.05 },
    greedy: { hike: [0.1, 0.3], keep: [0.1, 0.3], inspect: 0.012, kickOut: 0.3 },
    fraud: { hike: [0.05, 0.1], keep: [0.05, 0.2], inspect: 0.004, kickOut: 0.1, vanish: 0.0012 },
  };
  // 단계별 집주인 뽑기 [decent, greedy, fraud]
  const LANDLORD_ODDS = { 1: [0.35, 0.65, 0], 2: [0.45, 0.4, 0.15], 3: [0.55, 0.33, 0.12], 4: [0.55, 0.35, 0.1], 5: [0.7, 0.27, 0.03], 6: [0.75, 0.25, 0] };

  const RULE = {
    cycle: 28, // 월세를 내는 주기(일)
    grace: 7, // 4주짜리 방: 밀리고 이만큼 지나면 쫓겨난다
    evictRun: 2, // 계약한 집: 이만큼 연속으로 밀리면 계약 해지
    lateFee: 0.05, // 밀린 돈에 붙는 연체료(납부일마다)
    agentRent: 0.5, // 중개수수료: 월세의 절반
    agentJeonse: 0.004, // 중개수수료: 전세 보증금의 0.4%
    earlyRent: 1, // 계약 중간에 나가면 월세 한 달치 위약금
    earlyJeonse: 0.01, // 전세는 보증금의 1%
    notice: 28, // 나가라는 통보 뒤 남은 날
    floodRain: 0.25, // 큰비·폭풍이 오는 날 반지하가 잠길 확률
    floodSummer: 0.03, // 7·8월 장마철
    floodOther: 0.004,
    floodRepair: 4000, // 물난리 뒤 청소·수리비(집주인이 떠넘긴다)
    moldShow: 0.15, // 곰팡이가 이만큼 피면 상태로 보인다
    draftMonths: [11, 12, 1, 2], // 쪽방 외풍
    bedbugDays: 21,
    floodDays: 5,
    stressPeep: 150,
    stressInspect: 120,
    stressNoise: 60,
    noiseTired: 250,
    bedbugTired: 40, // 빈대가 있으면 한 시간 잘 때마다
    floodTired: 30,
    realtyHours: [9, 19], // 일요일 빼고
    location: 'lu_home', // 모드 집에 있을 때의 원본 $location (고아원 "home"과 달라서 고아원 사건이 안 일어난다)
  };

  LU.housingData = { HOMES, ORDER, WASH, COOK, LANDLORDS, LANDLORD_ODDS, RULE };
})(globalThis.LU);
