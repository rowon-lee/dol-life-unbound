import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol } from './harness.mjs';

// 시작일은 토요일 07:00. at(일, 시) = 시작일부터 며칠째 몇 시 (2일째 = 월요일)
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const CRIMES = ['assault', 'coercion', 'destruction', 'exposure', 'obstruction', 'prostitution', 'resisting', 'thievery', 'petty', 'trespassing'];
function crimeVars() {
  const c = {};
  for (const k of CRIMES) c[k] = { current: 0, history: 0, daily: 0, count: 0, countHistory: 0 };
  return c;
}
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0 };

function game(ctx, hours, extra, passage) {
  const V = ctx.State.variables;
  ctx.State.passage = passage || 'Bedroom';
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  ctx.LU.events.emit('passage:end', V);
  return V;
}
/** 부업만 보게: 도시·권력·강도·감기·뒷골목·경찰·탈것·가게의 우연한 일을 끈다 */
function calm(r) {
  const ctx = loadMod();
  const { LU } = ctx;
  LU.systems.survival.onTick = () => {};
  LU.body.RULE.fluPerHour = 0;
  for (const k of Object.keys(LU.npc.LIFE)) if (typeof LU.npc.LIFE[k] === 'number') LU.npc.LIFE[k] = 0;
  LU.npc.LIFE.callAt = 1000;
  LU.city.RULE.eventsPerDay = 0;
  LU.city.RULE.mugRate = 0;
  for (const p of Object.values(LU.city.PHASES)) p.next = {};
  LU.power.RULE.off = true;
  LU.mask.RULE.breakAt = [];
  LU.crew.RULE.raid.base = 0;
  LU.crew.RULE.raid.per = 0;
  LU.crew.RULE.war.rate = 0;
  LU.police.rand = () => 0.99;
  LU.vehicle.rand = () => 0.99;
  LU.business.rand = () => 0.99;
  LU.itemData.GOODS.phone.drop = 0; // 다쳐서 떨어뜨린 휴대폰이 부서지지 않게
  LU.hustle.rand = () => (r == null ? 0.99 : r);
  return ctx;
}
/** 월요일 낮 도무스 거리 */
function start(extra, hour, r) {
  const ctx = calm(r);
  const V = game(ctx, at(2, hour == null ? 12 : hour), Object.assign({ money: 0, crime: crimeVars(), outside: 1 }, extra || {}), 'Domus Street');
  return { ctx, LU: ctx.LU, V };
}
const S = (ctx) => ctx.LU.state.sys('hustle');
const law = (ctx) => ctx.LU.state.sys('law');
/** 모드 값(물가를 곱하고 £1 단위로) */
const P = (LU, x) => Math.round(LU.pay.price(x) / 100) * 100;
const day = (LU) => LU.state.core().day;
const rows = (LU, passage, V) => LU.actions.available(passage, V).filter((a) => /^hs/.test(a.id || '') || /^hustle\./.test(a.label));
/** 차례대로 돌려주는 난수(다 쓰면 마지막 값) */
function seq(LU, xs) {
  let i = 0;
  LU.hustle.rand = () => xs[Math.min(i++, xs.length - 1)];
}
function enc(ctx, id, passage) {
  S(ctx).enc = { id, at: passage || 'Domus Street' };
}
/** 다음 날로 넘긴다(정산) */
function nextDay(ctx, V, d, passage) {
  return game(ctx, at(d, 12), { money: V.money, crime: V.crime }, passage || 'Domus Street');
}
const choice = (LU, V, c) => LU.actions.run('hsEnc', c, V);
const gig = (LU, V, id) => LU.actions.run('hsGig', id, V);
function openMenu(LU, V) {
  if (!S({ LU }).menu) LU.actions.run('hsMenu', null, V);
}

test('거리 사건: 낮 거리에 들어서면 굴리고, 같은 시각 다시 그려도 다시 굴리지 않으며, 거리를 떠나면 사라진다', () => {
  const { ctx, LU, V } = start();
  rows(LU, 'Domus Street', V);
  assert.equal(S(ctx).enc, null, '0.99면 안 생김');
  LU.hustle.rand = () => 0;
  rows(LU, 'Domus Street', V);
  assert.equal(S(ctx).enc, null, '같은 화면(같은 시각)은 다시 굴리지 않음');
  game(ctx, at(2, 12, 10), { money: 0, crime: V.crime }, 'Domus Street');
  const r = rows(LU, 'Domus Street', V);
  assert.ok(S(ctx).enc, '새 시각이면 굴림');
  assert.equal(r[0].note, true);
  assert.equal(r[0].label, 'hustle.enc.' + S(ctx).enc.id);
  assert.ok(r.some((a) => a.id === 'hsEnc'));
  assert.ok(!ctx.LU.hustle.ENCOUNTERS[S(ctx).enc.id].night, '낮에는 밤 사건이 안 나옴');
  LU.hustle.rand = () => 0.99;
  rows(LU, 'Barb Street', V);
  assert.equal(S(ctx).enc, null, '다른 거리로 가면 사라짐');
});

test('거리 사건: 거리를 자주 들락날락해도 사건이 더 자주 생기지 않고, 사건 뒤 여섯 시간은 조용하다', () => {
  const { ctx, LU, V } = start();
  rows(LU, 'Domus Street', V); // 0.99: 안 생김, 굴린 시각을 적는다
  const E = LU.hustle.RULE.enc;
  const hourly = E.day; // 한 시간 몫(구역 범죄율을 곱한다)
  // 10분 뒤: 한 시간 몫의 1/6만 굴린다. 0.02보다 작으면 안 생긴다
  const tenMin = 1 - Math.pow(1 - hourly * 3, 10 / 60); // 범죄율이 세 배여도
  assert.ok(tenMin < 0.06);
  LU.hustle.rand = () => 0.06;
  for (let m = 10; m <= 50; m += 10) {
    game(ctx, at(2, 12, m), { money: 0, crime: V.crime }, 'Barb Street');
    rows(LU, 'Barb Street', V);
    game(ctx, at(2, 12, m + 5), { money: 0, crime: V.crime }, 'Domus Street');
    rows(LU, 'Domus Street', V);
    assert.equal(S(ctx).enc, null, m + '분: 들락날락으로는 안 생김');
  }
  // 사건이 생기면 그 뒤 여섯 시간은 무엇을 굴려도 안 생긴다
  LU.hustle.rand = () => 0;
  game(ctx, at(2, 14), { money: 0, crime: V.crime }, 'Domus Street');
  rows(LU, 'Domus Street', V);
  assert.ok(S(ctx).enc);
  game(ctx, at(2, 14, 10), { money: 0, crime: V.crime }, 'Barb Street');
  rows(LU, 'Barb Street', V);
  for (const h of [15, 17, 19]) {
    game(ctx, at(2, h, 30), { money: 0, crime: V.crime }, 'Domus Street');
    rows(LU, 'Domus Street', V);
    assert.equal(S(ctx).enc, null, h + '시: 조용한 동안');
  }
  game(ctx, at(2, 20, 30), { money: 0, crime: V.crime }, 'Domus Street');
  rows(LU, 'Domus Street', V);
  assert.ok(S(ctx).enc, '여섯 시간이 지나면 다시');
});

test('거리 사건: 쓰러진 사람을 두고 떠나면 30일 죄책감, 심폐소생술로 살리면 살린 기억과 신문 후보', () => {
  const { ctx, LU, V } = start();
  enc(ctx, 'collapse');
  rows(LU, 'Barb Street', V);
  assert.ok(LU.conditions.has('walkedPast'));
  assert.equal(S(ctx).guilt, day(LU) + 30);
  const news = [];
  LU.events.on('news:item', (e) => news.push(e.key));
  enc(ctx, 'collapse');
  LU.hustle.rand = () => 0.1;
  assert.equal(choice(LU, V, 'cpr').key, 'hustle.enc.collapse.cprSaved');
  assert.ok(LU.conditions.has('savedLife'));
  assert.ok(news.includes('news.hustle.cpr'));
  enc(ctx, 'collapse');
  LU.hustle.rand = () => 0.9;
  const stress = V.stress;
  assert.equal(choice(LU, V, 'call').key, 'hustle.enc.collapse.callLost');
  assert.ok(V.stress > stress, '눈앞에서 죽으면 스트레스');
});

test('거리 사건: 지갑을 챙기면 돈이 들어오고, CCTV에 찍히면 며칠 뒤 점유이탈물횡령 기소', () => {
  const { ctx, LU, V } = start();
  enc(ctx, 'wallet');
  seq(LU, [0.5, 0.1, 0]);
  const r = choice(LU, V, 'keep');
  assert.equal(r.key, 'hustle.enc.wallet.keep');
  assert.ok(V.money > 0);
  assert.equal(S(ctx).threats.length, 1);
  assert.equal(S(ctx).threats[0].why, 'hustle_wallet');
  LU.hustle.rand = () => 0.99;
  const d = S(ctx).threats[0].day - day(LU) + 2;
  nextDay(ctx, V, 2 + d);
  assert.equal(S(ctx).threats.length, 0);
  assert.ok(law(ctx).cases.some((x) => x.type === 'criminal' && x.why === 'hustle_wallet'));
  assert.ok(V.crime.thievery.current > 0, '원본 범죄 수치');
});

test('거리 사건: 지갑을 경찰서에 맡기면 사례금이 나올 수 있고, 사건은 고르면 끝난다', () => {
  const { ctx, LU, V } = start();
  enc(ctx, 'wallet');
  seq(LU, [0.1, 0.5]);
  const r = choice(LU, V, 'police');
  assert.equal(r.key, 'hustle.enc.wallet.policeReward');
  assert.ok(V.money > 0);
  assert.equal(S(ctx).enc, null);
  assert.equal(choice(LU, V, 'police'), null, '사건이 없으면 아무것도 안 함');
});

test('거리 사건: 보이스피싱 전화를 따르면 현금을 잃고(최대 £500), 야바위는 판돈을 잃거나 단속에 벌금', () => {
  const { ctx, LU, V } = start({ money: 80000 });
  enc(ctx, 'scamcall');
  choice(LU, V, 'obey');
  assert.equal(V.money, 80000 - P(LU, 50000));
  enc(ctx, 'shell');
  seq(LU, [0.5, 0.5]);
  const m = V.money;
  assert.equal(choice(LU, V, 'bet').key, 'hustle.enc.shell.betLost');
  assert.equal(V.money, m - P(LU, 2000));
  enc(ctx, 'shell');
  seq(LU, [0.05]);
  assert.equal(choice(LU, V, 'bet').key, 'hustle.enc.shell.betPolice');
  assert.ok(law(ctx).fines.some((f) => f.why === 'hustle_gambling'));
});

test('거리 사건: 시비에 먼저 주먹을 휘둘러 이기면 폭행 수치, 영상이 넘어가면 기소. 지면 맞는다', () => {
  const { ctx, LU, V } = start({ athletics: 0 }, 23);
  enc(ctx, 'fight');
  seq(LU, [0.1, 0.1, 0]);
  assert.equal(choice(LU, V, 'fight').key, 'hustle.enc.fight.fightWon');
  assert.ok(V.crime.assault.current > 0);
  assert.equal(S(ctx).threats[0].why, 'hustle_assault');
  const hits = [];
  LU.events.on('city:assaulted', (e) => hits.push(e));
  enc(ctx, 'fight');
  LU.hustle.rand = () => 0.9;
  assert.equal(choice(LU, V, 'fight').key, 'hustle.enc.fight.fightLost');
  enc(ctx, 'fight');
  assert.equal(choice(LU, V, 'run').key, 'hustle.enc.fight.runCaught');
  assert.equal(hits.length, 2);
});

test('부업 앱: 휴대폰이 있으면 펼침 줄, 펼치면 배달·대리운전·전단지, 광고를 받아 둔 동안만 고액 알바', () => {
  const { ctx, LU, V } = start();
  let r = rows(LU, 'Domus Street', V);
  assert.equal(r.map((a) => a.id).join(','), ['hsMenu'].join(','));
  openMenu(LU, V);
  r = rows(LU, 'Domus Street', V);
  assert.equal(r.filter((a) => a.id === 'hsGig').map((a) => a.arg).join(','), ['delivery', 'driver', 'flyer'].join(','));
  assert.equal(r.find((a) => a.arg === 'driver').disabled, 'hustle.why.hours', '대리운전은 밤에만');
  assert.equal(r.find((a) => a.arg === 'delivery').vars.ride, LU.t('hustle.onFoot'));
  enc(ctx, 'ad');
  choice(LU, V, 'take');
  assert.equal(S(ctx).offer, day(LU) + 7);
  r = rows(LU, 'Domus Street', V);
  assert.ok(r.some((a) => a.arg === 'courier' && !a.disabled));
  LU.conditions.apply('noPhone', { severity: 1 });
  r = rows(LU, 'Domus Street', V);
  assert.equal(r.find((a) => a.arg === 'delivery').disabled, 'hustle.why.phone', '펼친 채 휴대폰을 잃으면 막힘');
});

test('배달: 걸어서 3시간 돈이 들어오고 평점이 오르며, 비 오면 더 받는다. 사고가 나면 다치고 돈이 반, 평점이 깎인다', () => {
  const { ctx, LU, V } = start();
  openMenu(LU, V);
  const r = gig(LU, V, 'delivery');
  assert.equal(r.key, 'hustle.done.delivery.foot');
  const dry = S(ctx).earned;
  assert.ok(dry >= P(LU, 500 * 3) && dry <= P(LU, 500 * 3) * 1.2 + 100, '시간당 £5 × 3 + 팁');
  assert.equal(S(ctx).app.rating, 4.72);
  V.luWeather = { name: 'heavyPrecipitation', wet: 1 };
  gig(LU, V, 'delivery');
  assert.ok(S(ctx).earned - dry > dry, '비 오면 ×1.3');
  delete V.luWeather;
  const hurts = [];
  LU.events.on('body:hurt', (e) => hurts.push(e));
  seq(LU, [0.99, 0]);
  const c = gig(LU, V, 'delivery');
  assert.equal(c.key, 'hustle.done.deliveryCrash');
  assert.equal(hurts.length, 1);
  assert.ok(S(ctx).app.rating < 4.72);
  assert.equal(S(ctx).gigs, 3);
});

test('앱 평점: 4.3 밑이면 7일 정지(4.4로 돌아옴), 정산에 풀리고, 세 번 정지되면 영구 정지', () => {
  const { ctx, LU, V } = start();
  const a = S(ctx).app;
  a.rating = 4.35;
  openMenu(LU, V);
  seq(LU, [0.99, 0]);
  const r = gig(LU, V, 'delivery');
  assert.equal(r.key, 'hustle.done.banned');
  assert.equal(a.rating, 4.4);
  assert.equal(a.ban, day(LU) + 7);
  assert.ok(LU.conditions.has('gigBanned'));
  openMenu(LU, V);
  assert.equal(rows(LU, 'Domus Street', V).find((x) => x.arg === 'delivery').disabled, 'hustle.why.banned');
  LU.hustle.rand = () => 0.99;
  nextDay(ctx, V, 10);
  assert.equal(a.ban, null);
  assert.ok(!LU.conditions.has('gigBanned'));
  a.bans = 2;
  a.rating = 4.35;
  openMenu(LU, V);
  seq(LU, [0.99, 0]);
  assert.equal(gig(LU, V, 'delivery').key, 'hustle.done.perm');
  assert.equal(a.perm, true);
});

test('대리운전: 자동차 면허가 없거나 취했으면 못 하고, 면허가 있으면 두 건을 뛴다. 손님 차로 사고를 내면 소송', () => {
  const { ctx, LU, V } = start({ drunk: 0 }, 22);
  openMenu(LU, V);
  assert.equal(rows(LU, 'Domus Street', V).find((a) => a.arg === 'driver').disabled, 'hustle.why.carLicence');
  LU.state.sys('vehicle').lic.car = true;
  V.drunk = 100;
  assert.equal(rows(LU, 'Domus Street', V).find((a) => a.arg === 'driver').disabled, 'hustle.why.drunk');
  V.drunk = 0;
  const r = gig(LU, V, 'driver');
  assert.equal(r.key, 'hustle.done.driver.ok');
  assert.ok(S(ctx).earned >= P(LU, 2500) * 2);
  openMenu(LU, V);
  seq(LU, [0, 0.5]);
  const c = gig(LU, V, 'driver');
  assert.equal(c.key, 'hustle.done.driver.driverCrash');
  assert.ok(law(ctx).cases.some((x) => x.type === 'civil' && x.creditor === 'client'));
});

test('배달: 그 거리에 세워 둔 내 스쿠터로 뛰면 면허가 있어야 하고, 탈것이 닳는다', () => {
  const { ctx, LU, V } = start();
  const vs = LU.state.sys('vehicle');
  vs.v = { id: 99, k: 'scooter', d: 80, value: 100000, lemon: false, stolen: false, rep: null, doc: true, ins: null, taxDue: day(LU) + 300, taxOwed: 0, taxSince: null, inspectDue: day(LU) + 200, at: 'Domus Street', since: day(LU), imp: null, clamp: false, hot: null, evidence: false, bill: 0, oldName: false };
  openMenu(LU, V);
  const row = rows(LU, 'Domus Street', V).find((a) => a.arg === 'delivery');
  assert.equal(row.disabled, 'hustle.why.licence');
  assert.equal(row.vars.ride, LU.t('vehicle.model.scooter'));
  vs.lic.moped = true;
  assert.equal(gig(LU, V, 'delivery').key, 'hustle.done.delivery.moped');
  assert.ok(vs.v.d < 80);
  vs.v.at = 'Barb Street';
  openMenu(LU, V);
  assert.equal(gig(LU, V, 'delivery').key, 'hustle.done.delivery.foot', '다른 거리에 세웠으면 걸어서');
});

test('전단지: 현금으로 받고, 단속에 걸리면 불법 광고물 벌금', () => {
  const { ctx, LU, V } = start();
  openMenu(LU, V);
  assert.equal(gig(LU, V, 'flyer').key, 'hustle.done.flyer');
  assert.equal(V.money, P(LU, 1500));
  openMenu(LU, V);
  LU.hustle.rand = () => 0;
  assert.equal(gig(LU, V, 'flyer').key, 'hustle.done.flyerFined');
  assert.ok(law(ctx).fines.some((f) => f.why === 'hustle_flyer'));
});

test('인력시장: 인더스트리얼 골목 새벽 5~7시만, 안 뽑히기도 하고, 떼인 일당은 7일 뒤 받거나 잃는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = game(ctx, at(2, 12), { money: 0, crime: crimeVars() }, 'Industrial Alleyways');
  assert.equal(rows(LU, 'Industrial Alleyways', V).length, 0);
  V = game(ctx, at(3, 5), { money: 0, crime: V.crime }, 'Industrial Alleyways');
  const r = rows(LU, 'Industrial Alleyways', V);
  assert.equal(r.map((a) => a.arg).join(','), ['labor'].join(','));
  assert.equal(gig(LU, V, 'labor').key, 'hustle.done.laborNone');
  seq(LU, [0.1, 0.5, 0.05]);
  assert.equal(gig(LU, V, 'labor').key, 'hustle.done.laborOwed');
  assert.equal(V.money, 0);
  const owed = S(ctx).owed[0];
  assert.equal(owed.amount, P(LU, 8100));
  seq(LU, [0.1, 0.5, 0.5]);
  assert.equal(gig(LU, V, 'labor').key, 'hustle.done.labor');
  assert.equal(V.money, owed.amount);
  LU.hustle.rand = () => 0.1;
  V = nextDay(ctx, V, 11, 'Industrial Alleyways');
  assert.equal(S(ctx).owed.length, 0);
  assert.equal(V.money, owed.amount * 2, '40% 안에 들면 받음');
  LU.mod.value = ((f) => (stat, base) => (stat === 'body.labour' ? 0.2 : f(stat, base)))(LU.mod.value);
  V = game(ctx, at(12, 6), { money: V.money, crime: V.crime }, 'Industrial Alleyways');
  assert.equal(rows(LU, 'Industrial Alleyways', V)[0].disabled, 'hustle.why.labour');
});

test('고액 알바: 서류 봉투는 보이스피싱 현금 수거. 할수록 잘 잡히고, 잡히면 기소와 피해자 소송', () => {
  const { ctx, LU, V } = start();
  enc(ctx, 'ad');
  choice(LU, V, 'take');
  openMenu(LU, V);
  assert.equal(gig(LU, V, 'courier').key, 'hustle.done.courierFirst');
  assert.equal(V.money, P(LU, 15000));
  assert.ok(V.crime.petty.current > 0);
  openMenu(LU, V);
  LU.hustle.rand = () => 0.15; // 두 번째는 10% + 6% = 16%
  assert.equal(gig(LU, V, 'courier').key, 'hustle.done.courier');
  assert.equal(S(ctx).threats[0].why, 'hustle_mule');
  assert.equal(S(ctx).offer, null, '잡히면 광고가 끊김');
  LU.hustle.rand = () => 0.99;
  nextDay(ctx, V, 9);
  assert.ok(law(ctx).cases.some((x) => x.type === 'criminal' && x.why === 'hustle_mule'));
  assert.ok(law(ctx).cases.some((x) => x.type === 'civil' && x.creditor === 'victims'));
});

test('이름을 바꾸면 앱 계정·기소 위협·광고는 옛 이름 몫이고, 생활 창에 부업 칸이 생긴다', () => {
  const { ctx, LU, V } = start();
  openMenu(LU, V);
  gig(LU, V, 'flyer');
  const h = LU.panel.html(V);
  assert.ok(h.includes(LU.t('hustle.title')));
  const s = S(ctx);
  s.app.perm = true;
  s.threats.push({ day: day(LU) + 2, why: 'hustle_wallet', crime: 'thievery', pts: 60 });
  s.offer = day(LU) + 5;
  LU.events.emit('identity:changed', { kind: 'wash', gen: 1, q: 0.5 });
  assert.equal(S(ctx).app.perm, false);
  assert.equal(S(ctx).threats.length, 0);
  assert.equal(S(ctx).offer, null);
});
