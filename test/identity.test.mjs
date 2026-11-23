import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod as load, dol, quietCity, quietMask } from './harness.mjs';

const loadMod = () => quietMask(quietCity(load()));
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const RICH = 100000000; // £1,000,000
const fresh = { tiredness: 0, stress: 0, stressmax: 10000, hunger: 0, thirst: 0, hygiene: 0, pain: 0 };
const CRIMES = ['assault', 'coercion', 'destruction', 'exposure', 'obstruction', 'prostitution', 'resisting', 'thievery', 'petty', 'trespassing'];
function crimeVars(values) {
  const c = {};
  for (const k of CRIMES) c[k] = { current: (values && values[k]) || 0, history: 0, daily: 0, count: 0, countHistory: 0 };
  return c;
}
const LOOK = { haircolour: 'red', hairlength: 400, hairtype: 'default', fringetype: 'default' };

function game(ctx, hours, extra, passage) {
  const V = ctx.State.variables;
  ctx.State.passage = passage || 'Bedroom';
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  ctx.LU.events.emit('passage:end', V);
  return V;
}
function withRng(LU, v, fn) {
  const r = LU.rng.random;
  LU.rng.random = typeof v === 'function' ? v : () => v;
  try {
    return fn();
  } finally {
    LU.rng.random = r;
  }
}
const I = (ctx) => ctx.LU.state.sys('identity');
const said = (LU, key) => LU.state.core().history.some((h) => h.lines.some((l) => l.key === key));

/** 졸업한 어른, 돈 넉넉히, 2일째 밤 22시 */
function adult(opts) {
  opts = opts || {};
  const ctx = loadMod();
  const { LU } = ctx;
  LU.npc.LIFE.callAt = 1000;
  for (const k of Object.keys(LU.npc.LIFE)) if (typeof LU.npc.LIFE[k] === 'number' && k !== 'callAt') LU.npc.LIFE[k] = 0;
  LU.undying.RULE.wearPerYear = 0;
  game(ctx, at(1, 22), Object.assign({ money: opts.money != null ? opts.money : RICH, crime: crimeVars(opts.crime), renttime: 7 }, LOOK));
  LU.state.sys('education').school.status = 'graduated';
  LU.conditions.apply('graduate', { severity: 1 });
  if (opts.undying) LU.undying.gain();
  const V = game(ctx, at(2, 22));
  return { ctx, LU, V };
}

/** 브로커에게서 서류를 맞추고(덧붙이기), 나올 때까지 날을 보내고 받아서 옛 이름을 버린다 */
function newName(ctx, day, tier, extra) {
  const { LU } = ctx;
  extra = extra || {};
  let V = game(ctx, at(day, 22), {}, 'LU Broker');
  withRng(LU, 0.5, () => LU.actions.run('identityOrder', tier || 'clean', V));
  if (extra.voice) LU.actions.run('identityVoice', null, V);
  if (extra.death) LU.actions.run('identityDeath', null, V);
  const ready = day + (I(ctx).order.ready - LU.state.core().day); // 저장값은 날짜 인덱스, 시험은 시작일부터 센 날
  for (let d = day + 1; d <= ready; d++) V = game(ctx, at(d, 22), {}, 'Bedroom');
  V = game(ctx, at(ready, 23), {}, 'LU Broker');
  const p = LU.actions.run('identityPickup', null, V);
  const r = withRng(LU, extra.rng != null ? extra.rng : 0.5, () => LU.actions.run('identitySwitch', null, V));
  return { V, p, r, day: ready };
}

test('브로커: 울프 스트리트 골목, 밤 20~4시만, 학생에게는 서류를 안 판다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, at(2, 14), { money: RICH });
  const door = LU.actions.available('Wolf Street', V).find((a) => a.label === 'identity.broker');
  assert.equal(door.disabled, 'identity.closed');
  V = game(ctx, at(2, 22), { money: RICH });
  assert.equal(LU.actions.available('Wolf Street', V).find((a) => a.label === 'identity.broker').disabled, undefined);
  let rows = LU.actions.available('LU Broker', V);
  assert.ok(rows.some((a) => a.label === 'identity.needIndependence'));
  assert.ok(!rows.some((a) => a.id === 'identityOrder'));
  LU.state.sys('education').school.status = 'graduated';
  LU.conditions.apply('graduate', { severity: 1 });
  rows = LU.actions.available('LU Broker', V);
  assert.equal(rows.filter((a) => a.id === 'identityOrder').map((a) => a.arg).join(), 'cheap,plain,clean');
  // 현금만: 카드·계좌 돈은 안 받는다
  V.money = 100;
  assert.ok(LU.actions.available('LU Broker', V).filter((a) => a.id === 'identityOrder').every((a) => a.disabled === 'identity.cashOnly'));
});

test('서류 맞추기 → 말투 교정(날이 늘어남) → 다 되면 받기. 사망 위조는 죽지 않는 몸만', () => {
  const { ctx, LU, V } = adult();
  const before = V.money;
  withRng(LU, 0.5, () => LU.actions.run('identityOrder', 'plain', V));
  const o = I(ctx).order;
  assert.equal(o.ready, LU.state.core().day + LU.identity.TIER.plain.days);
  assert.equal(before - V.money, LU.identity.tierPrice('plain'));
  assert.ok(LU.actions.run('identityVoice', null, V));
  assert.equal(o.ready, LU.state.core().day + LU.identity.TIER.plain.days + LU.identity.RULE.voice.days);
  assert.equal(LU.actions.available('LU Broker', V).some((a) => a.id === 'identityDeath'), false);
  assert.equal(LU.actions.run('identityDeath', null, V), null);
  // 아직이면 받을 수 없다
  assert.equal(LU.actions.available('LU Broker', V).some((a) => a.id === 'identityPickup'), false);
});

test('옛 이름을 버리면 직장·집·계좌·빚·전과·자격증·사람·평판이 모두 옛 이름에 남는다', () => {
  const { ctx, LU, V } = adult({ crime: { thievery: 2000 } });
  // 옛 이름으로 쌓인 것들
  LU.state.sys('housing').home = null;
  LU.economy._bank.open(V);
  LU.economy._bank.deposit(500000, V);
  LU.state.sys('economy').credit.score = 700;
  LU.economy._bank.borrow(LU.economy.offers(LU.state.sys('economy'))[0], V);
  LU.law.addRecord('fine', { crimes: ['thievery'] });
  LU.law.issueFine(30000, 'summary');
  LU.med.bill(80000, 'er');
  LU.state.sys('education').certs.push('civics');
  LU.education.syncCreds();
  LU.social.create({ src: 'street', bond: 60 });
  LU.state.sys('mask').standing = 70;
  LU.conditions.apply('disgraced', { severity: 1, until: LU.clock.now() + 99999 });
  LU.state.sys('career').job = null;
  assert.ok(LU.conditions.has('record') && LU.conditions.has('cert', 'civics'));
  const { r, V: V2 } = newName(ctx, 2, 'clean');
  assert.equal(r.key, 'identity.done.switch.wash');
  const s = I(ctx);
  assert.equal(s.gen, 1);
  assert.ok(s.name && LU.conditions.has('alias'));
  // 주거: 다른 구역 바닥 방, 4주 선불
  const h = LU.state.sys('housing').home;
  assert.ok(['jjokbang', 'gosiwon'].includes(h.type));
  assert.equal(h.due, LU.state.core().day + 28);
  // 은행: 옛 계좌·대출은 보관함, 기록 없는 점수
  const E = LU.state.sys('economy');
  assert.equal(E.bank, null);
  assert.equal(E.loan, null);
  assert.equal(E.credit.score, LU.economy.BANK.score.thin);
  assert.ok(E.past[0].loan && E.past[0].bank.balance > 0);
  // 법: 전과·벌금 사라짐, 원본 범죄 수치는 절반만 남음
  const L = LU.state.sys('law');
  assert.equal(L.record.length, 0);
  assert.equal(L.fines.length, 0);
  assert.ok(!LU.conditions.has('record'));
  assert.equal(V2.crime.thievery.current, 1000);
  // 의료·학업·사람·평판
  assert.equal(LU.state.sys('med').bills.length, 0);
  assert.equal(LU.state.sys('med').past.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(LU.state.sys('education').certs)), []);
  assert.ok(!LU.conditions.has('cert', 'civics'));
  assert.equal(LU.state.sys('social').people.length, 0);
  assert.ok(LU.state.sys('social').left.length > 0 && LU.state.sys('social').left.every((p) => p.how === 'left'));
  assert.equal(LU.state.sys('mask').standing, LU.mask.RULE.standingBase);
  assert.ok(!LU.conditions.has('disgraced'));
  // 옛 이름에 걸려 있던 것만큼 추적이 붙는다(전과·벌금)
  assert.ok(s.trail >= LU.identity.RULE.trail.base + LU.identity.RULE.trail.record);
});

test('직장이 있으면 옛 이름과 함께 그만둔 것이 된다', () => {
  const { ctx, LU } = adult();
  // 서류가 나오는 날 낮에 입사해 두고(본명 서류라 들킬 일이 없다), 그날 밤 옛 이름을 버린다
  let V = game(ctx, at(2, 22), {}, 'LU Broker');
  withRng(LU, 0.5, () => LU.actions.run('identityOrder', 'cheap', V));
  const ready = 2 + (I(ctx).order.ready - LU.state.core().day);
  for (let d = 3; d < ready; d++) game(ctx, at(d, 22));
  V = game(ctx, at(ready, 10), {}, 'Supermarket');
  withRng(LU, 0.01, () => LU.actions.run('jobApply', 'retail', V));
  assert.ok(LU.state.sys('career').job);
  assert.equal(I(ctx).burned, false);
  V = game(ctx, at(ready, 23), {}, 'LU Broker');
  LU.actions.run('identityPickup', null, V);
  withRng(LU, 0.5, () => LU.actions.run('identitySwitch', null, V));
  assert.equal(LU.state.sys('career').job, null);
  assert.equal(LU.state.sys('career').history[0].why, 'vanished');
});

test('위조 서류를 쓰다 들키면 옛 이름의 빚·사건이 돌아오고 공문서 위조로 기소된다', () => {
  const { ctx, LU, V } = adult();
  LU.economy._bank.open(V);
  LU.state.sys('economy').credit.score = 700;
  LU.economy._bank.borrow(LU.economy.offers(LU.state.sys('economy'))[0], V);
  LU.law.issueFine(30000, 'summary');
  LU.med.bill(80000, 'er');
  const { day } = newName(ctx, 2, 'cheap');
  assert.equal(LU.state.sys('law').fines.length, 0);
  // 새 이름으로 계좌를 트다가(싸구려 서류) 들킨다
  withRng(LU, 0.01, () => LU.economy._bank.open(V));
  const s = I(ctx);
  assert.equal(s.burned, true);
  assert.ok(LU.conditions.has('burnedName') && !LU.conditions.has('alias'));
  const L = LU.state.sys('law');
  assert.equal(L.fines.length, 1);
  assert.ok(L.cases.some((c) => c.type === 'criminal' && c.why === 'forgery'));
  assert.ok(L.cases.some((c) => c.type === 'civil' && c.creditor === 'bank'));
  assert.equal(LU.state.sys('med').bills.length, 1);
  assert.ok(LU.state.sys('economy').loan.owed > 0);
  // 한 번 들킨 서류는 다시 들키지 않는다(이미 탔다)
  assert.equal(LU.identity.use('police'), false);
  game(ctx, at(day + 1, 22));
  assert.ok(said(LU, 'identity.report.exposed.bank'));
});

test('옛 이름에 전과가 있으면 경찰 지문이 서류와 상관없이 맞는다', () => {
  const { ctx, LU } = adult();
  LU.law.addRecord('community', { crimes: ['thievery'] });
  newName(ctx, 2, 'clean');
  assert.equal(I(ctx).past[0].record, true);
  // 정교한 서류라 서류만으로는 거의 안 들키는 확률(0.3)에서도 지문으로 들킨다
  withRng(LU, 0.3, () => LU.identity.use('police'));
  assert.equal(I(ctx).burned, true);
});

test('사망 위조(죽지 않는 몸): 시신 하나 = 미제 파일 하나, 사람들은 장례식에 온다. 서류 나이가 젊어진다', () => {
  const { ctx, LU } = adult({ undying: true });
  LU.social.create({ src: 'street', bond: 60 });
  // 나이를 많이 먹은 몸
  LU.state.sys('life').age = 70;
  game(ctx, at(2, 22, 30), {}, 'Bedroom');
  const real = Math.round(LU.mod.value('life.age', 0));
  const { p, r } = newName(ctx, 2, 'plain', { death: true });
  assert.equal(p.key, 'identity.done.pickupDeath');
  assert.equal(r.key, 'identity.done.switch.death');
  const s = I(ctx);
  assert.equal(s.files.length, 1);
  assert.equal(s.files[0].look.colour, 'red');
  assert.ok(s.heat >= LU.identity.RULE.heat.jump);
  assert.equal(s.trail, 0); // 죽은 이름은 아무도 안 찾는다
  assert.ok(LU.state.sys('social').left.length > 0 && LU.state.sys('social').left.every((x) => x.how === 'mourned'));
  assert.ok(LU.state.sys('city').news.queue.some((x) => x.key === 'news.identity.death.closed'));
  game(ctx, at(20, 22), {}, 'Bedroom');
  const paper = Math.round(LU.mod.value('life.age', 0));
  assert.ok(paper >= 19 && paper <= 24, 'paper ' + paper + ' real ' + real);
});

test('형사: 시신이 쌓이고 얼굴이 파일 사진과 같으면 알아본다. 머리를 바꾸면 덜 닮는다', () => {
  const { ctx, LU } = adult({ undying: true });
  let day = 2;
  for (let i = 0; i < 4; i++) day = newName(ctx, day + 1, 'clean', { death: true }).day;
  const s = I(ctx);
  assert.equal(s.files.length, 4);
  const V = ctx.State.variables;
  const same = LU.identity.heatTarget(V);
  assert.ok(same >= LU.identity.RULE.heat.recognize, 'target ' + same);
  for (let d = day + 1; d <= day + 120; d += 10) game(ctx, at(d, 22));
  assert.ok(LU.conditions.has('recognized'));
  // 머리 색·길이·모양을 바꾸면 사진과 덜 닮는다
  Object.assign(V, { haircolour: 'black', hairlength: 0, hairtype: 'ruffled' });
  assert.ok(LU.identity.heatTarget(V) < same / 2);
});

test('형사 검문: 서류가 버티면 의심이 줄고, 못 버티면 들킨다', () => {
  const { ctx, LU } = adult({ undying: true });
  const { day } = newName(ctx, 2, 'clean', { death: true });
  const s = I(ctx);
  s.heat = 95;
  s.files.push(...Array.from({ length: 6 }, () => ({ day: 1, gen: 0, look: s.files[0].look, voice: false, doubted: false })));
  LU.identity.RULE.heat.stopRate = 100; // 단속 노선(law.heat < 1)이어도 검문은 반드시 걸리게
  // 버팀(검문 확률·통과 모두 낮은 수)
  withRng(LU, 0.05, () => game(ctx, at(day + 1, 22)));
  assert.equal(s.burned, false);
  assert.ok(s.stops >= 1);
  assert.ok(said(LU, 'identity.report.stopped'));
  // 못 버팀: 서류 품질 0이면 통과 확률이 0이다(난수를 번갈아 주는 식은 다른 시스템이 굴리는 횟수에 따라 어긋난다)
  s.heat = 95;
  s.q = 0;
  withRng(LU, 0.5, () => game(ctx, at(day + 2, 22)));
  assert.equal(s.burned, true);
});

test('불로불사 괴물 소문: 한 이름으로 30년이면 수군대고, 40년이면 신고가 들어온다. 이름을 바꾸면 처음부터', () => {
  const { ctx, LU } = adult({ undying: true });
  LU.identity.RULE.rumor.forcedRate = 0;
  game(ctx, at(2 + 365 * 31, 22));
  const s = I(ctx);
  assert.equal(s.rumor, 1);
  assert.ok(LU.conditions.has('agelessRumor'));
  game(ctx, at(2 + 365 * 41, 22));
  assert.equal(s.rumor, 3);
  // 본명으로 버티면 신고된다
  LU.identity.RULE.rumor.forcedRate = 1;
  game(ctx, at(2 + 365 * 41 + 1, 22));
  assert.equal(s.outed, true);
  assert.ok(said(LU, 'identity.report.outed'));
  // 이름을 바꾸면 소문은 처음부터
  LU.identity.RULE.rumor.forcedRate = 0;
  newName(ctx, 2 + 365 * 41 + 2, 'clean');
  assert.equal(s.rumor, 0);
  assert.ok(!LU.conditions.has('agelessRumor'));
});

test('싸구려 브로커는 돈만 받고 사라지기도 한다. 받은 서류를 안 쓰면 날아간다', () => {
  const { ctx, LU, V } = adult();
  withRng(LU, 0.01, () => LU.actions.run('identityOrder', 'cheap', V));
  assert.equal(I(ctx).order.scam, true);
  const ready = 2 + (I(ctx).order.ready - LU.state.core().day);
  for (let d = 3; d <= ready; d++) game(ctx, at(d, 22));
  const W = game(ctx, at(ready, 23), {}, 'LU Broker');
  assert.equal(LU.actions.run('identityPickup', null, W).key, 'identity.done.scam');
  assert.equal(I(ctx).order, null);
  // 두 번째: 받아 두고 기한을 넘긴다
  withRng(LU, 0.5, () => LU.actions.run('identityOrder', 'cheap', W));
  const r2 = ready + (I(ctx).order.ready - LU.state.core().day);
  for (let d = ready + 1; d <= r2; d++) game(ctx, at(d, 22));
  LU.actions.run('identityPickup', null, game(ctx, at(r2, 23), {}, 'LU Broker'));
  assert.equal(I(ctx).order.status, 'held');
  game(ctx, at(r2 + LU.identity.RULE.holdDays + 1, 22));
  assert.equal(I(ctx).order, null);
  assert.ok(said(LU, 'identity.report.lapsed'));
  assert.equal(I(ctx).gen, 0);
});

test('생활 창·상태 줄: 이름과 서류, 미제 파일, 형사', () => {
  const { ctx, LU } = adult({ undying: true });
  const V = ctx.State.variables;
  assert.equal(LU.panel.html(V).indexOf(LU.t('identity.title')), -1);
  newName(ctx, 2, 'plain', { death: true });
  I(ctx).heat = 85;
  LU.identity.sync();
  const h = LU.panel.html(V);
  assert.ok(h.indexOf(LU.t('identity.title')) > 0);
  assert.ok(h.indexOf(LU.t('identity.files', { n: 1 })) > 0);
  const row = LU.panel.rows(V).find((r) => r.id === 'identity');
  assert.equal(row.desc, LU.t('identity.rowDesc.heat.3'));
});

test('예전 세이브(스키마 14)에도 신분 칸과 옛 이름 보관함이 생긴다', () => {
  const { ctx, LU } = adult();
  const lu = ctx.State.variables.lu;
  lu.schema = 14;
  delete lu.sys.identity;
  delete lu.sys.law.past;
  delete lu.sys.economy.past;
  delete lu.sys.med.past;
  LU.state.ensure();
  assert.equal(lu.schema, LU.state.SCHEMA);
  assert.equal(lu.sys.identity.gen, 0);
  for (const id of ['law', 'economy', 'med']) assert.ok(Array.isArray(lu.sys[id].past), id);
});
