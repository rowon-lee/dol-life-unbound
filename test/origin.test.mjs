import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger, liveOrigin } from './harness.mjs';

const at = (d, hh) => d * 24 + hh - 7;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, trauma: 0, traumamax: 5000 };
const MON = (hour) => ({ day: 2, dayIndex: 2, hour, minuteOfDay: hour * 60, weekDay: 2 });

function calm() {
  const ctx = liveOrigin(quietHunger(quietMask(quietCity(loadMod()))));
  const { LU } = ctx;
  LU.body.RULE.fluPerHour = 0;
  LU.city.RULE.mugRate = 0;
  LU.rescue.RULE.off = true;
  LU.origin.RULE.strike = 0;
  LU.origin.RULE.enemyGone = 0;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('origin');
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
/** 첫 화면(정산 없음)을 그리고 2일째 정오까지 간다. 돌려주는 base는 0일째의 날 번호 */
function begin(ctx, extra) {
  step(ctx, at(0, 8), extra);
  const base = ctx.LU.state.core().day;
  ctx.base = base;
  return step(ctx, at(2, 12), extra);
}
/** 날 번호 d(절대값)의 정오로 */
const toDay = (ctx, d, extra) => step(ctx, at(d - ctx.base, 12), extra);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' != ' + b);
const lines = (LU) => (LU.state.core().summary ? LU.state.core().summary.lines.map((l) => l.key) : []);

test('출신은 첫 정산에 한 번 굴리고, 숨은 상태 보정치와 역할 경험 씨앗을 남긴다', () => {
  const ctx = calm();
  const { LU } = ctx;
  begin(ctx, { money: 100000 });
  const s = S(ctx);
  assert.ok(LU.origin.BACKGROUNDS[s.bg], '출신이 정해짐');
  const B = LU.origin.BACKGROUNDS[s.bg];
  const L = lines(LU);
  assert.ok(L.includes('origin.intro.' + s.bg));
  assert.ok(L.includes('origin.intro.enemy'));
  assert.ok(L.includes('origin.intro.goal'));
  assert.ok(LU.conditions.has('bg_' + s.bg));
  assert.equal(LU.state.sys('role').xp[B.role], B.xp, '역할 경험 씨앗');
  assert.ok(s.enemy && LU.origin.ENEMIES[s.enemy.k]);
  assert.ok(LU.origin.GOALS.includes(s.goal.k));
  const bg = s.bg;
  step(ctx, at(3, 12), { money: 100000 });
  assert.equal(S(ctx).bg, bg, '다시 굴리지 않음');
  assert.ok(!lines(LU).includes('origin.intro.' + bg));
  assert.equal(LU.state.sys('role').xp[B.role], B.xp, '씨앗은 한 번');
});

test('출신마다 보정치가 다르다: 실험 아동은 집중 +5%·기분 −3, 기업 간부 집안은 신용점수 −30', () => {
  const ctx = calm();
  const { LU } = ctx;
  begin(ctx, { money: 100000 });
  LU.state.sys('role').xp = Object.fromEntries(LU.role.ROLES.map((r) => [r, 0]));
  LU.role.sync();
  LU.origin.roll('labChild');
  // 해커 경험 50 = 1등급 → 해커 특기도 집중 +0.01
  near(LU.mod.value('mind.focus', 0), 0.05 + 0.01);
  assert.ok(!LU.conditions.has('bg_corpKid'));
  LU.origin.roll('corpKid');
  assert.ok(!LU.conditions.has('bg_labChild'), '앞 출신 상태는 꺼짐');
  // 기업인 경험 60이 해커 50을 15% 넘게 앞서 주 역할이 기업인 1등급(신용 +4)
  near(LU.mod.value('econ.creditBonus', 0), -30 + 4);
});

test('원수의 미움은 시간이 지나며 목표로 오르고, 손을 쓰면 30 줄어든다(강도·제보·일터·폭행)', () => {
  const ctx = calm();
  const { LU } = ctx;
  begin(ctx, { money: 100000 });
  const s = S(ctx);
  s.enemy = { k: 'corp', hate: 20, since: ctx.base + 2 };
  step(ctx, at(122, 12), { money: 100000 });
  const T = LU.origin.ENEMIES.corp.target;
  const want = T + (20 - T) * Math.exp(-120 / LU.origin.RULE.hateTau);
  assert.ok(Math.abs(s.enemy.hate - want) < 0.5, s.enemy.hate + ' ~ ' + want);
  assert.ok(LU.conditions.has('hunted_enemy') === s.enemy.hate >= 60);
  // 이제 반드시 손을 쓴다
  LU.origin.RULE.strike = 1;
  s.enemy.hate = 100;
  let tipped = 0;
  LU.events.on('social:tipoff', () => tipped++);
  LU.origin.rand = () => 0; // 손쓰기 굴림 통과, 첫 방법(tip) 고름
  step(ctx, at(123, 12), { money: 100000 });
  LU.origin.rand = null;
  assert.equal(tipped, 1, '기업 보안 요원은 경찰에 흘림');
  assert.ok(lines(LU).includes('origin.report.strike.tip'));
  assert.ok(s.enemy.hate < 80, '손쓴 뒤 미움 −30 (그날 오름 포함)');
});

test('원수 끝내기: 조직원은 힘으로(이기면 원수 끝·폭행 수치, 복수 목표 이룸), 수금원은 빚을 갚으면 끝', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 100000 });
  const s = S(ctx);
  s.enemy = { k: 'gang', hate: 50, since: ctx.base + 2 };
  s.goal = { k: 'revenge', since: ctx.base + 2 };
  // 낮에는 없다
  const day = LU.actions.available('Industrial Alleyways', V, MON(12)).find((a) => a.id === 'originConfront');
  assert.equal(day.disabled, 'origin.why.notHere');
  const night = LU.actions.available('Industrial Alleyways', V, MON(22)).find((a) => a.id === 'originConfront');
  assert.ok(night && !night.disabled);
  V.crime = { assault: { current: 0, history: 0, daily: 0, count: 0 } };
  LU.origin.rand = () => 0; // 이김
  const r = LU.origin.confront(V, MON(22));
  LU.origin.rand = null;
  assert.equal(r.key, 'origin.done.fightWin');
  assert.equal(s.enemy, null);
  assert.equal(V.crime.assault.current, LU.origin.RULE.fightPts, '원본 폭행 수치');
  assert.ok(s.met.includes('revenge'));
  assert.ok(LU.conditions.has('goalMet'));
  assert.notEqual(s.goal.k, 'revenge', '새 목표');
  // 수금원
  s.enemy = { k: 'collector', hate: 40, since: ctx.base + 2, debt: 200000 };
  const fee = LU.origin.debtFee();
  V.money = 1000000;
  const m0 = LU.game.get('money', V);
  const r2 = LU.origin.confront(V, MON(12));
  assert.equal(r2.key, 'origin.done.payDebt');
  assert.equal(LU.game.get('money', V), m0 - fee);
  assert.equal(s.enemy, null);
});

test('고아원 원수는 이야기로 미움을 줄이고, 20 밑이면 화해로 끝난다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 100000 });
  const s = S(ctx);
  s.enemy = { k: 'rival', hate: 90, since: ctx.base + 2 };
  LU.origin.rand = () => 0;
  assert.equal(LU.origin.confront(V, MON(12)).key, 'origin.done.talkOk');
  assert.equal(s.enemy.hate, 40);
  assert.equal(LU.origin.confront(V, MON(12)).key, 'origin.done.talkEnd');
  assert.equal(s.enemy, null);
  LU.origin.rand = null;
});

test('은인: 빈털터리면 180일에 한 번 돈을 주고, 얼마 뒤 부탁한다. 기한을 넘기면 은인을 잃는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  begin(ctx, { money: 100000 });
  const s = S(ctx);
  s.ally = { k: 'oldcop', last: null, ask: null };
  const V = step(ctx, at(3, 12), { money: 0 });
  assert.ok(lines(LU).includes('origin.report.allyGift.oldcop'));
  assert.ok(LU.game.get('money', V) >= 15000);
  assert.ok(s.ally.due > ctx.base + 3);
  // 다음 날 또 빈털터리여도 다시 주지 않는다
  step(ctx, at(4, 12), { money: 0 });
  assert.ok(!lines(LU).includes('origin.report.allyGift.oldcop'));
  toDay(ctx, s.ally.due, { money: 0 });
  assert.ok(lines(LU).includes('origin.report.allyAsk.oldcop'));
  assert.ok(LU.origin.allyOpen('Barb Street'));
  const row = LU.actions.available('Barb Street', V, MON(12)).find((a) => a.id === 'originFavor');
  assert.ok(row && row.to === 'LU Scene');
  const until = s.ally.ask.until;
  toDay(ctx, until + 1, { money: 0 });
  assert.ok(lines(LU).includes('origin.report.allyLost'));
  assert.equal(s.ally, null);
});

test('은인의 부탁을 들어주면 법이 잡을지 정하고 부탁은 끝난다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 100000 });
  const s = S(ctx);
  s.ally = { k: 'barkeep', last: ctx.base + 2, ask: { until: ctx.base + 9 } };
  let offense = null;
  LU.events.on('law:offense', (e) => (offense = e));
  const r = LU.origin.favor(V);
  assert.ok(offense && offense.why === 'origin_favor');
  assert.equal(r.caught, !!(offense.result && offense.result.caught));
  assert.equal(s.ally.ask, null);
  assert.ok(s.ally, '은인은 남는다');
});

test('목표: 거리 전설·결혼·역할 10등급이 이벤트로 이뤄지고, 목표가 아닌 일은 안 셈', () => {
  const ctx = calm();
  const { LU } = ctx;
  begin(ctx, { money: 100000 });
  const s = S(ctx);
  s.goal = { k: 'name', since: ctx.base + 2 };
  LU.events.emit('social:married', {});
  assert.equal(s.goal.k, 'name', '목표가 아니면 안 셈');
  LU.events.emit('street:rose', { tier: 3 });
  assert.equal(s.goal.k, 'name');
  LU.events.emit('street:rose', { tier: 4 });
  assert.ok(s.met.includes('name'));
  s.goal = { k: 'master', since: ctx.base + 2 };
  LU.events.emit('role:ranked', { role: 'solo', rank: 10 });
  assert.ok(s.met.includes('master'));
  step(ctx, at(3, 12), { money: 100000 });
  assert.ok(lines(LU).includes('origin.report.goalMet.name'));
});

test('빚 없이 1년: 빚이 생기면 처음부터 다시 센다', () => {
  const ctx = calm();
  const { LU } = ctx;
  begin(ctx, { money: 100000 });
  const s = S(ctx);
  s.goal = { k: 'debtFree', since: ctx.base + 2 };
  step(ctx, at(3, 12), { money: 100000 });
  assert.equal(s.goal.clean, ctx.base + 3);
  LU.conditions.apply('fineOverdue', { severity: 1, src: 'test' });
  step(ctx, at(4, 12), { money: 100000 });
  assert.equal(s.goal.clean, null);
  LU.conditions.remove('fineOverdue');
  step(ctx, at(5, 12), { money: 100000 });
  step(ctx, at(5 + 365, 12), { money: 100000 });
  assert.ok(s.met.includes('debtFree'));
});

test('이름을 바꾸면 원수의 미움이 줄고(기업은 덜), 시험 기본값(off)이면 출신을 굴리지 않는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  begin(ctx, { money: 100000 });
  const s = S(ctx);
  s.enemy = { k: 'gang', hate: 50, since: ctx.base + 2 };
  LU.events.emit('identity:changed', { kind: 'wash' });
  near(s.enemy.hate, 15);
  s.enemy = { k: 'corp', hate: 50, since: ctx.base + 2 };
  LU.events.emit('identity:changed', { kind: 'wash' });
  near(s.enemy.hate, 35);
  const off = quietCity(loadMod());
  begin(off);
  assert.equal(off.LU.state.sys('origin').bg, null);
});
