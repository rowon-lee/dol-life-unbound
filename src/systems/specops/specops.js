/* 특수 직업(정예 부대): 몸을 키운 끝에 가는 자리. 부대 정의는 units.js(LU.specopsData.UNITS).
 *   특수임무대(군인)·경찰특공대(경찰)·119 특수구조대(소방관)·해양특수구조단(해양경찰)·요인 경호팀(보안 요원)·민간 군사 기업(경력자).
 * 한 번에 한 부대만. 바탕 직업이 있는 부대는 그 직업 minRank 직급부터(직위 상태 pos_<job>), 민간 군사 기업은 다른 부대(vetFrom)에서
 *   선임(등급 vet) 이상을 지낸 사람만.
 *
 * 지원: 부대 장소에서. 힘(body:power 질의의 base)·원본 체력 $athletics 문턱. 떨어지면 RULE.retry일 뒤 다시.
 * 선발 시험(select.minutes, 원본 <<pass>>): 통과 확률 = 로지스틱((지금 힘 − select.need) / RULE.selectSpread).
 *   지금 힘은 몸 상태(근육통·부상·피로)를 곱한 값. 붙든 떨어지든 피로(maxTired면 꽉 참)·스트레스·고통·트라우마, 확률로 부상(body:hurt).
 *   그동안은 바탕 직업 근무로 쳐 주고(job:excused), 숨은 상태 fieldRations가 배고픔·목마름을 천천히 오르게 한다.
 * 교육생(drill 부대만): RULE.course.days일 안에 훈련(body:drill, 4시간, 하루 한 번) RULE.course.drills번이면 1등급. 못 마치면 탈락.
 *   대비 태세 ready 0~100: 훈련마다 +drill, 날마다 −perDay. 0이면 원래 자리로 돌려보낸다. 훈련 없는 부대는 바로 1등급, ready 고정.
 * 호출: 1등급부터 call(부대) 또는 RULE.call.every일 간격, RULE.call.due일 안에 장소로 오지 않으면 탈락. 다친 몸이면 다른 팀이 나간다.
 *   출동 성공 = 로지스틱((지금 힘 + 등급 × tierBonus + (ready − 50) / 5 − 난이도) / spread). 성공이면 수당 전부, 실패면 40%.
 *   사람을 죽임(kill)·구함(save), 부상, 동료 죽음(부대마다 덮는 방식이 다름, 신문), 엉뚱한 사람이 다침(opGuilt 1년, civLegal이면 기소·민사),
 *   출동 자체의 법 문제(opLegal: 민간 군사 기업 여권법), 외상 후 스트레스 dutyStress(365일 시간 상수, 밤마다 악몽 스트레스).
 *   치명상: 보통 몸은 의병 제대·산재 위로금(민간 군사 기업은 없음), 죽지 않는 몸은 죽었다 깨어나고(specops:killed → undying)
 *   그걸 본 팀이 보고하면 identity:outed { why: specops }. 어느 쪽이든 부대에서 나간다.
 * 등급 다섯(이름은 부대마다): 교육생 → 1 → 2 → 3 → 4. 성공 수 RULE.up으로 오른다. 상태 specops(심각도 (등급 + 1) / 5).
 * 28일마다 특수 근무 수당(allowance). 바탕 직업을 그만두면(job:quit|fired|retired) 빠지고, 다시 지원은 RULE.dropWait일 뒤.
 * 다른 시스템과는 상태·보정치·이벤트(body:power, body:drill, body:hurt, job:excused, pay, news:item, specops:*)로만 이어진다.
 * 법은 specops:charge { why }·specops:sued { creditor, amount }를 받는다. 정산 work 단계. */
(function (LU) {
  'use strict';
  const UNITS = LU.specopsData.UNITS;
  const TIERS = 5;
  const RULE = {
    selectSpread: 14,
    retry: 90,
    course: { drills: 6, days: 42 },
    ready: { start: 50, drill: 25, perDay: 2.5, warn: 25, fixed: 60 },
    drillHours: [6, 22],
    drillMinutes: 240,
    spread: 16,
    tierBonus: 8,
    up: [null, null, 4, 10, 20], // 이 등급이 되려면 성공한 출동 수
    call: { every: [10, 24], due: 2, injuredWait: 3 },
    failPay: 0.4,
    hurtFail: 2, // 실패면 다칠 확률 × 2
    fatal: { base: 0.12, fail: 3 }, // × danger
    mate: { base: 0.2, fail: 3 }, // × danger
    seen: 0.7, // 죽지 않는 몸이 일어나는 걸 팀이 보고할 확률
    stressAdd: { op: 0.06, fail: 0.08, kill: 0.06, mate: 0.15, civ: 0.2, fatal: 0.2 },
    stress: { win: 400, fail: 1200 },
    tiredPerHour: 40,
    trauma: { op: 30, mate: 80, civ: 120, fatal: 150 },
    stressTau: 365,
    nightmare: 300, // 밤마다 원본 스트레스 × dutyStress 심각도
    therapyCut: 0.1, // 트라우마 상담 한 번이 줄이는 dutyStress 심각도
    guiltDays: 365,
    allowanceEvery: 28,
    dropWait: 365,
    rations: 0.25,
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
    id: 'dutyStress',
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

  const fresh = () => ({ unit: null, tier: null, since: null, drills: 0, ready: 0, ops: 0, wins: 0, mates: 0, kills: 0, saved: 0, civ: 0, call: null, nextCall: null, retry: {}, best: {}, tries: {}, out: null, outWhy: null, outUnit: null, lastDrill: null, paid: null, job: null });
  const sys = LU.registerSystem({ id: 'specops', UNITS, RULE, init: fresh });

  const st = () => {
    const s = LU.state.sys('specops');
    if (!s.retry || typeof s.retry !== 'object') s.retry = {};
    if (!s.best) s.best = {};
    if (!s.tries) s.tries = {};
    return s;
  };
  const today = () => LU.state.core().day;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const R = () => (LU.specops && LU.specops.rand ? LU.specops.rand() : LU.rng.random());
  const money = (p) => LU.game.money(p);
  const round100 = (p) => Math.round(p / 100) * 100;
  const odds = (x) => 1 / (1 + Math.exp(-x));
  const unitName = (u) => LU.t('specops.unit.' + u);
  const tierName = (u, t) => LU.t('specops.' + u + '.tier.' + t);

  /** 바탕 직업 직급(0~). 직위 상태가 없으면 맨 아래(0)이거나 그 직업이 아님 */
  function jobRank(job) {
    const c = LU.conditions.get('pos_' + job);
    const J = LU.careerData && LU.careerData.JOBS[job];
    return c && J ? Math.round((c.severity || 0) * J.days.length) : 0;
  }
  const hasJob = (job) => st().job === job || LU.conditions.has('pos_' + job);
  const vetOk = (U) => !U.vet || (U.vetFrom || []).some((u) => (st().best[u] || 0) >= U.vet);
  /** 이 부대 지원 줄을 보여 줄지(직업이 맞거나, 정예 부대 경력이 있으면) */
  function eligible(u) {
    const U = UNITS[u];
    if (U.job) return hasJob(U.job);
    return Object.keys(st().best).length > 0;
  }

  /** 지금 몸으로 낼 수 있는 힘(몸 시스템에 묻는다). { power, base } */
  function power(V) {
    const q = { V };
    LU.events.emit('body:power', q);
    return { power: q.power || 0, base: q.base || 0 };
  }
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
    if (s.tier != null) LU.conditions.apply('specops', { severity: (s.tier + 1) / TIERS, src: 'specops' });
    else if (LU.conditions.has('specops')) LU.conditions.remove('specops');
  }

  /** 선발·출동 동안 바탕 직업 근무로 쳐 주고 전투식량을 먹인다 */
  function away(U, minutes) {
    const d = today();
    if (U.job) LU.events.emit('job:excused', { field: U.job, from: d, to: d + Math.ceil(minutes / 1440) });
    LU.conditions.apply('fieldRations', { severity: 1, src: 'specops', until: LU.clock.now() + minutes + 30 });
  }
  function addStress(x) {
    const c = LU.conditions.get('dutyStress');
    LU.conditions.apply('dutyStress', { severity: clamp((c ? c.severity || 0 : 0) + x, 0, 1), src: 'specops' });
  }
  function hurt(U, lines, p) {
    if (R() >= p * LU.mod.value('body.injuryRisk', 1)) return;
    const kind = pick(U.hurtKinds);
    LU.events.emit('body:hurt', { kinds: { [kind]: 1 }, src: 'specops' });
    lines.push({ key: 'specops.hurt.' + kind });
  }

  /** 지원을 못 하는 이유 { key, vars } 또는 null */
  function applyBlock(u, V) {
    const s = st();
    const U = UNITS[u];
    const d = today();
    if (s.tier != null) return { key: 'specops.why.member', vars: { unit: unitName(s.unit) } };
    if (U.job && jobRank(U.job) < U.minRank) return { key: 'specops.why.rank', vars: { rank: LU.t('job.' + U.job + '.' + U.minRank) } };
    if (!vetOk(U)) return { key: 'specops.why.vet' };
    if (s.retry[u] != null && d < s.retry[u]) return { key: 'specops.why.retry', vars: { days: s.retry[u] - d } };
    const p = power(V);
    if (p.base < U.need.power) return { key: 'specops.why.power', vars: { have: Math.round(p.base), need: U.need.power } };
    const ath = typeof V.athletics === 'number' ? V.athletics : 0;
    if (ath < U.need.athletics) return { key: 'specops.why.athletics', vars: { have: Math.round(ath), need: U.need.athletics } };
    const why = bodyWhy(V);
    if (why) return { key: why };
    return null;
  }
  const selectOdds = (u, V) => odds((power(V).power - UNITS[u].select.need) / RULE.selectSpread);

  /** 선발 시험. → { pass, odds, lines } */
  function select(u, V) {
    if (!UNITS[u] || applyBlock(u, V)) return null;
    const s = st();
    const U = UNITS[u];
    const S = U.select;
    const d = today();
    const p = selectOdds(u, V);
    const pass = R() < p;
    const lines = [{ key: 'specops.' + u + '.select' }];
    s.tries[u] = (s.tries[u] || 0) + 1;
    away(U, S.minutes);
    if (S.maxTired) LU.game.add('tiredness', LU.game.max('tiredness', V), V);
    else LU.game.add('tiredness', 600, V);
    LU.game.add('stress', S.stress, V);
    LU.game.add('pain', S.pain, V);
    if (S.trauma) LU.game.add('trauma', S.trauma, V);
    hurt(U, lines, S.hurt);
    if (pass) {
      const t = U.drill ? 0 : 1;
      Object.assign(s, { unit: u, tier: t, since: d, drills: 0, ready: U.drill ? RULE.ready.start : RULE.ready.fixed, call: null, nextCall: t >= 1 ? nextCall(U, d) : null, paid: d });
      delete s.retry[u];
      s.best[u] = Math.max(s.best[u] || 0, t);
      lines.push({ key: U.drill ? 'specops.select.pass' : 'specops.select.passNow', vars: { unit: unitName(u), n: RULE.course.drills, days: RULE.course.days, tier: tierName(u, t) } });
      LU.events.emit('specops:selected', { unit: u });
    } else {
      s.retry[u] = d + RULE.retry;
      lines.push({ key: 'specops.select.fail', vars: { days: RULE.retry } });
      LU.events.emit('specops:failed', { unit: u });
    }
    sync();
    return { pass, odds: p, lines };
  }

  /** 훈련을 못 하는 이유 키 */
  function drillBlock(V, now) {
    const s = st();
    if (s.tier == null || !UNITS[s.unit].drill) return 'specops.why.notMember';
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
      s.best[s.unit] = Math.max(s.best[s.unit] || 0, 1);
      s.nextCall = nextCall(UNITS[s.unit], today());
      promoted = true;
      LU.events.emit('specops:promoted', { unit: s.unit, tier: 1 });
    }
    sync();
    return { out: q.out, ready: s.ready, promoted };
  }

  function nextCall(U, d) {
    const [a, b] = U.call || RULE.call.every;
    return d + a + Math.floor(R() * (b - a + 1));
  }
  function pickOp(U, tier) {
    const ks = Object.keys(U.ops).filter((k) => (U.ops[k].tier || 1) <= tier);
    return ks[Math.floor(R() * ks.length)] || Object.keys(U.ops)[0];
  }
  function opOdds(V, k) {
    const s = st();
    const O = UNITS[s.unit].ops[k];
    return odds((power(V).power + RULE.tierBonus * (s.tier || 0) + (s.ready - 50) / 5 - O.need) / RULE.spread);
  }

  /** 부대에서 나간다. why: quit | ready | course | missed | job | wounded | seen */
  function leave(why) {
    const s = st();
    if (s.tier == null) return;
    const u = s.unit;
    Object.assign(s, { tier: null, unit: null, call: null, nextCall: null, out: today(), outWhy: why, outUnit: u });
    s.retry[u] = today() + RULE.dropWait;
    sync();
    LU.events.emit('specops:dropped', { unit: u, why });
  }

  /** 출동 한 번. → { win, odds, lines, fatal } */
  function operate(V) {
    const s = st();
    if (s.tier == null || !s.call) return null;
    const u = s.unit;
    const U = UNITS[u];
    const k = s.call.k;
    const O = U.ops[k];
    if (!O) return null;
    const p = opOdds(V, k);
    const win = R() < p;
    const f = win ? 1 : RULE.mate.fail;
    const lines = [{ key: 'specops.' + u + '.op.' + k + '.' + (win ? 'win' : 'fail') }];
    away(U, O.hours * 60);
    s.call = null;
    s.ops++;
    s.nextCall = nextCall(U, today());
    LU.game.add('tiredness', RULE.tiredPerHour * Math.min(O.hours, 48), V);
    LU.game.add('stress', win ? RULE.stress.win : RULE.stress.fail, V);
    let trauma = RULE.trauma.op;
    let stress = RULE.stressAdd.op + (win ? 0 : RULE.stressAdd.fail);
    hurt(U, lines, O.danger * (win ? 1 : RULE.hurtFail));
    if (win && O.kill && R() < O.kill) {
      s.kills++;
      stress += RULE.stressAdd.kill;
      lines.push({ key: 'specops.op.killed', vars: { n: s.kills } });
    }
    if (win && O.save && O.save[1] > 0) {
      const n = O.save[0] + Math.floor(R() * (O.save[1] - O.save[0] + 1));
      s.saved += n;
      lines.push({ key: n > 0 ? 'specops.op.saved' : 'specops.op.savedNone', vars: { n, total: s.saved } });
    }
    if (R() < RULE.mate.base * O.danger * f) {
      s.mates++;
      stress += RULE.stressAdd.mate;
      trauma += RULE.trauma.mate;
      lines.push({ key: 'specops.' + u + '.mate', vars: { n: s.mates } });
      LU.events.emit('news:item', { key: 'news.specops.' + u, w: 1 });
      LU.events.emit('specops:mateKilled', { unit: u });
    }
    if (O.civ && R() < O.civ * (win ? 1 : 2)) {
      s.civ++;
      stress += RULE.stressAdd.civ;
      trauma += RULE.trauma.civ;
      LU.conditions.apply('opGuilt', { severity: 1, src: 'specops', until: LU.clock.now() + RULE.guiltDays * 1440 });
      lines.push({ key: 'specops.' + u + '.civ' });
      LU.events.emit('specops:civilian', { unit: u });
      const L = U.civLegal;
      if (L && R() < L.p) {
        lines.push({ key: 'specops.' + u + '.civLegal' });
        LU.events.emit('specops:charge', { why: L.why });
        if (L.sue) LU.events.emit('specops:sued', { creditor: 'elite_victim', amount: round100(LU.pay.price(L.sue)) });
      }
    }
    if (U.opLegal && O.legal && R() < O.legal) {
      lines.push({ key: 'specops.' + u + '.opLegal' });
      LU.events.emit('specops:charge', { why: U.opLegal });
    }
    const amount = round100(LU.pay.price(O.pay * (1 + 0.25 * s.tier) * (win ? 1 : RULE.failPay)));
    const how = LU.pay.income(amount, V, 'wage');
    lines.push({ key: how === 'account' ? 'specops.op.paidAccount' : 'specops.op.paidCash', vars: { amount: money(amount) } });
    if (win) {
      s.wins++;
      const to = s.tier + 1;
      if (to < TIERS && RULE.up[to] != null && s.wins >= RULE.up[to]) {
        s.tier = to;
        s.best[u] = Math.max(s.best[u] || 0, to);
        lines.push({ key: 'specops.op.promoted', vars: { tier: tierName(u, to) } });
        LU.events.emit('specops:promoted', { unit: u, tier: to });
      }
    }
    let fatal = false;
    if (R() < RULE.fatal.base * O.danger * (win ? 1 : RULE.fatal.fail)) {
      fatal = true;
      stress += RULE.stressAdd.fatal;
      trauma += RULE.trauma.fatal;
      lines.push({ key: 'specops.' + u + '.fatal' });
      if (LU.conditions.has('undying')) {
        lines.push({ key: 'specops.op.died' });
        LU.events.emit('specops:killed', { unit: u });
        const seen = R() < RULE.seen;
        lines.push({ key: seen ? 'specops.op.seen' : 'specops.op.unseen', vars: { unit: unitName(u) } });
        if (seen) LU.events.emit('identity:outed', { why: 'specops', undying: true });
        leave(seen ? 'seen' : 'wounded');
      } else {
        LU.events.emit('body:hurt', { kinds: { fracture: 1 }, src: 'specops' });
        LU.events.emit('body:hurt', { kinds: { concussion: 1 }, src: 'specops' });
        LU.game.add('pain', 200, V);
        if (U.wounded > 0) {
          const comp = round100(LU.pay.price(U.wounded));
          LU.pay.income(comp, V, 'specops');
          lines.push({ key: 'specops.op.wounded', vars: { amount: money(comp), unit: unitName(u) } });
        } else lines.push({ key: 'specops.op.woundedNone', vars: { unit: unitName(u) } });
        leave('wounded');
      }
    }
    LU.game.add('trauma', trauma, V);
    addStress(stress);
    sync();
    LU.events.emit('specops:op', { unit: u, kind: k, win, fatal });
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
      // 외상 후 스트레스: 천천히 빠지고, 남아 있는 만큼 밤마다 악몽
      const c = LU.conditions.get('dutyStress');
      if (c) {
        LU.game.add('stress', RULE.nightmare * (c.severity || 0) * Math.min(days, 3), V);
        const sev = (c.severity || 0) * Math.exp(-days / RULE.stressTau);
        if (sev < 0.03) LU.conditions.remove('dutyStress');
        else {
          c.severity = sev;
          if (sev >= 0.3) ctx.report('specops.report.nightmare', null, 'warn');
        }
      }
      if (s.tier == null || !UNITS[s.unit]) return;
      const U = UNITS[s.unit];
      const name = unitName(s.unit);
      if (U.job && !hasJob(U.job)) {
        leave('job');
        ctx.report('specops.report.drop.job', { unit: name, job: LU.t('field.' + U.job) }, 'warn');
        return;
      }
      if (U.drill) {
        if (s.tier === 0 && d - s.since > RULE.course.days) {
          leave('course');
          ctx.report('specops.report.drop.course', { n: s.drills, need: RULE.course.drills }, 'warn');
          return;
        }
        s.ready = clamp(s.ready - RULE.ready.perDay * days, 0, 100);
        if (s.ready <= 0) {
          leave('ready');
          ctx.report('specops.report.drop.ready', { unit: name }, 'warn');
          return;
        }
        if (s.ready < RULE.ready.warn) ctx.report('specops.report.ready', { ready: Math.round(s.ready), unit: name }, 'warn');
      }
      if (s.call && d > s.call.due) {
        leave('missed');
        ctx.report('specops.report.drop.missed', { unit: name }, 'warn');
        return;
      }
      if (!s.call && s.tier >= 1) {
        if (s.nextCall == null) s.nextCall = nextCall(U, d);
        if (d >= s.nextCall) {
          if (LU.mod.value('body.labour', 1) < 0.5) {
            s.nextCall = d + RULE.call.injuredWait;
            ctx.report('specops.report.benched', null, 'warn');
          } else {
            s.call = { k: pickOp(U, s.tier), due: d + RULE.call.due };
            ctx.report('specops.report.call', { op: LU.t('specops.' + s.unit + '.opName.' + s.call.k), days: RULE.call.due, place: LU.t('specops.place.' + s.unit), unit: name }, 'warn');
          }
        }
      }
      if (U.allowance) {
        if (s.paid == null) s.paid = d;
        if (d - s.paid >= RULE.allowanceEvery) {
          const n = Math.floor((d - s.paid) / RULE.allowanceEvery);
          s.paid += n * RULE.allowanceEvery;
          const amount = round100(LU.pay.price((U.allowance.base + U.allowance.perTier * s.tier) * n));
          const how = LU.pay.income(amount, V, 'wage');
          ctx.report(how === 'account' ? 'specops.report.paidAccount' : 'specops.report.paidCash', { amount: money(amount) });
        }
      }
    } catch (e) {
      console.error('[LU] 특수 직업 정산 실패', e);
    }
  });

  // 지금 직업을 적어 둔다(맨 아래 직급은 직위 상태가 없다)
  LU.events.on('job:hired', (e) => {
    if (e && e.field) st().job = e.field;
  });
  for (const ev of ['job:quit', 'job:fired', 'job:retired']) {
    LU.events.on(ev, (e) => {
      if (e && st().job === e.field) st().job = null;
    });
  }

  // 트라우마 상담(정신 치료 시스템)이 출동 악몽을 덜어 준다
  LU.events.on('psych:therapy', (e) => {
    if (!e || e.kind !== 'trauma') return;
    const c = LU.conditions.get('dutyStress');
    if (!c) return;
    c.severity = Math.max(0, (c.severity || 0) - RULE.therapyCut);
    if (c.severity < 0.03) LU.conditions.remove('dutyStress');
  });
  // 기억 지우기: 외상 기억을 지운 만큼 출동 악몽이 준다
  LU.events.on('wipe:done', (e) => {
    if (!e || e.kind !== 'trauma') return;
    const c = LU.conditions.get('dutyStress');
    if (!c) return;
    c.severity = Math.max(0, (c.severity || 0) * (1 - (e.cut || 0)));
    if (c.severity < 0.03) LU.conditions.remove('dutyStress');
  });

  LU.specops = { UNITS, RULE, TIERS, st, jobRank, eligible, applyBlock, select, selectOdds, drill, drillBlock, operate, opOdds, leave, sync, unitName, tierName, rand: null, _sys: sys };
})(globalThis.LU);
