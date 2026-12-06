/* 부업·거리 사건 정의 데이터(GTA급 묶음 6). 저장하지 않는다.
 *   GIGS        부업. place 'street'(거리, 평소 갈래) 또는 원본 패시지 이름, hours [시작, 끝)(끝이 작으면 자정을 넘김),
 *               minutes 걸리는 시간, app 휴대폰 앱 일(앱 평점·정지), 돈은 펜스(물가 1)
 *   ENCOUNTERS  거리에서 마주치는 일. w 무게, night/day 그 시각에만, phone 휴대폰이 있어야, cash 현금이 이만큼 있어야,
 *               choices 고를 수 있는 것과 걸리는 분
 *   RULE        수치 */
(function (LU) {
  'use strict';
  const GIGS = {
    delivery: { place: 'street', hours: [8, 2], minutes: 180, app: true },
    driver: { place: 'street', hours: [21, 3], minutes: 120, app: true },
    flyer: { place: 'street', hours: [9, 18], minutes: 120, app: false },
    labor: { place: 'Industrial Alleyways', hours: [5, 7], minutes: 480, app: false },
    courier: { place: 'street', hours: [9, 20], minutes: 180, app: true, offer: true },
  };

  const ENCOUNTERS = {
    wallet: { w: 3, choices: { keep: 5, police: 30, leave: 1 } },
    collapse: { w: 2, choices: { cpr: 20, call: 10, pass: 1, rob: 5 } },
    fight: { w: 3, night: true, choices: { sorry: 5, fight: 10, run: 5 } },
    scamcall: { w: 3, day: true, phone: true, cash: 5000, choices: { obey: 40, hang: 1 } },
    shell: { w: 2, day: true, cash: 2000, choices: { bet: 10, leave: 1 } },
    cult: { w: 2, day: true, choices: { follow: 120, refuse: 5 } },
    beggar: { w: 3, cash: 500, choices: { give: 5, refuse: 1 } },
    witness: { w: 1, choices: { statement: 60, leave: 1 } },
    ad: { w: 2, day: true, phone: true, choices: { take: 5, leave: 1 } },
  };

  const RULE = {
    // 거리 사건: 거리에 있는 한 시간마다 낮 10%·밤 16%(× 구역 범죄율). 화면을 자주 바꿔도 지난 굴림 뒤 흐른 시간만큼만 굴린다(window분이 한 번).
    // 사건이 하나 생기면 quiet분 동안은 새 사건이 없다(거리를 오가며 사건을 뽑아 먹지 못하게)
    enc: { day: 0.1, night: 0.16, nightFrom: 21, nightTo: 5, window: 60, quiet: 360 },
    // 배달: 시간당 돈(탈것마다), 사고(시간당), 비 오면 돈 ×1.3·사고 ×2, 밤(22~2시) 돈 ×1.2
    delivery: { pay: { foot: 500, bike: 900, moped: 1300, car: 1100 }, crash: { foot: 0.004, bike: 0.012, moped: 0.02, car: 0.008 }, wet: 1.3, wetCrash: 2, night: 1.2, tip: 0.2, tired: 200, hours: 3, strength: 0.3 },
    driver: { calls: 2, pay: [2500, 4500], assault: 0.06, complaint: 0.1, crash: 0.03, sue: [100000, 300000], tired: 150, drunk: 60 },
    flyer: { pay: 1500, fine: 0.08, fineAmount: 5000, tired: 80 },
    labor: { pay: 9000, fee: 0.1, picked: 0.6, strongPick: 0.3, strongPay: 0.25, theft: 0.12, hurt: 0.08, labour: 0.5, tired: 500, owedDays: 7, owedPaid: 0.4 },
    courier: { pay: 15000, caught: 0.1, per: 0.06, victims: 40000, offerDays: 7, pts: 120 },
    // 앱 평점: 처음 4.7, 4.3 밑이면 7일 정지(4.4로 돌아옴), 세 번 정지되면 영구
    app: { start: 4.7, up: 0.02, late: 0.1, lateP: 0.3, crash: 0.3, complaint: 0.3, ban: 4.3, banDays: 7, back: 4.4, perm: 3, tired: 1200 },
    tired: 1600,
    wallet: { amount: [1500, 9000], cctv: 0.25, reward: 0.3, rewardShare: 0.1, pts: 60 },
    collapse: { cpr: 0.35, call: 0.2, rob: [2000, 8000], cctv: 0.35, pts: 150, guiltDays: 30, savedDays: 30, stress: 300 },
    fight: { win: 0.35, run: 0.5, athletics: 4000, witness: 0.3, pts: 80 },
    scamcall: { take: 50000 },
    shell: { stake: 2000, win: 0.15, police: 0.1, fine: 5000 },
    cult: { donation: 3000 },
    beggar: { give: 500 },
    witness: { revenge: 0.15 },
    threat: [1, 5], // CCTV로 찾아오기까지 걸리는 날
  };

  LU.hustleData = { GIGS, ENCOUNTERS, RULE };
})(globalThis.LU);
