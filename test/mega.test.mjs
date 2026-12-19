import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

// 메가빌딩 공동주택. 시작일은 토요일 07:00
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, traumamax: 5000, trauma: 0, drunk: 0 };
const MON = 2;
const NOW = (d, hour, weekDay = MON) => ({ day: d, dayIndex: d, hour, minuteOfDay: hour * 60, weekDay });

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  const { LU } = ctx;
  LU.city.RULE.mugRate = 0;
  LU.rescue.RULE.off = true;
  LU.housingData.HOMES.mega.hazards = {};
  const R = LU.mega.RULE;
  for (const k of ['lift', 'outage', 'death', 'gang', 'hike', 'condemn']) R[k].odds = 0;
  LU.mega.rand = () => 0.5;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('mega');
function step(ctx, hours, extra, passage) {
  const V = ctx.State.variables;
  if (passage !== undefined) ctx.State.passage = passage;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
const lines = (LU) => LU.state.core().history.flatMap((h) => h.lines.map((l) => l.key));
const rows = (LU, V, now) => LU.actions.available('LU Home', V, now).filter((a) => /^mega[A-Z]/.test(a.id || '') || /^mega\./.test(a.label || ''));

/** 월요일 10시에 메가빌딩 원룸 계약 */
function moveIn(ctx) {
  const { LU } = ctx;
  step(ctx, at(MON, 9, 30), { money: 1000000, renttime: 5 });
  LU.conditions.apply('graduate', { severity: 1 });
  const V = step(ctx, at(MON, 10), null, 'LU Realty');
  LU.state.sys('housing').wages.push({ day: LU.state.core().day, amount: 60000 });
  LU.actions.run('houseBrowse', 'mega', V);
  assert.equal(LU.actions.run('houseSign', 'mega:monthly', V).key, 'housing.done.sign');
  return V;
}

test('메가빌딩: 계약하면 층이 정해지고 스타피시 거리에 집 가는 길, 나가면 층이 지워진다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = moveIn(ctx);
  assert.ok(LU.conditions.has('home_mega'));
  assert.equal(LU.mega.livesHere(), true);
  const f = S(ctx).floor;
  assert.ok(f >= 5 && f <= 80, '층 ' + f);
  const street = LU.actions.available('Starfish Street', V, NOW(MON, 12), '<a data-passage="Beach">x</a>');
  assert.ok(street.some((a) => a.label === 'housing.goHome' && a.to === 'LU Home'));
  // 펼침 줄
  assert.equal(rows(LU, V, NOW(MON, 12)).length, 1);
  LU.actions.run('megaOpen', null, V, NOW(MON, 12));
  const r = rows(LU, V, NOW(MON, 12));
  assert.ok(r.some((a) => a.id === 'megaHang' && !a.disabled));
  assert.ok(r.some((a) => a.id === 'megaPatrol' && a.disabled === 'mega.why.trust'));
  LU.actions.run('megaOpen', null, V, NOW(MON, 12));
  // 다른 곳에서는 안 보임
  assert.equal(LU.actions.available('Bedroom', V, NOW(MON, 12)).filter((a) => /^mega/.test(a.id || '')).length, 0);
  // 이사 나감
  LU.events.emit('housing:moved', { type: 'oneroom' });
  assert.equal(S(ctx).floor, 0);
});

test('승강기가 서면 집에 들어설 때마다 층수만큼 계단, 이웃이면 반', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = moveIn(ctx);
  const s = S(ctx);
  s.floor = 40;
  LU.conditions.apply('liftDown', { severity: 1, src: 'mega' });
  V = step(ctx, at(MON, 11), null, 'Starfish Street');
  V = step(ctx, at(MON, 11, 5), null, 'LU Home');
  assert.equal(V.tiredness, 40 * 6);
  assert.ok(Math.abs(V.stress - 40 * 2) < 2, '스트레스 ' + V.stress); // 집 자체가 시간당 스트레스 +1
  assert.equal(s.climbs, 1);
  // 집 안에서 움직여도 다시 안 오름
  V = step(ctx, at(MON, 11, 10), null, 'LU Home Bed');
  assert.equal(V.tiredness, 0);
  // 이웃이면 반
  s.nb = 45;
  LU.conditions.apply('megaKin', { severity: 1, src: 'mega' });
  V = step(ctx, at(MON, 12), null, 'Starfish Street');
  V = step(ctx, at(MON, 12, 5), null, 'LU Home');
  assert.equal(V.tiredness, 40 * 3);
  // 다음 정산에 줄이 남는다
  V = step(ctx, at(MON + 1, 10), null, 'Starfish Street');
  const L = lines(LU);
  assert.ok(L.includes('mega.note.climb'));
  assert.ok(L.includes('mega.note.climbKin'));
});

test('로비 스캐너: 수배 3단계면 들어설 때 신고될 수 있고 6시간에 한 번만 굴린다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = moveIn(ctx);
  let tips = 0;
  LU.events.on('social:tipoff', (e) => {
    if (e.why === 'mega') tips += 1;
  });
  LU.conditions.apply('policeWanted', { severity: 0.6, src: 'test' });
  LU.mega.rand = () => 0.1;
  V = step(ctx, at(MON, 11), null, 'LU Home');
  assert.equal(tips, 1);
  V = step(ctx, at(MON, 12), null, 'Starfish Street');
  V = step(ctx, at(MON, 13), null, 'LU Home');
  assert.equal(tips, 1, '6시간 안에는 다시 안 굴림');
  LU.mega.rand = () => 0.3; // 0.25 위면 통과
  V = step(ctx, at(MON, 18), null, 'Starfish Street');
  V = step(ctx, at(MON, 18, 5), null, 'LU Home');
  assert.equal(tips, 1);
});

test('이웃: 어울리기·공동 부엌은 하루 한 번 30까지, 순찰은 사이 15부터 밤에 3일마다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = moveIn(ctx);
  const s = S(ctx);
  V = step(ctx, at(MON, 12), { stress: 1000 }, 'LU Home');
  const now = NOW(LU.state.core().day, 12);
  assert.equal(LU.actions.run('megaHang', null, V, now).key, 'mega.done.hang');
  assert.ok(Math.abs(V.stress - (1000 - 150)) < 5, '스트레스 ' + V.stress);
  assert.equal(s.nb, 3);
  assert.equal(LU.mega.hangBlocked(), 'mega.why.today');
  let ate = null;
  LU.events.on('food:consumed', (e) => (ate = e));
  const money = V.money;
  assert.equal(LU.actions.run('megaMeal', null, V, now).key, 'mega.done.meal');
  assert.ok(V.money < money);
  assert.equal(ate.hunger, 700);
  assert.equal(s.nb, 5);
  assert.equal(LU.mega.mealBlocked(V), 'mega.why.today');
  // 혼자 힘으로는 30까지
  s.nb = 29.5;
  s.hang = -1;
  LU.mega.hang(V);
  assert.equal(s.nb, 30);
  // 순찰
  const d = LU.state.core().day;
  assert.equal(LU.mega.patrolBlocked(NOW(d, 12)), 'mega.why.night');
  assert.equal(LU.mega.patrolBlocked(NOW(d, 23)), null);
  LU.mega.rand = () => 0.5; // 몸싸움 없음
  assert.equal(LU.actions.run('megaPatrol', null, V, NOW(d, 23)).key, 'mega.done.patrol');
  assert.equal(s.nb, 36);
  assert.equal(LU.mega.patrolBlocked(NOW(d + 1, 23)), 'mega.why.patrolled');
  assert.equal(LU.mega.patrolBlocked(NOW(d + 1, 1)), 'mega.why.patrolled', '자정 넘은 새벽도 같은 밤');
  assert.equal(LU.mega.patrolBlocked(NOW(d + 3, 23)), null);
  let hurt = null;
  LU.events.on('body:hurt', (e) => (hurt = e));
  LU.mega.rand = () => 0.05;
  assert.equal(LU.actions.run('megaPatrol', null, V, NOW(d + 3, 23)).key, 'mega.done.patrolFight');
  assert.equal(hurt.src, 'mega');
  // 40 위면 다음 정산에 이웃
  V = step(ctx, at(MON + 1, 10), null, 'LU Home');
  assert.ok(LU.conditions.has('megaKin'));
});

test('건물 일: 승강기·정전·이웃 죽음·층 패거리 통행세·관리비 인상·재개발 퇴거', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = moveIn(ctx);
  const s = S(ctx);
  const R = LU.mega.RULE;
  R.lift.odds = 1;
  R.outage.odds = 1;
  V = step(ctx, at(MON + 1, 10), null, 'Starfish Street');
  assert.ok(LU.conditions.has('liftDown'));
  assert.ok(LU.conditions.has('megaOutage'));
  R.lift.odds = 0;
  R.outage.odds = 0;
  // 이웃 죽음: 사이 20 위면 트라우마
  s.nb = 25;
  R.death.odds = 1;
  let death = null;
  LU.events.on('mega:death', (e) => (death = e));
  V = step(ctx, at(MON + 2, 10), null, 'Starfish Street');
  assert.equal(death.near, true);
  assert.ok(lines(LU).includes('mega.report.deathNear'));
  R.death.odds = 0;
  // 층 패거리
  R.gang.odds = 1;
  V = step(ctx, at(MON + 3, 10), null, 'Starfish Street');
  assert.ok(LU.conditions.has('megaGangFloor'));
  R.gang.odds = 0;
  LU.mega.rand = () => 0.1; // 1/7 밑: 날마다 통행세
  const cash = V.money;
  V = step(ctx, at(MON + 4, 10), { money: cash }, 'Starfish Street');
  assert.ok(V.money < cash, '통행세');
  assert.ok(lines(LU).includes('mega.report.toll'));
  LU.mega.rand = () => 0.5;
  s.gangUntil = LU.state.core().day;
  V = step(ctx, at(MON + 5, 10), null, 'Starfish Street');
  assert.ok(!LU.conditions.has('megaGangFloor'));
  // 관리비 인상
  const h = LU.state.sys('housing').home;
  const fee = h.fee;
  R.hike.odds = 1;
  V = step(ctx, at(MON + 6, 10), null, 'Starfish Street');
  assert.equal(h.fee > fee, true);
  R.hike.odds = 0;
  // 재개발 퇴거: 28일 뒤 주거가 내보낸다
  R.condemn.odds = 1;
  V = step(ctx, at(MON + 7, 10), null, 'Starfish Street');
  R.condemn.odds = 0;
  assert.ok(h.notice != null);
  assert.ok(lines(LU).includes('mega.report.condemned'));
  V = step(ctx, at(MON + 7 + 30, 10), { money: 1000000 }, 'Starfish Street');
  assert.equal(LU.state.sys('housing').home, null);
  V = step(ctx, at(MON + 7 + 31, 10), null, 'Starfish Street'); // 다음 정산에 층을 지운다
  assert.equal(s.floor, 0);
  assert.ok(!LU.conditions.has('liftDown'));
});

test('연구소 안에서는 건물 일이 멈추고, 사이는 이웃이 아니면 시든다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = moveIn(ctx);
  const s = S(ctx);
  s.nb = 20;
  V = step(ctx, at(MON + 30, 10), null, 'Starfish Street');
  assert.ok(s.nb < 20 && s.nb > 10, '사이 ' + s.nb);
  LU.conditions.apply('inLab', { severity: 1, src: 'test' });
  LU.mega.RULE.lift.odds = 1;
  V = step(ctx, at(MON + 31, 10), null, 'Starfish Street');
  assert.ok(!LU.conditions.has('liftDown'));
});
