import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

// 시작일은 토요일 07:00. at(일, 시) = 시작일부터 며칠째 몇 시 (3일째 = 화요일)
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0 };

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  const { LU } = ctx;
  LU.body.RULE.fluPerHour = 0;
  LU.city.RULE.mugRate = 0;
  const R = LU.drink.RULE;
  R.blackout.odds = 0;
  R.seizure.perHour = 0;
  R.dt.perHour = 0;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('drink');

/** 원본처럼 1분에 1씩 깬 뒤 n잔(한 잔 = 취기 60)을 마시고 시간을 흘린다 */
function step(ctx, hours, drinks = 0, extra) {
  const V = ctx.State.variables;
  const before = V.timeStamp == null ? null : V.timeStamp;
  const next = dol(hours, V.sleepStat || 0);
  const minutes = before == null ? 0 : (next.timeStamp - before) / 60;
  const drunk = Math.max(0, (V.drunk || 0) - minutes) + drinks * 60;
  Object.assign(V, next, fresh, { drunk }, extra || {});
  ctx.LU.clock.tick(V);
  ctx.LU.events.emit('passage:end', V);
  return V;
}
/** from일부터 days일 동안 날마다 20시에 n잔 */
function drinkDays(ctx, from, days, n) {
  for (let d = from; d < from + days; d++) step(ctx, at(d, 20), n);
}

test('원본 취기가 오른 만큼만 마신 잔으로 센다: 깨는 건 마신 게 아니다', () => {
  const ctx = calm();
  step(ctx, at(1, 12));
  step(ctx, at(1, 20), 3);
  assert.equal(S(ctx).n, 3);
  assert.ok(ctx.LU.conditions.has('tipsy'));
  step(ctx, at(1, 22)); // 두 시간 동안 120 깼다
  assert.equal(S(ctx).n, 3);
  assert.equal(ctx.State.variables.drunk, 60);
  step(ctx, at(1, 23), 1);
  assert.equal(S(ctx).n, 4);
});

test('하루 평균 2잔이 넘으면 의존이 쌓이고, 끊으면 반나절 뒤 금단이 온다', () => {
  const ctx = calm();
  const { LU } = ctx;
  step(ctx, at(1, 12));
  drinkDays(ctx, 1, 30, 6);
  assert.ok(S(ctx).dep >= 12 && S(ctx).dep < 30, '한 달 동안 하루 6잔이면 아직 금단 문턱 밑 ' + S(ctx).dep);
  drinkDays(ctx, 31, 60, 6);
  const s = S(ctx);
  assert.ok(s.load > 5, 'load ' + s.load);
  assert.ok(s.dep >= 60, 'dep ' + s.dep);
  assert.ok(LU.conditions.has('alcDep'));
  // 마지막 잔(90일 20시) 뒤 5시간: 아직 괜찮다
  step(ctx, at(91, 1));
  assert.ok(!LU.conditions.has('alcWithdrawal'));
  // 하루 반이 지나면 가장 심하다
  step(ctx, at(92, 8));
  const w = LU.conditions.get('alcWithdrawal');
  assert.ok(w && w.severity > 0.7, JSON.stringify([w, S(ctx).dep]));
  const V = step(ctx, at(92, 10), 0, { stress: 0 });
  assert.ok(V.stress > 0, '깨어 있으면 스트레스가 쌓인다');
  // 가면이 손떨림으로 읽는다
  assert.ok(LU.mask.read(V).tells.tremor.raw >= 0.8);
  // 한 잔이면 바로 멎는다
  step(ctx, at(92, 11), 1);
  assert.ok(!LU.conditions.has('alcWithdrawal'));
  // 닷새가 지나면 금단은 끝난다
  step(ctx, at(98, 12));
  assert.ok(!LU.conditions.has('alcWithdrawal'));
});

test('끊어도 가장 높았던 의존의 40%는 남고, 다시 마시면 금방 돌아온다', () => {
  const ctx = calm();
  step(ctx, at(1, 12));
  drinkDays(ctx, 1, 60, 6);
  const peak = S(ctx).peak;
  step(ctx, at(1500, 12)); // 4년 넘게 안 마셨다
  const s = S(ctx);
  assert.ok(s.dep >= peak * 0.4 - 0.01 && s.dep < peak * 0.45, 'dep ' + s.dep + ' peak ' + peak);
  assert.ok(ctx.LU.state.core().summary.lines.some((l) => l.key === 'drink.report.sober' && l.vars.days === 1000));
  // 처음보다 훨씬 빨리 금단 문턱을 넘는다
  const floor = S(ctx).dep;
  drinkDays(ctx, 1500, 20, 6);
  // 처음 마시는 사람은 20일이면 의존 10쯤이지만, 한 번 빠졌던 사람은 세 배 빨리 돌아온다
  assert.ok(S(ctx).dep - floor >= 20, 'dep ' + floor + ' → ' + S(ctx).dep);
});

test('금단 발작은 구급차 청구서, 진전섬망은 응급 입원 청구서', () => {
  const ctx = calm();
  const { LU } = ctx;
  step(ctx, at(1, 12));
  drinkDays(ctx, 1, 120, 8);
  assert.ok(S(ctx).dep >= 90, 'dep ' + S(ctx).dep);
  const R = LU.drink.RULE;
  R.seizure.perHour = 1;
  R.dt.perHour = 1;
  const got = [];
  LU.events.on('drink:seizure', () => got.push('seizure'));
  LU.events.on('drink:emergency', (e) => got.push(e.why));
  LU.events.on('med:hospitalized', (e) => got.push('hosp:' + e.why));
  step(ctx, at(121, 22)); // 26시간
  step(ctx, at(123, 2)); // 54시간
  assert.deepEqual(got.slice().sort(), ['dt', 'hosp:alcohol', 'seizure']);
  const whys = LU.state.sys('med').bills.map((b) => b.why);
  assert.equal(JSON.stringify(whys), JSON.stringify(['seizure', 'alcohol']));
  // 병원이 금단을 넘겨 준다
  assert.ok(!LU.conditions.has('alcWithdrawal'));
});

test('간: 지방간·간염·간경화. 간경화는 끊어도 안 돌아오고, 끝까지 가면 간부전으로 실려 간다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const L = LU.drink.RULE.liver;
  step(ctx, at(1, 12));
  drinkDays(ctx, 1, 120, 7);
  const s = S(ctx);
  assert.ok(s.liver >= L.hepatitis, 'liver ' + s.liver);
  // 검사 전에는 증상 이름으로만 보인다
  const c = LU.conditions.get('liverDisease');
  assert.ok(c && /^drink\.sx\./.test(c.label), JSON.stringify(c));
  LU.drink.check(ctx.State.variables);
  assert.equal(LU.conditions.get('liverDisease').label, undefined);
  s.liver = 0.7;
  step(ctx, at(800, 12)); // 끊고 2년
  assert.ok(S(ctx).liver >= L.cirrhosis && S(ctx).liver < L.cirrhosis + 0.02, 'liver ' + S(ctx).liver);
  step(ctx, at(3000, 12));
  assert.equal(S(ctx).liver, L.cirrhosis);
  S(ctx).liver = 0.999;
  step(ctx, at(801, 20), 8);
  step(ctx, at(802, 20), 8);
  assert.equal(S(ctx).fails, 1);
  assert.ok(LU.state.sys('med').bills.some((b) => b.why === 'liver'));
});

test('죽지 않는 몸은 간이 굳지 않는 대신 영생 시스템의 간 손상이 영구로 쌓인다', () => {
  const ctx = calm();
  const { LU } = ctx;
  LU.undying.RULE.wearPerYear = 0;
  LU.undying.gain();
  step(ctx, at(1, 12));
  drinkDays(ctx, 1, 120, 8);
  assert.equal(S(ctx).liver, 0);
  assert.ok((LU.state.sys('undying').dmg.liver || 0) > 0.05, JSON.stringify(LU.state.sys('undying').dmg));
});

test('취기 700 위에서 필름이 끊기면 지갑 현금을 잃고 연인이 멀어진다', () => {
  const ctx = calm();
  const { LU } = ctx;
  LU.drink.RULE.blackout.odds = 1;
  step(ctx, at(1, 12), 0, { money: 10000 });
  const got = [];
  LU.events.on('drink:blackout', (e) => got.push(e.lost));
  step(ctx, at(1, 23), 13, { money: 10000 });
  assert.equal(got.length, 1);
  assert.ok(got[0] >= 2000 && got[0] <= 8000);
  assert.equal(ctx.State.variables.money, 10000 - got[0]);
  // 같은 날은 한 번만
  step(ctx, at(1, 23, 30), 2, { money: 10000 - got[0] });
  assert.equal(got.length, 1);
});

test('병원·약국·사원: 간 검사, 해독 입원, 날트렉손, 금주 모임', () => {
  const ctx = calm();
  const { LU } = ctx;
  step(ctx, at(1, 12));
  drinkDays(ctx, 1, 40, 7);
  const V = step(ctx, at(41, 12), 0, { money: 1000000 });
  const ids = (p) => LU.actions.available(p, V).map((a) => a.id + (a.disabled ? '!' : ''));
  assert.ok(ids('Hospital Foyer').includes('drinkCheck'));
  assert.ok(ids('Hospital Foyer').includes('drinkDetox'));
  assert.ok(!ids('Pharmacy').some((x) => x.startsWith('drinkNal')), '처방전이 없으면 약국에서 안 판다');
  assert.ok(LU.actions.run('drinkCheck', null, V));
  assert.ok(ids('Pharmacy').includes('drinkNal'));
  assert.equal(LU.actions.run('drinkNal', null, V).key, 'drink.done.nal');
  assert.ok(LU.conditions.has('rx_naltrexone'));
  // 날트렉손을 먹는 동안은 잔이 60%만 남는다
  const before = S(ctx).pend;
  step(ctx, at(41, 13), 5);
  assert.ok(Math.abs(S(ctx).pend - before - 3) < 1e-9);
  // 해독 입원: 금단이 없고, 입원비 청구서, 진단서
  const dep = S(ctx).dep;
  const r = LU.actions.run('drinkDetox', null, V);
  assert.equal(r.key, 'drink.done.detox');
  assert.ok(S(ctx).dep <= dep - 8 + 1e-9 || S(ctx).dep === S(ctx).peak * 0.4);
  assert.ok(LU.state.sys('med').bills.some((b) => b.why === 'detox'));
  step(ctx, at(43, 12));
  assert.ok(LU.conditions.has('detoxWard'));
  assert.ok(!LU.conditions.has('alcWithdrawal'));
  assert.ok(LU.mod.value('need.hungerRate', 1) < 0.2);
  assert.ok(LU.state.sys('career').note >= 41 + 7 - 1);
  step(ctx, at(47, 12));
  assert.ok(!LU.conditions.has('detoxWard'));
  // 금주 모임: 화·금 19~21시
  const V2 = step(ctx, at(52, 18));
  const tue = LU.actions.available('Temple', V2).find((a) => a.id === 'drinkMeet');
  assert.equal(tue.disabled, 'drink.why.meetClosed');
  const V3 = step(ctx, at(52, 19, 30));
  assert.equal(LU.clock.weekDay(LU.state.core().day), 3);
  assert.equal(LU.actions.run('drinkMeet', null, V3).key, 'drink.done.meetFirst');
  assert.equal(LU.actions.available('Temple', V3).find((a) => a.id === 'drinkMeet').disabled, 'drink.why.meetDone');
});

test('소지품 소주를 마시면 원본 취기가 오르고 술 시스템이 센다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(1, 20));
  LU.items.add('soju', 2, { at: 'bag' });
  assert.equal(LU.actions.run('itemEat', 'soju', V).key, 'item.done.eat.soju');
  assert.equal(V.drunk, 60);
  ctx.LU.clock.tick(Object.assign(V, dol(at(1, 20, 5), V.sleepStat || 0)));
  assert.equal(S(ctx).n, 1);
});

test('생활 창과 사이드바: 많이 마시면 술 칸이 보인다', () => {
  const ctx = calm();
  const { LU } = ctx;
  step(ctx, at(1, 12));
  drinkDays(ctx, 1, 40, 7);
  const V = step(ctx, at(41, 12));
  const html = LU.panel.html(V);
  assert.ok(html.includes('오늘') && html.includes('하루 평균'), html.slice(0, 200));
  const row = LU.panel.rows(V).find((r) => r.id === 'drink');
  assert.ok(row && row.level >= 2, JSON.stringify(row));
});
