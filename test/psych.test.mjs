import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

// 시작일은 토요일 07:00. at(일, 시) = 시작일부터 며칠째 몇 시 (2일째 = 월요일)
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, trauma: 0, traumamax: 5000 };

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  const { LU } = ctx;
  LU.body.RULE.fluPerHour = 0;
  LU.city.RULE.mugRate = 0;
  LU.psych.RULE.crisis.notice = 0;
  LU.psych.RULE.ad.relapseOdds = 0;
  return ctx;
}
const P = (ctx) => ctx.LU.state.sys('psych');
const M = (ctx) => ctx.LU.state.sys('med');
const ids = (rows) => rows.map((a) => a.id).filter(Boolean);
const row = (rows, id) => rows.find((a) => a.id === id);
const lines = (LU) => LU.state.core().summary.lines.map((l) => l.key);

function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  ctx.LU.events.emit('passage:end', V);
  return V;
}
/** 진단된 우울증 */
function depressed(ctx, sev = 0.6) {
  const x = ctx.LU.med.fall('depression', { sev, dx: true, days: 80 });
  ctx.LU.med.sync();
  return x;
}

test('상담: 월~토 9~18시, 같은 상담은 7일에 한 번. 빠지지 않고 오면 신뢰가 쌓여 한 번에 줄이는 날이 는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = step(ctx, at(1, 10), { money: 1000000 }); // 일요일
  assert.ok(!ids(LU.actions.available('Hospital Foyer', V)).includes('psyTalk'), '진단 전에는 없다');
  depressed(ctx);
  assert.equal(row(LU.actions.available('Hospital Foyer', V), 'psyTalk').disabled, 'psych.why.closed');
  V = step(ctx, at(2, 10), { money: 1000000 }); // 월요일
  const left0 = M(ctx).ills[0].left;
  const r1 = LU.actions.run('psyTalk', null, V);
  assert.equal(r1.key, 'psych.done.talkFirst');
  const cut1 = left0 - M(ctx).ills[0].left;
  assert.ok(LU.conditions.has('inTherapy'));
  // 같은 주에는 안 잡힌다
  V = step(ctx, at(4, 10), { money: 1000000 });
  const busy = row(LU.actions.available('Hospital Foyer', V), 'psyTalk');
  assert.equal(busy.disabled, 'psych.why.booked');
  assert.equal(LU.actions.run('psyTalk', null, V), null);
  // 매주 오면 신뢰가 쌓인다
  let cut = cut1;
  for (let w = 1; w <= 3; w++) {
    V = step(ctx, at(2 + 7 * w, 10), { money: 1000000 });
    const before = M(ctx).ills[0].left;
    assert.ok(LU.actions.run('psyTalk', null, V));
    cut = before - M(ctx).ills[0].left;
  }
  assert.ok(P(ctx).bond >= 0.79, 'bond ' + P(ctx).bond);
  assert.ok(cut > cut1 * 1.5, 'cut ' + cut + ' vs ' + cut1);
  // 한 달 넘게 끊기면 신뢰가 반으로
  const b = P(ctx).bond;
  V = step(ctx, at(2 + 7 * 3 + 35, 10), { money: 1000000 });
  if (M(ctx).ills.length) {
    LU.actions.run('psyTalk', null, V);
    assert.ok(P(ctx).bond < b, 'bond ' + P(ctx).bond + ' < ' + b);
  }
});

test('항우울제: 처음 14일은 적응기라 덜 듣고, 지나면 우울증이 가벼워진다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = step(ctx, at(1, 10), { money: 1000000 });
  depressed(ctx, 0.8);
  const full = LU.conditions.get('depression').severity;
  assert.ok(LU.actions.run('medDrug', 'antidepressant', V));
  V = step(ctx, at(1, 11), { money: 1000000 });
  assert.ok(LU.conditions.has('adSide'));
  assert.ok(LU.conditions.get('adSide').severity > 0.9);
  assert.ok(LU.conditions.get('depression').severity > full * 0.9, '막 먹기 시작하면 거의 그대로');
  V = step(ctx, at(13, 10), { money: 1000000 });
  assert.equal(LU.actions.run('medDrug', 'antidepressant', V), null, '먹는 동안은 다시 못 산다');
  V = step(ctx, at(15, 11), { money: 1000000 });
  assert.ok(LU.actions.run('medDrug', 'antidepressant', V), '떨어진 날 다시 산다');
  V = step(ctx, at(16, 10), { money: 1000000 });
  assert.ok(!LU.conditions.has('adSide'));
  assert.ok(LU.conditions.get('depression').severity < full * 0.6, 'sev ' + LU.conditions.get('depression').severity);
});

test('항우울제를 3주 넘게 먹다 끊으면 7일 동안 끊김 증상, 일찍 끊으면 우울증이 다시 온다', () => {
  const ctx = calm();
  const { LU } = ctx;
  LU.psych.RULE.ad.relapseOdds = 1;
  let V = step(ctx, at(1, 10), { money: 1000000 });
  depressed(ctx, 0.8);
  for (let d = 1; d < 29; d += 14) {
    V = step(ctx, at(d, 10), { money: 1000000 });
    assert.ok(LU.actions.run('medDrug', 'antidepressant', V), 'day ' + d);
  }
  V = step(ctx, at(20, 10));
  LU.med.cure('depression'); // 약을 먹는 동안 나았다
  assert.equal(P(ctx).ad.cured, LU.state.core().day);
  V = step(ctx, at(29, 20));
  assert.ok(!LU.conditions.has('adStop'), '약이 끝난 날은 아직(하루 안에 다시 사면 이어진다)');
  V = step(ctx, at(30, 11));
  assert.ok(LU.conditions.has('adStop'));
  assert.ok(P(ctx).relapse != null, '90일 안 돼서 끊었다');
  V = step(ctx, at(37, 10));
  assert.ok(!LU.conditions.has('adStop'), '7일 뒤 지나간다');
  V = step(ctx, at(P(ctx).relapse + 1, 10));
  assert.ok(LU.conditions.has('depression'));
  assert.ok(M(ctx).ills.find((x) => x.id === 'depression').dx, '재발은 진단된 채로');
});

test('트라우마가 3주 높으면 외상 후 스트레스: 밤마다 악몽, 트라우마 상담은 처음 두 번 힘들고 그다음부터 트라우마를 깎는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const hi = { trauma: 2500, money: 1000000 };
  let V;
  for (let d = 1; d <= 23; d++) V = step(ctx, at(d, 10), hi);
  assert.ok(LU.conditions.has('ptsd'));
  assert.ok(LU.conditions.get('ptsd').label, '진단 전에는 증상으로');
  LU.med.treat();
  const ok = row(LU.actions.available('Hospital Foyer', step(ctx, at(30, 10), hi)), 'psyTrauma');
  assert.ok(ok && !ok.disabled, 'Monday ' + (ok && ok.disabled));
  const ptsd = () => M(ctx).ills.find((x) => x.id === 'ptsd');
  const left0 = ptsd().left;
  V = ctx.State.variables;
  let r = LU.actions.run('psyTrauma', null, V);
  assert.equal(r.key, 'psych.done.traumaExpose');
  assert.ok(V.stress >= LU.psych.RULE.trauma.exposeStress);
  V = step(ctx, at(37, 10), hi);
  assert.equal(LU.actions.run('psyTrauma', null, V).key, 'psych.done.traumaExpose');
  V = step(ctx, at(44, 10), hi);
  r = LU.actions.run('psyTrauma', null, V);
  assert.equal(r.key, 'psych.done.trauma');
  assert.ok(V.trauma < 2500, 'trauma ' + V.trauma);
  assert.ok(ptsd() == null || ptsd().left < left0);
});

test('외상 후 스트레스가 있으면 정산마다 악몽으로 스트레스가 오른다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = step(ctx, at(1, 10));
  LU.med.fall('ptsd', { sev: 0.8, dx: true });
  V = step(ctx, at(1, 22));
  const V2 = ctx.State.variables;
  Object.assign(V2, dol(at(2, 8), V2.sleepStat || 0), { stress: 0, stressmax: 100000 });
  LU.clock.tick(V2);
  assert.ok(V2.stress >= 150, 'stress ' + V2.stress);
  assert.ok(lines(LU).includes('med.report.nightmare'));
});

test('위기: 우울증·트라우마·외로움이 쌓이면 위기 신호, 위험하면 누군가 신고해 다음 화면이 보호 입원 장면이 된다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = step(ctx, at(1, 10), { trauma: 5000 });
  depressed(ctx, 1);
  LU.med.fall('ptsd', { sev: 1, dx: true });
  assert.ok(LU.psych.crisisTarget(V) >= 70, 'target ' + LU.psych.crisisTarget(V));
  for (let d = 2; d <= 8; d++) V = step(ctx, at(d, 10), { trauma: 5000 });
  assert.ok(LU.conditions.has('crisisSigns'), 'cr ' + P(ctx).cr);
  assert.ok(LU.panel.rows(V).some((r) => r.id === 'psych'));
  // 아무도 못 알아채면 신고는 없다
  assert.equal(P(ctx).hold, null);
  LU.psych.RULE.crisis.notice = 1;
  LU.psych.rand = () => 0;
  V = step(ctx, at(9, 10), { trauma: 5000 });
  assert.ok(P(ctx).hold, 'cr ' + P(ctx).cr);
  assert.ok(lines(LU).some((k) => /^psych\.report\.noticed\./.test(k)));
  assert.ok(LU.psych.takeover('Bedroom', V));
  assert.ok(!LU.psych.takeover('LU Scene', V));
  assert.ok(!LU.psych.takeover('Bedroom', Object.assign({}, V, { combat: 1 })));
  // 장면의 링크
  let hosp = null;
  LU.events.on('med:hospitalized', (e) => (hosp = e));
  const bills = M(ctx).bills.length;
  LU.psych.goHold();
  assert.equal(hosp.why, 'psych');
  assert.equal(M(ctx).bills.length, bills + 1);
  assert.equal(M(ctx).bills[M(ctx).bills.length - 1].why, 'psychHold');
  assert.ok(LU.conditions.has('psychWard'));
  assert.ok(LU.med.drugOn('antidepressant'), '병동에서 약을 준다');
  assert.equal(P(ctx).hold, null);
  assert.ok(P(ctx).cr <= LU.psych.RULE.hold.after);
  assert.equal(LU.state.sys('law').scene.title, 'psych.hold.title');
  assert.ok(!LU.psych.takeover('Bedroom', V));
});

test('스스로 입원: 병원 로비에서 7일, 청구서, 죽지 않는 몸이라도 죽었다 깨어난 것으로 치지 않는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = step(ctx, at(1, 10));
  depressed(ctx, 0.7);
  V.hunger = 1500;
  LU.state.sys('undying').undying = true;
  const deaths = LU.state.sys('undying').deaths;
  const a = row(LU.actions.available('Hospital Foyer', V), 'psyWard');
  assert.ok(a && !a.disabled);
  assert.ok(/<<pass 10080>>/.test(a.wiki));
  const r = LU.actions.run('psyWard', null, V);
  assert.equal(r.key, 'psych.done.ward');
  assert.equal(M(ctx).bills[M(ctx).bills.length - 1].why, 'psych');
  assert.ok(LU.conditions.has('psychWard'));
  assert.equal(V.hunger, 0, '들어갈 때 끼니를 먹인다');
  assert.equal(LU.state.sys('undying').deaths, deaths);
  assert.ok(!ids(LU.actions.available('Hospital Foyer', V)).includes('psyWard'), '입원 중에는 없다');
  // 병동에서 나오면 원본 <<pass>>가 올린 피로를 비운다
  V.tiredness = 2000;
  LU.psych.discharge(V);
  assert.equal(V.tiredness, 0);
});

test('위기 상담 전화: 집에서 휴대폰으로 하루 한 번, 휴대폰이 없으면 못 건다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = step(ctx, at(1, 10), { stress: 0 });
  assert.ok(!ids(LU.actions.available('Bedroom', V)).includes('psyCall'));
  depressed(ctx);
  assert.ok(ids(LU.actions.available('Bedroom', V)).includes('psyCall'));
  P(ctx).cr = 50;
  V.stress = 1000;
  assert.equal(LU.actions.run('psyCall', null, V).key, 'psych.done.call');
  assert.ok(V.stress < 1000);
  assert.ok(P(ctx).cr < 50);
  assert.equal(row(LU.actions.available('Bedroom', V), 'psyCall').disabled, 'psych.why.called');
  LU.conditions.apply('noPhone', { severity: 1, src: 'test' });
  assert.ok(!ids(LU.actions.available('Bedroom', V)).includes('psyCall'));
});

test('트라우마 상담은 특수부대 출동 악몽(dutyStress)도 덜어 준다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = step(ctx, at(2, 10), { money: 1000000 });
  LU.conditions.apply('dutyStress', { severity: 0.5, src: 'specops' });
  assert.ok(LU.psych.canTrauma(V));
  LU.actions.run('psyTrauma', null, V);
  assert.ok(LU.conditions.get('dutyStress').severity <= 0.41);
});
