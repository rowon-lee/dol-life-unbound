import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod as load, dol, quietCity } from './harness.mjs';

const loadMod = () => quietCity(load());
// 시작일은 토요일 07:00. at(일, 시) = 시작일부터 며칠째 몇 시
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const MON = 2, TUE = 3, SAT = 7;
const fresh = { tiredness: 0, stress: 0, stressmax: 10000, hunger: 0, thirst: 0, hygiene: 0, pain: 0 };

/** 시간을 흘린다. extra는 흐르기 전과 뒤에 둘 다 맞춘다(그동안 굶주림이 쌓여 시험이 흐려지지 않게) */
function game(ctx, hours, extra, passage) {
  const V = ctx.State.variables;
  if (passage !== undefined) ctx.State.passage = passage;
  Object.assign(V, dol(hours, V.sleepStat || 0), extra || {});
  ctx.LU.clock.tick(V);
  if (extra) {
    Object.assign(V, extra);
    ctx.LU.survival.refresh(V);
    ctx.LU.mask.sync();
  }
  return V;
}
const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
const ids = (acts) => acts.map((a) => a.id || a.label);
const M = (ctx) => ctx.LU.state.sys('mask');

/** 월요일 10시, 배부르고 깨끗한 몸으로 시작 */
function start(ctx, money) {
  return game(ctx, at(MON, 10), Object.assign({ money: money == null ? 100000 : money }, fresh), 'Bedroom');
}

/** 무조건 붙여서 직장을 얻는다 */
function hire(ctx, V, field = 'retail') {
  const { LU } = ctx;
  const roll = LU.rng.random;
  LU.rng.random = () => 0.01;
  const r = LU.actions.run('jobApply', field, V);
  LU.rng.random = roll;
  assert.equal(r.key, 'job.done.hired');
  const J = LU.state.sys('career').job;
  J.probation = -1;
  J.probationDone = true;
  return J;
}

test('티: 굶주림·냄새·피로가 남들 눈에 보이고, 한계가 내려간다. 기본 평판은 아무 영향이 없다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = start(ctx);
  assert.equal(LU.mask.read(V).ceil, 100);
  assert.equal(LU.mask.value(V), 80);
  assert.ok(!LU.conditions.has('respected'));
  V = game(ctx, at(MON, 10, 5), { hunger: 2000, hygiene: 2000, tiredness: 1800 });
  LU.survival.refresh(V);
  const R = LU.mask.read(V);
  assert.equal(R.tells.hunger.raw, 1);
  assert.equal(R.tells.smell.raw, 1);
  assert.equal(R.tells.tired.raw, 1);
  assert.equal(R.ceil, 0);
  assert.equal(LU.mask.value(V), 0);
  const h = LU.panel.html(V);
  assert.ok(h.indexOf(LU.t('mask.tell.smell.2')) > 0);
  assert.equal(LU.panel.rows(V).find((r) => r.id === 'mask').level, 6);
});

test('밖에서는 티만큼 버틸 힘이 닳고, 집에서 쉬면 찬다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  start(ctx);
  M(ctx).stock = 80;
  // 깨끗한 몸으로 4시간 밖에: 0.5 / 시간만
  game(ctx, at(MON, 14), fresh, 'Office Lobby');
  assert.equal(M(ctx).stock, 78);
  // 냄새가 나는 채로 2시간: 티 0.74(냄새 0.61 × 1.2) → 시간당 3.5쯤
  let V = game(ctx, at(MON, 14, 1), { hygiene: 1700 }, 'Office Lobby');
  LU.survival.refresh(V);
  const x = LU.mask.read(V).x;
  assert.ok(x > 0.6, String(x));
  const before = M(ctx).stock;
  V = game(ctx, at(MON, 16, 1), { hygiene: 1700 }, 'Office Lobby');
  assert.ok(Math.abs(before - (0.5 + 4 * x) * 2 - M(ctx).stock) < 0.2);
  assert.ok(LU.conditions.has('acting'));
  // 집에 가서 쉰다
  game(ctx, at(MON, 19, 1), fresh, 'Bedroom');
  assert.ok(!LU.conditions.has('acting'));
  assert.ok(M(ctx).stock > before - 10 + 15);
});

test('클리닉: 로비에서 가고, 평일 낮에만 연다. 진료비는 그날 한 번, 약은 가방에', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, at(1, 10), Object.assign({ money: 100000 }, fresh), 'Office Lobby'); // 일요일
  assert.equal(LU.actions.available('Office Lobby', V).find((a) => a.label === 'mask.clinic').disabled, 'mask.clinicClosed');
  V = game(ctx, at(MON, 10), fresh, 'LU Clinic');
  assert.equal(LU.actions.available('Office Lobby', V).find((a) => a.label === 'mask.clinic').to, 'LU Clinic');
  const rows = LU.actions.available('LU Clinic', V);
  same(rows.filter((a) => a.id === 'maskBuy').map((a) => a.arg), ['stim', 'diet', 'ssri', 'benzo']);
  assert.equal(rows[rows.length - 1].to, 'Office Lobby');
  const consult = LU.pay.price(LU.mask.RULE.consult);
  const r = LU.actions.run('maskBuy', 'stim', V);
  assert.equal(r.key, 'mask.done.buy.stim');
  assert.equal(V.money, 100000 - consult - LU.pay.price(4500));
  LU.actions.run('maskBuy', 'diet', V);
  assert.equal(V.money, 100000 - consult - LU.pay.price(4500) - LU.pay.price(3500));
  assert.equal(M(ctx).bag.stim, 7);
  assert.equal(M(ctx).bag.diet, 14);
  // 토요일 오후는 닫는다
  V = game(ctx, at(SAT, 15), fresh, 'LU Clinic');
  assert.equal(LU.actions.available('LU Clinic', V).find((a) => a.id === 'maskBuy').disabled, 'mask.clinicClosed');
  assert.equal(LU.actions.run('maskBuy', 'ssri', V), null);
});

test('화장품·양복점: 사서 손질하면 티가 가려지고 한계가 오른다. 찌든 냄새는 향수로 절반만', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = start(ctx);
  same(ids(LU.actions.available('Cosmetics Store', V)), ['maskBuy', 'maskBuy']);
  LU.actions.run('maskBuy', 'makeup', V);
  LU.actions.run('maskBuy', 'perfume', V);
  assert.equal(LU.actions.run('maskBuy', 'suit', V).key, 'mask.done.buy.suit');
  assert.equal(M(ctx).bag.makeup, 10);
  // 냄새나고 지친 몸
  V = game(ctx, at(MON, 10, 10), { hygiene: 1700, tiredness: 1300 }, 'Bedroom');
  LU.survival.refresh(V);
  const bare = LU.mask.read(V);
  // 집에서 손질: 펼치면 가진 것만
  assert.ok(!ids(LU.actions.available('Bedroom', V)).includes('maskUse'));
  LU.actions.run('maskKit', null, V);
  const kit = LU.actions.available('Bedroom', V).filter((a) => a.id === 'maskUse').map((a) => a.arg);
  same(kit, ['makeup', 'perfume']);
  assert.equal(LU.actions.run('maskUse', 'makeup', V).key, 'mask.done.makeup');
  LU.actions.run('maskUse', 'perfume', V);
  const covered = LU.mask.read(V);
  assert.ok(covered.ceil > bare.ceil + 20, bare.ceil + ' → ' + covered.ceil);
  same(covered.tells.smell.by, ['perfume']);
  assert.ok(Math.abs(covered.tells.smell.shown - covered.tells.smell.raw * 0.4) < 0.02);
  // 찌들면 향수가 절반만 듣는다
  V = game(ctx, at(MON, 10, 15), { hygiene: 2500 }, 'Bedroom');
  LU.survival.refresh(V);
  assert.ok(Math.abs(LU.mask.read(V).tells.smell.shown - 0.7) < 0.02);
  // 화장은 12시간 뒤 지워진다(밖이면 알림)
  game(ctx, at(MON, 23), fresh, 'High Street');
  assert.ok(LU.mask.covers().indexOf('makeup') < 0);
  assert.ok(LU.mask.covers().indexOf('suit') >= 0);
  assert.ok(M(ctx).fresh.some((n) => n.key === 'mask.note.off.makeup'));
});

test('각성제: 당장 덜 피곤하고 다크서클이 사라지지만 약효가 끝나면 반동, 날마다 먹으면 의존·금단', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = start(ctx);
  M(ctx).bag.stim = 30;
  V = game(ctx, at(MON, 10, 5), { tiredness: 1500 }, 'Bedroom');
  assert.ok(LU.mask.take('stim', V));
  assert.equal(V.tiredness, 900);
  assert.ok(LU.conditions.has('stimOn'));
  assert.equal(LU.mask.read(V).tells.tired.shown, 0);
  V = game(ctx, at(MON, 19), {}, 'Bedroom');
  assert.ok(!LU.conditions.has('stimOn'));
  assert.ok(LU.conditions.has('stimCrash'));
  assert.ok(LU.mask.rawTells(V).tremor >= 0.4);
  // 날마다 두 알씩 열흘
  for (let d = 1; d <= 10; d++) {
    V = game(ctx, at(MON + d, 8), fresh, 'Bedroom');
    LU.mask.take('stim', V);
    V = game(ctx, at(MON + d, 16), fresh, 'Bedroom');
    LU.mask.take('stim', V);
  }
  assert.ok(M(ctx).dep.stim.dep >= LU.mask.RULE.depAt, String(M(ctx).dep.stim.dep));
  // 끊으면 금단: 손이 떨린다
  V = game(ctx, at(MON + 12, 8), fresh, 'Bedroom');
  assert.ok(LU.conditions.has('stimWithdrawal'));
  assert.ok(LU.mask.rawTells(V).tremor >= 0.9);
  assert.ok(LU.panel.html(V).indexOf(LU.t('mask.dep.stim')) > 0);
});

test('항우울제: 얼굴빛을 가리고, 닷새 넘게 먹다 끊으면 중단 증상', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = start(ctx);
  M(ctx).bag.ssri = 14;
  for (let d = 0; d < 7; d++) {
    V = game(ctx, at(MON + d, 9), fresh, 'Bedroom');
    LU.mask.take('ssri', V);
  }
  assert.ok(LU.conditions.has('ssriOn'));
  assert.ok(LU.mod.list('mind.mood').some((m) => m.src === 'ssriOn' && m.add === 7));
  V = game(ctx, at(MON + 8, 13), fresh, 'Bedroom');
  assert.ok(!LU.conditions.has('ssriOn'));
  assert.ok(LU.conditions.has('ssriStop'));
  V = game(ctx, at(MON + 11, 13), fresh, 'Bedroom');
  assert.ok(!LU.conditions.has('ssriStop'));
});

test('무너질 확률: 가면이 낮을수록, 자리가 무거울수록', () => {
  const { LU } = loadMod();
  const p = LU.mask.breakChance;
  assert.equal(p('review', 80), 0);
  assert.equal(p('review', 40), 0.05 * 1.1);
  assert.equal(p('hoesik', 0), 0.9);
  assert.equal(p('work', 0), 0.9 * 0.35);
  assert.ok(p('hoesik', 20, true) > p('hoesik', 20));
});

test('인사평가 면담에서 무너지면: 강등, 평판 0, 낙인, 동료가 멀어지고, 발작이면 구급차 청구서, 신문', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = start(ctx);
  const J = hire(ctx, V);
  J.rank = 3;
  J.checked = 10 ** 7;
  LU.career.promotion(J);
  M(ctx).standing = 80;
  M(ctx).field = 'retail';
  const mates = LU.state.sys('social').people.filter((p) => p.src === 'work');
  assert.ok(mates.length >= 2);
  for (const p of mates) p.bond = 30;
  // 면담 날: 각성제 금단으로 손이 떨리고 가면은 0
  M(ctx).dep.stim = { load: 5, dep: 0.8, last: LU.clock.now() - 2000 };
  M(ctx).stock = 0;
  J.since -= 27; // 내일 새벽 정산이 4주째 면담
  LU.rng.random = () => 0.01;
  // 집에서 쉬어도 못 가릴 만큼: 씻지도 먹지도 못했다
  V = game(ctx, at(TUE, 1), Object.assign({}, fresh, { hunger: 1900, hygiene: 2500, tiredness: 1700 }), 'Bedroom');
  assert.equal(J.rank, 1, '평판이 높았으면 두 단계');
  assert.equal(J.grade, 'D');
  const keys = LU.state.core().summary.lines.map((l) => l.key);
  assert.ok(keys.includes('job.collapseDemoted'));
  assert.ok(keys.includes('mask.collapse.seizure.review'));
  assert.ok(keys.includes('mask.aftermath'));
  assert.ok(keys.includes('soc.report.collapse.review'));
  assert.equal(M(ctx).standing < 1, true);
  assert.ok(LU.conditions.has('disgraced'));
  assert.ok(LU.conditions.has('rumor'));
  assert.ok(LU.mod.value('career.review', 0) <= -15);
  for (const p of mates) assert.ok(p.bond <= 5, String(p.bond));
  assert.ok(LU.state.sys('med').bills.some((b) => b.why === 'seizure'));
  assert.ok(LU.state.sys('mind').memories.some((m) => m.k === 'mask:collapse'));
  assert.ok(LU.state.sys('city').news.papers[0].items.some((x) => x.key === 'news.mask.review.seizure'));
});

test('맨 아래 직급이 면담에서 무너지면 해고', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = start(ctx);
  const J = hire(ctx, V);
  J.checked = 10 ** 7;
  M(ctx).stock = 0;
  LU.rng.random = () => 0.01;
  V = game(ctx, at(MON + 28, 1), Object.assign({}, fresh, { stress: 9000 }), 'Bedroom');
  assert.equal(LU.state.sys('career').job, null);
  assert.ok(LU.state.core().summary.lines.some((l) => l.key === 'job.firedCollapse'));
  assert.ok(LU.state.core().summary.lines.some((l) => /^mask\.collapse\.outburst\.review/.test(l.key)));
});

test('근무 뒤 회식 초대: 펍에서 버티면 평판이 오르고, 빠지면 깎인다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = start(ctx);
  hire(ctx, V);
  // 화요일 16시 마트 근무
  game(ctx, at(TUE, 15, 50), fresh, 'Bedroom');
  V = game(ctx, at(TUE, 16), fresh, 'Supermarket');
  LU.rng.random = () => 0.05; // 무너지지 않고 초대는 받는다
  const w = LU.actions.available('Supermarket', V).find((a) => a.id === 'jobWork');
  assert.ok(w);
  LU.actions.run('jobWork', null, V);
  V = game(ctx, at(TUE, 20), fresh, 'Supermarket');
  const I = M(ctx).invite;
  assert.equal(I && I.kind, 'hoesik');
  assert.ok(M(ctx).fresh.length === 0 || M(ctx).fresh.some((n) => n.key === 'mask.note.invite.hoesik'));
  // 펍에서
  V = game(ctx, at(TUE, 20, 10), { money: 100000 }, 'Pub');
  const go = LU.actions.available('Pub', V).find((a) => a.id === 'maskAttend');
  assert.equal(go.to, 'LU Mask Scene');
  const before = M(ctx).standing;
  M(ctx).stock = 90;
  LU.rng.random = () => 0.99;
  LU.actions.run('maskAttend', null, V);
  assert.ok(M(ctx).standing > before + 5);
  assert.equal(M(ctx).invite, null);
  assert.equal(LU.mask.sceneTitle(), LU.t('mask.sceneTitle.hoesik'));
  assert.ok(LU.mask.sceneText().indexOf(LU.t('mask.held.hoesik')) === 0);
  assert.equal(LU.actions.available('LU Mask Scene', V)[0].to, 'Harvest Street');
  // 다음 초대는 빠진다
  M(ctx).invite = { kind: 'hoesik', day: LU.state.core().day, from: 19, to: 23 };
  const s0 = M(ctx).standing;
  game(ctx, at(TUE + 1, 1), fresh, 'Bedroom');
  assert.equal(M(ctx).invite, null);
  assert.equal(Math.round((s0 - M(ctx).standing) * 10) / 10, LU.mask.RULE.loss.missedHoesik);
});

test('회식에서 무너지면 경고가 쌓이고 동료가 멀어진다. 경고가 꽉 차면 해고', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = start(ctx);
  const J = hire(ctx, V);
  J.warnings = 1;
  M(ctx).field = 'retail';
  M(ctx).invite = { kind: 'hoesik', day: LU.state.core().day, from: 19, to: 23 };
  V = game(ctx, at(MON, 20), Object.assign({}, fresh, { hunger: 1900 }), 'Pub');
  M(ctx).stock = 0;
  LU.rng.random = () => 0.01;
  LU.actions.run('maskAttend', null, V);
  assert.ok(LU.mask.sceneText().indexOf(LU.t('mask.collapse.vomit.hoesik')) === 0);
  assert.equal(J.warnings, 3);
  assert.ok(J.fireNext);
  game(ctx, at(TUE, 1), fresh, 'Bedroom');
  assert.equal(LU.state.sys('career').job, null);
  assert.ok(LU.state.core().summary.lines.some((l) => l.key === 'job.firedCollapse'));
});

test('평판이 높으면 토요일 밤 다뉴브 저택 파티. 정장 없이 가면 평판이 절반만', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = start(ctx);
  M(ctx).standing = 70;
  LU.rng.random = () => 0.1;
  V = game(ctx, at(SAT, 9), fresh, 'Bedroom');
  const I = M(ctx).invite;
  assert.equal(I && I.kind, 'party');
  assert.ok(LU.state.core().summary.lines.some((l) => l.key === 'mask.report.partyInvite'));
  V = game(ctx, at(SAT, 21), fresh, 'Danube Street');
  assert.ok(LU.actions.available('Danube Street', V).some((a) => a.id === 'maskAttend'));
  M(ctx).stock = 100;
  const s0 = M(ctx).standing;
  LU.rng.random = () => 0.99;
  LU.actions.run('maskAttend', null, V);
  assert.equal(Math.round((M(ctx).standing - s0) * 10) / 10, LU.mask.RULE.gain.party / 2);
  assert.ok(LU.mask.sceneText().indexOf(LU.t('mask.party.noSuit')) === 0);
});

test('근무 중에 무너지면 그 화면에 바로 알림, 경고 하나', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = start(ctx);
  const J = hire(ctx, V);
  game(ctx, at(TUE, 15, 50), fresh, 'Bedroom');
  V = game(ctx, at(TUE, 16), Object.assign({}, fresh, { tiredness: 1900, stress: 9500 }), 'Supermarket');
  M(ctx).stock = 0;
  LU.rng.random = () => 0.01;
  LU.actions.run('jobWork', null, V);
  game(ctx, at(TUE, 20), Object.assign({}, fresh, { tiredness: 1900, stress: 9500 }), 'Supermarket');
  assert.ok(M(ctx).fresh.some((n) => /^mask\.collapse\.\w+\.work$/.test(n.key)));
  assert.equal(J.warnings, 1);
  assert.ok(LU.conditions.has('disgraced'));
});

test('예전 세이브(스키마 10)에도 가면 칸이 생긴다', () => {
  const ctx = loadMod();
  const { LU, State } = ctx;
  const lu = State.variables.lu;
  lu.schema = 10;
  delete lu.sys.mask;
  LU.state.ensure();
  assert.equal(lu.schema, ctx.LU.state.SCHEMA);
  assert.equal(lu.sys.mask.stock, 80);
});
