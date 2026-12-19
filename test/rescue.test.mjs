import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

// 시작일은 토요일 07:00. at(일, 시) = 시작일부터 며칠째 몇 시 (2일째 = 월요일)
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, trauma: 0, traumamax: 5000 };
const MON = (hour) => ({ day: 2, dayIndex: 2, hour, minuteOfDay: hour * 60, weekDay: 2 });

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  const { LU } = ctx;
  LU.body.RULE.fluPerHour = 0;
  LU.city.RULE.mugRate = 0;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('rescue');
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
const ids = (rows) => rows.map((r) => r.id || r.label);
const lines = (LU) => (LU.state.core().summary ? LU.state.core().summary.lines.map((l) => l.key) : []);
const has = (LU, id) => LU.conditions.has(id);
const bills = (LU, why) => LU.state.sys('med').bills.filter((b) => b.why === why);
/** 휴대폰이 있게(맞으면 떨어뜨려 깨질 수 있다) */
const phone = (LU) => LU.conditions.has('noPhone') && LU.conditions.remove('noPhone');
/** 난수를 차례로 돌려준다(다 쓰면 마지막 값) */
function seq(LU, xs) {
  let i = 0;
  LU.rescue.rand = () => xs[Math.min(i++, xs.length - 1)];
}

test('강도에게 다치면 확률로 치명상이 되고, 다음 화면에서 구급차·혼자 버티기를 고른다(휴대폰이 없으면 소리치기)', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 12), { money: 100000 });
  seq(LU, [0.99]);
  LU.events.emit('city:assaulted', { kinds: { cut: 1 } });
  assert.equal(S(ctx).pend, null, '1.5% 굴림에서 안 걸리면 아무 일도 없다');
  seq(LU, [0.001]);
  LU.events.emit('city:assaulted', { kinds: { cut: 1 } });
  assert.equal(S(ctx).pend.why, 'mug');
  assert.ok(has(LU, 'dying'));
  phone(LU);
  same(LU.rescue.options(V, MON(12)).map((o) => o.arg), ['call', 'self']);
  LU.conditions.apply('noPhone', { severity: 1, src: 'items' });
  same(LU.rescue.options(V, MON(12)).map((o) => o.arg), ['shout', 'self']);
  // 원본 전투 고통으로 생긴 부상, 손가락 자르기는 치명상이 되지 않는다
  S(ctx).pend = null;
  seq(LU, [0]);
  LU.events.emit('body:hurt', { kinds: { cut: 1 }, part: 'armL', src: 'finger' });
  assert.equal(S(ctx).pend, null);
});

test('죽음 판정: 10분마다 (5% + 3% × 번째) × 몸 배수로 심장이 멎는다. 골절이 있으면 더 위험하고 피하 장갑이 줄인다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 12));
  const base = LU.rescue.bodyMul(V);
  LU.body.injure('fracture', 'legL', { severity: 1 });
  assert.ok(Math.abs(LU.rescue.bodyMul(V) / base - 1.3) < 1e-9, '골절 하나에 +30%');
  LU.conditions.apply('cw_skin', { severity: 1, src: 'cyber' });
  assert.ok(Math.abs(LU.mod.value('body.lethal', 1) - 0.6) < 1e-9);
  // saves(n, mul): 처음 실패한 번째
  seq(LU, [0.06, 0.09, 0.1]);
  assert.equal(LU.rescue.saves(3, 1), 3, '0.06 > 5%, 0.09 > 8%, 0.1 < 11%');
  seq(LU, [0.06]);
  assert.equal(LU.rescue.saves(1, 2), 1, '배수 2면 10%');
});

test('공공 구급차: 제때 오면 외상 병동 2일, 이송·수술·집중 치료 청구서가 의료로 가고 입원(wound)이 알려진다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 12), { money: 100000 });
  LU.body.injure('cut', 'armL', { severity: 1 });
  LU.rescue.wound('mug');
  let why = null;
  LU.events.on('med:hospitalized', (e) => (why = e.why));
  seq(LU, [0.99]);
  phone(LU);
  const r = LU.rescue.choose('call', V, MON(12), 'Barb Street');
  assert.equal(r.out, 'stable');
  assert.equal(r.days, 2);
  assert.equal(why, 'wound');
  const C = LU.rescue.RULE.cost;
  const b = bills(LU, 'rescue');
  assert.equal(b.length, 1);
  assert.equal(b[0].amount, LU.pay.price(C.ride) + LU.pay.price(C.surgery + C.icu * 2));
  assert.ok(has(LU, 'icuWard'));
  assert.equal(LU.state.sys('body').injuries[0].care, 'clinic', '실려 가면 진료를 받는다');
  assert.ok(V.trauma > 0);
  assert.ok(!has(LU, 'dying'));
  assert.equal(r.exits[0].to, 'Hospital Foyer');
});

test('구독: 평일 창구에서 우선 구독에 들면 첫 요금을 내고, 쓰러졌을 때 밴드로 부르면 병원비가 없고 다음 요금이 25% 오른다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 12), { money: 1000000 });
  LU.actions.run('rsDesk', null, V, MON(12));
  const rows = LU.actions.available('Hospital Foyer', V, MON(12)).filter((a) => a.id === 'rsJoin');
  same(rows.map((a) => a.arg), ['basic', 'priority', 'dedicated']);
  const sun = { day: 1, dayIndex: 1, hour: 12, minuteOfDay: 720, weekDay: 1 };
  assert.equal(LU.actions.available('Hospital Foyer', V, sun).find((a) => a.arg === 'priority').disabled, 'rescue.why.closed');
  const fee = LU.rescue.feeOf('priority');
  const money = V.money;
  assert.equal(LU.actions.run('rsJoin', 'priority', V, MON(12)).key, 'rescue.done.join');
  assert.equal(money - V.money, fee);
  assert.ok(LU.rescue.active());
  LU.rescue.wound('mug');
  assert.equal(LU.rescue.options(V, MON(12))[0].arg, 'sub');
  seq(LU, [0.99]);
  const r = LU.rescue.choose('sub', V, MON(12), 'Barb Street');
  assert.equal(r.out, 'stable');
  assert.equal(r.by, 'priority');
  assert.equal(bills(LU, 'rescue').length, 0, '우선 구독은 병원비를 다 낸다');
  assert.equal(LU.rescue.feeOf('priority'), Math.round(fee * 1.25));
  assert.ok(lines(LU).length >= 0);
});

test('기본 구독은 버려진 구역에 오지 않고, 이송비만 내 병원비 절반은 청구서로 온다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 12), { money: 1000000 });
  LU.rescue.join('basic', V);
  LU.rescue.wound('mug');
  LU.conditions.apply('zone_waste', { severity: 1, src: 'city' });
  assert.equal(LU.rescue.options(V, MON(12))[0].disabled, 'rescue.why.zone');
  LU.conditions.remove('zone_waste');
  seq(LU, [0.99]);
  const r = LU.rescue.choose('sub', V, MON(12), 'Barb Street');
  assert.equal(r.by, 'basic');
  const C = LU.rescue.RULE.cost;
  assert.equal(bills(LU, 'rescue')[0].amount, Math.round(LU.pay.price(C.surgery + C.icu * 2) * 0.5));
});

test('범죄 중에 다쳐 구독 팀을 부르면 7일 뒤 약관 위반으로 전액 청구, 구독 해지, 1년 가입 거절', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = step(ctx, at(2, 12), { money: 2000000 });
  LU.rescue.join('dedicated', V);
  LU.rescue.wound('crewjob');
  seq(LU, [0.99]);
  LU.rescue.choose('sub', V, MON(12), 'Barb Street');
  assert.equal(bills(LU, 'rescue').length, 0);
  assert.equal(S(ctx).claws.length, 1);
  V = step(ctx, at(10, 8), { money: 2000000 });
  assert.equal(bills(LU, 'clawback').length, 1);
  assert.ok(lines(LU).includes('rescue.report.clawback'));
  assert.equal(S(ctx).sub, null);
  assert.ok(LU.rescue.banned());
  LU.actions.run('rsDesk', null, V, MON(12));
  assert.ok(ids(LU.actions.available('Hospital Foyer', V, MON(12))).includes('rescue.banned'));
});

test('심장이 멎은 뒤 8분 안에 팀이 닿으면 심폐소생: 산소가 끊긴 만큼 뇌 손상(영구)이 쌓이고 중환자실 4일', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 12), { money: 100000 });
  LU.rescue.wound('mug');
  // 시장 구역 공공 구급차 20분: 두 번 굴림. 첫 번째 통과, 두 번째 실패(0.0) → 10~20분 사이에 멎음(0.5 → 15분), 5분 뒤 도착, 소생 성공
  seq(LU, [0.99, 0.0, 0.5, 0.1]);
  phone(LU);
  const r = LU.rescue.choose('call', V, MON(12), 'Barb Street');
  assert.equal(r.out, 'revived');
  assert.equal(r.days, 4);
  assert.ok(has(LU, 'anoxic'));
  const a = S(ctx).anoxia;
  assert.ok(Math.abs(a - (0.12 + 0.05 * 5)) < 1e-9, 'anoxia ' + a);
  assert.ok(LU.mod.value('mind.focus', 1) < 0.9);
  assert.equal(S(ctx).flats, 1);
});

test('아무도 제때 못 오면 보통 몸은 죽는다: 사망 화면 줄이 남고 더는 쓰러지지 않는다. 죽지 않는 몸은 깨어난다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 23), { money: 100000 });
  LU.conditions.apply('noPhone', { severity: 1, src: 'items' });
  LU.rescue.wound('cleanup');
  let died = null;
  LU.events.on('rescue:died', (e) => (died = e));
  // 소리쳐도 아무도 안 옴(0.99), 맨손 첫 굴림에서 멎음(0)
  seq(LU, [0.99, 0.0]);
  const r = LU.rescue.choose('shout', V, { day: 2, dayIndex: 2, hour: 23, minuteOfDay: 23 * 60, weekDay: 2 }, 'Wolf Street');
  assert.equal(r.out, 'dead');
  assert.equal(died.undying, false);
  const s = S(ctx);
  assert.ok(s.dead);
  assert.equal(s.dead.why, 'cleanup');
  const ob = LU.rescue.obituary().map((l) => l.key);
  assert.equal(ob[0], 'rescue.dead.cert');
  assert.ok(ob.includes('rescue.dead.end'));
  assert.ok(LU.t('rescue.dead.cert', { age: 18, cause: LU.t('rescue.cause.cleanup') }).indexOf('18') >= 0);
  seq(LU, [0]);
  assert.equal(LU.rescue.roll('mug'), false, '죽은 뒤에는 굴리지 않는다');

  // 죽지 않는 몸
  const ctx2 = calm();
  const L2 = ctx2.LU;
  const V2 = step(ctx2, at(2, 23), { money: 100000 });
  L2.state.sys('undying').undying = true;
  L2.conditions.apply('undying', { severity: 1, src: 'undying' });
  L2.rescue.wound('cleanup');
  seq(L2, [0.0, 0.0]);
  const r2 = L2.rescue.choose('self', V2, MON(23), 'Wolf Street');
  assert.equal(r2.out, 'wake');
  assert.equal(S(ctx2).dead, null);
  assert.equal(L2.state.sys('undying').deaths, 1, '영생이 mortal로 되살린다');
  assert.equal(S(ctx2).anoxia, 0, '뇌 손상은 영생 쪽이 맡는다');
});

test('혼자 버티면 병원비는 없고 부상은 그대로, 일주일 빈혈. 정지된 구독은 부를 수 없고 14일 밀리면 해지된다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = step(ctx, at(2, 12), { money: 1000000 });
  LU.body.injure('cut', 'armL', { severity: 1 });
  LU.rescue.wound('brawl');
  seq(LU, [0.99]);
  const r = LU.rescue.choose('self', V, MON(12), 'Barb Street');
  assert.equal(r.out, 'alone');
  assert.equal(bills(LU, 'rescue').length, 0);
  assert.equal(LU.state.sys('body').injuries[0].care, 'none');
  assert.ok(has(LU, 'bledOut'));
  assert.equal(r.exits[0].minutes, 7 * 10 + 30);
  // 구독료 밀림
  LU.rescue.join('basic', V);
  V = step(ctx, at(31, 8), { money: 0 });
  assert.ok(lines(LU).includes('rescue.report.lapsed'));
  assert.ok(!LU.rescue.active());
  LU.rescue.wound('mug');
  assert.equal(LU.rescue.options(V, MON(12))[0].disabled, 'rescue.why.suspended');
  S(ctx).pend = null;
  LU.conditions.remove('dying');
  V = step(ctx, at(46, 8), { money: 0 });
  assert.equal(S(ctx).sub, null);
  assert.ok(lines(LU).includes('rescue.report.canceled'));
});

test('옛 세이브(스키마 43)에도 응급 구조 칸이 생긴다', () => {
  const ctx = calm();
  const V = ctx.State.variables;
  V.lu = { schema: 43, core: { lang: 'ko' }, sys: {}, conds: [] };
  const lu = ctx.LU.state.ensure();
  assert.equal(lu.schema, ctx.LU.state.SCHEMA);
  same(lu.sys.rescue.calls, []);
  assert.equal(lu.sys.rescue.dead, null);
});
