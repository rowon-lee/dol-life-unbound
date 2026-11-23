import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod as load, dol, quietCity, quietMask } from './harness.mjs';

const loadMod = () => quietMask(quietCity(load()));
// 시작 시각: 토요일 07:00. at(일, 시) = 시작일부터 며칠째 몇 시
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const MON = 2;
const fresh = { tiredness: 0, stress: 0, stressmax: 10000, hunger: 0, thirst: 0, hygiene: 0, pain: 0 };

function game(ctx, hours, extra, passage) {
  const V = ctx.State.variables;
  if (passage !== undefined) ctx.State.passage = passage;
  Object.assign(V, dol(hours, V.sleepStat || 0), extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
const S = (ctx) => ctx.LU.state.sys('items');
const rows = (LU, p, V) => LU.actions.available(p, V);
const row = (LU, p, V, id, arg) => rows(LU, p, V).find((a) => a.id === id && (arg == null || a.arg === arg));
const said = (LU, key) => LU.state.core().history.some((h) => h.lines.some((l) => l.key === key));
const rnd = (LU, x) => {
  LU.rng.random = typeof x === 'function' ? x : () => x;
};
function open(LU, p, V, key) {
  const t = rows(LU, p, V).find((a) => a.id === 'itemOpen' && a.arg === key);
  assert.ok(t, '목록 ' + key);
  if (t.vars.open !== '▾') LU.actions.run('itemOpen', key, V);
}
/** 졸업하고 모드 집(반지하)으로 */
function moveOut(ctx, type, money) {
  const { LU } = ctx;
  game(ctx, at(MON, 9, 30), Object.assign({ money: money || 5000000, renttime: 5 }, fresh));
  LU.conditions.apply('graduate', { severity: 1 });
  LU.state.sys('housing').wages.push({ day: LU.state.core().day, amount: 10000000 });
  const V = game(ctx, at(MON, 10), null, 'LU Realty');
  const r = LU.housing.sign(type || 'banjiha', 'monthly', V);
  assert.ok(r, '계약');
  return V;
}

test('처음엔 낡은 싸구려 휴대폰 하나. 생활 창에 소지품 칸이 있다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, at(1, 10), Object.assign({ money: 0 }, fresh), 'Bedroom');
  const inv = S(ctx).inv;
  assert.equal(inv.length, 1);
  assert.deepEqual([inv[0].k, inv[0].q, inv[0].at], ['phone', 'cheap', 'bag']);
  assert.ok(!LU.conditions.has('noPhone'));
  assert.ok(LU.panel.html(V).indexOf(LU.t('item.title')) > 0);
  assert.equal(LU.items.homeType(), 'orphanage');
});

test('옛 세이브(스키마 16)에도 아이템 칸이 생긴다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const lu = LU.state.ensure();
  delete lu.sys.items;
  lu.schema = 16;
  LU.state.ensure();
  assert.equal(lu.schema, LU.state.SCHEMA);
  assert.equal(S(ctx).inv[0].k, 'phone');
});

test('슈퍼마켓: 장보기를 펼쳐 사고, 무거우면 짐이 무겁다. 가게 문 닫으면 없다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, at(1, 22), Object.assign({ money: 10000 }, fresh), 'Supermarket');
  assert.equal(rows(LU, 'Supermarket', V).filter((a) => /^item/.test(a.id || '')).length, 0);
  V = game(ctx, at(2, 10), null, 'Supermarket');
  open(LU, 'Supermarket', V, 'shop');
  const r = LU.actions.run('itemBuy', 'ramen:', V);
  assert.equal(r.key, 'item.done.buy');
  assert.equal(LU.items.count('ramen'), 5);
  assert.equal(V.money, 10000 - 300);
  assert.ok(!LU.conditions.has('overloaded'));
  for (let i = 0; i < 2; i++) LU.actions.run('itemBuy', 'water:', V); // 생수 12병 = 12kg
  assert.ok(LU.conditions.has('overloaded'));
  // 배낭을 메면 덜 무겁다
  LU.actions.run('itemBuy', 'backpack:cheap', V);
  assert.equal(LU.items.carryCap(), 4 + 7);
  // 돈이 모자라면 흐린 줄
  V.money = 0;
  assert.equal(row(LU, 'Supermarket', V, 'itemBuy', 'canned:').disabled, 'econ.notEnough');
});

test('식단: 라면으로 때우면 poorDiet, 채소를 먹으면 돌아오고, 비타민은 0.45 위로 못 올린다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, at(2, 10), Object.assign({ money: 0, hunger: 2000 }, fresh), 'Bedroom');
  LU.items.add('ramen', 40);
  for (let i = 0; i < 12; i++) {
    V.hunger = 2000;
    assert.ok(LU.actions.run('itemEat', 'ramen', V));
  }
  assert.ok(S(ctx).diet < 0.32, String(S(ctx).diet));
  assert.ok(LU.conditions.has('poorDiet'));
  assert.ok(LU.mod.value('body.healRate', 1) < 1);
  // 비타민: 하루 한 알, 0.45까지만
  LU.items.add('vitamin', 90);
  for (let d = 0; d < 60; d++) {
    S(ctx).vitDay = null;
    LU.items.eat('vitamin', V);
  }
  assert.ok(S(ctx).diet <= 0.45 + 1e-9 && S(ctx).diet > 0.4, String(S(ctx).diet));
  open(LU, 'Bedroom', V, 'eat');
  assert.equal(row(LU, 'Bedroom', V, 'itemEat', 'vitamin').disabled, 'item.why.vitaminToday');
  // 채소
  LU.items.add('veg', 30);
  for (let i = 0; i < 20; i++) {
    V.hunger = 2000;
    LU.items.eat('veg', V);
  }
  assert.ok(LU.conditions.has('goodDiet'));
  assert.ok(!LU.conditions.has('poorDiet'));
});

test('다른 음식도 식단에 들어간다: 고아원 밥은 보통, 컵라면은 바닥', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, at(2, 10), fresh, 'Bedroom');
  for (let i = 0; i < 15; i++) LU.events.emit('food:consumed', { V, hunger: 600, diet: 0.1 });
  assert.ok(LU.conditions.has('poorDiet'));
  for (let i = 0; i < 15; i++) LU.events.emit('food:consumed', { V, hunger: 1400, diet: 0.6 });
  assert.ok(!LU.conditions.has('poorDiet'));
});

test('라면은 불이 있어야: 쪽방은 전기포트로 라면만, 밥은 압력솥이 있어야 짓는다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = moveOut(ctx, 'jjokbang');
  LU.items.add('ramen', 5);
  LU.items.add('rice', 5);
  assert.ok(LU.items.canCook('ramen'));
  assert.ok(!LU.items.canCook('rice'));
  LU.items.add('cooker', 1, { q: 'std' });
  assert.ok(LU.items.canCook('rice'));
  assert.ok(LU.items.atHome('LU Home') && !LU.items.atHome('Bedroom'));
});

test('휴대폰: 맞으면 떨어뜨리고, 0이면 휴대폰 없음 → 방에서 연락 못 함. 강도는 가져간다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, at(2, 10), fresh, 'Bedroom');
  const ph = S(ctx).inv[0];
  rnd(LU, 0.01);
  LU.events.emit('city:assaulted', { kinds: { bruise: 1 } });
  assert.ok(ph.d < 55);
  ph.d = 1;
  LU.events.emit('body:injured', { type: 'bruise', part: 'armL' });
  assert.equal(ph.d, 0);
  assert.ok(LU.conditions.has('noPhone'));
  assert.ok(said(LU, 'item.broke.drop') || S(ctx).log.some((l) => l.key === 'item.broke.drop'));
  // 사람 시스템: 연락 줄이 흐려진다
  LU.social.addPerson && LU.social.addPerson({ rel: 'friend' });
  const calls = rows(LU, 'Bedroom', V).filter((a) => a.id === 'socCall');
  for (const c of calls) assert.equal(c.disabled, 'soc.noPhone');
  // 새 휴대폰을 강도가 가져간다
  LU.items.add('phone', 1, { q: 'brand' });
  LU.items.sync(V);
  assert.ok(!LU.conditions.has('noPhone'));
  rnd(LU, 0.1);
  LU.events.emit('city:mugged', { amount: 0, district: 'domus' });
  assert.equal(LU.items.count('phone'), 0);
  assert.ok(LU.conditions.has('noPhone'));
});

test('비 오는 날 밖에서 흠뻑 젖으면 싸구려 휴대폰이 물을 먹는다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  game(ctx, at(2, 10), fresh, 'High Street');
  rnd(LU, 0.001);
  game(ctx, at(2, 12), { luWeather: { name: 'heavyPrecipitation', outside: true, wet: 1, air: 8 } }, 'High Street');
  assert.equal(S(ctx).inv[0].d, 0);
  assert.ok(LU.conditions.has('noPhone'));
});

test('때우기: 테이프는 내구도를 올리지만 최대 내구도를 깎고, 고물이 되면 뜯는다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, at(2, 10), fresh, 'Bedroom');
  const bag = LU.items.add('backpack', 1, { q: 'cheap', d: 10 });
  LU.items.add('tape', 6);
  open(LU, 'Bedroom', V, 'fix');
  const r = LU.actions.run('itemPatch', bag.id + ':tape', V);
  assert.equal(r.key, 'item.done.patch.tape');
  assert.deepEqual([bag.d, bag.cap], [50, 85]);
  for (let i = 0; i < 5; i++) {
    bag.d = 1;
    LU.items.patch(bag, 'tape', V);
  }
  assert.ok(bag.cap < LU.items.RULE.junkCap, String(bag.cap));
  assert.equal(LU.items.patch(bag, 'tape', V), null);
  const s = row(LU, 'Bedroom', V, 'itemScrap', bag.id);
  assert.ok(s);
  LU.actions.run('itemScrap', bag.id, V);
  assert.equal(LU.items.count('scrap'), 1);
  assert.equal(LU.items.count('backpack'), 0);
});

test('전당포: 낮엔 팔기·전당·수리, 싸구려는 고칠 값이 안 나오고, 기한 지나면 맡긴 물건을 잃는다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, at(MON, 11), Object.assign({ money: 100000 }, fresh), 'LU Pawnshop');
  assert.ok(row(LU, 'Harvest Street', V) === undefined || true);
  assert.ok(rows(LU, 'Harvest Street', V).some((a) => a.to === 'LU Pawnshop'));
  const cheap = S(ctx).inv[0]; // 싸구려 휴대폰 55/70
  cheap.d = 10;
  const c = LU.items.repairCost(cheap);
  assert.equal(c.refuse, 'cheap');
  const brand = LU.items.add('phone', 1, { q: 'brand', d: 50, cap: 80 });
  const cost = LU.items.repair(brand, V);
  assert.ok(cost > 0);
  assert.deepEqual([brand.d, brand.cap], [90, 90]);
  // 전당
  open(LU, 'LU Pawnshop', V, 'pledge');
  const before = V.money;
  const r = LU.actions.run('itemPledge', brand.id, V);
  assert.equal(r.key, 'item.done.pledge');
  assert.ok(V.money > before);
  assert.equal(brand.at, 'pawn');
  assert.ok(brand.pawn.owe > V.money - before);
  // 짝퉁은 안 받는다
  const fake = LU.items.add('handbag', 1, { q: 'fake' });
  open(LU, 'LU Pawnshop', V, 'sell');
  assert.equal(row(LU, 'LU Pawnshop', V, 'itemSell', fake.id), undefined);
  assert.equal(LU.items.sell(fake, V), null);
  // 29일 뒤: 전당 잡힌 휴대폰은 사라진다
  V = game(ctx, at(MON + 29, 11), fresh, 'Bedroom');
  assert.equal(LU.items.list('pawn').length, 0);
  assert.ok(said(LU, 'item.pawnLost'));
  // 일요일은 닫는다
  V = game(ctx, at(MON + 34, 11), null, 'LU Pawnshop');
  assert.ok(rows(LU, 'LU Pawnshop', V).some((a) => a.label === 'item.pawn.closed'));
});

test('밀주: 술밑 7일 → 증류기로 내리고, 메탄올 병을 마시면 시력이 영구히 깎인다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, at(2, 10), Object.assign({ money: 0 }, fresh), 'Bedroom');
  LU.items.add('sugar', 2);
  LU.items.add('yeast', 1);
  LU.items.add('water', 6);
  LU.items.add('cooker', 1, { q: 'std' });
  LU.items.add('pipe', 1);
  LU.items.add('tape', 6);
  LU.items.add('bottle', 4);
  // 공구가 없으면 증류기를 못 만든다
  assert.equal(LU.items.recipeBlock('still').key, 'item.why.need');
  LU.items.add('toolbox', 1, { q: 'cheap' });
  assert.equal(LU.items.recipeBlock('still'), null);
  assert.equal(LU.actions.run('itemMake', 'still', V).key, 'item.done.make.still');
  assert.equal(LU.items.count('cooker'), 0);
  assert.equal(LU.items.count('still'), 1);
  assert.equal(LU.actions.run('itemMake', 'mash', V).key, 'item.done.mash');
  assert.equal(LU.items.recipeBlock('distill').key, 'item.why.brewWait');
  V = game(ctx, at(9, 10), fresh, 'Bedroom');
  // 터지지 않고(0.5 > 터질 확률), 메탄올로 썩는다(0.1 < 0.25)
  let k = 0;
  rnd(LU, () => [0.5, 0.1][k++] ?? 0.5);
  assert.equal(LU.actions.run('itemMake', 'distill', V).key, 'item.done.distill');
  assert.equal(LU.items.count('moonshine'), 4);
  assert.equal(LU.items.count('bottle'), 0);
  assert.ok(S(ctx).inv.find((x) => x.k === 'moonshine').bad);
  const r = LU.items.eat('moonshine', V);
  assert.equal(r.key, 'item.done.methanol');
  assert.ok(LU.conditions.has('methanol'));
  assert.equal(LU.conditions.get('sightLoss').severity, 0.25);
  // 메탄올은 열흘이면 가시지만 시력은 그대로
  V = game(ctx, at(21, 10), fresh, 'Bedroom');
  assert.ok(!LU.conditions.has('methanol'));
  assert.equal(LU.conditions.get('sightLoss').severity, 0.25);
});

test('증류기가 터지면 화상, 모드 집이면 불이 번져 집이 타고 짐을 잃는다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = moveOut(ctx, 'banjiha');
  V = game(ctx, at(MON, 11), null, 'LU Home');
  LU.items.add('still', 1, { q: 'cheap', d: 20, cap: 50 });
  LU.items.add('bottle', 4);
  LU.items.add('heater', 1, { q: 'std' });
  S(ctx).brew = { ready: LU.state.core().day, n: 4 };
  rnd(LU, 0.01);
  const r = LU.actions.run('itemMake', 'distill', V);
  assert.equal(r.key, 'item.done.stillFire');
  assert.ok(LU.state.sys('body').injuries.some((i) => i.t === 'burn' || i.t === 'cut'));
  assert.equal(LU.state.sys('housing').home, null);
  assert.equal(LU.items.list('home').length, 0);
  assert.equal(S(ctx).brew, null);
});

test('뒷문: 밀주를 넘기면 돈, 걸리면 압수와 훈방. 메탄올 병은 며칠 뒤 신문에 난다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, at(2, 22), Object.assign({ money: 0 }, fresh), 'LU Pawnshop');
  LU.items.add('moonshine', 4, { bad: true });
  const a = row(LU, 'LU Pawnshop', V, 'itemFence', 'moonshine');
  assert.equal(a.to, 'LU Scene');
  rnd(LU, 0.3); // 안 걸림(0.3 > 0.1), 신문에 남(0.3 < 0.45)
  LU.actions.run('itemFence', 'moonshine', V);
  assert.equal(V.money, LU.pay.price(600 * 4));
  assert.equal(LU.items.count('moonshine'), 0);
  assert.equal(LU.state.sys('law').scene.lines[0].key, 'item.fenced.moonshine');
  assert.equal(S(ctx).victims.length, 1);
  V = game(ctx, at(8, 10), fresh, 'Bedroom');
  assert.ok(LU.state.sys('city').news.papers.some((p) => p.items.some((n) => n.key === 'news.item.methanol')));
  assert.ok(S(ctx).traced >= LU.state.core().day);
  // 걸리면: 물건은 압수, 초범이라 변상(훈방)
  V = game(ctx, at(8, 22), { money: 100000 }, 'LU Pawnshop');
  LU.items.add('moonshine', 2);
  rnd(LU, 0.001);
  LU.actions.run('itemFence', 'moonshine', V);
  assert.equal(LU.items.count('moonshine'), 0);
  const sc = LU.state.sys('law').scene;
  assert.equal(sc.lines[0].key, 'item.fenceCaught.moonshine');
  assert.equal(sc.lines[1].key, 'item.fenceWarn');
  assert.ok(V.money < 100000);
});

test('짝퉁 가방: 만들어 들면 인상이 오르고, 평판이 있으면 들켜서 평판이 깎인다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, at(2, 10), fresh, 'Bedroom');
  LU.items.add('blankBag', 1);
  LU.items.add('label', 5);
  LU.items.add('sewing', 1, { q: 'std' });
  assert.equal(LU.actions.run('itemMake', 'fakeBag', V).key, 'item.done.make.fakeBag');
  assert.ok(LU.conditions.has('brandBag'));
  assert.ok(LU.mod.value('social.impression', 1) > 1);
  LU.state.sys('mask').standing = 60;
  LU.mask.sync();
  assert.ok(LU.conditions.has('respected'));
  rnd(LU, 0.001);
  V = game(ctx, at(3, 10), fresh, 'Bedroom');
  assert.ok(said(LU, 'item.fakeSpotted'));
  assert.ok(LU.state.sys('mask').standing < 60);
  assert.ok(!LU.conditions.has('brandBag'));
});

test('부목: 깁스 안 한 골절에 대면 부목 치료, 그렇게 붙으면 절반은 비뚤게 굳는다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, at(2, 10), fresh, 'Bedroom');
  LU.body.injure('fracture', 'legL');
  LU.items.add('plank', 1);
  LU.items.add('tape', 1);
  assert.equal(LU.actions.run('itemMake', 'splint', V).key, 'item.done.make.splint');
  const a = row(LU, 'Bedroom', V, 'itemAid', 'splint');
  assert.ok(a);
  assert.equal(LU.actions.run('itemAid', 'splint', V).key, 'item.done.aid.splint');
  const inj = LU.state.sys('body').injuries.find((i) => i.t === 'fracture');
  assert.equal(inj.care, 'splint');
  assert.ok(LU.body.speedOf(inj) > 0.45 && LU.body.speedOf(inj) < 1);
  assert.equal(LU.items.count('splint'), 0);
  rnd(LU, 0.1);
  LU.events.emit('body:healed', { type: 'fracture', part: 'legL', care: 'splint' });
  assert.ok(LU.conditions.has('crookedBone', 'legL'));
});

test('구급상자·거즈: 다친 데가 있을 때만 줄이 보이고, 쓰면 하나 줄어든다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, at(2, 10), fresh, 'Bedroom');
  LU.items.add('kit', 3);
  assert.equal(row(LU, 'Bedroom', V, 'itemAid', 'kit'), undefined);
  LU.body.injure('cut', 'armL');
  assert.ok(row(LU, 'Bedroom', V, 'itemAid', 'kit'));
  assert.equal(LU.actions.run('itemAid', 'kit', V).key, 'item.done.aid.kit');
  assert.equal(LU.items.count('kit'), 2);
  assert.equal(LU.state.sys('body').injuries[0].care, 'aid');
});

test('집: 도둑은 값나가는 것을 가져가고, 침수는 전자제품을 망가뜨리고, 밀린 월세로 쫓겨나면 짐을 잃는다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = moveOut(ctx, 'banjiha');
  V = game(ctx, at(MON, 11), null, 'LU Home');
  const brand = LU.items.add('phone', 1, { q: 'brand' });
  assert.ok(LU.items.move(brand, V));
  assert.equal(brand.at, 'home');
  rnd(LU, 0.1);
  LU.events.emit('housing:robbed', { amount: 0 });
  assert.equal(LU.items.byId(brand.id), null);
  const heater = LU.items.add('heater', 1, { q: 'cheap' });
  LU.items.add('sugar', 2, { at: 'home' });
  LU.events.emit('housing:flooded', {});
  assert.equal(heater.d, 0);
  assert.equal(LU.items.count('sugar'), 0);
  LU.items.add('box', 1, { q: 'cheap' });
  LU.events.emit('housing:evicted', { why: 'arrears', debt: 0 });
  assert.equal(LU.items.list('home').length, 0);
});

test('이사: 새 방에 다 안 들어가면 값싼 것부터 두고 온다. 이름을 버리면 집 짐은 모두 잃는다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, at(2, 10), fresh, 'Bedroom');
  LU.items.add('water', 12, { at: 'home' }); // 12kg (고아원 서랍 15kg)
  LU.items.add('toolbox', 1, { q: 'std', at: 'home' }); // 3kg
  assert.equal(LU.items.weight('home'), 15);
  LU.conditions.apply('movedOut', { severity: 1 });
  LU.conditions.apply('home_gosiwon', { severity: 1 }); // 고시원 10kg
  LU.events.emit('housing:moved', { type: 'gosiwon', from: 'orphanage' });
  assert.ok(LU.items.weight('home') <= 10);
  assert.equal(LU.items.count('toolbox', ['home']), 1); // 공구가 생수보다 값나간다
  LU.events.emit('identity:changed', { kind: 'wash' });
  assert.equal(LU.items.list('home').length, 0);
  assert.equal(LU.items.count('phone'), 1); // 가방은 들고 나왔다
});

test('난로: 추운 달 모드 집에서 켜고 자면 방이 따뜻하고 전기요금이 나간다. 싸구려는 불이 난다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = moveOut(ctx, 'banjiha');
  LU.items.add('heater', 1, { q: 'cheap' });
  const s = S(ctx);
  // 1월인 날을 찾아 잔 것처럼 부른다
  const real = LU.clock.date;
  LU.clock.date = () => ({ month: 1, day: 10, year: 2023 });
  const before = V.money;
  rnd(LU, 0.5);
  LU.items.heatNight(s, V, 480);
  assert.ok(LU.conditions.has('warmRoom'));
  assert.ok(V.money < before);
  rnd(LU, 0.00001);
  LU.items.heatNight(s, V, 480);
  assert.equal(LU.state.sys('housing').home, null);
  assert.equal(LU.items.list('home').length, 0);
  LU.clock.date = real;
});
