import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

// 시작일은 토요일 07:00. at(일, 시) = 시작일부터 며칠째 몇 시 (2일째 = 월요일)
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0 };
const same = (a, b, m) => assert.equal(JSON.stringify(a), JSON.stringify(b), m);
const STREET = 'Barb Street';

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  const { LU } = ctx;
  LU.body.RULE.fluPerHour = 0;
  LU.city.RULE.mugRate = 0;
  const R = LU.gamble.RULE;
  R.toto.trace = 0;
  R.toto.scam = 0;
  R.house.raid = 0;
  R.house.rigged = 0;
  R.binge.odds = 0;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('gamble');
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
const now = (weekDay, hour) => ({ day: 0, dayIndex: 0, hour, minuteOfDay: hour * 60, weekDay });
const ids = (rows) => rows.map((r) => r.id || r.label);
const lines = (LU) => (LU.state.core().summary ? LU.state.core().summary.lines.map((l) => l.key) : []);
/** 굴림을 차례대로 내놓는다(다 쓰면 마지막 값) */
function rolls(LU, xs) {
  let i = 0;
  LU.gamble.rand = () => xs[Math.min(i++, xs.length - 1)];
}

test('토토 앱: 휴대폰이 있으면 거리에서 펼치고, 이기면 1.95배', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(1, 12), { money: 100000 });
  assert.ok(ids(LU.actions.available(STREET, V, now(2, 12))).includes('gbOpen'));
  LU.actions.run('gbOpen', null, V);
  const rows = LU.actions.available(STREET, V, now(2, 12)).filter((a) => a.id === 'gbToto');
  same(rows.map((a) => a.arg), [500, 2000, 10000, 50000]);
  rolls(LU, [0.1]);
  const r = LU.actions.run('gbToto', 10000, V);
  assert.equal(r.key, 'gamble.done.totoWon');
  assert.equal(V.money, 100000 - 10000 + 19500);
  rolls(LU, [0.9]);
  assert.equal(LU.actions.run('gbToto', 2000, V).key, 'gamble.done.totoLostUp');
  assert.equal(LU.actions.run('gbToto', 10000, V).key, 'gamble.done.totoLost');
  assert.equal(S(ctx).bets, 3);
  LU.conditions.apply('noPhone', { severity: 1, src: 'items' });
  assert.ok(!ids(LU.actions.available(STREET, V, now(2, 12))).includes('gbOpen'));
});

test('가진 돈에 비해 크게 걸수록, 잃은 채로 쫓아갈수록 의존이 빨리 쌓인다', () => {
  const a = calm();
  const b = calm();
  const Va = step(a, at(1, 12), { money: 1000000 });
  const Vb = step(b, at(1, 12), { money: 60000 });
  rolls(a.LU, [0.9]);
  rolls(b.LU, [0.9]);
  a.LU.gamble.toto(10000, Va);
  b.LU.gamble.toto(10000, Vb);
  assert.ok(S(b).dep > S(a).dep * 2, S(a).dep + ' ' + S(b).dep);
  // 같은 날 잃은 뒤 또 걸면 1.5배
  const d1 = S(b).dep;
  b.LU.gamble.toto(500, Vb);
  const d2 = S(b).dep - d1;
  const c = calm();
  const Vc = step(c, at(1, 12), { money: 50000 });
  rolls(c.LU, [0.9]);
  c.LU.gamble.toto(500, Vc);
  assert.ok(d2 > S(c).dep * 1.3, d2 + ' ' + S(c).dep);
});

test('한 달 남짓 날마다 크게 걸면 도박 중독이 되고, 60이 넘으면 몰래 걸어 지갑을 비운다', () => {
  const ctx = calm();
  const { LU } = ctx;
  rolls(LU, [0.9]);
  let V = step(ctx, at(1, 12), { money: 100000 });
  for (let d = 1; d <= 40 && S(ctx).dep < 60; d++) {
    V = step(ctx, at(d, 20), { money: 30000 });
    LU.gamble.toto(10000, V);
    LU.gamble.toto(10000, V);
  }
  assert.ok(S(ctx).dep >= 60, 'dep ' + S(ctx).dep);
  assert.ok(LU.conditions.has('gambleDep'));
  const binges = [];
  const lost = [];
  LU.events.on('gamble:binge', (e) => binges.push(e.lost));
  LU.events.on('gamble:lost', (e) => lost.push(e.amount));
  LU.gamble.RULE.binge.odds = 1;
  rolls(LU, [0, 0.5]);
  V = step(ctx, at(45, 12), { money: 50000 });
  assert.equal(binges.length, 1);
  assert.ok(V.money < 50000);
  assert.ok(lines(LU).includes('gamble.report.binge'));
  assert.ok(ctx.LU.state.sys('debt').lost.length > 0, '빚 시스템이 잃은 돈을 센다');
});

test('안 걸면 의존이 빠지지만 가장 높았던 값의 35%는 남고, 모임에 나가면 두 배 빨리 빠진다', () => {
  const ctx = calm();
  const { LU } = ctx;
  step(ctx, at(1, 12), { money: 0 });
  const s = S(ctx);
  s.dep = 80;
  s.peak = 80;
  s.last = LU.state.core().day;
  step(ctx, at(900, 12));
  assert.ok(s.dep > 28 && s.dep < 33, 'dep ' + s.dep);
  assert.ok(s.dep >= 80 * 0.35);
  const c2 = calm();
  step(c2, at(1, 12), { money: 0 });
  const s2 = S(c2);
  Object.assign(s2, { dep: 80, peak: 80, last: c2.LU.state.core().day });
  step(c2, at(9, 12));
  const before = s2.dep;
  s2.meet = c2.LU.state.core().day;
  step(c2, at(16, 12));
  const fast = before - s2.dep;
  const c3 = calm();
  step(c3, at(1, 12), { money: 0 });
  const s3 = S(c3);
  Object.assign(s3, { dep: 80, peak: 80, last: c3.LU.state.core().day });
  step(c3, at(9, 12));
  const b3 = s3.dep;
  step(c3, at(16, 12));
  assert.ok(fast > (b3 - s3.dep) * 1.6, fast + ' ' + (b3 - s3.dep));
});

test('차단 프로그램은 토토만 막고, 지우면 의존이 오른다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 11), { money: 100000 });
  S(ctx).peak = 20;
  const foyer = LU.actions.available('Hospital Foyer', V, now(2, 11));
  assert.ok(ids(foyer).includes('gbCounsel') && ids(foyer).includes('gbBan'));
  assert.equal(LU.actions.run('gbBan', null, V).key, 'gamble.done.ban');
  assert.equal(LU.gamble.toto(500, V), null);
  S(ctx).open = true;
  const rows = LU.actions.available(STREET, V, now(2, 12));
  assert.ok(ids(rows).includes('gbUnban') && !ids(rows).includes('gbToto'));
  const d = S(ctx).dep;
  assert.equal(LU.actions.run('gbUnban', null, V).key, 'gamble.done.unban');
  assert.equal(S(ctx).dep, d + 5);
  // 하우스는 차단과 상관없다
  LU.gamble.installBan();
  assert.ok(LU.actions.available('LU Den', V, now(3, 22)).some((a) => a.id === 'gbHouse'));
  assert.ok(!LU.actions.available('LU Den', V, now(3, 12)).some((a) => a.id === 'gbHouse'), '하우스는 밤에만');
});

test('하우스: 현금만 받고, 짜고 치는 판은 무조건 잃고, 단속이면 판돈 압수·벌금(중독이면 기소)', () => {
  const ctx = calm();
  const { LU } = ctx;
  const fines = [];
  const charges = [];
  LU.events.on('gamble:fine', (e) => fines.push(e.why));
  LU.events.on('gamble:charge', (e) => charges.push(e.why));
  const V = step(ctx, at(1, 22), { money: 50000 });
  rolls(LU, [0.1]);
  const w = LU.gamble.house(20000, V);
  assert.ok(w.won);
  assert.equal(V.money, 50000 - 20000 + 42000);
  LU.gamble.RULE.house.rigged = 1;
  rolls(LU, [0.5, 0]);
  const r = LU.gamble.house(20000, V);
  assert.ok(r.rigged && !r.won);
  LU.gamble.RULE.house.raid = 1;
  rolls(LU, [0]);
  assert.ok(LU.gamble.house(5000, V).raided);
  same(fines, ['gamble_house']);
  S(ctx).dep = 70;
  LU.gamble.house(5000, V);
  same(charges, ['gamble_habit']);
  assert.equal(LU.gamble.house(100000, Object.assign(V, { money: 1000 })), null, '현금이 모자라면 못 앉는다');
});

test('토토 계좌 추적은 도박죄 벌금이 되고, 큰돈을 따면 사이트가 사라질 수 있다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const T = LU.gamble.RULE.toto;
  T.trace = 1;
  const V = step(ctx, at(1, 12), { money: 200000 });
  rolls(LU, [0.9, 0]);
  const r = LU.gamble.toto(500, V);
  assert.ok(r.fined);
  assert.equal(LU.state.sys('law').fines.length, 1);
  T.trace = 0;
  T.scam = 1;
  rolls(LU, [0.1, 0]);
  const before = V.money;
  const s = LU.gamble.toto(50000, V);
  assert.ok(s.scammed);
  assert.equal(V.money, before - 50000);
});

test('복권: 한 주 열 장, 토요일 밤 정산에서 추첨', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = step(ctx, at(2, 12), { money: 100000 });
  for (let i = 0; i < 10; i++) assert.ok(LU.gamble.lotto(V));
  assert.equal(LU.gamble.lotto(V), null);
  const row = LU.actions.available('Supermarket', V, now(2, 12)).find((a) => a.id === 'gbLotto');
  assert.equal(row.disabled, 'gamble.why.lottoMax');
  // 다음 토요일(7일째) 밤이 지나면 추첨: 3등 한 장, 나머지 꽝
  const paid = [];
  LU.events.on('pay:income', (e) => e.why === 'lotto' && paid.push(e.amount));
  rolls(LU, [1 / 1000 + 1 / 100000, 0.9]);
  V = step(ctx, at(8, 12), { money: 0 });
  assert.equal(S(ctx).tickets, 0);
  assert.ok(lines(LU).includes('gamble.report.lotto3'), lines(LU).join(' '));
  assert.ok(paid.length === 1 && Math.abs(paid[0] - 5000) < 500, JSON.stringify(paid));
  // 다음 주에는 다시 산다
  assert.ok(LU.gamble.lotto(Object.assign(V, { money: 1000 })));
});

test('파산 신청 전 1년 도박 손실이 크면 불허가가 늘어난다', () => {
  const ctx = calm();
  const { LU } = ctx;
  LU.debt.RULE.bk.deny = 0;
  LU.debt.RULE.bk.denyGamble = 1;
  const V = step(ctx, at(3, 11), { money: 0 });
  LU.events.emit('gamble:lost', { amount: 250000 });
  assert.equal(LU.debt.gambleLoss(), 250000);
  LU.med.bill(400000, 'test');
  const bk = LU.debt.file(V);
  assert.equal(bk.gambled, true);
  ctx.LU.state.sys('debt').bk.decide = LU.state.core().day + 1;
  step(ctx, at(5, 12), { money: 0 });
  assert.ok(lines(LU).includes('debt.report.deniedGamble'));
  assert.ok(!LU.conditions.has('bankrupt'));
});

test('몰래 걸어 날리면 연인·배우자가 안다', () => {
  const ctx = calm();
  const { LU } = ctx;
  step(ctx, at(1, 12), { money: 0 });
  const soc = LU.state.sys('social');
  const p = soc.people[0];
  if (!p) return; // 사람 없이 시작하는 판
  p.rel = 'partner';
  const b = p.bond;
  LU.events.emit('gamble:binge', { lost: 1000 });
  assert.ok(p.bond < b);
});
