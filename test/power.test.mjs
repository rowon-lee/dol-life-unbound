import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod, dol } from './harness.mjs';

const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
// 시작일은 토요일 07:00. at(일, 시) = 시작일부터 며칠째 몇 시
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 10000, hunger: 0, thirst: 0, hygiene: 0, pain: 0 };
const CRIMES = ['assault', 'coercion', 'destruction', 'exposure', 'obstruction', 'prostitution', 'resisting', 'thievery', 'petty', 'trespassing'];
function crimeVars() {
  const c = {};
  for (const k of CRIMES) c[k] = { current: 0, history: 0, daily: 0, count: 0, countHistory: 0 };
  return c;
}

function game(ctx, hours, extra, passage) {
  const V = ctx.State.variables;
  ctx.State.passage = passage || 'Bedroom';
  Object.assign(V, dol(hours, V.sleepStat || 0), fresh, extra || {});
  ctx.LU.clock.tick(V);
  ctx.LU.events.emit('passage:end', V);
  return V;
}
/** 다른 시스템이 끼어들지 않게: 도시 사건·경기, 사람들의 삶, 강도, 감기를 끈다 */
function calm() {
  const ctx = loadMod();
  const { LU } = ctx;
  LU.systems.survival.onTick = () => {};
  LU.body.RULE.fluPerHour = 0;
  for (const k of Object.keys(LU.npc.LIFE)) if (typeof LU.npc.LIFE[k] === 'number') LU.npc.LIFE[k] = 0;
  LU.npc.LIFE.callAt = 1000;
  LU.city.RULE.eventsPerDay = 0;
  LU.city.RULE.mugRate = 0;
  for (const p of Object.values(LU.city.PHASES)) p.next = {};
  LU.mask.RULE.breakAt = [];
  LU.undying.RULE.wearPerYear = 0;
  return ctx;
}
/** 도시가 세워진 뒤(2일째 밤), 돈 넉넉히 */
function city(extra) {
  const ctx = calm();
  game(ctx, at(1, 22), Object.assign({ money: 100000000, crime: crimeVars(), renttime: 7 }, extra || {}));
  game(ctx, at(2, 10));
  return ctx;
}
const P = (ctx) => ctx.LU.state.sys('power');
const said = (LU, key) => LU.state.core().history.some((h) => h.lines.some((l) => l.key === key));
const saidLike = (LU, re) => LU.state.core().history.some((h) => h.lines.some((l) => re.test(l.key)));
/** 자리에 앉은 사람의 노선을 정해 둔다 */
function setLine(LU, seat, line) {
  LU.power.holder(seat).line = line;
  LU.power.syncLines();
}

test('처음 도시: 자리 다섯에 사람이 앉고, 길마다 후보 셋, 앉은 사람의 노선이 숨은 상태로 걸린다', () => {
  const ctx = city();
  const { LU } = ctx;
  const s = P(ctx);
  for (const seat of LU.power.SEAT_IDS) {
    const h = LU.power.holder(seat);
    assert.ok(h, seat);
    assert.ok(LU.conditions.has('pw_' + seat + '_' + h.line));
    assert.equal(LU.power.contenders(LU.power.SEATS[seat].track).length, 3);
    assert.ok(LU.power.age(h) >= LU.power.SEATS[seat].age[0]);
  }
  // 경찰서장은 시장 파벌에서 나온다
  assert.equal(LU.power.holder('chief').fac, LU.power.holder('mayor').fac);
  assert.ok(s.election > LU.state.core().day);
  // 생활 창 칸과 이름
  const h = LU.panel.html(ctx.State.variables);
  assert.ok(h.indexOf(LU.t('power.title')) > 0);
  assert.ok(h.indexOf(LU.power.nameOf(LU.power.holder('mayor'))) > 0);
});

test('노선이 도시에 보정치를 건다: 단속은 경찰·벌금, 방관은 범죄율, 재개발은 월세, 엄벌은 변론', () => {
  const ctx = city();
  const { LU } = ctx;
  setLine(LU, 'chief', 'crackdown');
  setLine(LU, 'judge', 'harsh');
  setLine(LU, 'mayor', 'populist');
  assert.ok(Math.abs(LU.mod.value('law.heat', 1) - 1.4) < 1e-9);
  const base = LU.city.DISTRICTS.wolf.police;
  assert.ok(Math.abs(LU.city.policeOf('wolf') - (base + 0.15)) < 1e-9);
  // 벌금: 단속 1.15 × 엄벌 1.3 × 퍼주기 0.85
  const f = LU.law.issueFine(10000, 'theft');
  assert.ok(Math.abs(f.amount - 10000 * 1.15 * 1.3 * 0.85) <= 1, String(f.amount));
  assert.ok(Math.abs(LU.mod.value('law.defense', 0) + 0.12) < 1e-9);
  // 재개발: 새 계약 월세가 20% 비싸다
  const before = LU.housing.terms('oneroom', 'monthly').rent;
  setLine(LU, 'mayor', 'redevelop');
  const after = LU.housing.terms('oneroom', 'monthly').rent;
  assert.ok(after > before * 1.15 && after < before * 1.25, before + ' → ' + after);
  assert.ok(!LU.conditions.has('pw_mayor_populist'));
  // 방관: 범죄율 목표가 오른다(시간이 지나면 구역 범죄율이 따라 오른다)
  setLine(LU, 'chief', 'lax');
  setLine(LU, 'boss', 'drugs');
  assert.ok(LU.mod.value('city.crime', 1) > 1.25);
  assert.ok(LU.mod.value('npc.death', 1) > 1.3);
  const c0 = LU.city.crimeOf('wolf');
  for (const s of LU.power.SEAT_IDS) LU.power.SEATS[s].fall = 0;
  game(ctx, at(60, 10));
  assert.ok(LU.city.crimeOf('wolf') > c0 + 0.05);
});

test('세대교체: 40년이 지나면 처음 얼굴은 모두 사라지고 자리는 새 사람들이 쥔다. 주인공의 몸은 늙지 않는다', () => {
  const ctx = city();
  const { LU } = ctx;
  LU.state.sys('education').school.status = 'graduated';
  LU.conditions.apply('graduate', { severity: 1 });
  const first = P(ctx).figs.map((f) => f.id);
  const firstSeated = LU.power.SEAT_IDS.map((seat) => LU.power.holder(seat).id);
  for (let y = 1; y <= 40; y++) game(ctx, at(2 + Math.round(y * 365.25), 10));
  const s = P(ctx);
  for (const seat of LU.power.SEAT_IDS) assert.ok(LU.power.holder(seat), seat);
  // 처음 자리에 앉아 있던 사람은 하나도 남지 않고, 처음 후보 가운데 살아남은 사람도 드물다(그때 서른 살이 이제 일흔)
  assert.ok(firstSeated.every((id) => LU.power.SEAT_IDS.every((seat) => LU.power.holder(seat).id !== id)));
  assert.ok(s.hist.filter((x) => x.to != null).length >= 5);
  assert.ok(s.figs.filter((f) => !f.gone && first.indexOf(f.id) >= 0).length <= 3);
  // 선거가 열 번쯤 지나갔다
  assert.ok(s.election > LU.state.core().day && s.election - LU.state.core().day <= 1461);
  // 주인공: 나이는 숫자로 흐르고, 생애 단계(age, age_<단계>)는 몸에 아무것도 걸지 않는다.
  // 속이 늙는 값(old_<부위>)과 얼굴·서류 어긋남(ageDoubt)은 나이 들기(life/aging.js)가 따로 건다.
  assert.ok(LU.state.sys('life').age >= 57);
  const ageConds = LU.conditions.all().filter((c) => /^age(_|$)/.test(c.id));
  assert.ok(ageConds.length >= 2);
  for (const c of ageConds) for (const e of LU.conditions.def(c.id).effects) assert.ok(e.stat === 'life.age', c.id + ' ' + e.stat);
  // 저장 크기: 떠난 얼굴은 잊는다
  assert.ok(s.figs.length < 40, String(s.figs.length));
});

test('선거: 시장 파벌이 바뀌면 경찰서장을 갈아 치우고, 경찰 공직은 숙청될 수 있다', () => {
  const ctx = city();
  const { LU } = ctx;
  const s = P(ctx);
  const inc = LU.power.holder('mayor');
  const rival = LU.power.FACS.find((k) => k !== inc.fac);
  // 현직 파벌 지지를 바닥으로, 상대 파벌 후보 영향력을 꼭대기로
  for (const k of LU.power.FACS) s.support[k] = k === rival ? 0.85 : 0.05;
  LU.power.FACTIONS[rival].base = 0.9;
  const c = LU.power.makeFig('politics', { fac: rival, clout: 95 });
  LU.power.RULE.appointKeep = 0;
  let purge = null;
  LU.events.on('power:purge', (e) => (purge = purge || e));
  s.election = LU.state.core().day + 1;
  game(ctx, at(3, 10));
  assert.equal(LU.power.holder('mayor').id, c.id);
  assert.equal(inc.gone, 'ousted');
  assert.equal(LU.power.holder('chief').fac, rival);
  assert.ok(said(LU, 'power.report.elected'));
  assert.ok(purge && purge.why === 'regime');
  assert.equal(s.election, LU.state.core().day + 1461);
});

test('줄 대기: 경찰서에서 서장에게 줄을 대면 단속이 덜 붙고, 신세로 벌금을 덮는다', () => {
  const ctx = city();
  const { LU } = ctx;
  setLine(LU, 'chief', 'crackdown');
  let V = game(ctx, at(2, 11), {}, 'Police Station');
  let rows = LU.actions.available('Police Station', V);
  assert.ok(rows.some((a) => a.id === 'powerOpen'));
  assert.ok(!rows.some((a) => a.id === 'powerPledge'));
  LU.actions.run('powerOpen', 'police', V);
  rows = LU.actions.available('Police Station', V);
  const chief = LU.power.holder('chief');
  const pledge = rows.find((a) => a.id === 'powerPledge' && a.arg === chief.id);
  assert.ok(pledge);
  const money0 = V.money;
  const r = LU.actions.run('powerPledge', chief.id, V);
  assert.equal(r.key, 'power.done.pledge.police');
  assert.equal(money0 - V.money, LU.power.pledgePrice(chief));
  assert.ok(LU.conditions.has('patron_chief'));
  // 단속 1.4 × 패트론(신세만큼 0.6 쪽으로)
  assert.ok(LU.mod.value('law.heat', 1) < 1.4 * 0.85);
  // 신세가 모자라면 부탁 못 함
  rows = LU.actions.available('Police Station', V);
  assert.equal(rows.find((a) => a.id === 'powerAsk').disabled, 'power.act.askFavor');
  LU.power.tieOf(chief.id).favor = 40;
  rows = LU.actions.available('Police Station', V);
  assert.equal(rows.find((a) => a.id === 'powerAsk').disabled, 'power.act.askNothing.fine');
  const f = LU.law.issueFine(20000, 'theft');
  rows = LU.actions.available('Police Station', V);
  assert.equal(rows.find((a) => a.id === 'powerAsk').disabled, undefined);
  assert.equal(LU.actions.run('powerAsk', chief.id, V).key, 'power.done.ask.fine');
  assert.ok(!LU.law.fineOf(f.n));
  assert.equal(LU.power.tieOf(chief.id).favor, 40 - LU.power.askCost(chief));
  // 후원금 더 내기
  assert.equal(LU.actions.run('powerDonate', chief.id, V).key, 'power.done.donate');
  // 사이드바 줄
  assert.ok(LU.panel.rows(V).some((x) => x.id === 'power'));
});

test('부두 보스는 밤에만 술집 뒷자리에 있다. 뒷일은 돈과 약점을 남긴다', () => {
  const ctx = city();
  const { LU } = ctx;
  let V = game(ctx, at(2, 14), {}, 'Pub');
  same(LU.actions.available('Pub', V).filter((a) => /^power/.test(a.label)).map((a) => a.disabled), ['power.gangClosed']);
  V = game(ctx, at(2, 22), {}, 'Pub');
  LU.actions.run('powerOpen', 'gang', V);
  const boss = LU.power.holder('boss');
  LU.actions.run('powerPledge', boss.id, V);
  LU.power.RULE.errand.caught.gang = 0;
  const m0 = V.money;
  const r = LU.actions.run('powerErrand', boss.id, V);
  assert.equal(r.key, 'power.done.errandPaid.gang');
  assert.ok(V.money > m0);
  const t = LU.power.tieOf(boss.id);
  same([t.dirt, t.favor], [8, 10 + 12]);
  // 걸리면 기소된다(경찰서장이 손 놓기 노선이면 law.heat가 1보다 작아 확률 1로는 모자라니 넉넉히 둔다)
  LU.power.RULE.errand.caught.gang = 100;
  assert.equal(LU.actions.run('powerErrand', boss.id, V).key, 'power.done.errandCaught.gang');
  assert.ok(LU.state.sys('law').cases.some((c) => c.type === 'criminal' && c.why === 'errand'));
});

test('토사구팽: 앉은 패트론이 약점을 쥔 주인공을 버리고, 경찰은 누명을 씌운다', () => {
  const ctx = city();
  const { LU } = ctx;
  const chief = LU.power.holder('chief');
  const V = game(ctx, at(2, 11), {}, 'Police Station');
  LU.power.pledge(chief.id, V);
  const t = LU.power.tieOf(chief.id);
  t.dirt = 30;
  LU.power.RULE.discard.base = 100;
  LU.power.RULE.cleanup.rate = 1;
  LU.power.RULE.cleanup.first = [0, 0];
  for (const s of LU.power.SEAT_IDS) LU.power.SEATS[s].fall = 0;
  game(ctx, at(3, 10));
  assert.equal(t.state, 'hunted');
  assert.ok(LU.conditions.has('discarded'));
  assert.ok(LU.conditions.has('cleanup'));
  assert.ok(!LU.conditions.has('patron_chief'));
  assert.ok(said(LU, 'power.report.discarded.used.police'));
  assert.ok(said(LU, 'power.report.hunted'));
  game(ctx, at(4, 10));
  assert.ok(said(LU, 'power.report.cleanup.police'));
  assert.ok(LU.state.sys('law').cases.some((c) => c.type === 'criminal' && c.why === 'frame'));
  // 버린 사람은 다시 받지 않는다. 약점이 충분하면 흥정할 수 있다
  const V2 = game(ctx, at(4, 11), {}, 'Police Station');
  LU.actions.run('powerOpen', 'police', V2);
  const rows = LU.actions.available('Police Station', V2);
  const lev = rows.find((a) => a.id === 'powerLeverage' && a.arg === chief.id);
  assert.ok(lev && !lev.disabled);
  LU.power.RULE.leverage.win = 1;
  const m0 = V2.money;
  assert.equal(LU.actions.run('powerLeverage', chief.id, V2).key, 'power.done.leverageWin');
  assert.ok(V2.money > m0);
  same([t.state, t.dirt], ['cut', 0]);
  assert.ok(!LU.conditions.has('cleanup'));
});

test('뒷골목의 뒤처리는 주먹이고, 정치·재계는 이름을 돌려 일자리를 자른다', () => {
  const ctx = city();
  const { LU } = ctx;
  const V = game(ctx, at(2, 22), {}, 'Pub');
  const boss = LU.power.holder('boss');
  LU.power.pledge(boss.id, V);
  const t = LU.power.tieOf(boss.id);
  t.dirt = 25;
  let hit = 0;
  LU.events.on('city:assaulted', () => hit++);
  LU.power.discard(t, boss, 'used');
  LU.power.cleanup(t, boss);
  assert.equal(hit, 1);
  // 재계: 이름이 돈다
  const ty = LU.power.holder('tycoon');
  LU.power.pledge(ty.id, V);
  const t2 = LU.power.tieOf(ty.id);
  let purge = null;
  LU.events.on('power:purge', (e) => (purge = e));
  LU.power.cleanup(t2, ty);
  assert.ok(LU.conditions.has('blacklisted'));
  same([purge.fields, purge.why], [null, 'blacklist']);
});

test('희생양: 약점을 쥔 패트론이 비리로 떨어지면 주인공을 내밀고, 자리는 다른 사람이 채운다', () => {
  const ctx = city();
  const { LU } = ctx;
  const judge = LU.power.holder('judge');
  const V = game(ctx, at(2, 11), {}, 'LU Court');
  LU.power.pledge(judge.id, V);
  LU.power.tieOf(judge.id).dirt = 15;
  LU.power.RULE.scapegoat.chance = 1;
  for (const s of LU.power.SEAT_IDS) LU.power.SEATS[s].fall = s === 'judge' ? 1e9 : 0;
  game(ctx, at(3, 10));
  assert.equal(judge.gone, 'disgraced');
  assert.ok(LU.conditions.has('scapegoat'));
  assert.ok(said(LU, 'power.report.scapegoat'));
  assert.ok(said(LU, 'power.report.fall.judge'));
  assert.ok(LU.state.sys('law').cases.some((c) => c.type === 'criminal' && c.why === 'bribery'));
  assert.ok(LU.power.holder('judge') && LU.power.holder('judge') !== judge);
  assert.ok(saidLike(LU, /^power\.report\.rose$/));
});

test('숙청: 줄을 댄 시장이 선거에서 지면 주인공도 숙청 명단에 오르고, 공직이면 잘릴 수 있다', () => {
  const ctx = city();
  const { LU } = ctx;
  const inc = LU.power.holder('mayor');
  const V = game(ctx, at(2, 11), {}, 'Town Hall');
  LU.power.pledge(inc.id, V);
  const s = P(ctx);
  const rival = LU.power.FACS.find((k) => k !== inc.fac);
  for (const k of LU.power.FACS) s.support[k] = k === rival ? 0.85 : 0.05;
  LU.power.FACTIONS[rival].base = 0.9;
  LU.power.makeFig('politics', { fac: rival, clout: 95 });
  // 주인공은 시청 9급 공무원
  const d = LU.state.core().day;
  LU.state.sys('career').job = {
    field: 'civil', rank: 0, since: d, rankSince: d, probation: d - 1, shifts: 0, rankShifts: 0, perf: 70, warnings: 0, streak: 0, owed: 0, worked: [], perkDay: null,
    checked: d, paidUntil: d, reviews: 0, period: { n: 0, score: 0, late: 0, missed: 0 }, grade: null, dRun: 0, step: 0, waited: 0,
  };
  LU.power.RULE.purge.tied = 1;
  const purges = [];
  LU.events.on('power:purge', (e) => purges.push(e));
  s.election = d + 1;
  game(ctx, at(3, 10));
  assert.ok(LU.conditions.has('purged'));
  assert.ok(saidLike(LU, /^power\.report\.purged\./));
  assert.ok(purges.some((e) => e.why === 'purge' && e.fields.indexOf('civil') >= 0));
  assert.equal(LU.power.tieOf(inc.id).state, 'over');
  assert.ok(said(LU, 'job.firedPurge'));
  assert.equal(LU.state.sys('career').job, null);
});

test('아는 사람이 줄 맨 끝에 서고, 자리에 앉으면 알려 준다. 그 사람이 죽으면 자리도 빈다', () => {
  const ctx = city();
  const { LU } = ctx;
  const p = LU.social.create({ src: 'work', job: 'police', age: [36, 36], bond: 40 });
  LU.power.RULE.scout = 1;
  const f = LU.power.spawn('police');
  same([f.pid, f.n, f.g], [p.id, p.n, p.g]);
  assert.equal(LU.power.nameOf(f), LU.social.name(p));
  // 친밀도가 신세로 얹힌다
  const V = game(ctx, at(2, 11), {}, 'Police Station');
  LU.power.pledge(f.id, V);
  assert.equal(LU.power.tieOf(f.id).favor, 10 + Math.round(40 * 0.2));
  // 앉으면 신세가 불어나고 사람 쪽 요약에도 나온다
  LU.power.seatFig('chief', f, 'appointed', null);
  assert.equal(LU.power.tieOf(f.id).favor, Math.round(18 * 1.5));
  for (const s of LU.power.SEAT_IDS) LU.power.SEATS[s].fall = 0;
  LU.power.RULE.discard.base = 0; // 앉자마자 버림받는 굴림(토사구팽)은 다른 시험이 본다
  game(ctx, at(3, 10));
  assert.ok(said(LU, 'soc.report.rose'));
  assert.ok(said(LU, 'power.report.patronRose'));
  // 사람 시스템에서 죽으면 자리가 빈다
  LU.events.emit('social:gone', { pid: p.id, why: 'dead' });
  assert.equal(f.gone, 'dead');
  game(ctx, at(4, 10));
  assert.ok(LU.power.holder('chief') && LU.power.holder('chief') !== f);
  assert.ok(said(LU, 'power.report.patronGone'));
});

test('줄을 갈아타면 먼저 줄은 배신으로 본다(약점이 크면 뒤처리 대상)', () => {
  const ctx = city();
  const { LU } = ctx;
  const V = game(ctx, at(2, 11), {}, 'Town Hall');
  const mayor = LU.power.holder('mayor');
  LU.power.pledge(mayor.id, V);
  LU.power.tieOf(mayor.id).dirt = 20;
  const c = LU.power.contenders('politics')[0];
  LU.actions.run('powerOpen', 'politics', V);
  const row = LU.actions.available('Town Hall', V).find((a) => a.id === 'powerPledge' && a.arg === c.id);
  assert.equal(row.label, 'power.act.pledgeBetray');
  assert.equal(LU.actions.run('powerPledge', c.id, V).key, 'power.done.pledgeBetray.politics');
  assert.equal(LU.power.tieOf(mayor.id).state, 'hunted');
  assert.equal(LU.power.tieOf(c.id).state, 'tied');
});

test('법원 사람들은 평일 낮에만 복도에 있다', () => {
  const ctx = city();
  const { LU } = ctx;
  // 2일째 = 월요일
  let V = game(ctx, at(2, 11), {}, 'LU Court');
  assert.ok(LU.actions.available('LU Court', V).some((a) => a.id === 'powerOpen'));
  V = game(ctx, at(2, 20), {}, 'LU Court');
  assert.ok(!LU.actions.available('LU Court', V).some((a) => a.id === 'powerOpen'));
});

test('이름을 바꾸면 옛 이름으로 댄 줄은 끝나고, 옛 이름이 드러나면 뒤처리하던 손이 돌아온다', () => {
  const ctx = city();
  const { LU } = ctx;
  const V = game(ctx, at(2, 22), {}, 'Pub');
  const boss = LU.power.holder('boss');
  LU.power.pledge(boss.id, V);
  const t = LU.power.tieOf(boss.id);
  t.dirt = 30;
  LU.power.discard(t, boss, 'used');
  assert.ok(LU.conditions.has('cleanup'));
  LU.events.emit('identity:changed', { kind: 'wash' });
  same(P(ctx).ties, []);
  assert.ok(!LU.conditions.has('cleanup'));
  LU.events.emit('identity:exposed', {});
  assert.equal(LU.power.tieOf(boss.id).state, 'hunted');
  assert.ok(LU.conditions.has('cleanup'));
});

test('도시 권력은 자기 씨앗으로 굴려서 다른 시스템의 난수 순서를 건드리지 않는다', () => {
  const ctx = city();
  const { LU } = ctx;
  const core = LU.state.core().rng;
  for (let i = 0; i < 20; i++) LU.power.R();
  assert.equal(LU.state.core().rng, core);
  assert.ok(P(ctx).rng != null);
});

test('예전 세이브(스키마 17)에도 도시 권력 칸이 생기고 다음 화면에 도시가 선다', () => {
  const ctx = calm();
  const { LU } = ctx;
  game(ctx, at(1, 10), { money: 1000 });
  const lu = ctx.State.variables.lu;
  delete lu.sys.power;
  lu.schema = 17;
  LU.state.ensure();
  assert.equal(lu.schema, LU.state.SCHEMA);
  assert.ok(lu.sys.power && lu.sys.power.figs.length === 0);
  game(ctx, at(1, 11));
  assert.ok(LU.power.holder('mayor'));
});
