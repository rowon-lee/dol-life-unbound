/* 특수 직업(정예 부대) 정의 데이터: LU.specopsData. 규칙은 specops.js.
 *
 * 부대마다:
 *   job        바탕 직업(career). 그 직업 minRank 직급부터 지원(직위 상태 pos_<job>). null이면 직업이 없어도 된다(민간 군사 기업).
 *   vet        지원하려면 다른 부대(vetFrom)에서 이 등급 이상을 지냈어야 한다.
 *   place      지원·훈련·출동하는 곳(원본 장소면 career EXITS로 평소 갈래 확인).
 *   need       지원 문턱: 힘(body:power의 base)·원본 체력 $athletics.
 *   select     선발 시험: 걸리는 분, 통과 기준 힘(지금 힘), 고생(stress·pain·trauma·hurt).
 *   drill      훈련이 있는지(없으면 대비 태세가 줄지 않고 교육생 없이 바로 1등급).
 *   ops        출동 종류: hours(걸리는 시간), need(난이도), danger(다칠·죽을 위험), pay(펜스), kill(이기면 사람을 죽일 확률),
 *              save(이기면 구한 사람 수 [최소, 최대]), civ(엉뚱한 사람이 다칠 확률), tier(이 등급부터), legal(이 출동만의 법 문제 확률).
 *   civLegal   엉뚱한 사람이 다쳤을 때 법: { p, why(law.why 키), sue(민사 금액, 펜스) }. 없으면 기록이 덮인다.
 *   opLegal    출동 자체의 법 문제(ops[].legal 확률이면 기소 why).
 *   hurtKinds  다치는 종류 가중치.
 *   allowance  28일마다 특수 근무 수당(펜스).
 *   wounded    의병 제대·산재 위로금(펜스). */
(function (LU) {
  'use strict';
  const HURT = {
    gun: { bruise: 3, cut: 2, sprain: 2, fracture: 1, concussion: 0.6 },
    fire: { burn: 4, cut: 2, bruise: 2, sprain: 1, fracture: 0.6 },
    water: { sprain: 2, bruise: 3, cut: 2, concussion: 0.8, fracture: 0.4 },
    guard: { bruise: 4, cut: 2, sprain: 1, fracture: 0.4 },
  };
  const UNITS = {
    // 해군 기지 안 특수임무대(군인)
    specops: {
      job: 'army', minRank: 1, place: 'LU Base',
      need: { power: 110, athletics: 550 },
      select: { minutes: 4320, need: 135, stress: 1500, pain: 80, trauma: 60, hurt: 0.35, maxTired: true },
      drill: true,
      ops: {
        raid: { hours: 14, need: 140, danger: 0.25, pay: 30000, kill: 0.5, civ: 0.06 },
        rescue: { hours: 24, need: 160, danger: 0.35, pay: 50000, kill: 0.6, civ: 0.1 },
        recon: { hours: 72, need: 150, danger: 0.2, pay: 60000, kill: 0.2, civ: 0.02 },
        abroad: { hours: 168, need: 175, danger: 0.45, pay: 200000, kill: 0.8, civ: 0.12, tier: 2 },
      },
      hurtKinds: HURT.gun,
      allowance: { base: 40000, perTier: 20000 },
      wounded: 150000,
    },
    // 경찰특공대(경찰): 사람을 쏘면 그 뒤는 법정이다
    swat: {
      job: 'police', minRank: 1, place: 'Police Station',
      need: { power: 105, athletics: 500 },
      select: { minutes: 2880, need: 130, stress: 1200, pain: 60, trauma: 40, hurt: 0.25, maxTired: true },
      drill: true,
      ops: {
        siege: { hours: 10, need: 145, danger: 0.3, pay: 25000, kill: 0.35, civ: 0.08 },
        drugs: { hours: 8, need: 135, danger: 0.25, pay: 20000, kill: 0.3, civ: 0.06 },
        bomb: { hours: 12, need: 140, danger: 0.2, pay: 30000, kill: 0, civ: 0.04 },
        riot: { hours: 16, need: 130, danger: 0.2, pay: 20000, kill: 0.03, civ: 0.18, tier: 2 },
      },
      civLegal: { p: 0.4, why: 'elite_force', sue: 600000 },
      hurtKinds: HURT.gun,
      allowance: { base: 30000, perTier: 15000 },
      wounded: 120000,
    },
    // 119 특수구조대(소방관): 죽이지 않는 대신 못 구한 사람이 남는다
    rescue: {
      job: 'fire', minRank: 1, place: 'LU Fire Station',
      need: { power: 100, athletics: 600 },
      select: { minutes: 2880, need: 130, stress: 1000, pain: 70, trauma: 30, hurt: 0.3, maxTired: true },
      drill: true,
      ops: {
        collapse: { hours: 36, need: 145, danger: 0.35, pay: 30000, save: [1, 4], civ: 0.25 },
        chem: { hours: 12, need: 150, danger: 0.4, pay: 30000, save: [2, 6], civ: 0.2 },
        mountain: { hours: 20, need: 135, danger: 0.2, pay: 20000, save: [1, 2], civ: 0.15 },
        flood: { hours: 24, need: 155, danger: 0.4, pay: 35000, save: [3, 10], civ: 0.3, tier: 2 },
      },
      hurtKinds: HURT.fire,
      allowance: { base: 25000, perTier: 12000 },
      wounded: 150000,
    },
    // 해양특수구조단(해양경찰): 물속 일
    sea: {
      job: 'coastguard', minRank: 1, place: 'LU Base',
      need: { power: 105, athletics: 650 },
      select: { minutes: 2880, need: 135, stress: 1200, pain: 60, trauma: 30, hurt: 0.3, maxTired: true },
      drill: true,
      ops: {
        wreck: { hours: 30, need: 155, danger: 0.35, pay: 35000, save: [0, 3], civ: 0.3 },
        storm: { hours: 14, need: 145, danger: 0.3, pay: 25000, save: [1, 4], civ: 0.2 },
        oil: { hours: 18, need: 140, danger: 0.3, pay: 25000, save: [0, 2], civ: 0.1 },
        bodies: { hours: 48, need: 135, danger: 0.15, pay: 30000, save: [0, 0], civ: 0, tier: 2 },
      },
      hurtKinds: HURT.water,
      allowance: { base: 25000, perTier: 12000 },
      wounded: 120000,
    },
    // 요인 경호팀(보안 요원): 남 대신 맞는 일
    guard: {
      job: 'security', minRank: 1, place: 'Shopping Centre',
      need: { power: 115, athletics: 450 },
      select: { minutes: 1440, need: 130, stress: 800, pain: 50, trauma: 10, hurt: 0.2 },
      drill: true,
      ops: {
        rally: { hours: 10, need: 135, danger: 0.2, pay: 40000, kill: 0, civ: 0.12 },
        court: { hours: 8, need: 130, danger: 0.15, pay: 30000, kill: 0, civ: 0.08 },
        witness: { hours: 72, need: 145, danger: 0.3, pay: 80000, kill: 0.05, civ: 0.05 },
        tycoon: { hours: 120, need: 150, danger: 0.2, pay: 150000, kill: 0, civ: 0.15, tier: 2 },
      },
      civLegal: { p: 0.45, why: 'elite_guard', sue: 300000 },
      hurtKinds: HURT.guard,
      allowance: { base: 30000, perTier: 20000 },
      wounded: 80000,
    },
    // 민간 군사 기업(직업 없음): 다른 정예 부대 선임 이상 경력, 계약마다 해외
    pmc: {
      job: null, vet: 2, vetFrom: ['specops', 'swat', 'sea'], place: 'Office Lobby',
      need: { power: 140, athletics: 600 },
      select: { minutes: 480, need: 150, stress: 400, pain: 20, trauma: 0, hurt: 0.1 },
      drill: false,
      call: [20, 45],
      ops: {
        convoy: { hours: 336, need: 160, danger: 0.4, pay: 600000, kill: 0.6, civ: 0.12, legal: 0.12 },
        site: { hours: 504, need: 150, danger: 0.3, pay: 700000, kill: 0.3, civ: 0.08, legal: 0.12 },
        extract: { hours: 120, need: 175, danger: 0.55, pay: 500000, kill: 0.8, civ: 0.15, legal: 0.12 },
        train: { hours: 720, need: 140, danger: 0.15, pay: 900000, kill: 0.1, civ: 0.05, legal: 0.2, tier: 2 },
      },
      opLegal: 'elite_merc',
      hurtKinds: HURT.gun,
      allowance: null,
      wounded: 0,
    },
  };
  LU.specopsData = { UNITS, HURT };
})(globalThis.LU);
