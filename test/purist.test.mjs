import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

// 개조 거부 공동체. 시작일은 토요일 07:00 (2일째 = 월요일)
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, traumamax: 5000, trauma: 0, drunk: 0 };
const NOW = (d, hour) => ({ day: d, dayIndex: d, hour, minuteOfDay: hour * 60, weekDay: ((6 + d) % 7) + 1 });

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  ctx.LU.city.RULE.mugRate = 0;
  ctx.LU.body.RULE.fluPerHour = 0;
  ctx.LU.purist.RULE.raid.odds = 0;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('purist');
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
const has = (LU, id) => LU.conditions.has(id);
const rows = (LU, p, V, now) => LU.actions.available(p, V, now, '').filter((a) => /^purist[A-Z]/.test(a.id || '') || /^purist\./.test(a.label || ''));
const install = (LU, V, id) => assert.ok(LU.cyber.install(id, { src: 'hospital', plan: 'cash', free: true }, V), id);

test('맨몸회 마당은 도무스 거리 10~21시, 모임·밥·텃밭으로 믿음이 쌓이고 40이면 식구가 된다', () => {
  const ctx = calm();
  const { LU } = ctx;
  LU.purist.rand = () => 0.5;
  const V = step(ctx, at(2, 10), { money: 0 });
  assert.equal(rows(LU, 'Domus Street', V, NOW(2, 22)).length, 0);
  LU.actions.run('puristOpen', null, V, NOW(2, 18));
  const r = rows(LU, 'Domus Street', V, NOW(2, 18));
  assert.ok(r.some((a) => a.id === 'puristMeet' && !a.disabled));
  assert.ok(r.find((a) => a.id === 'puristMeal').disabled, '믿음 10 전엔 밥 못 먹음');
  V.stress = 1000;
  assert.ok(LU.actions.run('puristMeet', null, V, NOW(2, 18)));
  assert.ok(V.stress < 1000);
  assert.equal(S(ctx).trust, 3);
  assert.equal(LU.purist.blocked('meet', 19), 'purist.why.done');
  // 텃밭·밥(믿음 10부터)
  S(ctx).trust = 12;
  assert.ok(LU.purist.farm(V, 11));
  assert.ok(V.money > 0, '현금 품삯');
  assert.equal(LU.purist.blocked('farm', 12), 'purist.why.done');
  let ate = null;
  LU.events.on('food:consumed', (e) => (ate = e));
  assert.ok(LU.purist.meal(V, 12));
  assert.equal(ate.hunger, 800);
  // 40이면 식구
  assert.equal(LU.purist.blocked('join', 12), 'purist.why.trust');
  S(ctx).trust = 40;
  assert.ok(LU.purist.join(12));
  assert.ok(has(LU, 'puristKin'));
  assert.ok(LU.mod.value('social.lonely', 1) < 1);
  // 식구는 믿음이 안 빠짐, 아니면 빠짐
  step(ctx, at(60, 12), { money: 0 });
  assert.equal(S(ctx).trust, 40);
});

test('개조가 있으면 믿음이 25에서 멈추고 못 들어가며, 공동체 의사가 떼어 내 준다. 모임은 인간성을 되돌린다', () => {
  const ctx = calm();
  const { LU } = ctx;
  LU.purist.rand = () => 0.9; // 감염 없음
  const V = step(ctx, at(2, 10), { money: 1000000 });
  LU.conditions.apply('graduate', { severity: 1, src: 'test' });
  install(LU, V, 'port');
  assert.equal(LU.purist.wired().n, 1);
  assert.equal(JSON.stringify(LU.purist.wired().ids), '["port"]');
  S(ctx).trust = 30;
  assert.equal(LU.purist.blocked('join', 12), 'purist.why.wired');
  // 인간성이 모임으로 돌아옴(최대치까지)
  const cy = LU.state.sys('cyber');
  cy.hum = cy.cap - 10;
  const h0 = cy.hum;
  assert.ok(LU.purist.meet(V, 18));
  assert.ok(cy.hum > h0);
  assert.equal(S(ctx).trust, 30, '개조가 있으면 25 넘게는 안 오름(이미 넘었으면 그대로)');
  // 떼어 내기
  LU.actions.run('puristOpen', null, V, NOW(2, 12));
  const strip = rows(LU, 'Domus Street', V, NOW(2, 12)).find((a) => a.id === 'puristStrip');
  assert.equal(strip.arg, 'port');
  assert.ok(!strip.disabled);
  const r = LU.actions.run('puristStrip', 'port', V, NOW(2, 12));
  assert.ok(r);
  assert.ok(!has(LU, 'cw_port'));
  assert.equal(LU.purist.wired().n, 0);
  assert.equal(S(ctx).stripped, 1);
  assert.equal(S(ctx).trust, 38, '떼어 내면 +8');
  S(ctx).trust = 40;
  assert.equal(LU.purist.blocked('join', 12), null);
  // 녹슨 턱 친구는 못 들어감
  LU.conditions.apply('gangAlly_jaw', { severity: 1, src: 'test' });
  assert.equal(LU.purist.blocked('join', 12), 'purist.why.jaw');
});

test('식구가 개조를 넣으면 쫓겨나 1년 못 돌아오고, 식구는 단속에 다칠 수 있다', () => {
  const ctx = calm();
  const { LU } = ctx;
  LU.purist.rand = () => 0.0;
  const V = step(ctx, at(2, 10), { money: 1000000 });
  LU.conditions.apply('graduate', { severity: 1, src: 'test' });
  S(ctx).trust = 50;
  assert.ok(LU.purist.join(12));
  // 단속
  LU.purist.RULE.raid.odds = 1;
  let raided = null;
  LU.events.on('purist:raided', (e) => (raided = e));
  step(ctx, at(3, 10), { money: 1000000 });
  assert.ok(raided && raided.hurt);
  assert.equal(S(ctx).raids, 1);
  LU.purist.RULE.raid.odds = 0;
  // 개조를 넣으면 쫓겨남
  install(LU, V, 'port');
  assert.equal(S(ctx).member, false);
  assert.equal(S(ctx).trust, 0);
  assert.ok(has(LU, 'puristCast'));
  assert.ok(!has(LU, 'puristKin'));
  assert.equal(LU.purist.blocked('meet', 18), 'purist.why.cast');
  LU.actions.run('puristOpen', null, V, NOW(3, 12));
  const r = rows(LU, 'Domus Street', V, NOW(3, 12));
  assert.ok(r.some((a) => a.label === 'purist.castNote'));
  assert.ok(!r.some((a) => a.id === 'puristMeet'));
});
