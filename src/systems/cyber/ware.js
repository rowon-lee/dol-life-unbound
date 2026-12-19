/* 개조와 인간성(사이버펑크 TRPG 묶음 1·2): 정의 데이터. 저장하지 않는다.
 *   WARE  몸에 넣는 개조 열넷. 값(펜스, 물가 1), 인간성 손실 주사위 [개수, 면, 더하기], 자리 slot(arm·legs·eye는 원래 몸을 잘라 내고 넣는다),
 *         병원에서 파는지 legal, 무기로 치는지 weapon(등록 안 하면 불법), 닳는 날수 wear, 잘 돌 때 효과 on, 잠기거나 고장 나면 효과 off,
 *         먼저 있어야 하는 개조 needs(신경 포트·강화 의수).
 *   GRADE 등급: 싸구려(값·효과·닳음·하루씩 멈춤)·보통·고급(값 2.4배, 효과 1.4배, 인간성 손실 −2). 병원은 보통·고급, 시술소는 싸구려·보통.
 *   BASIC 기본 의수·의족·의안: 잘린 자리를 메우기만 한다(효과 없음, 잠기지 않음).
 *   RULE  값·구독·회사 지원·암시장·인간성·발작·몸값 요구·회수 수치. */
(function (LU) {
  'use strict';

  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  const WARE = {
    arm: {
      price: 1400000, hum: [2, 6, 2], slot: 'arm', legal: true, weapon: true, wear: 120,
      on: [A('body.power', 30), M('body.strength', 1.35), M('body.injuryRisk', 0.9)],
      off: [M('body.labour', 0.55), M('body.workPerf', 0.85), A('body.tirednessPerHour', 4)],
    },
    legs: {
      price: 1600000, hum: [2, 6, 2], slot: 'legs', legal: true, weapon: false, wear: 120,
      on: [A('body.power', 15), A('police.flee', 0.15), M('body.strength', 1.1)],
      off: [M('body.labour', 0.45), A('police.flee', -0.25), A('body.tirednessPerHour', 6)],
    },
    eye: {
      price: 900000, hum: [1, 6, 2], slot: 'eye', legal: true, weapon: false, wear: 150,
      on: [M('body.workPerf', 1.06), M('mind.focus', 1.05)],
      off: [M('body.workPerf', 0.85), M('mind.focus', 0.9)],
    },
    reflex: {
      price: 2400000, hum: [3, 6, 4], slot: 'nerve', legal: false, weapon: true, wear: 90,
      on: [A('body.power', 45), A('police.flee', 0.1), A('mind.stressPerHour', 3)],
      off: [M('mind.focus', 0.8), A('mind.stressPerHour', 6), M('body.workPerf', 0.9)],
    },
    cortex: {
      price: 1800000, hum: [2, 6, 4], slot: 'brain', legal: true, weapon: false, wear: 150,
      on: [M('mind.focus', 1.15), M('edu.studyGain', 1.3), A('career.review', 5)],
      off: [M('mind.focus', 0.75), A('mind.mood', -6)],
    },
    mood: {
      price: 1100000, hum: [4, 6, 0], slot: 'gland', legal: true, weapon: false, wear: 120,
      on: [A('mind.mood', 15), M('mind.stressPerHour', 0.85)],
      off: [A('mind.mood', -22), A('mind.stressPerHour', 8)],
    },
    skin: {
      price: 1300000, hum: [2, 6, 3], slot: 'skin', legal: true, weapon: false, wear: 180,
      on: [M('body.injuryRisk', 0.6), M('body.lethal', 0.6), M('social.impression', 0.93)],
      off: [M('body.illness', 1.3), M('social.impression', 0.85)],
    },
    // 묶음 2
    port: {
      price: 350000, hum: [1, 6, 0], slot: 'port', legal: true, weapon: false, wear: 240,
      on: [M('edu.studyGain', 1.1), M('mind.focus', 1.03)],
      off: [M('mind.focus', 0.85), A('mind.stressPerHour', 2)],
    },
    blade: {
      price: 700000, hum: [2, 6, 0], slot: 'wrist', legal: false, weapon: true, wear: 200,
      on: [A('body.power', 20), M('city.mug', 0.7)],
      off: [M('body.workPerf', 0.93), M('body.injuryRisk', 1.15)],
    },
    gun: {
      price: 900000, hum: [2, 6, 0], slot: 'forearm', legal: false, weapon: true, wear: 150, needs: 'arm',
      on: [A('body.power', 25), M('city.mug', 0.5)],
      off: [M('body.workPerf', 0.93), A('mind.stressPerHour', 2)],
    },
    wire: {
      price: 1500000, hum: [3, 6, 0], slot: 'hand', legal: false, weapon: true, wear: 100,
      on: [A('body.power', 40)],
      off: [M('body.workPerf', 0.88), M('body.injuryRisk', 1.25)],
    },
    liver: {
      price: 1000000, hum: [1, 6, 1], slot: 'liver', legal: true, weapon: false, wear: 200,
      on: [M('drink.liver', 0.3), M('body.illness', 0.9)],
      off: [M('body.illness', 1.35), A('body.tirednessPerHour', 4), M('need.hungerRate', 0.85)],
    },
    lung: {
      price: 1200000, hum: [1, 6, 2], slot: 'lung', legal: true, weapon: false, wear: 180,
      on: [A('police.flee', 0.05), M('body.illness', 0.85), M('body.strength', 1.05)],
      off: [A('body.tirednessPerHour', 6), M('body.illness', 1.3), A('police.flee', -0.1)],
    },
    glow: {
      price: 80000, hum: [1, 3, 0], slot: 'look', legal: true, weapon: false, wear: 365,
      on: [M('social.impression', 1.06), A('mind.mood', 3)],
      off: [M('social.impression', 0.95)],
    },
  };
  // 신경 포트가 있어야 뇌 칩·반사 신경 가속기를 꽂는다
  WARE.cortex.needs = 'port';
  WARE.reflex.needs = 'port';

  // 등급: 값 배수, 효과(심각도), 닳는 빠르기, 인간성 손실 더하기, 하루씩 멈출 확률(하루에)
  const GRADE = {
    cheap: { price: 0.45, sev: 0.6, wear: 1.8, hum: 0, glitch: 0.02 },
    std: { price: 1, sev: 1, wear: 1, hum: 0, glitch: 0 },
    top: { price: 2.4, sev: 1, extra: 0.4, wear: 0.6, hum: -2, glitch: 0 },
  };

  // 잘라 낸 자리를 메우는 기본 의수·의족·의안: 값(펜스), 인간성 손실
  const BASIC = { arm: { price: 250000, hum: [1, 6, 0] }, legs: { price: 300000, hum: [1, 6, 0] }, eye: { price: 120000, hum: [1, 6, 0] } };

  const RULE = {
    desk: { hours: [9, 18], minutes: { full: 300, basic: 120, service: 60, talk: 20 } }, // 병원 보철·개조 센터(평일)
    adult: true, // 졸업·자퇴 뒤만
    evalMin: 50, // 병원 심리 평가: 인간성이 이 밑이면 새 개조를 안 넣어 준다
    cap: { full: 3, basic: 1 }, // 넣은 개조마다 인간성 최대치가 이만큼 줄어든다(되돌릴 수 없음)
    sub: { down: 0.1, mul: 1.35, n: 24, every: 28, lockAt: 2, repoDays: 56, raise: { every: 365, odds: 0.4, by: 0.15, max: 3 } },
    corp: { bond: 1095, review: 5 },
    black: { mul: 0.35, extraHum: [1, 6, 0], infect: 0.3, junk: 0.08, junkWear: 0.5, wearMul: 2, serviceMul: 0.06, basicMul: 0.5, hours: [21, 4] },
    hospital: { infect: 0.04, serviceMul: 0.1, reportUnreg: 0.35 },
    undyingWear: 3, // 죽지 않는 몸은 쇠붙이를 밀어낸다: 세 배 빨리 닳는다
    hum: {
      therapy: 0.6, // 상담이 줄여 준 우울증 날수 × 이만큼 인간성이 돌아온다(최대치까지)
      partner: 0.1, // 연인·배우자가 있으면 하루에
      hollow: 70, // 이 밑이면 상태 hollow
      cold: 50, cold7: [2, 6], // 이 밑이면 7일마다 사람들 친밀도가 깎인다(50에서 2, 0에서 6)
      episode: 30, episodeOdds: 0.05, reflexMul: 0.5, // 이 밑이면 날마다 (30 − 인간성) / 30 × 5%로 발작(반사 신경 가속기는 +50%)
      floor: 5, // 0에 닿으면 법원 명령으로 무기 개조를 떼어 내고 여기서 다시 센다
    },
    episode: { kinds: [['street', 0.35], ['blank', 0.35], ['home', 0.3]], assault: 80, charge: 0.5, stress: 600, trauma: 60, blankTake: [0.2, 0.6] },
    ransom: { odds: 0.004, amount: 50000, days: 3, again: 0.4 }, // 암시장(탈옥한) 개조마다 하루에
    rip: { odds: 0.06, slots: ['arm', 'legs', 'eye'] }, // 밤에 강도를 당하면 값나가는 개조를 뜯어 간다
    hurtOnRemove: { cut: 2, bruise: 1 },
  };

  RULE.grades = { hospital: ['std', 'top'], black: ['cheap', 'std'] };
  RULE.dated = { days: 180 }; // 겉치레 개조는 이 날수가 지나면 유행이 지나 오히려 깎인다(정비 = 새 무늬)
  // 인간성이 이 밑에서 거리 발작을 일으키면 개조 이상 대응반이 온다. 힘(body:power)이 power를 넘을수록 따돌린다.
  RULE.squad = { at: 20, power: 150, spread: 20, kinds: { fracture: 1, bruise: 3, cut: 2 }, huntDays: 30, again: 0.08, escapePts: 150, heat: 1.6 };

  LU.cyberData = { WARE, BASIC, GRADE, RULE };
})(globalThis.LU);
