/* 사람들은 늙는다 (P5 나이 들기, 인간관계 시스템 안). 정산 npc 단계, npc.js 다음.
 *
 * 주인공의 얼굴은 스무 살 언저리에서 멈춰 있고(인생 시스템 FACE), 아는 사람들은 제 나이대로 늙고 죽는다.
 *   동년배의 죽음   아는 사람이 죽었을 때 진짜 나이(보정치 life.realAge)와 RULE.band살 안쪽이고 RULE.peerMin살 넘었으면
 *                  부고가 따로 오고 social:peerDied를 보낸다(인생 시스템이 센다, 기분이 기억한다).
 *   동년배가 늙음   가까운 동년배가 RULE.oldAt살을 넘으면 한 번 알린다.
 *   얼굴을 알아챔   RULE.noticeYears년 넘게 알고 지낸 사람은 해마다 RULE.notice 확률로 얼굴이 그대로라는 걸 알아챈다.
 *                  친밀도가 깎이고, 친하지 않거나 입이 가벼운 사람이면 뒷말(rumor)이 돈다. social:noticed.
 *   같이 늙지 못함  연인·배우자가 RULE.mirrorAt살을 넘으면 친밀도가 해마다 깎인다(나이 차가 클수록). 처음 한 번 social:mirror.
 * 사람에 붙는 값(없으면 아직 아님): peer 동년배 부고를 냈음, oldSeen 늙음을 알렸음, noticed 알아챈 날, mirror 거울 알림,
 *   mirrorAcc 아직 깎지 않은 친밀도(하루치는 눈금보다 작아서 모은다). */
(function (LU) {
  'use strict';
  const S = LU.social;

  const RULE = {
    face: 20, // 주인공 얼굴 나이(인생 시스템과 같은 값)
    band: 6,
    peerMin: 45,
    oldAt: 65,
    noticeYears: 8,
    notice: 0.2, // 1년에 알아챌 확률
    noticeHit: [10, 20],
    calm: { warm: 0.5, loyal: 0.4 }, // 알아채도 덜 멀어지는 성격
    rumorDays: 14,
    mirrorAt: 40,
    mirrorPerYear: 8, // 나이 차 40살일 때 1년에 깎이는 친밀도
  };

  const DAY = 1440;
  const YEAR = 365.2425;
  const st = () => LU.state.sys('social');
  const chance = (p, days) => 1 - Math.pow(1 - Math.max(0, Math.min(1, p)), days);
  const myAge = () => Math.round(LU.mod.value('life.realAge', 0));

  LU.settle.on('npc', (ctx) => {
    const me = myAge();
    if (me < 19) return; // 학생인 동안(18에 멈춤)은 아무도 이상하게 보지 않는다
    const s = st();
    const d = LU.state.core().day;
    const R = LU.rng;
    const years = ctx.days / YEAR;
    for (const p of s.people) {
      const age = S.age(p);
      const peer = Math.abs(age - me) <= RULE.band;
      if (p.gone) {
        // 오늘 죽은 동년배
        if (p.gone === 'dead' && p.goneDay === d && !p.peer && peer && me >= RULE.peerMin) {
          p.peer = true;
          if (S.reportable(p) || p.met <= d - 365) s.log.push({ key: 'soc.report.peerDied', who: p.id, vars: { age }, level: 'warn' });
          LU.events.emit('social:peerDied', { age });
        }
        continue;
      }
      // 동년배가 늙어 감
      if (!p.oldSeen && peer && age >= RULE.oldAt && S.reportable(p)) {
        p.oldSeen = true;
        s.log.push({ key: 'soc.report.peerOld', who: p.id, vars: { age } });
      }
      // 오래 알던 사람이 얼굴이 그대로라는 걸 알아챔
      if (!p.noticed && p.rel !== 'parent' && d - p.met >= RULE.noticeYears * YEAR && R.random() < chance(RULE.notice, years)) {
        p.noticed = d;
        const hit = RULE.noticeHit[0] + R.random() * (RULE.noticeHit[1] - RULE.noticeHit[0]);
        S.shift(p, -hit * (RULE.calm[p.t] || 1));
        s.log.push({ key: 'soc.report.noticed', who: p.id, vars: { years: Math.floor((d - p.met) / YEAR) }, level: 'warn' });
        if (p.bond < 20 || p.t === 'gossip') {
          LU.conditions.apply('rumor', { severity: 1, until: LU.clock.now() + RULE.rumorDays * DAY, src: 'social' });
          s.log.push({ key: 'soc.report.noticedRumor', who: p.id, level: 'warn' });
        }
        LU.events.emit('social:noticed', {});
      }
      // 연인·배우자: 혼자 늙어 가는 사람
      if ((p.rel === 'partner' || p.rel === 'spouse') && age >= RULE.mirrorAt) {
        // 하루치는 친밀도 눈금(0.1)보다 작아서 모아 두었다가 1씩 깎는다
        p.mirrorAcc = (p.mirrorAcc || 0) + RULE.mirrorPerYear * ((age - RULE.face) / 40) * years;
        if (p.mirrorAcc >= 1) {
          const n = Math.floor(p.mirrorAcc);
          p.mirrorAcc -= n;
          S.shift(p, -n);
        }
        if (!p.mirror) {
          p.mirror = d;
          s.log.push({ key: 'soc.report.mirror.' + p.rel, who: p.id, vars: { age }, level: 'warn' });
          LU.events.emit('social:mirror', {});
        }
      }
    }
  });

  S.aging = { RULE };
})(globalThis.LU);
