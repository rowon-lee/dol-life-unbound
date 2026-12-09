import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietFriends } from './harness.mjs';

const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
// 시작일은 토요일 07:00. at(일, 시) = 시작일부터 며칠째 몇 시
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const MON = 2, TUE = 3;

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
/** 다른 시스템이 끼어들지 않게: 배고픔·감기·NPC의 삶을 멈춘다 */
function calm(ctx) {
  ctx.LU.systems.survival.onTick = () => {};
  ctx.LU.body.RULE.fluPerHour = 0;
  for (const k of Object.keys(ctx.LU.npc.LIFE)) if (typeof ctx.LU.npc.LIFE[k] === 'number' && k !== 'callAt') ctx.LU.npc.LIFE[k] = 0;
  ctx.LU.npc.LIFE.callAt = 1000;
  return quietFriends(ctx);
}
const soc = (ctx) => ctx.LU.state.sys('social');
const lines = (LU) => LU.state.core().summary.lines.map((l) => l.key);
const ids = (acts) => acts.map((a) => a.id);
const nowAt = (LU) => LU.actions.nowInfo();

test('예전 세이브(스키마 23)에서 17살로 생긴 같은 고아원 사람은 18살로 바로잡힌다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  game(ctx, 0);
  const lu = ctx.State.variables.lu;
  const p = soc(ctx).people[0];
  p.born = LU.state.core().day - Math.round(17.2 * 365.2425);
  assert.equal(LU.social.age(p), 17);
  lu.schema = 23;
  LU.state.ensure();
  assert.equal(lu.schema, LU.state.SCHEMA);
  assert.equal(LU.social.age(p), 18);
});

test('처음에는 같은 고아원에서 자란 아이 둘이 있다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  const V = game(ctx, 0);
  const ps = soc(ctx).people;
  assert.equal(ps.length, 2);
  assert.ok(ps.every((p) => p.src === 'orphanage' && p.bond >= 18 && LU.social.age(p) >= 18 && LU.social.age(p) <= 19));
  assert.ok(LU.social.name(ps[0]).length > 0);
  assert.notEqual(LU.social.name(ps[0]), 'npc.name.' + ps[0].g + '.' + ps[0].n);
  game(ctx, 1);
  assert.equal(soc(ctx).people.length, 2); // 한 번만
  assert.ok(LU.panel.html(V).indexOf(LU.social.name(ps[0])) > 0);
});

test('연락이 끊기면 관계가 시든다: 며칠은 버티고, 그 뒤 지수로. 미움은 오래 간다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  game(ctx, 0);
  soc(ctx).people = [];
  const a = LU.social.create({ bond: 50, t: 'cold' });
  const b = LU.social.create({ bond: -50, t: 'cold' });
  const c = LU.social.create({ bond: 50, t: 'loyal' });
  game(ctx, at(2, 8));
  assert.equal(a.bond, 50); // 사흘은 그대로
  game(ctx, at(33, 8));
  const tau = LU.social.REL.tau.none;
  assert.ok(Math.abs(a.bond - 50 * Math.exp(-30 / (tau * 0.7))) < 2, 'cold ' + a.bond);
  assert.ok(b.bond < -30); // 미움은 세 배 오래
  assert.ok(c.bond > a.bond + 10); // 의리 있는 사람은 천천히
  // 한 번에 건너뛰어도, 나눠서 가도 같다(빨리감기)
  const ctx2 = calm(loadMod());
  game(ctx2, 0);
  soc(ctx2).people = [];
  const a2 = ctx2.LU.social.create({ bond: 50, t: 'cold' });
  for (let d = 1; d <= 33; d++) game(ctx2, at(d, 8));
  assert.ok(Math.abs(a2.bond - a.bond) < 0.6, a2.bond + ' vs ' + a.bond);
});

test('외로움: 처음엔 없고, 아무와도 이야기하지 않으면 깊어진다. 이야기하면 풀린다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  let V = game(ctx, 0);
  assert.ok(!LU.conditions.has('lonely'));
  V = game(ctx, at(10, 8));
  assert.ok(LU.conditions.has('lonely'));
  assert.ok(LU.conditions.get('lonely').severity > 0.5);
  assert.ok(LU.mod.value('mind.mood', 0) < -10);
  const row = LU.panel.rows(V).find((r) => r.id === 'social');
  assert.ok(row.level >= 4);
  assert.ok(lines(LU).includes('soc.report.alone'));
  LU.social.contact(soc(ctx).people[0]);
  V = game(ctx, at(10, 9));
  assert.ok(!LU.conditions.has('lonely') || LU.conditions.get('lonely').severity < 0.3);
});

test('원본 인물 호감도는 기댈 사람이 되고, 호감도가 오르면 연락한 것으로 친다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  let V = game(ctx, 0, { NPCName: [{ nam: 'Robin', love: 10 }, { nam: 'Whitney', love: 0 }] });
  soc(ctx).people = [];
  const s0 = LU.social.support(V);
  V.NPCName[0].love = 40;
  V = game(ctx, at(5, 8));
  assert.ok(LU.social.support(V) >= s0 + 0.5);
  const last = soc(ctx).lastContact;
  V.NPCName[0].love = 45;
  V = game(ctx, at(5, 10));
  assert.ok(soc(ctx).lastContact > last);
});

test('취직하면 동료가 생기고, 근무 시간에 근무지에 있다. 말을 걸면 가까워진다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  let V = game(ctx, at(MON, 10), { money: 0, tiredness: 0, stress: 0, stressmax: 10000 });
  LU.events.emit('job:hired', { field: 'retail', rank: 0 });
  const mates = soc(ctx).people.filter((p) => p.src === 'work');
  assert.ok(mates.length >= 2 && mates.length <= 4);
  assert.ok(mates.every((p) => p.job === 'retail'));
  // 다시 들어가도 동료가 더 늘지 않는다
  LU.events.emit('job:hired', { field: 'retail', rank: 0 });
  assert.equal(soc(ctx).people.filter((p) => p.src === 'work').length, mates.length);
  // 일정: 일주일 중 근무 시간에는 슈퍼마켓
  const p = mates[0];
  let seen = 0;
  for (let d = 0; d < 7; d++) {
    const t = { dayIndex: LU.state.core().day + d, minuteOfDay: 12 * 60 };
    t.weekDay = LU.clock.weekDay(t.dayIndex);
    if (LU.npc.where(p, t) === 'Supermarket') seen++;
  }
  assert.equal(seen, 5);
  // 밤에는 집
  const night = { dayIndex: LU.state.core().day, minuteOfDay: 2 * 60, weekDay: LU.clock.weekDay(LU.state.core().day) };
  assert.equal(LU.npc.where(p, night), null);
  // 지금 슈퍼마켓에 있는 동료를 찾아 말 걸기
  let found = null;
  for (let h = 0; h < 7 * 24 && !found; h++) {
    V = game(ctx, at(MON, 10) + h + 1);
    const here = LU.npc.present('Supermarket', nowAt(LU));
    if (here.length) found = here[0];
  }
  assert.ok(found);
  const rows = LU.actions.available('Supermarket', V).filter((a) => a.id === 'socPerson');
  assert.ok(rows.some((r) => r.arg === found.id));
  LU.actions.run('socPerson', found.id, V);
  const opts = ids(LU.actions.available('Supermarket', V).filter((a) => a.arg === found.id));
  assert.ok(opts.includes('socTalk'));
  const before = found.bond;
  const r = withRng(LU, 0.99, () => LU.actions.run('socTalk', found.id, V)); // 0.99: 무시하지 않는다
  assert.equal(r.key, 'act.done.socTalk');
  assert.ok(found.bond > before);
  // 같은 날 또 말 걸면 덜 오른다
  const gain1 = found.bond - before;
  const b2 = found.bond;
  withRng(LU, 0.99, () => LU.actions.run('socTalk', found.id, V));
  assert.ok(found.bond - b2 < gain1);
  // 하루에 세 번 넘게 붙잡으면 귀찮아한다
  withRng(LU, 0.99, () => LU.actions.run('socTalk', found.id, V));
  const b4 = found.bond;
  assert.equal(withRng(LU, 0.99, () => LU.actions.run('socTalk', found.id, V)).key, 'act.done.socTalkPester');
  assert.ok(found.bond < b4);
  // 같이 일하면 조금 가까워진다
  const b3 = mates[1].bond;
  LU.events.emit('job:worked', { field: 'retail', hours: 4 });
  assert.ok(mates[1].bond > b3);
  // 잘리면 동료들이 등을 돌린다
  LU.events.emit('job:fired', { field: 'retail' });
  assert.ok(mates[1].bond < b3);
});

test('말을 걸어도 대개 무시당한다: 낯선 사람에게는 하루 세 번까지', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  const V = game(ctx, at(MON, 13));
  const a = LU.actions.available('Park', V).find((x) => x.id === 'socStranger');
  assert.ok(a && !a.disabled);
  const n = soc(ctx).people.length;
  for (let i = 0; i < 3; i++) assert.ok(/socStrangerNo/.test(withRng(LU, 0.9, () => LU.actions.run('socStranger', null, V)).key));
  assert.equal(soc(ctx).people.length, n);
  assert.equal(LU.actions.available('Park', V).find((x) => x.id === 'socStranger').disabled, 'soc.strangersDone');
  // 다음 날, 운이 좋으면 말을 튼다
  const V2 = game(ctx, at(TUE, 13));
  const r = withRng(LU, 0.01, () => LU.actions.run('socStranger', null, V2));
  assert.equal(r.key, 'act.done.socStranger');
  assert.equal(soc(ctx).people.length, n + 1);
});

test('NPC의 삶: 죽음·이사는 요약에 남고, 떠난 사람은 한 달 뒤 목록에서 사라진다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  game(ctx, 0);
  soc(ctx).people = [];
  const a = LU.social.create({ bond: 40, age: [80, 80], t: 'cold' });
  const b = LU.social.create({ bond: 40, age: [30, 30], t: 'cold' });
  b.lent = 5000;
  LU.npc.LIFE.move = 1;
  LU.npc.LIFE.moveJobless = 1;
  // 80살은 1년에 8% 넘게: 죽을 확률이 이사보다 먼저 굴러간다
  assert.ok(LU.npc.deathPerYear(a) > 0.07 && LU.npc.deathPerYear(b) < 0.002);
  withRng(LU, 0.00001, () => game(ctx, at(1, 8)));
  assert.equal(a.gone, 'dead');
  assert.equal(b.gone, 'moved');
  const l = lines(LU);
  assert.ok(l.includes('soc.report.died') && l.includes('soc.report.moved') && l.includes('soc.report.lostLoan'));
  // 떠난 사람은 만날 수 없다
  assert.equal(LU.npc.where(b, { dayIndex: 0, minuteOfDay: 13 * 60, weekDay: 2 }), null);
  game(ctx, at(31, 8));
  same(soc(ctx).people, []);
});

test('돈 부탁: 빌려주면 대개 못 돌려받고, 거절하면 등을 돌린다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  let V = game(ctx, 0, { money: 100000 });
  soc(ctx).people = [];
  const p = LU.social.create({ bond: 40, t: 'addict', hang: 'Park' });
  LU.npc.LIFE.ask = 1;
  game(ctx, at(1, 8));
  assert.ok(p.ask && p.ask.amount > 0);
  assert.ok(lines(LU).includes('soc.report.ask'));
  LU.npc.LIFE.ask = 0;
  // 빌려주기
  const rows = LU.social.personRows(p, 'Park', V);
  assert.ok(ids(rows).includes('socLend') && ids(rows).includes('socRefuse'));
  const amount = p.ask.amount;
  V = game(ctx, at(1, 9));
  const m = V.money;
  assert.equal(withRng(LU, 0.1, () => LU.actions.run('socLend', p.id, V)).key, 'act.done.socLend');
  assert.equal(V.money, m - amount);
  assert.equal(p.lent, amount);
  assert.ok(p.never); // 난수 0.1 < 0.6: 안 갚을 사람
  // 거절
  const q = LU.social.create({ bond: 40 });
  q.ask = { amount: 1000, until: LU.state.core().day + 5 };
  LU.actions.run('socRefuse', q.id, V);
  assert.ok(q.bond <= 28);
  assert.equal(q.ask, null);
});

test('연인: 사귀자고 하고, 연락이 끊기면 빨리 식고, 바닥이면 먼저 떠난다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  let V = game(ctx, 0, { money: 0 });
  soc(ctx).people = [];
  const p = LU.social.create({ bond: 95, t: 'warm' });
  assert.ok(ids(LU.social.personRows(p, 'Park', V)).includes('socConfess'));
  assert.equal(withRng(LU, 0.01, () => LU.actions.run('socConfess', p.id, V)).key, 'act.done.socConfessYes');
  assert.equal(p.rel, 'partner');
  V = game(ctx, 1);
  assert.ok(LU.conditions.has('inLove'));
  // 학교를 다니는 동안은 청혼 불가 (60일, 친밀도 80이 차도)
  p.since -= 70;
  p.bond = 90;
  const pr = LU.social.personRows(p, 'Park', V).find((r) => r.id === 'socPropose');
  assert.equal(pr.disabled, 'soc.stillStudent');
  // 한 달 연락 없음: 일반 친구보다 훨씬 빨리 식는다
  const f = LU.social.create({ bond: 90, t: 'warm' });
  game(ctx, at(30, 8));
  assert.ok(p.bond < f.bond - 20, p.bond + ' vs ' + f.bond);
  // 바닥이면 먼저 헤어지자고 한다
  p.bond = 10;
  withRng(LU, 0.01, () => game(ctx, at(31, 8)));
  assert.equal(p.rel, 'ex');
  assert.ok(LU.state.core().history.some((h) => h.lines.some((l) => l.key === 'soc.report.dumped')));
  assert.ok(!LU.conditions.has('inLove'));
});

test('결혼은 학교를 떠난 뒤, 반지 값은 거절당해도 날아간다. 이혼하면 재산의 30%가 넘어간다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  let V = game(ctx, 0, { money: 1000000 });
  soc(ctx).people = [];
  LU.conditions.apply('graduate', { severity: 1 });
  const p = LU.social.create({ bond: 95, rel: 'partner' });
  p.since -= 70;
  const ring = LU.pay.price(LU.social.REL.ring);
  // 거절
  let r = withRng(LU, 0.999, () => LU.actions.run('socPropose', p.id, V));
  assert.equal(r.key, 'act.done.socProposeNo');
  assert.equal(V.money, 1000000 - ring);
  p.bond = 95;
  r = withRng(LU, 0.01, () => LU.actions.run('socPropose', p.id, V));
  assert.equal(r.key, 'act.done.socProposeYes');
  assert.equal(p.rel, 'spouse');
  V = game(ctx, 1);
  assert.ok(LU.conditions.has('married'));
  // 계좌도 나눈다
  LU.economy._bank.open(V);
  LU.state.sys('economy').bank.balance = 100000;
  const wallet = V.money;
  const fee = LU.pay.price(LU.social.REL.divorceFee);
  r = LU.actions.run('socDivorce', p.id, V);
  assert.equal(r.key, 'act.done.socDivorce');
  assert.equal(p.rel, 'ex');
  assert.equal(V.money, Math.ceil((wallet - fee) * 0.7));
  assert.equal(LU.state.sys('economy').bank.balance, 70000);
});

test('시청 출생 기록: 몇 주 뒤 답이 오고, 대개 나쁜 소식이다. 찾으면 생부모가 생긴다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  let V = game(ctx, at(MON, 10), { money: 100000 });
  const a = LU.actions.available('Town Hall', V).find((x) => x.id === 'socRecords');
  assert.ok(a && !a.disabled);
  assert.equal(LU.actions.run('socRecords', null, V).key, 'act.done.socRecords');
  assert.ok(!LU.actions.available('Town Hall', V).some((x) => x.id === 'socRecords')); // 한 번만
  const s = soc(ctx);
  assert.ok(s.search.done - LU.state.core().day >= 7);
  // 결과: 난수 0.99 → 가중치 마지막(찾음)
  withRng(LU, 0.99, () => game(ctx, at(MON + 22, 8)));
  assert.equal(s.search.result, 'found');
  const parent = LU.social.byId(s.search.who);
  assert.equal(parent.rel, 'parent');
  assert.ok(parent.bond < 0);
  assert.ok(lines(LU).some((k) => /^soc\.report\.search\.found\./.test(k)));
  // 다른 결과
  const ctx2 = calm(loadMod());
  game(ctx2, at(MON, 10), { money: 100000 });
  ctx2.LU.actions.run('socRecords', null, ctx2.State.variables);
  withRng(ctx2.LU, 0.01, () => game(ctx2, at(MON + 22, 8)));
  assert.equal(soc(ctx2).search.result, 'dead');
});

test('병원에 실려 가면 연인이 올 수도 있고, 아무도 안 올 수도 있다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  game(ctx, 0);
  soc(ctx).people = [];
  const p = LU.social.create({ bond: 90, rel: 'partner' });
  withRng(LU, 0.01, () => LU.events.emit('med:hospitalized', {}));
  game(ctx, at(1, 8));
  assert.ok(lines(LU).includes('soc.report.visited'));
  p.bond = 5;
  withRng(LU, 0.99, () => LU.events.emit('med:hospitalized', {}));
  game(ctx, at(2, 8));
  assert.ok(lines(LU).includes('soc.report.noVisit'));
});

test('방에서 연락하기: 하루 한 번, 답이 없을 때가 많다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  const V = game(ctx, 0);
  const p = soc(ctx).people[0];
  assert.ok(ids(LU.actions.available('Bedroom', V)).includes('socPhone'));
  LU.actions.run('socPhone', null, V);
  const call = LU.actions.available('Bedroom', V).find((a) => a.id === 'socCall' && a.arg === p.id);
  assert.ok(call && !call.disabled);
  assert.equal(withRng(LU, 0.99, () => LU.actions.run('socCall', p.id, V)).key, 'act.done.socNoReply');
  assert.equal(LU.actions.available('Bedroom', V).find((a) => a.id === 'socCall' && a.arg === p.id).disabled, 'soc.calledToday');
});

test('정산 단계 npc·social이 채워져 있다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  game(ctx, 0);
  soc(ctx).people = [];
  const p = LU.social.create({ bond: 80 });
  LU.npc.LIFE.callAt = 50;
  withRng(LU, 0.01, () => game(ctx, at(1, 8)));
  assert.ok(lines(LU).includes('soc.report.called')); // 가까운 사람은 가끔 먼저 연락한다
  assert.ok(p.bond >= 80);
});
