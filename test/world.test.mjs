import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol } from './harness.mjs';

// 사이버펑크 묶음 3: 바닷가 기업 도시 세이블 항(구역 등급·기업 사건·도시 소개)
const at = (d, hh) => d * 24 + hh - 7;
function game(ctx, hours, extra, passage) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), { money: 0, stress: 0, stressmax: 10000, outside: 0 }, extra || {});
  ctx.State.passage = passage || 'Bedroom';
  ctx.LU.clock.tick(V);
  ctx.LU.events.emit('passage:end', V);
  return V;
}
function calm() {
  const ctx = loadMod();
  const { LU } = ctx;
  LU.systems.survival.onTick = () => {};
  LU.body.RULE.fluPerHour = 0;
  LU.power.RULE.off = true;
  LU.city.RULE.eventsPerDay = 0;
  for (const p of Object.values(LU.city.PHASES)) p.next = {};
  return ctx;
}
const lines = (LU) => LU.state.core().summary.lines.map((l) => l.key);

test('구역 등급: 기업 중심가는 단속이 세고 강도가 적고, 버려진 구역은 경찰이 거의 안 온다', () => {
  const ctx = calm();
  const { LU } = ctx;
  for (const d of Object.keys(LU.city.DISTRICTS)) assert.ok(LU.city.ZONE_OF[d], '구역마다 등급이 있다: ' + d);
  game(ctx, at(0, 9), { bus: 'danube' }, 'Danube Street');
  assert.ok(LU.conditions.has('zone_tower'));
  assert.ok(LU.mod.value('city.mug', 1) < 0.5);
  const towerHeat = LU.mod.value('law.heat', 1);
  game(ctx, at(0, 10), { bus: 'wolf' }, 'Wolf Street');
  assert.ok(!LU.conditions.has('zone_tower') && LU.conditions.has('zone_waste'));
  assert.ok(LU.mod.value('city.mug', 1) > 1.4);
  assert.ok(LU.mod.value('law.heat', 1) < towerHeat / 2, '버려진 구역 단속 ' + LU.mod.value('law.heat', 1) + ' / 중심가 ' + towerHeat);
  game(ctx, at(0, 11), { bus: 'barb' }, 'Barb Street');
  assert.ok(!LU.conditions.has('zone_waste') && !LU.conditions.has('zone_tower'), '상가는 등급 효과가 없다');
});

test('기업 사건: 이름이 걸린 기사, 인수 합병은 정리해고, 정보 유출은 신용 점수를 깎는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  game(ctx, at(0, 9));
  const lay = [];
  LU.events.on('city:layoffs', (e) => lay.push(e));
  const e = LU.city.startEvent('buyout');
  assert.equal(e.corps.length, 2);
  assert.notEqual(e.corps[0], e.corps[1], '서로 다른 두 기업');
  assert.equal(lay.length, 1);
  const q = LU.state.sys('city').news.queue;
  const item = q.find((x) => x.key.indexOf('news.ev.buyout.') === 0);
  assert.ok(item && item.vars.corp && item.vars.corp2);
  assert.ok(LU.t(item.key, item.vars).indexOf(item.vars.corp) >= 0, '기사 제목에 기업 이름이 나온다');
  const b = LU.city.startEvent('blackout');
  assert.deepEqual([...b.corps], ['volta']);
  const before = LU.mod.value('econ.creditBonus', 0);
  LU.city.startEvent('dataLeak');
  assert.equal(LU.mod.value('econ.creditBonus', 0), before - 25);
  const w = LU.city.startEvent('corpWar');
  assert.ok(['wolf', 'elk', 'mer', 'industrial', 'commercial', 'connudatus'].includes(w.d));
  assert.ok(LU.city.crimeOf(w.d) >= LU.state.sys('city').crime[w.d] + 0.2 - 1e-9 || LU.city.crimeOf(w.d) === 1);
});

test('기업 사건 기사·이름 키가 모두 있다', () => {
  const ctx = calm();
  const { LU } = ctx;
  for (const id of Object.keys(LU.city.CORPS)) assert.notEqual(LU.t('corp.' + id), 'corp.' + id);
  for (const [id, D] of Object.entries(LU.city.EVENTS)) {
    assert.notEqual(LU.t('city.ev.' + id), 'city.ev.' + id);
    for (let i = 0; i < D.n; i++) assert.notEqual(LU.t('news.ev.' + id + '.' + i), 'news.ev.' + id + '.' + i);
  }
});

test('도시 소개는 첫 정산에 한 번만 나온다', () => {
  const ctx = calm();
  const { LU } = ctx;
  game(ctx, at(0, 9));
  game(ctx, at(1, 9));
  assert.ok(lines(LU).includes('world.intro'));
  game(ctx, at(2, 9));
  assert.ok(!lines(LU).includes('world.intro'));
});
