/* 특수부대(특수임무대): 군인(army) 일병부터 지원하는 선발 → 훈련 → 작전 길. 몸을 키운 끝에 갈 수 있는 자리다.
 *
 * 지원: 해군 기지(LU Base)에서. 군인 직업 일병 이상(직위 상태 pos_army), 힘(body:power 질의의 base) RULE.need.power,
 *   원본 체력 $athletics RULE.need.athletics 이상. 떨어지면 RULE.select.retry일 뒤 다시.
 * 선발 과정(3일, 원본 <<pass>>): 통과 확률 = 로지스틱((지금 힘 − need) / spread). 지금 힘은 몸 상태(근육통·부상·피로)를 곱한 값.
 *   붙든 떨어지든 피로가 꽉 차고 스트레스·고통·트라우마, 확률로 부상(body:hurt). 그 3일은 근무로 쳐 준다(job:excused).
 *   전투식량을 받으므로 그동안 배고픔·목마름이 천천히 오른다(숨은 상태 fieldRations).
 * 교육생: RULE.course.days일 안에 훈련(body:drill, 4시간)을 RULE.course.drills번 마치면 팀원. 못 마치면 탈락.
 * 대비 태세 ready 0~100: 훈련마다 +RULE.ready.drill, 날마다 −RULE.ready.perDay. 0이 되면 원래 부대로 돌려보낸다.
 * 작전 호출: 팀원부터 RULE.call.every일 간격으로 호출, RULE.call.due일 안에 기지에 오지 않으면 탈락.
 *   다친 몸(body.labour 0.5 밑)이면 그 호출은 다른 팀에 넘어가고 며칠 뒤 다시.
 *   작전 OPS: 밀수선 급습·인질 구출·산악 정찰·해외 파견(선임 팀원부터). 성공 확률 = 로지스틱((지금 힘 + 등급 × tierBonus + (ready − 50) / 5 − need) / spread).
 *   성공하면 작전 수당 전부(실패면 40%), 실패하면 부상·죽음·동료 죽음 확률이 커진다.
 *   부상(body:hurt), 동료 죽음(신문에는 "훈련 중 사고"), 사람을 죽임, 민간인 피해(opGuilt 1년), 전투 스트레스 combatStress가 쌓인다.
 *   치명상: 보통 몸이면 크게 다쳐 의병 제대(위로금), 죽지 않는 몸이면 죽었다 깨어나고(specops:killed → undying)
 *   그걸 본 팀이 보고하면 identity:outed { why: specops }(형사·연구소가 받는다). 어느 쪽이든 팀에서 나간다.
 * 등급 TIERS: 교육생 → 팀원 → 선임 팀원 → 부팀장 → 팀장. 성공한 작전 수 RULE.up으로 오른다.
 *   상태 specops(심각도 (등급 + 1) / 5): 인상·인사평가(career.review)·거리 강도 덜 당함·기분.
 *   28일마다 특수 근무 수당(pay:income why wage).
 * 전투 스트레스 combatStress: 작전마다 쌓이고 365일 시간 상수로 천천히 빠진다. 밤마다 악몽으로 원본 스트레스가 오른다.
 * 군인 직업을 그만두거나 잘리면(job:quit|fired|retired) 팀에서도 빠진다. 다시 지원은 RULE.dropWait일 뒤.
 * 다른 시스템과는 상태·보정치·이벤트(body:power, body:drill, body:hurt, job:excused, pay, news:item, specops:*)로만 이어진다.
 * 정산 work 단계. */
(function (LU) {
  'use strict';
  const PLACE = 'LU Base';
  const TIERS = ['trainee', 'member', 'senior', 'deputy', 'lead'];
  const OPS = {
    raid: { hours: 14, need: 140, danger: 0.25, pay: 30000, kill: 0.5, civ: 0.06, tier: 1 },
    rescue: { hours: 24, need: 160, danger: 0.35, pay: 50000, kill: 0.6, civ: 0.1, tier: 1 },
    recon: { hours: 72, need: 150, danger: 0.2, pay: 60000, kill: 0.2, civ: 0.02, tier: 1 },
    abroad: { hours: 168, need: 175, danger: 0.45, pay: 200000, kill: 0.8, civ: 0.12, tier: 2 },
  };
  const RULE = {
    minRank: 1, // 일병부터
    need: { power: 110, athletics: 550 },
    select: { minutes: 4320, need: 135, spread: 14, hurt: 0.35, stress: 1500, pain: 80, trauma: 60, retry: 90 },
    hurtKinds: { sprain: 3, bruise: 3, cut: 2, fracture: 1, concussion: 0.6 },
    course: { drills: 6, days: 42 },
    ready: { start: 50, drill: 25, perDay: 2.5, warn: 25 },
    drillHours: [6, 22],
    spread: 16,
    tierBonus: 8,
    up: [null, null, 4, 10, 20], // 이 등급이 되려면 성공한 작전 수
    call: { every: [10, 24], due: 2, injuredWait: 3 },
    failPay: 0.4,
    hurt: { fail: 2 }, // 실패면 다칠 확률 × 2
    fatal: { base: 0.12, fail: 3 }, // × danger
    mate: { base: 0.2, fail: 3 }, // × danger
    seen: 0.7, // 죽지 않는 몸이 일어나는 걸 팀이 보고할 확률
    stressAdd: { op: 0.06, fail: 0.08, kill: 0.06, mate: 0.15, civ: 0.2, fatal: 0.2 },
    stress: { win: 400, fail: 1200 },
    tiredPerHour: 40,
    trauma: { op: 30, mate: 80, civ: 120, fatal: 150 },
    stressTau: 365,
    nightmare: 300, // 밤마다 원본 스트레스 × combatStress 심각도
    guiltDays: 365,
    allowance: { every: 28, base: 40000, perTier: 20000 },
    wounded: 150000, // 의병 제대 위로금
    dropWait: 365,
    rations: 0.25, // 선발·작전 동안 배고픔·목마름 오르는 속도
  };

  LU.conditions.define({
    id: 'specops',
    effects: [
      { stat: 'social.impression', mul: 1.12 },
      { stat: 'career.review', add: 8 },
      { stat: 'city.mug', mul: 0.5 },
      { stat: 'mind.mood', add: 3 },
    ],
  });
  LU.conditions.define({
    id: 'combatStress',
    effects: [
      { stat: 'mind.mood', add: -25 },
      { stat: 'mind.focus', mul: 0.8 },
      { stat: 'body.workPerf', mul: 0.9 },
      { stat: 'social.impression', mul: 0.9 },
    ],
  });
  LU.conditions.define({ id: 'opGuilt', effects: [{ stat: 'mind.mood', add: -12 }] });
  LU.conditions.define({
    id: 'fieldRations',
    hidden: true,
    effects: [
      { stat: 'need.hungerRate', mul: RULE.rations },
      { stat: 'need.thirstRate', mul: RULE.rations },
    ],
  });

  const sys = LU.registerSystem({
    id: 'specops',
    OPS,
    RULE,
    TIERS,
    init() {
      return { army: false, tier: null, since: null, drills: 0, ready: 0, ops: 0, wins: 0, mates: 0, kills: 0, civ: 0, call: null, nextCall: null, retry: null, out: null, outWhy: null, tries: 0, lastDrill: null, paid: null };
    },
  });

  const st = () => LU.state.sys('specops');
  const today = () => LU.state.core().day;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const R = () => (LU.specops && LU.specops.rand ? LU.specops.rand() : LU.rng.random());
  const money = (p) => LU.game.money(p);
  const round100 = (p) => Math.round(p / 100) * 100;
  const odds = (x) => 1 / (1 + Math.exp(-x));

  const ARMY_TOP = () => (LU.careerData && LU.careerData.JOBS.army ? LU.careerData.JOBS.army.days.length : 18);
  /** 군인 직급(0~). 직위 상태 pos_army가 없으면 이병(0)이거나 군인이 아님 */
  function armyRank() {
    const c = LU.conditions.get('pos_army');
    return c ? Math.round((c.severity || 0) * ARMY_TOP()) : 0;
  }
  const inArmy = () => !!st().army || LU.conditions.has('pos_army');

  /** 지금 몸으로 낼 수 있는 힘(몸 시스템에 묻는다). { power, base } */
  function power(V) {
    const q = { V };
    LU.events.emit('body:power', q);
    return { power: q.power || 0, base: q.base || 0 };
  }
  /** 몸이 훈련을 못 하는 이유(몸 시스템에 묻는다) */
  function bodyWhy(V) {
    const q = { V, dry: true };
    LU.events.emit('body:drill', q);
    return q.why || null;
  }

  function pick(w) {
    let sum = 0;
    for (const k in w) sum += w[k];
    let x = R() * sum;
    for (const k in w) {
      x -= w[k];
      if (x <= 0) return k;
    }
    return Object.keys(w)[0];
  }

  function sync() {
    const s = st();
    if (s.tier != null) LU.conditions.apply('specops', { severity: (s.tier + 1) / TIERS.length, src: 'specops' });
    else if (LU.conditions.has('specops')) LU.conditions.remove('specops');
  }

  /** 선발·작전 동안 부대 일로 쳐 주고 전투식량을 먹인다 */
  function away(minutes) {
    const d = today();
    LU.events.emit('job:excused', { field: 'army', from: d, to: d + Math.ceil(minutes / 1440) });
    LU.conditions.apply('fieldRations', { severity: 1, src: 'specops', until: LU.clock.now() + minutes + 30 });
  }

  function addStress(x) {
    const c = LU.conditions.get('combatStress');
    const sev = clamp((c ? c.severity || 0 : 0) + x, 0, 1);
    LU.conditions.apply('combatStress', { severity: sev, src: 'specops' });
    return sev;
  }

  function hurt(lines, mul) {
    if (R() >= mul * LU.mod.value('body.injuryRisk', 1)) return;
    const kind = pick(RULE.hurtKinds);
    LU.events.emit('body:hurt', { kinds: { [kind]: 1 }, src: 'specops' });
    lines.push({ key: 'specops.hurt.' + kind });
  }

  /** 지원을 못 하는 이유 { key, vars } 또는 null */
  function applyBlock(V) {
    const s = st();
    const d = today();
    if (s.tier != null) return { key: 'specops.why.member' };
    if (armyRank() < RULE.minRank) return { key: 'specops.why.rank' };
    if (s.retry != null && d < s.retry) return { key: 'specops.why.retry', vars: { days: s.retry - d } };
    const p = power(V);
    if (p.base < RULE.need.power) return { key: 'specops.why.power', vars: { have: Math.round(p.base), need: RULE.need.power } };
    const ath = typeof V.athletics === 'number' ? V.athletics : 0;
    if (ath < RULE.need.athletics) return { key: 'specops.why.athletics', vars: { have: Math.round(ath), need: RULE.need.athletics } };
    const why = bodyWhy(V);
    if (why) return { key: why };
    return null;
  }
  const selectOdds = (V) => odds((power(V).power - RULE.select.need) / RULE.select.spread);

  /** 선발 과정 3일. → { pass, odds, lines } */
  function select(V) {
    if (applyBlock(V)) return null;
    const s = st();
    const d = today();
    const p = selectOdds(V);
    const pass = R() < p;
    const lines = [{ key: 'specops.select.start' }];
    s.tries++;
    away(RULE.select.minutes);
    LU.game.add('tiredness', LU.game.max('tiredness', V), V);
    LU.game.add('stress', RULE.select.stress, V);
    LU.game.add('pain', RULE.select.pain, V);
    LU.game.add('trauma', RULE.select.trauma, V);
    hurt(lines, RULE.select.hurt);
    if (pass) {
      Object.assign(s, { tier: 0, since: d, drills: 0, ready: RULE.ready.start, call: null, nextCall: null, retry: null, paid: d });
      lines.push({ key: 'specops.select.pass', vars: { n: RULE.course.drills, days: RULE.course.days } });
      LU.events.emit('specops:selected', {});
    } else {
      s.retry = d + RULE.select.retry;
      lines.push({ key: 'specops.select.fail', vars: { days: RULE.select.retry } });
      LU.events.emit('specops:failed', {});
    }
    sync();
    return { pass, odds: p, lines };
  }

  /** 훈련을 못 하는 이유 키 */
  function drillBlock(V, now) {
    const s = st();
    if (s.tier == null) return 'specops.why.notMember';
    if (now && (now.hour < RULE.drillHours[0] || now.hour >= RULE.drillHours[1])) return 'specops.why.drillHours';
    if (s.lastDrill === today()) return 'specops.why.drilled';
    return bodyWhy(V);
  }

  /** 훈련 4시간. → { out(몸 결과), ready, promoted } */
  function drill(V, now) {
    if (drillBlock(V, now)) return null;
    const q = { V };
    LU.events.emit('body:drill', q);
    if (!q.out) return null;
    const s = st();
    s.lastDrill = today();
    s.drills++;
    s.ready = clamp(s.ready + RULE.ready.drill, 0, 100);
    let promoted = false;
    if (s.tier === 0 && s.drills >= RULE.course.drills) {
      s.tier = 1;
      s.nextCall = today() + RULE.call.every[0];
      promoted = true;
      LU.events.emit('specops:promoted', { tier: 1 });
    }
    sync();
    return { out: q.out, ready: s.ready, promoted };
  }

  function nextCall(d) {
    const [a, b] = RULE.call.every;
    return d + a + Math.floor(R() * (b - a + 1));
  }
  function pickOp(tier) {
    const ks = Object.keys(OPS).filter((k) => OPS[k].tier <= tier);
    return ks[Math.floor(R() * ks.length)] || 'raid';
  }
  function opOdds(V, k) {
    const s = st();
    const O = OPS[k];
    return odds((power(V).power + RULE.tierBonus * (s.tier || 0) + (s.ready - 50) / 5 - O.need) / RULE.spread);
  }

  /** 팀에서 나간다. why: quit | ready | course | missed | army | wounded | seen */
  function leave(why) {
    const s = st();
    if (s.tier == null) return;
    s.tier = null;
    s.call = null;
    s.nextCall = null;
    s.out = today();
    s.outWhy = why;
    s.retry = today() + RULE.dropWait;
    sync();
    LU.events.emit('specops:dropped', { why });
  }

  /** 작전 한 번. → { win, odds, lines } */
  function operate(V) {
    const s = st();
    if (s.tier == null || !s.call) return null;
    const k = s.call.k;
    const O = OPS[k];
    const p = opOdds(V, k);
    const win = R() < p;
    const lines = [{ key: 'specops.op.' + k + '.' + (win ? 'win' : 'fail') }];
    const f = win ? 1 : RULE.mate.fail;
    away(O.hours * 60);
    s.call = null;
    s.ops++;
    s.nextCall = nextCall(today());
    LU.game.add('tiredness', RULE.tiredPerHour * O.hours, V);
    LU.game.add('stress', win ? RULE.stress.win : RULE.stress.fail, V);
    let trauma = RULE.trauma.op;
    let stress = RULE.stressAdd.op + (win ? 0 : RULE.stressAdd.fail);
    hurt(lines, O.danger * (win ? 1 : RULE.hurt.fail));
    if (win && R() < O.kill) {
      s.kills++;
      stress += RULE.stressAdd.kill;
      lines.push({ key: 'specops.op.killed', vars: { n: s.kills } });
    }
    if (R() < RULE.mate.base * O.danger * f) {
      s.mates++;
      stress += RULE.stressAdd.mate;
      trauma += RULE.trauma.mate;
      lines.push({ key: 'specops.op.mate', vars: { n: s.mates } });
      LU.events.emit('news:item', { key: 'news.specops.accident', w: 1 });
      LU.events.emit('specops:mateKilled', {});
    }
    if (R() < O.civ * (win ? 1 : 2)) {
      s.civ++;
      stress += RULE.stressAdd.civ;
      trauma += RULE.trauma.civ;
      LU.conditions.apply('opGuilt', { severity: 1, src: 'specops', until: LU.clock.now() + RULE.guiltDays * 1440 });
      lines.push({ key: 'specops.op.civilian' });
      LU.events.emit('specops:civilian', {});
    }
    // 작전 수당(실패해도 일부)
    const amount = round100(LU.pay.price(O.pay * (1 + 0.25 * s.tier) * (win ? 1 : RULE.failPay)));
    const how = LU.pay.income(amount, V, 'wage');
    lines.push({ key: how === 'account' ? 'specops.op.paidAccount' : 'specops.op.paidCash', vars: { amount: money(amount) } });
    if (win) {
      s.wins++;
      const to = s.tier + 1;
      if (to < TIERS.length && RULE.up[to] != null && s.wins >= RULE.up[to]) {
        s.tier = to;
        lines.push({ key: 'specops.op.promoted', vars: { tier: LU.t('specops.tier.' + TIERS[to]) } });
        LU.events.emit('specops:promoted', { tier: to });
      }
    }
    // 치명상
    let fatal = false;
    if (R() < RULE.fatal.base * O.danger * (win ? 1 : RULE.fatal.fail)) {
      fatal = true;
      stress += RULE.stressAdd.fatal;
      trauma += RULE.trauma.fatal;
      if (LU.conditions.has('undying')) {
        lines.push({ key: 'specops.op.died' });
        LU.events.emit('specops:killed', {});
        const seen = R() < RULE.seen;
        if (seen) {
          lines.push({ key: 'specops.op.seen' });
          LU.events.emit('identity:outed', { why: 'specops', undying: true });
        } else lines.push({ key: 'specops.op.unseen' });
        leave(seen ? 'seen' : 'wounded');
      } else {
        LU.events.emit('body:hurt', { kinds: { fracture: 1 }, src: 'specops' });
        LU.events.emit('body:hurt', { kinds: { concussion: 1 }, src: 'specops' });
        LU.game.add('pain', 200, V);
        const comp = round100(LU.pay.price(RULE.wounded));
        LU.pay.income(comp, V, 'specops');
        lines.push({ key: 'specops.op.wounded', vars: { amount: money(comp) } });
        leave('wounded');
      }
    }
    LU.game.add('trauma', trauma, V);
    addStress(stress);
    sync();
    LU.events.emit('specops:op', { kind: k, win, fatal });
    return { win, odds: p, lines, fatal };
  }

  /* ---------- 정산 ---------- */
  LU.settle.on('work', (ctx) => {
    try {
      const s = st();
      const V = typeof State !== 'undefined' ? State.variables : null;
      if (!V || V.statFreeze === true) return;
      const d = today();
      const days = ctx.days || 1;
      // 전투 스트레스: 천천히 빠지고, 남아 있는 만큼 밤마다 악몽
      const c = LU.conditions.get('combatStress');
      if (c) {
        LU.game.add('stress', RULE.nightmare * (c.severity || 0) * Math.min(days, 3), V);
        const sev = (c.severity || 0) * Math.exp(-days / RULE.stressTau);
        if (sev < 0.03) LU.conditions.remove('combatStress');
        else c.severity = sev;
        if ((c.severity || 0) >= 0.3) ctx.report('specops.report.nightmare', null, 'warn');
      }
      if (s.tier == null) return;
      if (!inArmy()) {
        leave('army');
        ctx.report('specops.report.drop.army', null, 'warn');
        return;
      }
      if (s.tier === 0 && d - s.since > RULE.course.days) {
        leave('course');
        ctx.report('specops.report.drop.course', { n: s.drills, need: RULE.course.drills }, 'warn');
        return;
      }
      s.ready = clamp(s.ready - RULE.ready.perDay * days, 0, 100);
      if (s.ready <= 0) {
        leave('ready');
        ctx.report('specops.report.drop.ready', null, 'warn');
        return;
      }
      if (s.ready < RULE.ready.warn) ctx.report('specops.report.ready', { ready: Math.round(s.ready) }, 'warn');
      // 작전 호출
      if (s.call && d > s.call.due) {
        leave('missed');
        ctx.report('specops.report.drop.missed', null, 'warn');
        return;
      }
      if (!s.call && s.tier >= 1) {
        if (s.nextCall == null) s.nextCall = nextCall(d);
        if (d >= s.nextCall) {
          if (LU.mod.value('body.labour', 1) < 0.5) {
            s.nextCall = d + RULE.call.injuredWait;
            ctx.report('specops.report.benched', null, 'warn');
          } else {
            s.call = { k: pickOp(s.tier), due: d + RULE.call.due };
            ctx.report('specops.report.call', { op: LU.t('specops.opName.' + s.call.k), days: RULE.call.due }, 'warn');
          }
        }
      }
      // 특수 근무 수당
      if (s.paid == null) s.paid = d;
      if (d - s.paid >= RULE.allowance.every) {
        const n = Math.floor((d - s.paid) / RULE.allowance.every);
        s.paid += n * RULE.allowance.every;
        const amount = round100(LU.pay.price((RULE.allowance.base + RULE.allowance.perTier * s.tier) * n));
        const how = LU.pay.income(amount, V, 'wage');
        ctx.report(how === 'account' ? 'specops.report.paidAccount' : 'specops.report.paidCash', { amount: money(amount) });
      }
    } catch (e) {
      console.error('[LU] 특수부대 정산 실패', e);
    }
  });

  // 군인 직업이 있는지 적어 둔다(이병은 직위 상태가 없다)
  LU.events.on('job:hired', (e) => {
    if (e && e.field === 'army') st().army = true;
  });
  for (const ev of ['job:quit', 'job:fired', 'job:retired']) {
    LU.events.on(ev, (e) => {
      if (e && e.field === 'army') st().army = false;
    });
  }

  LU.specops = { PLACE, OPS, RULE, TIERS, st, armyRank, applyBlock, select, selectOdds, drill, drillBlock, operate, opOdds, leave, sync, rand: null, _sys: sys };
})(globalThis.LU);
