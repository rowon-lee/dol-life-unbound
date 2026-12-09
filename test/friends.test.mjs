import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

// 시작일은 토요일 07:00. at(일, 시) = 시작일부터 며칠째 몇 시
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, trauma: 0, traumamax: 5000 };

/** 다른 일이 끼어들지 않게: NPC의 삶, 친구 일의 확률을 끈다. 굴림은 LU.friends.rand로 정한다 */
function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  const { LU } = ctx;
  LU.body.RULE.fluPerHour = 0;
  for (const k of Object.keys(LU.npc.LIFE)) if (typeof LU.npc.LIFE[k] === 'number' && k !== 'callAt') LU.npc.LIFE[k] = 0;
  LU.npc.LIFE.callAt = 1000;
  const R = LU.friends.RULE;
  R.need.odds = 0;
  R.need.sickOdds = 0;
  R.guar.odds = 0;
  R.secret.odds = 0;
  LU.friends.rand = () => 0;
  return ctx;
}
const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
const soc = (ctx) => ctx.LU.state.sys('social');
const lines = (LU) => LU.state.core().summary.lines.map((l) => l.key);
const ids = (rows) => rows.map((a) => a.id);
const row = (rows, id) => rows.find((a) => a.id === id);

function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  ctx.LU.events.emit('passage:end', V);
  return V;
}
function start(ctx, extra) {
  const V = step(ctx, 0, extra);
  soc(ctx).people = [];
  return V;
}

test('친구의 부탁: 친밀도 30 넘는 사람에게 일이 생긴다. 집에서 들어 주면 가까워지고, 이틀 넘기면 실망한다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = start(ctx, { money: 100000 });
  const a = LU.social.create({ bond: 50, t: 'cold', job: 'army' });
  const b = LU.social.create({ bond: 50, t: 'cold', job: 'army' });
  const c = LU.social.create({ bond: 20, t: 'cold', job: 'army' });
  LU.friends.RULE.need.odds = 1;
  V = step(ctx, at(1, 8), { money: 100000 });
  LU.friends.RULE.need.odds = 0;
  assert.ok(a.need && b.need, '친한 사람에게 일이 생긴다');
  assert.equal(c.need, undefined, '먼 사람은 부탁하지 않는다');
  assert.ok(lines(LU).some((k) => k.startsWith('fr.report.need.')));
  assert.ok(LU.panel.html(V).indexOf(LU.t('fr.st.need.' + a.need.k, { days: 2 })) > 0, '사람 칸에 부탁이 보인다');
  // 집에서 들어 준다
  const rows = LU.actions.available('Bedroom', V);
  const h = rows.filter((r) => r.id === 'frHelp');
  assert.equal(h.length, 2);
  const b0 = a.bond;
  const k = a.need.k;
  const r = LU.actions.run('frHelp', a.id, V);
  assert.equal(r.key, 'fr.done.help.' + k);
  assert.equal(a.need, null);
  assert.equal(a.favor, 1);
  assert.ok(a.bond > b0);
  assert.ok(LU.state.sys('mind').memories.some((m) => m.k === 'social:helped'));
  // 다른 한 사람은 내버려 둔다
  const b1 = b.bond;
  step(ctx, at(4, 8), { money: 100000 });
  assert.equal(b.need, null);
  assert.equal(b.letdown, 1);
  assert.ok(b.bond <= b1 - 14, b.bond + ' vs ' + b1);
  assert.ok(lines(LU).some((k2) => k2.startsWith('fr.report.letdown.')));
});

test('일자리 소개: 친밀도 45 넘는 직장인에게 부탁하면 14일 동안 채용 확률이 오르고, 30일에 한 번만 된다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = start(ctx, { money: 100000 });
  const p = LU.social.create({ bond: 70, t: 'cold', job: 'army' });
  const q = LU.social.create({ bond: 40, t: 'cold', job: 'army' });
  assert.ok(ids(LU.friends.personRows(p, 'Park', V)).includes('frRefer'));
  assert.ok(!ids(LU.friends.personRows(q, 'Park', V)).includes('frRefer'), '덜 친하면 없다');
  // 사람 줄을 펼치면 붙는다
  assert.ok(ids(LU.social.personRows(p, 'Park', V)).includes('frRefer'));
  const base = LU.mod.value('career.hire', 0);
  assert.equal(LU.actions.run('frRefer', p.id, V).key, 'fr.done.refer');
  assert.ok(Math.abs(LU.mod.value('career.hire', 0) - base - 0.2) < 1e-9);
  assert.equal(row(LU.friends.personRows(p, 'Park', V), 'frRefer').disabled, 'fr.why.referred');
  assert.equal(LU.actions.run('frRefer', p.id, V), null);
  V = step(ctx, at(16, 8), { money: 100000 });
  assert.ok(!LU.conditions.has('referred'), '14일이 지나면 끝난다');
  // 30일 뒤 다시: 친밀도가 낮고 굴림이 나쁘면 거절
  V = step(ctx, at(32, 8), { money: 100000 });
  p.bond = 46;
  p.favor = 0;
  LU.friends.rand = () => 0.99;
  assert.equal(LU.actions.run('frRefer', p.id, V).key, 'fr.done.referNo');
  assert.ok(!LU.conditions.has('referred'));
});

test('보증: 서 주면 만기에 성격대로 떼먹고, 떼먹으면 대부업체가 보증인에게 소송을 건다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = start(ctx, { money: 100000 });
  const day0 = LU.state.core().day;
  const p = LU.social.create({ bond: 60, t: 'addict', job: 'army' });
  const q = LU.social.create({ bond: 60, t: 'loyal', job: 'army' });
  const r = LU.social.create({ bond: 60, t: 'warm', job: 'army' });
  LU.friends.RULE.guar.odds = 1;
  V = step(ctx, at(1, 8), { money: 100000 });
  LU.friends.RULE.guar.odds = 0;
  assert.ok(p.guarAsk && q.guarAsk && r.guarAsk);
  assert.ok(lines(LU).includes('fr.report.guarAsk'));
  const rows = LU.friends.personRows(p, 'Park', V);
  assert.ok(ids(rows).includes('frSign') && ids(rows).includes('frRefuseGuar'));
  // 거절하면 서운해한다
  const r0 = r.bond;
  assert.equal(LU.actions.run('frRefuseGuar', r.id, V).key, 'fr.done.refuseGuar');
  assert.equal(r.guarAsk, null);
  assert.ok(r.bond < r0);
  // 서 준다
  const amount = p.guarAsk.amount;
  const b0 = p.bond;
  assert.equal(LU.actions.run('frSign', p.id, V).key, 'fr.done.sign');
  assert.ok(p.guar && p.guar.amount === amount && p.bond > b0);
  LU.friends.rand = () => 0.5; // 중독자 70%면 떼먹고, 의리 있는 사람 5%면 갚는다
  LU.actions.run('frSign', q.id, V);
  assert.ok(LU.panel.html(V).indexOf(LU.t('fr.st.guar', { price: LU.game.money(amount), days: p.guar.due - LU.state.core().day })) > 0);
  const due = Math.max(p.guar.due, q.guar.due) - day0;
  V = step(ctx, at(due + 1, 8), { money: 100000 });
  assert.equal(p.guar, null);
  assert.equal(q.guar, null);
  assert.ok(lines(LU).includes('fr.report.guarBroke'));
  assert.ok(lines(LU).includes('fr.report.guarKept'));
  const law = LU.state.sys('law');
  const c = law.cases.find((x) => x.type === 'civil' && x.creditor === 'guarantee');
  assert.ok(c, '보증인에게 민사 소송');
  assert.equal(c.claim, amount);
  assert.ok(p.bond < 30);
  // 또 떼먹으면 같은 사건에 더한다
  LU.events.emit('social:sued', { creditor: 'guarantee', amount: 5000 });
  assert.equal(c.claim, amount + 5000);
  assert.equal(law.cases.filter((x) => x.creditor === 'guarantee').length, 1);
});

test('비밀과 배신: 가까운 사람은 비밀을 알게 되고, 돌아서면 경찰에 털어놓거나 뒷말을 낸다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = start(ctx, { money: 100000 });
  const p = LU.social.create({ bond: 70, t: 'gossip', job: 'army' });
  const q = LU.social.create({ bond: 40, t: 'gossip', job: 'army' });
  const l = LU.social.create({ bond: 70, t: 'loyal', job: 'army' });
  LU.conditions.apply('crewMember', { severity: 0.2, src: 'test' });
  same(LU.friends.secrets(), ['crew']);
  LU.social.contact(p);
  LU.social.contact(q);
  LU.social.contact(l);
  same(p.knows, ['crew']);
  assert.ok(!(q.knows && q.knows.length), '덜 친하면 모른다');
  LU.social.contact(p, true);
  // 돌아선다
  p.bond = -40;
  l.bond = -40;
  LU.friends.RULE.secret.odds = 1;
  const h0 = LU.state.sys('police').heat;
  V = step(ctx, at(1, 8), { money: 100000 });
  assert.ok(lines(LU).includes('fr.report.spill.crew'));
  assert.ok(LU.state.sys('police').heat >= h0 + 10, '경찰 주목 ' + LU.state.sys('police').heat);
  same(p.knows, []);
  same(l.knows, ['crew']);
  // 경찰과 상관없는 비밀은 뒷말로
  p.knows = ['gamble'];
  V = step(ctx, at(2, 8), { money: 100000 });
  assert.ok(lines(LU).includes('fr.report.spill.gamble'));
  assert.ok(LU.conditions.has('rumor'));
});

test('같이 술: 술집에서 둘 몫을 내고 취한다. 친구면 술김에 비밀까지 털어놓는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = start(ctx, { money: 100000 });
  const p = LU.social.create({ bond: 35, t: 'cold', job: 'army' });
  assert.ok(!ids(LU.friends.personRows(p, 'Park', V)).includes('frDrink'));
  assert.ok(ids(LU.friends.personRows(p, 'Pub', V)).includes('frDrink'));
  V.drunk = 0;
  const m = V.money;
  const b0 = p.bond;
  assert.equal(LU.actions.run('frDrink', p.id, V).key, 'fr.done.drink');
  assert.equal(V.money, m - LU.pay.price(LU.friends.RULE.drink.price * 2));
  assert.equal(V.drunk, LU.friends.RULE.drink.drunk + LU.friends.RULE.drink.minutes);
  assert.ok(p.bond > b0);
  LU.conditions.apply('gambleDep', { severity: 0.4, src: 'test' });
  assert.equal(LU.actions.run('frDrink', p.id, V).key, 'fr.done.drinkTold');
  same(p.knows, ['gamble']);
  // 돈이 없으면 흐린 줄
  V.money = 0;
  assert.equal(row(LU.friends.personRows(p, 'Pub', V), 'frDrink').disabled, 'econ.notEnough');
  assert.equal(LU.actions.run('frDrink', p.id, V), null);
});

test('예전 세이브(스키마 37)의 사람에게 친구 관계 값이 생긴다', () => {
  const ctx = calm();
  const { LU } = ctx;
  start(ctx, { money: 100000 });
  const p = LU.social.create({ bond: 50 });
  delete p.favor;
  delete p.knows;
  delete p.letdown;
  LU.systems.social.migrate(soc(ctx), 37);
  assert.equal(p.favor, 0);
  assert.equal(p.letdown, 0);
  same(p.knows, []);
});
