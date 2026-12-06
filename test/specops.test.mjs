import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod as load, dol, quietHunger, quietCity, quietMask } from './harness.mjs';
const loadMod = () => quietMask(quietHunger(quietCity(load())));

const BASE = 'LU Base';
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
  if (opts.army !== false) {
    LU.specops.st().army = true;
    LU.conditions.apply('pos_army', { severity: (opts.rank == null ? 2 : opts.rank) / 18, src: 'career' });
  }
  LU.body.addMastery(0);
  LU.state.sys('body').train.m = opts.mastery == null ? 60 : opts.mastery;
  return { ctx, LU, V };
}
/** h시간 흘리고(정산 포함) 몸 상태를 쉬게 둔다 */
function pass(ctx, h) {
  const V = ctx.State.variables;
  hour += h;
  Object.assign(V, dol(hour, 0), { hunger: 0, thirst: 0, tiredness: 0, stress: 0, pain: 0 });
  ctx.LU.clock.tick(V);
  return V;
}
const rows = (LU, V) => LU.actions.available(BASE, V).filter((a) => /^specops/.test(a.id || '') || /^specops/.test(a.label));
const seq = (...xs) => {
  let i = 0;
  return () => (i < xs.length ? xs[i++] : xs[xs.length - 1]);
};

test('특수부대 지원: 군인 일병부터, 힘·체력 문턱. 군인이 아니면 줄이 없다', () => {
  let { LU, V } = setup(null, { army: false });
  assert.equal(rows(LU, V).length, 0);
  ({ LU, V } = setup(null, { rank: 0 }));
  LU.specops.st().army = true;
  assert.equal(rows(LU, V)[0].disabled, 'specops.why.rank');
  ({ LU, V } = setup(null, { mastery: 0 }));
  const r = rows(LU, V)[0];
  assert.equal(r.disabled, 'specops.why.power');
  assert.deepEqual({ ...r.disabledVars }, { have: 95, need: LU.specops.RULE.need.power });
  ({ LU, V } = setup({ athletics: 400 }));
  assert.equal(rows(LU, V)[0].disabled, 'specops.why.athletics');
  ({ LU, V } = setup());
  const ok = rows(LU, V)[0];
  assert.equal(ok.id, 'specopsApply');
  assert.equal(ok.disabled, undefined);
  assert.equal(ok.to, 'LU Scene');
  assert.equal(ok.minutes, 3 * 1440);
  assert.ok(ok.vars.pct > 5 && ok.vars.pct < 95, String(ok.vars.pct));
});

test('선발 과정: 붙으면 교육생, 떨어지면 90일 뒤. 어느 쪽이든 피로가 꽉 차고 그 사흘은 부대 근무로 친다', () => {
  let { ctx, LU, V } = setup();
  // 군인 직업이 있다고 치고 근무 면제가 적히는지 본다
  LU.state.sys('career').job = { field: 'army', worked: [] };
  LU.specops.rand = () => 0.999;
  LU.actions.run('specopsApply', null, V);
  assert.equal(LU.specops.st().tier, null);
  assert.equal(V.tiredness, LU.game.max('tiredness', V));
  assert.ok(V.trauma > 0);
  assert.equal(LU.state.sys('career').job.worked.length, 4, '오늘부터 사흘 뒤까지');
  assert.ok(LU.conditions.has('fieldRations'));
  assert.match(LU.law.sceneText(), /선발|교관/);
  pass(ctx, 1);
  assert.equal(rows(LU, ctx.State.variables)[0].disabled, 'specops.why.retry');

  ({ ctx, LU, V } = setup());
  LU.specops.rand = () => 0;
  LU.body.RING.hurt.win = 0;
  LU.specops.RULE.select.hurt = 0;
  LU.actions.run('specopsApply', null, V);
  assert.equal(LU.specops.st().tier, 0);
  assert.ok(LU.conditions.has('specops'));
  // 전투식량: 사흘 지나면 풀린다
  pass(ctx, 72 + 2);
  assert.ok(!LU.conditions.has('fieldRations'));
});

function member(tier = 1) {
  const s = setup();
  const S = s.LU.specops.st();
  Object.assign(S, { tier, since: s.LU.state.core().day, drills: 6, ready: 80, nextCall: null, paid: s.LU.state.core().day });
  s.LU.specops.sync();
  return s;
}

test('교육생: 기한 안에 훈련을 여섯 번 마치면 팀원, 하루 한 번만. 못 마치면 돌려보낸다', () => {
  const { ctx, LU, V } = member(0);
  const S = LU.specops.st();
  S.drills = 0;
  LU.body.TRAIN.drill.risk = 0;
  for (let i = 0; i < 6; i++) {
    const d = rows(LU, ctx.State.variables).find((a) => a.id === 'specopsDrill');
    assert.equal(d.disabled, undefined, '훈련 ' + i);
    const r = LU.actions.run('specopsDrill', null, ctx.State.variables);
    assert.ok(r, '훈련 ' + i);
    if (i < 5) {
      assert.equal(rows(LU, ctx.State.variables).find((a) => a.id === 'specopsDrill').disabled, 'specops.why.drilled');
      pass(ctx, 24);
    } else assert.equal(r.key, 'specops.done.course');
  }
  assert.equal(S.tier, 1);
  assert.ok(LU.body.power(V) > 160, '훈련으로 숙련이 오른다');

  const b = member(0);
  b.LU.specops.st().drills = 2;
  pass(b.ctx, 24 * 43);
  assert.equal(b.LU.specops.st().tier, null);
  assert.equal(b.LU.specops.st().outWhy, 'course');
});

test('작전: 호출이 오고 이틀 안에 기지로. 성공하면 수당·등급, 전투 스트레스가 쌓이고 밤마다 악몽', () => {
  const { ctx, LU, V } = member(1);
  const S = LU.specops.st();
  S.nextCall = LU.state.core().day + 1;
  LU.specops.rand = () => 0.5;
  pass(ctx, 24);
  assert.ok(S.call, '호출');
  const go = rows(LU, ctx.State.variables).find((a) => a.id === 'specopsOp');
  assert.ok(go && go.to === 'LU Scene' && go.minutes === LU.specops.OPS[S.call.k].hours * 60);
  // 첫 굴림 = 성공, 나머지(부상·동료·민간인·치명상)는 비켜 간다
  LU.specops.rand = seq(0, 0.999);
  S.wins = 3;
  const money0 = ctx.State.variables.money;
  LU.actions.run('specopsOp', null, ctx.State.variables);
  assert.equal(S.call, null);
  assert.equal(S.wins, 4);
  assert.equal(S.tier, 2, '성공 네 번이면 선임 팀원');
  assert.ok(ctx.State.variables.money > money0, '작전 수당');
  assert.ok(LU.conditions.has('combatStress'));
  assert.ok(S.nextCall > LU.state.core().day);
  const sev = LU.conditions.get('combatStress').severity;
  pass(ctx, 24 * 30);
  const after = LU.conditions.get('combatStress');
  assert.ok(after && after.severity < sev, '천천히 빠진다');
});

test('호출을 놓치거나 훈련을 오래 쉬면 빠지고, 군인을 그만두면 같이 빠진다', () => {
  let { ctx, LU } = member(1);
  let S = LU.specops.st();
  S.call = { k: 'raid', due: LU.state.core().day + 2 };
  S.nextCall = 9999;
  pass(ctx, 24 * 3);
  assert.equal(S.tier, null);
  assert.equal(S.outWhy, 'missed');
  assert.ok(!LU.conditions.has('specops'));

  ({ ctx, LU } = member(1));
  S = LU.specops.st();
  S.nextCall = 9999;
  pass(ctx, 24 * 40);
  assert.equal(S.outWhy, 'ready');

  ({ ctx, LU } = member(1));
  S = LU.specops.st();
  S.nextCall = 9999;
  LU.events.emit('job:quit', { field: 'army' });
  LU.conditions.remove('pos_army');
  pass(ctx, 24);
  assert.equal(S.outWhy, 'army');
});

test('치명상: 보통 몸은 의병 제대와 위로금, 죽지 않는 몸은 죽었다 깨어나고 팀이 보고하면 정체가 드러난다', () => {
  let { ctx, LU, V } = member(1);
  let S = LU.specops.st();
  S.call = { k: 'rescue', due: LU.state.core().day + 2 };
  // 성공 굴림 실패(0.999), 부상·사람 죽임·동료·민간인 비켜 감, 치명상 굴림만 0
  LU.specops.rand = seq(0.999, 0.999, 0.999, 0.999, 0);
  LU.actions.run('specopsOp', null, V);
  assert.equal(S.tier, null);
  assert.equal(S.outWhy, 'wounded');
  assert.ok(LU.conditions.all().some((c) => c.id === 'injury' || /fracture/.test(c.part || '') || /fracture/.test(c.id)) || LU.mod.value('body.labour', 1) < 1, '크게 다쳤다');
  assert.match(LU.law.sceneText(), /의병 제대/);

  ({ ctx, LU, V } = member(1));
  S = LU.specops.st();
  S.call = { k: 'rescue', due: LU.state.core().day + 2 };
  LU.conditions.apply('undying', { severity: 1, src: 'undying' });
  LU.state.sys('undying').undying = true;
  const got = [];
  LU.events.on('identity:outed', (e) => got.push(e.why));
  LU.events.on('undying:revived', (e) => got.push(e.cause));
  LU.specops.rand = seq(0.999, 0.999, 0.999, 0.999, 0, 0);
  LU.actions.run('specopsOp', null, V);
  assert.deepEqual(got.sort(), ['combat', 'specops']);
  assert.equal(S.outWhy, 'seen');
});

test('나가기: 이름표를 반납하면 1년 동안 다시 지원 못 한다', () => {
  const { LU, V } = member(2);
  const r = LU.actions.run('specopsQuit', null, V);
  assert.equal(r.key, 'specops.done.quit');
  assert.equal(LU.specops.st().tier, null);
  assert.equal(rows(LU, V)[0].disabled, 'specops.why.retry');
});
