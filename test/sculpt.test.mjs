import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

// 얼굴 고치기. 시작일은 토요일 07:00, 2일째 = 월요일
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, trauma: 0, traumamax: 5000 };
const MON = (hour) => ({ day: 2, dayIndex: 2, hour, minuteOfDay: hour * 60, weekDay: 2 });

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  ctx.LU.city.RULE.mugRate = 0;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('sculpt');
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
const has = (LU, id) => LU.conditions.has(id);
const row = (LU, p, V, hour, id, arg) => LU.actions.available(p, V, MON(hour), '<a data-passage="Cliff Street">x</a>').find((a) => (a.id === id || a.label === id) && (arg == null || a.arg === arg));
/** 굴림을 차례대로 돌려준다 */
const rolls = (LU, list) => {
  let i = 0;
  LU.sculpt.rand = () => (i < list.length ? list[i++] : 0.99);
};

test('학생은 못 고치고, 의원에서 고치면 얼굴 번호가 오르며 옛 사진·전단과 덜 닮고 신분증 사진을 바꿔야 한다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 12), { money: 5000000, haircolour: 'red', hairlength: 300, hairtype: 'messy', fringetype: 'straight' });
  LU.actions.run('sculptOpen', 'clinic', V, MON(12));
  assert.equal(row(LU, 'LU Clinic', V, 12, 'sculptDo', 'clinic:new').disabled, 'sculpt.why.student');
  LU.conditions.apply('graduate', { severity: 1, src: 'education' });
  assert.equal(row(LU, 'LU Clinic', V, 12, 'sculptDo', 'clinic:new').disabled, undefined);
  assert.equal(row(LU, 'LU Clinic', V, 22, 'sculptDo', 'clinic:new').disabled, 'sculpt.why.clinicClosed', '밤에는 의원이 닫는다');

  const before = LU.game.look(V);
  assert.equal(before.face, 0);
  // 경찰 전단이 붙어 있다
  LU.state.sys('police').poster = { look: before, day: 0 };
  const file = { look: before, voice: false };
  assert.equal(LU.identity.similarity(file, V), 1);

  rolls(LU, [0.99, 0.99]);
  const money = V.money;
  const r = LU.actions.run('sculptDo', 'clinic:new', V, MON(12));
  assert.ok(r && r.key === 'sculpt.after');
  assert.equal(V.money, money - LU.sculpt.cost('clinic', false));
  assert.equal(S(ctx).face, 1);
  assert.equal(LU.game.look(V).face, 1);
  assert.equal(LU.identity.similarity(file, V), LU.game.FACE_MUL, '머리가 같아도 얼굴이 달라 덜 닮는다');
  assert.equal(LU.state.sys('police').poster.look.face, 1, '의원이 주민 기록에 알려 전단이 새 얼굴로 바뀐다');
  assert.ok(has(LU, 'sculptSwelling'));
  assert.ok(has(LU, 'faceMismatch'));
  assert.ok(!has(LU, 'sculptNumb') && !has(LU, 'sculptBotched'));
  assert.equal(row(LU, 'LU Clinic', V, 12, 'sculptDo', 'clinic:new'), undefined, '고치고 나면 목록을 접는다');
  LU.actions.run('sculptOpen', 'clinic', V, MON(12));
  assert.equal(row(LU, 'LU Clinic', V, 12, 'sculptDo', 'clinic:new').disabled, 'sculpt.why.swelling', '붓기가 빠지기 전엔 다시 못 깎는다');

  // 시청에서 사진 바꾸기: 의원 소견서가 있으면 신고가 없다
  const tips = [];
  LU.events.on('social:tipoff', (e) => tips.push(e));
  rolls(LU, [0]);
  assert.equal(row(LU, 'Town Hall', V, 20, 'sculptRenew').disabled, 'sculpt.why.hallClosed');
  const n = LU.actions.run('sculptRenew', null, V, MON(10));
  assert.equal(n.key, 'sculpt.done.renew');
  assert.ok(!has(LU, 'faceMismatch'));
  assert.equal(tips.length, 0);
  assert.equal(row(LU, 'Town Hall', V, 10, 'sculptRenew'), undefined);
});

test('뒷골목은 현금만 받고 기록이 없지만 마비·곪음·망침이 잦고, 소견서 없는 사진 바꾸기는 경찰에 알려질 수 있다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 22), { money: 100000 });
  LU.conditions.apply('graduate', { severity: 1, src: 'education' });
  LU.state.sys('police').poster = { look: LU.game.look(V), day: 0 };
  LU.state.sys('police').heat = 60; // 3단계: 전단이 붙어 있다
  LU.actions.run('sculptOpen', 'black', V, MON(22));
  assert.equal(row(LU, 'LU Backroom', V, 22, 'sculptDo', 'black:new').disabled, 'undying.cashOnly');
  V.money = 1000000;
  assert.equal(row(LU, 'LU Backroom', V, 12, 'sculptDo', 'black:new').disabled, 'undying.backroomClosed');
  const regs = [];
  LU.events.on('sculpt:registered', (e) => regs.push(e));
  rolls(LU, [0, 0, 0]); // 마비·곪음·망침 모두
  const r = LU.sculpt.sculpt('black', false, V, MON(22));
  assert.ok(r.numb && r.infect && r.botched);
  assert.equal(V.money, 1000000 - LU.sculpt.RULE.black.price);
  assert.ok(has(LU, 'sculptNumb') && has(LU, 'sculptBotched'));
  assert.equal(regs.length, 0, '뒷골목은 기록을 안 남긴다');
  assert.equal(LU.state.sys('police').poster.look.face, 0, '전단은 옛 얼굴 그대로다');
  assert.ok(has(LU, 'infection'), '곪으면 의료가 감염으로 받는다');
  // 다시 고칠수록 위험이 오른다
  assert.ok(LU.sculpt.odds('black').numb > LU.sculpt.RULE.black.numb);

  const tips = [];
  LU.events.on('social:tipoff', (e) => tips.push(e));
  rolls(LU, [0]);
  const n = LU.sculpt.renew(V, MON(10));
  assert.ok(n.tipped);
  assert.equal(tips.length, 1);
  assert.equal(LU.state.sys('police').poster.look.face, 1, '사진을 바꾸면 경찰도 새 얼굴을 안다');
});

test('나이 들어 보이게 고치면 얼굴 나이가 15살 오르고, 아는 사람은 모두 낯설어한다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 12), { money: 5000000 });
  LU.conditions.apply('graduate', { severity: 1, src: 'education' });
  const A = LU.life.aging;
  assert.equal(A.faceAge(), A.FACE);
  const doubt = A.doubtOf(50);
  const soc = LU.state.sys('social');
  soc.people.push({ id: 'p_test', g: 'f', bond: 50, rel: 'partner', since: 0, t: 'warm' });
  soc.people.push({ id: 'p_test2', g: 'm', bond: 50, rel: null, t: 'warm' });
  rolls(LU, [0.99, 0.99]);
  assert.ok(LU.sculpt.sculpt('clinic', true, V, MON(12)));
  assert.equal(A.faceAge(), A.FACE + LU.sculpt.RULE.agedAdd);
  assert.ok(A.doubtOf(50) < doubt, '서류 나이와 얼굴 나이 차이가 줄어 의심이 덜하다');
  assert.ok(soc.people[soc.people.length - 2].bond < 50 - 10, '연인은 크게 멀어진다');
  assert.ok(soc.people[soc.people.length - 1].bond < 50);
  // 이미 나이 들게 고쳤으면 또 못 한다
  LU.conditions.remove('sculptSwelling');
  assert.equal(LU.sculpt.blocked('clinic', true, V, MON(12)), 'sculpt.why.aged');
  assert.equal(LU.sculpt.blocked('clinic', false, V, MON(12)), null);
});
