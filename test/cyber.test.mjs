import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

// 시작일은 토요일 07:00. at(일, 시) = 시작일부터 며칠째 몇 시 (2일째 = 월요일)
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 100000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, trauma: 0, traumamax: 5000 };
const MON = (hour) => ({ day: 2, dayIndex: 2, hour, minuteOfDay: hour * 60, weekDay: 2 });

function calm() {
  const ctx = quietHunger(quietMask(quietCity(loadMod())));
  const { LU } = ctx;
  LU.body.RULE.fluPerHour = 0;
  LU.city.RULE.mugRate = 0;
  LU.cyberData.RULE.ransom.odds = 0;
  LU.cyberData.RULE.hospital.infect = 0;
  LU.cyberData.RULE.black.infect = 0;
  LU.cyberData.RULE.sub.raise.odds = 0;
  return ctx;
}
const S = (ctx) => ctx.LU.state.sys('cyber');
function step(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
function adult(ctx, d = 2, money = 5000000) {
  const V = step(ctx, at(d, 12), { money });
  ctx.LU.conditions.apply('graduate', { severity: 1, src: 'education' });
  return V;
}
const ids = (rows) => rows.map((r) => r.id || r.label);
const lines = (LU) => (LU.state.core().summary ? LU.state.core().summary.lines.map((l) => l.key) : []);
const has = (LU, id) => LU.conditions.has(id);
const civil = (LU, creditor) => LU.state.sys('law').cases.find((c) => c.type === 'civil' && c.creditor === creditor);

test('학교를 떠나야 병원 개조 센터가 열리고, 일시불로 팔을 넣으면 인간성이 주사위만큼 깎이고 힘이 30 오른다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = step(ctx, at(2, 12), { money: 5000000 });
  assert.ok(!ids(LU.actions.available('Hospital Foyer', V, MON(12))).includes('cwDesk'), '학생은 못 본다');
  LU.conditions.apply('graduate', { severity: 1, src: 'education' });
  assert.ok(ids(LU.actions.available('Hospital Foyer', V, MON(12))).includes('cwDesk'));
  assert.ok(!has(LU, 'cwBackroom'));
  LU.actions.run('cwDesk', null, V, MON(12));
  assert.ok(has(LU, 'cwBackroom'), '센터에 가 보면 뒷골목 시술소 이야기를 듣는다');
  LU.actions.run('cwPick', 'arm', V, MON(12));
  const rows = LU.actions.available('Hospital Foyer', V, MON(12)).filter((a) => a.id === 'cwBuy');
  assert.equal(rows.map((a) => a.arg).join(), 'arm:cash:std,arm:sub:std', '직장이 없으면 회사 지원 줄은 없다');
  assert.ok(!LU.actions.available('Hospital Foyer', V, MON(12)).some((a) => a.arg === 'reflex'), '병원은 반사 신경 가속기를 안 판다');
  const power = LU.body.power(V);
  const money = V.money;
  const r = LU.actions.run('cwBuy', 'arm:cash', V, MON(12));
  assert.equal(r.key, 'cyber.done.cash');
  assert.equal(money - V.money, LU.cyber.priceOf('arm', 'hospital'));
  const s = S(ctx);
  assert.ok(s.hum >= 86 && s.hum <= 96, 'hum ' + s.hum);
  assert.equal(s.cap, 97);
  assert.ok(has(LU, 'cw_arm'));
  assert.ok(has(LU, 'cwTracked'), '병원 개조는 위치 기록이 남는다');
  assert.equal(Math.round(LU.body.power(V) - power), 30);
  // 주말·밤에는 수술하지 않는다
  LU.actions.run('cwPick', 'eye', V, MON(12));
  const sun = { day: 1, dayIndex: 1, hour: 12, minuteOfDay: 720, weekDay: 1 };
  const eye = LU.actions.available('Hospital Foyer', V, sun).find((a) => a.arg === 'eye:cash:std');
  assert.equal(eye.disabled, 'cyber.why.closed');
});

test('심리 평가: 인간성이 50 밑이면 병원은 새 개조를 넣어 주지 않는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = adult(ctx);
  S(ctx).hum = 45;
  assert.equal(LU.cyber.blocked('eye', 'hospital', 'cash', V), 'cyber.why.eval');
  assert.equal(LU.cyber.blocked('eye', 'black', 'cash', V), null, '시술소는 묻지 않는다');
});

test('구독료가 두 번 밀리면 원격으로 잠기고, 밀린 돈을 내면 풀린다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = adult(ctx);
  assert.ok(LU.cyber.install('arm', { src: 'hospital', plan: 'sub' }, V));
  const c = S(ctx).subs[0];
  assert.equal(c.left, 24);
  V = step(ctx, at(2 + 57, 12), { money: 0 });
  assert.equal(c.owe, c.fee * 2);
  assert.ok(c.lockAt != null);
  assert.ok(has(LU, 'cwOff_arm') && !has(LU, 'cw_arm'), '잠긴 팔은 효과 대신 짐이 된다');
  assert.ok(lines(LU).includes('cyber.report.locked'));
  V.money = c.owe + 1000;
  const r = LU.actions.run('cwArrears', 'arm', V, MON(12));
  assert.equal(r.key, 'cyber.done.arrears');
  assert.ok(has(LU, 'cw_arm') && !has(LU, 'cwOff_arm'));
  assert.equal(c.left, 22);
});

test('잠긴 채 56일이면 회수팀이 떼어 간다: 잘린 팔·환상통이 남고, 남은 돈은 소송, 신용점수가 깎인다', () => {
  const ctx = calm();
  const { LU } = ctx;
  adult(ctx);
  LU.cyber.install('arm', { src: 'hospital', plan: 'sub' }, ctx.State.variables);
  const score = LU.state.sys('economy').credit.score;
  const got = [];
  LU.events.on('cyber:repossessed', (e) => got.push(e));
  step(ctx, at(2 + 57, 12), { money: 0 });
  step(ctx, at(2 + 57 + 57, 12), { money: 0 });
  assert.equal(got.length, 1);
  assert.ok(!S(ctx).ware.arm);
  assert.ok(has(LU, 'limbLost_arm') && has(LU, 'phantom'));
  assert.equal(S(ctx).subs.length, 0);
  assert.ok(civil(LU, 'cyberCorp'), '개조 회사가 소송을 건다');
  assert.ok(LU.state.sys('economy').credit.score < score);
  assert.ok(lines(LU).includes('cyber.report.repo'));
  // 잘린 자리는 기본 의수로 메운다
  const V = step(ctx, at(2 + 57 + 57 + 2, 12), { money: 1000000 });
  const row = LU.actions.available('Hospital Foyer', V, MON(12));
  LU.actions.run('cwDesk', null, V, MON(12));
  const basic = LU.actions.available('Hospital Foyer', V, MON(12)).find((a) => a.arg === 'arm:basic');
  assert.ok(basic && !basic.disabled, JSON.stringify(row));
  assert.equal(LU.actions.run('cwBuy', 'arm:basic', V, MON(12)).key, 'cyber.done.basic.arm');
  assert.ok(!has(LU, 'limbLost_arm') && has(LU, 'cwBasic'));
});

test('회사 지원: 직장이 내고, 파업하는 동안 꺼지며, 3년 안에 그만두면 남은 몫을 소송한다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = adult(ctx);
  LU.conditions.apply('pos_army', { severity: 0.2, src: 'career' }); // 회사 지원은 직급(직위 상태)이 있어야 한다
  assert.equal(LU.cyber.blocked('cortex', 'hospital', 'corp', V), 'cyber.why.need.port', '뇌 칩은 신경 포트가 먼저');
  assert.ok(LU.cyber.install('port', { src: 'hospital', plan: 'cash' }, V));
  const money = V.money;
  const price = LU.cyber.priceOf('cortex', 'hospital'); // 넣은 날 값(물가가 오르기 전)
  assert.ok(LU.cyber.install('cortex', { src: 'hospital', plan: 'corp' }, V));
  assert.equal(V.money, money, '내 돈은 안 나간다');
  assert.ok(has(LU, 'cw_cortex') && has(LU, 'cwCorp'));
  assert.equal(LU.cyber.blocked('eye', 'hospital', 'corp', V), 'cyber.why.oneCorp');
  LU.events.emit('job:struck', { field: 'army' });
  assert.ok(has(LU, 'cwOff_cortex') && !has(LU, 'cw_cortex'));
  LU.events.emit('job:strikeLost', {});
  assert.ok(has(LU, 'cw_cortex'));
  step(ctx, at(2 + 365, 12));
  LU.events.emit('job:quit', { field: 'army' });
  const c = civil(LU, 'employer');
  assert.ok(c, '회사가 소송을 건다');
  assert.ok(Math.abs(c.claim - (price * 730) / 1095) < price * 0.01, c.claim + ' ' + price);
  assert.ok(!has(LU, 'cwCorp'));
});

test('암시장 개조: 현금만, 인간성이 한 번 더 깎이고, 등록이 없어 검문 수색에서 불법 개조로 걸린다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = adult(ctx, 2, 0);
  V.money = LU.cyber.priceOf('port', 'black');
  assert.ok(LU.cyber.install('port', { src: 'black' }, V), '가속기는 신경 포트가 먼저');
  S(ctx).hum = 100;
  V.money = LU.cyber.priceOf('reflex', 'black') - 10;
  assert.equal(LU.cyber.install('reflex', { src: 'black' }, V), null, '현금이 모자라면 못 넣는다');
  V.money += 10;
  LU.cyber.rand = () => 0.5;
  const r = LU.cyber.install('reflex', { src: 'black' }, V);
  assert.equal(r.lost, 3 * 4 + 4 + 4);
  assert.equal(S(ctx).hum, 80);
  assert.equal(V.money, 0);
  assert.ok(has(LU, 'cwUnreg') && !has(LU, 'cwTracked'));
  const q = { V, seize: true, found: [] };
  LU.events.emit('item:search', q);
  assert.ok(q.found.some((x) => x.k === 'cyberware'));
});

test('시술소는 개조 센터 이야기를 들은 뒤에야 메르 거리에 보인다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = adult(ctx);
  const night = { day: 2, dayIndex: 2, hour: 22, minuteOfDay: 1320, weekDay: 2 };
  assert.ok(!LU.actions.available('Mer Street', V, night).some((a) => a.to === 'LU Backroom'));
  LU.actions.run('cwDesk', null, V, MON(12));
  assert.ok(LU.actions.available('Mer Street', V, night).some((a) => a.to === 'LU Backroom'));
  assert.ok(LU.actions.available('LU Backroom', V, night).some((a) => a.id === 'cwPickB' && a.arg === 'reflex'));
  LU.actions.run('cwPickB', 'reflex', V, night);
  const rows = LU.actions.available('LU Backroom', V, night).filter((a) => a.id === 'cwBlack');
  assert.equal(rows.map((a) => a.arg).join(), 'reflex:full:cheap,reflex:full:std', '시술소는 싸구려·보통');
  assert.ok(rows.every((a) => a.disabled === 'cyber.why.need.port'));
});

test('인간성이 30 밑이면 발작한다: 거리 폭행은 폭행 수치·기소가 되고 위기 점수가 오른다', () => {
  const ctx = calm();
  const { LU } = ctx;
  adult(ctx);
  S(ctx).hum = 25; // 20 밑이면 대응반이 온다(따로 시험)
  LU.cyber.rand = () => 0;
  const cr = LU.state.sys('psych').cr;
  step(ctx, at(3, 12));
  assert.equal(S(ctx).episodes, 1);
  assert.ok(lines(LU).includes('cyber.report.episode.streetCharged'));
  assert.ok(LU.state.sys('law').cases.some((c) => c.type === 'criminal' && c.why === 'cyber_assault'));
  assert.ok(LU.state.sys('psych').cr >= cr + 15, '위기 점수 ' + LU.state.sys('psych').cr);
  assert.ok(has(LU, 'hollow'));
});

test('인간성이 50 밑이면 7일마다 아는 사람들과 멀어진다', () => {
  const ctx = calm();
  const { LU } = ctx;
  adult(ctx);
  S(ctx).hum = 40;
  LU.cyberData.RULE.hum.episode = 0;
  const got = [];
  LU.events.on('cyber:cold', (e) => got.push(e.amount));
  step(ctx, at(3, 12));
  step(ctx, at(10, 12));
  assert.equal(got.length, 1);
  assert.equal(got[0], 3);
});

test('인간성이 0에 닿으면 법원 명령으로 무기 개조를 떼어 낸다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = adult(ctx);
  LU.cyber.install('arm', { src: 'hospital', plan: 'cash' }, V);
  LU.cyber.install('eye', { src: 'hospital', plan: 'cash' }, V);
  S(ctx).hum = 0;
  step(ctx, at(3, 12));
  assert.ok(!S(ctx).ware.arm && S(ctx).ware.eye, '무기가 아닌 눈은 남는다');
  assert.ok(has(LU, 'limbLost_arm'));
  assert.equal(S(ctx).hum, 5);
  assert.ok(lines(LU).includes('cyber.report.court'));
});

test('상담이 인간성을 되돌리지만 넣은 개조만큼 줄어든 최대치까지만', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = adult(ctx);
  LU.cyber.install('arm', { src: 'hospital', plan: 'cash' }, V);
  S(ctx).hum = 40;
  LU.events.emit('psych:therapy', { kind: 'talk', days: 10 });
  assert.equal(S(ctx).hum, 46);
  S(ctx).hum = 95;
  LU.events.emit('psych:therapy', { kind: 'talk', days: 10 });
  assert.equal(S(ctx).hum, 97);
});

test('파산하면 구독 개조는 담보라 빚에 들어가고, 면책되면 떼어 간다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = adult(ctx);
  LU.cyber.install('legs', { src: 'hospital', plan: 'sub' }, V);
  const q = { claims: [], cash: 0, bank: 0, car: 0 };
  LU.events.emit('debt:tally', q);
  const cl = q.claims.find((c) => c.creditor === 'cyberCorp');
  assert.equal(cl.amount, S(ctx).subs[0].fee * 24);
  LU.events.emit('debt:discharged', {});
  assert.ok(!S(ctx).ware.legs && has(LU, 'limbLost_legs'));
  assert.equal(S(ctx).subs.length, 0);
});

test('이름을 바꾸면 구독 계약자가 사라져 바로 잠기고, 밀린 돈도 받지 않는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = adult(ctx);
  LU.cyber.install('eye', { src: 'hospital', plan: 'sub' }, V);
  LU.events.emit('identity:changed', { kind: 'wash', gen: 1, q: 0.5 });
  assert.ok(has(LU, 'cwOff_eye'));
  assert.equal(LU.cyber.payArrears('eye', V), null);
});

test('밤에 강도가 개조를 뜯어 가도 구독료는 계속 나간다', () => {
  const ctx = calm();
  const { LU } = ctx;
  adult(ctx);
  let V = step(ctx, at(2, 23), { money: 5000000 });
  LU.cyber.install('arm', { src: 'hospital', plan: 'sub' }, V);
  LU.cyber.rand = () => 0;
  LU.events.emit('city:mugged', { amount: 0 });
  assert.ok(!S(ctx).ware.arm && has(LU, 'limbLost_arm'));
  const c = S(ctx).subs[0];
  assert.ok(c && c.ghost, '계약은 남는다');
  const money = V.money;
  V = step(ctx, at(2 + 30, 12), { money });
  assert.equal(money - V.money, c.fee);
  assert.equal(c.left, 23);
});

test('다 닳으면 멈추고 정비하면 돈다. 죽지 않는 몸은 세 배 빨리 닳는다', () => {
  const ctx = calm();
  const { LU } = ctx;
  let V = adult(ctx);
  LU.cyber.install('arm', { src: 'hospital', plan: 'cash' }, V);
  V = step(ctx, at(2 + 121, 12), { money: 5000000 });
  assert.ok(S(ctx).ware.arm.broke && has(LU, 'cwOff_arm'));
  assert.ok(LU.cyber.service('arm', 'hospital', V) > 0);
  assert.ok(has(LU, 'cw_arm'));
  const b = calm();
  const Vb = adult(b);
  b.LU.cyber.install('arm', { src: 'hospital', plan: 'cash' }, Vb);
  b.LU.conditions.apply('undying', { severity: 1, src: 'undying' });
  step(b, at(2 + 41, 12));
  assert.ok(S(b).ware.arm.broke);
});

test('개조 효과가 다른 시스템 보정치로 이어진다: 다리는 경찰 따돌리기, 잘린 다리는 몸 쓰는 일', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = adult(ctx);
  LU.cyber.install('legs', { src: 'hospital', plan: 'cash' }, V);
  assert.ok(Math.abs(LU.mod.value('police.flee', 0) - 0.15) < 1e-9);
  LU.cyber.remove('legs', 'repo');
  assert.ok(LU.mod.value('body.labour', 1) < 0.5);
});

test('옛 세이브(스키마 40)에도 개조 칸이 생긴다', () => {
  const ctx = calm();
  const V = ctx.State.variables;
  V.lu = { schema: 40, core: { lang: 'ko' }, sys: {}, conds: [] };
  const lu = ctx.LU.state.ensure();
  assert.equal(lu.schema, ctx.LU.state.SCHEMA);
  assert.equal(lu.sys.cyber.hum, 100);
});

test('등급: 고급은 값 2.4배·효과 1.4배·인간성 2 덜, 싸구려는 효과 60%에 가끔 하루 멈춘다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = adult(ctx, 2, 20000000);
  assert.equal(LU.cyber.priceOf('arm', 'hospital', 'top'), Math.round(LU.pay.price(1400000 * 2.4) / 1000) * 1000);
  assert.equal(LU.cyber.blocked('arm', 'hospital', 'cash', V, 'cheap'), 'cyber.why.grade', '병원은 싸구려를 안 판다');
  assert.equal(LU.cyber.blocked('arm', 'black', 'cash', V, 'top'), 'cyber.why.grade', '시술소는 고급을 못 구한다');
  const base = LU.mod.value('body.power', 0);
  LU.cyber.rand = () => 0.5;
  const r = LU.cyber.install('arm', { src: 'hospital', plan: 'cash', grade: 'top' }, V);
  assert.equal(r.lost, 4 + 4 + 2 - 2);
  assert.ok(has(LU, 'cwTop_arm'));
  assert.ok(Math.abs(LU.mod.value('body.power', 0) - base - 42) < 1e-9, '30 × 1.4');
  LU.cyber.remove('arm', 'repo');
  assert.ok(!has(LU, 'cwTop_arm'));
  V.money = 5000000;
  LU.cyber.install('legs', { src: 'black', grade: 'cheap' }, V);
  assert.ok(Math.abs(LU.mod.value('police.flee', 0) - 0.15 * 0.6) < 1e-9, '싸구려는 60%');
  LU.cyber.rand = () => 0;
  step(ctx, at(3, 12));
  assert.ok(lines(LU).includes('cyber.report.glitch'));
  assert.ok(!LU.cyber.working('legs') && has(LU, 'cwOff_legs'), '그날은 멈춘다');
  LU.cyber.rand = () => 0.99;
  step(ctx, at(4, 12));
  assert.ok(LU.cyber.working('legs'), '다음 날 돌아온다');
});

test('팔 속 권총은 강화 의수 안에 들어가고, 의수를 떼면 같이 빠진다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = adult(ctx, 2, 10000000);
  assert.equal(LU.cyber.blocked('gun', 'black', 'cash', V), 'cyber.why.need.arm');
  assert.ok(LU.cyber.install('arm', { src: 'hospital', plan: 'cash' }, V));
  assert.ok(LU.cyber.install('gun', { src: 'black' }, V));
  assert.ok(has(LU, 'cw_gun') && has(LU, 'cwUnreg'));
  assert.ok(LU.mod.value('city.mug', 1) <= 0.5 + 1e-9);
  LU.cyber.remove('arm', 'ripped');
  assert.ok(!S(ctx).ware.gun && !has(LU, 'cw_gun'));
});

test('해독 간은 술로 상하는 간을 70% 줄이고, 발광 문신은 180일 뒤 유행이 지나 새 무늬로 되돌린다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = adult(ctx, 2, 10000000);
  LU.cyber.install('liver', { src: 'hospital', plan: 'cash' }, V);
  assert.ok(Math.abs(LU.mod.value('drink.liver', 1) - 0.3) < 1e-9);
  LU.cyber.install('glow', { src: 'hospital', plan: 'cash' }, V);
  assert.ok(!has(LU, 'cwDated'));
  step(ctx, at(2 + 181, 12), { money: 10000000 });
  assert.ok(has(LU, 'cwDated'));
  const row = LU.actions.available('Hospital Foyer', V, MON(12));
  LU.actions.run('cwDesk', null, V, MON(12));
  const re = LU.actions.available('Hospital Foyer', V, MON(12)).find((a) => a.id === 'cwService' && a.arg === 'glow:hospital');
  assert.ok(row && re && re.label === 'cyber.act.restyle');
  assert.ok(LU.cyber.service('glow', 'hospital', V) > 0);
  assert.ok(!has(LU, 'cwDated'));
});

test('인간성 20 밑 거리 발작이면 대응반이 온다: 잡히면 무기 개조를 뜯기고 기소, 따돌리면 30일 쫓긴다', () => {
  const ctx = calm();
  const { LU } = ctx;
  const V = adult(ctx, 2, 10000000);
  LU.cyber.install('blade', { src: 'black' }, V);
  LU.cyber.install('eye', { src: 'hospital', plan: 'cash' }, V);
  S(ctx).hum = 10;
  LU.cyber.rand = () => 0;
  LU.cyberData.RULE.squad.power = 1e9; // 못 따돌린다
  step(ctx, at(3, 12));
  assert.ok(lines(LU).includes('cyber.report.squad'));
  assert.ok(!S(ctx).ware.blade && S(ctx).ware.eye, '무기 개조만 뜯긴다');
  assert.ok(LU.state.sys('law').cases.some((c) => c.type === 'criminal' && c.why === 'cyber_psycho'));

  const ctx2 = calm();
  const L2 = ctx2.LU;
  adult(ctx2);
  S(ctx2).hum = 10;
  L2.cyber.rand = () => 0;
  L2.cyberData.RULE.squad.power = -1e9; // 따돌린다
  step(ctx2, at(3, 12));
  assert.ok(L2.state.core().summary.lines.some((l) => l.key === 'cyber.report.squadEscaped'));
  assert.ok(L2.conditions.has('cwHunted'));
  assert.ok(L2.mod.value('law.heat', 1) >= 1.6 - 1e-9);
  S(ctx2).hum = 60;
  L2.cyberData.RULE.squad.again = 0;
  step(ctx2, at(3 + 31, 12));
  assert.ok(!L2.conditions.has('cwHunted'), '30일이 지나면 쫓기지 않는다');
});
