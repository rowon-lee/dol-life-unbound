import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod as load, dol, quietCity, quietMask } from './harness.mjs';

// 도시 밖 떠돌이 일가. 시작 시각: 토요일 07:00
const loadMod = () => {
  const ctx = quietMask(quietCity(load()));
  ctx.LU.nomad.RULE.raid = 0; // 기업 보안이 야영지를 밀어내지 않게
  return ctx;
};
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { money: 0, tiredness: 0, stress: 1000, stressmax: 10000, hunger: 0, thirst: 0, hygiene: 0, pain: 0 };

function game(ctx, hours, extra, passage) {
  const V = ctx.State.variables;
  if (passage !== undefined) ctx.State.passage = passage;
  Object.assign(V, dol(hours, V.sleepStat || 0), extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
const now = (hour) => ({ day: 3, dayIndex: 0, hour, minuteOfDay: hour * 60, weekDay: 3 });
const rows = (LU, p, V, hour) => LU.actions.available(p, V, now(hour), '<a data-passage="Farm Road 1">x</a>');
const row = (LU, p, V, hour, id) => rows(LU, p, V, hour).find((a) => a.id === id || a.label === id);
/** 야영지가 열려 있고 days일 뒤 떠난다 */
function camp(ctx, days) {
  const s = ctx.LU.state.sys('nomad');
  s.here = true;
  s.until = ctx.LU.state.core().day + days;
  return s;
}

test('일가는 머물다 떠나기를 되풀이하고, 하베스트 거리에서 야영지로 가는 길은 있을 때만 열린다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  game(ctx, at(0, 8), fresh);
  let V = game(ctx, at(1, 10), fresh);
  const s = LU.state.sys('nomad');
  assert.ok(s.until != null, '첫 정산이 오는 날을 정한다');
  let flips = 0;
  let was = s.here;
  for (let d = 2; d < 200; d += 5) {
    V = game(ctx, at(d, 10), fresh);
    if (s.here !== was) flips += 1;
    was = s.here;
    assert.ok(s.until > LU.state.core().day);
  }
  assert.ok(flips >= 4, '오고 가기를 되풀이한다');
  V.stress = 0; // 200일 동안 쌓인 스트레스(평범한 화면이 아니게 된다)를 비운다
  // 처음 보는 사람에게 빈 야영지는 안 보인다
  s.here = false;
  s.met = false;
  assert.equal(row(LU, 'Harvest Street', V, 12, 'nomad.go'), undefined);
  camp(ctx, 10);
  assert.equal(row(LU, 'Harvest Street', V, 12, 'nomad.go').to, 'LU Caravan');
  rows(LU, 'LU Caravan', V, 12); // 한 번 가 보면
  s.here = false;
  assert.equal(row(LU, 'Harvest Street', V, 12, 'nomad.go').disabled, 'nomad.why.gone');
});

test('모닥불·정비로 믿음을 쌓고, 믿음이 차야 밀수·호송·일가가 열린다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, at(1, 10), fresh);
  const s = camp(ctx, 12);
  assert.equal(row(LU, 'LU Caravan', V, 12, 'nomadSmuggle').disabled, 'nomad.why.trust');
  assert.equal(row(LU, 'LU Caravan', V, 12, 'nomadJoin').disabled, 'nomad.why.trust');
  const stress = V.stress;
  assert.equal(LU.actions.run('nomadSit', null, V, now(12)).key, 'nomad.done.sit');
  assert.ok(V.stress < stress);
  assert.equal(s.trust, 2);
  assert.equal(row(LU, 'LU Caravan', V, 12, 'nomadSit').disabled, 'nomad.why.today');
  assert.equal(row(LU, 'LU Caravan', V, 22, 'nomadFix').disabled, 'nomad.why.fixHours');
  const money = V.money;
  assert.equal(LU.actions.run('nomadFix', null, V, now(12)).key, 'nomad.done.fix');
  assert.ok(V.money > money);
  assert.equal(s.trust, 6);
  // 모닥불만으로는 20까지만
  s.trust = 19;
  s.sat = null;
  LU.nomad.sit(V);
  assert.equal(s.trust, 20);
  s.sat = null;
  LU.nomad.sit(V);
  assert.equal(s.trust, 20);
  // 밀수는 밤에만
  assert.equal(row(LU, 'LU Caravan', V, 12, 'nomadSmuggle').disabled, 'nomad.why.night');
  assert.ok(!row(LU, 'LU Caravan', V, 22, 'nomadSmuggle').disabled);
  assert.equal(row(LU, 'LU Caravan', V, 22, 'nomadSmuggle').to, 'LU Scene');
  // 일가가 되면 상태가 붙고 믿음이 안 빠진다
  s.trust = 60;
  assert.equal(LU.actions.run('nomadJoin', null, V, now(12)).key, 'nomad.done.join');
  assert.ok(LU.conditions.has('nomadKin'));
  assert.ok(LU.mod.value('vehicle.crash', 1) < 1);
  V = game(ctx, at(40, 10), fresh);
  assert.equal(s.trust, 60);
});

test('일가가 아니면 믿음이 천천히 빠진다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  game(ctx, at(1, 10), fresh);
  const s = LU.state.sys('nomad');
  s.trust = 40;
  game(ctx, at(1 + 365, 10), fresh);
  assert.ok(s.trust > 10 && s.trust < 20, String(s.trust));
});

test('호송: 힘으로 이기면 호송비, 지면 다친다. 3일에 한 번', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, at(1, 10), fresh);
  const s = camp(ctx, 12);
  s.trust = 45;
  const hurt = [];
  LU.events.on('body:hurt', (e) => hurt.push(e.src));
  LU.nomad.rand = () => 0;
  const money = V.money;
  assert.equal(LU.actions.run('nomadConvoy', null, V, now(12)).key, 'nomad.done.convoyWin');
  assert.ok(V.money > money);
  assert.equal(row(LU, 'LU Caravan', V, 12, 'nomadConvoy').disabled, 'nomad.why.convoyRest');
  s.convoy -= 3;
  LU.nomad.rand = () => 0.9999;
  assert.equal(LU.actions.run('nomadConvoy', null, V, now(12)).key, 'nomad.done.convoyLost');
  assert.ok(hurt.includes('convoy'));
});

test('길 따라 나가기: 일가만, 떠나기 3일 안. 몫을 받고 경찰 주목이 식고 피로는 비운다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, at(1, 10), fresh);
  const s = camp(ctx, 10);
  s.trust = 60;
  assert.equal(row(LU, 'LU Caravan', V, 12, 'nomadRoad'), undefined, '일가가 아니면 줄이 없다');
  LU.nomad.join();
  assert.equal(row(LU, 'LU Caravan', V, 12, 'nomadRoad').disabled, 'nomad.why.notYet');
  s.until = LU.state.core().day + 2;
  const r = row(LU, 'LU Caravan', V, 12, 'nomadRoad');
  assert.ok(!r.disabled && /<<pass 20160>>/.test(r.wiki));
  LU.state.sys('police').heat = 50;
  const hurt = [];
  LU.events.on('body:hurt', (e) => hurt.push(e.src));
  LU.nomad.rand = () => 0; // 습격·잃음 둘 다
  const money = V.money;
  const out = LU.actions.run('nomadRoad', null, V, now(12));
  assert.equal(out.key, 'nomad.after');
  assert.ok(V.money > money);
  assert.ok(LU.state.sys('police').heat <= 20);
  assert.ok(LU.conditions.has('onRoad'));
  assert.ok(hurt.includes('raid'));
  assert.equal(s.here, false);
  assert.equal(s.trips, 1);
  V.tiredness = 1500;
  LU.nomad.back(V);
  assert.equal(V.tiredness, 0);
  // 길 위 상태는 14일 기한에 풀린다
  V = game(ctx, at(1 + 15, 12), fresh);
  assert.ok(!LU.conditions.has('onRoad'));
});
