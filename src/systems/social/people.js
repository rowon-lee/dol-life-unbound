/* 사람 정의 데이터 (인간관계·NPC 자율 시스템이 쓴다). 저장하지 않는다(규칙 6).
 *   NAMES   이름 수. 실제 이름은 i18n npc.name.<성별>.<번호>. 저장에는 번호만 둔다.
 *   TRAITS  성격. 관계가 시드는 속도, 말 걸면 무시할 확률, 돈 문제, 바람, 수명에 영향을 준다.
 *           분위기(바닥까지 피폐하게)에 맞춰 따뜻한 사람은 드물다.
 *   HANG    사람들이 쉬는 날·저녁에 머무는 원본 장소(평소 갈래 확인 링크는 직업 데이터의 EXITS).
 *   SCHED   근무 시간표 종류: 요일(1~7 = 일~토)과 시각. 직업 분야(sector)마다 고른다. */
(function (LU) {
  'use strict';

  const NAMES = { m: 30, f: 30 };

  const TRAITS = {
    // w 뽑힐 가중치, gain 말 걸 때 친밀도 배수, tau 시드는 시간 배수, ignore 무시할 확률 더하기,
    // ask 돈 빌려 달라고 할 확률 배수, repay 갚을 확률(하루), cheat 바람 배수, death 죽을 확률 배수, gossip 뒷말 확률(하루)
    cold: { w: 3, gain: 0.6, tau: 0.7, ignore: 0.2, ask: 0.5, repay: 0.03, cheat: 1, death: 1, gossip: 0 },
    bitter: { w: 2, gain: 0.7, tau: 0.8, ignore: 0.15, ask: 1, repay: 0.02, cheat: 1, death: 1.2, gossip: 0.004 },
    greedy: { w: 2, gain: 0.9, tau: 0.9, ignore: 0.05, ask: 3, repay: 0.01, cheat: 1.2, death: 1, gossip: 0.002 },
    fickle: { w: 2, gain: 1.2, tau: 0.6, ignore: 0.1, ask: 1, repay: 0.03, cheat: 3, death: 1, gossip: 0.003 },
    gossip: { w: 2, gain: 1.1, tau: 0.8, ignore: 0, ask: 1, repay: 0.03, cheat: 1.3, death: 1, gossip: 0.012 },
    addict: { w: 1.5, gain: 1, tau: 0.8, ignore: 0.1, ask: 4, repay: 0.005, cheat: 2, death: 4, gossip: 0.002 },
    warm: { w: 1, gain: 1.4, tau: 1.3, ignore: -0.15, ask: 0.5, repay: 0.08, cheat: 0.5, death: 1, gossip: 0 },
    loyal: { w: 0.7, gain: 1, tau: 2, ignore: -0.1, ask: 0.3, repay: 0.1, cheat: 0.2, death: 1, gossip: 0 },
  };

  // 쉬는 곳: 원본 장소 패시지
  const HANG = ['Ocean Breeze', 'Park', 'Pub', 'Beach', 'Arcade', 'Shopping Centre', 'Mer Pier'];

  // 근무 시간표. days: 일하는 요일(1~7 = 일~토), from·to: 시각. shift면 사람마다 하루씩 밀린다
  const SCHED = {
    day: { days: [2, 3, 4, 5, 6], from: 9, to: 17 },
    retail: { days: [1, 2, 4, 6, 7], from: 10, to: 18, shift: true },
    late: { days: [3, 4, 5, 6, 7], from: 16, to: 23, shift: true },
    early: { days: [2, 3, 4, 5, 6, 7], from: 7, to: 15 },
  };
  const SECTOR_SCHED = { public: 'day', office: 'day', media: 'day', health: 'late', culture: 'retail', shop: 'retail', food: 'late', labor: 'early' };

  LU.peopleData = { NAMES, TRAITS, HANG, SCHED, SECTOR_SCHED };
})(globalThis.LU);
