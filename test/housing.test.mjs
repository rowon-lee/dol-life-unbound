import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol, quietPower } from './harness.mjs';

// 시작 시각: 토요일 07:00 (harness START). at(일, 시) = 시작일부터 며칠째 몇 시
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const MON = 2;

function game(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
const ids = (acts) => acts.map((a) => a.id || a.label);

/** 졸업한 캐릭터로 월요일 10시 부동산에 선다 */
function graduate(ctx, money) {
  const { LU } = ctx;
  game(ctx, at(MON, 9, 30), { money: money || 0, renttime: 5 });
  LU.conditions.apply('graduate', { severity: 1 });
  return game(ctx, at(MON, 10));
}

/** 최근 4주 급여 기록(입주 심사)만 남긴다. 돈은 그대로 */
function wages(ctx, amount) {
  ctx.LU.state.sys('housing').wages.push({ day: ctx.LU.state.core().day, amount });
}

test('부동산: 로비에서 들어가고, 일요일에는 닫는다. 학생은 계약할 수 없다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = game(ctx, at(1, 10)); // 일요일
  assert.equal(LU.actions.available('Office Lobby', V).find((a) => a.label === 'housing.realty').disabled, 'housing.realtyClosed');
  V = game(ctx, at(MON, 10), { money: 1000000 });
  assert.equal(LU.actions.available('Office Lobby', V).find((a) => a.label === 'housing.realty').to, 'LU Realty');
  assert.equal(LU.housing.blocker('jjokbang', 'monthly', V), 'housing.needIndependence');
  LU.actions.run('houseBrowse', 'jjokbang', V);
  const row = LU.actions.available('LU Realty', V).find((a) => a.id === 'houseSign');
  assert.equal(row.disabled, 'housing.needIndependence');
});

test('독립: 졸업하면 쪽방을 잡고, 고아원 밥이 끊기고, 하베스트 스트리트에 집으로 가는 길이 생긴다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = graduate(ctx, 30000);
  const T = LU.housing.terms('jjokbang', 'monthly');
  assert.equal(T.deposit, 0);
  assert.equal(T.upfront, T.rent + T.move);
  const r = LU.actions.run('houseSign', 'jjokbang:monthly', V);
  assert.equal(r.key, 'housing.done.sign');
  assert.equal(V.money, 30000 - T.upfront);
  assert.ok(LU.conditions.has('home_jjokbang'));
  assert.ok(LU.conditions.has('movedOut'));
  assert.ok(LU.mod.value('mind.mood', 0) < 0);
  // 고아원 부엌: 식사·간식 없음, 물은 있음
  const kitchen = ids(LU.actions.available('Kitchen', V, { day: 3, dayIndex: 0, hour: 7, minuteOfDay: 420, weekDay: 2 }));
  assert.ok(kitchen.indexOf('meal') < 0 && kitchen.indexOf('snack') < 0 && kitchen.indexOf('water') >= 0);
  assert.equal(LU.actions.run('meal', null, V, { day: 3, dayIndex: 0, hour: 7, minuteOfDay: 420, weekDay: 2 }), null);
  // 집으로 가는 길과 집 안
  assert.equal(LU.actions.available('Harvest Street', V).find((a) => a.label === 'housing.goHome').to, 'LU Home');
  const home = ids(LU.actions.available('LU Home', V));
  assert.ok(home.indexOf('houseWash') >= 0 && home.indexOf('houseCook') >= 0 && home.indexOf('housing.goOut') >= 0);
  assert.ok(LU.actions.isHome('LU Home') && LU.actions.isHome('Bedroom'));
});

test('베일리: 모드 집에 사는 동안 집세 기한을 7일로 붙잡고, 고아원에서 자면 놓는다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = graduate(ctx, 30000);
  V.renttime = 0;
  assert.equal(LU.housing.blocker('jjokbang', 'monthly', V), 'housing.baileyOwed');
  V.renttime = 3;
  LU.actions.run('houseSign', 'jjokbang:monthly', V);
  LU.events.emit('passage:end', V);
  assert.equal(V.renttime, 7);
  // 고아원 침대에서 한 시간 잤다
  V.renttime = 6;
  V.location = 'home';
  V = game(ctx, at(MON, 12), { sleepStat: (V.sleepStat || 0) + 1 });
  assert.equal(LU.state.sys('housing').squat, true);
  V.renttime = 2;
  LU.events.emit('passage:end', V);
  assert.equal(V.renttime, 2);
  // 자기 집에서 다시 자면(베일리에게 밀린 게 없으면) 다시 붙잡는다
  V.location = 'lu_home';
  V = game(ctx, at(MON, 14), { sleepStat: V.sleepStat + 1 });
  assert.equal(LU.state.sys('housing').squat, false);
  LU.events.emit('passage:end', V);
  assert.equal(V.renttime, 7);
});

test('월세: 4주마다 빠지고, 4주짜리 방은 못 내고 일주일 지나면 쫓겨나 고아원으로 돌아간다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = graduate(ctx, 60000);
  LU.housingData.HOMES.gosiwon.hazards = {}; // 도둑·불 없이
  LU.actions.run('houseSign', 'gosiwon:monthly', V);
  const s = LU.state.sys('housing');
  const rent = s.home.rent;
  const before = V.money;
  V = game(ctx, at(MON + 28, 10));
  assert.equal(V.money, before - rent);
  assert.equal(s.home.arrears, 0);
  // 돈이 없다
  V.money = 0;
  ctx.LU.economy._sys && (LU.state.sys('economy').lastMoney = 0);
  V = game(ctx, at(MON + 56, 10));
  assert.equal(s.home.arrears, rent);
  assert.ok(LU.conditions.has('rentOverdue'));
  assert.ok(LU.panel.rows(V).some((r) => r.id === 'housing'));
  let evicted = null;
  LU.events.on('housing:evicted', (p) => (evicted = p));
  V = game(ctx, at(MON + 64, 10));
  assert.equal(s.home, null);
  assert.equal(evicted.why, 'arrears');
  assert.ok(!LU.conditions.has('movedOut') && !LU.conditions.has('home_gosiwon') && !LU.conditions.has('rentOverdue'));
  // 문 앞: 잠겨 있다
  const rows = LU.actions.available('LU Home', V);
  assert.equal(rows[0].label, 'housing.lockedOut');
  assert.equal(rows[1].to, 'Mer Street');
});

test('입주 심사: 오피스텔은 최근 4주 급여가 있어야 하고, 이사하면 전 집 보증금을 돌려받는다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = graduate(ctx, 2000000);
  wages(ctx, 40000);
  LU.actions.run('houseSign', 'banjiha:monthly', V);
  const s = LU.state.sys('housing');
  s.home.landlord = 'decent';
  s.home.end = LU.state.core().day; // 계약이 끝난 셈(위약금 없음)
  assert.equal(LU.housing.blocker('officetel', 'monthly', V), 'housing.screenFail');
  const T = LU.housing.terms('officetel', 'monthly');
  wages(ctx, T.monthly * 2);
  assert.equal(LU.housing.blocker('officetel', 'monthly', V), null);
  const money = V.money;
  const dep = s.home.deposit;
  const r = LU.actions.run('houseSign', 'officetel:monthly', V);
  assert.equal(r.key, 'housing.done.signBack');
  assert.equal(s.home.type, 'officetel');
  assert.ok(V.money >= money + dep * 0.97 - T.upfront - 10 && V.money <= money + dep - T.upfront);
  assert.ok(LU.conditions.has('home_officetel') && !LU.conditions.has('home_banjiha'));
});

test('계약한 집: 두 번 연속 못 내면 계약 해지, 보증금에서 밀린 돈을 빼고 돌려준다. 신용점수도 깎인다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = graduate(ctx, 1000000);
  LU.actions.run('bankOpen', null, V);
  wages(ctx, 100000);
  LU.actions.run('houseSign', 'banjiha:monthly', V);
  const s = LU.state.sys('housing');
  const h = s.home;
  const score = LU.state.sys('economy').credit.score;
  V.money = 0;
  LU.state.sys('economy').lastMoney = 0;
  LU.state.sys('economy').bank.balance = 0;
  V = game(ctx, at(MON + 28, 10));
  assert.equal(h.run, 1);
  assert.ok(s.home);
  V = game(ctx, at(MON + 56, 10));
  assert.equal(s.home, null);
  const owed = h.arrears;
  assert.ok(owed > (h.rent + h.fee) * 2); // 연체료
  assert.equal(LU.state.sys('economy').bank.balance, h.deposit - owed);
  assert.ok(LU.state.sys('economy').credit.score <= score - 50);
});

test('전세 사기: 집주인이 사기꾼이면 만기에 보증금이 사라진다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = graduate(ctx, 3000000);
  wages(ctx, 100000);
  LU.actions.run('houseSign', 'banjiha:jeonse', V);
  const s = LU.state.sys('housing');
  assert.equal(s.home.kind, 'jeonse');
  assert.equal(s.home.rent, 0);
  s.home.landlord = 'fraud';
  LU.housingData.LANDLORDS.fraud.vanish = 0; // 계약 중에는 사라지지 않게
  let fraud = null;
  LU.events.on('housing:fraud', (p) => (fraud = p));
  const dep = s.home.deposit;
  V.money = 10000000;
  V = game(ctx, at(MON + 731, 10));
  assert.equal(s.home, null);
  assert.equal(fraud.lost, dep);
});

test('재계약: 착한 집주인은 월세를 조금 올려 2년 더 산다', () => {
  // 재개발 노선 시장이 앉으면 갱신 인상이 더 붙는다. 여기서는 집주인 성격만 본다
  const ctx = quietPower(loadMod());
  const { LU } = ctx;
  let V = graduate(ctx, 2000000);
  LU.actions.run('houseSign', 'oneroom:monthly', V);
  const s = LU.state.sys('housing');
  // 심사 없이 들어온 셈: 원룸은 급여 심사가 있다
  assert.equal(s.home, null);
  wages(ctx, 200000);
  LU.actions.run('houseSign', 'oneroom:monthly', V);
  s.home.landlord = 'decent';
  LU.housingData.LANDLORDS.decent.kickOut = 0;
  const rent = s.home.rent;
  const end = s.home.end;
  V.money = 5000000;
  V = game(ctx, at(MON + 731, 10));
  assert.ok(s.home.rent > rent && s.home.rent <= rent * 1.05 + 100);
  assert.equal(s.home.end, end + 730 + (LU.state.core().day - end));
});

test('모드 집에서 자면: 쪽방은 덜 쉬고, 펜트하우스는 더 쉰다', () => {
  const tired = (type) => {
    const ctx = loadMod();
    const { LU } = ctx;
    let V = graduate(ctx, 0);
    const s = LU.state.sys('housing');
    s.home = { type, kind: 'monthly', deposit: 0, rent: 0, fee: 0, since: 0, due: 99999, end: null, landlord: 'decent', arrears: 0, run: 0, evictOn: null, notice: null, mold: 0 };
    LU.housingData.HOMES[type].noise = 0;
    V.location = 'lu_home';
    V.tiredness = 1000;
    V = game(ctx, at(MON, 18), { sleepStat: (V.sleepStat || 0) + 8 });
    return V.tiredness;
  };
  assert.ok(tired('jjokbang') > 1000);
  assert.ok(tired('penthouse') < 1000);
});

test('반지하: 큰비가 오면 잠기고 곰팡이가 피어 감기에 잘 걸린다. 닦으면 줄어든다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = graduate(ctx, 1000000);
  wages(ctx, 100000);
  LU.actions.run('houseSign', 'banjiha:monthly', V);
  const s = LU.state.sys('housing');
  LU.housingData.RULE.floodRain = 1;
  V.luWeather = { name: 'storm', air: 10, body: 37 };
  V = game(ctx, at(MON + 1, 10));
  assert.ok(LU.conditions.has('flooded'));
  assert.ok(s.home.mold >= 0.3);
  assert.ok(LU.conditions.has('mold'));
  assert.ok(LU.mod.value('body.illness', 1) > 2.5);
  const m = s.home.mold;
  LU.actions.run('houseMold', null, V);
  assert.ok(s.home.mold < m);
});

test('예전 세이브(스키마 9)에도 주거 칸이 생긴다', () => {
  const ctx = loadMod();
  const { LU, State } = ctx;
  const lu = State.variables.lu;
  lu.schema = 9;
  delete lu.sys.housing;
  LU.state.ensure();
  assert.equal(lu.schema, LU.state.SCHEMA);
  assert.equal(lu.sys.housing.home, null);
});
