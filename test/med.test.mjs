import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol } from './harness.mjs';

const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
// 시작일은 토요일 07:00. at(일, 시) = 시작일부터 며칠째 몇 시
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;

function game(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), extra || {});
  ctx.LU.clock.tick(V);
  ctx.LU.events.emit('passage:end', V);
  return V;
}
function withRng(LU, v, fn) {
  const r = LU.rng.random;
  LU.rng.random = () => v;
  try {
    return fn();
  } finally {
    LU.rng.random = r;
  }
}
/** 배고픔·목마름이 오르지 않고, 감기도 저절로 안 걸리게 */
function calm(ctx) {
  ctx.LU.systems.survival.onTick = () => {};
  ctx.LU.body.RULE.fluPerHour = 0;
  return ctx;
}
const med = (ctx) => ctx.LU.state.sys('med');
const body = (ctx) => ctx.LU.state.sys('body');
const ids = (acts) => acts.map((a) => a.id).filter((id) => !/^(law|air)/.test(id || ''));
const lines = (LU) => LU.state.core().summary.lines.map((l) => l.key);

test('진료비 견적: 접수비 + 부상마다 정해진 값 + 감기. 내면 몸이 치료 상태를 바꾼다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  let V = game(ctx, 0, { money: 0, pain: 0 });
  LU.body.injure('fracture', 'armR', { severity: 1 });
  LU.body.injure('cut', 'legL', { severity: 1 });
  LU.body.catchFlu(4);
  // 몸이 상태 인스턴스에 치료 상태를 적어 둔다
  assert.equal(LU.conditions.get('fracture_arm', 'armR').care, 'none');
  const F = LU.med.FEE;
  const q = LU.med.quote();
  assert.equal(q.total, LU.pay.price(F.consult) + LU.pay.price(F.fracture) + LU.pay.price(F.cut) + LU.pay.price(F.flu));
  // 돈이 없으면 외상 진료
  same(ids(LU.actions.available('Hospital Foyer', V)).filter((x) => x !== 'rsDesk'), ['medClinicBill']); // 응급 구조 창구는 따로
  V = game(ctx, 0.5, { money: 500000 });
  same(ids(LU.actions.available('Hospital Foyer', V)).filter((x) => x !== 'rsDesk'), ['medClinic']);
  const total = LU.med.quote().total;
  assert.equal(total, q.total); // 반 시간 사이에 조금 나아도 값은 그대로
  const r = LU.actions.run('medClinic', null, V);
  assert.equal(r.key, 'act.done.medClinicCast');
  assert.equal(V.money, 500000 - total);
  same(body(ctx).injuries.map((i) => i.care), ['cast', 'clinic']);
  assert.equal(body(ctx).flu.care, 'meds');
  assert.ok(!LU.conditions.has('bleeding'));
  assert.equal(LU.conditions.get('fracture_arm', 'armR').care, 'cast');
  // 다 치료했으면 진료 줄이 없다
  same(ids(LU.actions.available('Hospital Foyer', V)).filter((x) => x !== 'rsDesk'), []);
});

test('외상 청구서: 14일 기한, 주마다 연체료 5%, 28일 더 지나면 추심(지갑·신용점수), 외상 거절', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  let V = game(ctx, 0, { money: 0, pain: 0 });
  LU.body.injure('sprain', 'legL', { severity: 1 });
  const total = LU.med.quote().total;
  const r = LU.actions.run('medClinicBill', null, V);
  assert.equal(r.key, 'act.done.medClinicBill');
  assert.equal(med(ctx).bills.length, 1);
  assert.equal(med(ctx).bills[0].amount, total);
  assert.ok(LU.conditions.has('medicalDebt'));
  assert.ok(LU.mod.value('mind.stressPerHour', 0) > 0);
  // 기한 안: 그대로
  V = game(ctx, at(14, 8));
  assert.equal(med(ctx).bills[0].amount, total);
  // 하루 넘김: 연체료 5%
  V = game(ctx, at(15, 8));
  assert.equal(med(ctx).bills[0].amount, total + Math.round(total * 0.05));
  assert.ok(lines(LU).includes('med.report.late'));
  // 기한 + 28일: 추심. 지갑에서 가져가고 신용점수 −60
  const score = LU.state.sys('economy').credit.score;
  V = game(ctx, at(43, 8), { money: 1000 });
  const b = med(ctx).bills[0];
  assert.ok(b.collected);
  assert.equal(V.money, 0);
  assert.ok(lines(LU).includes('med.report.collections'));
  assert.equal(LU.state.sys('economy').credit.score, score - 60);
  // 연체료는 처음 청구액 기준으로만 붙고(복리 아님) 추심 뒤에는 더 안 붙는다: 1년이 지나도 처음의 1.2배를 넘지 않는다
  assert.ok(b.amount <= Math.round(total * 1.2));
  const owed = b.amount;
  V = game(ctx, at(400, 8), { money: 0 });
  assert.equal(med(ctx).bills[0].amount, owed);
  // 추심까지 간 청구서가 있으면 외상을 안 받아 준다
  LU.body.injure('bruise', 'head', { severity: 1 });
  V = game(ctx, at(400, 9));
  const a = LU.actions.available('Hospital Foyer', V).find((x) => x.id === 'medClinicBill');
  assert.equal(a.disabled, 'med.refused');
  // 돈이 생기면 청구서를 낼 수 있다
  V = game(ctx, at(400, 10), { money: 10000000 });
  const pay = LU.actions.available('Hospital Foyer', V).find((x) => x.id === 'medPay');
  assert.equal(LU.actions.run('medPay', pay.arg, V).key, 'act.done.medPay');
  assert.equal(med(ctx).bills.length, 0);
  assert.ok(!LU.conditions.has('medicalDebt'));
});

test('원본에서 기절해 병원 침대에서 깨면 응급 청구서 한 장, 검사까지 한 셈', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  const V = game(ctx, 0, { pain: 0 });
  LU.med.fall('pneumonia');
  assert.ok(!med(ctx).ills[0].dx);
  LU.med.onPassage(V, 'Hospital Bed');
  LU.med.onPassage(V, 'Hospital Bed'); // 같은 입원은 한 번만
  assert.equal(med(ctx).bills.length, 1);
  assert.equal(med(ctx).bills[0].amount, LU.pay.price(LU.med.FEE.emergency + LU.med.FEE.test));
  assert.ok(med(ctx).ills[0].dx);
  game(ctx, at(1, 8));
  const l = lines(LU);
  assert.ok(l.includes('med.report.billed'));
  assert.ok(l.includes('soc.report.noVisit')); // 아무도 오지 않았다
});

test('감기를 약 없이 버티면 폐렴, 약을 먹으면 거의 안 걸린다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  game(ctx, 0, { pain: 0 });
  LU.body.catchFlu(10);
  withRng(LU, 0.01, () => {
    for (let d = 1; d <= 4; d++) game(ctx, at(d, 8));
  });
  assert.ok(LU.conditions.has('pneumonia'));
  assert.ok(LU.mod.value('body.labour', 1) < 0.8);
  // 약을 먹은 감기
  const ctx2 = calm(loadMod());
  game(ctx2, 0, { pain: 0 });
  ctx2.LU.body.catchFlu(10);
  ctx2.LU.events.emit('med:treat', { flu: true });
  withRng(ctx2.LU, 0.01, () => {
    for (let d = 1; d <= 4; d++) game(ctx2, at(d, 8));
  });
  assert.ok(!ctx2.LU.conditions.has('pneumonia'));
});

test('치료 안 한 상처 + 더러움 → 감염, 약이 없으면 패혈증으로. 진단 → 처방 → 약국 → 낫는다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  let V = game(ctx, 0, { pain: 0, hygiene: 1700 });
  LU.body.injure('cut', 'armL', { severity: 1 });
  LU.conditions.apply('filthy', { severity: 1 });
  withRng(LU, 0, () => game(ctx, 1));
  assert.ok(LU.conditions.has('infection'));
  // 진단 전에는 증상만 보인다
  let row = LU.panel.rows(V).find((r) => r.id === 'med');
  assert.equal(row.desc, LU.t('med.symShort.infection'));
  // 기분 까닭에도 병 이름 대신 증상으로
  assert.ok(LU.mind.target(V).parts.some((p) => p.label === 'med.symShort.infection'));
  // 약 없이 일주일: 패혈증
  med(ctx).ills[0].left = 100 * 1440; // 이 시험에서는 저절로 안 낫게
  V = game(ctx, at(7, 8));
  assert.ok(LU.conditions.has('sepsis'));
  assert.ok(!LU.conditions.has('infection'));
  assert.ok(lines(LU).includes('med.report.worse.infection') || LU.state.core().history.some((h) => h.lines.some((l) => l.key === 'med.report.worse.infection')));
  // 진료(검사)를 받으면 이름이 붙고 처방전이 나온다
  V = game(ctx, at(7, 10), { money: 10000000 });
  const r = LU.actions.run('medClinic', null, V);
  assert.ok(/Found$/.test(r.key));
  assert.ok(med(ctx).ills.every((x) => x.dx));
  row = LU.panel.rows(V).find((x) => x.id === 'med');
  assert.equal(row.desc, LU.t('med.ill.sepsis'));
  // 집중 치료, 약국에서 항생제
  assert.ok(ids(LU.actions.available('Hospital Foyer', V)).includes('medIntensive'));
  const sev = med(ctx).ills[0].sev;
  LU.actions.run('medIntensive', null, V);
  assert.ok(med(ctx).ills[0].sev < sev);
  assert.ok(!ids(LU.actions.available('Pharmacy', V)).includes('medDrug')); // 집중 치료가 항생제를 줬다
  V = game(ctx, at(10, 10));
  const drug = LU.actions.available('Pharmacy', V).find((a) => a.id === 'medDrug');
  assert.equal(drug.arg, 'antibiotics');
  assert.equal(LU.actions.run('medDrug', 'antibiotics', V).key, 'act.done.medDrug');
  assert.ok(LU.med.drugOn('antibiotics'));
  // 약을 먹으면 빨리 낫는다
  game(ctx, at(18, 10));
  assert.ok(!LU.conditions.has('sepsis'));
});

test('패혈증을 약 없이 끝까지 버티면 보통 몸은 쓰러져 중환자실로 간다(병이 끝없이 이어지지 않는다)', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  game(ctx, 0, { pain: 0 });
  let hosp = 0;
  LU.events.on('med:hospitalized', () => hosp++);
  LU.med.fall('sepsis', { sev: 0.5, dx: true });
  med(ctx).ills[0].left = 100 * 1440;
  game(ctx, at(5, 8));
  assert.ok(!LU.conditions.has('sepsis'));
  assert.equal(hosp, 1);
  const b = med(ctx).bills.find((x) => x.why === 'intensive');
  assert.ok(b.amount >= 45000 + 90000 * LU.med.RULE.icuDays); // 응급 이송 + 집중 치료 사흘
  assert.ok(LU.state.core().history.some((h) => h.lines.some((l) => l.key === 'med.report.icu')) || lines(LU).includes('med.report.icu'));
});

test('굶주림이 사흘 넘게 쌓이면 영양실조, 제대로 먹어야 낫는다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  game(ctx, 0, { pain: 0, hunger: 2000 });
  game(ctx, 80);
  assert.ok(LU.conditions.has('malnutrition'));
  assert.ok(LU.mod.value('body.healRate', 1) < 0.5);
  const left = med(ctx).ills[0].left;
  game(ctx, 100); // 굶는 동안은 낫지 않는다
  assert.equal(med(ctx).ills[0].left, left);
  game(ctx, 101, { hunger: 0 });
  game(ctx, 101 + 31 * 24);
  assert.ok(!LU.conditions.has('malnutrition'));
});

test('진통제를 자주 먹으면 의존, 끊기면 금단(기분·스트레스·고통 바닥)', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  let V = game(ctx, 0, { pain: 0, money: 100000 });
  for (let i = 0; i < 12; i++) {
    V = game(ctx, i * 7 + 1, { pain: 60 });
    assert.equal(LU.actions.run('painkiller', null, V).key, 'act.done.painkiller');
  }
  assert.ok(med(ctx).pk.dep >= LU.med.RULE.depAt, 'dep ' + med(ctx).pk.dep);
  assert.ok(LU.conditions.has('dependence'));
  assert.ok(!LU.conditions.has('withdrawal')); // 방금 먹었다
  V = game(ctx, 12 * 7 + 14, { pain: 0 });
  assert.ok(LU.conditions.has('withdrawal'));
  assert.ok(LU.mod.value('mind.stressPerHour', 0) >= 20);
  assert.ok(LU.mod.value('body.painFloor', 0) > 0);
  V = game(ctx, 12 * 7 + 14.1, { pain: 0 });
  assert.ok(V.pain > 0); // 몸이 고통 바닥을 둔다
  V = game(ctx, 12 * 7 + 15, { money: 100000 });
  LU.actions.run('painkiller', null, V);
  V = game(ctx, 12 * 7 + 15.1);
  assert.ok(!LU.conditions.has('withdrawal'));
});

test('우울한 날이 2주 쌓이면 우울증, 항우울제는 적응기부터 시작하고 상담이 남은 날을 줄인다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  let V = game(ctx, 0, { pain: 0 });
  med(ctx).lowDays = 13;
  ctx.LU.systems.mind.onTick = () => {}; // 기분을 바닥에 묶어 둔다
  LU.state.sys('mind').mood = -90;
  LU.mind.refresh();
  V = game(ctx, at(1, 8));
  assert.ok(LU.conditions.has('depression'));
  const full = LU.conditions.get('depression').severity;
  med(ctx).ills[0].dx = true;
  LU.med.sync();
  assert.ok(LU.med.quote().total === 0); // 진단된 병만 있으면 진료비 없음(약국에서 반복 처방)
  V = game(ctx, at(1, 10), { money: 100000 });
  assert.equal(LU.actions.run('medDrug', 'antidepressant', V).key, 'act.done.medDrug');
  // 처음 14일은 적응기라 아직 안 듣는다(더 긴 시험은 psych.test.mjs)
  assert.ok(LU.conditions.has('adSide'));
  assert.ok(LU.conditions.get('depression').severity >= full * 0.95);
  // 상담(정신 치료): 월요일 상담실에서 남은 날이 준다
  V = game(ctx, at(2, 10), { money: 100000 });
  const left = med(ctx).ills[0].left;
  assert.ok(ids(LU.actions.available('Hospital Foyer', V)).includes('psyTalk'));
  LU.actions.run('psyTalk', null, V);
  assert.ok(med(ctx).ills[0].left < left);
});

test('깁스 없이 붙은 골절은 만성 통증(고통 바닥)', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  game(ctx, 0, { pain: 0 });
  LU.events.emit('body:healed', { type: 'fracture', part: 'legL', care: 'none' });
  assert.ok(LU.conditions.has('chronicPain'));
  assert.ok(LU.mod.value('body.painFloor', 0) >= 5);
  const V = game(ctx, 1, { pain: 0 });
  assert.ok(V.pain >= 5);
  // 깁스를 했으면 없음
  const ctx2 = calm(loadMod());
  game(ctx2, 0, { pain: 0 });
  ctx2.LU.events.emit('body:healed', { type: 'fracture', part: 'legL', care: 'cast' });
  assert.ok(!ctx2.LU.conditions.has('chronicPain'));
});

test('약국: 진통제는 6시간에 한 번, 감기약은 감기일 때만, 약사가 내쫓은 날은 없음', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  const V = game(ctx, 0, { money: 5000, pain: 50 });
  same(ids(LU.actions.available('Pharmacy', V)), ['painkiller']);
  assert.equal(LU.actions.run('painkiller', null, V).key, 'act.done.painkiller');
  assert.equal(V.pain, 20);
  assert.equal(LU.actions.available('Pharmacy', V).find((a) => a.id === 'painkiller').disabled, 'body.painkillerActive');
  LU.body.catchFlu(4);
  same(ids(LU.actions.available('Pharmacy', V)), ['painkiller', 'coldMeds']);
  assert.equal(LU.actions.run('coldMeds', null, V).key, 'act.done.coldMeds');
  assert.equal(body(ctx).flu.care, 'meds');
  V.daily = { pharm: { closed: true } };
  same(LU.actions.available('Pharmacy', V), []);
});

test('예전 세이브(스키마 7)에도 의료·사람 칸이 생긴다', () => {
  const ctx = loadMod();
  const { LU, State } = ctx;
  const lu = State.variables.lu;
  lu.schema = 7;
  delete lu.sys.med;
  delete lu.sys.social;
  LU.state.ensure();
  assert.equal(lu.schema, LU.state.SCHEMA);
  same(lu.sys.med.bills, []);
  same(lu.sys.social.people, []);
});
