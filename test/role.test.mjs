import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

const at = (d, hh) => d * 24 + hh - 7;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, trauma: 0, traumamax: 5000 };
function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  ctx.LU.body.RULE.fluPerHour = 0;
  ctx.LU.city.RULE.mugRate = 0;
  return ctx;
}
function step(ctx, hours) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh);
  ctx.LU.clock.tick(V);
  return V;
}
const S = (ctx) => ctx.LU.state.sys('role');
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' != ' + b);
const lines = (LU) => (LU.state.core().summary ? LU.state.core().summary.lines.map((l) => l.key) : []);

test('역할은 한 일로 정해진다: IT 근무 20시간이면 해커 1등급, 특기 상태가 등급만큼 보정치를 건다', () => {
  const ctx = calm();
  const { LU } = ctx;
  step(ctx, at(2, 12));
  assert.equal(LU.role.main(), null);
  LU.events.emit('job:worked', { field: 'barista', hours: 40 });
  assert.equal(LU.role.main(), null, '역할에 안 묶인 직업은 안 셈');
  LU.events.emit('job:worked', { field: 'it', hours: 19 });
  assert.equal(LU.role.rankOf('hacker'), 0);
  LU.events.emit('job:worked', { field: 'it', hours: 1 });
  assert.equal(LU.role.rankOf('hacker'), 1);
  assert.equal(LU.role.main(), 'hacker');
  near(LU.conditions.get('role_hacker').severity, 0.1);
  near(LU.mod.value('street.hack', 0), 0.015);
  LU.events.emit('job:worked', { field: 'it', hours: 2000 - 20 });
  assert.equal(LU.role.rankOf('hacker'), 10);
  LU.events.emit('job:worked', { field: 'it', hours: 100000 });
  assert.equal(LU.role.rankOf('hacker'), 10, '10등급이 끝');
  assert.equal(LU.role.nextAt('hacker'), null);
});

test('다른 역할이 15% 넘게 앞서야 주 역할이 바뀌고, 특기는 주 역할 하나만 걸린다', () => {
  const ctx = calm();
  const { LU } = ctx;
  step(ctx, at(2, 12));
  LU.role.gain('hacker', 100);
  LU.role.gain('solo', 110);
  assert.equal(LU.role.main(), 'hacker');
  LU.role.gain('solo', 10);
  assert.equal(LU.role.main(), 'solo');
  assert.ok(LU.conditions.has('role_solo'));
  assert.ok(!LU.conditions.has('role_hacker'), '앞선 역할 특기는 꺼진다');
  assert.equal(LU.role.rankOf('hacker'), 2, '경험은 남는다');
  step(ctx, at(3, 12));
  assert.ok(lines(LU).includes('role.note.changed'));
});

test('거리·조직·싸움판·응급처치·제작 같은 일이 맞는 역할 경험이 된다', () => {
  const ctx = calm();
  const { LU } = ctx;
  step(ctx, at(2, 12));
  const xp = () => S(ctx).xp;
  LU.events.emit('body:fought', { win: true });
  LU.events.emit('body:fought', { win: false });
  assert.equal(xp().solo, 4);
  LU.events.emit('street:paid', { k: 'datajack', amount: 1 });
  assert.equal(xp().hacker, 8);
  assert.equal(xp().fixer, 1);
  LU.events.emit('crew:worked', { kind: 'strip', caught: false });
  LU.events.emit('crew:worked', { kind: 'strip', caught: true });
  assert.equal(xp().tech, 3, '잡힌 일은 안 셈');
  LU.events.emit('item:crafted', { r: 'splint' });
  LU.events.emit('item:patched', { k: 'phone' });
  assert.equal(xp().tech, 7);
  LU.events.emit('body:aid', { kind: 'kit' });
  assert.equal(xp().medic, 0, '치료할 상처가 없으면 안 셈');
  LU.body.injure('cut', 'armL', { severity: 0.6 });
  const e = { kind: 'kit' };
  LU.events.emit('body:aid', e);
  assert.ok(e.done);
  assert.equal(xp().medic, 2);
  LU.events.emit('hustle:worked', { gig: 'delivery' });
  LU.events.emit('hustle:worked', { gig: 'flyer' });
  assert.equal(xp().nomad, 2);
  LU.conditions.apply('inLab', { severity: 1, src: 'lab' });
  LU.events.emit('body:fought', { win: true });
  assert.equal(xp().solo, 4, '연구소 안에서는 안 쌓인다');
});

test('특기가 다른 시스템 값을 바꾼다: 해결사 몫·공연가 평판·의료기술자 출혈·기술자 수리', () => {
  const ctx = calm();
  const { LU } = ctx;
  step(ctx, at(2, 12));
  LU.street.fixer();
  near(LU.street.cutOf(), 0.2);
  LU.role.gain('fixer', 2000);
  near(LU.street.cutOf(), 0.15);
  near(LU.mod.value('econ.priceMul', 1), 0.9);
  LU.role.gain('performer', 3000);
  assert.equal(LU.role.main(), 'performer');
  near(LU.street.cutOf(), 0.2);
  const before = LU.state.sys('street').rep;
  LU.street.gain(10);
  near(LU.state.sys('street').rep - before, 15);
  LU.role.gain('medic', 5000);
  near(LU.mod.value('rescue.self', 1), 0.6);
  near(LU.mod.value('body.healRate', 1), 1.3);
  LU.role.gain('tech', 8000);
  near(LU.mod.value('tech.repair', 1), 0.6);
  assert.ok(!LU.conditions.has('role_medic'));
});
