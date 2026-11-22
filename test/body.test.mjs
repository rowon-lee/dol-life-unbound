import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol } from './harness.mjs';

const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
// 시작일은 토요일 07:00. at(일, 시) = 시작일부터 며칠째 몇 시 (career.test와 같은 기준)
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;

function game(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), extra || {});
  ctx.LU.clock.tick(V);
  ctx.LU.events.emit('passage:end', V);
  return V;
}
/** 난수를 잠깐 고정 */
function withRng(LU, v, fn) {
  const r = LU.rng.random;
  LU.rng.random = () => v;
  try {
    return fn();
  } finally {
    LU.rng.random = r;
  }
}
const body = (ctx) => ctx.LU.state.sys('body');
/** 배고픔·목마름이 오르지 않게(오래 건너뛰는 시험에서 굶주림이 회복을 늦추지 않도록) */
function noNeeds(ctx) {
  ctx.LU.systems.survival.onTick = () => {};
  return ctx;
}

test('부상은 부위·종류별 상태가 되고, 흐른 시간만큼 한 번에 낫는다', () => {
  const ctx = noNeeds(loadMod());
  const { LU } = ctx;
  game(ctx, 0, { pain: 0 });
  LU.body.injure('bruise', 'armL', { severity: 1 });
  assert.ok(LU.conditions.has('bruise_arm', 'armL'));
  assert.ok(LU.mod.value('body.workPerf', 1) < 1);
  // 타박상은 치료 없이 4일. 5일을 한 번에 건너뛰어도 낫는다(빨리감기)
  game(ctx, 5 * 24);
  assert.equal(body(ctx).injuries.length, 0);
  assert.ok(!LU.conditions.has('bruise_arm'));
  const lines = LU.state.core().summary.lines.map((l) => l.key);
  assert.ok(lines.includes('body.report.healed'));
});

test('골절: 깁스를 하면 56일, 안 하면 훨씬 오래. 다리 골절은 몸 쓰는 일을 막는다', () => {
  const ctx = noNeeds(loadMod());
  const { LU } = ctx;
  game(ctx, 0, { pain: 0 });
  const inj = LU.body.injure('fracture', 'legR', { severity: 1 });
  assert.ok(LU.mod.value('body.labour', 1) < 0.5);
  assert.ok(LU.mod.value('body.moveEfficiency', 1) < 0.5);
  assert.equal(LU.body.daysLeft(inj), Math.ceil(56 / 0.45));
  inj.care = 'cast';
  assert.equal(LU.body.daysLeft(inj), 56);
  // 30일 뒤면 반쯤 붙어서 다시 몸 쓰는 일을 할 수 있다
  game(ctx, 30 * 24);
  assert.ok(LU.mod.value('body.labour', 1) >= 0.5);
  assert.equal(body(ctx).injuries.length, 1);
  game(ctx, 57 * 24);
  assert.equal(body(ctx).injuries.length, 0);
});

test('자는 동안은 1.5배, 굶주리면 절반 속도로 낫는다', () => {
  const heal = (extra, sleep) => {
    const ctx = loadMod();
    const { LU } = ctx;
    game(ctx, 0, Object.assign({ pain: 0, sleepStat: 0 }, extra));
    const inj = LU.body.injure('sprain', 'legL', { severity: 1 });
    const before = inj.left;
    game(ctx, 8, sleep ? { sleepStat: 8 } : {});
    return before - inj.left;
  };
  assert.equal(heal({}, false), 480);
  assert.equal(heal({}, true), 720);
  assert.equal(heal({ hunger: 2000 }, false), 240);
});

test('부상은 원본 고통에 바닥을 둔다. 진통제는 바닥을 낮추고, 소프트 모드는 건드리지 않는다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, 0, { pain: 0 });
  LU.body.injure('fracture', 'armL', { severity: 1 });
  V = game(ctx, 1, { pain: 0 });
  assert.equal(V.pain, 24);
  LU.conditions.apply('painkiller', { severity: 1, until: LU.clock.now() + 360 });
  V = game(ctx, 1.5, { pain: 0 });
  assert.equal(V.pain, Math.round(24 * 0.3));
  // 6시간 뒤 약 기운이 빠진다
  V = game(ctx, 8, { pain: 0 });
  assert.ok(!LU.conditions.has('painkiller'));
  assert.ok(V.pain > 20);
  // 깁스를 하면 바닥이 절반
  LU.state.sys('body').injuries[0].care = 'cast';
  V = game(ctx, 8.5, { pain: 0 });
  assert.ok(V.pain >= 11 && V.pain <= 12);
  V = game(ctx, 9, { pain: 0, gamemode: 'soft' });
  assert.equal(V.pain, 0);
});

test('원본 고통이 확 오르면 확률로 다친다. 전투 중에는 모았다가 끝날 때 한 번', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  game(ctx, 0, { pain: 0 });
  // 조금 아픈 것(10)은 부상 판정 없음
  withRng(LU, 0, () => game(ctx, 0.1, { pain: 10 }));
  assert.equal(body(ctx).injuries.length, 0);
  // 전투: 턴마다 고통이 올라도 전투 중에는 판정하지 않는다
  withRng(LU, 0, () => {
    game(ctx, 0.2, { pain: 40, combat: 1 });
    game(ctx, 0.3, { pain: 90, combat: 1 });
  });
  assert.equal(body(ctx).injuries.length, 0);
  assert.ok(body(ctx).combatPain >= 80);
  withRng(LU, 0, () => game(ctx, 0.4, { pain: 90, combat: 0 }));
  assert.equal(body(ctx).injuries.length, 1);
  assert.equal(body(ctx).combatPain, 0);
  // 다친 직후 화면에 한 줄 알림(한 번만)
  assert.equal(LU.body.takeNotes(ctx.State.variables).length, 1);
  assert.equal(LU.body.takeNotes(ctx.State.variables).length, 0);
});

test('몸 쓰는 일을 하면 다칠 수 있고, 탈진하면 확률이 두 배', () => {
  const { LU } = loadMod();
  LU.state.ensure();
  const risk = LU.careerData.RISK.army;
  assert.ok(risk.rate > 0);
  // 확률 = 1 - exp(-rate * 시간). 난수가 그보다 작으면 다친다
  const p = 1 - Math.exp(-risk.rate * 8);
  assert.equal(withRng(LU, p + 0.001, () => LU.body.rollFromWork({ risk: risk.rate, kinds: risk.kinds, hours: 8 })), null);
  LU.conditions.apply('exhausted', { severity: 1 });
  assert.ok(withRng(LU, p + 0.001, () => LU.body.rollFromWork({ risk: risk.rate, kinds: risk.kinds, hours: 8 })));
  assert.equal(LU.body.rollFromWork({ risk: 0, kinds: null, hours: 8 }), null);
});

test('직업: 다리가 부러지면 몸 쓰는 근무는 막히고, 사무직은 일할 수 있지만 솜씨가 깎인다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, at(2, 10), { money: 0, tiredness: 0, stress: 0, stressmax: 10000 });
  const s = LU.state.sys('career');
  s.job = null;
  withRng(LU, 0.01, () => LU.actions.run('jobApply', 'docks', V));
  assert.equal(s.job.field, 'docks');
  LU.body.injure('fracture', 'legL', { severity: 1 });
  // 부두 근무 시간: 월 17~21시 (요일 2)
  const V2 = game(ctx, at(2, 17), {});
  const w = LU.actions.available('Docks', V2).find((a) => a.id === 'jobWork');
  assert.equal(w.disabled, 'job.injured');
  assert.equal(LU.actions.run('jobWork', null, V2), null);
  // 사무직이면 근무 가능
  s.job = null;
  withRng(LU, 0.01, () => LU.actions.run('jobApply', 'insurance', V2));
  assert.equal(s.job.field, 'insurance');
  assert.ok(LU.mod.value('body.workPerf', 1) < 1);
});

test('체온: 추우면 배고픔이 빨리 오르고 감기 걸리기 쉽다, 더우면 목마름·땀', () => {
  const rise = (bodyT, key) => {
    const ctx = loadMod();
    const { LU } = ctx;
    game(ctx, 0, { hunger: 0, thirst: 0, hygiene: 0, luWeather: { name: 'clear', air: 10, body: bodyT } });
    game(ctx, 0.01);
    const V = ctx.State.variables;
    const b = V[key];
    game(ctx, 2.01);
    return { d: V[key] - b, LU };
  };
  const normal = rise(37, 'hunger');
  const cold = rise(35, 'hunger');
  assert.equal(normal.d, 160);
  assert.ok(cold.d > normal.d * 1.1);
  assert.ok(cold.LU.conditions.has('chilled'));
  assert.ok(cold.LU.mod.value('body.illness', 1) > 2);
  const hot = rise(38.8, 'thirst');
  assert.ok(hot.LU.conditions.has('warm'));
  assert.ok(hot.d > 220 * 1.3);
  assert.ok(hot.LU.mod.value('need.hygieneRate', 1) > 1.5);
});

test('감기: 걸리면 며칠 앓고, 감기약은 빨리 낫게, 나은 뒤 2주는 다시 안 걸린다', () => {
  const ctx = noNeeds(loadMod());
  const { LU } = ctx;
  game(ctx, 0, { luWeather: { name: 'clear', air: 0, body: 34 } });
  withRng(LU, 0, () => game(ctx, 1));
  assert.ok(LU.conditions.has('flu'));
  assert.ok(LU.mod.value('mind.focus', 1) < 0.8);
  const flu = body(ctx).flu;
  assert.ok(flu.total >= 3 * 1440 && flu.total <= 6 * 1440);
  flu.care = 'meds';
  game(ctx, 1 + flu.total / 60 / 1.6 + 1, { luWeather: { name: 'clear', air: 20, body: 37 } });
  assert.equal(body(ctx).flu, null);
  assert.ok(!LU.conditions.has('flu'));
  // 면역 기간에는 추워도 안 걸린다
  withRng(LU, 0, () => game(ctx, 100, { luWeather: { name: 'clear', air: 0, body: 34 } }));
  assert.equal(body(ctx).flu, null);
});

test('병원 진료: 돈을 내고 골절은 깁스, 감기는 약. 돈이 없으면 흐린 줄', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, 0, { money: 0, pain: 0 });
  LU.body.injure('fracture', 'armR', { severity: 1 });
  LU.body.injure('cut', 'legL', { severity: 1 });
  LU.body.catchFlu(4);
  const fee = LU.body.clinicFee();
  assert.equal(fee, LU.pay.price(15000 + 2500 + 2000));
  let a = LU.actions.available('Hospital Foyer', V).find((x) => x.id === 'clinic');
  assert.equal(a.disabled, 'econ.notEnough');
  V = game(ctx, 0.5, { money: 100000 });
  a = LU.actions.available('Hospital Foyer', V).find((x) => x.id === 'clinic');
  assert.ok(!a.disabled);
  const r = LU.actions.run('clinic', null, V);
  assert.equal(r.key, 'act.done.clinicCast');
  assert.equal(V.money, 100000 - fee);
  same(body(ctx).injuries.map((i) => i.care), ['cast', 'clinic']);
  assert.ok(!LU.conditions.has('bleeding'));
  assert.equal(body(ctx).flu.care, 'meds');
  // 다 치료했으면 진료 링크가 없다
  assert.equal(LU.actions.available('Hospital Foyer', V).find((x) => x.id === 'clinic'), undefined);
});

test('화장실 응급처치: 피를 멎게 하고, 응급처치 자격증이 있으면 더 잘 낫는다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, 0, { pain: 0 });
  LU.body.injure('cut', 'armL', { severity: 1 });
  assert.ok(LU.conditions.has('bleeding'));
  assert.ok(LU.actions.available('Bathroom', V).some((a) => a.id === 'firstAid'));
  LU.conditions.apply('cert', { part: 'firstAid', severity: 1 });
  assert.equal(LU.actions.run('firstAid', null, V).key, 'act.done.firstAidPro');
  assert.equal(body(ctx).injuries[0].care, 'aidPro');
  assert.ok(!LU.conditions.has('bleeding'));
  assert.ok(!LU.actions.available('Bathroom', V).some((a) => a.id === 'firstAid'));
});

test('약국: 진통제는 6시간에 한 번, 감기약은 감기일 때만', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, 0, { money: 5000, pain: 50 });
  let ids = LU.actions.available('Pharmacy', V).map((a) => a.id);
  same(ids, ['painkiller']);
  assert.equal(LU.actions.run('painkiller', null, V).key, 'act.done.painkiller');
  assert.equal(V.pain, 20);
  assert.equal(LU.actions.available('Pharmacy', V)[0].disabled, 'body.painkillerActive');
  LU.body.catchFlu(4);
  ids = LU.actions.available('Pharmacy', V).map((a) => a.id);
  same(ids, ['painkiller', 'coldMeds']);
  // 약사가 내쫓은 날(원본 $daily.pharm.closed)은 없음
  V.daily = { pharm: { closed: true } };
  same(LU.actions.available('Pharmacy', V), []);
});

test('사이드바 몸 줄: 가장 심한 부상과 "등"', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, 0, { pain: 0 });
  let row = LU.panel.rows(V).find((r) => r.id === 'body');
  same([row.label, row.desc, row.level], ['몸', '멀쩡함', 0]);
  LU.body.injure('bruise', 'head', { severity: 1 });
  LU.body.injure('fracture', 'legL', { severity: 1 });
  row = LU.panel.rows(V).find((r) => r.id === 'body');
  same([row.desc, row.level], ['왼다리 골절 등', 6]);
  const h = LU.panel.html(V);
  assert.ok(h.indexOf('깁스 안 함') > 0);
});

test('예전 세이브(스키마 5)도 몸·마음 칸이 생긴다', () => {
  const ctx = loadMod();
  const { LU, State } = ctx;
  const lu = State.variables.lu;
  lu.schema = 5;
  delete lu.sys.body;
  delete lu.sys.mind;
  LU.state.ensure();
  assert.equal(lu.schema, LU.state.SCHEMA);
  same(lu.sys.body.injuries, []);
  assert.equal(lu.sys.mind.mood, 15);
});
