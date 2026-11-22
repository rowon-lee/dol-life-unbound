import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod as load, dol, quietCity, quietMask } from './harness.mjs';

const loadMod = () => quietMask(quietCity(load()));
// 시작일은 토요일 07:00. at(일, 시) = 시작일부터 며칠째 몇 시
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 10000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, money: 100000 };

/** 시간을 흘린다. extra는 흐르기 전과 뒤에 둘 다 맞춘다(그동안 굶주림이 쌓여 시험이 흐려지지 않게) */
function game(ctx, hours, extra, passage) {
  const V = ctx.State.variables;
  if (passage !== undefined) ctx.State.passage = passage;
  Object.assign(V, dol(hours, V.sleepStat || 0), extra || {});
  ctx.LU.clock.tick(V);
  if (extra) {
    Object.assign(V, extra);
    ctx.LU.survival.refresh(V);
  }
  return V;
}
const U = (ctx) => ctx.LU.state.sys('undying');
const wolf = (build) => ({ wolfgirl: 6, wolfbuild: build });

/** 하루씩 넘기며 기분·배고픔은 멀쩡하게 둔다 */
function days(ctx, from, n, extra) {
  let V;
  for (let d = from + 1; d <= from + n; d++) V = game(ctx, at(d, 10), Object.assign({}, fresh, extra || {}), 'Bedroom');
  return V;
}

/** 바로 죽지 않는 몸으로 */
function undying(ctx, wear) {
  if (!wear) ctx.LU.undying.RULE.wearPerYear = 0; // 닳음은 따로 본다
  game(ctx, at(2, 10), fresh, 'Bedroom');
  ctx.LU.undying.gain();
  return U(ctx);
}

test('넘침: 끝 단계에서 쌓임이 선(완성 + 20)을 넘은 만큼만. 끝이 아니면 아무리 쌓여도 없다', () => {
  const { LU } = loadMod();
  assert.deepEqual(JSON.parse(JSON.stringify(LU.undying.overflow(wolf(50)))), []);
  assert.equal(LU.undying.overflow(wolf(100))[0].over, 1);
  assert.equal(LU.undying.overflow(wolf(75))[0].over, 0.5);
  assert.equal(LU.undying.overflow({ wolfgirl: 5, wolfbuild: 100 }).length, 0);
  // 천사는 50에서 끝이라 선이 70
  assert.equal(LU.undying.overflow({ angel: 6, angelbuild: 85 })[0].over, 0.5);
  // 둘이 겹치면 합 × 1.5
  const one = LU.undying.driftRate(wolf(100));
  const two = LU.undying.driftRate(Object.assign(wolf(100), { demon: 6, demonbuild: 100 }));
  assert.equal(one, 1.5);
  assert.equal(two, 4.5);
});

test('변이가 쌓이면 돌아오지 않는 몸 → 되돌릴 수 없는 선 → 죽지 않는 몸. 선을 넘으면 변신을 멈춰도 줄지 않는다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  game(ctx, at(1, 10), fresh, 'Bedroom');
  days(ctx, 1, 20, wolf(100));
  assert.ok(U(ctx).drift >= 25 && U(ctx).drift < 60, String(U(ctx).drift));
  assert.ok(LU.conditions.has('tfDrift'));
  const row = LU.panel.rows(ctx.State.variables).find((r) => r.id === 'undying');
  assert.equal(row.label, LU.t('undying.driftLabel'));
  assert.ok(LU.state.core().history.some((h) => h.lines.some((l) => l.key === 'undying.report.stage1')));
  days(ctx, 21, 22, wolf(100));
  assert.ok(U(ctx).locked, String(U(ctx).drift));
  const held = U(ctx).drift;
  // 변신을 내려놓아도 선 위에서는 그대로
  days(ctx, 43, 30, { wolfgirl: 0, wolfbuild: 0 });
  assert.equal(U(ctx).drift, held);
  assert.ok(LU.panel.html(ctx.State.variables).indexOf(LU.t('undying.lockedIdle')) > 0);
  days(ctx, 73, 30, wolf(100));
  assert.ok(U(ctx).undying);
  assert.ok(LU.conditions.has('undying'));
  assert.ok(!LU.conditions.has('tfDrift'));
  assert.ok(LU.state.core().history.some((h) => h.lines.some((l) => l.key === 'undying.report.gained')));
  // 죽지 않는 몸은 변신이 풀려도 남는다
  days(ctx, 103, 5, { wolfgirl: 0, wolfbuild: 0 });
  assert.ok(LU.conditions.has('undying'));
});

test('선 아래의 변이는 넘침이 없으면 천천히 빠진다', () => {
  const ctx = loadMod();
  game(ctx, at(1, 10), fresh, 'Bedroom');
  days(ctx, 1, 10, wolf(100));
  const peak = U(ctx).drift;
  assert.ok(peak > 10 && peak < 60);
  days(ctx, 11, 40, { wolfgirl: 6, wolfbuild: 30 });
  assert.ok(U(ctx).drift < peak / 2, String(U(ctx).drift));
});

test('빨리감기: 한 번에 60일이 지나도 하루씩 넘긴 것과 같은 자리에 닿는다', () => {
  const a = loadMod();
  game(a, at(1, 10), Object.assign({}, fresh, wolf(100)), 'Bedroom');
  game(a, at(61, 10), Object.assign({}, fresh, wolf(100)), 'Bedroom');
  const b = loadMod();
  game(b, at(1, 10), fresh, 'Bedroom');
  days(b, 1, 60, wolf(100));
  assert.ok(Math.abs(U(a).drift - U(b).drift) < 1.6, U(a).drift + ' / ' + U(b).drift);
});

test('기절해 병원에 실려 오면 죽었다 깬 것으로 친다: 심장·뇌·폐 손상과 병원 기록. 죽지 않는 몸이 아니면 아무 일 없다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, at(2, 10), fresh, 'Bedroom');
  LU.med.onPassage(V, 'Hospital Bed');
  assert.equal(U(ctx).deaths, 0);
  LU.undying.RULE.wearPerYear = 0; // 닳음은 따로 본다
  const s = undying(ctx);
  V = game(ctx, at(3, 10), fresh, 'Hospital Bed');
  LU.med.onPassage(V, 'Hospital Bed');
  assert.equal(s.deaths, 1);
  assert.equal(s.records, 1);
  const hurt = Object.keys(s.dmg).filter((p) => s.dmg[p] > 0);
  assert.ok(hurt.length >= 1 && hurt.every((p) => ['heart', 'brain', 'lung'].indexOf(p) >= 0), hurt.join());
  for (const p of hurt) assert.ok(LU.conditions.has('scar_' + p));
  assert.ok(s.fresh.some((n) => n.key === 'undying.revive.hospital'));
  // 요약 줄은 상한 부위 이름을 직접 적는다
  const line = s.log.find((x) => x.key === 'undying.report.revived.hospital');
  assert.equal(line.vars.parts, hurt.map((p) => LU.t('undying.part.' + p)).join('·'));
  const h = s.fresh.find((n) => /^undying\.hurt\./.test(n.key));
  assert.equal(h.vars.pct, Math.round((1 - s.dmg[hurt[0]]) * 100));
  assert.ok(LU.state.sys('mind').memories.length > 0);
  // 손상은 저절로 낫지 않는다
  const before = JSON.stringify(s.dmg);
  days(ctx, 3, 30);
  for (const p of hurt) assert.ok(s.dmg[p] >= JSON.parse(before)[p]);
});

test('굶어 죽었어야 할 만큼 굶으면 깨어나면서 위장·간·심장이 상한다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const s = undying(ctx);
  const starve = Object.assign({}, fresh, { hunger: 2000 });
  for (let h = 1; h <= 100; h++) game(ctx, at(2, 10) + h, starve, 'Bedroom');
  assert.ok(LU.conditions.has('starving'));
  assert.equal(s.deaths, 1);
  assert.ok(Object.keys(s.dmg).every((p) => ['gut', 'liver', 'heart'].indexOf(p) >= 0));
});

test('체온이 오래 떨어져 있으면 얼어 죽었다가 깨어난다', () => {
  const ctx = loadMod();
  const s = undying(ctx);
  for (let m = 10; m <= 70; m += 10) game(ctx, at(2, 10, m), Object.assign({}, fresh, { luWeather: { name: 'storm', air: -10, body: 33.8 } }), 'Bedroom');
  assert.equal(s.deaths, 1);
  assert.ok(Object.keys(s.dmg).every((p) => ['hand', 'nerve', 'ear'].indexOf(p) >= 0));
});

test('패혈증이 끝까지 가면 다시 깨어나고, 의료가 패혈증을 지운다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const s = undying(ctx);
  const x = LU.med.fall('sepsis', { sev: 1, dx: true });
  x.sev = 1;
  LU.med.sync();
  assert.ok(LU.conditions.get('sepsis').severity >= 0.95);
  days(ctx, 2, 1);
  assert.equal(s.deaths, 1);
  assert.ok(!LU.conditions.has('sepsis'));
  assert.ok(Object.keys(s.dmg).every((p) => ['kidney', 'liver', 'brain'].indexOf(p) >= 0));
});

test('골절은 너무 빨리 붙어서 비틀린다. 맞으면 안쪽이, 발작하면 신경이 틀어진다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const s = undying(ctx);
  LU.events.emit('body:healed', { type: 'fracture', part: 'legL', care: 'none' });
  assert.ok(s.dmg.knee >= 0.1);
  const k = s.dmg.knee;
  LU.events.emit('body:healed', { type: 'fracture', part: 'legR', care: 'cast' });
  assert.ok(s.dmg.knee - k <= 0.125 + 1e-9);
  LU.events.emit('city:assaulted', { kinds: ['bruise'] });
  LU.events.emit('mask:collapse', { kind: 'seizure', where: 'work' });
  assert.ok((s.dmg.brain || 0) + (s.dmg.nerve || 0) > 0);
  assert.equal(s.deaths, 0);
  // 죽지 않는 몸은 상처가 빨리 아물고 감기는 덜 걸린다
  assert.equal(LU.mod.value('body.healRate', 1) > 2, true);
});

test('기능을 잃은 부위에는 더 쌓이지 않고 같은 후보 안의 다른 곳으로 번진다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const s = undying(ctx);
  s.dmg.heart = 1;
  s.dmg.brain = 1;
  const out = LU.undying.damage(['heart', 'brain', 'lung'], [0.2, 0.2], 2);
  assert.equal(out.length, 1);
  assert.equal(out[0].part, 'lung');
  assert.equal(s.dmg.heart, 1);
});

test('겉은 늙지 않아도 속은 닳는다: 1년을 한 번에 넘겨도 몇 군데 조금씩', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  undying(ctx, true);
  const worn = [];
  LU.events.on('undying:wounded', (e) => e.why === 'wear' && worn.push(...e.parts));
  game(ctx, at(2 + 365, 10), fresh, 'Bedroom');
  assert.ok(worn.length >= 1 && worn.length <= 4, worn.join());
  assert.ok(worn.every((p) => LU.undying.WOUND.wear.parts.indexOf(p) >= 0));
  assert.ok(LU.state.core().summary.lines.some((l) => l.key === 'undying.report.wear'));
});

test('손상은 보정치와 가면의 티로 이어진다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const s = undying(ctx);
  const V = ctx.State.variables;
  const base = LU.mask.rawTells(V);
  s.dmg.nerve = 0.8;
  s.dmg.spine = 0.6;
  s.dmg.liver = 0.6;
  LU.undying.sync();
  const R = LU.mask.rawTells(V);
  assert.ok(R.tremor >= 0.8 && R.tremor > base.tremor);
  assert.ok(R.pain >= 0.42 - 1e-9);
  assert.ok(R.smell >= 0.3 - 1e-9);
  assert.ok(LU.mod.value('body.labour', 1) < 0.8);
  assert.ok(LU.mod.value('body.workPerf', 1) < 0.85);
  // 생활 창: 부위·단계·설명
  const h = LU.panel.html(V);
  assert.ok(h.indexOf(LU.t('undying.part.nerve') + ' · ' + LU.t('undying.lv.3')) > 0);
  assert.ok(h.indexOf(LU.t('undying.partText.spine')) > 0);
  const row = LU.panel.rows(V).find((r) => r.id === 'undying');
  assert.equal(row.label, LU.t('undying.label'));
  assert.ok(row.level >= 5);
});

test('병원 기록이 쌓이면 신문에 난다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const s = undying(ctx);
  const seen = [];
  LU.events.on('news:item', (e) => seen.push(e.key));
  for (let i = 0; i < 3; i++) {
    const V = game(ctx, at(3 + i, 10), fresh, 'Hospital Bed');
    LU.med.onPassage(V, 'Hospital Bed');
  }
  assert.equal(s.records, 3);
  assert.ok(seen.indexOf('news.undying.hospital') >= 0);
});

test('타락천사는 원본이 끝 단계(4)에서 쌓임을 멈추므로, 끝 단계로 지낸 날수로 넘침을 센다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const fallen = { fallenangel: 4, fallenbuild: 30 };
  game(ctx, at(1, 10), fresh, 'Bedroom');
  assert.equal(LU.undying.overflow(fallen).length, 0);
  // 20일까지는 넘침이 없다
  days(ctx, 1, 20, fallen);
  assert.equal(U(ctx).fallenDays, 20);
  assert.equal(U(ctx).drift, 0);
  // 그 뒤 50일에 걸쳐 넘침이 1까지 오른다
  days(ctx, 21, 25, fallen);
  assert.equal(LU.undying.overflow(fallen)[0].over, 0.5);
  assert.ok(U(ctx).drift > 5, String(U(ctx).drift));
  days(ctx, 46, 25, fallen);
  assert.equal(LU.undying.overflow(fallen)[0].over, 1);
  // 결국 죽지 않는 몸에 닿는다
  days(ctx, 71, 60, fallen);
  assert.ok(U(ctx).undying, String(U(ctx).drift));
  // 악마로 추락하면(원본 fallenDescend: 타락천사 1) 날수가 처음부터
  game(ctx, at(132, 10), Object.assign({}, fresh, { fallenangel: 1 }), 'Bedroom');
  assert.equal(U(ctx).fallenDays, 0);
});

test('예전 세이브(스키마 11)에도 죽지 않는 몸 칸이 생긴다', () => {
  const ctx = loadMod();
  const { LU, State } = ctx;
  const lu = State.variables.lu;
  lu.schema = 11;
  delete lu.sys.undying;
  LU.state.ensure();
  assert.equal(lu.schema, LU.state.SCHEMA);
  assert.equal(lu.sys.undying.fallenDays, 0);
  assert.equal(lu.sys.undying.drift, 0);
  assert.equal(lu.sys.undying.undying, false);
});
