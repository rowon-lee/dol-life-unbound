/* 임상시험 알바(사이버펑크 세 번째 묶음 25).
 *
 * 3층 의원(LU Clinic) 게시판에 아르겐트 메디컬 임상시험 모집이 붙는다(평일 9~18시, 졸업·자퇴 뒤).
 *   채혈 연구 blood: 3시간, £150 × 물가. 피로 +300. 14일에 한 번.
 *   입원 시험 stay: 3일 병동(원본 <<pass>>, 숨은 상태 trialWard), £900. 들어갈 때 부작용을 굴려 두고 나올 때(discharge) 정한다.
 *   외래 신약 시험 drug: 14일. 4·9·14일째(앞뒤 하루) 의원 검진, 검진마다 £300, 마지막에 남은 돈(£2,000 − 검진비).
 *     검진에서 술·거리 약이 나오면(tipsy·drunkNow·drug_*) 그 자리에서 탈락, 남은 돈 없음.
 *     검진을 빠뜨리면 탈락 + 검사비 환수 £500(corp:sued corp_argent → 법 민사).
 *     진짜 약이면 날마다 부작용을 굴린다(정산 body, 경과 날만큼 한 번에).
 *   첫 투여 시험 first: 5일 병동, £3,500. 가짜 약 25%. 부작용이 가장 세다. 시험 다섯 번 넘게 한 몸은 안 받는다.
 * 가짜 약(stay·drug 50%)이면 부작용이 없다. 끝나고 알려 준다.
 * 부작용: 가벼움 trialNausea 3~6일 / 중간 trialRash 12일 또는 trialLiver 21일 /
 *   심함 trial:emergency { days } → 의료 응급·집중 치료 청구서(med.why.trial, 동의서대로 회사는 안 냄), med:hospitalized { why: trial }.
 *   심함의 15%는 trialScar(면역이 영구로 약해짐). 외래 시험은 심하면 그날로 끝나고 받은 검진비만 남는다.
 * 쉬는 기간: 시험이 끝나고 30일(첫 투여 60일), 채혈 14일. 시험 사이 몸 부담 load(365일 시간 상수로 빠짐) 4 넘으면 trialWorn.
 * 검사에 쓴 피와 조직은 기록으로 남는다: trial:sampled → 죽지 않는 몸이면 병원 기록 +1.
 * 술·약 의존(alcDep·drugDep)·간 병(liverDisease)이면 선별 검사에서 떨어진다.
 * 이름을 바꾸면 하던 시험은 사라진다(검진을 못 가니 환수 소송은 옛 이름 몫). 연구소에 끌려가도 사라진다.
 * 자기 씨앗 s.rng(시험은 LU.trial.rand). */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const has = (id) => LU.conditions.has(id);
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  const RULE = {
    hours: { 2: [9, 18], 3: [9, 18], 4: [9, 18], 5: [9, 18], 6: [9, 18] },
    studies: {
      blood: { pay: 15000, minutes: 180, tired: 300, load: 0.2, gap: 14 },
      stay: { pay: 90000, days: 3, load: 1, gap: 30, placebo: 0.5, side: { mild: 0.3, mod: 0.1, severe: 0.02 } },
      drug: { pay: 200000, visitPay: 30000, days: 14, visits: [4, 9, 14], load: 1.5, gap: 30, placebo: 0.5, daily: { mild: 0.04, mod: 0.012, severe: 0.003 } },
      first: { pay: 350000, days: 5, load: 2.5, gap: 60, placebo: 0.25, maxCount: 5, side: { mild: 0.45, mod: 0.18, severe: 0.08 } },
    },
    visitMinutes: 60,
    window: 1, // 검진 날 앞뒤로 하루
    clawback: 50000, // 검진을 빠뜨리면 환수할 검사비
    scar: 0.15,
    severeDays: [2, 4],
    nausea: [3, 6],
    rash: 12,
    liver: 21,
    worn: { at: 4, span: 6, tau: 365, refuse: 0.5 },
  };
  const KINDS = ['blood', 'stay', 'drug', 'first'];

  LU.conditions.define({ id: 'trialWard', hidden: true, effects: [M('body.labour', 0.3), M('need.hungerRate', 0.05), M('need.thirstRate', 0.05), M('need.hygieneRate', 0.3), A('mind.stressPerHour', -20), A('body.tirednessPerHour', -200), A('mind.mood', -6)] });
  LU.conditions.define({ id: 'trialNausea', effects: [M('need.hungerRate', 0.7), M('body.workPerf', 0.92), A('mind.mood', -4)] });
  LU.conditions.define({ id: 'trialRash', effects: [M('social.impression', 0.85), A('mind.mood', -3)] });
  LU.conditions.define({ id: 'trialLiver', effects: [M('body.healRate', 0.8), A('body.tirednessPerHour', 8), A('mind.mood', -3)] });
  LU.conditions.define({ id: 'trialScar', effects: [M('body.illness', 1.25), M('body.healRate', 0.9), A('mind.mood', -2)] });
  LU.conditions.define({ id: 'trialWorn', effects: [M('body.illness', 1.3), M('body.healRate', 0.85), A('mind.mood', -3)] });

  const st = () => LU.state.sys('trial');
  const today = () => LU.state.core().day;
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);
  const price = (p) => Math.round(LU.pay.price(p) / 100) * 100;
  const adult = () => has('graduate') || has('dropout');
  const r3 = (x) => Math.round(x * 1000) / 1000;

  function rand() {
    if (LU.trial && LU.trial.rand) return LU.trial.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x7e1a1c55) >>> 0;
    return LU.rng._next(s);
  }
  const between = (a, b) => a + Math.floor(rand() * (b - a + 1));

  function fresh() {
    return { rng: null, cur: null, ward: null, last: null, lastBlood: null, count: 0, load: 0, severe: 0, notes: [] };
  }

  function open(now) {
    if (!now) return true;
    const h = RULE.hours[now.weekDay];
    return !!h && now.hour >= h[0] && now.hour < h[1];
  }

  /** 몸에서 술이나 거리 약이 나오나 */
  function dirty() {
    if (has('tipsy') || has('drunkNow')) return true;
    return LU.conditions.all().some((c) => /^drug_/.test(c.id));
  }

  /** 쉬는 기간이 남은 날수(0이면 됨) */
  function gapLeft(k) {
    const s = st();
    const R = RULE.studies[k];
    const ref = k === 'blood' ? s.lastBlood : s.last;
    const gap = k === 'blood' ? R.gap : (s.lastGap || R.gap);
    if (ref == null) return 0;
    return Math.max(0, ref + gap - today());
  }

  /** 못 하는 까닭 → { key, vars } | null */
  function blocked(k, V, now) {
    const s = st();
    const R = RULE.studies[k];
    if (!s || !R) return { key: 'trial.why.lab' };
    if (has('inLab')) return { key: 'trial.why.lab' };
    if (!adult()) return { key: 'trial.why.student' };
    if (!open(now)) return { key: 'trial.why.closed' };
    if (s.cur) return { key: 'trial.why.busy' };
    const left = gapLeft(k);
    if (left > 0) return { key: 'trial.why.gap', vars: { days: left } };
    if (has('alcDep') || has('drugDep') || has('liverDisease')) return { key: 'trial.why.unfit' };
    if (k !== 'blood') {
      const w = LU.conditions.get('trialWorn');
      if ((w && w.severity >= RULE.worn.refuse) || (k === 'first' && (s.count >= R.maxCount || has('trialScar')))) return { key: 'trial.why.worn' };
    }
    if (dirty()) return { key: 'trial.why.dirty' };
    return null;
  }

  function sync() {
    const s = st();
    if (!s) return;
    const sev = (s.load - RULE.worn.at) / RULE.worn.span;
    if (sev > 0) LU.conditions.apply('trialWorn', { severity: Math.min(1, sev), src: 'trial' });
    else if (has('trialWorn')) LU.conditions.remove('trialWorn');
  }

  function note(key, vars, level) {
    const s = st();
    s.notes.push({ key, vars: vars || null, level: level || 'warn' });
    if (s.notes.length > 8) s.notes.shift();
  }

  /** 부작용 하나를 몸에 남긴다 → 'mild' | 'mod' | 'severe' */
  function sideEffect(level, k) {
    const s = st();
    const t = LU.clock.now();
    if (level === 'mild') {
      LU.conditions.apply('trialNausea', { severity: 1, src: 'trial', until: t + between(RULE.nausea[0], RULE.nausea[1]) * DAY });
    } else if (level === 'mod') {
      if (rand() < 0.5) LU.conditions.apply('trialRash', { severity: 1, src: 'trial', until: t + RULE.rash * DAY });
      else LU.conditions.apply('trialLiver', { severity: 1, src: 'trial', until: t + RULE.liver * DAY });
    } else if (level === 'severe') {
      s.severe += 1;
      const scar = rand() < RULE.scar;
      if (scar) LU.conditions.apply('trialScar', { severity: 1, src: 'trial' });
      LU.events.emit('trial:emergency', { days: between(RULE.severeDays[0], RULE.severeDays[1]), kind: k, scar });
    }
    return level;
  }

  /** 한 번 굴리기: 가장 센 것부터 */
  function rollSide(odds) {
    const r = rand();
    if (r < odds.severe) return 'severe';
    if (r < odds.severe + odds.mod) return 'mod';
    if (r < odds.severe + odds.mod + odds.mild) return 'mild';
    return null;
  }

  function finish(k, outcome) {
    const s = st();
    s.cur = null;
    s.last = today();
    s.lastGap = RULE.studies[k].gap;
    s.count += 1;
    s.load = r3(s.load + RULE.studies[k].load);
    sync();
    LU.events.emit('trial:done', { kind: k, outcome });
  }

  /** 시험에 들어간다 → { kind, pay, placebo? } | null */
  function enroll(k, V, now) {
    const s = st();
    V = vars(V);
    if (blocked(k, V, now)) return null;
    const R = RULE.studies[k];
    LU.events.emit('trial:sampled', { kind: k });
    if (k === 'blood') {
      const pay = price(R.pay);
      LU.pay.income(pay, V, 'trial');
      if (V && V.statFreeze !== true) LU.game.add('tiredness', R.tired, V);
      s.lastBlood = today();
      s.load = r3(s.load + R.load);
      sync();
      LU.events.emit('trial:done', { kind: k, outcome: 'ok' });
      return { kind: k, pay };
    }
    const placebo = rand() < R.placebo;
    s.cur = { k, start: today(), placebo, visits: R.visits ? R.visits.map(() => false) : null, paid: 0, side: null, end: null };
    if (R.days && !R.visits) {
      // 병동: 부작용은 지금 굴려 두고 나올 때 정한다
      s.cur.end = LU.clock.now() + R.days * DAY;
      s.cur.side = placebo ? null : rollSide(R.side);
      s.ward = s.cur.end;
      LU.conditions.apply('trialWard', { severity: 1, src: 'trial', until: s.cur.end });
      if (V && V.statFreeze !== true) for (const key of ['hunger', 'thirst', 'tiredness']) LU.game.add(key, -2000, V);
    }
    LU.events.emit('trial:enrolled', { kind: k });
    return { kind: k, placebo };
  }

  /** 병동 시험을 끝낸다(나오는 링크의 <<pass>> 뒤, 또는 정산이 대신) → { kind, pay, side, placebo } | null */
  function settleStay(V) {
    const s = st();
    const c = s && s.cur;
    if (!c || !c.end) return null;
    const k = c.k;
    const pay = price(RULE.studies[k].pay);
    LU.pay.income(pay, vars(V), 'trial');
    // 병동 상태는 기한(until)에 풀린다: 나오는 링크 뒤 모드 틱이 병동에서 보낸 시간을 병동 상태로 셈해야 피로가 안 쌓인다
    const side = c.side ? sideEffect(c.side, k) : null;
    const out = { kind: k, pay, side, placebo: c.placebo };
    finish(k, side || 'ok');
    return out;
  }

  /** 병동에서 나온다: 원본 <<pass>>가 올린 피로를 비우고 시험을 끝낸다 */
  function discharge(V) {
    const VV = vars(V);
    if (VV && VV.statFreeze !== true) LU.game.add('tiredness', -2000, VV);
    return settleStay(VV);
  }

  /** 오늘 받을 검진 번호(없으면 -1) */
  function visitDue() {
    const s = st();
    const c = s && s.cur;
    if (!c || !c.visits) return -1;
    const d = today() - c.start;
    const vs = RULE.studies[c.k].visits;
    for (let i = 0; i < vs.length; i++) if (!c.visits[i] && Math.abs(d - vs[i]) <= RULE.window) return i;
    return -1;
  }

  function visitBlocked(now) {
    if (has('inLab')) return 'trial.why.lab';
    if (!open(now)) return 'trial.why.closed';
    if (visitDue() < 0) return 'trial.why.noVisit';
    return null;
  }

  function drop(why, clawback) {
    const s = st();
    const k = s.cur.k;
    const paid = s.cur.paid;
    if (clawback) LU.events.emit('corp:sued', { creditor: 'corp_argent', amount: price(RULE.clawback) });
    finish(k, 'dropped');
    LU.events.emit('trial:dropped', { why, paid });
    return paid;
  }

  /** 외래 검진 → { result: ok|done|dirty, pay, placebo? } | null */
  function visit(V, now) {
    const s = st();
    V = vars(V);
    if (visitBlocked(now)) return null;
    const c = s.cur;
    const R = RULE.studies[c.k];
    const i = visitDue();
    LU.events.emit('trial:sampled', { kind: c.k });
    if (dirty()) {
      const paid = drop('dirty', false);
      return { result: 'dirty', pay: 0, paid };
    }
    c.visits[i] = true;
    const last = c.visits.every(Boolean);
    let pay = price(R.visitPay);
    if (last) pay = Math.max(0, price(R.pay) - c.paid);
    c.paid += pay;
    LU.pay.income(pay, V, 'trial');
    if (last) {
      const placebo = c.placebo;
      finish(c.k, 'ok');
      return { result: 'done', pay, placebo };
    }
    return { result: 'ok', pay };
  }

  // 병동 상태는 기한이 지난 첫 틱에 푼다(다른 시스템이 병동에서 보낸 시간을 병동 상태로 셈한 뒤)
  function onTick() {
    const s = st();
    if (!s || s.ward == null) return;
    if (LU.clock.now() >= s.ward) {
      s.ward = null;
      if (has('trialWard')) LU.conditions.remove('trialWard');
    }
  }

  LU.registerSystem({ id: 'trial', init: fresh, onTick });

  LU.settle.on('body', (ctx) => {
    const s = st();
    if (!s) return;
    const days = Math.max(1, ctx.days);
    s.load = r3(s.load * Math.exp(-days / RULE.worn.tau));
    const c = s.cur;
    if (c && c.end && LU.clock.now() >= c.end) {
      const out = settleStay();
      if (out) note('trial.report.stay', { pay: LU.game.money(out.pay) }, 'good');
    } else if (c && c.visits) {
      const R = RULE.studies[c.k];
      // 진짜 약이면 지난 날만큼 부작용을 굴린다(시험 기간 안의 날만)
      if (!c.placebo) {
        const d0 = Math.max(0, today() - days - c.start);
        const span = Math.max(0, Math.min(today() - c.start, R.days) - d0);
        if (span > 0) {
          const p = (x) => 1 - Math.pow(1 - x, span);
          const level = rollSide({ severe: p(R.daily.severe), mod: p(R.daily.mod), mild: p(R.daily.mild) });
          if (level) {
            sideEffect(level, c.k);
            note('trial.report.side.' + level, null, level === 'mild' ? 'warn' : 'bad');
            if (level === 'severe') {
              const paid = drop('severe', false);
              note('trial.report.severeDrop', { paid: LU.game.money(paid) }, 'bad');
            }
          }
        }
      }
      // 검진을 빠뜨렸나
      const cc = s.cur;
      if (cc && cc.visits) {
        const d = today() - cc.start;
        const missed = R.visits.some((v, i) => !cc.visits[i] && d > v + RULE.window);
        if (missed) {
          drop('missed', true);
          note('trial.report.missed', { fee: LU.game.money(price(RULE.clawback)) }, 'bad');
        }
      }
    }
    sync();
    while (s.notes.length) {
      const n = s.notes.shift();
      ctx.report(n.key, n.vars, n.level);
    }
  });

  const safe = (f) => (e) => {
    try {
      if (!st()) return;
      f(e || {});
    } catch (err) {
      console.error('[LU] 임상시험 처리 실패', err);
    }
  };
  const forget = () => {
    const s = st();
    if (has('trialWard')) LU.conditions.remove('trialWard');
    s.ward = null;
    s.cur = null;
  };
  LU.events.on('identity:changed', safe(forget));
  LU.events.on('lab:taken', safe(forget));

  LU.trial = { RULE, KINDS, open, dirty, gapLeft, blocked, enroll, discharge, settleStay, visitDue, visitBlocked, visit, sync, rand: null };
})(globalThis.LU);
