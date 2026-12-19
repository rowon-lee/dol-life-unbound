import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger, liveCorp } from './harness.mjs';

const at = (d, hh) => d * 24 + hh - 7;
const fresh = { tiredness: 0, stress: 1000, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, trauma: 0, traumamax: 5000 };

function calm(live = true) {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  const { LU } = ctx;
  LU.body.RULE.fluPerHour = 0;
  LU.city.RULE.mugRate = 0;
  LU.rescue.RULE.off = true;
  LU.gangs.RULE.war.odds = 0;
  if (live) liveCorp(ctx);
  LU.corp.RULE.pw.sd = 0;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('corp');
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
function begin(ctx, extra) {
  step(ctx, at(0, 8), extra);
  return step(ctx, at(2, 12), extra);
}
const lines = (LU) => (LU.state.core().summary ? LU.state.core().summary.lines.map((l) => l.key) : []);
function seq(LU, xs) {
  let i = 0;
  LU.corp.rand = () => xs[Math.min(i++, xs.length - 1)];
}
const fakeCtx = () => {
  const out = [];
  return { days: 1, out, report: (key) => out.push(key) };
};
function grad(ctx) {
  ctx.LU.education.fill(ctx.LU.state.sys('education')).school.status = 'graduated';
  ctx.LU.conditions.apply('graduate', { severity: 1 });
}

test('도시 위탁: 힘이 가장 센 기업이 맡고 그 기업의 보정치가 걸린다. 91일 뒤 바뀌면 신문과 밤사이 요약', () => {
  const ctx = calm();
  const { LU } = ctx;
  step(ctx, at(0, 8));
  S(ctx).pw.veil = 95;
  step(ctx, at(2, 12));
  assert.equal(S(ctx).contract, 'veil');
  assert.ok(LU.conditions.has('contract_veil'));
  assert.ok(Math.abs(LU.mod.value('law.heat', 1) - 1.15) < 1e-9);
  const news = [];
  LU.events.on('news:item', (e) => news.push(e.key));
  S(ctx).pw.veil = 10;
  S(ctx).pw.halcyon = 95;
  step(ctx, at(2 + LU.corp.RULE.term + 1, 12));
  assert.equal(S(ctx).contract, 'halcyon');
  assert.ok(!LU.conditions.has('contract_veil'));
  assert.ok(LU.conditions.has('contract_halcyon'));
  assert.ok(news.includes('news.corp.contract.halcyon'));
  assert.ok(lines(LU).includes('corp.report.contract'));
});

test('기업을 건드리면 눈이 오르고 힘이 깎인다: 넷 침입·해결사 기업 일감(다른 기업이 표적)·은행 한탕. 50이면 블랙리스트', () => {
  const ctx = calm();
  const { LU } = ctx;
  begin(ctx);
  LU.events.emit('net:done', { ok: true, corp: 'halcyon' });
  assert.equal(S(ctx).heat.halcyon, 20);
  assert.ok(S(ctx).pw.halcyon < 50);
  seq(LU, [0]);
  LU.events.emit('street:paid', { corp: 'argent' });
  assert.equal(S(ctx).heat.argent, 0);
  assert.equal(S(ctx).heat.halcyon, 35);
  assert.ok(!LU.conditions.has('corpBlacklist'));
  LU.events.emit('heist:done', { k: 'bank' });
  assert.equal(S(ctx).heat.halcyon, 60);
  assert.ok(LU.conditions.has('corpBlacklist'));
  assert.ok(Math.abs(LU.mod.value('career.hire', 0) + 0.25) < 1e-9);
  LU.events.emit('heist:done', { k: 'pawn' });
  assert.equal(LU.corp.maxHeat(), 60);
});

test('꺼져 있으면(시험 기본) 다른 시스템 이벤트가 기업의 눈을 올리지 않는다', () => {
  const ctx = calm(false);
  const { LU } = ctx;
  begin(ctx);
  LU.events.emit('net:done', { ok: true, corp: 'halcyon' });
  assert.equal(S(ctx).heat.halcyon, 0);
  assert.equal(S(ctx).contract, null);
});

test('보복: 30 위 소송(법 민사 사건), 60 위 보안팀 폭행, 85 위 지우러 옴(치명 0.35) 뒤 눈 −40', () => {
  const ctx = calm();
  const { LU } = ctx;
  begin(ctx);
  const hit = [];
  LU.events.on('city:assaulted', (e) => hit.push(e));
  S(ctx).heat.orca = 40;
  seq(LU, [0, 0.5]);
  assert.equal(LU.corp.retaliate(fakeCtx(), ctx.State.variables), 'sue');
  assert.ok(LU.state.sys('law').cases.some((c) => c.type === 'civil' && c.creditor === 'corp_orca'));
  S(ctx).heat.orca = 70;
  seq(LU, [0]);
  assert.equal(LU.corp.retaliate(fakeCtx(), ctx.State.variables), 'beat');
  assert.equal(hit.at(-1).why, 'corp');
  S(ctx).heat.orca = 90;
  seq(LU, [0]);
  assert.equal(LU.corp.retaliate(fakeCtx(), ctx.State.variables), 'kill');
  assert.equal(hit.at(-1).lethal, 0.35);
  assert.equal(S(ctx).heat.orca, 50);
  S(ctx).heat.orca = 20;
  seq(LU, [0]);
  assert.equal(LU.corp.retaliate(fakeCtx(), ctx.State.variables), null);
});

test('기업의 눈은 120일 시간 상수로 식고, 이름을 바꿔도 0.6배만 남는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  begin(ctx);
  LU.corp.RULE.sue.odds = 0;
  LU.corp.RULE.beat.odds = 0;
  LU.corp.RULE.kill.odds = 0;
  S(ctx).heat.volta = 80;
  LU.events.emit('identity:changed', { kind: 'wash' });
  assert.equal(S(ctx).heat.volta, 48);
  step(ctx, at(2 + 120, 12));
  const h = S(ctx).heat.volta;
  assert.ok(h > 48 * Math.exp(-1) - 1.5 && h < 48 * Math.exp(-1) + 1.5, String(h));
});

test('기업 거주 카드: 학생·전과·기업의 눈이면 못 받고, 받으면 단속·신용 혜택, 28일마다 요금, 못 내거나 유죄면 취소·180일', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = begin(ctx, { money: 200000 });
  assert.equal(LU.corp.cardBlocked(V), 'corp.why.student');
  grad(ctx);
  S(ctx).heat.nova = 35;
  assert.equal(LU.corp.cardBlocked(V), 'corp.why.heat');
  S(ctx).heat.nova = 0;
  const fee = LU.corp.getCard(V);
  assert.equal(fee, LU.corp.cardFee());
  assert.equal(V.money, 200000 - fee);
  assert.ok(LU.conditions.has('corpCitizen'));
  assert.equal(LU.corp.cardBlocked(V), 'corp.why.have');
  const credit = LU.mod.value('econ.creditBonus', 0);
  assert.ok(credit >= 30 - 1e-9, String(credit));
  V = step(ctx, at(2 + 29, 12), { money: 200000 });
  assert.ok(S(ctx).card);
  assert.ok(lines(LU).includes('corp.report.cardPaid'));
  assert.equal(V.money, 200000 - LU.corp.cardFee());
  LU.events.emit('law:convicted', {});
  assert.equal(S(ctx).card, null);
  assert.ok(!LU.conditions.has('corpCitizen'));
  assert.equal(LU.corp.cardBlocked(V), 'corp.why.ban');
});

test('기업 거주 카드 요금을 못 내면 꺼진다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = begin(ctx, { money: 200000 });
  grad(ctx);
  assert.ok(LU.corp.getCard(V));
  step(ctx, at(2 + 29, 12), { money: 0 });
  assert.equal(S(ctx).card, null);
  assert.ok(lines(LU).includes('corp.report.cardLost.unpaid'));
});
