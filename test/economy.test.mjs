import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol } from './harness.mjs';
// 사람 동작(socPerson 등)은 인간관계 시험에서 따로 본다
const modActs = (LU, ...a) => LU.actions.available(...a).filter((x) => !/^(soc|law)/.test(x.id || ''));

const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));

function game(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), extra || {});
  return V;
}

test('돈 표시는 원본 formatMoney 모양과 같다', () => {
  const { LU } = loadMod();
  same([0, 5, 500, 1250, 999999, 1234567, -300].map(LU.game.money), ['£0', '£0.05', '£5', '£12.50', '£9,999.99', '£12,345', '-£3']);
});

test('원본이 바꾼 돈(일자리·집세)도 장부에 적고, 자정 정산 때 어제 장부를 알린다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, 0, { money: 1000 });
  LU.clock.tick(V); // 기준
  V = game(ctx, 1);
  LU.clock.tick(V); // 첫 틱: 지갑 기준
  V = game(ctx, 2, { money: 4000 }); // 일해서 £30
  LU.clock.tick(V);
  V = game(ctx, 4, { money: 3500 }); // £5 씀
  LU.clock.tick(V);
  const s = LU.state.sys('economy');
  same(s.today, { in: 3000, out: 500 });
  V = game(ctx, 18); // 다음 날 01:00
  LU.clock.tick(V);
  const line = LU.state.core().summary.lines.find((l) => l.key === 'econ.ledger');
  same(line.vars, { in: '£30', out: '£5' });
  same(s.today, { in: 0, out: 0 });
});

test('물가는 시드 난수로 오르고, 같은 시드면 같은 결과, 1년이면 평균 3% 안팎', () => {
  const run = () => {
    const ctx = loadMod();
    ctx.LU.state.core().rng = 42;
    // 도시의 경기·사건은 끈다(물가 자체의 흔들림만 본다)
    ctx.LU.city.RULE.eventsPerDay = 0;
    for (const p of Object.values(ctx.LU.city.PHASES)) p.next = {};
    let V = game(ctx, 0);
    ctx.LU.clock.tick(V);
    V = game(ctx, 24 * 365);
    ctx.LU.clock.tick(V);
    return ctx.LU.state.sys('economy').cpi;
  };
  const a = run();
  assert.equal(a, run());
  assert.ok(a > 0.97 && a < 1.09, String(a));
});

test('물가가 1% 넘게 바뀌면 요약에 알린다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  LU.state.core().rng = 7; // 시드 고정: 매번 같은 결과
  let V = game(ctx, 0);
  LU.clock.tick(V);
  V = game(ctx, 24 * 730); // 2년: 평균 6% 오름, 흔들림(약 2%)보다 훨씬 크다
  LU.clock.tick(V);
  const keys = LU.state.core().summary.lines.map((l) => l.key);
  assert.ok(keys.includes('econ.pricesUp') || keys.includes('econ.pricesDown'), keys.join());
});

test('카페: 영업 시간에만, 돈이 모자라면 링크 대신 안내, 사 먹으면 돈이 줄고 배가 찬다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, 5, { money: 1000, hunger: 1500, thirst: 800, tiredness: 500 }); // 12:00
  LU.clock.tick(V);
  let acts = modActs(LU, 'Ocean Breeze', V);
  same(acts.map((a) => a.id), ['cafeMeal', 'cafeCoffee', 'cafeBun']);
  assert.ok(acts.every((a) => !a.disabled));
  const r = LU.actions.run('cafeMeal', null, V);
  same(r, { key: 'act.done.cafeMeal', vars: { price: '£9' } });
  assert.equal(V.money, 100);
  assert.equal(V.hunger, 200);
  assert.equal(V.thirst, 400);
  acts = modActs(LU, 'Ocean Breeze', V);
  assert.ok(acts.every((a) => a.disabled === 'econ.notEnough'));
  assert.equal(LU.actions.run('cafeCoffee', null, V), null);
  assert.equal(V.money, 100);
  // 산 돈은 장부에 한 번만
  V = game(ctx, 5.5);
  LU.clock.tick(V);
  assert.equal(LU.state.sys('economy').today.out, 900);
  // 커피는 피로를 조금 덜어 준다
  V.money = 1000;
  LU.actions.run('cafeCoffee', null, V);
  assert.equal(V.tiredness, 400);
});

test('카페: 밤에는 문을 닫는다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, 14, { money: 5000 }); // 21:00
  LU.clock.tick(V);
  same(modActs(LU, 'Ocean Breeze', V), []);
  assert.equal(LU.actions.run('cafeBun', null, V), null);
});

test('값은 물가를 곱해 10펜스 단위로', () => {
  const { LU } = loadMod();
  LU.state.sys('economy').cpi = 1.234;
  assert.equal(LU.economy.price(900), 1110);
});
