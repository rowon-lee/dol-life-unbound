import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

// 고철장 뒤지기와 부품 재조립. 시작일은 토요일 07:00
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, traumamax: 5000, drunk: 0 };
const NOW = (d, hour) => ({ day: d, dayIndex: d, hour, minuteOfDay: hour * 60 });
const ALLEY = '<a data-passage="Bus Station Back Entrance">x</a>';

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  ctx.LU.city.RULE.mugRate = 0;
  ctx.LU.rescue.RULE.off = true;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('scrap');
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
/** 정해 둔 순서대로 굴린다(다 쓰면 0.99) */
function seq(LU, xs) {
  const q = xs.slice();
  LU.scrap.rand = () => (q.length ? q.shift() : 0.99);
}
const rows = (LU, p, V, now) => LU.actions.available(p, V, now, ALLEY).filter((a) => /^scrap[A-Z]/.test(a.id || ''));

test('낮에는 입장료를 내고 하루 한 번 뒤지고, 고철장에 무게로 넘긴다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(1, 10), { money: 10000 });
  LU.actions.run('scrapOpen', null, V, NOW(1, 10));
  const r = rows(LU, 'Industrial Alleyways', V, NOW(1, 10));
  assert.ok(r.some((a) => a.id === 'scrapGo' && !a.disabled && !a.to), '낮 뒤지기는 장면 없이');
  assert.equal(LU.scrap.goBlocked(V, NOW(1, 19)), 'scrap.why.hours');

  // 고철 최대 · 회로판 · 서보 · 코어 없음 · 베임 없음
  seq(LU, [0.99, 0, 0, 0.99, 0.99]);
  let found = null;
  LU.events.on('scrap:found', (e) => (found = e));
  const out = LU.scrap.scavenge(V, NOW(1, 10));
  assert.equal(out.got.kg, 10);
  assert.equal(S(ctx).board, 1);
  assert.equal(S(ctx).servo, 1);
  assert.equal(V.money, 10000 - LU.pay.price(500));
  assert.ok(found && !found.night);
  assert.equal(LU.scrap.goBlocked(V, NOW(1, 12)), 'scrap.why.today');

  const offer = LU.scrap.yardOffer();
  assert.equal(offer, LU.pay.price(10 * 50 + 1200));
  const before = V.money;
  assert.ok(LU.scrap.sellYard(V, NOW(1, 12)));
  assert.equal(V.money, before + offer);
  assert.equal(S(ctx).kg, 0);
  assert.equal(S(ctx).servo, 1, '고철장은 서보를 안 산다');
});

test('밤에는 담을 넘는다: 법이 잡을 수 있고, 개·베임·시체가 있다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(1, 22), { money: 0 });
  assert.equal(LU.scrap.goBlocked(V, NOW(1, 22)), null, '밤에는 돈이 안 든다');
  LU.actions.run('scrapOpen', null, V, NOW(1, 22));
  assert.ok(rows(LU, 'Industrial Alleyways', V, NOW(1, 22)).some((a) => a.id === 'scrapGo' && a.to === 'LU Scene'));

  let hurt = 0;
  let cut = null;
  LU.events.on('body:hurt', (e) => e.src === 'scrap' && hurt++);
  LU.events.on('scrap:cut', (e) => (cut = e));
  LU.rng.random = () => 0.99; // 법: 안 잡힘
  // 고철 · 판 · 서보 · 판 · 서보 · 코어 · 개 · 베임 · 감염 · 시체 · 개조 붙음
  seq(LU, [0, 0.99, 0.99, 0.99, 0.99, 0.99, 0, 0, 0, 0, 0]);
  const out = LU.scrap.scavenge(V, NOW(1, 22));
  assert.ok(!out.caught);
  assert.equal(out.got.kg, Math.round(3 * 1.6));
  assert.equal(hurt, 2);
  assert.ok(cut && cut.infect);
  assert.ok(LU.conditions.has('infection'), '녹슨 쇠에 베이면 곪는다');
  assert.ok(LU.scrap.bodyHere(NOW(2, 2)), '그날 밤 안에는 시체가 있다');
  assert.ok(!LU.scrap.bodyHere(NOW(2, 10)), '낮에는 치워졌다');

  const r = rows(LU, 'Industrial Alleyways', V, NOW(2, 2));
  assert.ok(r.some((a) => a.id === 'scrapStrip'));
  assert.ok(LU.scrap.strip(V, NOW(2, 2)));
  assert.equal(S(ctx).core, 1);
  assert.equal(S(ctx).hot, 1);
  assert.ok(V.trauma >= 60);

  // 야시장에 넘기면 기업이 일련번호를 본다
  let crossed = null;
  let tip = null;
  LU.events.on('corp:crossed', (e) => (crossed = e));
  LU.events.on('social:tipoff', (e) => (tip = e));
  seq(LU, [0]);
  const sold = LU.scrap.sellMarket(V, NOW(2, 2));
  assert.equal(sold.pay, LU.pay.price(35000));
  assert.equal(crossed && crossed.corp, 'argent');
  assert.ok(sold.tipped && tip);
  assert.equal(S(ctx).core, 0);
});

test('밤에 잡히면 찾은 것이 없다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(1, 23), { money: 0 });
  LU.rng.random = () => 0; // 법: 잡힘
  seq(LU, []);
  const out = LU.scrap.scavenge(V, NOW(1, 23));
  assert.ok(out.caught);
  assert.equal(S(ctx).kg, 0);
  assert.equal(LU.state.sys('law').scene.title, 'law.scene.caught');
});

test('집에서 공구함으로 서보를 만들고, 개조·차·시술소 부품을 손본다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(1, 20), { money: 0 });
  Object.assign(S(ctx), { kg: 30, board: 10, servo: 0, core: 1 });
  assert.equal(LU.scrap.buildBlocked('servo'), 'scrap.why.toolbox');
  LU.items.add('toolbox', 1, { q: 'std' });
  assert.equal(LU.scrap.buildBlocked('servo'), null);
  assert.equal(LU.scrap.buildBlocked('ware'), 'scrap.why.parts');
  LU.actions.run('scrapBench', null, V, NOW(1, 20));
  const r = rows(LU, 'Bedroom', V, NOW(1, 20));
  assert.ok(r.some((a) => a.arg === 'servo' && !a.disabled));
  assert.ok(!r.some((a) => a.arg === 'ripper'), '시술소가 없으면 줄이 없다');

  let built = 0;
  LU.events.on('scrap:built', (e) => e.ok && built++);
  seq(LU, [0, 0, 0]);
  for (let i = 0; i < 3; i++) assert.ok(LU.scrap.build('servo').ok);
  assert.equal(S(ctx).servo, 3);
  assert.equal(S(ctx).board, 1);
  assert.equal(built, 3);

  // 개조
  S(ctx).board = 4;
  assert.equal(LU.scrap.buildBlocked('ware'), 'scrap.why.noWare');
  LU.education.fill(LU.state.sys('education')).school.status = 'graduated';
  LU.conditions.apply('graduate', { severity: 1, src: 'education' });
  assert.ok(LU.cyber.install('arm', { src: 'hospital', plan: 'cash', free: true }, V));
  LU.state.sys('cyber').ware.arm.wear = 0.5;
  seq(LU, [0]);
  const w = LU.scrap.build('ware');
  assert.ok(w.ok && w.ware === 'arm');
  assert.equal(LU.state.sys('cyber').ware.arm.wear, 0.2);
  seq(LU, [0.999]);
  LU.scrap.build('ware');
  assert.equal(LU.state.sys('cyber').ware.arm.wear, 0.4, '망치면 더 닳는다');

  // 차
  const vs = LU.state.sys('vehicle');
  vs.v = { id: 9, k: 'sedan', d: 50, at: 'Domus Street', clamp: false, stolen: false };
  S(ctx).servo = 2;
  seq(LU, [0]);
  assert.ok(LU.scrap.build('car').ok);
  assert.equal(vs.v.d, 70);

  // 시술소
  LU.state.sys('ripper').open = { parts: 0, bad: 0, tools: 80, rep: 20 };
  S(ctx).servo = 1;
  seq(LU, [0.999]);
  const p = LU.scrap.build('ripper');
  assert.ok(!p.ok);
  assert.equal(LU.state.sys('ripper').open.parts, 2);
  assert.equal(LU.state.sys('ripper').open.bad, 2, '망친 부품은 불량');
});

test('기술자 등급이 높을수록 잘 되고, 연구소에 끌려가면 모은 것을 잃는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  step(ctx, at(1, 20));
  const low = LU.scrap.odds('ripper');
  LU.state.sys('role').xp.tech = 20 * 16; // 4등급
  assert.ok(LU.scrap.odds('ripper') > low + 0.3, `${LU.scrap.odds('ripper')} > ${low}`);
  Object.assign(S(ctx), { kg: 10, board: 2, core: 1, hot: 1 });
  LU.events.emit('lab:taken', {});
  assert.equal(S(ctx).kg + S(ctx).board + S(ctx).core + S(ctx).hot, 0);
});
