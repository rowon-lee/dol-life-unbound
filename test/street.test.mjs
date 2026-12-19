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
  LU.rescue.RULE.off = true;
  LU.street.RULE.fixerGone = 0;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('street');
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
const lines = (LU) => (LU.state.core().summary ? LU.state.core().summary.lines.map((l) => l.key) : []);
/** 난수를 차례로 돌려준다(다 쓰면 마지막 값) */
function seq(LU, xs) {
  let i = 0;
  LU.street.rand = () => xs[Math.min(i++, xs.length - 1)];
}
/** 게시판에 일감 하나만 */
function only(ctx, k, pay, corp) {
  const s = S(ctx);
  ctx.LU.street.fixer(); // 해결사가 처음 정해질 때 난수를 쓴다
  s.board = { day: ctx.LU.state.core().day, list: [{ n: 99, k, pay, corp }], n: 100 };
}

test('거리 평판: 한탕·싸움판·경찰 따돌리기로 오르고, 20부터 거리 평판 상태(강도 덜·단속 더·채용 깎임)가 걸린다', () => {
  const ctx = calm();
  const { LU } = ctx;
  step(ctx, at(2, 12));
  assert.equal(S(ctx).rep, 0);
  LU.events.emit('heist:done', { k: 'pharmacy', mine: 1000, blood: true });
  assert.equal(S(ctx).rep, 20, '한탕 12 + 피를 봤으면 8');
  assert.equal(LU.street.tier(), 1);
  assert.ok(LU.conditions.has('streetRep'));
  assert.ok(LU.mod.value('city.mug', 1) < 1, '강도가 덜 건드린다');
  assert.ok(LU.mod.value('law.heat', 1) > 1, '경찰이 더 눈여겨본다');
  assert.ok(LU.mod.value('career.hire', 0) < 0);
  LU.events.emit('body:fought', { win: false });
  assert.equal(S(ctx).rep, 20, '진 싸움은 안 셈');
  LU.events.emit('body:fought', { win: true, champ: true });
  assert.equal(S(ctx).rep, 32, '이기면 2, 처음 1위면 10');
  LU.events.emit('body:fought', { win: true, champ: true });
  assert.equal(S(ctx).rep, 34, '1위 보너스는 한 번만');
  LU.events.emit('police:fled', { kind: 'stop' });
  LU.events.emit('cyber:squad', { caught: true });
  assert.equal(S(ctx).rep, 37, '대응반에 잡힌 건 안 셈');
});

test('거리 평판은 한동안 눈에 띈 일이 없으면 잊히고, 이름을 바꾸면 처음부터다', () => {
  const ctx = calm();
  const { LU } = ctx;
  step(ctx, at(2, 12));
  LU.street.gain(50);
  step(ctx, at(2 + 540, 12));
  const r = S(ctx).rep;
  assert.ok(r > 15 && r < 21, '540일 시간 상수: 50 → 약 18, 실제 ' + r);
  assert.ok(lines(LU).includes('street.report.faded') || LU.street.tier() < 2);
  LU.street.gain(30);
  LU.events.emit('identity:changed', { kind: 'wash', gen: 1, q: 0.5 });
  assert.equal(S(ctx).rep, 0);
  assert.ok(!LU.conditions.has('streetRep'));
});

test('해결사 사무실: 19~5시만 열고, 게시판 셋은 평판 단계에 맞는 일감만, 3일마다 바뀐다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 21));
  const elk = LU.actions.available('Elk Street', V, MON(21)).find((a) => a.label === 'street.fixer');
  assert.ok(elk && !elk.disabled);
  assert.equal(LU.actions.available('Elk Street', V, MON(12)).find((a) => a.label === 'street.fixer').disabled, 'street.why.closed');
  same(LU.actions.available('LU Fixer', V, MON(12)).map((a) => a.label), ['street.closed', 'street.exit.street']);
  const gigs = LU.actions.available('LU Fixer', V, MON(21)).filter((a) => a.id === 'streetGig');
  assert.equal(gigs.length, 3);
  for (const g of S(ctx).board.list) assert.equal(LU.street.GIGS[g.k].tier, 0, '평판 0이면 0단계 일감만');
  const first = S(ctx).board.list.map((g) => g.n);
  step(ctx, at(5, 21));
  LU.street.board();
  assert.notEqual(JSON.stringify(S(ctx).board.list.map((g) => g.n)), JSON.stringify(first));
  LU.street.gain(85);
  step(ctx, at(8, 21));
  const ks = new Set();
  for (let i = 0; i < 20; i++) {
    S(ctx).board.day = null;
    for (const g of LU.street.board()) ks.add(LU.street.GIGS[g.k].tier);
  }
  assert.ok(ks.has(4) || ks.has(3), '전설이면 높은 단계 일감도 나온다');
  // 밤 일은 22~4시만
  only(ctx, 'sabotage', 50000, 'volta');
  assert.equal(LU.actions.available('LU Fixer', V, MON(20)).find((a) => a.id === 'streetGig').disabled, 'street.why.night');
});

test('합법 일감이 되면 해결사 몫을 떼고 현금, 평판·신뢰가 오르고, 망치면 보수 없이 평판이 깎인다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 21), { money: 0 });
  only(ctx, 'find', 15000);
  seq(LU, [0.99, 0, 0.99]); // 다치지 않음, 됨, 죽어 있지 않음
  const r = LU.street.work(99, V, MON(21));
  assert.ok(r.ok);
  assert.equal(r.cut, 3000, '신뢰 0이면 20%');
  assert.equal(V.money, 12000);
  assert.equal(S(ctx).rep, 3);
  assert.equal(S(ctx).fx.trust, 4);
  assert.equal(LU.state.sys('law').scene.title, 'street.scene');
  assert.equal(LU.state.sys('law').scene.lines[0].key, 'street.ok.find');
  only(ctx, 'find', 15000);
  seq(LU, [0.99, 0.999]);
  const f = LU.street.work(99, V, MON(21));
  assert.equal(f.ok, false);
  assert.equal(V.money, 12000);
  assert.equal(S(ctx).rep, 0);
  assert.equal(S(ctx).fx.trust, 0);
  assert.equal(LU.state.sys('law').scene.lines[0].key, 'street.fail.find');
  // 신뢰가 차면 몫이 줄지만 10% 밑으로는 안 내려간다
  S(ctx).fx.trust = 100;
  assert.ok(Math.abs(LU.street.cutOf() - 0.1) < 1e-9);
});

test('범죄 일감은 법이 잡혔는지 정한다: 잡히면 보수 없고, 기소돼도 입을 다물면 해결사 신뢰가 오른다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 21), { money: 0 });
  const orig = LU.rng.random;
  only(ctx, 'retrieve', 30000);
  LU.street.gain(20);
  seq(LU, [0.99, 0]);
  LU.rng.random = () => 0; // 법의 굴림: 잡힌다
  let r;
  try {
    r = LU.street.work(99, V, MON(21));
  } finally {
    LU.rng.random = orig;
  }
  assert.ok(r.caught);
  assert.equal(V.money, 0);
  assert.equal(S(ctx).rep, 18);
  const law = LU.state.sys('law');
  assert.ok(law.scene.lines.some((l) => l.key === 'street.caught.retrieve'));
  if (r.out === 'charged' || r.out === 'arrest') assert.equal(S(ctx).fx.trust, 6);
  // 무거운 일감은 바로 기소
  only(ctx, 'datajack', 60000, 'halcyon');
  LU.rng.random = () => 0;
  try {
    r = LU.street.work(99, V, MON(21));
  } finally {
    LU.rng.random = orig;
  }
  assert.ok(r.out === 'charged' || r.out === 'arrest');
  assert.ok(law.cases.some((c) => c.why === 'fx_datajack') || r.out === 'arrest');
});

test('기업 일감은 끝난 뒤 의뢰인이 입을 막으러 올 수 있다: 보수 없이 뒤처리 폭행(치명상 굴림)', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 21), { money: 0 });
  const got = [];
  LU.events.on('city:assaulted', (e) => got.push(e.why));
  LU.conditions.apply('cw_port', { severity: 1, src: 'cyber' });
  assert.ok(LU.street.odds({ k: 'datajack' }, V) >= 0.8, '신경 포트가 있으면 잘 된다');
  only(ctx, 'datajack', 60000, 'orca');
  seq(LU, [0, 0]); // 됨, 배신
  const orig = LU.rng.random;
  LU.rng.random = () => 0.99; // 안 잡힌다
  let r;
  try {
    r = LU.street.work(99, V, MON(21));
  } finally {
    LU.rng.random = orig;
  }
  assert.ok(r.betrayed);
  assert.equal(V.money, 0);
  same(got, ['cleanup']);
  assert.ok(r.lines.some((l) => l.key === 'street.after.betray'));
});

test('밀고가 들키면 평판 −40, 1년 동안 해결사가 문을 안 열고 강도가 노린다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 21));
  LU.street.gain(60);
  LU.events.emit('crew:expelled', { why: 'snitch' });
  assert.equal(S(ctx).rep, 20);
  assert.ok(LU.conditions.has('streetRat'));
  assert.ok(LU.mod.value('city.mug', 1) > 1, '평판 상태보다 소문이 세다');
  same(LU.actions.available('LU Fixer', V, MON(21)).map((a) => a.label), ['street.ratDoor', 'street.exit.street']);
  assert.equal(LU.actions.available('Elk Street', V, MON(21)).find((a) => a.label === 'street.fixer').disabled, 'street.why.rat');
  step(ctx, at(2 + 366, 21));
  assert.ok(!LU.conditions.has('streetRat'));
  assert.equal(LU.actions.available('LU Fixer', V, MON(21))[0].label, 'street.fixerDesc');
});

test('해결사가 잡혀가거나 죽으면 새 해결사가 오고 신뢰는 0부터', () => {
  const ctx = calm();
  const { LU } = ctx;
  step(ctx, at(2, 21));
  LU.street.fixer().trust = 50;
  LU.street.RULE.fixerGone = 1;
  step(ctx, at(3, 21));
  assert.equal(S(ctx).fx.trust, 0);
  assert.ok(lines(LU).some((k) => k.startsWith('street.report.fixer.')));
});

test('일감에서 다치면 몸이 부상을 받고, 응급 구조가 그 종류로 치명상을 굴린다', () => {
  const ctx = calm();
  const { LU } = ctx;
  LU.rescue.RULE.off = false;
  const V = step(ctx, at(2, 21), { money: 0 });
  const hurt = [];
  LU.events.on('body:hurt', (e) => hurt.push(e.src));
  LU.street.gain(20);
  only(ctx, 'guard', 30000);
  LU.rescue.rand = () => 0; // 치명상
  seq(LU, [0, 0]); // 다침, 됨
  LU.street.work(99, V, MON(21));
  same(hurt, ['guard']);
  assert.equal(LU.state.sys('rescue').pend.why, 'guard');
  assert.ok(LU.rescue.RULE.lethal.fixer > 0 && LU.rescue.RULE.crime.includes('fixer'));
  assert.ok(!LU.rescue.RULE.crime.includes('gig'), '부업 앱 배달·대리운전 사고는 범죄가 아니다');
});
