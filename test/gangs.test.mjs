import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

const at = (d, hh) => d * 24 + hh - 7;
const fresh = { tiredness: 0, stress: 1000, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, trauma: 0, traumamax: 5000 };

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  const { LU } = ctx;
  LU.body.RULE.fluPerHour = 0;
  LU.city.RULE.mugRate = 0;
  LU.rescue.RULE.off = true;
  LU.gangs.RULE.war.odds = 0;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('gangs');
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
const lines = (LU) => (LU.state.core().summary ? LU.state.core().summary.lines.map((l) => l.key) : []);
function seq(LU, xs) {
  let i = 0;
  LU.gangs.rand = () => xs[Math.min(i++, xs.length - 1)];
}

test('처음 땅: 녹슨 턱 엘크·공장 골목, 검은 물결 메르·상가 골목, 골목 가족회 울프·주택가 골목, 코뉴다투스는 빈 땅', () => {
  const ctx = calm();
  const { LU } = ctx;
  begin(ctx);
  assert.equal(LU.gangs.ownerAt('Elk Street'), 'jaw');
  assert.equal(LU.gangs.ownerAt('Industrial Alleyways'), 'jaw');
  assert.equal(LU.gangs.ownerAt('Mer Street'), 'tide');
  assert.equal(LU.gangs.ownerAt('Wolf Street'), 'hearth');
  assert.equal(LU.gangs.ownerAt('Connudatus Street'), null);
  assert.equal(LU.gangs.ownerAt('Danube Street'), null);
  assert.equal(LU.gangs.standing('jaw'), 'none');
});

test('어울리기는 하루 한 번, 녹슨 턱은 넣은 개조만큼 더 좋게 본다. 상납은 7일에 한 번', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 100000 });
  assert.equal(LU.gangs.hang('tide', V).add, 3);
  assert.equal(LU.gangs.blocked('hang', 'tide', V), 'gangs.why.today');
  LU.events.on('cyber:count', (q) => {
    q.n = 2;
  });
  assert.equal(LU.gangs.hang('jaw', V).add, 3 + 2);
  const p = LU.gangs.tribute('hearth', V);
  assert.equal(p, LU.gangs.tributePrice());
  assert.equal(V.money, 100000 - p);
  assert.equal(S(ctx).rep.hearth, 8);
  assert.equal(LU.gangs.blocked('tribute', 'hearth', V), 'gangs.why.paid');
});

test('일 돕기는 사이 15부터, 보수·사이 +6, 다른 패거리는 깎이고 녹슨 턱·골목 가족회는 서로 더 미워한다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 0 });
  assert.equal(LU.gangs.blocked('job', 'hearth', V, 20), 'gangs.why.trust');
  S(ctx).rep.hearth = 20;
  assert.equal(LU.gangs.blocked('job', 'hearth', V, 12), 'gangs.why.hours');
  seq(LU, [0.5, 0.99]); // 보수 가운데, 안 다침
  const r = LU.gangs.job('hearth', V, 20);
  assert.ok(r.ok && !r.caught && r.got > 0);
  assert.equal(V.money, r.got);
  assert.equal(S(ctx).rep.hearth, 26);
  assert.equal(S(ctx).rep.jaw, -5);
  assert.equal(S(ctx).rep.tide, -3);
  assert.equal(LU.gangs.blocked('job', 'hearth', V, 20), 'gangs.why.today');
});

test('범죄 일은 법이 잡혔는지 정한다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 0 });
  S(ctx).rep.tide = 30;
  const seen = [];
  LU.events.on('law:offense', (e) => {
    seen.push(e.why);
    e.result = { caught: true, out: 'charged' };
  });
  seq(LU, [0.5, 0.99]);
  const r = LU.gangs.job('tide', V, 23);
  assert.deepEqual([...seen], ['gang_tide']);
  assert.ok(r.caught);
  assert.equal(V.money, 0);
  assert.equal(S(ctx).rep.tide, 33); // 입을 다물어 반만큼
});

test('사이 40 위면 친구 상태, −40 밑이면 표적이 되고 그 땅 거리에서 손을 쓴다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 10000, outside: 1 });
  S(ctx).rep.hearth = 50;
  S(ctx).rep.tide = -60;
  LU.gangs.sync();
  assert.ok(LU.conditions.has('gangAlly_hearth'));
  assert.ok(LU.mod.value('city.mug', 1) < 1);
  assert.ok(LU.conditions.has('gangFoe'));
  const hurt = [];
  LU.events.on('city:assaulted', (e) => hurt.push(e.why));
  S(ctx).last = LU.clock.now() - 120;
  S(ctx).lastHit = null;
  seq(LU, [0.01, 0.5, 0.01]); // 손씀, 지갑 70%, 때림
  const r = LU.gangs.onStreet(V, 'Mer Street', LU.clock.now());
  assert.equal(r.kind, 'rob');
  assert.ok(V.money < 10000);
  assert.deepEqual([...hurt], ['gang']);
  // 6시간 안에는 또 안 온다
  S(ctx).last = LU.clock.now() - 120;
  assert.equal(LU.gangs.onStreet(V, 'Mer Street', LU.clock.now()), null);
});

test('녹슨 턱의 원수가 되면 개조를 뜯긴다(gang:rip 질의)', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 0, outside: 1 });
  S(ctx).rep.jaw = -80;
  LU.events.on('gang:rip', (q) => {
    q.id = 'arm';
  });
  S(ctx).last = LU.clock.now() - 60;
  seq(LU, [0.01, 0.1]);
  const r = LU.gangs.onStreet(V, 'Elk Street', LU.clock.now());
  assert.equal(r.kind, 'rip');
  assert.equal(S(ctx).rips, 1);
});

test('녹슨 턱과 사이 40이면 60일에 한 번 공짜 싸구려 개조(cyber:gift 질의)', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 0 });
  assert.equal(LU.gangs.blocked('gift', 'jaw', V), 'gangs.why.trust');
  S(ctx).rep.jaw = 45;
  const asked = [];
  LU.events.on('cyber:gift', (q) => {
    asked.push(!!q.dry);
    q.id = 'skin';
  });
  const r = LU.gangs.gift(V);
  assert.equal(r.id, 'skin');
  assert.deepEqual([...asked], [true, false]);
  assert.equal(LU.gangs.blocked('gift', 'jaw', V), 'gangs.why.gift');
});

test('패거리 전쟁: 돕던 쪽 친구면 상대가 미워하고, 끝나면 이긴 쪽이 그 구역을 가져간다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 0 });
  S(ctx).rep.jaw = 50;
  seq(LU, [0.01, 0.9, 0.01, 0.5]); // jaw, 다른 둘 가운데 hearth, 첫 구역, 날수
  const w = LU.gangs.startWar();
  assert.equal(w.a, 'jaw');
  assert.equal(w.b, 'hearth');
  assert.equal(S(ctx).rep.hearth, -10);
  assert.ok(LU.conditions.has('gangWar') || (LU.gangs.sync(), LU.conditions.has('gangWar')));
  S(ctx).war.help.jaw = 30; // 많이 도왔다
  seq(LU, [0.5]);
  const r = LU.gangs.endWar();
  assert.equal(r.win, 'jaw');
  assert.equal(LU.gangs.ownerOf(w.d), 'jaw');
  LU.gangs.sync();
  assert.ok(!LU.conditions.has('gangWar'));
});

test('사이는 시간이 지나면 0으로 돌아가고, 이름을 바꾸면 크게 줄고, 밀고가 들키면 모두 미워한다', () => {
  const ctx = calm();
  const { LU } = ctx;
  begin(ctx, { money: 0 });
  S(ctx).rep.tide = 60;
  step(ctx, at(182, 12));
  assert.ok(S(ctx).rep.tide < 30 && S(ctx).rep.tide > 15, String(S(ctx).rep.tide));
  S(ctx).rep.tide = 50;
  LU.events.emit('identity:changed', { kind: 'wash' });
  assert.equal(S(ctx).rep.tide, 15);
  LU.events.emit('crew:expelled', { why: 'snitch' });
  assert.equal(S(ctx).rep.tide, -15);
  assert.equal(S(ctx).rep.jaw, -30);
});

test('진짜 개조 시스템과: 공짜 개조는 돈 없이 들어가고 인간성이 깎이며, 원수가 되면 뜯겨 나간다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 0, outside: 1 });
  LU.conditions.apply('graduate', { severity: 1, src: 'education' });
  S(ctx).rep.jaw = 45;
  const hum = LU.state.sys('cyber').hum;
  const r = LU.gangs.gift(V);
  assert.ok(r && r.id, JSON.stringify(r));
  const w = LU.state.sys('cyber').ware[r.id];
  assert.equal(w.grade, 'cheap');
  assert.equal(w.src, 'black');
  assert.equal(V.money, 0);
  assert.ok(LU.state.sys('cyber').hum < hum);
  assert.equal(LU.gangs.chrome(V), 1);
  // 팔을 넣어 두고 원수가 되면 뜯어 간다
  LU.state.sys('cyber').ware.arm = Object.assign({}, w, { grade: 'std' });
  S(ctx).rep.jaw = -80;
  S(ctx).last = LU.clock.now() - 60;
  S(ctx).lastHit = null;
  seq(LU, [0.01, 0.1]);
  const h = LU.gangs.onStreet(V, 'Elk Street', LU.clock.now());
  assert.equal(h.kind, 'rip');
  assert.ok(!LU.state.sys('cyber').ware.arm);
});
