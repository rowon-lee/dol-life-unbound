import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod as load, dol, quietCity, quietMask } from './harness.mjs';

const loadMod = () => quietMask(quietCity(load()));
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60; // 2 = 월요일
const RICH = 100000000; // £1,000,000
const fresh = { tiredness: 0, stress: 0, stressmax: 10000, hunger: 0, thirst: 0, hygiene: 0, pain: 0 };
const CRIMES = ['assault', 'coercion', 'destruction', 'exposure', 'obstruction', 'prostitution', 'resisting', 'thievery', 'petty', 'trespassing'];
function crimeVars() {
  const c = {};
  for (const k of CRIMES) c[k] = { current: 0, history: 0, daily: 0, count: 0, countHistory: 0 };
  return c;
}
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
const E = (ctx) => ctx.LU.state.sys('estate');
const lines = (LU) => LU.state.core().history.flatMap((h) => h.lines);
const said = (LU, key) => lines(LU).some((l) => l.key === key);
const lineOf = (LU, key) => lines(LU).find((l) => l.key === key);

/** 졸업한 어른, 2일(월) 밤 22시 */
function adult(opts) {
  opts = opts || {};
  const ctx = loadMod();
  const { LU } = ctx;
  LU.npc.LIFE.callAt = 1000;
  for (const k of Object.keys(LU.npc.LIFE)) if (typeof LU.npc.LIFE[k] === 'number' && k !== 'callAt') LU.npc.LIFE[k] = 0;
  LU.undying.RULE.wearPerYear = 0;
  game(ctx, at(1, 22), Object.assign({ money: RICH, crime: crimeVars(), renttime: 7 }, LOOK));
  LU.state.sys('education').school.status = 'graduated';
  LU.conditions.apply('graduate', { severity: 1 });
  if (opts.undying) LU.undying.gain();
  const V = game(ctx, at(2, 22));
  return { ctx, LU, V };
}

function setAge(LU, age) {
  LU.state.sys('life').age = age;
  LU.life.refresh();
  LU.estate.sync();
}

/** 지금 이름 앞으로 연금 기록을 채운다(평균 4주 급여 avg 펜스, years년) */
function contributed(LU, years, avg) {
  const r = LU.estate.rec();
  r.days = Math.round(years * 365.2425);
  r.real = avg * (r.days / 28) * LU.estate.PENSION.rate;
  return r;
}

/** 브로커에게 서류를 맞추고(사망 위조는 opts.death), 그 사이 hook(day)을 부르고, 다 되면 받아서 옛 이름을 버린다 */
function newName(ctx, day, opts) {
  const { LU } = ctx;
  opts = opts || {};
  let V = game(ctx, at(day, 22), {}, 'LU Broker');
  withRng(LU, 0.5, () => LU.actions.run('identityOrder', opts.tier || 'clean', V));
  if (opts.death) LU.actions.run('identityDeath', null, V);
  const s = LU.state.sys('identity');
  const ready = day + (s.order.ready - LU.state.core().day);
  if (opts.hook) opts.hook(day);
  for (let d = day + 1; d <= ready; d++) V = game(ctx, at(d, 22), {}, 'Bedroom');
  V = game(ctx, at(ready, 23), {}, 'LU Broker');
  LU.actions.run('identityPickup', null, V);
  const r = withRng(LU, 0.9, () => LU.actions.run('identitySwitch', null, V));
  return { V, r, day: ready };
}

test('연금 가입: 급여에서 4.5%를 떼고, 회사 몫까지 9%가 지금 이름 앞으로 쌓인다. 60살부터는 안 뗀다', () => {
  const { ctx, LU, V } = adult();
  LU.economy._bank.open(V);
  assert.ok(LU.conditions.has('pensionInsured'));
  const bal = () => LU.state.sys('economy').bank.balance;
  LU.pay.income(10000, V, 'wage');
  assert.equal(bal(), 10000 - 450);
  const r = LU.estate.recOf(0);
  assert.equal(r.days, 7);
  assert.ok(Math.abs(r.real - 900 / LU.pay.level()) < 1e-6);
  // 같은 날 또 받으면 하루만 더한다
  LU.pay.income(10000, V, 'wage');
  assert.equal(r.days, 8);
  // 급여가 아닌 돈은 안 뗀다
  const b0 = bal();
  LU.pay.income(10000, V, 'estate');
  assert.equal(bal() - b0, 10000);
  // 서류 나이 60살
  setAge(LU, 60);
  assert.ok(!LU.conditions.has('pensionInsured'));
  const b1 = bal();
  LU.pay.income(10000, V, 'wage');
  assert.equal(bal() - b1, 10000);
  assert.equal(r.days, 8);
});

test('연금 청구: 서류 나이 65살·가입 10년. 늙는 몸이면 바로 나오고 4주마다 들어온다', () => {
  const { ctx, LU } = adult();
  let V = game(ctx, at(3, 11), {}, 'Town Hall'); // 화요일
  // 청구 나이가 한참 먼(서류 나이 18살) 사람에게는 창구 줄 자체를 보이지 않는다
  assert.equal(LU.actions.available('Town Hall', V).find((a) => a.id === 'pensionClaim'), undefined);
  setAge(LU, 64);
  contributed(LU, 30, 400000);
  let row = LU.actions.available('Town Hall', V).find((a) => a.id === 'pensionClaim');
  assert.equal(row.disabled, 'pension.why.young');
  setAge(LU, 65);
  LU.estate.rec().days = 3000;
  assert.equal(LU.actions.available('Town Hall', V).find((a) => a.id === 'pensionClaim').disabled, 'pension.why.short');
  contributed(LU, 30, 400000);
  // 주말·밤에는 닫혀 있다
  const night = game(ctx, at(3, 20), {}, 'Town Hall');
  assert.equal(LU.actions.available('Town Hall', night).find((a) => a.id === 'pensionClaim').disabled, 'pension.closed');
  V = game(ctx, at(4, 11), {}, 'Town Hall');
  const res = LU.actions.run('pensionClaim', null, V);
  assert.equal(res.key, 'pension.done.granted');
  const c = E(ctx).claim;
  assert.ok(Math.abs(c.base - 400000 * 0.01 * 30) <= 5); // 평균 4주 급여 × 1% × 30년
  assert.ok(LU.conditions.has('pensioner'));
  assert.ok(!LU.conditions.has('pensionInsured'));
  assert.equal(LU.actions.available('Town Hall', V).some((a) => a.id === 'pensionClaim'), false);
  const before = V.money;
  V = game(ctx, at(4 + 28, 9));
  assert.ok(said(LU, 'pension.report.paidCash'));
  assert.ok(V.money - before >= c.base * 0.9);
  assert.equal(c.next, LU.state.core().day + 28);
  // 늙는 몸에는 실태조사가 아무 일도 안 한다
  game(ctx, at(4 + 28 + 366, 9));
  assert.ok(!said(LU, 'pension.report.checked'));
});

test('늙지 않는 몸: 65살 서류에 스무 살 얼굴이라 반려된다. 본명이면 지문으로 증명해 받지만, 신고되고 해마다 추적이 붙는다', () => {
  const { ctx, LU } = adult({ undying: true });
  let V = game(ctx, at(3, 11), {}, 'Town Hall');
  setAge(LU, 70);
  contributed(LU, 35, 300000);
  const heat0 = LU.state.sys('identity').heat;
  const res = LU.actions.run('pensionClaim', null, V);
  assert.equal(res.key, 'pension.done.doubt');
  assert.equal(E(ctx).claim, null);
  assert.ok(LU.conditions.has('pensionDoubted'));
  assert.equal(LU.state.sys('identity').heat, heat0 + LU.identity.RULE.pension.doubtHeat);
  // 같은 날 다시 청구는 안 받고, 지문 증명은 할 수 있다
  const rows = LU.actions.available('Town Hall', V);
  assert.equal(rows.find((a) => a.id === 'pensionClaim').disabled, 'pension.why.doubtToday');
  assert.ok(rows.some((a) => a.id === 'pensionProve'));
  const m0 = LU.state.sys('market').heat;
  const p = LU.actions.run('pensionProve', null, V);
  assert.equal(p.key, 'pension.done.proved');
  assert.ok(E(ctx).claim && E(ctx).claim.proved);
  assert.equal(LU.state.sys('identity').outed, true); // 본명으로 신고된 것과 같다
  assert.ok(LU.state.sys('market').heat >= m0 + LU.market.RULE.pensionHeat - 1e-9);
  assert.ok(!LU.conditions.has('pensionDoubted'));
  // 다음 날이 지나면 증명 줄은 사라진다
  V = game(ctx, at(4, 11), {}, 'Town Hall');
  assert.equal(LU.actions.available('Town Hall', V).some((a) => a.id === 'pensionProve'), false);
  // 1년 뒤 실태조사
  let checked = null;
  LU.events.on('pension:checked', (e) => (checked = e));
  game(ctx, at(3 + 366, 9));
  assert.ok(said(LU, 'pension.report.checked'));
  assert.ok(checked && checked.undying);
});

test('위조 이름으로 청구하면 창구가 주민 기록을 깊게 본다. 들키면 그 이름의 연금은 무효가 된다', () => {
  const { ctx, LU } = adult();
  // 창구에 가기 전에 옛 이름 추적이나 거리 검문(65살 서류에 젊은 얼굴)으로 먼저 들키면 이 시험이 보려는 자리가 사라진다
  LU.identity.RULE.trail.day = 0;
  LU.life.aging.RULE.police = 0;
  const { day } = newName(ctx, 2, { tier: 'cheap' });
  assert.ok(LU.conditions.has('alias'));
  assert.equal(E(ctx).gen, 1);
  setAge(LU, 65);
  contributed(LU, 12, 200000);
  let V;
  let row;
  for (let d = day + 1; d <= day + 14; d++) {
    V = game(ctx, at(d, 11), {}, 'Town Hall');
    row = LU.actions.available('Town Hall', V).find((a) => a.id === 'pensionClaim');
    if (row && !row.disabled) break;
  }
  assert.ok(row && !row.disabled, '창구가 2주 안에 열려야 한다: ' + (row && row.disabled));
  const res = withRng(LU, 0, () => LU.actions.run('pensionClaim', null, V));
  assert.equal(res.key, 'pension.done.exposed');
  assert.ok(LU.estate.recOf(1).void);
  assert.ok(LU.conditions.has('burnedName'));
  assert.equal(E(ctx).claim, null);
});

test('이름을 바꾸면 받던 연금은 끊기고, 옛 이름 앞 보험료는 아무도 못 받는다', () => {
  const { ctx, LU } = adult();
  setAge(LU, 66);
  contributed(LU, 20, 300000);
  LU.estate.grant(false);
  const { day } = newName(ctx, 2);
  assert.equal(E(ctx).claim, null);
  game(ctx, at(day + 1, 9));
  assert.ok(said(LU, 'estate.report.pensionStops'));
  assert.equal(LU.estate.recOf(0).days > 0, true);
  assert.equal(LU.estate.recOf(1), null);
  const h = LU.panel.html(ctx.State.variables);
  assert.ok(h.indexOf(LU.t('pension.pastDesc')) > 0);
});

test('변호사 유언(사망 위조): 공고 90일 뒤 옛 계좌·보증금·사망일시금에서 빚·세금·보수·떼어 갈 몫을 빼고 새 이름으로', () => {
  const { ctx, LU, V } = adult({ undying: true });
  LU.economy._bank.open(V);
  LU.economy._bank.deposit(3000000, V); // £30,000
  LU.med.bill(40000, 'er');
  LU.law.issueFine(10000, 'summary');
  contributed(LU, 5, 200000);
  const d0 = LU.state.core().day;
  LU.state.sys('housing').home = { type: 'oneroom', kind: 'monthly', deposit: 500000, rent: 1000, fee: 0, since: d0, due: d0 + 400, end: null, landlord: 'decent', arrears: 100000, run: 0, evictOn: null, notice: null, mold: 0, vanished: false };
  // 유언은 브로커에게 서류를 맞춘 동안만
  let C = game(ctx, at(3, 11), {}, 'LU Court');
  assert.equal(LU.actions.available('LU Court', C).some((a) => a.id === 'estateWill'), false);
  let opened = null;
  LU.events.on('estate:open', (e) => (opened = e));
  const { day } = newName(ctx, 2, {
    death: true,
    hook() {
      C = game(ctx, at(3, 11), {}, 'LU Court');
      const row = LU.actions.available('LU Court', C).find((a) => a.id === 'estateWill');
      assert.ok(row && !row.disabled);
      assert.equal(LU.actions.run('estateWill', null, C).key, 'estate.done.will');
      E(ctx).will.trait = 'padded';
      assert.ok(LU.actions.available('LU Court', C).some((a) => a.label === 'estate.act.willDone'));
      // 밤에는 사무실이 닫혀 있다
      const n = game(ctx, at(3, 22), {}, 'LU Court');
      assert.ok(!LU.actions.available('LU Court', n).some((a) => a.id === 'estateWill' && !a.disabled));
    },
  });
  const k = E(ctx).cases[0];
  assert.equal(k.kind, 'death');
  assert.equal(k.gen, 0);
  assert.equal(k.opens, LU.state.core().day);
  // 정산
  withRng(LU, 0.5, () => game(ctx, at(day + 92, 9)));
  assert.ok(said(LU, 'estate.report.opened.death'));
  assert.ok(opened, '재산을 모았다');
  const parts = opened.parts.map((p) => p.what).sort();
  assert.equal(parts.join(), 'bank,deposit,pension');
  assert.equal(opened.parts.find((p) => p.what === 'deposit').amount, 400000); // 보증금 − 밀린 월세
  const creditors = opened.claims.map((c) => c.creditor);
  assert.equal(creditors[0], 'law'); // 벌금이 먼저
  assert.ok(creditors.includes('med'));
  // 옛 이름 계좌는 비고, 그 이름 청구서·벌금은 갚아졌다
  const past = LU.state.sys('economy').past.find((p) => p.gen === 0);
  assert.equal(past.bank.balance, 0);
  assert.equal(LU.state.sys('med').past.filter((b) => b.gen === 0).length, 0);
  assert.equal(LU.state.sys('law').past.find((p) => p.gen === 0).fines.length, 0);
  assert.ok(LU.estate.recOf(0).lumped);
  // 계산
  const debts = opened.claims.reduce((a, c) => a + c.amount, 0);
  let left = opened.assets - debts;
  const tax = LU.estate.taxOf(Math.max(0, left - Math.round(LU.estate.ESTATE.deduction * LU.pay.level())));
  left -= tax;
  left -= Math.round(left * LU.estate.ESTATE.lawyerFee);
  const paid = lineOf(LU, 'estate.report.paid');
  assert.ok(paid);
  assert.equal(paid.vars.tax, LU.game.money(tax));
  const skim = 0.1 + 0.15 * 0.5;
  assert.equal(paid.vars.net, LU.game.money(left - Math.round(left * skim)));
  assert.ok(said(LU, 'estate.report.padded'));
  assert.equal(E(ctx).cases.length, 0);
});

test('횡령 변호사는 절반 넘게 들고 사라진다. 재산이 없으면 공고만 하고 끝난다', () => {
  const { ctx, LU, V } = adult({ undying: true });
  LU.economy._bank.open(V);
  LU.economy._bank.deposit(1000000, V);
  const { day } = newName(ctx, 2, {
    death: true,
    hook() {
      const C = game(ctx, at(3, 11), {}, 'LU Court');
      LU.actions.run('estateWill', null, C);
      E(ctx).will.trait = 'thief';
    },
  });
  let skimmed = null;
  LU.events.on('estate:skimmed', (e) => (skimmed = e));
  withRng(LU, 0.5, () => game(ctx, at(day + 92, 9)));
  assert.ok(said(LU, 'estate.report.thief'));
  assert.ok(skimmed && skimmed.amount > 0);
  const total = 1000000;
  assert.ok(skimmed.amount >= total * 0.5 * 0.5, '세금·보수를 뺀 뒤 50% 넘게');

  // 재산이 없는 사건
  const b = adult({ undying: true });
  const r = newName(b.ctx, 2, {
    death: true,
    hook() {
      const C = game(b.ctx, at(3, 11), {}, 'LU Court');
      b.LU.actions.run('estateWill', null, C);
    },
  });
  game(b.ctx, at(r.day + 92, 9));
  assert.ok(said(b.LU, 'estate.report.empty'));
});

test('그냥 사라진 이름(세탁)은 실종선고까지 5년을 기다린다', () => {
  const { ctx, LU, V } = adult();
  LU.economy._bank.open(V);
  LU.economy._bank.deposit(500000, V);
  newName(ctx, 2, {
    hook() {
      const C = game(ctx, at(3, 11), {}, 'LU Court');
      LU.actions.run('estateWill', null, C);
    },
  });
  const k = E(ctx).cases[0];
  assert.equal(k.kind, 'wash');
  assert.equal(k.opens, LU.state.core().day + LU.estate.ESTATE.missingDays);
  const h = LU.panel.html(ctx.State.variables);
  assert.ok(h.indexOf(LU.t('estate.caseWait.wash', { n: k.n })) > 0);
});

test('위조가 들키면 진행 중인 상속은 멈추고 지금 이름 연금은 무효가 된다', () => {
  const { ctx, LU, V } = adult({ undying: true });
  LU.economy._bank.open(V);
  LU.economy._bank.deposit(500000, V);
  newName(ctx, 2, {
    death: true,
    hook() {
      const C = game(ctx, at(3, 11), {}, 'LU Court');
      LU.actions.run('estateWill', null, C);
    },
  });
  contributed(LU, 2, 100000);
  assert.equal(E(ctx).cases.length, 1);
  LU.identity.expose('hire');
  assert.equal(E(ctx).cases.length, 0);
  assert.ok(LU.estate.recOf(1).void);
  game(ctx, at(40, 9));
  assert.ok(said(LU, 'estate.report.casesVoid'));
});

test('상속인 확인 자리에서 위조가 들키면 재산은 국고로', () => {
  const { ctx, LU, V } = adult({ undying: true });
  LU.economy._bank.open(V);
  LU.economy._bank.deposit(500000, V);
  const { day } = newName(ctx, 2, {
    tier: 'cheap',
    death: true,
    hook() {
      const C = game(ctx, at(3, 11), {}, 'LU Court');
      LU.actions.run('estateWill', null, C);
    },
  });
  // 상속인 확인 때만 들키게: estate:claimed 순간에 난수를 0으로
  let forfeited = false;
  LU.events.on('estate:forfeited', () => (forfeited = true));
  const real = LU.rng.random;
  let claiming = false;
  LU.events.on('estate:open', () => (claiming = true));
  LU.rng.random = () => (claiming ? 0 : 0.99);
  try {
    game(ctx, at(day + 92, 9));
  } finally {
    LU.rng.random = real;
  }
  assert.ok(forfeited);
  assert.ok(said(LU, 'estate.report.forfeit'));
  assert.ok(LU.conditions.has('burnedName'));
});

test('브로커 계좌 넘기기: 이름을 바꾸는 날 옛 계좌를 비워 반을 떼고 현금으로. 죽은 이름 계좌라 추적이 붙는다', () => {
  const { ctx, LU, V } = adult({ undying: true });
  LU.economy._bank.open(V);
  LU.economy._bank.deposit(800000, V);
  const { day } = newName(ctx, 2, {
    death: true,
    hook() {
      const B = game(ctx, at(2, 23), {}, 'LU Broker');
      const row = LU.actions.available('LU Broker', B).find((a) => a.id === 'estateHandover');
      assert.ok(row && !row.disabled);
      assert.equal(LU.actions.run('estateHandover', null, B).key, 'estate.done.handover');
      assert.ok(LU.actions.available('LU Broker', B).some((a) => a.label === 'estate.act.handoverDone'));
    },
  });
  const s = E(ctx);
  assert.ok(s.payout);
  assert.ok(s.payout.taken >= 800000); // 이자까지
  assert.equal(s.payout.amount, Math.round(s.payout.taken * 0.5));
  assert.equal(LU.state.sys('economy').past.find((p) => p.gen === 0).bank.balance, 0);
  assert.ok(LU.state.sys('identity').trail >= LU.identity.RULE.drained.death);
  s.payout.scam = false;
  const wait = s.payout.day - LU.state.core().day;
  const amount = s.payout.amount;
  let got = 0;
  const add = LU.game.add;
  LU.game.add = (name, d, V) => {
    if (name === 'money' && d === amount) got += d;
    return add(name, d, V);
  };
  game(ctx, at(day + wait, 23));
  LU.game.add = add;
  assert.equal(lineOf(LU, 'estate.report.brokerPaid').vars.amount, LU.game.money(amount));
  assert.equal(s.payout, null);
  assert.equal(got, amount); // 현금으로(계좌가 아니라 지갑에)
});

test('브로커가 넷에 하나는 계좌 돈을 들고 사라진다', () => {
  const { ctx, LU, V } = adult();
  LU.economy._bank.open(V);
  LU.economy._bank.deposit(300000, V);
  const { day } = newName(ctx, 2, {
    hook() {
      const B = game(ctx, at(2, 23), {}, 'LU Broker');
      LU.actions.run('estateHandover', null, B);
    },
  });
  E(ctx).payout.scam = true;
  game(ctx, at(day + 13, 23));
  assert.ok(said(LU, 'estate.report.brokerGone'));
  assert.ok(LU.state.sys('identity').trail >= LU.identity.RULE.drained.wash);
});

test('은행 현금 인출은 하루 £2,000까지', () => {
  const { ctx, LU } = adult();
  let V = game(ctx, at(3, 11), {}, 'LU Bank');
  LU.economy._bank.open(V);
  LU.economy._bank.deposit(500000, V);
  const m0 = V.money;
  const rows = LU.actions.available('LU Bank', V);
  const lim = rows.find((a) => a.label === 'bank.withdrawLimit');
  assert.ok(lim);
  LU.actions.run('bankWithdraw', lim.arg, V);
  assert.equal(V.money - m0, LU.economy.cashLeft({ bank: null }));
  assert.equal(LU.economy._bank.withdraw(1000, V), 0);
  assert.equal(LU.actions.available('LU Bank', V).find((a) => a.label === 'bank.withdrawAll').disabled, 'bank.limitReached');
  V = game(ctx, at(4, 11), {}, 'LU Bank');
  assert.ok(LU.economy._bank.withdraw(1000, V) > 0);
});

test('예전 세이브(스키마 16)에도 연금·상속 칸이 생긴다', () => {
  const { ctx, LU } = adult();
  const lu = ctx.State.variables.lu;
  lu.schema = 16;
  delete lu.sys.estate;
  LU.state.ensure();
  assert.equal(lu.schema, LU.state.SCHEMA);
  assert.equal(lu.sys.estate.gen, 0);
  assert.equal(lu.sys.estate.cases.length, 0);
});
