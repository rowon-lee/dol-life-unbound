import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

// 인격 백업. 시작일은 토요일 07:00 (2일째 = 월요일)
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, traumamax: 5000, trauma: 0, drunk: 0 };
const NOW = (d, hour) => ({ day: d, dayIndex: d, hour, minuteOfDay: hour * 60, weekDay: ((6 + d) % 7) + 1 });

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  ctx.LU.city.RULE.mugRate = 0;
  ctx.LU.body.RULE.fluPerHour = 0;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('backup');
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
const has = (LU, id) => LU.conditions.has(id);
const rows = (LU, p, V, now) => LU.actions.available(p, V, now, '').filter((a) => /^backup[A-Z]/.test(a.id || '') || /^backup\./.test(a.label || ''));
const fix = (LU, x) => {
  LU.backup.rand = () => x;
};
const port = (LU, V) => {
  if (!LU.conditions.has('cw_port')) assert.ok(LU.cyber.install('port', { src: 'hospital', plan: 'cash', free: true }, V), '신경 포트');
};
const grad = (LU) => LU.conditions.apply('graduate', { severity: 1, src: 'test' });
/** 응급 구조가 끝내 못 살리게 만들어 죽음 판정까지 간다 */
function die(LU, V, d, hour) {
  LU.conditions.apply('noPhone', { severity: 1, src: 'items' });
  LU.rescue.wound('cleanup');
  LU.rescue.rand = () => (LU.rescue._i++ === 0 ? 0.99 : 0.0);
  LU.rescue._i = 0;
  return LU.rescue.choose('shout', V, NOW(d, hour), 'Wolf Street');
}
const bills = (LU) => LU.state.sys('med').bills.filter((b) => b.why === 'backup');

test('의원 백업은 졸업·자퇴 뒤, 신경 포트가 있고 죽지 않는 몸이 아니어야, 평일 9~18시에만 뜬다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 10), { money: 1000000 });
  assert.equal(LU.backup.blocked('clinic', 'scan', V, NOW(2, 10)), 'backup.why.student');
  grad(LU);
  assert.equal(LU.backup.blocked('clinic', 'scan', V, NOW(2, 10)), 'backup.why.port');
  assert.equal(rows(LU, 'LU Clinic', V, NOW(2, 10)).length, 0, '포트가 없으면 줄이 안 보인다');
  port(LU, V);
  assert.equal(LU.backup.blocked('clinic', 'scan', V, NOW(2, 20)), 'backup.why.clinicHours');
  assert.equal(LU.backup.blocked('clinic', 'scan', V, NOW(1, 10)), 'backup.why.clinicHours', '일요일');
  assert.equal(LU.backup.blocked('clinic', 'scan', V, NOW(2, 10)), null);
  LU.actions.run('backupOpen', 'clinic', V, NOW(2, 10));
  const r = rows(LU, 'LU Clinic', V, NOW(2, 10));
  const scan = r.find((a) => a.id === 'backupDo');
  assert.equal(scan.arg, 'clinic:scan');
  assert.ok(!scan.disabled);
  const before = V.money;
  const out = LU.actions.run('backupDo', 'clinic:scan', V, NOW(2, 10));
  assert.ok(out);
  assert.equal(before - V.money, LU.backup.cost('clinic', 'scan'));
  assert.ok(LU.backup.subOn());
  assert.ok(has(LU, 'backedUp'));
  assert.equal(LU.backup.blocked('clinic', 'resync', V, NOW(2, 11)), 'backup.why.fresh', '같은 날 다시 뜨기는 안 함');
  assert.equal(LU.backup.blocked('clinic', 'scan', V, NOW(2, 11)), 'backup.why.hasSub');
  // 죽지 않는 몸은 안 받음
  LU.conditions.apply('undying', { severity: 1, src: 'undying' });
  assert.equal(LU.backup.blocked('clinic', 'resync', V, NOW(3, 10)), 'backup.why.undying');
});

test('정식 백업이 있으면 끝내 죽을 때 새 몸에서 깨어난다: 복원비 청구서, 빠진 기억, 키운 몸, 배양조', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = step(ctx, at(2, 10), { money: 1000000 });
  grad(LU);
  port(LU, V);
  assert.ok(LU.backup.scan('clinic', V, NOW(2, 10)));
  V = step(ctx, at(5, 23), { money: 1000000 });
  let restored = null;
  LU.events.on('backup:restored', (e) => (restored = e));
  fix(LU, 0.0);
  const r = die(LU, V, 5, 23);
  assert.equal(r.out, 'restored');
  assert.equal(LU.state.sys('rescue').dead, null, '사망 화면으로 안 감');
  assert.equal(restored.legal, true);
  assert.equal(restored.gap, 3);
  assert.equal(S(ctx).copies, 1);
  assert.equal(bills(LU).length, 1, '복원비 청구서');
  for (const id of ['shellBody', 'restoredCopy', 'backupGap', 'shellVat']) assert.ok(has(LU, id), id);
  assert.ok(!has(LU, 'shellCheap'));
  assert.ok(r.exits[0].wiki.indexOf('LU.backup.wake') >= 0);
  assert.ok(r.lines.some((l) => l.key === 'backup.line.gap'));
  // 복원할수록 확률이 깎이고 몸이 더 약해진다
  assert.ok(Math.abs(LU.backup.legalOdds() - 0.85) < 1e-9);
  assert.ok(LU.conditions.get('shellBody').severity < 1);
  // 보험이 복원비를 안 낸다
  assert.ok(LU.insure.RULE.excluded.includes('backup'));
});

test('정식 복원이 실패하거나 조각이 깨져 있으면 그냥 죽는다. 성한 조각은 청구서 없이 싸구려 몸으로 살린다', () => {
  // 정식 실패
  let ctx = calm();
  let LU = ctx.LU;
  let V = step(ctx, at(2, 10), { money: 1000000 });
  grad(LU);
  port(LU, V);
  LU.backup.scan('clinic', V, NOW(2, 10));
  fix(LU, 0.99);
  let r = die(LU, V, 2, 23);
  assert.equal(r.out, 'dead');
  assert.ok(r.lines.some((l) => l.key === 'backup.line.legalFail'));
  assert.ok(LU.state.sys('rescue').dead);

  // 깨진 조각(처음 굴림 0 → 불량)
  ctx = calm();
  LU = ctx.LU;
  V = step(ctx, at(2, 22), { money: 1000000 });
  grad(LU);
  port(LU, V);
  assert.equal(LU.backup.blocked('black', 'scan', V, NOW(2, 12)), 'backup.why.blackHours');
  fix(LU, 0.0);
  assert.ok(LU.backup.scan('black', V, NOW(2, 22)));
  assert.equal(S(ctx).shard.bad, true);
  r = die(LU, V, 2, 23);
  assert.equal(r.out, 'dead');
  assert.ok(r.lines.some((l) => l.key === 'backup.line.shardBad'));
  assert.equal(S(ctx).shard, null, '조각은 한 번 쓰면 없음');

  // 성한 조각
  ctx = calm();
  LU = ctx.LU;
  V = step(ctx, at(2, 22), { money: 1000000 });
  grad(LU);
  port(LU, V);
  fix(LU, 0.5);
  LU.backup.scan('black', V, NOW(2, 22));
  assert.equal(S(ctx).shard.bad, false);
  fix(LU, 0.1);
  r = die(LU, V, 2, 23);
  assert.equal(r.out, 'restored');
  assert.equal(bills(LU).length, 0, '조각은 청구서 없음');
  assert.ok(has(LU, 'shellCheap'));
  assert.ok(!has(LU, 'backupGap'), '같은 날 뜬 조각이라 빠진 날이 없다');
  assert.equal(S(ctx).shard, null);
});

test('보관료를 못 내면 멈추고 14일 뒤 지워진다. 이름을 바꾸면 정식 백업이 사라진다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = step(ctx, at(2, 10), { money: 1000000 });
  grad(LU);
  port(LU, V);
  LU.backup.scan('clinic', V, NOW(2, 10));
  const paid = S(ctx).sub.paid;
  V = step(ctx, at(20, 10), { money: 1000000 });
  assert.equal(S(ctx).sub.paid, paid, '아직 보관료 날이 아님');
  V = step(ctx, at(32, 10), { money: 0 });
  assert.ok(S(ctx).sub.lapse, '못 내서 멈춤');
  assert.ok(!LU.backup.subOn());
  assert.ok(!has(LU, 'backedUp'));
  assert.equal(LU.backup.blocked('clinic', 'resync', V, NOW(32, 10)), 'backup.why.lapsed');
  V = step(ctx, at(46, 10), { money: 0 });
  assert.equal(S(ctx).sub, null, '14일 뒤 지움');

  // 이름 바꾸기
  const ctx2 = calm();
  const L2 = ctx2.LU;
  const V2 = step(ctx2, at(2, 10), { money: 1000000 });
  grad(L2);
  port(L2, V2);
  L2.backup.scan('clinic', V2, NOW(2, 10));
  L2.events.emit('identity:changed', { kind: 'wash', gen: 1, q: 0.8 });
  assert.equal(S(ctx2).sub, null);
});
