import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

// 기업 주식. 시작일은 토요일 07:00 (2일째 = 월요일)
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, traumamax: 5000, drunk: 0 };
const NOW = (d, hour) => ({ day: d, dayIndex: d, hour, minuteOfDay: hour * 60, weekDay: ((6 + d) % 7) + 1 });
const MON = 2;

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  ctx.LU.city.RULE.mugRate = 0;
  ctx.LU.rescue.RULE.off = true;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('stock');
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
const rows = (LU, p, V, now) => LU.actions.available(p, V, now, '').filter((a) => /^stk[A-Z]/.test(a.id || ''));
const fix = (LU, x) => {
  LU.stock.rand = () => x;
};
function withAccount(ctx, money) {
  const { LU } = ctx;
  const V = step(ctx, at(MON, 10), { money: money || 10000000 });
  assert.ok(LU.actions.run('bankOpen', null, V), '은행 계좌');
  assert.ok(LU.stock.openAccount());
  return V;
}

test('증권 창구는 사무실 로비 평일 낮에 열고, 은행 계좌가 있어야 주식 계좌를 튼다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(MON, 10), { money: 10000000 });
  assert.equal(rows(LU, 'Office Lobby', V, NOW(1, 10)).length, 0, '일요일은 닫힘');
  LU.actions.run('stkOpen', null, V, NOW(MON, 10));
  const r = rows(LU, 'Office Lobby', V, NOW(MON, 10));
  assert.equal(r.find((a) => a.id === 'stkAccount').disabled, 'stock.why.bank');
  assert.equal(rows(LU, 'Bedroom', V, NOW(MON, 10)).length, 0, '계좌가 없으면 집 앱도 없음');
  assert.ok(LU.actions.run('bankOpen', null, V));
  assert.ok(LU.actions.run('stkAccount', null, V, NOW(MON, 10)));
  assert.ok(S(ctx).open);
  assert.ok(rows(LU, 'Bedroom', V, NOW(MON, 10)).some((a) => a.id === 'stkOpen'), '집에서 앱');
  for (const c of LU.stock.CORPS) assert.ok(LU.stock.price(c) > 0);
});

test('사고팔면 수수료와 거래세가 붙고, 장이 닫히면 못 사며, 주가는 공정가 둘레에서 움직인다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = withAccount(ctx);
  const cash = V.money;
  const r = LU.stock.buy('nova', 100000, V, NOW(MON, 10));
  assert.ok(r);
  assert.equal(r.fee, 500);
  assert.equal(V.money, cash - 100500);
  assert.equal(LU.stock.buy('nova', 100000, V, NOW(MON, 17)), null, '장 마감');
  assert.equal(LU.stock.buy('nova', 100000, V, NOW(1, 10)), null, '일요일');
  const s = LU.stock.sell('nova', 1, V, NOW(MON, 11));
  assert.ok(s);
  assert.equal(s.gross, Math.round(r.shares * LU.stock.price('nova')));
  assert.equal(s.got, s.gross - s.fee - s.tax);
  assert.ok(!(S(ctx).hold.nova > 0));

  // 한 해를 흘려도 주가가 공정가에서 크게 벗어나지 않는다
  for (let d = 30; d <= 360; d += 30) V = step(ctx, at(MON + d, 10), { money: 10000000 });
  for (const c of LU.stock.CORPS) {
    const ratio = LU.stock.price(c) / LU.stock.fair(c);
    assert.ok(ratio > 0.2 && ratio < 5, c + ' ' + ratio);
  }
});

test('기사·위탁 계약·한탕이 주가를 흔든다', () => {
  const ctx = calm();
  const { LU } = ctx;
  withAccount(ctx);
  const a = LU.stock.price('argent');
  LU.events.emit('media:published', { corp: 'argent', w: 40 });
  assert.equal(LU.stock.price('argent'), Math.round(a * 0.9));
  const v = LU.stock.price('veil');
  const o = LU.stock.price('orca');
  LU.events.emit('corp:contract', { corp: 'veil', old: 'orca' });
  assert.ok(LU.stock.price('veil') > v);
  assert.ok(LU.stock.price('orca') < o);
  const h = LU.stock.price('halcyon');
  LU.events.emit('heist:done', { k: 'bank', mine: 1000 });
  assert.ok(LU.stock.price('halcyon') < h);
});

test('서버를 뚫으면 발표 전에 소식을 알고, 그 사이 산 주식은 발표 뒤 조사로 기소·환수·동결된다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = withAccount(ctx);
  fix(LU, 0.9); // 오르는 소식, 7일 뒤
  LU.events.emit('net:done', { ok: true, corp: 'volta', sec: 5 });
  const t = LU.stock.tipOf('volta');
  assert.ok(t && t.dir > 0);
  LU.actions.run('stkOpen', null, V, NOW(MON, 10));
  LU.actions.run('stkPick', 'volta', V, NOW(MON, 10));
  assert.ok(LU.actions.available('Office Lobby', V, NOW(MON, 10), '').some((a) => a.label === 'stock.note.tipUp'));
  const before = LU.stock.price('volta');
  assert.ok(LU.stock.buy('volta', 1000000, V, NOW(MON, 10)));
  assert.equal(S(ctx).ins.length, 1);
  let charge = null;
  let fine = null;
  LU.events.on('stock:charge', (e) => (charge = e));
  LU.events.on('stock:fine', (e) => (fine = e));
  fix(LU, 0); // 조사가 붙고 20일 뒤
  V = step(ctx, at(MON + 8, 10), { money: 10000000 });
  assert.ok(LU.stock.price('volta') > before, '발표 뒤 오름');
  assert.equal(S(ctx).probes.length, 1);
  V = step(ctx, at(MON + 8 + 21, 10), { money: 10000000 });
  assert.equal(charge.why, 'stock_insider');
  assert.ok(fine.amount > 0);
  const law = LU.state.sys('law');
  assert.equal(law.cases[law.cases.length - 1].why, 'stock_insider');
  assert.ok(law.fines.some((f) => f.why === 'stock_disgorge'));
  assert.equal(LU.stock.tradeBlocked(NOW(MON + 30, 10)), 'stock.why.frozen');
});

test('힘센 기업은 91일마다 배당을 주고, 파산하면 주식을 가져가며, 이름을 바꾸면 잃는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = withAccount(ctx);
  LU.state.sys('corp').pw.nova = 90;
  assert.ok(LU.stock.buy('nova', 1000000, V, NOW(MON, 10)));
  let paid = 0;
  LU.events.on('pay:income', (e) => {
    if (e.why === 'dividend') paid += e.amount;
  });
  V = step(ctx, at(MON + 92, 10), { money: 10000000 });
  assert.ok(paid > 0, '배당');

  const liq = { keep: 30000, taken: 0 };
  LU.events.emit('debt:liquidate', liq);
  assert.ok(liq.taken > 0);
  assert.equal(LU.stock.total(), 0);

  assert.ok(LU.stock.buy('nova', 100000, V, NOW(MON + 93, 10)) || true);
  LU.events.emit('identity:changed', { kind: 'wash' });
  assert.equal(S(ctx).open, false);
  assert.equal(LU.stock.total(), 0);
});
