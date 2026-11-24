/* NPC 자율 (P3, 인간관계 시스템 안): 사람들의 하루 일정과 삶.
 *
 * 일정은 저장하지 않고 시각에서 바로 계산한다(사람 번호와 날짜로 정한 해시라 같은 날 같은 시각이면 늘 같다).
 *   근무    직업 분야(sector)의 시간표(people.js SCHED). 교대 근무는 사람마다 요일이 밀린다. 근무지는 직업 데이터의 place.
 *   쉬는 곳  일 끝난 저녁 일부, 쉬는 날 낮 절반은 hang 장소. 일이 없으면 낮에 hang, 밤에는 술집.
 *   아프면  집(만날 수 없음).
 * 삶은 하루 정산(npc 단계)에 흐른 날 수만큼 한 번에 굴린다(규칙 5). 분위기대로 대개 나빠진다.
 *   실직(하루 0.12%), 재취업, 병, 이사(말없이 떠남), 죽음(나이·성격), 돈 부탁, 뒷말(소문), 바람, 먼저 하는 연락(드묾).
 *   아이: 결혼하고 LIFE.kidAfter일이 지나고 배우자와 사이가 LIFE.kidBond 위면 1년에 LIFE.kid 확률로 생긴다(LIFE.kidMax명까지).
 *   열여덟 살 밑의 아이는 집에 있어서(where = null) 일·이사·돈 부탁·뒷말이 없다. */
(function (LU) {
  'use strict';
  const S = LU.social;
  const DATA = LU.peopleData;

  const LIFE = {
    jobLoss: 0.0012,
    jobFind: 0.012,
    sick: 0.004,
    sickDays: [2, 9],
    move: 0.0007,
    moveJobless: 0.0015,
    ask: 0.03, // 돈 부탁(친밀도 25 이상, 성격 ask 배수)
    cheat: 0.004,
    callAt: 50, // 이 친밀도 넘는 사람만 먼저 연락한다
    kid: 0.35, // 1년에 아이가 생길 확률
    kidAfter: 270, // 결혼하고 이만큼 지나야
    kidBond: 50,
    kidMax: 3,
    kidAge: 45, // 배우자가 이 나이를 넘으면 안 생긴다
  };

  const st = () => LU.state.sys('social');
  const JOBS = () => (LU.careerData ? LU.careerData.JOBS : {});
  const chance = (p, days) => 1 - Math.pow(1 - Math.min(1, Math.max(0, p)), days);

  /** 0~1 해시 (사람, 날, 갈래) */
  function hash(a, b, c) {
    let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35) ^ Math.imul((c || 0) + 0x27d4eb2f, 0x165667b1);
    h ^= h >>> 15;
    h = Math.imul(h, 0x2c1b3c6d);
    h ^= h >>> 12;
    h = Math.imul(h, 0x297a2d39);
    h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
  }

  /** 근무 시간표 */
  function schedOf(p) {
    const F = p.job && JOBS()[p.job];
    if (!F) return null;
    return DATA.SCHED[DATA.SECTOR_SCHED[F.sector] || 'day'];
  }

  /** 오늘 일하는 날인지 (교대 근무는 사람마다 요일이 밀린다) */
  function workDay(p, weekDay) {
    const sc = schedOf(p);
    if (!sc) return false;
    const wd = sc.shift ? ((weekDay - 1 + p.id) % 7) + 1 : weekDay;
    return sc.days.indexOf(wd) >= 0;
  }

  /** 지금 이 사람이 있는 원본 장소(패시지 이름). 집이거나 만날 수 없으면 null. now = { dayIndex, minuteOfDay, weekDay } */
  function where(p, now) {
    if (!p || p.gone || p.sick) return null;
    if (minor(p)) return null; // 아이는 집·학교에 있다
    const h = now.minuteOfDay / 60;
    const d = now.dayIndex;
    const sc = schedOf(p);
    const working = sc && workDay(p, now.weekDay);
    if (working && h >= sc.from && h < sc.to) {
      const place = JOBS()[p.job].place;
      return place === 'Bedroom' ? null : place;
    }
    if (h >= 23 || h < 8) return null; // 밤에는 집
    if (!p.job) {
      // 일이 없으면 낮에는 어슬렁거리고, 밤에는 술집
      if (h >= 11 && h < 16 && hash(p.id, d, 1) < 0.55) return p.hang;
      if (h >= 20 && hash(p.id, d, 2) < 0.4) return 'Pub';
      return null;
    }
    if (working) {
      if (h >= sc.to && h < sc.to + 3 && hash(p.id, d, 3) < 0.35) return p.hang;
      return null;
    }
    if (h >= 12 && h < 18 && hash(p.id, d, 4) < 0.5) return p.hang;
    if (h >= 19 && h < 22 && hash(p.id, d, 5) < 0.25) return 'Pub';
    return null;
  }

  /** 열여덟 살 밑의 아이(지금 아이이거나, 버리고 온 아이) */
  function minor(p) {
    return (p.rel === 'child' || p.was === 'child') && S.age(p) < 18;
  }

  /** 아이가 생긴다 */
  function birth(spouse) {
    const s = st();
    const c = S.create({ src: 'family', rel: 'child', age: [0, 0], bond: 50 });
    c.born = LU.state.core().day;
    c.job = null;
    c.kin = spouse.id;
    s.log.push({ key: 'soc.report.born.' + c.g, who: c.id, vars: { other: S.name(spouse) } });
    LU.events.emit('social:child', {});
    return c;
  }

  /** 지금 이 장소에 있는 아는 사람들 */
  function present(passage, now) {
    return st().people.filter((p) => !p.gone && where(p, now) === passage);
  }

  /** 1년 사망 확률 (나이, 성격). 곰퍼츠 근사: 20살 0.05%, 50살 0.6%, 80살 8% */
  function deathPerYear(p) {
    const a = S.age(p);
    // 도시(약물 과다복용 증가 등)가 보정치 npc.death로 곱한다
    return 0.0005 * Math.exp(0.085 * (a - 20)) * S.trait(p).death * (p.sick ? 3 : 1) * LU.mod.value('npc.death', 1);
  }

  function pickJob() {
    const keys = Object.keys(JOBS()).filter((f) => JOBS()[f].place !== 'Bedroom');
    return keys.length ? keys[Math.floor(LU.rng.random() * keys.length)] : null;
  }

  /* ---------- 정산 (npc 단계) ---------- */
  LU.settle.on('npc', (ctx) => {
    const s = st();
    const days = ctx.days;
    const d = LU.state.core().day;
    const R = LU.rng;
    const kids = s.people.filter((p) => !p.gone && p.rel === 'child').length;
    for (const p of s.people.slice()) {
      if (p.gone) continue;
      const T = S.trait(p);
      const tell = S.reportable(p);
      const young = minor(p);
      // 죽음
      // LU.npc.deathPerYear로 부른다(옛사람 쪽 past.js와 같은 길. 시험이 바꿔 끼울 수 있다)
      if (R.random() < chance(LU.npc.deathPerYear(p) / 365, days)) {
        p.gone = 'dead';
        p.goneDay = d;
        // 아는 사람의 죽음은 신문 부고란에도 실린다(도시: 뉴스)
        if (S.age(p) >= 15) LU.events.emit('news:item', { key: 'news.obit', vars: { name: S.name(p), age: S.age(p) }, w: tell ? 3 : 1 });
        if (tell) {
          s.log.push({ key: 'soc.report.died', who: p.id, level: 'warn' });
          if (p.rel || p.bond >= 30) LU.events.emit('social:grief', {});
        }
        if (p.rel === 'partner' || p.rel === 'spouse') p.rel = null;
        LU.events.emit('social:gone', { pid: p.id, why: 'dead' });
        continue;
      }
      // 이사: 작별 인사도 없이
      if (p.rel !== 'spouse' && !young && R.random() < chance(p.job ? LIFE.move : LIFE.moveJobless, days)) {
        p.gone = 'moved';
        p.goneDay = d;
        if (p.rel === 'partner') {
          p.rel = 'ex';
          LU.events.emit('social:dumped', {});
        }
        if (tell) {
          s.log.push({ key: 'soc.report.moved', who: p.id, level: 'warn' });
          if (p.lent) s.log.push({ key: 'soc.report.lostLoan', who: p.id, vars: { amount: LU.game.money(p.lent) }, level: 'warn' });
          LU.events.emit('social:moved', {});
        }
        LU.events.emit('social:gone', { pid: p.id, why: 'moved' });
        continue;
      }
      // 병
      if (p.sick > 0) p.sick = Math.max(0, p.sick - days);
      else if (R.random() < chance(LIFE.sick * T.death, days)) {
        p.sick = LIFE.sickDays[0] + Math.floor(R.random() * (LIFE.sickDays[1] - LIFE.sickDays[0] + 1));
        if (tell && p.bond >= 30) s.log.push({ key: 'soc.report.sick', who: p.id });
      }
      // 일자리 (고아원 아이는 아직 학생)
      if ((p.src !== 'orphanage' && p.rel !== 'child') || S.age(p) >= 19) {
        // 경기(도시)가 보정치 npc.jobLoss·npc.jobFind로 곱한다
        if (p.job && p.src !== 'work' && R.random() < chance(LU.mod.value('npc.jobLoss', LIFE.jobLoss), days)) {
          p.job = null;
          if (tell) s.log.push({ key: 'soc.report.jobLost', who: p.id });
        } else if (!p.job && p.rel !== 'parent' && R.random() < chance(LU.mod.value('npc.jobFind', LIFE.jobFind), days)) p.job = pickJob();
      }
      // 돈 부탁: 가까워지면 손을 벌린다
      if (!young && !p.ask && p.bond >= 25 && R.random() < chance(LIFE.ask * T.ask * (p.job ? 1 : 2.5), days)) {
        const amount = LU.pay.price((20 + Math.floor(R.random() * 9) * 10) * 100 * (p.rel === 'parent' ? 2 : 1));
        p.ask = { amount, until: d + 5 };
        s.log.push({ key: 'soc.report.ask', who: p.id, vars: { amount: LU.game.money(amount) }, level: 'warn' });
      }
      // 뒷말: 친하지 않은 사람이 소문을 낸다
      if (!young && T.gossip && p.bond < 20 && R.random() < chance(T.gossip, days)) {
        LU.conditions.apply('rumor', { severity: 1, until: LU.clock.now() + 7 * 1440, src: 'social' });
        s.log.push({ key: 'soc.report.rumor', who: p.id, level: 'warn' });
      }
      // 바람
      if ((p.rel === 'partner' || p.rel === 'spouse') && !p.cheat) {
        const pc = LIFE.cheat * T.cheat * (p.bond < 40 ? 3 : 1) * (1 + (p.forgiven || 0) * 0.5);
        if (R.random() < chance(pc, days)) {
          p.cheat = true;
          S.shift(p, -25);
          s.log.push({ key: 'soc.report.cheat', who: p.id, level: 'warn' });
          LU.events.emit('social:betrayed', {});
        }
      }
      // 아이: 결혼한 지 오래고 사이가 괜찮으면
      if (p.rel === 'spouse' && kids < LIFE.kidMax && p.bond >= LIFE.kidBond && d - p.since >= LIFE.kidAfter && S.age(p) < LIFE.kidAge &&
        R.random() < chance(LIFE.kid / 365, days)) birth(p);
      // 먼저 하는 연락: 아주 가까운 사람만, 가끔
      if (p.bond >= LIFE.callAt && !p.sick && R.random() < chance((p.bond - LIFE.callAt) / 250, days)) {
        S.shift(p, 1);
        S.contact(p);
        s.log.push({ key: 'soc.report.called', who: p.id });
      }
    }
  });

  LU.npc = { LIFE, hash, where, present, workDay, schedOf, deathPerYear, pickJob, minor, birth };
})(globalThis.LU);
