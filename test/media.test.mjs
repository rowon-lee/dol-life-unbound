import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger, liveCorp } from './harness.mjs';

const at = (d, hh) => d * 24 + hh - 7;
const fresh = { tiredness: 0, stress: 1000, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, trauma: 0, traumamax: 5000 };

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  const { LU } = ctx;
  LU.body.RULE.fluPerHour = 0;
  LU.city.RULE.mugRate = 0;
  LU.rescue.RULE.off = true;
  LU.gangs.RULE.war.odds = 0;
  LU.media.RULE.hush.odds = 0;
  LU.media.RULE.src.job.odds = 0;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('media');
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
  LU.media.rand = () => xs[Math.min(i++, xs.length - 1)];
}
const keys = (r) => r.lines.map((l) => l.key).join(',');

test('취재거리: 넷 침입·해결사 기업 일감·보안팀 폭행·연구소 탈출이 기업별 기사 감이 되고, 같은 일은 합쳐지고 여섯까지만', () => {
  const ctx = calm();
  const { LU } = ctx;
  begin(ctx);
  LU.events.emit('net:done', { ok: true, corp: 'halcyon' });
  LU.events.emit('net:done', { ok: false, corp: 'orca' });
  assert.equal(S(ctx).leads.length, 1);
  assert.equal([S(ctx).leads[0].c, S(ctx).leads[0].k, S(ctx).leads[0].w, S(ctx).leads[0].q].join(','), 'halcyon,net,30,0.6');
  LU.events.emit('net:done', { ok: true, corp: 'halcyon' });
  assert.equal(S(ctx).leads[0].w, 35);
  LU.events.emit('corp:hit', { corp: 'veil', kind: 'beat' });
  LU.events.emit('corp:hit', { corp: 'veil', kind: 'sue' });
  LU.events.emit('lab:escaped', { days: 400 });
  LU.events.emit('street:paid', { corp: 'nova' });
  assert.equal(S(ctx).leads.map((l) => l.c + ':' + l.k).join(','), 'argent:lab,halcyon:net,nova:gig,veil:beaten');
  for (const c of ['orca', 'volta', 'argent']) LU.events.emit('net:done', { ok: true, corp: c });
  assert.equal(S(ctx).leads.length, LU.media.RULE.max);
  assert.ok(!S(ctx).leads.some((l) => l.k === 'beaten'));
  step(ctx, at(3, 12));
  assert.ok(lines(LU).includes('media.report.lead'));
});

test('자료 맞춰 보기: 근거 +0.15, 취재거리마다 하루 한 번, 들키면 기업의 눈이 오른다', () => {
  const ctx = liveCorp(calm());
  const { LU } = ctx;
  begin(ctx);
  const l = LU.media.addLead('beaten', 'veil', 20, 0.35);
  seq(LU, [0]);
  const r = LU.media.dig(l.id);
  assert.equal(r.q, 0.5);
  assert.ok(r.noticed);
  assert.equal(LU.state.sys('corp').heat.veil, LU.media.RULE.dig.heat);
  assert.equal(LU.media.digBlocked(l.id), 'media.why.dugToday');
  step(ctx, at(3, 12));
  seq(LU, [0.9]);
  assert.equal(LU.media.dig(l.id).noticed, false);
});

test('편집국: 근거 0.3 밑은 안 받고, 실리면 원고료·이름·신뢰·기자 경험, 기업의 눈이 오르고 힘이 깎이며 하루 한 번', () => {
  const ctx = liveCorp(calm());
  const { LU } = ctx;
  const V = begin(ctx, { money: 0 });
  const thin = LU.media.addLead('debt', 'halcyon', 10, 0.25);
  assert.equal(LU.media.paperBlocked(thin.id), 'media.why.thin');
  const l = LU.media.addLead('net', 'orca', 30, 0.6);
  LU.state.sys('corp').contract = 'veil';
  const pay = LU.media.payFor(l);
  const news = [];
  LU.events.on('news:item', (e) => news.push(e.key));
  const pw0 = LU.state.sys('corp').pw.orca;
  seq(LU, [0.9]);
  const r = LU.media.pitch(l.id, V);
  assert.ok(r.ok);
  assert.equal(V.money, pay);
  assert.equal(S(ctx).fame, 30 * LU.media.RULE.paper.fame);
  assert.equal(S(ctx).cred, LU.media.RULE.cred0 + LU.media.RULE.paper.cred);
  assert.equal(LU.state.sys('corp').heat.orca, 24);
  assert.ok(LU.state.sys('corp').pw.orca < pw0 - 7);
  assert.ok(news.includes('news.media.story.orca'));
  assert.ok(LU.state.sys('role').xp.media >= 6);
  assert.equal(LU.media.find(l.id), null);
  const l2 = LU.media.addLead('net', 'nova', 30, 0.6);
  assert.equal(LU.media.paperBlocked(l2.id), 'media.why.pitched');
});

test('도시 위탁을 맡은 기업 기사는 묻힐 수 있고, 근거가 약한 기사는 명예훼손 소송이 된다', () => {
  const ctx = liveCorp(calm());
  const { LU } = ctx;
  const V = begin(ctx, { money: 0 });
  LU.state.sys('corp').contract = 'veil';
  const l = LU.media.addLead('beaten', 'veil', 20, 0.35);
  seq(LU, [0]);
  const r = LU.media.pitch(l.id, V);
  assert.equal(r.ok, false);
  assert.equal(keys(r), 'media.paper.buried');
  assert.equal(V.money, 0);
  assert.ok(LU.media.find(l.id));
  step(ctx, at(3, 12));
  LU.state.sys('corp').contract = 'nova';
  seq(LU, [0]);
  const r2 = LU.media.pitch(l.id, V);
  assert.ok(r2.ok);
  assert.ok(keys(r2).includes('media.after.sued'));
  assert.ok(LU.state.sys('law').cases.some((c) => c.type === 'civil' && c.creditor === 'corp_veil'));
  assert.equal(S(ctx).cred, LU.media.RULE.cred0 + LU.media.RULE.paper.credWeak - LU.media.RULE.paper.credSued);
});

test('해적 방송: 돈도 이름도 없이 기업의 눈이 조금 오르고, 추적되면 이름이 드러난다. 휴대폰이 있어야 한다', () => {
  const ctx = liveCorp(calm());
  const { LU } = ctx;
  begin(ctx);
  const a = LU.media.addLead('net', 'volta', 30, 0.6);
  LU.conditions.apply('noPhone', { severity: 1 });
  assert.equal(LU.media.feedBlocked(a.id), 'media.why.phone');
  LU.conditions.remove('noPhone');
  seq(LU, [0.9]);
  const r = LU.media.feed(a.id);
  assert.equal(r.traced, false);
  assert.equal(S(ctx).fame, 0);
  assert.equal(LU.state.sys('corp').heat.volta, 9);
  const b = LU.media.addLead('net', 'argent', 30, 0.6);
  assert.equal(LU.media.feedBlocked(b.id), 'media.why.fed');
  step(ctx, at(3, 12));
  seq(LU, [0, 0.9]);
  const r2 = LU.media.feed(b.id);
  assert.ok(r2.traced);
  assert.ok(Math.abs(S(ctx).fame - 7.5) < 0.2);
  assert.ok(Math.abs(LU.state.sys('corp').heat.argent - 24) <= 1);
});

test('입막음 돈: 무게 40 넘는 취재거리가 있으면 기업이 현금을 내밀고, 받으면 취재거리가 사라지고 신뢰가 깎인다', () => {
  const ctx = liveCorp(calm());
  const { LU } = ctx;
  begin(ctx, { money: 0 });
  LU.media.addLead('lab', 'argent', 80, 0.7);
  LU.state.sys('corp').heat.argent = 30;
  LU.media.RULE.hush.odds = 1;
  seq(LU, [0]);
  const V = step(ctx, at(3, 12), { money: 0 });
  const o = S(ctx).offer;
  assert.ok(o && o.c === 'argent');
  assert.ok(lines(LU).includes('media.report.hush'));
  assert.ok(LU.media.takeHush(V));
  assert.equal(V.money, o.amount);
  assert.equal(S(ctx).leads.length, 0);
  assert.equal(S(ctx).cred, LU.media.RULE.cred0 - LU.media.RULE.hush.cred);
  assert.ok(Math.abs(LU.state.sys('corp').heat.argent - 20) < 0.5);
});

test('이름난 기자는 기업 보복 확률이 줄고, 이름은 365일 시간 상수로 잊히며 취재거리는 60일 시간 상수로 식는다', () => {
  const ctx = liveCorp(calm());
  const { LU } = ctx;
  begin(ctx);
  S(ctx).fame = 40;
  LU.media.sync();
  assert.ok(LU.conditions.has('knownJournalist'));
  assert.ok(Math.abs(LU.mod.value('corp.shield', 1) - 0.6) < 1e-9);
  LU.media.addLead('net', 'orca', 30, 0.6);
  step(ctx, at(2 + 60, 12));
  const w = S(ctx).leads[0].w;
  assert.ok(Math.abs(w - 30 * Math.exp(-1)) < 1, String(w));
  assert.ok(Math.abs(S(ctx).fame - 40 * Math.exp(-60 / 365)) < 0.5);
  step(ctx, at(2 + 200, 12));
  assert.equal(S(ctx).leads.length, 0);
  LU.events.emit('identity:changed', { kind: 'wash' });
  assert.equal(S(ctx).fame, 0);
  assert.ok(!LU.conditions.has('knownJournalist'));
});
