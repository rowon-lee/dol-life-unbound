import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod as load, dol, quietCity, quietMask } from './harness.mjs';

const loadMod = () => quietMask(quietCity(load()));
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const RICH = 100000000; // £1,000,000
const fresh = { tiredness: 0, stress: 0, stressmax: 10000, hunger: 0, thirst: 0, hygiene: 0, pain: 0 };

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
const med = (ctx) => ctx.LU.state.sys('med');
/** from 다음 날부터 n일, 그날 hh시로 */
function days(ctx, from, n, hh = 10) {
  let V;
  for (let d = from + 1; d <= from + n; d++) V = game(ctx, at(d, hh), fresh, 'Bedroom');
  return V;
}
const said = (LU, key) => LU.state.core().history.some((h) => h.lines.some((l) => l.key === key));

/** 죽지 않는 몸, 심장·무릎이 망가진 채로. 돈은 넉넉히 */
function broken(money = RICH) {
  const ctx = loadMod();
  const { LU } = ctx;
  LU.undying.RULE.wearPerYear = 0;
  const V = game(ctx, at(2, 10), Object.assign({ money }, fresh), 'Bedroom');
  LU.undying.gain();
  Object.assign(U(ctx).dmg, { heart: 0.6, knee: 0.5 });
  LU.undying.sync();
  return { ctx, LU, V };
}
const rnd = (LU, x) => {
  LU.rng.random = () => x;
};

test('죽지 않는 몸이 아니면 이식 창구도 시술소도 보이지 않는다', () => {
  const ctx = loadMod();
  const V = game(ctx, at(2, 22), Object.assign({ money: RICH }, fresh), 'Bedroom');
  assert.equal(ctx.LU.actions.available('Hospital Foyer', V).filter((a) => /^undying/.test(a.id || a.label)).length, 0);
  assert.equal(ctx.LU.actions.available('Mer Street', V).filter((a) => /^undying/.test(a.label)).length, 0);
});

test('병원 이식: 대기 등록(기록 +1) → 장기가 나오면 알림 → 값을 다 내고 수술. 손상이 바탕값까지 내려간다', () => {
  const { ctx, LU, V } = broken();
  const desk = LU.actions.available('Hospital Foyer', V).find((a) => a.id === 'undyingDesk');
  assert.equal(desk.label, 'undying.desk');
  LU.actions.run('undyingDesk', null, V);
  const reg = LU.actions.available('Hospital Foyer', V).find((a) => a.id === 'undyingRegister' && a.arg === 'heart');
  assert.ok(reg && !reg.disabled);
  // 무릎은 이식 대상이 아니다
  assert.ok(!LU.actions.available('Hospital Foyer', V).some((a) => a.arg === 'knee'));
  const r = LU.actions.run('undyingRegister', 'heart', V);
  assert.equal(r.key, 'undying.done.register');
  assert.equal(U(ctx).records, 1);
  const w = U(ctx).wait.heart;
  assert.ok(w.ready - LU.state.core().day >= 30 && w.ready - LU.state.core().day <= 120);
  assert.equal(LU.actions.available('Hospital Foyer', V).find((a) => a.label === 'undying.act.waiting').note, true);
  assert.equal(LU.actions.run('undyingGraft', 'heart', V), null);
  const wait = w.ready - LU.state.core().day;
  const V2 = days(ctx, 2, wait);
  assert.ok(said(LU, 'undying.report.organReady'));
  LU.actions.run('undyingDesk', null, V2); // 접었다가 다시 오면 창구 이름에 알림이 붙는다
  assert.equal(LU.actions.available('Hospital Foyer', V2).find((a) => a.id === 'undyingDesk').label, 'undying.deskReady');
  const before = V2.money;
  rnd(LU, 0.99);
  const g = LU.actions.run('undyingGraft', 'heart', V2);
  assert.equal(g.key, 'undying.done.graft.hospital');
  assert.equal(before - V2.money, LU.undying.graftPrice('heart', 'hospital'));
  assert.equal(U(ctx).parts.heart.kind, 'graft');
  assert.equal(U(ctx).dmg.heart, 0.08);
  assert.equal(U(ctx).records, 2);
  assert.ok(!U(ctx).wait.heart);
  assert.ok(LU.panel.html(V2).indexOf(LU.t('undying.fixText.graft.hospital')) > 0);
});

test('순번이 와도 7일 안에 수술받지 않으면 날아간다', () => {
  const { ctx, LU, V } = broken();
  LU.actions.run('undyingDesk', null, V);
  LU.actions.run('undyingRegister', 'heart', V);
  const left = U(ctx).wait.heart.until - LU.state.core().day;
  days(ctx, 2, left + 1);
  assert.ok(!U(ctx).wait.heart);
  assert.ok(said(LU, 'undying.report.waitLost'));
});

test('거부 반응: 면역억제제 없이 하루 5%, 먹으면 2년. 다 차면 장기가 썩고 기능을 잃고 곪는다', () => {
  const { ctx, LU, V } = broken();
  rnd(LU, 0.99);
  LU.undying.transplant('heart', 'hospital');
  // 약을 산다: 14일 동안은 거의 오르지 않는다
  LU.actions.run('undyingDesk', null, V);
  const ill = LU.mod.value('body.illness', 1);
  const s = LU.actions.available('Hospital Foyer', V).find((a) => a.id === 'undyingSupp');
  assert.ok(s && !s.disabled);
  assert.equal(LU.actions.run('undyingSupp', 'hospital', V).key, 'undying.done.supp.hospital');
  assert.ok(LU.conditions.has('immunoSupp'));
  assert.ok(Math.abs(LU.mod.value('body.illness', 1) / ill - 2.2) < 1e-9);
  days(ctx, 2, 13);
  assert.ok(U(ctx).parts.heart.rej < 0.03, String(U(ctx).parts.heart.rej));
  // 약이 떨어지면 하루 5%씩
  days(ctx, 15, 10);
  assert.ok(!LU.conditions.has('immunoSupp'));
  assert.ok(U(ctx).parts.heart.rej > 0.4, String(U(ctx).parts.heart.rej));
  assert.ok(U(ctx).dmg.heart > 0.08);
  assert.ok(said(LU, 'undying.report.noSupp'));
  days(ctx, 25, 12);
  assert.ok(!U(ctx).parts.heart);
  assert.equal(U(ctx).dmg.heart, 1);
  assert.ok(said(LU, 'undying.report.graftFailed'));
  assert.ok(med(ctx).ills.some((x) => x.id === 'infection' || x.id === 'sepsis'));
});

test('뒷골목 시술소: 밤에만, 현금만. 사기를 당하면 돈만 내고 신장이 빈다', () => {
  const { ctx, LU, V } = broken();
  const row = LU.actions.available('Mer Street', V).find((a) => a.label === 'undying.backroom');
  assert.equal(row.disabled, 'undying.backroomClosed');
  const N = game(ctx, at(2, 22), Object.assign({ money: RICH }, fresh), 'Mer Street');
  assert.equal(LU.actions.available('Mer Street', N).find((a) => a.label === 'undying.backroom').to, 'LU Backroom');
  const rows = LU.actions.available('LU Backroom', N);
  assert.ok(rows.some((a) => a.id === 'undyingBlack' && a.arg === 'heart' && !a.disabled));
  assert.ok(rows.some((a) => a.id === 'undyingMech' && a.arg === 'knee' && !a.disabled));
  assert.equal(rows[rows.length - 1].to, 'Mer Street');
  // 지갑이 모자라면 못 한다(계좌는 안 받는다)
  N.money = 100;
  assert.equal(LU.actions.available('LU Backroom', N).find((a) => a.id === 'undyingBlack').disabled, 'undying.cashOnly');
  N.money = RICH;
  rnd(LU, 0.05); // 사기
  const r = LU.actions.run('undyingBlack', 'heart', N);
  assert.equal(r.key, 'undying.done.graft.scam');
  assert.ok(!U(ctx).parts.heart);
  assert.equal(U(ctx).dmg.heart, 0.6);
  assert.equal(U(ctx).dmg.kidney, 0.5);
  assert.equal(N.money, RICH - LU.undying.graftPrice('heart', 'black'));
});

test('암시장 장기는 병원 값의 30%. 상한 장기는 거부 반응이 반쯤 찬 채로 들어오고 감염이 잦다', () => {
  const { ctx, LU, V } = broken();
  assert.equal(LU.undying.graftPrice('heart', 'black'), Math.round(LU.undying.graftPrice('heart', 'hospital') * 0.3 / 10) * 10);
  rnd(LU, 0.2); // 사기 아님, 상함, 감염
  const N = game(ctx, at(2, 23), Object.assign({ money: RICH }, fresh), 'LU Backroom');
  assert.equal(LU.actions.run('undyingBlack', 'heart', N).key, 'undying.done.graft.black');
  const x = U(ctx).parts.heart;
  assert.equal(x.src, 'black');
  assert.equal(x.rej, 0.4);
  assert.ok(U(ctx).dmg.heart > 0.15);
  assert.ok(med(ctx).ills.some((i) => i.id === 'infection'));
  void V;
});

test('기계 부품: 박으면 손상이 바탕값으로, 몸속 쇠붙이 상태. 45일이면 다 닳아 부서지고, 정비하면 닳음이 0', () => {
  const { ctx, LU } = broken();
  rnd(LU, 0.99);
  const N = game(ctx, at(2, 22), Object.assign({ money: RICH }, fresh), 'LU Backroom');
  assert.equal(LU.actions.run('undyingMech', 'knee', N).key, 'undying.done.mech.knee');
  assert.equal(U(ctx).dmg.knee, 0.3);
  assert.ok(LU.conditions.has('mech'));
  assert.ok(LU.mask.rawTells(N).smell > 0, '쇠 냄새가 가면 티로');
  days(ctx, 2, 33, 23);
  assert.ok(U(ctx).parts.knee.wear > 0.7);
  assert.ok(U(ctx).dmg.knee > 0.3);
  assert.ok(said(LU, 'undying.report.mechWorn'));
  const svc = LU.actions.available('LU Backroom', ctx.State.variables).find((a) => a.id === 'undyingService');
  assert.ok(svc && !svc.disabled);
  assert.equal(LU.actions.run('undyingService', 'knee', ctx.State.variables).key, 'undying.done.service');
  assert.equal(U(ctx).parts.knee.wear, 0);
  assert.equal(U(ctx).dmg.knee, 0.3);
  days(ctx, 35, 46, 23);
  assert.ok(!U(ctx).parts.knee);
  assert.equal(U(ctx).dmg.knee, 1);
  assert.ok(said(LU, 'undying.report.mechBroke'));
  assert.ok(!LU.conditions.has('mech'));
});

test('고친 자리를 다시 다치면 바탕값이 오른다', () => {
  const { ctx, LU } = broken();
  rnd(LU, 0.99);
  LU.undying.implant('knee');
  LU.undying.damage(['knee'], [0.2, 0.2], 1);
  assert.equal(U(ctx).parts.knee.base, 0.5);
  LU.undying.refreshPart('knee');
  assert.equal(U(ctx).dmg.knee, 0.5);
});

test('암시장 면역억제제는 가짜일 수 있다: 산 사람은 모르고, 기한이 늘지 않는다', () => {
  const { ctx, LU } = broken();
  rnd(LU, 0.99);
  LU.undying.transplant('heart', 'hospital');
  const N = game(ctx, at(2, 22), Object.assign({ money: RICH }, fresh), 'LU Backroom');
  rnd(LU, 0.1);
  const r = LU.actions.run('undyingSupp', 'black', N);
  assert.equal(r.key, 'undying.done.supp.black');
  assert.equal(U(ctx).supp, null);
  assert.equal(U(ctx).suppFake, 1);
  assert.ok(!LU.conditions.has('immunoSupp'));
  rnd(LU, 0.9);
  LU.actions.run('undyingSupp', 'black', N);
  assert.ok(LU.undying.suppOn());
});

test('예전 세이브(스키마 13)에 이식·대기 칸이 생긴다', () => {
  const ctx = loadMod();
  const { LU, State } = ctx;
  const lu = State.variables.lu;
  lu.schema = 13;
  delete lu.sys.undying.parts;
  delete lu.sys.undying.wait;
  delete lu.sys.undying.supp;
  LU.state.ensure();
  assert.equal(lu.schema, LU.state.SCHEMA);
  assert.deepEqual(JSON.parse(JSON.stringify(lu.sys.undying.parts)), {});
  assert.deepEqual(JSON.parse(JSON.stringify(lu.sys.undying.wait)), {});
  assert.equal(lu.sys.undying.supp, null);
});

test('기분 기억마다 "까닭" 이름이 두 언어 모두 있다', () => {
  const { LU } = loadMod();
  for (const lang of ['ko', 'en']) {
    LU.state.core().lang = lang;
    const miss = Object.keys(LU.mind.MEMORY).map((k) => 'mood.why.' + k.replace(':', '.')).filter((k) => LU.t(k) === k);
    assert.deepEqual(miss, [], lang);
  }
});
