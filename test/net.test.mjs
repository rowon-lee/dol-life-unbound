import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

const at = (d, hh) => d * 24 + hh - 7;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, trauma: 0, traumamax: 5000 };
const MON = (hour) => ({ day: 2, dayIndex: 2, hour, minuteOfDay: hour * 60, weekDay: 2 });

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  const { LU } = ctx;
  LU.body.RULE.fluPerHour = 0;
  LU.city.RULE.mugRate = 0;
  LU.rescue.RULE.off = true;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('net');
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
function begin(ctx, extra) {
  step(ctx, at(0, 8), extra);
  return step(ctx, at(2, 12), extra);
}
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, a + ' != ' + b);
const lines = (LU) => (LU.state.core().summary ? LU.state.core().summary.lines.map((l) => l.key) : []);
/** 난수를 차례로(다 쓰면 마지막 값) */
function seq(LU, xs) {
  let i = 0;
  LU.net.rand = () => xs[Math.min(i++, xs.length - 1)];
}
const port = (LU, sev = 1) => LU.conditions.apply('cw_port', { severity: sev, src: 'test' });

test('신경 포트가 있어야 접속하고, 솜씨는 포트 등급·해커 특기·집중·숙련을 더한다', () => {
  const ctx = calm();
  const { LU } = ctx;
  begin(ctx, { money: 100000 });
  assert.equal(LU.net.blocked('city'), 'net.why.noPort');
  port(LU, 0.6);
  assert.equal(LU.net.blocked('city'), null);
  near(LU.net.skill(), 24);
  port(LU, 1);
  near(LU.net.skill(), 40);
  // 방벽 세기 = 15 + 10 × 보안
  assert.equal(LU.net.ice('volta'), 65);
  near(LU.net.layerOdds('city'), 1 / (1 + Math.exp(-(40 - 25) / 12)));
  near(LU.net.odds('city'), Math.pow(LU.net.layerOdds('city'), 2));
});

test('시청 서버를 다 뚫으면 가장 최근 벌금 기록이 지워지고, 같은 표적은 하루 한 번', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 100000 });
  port(LU);
  LU.events.emit('cyber:fine', { amount: 10000, why: 'cyber_illegal' });
  const law = LU.state.sys('law');
  assert.equal(law.fines.length, 1);
  seq(LU, [0]);
  const r = LU.net.run('city', 'home', V);
  assert.ok(r.ok);
  assert.equal(r.layers, 2);
  assert.equal(law.fines.length, 0);
  assert.ok(r.lines.some((l) => l.key === 'net.line.wipe.fine'));
  assert.ok(S(ctx).m > 0, '숙련이 오름');
  assert.equal(LU.state.sys('role').xp.hacker, 4, '뚫은 겹마다 해커 경험 2');
  assert.equal(LU.net.blocked('city'), 'net.why.today');
  assert.equal(LU.net.run('city', 'home', V), null);
});

test('수배 서버는 경찰 주목 −30, 병원 청구 서버는 가장 큰 청구서 절반', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 100000 });
  port(LU);
  LU.state.sys('police').heat = 40;
  seq(LU, [0]);
  LU.net.run('police', 'home', V);
  assert.equal(LU.state.sys('police').heat, 10);
  LU.events.emit('rescue:billed', { amount: 100000, why: 'rescue' });
  LU.events.emit('rescue:billed', { amount: 40000, why: 'rescue' });
  const bills = LU.state.sys('med').bills;
  const big = bills.slice().sort((a, b) => b.amount - a.amount)[0];
  const small = bills.find((b) => b !== big);
  const was = [big.amount, small.amount];
  const r = LU.net.run('hospital', 'home', V);
  assert.ok(r.lines.some((l) => l.key === 'net.line.wipe.bill'));
  assert.equal(big.amount, Math.round(was[0] / 2), '가장 큰 청구서만 절반');
  assert.equal(small.amount, was[1]);
});

test('검은 방벽에 막히면 뇌를 데고(부상·neuralBurn·응급 구조 치명 굴림), 추적 +20', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 100000 });
  port(LU);
  let hurt = null;
  LU.events.on('body:hurt', (e) => (hurt = e));
  seq(LU, [0, 0, 0.999]); // 벽·추적은 뚫고 검은 방벽에서 막힘
  const r = LU.net.run('orca', 'home', V);
  assert.equal(r.ok, false);
  assert.equal(r.layers, 2);
  assert.ok(LU.conditions.has('neuralBurn'));
  assert.equal(hurt.src, 'blackice');
  assert.ok(hurt.kinds.concussion);
  assert.equal(S(ctx).trace, 20);
  assert.equal(S(ctx).burned, 1);
  assert.ok(LU.rescue.RULE.crime.includes('blackice'), '범죄 중 부상(구독 약관 위반)');
});

test('추적이 100을 넘으면 그 자리에서 들켜 기소되고, 기업 표적이면 보안팀이 올 수 있다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 100000 });
  port(LU);
  const law = LU.state.sys('law');
  const cases = law.cases.length;
  S(ctx).trace = 95;
  let hit = null;
  LU.events.on('city:assaulted', (e) => (hit = e));
  seq(LU, [0.999, 0]); // 첫 겹(벽)에서 막힘(+10) → 들킴, 보안팀 굴림 통과
  const r = LU.net.run('orca', 'home', V);
  assert.ok(r.caught);
  assert.equal(law.cases.length, cases + 1);
  assert.equal(law.cases[law.cases.length - 1].why, 'net_intrusion');
  assert.equal(hit && hit.why, 'cleanup');
  assert.equal(S(ctx).trace, 0);
  assert.ok(r.lines.some((l) => l.key === 'net.line.tracedSquad'));
});

test('해결사 뒷방 단말은 추적이 절반이고 자료 값 15%를 떼며, 자료는 날이 갈수록 값이 떨어진다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 0 });
  port(LU);
  seq(LU, [0.999]);
  LU.net.run('orca', 'fixer', V);
  assert.equal(S(ctx).trace, 5, '벽에서 막힘 10 × 0.5');
  S(ctx).last = {};
  seq(LU, [0]);
  const r = LU.net.run('volta', 'fixer', V);
  assert.ok(r.ok);
  const d = S(ctx).data[0];
  near(d.v, Math.round(LU.pay.price(LU.net.TARGETS.volta.data) * 0.85), 1);
  const v0 = LU.net.dataTotal();
  LU.net.rand = () => 0.999; // 날마다 들킬 굴림은 안 걸림
  step(ctx, at(12, 12), { money: 0 });
  const v1 = LU.net.dataTotal();
  near(v1, Math.round(d.v * Math.exp(-10 / LU.net.RULE.dataTau)), 2);
  assert.ok(v1 < v0);
  const got = LU.net.sell(V);
  near(got, Math.round(v1 * 0.85), 1);
  assert.equal(V.money, got);
  assert.equal(S(ctx).data.length, 0);
});

test('남은 추적은 20일 시간 상수로 줄고, 날마다 추적/100 × 4%로 들킨다', () => {
  const ctx = calm();
  const { LU } = ctx;
  begin(ctx, { money: 100000 });
  S(ctx).trace = 50;
  LU.net.rand = () => 0.999;
  step(ctx, at(12, 12), { money: 100000 });
  near(S(ctx).trace, Math.round(50 * Math.exp(-10 / 20) * 10) / 10, 0.11);
  LU.net.rand = () => 0;
  step(ctx, at(13, 12), { money: 100000 });
  assert.equal(S(ctx).trace, 0);
  assert.ok(lines(LU).includes('net.report.traced'));
});

test('큰 기업 서버를 끝까지 뚫으면 거리 평판이 오르고 신문에 난다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 100000 });
  port(LU);
  let news = null;
  LU.events.on('news:item', (e) => (news = e));
  const rep0 = LU.state.sys('street').rep;
  seq(LU, [0]);
  LU.net.run('halcyon', 'home', V);
  assert.ok(LU.state.sys('street').rep > rep0);
  assert.equal(news.key, 'news.net.halcyon');
});

test('집과 해결사 뒷방(19~5시)에서만 접속 메뉴가 붙고, 이름을 바꾸면 추적·자료를 버린다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 100000 });
  port(LU);
  assert.ok(LU.actions.available('Bedroom', V, MON(12)).some((a) => a.id === 'netMenu'));
  assert.ok(!LU.actions.available('Elk Street', V, MON(12)).some((a) => a.id === 'netMenu'));
  assert.ok(!LU.actions.available('LU Fixer', V, MON(12)).some((a) => a.id === 'netMenu'));
  assert.ok(LU.actions.available('LU Fixer', V, MON(21)).some((a) => a.id === 'netMenu'));
  S(ctx).menu = true;
  const rows = LU.actions.available('Bedroom', V, MON(12)).filter((a) => a.id === 'netRun');
  assert.equal(rows.length, 6);
  assert.ok(rows.every((a) => a.to === 'LU Scene'));
  S(ctx).trace = 40;
  S(ctx).data = [{ t: 'orca', v: 1000, day: LU.state.core().day }];
  LU.events.emit('identity:changed', { kind: 'wash' });
  assert.equal(S(ctx).trace, 0);
  assert.equal(S(ctx).data.length, 0);
});
