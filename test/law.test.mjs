import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol } from './harness.mjs';

const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
// 시작일은 토요일 07:00. at(일, 시) = 시작일부터 며칠째 몇 시
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const CRIMES = ['assault', 'coercion', 'destruction', 'exposure', 'obstruction', 'prostitution', 'resisting', 'thievery', 'petty', 'trespassing'];

function crimeVars(values) {
  const c = {};
  for (const k of CRIMES) c[k] = { current: (values && values[k]) || 0, history: 0, daily: 0, count: 0, countHistory: 0 };
  return c;
}
function game(ctx, hours, extra, passage) {
  const V = ctx.State.variables;
  Object.assign(V, dol(hours, V.sleepStat || 0), extra || {});
  ctx.State.passage = passage || 'Bedroom';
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
/** 다른 시스템이 끼어들지 않게 */
function calm(ctx) {
  const { LU } = ctx;
  LU.systems.survival.onTick = () => {};
  LU.body.RULE.fluPerHour = 0;
  for (const k of Object.keys(LU.npc.LIFE)) if (typeof LU.npc.LIFE[k] === 'number') LU.npc.LIFE[k] = 0;
  LU.npc.LIFE.callAt = 1000;
  LU.power.RULE.off = true; // 권력 노선(단속·엄벌 등)의 보정치 없이 본다
  LU.city.RULE.eventsPerDay = 0;
  LU.city.RULE.mugRate = 0;
  for (const p of Object.values(LU.city.PHASES)) p.next = {};
  return ctx;
}
const law = (ctx) => ctx.LU.state.sys('law');
const lines = (LU) => LU.state.core().summary.lines.map((l) => l.key);
const ids = (acts) => acts.map((a) => a.id);
const labels = (acts) => acts.map((a) => a.label).filter((l) => l !== 'job.leavePlace');
const base = () => ({ money: 0, stress: 0, stressmax: 10000, crime: crimeVars() });

test('원본 형벌이 전과로 남는다: 판결실에서 범죄를 적어 두고, 사회봉사면 약식명령 벌금도 나온다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  let V = game(ctx, 0, base());
  V.crime = crimeVars({ thievery: 1200, petty: 400 });
  game(ctx, 1, {}, 'Police Cell');
  V.crime.thievery.current = 0; // 원본이 형벌 패시지에서 지워도
  game(ctx, 1.2, {}, 'Police Community Start');
  const s = law(ctx);
  assert.equal(s.record.length, 1);
  assert.equal(s.record[0].kind, 'community');
  same(s.record[0].crimes, ['thievery', 'petty']);
  assert.equal(s.fines.length, 1);
  assert.equal(s.fines[0].amount, 8000); // 1600 × 5 = £80
  assert.ok(Math.abs(LU.conditions.get('record').severity - 0.4) < 1e-9);
  game(ctx, 1.3, {}, 'Police Community Start');
  assert.equal(s.record.length, 1); // 같은 패시지를 다시 그려도 한 번만
  // 전과가 채용을 깎고, 경찰은 결격, 교사는 아직 아니다
  assert.ok(LU.mod.value('career.hire', 0) < -0.1);
  assert.equal(LU.career.blocker('police', V).key, 'job.barred');
  assert.ok(!LU.career.barred('teacher'));
  // 2년 뒤에는 벌금 기록이... 아니, 사회봉사는 3년
  s.fines = [];
  game(ctx, 24 * 800, {}, 'Bedroom');
  assert.ok(LU.conditions.has('record'));
  game(ctx, 24 * 1100, {}, 'Bedroom');
  assert.ok(!LU.conditions.has('record'));
  assert.equal(s.record.length, 1); // 기록 자체는 남는다(실효만)
});

test('칼 씌우기·감옥은 무겁다: 신문에 나고 소문이 돈다. 감옥엔 벌금이 없다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  let V = game(ctx, 0, base());
  V.crime = crimeVars({ assault: 6000 });
  game(ctx, 1, {}, 'Police Prison Intro');
  const s = law(ctx);
  assert.equal(s.record[0].kind, 'prison');
  assert.equal(s.fines.length, 0);
  assert.equal(LU.conditions.get('record').severity, 1);
  assert.ok(LU.conditions.has('rumor'));
  assert.ok(LU.career.barred('teacher'));
  game(ctx, 24 + 1, {}, 'Bedroom');
  const paper = LU.state.sys('city').news.papers[0];
  assert.equal(paper.items[0].key, 'news.you.prison');
});

test('벌금을 기한까지 안 내면 수배: 원본 범죄 수치가 오르고, 늦게라도 내면 올린 몫을 돌려놓는다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  let V = game(ctx, 0, base());
  const f = LU.law.issueFine(10000, 'theft');
  game(ctx, 24 * 29 + 1);
  assert.ok(!LU.conditions.has('wanted'));
  V = game(ctx, 24 * 31 + 1);
  assert.ok(LU.conditions.has('wanted'));
  assert.ok(lines(LU).includes('law.report.warrant'));
  assert.equal(V.crime.obstruction.current, 400 + 200);
  assert.equal(law(ctx).added, 600);
  // 경찰서: 낼 수 있으면 링크, 수배 중이면 자수
  V.money = 20000;
  const acts = LU.actions.available('Police Station', V);
  assert.ok(ids(acts).includes('lawPayFine'));
  assert.ok(ids(acts).includes('lawSurrender'));
  assert.equal(LU.actions.run('lawPayFine', f.n, V).key, 'law.done.payFine');
  assert.equal(V.money, 10000);
  assert.equal(V.crime.obstruction.current, 0);
  game(ctx, 24 * 31 + 2);
  assert.ok(!LU.conditions.has('wanted'));
});

test('원본 경찰에 잡혀 형을 받으면 수배 벌금은 몸으로 치른 셈', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  let V = game(ctx, 0, base());
  LU.law.issueFine(10000, 'theft');
  V = game(ctx, 24 * 31 + 1);
  assert.ok(LU.conditions.has('wanted'));
  game(ctx, 24 * 31 + 2, {}, 'Police Cell');
  game(ctx, 24 * 31 + 3, {}, 'Police Pillory Start');
  const s = law(ctx);
  assert.equal(s.fines.filter((f) => f.warrant).length, 0);
  assert.equal(s.fines.length, 1); // 새 약식명령 벌금
  assert.ok(!LU.conditions.has('wanted'));
  assert.equal(s.record[0].kind, 'pillory');
});

test('사회봉사·공개 처벌은 수배 벌금을 형의 무게만큼만 갚아 준다(큰 벌금을 지우는 구멍), 감옥은 전부', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  game(ctx, 0, base());
  LU.law.issueFine(100000, 'theft'); // £1,000
  game(ctx, 24 * 31 + 1);
  assert.ok(LU.conditions.has('wanted'));
  game(ctx, 24 * 31 + 2, {}, 'Police Cell');
  game(ctx, 24 * 31 + 3, {}, 'Police Community Start');
  const s = law(ctx);
  const left = s.fines.filter((f) => f.warrant);
  same(left.map((f) => f.amount), [100000 - LU.pay.price(LU.law.LAW.serve.community)]);
  assert.ok(LU.conditions.has('wanted'));
  game(ctx, 24 * 31 + 30, {}, 'Police Cell');
  game(ctx, 24 * 31 + 31, {}, 'Police Prison Intro');
  assert.equal(law(ctx).fines.filter((f) => f.warrant).length, 0);
});

test('정식재판: 7일 안에 법원에서 청구, 재판일(평일)에 출석하면 판결', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  let V = game(ctx, at(2, 11), base()); // 월요일 11시
  const f = LU.law.issueFine(20000, 'summary');
  let acts = LU.actions.available('LU Court', V);
  assert.ok(ids(acts).includes('lawContest'));
  assert.equal(LU.actions.run('lawContest', f.n, V).key, 'law.done.contest');
  const c = law(ctx).cases[0];
  assert.equal(c.type, 'contest');
  const wd = LU.clock.weekDay(c.hearing);
  assert.ok(wd >= 2 && wd <= 6, 'weekday ' + wd);
  assert.ok(!ids(LU.actions.available('LU Court', V)).includes('lawContest'));
  // 재판일 9시: 아직 안 들어감, 11시: 출석
  const day = c.hearing - LU.state.core().day;
  V = game(ctx, at(2 + day, 9, 30));
  let a = LU.actions.available('LU Court', V).find((x) => x.id === 'lawAttend');
  assert.equal(a.disabled, 'law.attendWait');
  V = game(ctx, at(2 + day, 11));
  a = LU.actions.available('LU Court', V).find((x) => x.id === 'lawAttend');
  assert.ok(!a.disabled);
  assert.equal(a.to, 'LU Scene');
  withRng(LU, 0.3, () => LU.actions.run('lawAttend', c.n, V)); // 0.3 → 감액
  assert.equal(law(ctx).fines[0].amount, 10000);
  assert.ok(LU.law.sceneText().length > 10);
  const exits = LU.actions.available('LU Scene', V);
  same(exits.map((x) => x.to), ['LU Court']);
  LU.actions.run('lawExit', 0, V);
  assert.equal(law(ctx).scene, null);
});

test('정식재판 무죄면 벌금과 그날 전과가 지워진다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  let V = game(ctx, at(2, 11), base());
  V.crime = crimeVars({ petty: 1000 });
  game(ctx, at(2, 11, 10), {}, 'Police Community Start');
  const f = law(ctx).fines[0];
  const c = LU.law.contest(f.n);
  const day = c.hearing - LU.state.core().day;
  V = game(ctx, at(2 + day, 11));
  withRng(LU, 0.01, () => LU.actions.run('lawAttend', c.n, V));
  assert.equal(law(ctx).fines.length, 0);
  assert.equal(law(ctx).record.length, 0);
  assert.ok(!LU.conditions.has('record'));
});

test('모드 범죄: 안 잡히면 물건을 얻고, 처음 잡히면 훈방, 다음엔 벌금과 전과, 그다음엔 기소', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  let V = game(ctx, at(2, 11), Object.assign(base(), { pain: 60, money: 10000 }));
  const steal = LU.actions.available('Pharmacy', V).find((a) => a.id === 'lawSteal');
  assert.equal(steal.to, 'LU Scene');
  // 안 잡힘: 진통제가 듣고 원본 범죄 수치가 조금 오른다
  withRng(LU, 0.99, () => LU.actions.run('lawSteal', 'painkiller', V));
  assert.ok(LU.conditions.has('painkiller'));
  assert.equal(V.pain, 30);
  assert.equal(V.crime.petty.current, 30);
  same(LU.actions.available('LU Scene', V).map((x) => x.to), ['Hospital Foyer']);
  // 잡힘(처음): 훈방, 세 배 변상
  withRng(LU, 0.01, () => LU.actions.run('lawSteal', 'bread', V));
  assert.equal(V.money, 10000 - 750);
  assert.equal(law(ctx).record.length, 0);
  same(LU.actions.available('LU Scene', V).map((x) => x.to), ['Police Station']);
  // 둘째: 벌금 + 전과
  withRng(LU, 0.01, () => LU.actions.run('lawSteal', 'bread', V));
  assert.equal(law(ctx).record[0].kind, 'fine');
  assert.equal(law(ctx).fines.length, 1);
  // 셋째: 벌금 전과(0.3)는 아직 약식, 집행유예 중이면 기소
  law(ctx).probation = LU.state.core().day + 300;
  LU.law.sync();
  withRng(LU, 0.01, () => LU.actions.run('lawSteal', 'bread', V));
  assert.equal(law(ctx).cases[0].type, 'criminal');
  assert.ok(LU.conditions.has('onTrial'));
});

test('범죄 수치가 높거나 수배 중에 잡히면 원본 판결실로 끌려간다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  let V = game(ctx, at(2, 11), base());
  V.crime = crimeVars({ thievery: 2500 });
  withRng(LU, 0.01, () => LU.actions.run('lawSteal', 'dash', V));
  const ex = LU.actions.available('LU Scene', V);
  same(ex.map((x) => x.to), ['Police Cell']);
  assert.equal(ex[0].minutes, 60);
  assert.ok(ex[0].wiki.includes('endevent'));
});

test('잡힐 확률: 경찰이 많은 구역·특별 단속이면 높고, 손재주가 좋으면 낮다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  let V = game(ctx, at(2, 11), Object.assign(base(), { bus: 'wolf', skulduggery: 0 }), 'Wolf Street');
  const wolf = LU.law.caughtChance('bread', V);
  V = game(ctx, at(2, 11, 5), { bus: 'barb' }, 'Barb Street');
  const barb = LU.law.caughtChance('bread', V);
  assert.ok(barb > wolf, barb + ' > ' + wolf);
  V.skulduggery = 1000;
  assert.ok(LU.law.caughtChance('bread', V) < barb);
});

test('형사 재판 실형: 원본 범죄 수치를 형기만큼 올리고 원본 감옥으로. 공무원이면 당연퇴직', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  let V = game(ctx, at(2, 11), Object.assign(base(), { tiredness: 0 }));
  // 경찰관으로 일하는 중(전과가 생기기 전에 들어갔다)
  LU.conditions.apply('cert', { part: 'civics', severity: 1 });
  assert.equal(LU.career.blocker('police', V), null);
  withRng(LU, 0.01, () => LU.actions.run('jobApply', 'police', V));
  const J = LU.state.sys('career').job;
  assert.equal(J.field, 'police');
  Object.assign(J, { probation: -1, probationDone: true, warnings: -100 }); // 결근으로 잘리지 않게
  law(ctx).record.push({ n: 99, day: LU.state.core().day - 10, kind: 'fine', until: LU.state.core().day + 700, src: 'mod' });
  law(ctx).probation = LU.state.core().day + 300;
  const c = LU.law.charge('theft');
  const day = c.hearing - LU.state.core().day;
  V = game(ctx, at(2 + day, 11));
  withRng(LU, 0.99, () => LU.actions.run('lawAttend', c.n, V));
  const ex = LU.actions.available('LU Scene', V);
  same(ex.map((x) => x.to), ['Police Prison Intro']);
  assert.ok(ex[0].wiki.includes('generatePolice 1'));
  const total = CRIMES.reduce((a, k) => a + V.crime[k].current, 0);
  assert.ok(total >= 30 * 250, String(total));
  assert.equal(law(ctx).record[0].kind, 'prison');
  // 정산에서 경찰 자리를 잃는다
  game(ctx, at(2 + day + 1, 8));
  assert.equal(LU.state.sys('career').job, null);
  // (벌금 전과도 경찰은 결격이라 재판 전에 이미 물러났을 수 있다)
  assert.ok(LU.state.core().history.some((h) => h.lines.some((l) => l.key === 'job.firedRecord')));
});

test('민사: 병원 추심이 지급명령을 내고, 안 나가면 지고 계좌·급여가 압류돼 병원 빚으로 들어간다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  let V = game(ctx, at(2, 11), Object.assign(base(), { money: 0 }));
  LU.economy._bank.open(V);
  LU.state.sys('economy').bank.balance = 5000;
  LU.med.bill(40000, 'emergency');
  LU.events.emit('med:collections', { amount: 40000 });
  const c = law(ctx).cases[0];
  assert.equal(c.type, 'civil');
  assert.equal(c.creditor, 'med');
  LU.events.emit('med:collections', { amount: 40000 });
  assert.equal(law(ctx).cases.length, 1); // 같은 채권자는 한 번만
  const day = c.hearing - LU.state.core().day;
  V = game(ctx, at(2 + day + 1, 8));
  assert.ok(lines(LU).includes('law.report.default'));
  const j = law(ctx).judgments[0];
  assert.ok(j);
  assert.equal(LU.state.sys('economy').bank.balance, 0); // 계좌 압류
  assert.ok(LU.conditions.has('garnish'));
  assert.equal(LU.mod.value('econ.garnish', 0), 0.5);
  const owed = () => LU.state.sys('med').bills.reduce((a, b) => a + b.amount, 0);
  const before = owed();
  // 급여 압류: 절반은 떼어 간다. 소송비용 먼저, 그다음 병원 빚
  const balBefore = LU.state.sys('economy').bank.balance;
  LU.pay.income(20000, V, 'wage');
  assert.equal(LU.state.sys('economy').bank.balance - balBefore, 19100 - Math.floor(19100 * 0.5)); // 연금 보험료 4.5%를 먼저 떼고 그 절반
  assert.ok(owed() <= before);
  // 판결 채무를 한 번에 갚으면 압류가 풀린다
  V.money = 1000000;
  const open = LU.law.weekdayOnOrAfter(LU.state.core().day + 1) - (LU.state.core().day - (2 + day + 1)); // 법원이 여는 다음 평일
  V = game(ctx, at(open, 11));
  const pay = LU.actions.available('LU Court', V).find((a) => a.id === 'lawPayJudgment');
  assert.ok(pay && !pay.disabled);
  assert.equal(LU.actions.run('lawPayJudgment', j.n, V).key, 'law.done.payJudgment');
  assert.equal(law(ctx).judgments.length, 0);
  assert.ok(owed() < before); // 판결 뒤에 붙은 연체료는 병원 청구서에 남는다
  assert.ok(!LU.conditions.has('garnish'));
});

test('민사에 출석하면 기각되거나 분할 판결(급여 4분의 1)', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  let V = game(ctx, at(2, 11), base());
  LU.events.emit('bank:collections', { amount: 30000 });
  const c = law(ctx).cases[0];
  const day = c.hearing - LU.state.core().day;
  V = game(ctx, at(2 + day, 12));
  withRng(LU, 0.3, () => LU.actions.run('lawAttend', c.n, V));
  assert.equal(law(ctx).judgments[0].rate, 0.25);
  assert.equal(LU.mod.value('econ.garnish', 0), 0.25);
});

test('변호사: 사선은 수임료, 국선은 형사 사건이고 가난할 때만. 법 지식이 변론을 돕는다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  let V = game(ctx, at(2, 11), Object.assign(base(), { money: 0 }));
  const c = LU.law.charge('theft');
  let acts = LU.actions.available('LU Court', V);
  assert.equal(acts.find((a) => a.id === 'lawHire').disabled, 'econ.notEnough');
  assert.ok(!acts.find((a) => a.id === 'lawPublic').disabled);
  const d0 = LU.law.defense(c);
  assert.equal(LU.actions.run('lawPublic', c.n, V).key, 'law.done.public');
  assert.ok(LU.law.defense(c) > d0);
  V.money = 1000000;
  const c2 = LU.law.sue('bank', 1000);
  acts = LU.actions.available('LU Court', V);
  assert.ok(!acts.some((a) => a.id === 'lawPublic' && a.arg === c2.n)); // 민사는 국선 없음
  assert.equal(LU.actions.run('lawHire', c2.n, V).key, 'law.done.hire');
  assert.equal(V.money, 1000000 - 80000);
  LU.conditions.apply('credential', { part: 'law', severity: 1 });
  assert.ok(LU.law.defense(c2) > 0.25 + 0.14);
});

test('법원은 평일 9~18시만 연다', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  let V = game(ctx, at(0, 11), base()); // 토요일
  same(labels(LU.actions.available('LU Court', V)), ['law.court.closed']);
  V = game(ctx, at(2, 8));
  same(labels(LU.actions.available('LU Court', V)), ['law.court.closed']);
  V = game(ctx, at(2, 9));
  same(labels(LU.actions.available('LU Court', V)), ['law.court.nothing']);
});

test('재판에 안 나가면: 형사는 구인장(수배), 정식재판은 취하', () => {
  const ctx = calm(loadMod());
  const { LU } = ctx;
  let V = game(ctx, at(2, 11), base());
  const c = LU.law.charge('theft');
  const f = LU.law.issueFine(5000, 'summary');
  const k = LU.law.contest(f.n);
  const last = Math.max(c.hearing, k.hearing) - LU.state.core().day;
  V = game(ctx, at(2 + last + 1, 8));
  assert.ok(LU.conditions.has('wanted'));
  assert.ok(law(ctx).cases.find((x) => x.n === c.n).missed >= 1);
  assert.ok(!law(ctx).cases.some((x) => x.type === 'contest'));
  assert.equal(law(ctx).fines[0].contest, null);
});

test('예전 세이브(스키마 8)에도 법·도시 칸이 생긴다', () => {
  const ctx = loadMod();
  const { LU, State } = ctx;
  const lu = State.variables.lu;
  lu.schema = 8;
  delete lu.sys.law;
  delete lu.sys.city;
  LU.state.ensure();
  assert.equal(lu.schema, LU.state.SCHEMA);
  same(lu.sys.law.record, []);
  assert.equal(lu.sys.city.phase, 'normal');
});
