/* 뒷골목 정의 데이터(저장하지 않는다). 시스템 코드는 crew.js, 동작은 crew/actions.js.
 *   RANKS  조직 서열. dues 주마다 내는 상납금(펜스, 물가 1), rep·gigs·days 오를 기준(신뢰·한 일·지낸 날), cut 일당 배수
 *   GIGS   일거리. rank 받을 수 있는 서열, minutes 걸리는 시간, pay 일당(펜스, 물가 1), base 잡힐 확률(법이 단속·손재주를 곱한다),
 *          crime 원본 범죄 종류, pts·caughtPts 안 잡혀도/잡혀서 오르는 원본 범죄 수치, rep 신뢰, heat 조직이 받는 주목,
 *          night 밤에만(22~4시), tool 쓰는 공구(소지품), hurt 다칠 확률, stress 원본 스트레스, short 물건이 모자랄 확률(빚),
 *          seize 잡히면 압수당한 물건값이 빚으로, occupied 빈집이 아닐 확률, death 불 속에 사람이 있었을 확률,
 *          serious 잡히면 훈방·약식 벌금 없이 바로 기소
 *   NAMES  명의 빌려주기. pay 받는 돈, rank, needs(bank 계좌 | phone 휴대폰), fallout 터지기까지 날, claim 피해·체납액(펜스, 물가 1),
 *          monthly 바지사장 달마다 받는 돈(28일마다), charge 기소 확률 */
(function (LU) {
  'use strict';

  const RANKS = [
    { id: 'runner', dues: 0, rep: 0, gigs: 0, days: 0, cut: 1 },
    { id: 'kid', dues: 3000, rep: 20, gigs: 5, days: 0, cut: 1.15 },
    { id: 'soldier', dues: 6000, rep: 45, gigs: 15, days: 28, cut: 1.35 },
    { id: 'manager', dues: 15000, rep: 70, gigs: 35, days: 120, cut: 1.6 },
    { id: 'under', dues: 30000, rep: 90, gigs: 70, days: 365, cut: 2 },
  ];

  const GIGS = {
    lookout: { rank: 0, minutes: 60, pay: [1500, 3000], base: 0.08, crime: 'petty', pts: 20, caughtPts: 80, rep: 3, heat: 1 },
    courier: { rank: 0, serious: true, minutes: 120, pay: [3000, 7000], base: 0.12, crime: 'petty', pts: 30, caughtPts: 120, rep: 4, heat: 2, short: 0.12, debt: [15000, 40000] },
    strip: { rank: 1, minutes: 120, pay: [4000, 10000], base: 0.2, crime: 'thievery', pts: 40, caughtPts: 150, rep: 4, heat: 2, tool: 'toolbox' },
    deal: { rank: 1, serious: true, minutes: 180, pay: [6000, 16000], base: 0.18, crime: 'petty', pts: 40, caughtPts: 200, rep: 5, heat: 4, seize: [20000, 50000] },
    collect: { rank: 1, minutes: 120, pay: [5000, 11000], base: 0.12, crime: 'assault', pts: 40, caughtPts: 160, rep: 6, heat: 3, hurt: 0.35, stress: 300 },
    burglary: { rank: 2, serious: true, minutes: 240, pay: [12000, 40000], base: 0.22, crime: 'thievery', pts: 80, caughtPts: 300, rep: 7, heat: 5, night: true, tool: 'toolbox', occupied: 0.2, stress: 200 },
    enforce: { rank: 2, serious: true, minutes: 120, pay: [10000, 20000], base: 0.15, crime: 'assault', pts: 60, caughtPts: 240, rep: 7, heat: 4, hurt: 0.45, stress: 400 },
    torch: { rank: 2, serious: true, minutes: 180, pay: [25000, 60000], base: 0.2, crime: 'destruction', pts: 120, caughtPts: 400, rep: 8, heat: 7, night: true, death: 0.12, stress: 300 },
    smuggle: { rank: 3, serious: true, minutes: 360, pay: [40000, 120000], base: 0.1, crime: 'thievery', pts: 100, caughtPts: 500, rep: 8, heat: 6, night: true },
  };

  const NAMES = {
    account: { rank: 0, pay: 30000, needs: 'bank', fallout: [10, 45], claim: [300000, 900000], charge: 1 },
    phone: { rank: 0, pay: 8000, needs: 'phone', fallout: [7, 30], claim: [40000, 120000], charge: 0.4 },
    ceo: { rank: 1, pay: 0, monthly: 15000, fallout: [90, 360], claim: [300000, 1500000], charge: 1 },
  };

  const RULE = {
    hours: [18, 6], // 컨테이너 사무실에 사람이 있는 시각
    nightHours: [22, 4], // 밤 일거리
    board: 3, // 하루 일거리 수
    joinRep: 20,
    joinGigs: 5,
    promote: 0.08, // 기준을 넘긴 날 하루에 오를 확률
    debtRate: 0.08, // 빚 이자(주)
    debtMax: 5000000, // £50,000
    debtGrace: 14, // 빚을 이만큼(날) 못 갚으면 수금하러 온다
    collectRate: 0.12, // 하루
    collectGap: 5,
    debtWork: 300000, // 빚이 £3,000 넘으면 일당이 빚부터 갚는다
    duesLate: 1.5, // 못 낸 상납금은 이만큼 빚으로
    heatTau: 30,
    raid: { base: 0.002, per: 0.03, arrest: [0, 0.1, 0.25, 0.45, 0.6], fall: 0.5, fallPay: [15000, 40000], fallDays: 3 },
    fallPaid: { full: 0.5, half: 0.3 }, // 나머지는 한 푼도 안 준다
    war: { rate: 1 / 150, days: [10, 25], pay: 1.4, hurt: 0.15, ambush: 0.04 },
    snitch: { base: 0.01, perRank: 0.004, fee: 5000, heatCut: 30 },
    marked: { days: 365, beat: 0.05, torch: 0.5 },
    leave: { fee: 50000, banDays: 180 },
    boss: { beat: 0.4, tax: 100000 },
    quiet: 8, // 잡혀서 입 다물면 오르는 신뢰
    hurtKinds: { bruise: 3, cut: 2, fracture: 0.4, concussion: 0.3 },
    beatKinds: { bruise: 2, cut: 2, fracture: 1, concussion: 0.5 },
    beatStress: 600,
    guiltDays: 365,
  };

  LU.crewData = { RANKS, GIGS, NAMES, RULE };
})(globalThis.LU);
