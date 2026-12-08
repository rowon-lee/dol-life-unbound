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

function game(ctx, hours, extra, passage) {
  const V = ctx.State.variables;
  ctx.State.passage = passage || 'Bedroom';
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  ctx.LU.events.emit('passage:end', V);
  return V;
}
/** 가게만 보게: 도시·권력·강도·감기·뒷골목·경찰·탈것과 가게의 우연한 일(불·점검·자릿세·털이)을 끈다 */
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
  const B = LU.business;
  B.rand = () => 0.5;
  for (const K of Object.values(B.KINDS)) {
    K.fire = 0;
    if (K.raid) K.raid = 0;
    if (K.fights) K.fights = 0;
  }
  B.RULE.inspect.rate = 0;
  B.RULE.vend.rate = 0;
  B.RULE.burglary = 0;
  B.RULE.staff.quit = 0;
  B.RULE.protect.after = [9999, 9999];
  B.RULE.noise = 0;
  return ctx;
}
function start(extra) {
  const ctx = calm();
  const V = game(ctx, at(2, 10), Object.assign({ money: 0, crime: crimeVars(), outside: 0 }, extra || {}), 'LU Realty');
  graduate(ctx);
  return { ctx, LU: ctx.LU, V };
}
const S = (ctx) => ctx.LU.state.sys('business');
const law = (ctx) => ctx.LU.state.sys('law');
const rows = (LU, passage, V) => LU.actions.available(passage, V);
const day = (LU) => LU.state.core().day;
/** 매물 하나를 정해 두고 바로 계약한다 */
function open(ctx, k, V, o) {
  const s = S(ctx);
  const x = Object.assign({ n: 777, k, key: ctx.LU.business.KINDS[k].key[0], flaw: null, land: 'decent' }, o || {});
  s.list = { day: day(ctx.LU), list: [x] };
  const r = ctx.LU.business.lease(x.n, V);
  assert.ok(r, '계약');
  return s.b;
}
/** 졸업한 것으로(학적에 적어 두어 다음 정산에도 남는다) */
function graduate(ctx) {
  ctx.LU.education.fill(ctx.LU.state.sys('education')).school.status = 'graduated';
  ctx.LU.conditions.apply('graduate', { severity: 1 });
}
/** 뒷골목 서열(1 막내, 2 행동대원) */
function crew(ctx, rank) {
  ctx.LU.state.sys('crew').rank = rank;
  ctx.LU.crew.sync();
}
function staff(b, n, o) {
  for (let i = 0; i < n; i++) b.staff.push(Object.assign({ n: 500 + i, nick: i, wage: 10000, skill: 1, honest: 1, since: 0 }, o || {}));
}
function seen(LU, ev) {
  const got = [];
  LU.events.on(ev, (e) => got.push(e || {}));
  return got;
}

test('부동산: 매물 셋, 학생은 계약 못 하고, 계약하면 권리금·보증금·첫 월세가 한 번에 나가고 가게는 하나뿐', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = game(ctx, at(2, 10), { money: 10000000, crime: crimeVars() }, 'LU Realty');
  const r = rows(LU, 'LU Realty', V).filter((a) => a.id === 'bizLease');
  assert.equal(r.length, 3);
  assert.ok(r.every((a) => a.disabled === 'biz.why.school'));
  LU.conditions.apply('graduate', { severity: 1 });
  const x = LU.business.listings()[0];
  const t = LU.business.terms(x);
  assert.equal(t.total, t.key + t.deposit + t.rent);
  assert.ok(LU.business.lease(x.n, V));
  assert.equal(V.money, 10000000 - t.total);
  assert.equal(S(ctx).b.at, LU.business.KINDS[x.k].street);
  assert.equal(LU.business.leaseBlocked(LU.business.listings()[0]), 'biz.why.own');
  // 일요일(8일째)에는 매물 줄이 없다
  const V2 = game(ctx, at(8, 12), {}, 'LU Realty');
  assert.equal(rows(LU, 'LU Realty', V2).filter((a) => a.id === 'bizLease').length, 0);
});

test('가게 거리에 "내 가게로"가 붙고, 가게 안에서는 장사하는 시각에만 가게를 볼 수 있다', () => {
  const { ctx, LU, V } = start({ money: 10000000 });
  open(ctx, 'diner', V);
  const st = rows(LU, 'Nightingale Street', V);
  assert.ok(st.some((a) => a.label === 'biz.goShop' && a.to === 'LU Shop'));
  assert.equal(rows(LU, 'Domus Street', V).filter((a) => a.label === 'biz.goShop').length, 0);
  const shop = rows(LU, 'LU Shop', V);
  const shift = shop.find((a) => a.id === 'bizShift');
  assert.ok(shift && !shift.disabled);
  assert.ok(shop.some((a) => a.last && a.to === 'Nightingale Street'));
  const V2 = game(ctx, at(2, 23), {}, 'LU Shop');
  assert.equal(rows(LU, 'LU Shop', V2).find((a) => a.id === 'bizShift').disabled, 'biz.why.hours');
  // 술집은 자정을 넘겨 장사한다
  assert.ok(LU.business.inHours('bar', 1));
  assert.ok(!LU.business.inHours('bar', 12));
});

test('주인이 가게를 보면 금고에 돈이 쌓이고 평판이 오르지만 지친다', () => {
  const { ctx, LU, V } = start({ money: 10000000 });
  const b = open(ctx, 'diner', V);
  const rep = b.rep;
  const r = LU.business.shift(V, 12);
  assert.ok(r.net > 0);
  assert.equal(b.till, r.net);
  assert.ok(b.rep > rep);
  assert.equal(V.tiredness, LU.business.RULE.shiftTired);
  const got = LU.business.collect(V);
  assert.equal(got.got, r.net);
  assert.equal(b.till, 0);
});

test('일손이 없으면 장사가 안 되고 공과금만 나간다. 직원을 뽑으면 매출이 금고에 쌓이고, 빨래방은 사람 없이 돈다', () => {
  const { ctx, LU, V } = start({ money: 10000000 });
  const b = open(ctx, 'diner', V);
  const before = V.money;
  game(ctx, at(3, 10), {}, 'Bedroom');
  assert.equal(b.till, 0);
  assert.ok(V.money < before); // 공과금
  staff(b, 2);
  game(ctx, at(4, 10), {}, 'Bedroom');
  assert.ok(b.till > 0);
  assert.ok(b.books.rev > 0);
  // 빨래방
  const c = calm();
  const V2 = game(c, at(2, 10), { money: 10000000, crime: crimeVars() }, 'LU Realty');
  graduate(c);
  const l = open(c, 'laundry', V2);
  game(c, at(3, 10), {}, 'Bedroom');
  assert.ok(l.till > 0);
});

test('직원 후보는 셋, 필요 인원 + 1까지 뽑고, 정직하지 않은 직원은 금고에서 몰래 뗀다', () => {
  const { ctx, LU, V } = start({ money: 10000000 });
  const b = open(ctx, 'diner', V);
  const c = LU.business.candidates();
  assert.equal(c.length, 3);
  for (const x of c.slice()) LU.business.hire(x.n);
  assert.equal(b.staff.length, 3);
  LU.business.dismiss(b.staff[0].n);
  assert.equal(b.staff.length, 2);
  for (const x of b.staff) {
    x.honest = 0;
    x.skill = 1;
  }
  game(ctx, at(3, 10), {}, 'Bedroom');
  assert.ok(b.skimmed > 0);
});

test('급여를 두 주 못 주면 직원이 다 그만두고 밀린 급여 소송을 건다', () => {
  const { ctx, LU, V } = start({ money: 10000000 });
  const b = open(ctx, 'diner', V);
  staff(b, 2, { wage: 1000000 });
  b.open = false;
  game(ctx, at(10, 10), { money: 0 }, 'Bedroom');
  assert.equal(b.unpaid, 1);
  game(ctx, at(17, 10), { money: 0 }, 'Bedroom');
  assert.equal(b.staff.length, 0);
  assert.ok(law(ctx).cases.some((x) => x.type === 'civil' && x.creditor === 'staff'));
});

test('월세를 두 번 못 내면 쫓겨나 보증금을 잃고, 모자란 돈은 건물주 소송, 120일 동안 망한 기억', () => {
  const { ctx, LU, V } = start({ money: 10000000 });
  const b = open(ctx, 'bar', V);
  b.deposit = 0;
  b.open = false;
  const ev = seen(LU, 'business:closed');
  game(ctx, at(31, 10), { money: 0 }, 'Bedroom');
  assert.equal(S(ctx).b.rentMissed, 1);
  game(ctx, at(59, 10), { money: 0 }, 'Bedroom');
  assert.equal(S(ctx).b, null);
  assert.equal(ev[0].why, 'evicted');
  assert.ok(LU.conditions.has('bizFailed'));
  assert.ok(law(ctx).cases.some((x) => x.type === 'civil' && x.creditor === 'landlord'));
});

test('세금: 등록하면 91일마다 장부 이익의 20%, 줄여 적으면 덜 내고, 조사에 걸리면 가산세와 기소', () => {
  const { ctx, LU, V } = start({ money: 100000000 });
  const b = open(ctx, 'laundry', V);
  // 등록 안 하면 세금이 없다
  game(ctx, at(100, 10), {}, 'Bedroom');
  assert.equal(law(ctx).fines.length, 0);
  // 시청에서 등록
  const hall = game(ctx, at(100, 11), {}, 'Town Hall');
  assert.ok(rows(LU, 'Town Hall', hall).some((a) => a.id === 'bizRegister'));
  LU.business.register(hall);
  assert.ok(b.reg);
  b.open = false;
  b.till = 0;
  b.books = { rev: 1000000, cost: 0, mixed: 0, from: day(LU) };
  b.taxDue = day(LU) + 1;
  const m = hall.money;
  game(ctx, at(102, 10), {}, 'Bedroom');
  const paid = m - hall.money;
  assert.ok(paid >= 200000 * 0.9); // 공과금이 장부 비용으로 들어가 이익이 조금 줄고, 월세도 섞여 나갈 수 있다
  // 60% 줄여 적고 조사에 걸린다
  b.cook = 0.6;
  b.books = { rev: 1000000, cost: 0, mixed: 0, from: day(LU) };
  b.taxDue = day(LU) + 1;
  LU.business.rand = () => 0;
  const audit = seen(LU, 'business:audited');
  game(ctx, at(104, 10), {}, 'Bedroom');
  assert.equal(audit.length, 1);
  assert.ok(law(ctx).fines.some((f) => f.why === 'biz_tax'));
  assert.ok(law(ctx).cases.some((x) => x.type === 'criminal' && x.why === 'biz_tax_evasion'));
});

test('위생 점검: 등록·신고 없이 장사하면 미신고 벌금, 청결이 낮으면 벌금·7일 영업정지·평판 하락', () => {
  const { ctx, LU, V } = start({ money: 10000000 });
  const b = open(ctx, 'diner', V);
  staff(b, 2);
  LU.business.RULE.inspect.rate = 1;
  game(ctx, at(3, 10), {}, 'Bedroom');
  assert.ok(law(ctx).fines.some((f) => f.why === 'biz_unregistered'));
  assert.ok(!LU.business.trading(b));
  b.shut = null;
  b.reg = true;
  b.permit = true;
  b.clean = 0;
  const rep = b.rep;
  LU.business.rand = () => 0.5; // 통과 확률 0.2 < 0.5 → 떨어짐
  game(ctx, at(4, 10), {}, 'Bedroom');
  assert.ok(law(ctx).fines.some((f) => f.why === 'biz_hygiene'));
  assert.ok(b.shut > day(LU));
  assert.ok(b.rep < rep);
  // 봉투가 있으면 넘어간다
  b.shut = null;
  b.envelope = true;
  b.clean = 30;
  const pass = seen(LU, 'business:inspected');
  game(ctx, at(5, 10), {}, 'Bedroom');
  assert.equal(pass[pass.length - 1].pass, true);
});

test('허가 없는 포장마차는 단속에 걸려 벌금, 수레를 뺏기면 끝', () => {
  const { ctx, LU, V } = start({ money: 10000000 });
  open(ctx, 'stall', V);
  LU.business.RULE.vend.rate = 1;
  LU.business.rand = () => 0.1;
  game(ctx, at(3, 10), {}, 'Bedroom');
  assert.equal(S(ctx).b, null);
  assert.ok(law(ctx).fines.some((f) => f.why === 'biz_vending'));
  assert.ok(LU.conditions.has('bizFailed'));
});

test('자릿세: 요구가 오고, 내면 주마다 빠지고, 안 내면 유리창 → 폭행 → 불. 식구 가게는 면제', () => {
  const { ctx, LU, V } = start({ money: 10000000 });
  const b = open(ctx, 'shop', V);
  b.proAt = day(LU) + 1;
  game(ctx, at(4, 10), {}, 'Bedroom');
  assert.ok(b.pro && b.pro.pay);
  const amount = b.pro.amount;
  const m = V.money;
  game(ctx, at(11, 10), {}, 'Bedroom');
  assert.ok(m - V.money >= amount);
  assert.equal(b.pro.stage, 0);
  LU.business.togglePay();
  const hurt = seen(LU, 'city:assaulted');
  game(ctx, at(18, 10), {}, 'Bedroom');
  assert.equal(b.pro.stage, 1);
  assert.ok(LU.conditions.has('bizThreat'));
  game(ctx, at(25, 10), {}, 'Bedroom');
  assert.equal(hurt.length, 1);
  const closed = seen(LU, 'business:closed');
  game(ctx, at(32, 10), {}, 'Bedroom');
  assert.equal(S(ctx).b, null);
  assert.equal(closed[0].why, 'fire');
  // 식구면 요구가 없다
  const c = start({ money: 10000000 });
  const b2 = open(c.ctx, 'shop', c.V);
  crew(c.ctx, 1);
  b2.proAt = day(c.LU) + 1;
  game(c.ctx, at(5, 10), {}, 'Bedroom');
  assert.equal(b2.pro, null);
});

test('경찰서 신고: 되면 120일 조용하고, 안 되면 자릿세가 1.5배로 오르고 바로 걷으러 온다', () => {
  const { ctx, LU, V } = start({ money: 10000000 });
  const b = open(ctx, 'shop', V);
  b.pro = { amount: 3000, due: day(LU) + 7, stage: 0, pay: true };
  const st = game(ctx, at(2, 12), {}, 'Police Station');
  assert.ok(rows(LU, 'Police Station', st).some((a) => a.id === 'bizReport'));
  LU.business.rand = () => 0.9;
  assert.equal(LU.business.report().ok, false);
  assert.equal(b.pro.amount, 4500);
  assert.equal(b.pro.pay, false);
  LU.business.rand = () => 0;
  assert.equal(LU.business.report().ok, true);
  assert.equal(b.pro, null);
  assert.ok(LU.business.exempt(b));
});

test('불: 보험 든 지 28일이 넘었으면 권리금의 70%, 불을 맡기면 14일 뒤 보험금이나 방화 기소', () => {
  const { ctx, LU, V } = start({ money: 10000000 });
  let b = open(ctx, 'diner', V);
  LU.business.insure(V);
  b.ins.since = day(LU) - 40;
  const worth = LU.business.worth(b);
  LU.business.KINDS.diner.fire = 1;
  const m = V.money;
  game(ctx, at(3, 10), {}, 'Bedroom');
  assert.equal(S(ctx).b, null);
  assert.ok(V.money - m >= Math.round((worth * 0.7) / 100) * 100 - 5000);
  LU.business.KINDS.diner.fire = 0;
  // 맡긴 불: 보험 든 지 60일 안이면 더 잘 들킨다
  S(ctx).list = { day: day(LU), list: [{ n: 888, k: 'diner', key: 300000, flaw: null, land: 'decent' }] };
  LU.business.lease(888, V);
  b = S(ctx).b;
  LU.business.insure(V);
  b.ins.since = day(LU) - 30;
  assert.equal(LU.business.arsonBlocked(), null);
  LU.business.orderArson(V);
  game(ctx, at(4, 10), {}, 'Bedroom');
  assert.equal(S(ctx).b, null);
  assert.ok(S(ctx).claim && S(ctx).claim.risk > LU.business.RULE.arson.caught);
  LU.business.rand = () => 0;
  game(ctx, at(19, 10), {}, 'Bedroom');
  assert.ok(law(ctx).cases.some((x) => x.type === 'criminal' && x.why === 'biz_arson'));
});

test('하우스: 식구 행동대원부터 컨테이너 사무실에서 차리고, 단속되면 금고를 뺏기고 기소된다', () => {
  const { ctx, LU, V } = start({ money: 10000000 });
  crew(ctx, 1);
  const night = game(ctx, at(2, 22), {}, 'LU Den');
  const r = rows(LU, 'LU Den', night).find((a) => a.id === 'bizDen');
  assert.equal(r.disabled, 'biz.why.rank');
  crew(ctx, 2);
  assert.ok(LU.business.openDen(night));
  const b = S(ctx).b;
  assert.equal(b.k, 'den');
  assert.equal(b.at, 'Mer Street');
  staff(b, 2);
  game(ctx, at(3, 22), {}, 'Bedroom');
  assert.ok(b.till > 0);
  // 하우스는 자릿세·등록이 없다
  assert.ok(LU.business.exempt(b));
  assert.equal(rows(LU, 'Town Hall', game(ctx, at(3, 23), {}, 'Town Hall')).filter((a) => String(a.id || '').startsWith('biz')).length, 0);
  LU.business.KINDS.den.raid = 1;
  const till = b.till;
  game(ctx, at(4, 22), {}, 'Bedroom');
  assert.equal(S(ctx).b, null);
  assert.ok(till > 0);
  assert.ok(law(ctx).cases.some((x) => x.type === 'criminal' && x.why === 'biz_gambling'));
});

test('세탁: 일련번호 지폐를 장부 매출로 섞으면 추적이 끝나고, 섞은 만큼 장부에 남는다', () => {
  const { ctx, LU, V } = start({ money: 10000000 });
  const b = open(ctx, 'laundry', V);
  const h = LU.state.sys('heist');
  h.hot = { amount: 200000, until: day(LU) + 60, cash: V.money };
  LU.heist.sync && LU.heist.sync();
  assert.ok(LU.business.hasDirty());
  // 등록하지 않으면 못 섞는다
  assert.equal(LU.business.mixCap(b), 0);
  b.reg = true;
  const cap = LU.business.mixCap(b);
  assert.ok(cap >= 200000);
  const r = LU.business.launder();
  assert.equal(r.amount, 200000);
  assert.equal(h.hot, null);
  assert.equal(b.books.mixed, 200000);
  assert.ok(LU.business.mixCap(b) < cap);
});

test('폐업: 권리금(평판만큼)과 보증금에서 원상복구비를 받고, 욕심 많은 건물주는 30% 더 뗀다, 재개발 하자는 권리금 0', () => {
  const { ctx, LU, V } = start({ money: 10000000 });
  let b = open(ctx, 'shop', V);
  const t = LU.business.exitTerms(b);
  assert.equal(t.back, b.deposit - Math.round((b.deposit * 0.1) / 100) * 100);
  assert.ok(t.key > 0 && t.key < b.key);
  const m = V.money;
  LU.business.sell(V);
  assert.equal(V.money, m + t.total);
  assert.equal(S(ctx).b, null);
  assert.ok(!LU.conditions.has('bizFailed'));
  b = open(ctx, 'shop', V, { n: 778, land: 'greedy' });
  assert.equal(LU.business.exitTerms(b).back, b.deposit - Math.round((b.deposit * 0.4) / 100) * 100);
  LU.business.sell(V);
  b = open(ctx, 'shop', V, { n: 779, flaw: 'redevelop' });
  b.lease = day(LU) + 1;
  b.open = false;
  const ev = seen(LU, 'business:closed');
  game(ctx, at(4, 10), {}, 'Bedroom');
  assert.equal(ev[0].why, 'redevelop');
  assert.ok(LU.conditions.has('bizFailed'));
});

test('술집: 주류 면허는 전과가 무거우면 거절되고, 면허 없이 싸움이 나 경찰이 오면 벌금과 영업정지', () => {
  const { ctx, LU, V } = start({ money: 100000000 });
  const b = open(ctx, 'bar', V);
  LU.business.register(V);
  LU.conditions.apply('record', { severity: 0.6 });
  assert.equal(LU.business.applyLiquor(V).refused, true);
  LU.conditions.remove('record');
  b.liquor = null;
  assert.equal(LU.business.applyLiquor(V).days, 7);
  assert.ok(!LU.business.liquorOk(b));
  staff(b, 2);
  LU.business.KINDS.bar.fights = 1;
  LU.business.rand = () => 0.1;
  game(ctx, at(3, 22), {}, 'Bedroom');
  assert.ok(law(ctx).fines.some((f) => f.why === 'biz_liquor'));
  assert.ok(b.shut > day(LU));
});

test('이름을 바꾸면 옛 이름으로 둔 가게는 버린다', () => {
  const { ctx, LU, V } = start({ money: 10000000 });
  open(ctx, 'shop', V);
  LU.events.emit('identity:changed', { kind: 'wash', gen: 1, q: 0.8 });
  assert.equal(S(ctx).b, null);
  assert.ok(LU.conditions.has('bizFailed'));
});

test('상가 매물: 한 판에 같은 가게가 두 번 나오지 않는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  game(ctx, at(2, 10), { money: 0, crime: crimeVars() }, 'LU Realty');
  for (let i = 0; i < 40; i++) {
    const kinds = LU.business.rollList().map((x) => x.k);
    assert.equal(new Set(kinds).size, kinds.length);
  }
});
