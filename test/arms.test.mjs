import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

const at = (d, hh) => d * 24 + hh - 7;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, trauma: 0, traumamax: 5000 };

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  const { LU } = ctx;
  LU.body.RULE.fluPerHour = 0;
  LU.city.RULE.mugRate = 0;
  LU.rescue.RULE.off = true;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('arms');
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
function begin(ctx, extra) {
  step(ctx, at(0, 8), extra);
  return step(ctx, at(2, 12), extra);
}
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, a + ' != ' + b);
const lines = (LU) => (LU.state.core().summary ? LU.state.core().summary.lines.map((l) => l.key) : []);
function seq(LU, xs) {
  let i = 0;
  LU.arms.rand = () => xs[Math.min(i++, xs.length - 1)];
}
const power = (LU, extra) => {
  const q = Object.assign({}, extra || {});
  LU.events.emit('body:power', q);
  return q.power;
};
const give = (ctx, id, g, rounds = 0) => {
  S(ctx).w = { id, g, d: 100, rounds };
  ctx.LU.arms.sync();
};

test('야시장 물건은 날마다 정하고, 싸구려는 늘 있고 군용 유출은 가끔. 현금으로 사고 무기는 하나만', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 1000000 });
  seq(LU, [0.5]); // 보통 있음(0.5 < 0.7), 군용 없음(0.5 > 0.15), 값 흔들림 가운데
  const list = LU.arms.stock();
  assert.ok(list.some((x) => x.id === 'pistol' && x.g === 'cheap'));
  assert.ok(list.some((x) => x.id === 'pistol' && x.g === 'std'));
  assert.ok(!list.some((x) => x.g === 'mil'));
  assert.equal(LU.arms.stock(), list); // 같은 날은 그대로
  const i = list.findIndex((x) => x.id === 'knife' && x.g === 'std');
  const price = list[i].price;
  assert.ok(LU.arms.buy(i, V));
  assert.equal(V.money, 1000000 - price);
  assert.equal(S(ctx).w.id, 'knife');
  assert.ok(LU.conditions.has('armed'));
  const j = LU.arms.stock().findIndex((x) => x.id === 'pistol');
  assert.equal(LU.arms.buyBlocked(j, V), 'arms.why.haveWeapon');
  // 되팔면 3할
  const got = LU.arms.sell('w', V);
  assert.ok(got > 0 && got <= Math.round(price * 0.3) + 100);
  assert.ok(!LU.conditions.has('armed'));
});

test('싸움 질의(fight)에만 무기 힘을 더하고, 싸움판·응급 구조 질의는 맨몸 그대로', () => {
  const ctx = calm();
  const { LU } = ctx;
  begin(ctx, { money: 100000 });
  const bare = power(LU);
  give(ctx, 'knife', 'std');
  near(power(LU), bare);
  near(power(LU, { fight: true, dry: true }), bare + 12);
  assert.equal(S(ctx).w.d, 100); // dry면 안 닳는다
  near(power(LU, { fight: true }), bare + 12);
  assert.equal(S(ctx).w.d, 96);
  assert.equal(S(ctx).fights, 1);
  // 싸구려는 힘 0.7배, 두 배로 닳는다
  give(ctx, 'knife', 'cheap');
  near(power(LU, { fight: true }), bare + 12 * 0.7, 1e-6);
  assert.equal(S(ctx).w.d, 92);
  // 내구 30 밑이면 0.6배
  S(ctx).w.d = 20;
  near(LU.arms.weaponPower(), 12 * 0.7 * 0.6, 1e-6);
});

test('총은 탄이 있어야 제 힘이고, 쏘면 경찰 주목이 오르며, 싸구려는 걸린다', () => {
  const ctx = calm();
  const { LU } = ctx;
  begin(ctx, { money: 100000 });
  const bare = power(LU);
  give(ctx, 'pistol', 'std', 0);
  near(power(LU, { fight: true, dry: true }), bare + 5); // 개머리
  S(ctx).w.rounds = 12;
  const police = LU.state.sys('police');
  const h0 = police.heat;
  seq(LU, [0.5]); // 안 걸림
  near(power(LU, { fight: true }), bare + 35);
  assert.equal(S(ctx).w.rounds, 11);
  assert.equal(police.heat, h0 + LU.police.RULE.gunshot);
  give(ctx, 'smg', 'cheap', 30);
  seq(LU, [0.1]); // 15% 걸림
  near(power(LU, { fight: true }), bare);
  assert.equal(S(ctx).w.rounds, 30);
  assert.equal(S(ctx).jams, 1);
  step(ctx, at(3, 12));
  assert.ok(lines(LU).includes('arms.report.jammed'));
});

test('조끼는 치명상 확률을 줄이고 맞을 때마다 닳는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  begin(ctx, { money: 100000 });
  S(ctx).vest = { g: 'std', d: 100 };
  LU.arms.sync();
  near(LU.mod.value('body.lethal', 1), 1 + (0.6 - 1) * 0.8, 1e-6);
  LU.events.emit('city:assaulted', { kinds: { bruise: 1 }, why: 'mug' });
  assert.equal(S(ctx).vest.d, 88);
  LU.events.emit('body:hurt', { kinds: {}, src: 'overdose' }); // 부상이 없으면 안 닳는다
  assert.equal(S(ctx).vest.d, 88);
  S(ctx).vest.d = 5;
  LU.events.emit('city:assaulted', { kinds: { bruise: 1 }, why: 'mug' });
  assert.equal(S(ctx).vest, null);
  assert.ok(!LU.conditions.has('vestOn'));
});

test('경찰 수색: 허가 없는 총은 gun, 칼은 blade로 압수. 쇠파이프와 허가 있는 권총은 안 걸린다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 100000 });
  const search = (seize) => {
    const q = { V, seize, found: [] };
    LU.events.emit('item:search', q);
    return q.found;
  };
  give(ctx, 'pipe', 'std');
  assert.equal(search(true).length, 0);
  give(ctx, 'knife', 'std');
  assert.equal(search(false)[0].k, 'blade');
  give(ctx, 'pistol', 'std', 12);
  assert.equal(search(false)[0].k, 'gun');
  S(ctx).permit = LU.state.core().day + 100;
  assert.equal(search(true).length, 0);
  S(ctx).permit = null;
  give(ctx, 'shotgun', 'std', 8);
  assert.equal(search(true)[0].k, 'gun');
  assert.equal(S(ctx).w, null);
});

test('총포 소지 허가: 나이·결격을 보고 14일 신원 조회 뒤 1년, 결격이 생기면 취소', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 100000 });
  LU.conditions.apply('dropout', { severity: 1, src: 'test' });
  const age = LU.mod.value('life.age', 0);
  if (age < 21) assert.equal(LU.arms.permitBlocked(), 'arms.why.young');
  LU.arms.RULE.permit.age = 0;
  LU.conditions.apply('record', { severity: 0.3, src: 'test' });
  assert.equal(LU.arms.permitBlocked(), 'arms.why.deny.record');
  LU.conditions.remove('record');
  assert.equal(LU.arms.permitBlocked(), null);
  assert.ok(LU.arms.applyPermit(V));
  assert.equal(LU.arms.permitBlocked(), 'arms.why.applied');
  step(ctx, at(17, 12));
  assert.ok(LU.arms.permitted());
  assert.ok(lines(LU).includes('arms.report.permitGranted'));
  // 유죄 판결을 받으면 취소
  LU.events.emit('law:convicted', {});
  assert.ok(!LU.arms.permitted());
  step(ctx, at(18, 12));
  assert.ok(lines(LU).includes('arms.report.revoked'));
});

test('원수와 싸우기·해결사 힘 일감·개조 대응반 질의가 fight를 싣는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  begin(ctx, { money: 100000 });
  const seen = [];
  LU.events.on('body:power', (q) => seen.push(!!q.fight));
  const k = Object.keys(LU.street.GIGS).find((id) => LU.street.GIGS[id].check === 'power');
  give(ctx, 'knife', 'std');
  LU.street.odds({ k }, ctx.State.variables); // 게시판에 보여 주기만: 안 닳는다
  assert.ok(seen.includes(true));
  assert.equal(S(ctx).w.d, 100);
  LU.street.odds({ k }, ctx.State.variables, true);
  assert.equal(S(ctx).w.d, 96);
});
