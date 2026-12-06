import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod as load, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

const loadMod = () => quietHunger(quietMask(quietCity(load())));
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const RICH = 100000000;
const fresh = { tiredness: 0, stress: 0, stressmax: 10000, hunger: 0, thirst: 0, hygiene: 0, pain: 0 };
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
const SOC = (LU) => LU.state.sys('social');
const I = (LU) => LU.state.sys('identity');
const said = (LU, key) => LU.state.core().history.some((h) => h.lines.some((l) => l.key === key));
const saidLike = (LU, pre) => LU.state.core().history.some((h) => h.lines.some((l) => l.key.indexOf(pre) === 0));
const seq = (xs) => {
  let i = 0;
  return () => xs[Math.min(i++, xs.length - 1)];
};
const OTHER = { haircolour: 'black', hairlength: 900, hairtype: 'messy', fringetype: 'messy' }; // 그때와 다른 머리
const memo = (LU, k) => LU.state.sys('mind').memories.some((m) => m.k === k);

/** 졸업한 어른, 2일째 밤 22시. 사람들의 삶·옛사람 마주침·소식은 멈춘다(시험마다 필요한 것만 켠다) */
function adult(opts) {
  opts = opts || {};
  const ctx = loadMod();
  const { LU } = ctx;
  LU.npc.LIFE.callAt = 1000;
  for (const k of Object.keys(LU.npc.LIFE)) if (typeof LU.npc.LIFE[k] === 'number' && k !== 'callAt') LU.npc.LIFE[k] = 0;
  const P = LU.social.past.PAST;
  P.meet = 0;
  P.lost = 0;
  P.news = [100000, 100000];
  LU.undying.RULE.wearPerYear = 0;
  LU.npc.deathPerYear = () => 0;
  game(ctx, at(1, 22), Object.assign({ money: RICH, renttime: 7 }, LOOK));
  LU.state.sys('education').school.status = 'graduated';
  LU.conditions.apply('graduate', { severity: 1 });
  if (opts.undying) LU.undying.gain();
  const V = game(ctx, at(2, 22));
  return { ctx, LU, V };
}

/** 브로커에게서 서류를 맞추고 받아서 옛 이름을 버린다 → 바꾼 날(시작일부터 센 날) */
function newName(ctx, day, extra) {
  const { LU } = ctx;
  extra = extra || {};
  let V = game(ctx, at(day, 22), {}, 'LU Broker');
  withRng(LU, 0.5, () => LU.actions.run('identityOrder', extra.tier || 'clean', V));
  if (extra.voice) LU.actions.run('identityVoice', null, V);
  if (extra.death) LU.actions.run('identityDeath', null, V);
  const ready = day + (I(LU).order.ready - LU.state.core().day);
  for (let d = day + 1; d <= ready; d++) V = game(ctx, at(d, 22));
  V = game(ctx, at(ready, 23), {}, 'LU Broker');
  LU.actions.run('identityPickup', null, V);
  withRng(LU, 0.5, () => LU.actions.run('identitySwitch', null, V));
  return ready;
}

/** 버리기 전의 가족: 배우자 하나, 아이 하나(나이), 친구 하나 */
function family(LU, kidAge) {
  const S = LU.social;
  const spouse = S.create({ src: 'street', bond: 70, rel: 'spouse', t: 'loyal', age: [30, 30] });
  const kid = S.create({ src: 'family', rel: 'child', bond: 60, t: 'gossip', age: [kidAge, kidAge] });
  kid.kin = spouse.id;
  const friend = S.create({ src: 'street', bond: 40, t: 'cold' });
  return { spouse, kid, friend };
}

test('옛 이름을 버리면 아는 사람 모두 옛사람이 되고, 그날의 관계·친밀도·얼굴을 들고 간다. 한 달이 지나도 남는다', () => {
  const { ctx, LU } = adult();
  const { spouse, kid } = family(LU, 8);
  const n = SOC(LU).people.filter((p) => !p.gone).length;
  const day = newName(ctx, 2);
  const s = SOC(LU);
  assert.equal(s.people.length, 0);
  assert.equal(s.left.length, n);
  const sp = s.left.find((p) => p.id === spouse.id);
  assert.equal(sp.was, 'spouse');
  assert.ok(sp.bond > 30); // 서류를 기다린 며칠 동안 식은 만큼
  assert.equal(sp.how, 'left');
  assert.equal(sp.gen, 0);
  assert.equal(s.left.find((p) => p.id === kid.id).was, 'child');
  assert.equal(s.faces[0].look.colour, 'red');
  game(ctx, at(day + 40, 22));
  assert.equal(SOC(LU).left.length, n);
  // 생활 창에 버린 사람들이 보인다
  const h = LU.panel.html(ctx.State.variables);
  assert.ok(h.indexOf(LU.t('soc.past.title')) > 0);
  assert.ok(h.indexOf(LU.t('soc.past.was.child.' + kid.g)) > 0);
});

test('아이: 결혼한 배우자와 사이가 괜찮으면 생긴다. 열여덟 살까지는 밖에 없고 일도 없으며, 집에서 하루 한 번 같이 있는다', () => {
  const { ctx, LU } = adult();
  const S = LU.social;
  const spouse = S.create({ src: 'street', bond: 80, rel: 'spouse', age: [30, 30] });
  spouse.since = LU.state.core().day - 400;
  Object.assign(LU.npc.LIFE, { kid: 365, kidAfter: 270, kidBond: 50, kidMax: 3, kidAge: 45, jobFind: 1 });
  game(ctx, at(3, 22));
  const kid = SOC(LU).people.find((p) => p.rel === 'child');
  assert.ok(kid, '아이가 생긴다');
  assert.equal(kid.kin, spouse.id);
  assert.equal(S.relName(kid), LU.t('soc.rel.child.' + kid.g));
  assert.ok(saidLike(LU, 'soc.report.born.'));
  assert.ok(memo(LU, 'social:child'));
  Object.assign(LU.npc.LIFE, { kid: 0 });
  game(ctx, at(4, 22));
  assert.equal(kid.job, null); // 일자리를 찾는 확률이 1이어도 아이는 일하지 않는다
  assert.equal(LU.npc.where(kid, { dayIndex: 10, minuteOfDay: 13 * 60, weekDay: 3 }), null);
  let V = game(ctx, at(5, 19), {}, 'Bedroom');
  const row = LU.actions.available('Bedroom', V).find((a) => a.id === 'socKid');
  assert.ok(row && !row.disabled);
  const r = LU.actions.run('socKid', kid.id, V);
  assert.equal(r.key, 'act.done.socKid.baby');
  assert.equal(LU.actions.available('Bedroom', V).find((a) => a.id === 'socKid').disabled, 'soc.kidDone');
  // 아기는 연락 목록에 없다
  assert.ok(!LU.actions.available('Bedroom', V).some((a) => a.id === 'socCall' && a.arg === kid.id));
});

test('버린 사람은 멀리서 늙고 죽는다: 부고가 나고, 사원에 빈소가 사흘 선다. 남으로 조문하고 무덤에 간다', () => {
  const { ctx, LU } = adult();
  const { kid } = family(LU, 8);
  const day = newName(ctx, 2);
  const P = LU.social.past;
  const k = P.byId(kid.id);
  k.born -= 60 * 365; // 버리고 온 아이가 늙었다
  LU.npc.deathPerYear = (p) => (p.id === kid.id ? 365 : 0);
  game(ctx, at(day + 1, 22));
  assert.equal(k.gone, 'dead');
  assert.ok(said(LU, 'soc.past.report.died.child'));
  assert.ok(memo(LU, 'social:childDied'));
  assert.ok(LU.state.sys('city').news.papers[0].items.some((x) => x.key === 'news.obit'));
  LU.npc.deathPerYear = () => 0;
  // 밤에는 빈소 안내만
  let V = game(ctx, at(day + 1, 23), {}, 'Temple');
  assert.ok(LU.actions.available('Temple', V).some((a) => a.label === 'act.pastFuneralClosed'));
  V = game(ctx, at(day + 2, 11), {}, 'Temple');
  const rows = LU.actions.available('Temple', V);
  assert.ok(rows.some((a) => a.id === 'pastFuneral'));
  const money = V.money;
  const r = withRng(LU, 0.99, () => LU.actions.run('pastFuneral', kid.id, V));
  assert.equal(r.key, 'act.done.pastFuneral.child');
  assert.ok(V.money < money);
  assert.ok(memo(LU, 'social:funeral'));
  assert.ok(!LU.actions.available('Temple', V).some((a) => a.id === 'pastFuneral'));
  // 빈소가 지나면 무덤이 남는다(옛 교회 묘지)
  game(ctx, at(day + 5, 22)); // 스트레스가 한 번에 쌓이지 않게 하루씩
  V = game(ctx, at(day + 6, 12), {}, 'Churchyard');
  assert.equal(SOC(LU).funerals.length, 0);
  const g = LU.actions.available('Churchyard', V).find((a) => a.id === 'pastGrave');
  assert.ok(g);
  assert.equal(LU.actions.run('pastGrave', kid.id, V).key, 'act.done.pastGrave.child');
  assert.equal(LU.actions.available('Churchyard', V).find((a) => a.id === 'pastGrave').disabled, 'soc.past.graveToday');
});

test('자식 빈소를 지키는 옛 배우자가 얼굴을 알아보면, 신고하는 성격이면 위조가 드러난다', () => {
  const { ctx, LU } = adult();
  const { spouse, kid } = family(LU, 8);
  spouse.t = 'gossip';
  const day = newName(ctx, 2);
  const P = LU.social.past;
  P.byId(kid.id).born -= 60 * 365;
  LU.npc.deathPerYear = (p) => (p.id === kid.id ? 365 : 0);
  game(ctx, at(day + 1, 22));
  LU.npc.deathPerYear = () => 0;
  const V = game(ctx, at(day + 2, 11), {}, 'Temple');
  // 머리를 그대로 두면 많이 닮았다
  assert.ok(P.similarity(P.byId(spouse.id), V) >= 0.9);
  const r = withRng(LU, 0.01, () => LU.actions.run('pastFuneral', kid.id, V));
  assert.equal(r.key, 'act.done.pastFuneralKnew.told');
  assert.equal(r.vars.other, LU.social.name(P.byId(spouse.id)));
  assert.equal(I(LU).burned, true);
  game(ctx, at(day + 3, 22));
  assert.ok(said(LU, 'identity.report.exposed.recognized'));
});

test('길에서 멀리 보이는 옛사람: 지나가기·지켜보기·다가가기. 못 알아보면 처음 보는 사람으로 다시 만난다', () => {
  const { ctx, LU } = adult();
  const { spouse } = family(LU, 8);
  const day = newName(ctx, 2);
  const P = LU.social.past;
  const sp = P.byId(spouse.id);
  const where = LU.npc.where;
  LU.npc.where = (p, now) => (p.id === spouse.id && !p.gone ? 'Park' : where(p, now));
  let V = game(ctx, at(day + 1, 13), OTHER, 'Park');
  let rows = LU.actions.available('Park', V);
  const head = rows.find((a) => a.id === 'pastSee' && a.arg === spouse.id);
  assert.ok(head && head.vars.rel === LU.t('soc.past.was.spouse'));
  LU.actions.run('pastSee', spouse.id, V);
  rows = LU.actions.available('Park', V);
  assert.ok(['pastPass', 'pastWatch', 'pastApproach'].every((id) => rows.some((a) => a.id === id)));
  // 지켜본다(못 알아봄)
  const w = withRng(LU, 0.99, () => LU.actions.run('pastWatch', spouse.id, V));
  assert.equal(w.key, 'act.done.pastWatch.alone');
  assert.ok(memo(LU, 'social:watched'));
  // 다가간다(못 알아봄) → 처음 보는 사람
  const a = withRng(LU, 0.99, () => LU.actions.run('pastApproach', spouse.id, V));
  assert.equal(a.key, 'act.done.pastStranger.kin');
  const q = LU.social.byId(sp.again);
  assert.ok(q && q.n === sp.n && q.g === sp.g && q.born === sp.born);
  assert.equal(q.rel, null);
  assert.ok(memo(LU, 'social:strangerTo'));
  // 다시 만난 뒤로는 옛사람 줄에 안 보인다(사람 목록에 있다)
  rows = LU.actions.available('Park', game(ctx, at(day + 1, 14), OTHER, 'Park'));
  assert.ok(!rows.some((a2) => a2.id === 'pastSee' && a2.arg === spouse.id));
  LU.npc.where = where;
});

test('알아봤지만 입을 다무는 사람(배우자·충실한 성격)은 신고하지 않고, 옛 이름을 찾는 손만 붙는다', () => {
  const { ctx, LU } = adult();
  const { spouse } = family(LU, 8);
  const day = newName(ctx, 2);
  const P = LU.social.past;
  const sp = P.byId(spouse.id);
  const where = LU.npc.where;
  LU.npc.where = (p, now) => (p.id === spouse.id ? 'Park' : where(p, now));
  const V = game(ctx, at(day + 1, 13), {}, 'Park');
  const trail = I(LU).trail;
  // 알아봄 굴림 0.01, 신고 굴림 0.5(충실한 배우자: 0.05 × 0.6)
  const r = withRng(LU, seq([0.01, 0.5]), () => LU.actions.run('pastApproach', spouse.id, V));
  assert.equal(r.key, 'act.done.pastApproachKnew.kept.kin');
  assert.ok(sp.knows);
  assert.equal(sp.told, false);
  assert.equal(I(LU).burned, false);
  assert.equal(I(LU).trail, trail + LU.identity.RULE.trail.seen);
  assert.ok(memo(LU, 'social:recognized'));
  // 이미 아는 사람에게 다시 다가가면 얼굴을 마주한다

  LU.actions.run('pastSee', spouse.id, V);
  assert.ok(LU.actions.available('Park', V).some((a) => a.label === 'act.pastFace'));
  assert.equal(withRng(LU, 0.5, () => LU.actions.run('pastApproach', spouse.id, V)).key, 'act.done.pastFace.left');
  LU.npc.where = where;
});

test('닮음: 머리를 바꾸고 말투를 교정하면 덜 닮는다. 늙는 몸은 해가 갈수록 얼굴이 변하고, 죽지 않는 몸은 그대로라 대신 사람들이 눈을 의심한다', () => {
  const { ctx, LU } = adult();
  const { spouse } = family(LU, 8);
  const day = newName(ctx, 2, { voice: true });
  const P = LU.social.past;
  const sp = P.byId(spouse.id);
  let V = game(ctx, at(day + 1, 12));
  const before = P.similarity(sp, V);
  assert.equal(before, 0.8); // 머리는 그대로, 말투만 다르다
  V = game(ctx, at(day + 1, 13), { haircolour: 'black', hairlength: 900 });
  assert.ok(P.similarity(sp, V) <= 0.3);
  V = game(ctx, at(day + 1, 14), LOOK);
  const c0 = P.recognizeChance(sp, V);
  sp.day -= 30 * 365; // 30년 전에 버렸다
  const aged = P.recognizeChance(sp, V);
  assert.ok(aged < c0 * 0.2, 'aged ' + aged);
  LU.undying.gain();
  const ageless = P.recognizeChance(sp, V);
  assert.ok(ageless > aged && ageless < c0, 'ageless ' + ageless);
  sp.how = 'mourned';
  assert.ok(P.recognizeChance(sp, V) < ageless);
});

test('말없이 사라지면 가까운 사람이 찾아다니고(추적이 오른다), 자란 아이는 어른이 되어 다시 찾는다', () => {
  const { ctx, LU } = adult();
  const { spouse, kid: kid0 } = family(LU, 8);
  const day = newName(ctx, 2);
  const P = LU.social.past;
  const sp = P.byId(spouse.id);
  const kid = P.byId(kid0.id);
  const trail = I(LU).trail;
  // 소식 굴림이 가장 작으면 가중치 맨 앞(찾아다님)
  const key = withRng(LU, 0.01, () => P.news(sp, LU.state.core().day));
  assert.equal(key, 'soc.past.news.searching.kin');
  assert.ok(sp.searching && sp.searched);
  assert.equal(I(LU).trail, trail + LU.identity.RULE.trail.search);
  assert.ok(memo(LU, 'social:searching'));
  // 한 번 찾아다닌 사람은 다시 같은 소식이 안 난다
  assert.notEqual(withRng(LU, 0.01, () => P.news(sp, LU.state.core().day)), 'soc.past.news.searching.kin');
  // 여덟 살에 버린 아이가 몇 년 뒤 어른이 되면 다시 찾는다
  kid.born -= 12 * 365;
  kid.day -= 5 * 365;
  assert.equal(withRng(LU, 0.01, () => P.news(kid, LU.state.core().day)), 'soc.past.news.seek');
  assert.ok(kid.searching && kid.sought);
  // 정산에서도 소식이 요약에 남는다
  P.PAST.news = [1, 1];
  kid.next = 0;
  game(ctx, at(day + 1, 22));
  assert.ok(saidLike(LU, 'soc.past.news.'));
});

test('위조가 드러나면 옛사람들도 신문에서 이름을 본다: 장례식에 왔던 사람은 등을 돌린다', () => {
  const { ctx, LU } = adult({ undying: true });
  const { spouse } = family(LU, 8);
  const day = newName(ctx, 2, { death: true });
  const sp = LU.social.past.byId(spouse.id);
  assert.equal(sp.how, 'mourned');
  LU.identity.expose('police');
  assert.ok(sp.knows);
  assert.ok(sp.bond <= -40);
  game(ctx, at(day + 1, 22));
  assert.ok(said(LU, 'soc.past.report.exposed.mourned'));
});

test('길에서 마주침(정산): 못 알아보면 멀리서 본 것만 남고, 알아보면 성격대로 신고한다', () => {
  const { ctx, LU } = adult();
  const { friend } = family(LU, 8);
  friend.t = 'gossip';
  const day = newName(ctx, 2);
  const P = LU.social.past;
  P.PAST.meet = 1;
  const f = P.byId(friend.id);
  f.bond = 40; // 서류를 기다리는 동안 식은 사이를 친구로 되돌려 둔다
  for (const x of LU.state.sys('social').left) if (x !== f) x.gone = 'lost'; // 이 시험은 친구 하나만 본다
  withRng(LU, 0.99, () => game(ctx, at(day + 1, 22), OTHER));
  assert.ok(said(LU, 'soc.past.report.seen.friend'));
  assert.equal(f.knows, false);
  withRng(LU, 0.001, () => game(ctx, at(day + 2, 22), LOOK));
  assert.ok(f.knows && f.told);
  assert.ok(said(LU, 'soc.past.report.knew.told.friend'));
  assert.equal(I(LU).burned, true);
});

test('예전 세이브(스키마 16): 이름을 바꾸고 목록에 남아 있던 사람은 옛사람으로 옮겨진다', () => {
  const { ctx, LU } = adult();
  const lu = ctx.State.variables.lu;
  const s = lu.sys.social;
  const p = LU.social.create({ src: 'street', bond: 50 });
  p.gone = 'left';
  p.goneDay = LU.state.core().day;
  delete s.left;
  delete s.funerals;
  delete s.faces;
  delete s.voice;
  lu.schema = 16;
  LU.state.ensure();
  assert.equal(lu.schema, LU.state.SCHEMA);
  assert.equal(s.left.length, 1);
  assert.equal(s.left[0].how, 'left');
  assert.ok(!s.people.includes(p));
  assert.deepEqual(JSON.parse(JSON.stringify(s.funerals)), []);
});
