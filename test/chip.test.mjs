import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

// 기술 칩. 시작일은 토요일 07:00, 2일째 = 월요일
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, trauma: 0, traumamax: 5000 };
const MON = (hour) => ({ day: 2, dayIndex: 2, hour, minuteOfDay: hour * 60, weekDay: 2 });

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  ctx.LU.city.RULE.mugRate = 0;
  ctx.LU.chip.RULE.black.glitch = 0;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('chip');
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
const has = (LU, id, part) => LU.conditions.has(id, part);
/** 진짜 신경 포트(개조 시스템이 정비 닳음을 굴리지 않게 공짜로) */
const port = (LU, V) => {
  if (!LU.conditions.has('cw_port')) assert.ok(LU.cyber.install('port', { src: 'hospital', plan: 'cash', free: true }, V), '신경 포트');
};
const row = (LU, p, V, now, id, arg) => LU.actions.available(p, V, now, '<a data-passage="High Street">x</a>').find((a) => (a.id === id || a.label === id) && (arg == null || a.arg === arg));
const job = (ctx) => ctx.LU.state.sys('career').job;
function apply(ctx, V, field) {
  const { LU } = ctx;
  const roll = LU.rng.random;
  LU.rng.random = () => 0.01; // 무조건 붙게
  const r = LU.actions.run('jobApply', field, V);
  LU.rng.random = roll;
  return r;
}

test('인증 칩을 빌려 꽂으면 그 학과 졸업장·자격증이 있는 것으로 쳐서 입사하고, 칩 자격이 7일 꺼져 있으면 잘린다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = step(ctx, at(2, 10), { money: 500000 });
  LU.conditions.apply('graduate', { severity: 1, src: 'education' });
  port(LU, V);
  assert.notEqual((apply(ctx, V, 'nurse') || {}).key, 'job.done.hired', '응급처치 자격증이 없으면 간호 일을 못 한다');

  assert.equal(row(LU, 'Office Lobby', V, MON(20), 'chipOpen'), undefined, '대여 창구는 낮에만 연다');
  LU.actions.run('chipOpen', 'lobby', V, MON(10));
  const r = row(LU, 'Office Lobby', V, MON(10), 'chipBuy', 'health:legal');
  assert.equal(r.disabled, undefined);
  const money = V.money;
  LU.actions.run('chipBuy', 'health:legal', V, MON(10));
  assert.equal(V.money, money - LU.chip.priceOf('health', 'legal'));
  assert.equal(S(ctx).slot, 'health', '처음 산 칩은 바로 꽂는다');
  assert.ok(has(LU, 'chipCred', 'health') && has(LU, 'chipCert', 'firstAid'));
  assert.equal(apply(ctx, V, 'nurse').key, 'job.done.hired');
  assert.equal(S(ctx).reliant.field, 'nurse');
  assert.ok(has(LU, 'chipLicensed'), '칩 자격자는 인사평가에서 깎인다');

  // 포트가 꺼지면 자격도 꺼진다
  LU.conditions.remove('cw_port');
  LU.chip.sync();
  assert.ok(!has(LU, 'chipCred', 'health'));
  LU.cyber.sync(); // 개조 시스템이 포트를 다시 켠다
  LU.chip.sync();
  assert.ok(has(LU, 'chipCred', 'health'));

  // 집에서 빼 두면 7일 뒤 자격 미달로 잘린다
  LU.actions.run('chipOpen', 'home', V, MON(20));
  assert.ok(row(LU, 'Bedroom', V, MON(20), 'chipSlot', ''));
  LU.actions.run('chipSlot', '', V, MON(20));
  assert.equal(S(ctx).slot, null);
  const caught = [];
  LU.events.on('chip:caught', (e) => caught.push(e));
  const d0 = LU.state.core().day;
  LU.events.emit('job:excused', { field: 'nurse', from: d0, to: d0 + 14 }); // 결근으로 잘리지 않게
  for (let d = 3; d <= 12 && job(ctx); d++) {
    V = step(ctx, at(d, 6), { money: V.money });
    port(LU, V);
  }
  assert.equal(caught.length, 1);
  assert.equal(caught[0].why, 'lapsed');
  assert.equal(job(ctx), null, '다음 정산에 잘렸다');
  assert.ok(has(LU, 'chipRecord'));
});

test('복제 칩은 현금 한 번이지만 입사 신경 검사에 걸리면 칩을 빼앗기고 잘린다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = step(ctx, at(2, 22), { money: 50000 });
  LU.conditions.apply('graduate', { severity: 1, src: 'education' });
  port(LU, V);
  LU.actions.run('chipOpen', 'market', V, MON(22));
  assert.equal(row(LU, 'LU Night Market', V, MON(22), 'chipBuy', 'health:black').disabled, 'undying.cashOnly');
  V.money = 1000000;
  assert.ok(LU.chip.buy('health', 'black', V, MON(22)));
  assert.equal(V.money, 1000000 - LU.chip.priceOf('health', 'black'));
  LU.chip.rand = () => 0; // 검사에 걸린다
  assert.equal(apply(ctx, V, 'nurse').key, 'job.done.hired');
  assert.ok(!S(ctx).owned.health, '칩을 빼앗겼다');
  assert.ok(!has(LU, 'chipCred', 'health'));
  V = step(ctx, at(3, 6), { money: V.money });
  assert.equal(job(ctx), null);
});

test('칩을 오래 꽂아 두면 뇌가 닳아 두통과 영구 기억 손상이 생기고, 대여료를 못 내면 칩이 꺼진다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = step(ctx, at(2, 10), { money: 20000000 });
  LU.conditions.apply('graduate', { severity: 1, src: 'education' });
  port(LU, V);
  assert.ok(LU.chip.buy('it', 'black', V, MON(22)));
  let fogs = 0;
  LU.events.on('chip:fog', () => fogs++);
  for (let d = 3; d < 120; d += 3) {
    V = step(ctx, at(d, 6), { money: V.money });
    port(LU, V);
  }
  assert.ok(S(ctx).wear > 0);
  assert.ok(fogs >= 1, '80에 닿으면 기억이 깎인다');
  assert.ok(has(LU, 'chipFog'));
  assert.ok(has(LU, 'chipBurn'));
  // 대여 칩: 돈이 없으면 끝난다
  assert.ok(LU.chip.buy('law', 'legal', V, MON(10)));
  V.money = 0;
  for (let d = 120; d < 160 && S(ctx).owned.law; d += 5) V = step(ctx, at(d, 6), { money: 0 });
  assert.ok(!S(ctx).owned.law, '대여료가 빠지지 않아 대여가 끝났다');
});
