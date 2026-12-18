import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol } from './harness.mjs';

// 시작일은 토요일 07:00. at(일, 시) = 시작일부터 며칠째 몇 시 (2일째 = 월요일)
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const CRIMES = ['assault', 'coercion', 'destruction', 'exposure', 'obstruction', 'prostitution', 'resisting', 'thievery', 'petty', 'trespassing'];
function crimeVars() {
  const c = {};
  for (const k of CRIMES) c[k] = { current: 0, history: 0, daily: 0, count: 0, countHistory: 0 };
  return c;
}
const fresh = { tiredness: 0, stress: 0, stressmax: 10000, hunger: 0, thirst: 0, hygiene: 0, pain: 0 };
const look = { haircolour: 'red', hairlength: 400, hairtype: 'loose', fringetype: 'straight' };

function game(ctx, hours, extra, passage) {
  const V = ctx.State.variables;
  ctx.State.passage = passage || 'Bedroom';
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  ctx.LU.events.emit('passage:end', V);
  return V;
}
/** 경찰만 보게: 도시 사건·권력·강도·감기·뒷골목 단속을 끄고, 경찰 난수는 시험이 정한다 */
function calm() {
  const ctx = loadMod();
  const { LU } = ctx;
  LU.systems.survival.onTick = () => {};
  LU.body.RULE.fluPerHour = 0;
  for (const k of Object.keys(LU.npc.LIFE)) if (typeof LU.npc.LIFE[k] === 'number') LU.npc.LIFE[k] = 0;
  LU.npc.LIFE.callAt = 1000;
  LU.city.RULE.eventsPerDay = 0;
  LU.city.RULE.mugRate = 0;
  for (const p of Object.values(LU.city.PHASES)) p.next = {};
  LU.power.RULE.off = true;
  LU.mask.RULE.breakAt = [];
  LU.crew.RULE.raid.base = 0;
  LU.crew.RULE.raid.per = 0;
  LU.crew.RULE.war.rate = 0;
  LU.police.rand = () => 0.99; // 기본: 아무 일도 안 일어난다
  return ctx;
}
function start(extra) {
  const ctx = calm();
  const V = game(ctx, at(2, 12), Object.assign({ money: 0, crime: crimeVars(), outside: 0, athletics: 0 }, look, extra || {}), 'Bedroom');
  return { ctx, LU: ctx.LU, V };
}
const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
const S = (ctx) => ctx.LU.state.sys('police');
const law = (ctx) => ctx.LU.state.sys('law');
const keys = (ctx) => (law(ctx).scene ? law(ctx).scene.lines.map((l) => l.key) : []);
const exitsTo = (ctx) => (law(ctx).scene ? law(ctx).scene.exits.map((x) => x.to) : []);
function seen(LU, ev) {
  const got = [];
  LU.events.on(ev, (e) => got.push(e || {}));
  return got;
}

test('원본 범죄 수치가 오른 만큼 주목이 쌓여 단계가 오르고, 새 범죄가 없으면 식고, 판결실을 거치면 0이 된다', () => {
  const { ctx, LU, V } = start();
  assert.equal(LU.police.level(), 0);
  V.crime.thievery.current += 600; // 주목 30
  game(ctx, at(2, 13), {}, 'Bedroom');
  assert.equal(Math.round(S(ctx).heat), 30);
  assert.equal(LU.police.level(), 2);
  assert.ok(LU.conditions.has('policeWanted'));
  assert.equal(LU.conditions.get('policeWanted').severity, 0.4);
  // 같은 수치로 다시 그려도 더 오르지 않는다
  game(ctx, at(2, 14), {}, 'Bedroom');
  assert.equal(Math.round(S(ctx).heat), 30);
  // 2단계는 5일 시간 상수로 식는다
  game(ctx, at(12, 14), {}, 'Bedroom');
  assert.ok(S(ctx).heat < 15, String(S(ctx).heat));
  LU.police.addHeat(40);
  game(ctx, at(12, 15), {}, 'Police Cell');
  assert.equal(S(ctx).heat, 0);
  assert.equal(LU.police.level(), 0);
  assert.ok(!LU.conditions.has('policeWanted'));
});

test('구인장 수배(wanted)가 있으면 주목이 45 밑으로 안 내려가고, 3단계가 되면 그때 머리로 수배 전단이 붙는다', () => {
  const { ctx, LU } = start();
  const news = seen(LU, 'news:item');
  LU.conditions.apply('wanted', { severity: 1, src: 'law' });
  LU.police.sync();
  assert.equal(S(ctx).heat, 45);
  assert.equal(LU.police.level(), 3);
  assert.equal(S(ctx).poster.look.colour, 'red');
  assert.ok(news.some((n) => n.key === 'news.police.poster'));
  game(ctx, at(40, 12), {}, 'Bedroom');
  assert.equal(S(ctx).heat, 45);
  // 머리를 바꾸면 덜 닮는다
  assert.equal(LU.police.likeness(ctx.State.variables), 1);
  const V = game(ctx, at(40, 13), { haircolour: 'black', hairlength: 900, hairtype: 'braid' }, 'Bedroom');
  assert.ok(LU.police.likeness(V) < 0.3);
});

test('거리에서 검문이 걸리면 다음 화면이 경찰 장면이 되고, 3단계까지는 뇌물을 고를 수 있다', () => {
  const { ctx, LU } = start({ money: 100000 });
  LU.police.addHeat(30);
  game(ctx, at(2, 15), { outside: 1 }, 'Barb Street');
  assert.equal(S(ctx).pend, null); // 시간이 흐른 만큼만 굴린다(처음 본 거리는 기준만 잡는다)
  LU.police.rand = () => 0;
  game(ctx, at(2, 15, 20), { outside: 1 }, 'Barb Street');
  assert.equal(S(ctx).pend.kind, 'stop');
  const V = ctx.State.variables;
  assert.equal(LU.police.takeover('Ocean Breeze', V, LU.actions.nowInfo(V)), 'stop');
  assert.equal(LU.police.takeover('LU Scene', V, LU.actions.nowInfo(V)), null);
  const opts = LU.police.options('stop', V).map((o) => o.arg);
  same(opts, ['comply', 'flee', 'bribe']);
  // 검문 뒤 3시간은 다시 안 막는다
  S(ctx).pend = null;
  game(ctx, at(2, 15, 40), { outside: 1 }, 'Barb Street');
  assert.equal(S(ctx).pend, null);
});

test('응하면 가방을 뒤진다: 밀주는 압수되고 초범이면 훈방, 2단계부터 현금이 많으면 반을 압수한다', () => {
  const { ctx, LU } = start({ money: 100000 });
  LU.police.addHeat(12);
  LU.items.add('moonshine', 3);
  S(ctx).pend = { kind: 'stop', at: LU.clock.now() };
  const out = LU.police.choose('comply', ctx.State.variables, 'Barb Street');
  assert.equal(out, 'warn');
  assert.equal(LU.items.count('moonshine', ['bag']), 0);
  assert.ok(keys(ctx).includes('police.found'));
  assert.ok(keys(ctx).includes('police.warn'));
  // 2단계, 가방은 깨끗, 현금 £1,000
  LU.police.addHeat(20);
  const V = game(ctx, at(2, 16), { money: 100000 }, 'Bedroom');
  S(ctx).pend = { kind: 'stop', at: LU.clock.now() };
  assert.equal(LU.police.choose('comply', V, 'Barb Street'), 'searched');
  assert.equal(V.money, 50000);
  assert.ok(keys(ctx).includes('police.cashTaken'));
  same(exitsTo(ctx), ['Barb Street']);
});

test('3단계부터는 전단과 닮은 만큼 알아보고 바로 판결실로, 머리를 바꿨으면 못 알아볼 수 있다', () => {
  const { ctx, LU } = start();
  LU.police.addHeat(50);
  S(ctx).pend = { kind: 'stop', at: LU.clock.now() };
  LU.police.rand = () => 0.9; // 닮음 1이면 0.95까지 알아본다
  assert.equal(LU.police.choose('comply', ctx.State.variables, 'Barb Street'), 'arrest');
  same(exitsTo(ctx), ['Police Cell']);
  const V = game(ctx, at(2, 14), { haircolour: 'black', hairlength: 900, hairtype: 'braid', fringetype: 'none' }, 'Bedroom');
  S(ctx).pend = { kind: 'stop', at: LU.clock.now() };
  assert.equal(LU.police.choose('comply', V, 'Barb Street'), 'searched');
  assert.ok(keys(ctx).includes('police.notRecognized'));
});

test('달아나기: 성공하면 주목 +15와 공무집행방해, 실패하면 맞고 판결실로', () => {
  const { ctx, LU } = start();
  const hurt = seen(LU, 'city:assaulted');
  LU.police.addHeat(30);
  const V = ctx.State.variables;
  const p = LU.police.fleeChance('stop', V);
  assert.ok(Math.abs(p - (0.5 - 0.14)) < 1e-9, String(p));
  assert.ok(LU.police.fleeChance('hospital', V) < p);
  S(ctx).pend = { kind: 'stop', at: LU.clock.now() };
  LU.police.rand = () => 0;
  assert.equal(LU.police.choose('flee', V, 'Barb Street'), 'fled');
  assert.equal(Math.round(S(ctx).heat), 45);
  assert.ok(V.crime.resisting.current > 0);
  assert.equal(hurt.length, 0);
  S(ctx).pend = { kind: 'stop', at: LU.clock.now() };
  LU.police.rand = () => 0.99;
  assert.equal(LU.police.choose('flee', V, 'Barb Street'), 'arrest');
  assert.equal(hurt.length, 1);
  same(exitsTo(ctx), ['Police Cell']);
});

test('뇌물: 경찰서장 노선이 뇌물이면 잘 받고, 안 받으면 돈을 잃고 뇌물 공여로 기소된다', () => {
  const { ctx, LU } = start({ money: 100000 });
  LU.police.addHeat(30);
  const V = ctx.State.variables;
  const base = LU.police.bribeOdds();
  LU.conditions.apply('pw_chief_bribe', { severity: 1, src: 'power' });
  assert.ok(LU.police.bribeOdds() > base);
  const price = LU.police.bribePrice();
  S(ctx).pend = { kind: 'stop', at: LU.clock.now() };
  LU.police.rand = () => 0.5;
  assert.equal(LU.police.choose('bribe', V, 'Barb Street'), 'bribed');
  assert.equal(V.money, 100000 - price);
  assert.equal(Math.round(S(ctx).heat), 20);
  LU.conditions.remove('pw_chief_bribe');
  LU.police.rand = () => 0.99;
  S(ctx).pend = { kind: 'stop', at: LU.clock.now() };
  const out = LU.police.choose('bribe', V, 'Barb Street');
  assert.equal(out, 'charged');
  assert.ok(law(ctx).cases.some((c) => c.why === 'bribery'));
  // 4단계부터는 뇌물이 안 통한다
  LU.police.addHeat(60);
  assert.ok(LU.police.level() >= 4);
  assert.ok(!LU.police.options('stop', V).some((o) => o.arg === 'bribe'));
});

test('잠복: 3단계부터 집 앞에 붙고, 집에 들어가면 그 자리에서 잡으러 온다', () => {
  const { ctx, LU } = start();
  LU.police.addHeat(50);
  LU.police.rand = () => 0;
  let V = game(ctx, at(3, 12), {}, 'Ocean Breeze');
  assert.ok(S(ctx).stake);
  LU.police.rand = () => 0.99;
  assert.equal(LU.police.takeover('Ocean Breeze', V, LU.actions.nowInfo(V)), null);
  assert.equal(LU.police.takeover('Bedroom', V, LU.actions.nowInfo(V)), 'stake');
  LU.police.begin('stake');
  assert.equal(LU.police.choose('comply', V, 'Bedroom'), 'arrest');
  assert.equal(S(ctx).stake, null);
  V = game(ctx, at(3, 13), {}, 'Police Cell');
  assert.equal(LU.police.level(), 0);
});

test('3단계면 입원한 병상으로 경찰이 오고, 5단계면 현상금이 걸려 밤거리에서 사냥꾼이 덮친다', () => {
  const { ctx, LU } = start();
  const news = seen(LU, 'news:item');
  LU.police.addHeat(50);
  LU.events.emit('med:hospitalized', {});
  const V = ctx.State.variables;
  assert.equal(LU.police.takeover('Hospital Bed', V, LU.actions.nowInfo(V)), null);
  assert.equal(LU.police.takeover('Hospital Foyer', V, LU.actions.nowInfo(V)), 'hospital');
  same(LU.police.options('hospital', V).map((o) => o.arg), ['comply', 'flee']);
  S(ctx).pend = null;
  LU.police.addHeat(45);
  assert.equal(LU.police.level(), 5);
  assert.ok(S(ctx).bounty > 0);
  assert.ok(news.some((n) => n.key === 'news.police.bounty'));
  game(ctx, at(2, 22), { outside: 1 }, 'Barb Street');
  LU.police.rand = () => 0;
  game(ctx, at(2, 22, 20), { outside: 1 }, 'Barb Street');
  assert.equal(S(ctx).pend.kind, 'bounty');
});

test('3단계면 모드 범죄에 잡혀도 훈방 없이 바로 판결실로 간다', () => {
  const { ctx, LU } = start({ money: 100000 });
  LU.police.addHeat(50);
  const rnd = LU.rng.random;
  LU.rng.random = () => 0;
  let r;
  try {
    r = LU.law.offense({ base: 0.5, price: 400, pts: 30, caughtPts: 120, why: 'theft', okKey: 'law.steal.ok.painkiller', caughtKey: 'law.steal.caught.painkiller', back: 'Hospital Foyer' }, ctx.State.variables);
  } finally {
    LU.rng.random = rnd;
  }
  assert.equal(r.caught, true);
  assert.equal(r.out, 'arrest');
  // 2단계면 아직 처음 잡힌 사람은 훈방이다
  const b = calm();
  const W = game(b, at(2, 12), { money: 100000, crime: crimeVars(), outside: 0 }, 'Bedroom');
  b.LU.police.addHeat(30);
  b.LU.rng.random = () => 0;
  const r2 = b.LU.law.offense({ base: 0.5, price: 400, pts: 30, caughtPts: 120, why: 'theft', okKey: 'law.steal.ok.painkiller', caughtKey: 'law.steal.caught.painkiller', back: 'Hospital Foyer' }, W);
  assert.equal(r2.out, 'warn');
});

test('자수는 경찰서에서, 식구는 은신처에서 숨는다. 이름을 바꾸면 주목이 줄고 전단이 떨어진다', () => {
  const { ctx, LU } = start({ money: 100000 });
  LU.police.addHeat(50);
  let V = game(ctx, at(2, 13), {}, 'Police Station');
  const sur = LU.actions.available('Police Station', V).find((a) => a.id === 'policeSurrender');
  assert.equal(sur.to, 'Police Cell');
  assert.ok(!LU.actions.available('LU Den', V).some((a) => a.id === 'policeHide'));
  LU.conditions.apply('crewMember', { severity: 0.25, src: 'crew' });
  V = game(ctx, at(2, 20), {}, 'LU Den');
  const hide = LU.actions.available('LU Den', V).find((a) => a.id === 'policeHide');
  assert.ok(hide && !hide.disabled);
  const before = S(ctx).heat;
  LU.actions.run('policeHide', null, V);
  assert.ok(Math.abs(S(ctx).heat - before * 0.6) < 0.01);
  assert.ok(V.money < 100000);
  LU.police.addHeat(30);
  assert.ok(S(ctx).poster);
  LU.events.emit('identity:changed', { kind: 'wash' });
  assert.equal(S(ctx).poster, null);
});

test('경찰 난수는 자기 씨앗으로 굴려 다른 시스템의 난수 순서를 안 건드린다', () => {
  const { ctx, LU } = start();
  LU.police.rand = null;
  LU.police.addHeat(50);
  const core = LU.state.core().rng;
  S(ctx).pend = { kind: 'stop', at: LU.clock.now() };
  LU.police.choose('comply', ctx.State.variables, 'Barb Street'); // 알아보는지 굴린다
  assert.equal(LU.state.core().rng, core);
  assert.ok(S(ctx).rng != null);
});

test('예전 세이브(스키마 25)에도 경찰 칸이 생긴다', () => {
  const ctx = loadMod();
  ctx.State.variables.lu = { schema: 25, core: { lang: 'ko' }, sys: {}, conds: [] };
  ctx.LU.state.ensure();
  assert.equal(ctx.State.variables.lu.schema, ctx.LU.state.SCHEMA);
  assert.equal(ctx.LU.state.sys('police').heat, 0);
});

test('응하면 몸도 뒤진다: 등록 없는 무기 개조는 훈방 없이 불법 개조로 기소된다', () => {
  const { ctx, LU } = start({ money: 5000000 });
  LU.police.addHeat(12);
  LU.conditions.apply('graduate', { severity: 1, src: 'education' });
  assert.ok(LU.cyber.install('arm', { src: 'black' }, ctx.State.variables));
  S(ctx).pend = { kind: 'stop', at: LU.clock.now() };
  const out = LU.police.choose('comply', ctx.State.variables, 'Barb Street');
  assert.notEqual(out, 'warn');
  assert.ok(keys(ctx).includes('police.found'));
  assert.ok(LU.state.sys('law').cases.some((c) => c.type === 'criminal' && c.why === 'cyber_illegal'), out);
});
