import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

// 현상금 사냥(잡는 쪽). 시작일은 토요일 07:00 (2일째 = 월요일)
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, traumamax: 5000, trauma: 0, drunk: 0 };
const NOW = (d, hour) => ({ day: d, dayIndex: d, hour, minuteOfDay: hour * 60, weekDay: ((6 + d) % 7) + 1 });

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  ctx.LU.city.RULE.mugRate = 0;
  ctx.LU.rescue.RULE.off = true;
  ctx.LU.bounty.RULE.license.age = 0;
  ctx.LU.bounty.RULE.board.rival = 0;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('bounty');
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
const rows = (LU, p, V, now) => LU.actions.available(p, V, now, '').filter((a) => /^bounty[A-Z]/.test(a.id || '') || /^bounty\./.test(a.label || ''));
const fix = (LU, x) => {
  LU.bounty.rand = () => x;
};
const power = (LU, p) => LU.events.on('body:power', (q) => {
  q.power = p;
});

test('면허는 졸업·자퇴 뒤에만, 수배·조직 식구면 못 내고, 내면 게시판에 수배자 셋이 붙는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  fix(LU, 0.5);
  const V = step(ctx, at(2, 10), { money: 200000 });
  assert.equal(LU.bounty.licenseBlocked(V), 'bounty.why.student');
  LU.conditions.apply('graduate', { severity: 1, src: 'test' });
  LU.conditions.apply('crewMember', { severity: 0.2, src: 'test' });
  assert.equal(LU.bounty.licenseBlocked(V), 'bounty.why.crew');
  LU.conditions.remove('crewMember');
  assert.equal(LU.bounty.licenseBlocked(V), null);
  // 경찰서 게시판은 8~20시
  assert.equal(rows(LU, 'Police Station', V, NOW(2, 21)).length, 0);
  assert.ok(rows(LU, 'Police Station', V, NOW(2, 10)).some((a) => a.id === 'bountyOpen'));
  const before = V.money;
  const fee = LU.bounty.buyLicense(V);
  assert.ok(fee > 0);
  assert.equal(before - V.money, fee);
  assert.ok(LU.bounty.licensed());
  assert.equal(S(ctx).board.length, 3);
  for (const t of S(ctx).board) {
    assert.ok(t.level >= 1 && t.level <= 5);
    assert.notEqual(LU.city.ZONE_OF[t.d], 'tower', '기업 중심가에는 안 숨는다');
  }
});

test('맡은 수배자 구역에서 수소문하면 흔적이 쌓이고, 100이면 덮칠 수 있고, 이기면 현상금·지면 달아난다', () => {
  const ctx = calm();
  const { LU } = ctx;
  fix(LU, 0.5);
  const V = step(ctx, at(2, 10), { money: 200000 });
  LU.conditions.apply('graduate', { severity: 1, src: 'test' });
  LU.bounty.buyLicense(V);
  const t = S(ctx).board[0];
  t.level = 2;
  t.armed = false;
  t.d = 'mer';
  assert.ok(LU.bounty.take(t.n));
  assert.equal(S(ctx).board.length, 2);
  assert.equal(LU.bounty.takeBlocked(S(ctx).board[0].n), 'bounty.why.busy', '한 번에 한 명');
  // 다른 구역 거리에서는 줄이 없다
  assert.equal(rows(LU, 'Domus Street', V, NOW(2, 12)).length, 0);
  assert.ok(rows(LU, 'Mer Street', V, NOW(2, 12)).some((a) => a.id === 'bountyTrack'));
  assert.equal(LU.bounty.raidBlocked('Mer Street'), 'bounty.why.notFound');
  const r1 = LU.bounty.track('Mer Street');
  assert.equal(r1.add, LU.bounty.trackGain(S(ctx).hunt));
  assert.equal(r1.add, 17, '기본 20 − 2단계 3');
  LU.bounty.track('Mer Street');
  assert.equal(LU.bounty.trackBlocked('Mer Street'), 'bounty.why.tracked', '하루 두 번');
  S(ctx).hunt.trail = 99;
  S(ctx).tracked = null;
  const r2 = LU.bounty.track('Mer Street');
  assert.ok(r2.found);
  assert.ok(rows(LU, 'Mer Street', V, NOW(2, 12)).some((a) => a.id === 'bountyRaid'));
  // 지면 다른 구역으로 달아나고 흔적 30, 다친다
  power(LU, 0);
  fix(LU, 0.99);
  let hurt = 0;
  LU.events.on('body:hurt', (e) => {
    if (e.src === 'hunt') hurt++;
  });
  const lose = LU.bounty.raid(V, 12, 'Mer Street');
  assert.equal(lose.win, false);
  assert.notEqual(S(ctx).hunt.d, 'mer');
  assert.equal(S(ctx).hunt.trail, 30);
  assert.ok(S(ctx).hunt.alert);
  assert.equal(hurt, 1);
  // 다시 찾아서 이기면 현상금
  const place = LU.city.DISTRICTS[S(ctx).hunt.d].passage;
  S(ctx).hunt.trail = 100;
  LU.bounty.RULE.raid.hurtWin = 0;
  LU.bounty.RULE.revenge.odds = 0;
  power(LU, 500);
  fix(LU, 0.01);
  let caught = null;
  LU.events.on('bounty:caught', (e) => {
    caught = e;
  });
  const wallet = V.money;
  const win = LU.bounty.raid(V, 12, place);
  assert.ok(win.win);
  assert.equal(caught.level, 2);
  assert.ok(win.pay > 0);
  assert.equal(S(ctx).hunt, null);
  assert.equal(S(ctx).caught, 1);
  assert.equal(V.money - wallet, win.pay, '계좌가 없으면 지갑으로');
});

test('베일 위탁이면 수수료 20%, 다섯 명을 잡으면 알려진 사냥꾼, 4단계부터 앙갚음이 올 수 있다', () => {
  const ctx = calm();
  const { LU } = ctx;
  fix(LU, 0.01);
  const V = step(ctx, at(2, 10), { money: 200000 });
  LU.conditions.apply('graduate', { severity: 1, src: 'test' });
  LU.bounty.buyLicense(V);
  const t = S(ctx).board[0];
  t.level = 4;
  const full = LU.bounty.payOf(t);
  LU.conditions.apply('contract_veil', { severity: 1, src: 'test' });
  assert.equal(LU.bounty.payOf(t), Math.round((full * 0.8) / 100) * 100);
  LU.conditions.remove('contract_veil');
  power(LU, 1000);
  LU.bounty.RULE.raid.hurtWin = 0;
  LU.bounty.RULE.revenge.odds = 1;
  LU.bounty.take(t.n);
  t.trail = 100;
  assert.ok(LU.bounty.raid(V, 12, LU.city.DISTRICTS[t.d].passage).win);
  assert.equal(S(ctx).revenge.length, 1);
  S(ctx).caught = 4;
  LU.bounty.RULE.revenge.odds = 0;
  LU.bounty.refill(S(ctx));
  const u = S(ctx).board[0];
  LU.bounty.take(u.n);
  u.trail = 100;
  assert.ok(LU.bounty.raid(V, 12, LU.city.DISTRICTS[u.d].passage).win);
  assert.ok(LU.conditions.has('bountyHunter'));
  // 앙갚음 날이 지나면 폭행
  let hit = 0;
  LU.events.on('city:assaulted', (e) => {
    if (e.why === 'revenge') hit++;
  });
  step(ctx, at(40, 10), { money: 200000 });
  assert.equal(hit, 1);
  assert.equal(S(ctx).revenge.length, 0);
});

test('수배되거나 유죄면 면허가 취소되고, 이름을 바꾸면 사라지며, 다른 사냥꾼이 먼저 잡아 가기도 한다', () => {
  const ctx = calm();
  const { LU } = ctx;
  fix(LU, 0.5);
  let V = step(ctx, at(2, 10), { money: 200000 });
  LU.conditions.apply('graduate', { severity: 1, src: 'test' });
  LU.bounty.buyLicense(V);
  LU.bounty.take(S(ctx).board[0].n);
  LU.events.emit('law:convicted', {});
  assert.ok(!LU.bounty.licensed());
  assert.equal(S(ctx).hunt, null);
  LU.bounty.buyLicense(V);
  assert.ok(LU.bounty.licensed());
  LU.bounty.take(S(ctx).board[0].n);
  // 다른 사냥꾼: 확률 1이면 다음 정산에 게시판·맡은 일이 다 없어지고 새로 붙는다(면허가 있으면 5일마다)
  LU.bounty.RULE.board.rival = 1;
  V = step(ctx, at(3, 10), { money: 200000 });
  assert.equal(S(ctx).hunt, null);
  LU.bounty.RULE.board.rival = 0;
  LU.events.emit('identity:changed', { kind: 'wash' });
  assert.ok(!LU.bounty.licensed());
  assert.equal(S(ctx).board.length, 0);
});
