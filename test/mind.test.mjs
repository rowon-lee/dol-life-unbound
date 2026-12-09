import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod as load, dol, quietPower, quietFriends } from './harness.mjs';

// 도시 권력 노선의 기분 보정치(긴축 등) 없이 본다
const loadMod = () => quietFriends(quietPower(load()));

const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));

function game(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), extra || {});
  ctx.LU.clock.tick(V);
  ctx.LU.events.emit('passage:end', V);
  return V;
}
const mind = (ctx) => ctx.LU.state.sys('mind');

test('기분은 목표를 향해 4시간 시간 상수로 움직이고, 몇 번에 나눠도 결과가 같다', () => {
  const run = (steps) => {
    const ctx = loadMod();
    ctx.LU.systems.survival.onTick = () => {};
    game(ctx, 0, { stress: 0, stressmax: 10000 });
    mind(ctx).mood = -50;
    for (let i = 1; i <= steps; i++) game(ctx, (4 * i) / steps);
    return mind(ctx).mood;
  };
  const one = run(1);
  // 목표 15, 4시간 뒤: 15 + (-50 - 15) / e
  assert.ok(Math.abs(one - (15 - 65 / Math.E)) < 0.2);
  assert.ok(Math.abs(run(4) - one) < 0.5);
});

test('굶주림·탈수·스트레스는 기분 목표를 끌어내리고, 까닭이 보인다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, 0, { hunger: 2000, thirst: 2000, stress: 4000, stressmax: 10000 });
  const t = LU.mind.target(V);
  // 15 - 25 - 25 - 14
  assert.equal(Math.round(t.value), -49);
  const keys = t.parts.map((p) => p.cond || p.key);
  assert.ok(keys.includes('starving') && keys.includes('dehydrated') && keys.includes('mood.why.stress'));
  // 하루 지나면 울적함 이상
  game(ctx, 24, { hunger: 2000, thirst: 2000 });
  assert.ok(mind(ctx).mood < -30);
  assert.ok(LU.conditions.has('gloomy') || LU.conditions.has('depressed'));
  assert.ok(LU.mod.value('mind.focus', 1) < 0.8);
  assert.ok(LU.panel.html(V).indexOf('굶주림') > 0);
});

test('날씨: 바깥은 그대로, 실내는 절반', () => {
  const { LU, State } = loadMod();
  const V = State.variables;
  V.luWeather = { name: 'thunderstorm', outside: true, air: 10, body: 37 };
  assert.equal(LU.mind.target(V).value, 15 - 8);
  V.luWeather = { name: 'thunderstorm', outside: false, air: 20, body: 37 };
  assert.equal(LU.mind.target(V).value, 15 - 4);
  V.luWeather = { name: 'clear', outside: true, air: 20, body: 37 };
  assert.equal(LU.mind.target(V).value, 15 + 6);
});

test('일이 남긴 기억: 해고는 며칠 동안 목표를 깎고, 기간이 지나면 사라진다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  ctx.LU.systems.survival.onTick = () => {};
  LU.body.RULE.fluPerHour = 0; // 그동안 감기에 걸리면 목표가 또 내려간다
  LU.city.RULE.eventsPerDay = 0; // 도시 사건(비리·살인 소식)도 기분을 깎는다
  for (const p of Object.values(LU.city.PHASES)) p.next = {};
  let V = game(ctx, 0, { stress: 0, stressmax: 10000 });
  LU.events.emit('job:fired', {});
  assert.equal(LU.mind.target(V).value, 15 - 25);
  V = game(ctx, 3 * 24);
  assert.ok(mind(ctx).mood < 0);
  V = game(ctx, 7 * 24);
  // 일주일 동안 아무와도 이야기하지 않아서 생긴 외로움은 빼고 본다(인간관계 시험에서 따로 본다)
  LU.social.contact(null);
  LU.state.sys('social').start = LU.clock.now();
  LU.social.sync(V);
  assert.equal(LU.mind.target(V).value, 15);
  same(mind(ctx).memories, []);
});

test('밥 먹기·씻기는 기분을 바로 조금 올린다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, 0, { hunger: 1500 });
  const m = mind(ctx).mood;
  LU.survival.eat(1400, V);
  assert.equal(mind(ctx).mood, m + 5);
  LU.survival.clean(300, V);
  assert.equal(mind(ctx).mood, m + 8);
});

test('기분 좋음은 스트레스를 조금씩 풀고, 우울은 스트레스를 쌓는다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, 0, { stress: 1000, stressmax: 10000, luWeather: { name: 'clear', air: 20, body: 37 } });
  LU.mind.remember('job:promoted', 60, 5);
  mind(ctx).mood = 90;
  LU.mind.refresh();
  assert.ok(LU.conditions.has('cheerful'));
  V = game(ctx, 2);
  assert.ok(V.stress < 1000);
  assert.ok(LU.mod.value('mind.focus', 1) > 1);

  const ctx2 = loadMod();
  let W = game(ctx2, 0, { stress: 1000, stressmax: 10000 });
  ctx2.LU.mind.remember('job:fired', -150, 5);
  ctx2.LU.state.sys('mind').mood = -90;
  ctx2.LU.mind.refresh();
  assert.ok(ctx2.LU.conditions.has('depressed'));
  W = game(ctx2, 2);
  assert.ok(W.stress > 1000);
});

test('사이드바 기분 줄과 밤사이 요약', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, 0, { stress: 0, stressmax: 10000 });
  const row = LU.panel.rows(V).find((r) => r.id === 'mood');
  same([row.label, row.desc], ['기분', '보통']);
  mind(ctx).mood = -70;
  const row2 = LU.panel.rows(V).find((r) => r.id === 'mood');
  same([row2.desc, row2.level], ['우울함', 5]);
  // 우울한 하루가 지나면 요약에 적힌다
  LU.mind.remember('job:fired', -150, 10);
  game(ctx, 18);
  const keys = LU.state.core().summary.lines.map((l) => l.key);
  assert.ok(keys.includes('mood.report.low'));
});
