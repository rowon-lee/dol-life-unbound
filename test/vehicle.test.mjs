import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol } from './harness.mjs';

// 시작일은 토요일 07:00. at(일, 시) = 시작일부터 며칠째 몇 시 (2일째 = 월요일)
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const CRIMES = ['assault', 'coercion', 'destruction', 'exposure', 'obstruction', 'prostitution', 'resisting', 'thievery', 'petty', 'trespassing'];
function crimeVars() {
  const c = {};
  for (const k of CRIMES) c[k] = { current: 0, history: 0, daily: 0, count: 0, countHistory: 0 };
  return c;
}
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0 };
const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));

function game(ctx, hours, extra, passage) {
  const V = ctx.State.variables;
  ctx.State.passage = passage || 'Bedroom';
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  ctx.LU.events.emit('passage:end', V);
  return V;
}
/** 탈것만 보게: 도시·권력·강도·감기·뒷골목·경찰 검문을 끈다 */
function calm() {
  const ctx = loadMod();
  const { LU } = ctx;
  LU.systems.survival.onTick = () => {};
  LU.body.RULE.fluPerHour = 0;
  for (const k of Object.keys(LU.npc.LIFE)) if (typeof LU.npc.LIFE[k] === 'number') LU.npc.LIFE[k] = 0;
  LU.npc.LIFE.callAt = 1000;
  LU.city.RULE.eventsPerDay = 0;
  LU.city.RULE.mugRate = 0;
  for (const p of Object.values(LU.city.PHASES)) p.next = {};
  LU.power.RULE.off = true;
  LU.mask.RULE.breakAt = [];
  LU.crew.RULE.raid.base = 0;
  LU.crew.RULE.raid.per = 0;
  LU.crew.RULE.war.rate = 0;
  LU.police.rand = () => 0.99;
  LU.vehicle.rand = () => 0.99;
  for (const M of Object.values(LU.vehicle.MODELS)) M.steal = 0;
  LU.vehicle.RULE.breakIn = 0;
  return ctx;
}
function start(extra) {
  const ctx = calm();
  const V = game(ctx, at(2, 10), Object.assign({ money: 0, crime: crimeVars(), outside: 1 }, extra || {}), 'Elk Street');
  return { ctx, LU: ctx.LU, V };
}
const S = (ctx) => ctx.LU.state.sys('vehicle');
const law = (ctx) => ctx.LU.state.sys('law');
const rows = (LU, passage, V) => LU.actions.available(passage, V);
const day = (LU) => LU.state.core().day;
/** 차 한 대를 바로 준다 */
function give(ctx, k, o) {
  const s = S(ctx);
  s.v = Object.assign({ id: 99, k, d: 80, value: 200000, lemon: false, stolen: false, rep: null, doc: k !== 'bike', ins: null, taxDue: day(ctx.LU) + 300, taxOwed: 0, taxSince: null, inspectDue: day(ctx.LU) + 200, at: 'Elk Street', since: day(ctx.LU), imp: null, clamp: false, hot: null, evidence: false, bill: 0, oldName: false }, o || {});
  ctx.LU.vehicle.sync();
  return s.v;
}
function seen(LU, ev) {
  const got = [];
  LU.events.on(ev, (e) => got.push(e || {}));
  return got;
}

test('지도: 원본 Travel 링크로 칸 수를 세고, 탈것마다 걸리는 시간과 기름값이 다르다', () => {
  const { LU } = start();
  const h = LU.vehicle;
  assert.equal(h.hops('Domus Street', 'Barb Street'), 1);
  assert.equal(h.hops('Domus Street', 'Elk Street'), 4);
  assert.ok(h.minutesFor('sports', 4) < h.minutesFor('hatch', 4));
  assert.ok(h.minutesFor('bike', 4) < 4 * 5); // 걸어서 칸마다 5분보다 빠르다
  assert.equal(h.fuelFor('bike', 4), 0);
  assert.ok(h.fuelFor('van', 4) > h.fuelFor('hatch', 4));
});

test('매매상: 9~19시(일요일 휴무), 차 넷, 현금으로 사면 한 대만, 되팔면 55%', () => {
  const { ctx, LU, V } = start({ money: 10000000 });
  const r = rows(LU, 'LU Garage', V);
  assert.equal(r.filter((a) => a.id === 'vehBuy').length, 4);
  const x = LU.vehicle.lot()[0];
  const price = LU.vehicle.priceOf(x);
  const got = LU.vehicle.buy(x.n, 'cash', V);
  assert.equal(got.paid, price);
  assert.equal(V.money, 10000000 - price);
  assert.equal(S(ctx).v.at, 'Elk Street');
  assert.equal(LU.vehicle.buyBlocked(LU.vehicle.lot()[0], 'cash'), 'vehicle.why.own');
  const sp = LU.vehicle.sellPrice();
  assert.equal(sp, Math.round((LU.vehicle.value(S(ctx).v) * 0.55) / 100) * 100);
  LU.vehicle.sell(V);
  assert.equal(S(ctx).v, null);
  // 일요일(8일째)에는 문을 닫는다
  const V2 = game(ctx, at(8, 12), {}, 'LU Garage');
  assert.ok(rows(LU, 'LU Garage', V2).some((a) => a.label === 'vehicle.garageClosedNote'));
});

test('할부: 계약금만 내고 받고, 두 번 거르면 차를 가져가고 남은 돈은 소송, 신용점수가 깎인다', () => {
  const { ctx, LU, V } = start({ money: 10000000 });
  const x = LU.vehicle.lot().find((y) => LU.vehicle.MODELS[y.k].cls !== 'bike') || Object.assign(LU.vehicle.lot()[0], { k: 'hatch' });
  const t = LU.vehicle.financeTerms(x);
  LU.vehicle.buy(x.n, 'finance', V);
  assert.equal(V.money, 10000000 - t.deposit);
  assert.ok(S(ctx).fin && S(ctx).fin.left === 12);
  const score = LU.state.sys('economy').credit.score;
  // 돈을 다 써 버리고 56일 지나 두 번 거른다
  game(ctx, at(31, 12), { money: 0 }, 'Bedroom');
  game(ctx, at(59, 12), { money: 0 }, 'Bedroom');
  assert.equal(S(ctx).fin, null);
  assert.equal(S(ctx).v, null);
  assert.ok(LU.state.sys('economy').credit.score < score);
  assert.ok(law(ctx).cases.some((c) => c.type === 'civil' && c.creditor === 'dealer'));
});

test('몰기: 아무 일 없으면 도착하고 기름값이 빠지고, LU Drive가 그 거리로 보낸다', () => {
  const { ctx, LU, V } = start({ money: 100000 });
  give(ctx, 'hatch');
  S(ctx).menu = true;
  const menu = rows(LU, 'Elk Street', V).filter((a) => a.id === 'vehDrive');
  assert.equal(menu.length, 12);
  assert.ok(menu.every((a) => a.to === 'LU Drive'));
  const fuel = LU.vehicle.fuelFor('hatch', LU.vehicle.hops('Elk Street', 'Domus Street'));
  assert.equal(LU.vehicle.drive('Domus Street', V, 12), 'arrived');
  assert.equal(V.money, 100000 - fuel);
  assert.equal(S(ctx).v.at, 'Domus Street');
  assert.equal(LU.vehicle.landing(), 'Domus Street');
  assert.equal(LU.vehicle.landing(), 'LU Scene');
  assert.ok(S(ctx).lic.skill > 0);
});

test('상태가 30 밑이면 고장 나 매매상 정비소로 끌려가고, 고쳐야 찾는다', () => {
  const { ctx, LU, V } = start({ money: 1000000 });
  give(ctx, 'hatch', { d: 10 });
  LU.vehicle.rand = () => 0;
  assert.equal(LU.vehicle.drive('Oxford Street', V, 12), 'broke');
  const v = S(ctx).v;
  const before = V.money;
  assert.equal(v.at, 'garage');
  assert.ok(v.bill > 0);
  assert.equal(LU.vehicle.driveBlocked(V), 'vehicle.why.notHere');
  const price = LU.vehicle.repairPrice(false);
  assert.ok(LU.vehicle.repair(V, false));
  assert.equal(V.money, before - price);
  assert.equal(v.at, 'Elk Street');
  assert.equal(v.d, 95);
});

test('검문에 차를 세우면 서류를 다 본다: 무면허·무보험은 벌금, 벌점 6, 차는 보관소', () => {
  const { ctx, LU, V } = start({ money: 100000 });
  give(ctx, 'hatch');
  LU.vehicle.rand = () => 0;
  assert.equal(LU.vehicle.drive('Oxford Street', V, 12), 'stop');
  const fines = law(ctx).fines.length;
  assert.equal(LU.vehicle.choose('pull', V), 'seized');
  assert.equal(law(ctx).fines.length, fines + 2);
  assert.equal(LU.vehicle.pointsNow(), 6);
  assert.equal(S(ctx).v.at, 'impound');
  // 경찰서 보관소에서 찾는다
  const r = rows(LU, 'Police Station', V).find((a) => a.id === 'vehRelease');
  assert.ok(r);
  const price = LU.vehicle.impoundPrice();
  V.money = price;
  assert.ok(LU.vehicle.release(V));
  assert.equal(S(ctx).v.at, 'Barb Street');
});

test('면허: 필기 → 실기, 벌점 12점이면 180일 정지, 음주운전 검문은 기소와 365일 정지', () => {
  const { ctx, LU, V } = start({ money: 1000000 });
  LU.vehicle.rand = () => 0;
  assert.equal(LU.vehicle.takeTest('car', V), null); // 필기가 먼저
  assert.ok(LU.vehicle.takeTest('theory', V).pass);
  assert.ok(LU.vehicle.takeTest('car', V).pass);
  assert.ok(LU.vehicle.licensed('car') && LU.vehicle.licensed('moped'));
  LU.vehicle.addPoints(6);
  LU.vehicle.addPoints(6);
  assert.ok(LU.vehicle.banned());
  assert.ok(LU.conditions.has('licenceBanned'));
  assert.equal(S(ctx).lic.ban, day(LU) + 180);
  // 음주
  S(ctx).lic.ban = null;
  give(ctx, 'hatch', { ins: { due: day(LU) + 20 } });
  V.drunk = 300;
  assert.equal(LU.vehicle.drive('Oxford Street', V, 23), 'stop');
  assert.equal(LU.vehicle.choose('pull', V), 'booked');
  assert.equal(S(ctx).lic.ban, day(LU) + 365);
  assert.ok(law(ctx).cases.some((c) => c.why === 'vehicle_dui'));
});

test('밟으면: 따돌리면 번호판이 찍혀 30일 찾아다니고(원본 범죄 수치 +), 못 따돌리면 사고·압수·기소', () => {
  const { ctx, LU, V } = start({ money: 100000 });
  give(ctx, 'sedan');
  LU.vehicle.rand = () => 0;
  LU.vehicle.drive('Oxford Street', V, 12);
  assert.equal(LU.vehicle.choose('run', V), 'escaped');
  assert.equal(S(ctx).v.hot, day(LU) + 30);
  assert.ok(V.crime.resisting.current >= 150);
  // 세워 둔 차를 찾아낸다
  game(ctx, at(3, 10), {}, 'Bedroom');
  assert.equal(S(ctx).v.at, 'impound');
  assert.ok(law(ctx).cases.some((c) => c.why === 'vehicle_evade'));
  // 못 따돌림
  const hurt = seen(LU, 'body:hurt');
  give(ctx, 'hatch', { at: 'Oxford Street' });
  LU.vehicle.rand = () => 0;
  LU.vehicle.drive('Elk Street', V, 12);
  LU.vehicle.rand = () => 0.99;
  assert.equal(LU.vehicle.choose('run', V), 'caught');
  assert.ok(hurt.length > 0);
  assert.equal(S(ctx).v.at, 'impound');
});

test('사람을 치고 달아나면 1년 죄책감·사고 자국, 정식 정비소에 맡기면 신고된다', () => {
  const { ctx, LU, V } = start({ money: 10000000 });
  give(ctx, 'hatch');
  const news = seen(LU, 'news:item');
  S(ctx).pend = { kind: 'ped', dest: 'Elk Street', from: 'Oxford Street' };
  assert.equal(LU.vehicle.choose('flee', V), 'fled');
  assert.ok(LU.conditions.has('crashGuilt'));
  assert.ok(S(ctx).v.evidence);
  assert.ok(news.some((n) => n.key === 'news.vehicle.hitrun'));
  S(ctx).v.d = 50;
  LU.vehicle.rand = () => 0;
  const r = LU.vehicle.repair(V, false);
  assert.ok(r.reported);
  assert.ok(law(ctx).cases.some((c) => c.why === 'vehicle_hitrun'));
  assert.ok(LU.vehicle.banned());
  assert.equal(S(ctx).v.at, 'impound');
});

test('사람을 치고 남으면: 보험이 없으면 피해자 가족이 소송, 조직 정비소는 흔적만 지운다', () => {
  const { ctx, LU, V } = start({ money: 10000000 });
  S(ctx).lic.car = true;
  give(ctx, 'hatch');
  S(ctx).pend = { kind: 'ped', dest: 'Elk Street', from: 'Oxford Street' };
  assert.equal(LU.vehicle.choose('stay', V), 'stayed');
  assert.ok(law(ctx).cases.some((c) => c.type === 'civil' && c.creditor === 'victim'));
  // 뺑소니 흔적은 조직 정비소에서
  S(ctx).v.evidence = true;
  S(ctx).v.d = 50;
  LU.vehicle.rand = () => 0;
  const r = LU.vehicle.repair(V, true);
  assert.ok(!r.reported);
  assert.equal(S(ctx).v.evidence, false);
});

test('세워 두기: 단속 거리에 두면 딱지, 이틀이면 견인, 보관소 28일이면 경매', () => {
  const { ctx, LU } = start({ money: 0 });
  give(ctx, 'hatch', { at: 'High Street' });
  const fines = law(ctx).fines.length;
  game(ctx, at(3, 10), {}, 'Bedroom');
  assert.ok(law(ctx).fines.length > fines);
  game(ctx, at(4, 10), {}, 'Bedroom');
  assert.equal(S(ctx).v.at, 'impound');
  game(ctx, at(33, 10), {}, 'Bedroom');
  assert.equal(S(ctx).v, null);
  // 집 앞(고아원 도무스 거리)은 딱지·견인이 없다
  give(ctx, 'hatch', { at: 'Domus Street' });
  const f2 = law(ctx).fines.length;
  game(ctx, at(50, 10), {}, 'Bedroom');
  assert.equal(S(ctx).v.at, 'Domus Street');
  assert.equal(law(ctx).fines.length, f2);
});

test('도난: 보험이 있으면 보험금 70%, 할부는 그대로 남는다', () => {
  const { ctx, LU, V } = start({ money: 0 });
  LU.vehicle.MODELS.hatch.steal = 1;
  const v = give(ctx, 'hatch', { at: 'Wolf Street', ins: { due: day(LU) + 20 } });
  S(ctx).fin = { vid: v.id, left: 10, pay: 10000, owed: 100000, due: day(LU) + 20, missed: 0 };
  const pay = Math.round((LU.vehicle.value(v) * 0.7) / 100) * 100;
  game(ctx, at(3, 10), {}, 'Bedroom');
  assert.equal(S(ctx).v, null);
  assert.ok(Math.abs(V.money - pay) <= 200);
  assert.ok(S(ctx).fin);
});

test('보험·세금: 28일마다 보험료, 못 내면 끊김. 세금을 60일 밀리면 족쇄, 시청에서 내면 풀림', () => {
  const { ctx, LU } = start({ money: 0 });
  give(ctx, 'hatch', { at: 'Domus Street', ins: { due: day(LU) + 1 }, taxDue: day(LU) + 1 });
  game(ctx, at(3, 10), { money: 0 }, 'Bedroom');
  assert.equal(S(ctx).v.ins, null);
  assert.ok(S(ctx).v.taxOwed > 0);
  game(ctx, at(65, 10), { money: 0 }, 'Bedroom');
  assert.ok(S(ctx).v.clamp);
  assert.ok(rows(LU, 'Domus Street', ctx.State.variables).some((a) => a.label === 'vehicle.clampNote'));
  const V = game(ctx, at(66, 11), { money: 10000000 }, 'Town Hall');
  assert.ok(rows(LU, 'Town Hall', V).some((a) => a.id === 'vehTax'));
  assert.ok(LU.vehicle.payTax(V));
  assert.equal(S(ctx).v.clamp, false);
});

test('밤에 공구함이 있으면 차를 훔치고, 폐차장에 넘기면 값의 15%, 내 차를 넘기고 신고하면 14일 뒤 보험금', () => {
  const { ctx, LU } = start({ money: 0 });
  let V = game(ctx, at(2, 23), {}, 'Wolf Street');
  assert.equal(rows(LU, 'Wolf Street', V).find((a) => a.id === 'vehSteal').disabled, 'vehicle.why.tool');
  LU.items.add('toolbox', 1, { q: 'std' });
  LU.rng.random = () => 0.99; // 법: 안 잡힘
  const r = LU.vehicle.steal('Wolf Street', V, 23);
  assert.equal(r.caught, false);
  const v = S(ctx).v;
  assert.ok(v.stolen && v.rep > LU.clock.now());
  assert.equal(LU.vehicle.sellBlocked(), 'vehicle.why.stolenSell');
  const price = LU.vehicle.chopPrice();
  V = game(ctx, at(2, 23, 30), {}, 'LU Den');
  assert.ok(rows(LU, 'LU Den', V).some((a) => a.id === 'vehChop'));
  LU.vehicle.chop(V, false);
  assert.equal(V.money, price);
  // 보험 사기
  give(ctx, 'sedan', { ins: { due: day(LU) + 20 } });
  LU.vehicle.chop(V, true);
  assert.ok(S(ctx).fraud);
  LU.vehicle.rand = () => 0;
  game(ctx, at(17, 12), {}, 'Bedroom');
  assert.equal(S(ctx).fraud, null);
  assert.ok(law(ctx).cases.some((c) => c.why === 'vehicle_fraud'));
});

test('한탕 도주: 내 차를 쓰면 보탬이 되지만 번호판이 내 이름이다', () => {
  const { ctx, LU } = start();
  const q = {};
  LU.events.emit('vehicle:getaway', q);
  assert.equal(q.bonus, undefined);
  give(ctx, 'van');
  LU.events.emit('vehicle:getaway', q);
  assert.equal(q.bonus, 0.15);
  assert.equal(q.traceable, true);
  const q2 = {};
  give(ctx, 'bike');
  LU.events.emit('vehicle:getaway', q2);
  assert.equal(q2.bonus, undefined);
});

test('이름을 바꾸면 면허·보험·할부는 옛 이름에 남고, 차 서류가 안 맞는다', () => {
  const { ctx, LU } = start();
  S(ctx).lic = { theory: true, moped: true, car: true, skill: 0.5, points: [{ n: 3, day: day(LU) }], ban: null };
  give(ctx, 'hatch', { ins: { due: day(LU) + 20 } });
  S(ctx).fin = { vid: 99, left: 3, pay: 1000, owed: 3000, due: day(LU) + 5, missed: 0 };
  LU.events.emit('identity:changed', { kind: 'wash', gen: 1, q: 0.5 });
  assert.equal(S(ctx).lic.car, false);
  assert.equal(S(ctx).lic.skill, 0.5);
  assert.equal(S(ctx).fin, null);
  assert.equal(S(ctx).v.ins, null);
  assert.equal(S(ctx).v.oldName, true);
});

test('탈것 난수는 자기 씨앗으로 굴린다', () => {
  const { ctx, LU, V } = start({ money: 100000 });
  LU.vehicle.rand = null;
  give(ctx, 'hatch');
  const core = LU.state.core().rng;
  LU.vehicle.lot();
  LU.vehicle.drive('Oxford Street', V, 12);
  assert.equal(LU.state.core().rng, core);
  assert.ok(S(ctx).rng != null);
});

test('예전 세이브(스키마 27)에도 탈것 칸이 생긴다', () => {
  const ctx = loadMod();
  ctx.State.variables.lu = { schema: 27, core: { lang: 'ko' }, sys: {}, conds: [] };
  ctx.LU.state.ensure();
  assert.equal(ctx.State.variables.lu.schema, ctx.LU.state.SCHEMA);
  same(ctx.LU.state.sys('vehicle').v, null);
});
