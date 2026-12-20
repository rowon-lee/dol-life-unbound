/* 역할과 특기 (사이버펑크 묶음 6).
 *
 * 역할은 고르지 않는다. 한 일이 쌓여 정해진다(절차적).
 *   역할 열: 해결사 fixer · 해커 hacker · 기술자 tech · 의료기술자 medic · 기자 media · 단속관 lawman ·
 *            기업인 exec · 용병 solo · 공연가 performer · 떠돌이 nomad.
 *   경험 xp[역할]은 직업 근무 시간(job:worked의 field → FIELDS, 한 시간에 1)과 거리 일(EVENTS)로 쌓이고 줄지 않는다.
 *   등급 = min(10, floor(√(xp / 20))): 1등급 20, 5등급 500, 10등급 2000(전일 근무 1년쯤).
 *   주 역할 = 등급 1 이상 가운데 xp가 가장 많은 것. 다른 역할이 지금 역할보다 15% 넘게 많아야 바뀐다(role:changed).
 * 특기: 주 역할의 상태 role_<id>(심각도 = 등급 / 10)만 보정치를 건다. 나머지 역할 경험은 남아 있다가 다시 앞서면 돌아온다.
 *   새 보정치 자리: tech.repair(전당포·정비소·개조 정비 값), rescue.self(혼자 피 막을 때 심장 멎을 확률),
 *   vehicle.crash(사고 확률), hustle.drive(배달·대리운전 보수), street.cut(해결사 몫), street.fame(거리 평판 오름),
 *   street.hack(자료 빼내기 될 확률).
 * 경험은 일이 일어날 때 바로 세고, 등급·역할이 바뀐 알림만 정산 social 단계에서 밤사이 요약으로. 기분 기억 role:changed·role:ranked. */
(function (LU) {
  'use strict';

  const ROLES = ['fixer', 'hacker', 'tech', 'medic', 'media', 'lawman', 'exec', 'solo', 'performer', 'nomad'];
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  // 직업(field) → 역할. 없는 직업은 어느 역할에도 안 쌓인다
  const FIELDS = {
    it: 'hacker', gamedev: 'hacker',
    labtech: 'tech', tailor: 'tech', furniture: 'tech', tattoo: 'tech',
    doctor: 'medic', nurse: 'medic', pharmacist: 'medic', paramedic: 'medic', physio: 'medic', radiographer: 'medic', caregiver: 'medic', vet: 'medic', hospadmin: 'medic',
    journalist: 'media', photo: 'media', announcer: 'media', writer: 'media', producer: 'media', adplanner: 'media', streamer: 'media',
    police: 'lawman', customs: 'lawman', coastguard: 'lawman', security: 'lawman', judge: 'lawman', prosecutor: 'lawman',
    corp: 'exec', banker: 'exec', lawyer: 'exec', accountant: 'exec', insurance: 'exec', politician: 'exec', diplomat: 'exec', civil: 'exec',
    army: 'solo', fire: 'solo', lifeguard: 'solo', trainer: 'solo',
    dance: 'performer', musician: 'performer', gamer: 'performer',
    busdriver: 'nomad', courier: 'nomad', fisher: 'nomad', farmcoop: 'nomad', riding: 'nomad',
    realtor: 'fixer', bartender: 'fixer',
  };

  // 특기(주 역할만, 심각도 = 등급 / 10이라 10등급에서 이만큼)
  const SKILLS = {
    fixer: [M('econ.priceMul', 0.9), A('street.cut', -0.05)],
    hacker: [A('mind.focus', 0.1), A('street.hack', 0.15)],
    tech: [M('tech.repair', 0.6)],
    medic: [M('body.healRate', 1.3), M('rescue.self', 0.6)],
    media: [A('social.impression', 0.15), A('career.review', 5)],
    lawman: [M('city.mug', 0.5), M('law.heat', 0.85)],
    exec: [A('career.review', 10), A('career.hire', 0.15), A('econ.creditBonus', 40)],
    solo: [A('body.power', 30), M('body.lethal', 0.7)],
    performer: [A('mind.mood', 6), A('social.impression', 0.1), M('street.fame', 1.5)],
    nomad: [M('vehicle.crash', 0.5), M('hustle.drive', 1.3)],
  };

  const RULE = {
    per: 20, // 등급 = √(xp / per)
    max: 10,
    swap: 1.15, // 다른 역할이 이만큼 많아야 주 역할이 바뀐다
    // 거리 일 경험
    xp: {
      fightWin: 3, fightLoss: 1, specops: 6, heist: 6, fled: 3, squad: 4,
      street: { parcel: 2, find: 3, guard: 3, retrieve: 4, datajack: 8, sabotage: 6, escort: 6, extract: 10 },
      streetRole: { parcel: 'nomad', find: 'media', guard: 'solo', retrieve: 'solo', datajack: 'hacker', sabotage: 'tech', escort: 'solo', extract: 'solo' },
      streetFixer: 1, // 일감 하나마다 해결사에도
      crew: { strip: 'tech', collect: 'solo', enforce: 'solo', courier: 'nomad', deal: 'fixer', smuggle: 'nomad', lookout: 'nomad', burglary: 'tech', torch: 'tech' },
      crewXp: 3,
      gang: { jaw: 'solo', tide: 'nomad', hearth: 'lawman' }, // 패거리 일 돕기(잡히지 않은 것)
      gangXp: 3,
      lent: 3, favor: 4, opened: 8, port: 6, crafted: 3, patched: 1, chopped: 4, stole: 3,
      net: 2, // 넷 침입에서 방벽 한 겹 뚫을 때마다 해커
      nomad: { fix: ['tech', 3], smuggle: ['nomad', 4], convoy: ['solo', 4], road: ['nomad', 15] },
      aid: 2, saved: 8, alone: 3, promoted: 8, snitched: 3, held: 2, deliver: 2, escaped: 4,
      stage: { busk: 1, mic: 2, gig: 4, protest: 4 }, // 공연(무대 질만큼 더) → 공연가
      race: { win: 5, lose: 2 }, // 거리 경주(단속 빼고) → 떠돌이
      scrap: { found: 1, built: 3, failed: 1 }, // 고철장 뒤지기·재조립 → 기술자
      hunt: { caught: 2, tracked: 1 }, // 현상금 사냥: 잡으면 단계 × 2 단속관·단계 × 1 용병, 수소문 한 번 단속관 1
      ripper: { stitch: 1, chip: 2, repair: 3, install: 4, wound: 4 }, // 내 시술소 수술(성공) → 의료기술자, 개조를 만지면 기술자 1
    },
  };

  for (const r of ROLES) LU.conditions.define({ id: 'role_' + r, effects: SKILLS[r] });

  const st = () => LU.state.sys('role');
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  function fresh() {
    const xp = {};
    for (const r of ROLES) xp[r] = 0;
    return { xp, main: null, since: null, log: [] };
  }

  function rankOf(r) {
    const s = st();
    if (!s) return 0;
    return clamp(Math.floor(Math.sqrt((s.xp[r] || 0) / RULE.per)), 0, RULE.max);
  }
  /** 다음 등급까지 남은 경험 */
  function nextAt(r) {
    const k = rankOf(r);
    return k >= RULE.max ? null : (k + 1) * (k + 1) * RULE.per;
  }
  function main() {
    const s = st();
    return s ? s.main : null;
  }

  function pick() {
    const s = st();
    let best = null;
    for (const r of ROLES) if (rankOf(r) >= 1 && (!best || s.xp[r] > s.xp[best])) best = r;
    if (!best) return s.main;
    if (!s.main || rankOf(s.main) < 1) return best;
    return s.xp[best] > s.xp[s.main] * RULE.swap ? best : s.main;
  }

  function sync() {
    const s = st();
    if (!s) return;
    for (const r of ROLES) {
      const id = 'role_' + r;
      if (r === s.main && rankOf(r) >= 1) {
        const sev = rankOf(r) / RULE.max;
        const c = LU.conditions.get(id);
        if (!c || Math.abs(c.severity - sev) > 1e-9) LU.conditions.apply(id, { severity: sev, src: 'role' });
      } else if (LU.conditions.has(id)) LU.conditions.remove(id);
    }
  }

  /** 경험을 더한다. 등급이 오르거나 주 역할이 바뀌면 알린다 */
  function gain(r, x) {
    const s = st();
    if (!s || !(x > 0) || !ROLES.includes(r)) return;
    if (LU.conditions.has('inLab')) return;
    const before = rankOf(r);
    s.xp[r] = Math.round((s.xp[r] + x) * 10) / 10;
    const after = rankOf(r);
    const was = s.main;
    s.main = pick();
    if (s.main !== was) {
      s.since = LU.state.core().day;
      LU.events.emit('role:changed', { role: s.main, from: was });
      note('role.note.changed', { role: LU.t('role.name.' + s.main), rank: rankOf(s.main), skill: LU.t('role.skill.' + s.main) });
    } else if (after > before && r === s.main) {
      LU.events.emit('role:ranked', { role: r, rank: after });
      note('role.note.ranked', { role: LU.t('role.name.' + r), rank: after });
    }
    sync();
  }

  // 알림은 밤사이 요약으로
  function note(key, vars) {
    const s = st();
    s.log = (s.log || []).concat([{ key, vars }]).slice(-5);
  }

  LU.registerSystem({ id: 'role', init: fresh });

  const safe = (fn) => (e) => {
    try {
      if (st()) fn(e || {});
    } catch (err) {
      console.error('[LU] 역할 경험 처리 실패', err);
    }
  };
  const X = RULE.xp;
  LU.events.on('job:worked', safe((e) => {
    const r = FIELDS[e.field];
    if (r) gain(r, e.hours || 0);
  }));
  LU.events.on('job:promoted', safe((e) => {
    const r = FIELDS[e.field];
    if (r) gain(r, X.promoted);
  }));
  LU.events.on('body:fought', safe((e) => gain('solo', e.win ? X.fightWin : X.fightLoss)));
  LU.events.on('specops:op', safe(() => gain('solo', X.specops)));
  LU.events.on('heist:done', safe(() => {
    gain('solo', X.heist / 2);
    gain('fixer', X.heist / 2);
  }));
  LU.events.on('police:fled', safe(() => gain('nomad', X.fled)));
  // 떠돌이 일가 일: 정비 → 기술자, 밀수 운반(안 잡힘)·길 따라 나가기 → 떠돌이, 호송 → 용병
  LU.events.on('nomad:job', safe((e) => {
    const r = X.nomad[e.kind];
    if (r && !e.caught) gain(r[0], r[1]);
  }));
  LU.events.on('cyber:squad', safe((e) => {
    if (e.caught === false) gain('solo', X.squad);
  }));
  const streetDone = (e) => {
    const r = X.streetRole[e.k];
    if (r) gain(r, X.street[e.k] || 0);
    gain('fixer', X.streetFixer);
  };
  LU.events.on('street:paid', safe(streetDone));
  // 출신 경로가 굴린 어린 시절 경험(첫 정산 한 번)
  LU.events.on('origin:rolled', safe((e) => gain(e.role, e.xp)));
  LU.events.on('street:betrayed', safe(() => gain('fixer', X.streetFixer)));
  LU.events.on('crew:worked', safe((e) => {
    if (!e.caught && X.crew[e.kind]) gain(X.crew[e.kind], X.crewXp);
  }));
  LU.events.on('gang:job', safe((e) => {
    if (!e.caught && X.gang[e.g]) gain(X.gang[e.g], X.gangXp);
  }));
  // 기사·방송 한 건마다 무게 / 5만큼 기자 경험
  LU.events.on('media:published', safe((e) => gain('media', Math.max(1, Math.round((e.w || 0) / 5)))));
  LU.events.on('crew:lent', safe(() => gain('fixer', X.lent)));
  LU.events.on('power:favor', safe(() => gain('fixer', X.favor)));
  LU.events.on('business:opened', safe(() => gain('fixer', X.opened)));
  LU.events.on('cyber:installed', safe((e) => {
    if (e.id === 'port') gain('hacker', X.port);
  }));
  LU.events.on('scrap:found', safe(() => gain('tech', X.scrap.found)));
  LU.events.on('scrap:built', safe((e) => gain('tech', e.ok ? X.scrap.built : X.scrap.failed)));
  LU.events.on('ripper:op', safe((e) => {
    if (!e.ok) return;
    gain('medic', X.ripper[e.kind] || 1);
    if (e.kind === 'install' || e.kind === 'repair') gain('tech', 1);
  }));
  // 등급을 묻는 질의(내 시술소 솜씨)
  LU.events.on('role:rank', (q) => {
    if (q && q.id) q.rank = rankOf(q.id);
  });
  LU.events.on('item:crafted', safe(() => gain('tech', X.crafted)));
  LU.events.on('item:patched', safe(() => gain('tech', X.patched)));
  LU.events.on('vehicle:chopped', safe(() => gain('tech', X.chopped)));
  LU.events.on('vehicle:stole', safe(() => gain('tech', X.stole)));
  LU.events.on('vehicle:escaped', safe(() => gain('nomad', X.escaped)));
  LU.events.on('body:aid', safe((e) => {
    if (e.done) gain('medic', X.aid);
  }));
  LU.events.on('hustle:saved', safe(() => gain('medic', X.saved)));
  LU.events.on('net:done', safe((e) => gain('hacker', X.net * (e.layers || 0))));
  LU.events.on('rescue:alone', safe(() => gain('medic', X.alone)));
  LU.events.on('crew:snitched', safe(() => gain('lawman', X.snitched)));
  LU.events.on('mask:held', safe(() => gain('performer', X.held)));
  LU.events.on('race:done', safe((e) => {
    if (e && !e.raided) gain('nomad', e.won ? X.race.win : X.race.lose);
  }));
  LU.events.on('bounty:caught', safe((e) => {
    gain('lawman', X.hunt.caught * (e.level || 1));
    gain('solo', e.level || 1);
  }));
  LU.events.on('bounty:tracked', safe(() => gain('lawman', X.hunt.tracked)));
  LU.events.on('stage:played', safe((e) => gain('performer', (X.stage[e.kind] || 1) * (0.5 + (e.q || 0)))));
  LU.events.on('hustle:worked', safe((e) => {
    if (e.gig === 'delivery' || e.gig === 'driver') gain('nomad', X.deliver);
  }));

  LU.settle.on('social', (ctx) => {
    const s = st();
    if (!s) return;
    for (const l of s.log || []) ctx.report(l.key, l.vars, 'good');
    s.log = [];
    sync();
  });

  LU.role = { ROLES, FIELDS, SKILLS, RULE, rankOf, nextAt, main, gain, sync };
})(globalThis.LU);
