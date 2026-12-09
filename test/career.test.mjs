import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod as load, dol, quietCity, quietMask, quietHunger } from './harness.mjs';
// 도시의 정리해고와 가면 붕괴가 평가·진급 시험에 끼어들지 않게
const loadMod = () => quietHunger(quietMask(quietCity(load())));
// 사람 동작(socPerson 등)은 인간관계 시험에서 따로 본다
const modActs = (LU, ...a) => LU.actions.available(...a).filter((x) => !/^(soc|law|item|gb)/.test(x.id || ''));

// 시작일은 토요일. at(일, 시) = 시작일부터 며칠째 몇 시
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const MON = 2, TUE = 3, WED = 4, THU = 5, FRI = 6, SAT = 7;
const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
const net = (n) => n - Math.floor(n * 0.045); // 급여에서 떼는 연금 보험료(연금·상속 시스템)

function game(ctx, hours, extra) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), extra || {});
  ctx.LU.clock.tick(V);
  return V;
}
function hire(ctx, day = MON, field = 'retail') {
  const { LU } = ctx;
  const V = game(ctx, at(day, 10), { money: 0, tiredness: 0, stress: 0, stressmax: 10000 });
  const roll = LU.rng.random;
  LU.rng.random = () => 0.01; // 무조건 붙게
  const r = LU.actions.run('jobApply', field, V);
  LU.rng.random = roll;
  assert.equal(r.key, 'job.done.hired');
  return V;
}
const job = (ctx) => ctx.LU.state.sys('career').job;
/** 수습을 끝낸 상태로 */
function settled(ctx) {
  job(ctx).probation = -1;
  job(ctx).probationDone = true;
}


test('요일 수 세기: 하루씩 돌지 않고 기간 안의 근무 요일을 센다', () => {
  const { LU } = loadMod();
  const sat = 738400; // 토요일
  assert.equal(LU.career.countDays(sat, sat + 6, [3, 5, 7]), 3);
  assert.equal(LU.career.countDays(sat, sat + 69, [6]), 10);
  assert.equal(LU.career.countDays(sat + 1, sat, [1]), 0);
});

test('직업 60개 넘게, 직업마다 실제 직급표 (군인 이병~대장 19단계, 회사원 인턴~회장 13단계)', () => {
  const { LU } = loadMod();
  const J = LU.career.JOBS;
  assert.ok(Object.keys(J).length >= 60);
  same([LU.career.ranksOf('army'), LU.t('job.army.0'), LU.t('job.army.18')], [19, '이병', '대장']);
  same([LU.career.ranksOf('corp'), LU.t('job.corp.0'), LU.t('job.corp.12')], [13, '인턴', '회장']);
  same([LU.t('job.police.0'), LU.t('job.police.10')], ['순경', '치안총감']);
  for (const f of Object.keys(J)) {
    const n = LU.career.ranksOf(f);
    for (let r = 0; r < n; r++) assert.notEqual(LU.t('job.' + f + '.' + r), 'job.' + f + '.' + r, f + r);
    // 시급은 직급마다 오른다
    for (let r = 1; r < n; r++) assert.ok(LU.career.wage(f, r) > LU.career.wage(f, r - 1), f + r);
    for (const k of ['field.', 'place.']) assert.notEqual(LU.t(k + f), k + f);
  }
  assert.equal(LU.career.wage('retail', 0), 683); // 2022년 최저임금(18~20세)
});

test('구인 게시판: 분야 → 직업 → 근무지·조건·직급표와 지원 링크', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, at(MON, 10));
  let acts = modActs(LU, 'LU Jobs', V);
  assert.equal(acts.filter((a) => a.id === 'jobSector').length, 8);
  assert.equal(acts.filter((a) => a.id === 'jobField').length, 0);
  assert.equal(acts[acts.length - 1].to, 'Office Lobby');
  LU.actions.run('jobSector', 'public', V);
  acts = modActs(LU, 'LU Jobs', V);
  same(acts.filter((a) => a.id === 'jobField').map((a) => a.arg).slice(0, 6), ['army', 'police', 'fire', 'civil', 'judge', 'prosecutor']);
  LU.actions.run('jobField', 'army', V);
  acts = modActs(LU, 'LU Jobs', V);
  const ladder = acts.filter((a) => /^job\.ladder/.test(a.label));
  assert.equal(ladder.length, 19);
  assert.equal(ladder[9].label, 'job.ladderRowReqHire'); // 소위: 졸업장이 있으면 바로 임관
  assert.equal(acts.find((a) => a.id === 'jobApply').disabled, undefined);
  LU.actions.run('jobField', 'judge', V);
  const apply = modActs(LU, 'LU Jobs', V).find((a) => a.id === 'jobApply');
  same([apply.arg, apply.disabled], ['judge', 'job.needQual']);
  // 다시 누르면 접힌다
  LU.actions.run('jobSector', 'public', V);
  assert.equal(modActs(LU, 'LU Jobs', V).filter((a) => a.id === 'jobField').length, 0);
});

test('입사 조건: 자격증, 졸업장, 과목 등급, 평균 성적', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, at(MON, 10), { sciencetrait: -1, mathstrait: 0, englishtrait: 0, historytrait: 0 });
  assert.equal(LU.career.blocker('retail', V), null);
  assert.equal(LU.career.blocker('corp', V).key, 'job.needCert');
  LU.conditions.apply('cert', { part: 'computer', severity: 1 });
  assert.equal(LU.career.blocker('corp', V), null);
  assert.equal(LU.career.blocker('pharmacist', V).key, 'job.needSubject');
  assert.equal(LU.career.blocker('teacher', V).key, 'job.needAvg');
  assert.equal(LU.career.blocker('doctor', V).key, 'job.needQual');
  LU.conditions.apply('credential', { part: 'health', severity: 1 });
  assert.equal(LU.career.blocker('doctor', V).key, 'job.needSubject');
  Object.assign(V, { sciencetrait: 2, mathstrait: 1, englishtrait: 1, historytrait: 1 });
  for (const f of ['doctor', 'pharmacist', 'teacher', 'journalist', 'museum']) assert.equal(LU.career.blocker(f, V), null, f);
});

test('면접: 떨어지면 그 직업은 7일 동안 다시 못 내고, 위생이 나쁘면 붙을 확률이 낮다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, at(MON, 10), { hygiene: 0 });
  const clean = LU.career.hireChance('retail', V);
  LU.conditions.apply('filthy', { severity: 1 });
  assert.ok(LU.career.hireChance('retail', V) < clean - 0.2);
  LU.rng.random = () => 0.99;
  assert.equal(LU.actions.run('jobApply', 'retail', V).key, 'job.done.rejected');
  LU.actions.run('jobSector', 'shop', V);
  LU.actions.run('jobField', 'retail', V);
  assert.equal(modActs(LU, 'LU Jobs', V).find((a) => a.id === 'jobApply').disabled, 'job.retryLater');
  LU.actions.run('jobField', 'hair', V);
  assert.equal(modActs(LU, 'LU Jobs', V).find((a) => a.id === 'jobApply').disabled, undefined);
});

test('면허직·학사장교: 자격이 있으면 그 직급으로 바로 들어간다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  game(ctx, at(MON, 10));
  assert.equal(LU.career.startRank('army'), 0);
  LU.conditions.apply('credential', { part: 'humanities', severity: 1 });
  assert.equal(LU.career.startRank('army'), 9); // 소위
  LU.conditions.apply('cert', { part: 'forklift', severity: 1 });
  assert.equal(LU.career.startRank('docks'), 1); // 지게차 기사
  LU.conditions.apply('cert', { part: 'foodHygiene', severity: 1 });
  LU.conditions.apply('cert', { part: 'cooking', severity: 1 });
  assert.equal(LU.career.startRank('chef'), 2); // 커미
  hire(ctx, MON, 'army');
  same([job(ctx).rank, LU.t('job.army.' + job(ctx).rank)], [9, '소위']);
});

test('근무: 근무 시간 창에서만 링크가 뜨고, 끝날 때까지 시간을 흘리고 급여가 쌓인다 (수습 90%)', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = hire(ctx);
  V = game(ctx, at(TUE, 15));
  assert.equal(modActs(LU, 'Supermarket', V).length, 0);
  V = game(ctx, at(TUE, 15, 45));
  const w = modActs(LU, 'Supermarket', V)[0];
  same([w.id, w.minutes, w.label], ['jobWork', 255, 'job.work']); // 15:45~20:00
  V.thirst = 1000;
  assert.equal(LU.actions.run('jobWork', null, V).key, 'job.done.work');
  assert.equal(V.thirst, 1000 - 4 * LU.career.RULE.waterPerHour); // 근무지 정수기 물
  const J = job(ctx);
  const rate = Math.round(LU.career.wage('retail', 0) * 0.9);
  assert.equal(LU.career.payRate(J, LU.state.core().day), rate);
  assert.equal(J.owed, 4 * rate);
  assert.ok(V.tiredness > 0 && V.stress > 0);
  assert.equal(J.period.n, 1);
  assert.equal(modActs(LU, 'Supermarket', V).length, 0); // 같은 날 두 번은 안 된다
  V = game(ctx, at(WED, 16, 30));
  assert.equal(modActs(LU, 'Supermarket', V).length, 0);
  V = game(ctx, at(THU, 17));
  assert.equal(modActs(LU, 'Supermarket', V)[0].label, 'job.workLate');
  const owed = J.owed;
  LU.actions.run('jobWork', null, V);
  assert.equal(J.owed, owed + 3 * LU.career.payRate(J, LU.state.core().day));
  assert.equal(J.period.late, 1);
});

test('급여: 금요일이 지나면 쌓인 급여를 준다. 계좌가 있으면 계좌로', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = hire(ctx);
  LU.actions.run('bankOpen', null, V);
  V = game(ctx, at(TUE, 16));
  LU.actions.run('jobWork', null, V);
  V = game(ctx, at(THU, 16));
  LU.actions.run('jobWork', null, V);
  const owed = job(ctx).owed;
  V = game(ctx, at(FRI, 0, 30)); // 금요일이 됨
  const eco = LU.state.sys('economy');
  assert.equal(eco.bank.balance, net(owed)); // 연금 보험료 4.5%를 떼고
  assert.equal(job(ctx).owed, 0);
  assert.ok(LU.state.core().summary.lines.some((l) => l.key === 'job.paidAccount'));
});

test('수습 중에 무단결근하면 채용 취소', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  hire(ctx);
  game(ctx, at(WED, 1)); // 화요일 빠짐
  assert.equal(job(ctx), null);
  assert.ok(LU.state.core().summary.lines.some((l) => l.key === 'job.probationFired'));
});

test('결근: 수습이 끝난 뒤에는 빠진 근무일마다 경고, 3번이면 해고', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = hire(ctx);
  settled(ctx);
  V = game(ctx, at(TUE, 16));
  LU.actions.run('jobWork', null, V);
  const owed = job(ctx).owed;
  V = game(ctx, at(FRI, 1)); // 목요일 빠짐 (금요일 급여 지급)
  assert.equal(V.money, net(owed));
  assert.equal(job(ctx).warnings, 1);
  V = game(ctx, at(SAT + 6, 1)); // 토·화 빠짐 → 3번
  assert.equal(job(ctx), null);
  assert.ok(LU.state.core().summary.lines.some((l) => l.key === 'job.fired'));
  assert.equal(LU.state.sys('career').history[0].why, 'fired');
});

test('인사평가: 4주마다 등급, 좋으면 호봉 인상', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  hire(ctx);
  settled(ctx);
  const J = job(ctx);
  J.checked = 10 ** 7; // 결근 검사는 건너뛴다
  J.period = { n: 10, score: 950, late: 0, missed: 0 }; // 평균 95 → S
  J.rankShifts = 0; // 진급 요건은 안 됨
  game(ctx, at(MON + 28, 1));
  same([J.grade, J.step, J.reviews], ['S', 4, 1]);
  assert.equal(LU.career.payRate(J), Math.round(LU.career.wage('retail', 0) * 1.04));
  assert.ok(LU.state.core().summary.lines.some((l) => l.key === 'job.review'));
  // 근무 없이 지나간 기간은 D → 경고
  game(ctx, at(MON + 56, 1));
  same([J.grade, J.warnings], ['D', 1]);
});

test('진급: 근속·근무 횟수·평가·자격을 다 채우면 심사, 자리가 나야 오른다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  hire(ctx);
  settled(ctx);
  const J = job(ctx);
  J.checked = 10 ** 7;
  J.rankShifts = 100;
  J.rankSince = -1000;
  J.period = { n: 10, score: 900, late: 0, missed: 0 };
  LU.rng.random = () => 0.99; // 자리 안 남
  game(ctx, at(MON + 28, 1));
  same([J.rank, J.waited], [0, 1]);
  assert.ok(LU.state.core().summary.lines.some((l) => l.key === 'job.noOpening'));
  LU.rng.random = () => 0.01;
  J.period = { n: 10, score: 900, late: 0, missed: 0 };
  game(ctx, at(MON + 56, 1));
  same([J.rank, LU.t('job.retail.1'), J.step, J.waited], [1, '계약직 사원', 0, 0]);
  assert.ok(LU.conditions.has('pos_retail'));
  // 주임(3)은 컴퓨터 활용 자격증이 있어야 한다
  J.rank = 2;
  J.rankSince = -1000;
  J.rankShifts = 100;
  const p = LU.career.promotion(J, LU.state.core().day);
  same(p.miss, ['qual']);
  same(p.req, [{ cert: 'computer' }]);
});

test('진급 연한은 실제처럼 길고, 위로 갈수록 자리가 적다', () => {
  const { LU } = loadMod();
  same(LU.career.tenure('army', 1), { days: 60, shifts: 13, grade: 'B' }); // 이병 2개월
  assert.equal(LU.career.tenure('corp', 4).days, 1460); // 대리 → 과장 4년
  assert.equal(LU.career.tenure('army', 18).grade, 'S'); // 대장
  const low = LU.career.openingChance('army', 1, 'A', 0);
  const general = LU.career.openingChance('army', 18, 'S', 0);
  assert.ok(low >= 0.5 && general < 0.1);
  assert.ok(LU.career.openingChance('army', 18, 'S', 4) > general * 1.9);
});

test('평가 D가 두 번 이어지면 한 단계 아래로, 맨 아래면 해고', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  hire(ctx);
  settled(ctx);
  const J = job(ctx);
  J.checked = 10 ** 7;
  J.rank = 3;
  J.dRun = 1;
  J.warnings = 0;
  game(ctx, at(MON + 28, 1)); // 근무 0번 → D
  same([J.rank, J.dRun], [2, 0]);
  assert.ok(LU.state.core().summary.lines.some((l) => l.key === 'job.demoted'));
  J.rank = 0;
  J.dRun = 1;
  J.warnings = 0;
  game(ctx, at(MON + 56, 1));
  assert.equal(job(ctx), null);
});

test('직위 권한: 마트 맨 위 직급은 모드 가게 20% 할인, 은행원은 신용 보증으로 대출 한도가 오른다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = game(ctx, at(MON, 10));
  const coffee = LU.economy.price(300);
  hire(ctx);
  const J = job(ctx);
  J.rank = 8;
  LU.conditions.apply('pos_retail', { severity: 1 });
  assert.equal(LU.economy.price(300), Math.round((coffee * 0.8) / 10) * 10);
  assert.ok(LU.career.powers(J).indexOf(LU.t('power.econ.priceMul', { v: 20 })) >= 0);
  assert.ok(LU.career.powers(J).indexOf(LU.t('power.delegate')) >= 0);
  J.rank = 4;
  assert.ok(LU.career.powers(J).indexOf(LU.t('power.econ.priceMul', { v: 10 })) >= 0);
  LU.conditions.remove('pos_retail');
  LU.actions.run('bankOpen', null, V);
  const eco = LU.state.sys('economy');
  const before = LU.economy.loanLimit(eco);
  LU.conditions.apply('pos_banker', { severity: 1 });
  assert.equal(LU.economy.effScore(eco), eco.credit.score + 150);
  assert.ok(LU.economy.loanLimit(eco) > before);
});

test('가운데 직급부터는 부하에게 근무를 맡기고 수당만 받는다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  hire(ctx);
  settled(ctx);
  const J = job(ctx);
  const V = game(ctx, at(TUE, 16));
  assert.ok(!modActs(LU, 'Supermarket', V).some((a) => a.id === 'jobDelegate'));
  J.rank = 4; // 매니저 (9단계 중 가운데)
  assert.equal(modActs(LU, 'Supermarket', V).find((a) => a.id === 'jobDelegate').minutes, 15);
  const tired = V.tiredness;
  assert.equal(LU.actions.run('jobDelegate', null, V).key, 'job.done.delegate');
  assert.equal(J.owed, Math.round(4 * LU.career.payRate(J, 0) * 0.6));
  assert.equal(V.tiredness, tired);
  assert.ok(!modActs(LU, 'Supermarket', V).some((a) => a.id === 'jobWork'));
});

test('근무지 권한 동작은 직급이 되면 하루 한 번', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  hire(ctx, MON, 'hair');
  const J = job(ctx);
  J.rank = 0;
  const V = game(ctx, at(MON, 12), { hygiene: 1500 });
  assert.ok(!modActs(LU, 'Hairdressers', V).some((a) => a.id === 'jobPerk'));
  J.rank = 1;
  assert.equal(modActs(LU, 'Hairdressers', V).find((a) => a.id === 'jobPerk').arg, 'shampoo');
  const dirty = V.hygiene;
  assert.equal(LU.actions.run('jobPerk', 'shampoo', V).key, 'perk.done.shampoo');
  assert.equal(V.hygiene, dirty - 1000);
  assert.equal(LU.actions.run('jobPerk', 'shampoo', V), null);
});

test('재택: IT 개발자(직급 3)부터 집(Bedroom)에서도 근무', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  LU.conditions.apply('cert', { part: 'computer', severity: 1 });
  hire(ctx, MON, 'it');
  settled(ctx);
  const J = job(ctx);
  const V = game(ctx, at(TUE, 16));
  assert.ok(!modActs(LU, 'Bedroom', V).some((a) => a.id === 'jobWork'));
  assert.ok(modActs(LU, 'Office Lobby', V).some((a) => a.id === 'jobWork'));
  J.rank = 2;
  assert.equal(modActs(LU, 'Bedroom', V).find((a) => a.id === 'jobWork').label, 'job.workHome');
  LU.actions.run('jobWork', null, V);
  assert.equal(J.owed, 4 * LU.career.payRate(J, 0));
});

test('모드 근무지: 부두에서 해군 기지로, 바브 스트리트에서 소방서로 들어가고 나온다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  hire(ctx, MON, 'army');
  settled(ctx);
  let V = game(ctx, at(SAT, 9));
  const enter = modActs(LU, 'Docks', V).find((a) => a.label === 'job.enter.Base');
  assert.equal(enter.to, 'LU Base');
  const acts = modActs(LU, 'LU Base', V);
  same([acts[0].id, acts[0].label], ['jobWork', 'job.workLate']);
  same([acts[acts.length - 1].label, acts[acts.length - 1].to], ['job.leavePlace', 'Docks']);
  assert.equal(modActs(LU, 'Barb Street', V).find((a) => a.label === 'job.enter.FireStation').to, 'LU Fire Station');
});

test('집에서 하는 일(작가·스트리머·번역가)은 침실에서 근무한다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  hire(ctx, MON, 'streamer');
  settled(ctx);
  const V = game(ctx, at(TUE, 20));
  const w = modActs(LU, 'Bedroom', V).find((a) => a.id === 'jobWork');
  same([w.label, w.minutes], ['job.work', 180]);
  same([LU.t('job.streamer.0'), LU.t('job.streamer.5')], ['무명 스트리머', '구독자 1000만 (다이아 버튼)']);
});

test('다시 들어가면 예전 최고 직급 바로 아래에서 시작한다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  const V = hire(ctx);
  job(ctx).rank = 5;
  LU.state.sys('career').best.retail = 5;
  LU.actions.run('jobQuit', null, V);
  assert.equal(LU.career.startRank('retail'), 4);
  assert.equal(LU.career.startRank('chef'), 0);
});

test('원본 근무지마다 평소 갈래의 나가는 길이 있어야 링크가 붙는다', () => {
  const { LU } = loadMod();
  const D = LU.careerData;
  for (const f of Object.keys(D.JOBS)) {
    const p = D.JOBS[f].place;
    assert.ok(D.EXITS[p] || D.MOD_PLACES[p] || p === 'LU Bank' || p === 'Bedroom', f + ' ' + p);
  }
});

test('그만두기: 쌓인 급여를 받고 기록에 남는다', () => {
  const ctx = loadMod();
  const { LU } = ctx;
  let V = hire(ctx);
  V = game(ctx, at(TUE, 16));
  LU.actions.run('jobWork', null, V);
  const owed = job(ctx).owed;
  V = game(ctx, at(WED, 10));
  assert.equal(LU.actions.run('jobQuit', null, V).key, 'job.done.quitPaid');
  assert.equal(V.money, net(owed));
  assert.equal(LU.state.sys('career').history[0].why, 'quit');
});
