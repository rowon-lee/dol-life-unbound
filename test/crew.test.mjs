import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol } from './harness.mjs';

const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
// 시작일은 토요일 07:00. at(일, 시) = 시작일부터 며칠째 몇 시 (2일째 = 월요일)
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const CRIMES = ['assault', 'coercion', 'destruction', 'exposure', 'obstruction', 'prostitution', 'resisting', 'thievery', 'petty', 'trespassing'];
function crimeVars() {
  const c = {};
  for (const k of CRIMES) c[k] = { current: 0, history: 0, daily: 0, count: 0, countHistory: 0 };
  return c;
}
const fresh = { tiredness: 0, stress: 0, stressmax: 10000, hunger: 0, thirst: 0, hygiene: 0, pain: 0 };

function game(ctx, hours, extra, passage) {
  const V = ctx.State.variables;
  ctx.State.passage = passage || 'Bedroom';
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  ctx.LU.events.emit('passage:end', V);
  return V;
}
function withRng(LU, v, fn) {
  const r = LU.rng.random;
  LU.rng.random = typeof v === 'function' ? v : () => v;
  try {
    return fn();
  } finally {
    LU.rng.random = r;
  }
}
/** 뒷골목만 보게: 도시 사건·권력·사람들의 삶·강도·감기, 뒷골목의 단속·전쟁·수금을 끈다 */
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
  const R = LU.crew.RULE;
  R.raid.base = 0;
  R.raid.per = 0;
  R.war.rate = 0;
  R.promote = 0;
  return ctx;
}
function start(extra) {
  const ctx = calm();
  const V = game(ctx, at(2, 20), Object.assign({ money: 0, crime: crimeVars(), outside: 0 }, extra || {}), 'LU Den');
  return { ctx, LU: ctx.LU, V };
}
const S = (ctx) => ctx.LU.state.sys('crew');
const law = (ctx) => ctx.LU.state.sys('law');
const row = (LU, passage, V, id, arg) => LU.actions.available(passage, V).find((a) => a.id === id && (arg == null || a.arg === arg));
/** 저장된 날(절대 날짜)을 at()의 날(시작일부터)로 */
const rel = (ctx, day) => day - ctx.LU.state.core().day + Math.floor((ctx.State.variables.timeStamp / 3600 + 7) / 24);
const said = (LU, key) => LU.state.core().history.some((h) => h.lines.some((l) => l.key === key));
/** 칠판에 원하는 일 하나를 붙인다 */
function post(LU, ctx, k) {
  const s = S(ctx);
  LU.crew.board();
  const g = { n: s.next++, k, pay: LU.crew.GIGS[k].pay[0] };
  s.board.list.push(g);
  return g;
}

test('컨테이너 사무실: 공장 골목에서 18~6시에만 들어가고, 밖의 사람에게는 심부름꾼 일만 셋 붙는다', () => {
  const { ctx, LU } = start();
  let V = game(ctx, at(3, 12), {}, 'Industrial Alleyways');
  let a = LU.actions.available('Industrial Alleyways', V).find((x) => x.label === 'crew.den');
  assert.equal(a.disabled, 'crew.denClosed');
  V = game(ctx, at(3, 21), {}, 'Industrial Alleyways');
  a = LU.actions.available('Industrial Alleyways', V).find((x) => x.label === 'crew.den');
  assert.ok(!a.disabled);
  assert.equal(a.to, 'LU Den');
  V = game(ctx, at(3, 21, 5), {}, 'LU Den');
  const gigs = LU.actions.available('LU Den', V).filter((x) => x.id === 'crewGig');
  assert.equal(gigs.length, 2); // 심부름꾼이 받을 수 있는 일은 망보기·운반 둘뿐
  for (const g of gigs) assert.equal(LU.crew.GIGS[S(ctx).board.list.find((x) => x.n === g.arg).k].rank, 0);
  assert.ok(LU.actions.available('LU Den', V).some((x) => x.label === 'crew.joinNeed'));
  // 낮에는 문이 잠겨 있다
  V = game(ctx, at(4, 12), {}, 'LU Den');
  same(LU.actions.available('LU Den', V).map((x) => x.label), ['crew.closed', 'crew.exit.alley']);
});

test('일거리: 안 잡히면 현금·신뢰·주목, 무거운 일은 처음 잡혀도 바로 기소되고 압수된 약값은 빚이 된다', () => {
  const { ctx, LU } = start();
  let V = game(ctx, at(2, 21), { money: 0 }, 'LU Den');
  const g = post(LU, ctx, 'courier');
  LU.crew.rand = () => 0.99; // 물건은 모자라지 않는다
  const pay = LU.crew.payOf(g);
  withRng(LU, 0.99, () => LU.actions.run('crewGig', g.n, V));
  assert.equal(V.money, pay);
  assert.equal(S(ctx).gigs, 1);
  assert.equal(S(ctx).rep, LU.crew.GIGS.courier.rep);
  assert.ok(S(ctx).heat > 0);
  assert.equal(V.crime.petty.current, LU.crew.GIGS.courier.pts);
  // 결과 장면은 법의 LU Scene, 나가는 길은 컨테이너 사무실
  same(LU.actions.available('LU Scene', V).map((x) => x.to), ['LU Den']);
  assert.match(LU.law.sceneText(), /가방/);
  LU.actions.run('lawExit', 0, V);
  // 망보기는 처음 잡히면 훈방
  const l = post(LU, ctx, 'lookout');
  V.money = 1000000;
  withRng(LU, 0.01, () => LU.actions.run('crewGig', l.n, V));
  assert.equal(law(ctx).caught, 1);
  assert.equal(law(ctx).cases.length, 0);
  // 약 팔기(막내부터)는 무거운 일: 바로 기소, 압수된 물건값이 빚으로, 입을 다물어 신뢰가 오른다
  S(ctx).rank = 1;
  const rep0 = S(ctx).rep;
  const d = post(LU, ctx, 'deal');
  const r = withRng(LU, 0.01, () => LU.actions.run('crewGig', d.n, V));
  assert.ok(law(ctx).cases.some((c) => c.type === 'criminal' && c.why === 'crew_deal'));
  assert.equal(S(ctx).rep, rep0 + LU.crew.RULE.quiet);
  assert.ok(S(ctx).debt >= LU.crew.GIGS.deal.seize[0], String(S(ctx).debt));
  assert.ok(LU.conditions.has('crewDebt'));
  assert.equal(r.key, 'crew.after');
  assert.match(r.vars.text, /빚/);
});

test('공구가 없으면 차 부품 털기를 못 받고, 있으면 쓸 때마다 닳는다. 밤 일은 22~4시만', () => {
  const { ctx, LU } = start();
  S(ctx).rank = 2;
  let V = game(ctx, at(2, 20), {}, 'LU Den');
  const strip = post(LU, ctx, 'strip');
  const burg = post(LU, ctx, 'burglary');
  assert.equal(row(LU, 'LU Den', V, 'crewGig', strip.n).disabled, 'crew.why.tool.toolbox');
  assert.equal(row(LU, 'LU Den', V, 'crewGig', burg.n).disabled, 'crew.why.night');
  const box = LU.items.add('toolbox', 1, { q: 'std' });
  assert.ok(!row(LU, 'LU Den', V, 'crewGig', strip.n).disabled);
  LU.crew.rand = () => 0.99;
  withRng(LU, 0.99, () => LU.actions.run('crewGig', strip.n, V));
  assert.ok(box.d < 100);
  V = game(ctx, at(2, 23), {}, 'LU Den');
  assert.ok(!row(LU, 'LU Den', V, 'crewGig', burg.n).disabled);
});

test('불 지르기: 불 속에 사람이 있었으면 1년 동안 죄책감, 신문에 나고, 잡히면 방화치사로 기소된다', () => {
  const { ctx, LU } = start();
  S(ctx).rank = 2;
  const V = game(ctx, at(2, 23), {}, 'LU Den');
  const g = post(LU, ctx, 'torch');
  LU.crew.rand = () => 0.01; // 사람이 있었다
  withRng(LU, 0.01, () => LU.actions.run('crewGig', g.n, V));
  assert.ok(LU.conditions.has('arsonGuilt'));
  assert.ok(LU.state.sys('city').news.queue.some((q) => q.key === 'news.crew.arsonDeath'));
  assert.equal(law(ctx).cases[0].why, 'crew_arsonDeath');
  // 입을 다물었다
  assert.equal(S(ctx).rep, LU.crew.RULE.quiet);
});

test('식구: 신뢰·한 일이 차야 받아 주고, 상납금은 주마다 현금으로, 못 내면 1.5배가 빚이 되고 이자가 붙고 14일 뒤 수금하러 온다', () => {
  const { ctx, LU } = start();
  let V = game(ctx, at(2, 21), { money: 0 }, 'LU Den');
  assert.ok(!row(LU, 'LU Den', V, 'crewJoin'));
  Object.assign(S(ctx), { rep: 20, gigs: 5 });
  assert.equal(LU.actions.run('crewJoin', null, V).key, 'crew.done.join');
  assert.equal(S(ctx).rank, 1);
  assert.ok(LU.conditions.has('crewMember'));
  assert.ok(LU.mod.value('city.mug', 1) < 1);
  // 첫 주: 지갑에 돈이 있으면 낸다(물가를 곱한 값)
  game(ctx, at(9, 10), { money: 10000 });
  const dues = 10000 - V.money;
  assert.ok(dues >= LU.crew.RANKS[1].dues && dues < LU.crew.RANKS[1].dues * 1.2, String(dues));
  assert.equal(S(ctx).debt, 0);
  // 다음 주: 돈이 없다 → 1.5배 빚
  LU.crew.rand = () => 0.99; // 수금은 아직
  game(ctx, at(16, 10), { money: 0 });
  assert.ok(Math.abs(S(ctx).debt - dues * 1.5) <= 300, String(S(ctx).debt));
  assert.ok(said(LU, 'crew.report.duesLate'));
  // 2주 더: 이자, 그리고 수금
  LU.crew.rand = () => 0;
  game(ctx, at(31, 10), { money: 2000 });
  assert.ok(said(LU, 'crew.report.collected'));
  assert.equal(V.money, 0);
  assert.ok(S(ctx).debt > 0);
});

test('통장 넘기기: 계좌가 있어야 하고, 날이 지나면 지급 정지·신용점수·기소·피해자 소송이 한꺼번에 온다', () => {
  const { ctx, LU } = start();
  let V = game(ctx, at(2, 21), { money: 50000 }, 'LU Den');
  assert.equal(row(LU, 'LU Den', V, 'crewLend', 'account').disabled, 'crew.why.noAccount');
  V = game(ctx, at(3, 11), {}, 'LU Bank');
  LU.actions.run('bankOpen', null, V);
  LU.actions.run('bankDeposit', 10000, V);
  const score = LU.state.sys('economy').credit.score;
  V = game(ctx, at(3, 21), {}, 'LU Den');
  const before = V.money;
  assert.equal(LU.actions.run('crewLend', 'account', V).key, 'crew.done.lend.account');
  assert.equal(V.money - before, LU.crew.namePay('account'));
  assert.equal(row(LU, 'LU Den', V, 'crewLend', 'account'), undefined);
  // 터지는 날까지 간다
  LU.crew.rand = () => 0.99;
  const x = S(ctx).named.account;
  const hit = rel(ctx, x.at) + 1;
  game(ctx, at(hit, 11), {}, 'LU Bank');
  assert.ok(said(LU, 'crew.report.name.account'));
  const econ = LU.state.sys('economy');
  assert.ok(econ.credit.score <= score + 10 - 150 + 1, String(econ.credit.score));
  assert.ok(LU.conditions.has('accountFrozen'));
  assert.equal(LU.economy._bank.withdraw(5000, V), 0);
  V.money = 0;
  assert.equal(LU.pay.canPay(100, V), false); // 카드도 막힌다
  // 창구가 여는 날에 가 보면 지급 정지 안내가 붙어 있다
  for (let k = 1; k < 8 && !LU.economy.isOpen(LU.actions.nowInfo(V)); k++) game(ctx, at(hit + k, 11), {}, 'LU Bank');
  assert.ok(LU.actions.available('LU Bank', V).some((a) => a.label === 'bank.frozen'));
  const cases = law(ctx).cases;
  assert.ok(cases.some((c) => c.type === 'criminal' && c.why === 'crew_mule'));
  assert.ok(cases.some((c) => c.type === 'civil' && c.creditor === 'victims'));
  // 60일이 지나 다시 넘길 수 있게 돼도 지급 정지된 계좌는 안 받는다
  assert.equal(row(LU, 'LU Den', game(ctx, at(hit + 61, 21), {}, 'LU Den'), 'crewLend', 'account').disabled, 'crew.why.frozen');
});

test('휴대폰 넘기기: 가방에서 휴대폰이 없어지고(방에서 연락 못 함), 터지면 통신사 소송', () => {
  const { ctx, LU } = start();
  let V = game(ctx, at(2, 21), {}, 'LU Den');
  assert.equal(LU.items.count('phone', ['bag']), 1);
  assert.equal(LU.actions.run('crewLend', 'phone', V).key, 'crew.done.lend.phone');
  assert.equal(LU.items.count('phone', ['bag']), 0);
  game(ctx, at(2, 22), {}, 'LU Den');
  assert.ok(LU.conditions.has('noPhone'));
  assert.equal(row(LU, 'LU Den', V, 'crewLend', 'phone'), undefined);
  LU.crew.rand = () => 0.99; // 기소는 피한다
  game(ctx, at(rel(ctx, S(ctx).named.phone.at) + 1, 10));
  assert.ok(said(LU, 'crew.report.name.phone.free'));
  assert.ok(law(ctx).cases.some((c) => c.type === 'civil' && c.creditor === 'telecom'));
  assert.ok(!law(ctx).cases.some((c) => c.type === 'criminal'));
});

test('바지사장: 막내부터, 28일마다 용돈이 밀린 만큼 한 번에 들어오고, 회사가 망하면 세무서 소송과 기소', () => {
  const { ctx, LU } = start();
  let V = game(ctx, at(2, 21), { money: 0 }, 'LU Den');
  assert.equal(row(LU, 'LU Den', V, 'crewLend', 'ceo'), undefined); // 심부름꾼에게는 안 보인다
  S(ctx).rank = 1;
  S(ctx).joined = LU.state.core().day;
  S(ctx).duesPaid = 1e9; // 상납금은 따로 본다
  LU.actions.run('crewLend', 'ceo', V);
  const x = S(ctx).named.ceo;
  x.at = x.day + 100;
  LU.crew.rand = () => 0.99;
  const one = LU.crew.namePay('ceo');
  game(ctx, at(2 + 60, 10), { money: 0 });
  assert.ok(Math.abs(V.money - one * 2) <= 1000, String(V.money)); // 28일·56일째(밀린 두 번을 한 번에)
  game(ctx, at(2 + 101, 10), { money: 0 });
  assert.ok(Math.abs(V.money - one) <= 1000, String(V.money)); // 84일째 한 번 더, 그 뒤 회사가 망했다
  assert.ok(said(LU, 'crew.report.name.ceo'));
  assert.ok(law(ctx).cases.some((c) => c.type === 'civil' && c.creditor === 'tax'));
  assert.ok(law(ctx).cases.some((c) => c.type === 'criminal' && c.why === 'crew_shell'));
});

test('단속과 총대: 대신 들어가면 죄를 다 인정한 기소가 되고, 형을 치르면 약속한 돈과 서열(전부·절반·한 푼도)', () => {
  const { ctx, LU } = start();
  Object.assign(S(ctx), { rank: 1, joined: 2, duesPaid: 1e9, gigs: 10 });
  LU.crew.RULE.raid.base = 1;
  LU.crew.RULE.raid.arrest = [0, 0, 0, 0, 0];
  LU.crew.RULE.raid.fall = 1;
  LU.crew.rand = () => 0.5;
  game(ctx, at(3, 10));
  LU.crew.RULE.raid.base = 0;
  assert.ok(said(LU, 'crew.report.fallOffer'));
  const f = S(ctx).fall;
  assert.ok(f && f.pay > 0);
  let V = game(ctx, at(3, 21), {}, 'LU Den');
  assert.equal(LU.actions.run('crewFall', 'take', V).key, 'crew.done.fallTake');
  const c = law(ctx).cases.find((x) => x.why === 'crew_fall');
  assert.ok(c && c.plead);
  // 재판: 다 인정했으니 실형
  const day = c.hearing - LU.state.core().day;
  V = game(ctx, at(3 + day, 11), {}, 'LU Court');
  withRng(LU, 0.5, () => LU.actions.run('lawAttend', c.n, V));
  assert.equal(law(ctx).record[0].kind, 'prison');
  assert.ok(S(ctx).promise.served != null);
  // 다음 정산: 약속(0.5 → 절반)
  LU.crew.rand = () => 0.6;
  V.money = 0;
  game(ctx, at(3 + day + 1, 10), { money: 0 });
  assert.equal(V.money, Math.round(f.pay / 2 / 100) * 100);
  assert.equal(S(ctx).rank, 2);
  assert.ok(said(LU, 'crew.report.promiseHalf'));
  assert.equal(S(ctx).promise, null);
});

test('총대를 기한 안에 안 받으면 거절로 친다: 신뢰가 깎이고 맞을 수 있다', () => {
  const { ctx, LU } = start();
  Object.assign(S(ctx), { rank: 1, joined: 2, duesPaid: 1e9, rep: 40 });
  S(ctx).fall = { until: LU.state.core().day + 3, pay: 10000 };
  LU.crew.rand = () => 0.1;
  game(ctx, at(7, 10));
  assert.equal(S(ctx).fall, null);
  assert.equal(S(ctx).rep, 15);
  assert.ok(said(LU, 'crew.report.fallRefusedBeat'));
});

test('밀고: 경찰서에서 털어놓으면 형사 사건 하나가 없어지고, 들키면 쫓겨나 낙인·빚 두 배·사무실 출입 금지', () => {
  const { ctx, LU } = start();
  Object.assign(S(ctx), { rank: 2, joined: 2, duesPaid: 1e9, rep: 50, gigs: 20, debt: 10000, debtSince: 2 });
  LU.law.charge('crew_deal');
  let V = game(ctx, at(3, 14), { money: 0 }, 'Police Station');
  const a = row(LU, 'Police Station', V, 'crewSnitch');
  assert.ok(a);
  assert.equal(LU.actions.run('crewSnitch', null, V).key, 'crew.done.snitchDropped');
  assert.equal(law(ctx).cases.length, 0);
  assert.ok(!row(LU, 'Police Station', V, 'crewSnitch')); // 한 번만
  // 들킨다(집 없이 고아원이라 불은 안 난다)
  LU.crew.rand = () => 0;
  game(ctx, at(4, 10));
  assert.ok(said(LU, 'crew.report.snitchFound'));
  assert.equal(S(ctx).rank, 0);
  assert.ok(LU.conditions.has('crewMarked'));
  assert.ok(!LU.conditions.has('crewMember'));
  assert.ok(S(ctx).debt >= 20000);
  V = game(ctx, at(4, 21), {}, 'Industrial Alleyways');
  assert.equal(LU.actions.available('Industrial Alleyways', V).find((x) => x.label === 'crew.den').disabled, 'crew.denMarkedShort');
  same(LU.actions.available('LU Den', V).map((x) => x.label), ['crew.denMarked', 'crew.exit.alley']);
});

test('밀고자 집에 불: 모드 집에 살면 주거가 집을 태우고 고아원으로 보낸다', () => {
  const { ctx, LU } = start();
  const hs = LU.state.sys('housing');
  hs.home = { type: 'oneroom', kind: 'monthly', deposit: 0, rent: 0, fee: 0, since: 2, due: 1e9, arrears: 0, run: 0 };
  const e = { burned: false };
  LU.events.emit('crew:torched', e);
  assert.equal(e.burned, true);
  assert.equal(hs.home, null);
});

test('부두 보스가 바뀌면 서열이 하나 내려가고 신뢰가 반, 실장 위는 충성 세금이 빚으로', () => {
  const { ctx, LU } = start();
  Object.assign(S(ctx), { rank: 3, joined: 2, duesPaid: 1e9, rep: 80 });
  LU.crew.rand = () => 0.99;
  LU.events.emit('power:seated', { seat: 'boss', why: 'coup' });
  assert.equal(S(ctx).rank, 2);
  assert.equal(S(ctx).rep, 40);
  assert.ok(S(ctx).debt > 0);
  LU.events.emit('power:seated', { seat: 'mayor', why: 'elected' });
  assert.equal(S(ctx).rank, 2);
  game(ctx, at(3, 10));
  assert.ok(said(LU, 'crew.report.newBossTax'));
});

test('손 씻기: 빚이 있으면 돈으로는 못 나가고, 손가락을 내면 평생 근무 점수가 깎인다. 180일 동안 다시 못 들어간다', () => {
  const { ctx, LU } = start();
  Object.assign(S(ctx), { rank: 2, joined: 2, duesPaid: 1e9, rep: 50, gigs: 20, debt: 5000, debtSince: 2 });
  const V = game(ctx, at(2, 21), { money: 1000000 }, 'LU Den');
  assert.equal(row(LU, 'LU Den', V, 'crewLeave', 'pay').disabled, 'crew.why.debt');
  assert.equal(LU.actions.run('crewLeave', 'finger', V).key, 'crew.done.leave.finger');
  assert.ok(LU.conditions.has('fingerCut'));
  assert.ok(LU.mod.value('body.workPerf', 1) < 1);
  assert.equal(S(ctx).rank, 0);
  assert.ok(row(LU, 'LU Den', V, 'crewPayDebt')); // 빚은 남는다
  Object.assign(S(ctx), { rep: 30, gigs: 30 });
  assert.ok(LU.actions.available('LU Den', V).some((a) => a.label === 'crew.joinBanned'));
});

test('빚이 £3,000을 넘으면 일당이 빚부터 갚는다. 오래 건너뛰어도 빚은 상한 안이다', () => {
  const { ctx, LU } = start();
  Object.assign(S(ctx), { debt: 400000, debtSince: 2 });
  const V = game(ctx, at(2, 21), { money: 0 }, 'LU Den');
  const g = post(LU, ctx, 'lookout');
  LU.crew.rand = () => 0.99;
  const r = withRng(LU, 0.99, () => LU.actions.run('crewGig', g.n, V));
  assert.equal(V.money, 0);
  assert.ok(S(ctx).debt < 400000);
  assert.match(r.vars.text, /먼저 떼어/);
  game(ctx, at(2 + 3000, 10), { money: 0 });
  assert.ok(S(ctx).debt <= LU.crew.RULE.debtMax);
});

test('구역 다툼: 일당 1.4배, 식구는 밤길에서 습격당할 수 있다', () => {
  const { ctx, LU } = start();
  Object.assign(S(ctx), { rank: 1, joined: 2, duesPaid: 1e9 });
  const g = post(LU, ctx, 'lookout');
  const calmPay = LU.crew.payOf(g);
  LU.crew.RULE.war.rate = 1;
  LU.crew.RULE.war.ambush = 0;
  LU.crew.rand = () => 0.5;
  game(ctx, at(3, 10));
  assert.ok(S(ctx).war);
  assert.ok(said(LU, 'crew.report.war'));
  assert.ok(LU.conditions.has('crewWar'));
  const g2 = post(LU, ctx, 'lookout');
  assert.equal(LU.crew.payOf(g2), Math.round((calmPay * 1.4) / 100) * 100);
});

test('뒷골목 난수는 자기 씨앗을 써서 다른 시스템의 난수 순서를 건드리지 않는다', () => {
  const { ctx, LU } = start();
  const core = LU.state.core().rng;
  for (let i = 0; i < 20; i++) LU.crew.R();
  LU.crew.rollBoard();
  assert.equal(LU.state.core().rng, core);
  assert.ok(S(ctx).rng != null);
});

test('예전 세이브(스키마 24)에도 뒷골목 칸이 생긴다', () => {
  const ctx = loadMod();
  ctx.State.variables.lu = { schema: 24, core: { lang: 'ko' }, sys: {}, conds: [] };
  ctx.LU.state.ensure();
  assert.equal(ctx.State.variables.lu.schema, ctx.LU.state.SCHEMA);
  assert.equal(ctx.LU.state.sys('crew').rank, 0);
  assert.equal(ctx.LU.state.sys('crew').debt, 0);
});
