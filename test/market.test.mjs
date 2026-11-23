import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod as load, dol, quietCity, quietMask } from './harness.mjs';

const loadMod = () => quietMask(quietCity(load()));
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 10000, hunger: 0, thirst: 0, hygiene: 0, pain: 0 };
// 2일차 22시(시술소 여는 시간). 요일은 원본이 없으니 서기 1년 1월 1일 = 월요일 기준
const NIGHT = { day: 2, hour: 22 };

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
const MK = (ctx) => ctx.LU.state.sys('market');
const said = (LU, key) => LU.state.core().history.some((h) => h.lines.some((l) => l.key === key));
const rnd = (LU, x) => {
  LU.rng.random = () => x;
};
function days(ctx, from, n, hh = 10, passage = 'Bedroom') {
  let V;
  for (let d = from + 1; d <= from + n; d++) V = game(ctx, at(d, hh), fresh, passage);
  return V;
}

/** 죽지 않는 몸, 돈 0, 시술소 앞 */
function undying() {
  const ctx = loadMod();
  const { LU } = ctx;
  LU.undying.RULE.wearPerYear = 0;
  const V = game(ctx, at(NIGHT.day, NIGHT.hour), Object.assign({ money: 0 }, fresh), 'LU Backroom');
  LU.undying.gain();
  return { ctx, LU, V };
}
const rows = (LU, passage, V) => LU.actions.available(passage, V);
const row = (LU, passage, V, id, arg) => rows(LU, passage, V).find((a) => a.id === id && (arg == null || a.arg === arg));
function openBroker(LU, V) {
  if (!row(LU, 'LU Backroom', V, 'marketSell', 'blood')) LU.actions.run('marketOpen', null, V);
}

test('죽지 않는 몸이 아니면 수집상도 혈장 채취도 없다', () => {
  const ctx = loadMod();
  const V = game(ctx, at(2, 22), Object.assign({ money: 0 }, fresh), 'LU Backroom');
  assert.equal(rows(ctx.LU, 'LU Backroom', V).filter((a) => /^market/.test(a.id || '')).length, 0);
  assert.equal(rows(ctx.LU, 'LU Clinic', V).filter((a) => /^market/.test(a.id || '')).length, 0);
  assert.equal(ctx.LU.market.sell('blood', 'black', V), null);
});

test('피 한 봉: 현금, 피 빠짐, 추적. 묽은 피는 심장·신장을 깎고, 너무 묽으면 안 받는다', () => {
  const { ctx, LU, V } = undying();
  openBroker(LU, V);
  const a = row(LU, 'LU Backroom', V, 'marketSell', 'blood');
  assert.ok(a && !a.disabled);
  rnd(LU, 0.99); // 속이지 않음
  const r = LU.actions.run('marketSell', 'blood', V);
  assert.equal(r.key, 'market.done.blood');
  assert.equal(V.money, LU.market.GOODS.blood.price);
  assert.equal(LU.conditions.get('bloodLoss').severity, 0.45);
  assert.equal(MK(ctx).heat, 2);
  // 두 번째: 0.45 < 0.5라 아직 멀쩡
  LU.actions.run('marketSell', 'blood', V);
  assert.equal(LU.conditions.get('bloodLoss').severity, 0.9);
  assert.equal(U(ctx).dmg.heart || 0, 0);
  // 0.9: 안 받는다
  assert.equal(row(LU, 'LU Backroom', V, 'marketSell', 'blood').disabled, 'market.why.thin');
  assert.equal(LU.actions.run('marketSell', 'blood', V), null);
  // 하루 반 쉬면 0.55쯤: 받기는 하지만 심장이나 신장이 깎인다
  const V2 = game(ctx, at(4, 1), fresh, 'LU Backroom');
  const x = LU.conditions.get('bloodLoss').severity;
  assert.ok(x > 0.5 && x < 0.9, String(x));
  const r2 = LU.market.sell('blood', 'black', V2);
  assert.ok(r2.thin === 'heart' || r2.thin === 'kidney');
  assert.ok((U(ctx).dmg.heart || 0) + (U(ctx).dmg.kidney || 0) >= 0.03);
  // 피 값은 묽을수록 싸다
  assert.ok(r2.amount < LU.market.GOODS.blood.price);
});

test('피 빠짐은 사흘 시간 상수로 가라앉고, 가면에는 피로·병색으로 보인다', () => {
  const { ctx, LU, V } = undying();
  LU.market.bleed(0.9);
  const tells = LU.mask.read(V).tells;
  assert.ok(tells.sick.raw >= 0.6 && tells.tired.raw >= 0.5);
  days(ctx, NIGHT.day, 10);
  assert.ok(!LU.conditions.has('bloodLoss'));
});

test('신장: 남은 기능만큼 값, 손상이 영구로 남고, 두 번째도 판다. 기능을 거의 잃으면 안 산다', () => {
  const { ctx, LU, V } = undying();
  rnd(LU, 0.99);
  const price = LU.market.price('kidney', 'black');
  assert.equal(price, LU.market.GOODS.kidney.price);
  const r = LU.market.sell('kidney', 'black', V);
  assert.equal(r.amount, price);
  assert.equal(U(ctx).dmg.kidney, 0.5);
  assert.ok(LU.conditions.has('scar_kidney'));
  assert.equal(MK(ctx).heat, 10);
  // 남은 기능이 절반이니 값도 절반
  assert.equal(LU.market.price('kidney', 'black'), Math.round(price / 2 / 10) * 10);
  LU.market.sell('kidney', 'black', V);
  assert.equal(U(ctx).dmg.kidney, 1);
  openBroker(LU, V);
  assert.equal(row(LU, 'LU Backroom', V, 'marketSell', 'kidney').disabled, 'market.why.spent');
  assert.equal(LU.market.sell('kidney', 'black', V), null);
});

test('심장은 팔면 기능을 다 잃는다. 이식·기계가 들어간 자리는 안 산다', () => {
  const { ctx, LU, V } = undying();
  rnd(LU, 0.99);
  LU.market.sell('heart', 'black', V);
  assert.equal(U(ctx).dmg.heart, 1);
  assert.ok(MK(ctx).heat >= 22);
  // 무릎에 기계, 간은 남의 장기
  Object.assign(U(ctx).dmg, { liver: 0.6 });
  LU.undying.transplant('liver', 'hospital');
  openBroker(LU, V);
  assert.equal(row(LU, 'LU Backroom', V, 'marketSell', 'liver').disabled, 'market.why.notYours');
  assert.equal(LU.market.sell('liver', 'black', V), null);
});

test('수집상은 저울을 속이고, 떼어 낸 자리는 곪는다(의료가 감염으로)', () => {
  const { ctx, LU, V } = undying();
  rnd(LU, 0.01); // 속이고, 곪는다
  const r = LU.market.sell('liver', 'black', V);
  assert.ok(r.cheated && r.infect);
  assert.ok(r.amount < LU.market.GOODS.liver.price * 0.81);
  assert.ok(LU.state.sys('med').ills.some((x) => x.id === 'infection'));
  const res = LU.actions.run('marketSell', 'eye', V);
  assert.equal(res.key, 'market.done.cheated');
});

test('시술소는 밤에만, 의원 혈장은 낮에만. 혈장은 검체 기록을 남기고 추적 바닥이 된다', () => {
  const { ctx, LU } = undying();
  const day = game(ctx, at(3, 11), fresh, 'LU Clinic'); // 3일차(수) 11시
  openBroker(LU, day);
  assert.equal(row(LU, 'LU Backroom', day, 'marketSell', 'blood').disabled, 'undying.backroomClosed');
  const p = row(LU, 'LU Clinic', day, 'marketPlasma');
  assert.ok(p && !p.disabled, JSON.stringify(p));
  const before = day.money;
  const r = LU.actions.run('marketPlasma', null, day);
  assert.equal(r.key, 'market.done.plasma');
  assert.ok(day.money - before < LU.market.GOODS.blood.price);
  assert.equal(MK(ctx).file, 1);
  // 검체 기록 20건 → 바닥 40
  MK(ctx).file = 20;
  MK(ctx).heat = 60;
  days(ctx, 3, 400);
  assert.ok(Math.abs(MK(ctx).heat - 40) < 1, String(MK(ctx).heat));
});

test('추적은 단계마다 신문·요약에 나고, 바닥이 없으면 식는다', () => {
  const { ctx, LU } = undying();
  const items = [];
  LU.events.on('news:item', (e) => items.push(e.key));
  const exposed = [];
  LU.events.on('market:exposed', (e) => exposed.push(e.why));
  LU.market.heat(30);
  assert.ok(LU.conditions.has('hunted'));
  assert.ok(items.indexOf('news.market.heat1') >= 0);
  assert.deepEqual(exposed, ['rumor']);
  days(ctx, NIGHT.day, 1);
  assert.ok(said(LU, 'market.report.heat1'));
  const row = LU.panel.rows(ctx.State.variables).find((r) => r.id === 'market');
  assert.equal(row.desc, LU.t('market.stage.1'));
  days(ctx, NIGHT.day + 1, 600);
  assert.ok(MK(ctx).heat < 1);
  assert.ok(!LU.conditions.has('hunted'));
});

test('꼬리 단계: 밤거리에서 끌려가 장기 하나·피를 떼이고 £20이 꽂혀 있다. 낮에는 아직 아니다', () => {
  const { ctx, LU } = undying();
  game(ctx, at(3, 12), fresh, 'Barb Street');
  MK(ctx).heat = 70;
  assert.equal(LU.market.takeRate(12), 0);
  assert.ok(LU.market.takeRate(23) > 0);
  const V = game(ctx, at(3, 23), fresh, 'Barb Street');
  V.outside = 1;
  MK(ctx).lastSeen = LU.clock.now() - 30;
  rnd(LU, 0); // 반드시 끌려가고, 곪는다
  const r = LU.market.onPassage(V, 'Barb Street');
  assert.equal(r.where, 'street');
  assert.equal(r.part, 'kidney'); // 가장 쓸 만한 것(같으면 앞의 것)
  assert.equal(U(ctx).dmg.kidney, 0.5);
  assert.equal(LU.conditions.get('bloodLoss').severity, 1);
  assert.equal(V.money, LU.market.tip());
  assert.equal(MK(ctx).taken, 1);
  assert.equal(MK(ctx).heat, 78);
  // 사흘 안에는 다시 안 끌려간다
  MK(ctx).lastSeen = LU.clock.now() - 30;
  assert.equal(LU.market.onPassage(V, 'Barb Street'), null);
  // 거리가 아니면 없다
  MK(ctx).lastTaken = null;
  MK(ctx).lastSeen = LU.clock.now() - 30;
  assert.equal(LU.market.onPassage(V, 'Docks'), null);
});

test('세 번 끌려가면 연구소 표적이 된다(영구, 추적 바닥 30)', () => {
  const { ctx, LU, V } = undying();
  const ev = [];
  LU.events.on('market:marked', () => ev.push('marked'));
  for (let i = 0; i < 3; i++) LU.market.taken(V, 'street');
  assert.equal(MK(ctx).taken, 3);
  assert.ok(MK(ctx).marked);
  assert.ok(LU.conditions.has('marked'));
  assert.deepEqual(ev, ['marked']);
  // 떼어 갈 장기가 줄어든다: 신장·간·폐·눈 순으로 남은 것 중 가장 성한 것
  assert.equal(U(ctx).dmg.kidney, 0.5);
  assert.ok(U(ctx).dmg.liver > 0 && U(ctx).dmg.lung > 0);
  days(ctx, NIGHT.day, 600);
  assert.ok(MK(ctx).heat >= 30 - 1e-9, String(MK(ctx).heat));
  assert.equal(LU.panel.rows(ctx.State.variables).find((r) => r.id === 'market').desc, LU.t('market.stage.marked'));
});

test('빚이 밀리면 수집상이 선금을 내민다. 두 번 거르면 수금하러 와서 장기를 가져간다', () => {
  const { ctx, LU, V } = undying();
  openBroker(LU, V);
  assert.ok(!row(LU, 'LU Backroom', V, 'marketAdvance'));
  LU.med.bill(180000, 'emergency'); // 의료비 £1,800 → 빚 압박 0.6
  days(ctx, NIGHT.day, 1, 22, 'LU Backroom');
  assert.ok(said(LU, 'market.report.pitch'));
  const V1 = game(ctx, at(NIGHT.day + 1, 23), fresh, 'LU Backroom');
  const a = row(LU, 'LU Backroom', V1, 'marketAdvance');
  assert.ok(a && !a.disabled);
  const before = V1.money;
  const want = LU.market.advanceAmount();
  assert.ok(want > LU.market.RULE.advance * 1.5, String(want)); // 빚 압박만큼 선금이 커진다
  const r = LU.actions.run('marketAdvance', null, V1);
  assert.equal(r.key, 'market.done.advance');
  assert.equal(V1.money - before, want);
  assert.ok(LU.conditions.has('bloodContract'));
  // 한 봉 갚는다
  rnd(LU, 0.99);
  const d = LU.actions.run('marketDeliver', null, V1);
  assert.equal(d.key, 'market.done.deliver');
  assert.equal(MK(ctx).contract.bags, LU.market.RULE.bags - 1);
  // 그 뒤로 안 간다: 7일 넘으면 거름, 또 7일이면 수금
  const ev = [];
  LU.events.on('market:collected', () => ev.push(1));
  days(ctx, NIGHT.day + 1, 16, 10, 'Bedroom');
  assert.ok(said(LU, 'market.report.missed'));
  assert.ok(said(LU, 'market.taken.collect'));
  assert.equal(MK(ctx).contract, null);
  assert.equal(MK(ctx).collected, 1);
  assert.deepEqual(ev, [1]);
  assert.ok(U(ctx).dmg.kidney >= 0.5);
  assert.ok(!LU.conditions.has('bloodContract'));
});

test('계약 봉투를 다 갚으면 끝난다', () => {
  const { ctx, LU, V } = undying();
  LU.conditions.apply('debtOverdue', { severity: 1, src: 'economy' });
  LU.market.takeAdvance(V);
  MK(ctx).contract.bags = 1;
  rnd(LU, 0.99);
  const r = LU.actions.run('marketDeliver', null, V);
  assert.equal(r.key, 'market.done.paidOff');
  assert.equal(MK(ctx).contract, null);
  assert.equal(MK(ctx).paidOff, 1);
});

test('사냥 단계: 밤사이 집에서도 끌려간다', () => {
  const { ctx, LU } = undying();
  MK(ctx).heat = 100;
  MK(ctx).marked = true;
  rnd(LU, 0);
  days(ctx, NIGHT.day, 1);
  assert.ok(said(LU, 'market.taken.home'));
  assert.equal(MK(ctx).taken, 1);
});

test('신분을 바꾸면 추적이 식는다. 검체 기록과 표적은 남는다', () => {
  const { ctx, LU } = undying();
  MK(ctx).heat = 90;
  MK(ctx).file = 5;
  LU.events.emit('identity:changed', { kind: 'wash' });
  assert.equal(MK(ctx).heat, 36);
  LU.events.emit('identity:changed', { kind: 'death' });
  assert.equal(MK(ctx).heat, 10); // 바닥 5 × 2 = 10
  assert.equal(MK(ctx).file, 5);
});

test('병원에서 죽었다 깨거나 병원 이식을 받으면 추적이 오른다', () => {
  const { ctx, LU } = undying();
  LU.undying.revive('hospital');
  assert.equal(MK(ctx).heat, LU.market.RULE.hospitalHeat);
});

test('시세는 범위 안에서 움직이고, 오래 지나도 평균 근처', () => {
  const { ctx, LU } = undying();
  const seen = [];
  for (let i = 0; i < 40; i++) {
    days(ctx, NIGHT.day + i * 10, 10);
    seen.push(MK(ctx).demand);
  }
  assert.ok(seen.every((x) => x >= 0.6 && x <= 1.6));
  assert.ok(new Set(seen).size > 5);
});

test('예전 세이브(스키마 14)에 몸값 시장 칸이 생긴다', () => {
  const ctx = loadMod();
  const lu = ctx.LU.state.ensure();
  delete lu.sys.market;
  lu.schema = 14;
  ctx.LU.state.ensure();
  assert.equal(lu.schema, ctx.LU.state.SCHEMA);
  assert.equal(lu.sys.market.heat, 0);
  assert.equal(lu.sys.market.contract, null);
});

test('몸값 시장 문장은 두 언어 모두 있다', () => {
  const { LU } = loadMod();
  const keys = [];
  for (const w of Object.keys(LU.market.GOODS)) keys.push('market.act.' + w, 'market.done.' + w, 'market.what.' + w);
  for (const k of [0, 1, 2, 3]) keys.push('market.stage.' + k, 'market.stageText.' + k, 'market.demand.' + k);
  for (const k of [1, 2, 3]) keys.push('market.report.heat' + k, 'news.market.heat' + k);
  for (const w of ['street', 'home', 'collect']) keys.push('market.taken.' + w);
  for (const lang of ['ko', 'en']) {
    LU.state.core().lang = lang;
    assert.deepEqual(keys.filter((k) => LU.t(k) === k), [], lang);
  }
});
