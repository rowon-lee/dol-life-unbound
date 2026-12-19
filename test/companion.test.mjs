import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

// AI 동반자 구독. 시작일은 토요일 07:00
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, traumamax: 5000, drunk: 0 };
const NOW = (d, hour) => ({ day: d, dayIndex: d, hour, minuteOfDay: hour * 60 });

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  ctx.LU.city.RULE.mugRate = 0;
  ctx.LU.rescue.RULE.off = true;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('companion');
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
const has = (LU, id) => LU.conditions.has(id);
const rows = (LU, p, V, now) => LU.actions.available(p, V, now, '').filter((a) => /^ai[A-Z]/.test(a.id || ''));
const never = (LU) => {
  LU.companion.rand = () => 0.99;
};

test('집에서만 휴대폰으로 연다. 무료 요금제는 대화 기록을 팔고, 말은 하루 한 번만 받아 준다', () => {
  const ctx = calm();
  const { LU } = ctx;
  never(LU);
  const V = step(ctx, at(1, 20), { money: 100000 });
  assert.equal(rows(LU, 'Docks', V, NOW(1, 20)).length, 0, '집 밖에서는 안 보임');
  LU.actions.run('aiOpen', null, V, NOW(1, 20));
  const r0 = rows(LU, 'Bedroom', V, NOW(1, 20));
  assert.ok(r0.some((a) => a.id === 'aiSub' && a.arg === 'free'));
  assert.ok(!r0.some((a) => a.id === 'aiTalk'), '가입 전에는 말을 못 검');

  assert.ok(LU.actions.run('aiSub', 'free', V, NOW(1, 20)));
  assert.equal(S(ctx).tier, 'free');
  assert.ok(has(LU, 'aiLogged'));
  assert.ok(LU.mod.value('econ.priceMul', 1) > 1, '맞춤 가격');

  V.stress = 1000;
  const lonely = LU.mod.value('social.lonely', 1);
  assert.ok(LU.actions.run('aiTalk', null, V, NOW(1, 20)));
  assert.equal(V.stress, 850);
  assert.ok(has(LU, 'aiCompany'));
  assert.ok(LU.mod.value('social.lonely', 1) < lonely, '외로움이 덜 쌓임');
  assert.ok(S(ctx).bond > 0 && S(ctx).bond <= 2, '무료는 정이 반만 듦');
  assert.equal(LU.companion.talkBlocked(), 'companion.why.today');
});

test('유료 요금제는 가입 때와 28일마다 돈이 나가고, 못 내면 지워져 정이 깊었으면 금단이 온다', () => {
  const ctx = calm();
  const { LU } = ctx;
  never(LU);
  let V = step(ctx, at(1, 20), { money: 100000 });
  const p = LU.companion.price('basic');
  assert.ok(p >= 3000);
  const m0 = V.money;
  assert.ok(LU.companion.subscribe('basic', V));
  assert.equal(V.money, m0 - p);
  S(ctx).bond = 45;

  V = step(ctx, at(30, 9), { money: 100000 });
  assert.equal(S(ctx).tier, 'basic', '28일 결제가 빠짐');
  assert.ok(V.money < 100000);

  V = step(ctx, at(58, 9), { money: 0 });
  assert.equal(S(ctx).tier, null, '못 내면 끝');
  assert.ok(has(LU, 'aiWithdrawal'), '정 30 넘었으면 금단');
  assert.equal(S(ctx).bond, 0);
});

test('정이 60 넘으면 사람들과 멀어지고, 이틀 넘게 못 만나면 기분이 떨어지며, 연인이 대화 기록을 볼 수 있다', () => {
  const ctx = calm();
  const { LU } = ctx;
  never(LU);
  let V = step(ctx, at(1, 20), { money: 1000000 });
  LU.companion.subscribe('premium', V);
  S(ctx).bond = 70;
  LU.companion.sync();
  assert.ok(has(LU, 'aiAttached'));

  let n = 0;
  LU.events.on('companion:cold', () => (n += 1));
  V = step(ctx, at(9, 9), { money: 1000000 });
  assert.ok(n >= 1, '7일마다 멀어짐');
  assert.ok(has(LU, 'aiMissing'), '이틀 넘게 말을 안 걸면');

  // 사람 쪽: 멀어짐은 아는 사람 모두, 연인은 기록을 보면 크게
  const people = LU.state.sys('social').people;
  const friend = { id: 'p_friend', g: 'm', bond: 50, rel: null, t: 'warm', met: 0, seen: LU.clock.now() };
  const lover = { id: 'p_love', g: 'f', bond: 60, rel: 'partner', t: 'warm', met: 0, seen: LU.clock.now() };
  people.push(friend, lover);
  LU.events.emit('companion:cold', { amount: 3 });
  assert.equal(friend.bond, 47);
  LU.conditions.apply('inLove', { severity: 1, src: 'test' });
  LU.companion.rand = () => 0.01; // 대화 기록을 봄
  const r = LU.companion.talk(V);
  assert.ok(r.caught);
  assert.equal(lover.bond, 57 - 12);
  assert.ok(!has(LU, 'aiMissing'), '말을 걸면 풀림');
});

test('대화 기록이 새면 숨긴 일이 있을 때만 경찰에 넘어간다', () => {
  const ctx = calm();
  const { LU } = ctx;
  never(LU);
  let V = step(ctx, at(1, 20), { money: 100000 });
  LU.companion.subscribe('free', V);
  let tips = 0;
  let breaches = 0;
  LU.events.on('social:tipoff', (e) => {
    if (e.who === 'companion') tips += 1;
  });
  LU.events.on('companion:breach', () => (breaches += 1));
  LU.companion.rand = () => 0.0001;
  V = step(ctx, at(2, 9));
  assert.equal(breaches, 1);
  assert.equal(tips, 0, '숨긴 일이 없으면 신고 없음');
  LU.state.sys('drugs').dep.boost = 50; // 거리 약 의존
  V = step(ctx, at(3, 9));
  assert.equal(breaches, 2);
  assert.equal(tips, 1);
});

test('해지하면 계정이 끝나고, 연구소에 끌려가도 끝난다', () => {
  const ctx = calm();
  const { LU } = ctx;
  never(LU);
  const V = step(ctx, at(1, 20), { money: 100000 });
  LU.companion.subscribe('free', V);
  S(ctx).bond = 20;
  LU.actions.run('aiOpen', null, V, NOW(1, 20));
  const r = LU.actions.run('aiCancel', null, V, NOW(1, 20));
  assert.equal(r.key, 'companion.done.cancel');
  assert.equal(S(ctx).tier, null);
  assert.ok(!has(LU, 'aiWithdrawal'), '정이 얕으면 금단 없음');
  LU.companion.subscribe('free', V);
  LU.events.emit('lab:taken', {});
  assert.equal(S(ctx).tier, null);
});
