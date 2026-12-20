/* 인격 백업(사이버펑크 네 번째 묶음 38).
 *
 * 신경 포트(cw_port)가 있어야 뇌를 떠 둘 수 있다. 졸업·자퇴 뒤, 죽지 않는 몸은 받지 않는다.
 *   3층 의원(LU Clinic, 평일 9~18시) "의식 백업 상담": 아르겐트 메디컬 정식 백업. 첫 스캔 £2,500 × 물가(3시간),
 *     28일마다 보관료 £250 × 물가(정산 economy, LU.pay), 못 내면 보관 정지 → 14일 뒤 지움. 다시 뜨기 £400 × 물가(1시간).
 *   부두 뒷골목 시술소(LU Backroom, 21~4시) "백업 조각": 현금 £900(3시간), 보관료 없음, 25%는 처음부터 깨진 조각(복원할 때 드러남).
 *     다시 뜨기 £200 현금(1시간). 정식이 정지됐거나 없을 때만 쓰인다.
 * 복원: 보통 몸이 응급 구조에서 끝내 죽을 때 rescue:lastChance 질의를 받아 살려 낸다.
 *   정식: 95% − 복원한 번마다 10%(최소 50%). 복원비 £30,000 × 물가(backup:billed → 의료 청구서 backup, 보험은 안 냄), 배양조 7일.
 *   조각: 깨진 조각이면 죽음, 아니면 70%. 청구서는 없고 몸은 더 싸구려(shellCheap), 조각은 쓰고 나면 없음.
 *   복원되면 마지막으로 뜬 날 뒤의 기억이 없다(빈 날 gap): 상태 backupGap(min(gap, 30)일), 30일 넘으면 원본 트라우마 +gap × 2(최대 300).
 *   몸은 새로 키운 몸 shellBody(영구, 심각도 = 복원 횟수 / 3: body.power −15·인상 ×0.92·body.lethal ×1.1), 상태 restoredCopy 365일(기분 −6·스트레스 +1/시간).
 *   backup:restored { gap, legal, copies } → 사람(모두 −6, 연인·배우자 −12), 기분 기억.
 * 이름을 바꾸면 정식 백업은 옛 이름 것이라 지워지고, 조각은 남는다. 자기 씨앗 s.rng(시험은 LU.backup.rand),
 * 정산 economy, 동작·칸은 backup/actions.js, 아이콘 chip. */
(function (LU) {
  'use strict';

  const has = (id) => LU.conditions.has(id);
  const M = (stat, mul) => ({ stat, mul });
  const A = (stat, add) => ({ stat, add });
  const DAY = 1440;

  const RULE = {
    clinic: { place: 'LU Clinic', hours: [9, 18], scan: 250000, resync: 40000, fee: 25000, every: 28, grace: 14, scanMin: 180, resyncMin: 60 },
    black: { place: 'LU Backroom', hours: [21, 4], scan: 90000, resync: 20000, bad: 0.25, work: 0.7, scanMin: 180, resyncMin: 60 },
    legal: { odds: 0.95, step: 0.1, min: 0.5, bill: 3000000 },
    vat: 7, // 배양조 날수
    gap: { max: 30, trauma: 2, cap: 300 },
    copy: { days: 365 },
  };

  LU.conditions.define({ id: 'shellBody', effects: [A('body.power', -15), M('social.impression', 0.92), M('body.lethal', 1.1), A('mind.mood', -2)] });
  LU.conditions.define({ id: 'shellCheap', effects: [A('body.power', -15), M('social.impression', 0.9), M('body.labour', 0.9)] });
  LU.conditions.define({ id: 'restoredCopy', effects: [A('mind.mood', -6), A('mind.stressPerHour', 1)] });
  LU.conditions.define({ id: 'backupGap', effects: [A('mind.focus', -0.2), M('social.impression', 0.95), A('mind.mood', -3)] });
  LU.conditions.define({ id: 'backedUp', hidden: true, effects: [] });
  LU.conditions.define({
    id: 'shellVat', // 배양조: 배고픔·목마름 거의 안 오르고 피로가 안 쌓임
    hidden: true,
    effects: [M('body.labour', 0.2), M('need.hungerRate', 0.05), M('need.thirstRate', 0.05), M('need.hygieneRate', 0.3), A('mind.stressPerHour', -20), A('body.tirednessPerHour', -200), A('mind.mood', -10)],
  });

  const st = () => LU.state.sys('backup');
  const today = () => LU.state.core().day;
  const now = () => (LU.clock && LU.clock.now ? LU.clock.now() : 0);
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);
  const cash = (V) => {
    const VV = vars(V);
    return VV ? Math.max(0, Number(VV.money) || 0) : 0;
  };
  const lvl = (p) => Math.round((p * LU.pay.level()) / 100) * 100;

  function rand() {
    if (LU.backup && LU.backup.rand) return LU.backup.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x0bac0b00) >>> 0;
    return LU.rng._next(s);
  }

  function fresh() {
    return { rng: null, sub: null, shard: null, copies: 0, scans: 0 };
  }

  const inHours = (h, H) => (H[0] < H[1] ? h >= H[0] && h < H[1] : h >= H[0] || h < H[1]);
  const clinicOpen = (now) => now.weekDay >= 2 && now.weekDay <= 6 && inHours(now.hour, RULE.clinic.hours);
  const blackOpen = (now) => inHours(now.hour, RULE.black.hours);
  const subOn = () => {
    const s = st();
    return !!(s && s.sub && !s.sub.lapse);
  };
  function sync() {
    const s = st();
    if (!s) return;
    const on = subOn() || !!s.shard;
    if (on && !has('backedUp')) LU.conditions.apply('backedUp', { severity: 1, src: 'backup' });
    if (!on && has('backedUp')) LU.conditions.remove('backedUp');
  }

  /** 막힌 까닭. kind = clinic | black, what = scan | resync */
  function blocked(kind, what, V, now) {
    const s = st();
    if (!has('graduate') && !has('dropout')) return 'backup.why.student';
    if (has('undying')) return 'backup.why.undying';
    if (!has('cw_port')) return 'backup.why.port';
    if (kind === 'clinic' && !clinicOpen(now)) return 'backup.why.clinicHours';
    if (kind === 'black' && !blackOpen(now)) return 'backup.why.blackHours';
    const R = RULE[kind];
    if (what === 'resync') {
      if (kind === 'clinic' && !s.sub) return 'backup.why.noSub';
      if (kind === 'clinic' && s.sub.lapse) return 'backup.why.lapsed';
      if (kind === 'black' && !s.shard) return 'backup.why.noShard';
      if ((kind === 'clinic' ? s.sub.last : s.shard.last) === today()) return 'backup.why.fresh';
    } else {
      if (kind === 'clinic' && s.sub && !s.sub.lapse) return 'backup.why.hasSub';
      if (kind === 'black' && s.shard) return 'backup.why.hasShard';
    }
    const p = lvl(R[what]);
    V = vars(V);
    if (kind === 'black' ? cash(V) < p : !LU.pay.canPay(p, V)) return kind === 'black' ? 'undying.cashOnly' : 'econ.notEnough';
    return null;
  }
  const cost = (kind, what) => lvl(RULE[kind][what]);

  function scan(kind, V, now) {
    const s = st();
    V = vars(V);
    if (blocked(kind, 'scan', V, now)) return null;
    const p = cost(kind, 'scan');
    if (kind === 'clinic') {
      if (!LU.pay.charge(p, V, 'backup')) return null;
      s.sub = { since: today(), last: today(), paid: today() + RULE.clinic.every, lapse: null };
    } else {
      LU.game.add('money', -p, V);
      s.shard = { last: today(), bad: rand() < RULE.black.bad };
    }
    s.scans += 1;
    sync();
    LU.events.emit('backup:scanned', { legal: kind === 'clinic' });
    return { price: p };
  }
  function resync(kind, V, now) {
    const s = st();
    V = vars(V);
    if (blocked(kind, 'resync', V, now)) return null;
    const p = cost(kind, 'resync');
    if (kind === 'clinic') {
      if (!LU.pay.charge(p, V, 'backup')) return null;
      s.sub.last = today();
    } else {
      LU.game.add('money', -p, V);
      s.shard.last = today();
    }
    s.scans += 1;
    LU.events.emit('backup:scanned', { legal: kind === 'clinic', resync: true });
    return { price: p };
  }
  function cancel() {
    const s = st();
    if (!s || !s.sub) return false;
    s.sub = null;
    sync();
    return true;
  }

  /** 정식 복원 확률 */
  const legalOdds = () => Math.max(RULE.legal.min, RULE.legal.odds - RULE.legal.step * (st() ? st().copies : 0));

  /** 응급 구조가 묻는다: 끝내 죽을 몸을 살려 낼 수 있나 */
  function lastChance(q) {
    const s = st();
    if (!s || has('undying')) return;
    const V = vars(q.V);
    const lines = [];
    let legal = null;
    let last = null;
    if (subOn()) {
      if (rand() < legalOdds()) {
        legal = true;
        last = s.sub.last;
      } else lines.push({ key: 'backup.line.legalFail' });
    }
    if (legal == null && s.shard) {
      const sh = s.shard;
      s.shard = null;
      if (sh.bad) lines.push({ key: 'backup.line.shardBad' });
      else if (rand() < RULE.black.work) {
        legal = false;
        last = sh.last;
      } else lines.push({ key: 'backup.line.shardFail' });
    }
    if (legal == null) {
      q.lines = (q.lines || []).concat(lines);
      sync();
      return;
    }
    const gap = Math.max(0, today() - last);
    s.copies += 1;
    lines.push({ key: legal ? 'backup.line.legal' : 'backup.line.black', vars: { days: RULE.vat } });
    if (gap > 0) lines.push({ key: 'backup.line.gap', vars: { days: gap } });
    if (gap > RULE.gap.max && V) LU.game.add('trauma', Math.min(RULE.gap.cap, gap * RULE.gap.trauma), V);
    if (gap > 0) LU.conditions.apply('backupGap', { severity: 1, until: now() + (RULE.vat + Math.min(gap, RULE.gap.max)) * DAY, src: 'backup' });
    LU.conditions.apply('shellBody', { severity: Math.min(1, s.copies / 3), src: 'backup' });
    if (!legal) LU.conditions.apply('shellCheap', { severity: 1, src: 'backup' });
    LU.conditions.apply('restoredCopy', { severity: 1, until: now() + (RULE.vat + RULE.copy.days) * DAY, src: 'backup' });
    LU.conditions.apply('shellVat', { severity: 1, until: now() + RULE.vat * DAY, src: 'backup' });
    if (legal) {
      const bill = lvl(RULE.legal.bill);
      LU.events.emit('backup:billed', { amount: bill });
      lines.push({ key: 'backup.line.bill', vars: { amount: LU.game.money(bill) } });
      s.sub.last = today();
    }
    lines.push({ key: 'backup.line.copy', vars: { n: s.copies } });
    sync();
    LU.events.emit('backup:restored', { gap, legal, copies: s.copies });
    q.saved = true;
    q.lines = (q.lines || []).concat(lines);
    q.exits = [{ label: legal ? 'backup.exit.legal' : 'backup.exit.black', to: legal ? 'Hospital Foyer' : 'Mer Street', minutes: 0, wiki: '<<pass ' + RULE.vat * DAY + '>><<run LU.backup.wake()>>' }];
  }

  /** 배양조에서 나올 때(<<pass>> 뒤): 원본 <<pass>>가 올린 피로를 비운다. shellVat은 기한에 풀린다 */
  function wake(V) {
    V = vars(V);
    if (V && V.statFreeze !== true) LU.game.add('tiredness', -2000, V);
  }

  LU.registerSystem({ id: 'backup', init: fresh });

  LU.settle.on('economy', (ctx) => {
    const s = st();
    if (!s || !s.sub) return;
    const V = vars();
    const d = today();
    const sub = s.sub;
    let n = 0;
    while (!sub.lapse && sub.paid <= d && n < 40) {
      n += 1;
      if (!LU.pay.charge(cost('clinic', 'fee'), V, 'backup')) {
        sub.lapse = sub.paid;
        ctx.report('backup.report.lapsed', { days: RULE.clinic.grace }, 'bad');
        LU.events.emit('backup:lapsed', {});
        break;
      }
      sub.paid += RULE.clinic.every;
    }
    if (sub.lapse && d >= sub.lapse + RULE.clinic.grace) {
      s.sub = null;
      ctx.report('backup.report.deleted', {}, 'bad');
    }
    sync();
  });

  const safe = (f) => (e) => {
    try {
      if (st()) f(e || {});
    } catch (err) {
      console.error('[LU] 인격 백업 처리 실패', err);
    }
  };
  LU.events.on('rescue:lastChance', safe(lastChance));
  LU.events.on('identity:changed', safe(() => {
    st().sub = null;
    sync();
  }));
  LU.events.on('passage:end', safe(() => sync()));

  LU.backup = { RULE, blocked, cost, scan, resync, cancel, legalOdds, lastChance, wake, clinicOpen, blackOpen, subOn, rand: null };
})(globalThis.LU);
