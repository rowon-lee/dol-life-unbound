import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadMod as load, dol, quietHunger, quietCity, quietMask } from './harness.mjs';
const loadMod = () => quietMask(quietHunger(quietCity(load())));
const KO = JSON.parse(readFileSync(new URL('../src/i18n/ko.json', import.meta.url), 'utf8'));

let hour = 0;
// 시작 07:00. 3시간 뒤 10시(훈련장 여는 시각 안)
function setup(extra, opts = {}) {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = ctx.State.variables;
  Object.assign(V, dol(0, 0), { physique: 12000, physiquesize: 12000, physiqueuse: 0, athletics: 900, tiredness: 0, hunger: 0, thirst: 0, hygiene: 0, stress: 0, stressmax: 10000, pain: 0, trauma: 0, traumamax: 5000, money: 0 }, extra || {});
  LU.clock.tick(V);
  hour = 3;
  Object.assign(V, dol(hour, 0));
  LU.clock.tick(V);
  const job = opts.job === undefined ? 'army' : opts.job;
  if (job) {
    LU.specops.st().job = job;
    const top = LU.careerData.JOBS[job].days.length;
    LU.conditions.apply('pos_' + job, { severity: (opts.rank == null ? 2 : opts.rank) / top, src: 'career' });
  }
  LU.body.addMastery(0);
  LU.state.sys('body').train.m = opts.mastery == null ? 60 : opts.mastery;
  return { ctx, LU, V };
}
function pass(ctx, h) {
  const V = ctx.State.variables;
  hour += h;
  Object.assign(V, dol(hour, 0), { hunger: 0, thirst: 0, tiredness: 0, stress: 0, pain: 0 });
  ctx.LU.clock.tick(V);
  return V;
}
const rows = (LU, V, place = 'LU Base') => LU.actions.available(place, V).filter((a) => /^specops/.test(a.id || '') || /^specops/.test(a.label));
const seq = (...xs) => {
  let i = 0;
  return () => (i < xs.length ? xs[i++] : xs[xs.length - 1]);
};
const JOB = { specops: 'army', swat: 'police', rescue: 'fire', sea: 'coastguard', guard: 'security', pmc: null };
function member(unit = 'specops', tier = 1) {
  const s = setup(null, { job: JOB[unit] });
  const S = s.LU.specops.st();
  Object.assign(S, { unit, tier, since: s.LU.state.core().day, drills: 6, ready: 80, nextCall: 9999, paid: s.LU.state.core().day });
  S.best[unit] = tier;
  s.LU.specops.sync();
  return s;
}

test('부대 정의: 여섯 부대, 장소·바탕 직업이 맞고 화면 글자(등급·출동·결과·동료·사고)가 다 있다', () => {
  const { LU } = setup();
  const U = LU.specopsData.UNITS;
  assert.deepEqual(Object.keys(U), ['specops', 'swat', 'rescue', 'sea', 'guard', 'pmc']);
  for (const [u, D] of Object.entries(U)) {
    if (D.job) {
      assert.ok(LU.careerData.JOBS[D.job], u);
      assert.equal(LU.careerData.JOBS[D.job].place, D.place, u + ' 장소 = 바탕 직업 근무지');
    }
    const need = ['specops.unit.' + u, 'specops.place.' + u, 'specops.' + u + '.select', 'specops.' + u + '.mate', 'specops.' + u + '.fatal', 'news.specops.' + u];
    for (let t = 0; t < 5; t++) need.push('specops.' + u + '.tier.' + t);
    if (D.drill) need.push('specops.' + u + '.drill');
    for (const k of Object.keys(D.ops)) need.push('specops.' + u + '.opName.' + k, 'specops.' + u + '.op.' + k + '.win', 'specops.' + u + '.op.' + k + '.fail');
    if (Object.values(D.ops).some((o) => o.civ)) need.push('specops.' + u + '.civ');
    if (D.civLegal) need.push('specops.' + u + '.civLegal', 'law.why.' + D.civLegal.why);
    if (D.opLegal) need.push('specops.' + u + '.opLegal', 'law.why.' + D.opLegal);
    for (const k of Object.keys(D.hurtKinds)) need.push('specops.hurt.' + k);
    for (const k of need) assert.ok(KO[k], k);
  }
});

test('지원: 바탕 직업 minRank부터, 힘·체력 문턱. 직업이 다르면 그 부대 줄은 없다', () => {
  let { LU, V } = setup(null, { job: null });
  assert.equal(rows(LU, V).length, 0);
  ({ LU, V } = setup(null, { rank: 0 }));
  assert.equal(rows(LU, V)[0].disabled, 'specops.why.rank');
  ({ LU, V } = setup(null, { mastery: 0 }));
  const r = rows(LU, V)[0];
  assert.equal(r.disabled, 'specops.why.power');
  assert.deepEqual({ ...r.disabledVars }, { have: 95, need: LU.specopsData.UNITS.specops.need.power });
  ({ LU, V } = setup({ athletics: 400 }));
  assert.equal(rows(LU, V)[0].disabled, 'specops.why.athletics');
  ({ LU, V } = setup());
  const ok = rows(LU, V);
  assert.equal(ok.length, 1, '해군 기지에서는 군인이면 특수임무대만(해양특수구조단은 해양경찰)');
  assert.equal(ok[0].arg, 'specops');
  assert.equal(ok[0].disabled, undefined);
  assert.equal(ok[0].minutes, 3 * 1440);
  ({ LU, V } = setup(null, { job: 'coastguard' }));
  assert.equal(rows(LU, V)[0].arg, 'sea');
  ({ LU, V } = setup(null, { job: 'police' }));
  assert.equal(rows(LU, V, 'Police Station')[0].arg, 'swat');
});

test('선발: 떨어지면 90일 뒤, 붙으면 교육생. 어느 쪽이든 몸이 상하고 그날들은 바탕 직업 근무로 친다', () => {
  let { ctx, LU, V } = setup();
  LU.state.sys('career').job = { field: 'army', worked: [] };
  LU.specops.rand = () => 0.999;
  LU.actions.run('specopsApply', 'specops', V);
  assert.equal(LU.specops.st().tier, null);
  assert.equal(V.tiredness, LU.game.max('tiredness', V));
  assert.ok(V.trauma > 0);
  assert.equal(LU.state.sys('career').job.worked.length, 4, '오늘부터 사흘 뒤까지');
  assert.ok(LU.conditions.has('fieldRations'));
  assert.match(LU.law.sceneText(), /교관/);
  pass(ctx, 1);
  assert.equal(rows(LU, ctx.State.variables)[0].disabled, 'specops.why.retry');

  ({ ctx, LU, V } = setup(null, { job: 'fire' }));
  LU.specops.rand = () => 0;
  LU.specopsData.UNITS.rescue.select.hurt = 0;
  LU.actions.run('specopsApply', 'rescue', V);
  const S = LU.specops.st();
  assert.equal(S.unit, 'rescue');
  assert.equal(S.tier, 0);
  assert.ok(LU.conditions.has('specops'));
  pass(ctx, 48 + 2);
  assert.ok(!LU.conditions.has('fieldRations'), '전투식량은 시험 기간만');
});

test('교육생: 기한 안에 훈련 여섯 번이면 1등급, 하루 한 번. 못 마치면 돌려보낸다', () => {
  const { ctx, LU, V } = member('swat', 0);
  const S = LU.specops.st();
  S.drills = 0;
  LU.body.TRAIN.drill.risk = 0;
  const place = 'Police Station';
  const p0 = LU.body.power(V);
  for (let i = 0; i < 6; i++) {
    const d = rows(LU, ctx.State.variables, place).find((a) => a.id === 'specopsDrill');
    assert.equal(d.disabled, undefined, '훈련 ' + i);
    const r = LU.actions.run('specopsDrill', null, ctx.State.variables);
    assert.ok(r, '훈련 ' + i);
    if (i < 5) {
      assert.equal(rows(LU, ctx.State.variables, place).find((a) => a.id === 'specopsDrill').disabled, 'specops.why.drilled');
      pass(ctx, 24);
    } else assert.equal(r.key, 'specops.done.course');
  }
  assert.equal(S.tier, 1);
  assert.ok(LU.body.power(V) > p0 + 1, '훈련으로 숙련이 오른다');

  const b = member('specops', 0);
  b.LU.specops.st().drills = 2;
  pass(b.ctx, 24 * 43);
  assert.equal(b.LU.specops.st().tier, null);
  assert.equal(b.LU.specops.st().outWhy, 'course');
});

test('출동: 호출이 오고 이틀 안에. 성공하면 수당·등급, 외상 후 스트레스가 쌓였다가 천천히 빠진다', () => {
  const { ctx, LU } = member('specops', 1);
  const S = LU.specops.st();
  S.nextCall = LU.state.core().day + 1;
  LU.specops.rand = () => 0.5;
  pass(ctx, 24);
  assert.ok(S.call, '호출');
  const go = rows(LU, ctx.State.variables).find((a) => a.id === 'specopsOp');
  assert.ok(go && go.to === 'LU Scene' && go.minutes === LU.specopsData.UNITS.specops.ops[S.call.k].hours * 60);
  LU.specops.rand = seq(0, 0.999); // 성공, 나머지는 비켜 간다
  S.wins = 3;
  const money0 = ctx.State.variables.money;
  LU.actions.run('specopsOp', null, ctx.State.variables);
  assert.equal(S.call, null);
  assert.equal(S.wins, 4);
  assert.equal(S.tier, 2, '성공 네 번이면 2등급');
  assert.ok(ctx.State.variables.money > money0, '출동 수당');
  assert.ok(LU.conditions.has('dutyStress'));
  const sev = LU.conditions.get('dutyStress').severity;
  pass(ctx, 24 * 30);
  const after = LU.conditions.get('dutyStress');
  assert.ok(after && after.severity < sev);
});

test('구조대는 죽이지 않고 사람을 구한다', () => {
  const { LU, V } = member('rescue', 1);
  const S = LU.specops.st();
  S.call = { k: 'collapse', due: LU.state.core().day + 2 };
  LU.specops.rand = seq(0, 0.5, 0.999, 0, 0.999); // 성공, 다음 호출, 부상 비켜 감, 구한 수 최소, 나머지 비켜 감
  LU.actions.run('specopsOp', null, V);
  assert.equal(S.kills, 0);
  assert.equal(S.saved, LU.specopsData.UNITS.rescue.ops.collapse.save[0]);
  assert.match(LU.law.sceneText(), /살려서/);
});

test('경찰특공대: 엉뚱한 사람이 다치면 과잉 진압으로 기소되고 가족이 소송을 건다', () => {
  const { LU, V } = member('swat', 1);
  const S = LU.specops.st();
  S.call = { k: 'riot', due: LU.state.core().day + 2 };
  // 실패, 다음 호출, 부상·동료 비켜 감, 민간인 다침, 기소, 나머지 비켜 감
  LU.specops.rand = seq(0.999, 0.5, 0.999, 0.999, 0, 0, 0.999);
  const before = LU.state.sys('law').cases.length;
  LU.actions.run('specopsOp', null, V);
  const cases = LU.state.sys('law').cases.slice(before);
  assert.equal(cases.map((c) => c.type).sort().join(','), 'civil,criminal');
  assert.equal(cases.find((c) => c.type === 'criminal').why, 'elite_force');
  assert.ok(LU.conditions.has('opGuilt'));
});

test('민간 군사 기업: 다른 부대 선임 경력이 있어야 하고, 훈련 없이 바로 계약자. 출동은 여권법으로 걸릴 수 있다', () => {
  const { LU, V } = setup(null, { job: null });
  const lobby = () => LU.actions.available('Office Lobby', V).filter((a) => a.id === 'specopsApply');
  assert.equal(lobby().length, 0, '정예 부대 경력이 없으면 줄도 없다');
  LU.specops.st().best.rescue = 4;
  assert.equal(lobby()[0].disabled, 'specops.why.vet', '구조대 경력은 안 친다');
  LU.specops.st().best.swat = 2;
  LU.state.sys('body').train.m = 120;
  assert.equal(lobby()[0].disabled, undefined);
  LU.specops.rand = () => 0;
  LU.specopsData.UNITS.pmc.select.hurt = 0;
  LU.actions.run('specopsApply', 'pmc', V);
  const S = LU.specops.st();
  assert.equal(S.unit, 'pmc');
  assert.equal(S.tier, 1, '교육생 없이 바로');
  assert.ok(S.nextCall != null);
  S.call = { k: 'convoy', due: LU.state.core().day + 2 };
  // 성공, 다음 호출, 부상·사람 죽임·동료·민간인 비켜 감, 여권법 걸림, 치명상 비켜 감
  LU.specops.rand = seq(0, 0.5, 0.999, 0.999, 0.999, 0.999, 0, 0.999);
  const before = LU.state.sys('law').cases.length;
  LU.actions.run('specopsOp', null, V);
  assert.equal(LU.state.sys('law').cases.slice(before)[0].why, 'elite_merc');
});

test('호출을 놓치거나 훈련을 오래 쉬면 빠지고, 바탕 직업을 그만두면 같이 빠진다', () => {
  let { ctx, LU } = member('specops', 1);
  let S = LU.specops.st();
  S.call = { k: 'raid', due: LU.state.core().day + 2 };
  pass(ctx, 24 * 3);
  assert.equal(S.tier, null);
  assert.equal(S.outWhy, 'missed');
  assert.ok(!LU.conditions.has('specops'));

  ({ ctx, LU } = member('sea', 1));
  S = LU.specops.st();
  pass(ctx, 24 * 40);
  assert.equal(S.outWhy, 'ready');

  ({ ctx, LU } = member('guard', 1));
  S = LU.specops.st();
  LU.events.emit('job:quit', { field: 'security' });
  LU.conditions.remove('pos_security');
  pass(ctx, 24);
  assert.equal(S.outWhy, 'job');
});

test('치명상: 보통 몸은 의병 제대와 위로금, 죽지 않는 몸은 죽었다 깨어나고 팀이 보고하면 정체가 드러난다', () => {
  let { LU, V } = member('specops', 1);
  let S = LU.specops.st();
  S.call = { k: 'rescue', due: LU.state.core().day + 2 };
  LU.specops.rand = seq(0.999, 0.5, 0.999, 0.999, 0.999, 0); // 실패, 다음 호출, 부상·동료·민간인 비켜 감, 치명상만
  const m0 = V.money;
  LU.actions.run('specopsOp', null, V);
  assert.equal(S.tier, null);
  assert.equal(S.outWhy, 'wounded');
  assert.ok(V.money > m0);
  assert.match(LU.law.sceneText(), /위로금/);

  ({ LU, V } = member('sea', 1));
  S = LU.specops.st();
  S.call = { k: 'wreck', due: LU.state.core().day + 2 };
  LU.conditions.apply('undying', { severity: 1, src: 'undying' });
  LU.state.sys('undying').undying = true;
  const got = [];
  LU.events.on('identity:outed', (e) => got.push(e.why));
  LU.events.on('undying:revived', (e) => got.push(e.cause));
  LU.specops.rand = seq(0.999, 0.5, 0.999, 0.999, 0.999, 0, 0);
  LU.actions.run('specopsOp', null, V);
  assert.equal(got.sort().join(','), 'duty,specops');
  assert.equal(S.outWhy, 'seen');
});

test('나가기: 이름표를 반납하면 1년 동안 그 부대에 다시 지원 못 한다', () => {
  const { LU, V } = member('specops', 2);
  const r = LU.actions.run('specopsQuit', null, V);
  assert.equal(r.key, 'specops.done.quit');
  assert.equal(LU.specops.st().tier, null);
  assert.equal(rows(LU, V)[0].disabled, 'specops.why.retry');
});
