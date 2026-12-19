/* 아이템·제작 정의 데이터 (LU.itemData). 저장하지 않는다(규칙 6). 저장에는 id·품질·내구도·개수만 둔다.
 *
 * 값은 펜스(£1 = 100), 물가 1 기준. 가게는 LU.pay.price로 물가와 직원 할인을 곱한다.
 * 음식은 썩지 않는다(사용자 결정: 아이템 부패 없음). 닳는 건 쓰는 물건뿐이고, 닳는 속도는 쓴 만큼이다.
 *
 *   cat     food 먹을 것 · med 의약품 · mat 재료 · tool 공구 · elec 전자제품 · bag 가방 · home 가구·가전(집에만) · made 만든 것
 *   w       무게(kg, 한 개)
 *   stack   개수로 세는 것(내구도 없음). pack = 한 번 살 때 개수
 *   q       살 수 있는 품질과 값 배수·내구도 배수. cheap 싸구려 · std 보통 · brand 브랜드 · fake 짝퉁(겉은 브랜드, 속은 싸구려)
 *   food    먹으면 생존이 받는 효과(food:consumed). diet = 식단 질(0~1, 싸구려 탄수화물일수록 낮다)
 *   wear    닳는 양: day(가지고 있는 날마다) · use(한 번 쓸 때마다) · night(집에서 켜고 자는 밤마다)
 *   home    집에만 둔다(가구·가전). 가게에서 사면 집으로 배달된다
 *   carry   가방이 더해 주는 들 수 있는 무게, store 수납함이 더해 주는 집 보관 무게 */
(function (LU) {
  'use strict';

  const Q = {
    cheap: { price: 1, wear: 1.8, drop: 1.25, sell: 0.1 },
    std: { price: 1, wear: 1, drop: 1, sell: 0.2 },
    brand: { price: 1, wear: 0.55, drop: 0.7, sell: 0.32 },
    fake: { price: 1, wear: 1.8, drop: 1.25, sell: 0 }, // 전당포는 짝퉁을 받지 않는다
  };

  const GOODS = {
    /* ---------- 먹을 것: 썩지 않는다 ---------- */
    // 노바 식품 단백질 블록: 콩·곤충 가루를 눌러 굳힌 회색 덩어리. 싸고 배는 차지만 식단 질은 바닥이다. 값은 보정치 food.block을 곱한다
    protein: { cat: 'food', w: 0.08, stack: true, pack: 6, price: 120, food: { hunger: 650, block: true }, diet: 0.08 },
    ramen: { cat: 'food', w: 0.12, stack: true, pack: 5, price: 300, food: { hunger: 700, thirst: -50 }, diet: 0.12, hot: true },
    canned: { cat: 'food', w: 0.4, stack: true, pack: 1, price: 180, food: { hunger: 550 }, diet: 0.35 },
    bread: { cat: 'food', w: 0.1, stack: true, pack: 4, price: 220, food: { hunger: 400 }, diet: 0.28 },
    rice: { cat: 'food', w: 0.2, stack: true, pack: 10, price: 900, food: { hunger: 900, thirst: 50 }, diet: 0.42, hot: true },
    eggs: { cat: 'food', w: 0.06, stack: true, pack: 10, price: 320, food: { hunger: 280 }, diet: 0.7, hot: true },
    veg: { cat: 'food', w: 0.3, stack: true, pack: 3, price: 540, food: { hunger: 380, thirst: 80 }, diet: 0.92 },
    water: { cat: 'food', w: 1, stack: true, pack: 6, price: 300, food: { thirst: 700 } },
    coffee: { cat: 'food', w: 0.02, stack: true, pack: 20, price: 420, food: { thirst: 150, tiredness: -60 }, hot: true },
    soju: { cat: 'food', w: 0.4, stack: true, pack: 1, price: 180, food: { thirst: 100 }, drink: 1, bottle: true },
    vitamin: { cat: 'med', w: 0.01, stack: true, pack: 30, price: 1200, vitamin: true },
    /* ---------- 의약품 ---------- */
    gauze: { cat: 'med', w: 0.05, stack: true, pack: 4, price: 320, aid: 'gauze' },
    kit: { cat: 'med', w: 0.5, stack: true, pack: 3, price: 1600, aid: 'kit' },
    /* ---------- 재료 ---------- */
    tape: { cat: 'mat', w: 0.08, stack: true, pack: 6, price: 380 },
    glue: { cat: 'mat', w: 0.02, stack: true, pack: 3, price: 260 },
    plank: { cat: 'mat', w: 1.5, stack: true, pack: 1, price: 220 },
    pipe: { cat: 'mat', w: 1, stack: true, pack: 1, price: 1200 },
    sugar: { cat: 'mat', w: 1, stack: true, pack: 1, price: 260 },
    yeast: { cat: 'mat', w: 0.05, stack: true, pack: 1, price: 160 },
    bottle: { cat: 'mat', w: 0.35, stack: true, pack: 6, price: 150 },
    label: { cat: 'mat', w: 0.01, stack: true, pack: 5, price: 2000 },
    blankBag: { cat: 'mat', w: 0.4, stack: true, pack: 1, price: 1500 },
    scrap: { cat: 'mat', w: 1, stack: true, pack: 1, price: 0 }, // 고물(부서진 물건을 뜯은 것). 고물상에 무게로 판다
    /* ---------- 만든 것 ---------- */
    splint: { cat: 'made', w: 1, stack: true, aid: 'splint' },
    moonshine: { cat: 'made', w: 0.5, stack: true, drink: 3, price: 600 }, // 값은 뒷문에서 받는 값
    /* ---------- 닳는 것 ---------- */
    phone: { cat: 'elec', w: 0.2, price: { cheap: 6000, std: 25000, brand: 70000 }, wear: { day: 0.35 }, drop: 40 },
    backpack: { cat: 'bag', w: 0.8, price: { cheap: 1200, std: 3500 }, carry: { cheap: 7, std: 11 }, wear: { day: 0.5 } },
    handbag: { cat: 'bag', w: 0.9, price: { brand: 60000, fake: 0 }, carry: { brand: 3, fake: 3 }, wear: { day: 0.3 }, looks: true },
    toolbox: { cat: 'tool', w: 3, price: { cheap: 1500, std: 5000 }, wear: { use: 3 } },
    sewing: { cat: 'tool', w: 0.3, price: { std: 600 }, wear: { use: 5 } },
    thermometer: { cat: 'tool', w: 0.1, price: { std: 900 }, wear: { use: 2 } },
    still: { cat: 'tool', w: 5, home: true, wear: { use: 10 }, made: true },
    cooker: { cat: 'home', w: 3, home: true, price: { std: 4000 }, wear: { use: 1 } },
    heater: { cat: 'home', w: 4, home: true, price: { cheap: 2500, std: 9000 }, wear: { night: 0.6 } },
    box: { cat: 'home', w: 3, home: true, price: { cheap: 2000 }, store: 15, wear: {} },
  };

  // 가게: 원본 패시지(평소 갈래에만 있는 나가는 길로 확인) → 파는 것 [아이템, 품질]
  const SHOPS = {
    Supermarket: {
      check: 'Shopping Centre',
      hours: [8, 21],
      sells: [['protein'], ['ramen'], ['canned'], ['bread'], ['rice'], ['eggs'], ['veg'], ['water'], ['coffee'], ['soju'], ['vitamin'], ['tape'], ['glue'], ['sugar'], ['yeast'], ['sewing', 'std'], ['thermometer', 'std'], ['backpack', 'cheap']],
    },
    Pharmacy: { check: 'Hospital Foyer', hours: [8, 20], sells: [['gauze'], ['kit']] },
    'Furniture Shop': {
      check: 'Shopping Centre',
      hours: [9, 19],
      sells: [['plank'], ['toolbox', 'cheap'], ['toolbox', 'std'], ['cooker', 'std'], ['heater', 'cheap'], ['heater', 'std'], ['box', 'cheap']],
    },
    'Shopping Centre': { check: 'High Street', hours: [9, 20], sells: [['phone', 'cheap'], ['phone', 'std'], ['phone', 'brand'], ['backpack', 'std']] },
    'Clothing Shop': { check: 'Shopping Centre Top', hours: [9, 20], sells: [['blankBag'], ['handbag', 'brand']] },
  };

  // 전당포(하베스트 스트리트 → LU Pawnshop): 낮에는 중고·전당·수리, 밤에는 뒷문
  const PAWN = {
    street: 'Harvest Street',
    check: 'Farm Road 1',
    walk: 3,
    day: [9, 19], // 일요일 빼고
    night: [21, 3], // 뒷문
    used: [
      { k: 'phone', q: 'std', d: 45, cap: 60, price: 7000 },
      { k: 'toolbox', q: 'std', d: 50, cap: 70, price: 2000 },
      { k: 'heater', q: 'cheap', d: 60, cap: 70, price: 900 },
      { k: 'pipe', price: 1200 },
      { k: 'bottle', price: 150 },
    ],
    back: [
      { k: 'label', price: 2000 },
      { k: 'phone', q: 'brand', d: 85, cap: 90, price: 16000 },
    ],
    fence: { moonshine: 600, handbag: 2500 }, // 뒷문에서 받는 값(한 병, 짝퉁 가방 하나)
    scrapPerKg: 20,
  };

  // 만들기·고치기(집에서). need = 재료·공구 [아이템, 개수]. tool은 닳기만 하고 없어지지 않는다
  const RECIPES = {
    splint: { minutes: 30, need: [['plank', 1], ['tape', 1]], tool: [], make: ['splint', 1] },
    still: { minutes: 120, need: [['cooker', 1], ['pipe', 1], ['tape', 2]], tool: ['toolbox'], make: ['still', 1] },
    mash: { minutes: 30, need: [['sugar', 2], ['yeast', 1], ['water', 2]], tool: [], brew: true },
    distill: { minutes: 150, need: [['bottle', 4]], tool: ['still'], distill: true },
    fakeBag: { minutes: 90, need: [['blankBag', 1], ['label', 1]], tool: ['sewing'], make: ['handbag', 1, 'fake'] },
  };

  const RULE = {
    pockets: 4, // 가방 없이 들 수 있는 무게(kg)
    homeCap: { orphanage: 15, capsule: 4, jjokbang: 12, gosiwon: 10, mega: 30, banjiha: 50, oneroom: 70, officetel: 90, apartment: 180, penthouse: 400 },
    junkCap: 20, // 최대 내구도가 이 밑이면 더 못 때운다(고물)
    patch: { tape: { add: 40, cap: 15 }, glue: { add: 25, cap: 12 } }, // 테이프·접착제로 때우기: 내구도 +add, 최대 내구도 −cap
    shopRepair: { base: 0.15, per: 0.5, brandCap: 10, refuse: 0.5 }, // 수리비 = 새 값 × (base + per × 닳은 비율)
    cracked: 30, // 휴대폰 내구도가 이 밑이면 액정이 금 가 있다
    dropOn: { injured: 0.3, assaulted: 0.6 }, // 다치거나 맞을 때 휴대폰을 떨어뜨릴 확률
    rainBreak: { cheap: 0.03, std: 0.012, brand: 0 }, // 밖에서 흠뻑 젖은 한 시간에 휴대폰이 물먹을 확률
    rainWet: 0.8,
    muggedTake: { cheap: 0.25, std: 0.55, brand: 0.85, fake: 0.6 }, // 강도가 휴대폰·가방을 가져갈 확률
    robbedTake: 0.6, // 집 도둑이 값나가는 것 하나를 가져갈 확률
    floodRuin: ['phone', 'heater', 'label', 'blankBag', 'sugar', 'yeast', 'bread'], // 반지하 침수 때 집에 있으면 못 쓰게 되는 것
    block: { per: 4000, on: 0.6, off: 0.45 }, // 단백질 블록 끼니 비율: 이만큼 먹은 배고픔으로 움직이고, on 위면 blockDiet, off 밑이면 풀림
    diet: { start: 0.5, per: 8000, poor: 0.32, good: 0.7, vitaminTo: 0.45, vitaminStep: 0.08, unknown: 0.5 },
    brewDays: 7,
    brewMake: 4, // 한 번에 나오는 밀주 병 수
    methanol: { base: 0.25, thermo: 0.04 }, // 배치가 메탄올로 썩을 확률(온도계가 있으면)
    explode: { base: 0.03, worn: 0.12 }, // 증류기가 터질 확률 = base + worn × 닳은 비율. 테이프로 때운 만큼 더
    fireOnExplode: 0.35, // 모드 집에서 터지면 불이 번질 확률
    heaterFire: { cheap: 0.0025, std: 0.0003 }, // 밤마다
    heaterBill: 60, // 난로 켠 밤 전기요금(펜스)
    heaterMonths: [11, 12, 1, 2, 3],
    crooked: 0.5, // 부목으로 붙인 골절이 비뚤게 굳을 확률
    sightPer: 0.25, // 메탄올 한 번에 영구히 깎이는 시력(심각도)
    methanolDays: 10,
    hangover: 3, // 하루에 이만큼 넘게 마시면 다음 날 숙취
    fence: { base: 0.06, perBottle: 0.01, bag: 0.1, traced: 2.5 }, // 뒷문 거래가 걸릴 확률
    tracedDays: 30, // 메탄올 밀주가 팔린 뒤 경찰이 출처를 쫓는 날
    victimNews: 0.45, // 메탄올 든 밀주를 팔면 그걸 마신 사람이 신문에 날 확률
    fakeSpot: 0.03, // 평판이 있을 때 짝퉁 가방이 하루에 들킬 확률
    pawnLoan: 0.8, // 전당: 그 자리에서 파는 값 × 이만큼 빌려 준다
    pawnDays: 28,
    pawnFee: 0.25, // 찾을 때 이만큼 더 낸다
    startPhone: { k: 'phone', q: 'cheap', d: 55, cap: 70 }, // 고아원 아이가 가진 낡은 휴대폰
  };

  LU.itemData = { Q, GOODS, SHOPS, PAWN, RECIPES, RULE };
})(globalThis.LU);
