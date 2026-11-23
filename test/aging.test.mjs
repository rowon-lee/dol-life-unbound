import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, START, quietCity, quietMask } from './harness.mjs';

const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
const START_DAY = Math.floor(START / 86400);

function goto(ctx, d, hh = 12, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol((d - START_DAY) * 24 + hh - 7, V.sleepStat || 0), { hunger: 0, thirst: 0, tiredness: 0, stress: 0 }, extra || {});
  ctx.LU.clock.tick(V);
  ctx.LU.events.emit('passage:end', V);
  return V;
}
const lines = (ctx) => ctx.LU.state.core().summary.lines.map((l) => l.key);
function withRng(LU, v, fn) {
  const r = LU.rng.random;
  LU.rng.random = () => v;
  try {
    return fn();
  } finally {
    LU.rng.random = r;
  }
}
const sev = (LU, id) => (LU.conditions.get(id) ? LU.conditions.get(id).severity : 0);

/** 졸업시켜 나이가 흐르게 하고, 사람들의 삶(죽음·이사)과 도시 사건은 멈춘다 */
function graduate(ctx) {
  const { LU } = ctx;
  quietCity(ctx);
  quietMask(ctx);
  for (const k of Object.keys(LU.npc.LIFE)) if (typeof LU.npc.LIFE[k] === 'number' && k !== 'callAt') LU.npc.LIFE[k] = 0;
  LU.npc.LIFE.callAt = 1000;
  goto(ctx, START_DAY + 1);
  goto(ctx, LU.school.lastSchoolDay(2023) + 1, 8);
  assert.equal(LU.state.sys('life').flowing, true);
  return ctx;
}
/** 나이를 바로 정하고 상태를 맞춘다 */
function setAge(ctx, age) {
  const { LU } = ctx;
  LU.state.sys('life').age = age;
  LU.life.refresh();
  LU.life.aging.sync();
}

test('학생인 동안은 속도 서류도 18살: 쇠퇴도 의심도 없다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  goto(ctx, START_DAY + 1);
  goto(ctx, START_DAY + 200);
  assert.equal(LU.conditions.all().some((c) => c.id.startsWith('old_')), false);
  assert.equal(LU.conditions.has('ageDoubt'), false);
  assert.equal(LU.life.aging.doubtOf(18), 0);
});

test('속 나이: 부위마다 굴린 시작 나이부터 나이에 비례해 늙고, 줄지 않는다. 빨리감기에도 같은 값', () => {
  const ctx = graduate(loadMod());
  const { LU } = ctx;
  const A = LU.life.aging;
  const on = A.onsets();
  for (const k of A.PARTS) assert.ok(on[k] >= A.OLD[k].onset[0] && on[k] <= A.OLD[k].onset[1], k);
  // 30년을 한 번에
  goto(ctx, LU.clock.dayOf(2053, 9, 4), 12);
  const L = LU.state.sys('life');
  assert.equal(L.age, 49); // 2023~2053 생일 31번
  for (const k of A.PARTS) {
    const want = Math.max(0, Math.min(1, (49 - on[k]) / A.OLD[k].span));
    if (want >= A.RULE.showAt) assert.ok(Math.abs(sev(LU, 'old_' + k) - want) < 1e-3, k);
    else assert.equal(LU.conditions.has('old_' + k), false, k);
  }
  // 30대에 시작하는 회복력은 반드시 늙었다
  assert.ok(LU.conditions.has('old_heal'));
  assert.ok(LU.mod.value('body.healRate', 1) < 1);
  // 처음 드러난 부위는 요약에 한 번
  assert.ok(lines(ctx).includes('life.old.heal.0') || lines(ctx).includes('life.old.heal.1'));
  goto(ctx, LU.clock.dayOf(2053, 9, 5), 12);
  assert.equal(lines(ctx).some((k) => k.startsWith('life.old.heal')), false);
  // 80살: 몸 쓰는 일은 막힐 만큼(관절·심장)
  goto(ctx, LU.clock.dayOf(2084, 9, 4), 12);
  assert.equal(L.age, 80);
  assert.ok(LU.mod.value('body.labour', 1) < 0.5);
  // 생활 창: 겉은 스무 살, 속은 80살
  const html = LU.panel.html(ctx.State.variables);
  assert.ok(html.indexOf('겉은 스무 살이지만 속은 80살 몸이다') > 0);
  assert.ok(html.indexOf('서류에는 80살로 적혀 있다') > 0);
});

test('죽지 않는 몸이 되면 속 나이가 그 나이에서 멈춘다', () => {
  const ctx = graduate(loadMod());
  const { LU } = ctx;
  setAge(ctx, 45);
  LU.conditions.apply('undying', { severity: 1, src: 'undying' });
  LU.life.aging.sync();
  assert.equal(LU.state.sys('life').stopAt, 45);
  const before = LU.life.aging.PARTS.map((k) => sev(LU, 'old_' + k));
  setAge(ctx, 90);
  same(LU.life.aging.PARTS.map((k) => sev(LU, 'old_' + k)), before);
  assert.equal(LU.life.aging.innerAge(), 45);
  assert.ok(LU.panel.html(ctx.State.variables).indexOf('죽지 않는 몸이 된 45살에서 속 나이도 멈췄을 뿐') > 0);
  // 서류 의심은 진짜 서류 나이(90)를 따른다
  assert.equal(sev(LU, 'ageDoubt'), 1);
});

test('서류와 얼굴: 벌어질수록 의심, 채용·신용·인상·단속이 깎인다. 위조 서류의 젊은 나이는 의심을 지운다', () => {
  const ctx = graduate(loadMod());
  const { LU } = ctx;
  setAge(ctx, 31);
  assert.equal(LU.conditions.has('ageDoubt'), false); // 서른하나는 동안으로 넘어간다
  setAge(ctx, 51);
  assert.ok(Math.abs(sev(LU, 'ageDoubt') - (51 - 20 - 12) / 38) < 1e-3);
  assert.ok(LU.mod.value('career.hire', 0) < -0.1);
  assert.ok(LU.mod.value('law.heat', 1) > 1.1);
  assert.ok(LU.mod.value('econ.creditBonus', 600) < 600);
  assert.ok(LU.panel.html(ctx.State.variables).indexOf('얼굴은 20살 언저리에서 멈췄고') > 0);
  // 신분 시스템의 서류 나이(paperAge)가 보정치 life.age를 깎으면 의심도 사라진다. 진짜 나이는 그대로
  LU.conditions.apply('paperAge', { severity: 30 / LU.identity.RULE.ageCap, src: 'identity' });
  LU.life.aging.sync();
  assert.equal(Math.round(LU.mod.value('life.age', 0)), 21);
  assert.equal(Math.round(LU.mod.value('life.realAge', 0)), 51);
  assert.equal(LU.conditions.has('ageDoubt'), false);
});

test('서류를 내미는 자리마다 다시 확인당한다: 입사·계좌는 수수료, 거리 검문은 정산 때, 신분 시스템도 한 번 더 본다', () => {
  const ctx = graduate(loadMod());
  const { LU } = ctx;
  const V = goto(ctx, LU.clock.dayOf(2024, 1, 10), 12, { money: 100000 });
  setAge(ctx, 70);
  const seen = [];
  LU.events.on('life:doubted', (e) => seen.push(e.where));
  withRng(LU, 0, () => LU.events.emit('job:hired', { field: 'retail', rank: 0 }));
  assert.ok(V.money < 100000);
  withRng(LU, 0, () => LU.events.emit('bank:opened', {}));
  withRng(LU, 0, () => LU.events.emit('med:hospitalized', {}));
  same(seen, ['hire', 'bank', 'hospital']);
  assert.equal(LU.state.sys('life').doubts, 3);
  // 돈이 없으면 수수료를 못 내고 칸이 빈 채로 남는다
  V.money = 0;
  withRng(LU, 0, () => LU.events.emit('job:hired', { field: 'retail', rank: 0 }));
  // 거리 신원 확인(정산)
  withRng(LU, 0, () => goto(ctx, LU.clock.dayOf(2024, 1, 11), 8));
  const ls = lines(ctx);
  for (const k of ['life.doubt.hire', 'life.doubt.bank', 'life.doubt.hospital', 'life.doubt.hire.broke', 'life.doubt.police']) assert.ok(ls.includes(k), k);
  // 기분이 기억한다
  assert.ok(LU.mind.target(V).parts.some((p) => p.key === 'mood.why.life.doubted'));
});

test('몸 쓰는 일: 젊어 보인다는 이유로 무거운 짐 → 피로·고통. 사무직이나 늙지 않은 몸이면 없다', () => {
  const ctx = graduate(loadMod());
  const { LU } = ctx;
  const V = goto(ctx, LU.clock.dayOf(2024, 1, 10), 12);
  setAge(ctx, 25);
  V.tiredness = 0;
  V.pain = 0;
  withRng(LU, 0, () => LU.events.emit('job:worked', { field: 'labour', hours: 6, risk: 0.02, kinds: ['sprain'] }));
  assert.equal(V.tiredness, 0);
  setAge(ctx, 85);
  V.pain = 0;
  withRng(LU, 0, () => LU.events.emit('job:worked', { field: 'office', hours: 6, risk: 0, kinds: null }));
  assert.equal(V.tiredness, 0);
  withRng(LU, 0, () => LU.events.emit('job:worked', { field: 'labour', hours: 6, risk: 0.02, kinds: ['sprain'] }));
  assert.equal(V.tiredness, LU.life.aging.RULE.strainTired);
  assert.equal(V.pain, LU.life.aging.RULE.strainPain);
  goto(ctx, LU.clock.dayOf(2024, 1, 11), 8);
  assert.ok(lines(ctx).some((k) => k.startsWith('life.strain.')));
});

test('가면이 속 나이를 티로 읽는다: 관절은 통증, 심장은 피로, 회복력은 병색', () => {
  const ctx = graduate(loadMod());
  const { LU } = ctx;
  const V = goto(ctx, LU.clock.dayOf(2024, 1, 10), 12);
  Object.assign(V, { tiredness: 0, pain: 0, stress: 0 });
  const t0 = LU.mask.read(V).tells;
  setAge(ctx, 95);
  const t1 = LU.mask.read(V).tells;
  assert.ok(t1.pain.raw > t0.pain.raw);
  assert.ok(t1.sick.raw > t0.sick.raw);
  // 피로는 탈진(exhausted)이 이미 꽉 채우고 있으니 걷어 내고 본다
  LU.conditions.remove('exhausted');
  assert.ok(LU.mask.read(V).tells.tired.raw >= 0.5);
});

test('사람들은 늙는다: 동년배의 죽음, 늙어 가는 친구, 얼굴을 알아챔, 혼자 늙는 배우자', () => {
  const ctx = graduate(loadMod());
  const { LU } = ctx;
  const S = LU.social;
  const s = LU.state.sys('social');
  let d = LU.clock.dayOf(2060, 1, 10);
  goto(ctx, d - 1, 12);
  setAge(ctx, 62);
  const born = (age) => d - Math.round(age * 365.2425) - 30;
  const friend = S.create({ src: 'street', bond: 40, age: [60, 60] });
  friend.born = born(66);
  friend.met = d - 20 * 365;
  friend.t = 'loyal'; // 성격이 중독(addict) 같은 것이면 죽을 확률이 커져 아래 굴림 0.0001에도 죽는다
  const spouse = S.create({ src: 'street', bond: 90, age: [50, 50], rel: 'spouse' });
  spouse.born = born(52);
  spouse.met = d - 2 * 365;
  spouse.t = 'loyal';
  const dead = S.create({ src: 'street', bond: 30, age: [50, 50] });
  dead.born = born(57);
  dead.met = d - 3 * 365;
  dead.gone = 'dead';
  dead.goneDay = d;
  const bond0 = { friend: friend.bond, spouse: spouse.bond };
  // 0.0001: 알아챌 확률(하루 0.06%)보다 작고 죽을 확률(66살 하루 0.007%)보다 크다
  withRng(LU, 0.0001, () => goto(ctx, d, 8));
  const ls = lines(ctx);
  for (const k of ['soc.report.peerDied', 'soc.report.peerOld', 'soc.report.noticed', 'soc.report.mirror.spouse']) assert.ok(ls.includes(k), k);
  assert.ok(friend.noticed && friend.oldSeen && dead.peer && spouse.mirror);
  assert.ok(friend.bond < bond0.friend);
  assert.ok(spouse.mirrorAcc > 0); // 하루치는 모아 둔다
  const mood = LU.mind.target(ctx.State.variables).parts.map((p) => p.key);
  for (const k of ['social.peerDied', 'social.noticed', 'social.mirror']) assert.ok(mood.includes('mood.why.' + k), k);
  assert.equal(LU.state.sys('life').peers, 1);
  assert.ok(LU.panel.html(ctx.State.variables).indexOf('1명이 먼저 죽었다') > 0);
  // 한 번만 알린다. 배우자는 해마다 계속 멀어진다
  const b1 = spouse.bond;
  spouse.seen = LU.clock.now() + 365 * 1440; // 연락이 끊겨 시드는 몫은 빼고 본다
  withRng(LU, 0.99, () => goto(ctx, d + 365, 8));
  const ls2 = lines(ctx);
  for (const k of ['soc.report.peerDied', 'soc.report.peerOld', 'soc.report.noticed', 'soc.report.mirror.spouse']) assert.equal(ls2.includes(k), false, k);
  assert.ok(spouse.bond < b1);
  assert.ok(s.people.includes(spouse));
});

test('정년 압박: 5년 전부터 면담 점수가 깎이고, 서류 나이가 많으면 채용이 깎인다', () => {
  const ctx = graduate(loadMod());
  const { LU } = ctx;
  const V = goto(ctx, LU.clock.dayOf(2024, 1, 10), 12);
  setAge(ctx, 40);
  LU.conditions.remove('ageDoubt'); // 의심(career.hire)과 따로 본다
  const young = LU.career.hireChance('retail', V);
  setAge(ctx, 60);
  LU.conditions.remove('ageDoubt');
  const old = LU.career.hireChance('writer', V);
  assert.ok(Math.abs(young - old - LU.career.RULE.ageBiasPer * 15) < 1e-9 || old === 0.05);
  // 회사원(정년 60) 57살: 평가 때 명예퇴직 권유
  setAge(ctx, 57);
  const c = LU.state.sys('career');
  const d = LU.state.core().day;
  const since = d + 1 - 28 * 15; // 내일이 15번째 평가일
  c.job = { field: 'retail', rank: 2, since, rankSince: since, probation: since + 14, probationDone: true, shifts: 0, rankShifts: 0, perf: 70, warnings: 0, streak: 0, owed: 0, worked: [], perkDay: null, checked: d, paidUntil: d, reviews: 14, period: { n: 1, score: 85, late: 0, missed: 0 }, grade: null, dRun: 0, step: 0, waited: 0 };
  goto(ctx, d + 1, 8);
  assert.ok(lines(ctx).includes('job.retirePush'), lines(ctx).join());
  // 점수 85(A)였지만 정년 3년 전이라 4 + 3 × 2 = 10점 깎여 B
  assert.equal(c.job.grade, 'B');
});

test('옛 세이브(스키마 18)는 나이 들기 칸이 채워진다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  goto(ctx, START_DAY + 1);
  const lu = ctx.State.variables.lu;
  const L = lu.sys.life;
  for (const k of ['onset', 'oldSeen', 'stopAt', 'doubts', 'peers', 'log']) delete L[k];
  lu.schema = 18;
  LU.state.ensure();
  assert.equal(lu.schema, LU.state.SCHEMA);
  same([typeof L.onset, typeof L.oldSeen, L.stopAt, L.doubts, L.peers, Array.isArray(L.log)], ['object', 'object', null, 0, 0, true]);
});

test('나이 들기 기억과 문장은 영어·한국어 모두 있다', () => {
  const { LU } = loadMod();
  for (const k of ['life:doubted', 'life:strain', 'life:aged', 'social:peerDied', 'social:noticed', 'social:mirror']) {
    assert.ok(LU.mind.MEMORY[k], k);
    const key = 'mood.why.' + k.replace(':', '.');
    assert.notEqual(LU.t(key), key);
  }
  for (const k of LU.life.aging.PARTS) for (const i of [0, 1]) assert.notEqual(LU.t('life.old.' + k + '.' + i), 'life.old.' + k + '.' + i);
});
