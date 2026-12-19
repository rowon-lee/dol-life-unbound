import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

// 감시망·드론. 시작일은 토요일 07:00
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 10000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, trauma: 0, traumamax: 5000, drunk: 0 };
const out = { luWeather: { name: 'clear', outside: true } };
const inside = { luWeather: { name: 'clear', outside: false } };
const NOW = (hour, weekDay) => ({ day: 2, dayIndex: 2, hour, minuteOfDay: hour * 60, weekDay });
const MON = 2;
const SUN = 1;

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  ctx.LU.city.RULE.mugRate = 0;
  ctx.LU.rescue.RULE.off = true;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('surv');
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
const near = (a, b, e = 0.11) => assert.ok(Math.abs(a - b) < e, a + ' != ' + b);
const zone = (LU, z) => {
  LU.conditions.apply('patrol', { severity: 0.5, src: 'test' });
  for (const k of ['tower', 'block', 'waste']) if (LU.conditions.has('zone_' + k)) LU.conditions.remove('zone_' + k);
  if (z !== 'market') LU.conditions.apply('zone_' + z, { severity: 1, src: 'test' });
};
const rows = (LU, p, V, now) => LU.actions.available(p, V, now, '<a data-passage="Cliff Street">x</a>').filter((a) => /^surv/.test(a.id || a.label || ''));
const row = (LU, p, V, now, id) => rows(LU, p, V, now).find((a) => a.id === id);

test('감시 밀도: 도시 밖 0, 기업 중심가 0.9·상가 0.6·주거 0.35·버려진 구역 0.1, 베일 위탁이면 ×1.3', () => {
  const { LU } = calm();
  assert.equal(LU.surv.cover(), 0, '도시 구역 밖');
  zone(LU, 'tower');
  near(LU.surv.cover(), 0.9, 1e-9);
  zone(LU, 'market');
  near(LU.surv.cover(), 0.6, 1e-9);
  zone(LU, 'block');
  near(LU.surv.cover(), 0.35, 1e-9);
  zone(LU, 'waste');
  near(LU.surv.cover(), 0.1, 1e-9);
  LU.conditions.apply('contract_veil', { severity: 1, src: 'test' });
  near(LU.surv.cover(), 0.13, 1e-9);
  zone(LU, 'tower');
  assert.equal(LU.surv.cover(), 1, '최대 1');
  // 가림
  LU.conditions.apply('maskOn', { severity: 1, src: 'test' });
  LU.conditions.apply('faceMismatch', { severity: 1, src: 'test' });
  near(LU.surv.hide(false), 0.2, 1e-9);
  near(LU.surv.hide(true), 0.5, 1e-9, '동선 기록은 방독면·장비만');
});

test('동선 기록: 밖에서 카메라 밑에 있는 시간만큼 쌓이고, 병원 개조·사원 칩이 늘리고, 50 넘으면 값이 오름', () => {
  const ctx = calm();
  const { LU } = ctx;
  step(ctx, at(0, 8), inside);
  zone(LU, 'tower');
  step(ctx, at(0, 12), inside);
  assert.equal(S(ctx).trace, 0, '안에서는 안 쌓임');
  step(ctx, at(0, 14), out);
  near(S(ctx).trace, 0.9 * 0.8 * 2);
  const was = S(ctx).trace;
  LU.conditions.apply('cwTracked', { severity: 1, src: 'test' });
  LU.conditions.apply('corpChip', { severity: 1, src: 'test' });
  step(ctx, at(0, 15), out);
  near(S(ctx).trace - was, 0.9 * 0.8 * 3);
  const base = LU.mod.value('econ.priceMul', 1);
  S(ctx).trace = 80;
  LU.surv.sync(ctx.State.variables);
  assert.ok(LU.conditions.has('profiled'));
  assert.ok(LU.mod.value('econ.priceMul', 1) > base, '값이 오름');
  // 한 달이면 빠짐
  step(ctx, at(30, 15), inside);
  assert.ok(S(ctx).trace < 35, String(S(ctx).trace));
  assert.ok(!LU.conditions.has('profiled'));
  // 이름을 바꾸면 0
  S(ctx).trace = 70;
  LU.events.emit('identity:changed', { kind: 'wash' });
  assert.equal(S(ctx).trace, 0);
});

test('얼굴 인식: 수배면 경찰 주목, 형사가 의심하는 얼굴이면 의심 +3, 6시간에 한 번까지, 밤사이 요약', () => {
  const ctx = calm();
  const { LU } = ctx;
  step(ctx, at(0, 8), inside);
  zone(LU, 'tower');
  const tips = [];
  const spots = [];
  LU.events.on('social:tipoff', (e) => tips.push(e.heat));
  LU.events.on('surv:spotted', (e) => spots.push(e.why));
  LU.surv.rand = () => 0.99;
  step(ctx, at(0, 10), out);
  assert.equal(spots.length, 0, '찍힐 일 없는 사람');
  LU.conditions.apply('policeWanted', { severity: 0.6, src: 'test' });
  LU.surv.rand = () => 0;
  step(ctx, at(0, 11), out);
  assert.deepEqual(spots.join(), 'wanted');
  assert.equal(tips[tips.length - 1], 3 + 5 * 3);
  step(ctx, at(0, 13), out);
  assert.equal(spots.length, 1, '6시간 쉼');
  // 형사 파일
  LU.conditions.remove('policeWanted');
  LU.conditions.apply('recognized', { severity: 1, src: 'test' });
  const id = LU.state.sys('identity');
  const h0 = id.heat;
  step(ctx, at(0, 18), out);
  assert.equal(spots.join(), 'wanted,file');
  assert.ok(id.heat >= h0 + 2.9 || id.heat === 100, '의심 +3');
  // 정산에서 알림
  step(ctx, at(1, 8), inside);
  const keys = LU.state.core().summary ? LU.state.core().summary.lines.map((l) => l.key) : [];
  assert.ok(keys.includes('surv.report.spotted'), keys.join());
  assert.equal(S(ctx).notes.length, 0);
});

test('얼굴 가리개: 야시장 밤에만 현금, 밖에서 쓰면 인식 4분의 1, 기업 중심가 드론이 벌금·압수', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(0, 22), Object.assign({ money: 0 }, out));
  assert.equal(rows(LU, 'LU Night Market', V, NOW(12, MON)).length, 0, '낮엔 없음');
  LU.actions.run('survOpen', null, V, NOW(22, MON));
  assert.equal(row(LU, 'LU Night Market', V, NOW(22, MON), 'survBuy').disabled, 'undying.cashOnly');
  V.money = 100000;
  assert.equal(row(LU, 'LU Night Market', V, NOW(22, MON), 'survBuy').disabled, undefined);
  const r = LU.actions.run('survBuy', 'cap', V, NOW(22, MON));
  assert.equal(r.key, 'surv.done.cap');
  assert.equal(V.money, 100000 - LU.surv.RULE.gear.cap.price);
  LU.actions.run('survOpen', null, V, NOW(22, MON));
  LU.surv.sync(V);
  assert.ok(LU.conditions.has('jammerOn'));
  near(LU.surv.hide(false), 0.25, 1e-9);
  V.luWeather = inside.luWeather;
  LU.surv.sync(V);
  assert.ok(!LU.conditions.has('jammerOn'), '안에서는 벗음');
  // 버려진 구역에서는 드론 없음
  const law = LU.state.sys('law');
  zone(LU, 'waste');
  LU.surv.rand = () => 0;
  step(ctx, at(0, 23), out);
  assert.equal(law.fines.length, 0);
  zone(LU, 'tower');
  step(ctx, at(1, 1), out);
  assert.equal(law.fines.length, 1);
  assert.equal(law.fines[0].why, 'surv_jammer');
  assert.equal(S(ctx).gear, null, '0 굴림이면 압수');
});

test('기록 삭제 요청: 시청 평일 9~17시, 28일에 한 번, 70% 반으로·30% 거절(수수료는 냄)', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 10), Object.assign({ money: 100000 }, inside));
  assert.equal(rows(LU, 'Town Hall', V, NOW(10, MON)).length, 0, '기록이 없으면 안 보임');
  S(ctx).trace = 60;
  assert.equal(row(LU, 'Town Hall', V, NOW(10, SUN), 'survErase').disabled, 'surv.why.hall');
  assert.equal(row(LU, 'Town Hall', V, NOW(18, MON), 'survErase').disabled, 'surv.why.hall');
  LU.surv.rand = () => 0.1;
  const r = LU.actions.run('survErase', null, V, NOW(10, MON));
  assert.equal(r.key, 'surv.done.erased');
  assert.equal(S(ctx).trace, 30);
  assert.ok(V.money < 100000);
  assert.equal(row(LU, 'Town Hall', V, NOW(11, MON), 'survErase').disabled, 'surv.why.erased');
  S(ctx).erased -= 28;
  LU.surv.rand = () => 0.9;
  const m = V.money;
  assert.equal(LU.actions.run('survErase', null, V, NOW(11, MON)).key, 'surv.done.refused');
  assert.equal(S(ctx).trace, 30, '그대로');
  assert.ok(V.money < m, '수수료는 냄');
});

test('번역 키: 상태·법 혐의·기분 까닭', () => {
  const ko = JSON.parse(readFileSync(new URL('../src/i18n/ko.json', import.meta.url)));
  const en = JSON.parse(readFileSync(new URL('../src/i18n/en.json', import.meta.url)));
  for (const k of ['cond.profiled', 'law.why.surv_jammer', 'mood.why.surv.spotted', 'mood.why.surv.droned', 'surv.report.droned', 'surv.report.spottedFile']) {
    assert.ok(ko[k] && en[k], k);
  }
});
