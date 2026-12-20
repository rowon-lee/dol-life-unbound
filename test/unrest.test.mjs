import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

// 시위·폭동·통행금지. 시작일은 토요일 07:00 (2일째 = 월요일)
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, traumamax: 5000, trauma: 0, drunk: 0 };
const NOW = (d, hour) => ({ day: d, dayIndex: d, hour, minuteOfDay: hour * 60, weekDay: ((6 + d) % 7) + 1 });
const MON = 2;

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  ctx.LU.city.RULE.mugRate = 0;
  ctx.LU.rescue.RULE.off = true;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('unrest');
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
const rows = (LU, p, V, now) => LU.actions.available(p, V, now, '').filter((a) => /^unrest[A-Z]/.test(a.id || '') || /^unrest\./.test(a.label || ''));
const fix = (LU, x) => {
  LU.unrest.rand = () => x;
};

test('민심 목표는 경기·도시 사건·베일 위탁·불씨로 오르고, 50을 넘으면 들끓는 도시 상태가 생긴다', () => {
  const ctx = calm();
  const { LU } = ctx;
  fix(LU, 0.5);
  const V = step(ctx, at(1, 8));
  const base = LU.unrest.target();
  LU.conditions.apply('ev_layoffs', { severity: 1, src: 'test' });
  LU.conditions.apply('contract_veil', { severity: 1, src: 'test' });
  assert.equal(Math.round(LU.unrest.target() - base), 20, '정리해고 +15, 베일 +5');
  LU.events.emit('job:struck', {});
  LU.events.emit('media:published', { corp: 'argent', w: 40 });
  assert.equal(Math.round(LU.unrest.target() - base), 25, '파업 +3, 기사 무게 40 → +2');
  assert.ok(!LU.conditions.has('cityTense'));
  S(ctx).tension = 60;
  LU.events.emit('passage:end', V);
  assert.ok(LU.conditions.has('cityTense'));
  assert.ok(LU.mod.value('law.heat', 1) > 1);
  // 하루 지나면 목표 쪽으로 움직인다(굴림 없이 반대로 가지는 않음)
  LU.unrest.RULE.sigma = 0;
  LU.unrest.RULE.protest.odds = 0;
  LU.unrest.RULE.riot.odds = 0;
  const t0 = S(ctx).tension;
  const goal = LU.unrest.target();
  step(ctx, at(3, 8));
  assert.ok(Math.abs(S(ctx).tension - goal) < Math.abs(t0 - goal));
});

test('민심이 높으면 클리프 거리 시청 앞 시위가 열리고, 나가면 스트레스가 줄며, 진압되면 다치고 연행되면 벌금이 나온다', () => {
  const ctx = calm();
  const { LU } = ctx;
  fix(LU, 0.99);
  let V = step(ctx, at(1, 8));
  assert.equal(rows(LU, 'Cliff Street', V, NOW(MON, 11)).length, 0, '시위 없음');
  LU.unrest.RULE.riot.odds = 0;
  LU.unrest.RULE.sigma = 0;
  S(ctx).tension = 60;
  LU.unrest.RULE.tau = 1e9; // 민심이 그대로 남게
  fix(LU, 0);
  const news = [];
  LU.events.on('news:item', (e) => news.push(e.key));
  V = step(ctx, at(MON, 9));
  assert.ok(S(ctx).protest, '시위가 열림');
  assert.ok(news.some((k) => /^news\.unrest\.protest\./.test(k)));
  assert.equal(S(ctx).riot, null, '폭동 확률 0');

  let r = rows(LU, 'Cliff Street', V, NOW(MON, 9));
  assert.equal(r.find((a) => a.id === 'unrestMarch').disabled, 'unrest.why.hours');
  r = rows(LU, 'Cliff Street', V, NOW(MON, 11));
  assert.ok(r.some((a) => a.note));
  assert.ok(!r.find((a) => a.id === 'unrestMarch').disabled);
  assert.equal(rows(LU, 'High Street', V, NOW(MON, 11)).length, 0, '다른 거리에는 없음');

  fix(LU, 0.99);
  V.stress = 1000;
  const marched = [];
  LU.events.on('unrest:marched', (e) => marched.push(e));
  const res = LU.actions.run('unrestMarch', null, V, NOW(MON, 11));
  assert.ok(res);
  assert.equal(marched.length, 1);
  assert.ok(V.stress < 1000, '스트레스 줄어듦');
  assert.equal(rows(LU, 'Cliff Street', V, NOW(MON, 12)).find((a) => a.id === 'unrestMarch').disabled, 'unrest.why.marched');

  // 다음 날 나갔다가 진압·연행
  S(ctx).protest.until = LU.state.core().day + 3;
  V = step(ctx, at(MON + 1, 11));
  fix(LU, 0);
  const hurt = [];
  LU.events.on('body:hurt', (e) => hurt.push(e));
  const law = LU.state.sys('law');
  const fines = law.fines.length;
  assert.ok(LU.actions.run('unrestMarch', null, V, NOW(MON + 1, 11)));
  assert.equal(hurt.length, 1);
  assert.equal(hurt[0].src, 'riot');
  assert.equal(law.fines.length, fines + 1, '불법 집회 벌금');
  assert.equal(law.fines[law.fines.length - 1].why, 'unrest_protest');
  assert.ok(S(ctx).spark, '진압이 불씨를 남김');
});

test('폭동은 그 구역 거리에만 걸리고, 밤에 약탈하면 현금을 얻거나 잡히며, 통행금지 시각 밖의 거리에서는 벌금이 나온다', () => {
  const ctx = calm();
  const { LU } = ctx;
  fix(LU, 0.99);
  let V = step(ctx, at(1, 8));
  LU.unrest.RULE.sigma = 0;
  LU.unrest.RULE.protest.odds = 0;
  const s = S(ctx);
  s.riot = { zone: 'waste', until: LU.state.core().day + 3, why: 'test' };
  ctx.State.passage = 'Elk Street';
  LU.events.emit('passage:end', V);
  assert.ok(LU.conditions.has('riotNear'));
  assert.ok(LU.mod.value('city.mug', 1) > 1.5);
  ctx.State.passage = 'High Street';
  LU.events.emit('passage:end', V);
  assert.ok(!LU.conditions.has('riotNear'), '기업 중심가는 폭동 구역이 아님');
  assert.equal(rows(LU, 'High Street', V, NOW(1, 21)).length, 0);

  let r = rows(LU, 'Elk Street', V, NOW(1, 15));
  assert.equal(r.find((a) => a.id === 'unrestLoot').disabled, 'unrest.why.lootHours');
  r = rows(LU, 'Elk Street', V, NOW(1, 21));
  const loot = r.find((a) => a.id === 'unrestLoot');
  assert.ok(!loot.disabled);
  assert.equal(loot.to, 'LU Scene');

  // 안 잡힘
  ctx.State.passage = 'Elk Street';
  LU.unrest.RULE.loot.base = 0;
  const before = V.money || 0;
  const got = LU.unrest.loot(V, 21, 'Elk Street');
  assert.equal(got.caught, false);
  assert.ok(got.pay > 0);
  assert.equal(V.money, before + got.pay);
  assert.equal(LU.unrest.lootBlocked(23, 'Elk Street'), 'unrest.why.looted');

  // 잡힘
  s.looted = null;
  LU.unrest.RULE.loot.base = 1;
  const caught = LU.unrest.loot(V, 22, 'Elk Street');
  assert.equal(caught.caught, true);
  assert.equal(V.money, before + got.pay, '잡히면 돈 없음');

  // 통행금지
  LU.unrest.RULE.curfew.rate = 1;
  const law = LU.state.sys('law');
  const fines = law.fines.length;
  V = step(ctx, at(1, 22), { outside: 1 });
  V = step(ctx, at(1, 23, 30), { outside: 1 });
  assert.ok(LU.conditions.has('curfew'));
  assert.equal(law.fines.length, fines + 1, '통행금지 벌금 한 번');
  assert.equal(law.fines[law.fines.length - 1].why, 'unrest_curfew');
  V = step(ctx, at(2, 0, 30), { outside: 1 });
  assert.equal(law.fines.length, fines + 1, '6시간에 한 번');

  // 끝나면 민심이 내려가고 상태가 풀린다
  s.tension = 70;
  LU.unrest.RULE.tau = 1e9;
  LU.unrest.RULE.riot.odds = 0;
  ctx.State.passage = 'Elk Street';
  V = step(ctx, at(6, 12), { outside: 0 });
  assert.equal(s.riot, null);
  assert.ok(s.tension <= 46);
  assert.ok(!LU.conditions.has('riotNear'));
  assert.ok(!LU.conditions.has('curfew'));
});

test('민심이 65를 넘으면 폭동이 나고, 진압 불씨가 남은 날은 민심 55에서도 날 수 있으며, 연구소 안에서는 아무것도 안 생긴다', () => {
  const ctx = calm();
  const { LU } = ctx;
  fix(LU, 0.99);
  step(ctx, at(1, 8));
  LU.unrest.RULE.sigma = 0;
  LU.unrest.RULE.tau = 1e9;
  LU.unrest.RULE.protest.odds = 0;
  const s = S(ctx);
  s.tension = 80;
  LU.conditions.apply('inLab', { severity: 1, src: 'test' });
  fix(LU, 0);
  step(ctx, at(2, 8));
  assert.equal(s.riot, null, '연구소 안');
  LU.conditions.remove('inLab');
  step(ctx, at(3, 8));
  assert.ok(s.riot, '폭동');
  assert.ok(['waste', 'market', 'block'].includes(s.riot.zone));

  const ctx2 = calm();
  const L2 = ctx2.LU;
  L2.unrest.rand = () => 0.99;
  step(ctx2, at(1, 8));
  L2.unrest.RULE.sigma = 0;
  L2.unrest.RULE.tau = 1e9;
  L2.unrest.RULE.protest.odds = 0;
  L2.unrest.RULE.riot.odds = 0;
  const s2 = S(ctx2);
  s2.tension = 58;
  s2.spark = true;
  L2.unrest.rand = () => 0.1;
  step(ctx2, at(2, 8));
  assert.ok(s2.riot, '불씨로 번진 폭동');
  assert.equal(s2.riot.why, 'spark');
  assert.equal(s2.spark, false);
});
