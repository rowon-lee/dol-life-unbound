import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

// 기억 지우기. 시작일은 토요일 07:00, 2일째 = 월요일
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, traumamax: 5000, drunk: 0 };
const wd = (d) => ((d - 2) % 7 + 1) % 7 + 1;
const NOW = (d, hour) => ({ day: d, dayIndex: d, hour, minuteOfDay: hour * 60, weekDay: wd(d) });

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  ctx.LU.city.RULE.mugRate = 0;
  ctx.LU.rescue.RULE.off = true;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('wipe');
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  ctx.LU.conditions.apply('graduate', { severity: 1, src: 'education' });
  return V;
}
const has = (LU, id) => LU.conditions.has(id);
const rows = (LU, p, V, now) => LU.actions.available(p, V, now, '').filter((a) => /^wipe/.test(a.id || a.label || ''));
const rolls = (LU, list) => {
  let i = 0;
  LU.wipe.rand = () => (i < list.length ? list[i++] : 0.99);
};

test('의원은 외상 진단이 있어야, 평일 낮에, 외상 기억만: 트라우마가 40% 줄고 기록이 남는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 12), { money: 5000000, trauma: 500 });
  LU.actions.run('wipeOpen', 'clinic', V, NOW(2, 12));
  const r0 = rows(LU, 'LU Clinic', V, NOW(2, 12));
  assert.ok(!r0.some((a) => a.arg === 'clinic:recent'), '의원은 최근 기억을 안 지움');
  assert.equal(r0.find((a) => a.arg === 'clinic:trauma').disabled, 'wipe.why.noNeed');
  V.trauma = 2000;
  assert.equal(LU.wipe.blocked('clinic', 'trauma', V, NOW(2, 12)), null);
  assert.equal(LU.wipe.blocked('clinic', 'trauma', V, NOW(2, 20)), 'wipe.why.clinicClosed');
  LU.conditions.remove('graduate');
  assert.equal(LU.wipe.blocked('clinic', 'trauma', V, NOW(2, 12)), 'wipe.why.student');
  LU.conditions.apply('graduate', { severity: 1, src: 'education' });

  LU.state.sys('undying').undying = true;
  const rec = LU.state.sys('undying').records;
  rolls(LU, [0.99, 0.99]); // 안 돌아옴, 엉뚱한 기억 없음
  const r = LU.actions.run('wipeDo', 'clinic:trauma', V, NOW(2, 12));
  assert.ok(r);
  assert.equal(V.trauma, 0, '2000 − 5000 × 0.4');
  assert.ok(has(LU, 'wipeGap'));
  assert.equal(S(ctx).count, 1);
  assert.equal(LU.state.sys('undying').records, rec + 1);
  assert.equal(S(ctx).threat, null, '의원은 사본을 안 남김');
});

test('외상 기억을 지우면 특수부대 악몽이 줄고, 30%는 지운 기억이 돌아온다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 12), { money: 5000000, trauma: 3000 });
  LU.conditions.apply('dutyStress', { severity: 0.8, src: 'specops' });
  rolls(LU, [0, 0, 0.99]); // 돌아옴, 30일 뒤, 엉뚱한 기억 없음
  LU.wipe.wipe('clinic', 'trauma', V, NOW(2, 12));
  assert.ok(Math.abs(LU.conditions.get('dutyStress').severity - 0.48) < 1e-6);
  assert.equal(V.trauma, 1000);
  assert.ok(S(ctx).relapse && S(ctx).relapse.back === 1000);
  step(ctx, at(33, 12), { trauma: 1000 });
  assert.equal(S(ctx).relapse, null);
  assert.ok(ctx.State.variables.trauma >= 2000, '트라우마가 다시 오름');
});

test('시술소: 현금, 최근 나쁜 기억을 지우면 나쁜 기분 기억이 사라지고, 사람들이 멀어진다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 22), { money: 0, trauma: 0 });
  assert.equal(LU.wipe.blocked('black', 'recent', V, NOW(2, 22)), 'undying.cashOnly');
  V.money = 300000;
  assert.equal(LU.wipe.blocked('black', 'recent', V, NOW(2, 14)), 'undying.backroomClosed');
  LU.events.emit('trial:dropped', {});
  LU.events.emit('surv:spotted', {});
  assert.ok(LU.state.sys('mind').memories.some((m) => m.add < 0));
  const soc = LU.state.sys('social');
  soc.people.push({ id: 'p_test', g: 'm', bond: 50, rel: null, t: 'warm' });
  const p = soc.people.at(-1);
  V.stress = 3000;
  rolls(LU, [0.99, 0.99]); // 엉뚱한 기억·사본 없음
  const r = LU.wipe.wipe('black', 'recent', V, NOW(2, 22));
  assert.ok(r);
  assert.equal(V.money, 50000, '£2,500 현금');
  assert.equal(V.stress, 2000);
  assert.ok(!LU.state.sys('mind').memories.some((m) => m.add < 0), '나쁜 기억이 사라짐');
  assert.equal(p.bond, 44, '아는 사람이 멀어짐(시술소 −6)');
});

test('흐림이 쌓이면 영구 후유증, 시술소 사본이면 협박: 안 내면 경찰로, 내면 끝', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = step(ctx, at(2, 22), { money: 5000000, trauma: 0 });
  rolls(LU, [0.99, 0, 0]); // 엉뚱한 기억 없음, 사본 있음, 10일 뒤
  const r = LU.wipe.wipe('black', 'recent', V, NOW(2, 22));
  assert.ok(r.copy);
  for (let i = 0; i < 2; i++) LU.wipe.wipe('black', 'recent', V, NOW(2, 23));
  assert.ok(has(LU, 'wipeFog'), '0.75 흐림');
  const tips = [];
  LU.events.on('social:tipoff', (e) => tips.push(e));
  V = step(ctx, at(13, 22));
  assert.ok(S(ctx).threat.due != null, '협박이 옴');
  assert.ok(rows(LU, 'LU Backroom', V, NOW(13, 22)).some((a) => a.id === 'wipePay'));
  V = step(ctx, at(21, 22));
  assert.equal(S(ctx).threat, null);
  assert.equal(tips.length, 1, '사본이 경찰에 넘어감');

  // 내면 끝
  const c2 = calm();
  let V2 = step(c2, at(2, 22), { money: 5000000 });
  rolls(c2.LU, [0.99, 0, 0]);
  c2.LU.wipe.wipe('black', 'recent', V2, NOW(2, 22));
  V2 = step(c2, at(13, 22));
  const m = V2.money;
  assert.ok(c2.LU.wipe.payThreat(V2, NOW(13, 22)) > 0);
  assert.equal(V2.money, m - c2.LU.wipe.RULE.threat.amount);
  assert.equal(c2.LU.state.sys('wipe').threat, null);
});
