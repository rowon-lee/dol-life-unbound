import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

// 내가 차린 시술소. 시작일은 토요일 07:00
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, trauma: 0, traumamax: 5000 };
const NOW = (hour) => ({ day: 2, dayIndex: 2, hour, minuteOfDay: hour * 60, weekDay: 2 });
const MER = '<a data-passage="Docks">x</a>';

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  ctx.LU.city.RULE.mugRate = 0;
  ctx.LU.rescue.RULE.off = true;
  ctx.LU.ripper.RULE.raid.daily = 0;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('ripper');
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
const rows = (LU, p, V, hour) => LU.actions.available(p, V, NOW(hour), MER);
const row = (LU, p, V, hour, id) => rows(LU, p, V, hour).find((a) => a.id === id || a.label === id);
function graduate(LU) {
  LU.education.fill(LU.state.sys('education')).school.status = 'graduated';
  LU.conditions.apply('graduate', { severity: 1, src: 'education' });
}
/** 졸업하고 보건 학과 자격이 있는 사람이 시술소를 연다 */
function opened(ctx) {
  const { LU } = ctx;
  const V = step(ctx, at(2, 21), { money: 1000000 });
  graduate(LU);
  LU.conditions.apply('credential', { part: 'health', severity: 0.67, src: 'education' });
  assert.equal(LU.actions.run('ripperSetup', null, V, NOW(21)).key, 'ripper.done.setup');
  return V;
}

test('시술소 열기: 학생·솜씨·현금이 막고, 열면 장비 80·평판 20', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 21), { money: 1000000 });
  assert.equal(rows(LU, 'Mer Street', V, 21).filter((a) => a.id === 'ripperSetup').length, 0, '학생');
  graduate(LU);
  assert.equal(LU.ripper.blocked('setup', V), 'ripper.why.skill');
  assert.equal(rows(LU, 'Mer Street', V, 21).filter((a) => a.id === 'ripperSetup').length, 0, '손이 안 되면 안 보임');
  LU.conditions.apply('credential', { part: 'health', severity: 0.34, src: 'education' });
  V.money = 1000;
  assert.equal(row(LU, 'Mer Street', V, 21, 'ripperSetup').disabled, 'undying.cashOnly');
  V.money = 1000000;
  const r = row(LU, 'Mer Street', V, 21, 'ripperSetup');
  assert.equal(r.disabled, undefined);
  assert.equal(LU.actions.run('ripperSetup', null, V, NOW(21)).key, 'ripper.done.setup');
  assert.equal(V.money, 1000000 - LU.ripper.RULE.setup);
  assert.equal(S(ctx).open.tools, 80);
  assert.equal(S(ctx).open.rep, 20);
  assert.equal(row(LU, 'Mer Street', V, 21, 'ripper.go').to, 'LU Ripper');
  assert.equal(row(LU, 'Mer Street', V, 12, 'ripper.go').disabled, 'ripper.why.closed');
});

test('역할 등급으로도 자격: 의료기술자 1등급이나 기술자 2등급', () => {
  const ctx = calm();
  const { LU } = ctx;
  step(ctx, at(2, 21));
  graduate(LU);
  assert.equal(LU.ripper.qualified(), false);
  LU.state.sys('role').xp.medic = 20;
  assert.equal(LU.ripper.qualified(), true);
  LU.state.sys('role').xp.medic = 0;
  LU.state.sys('role').xp.tech = 60;
  assert.equal(LU.ripper.qualified(), false, '기술자 1등급은 모자람');
  LU.state.sys('role').xp.tech = 80;
  assert.equal(LU.ripper.qualified(), true);
});

test('환자는 밤사이 오고, 넷까지 기다리다 2일 지나면 간다', () => {
  const ctx = calm();
  const { LU } = ctx;
  opened(ctx);
  LU.ripper.rand = () => 0.5;
  step(ctx, at(3, 21));
  const n = S(ctx).queue.length;
  assert.ok(n >= 1 && n <= 4, '환자 ' + n);
  for (const p of S(ctx).queue) {
    const K = LU.ripper.KINDS[p.k];
    assert.ok(p.pay >= K.pay[0] - 100 && p.pay <= K.pay[1] * 2, '값');
  }
  step(ctx, at(10, 21));
  assert.ok(S(ctx).queue.length <= 4);
  assert.ok(S(ctx).queue.every((p) => p.until >= LU.state.core().day));
});

test('수술이 되면 현금·평판·의료기술자 경험, 시각과 부품이 막는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = opened(ctx);
  const d = LU.state.core().day;
  S(ctx).queue = [{ id: 1, k: 'stitch', pay: 20000, until: d + 2 }, { id: 2, k: 'install', pay: 200000, until: d + 2 }];
  const op = row(LU, 'LU Ripper', V, 22, 'ripperOp');
  assert.equal(op.arg, '1');
  assert.equal(row(LU, 'LU Ripper', V, 12, 'ripperOp').disabled, 'ripper.why.closed');
  const inst = rows(LU, 'LU Ripper', V, 22).filter((a) => a.id === 'ripperOp')[1];
  assert.equal(inst.disabled, 'ripper.why.noPart');
  assert.ok(rows(LU, 'LU Ripper', V, 22).some((a) => a.label === 'ripper.exit' && a.to === 'Mer Street'));
  const money = V.money;
  const xp = LU.state.sys('role').xp.medic || 0;
  LU.ripper.rand = () => 0;
  const r = LU.actions.run('ripperOp', '1', V, NOW(22));
  assert.equal(r.key, 'ripper.after');
  assert.equal(V.money, money + 20000);
  assert.equal(S(ctx).open.rep, 22);
  assert.equal(S(ctx).open.tools, 77);
  assert.ok((LU.state.sys('role').xp.medic || 0) > xp, '경험');
  assert.equal(V.tiredness, LU.ripper.RULE.tired);
  // 부품을 사서 개조를 넣으면 아르겐트의 눈
  assert.equal(LU.actions.run('ripperBuy', 'part', V, NOW(22)).key, 'ripper.done.buy.part');
  assert.equal(S(ctx).open.parts, 1);
  assert.equal(S(ctx).open.bad, 1, 'rand 0이면 불량');
  let crossed = null;
  LU.events.on('corp:crossed', (e) => (crossed = e));
  LU.actions.run('ripperOp', '2', V, NOW(22));
  assert.equal(S(ctx).open.parts, 0);
  assert.equal(crossed && crossed.corp, 'argent');
});

test('불량 부품은 솜씨를 깎고, 장비가 닳을수록 확률이 떨어진다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = opened(ctx);
  const a = LU.ripper.odds('install', V);
  assert.ok(LU.ripper.odds('install', V, true) < a);
  S(ctx).open.tools = 10;
  assert.ok(LU.ripper.odds('install', V) < a);
  V.tiredness = 1800;
  assert.ok(LU.ripper.odds('install', V) < LU.ripper.odds('install', Object.assign({}, V, { tiredness: 0 })));
  assert.ok(LU.ripper.odds('stitch', V) > LU.ripper.odds('wound', V));
});

test('수술대에서 죽으면 트라우마·죄책감·경찰 주목, 기소, 조직원이면 맞는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = opened(ctx);
  const d = LU.state.core().day;
  S(ctx).queue = [{ id: 7, k: 'wound', pay: 200000, until: d + 2 }];
  const law = LU.state.sys('law');
  const cases = law.cases.length;
  let hit = null;
  let tip = 0;
  LU.events.on('city:assaulted', (e) => (hit = e));
  LU.events.on('social:tipoff', (e) => (tip += e.heat));
  const seq = [0.99, 0, 0]; // 실패, 죽음, 기소
  LU.ripper.rand = () => (seq.length ? seq.shift() : 0.99);
  const money = V.money;
  const r = LU.actions.run('ripperOp', '7', V, NOW(23));
  assert.equal(r.key, 'ripper.after');
  assert.equal(V.money, money, '돈 없음');
  assert.equal(V.trauma, LU.ripper.RULE.death.trauma);
  assert.ok(LU.conditions.has('ripperGuilt'));
  assert.equal(S(ctx).deaths, 1);
  assert.equal(S(ctx).open.rep, 0, '20 − 6 − 15, 0 밑은 없음');
  assert.equal(tip, 25);
  assert.equal(hit && hit.why, 'ripper');
  assert.equal(law.cases.length, cases + 1);
  assert.equal(law.cases[law.cases.length - 1].why, 'ripper_death');
});

test('단속: 장비를 잃고 무면허 기소, 120일 동안 다시 못 엶', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = opened(ctx);
  LU.ripper.RULE.raid.daily = 1;
  LU.ripper.rand = () => 0;
  step(ctx, at(3, 21));
  assert.equal(S(ctx).open, null);
  assert.ok(LU.conditions.has('ripperFailed'));
  const law = LU.state.sys('law');
  assert.equal(law.cases[law.cases.length - 1].why, 'ripper_unlicensed');
  V.money = 1000000;
  assert.equal(LU.ripper.blocked('setup', V), 'ripper.why.failed');
  assert.ok(rows(LU, 'LU Ripper', V, 22).some((a) => a.label === 'ripper.gone'));
});

test('방세를 두 번 못 내면 자물쇠가 바뀐다', () => {
  const ctx = calm();
  const { LU } = ctx;
  opened(ctx);
  LU.ripper.rand = () => 0.99;
  step(ctx, at(31, 21), { money: 0 });
  assert.ok(S(ctx).open, '한 번은 버팀');
  assert.equal(S(ctx).open.missed, 1);
  step(ctx, at(59, 21), { money: 0 });
  assert.equal(S(ctx).open, null);
  assert.ok(LU.conditions.has('ripperFailed'));
});

test('문 닫기는 장비 값 30%, 이름을 바꾸면 시술소를 버림', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = opened(ctx);
  const money = V.money;
  const r = LU.actions.run('ripperShut', null, V, NOW(22));
  assert.equal(r.key, 'ripper.done.shut');
  assert.equal(V.money, money + Math.round((LU.ripper.RULE.setup * 0.3 * 80) / 100 / 100) * 100);
  assert.equal(S(ctx).open, null);
  assert.equal(LU.conditions.has('ripperFailed'), false);
  V.money = 1000000;
  LU.actions.run('ripperSetup', null, V, NOW(21));
  assert.ok(S(ctx).open);
  LU.events.emit('identity:changed', { kind: 'wash' });
  assert.equal(S(ctx).open, null);
});

test('야시장 시술소 물건 펼침', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = opened(ctx);
  assert.equal(rows(LU, 'LU Night Market', V, 22).filter((a) => a.id === 'ripperBuy').length, 0);
  LU.actions.run('ripperMarket', null, V, NOW(22));
  const buys = rows(LU, 'LU Night Market', V, 22).filter((a) => a.id === 'ripperBuy');
  assert.equal(buys.map((a) => a.arg).join(), 'part,tools');
  assert.equal(buys[1].disabled, undefined);
  LU.actions.run('ripperBuy', 'tools', V, NOW(22));
  assert.equal(S(ctx).open.tools, 100);
  assert.equal(rows(LU, 'LU Night Market', V, 22).find((a) => a.arg === 'tools').disabled, 'ripper.why.full');
  LU.actions.run('ripperMarket', null, V, NOW(22));
});
