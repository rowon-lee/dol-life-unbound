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
/** 한탕만 보게: 도시·권력·강도·감기·뒷골목 단속·경찰 검문을 끈다 */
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
  LU.crew.RULE.promote = 0;
  LU.police.rand = () => 0.99;
  LU.heist.rand = () => 0.5;
  return ctx;
}
/** 행동대원(서열 2) 식구로 시작 */
function start(extra) {
  const ctx = calm();
  const V = game(ctx, at(2, 20), Object.assign({ money: 0, crime: crimeVars(), outside: 0 }, extra || {}), 'LU Den');
  const c = ctx.LU.state.sys('crew');
  Object.assign(c, { rank: 2, rep: 50, gigs: 20, joined: ctx.LU.state.core().day - 40, duesPaid: ctx.LU.state.core().day });
  ctx.LU.crew.sync();
  return { ctx, LU: ctx.LU, V };
}
const S = (ctx) => ctx.LU.state.sys('heist');
const law = (ctx) => ctx.LU.state.sys('law');
const keys = (ctx) => (law(ctx).scene ? law(ctx).scene.lines.map((l) => l.key) : []);
const rows = (LU, passage, V) => LU.actions.available(passage, V);
function seen(LU, ev) {
  const got = [];
  LU.events.on(ev, (e) => got.push(e || {}));
  return got;
}
/** 공범 한 명을 직접 붙인다 */
function partner(ctx, role, o) {
  const x = Object.assign({ n: 900 + S(ctx).plan.crew.length, nick: 3, role, skill: 0.8, cut: 0.2, loyal: 0.9 }, o || {});
  S(ctx).plan.crew.push(x);
  return x;
}

test('큰 건은 행동대원부터 사무실에서 잡고, 한 번에 하나, 끝나면 30일은 쉰다', () => {
  const { ctx, LU, V } = start();
  const plans = rows(LU, 'LU Den', V).filter((a) => a.id === 'heistPlan');
  same(plans.map((a) => a.arg), ['pawn', 'pharmacy', 'jewelry', 'mansion', 'armored', 'bank']);
  assert.ok(plans.every((a) => !a.disabled));
  // 막내면 의논에 끼지 못한다
  LU.state.sys('crew').rank = 1;
  LU.crew.sync();
  assert.ok(!rows(LU, 'LU Den', V).some((a) => a.id === 'heistPlan'));
  LU.state.sys('crew').rank = 2;
  LU.crew.sync();
  assert.ok(LU.heist.startPlan('pawn'));
  assert.equal(LU.heist.planBlocked(), 'heist.why.planning');
  assert.ok(rows(LU, 'LU Den', V).some((a) => a.label === 'heist.planNote'));
  S(ctx).plan = null;
  S(ctx).last = LU.state.core().day;
  const a = rows(LU, 'LU Den', V).find((x) => x.id === 'heistPlan');
  assert.equal(a.disabled, 'heist.why.cooldownDays');
  assert.equal(a.disabledVars.days, 30);
});

test('사전 조사는 정보를 25씩 채우고, 눈에 띄면 표적 경계가 오른다', () => {
  const { ctx, LU } = start();
  LU.heist.startPlan('bank');
  LU.heist.rand = () => 0.99;
  let r = LU.heist.caseIt();
  assert.equal(r.intel, 25);
  assert.equal(r.seen, false);
  LU.heist.rand = () => 0;
  r = LU.heist.caseIt();
  assert.equal(r.intel, 50);
  assert.equal(r.seen, true);
  assert.ok(S(ctx).alert.bank > 0);
  // 표적 자리에서만 조사·실행 줄이 붙는다
  const V = game(ctx, at(2, 22), {}, 'Office Lobby');
  const go = rows(LU, 'Office Lobby', V).find((a) => a.id === 'heistGo');
  assert.equal(go.disabled, 'heist.why.hours');
  assert.ok(rows(LU, 'Office Lobby', V).some((a) => a.id === 'heistCase'));
  assert.ok(!rows(LU, 'Pharmacy', V).some((a) => a.id === 'heistCase'));
});

test('공범은 표적이 받는 수까지만, 장비는 현금으로 산다', () => {
  const { ctx, LU } = start({ money: 100000 });
  LU.heist.startPlan('pawn');
  const list = LU.heist.roster();
  assert.equal(list.length, 4);
  assert.ok(LU.heist.hire(list[0].n));
  assert.equal(LU.heist.hire(list[0].n), null);
  assert.equal(LU.heist.hire(list[1].n), null); // 전당포는 한 명까지
  const V = ctx.State.variables;
  const price = LU.heist.gearPrice('gloves');
  assert.ok(LU.heist.buyGear('gloves', V));
  assert.equal(V.money, 100000 - price);
  assert.equal(LU.heist.buyGear('gloves', V), null);
});

test('잘 끝나면 공범 몫을 떼고 현금을 받고, 원본 범죄 수치가 올라 경찰 수배가 오른다', () => {
  const { ctx, LU } = start();
  const news = seen(LU, 'news:item');
  LU.heist.startPlan('pawn');
  S(ctx).plan.intel = 100;
  S(ctx).plan.gear.gloves = true;
  partner(ctx, 'cracker', { cut: 0.25 });
  LU.heist.rand = () => 0;
  const V = ctx.State.variables;
  const r = LU.heist.execute(V, 'LU Pawnshop');
  assert.equal(r.out, 'clean');
  assert.equal(r.mine, Math.round((r.gross * 0.75) / 100) * 100);
  assert.equal(V.money, r.mine);
  assert.equal(V.crime.thievery.current, 250);
  assert.equal(S(ctx).plan, null);
  assert.equal(S(ctx).last, LU.state.core().day);
  assert.ok(news.some((n) => n.key === 'news.heist.pawn'));
  assert.equal(S(ctx).threats.length, 0); // 장갑을 꼈고 공범은 믿을 만했다
  // 다음 화면에서 경찰 수배가 오른다
  game(ctx, at(2, 21), {}, 'LU Den');
  assert.ok(LU.police.level() >= 1);
});

test('도주에 실패하면 법이 바로 처리한다(훈방 없이 기소, 3단계 수배면 판결실)', () => {
  const { ctx, LU } = start({ money: 50000 });
  LU.heist.startPlan('pawn');
  LU.heist.rand = () => 0.99;
  let r = LU.heist.execute(ctx.State.variables, 'LU Pawnshop');
  assert.equal(r.out, 'caught');
  assert.equal(r.booked, 'charged');
  assert.ok(law(ctx).cases.some((c) => c.why === 'heist_pawn'));
  assert.ok(keys(ctx).includes('heist.caught'));
  // 수배 3단계
  LU.police.addHeat(50);
  S(ctx).last = null;
  LU.heist.startPlan('mansion');
  r = LU.heist.execute(ctx.State.variables, 'Danube Street');
  assert.equal(r.booked, 'arrest');
});

test('일련번호 지폐는 쓸수록 추적되고, 사무실에서 30% 떼고 세탁하면 끝난다', () => {
  const { ctx, LU } = start();
  LU.heist.startPlan('bank');
  S(ctx).plan.intel = 100;
  S(ctx).plan.gear = { gloves: true, drill: true, van: true };
  LU.heist.rand = () => 0;
  let V = ctx.State.variables;
  const r = LU.heist.execute(V, 'Office Lobby');
  assert.equal(r.out, 'clean');
  assert.ok(S(ctx).hot && S(ctx).hot.amount === r.mine);
  assert.ok(LU.conditions.has('hotMoney'));
  // 다 써 버리면 추적된다
  LU.heist.rand = () => 0.5;
  V = game(ctx, at(3, 12), { money: 0 }, 'LU Den');
  assert.equal(S(ctx).hot, null);
  assert.ok(law(ctx).cases.some((c) => c.why === 'heist_bank'));
  assert.ok(!LU.conditions.has('hotMoney'));
  // 세탁
  S(ctx).hot = { amount: 100000, until: LU.state.core().day + 30, cash: 100000 };
  V.money = 100000;
  const l = LU.heist.launder(V);
  assert.equal(l.fee, 30000);
  assert.equal(V.money, 70000);
  assert.equal(S(ctx).hot, null);
});

test('장물은 사무실에서 35%, 전당포 뒷문에서 45%(걸릴 수 있다)', () => {
  const { ctx, LU } = start();
  const V = ctx.State.variables;
  S(ctx).goods = 100000;
  LU.heist.rand = () => 0.5;
  assert.equal(LU.heist.fence('den', V).got, 35000);
  assert.equal(V.money, 35000);
  S(ctx).goods = 100000;
  assert.equal(LU.heist.fence('pawn', V).got, 45000);
  S(ctx).goods = 100000;
  LU.heist.rand = () => 0;
  assert.ok(LU.heist.fence('pawn', V).caught);
  assert.equal(S(ctx).goods, 0);
  assert.ok(keys(ctx).includes('heist.fenceCaught'));
});

test('믿음 낮은 공범: 미리 흘리면 매복(스캐너가 있으면 접고 돌아섬), 안 나오기도 한다', () => {
  const { ctx, LU } = start();
  LU.heist.startPlan('jewelry');
  S(ctx).plan.gear.scanner = true;
  partner(ctx, 'muscle', { loyal: 0.05 });
  LU.heist.rand = () => 0;
  let r = LU.heist.execute(ctx.State.variables, 'Shopping Centre');
  // 믿음 0.05는 안 나온다(flake)
  assert.equal(r.out, 'abort');
  assert.ok(r.lines.some((l) => l.key === 'heist.flake'));
  assert.ok(r.lines.some((l) => l.key === 'heist.scannerAbort'));
  // 스캐너 없이 매복에 걸리면 잡힌다
  S(ctx).last = null;
  LU.heist.startPlan('jewelry');
  partner(ctx, 'driver', { loyal: 0.1 });
  LU.heist.rand = () => 0.5; // 0.5 ≥ 0.3이라 나오긴 한다
  r = LU.heist.execute(ctx.State.variables, 'Shopping Centre');
  assert.equal(r.out, 'caught');
  assert.ok(r.lines.some((l) => l.key === 'heist.ambush'));
});

test('경비원과 부딪히면 사람이 다치고(1년 죄책감·신문), 혐의가 강도상해가 된다', () => {
  const { ctx, LU } = start();
  const news = seen(LU, 'news:item');
  LU.heist.startPlan('armored');
  partner(ctx, 'muscle', { skill: 0.9 });
  // 들어가기 실패(0.99) 뒤 경비원(0) 다침(0), 도주 실패(0.99)
  const seq = [0.99, 0, 0, 0.99];
  let i = 0;
  LU.heist.rand = () => (i < seq.length ? seq[i++] : 0.99);
  const r = LU.heist.execute(ctx.State.variables, 'High Street');
  assert.equal(r.out, 'caught');
  assert.ok(LU.conditions.has('heistBlood'));
  assert.ok(news.some((n) => n.key === 'news.heist.blood'));
  assert.ok(law(ctx).cases.some((c) => c.why === 'heist_blood'));
});

test('입막음 돈을 기한 안에 못 주면 공범이 불고, 장갑 없이 한 일은 지문으로 돌아온다', () => {
  const { ctx, LU } = start();
  const day = LU.state.core().day;
  S(ctx).blackmail = { nick: 2, amount: 50000, due: day + 7, k: 'pawn', asked: false };
  S(ctx).threats.push({ kind: 'prints', day: day + 3, k: 'mansion' });
  game(ctx, at(3, 12), {}, 'LU Den');
  assert.equal(S(ctx).blackmail.asked, true);
  let V = game(ctx, at(3, 21), {}, 'LU Den');
  assert.ok(rows(LU, 'LU Den', V).some((a) => a.id === 'heistHush'));
  game(ctx, at(6, 12), {}, 'LU Den');
  assert.ok(law(ctx).cases.some((c) => c.why === 'heist_mansion'));
  game(ctx, at(11, 12), {}, 'LU Den');
  assert.equal(S(ctx).blackmail, null);
  assert.ok(law(ctx).cases.some((c) => c.why === 'heist_pawn'));
});

test('계획은 21일이 지나면 깨진다', () => {
  const { ctx, LU } = start();
  LU.heist.startPlan('pharmacy');
  game(ctx, at(25, 12), {}, 'LU Den');
  assert.equal(S(ctx).plan, null);
});

test('한탕 난수는 자기 씨앗으로 굴린다', () => {
  const { ctx, LU } = start();
  LU.heist.rand = null;
  const core = LU.state.core().rng;
  LU.heist.startPlan('pawn');
  LU.heist.roster();
  LU.heist.caseIt();
  assert.equal(LU.state.core().rng, core);
  assert.ok(S(ctx).rng != null);
});

test('예전 세이브(스키마 26)에도 한탕 칸이 생긴다', () => {
  const ctx = loadMod();
  ctx.State.variables.lu = { schema: 26, core: { lang: 'ko' }, sys: {}, conds: [] };
  ctx.LU.state.ensure();
  assert.equal(ctx.State.variables.lu.schema, ctx.LU.state.SCHEMA);
  assert.equal(ctx.LU.state.sys('heist').plan, null);
});

test('공범 후보 별명은 겹치지 않는다', () => {
  const { LU } = start();
  LU.heist.rand = () => 0.3; // 모두 같은 별명이 나올 굴림
  LU.heist.startPlan('bank');
  const nicks = LU.heist.roster().map((x) => x.nick);
  assert.equal(new Set(nicks).size, nicks.length);
});

test('내 차로 도망치면 도주가 쉬워지지만 번호판이 찍혀 나중에 기소될 수 있다', () => {
  const { ctx, LU } = start();
  LU.state.sys('vehicle').v = { id: 1, k: 'van', d: 80, value: 300000, stolen: false, at: 'Harvest Street', clamp: false };
  LU.heist.startPlan('pawn');
  S(ctx).plan.intel = 100;
  S(ctx).plan.gear.gloves = true;
  LU.heist.rand = () => 0;
  const r = LU.heist.execute(ctx.State.variables, 'LU Pawnshop');
  assert.equal(r.out, 'clean');
  assert.ok(r.lines.some((l) => l.key === 'heist.ownCar'));
  const t = S(ctx).threats.find((x) => x.kind === 'plate');
  assert.ok(t);
  game(ctx, at(2 + 45, 12), {}, 'LU Den');
  assert.ok(law(ctx).cases.some((c) => c.why === 'heist_pawn'));
});
