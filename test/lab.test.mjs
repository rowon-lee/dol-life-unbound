import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod as load, dol, quietCity, quietMask, quietHunger } from './harness.mjs';

const loadMod = () => quietHunger(quietMask(quietCity(load())));
const at = (d, hh, mm = 0) => d * 24 + hh - 7 + mm / 60;
const fresh = { tiredness: 0, stress: 0, stressmax: 10000, hunger: 0, thirst: 0, hygiene: 0, pain: 0, trauma: 0, traumamax: 5000 };
const CRIMES = ['assault', 'coercion', 'destruction', 'exposure', 'obstruction', 'prostitution', 'resisting', 'thievery', 'petty', 'trespassing'];
function crimeVars() {
  const c = {};
  for (const k of CRIMES) c[k] = { current: 0, history: 0, daily: 0, count: 0, countHistory: 0 };
  return c;
}

function game(ctx, hours, extra, passage) {
  const V = ctx.State.variables;
  if (passage !== undefined) ctx.State.passage = passage;
  Object.assign(V, dol(hours, V.sleepStat || 0), extra || {});
  ctx.LU.clock.tick(V);
  ctx.BASE = ctx.LU.state.core().day - Math.floor((hours + 7) / 24);
  ctx.LU.events.emit('passage:end', V);
  return V;
}
const L = (ctx) => ctx.LU.state.sys('lab');
const U = (ctx) => ctx.LU.state.sys('undying');
const said = (LU, key) => LU.state.core().history.some((h) => h.lines.some((l) => l.key === key));
const withRng = (LU, x, fn) => {
  const r = LU.rng.random;
  LU.rng.random = typeof x === 'function' ? x : () => x;
  try {
    return fn();
  } finally {
    LU.rng.random = r;
  }
};
/** 게임 날짜 인덱스(core.day) → 시험 날짜(at의 첫 값) */
const tday = (ctx, dayIndex) => dayIndex - ctx.BASE;
const row = (LU, passage, V, id) => LU.actions.available(passage, V).find((a) => a.id === id);

/** 졸업한 어른, 죽지 않는 몸, 2일째 22시 집(고아원 방) */
function undying(opts) {
  opts = opts || {};
  const ctx = loadMod();
  const { LU } = ctx;
  // 한 번 굴려 본 결과로 확률을 재는 시험은 씨앗을 고정한다(LU_SEED로 다른 씨앗을 돌려도 흔들리지 않게)
  if (opts.seed != null) LU.state.core().rng = opts.seed >>> 0;
  LU.npc.LIFE.callAt = 1000;
  for (const k of Object.keys(LU.npc.LIFE)) if (typeof LU.npc.LIFE[k] === 'number' && k !== 'callAt') LU.npc.LIFE[k] = 0;
  LU.undying.RULE.wearPerYear = 0;
  game(ctx, at(1, 22), Object.assign({ money: opts.money || 0, crime: crimeVars(), renttime: 7 }, fresh), 'Bedroom');
  LU.state.sys('education').school.status = 'graduated';
  LU.conditions.apply('graduate', { severity: 1 });
  if (opts.undying !== false) LU.undying.gain();
  const V = game(ctx, at(2, 22), fresh, 'Bedroom');
  return { ctx, LU, V };
}

/** 바로 연구소에 넣는다 */
function inside(opts) {
  const o = undying(opts);
  o.LU.lab.summon('taken', true);
  o.LU.lab.intake(o.V);
  o.V = game(o.ctx, at(2, 23), fresh, 'LU Lab');
  return o;
}

test('죽지 않는 몸이 아니면 데려가지 않는다', () => {
  const { ctx, LU, V } = undying({ undying: false });
  assert.equal(LU.lab.summon('taken', true), false);
  const e = { by: 'detective', undying: true, files: 3, records: 2, years: 40, held: false };
  LU.events.emit('identity:arrested', e);
  assert.equal(e.held, false);
  assert.equal(L(ctx).pending, null);
  assert.equal(LU.lab.takeover('Bedroom', V, LU.actions.nowInfo(V)), null);
});

test('표적이 되면 연구재단이 데리러 온다: 밤거리·집에서 이송 화면, 넣으면 일자리·선금 계약이 끊기고 소지품을 압수한다', () => {
  const { ctx, LU, V } = undying();
  LU.market.mark();
  assert.ok(LU.conditions.has('marked'));
  // 선금 계약이 있던 몸
  LU.state.sys('market').contract = { day: 2, advance: 1000, bags: 5, due: 9, missed: 0 };
  LU.lab.RULE.foundationRate = 1;
  let x = game(ctx, at(3, 10), fresh, 'Bedroom');
  assert.equal(L(ctx).pending.how, 'taken');
  assert.ok(said(LU, 'lab.report.foundation'));
  // 낮 거리에서는 안 데려가고, 집에서는 데려간다
  x.outside = 1;
  assert.equal(LU.lab.takeover('Harvest Street', x, { hour: 14 }), null);
  assert.equal(LU.lab.takeover('Harvest Street', x, { hour: 23 }), 'pickup');
  assert.equal(LU.lab.takeover('Bedroom', x, { hour: 14 }), 'pickup');
  // 전투·노출 중에는 안 바꾼다
  assert.equal(LU.lab.takeover('Bedroom', Object.assign({}, x, { combat: 1 }), { hour: 14 }), null);
  let taken = null;
  LU.events.on('lab:taken', (e) => (taken = e));
  const bag0 = LU.state.sys('items').inv.filter((i) => i.at === 'bag').length;
  assert.ok(bag0 > 0); // 처음 쥐여 준 낡은 휴대폰
  LU.lab.intake(x);
  assert.equal(taken.how, 'taken');
  // 들고 있던 물건은 접수대에서 압수된다
  assert.equal(LU.state.sys('items').inv.filter((i) => i.at === 'bag').length, 0);
  assert.equal(L(ctx).status, 'held');
  assert.ok(LU.conditions.has('inLab'));
  assert.equal(LU.state.sys('market').contract, null);
  assert.ok(L(ctx).scene.lines.some((l) => l.key === 'lab.intake.taken'));
  // 갇혀 있는데 연구소 밖 화면이 그려지면 수용실로 돌려보낸다
  assert.equal(LU.lab.takeover('Bedroom', x, { hour: 14 }), 'return');
  assert.equal(LU.lab.takeover('LU Lab', x, { hour: 14 }), null);
});

test('명함 번호로 전화하면 사례금을 먼저 받고, 이틀 뒤 차가 온다', () => {
  const { ctx, LU, V } = undying();
  LU.market.mark();
  const a = row(LU, 'Bedroom', V, 'labCall');
  assert.ok(a && !a.disabled);
  const r = LU.actions.run('labCall', null, V);
  assert.equal(r.key, 'lab.done.call');
  assert.equal(V.money, LU.lab.signPay()); // 물가가 곱해진 값
  assert.equal(L(ctx).pending.how, 'signed');
  assert.equal(LU.lab.takeover('Bedroom', V, { hour: 10 }), null); // 아직 이틀이 안 됐다
  // 화면은 모드 틱보다 먼저 그려지니 원본 시각의 날짜로 본다
  assert.equal(LU.lab.takeover('Bedroom', V, { hour: 10, dayIndex: L(ctx).pending.after }), 'pickup');
  assert.equal(row(LU, 'Bedroom', V, 'labCall'), undefined);
  const V2 = game(ctx, at(4, 22), fresh, 'Bedroom');
  assert.equal(LU.lab.takeover('Bedroom', V2, { hour: 22 }), 'pickup');
});

test('갇혀서 한 해: 실험이 돌며 장기가 떼이고 죽었다 깨고, 급식은 굶어 죽지 않을 만큼만', () => {
  // 한 해에 걸리는 실험 수는 굴림마다 크게 다르다(아래). 씨앗을 고정해 LU_SEED에 흔들리지 않게 한다
  const { ctx, LU, V } = inside({ seed: 20261122 });
  assert.equal(U(ctx).deaths, 0);
  const V2 = game(ctx, at(2 + 365, 23), { hunger: 1900, thirst: 1900, hygiene: 2500 }, 'LU Lab');
  const s = L(ctx);
  assert.equal(s.status, 'held');
  // 한 해 동안 어떤 실험이 몇 번 걸리는지는 굴림마다 크게 다르다(씨앗 25개: 적출 0~13, 사망 3~23, 피 29~158봉).
  // 그래서 적출·사망·채혈을 합쳐 "몸이 쉬지 않고 떼이고 죽는다"만 본다
  assert.ok(s.tally.deaths >= 3, 'deaths ' + s.tally.deaths);
  assert.ok(s.tally.bags > 25, 'bags ' + s.tally.bags);
  assert.ok(s.tally.harvest + s.tally.deaths >= 6, 'harvest ' + s.tally.harvest + ' deaths ' + s.tally.deaths);
  assert.equal(U(ctx).deaths, s.tally.deaths); // 죽지 않는 몸이 센다. 굶어 죽은 것은 없다(굶주린 채 들어와도)
  const dmg = U(ctx).dmg;
  assert.ok(['kidney', 'liver', 'lung', 'eye', 'heart', 'spine'].some((p) => dmg[p] > 0));
  // 급식: 정해진 값까지만
  assert.ok(V2.hunger <= LU.lab.RULE.fed.hunger && V2.thirst <= LU.lab.RULE.fed.thirst && V2.hygiene <= LU.lab.RULE.fed.hygiene);
  // 굶어 죽은 적은 없다(생존 속도 0)
  assert.ok(!LU.conditions.has('starving'));
  assert.ok(V2.trauma > 0, 'trauma ' + V2.trauma);
  assert.ok(V2.stress < V2.stressmax, 'stress ' + V2.stress);
  // 경비는 순응하면 느슨해진다
  assert.ok(s.sec < LU.lab.RULE.secStart);
  assert.equal(LU.panel.ids().indexOf('lab') > 0, true);
  assert.ok(LU.panel.html(V2).indexOf(LU.t('lab.title')) > 0);
});

test('안에서는 수집상·형사·재판이 손을 못 댄다(재판은 미뤄진다)', () => {
  const { ctx, LU, V } = inside();
  const c = LU.law.charge('theft');
  const hearing = c.hearing;
  game(ctx, at(tday(ctx, hearing) + 3, 23), fresh, 'LU Lab');
  const left = LU.state.sys('law').cases.find((x) => x.n === c.n);
  assert.ok(left && left.hearing > hearing && !left.warrant);
  assert.ok(!LU.conditions.has('wanted'));
});

test('탈출: 동선을 모르면 꾀하지 못하고, 확률은 동선 − 경비, 기회, 다리로 정한다', () => {
  const { ctx, LU, V } = inside();
  const s = L(ctx);
  assert.equal(row(LU, 'LU Lab', V, 'labEscape').disabled, 'lab.why.noRoute');
  s.obs = 80;
  s.sec = 30;
  const p0 = LU.lab.escapeOdds();
  assert.ok(Math.abs(p0 - (0.02 + 0.006 * 50)) < 0.011, String(p0));
  s.opp = { kind: 'fire', power: 0.2, day: LU.state.core().day };
  assert.ok(LU.lab.escapeOdds() > p0);
  // 무릎을 잃으면 기어서 나가는 만큼만
  U(ctx).dmg.knee = 1;
  assert.ok(LU.lab.escapeOdds() < p0);
  assert.ok(LU.lab.legs() >= LU.lab.RULE.legMin);
});

test('탈출 실패: 힘줄, 동선 절반, 경비 +20, 결박, 칩. 성공: 다뉴브 스트리트로, 추적과 영구 상태', () => {
  const { ctx, LU, V } = inside();
  const s = L(ctx);
  s.obs = 60;
  s.sec = 40;
  withRng(LU, 0.99, () => LU.actions.run('labEscape', null, V));
  assert.equal(s.status, 'held');
  assert.equal(s.obs, 30);
  assert.equal(s.sec, 60);
  assert.ok(s.chip);
  assert.ok(U(ctx).dmg.knee >= 0.25);
  assert.equal(row(LU, 'LU Lab', V, 'labEscape').disabled, 'lab.why.restrained');
  assert.ok(s.scene.lines.some((l) => l.key === 'lab.punish.chip'));
  // 결박이 풀린 뒤 다시: 이번엔 성공
  const V2 = game(ctx, at(2 + 40, 23), fresh, 'LU Lab');
  assert.equal(s.restrained, null);
  s.obs = 90;
  let out = null;
  LU.events.on('lab:escaped', (e) => (out = e));
  withRng(LU, 0, () => LU.actions.run('labEscape', null, V2));
  assert.equal(s.status, 'out');
  assert.ok(out && out.days >= 39);
  assert.equal(s.hunt, LU.lab.RULE.huntStart + LU.lab.RULE.huntChip);
  assert.ok(!LU.conditions.has('inLab'));
  assert.ok(LU.conditions.has('labSurvivor') && LU.conditions.has('labChip') && LU.conditions.has('labHunted'));
  assert.equal(s.scene.exits[0].to, 'Danube Street');
  assert.ok(s.scene.lines.some((l) => l.key === 'lab.escape.chip'));
});

test('직원: 마음이 무른 사람이면 순응·말 걸기로 믿음이 쌓여 문을 열어 주겠다고 한다. 밀고일 수도 있다', () => {
  const { ctx, LU, V } = inside();
  const s = L(ctx);
  s.staff.soft = true;
  s.staff.until = LU.state.core().day + 3000;
  const t = LU.actions.run('labTalk', null, V);
  assert.ok(/^lab\.talk\.soft/.test(t.key));
  assert.equal(row(LU, 'LU Lab', V, 'labTalk').disabled, 'lab.why.talked');
  // 순응한 채 몇 해
  LU.lab.RULE.oppPerYear = 0;
  let d = 2;
  // 한 달씩 버틴다(반년씩 넘기면 제안이 나왔다가 그 사이에 흐지부지될 수 있다). 믿음이 차면 달마다 35%로 제안한다
  for (let i = 0; i < 72 && !s.staff.offered; i++) {
    d += 30;
    game(ctx, at(d, 23), fresh, 'LU Lab');
  }
  assert.ok(s.staff.offered, 'trust ' + s.staff.trust);
  assert.ok(said(LU, 'lab.report.offer'));
  // 밀고: 잡혀서 벌
  s.staff.mole = true;
  const V2 = game(ctx, at(d, 23, 30), fresh, 'LU Lab');
  let betrayed = false;
  LU.events.on('lab:betrayed', () => (betrayed = true));
  LU.actions.run('labInsider', null, V2);
  assert.ok(betrayed && s.status === 'held' && s.chip);
  assert.ok(s.scene.lines.some((l) => l.key === 'lab.insider.mole'));
  assert.equal(s.staff.offered, false);
  // 진짜 제안이면 나간다
  s.staff.offered = true;
  s.staff.mole = false;
  s.restrained = null;
  withRng(LU, 0, () => LU.actions.run('labInsider', null, V2));
  assert.equal(s.status, 'out');
  assert.ok(s.scene.lines.some((l) => l.key === 'lab.escape.out.insider'));
});

test('형사에게 잡히면 증거가 무거울수록 그 자리에서 넘겨지고(held), 아니면 연구 대상 심리가 열린다', () => {
  const { ctx, LU, V } = undying();
  const e = { by: 'detective', undying: true, files: 4, records: 3, years: 35, arrests: 1, held: false };
  assert.ok(LU.lab.arrestOdds(e) > 0.8);
  withRng(LU, 0.1, () => LU.events.emit('identity:arrested', e));
  assert.equal(e.held, true);
  assert.equal(L(ctx).pending.how, 'arrest');
  assert.ok(L(ctx).pending.urgent);
  // 급한 이송은 아무 평범한 화면에서
  assert.equal(LU.lab.takeover('Cliff Street', Object.assign({}, V, { outside: 1 }), { hour: 12 }), 'pickup');
  assert.equal(LU.lab.takeover('LU Scene', V, { hour: 12 }), null);

  const b = undying();
  const e2 = { by: 'detective', undying: true, files: 0, records: 0, years: 0, arrests: 1, held: false };
  withRng(b.LU, 0.99, () => b.LU.events.emit('identity:arrested', e2));
  assert.equal(e2.held, false);
  const c = b.LU.state.sys('law').cases.find((x) => x.type === 'research');
  assert.ok(c && c.why === 'arrest');
  assert.ok(b.LU.conditions.has('onTrial'));
  // 같은 반년 안에는 다시 청구하지 않는다
  b.LU.events.emit('identity:outed', {});
  assert.equal(b.LU.state.sys('law').cases.filter((x) => x.type === 'research').length, 1);
});

test('연구 대상 심리: 나가서 지면 특수 보호 처분, 안 나가면 궐석 처분. 둘 다 연구소가 데려간다', () => {
  const { ctx, LU, V } = undying();
  LU.events.emit('identity:outed', {});
  const c = LU.state.sys('law').cases.find((x) => x.type === 'research');
  assert.ok(c);
  // 출석, 진다
  let committed = null;
  LU.events.on('law:committed', (e) => (committed = e));
  const V2 = game(ctx, at(tday(ctx, c.hearing), 11), fresh, 'LU Court');
  const v = withRng(LU, 0.99, () => LU.law.attend(c.n, V2));
  assert.equal(v.key, 'law.verdict.research.committed');
  assert.ok(v.lab && committed && !committed.absent);
  assert.equal(L(ctx).pending.how, 'court');
  assert.ok(L(ctx).pending.urgent);

  // 궐석
  const b = undying();
  b.LU.events.emit('identity:outed', {});
  const c2 = b.LU.state.sys('law').cases.find((x) => x.type === 'research');
  game(b.ctx, at(tday(b.ctx, c2.hearing) + 1, 10), fresh, 'Bedroom');
  assert.ok(said(b.LU, 'law.report.researchAbsent'));
  assert.equal(L(b.ctx).pending.how, 'court');
  assert.equal(L(b.ctx).pending.urgent, false);
  // 끌려가면 연구 심리는 닫힌다
  b.LU.events.emit('identity:outed', {});
  b.LU.lab.intake(b.V);
  assert.equal(b.LU.state.sys('law').cases.filter((x) => x.type === 'research').length, 0);
});

test('나온 뒤: 추적은 식지만 칩이 있으면 바닥이 남고, 다시 잡히면 경비가 조이고 동선은 30%만', () => {
  const { ctx, LU, V } = inside();
  const s = L(ctx);
  s.obs = 90;
  s.sec = 30;
  s.chip = true;
  withRng(LU, 0, () => LU.lab.attempt(V));
  assert.equal(s.status, 'out');
  const d0 = tday(ctx, LU.state.core().day);
  LU.lab.RULE.recaptureRate = 0;
  game(ctx, at(d0 + 1000, 10), fresh, 'Bedroom');
  assert.ok(Math.abs(s.hunt - LU.lab.RULE.chipFloor) < 1, String(s.hunt));
  // 신분을 바꿔도 칩 바닥은 남는다
  LU.events.emit('identity:changed', { kind: 'death', gen: 1 });
  assert.equal(s.hunt, LU.lab.RULE.chipFloor);
  // 시술소에서 칩을 빼면 바닥이 없어진다
  const V2 = game(ctx, at(d0 + 1000, 22), Object.assign({}, fresh, { money: 1000000 }), 'LU Backroom');
  const a = row(LU, 'LU Backroom', V2, 'labChip');
  assert.ok(a && !a.disabled, JSON.stringify(a));
  const r = withRng(LU, 0.99, () => LU.actions.run('labChip', null, V2));
  assert.equal(r.key, 'lab.done.chip');
  assert.equal(s.chip, false);
  assert.ok(U(ctx).dmg.nerve > 0);
  // 다시 잡혀 온다
  s.hunt = 90;
  LU.lab.RULE.recaptureRate = 1;
  game(ctx, at(d0 + 1002, 10), fresh, 'Bedroom');
  assert.equal(s.pending.how, 'recapture');
  LU.lab.intake(V2);
  assert.equal(s.obs, 27);
  assert.ok(s.sec >= LU.lab.RULE.secStart + LU.lab.RULE.secBack);
  assert.ok(s.chip);
  assert.ok(s.scene.lines.some((l) => l.key === 'lab.intake.back'));
});

test('수십 년: 순응으로 경비를 늦추고 관찰로 동선을 익히면 결국 빠져나간다(내부자 없이)', () => {
  const seeds = [11, 22, 33, 44, 55];
  const years = [];
  for (const seed of seeds) {
    const { ctx, LU, V } = inside({ seed });
    const s = L(ctx);
    s.staff.soft = false; // 내부자 없이
    s.staff.until = 1e9;
    let d = 2;
    let y = null;
    for (let i = 0; i < 70 && s.status === 'held'; i++) {
      // 경비가 빡빡하면 순응해서 늦추고, 느슨해지면 관찰. 확률이 12% 넘으면 시도
      LU.lab.setStance(s.sec > 40 ? 'comply' : 'watch');
      d += 365;
      const Vx = game(ctx, at(d, 23), fresh, 'LU Lab');
      if (!LU.lab.cantEscape() && LU.lab.escapeOdds() >= 0.12) LU.lab.attempt(Vx);
      if (s.status === 'out') y = i + 1;
    }
    years.push(y);
  }
  // 몇 해 만에 나오지는 않고, 거의 다 언젠가는 나온다
  assert.ok(years.every((y) => y == null || y >= 8), JSON.stringify(years));
  assert.ok(years.filter((y) => y != null).length >= 3, JSON.stringify(years));
});

test('예전 세이브(스키마 22)에도 연구소 칸이 생긴다', () => {
  const ctx = loadMod();
  ctx.State.variables.lu = { schema: 22, core: { lang: 'ko' }, sys: {}, conds: [] };
  ctx.LU.state.ensure();
  assert.equal(ctx.State.variables.lu.schema, ctx.LU.state.SCHEMA);
  assert.equal(ctx.LU.state.sys('lab').status, null);
  assert.equal(ctx.LU.state.sys('lab').sec, ctx.LU.lab.RULE.secStart);
});

test('갇힌 기간은 들어온 날이 1일째이고, 해가 안 찼으면 "0년"을 쓰지 않는다', () => {
  const { ctx, LU } = inside();
  assert.match(LU.lab.cellText(), /갇힌 지 1일째다/);
  assert.doesNotMatch(LU.lab.cellText(), /0년/);
  game(ctx, at(2 + 400, 23), fresh, 'LU Lab');
  assert.match(LU.lab.cellText(), /갇힌 지 1년 \d+일째다/);
});
