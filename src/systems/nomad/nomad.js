/* 도시 밖 떠돌이 일가 (사이버펑크 묶음 16).
 *
 * 도시 밖을 떠도는 일가가 하베스트 거리 끝 옛 국도 휴게소 터(LU Caravan)에 RULE.stay일(10~20) 머물다 RULE.away일(15~35) 떠난다.
 * 믿음 trust 0~100: 일가가 아니면 365일 시간 상수로 빠진다.
 *   모닥불 옆에 앉기(1시간, 하루 한 번, 스트레스 −200, 믿음 +2, 앉기로는 20까지만)
 *   고물 정비 돕기(8~20시, 3시간, 하루 한 번, £40 × 물가, 믿음 +4, nomad:job fix → 역할 기술자)
 *   밀수 운반(믿음 20, 20~4시, 4시간, 하루 한 번, 법 law:offense why nomad_smuggle, £250, 믿음 +6, 잡혀도 입 다물면 +3, nomad:job smuggle → 떠돌이)
 *   호송(믿음 40, 6시간, 3일에 한 번, body:power 질의(fight) 로지스틱((힘 − 110) / 20), 이기면 £400·믿음 +8, 지면 body:hurt { src: convoy }·믿음 +2, nomad:job convoy → 용병)
 * 믿음 60이면 일가가 된다(2시간): 상태 nomadKin(기분 +3, vehicle.crash ×0.8, police.flee +0.05, 인상 ×0.95). 일가는 믿음이 안 빠진다.
 * 길 따라 나가기: 일가이고 야영지가 떠나기 3일 안이면 14일 동안 도시 밖으로(원본 <<pass>>, 숨은 상태 onRoad: 배고픔·목마름 0.25배, 스트레스·피로 안 쌓임).
 *   그동안 일터·학교는 빠진다. 돌아오면 몫 £600 × 물가(현금), 경찰 주목 ×0.4·기업의 눈 ×0.7(nomad:away), 믿음 +5.
 *   25%로 길에서 습격(body:hurt { src: raid }), 8%로 일가 사람 하나가 죽음(원본 트라우마 +150, nomad:lost, 신문). 돌아오면 LU.nomad.back()이 피로를 비운다.
 * 야영지에 있는 날마다 1%로 기업 보안이 밀어내 일가가 일찍 떠난다(신문, 일가면 nomad:raided).
 * 연구소 안에서는 아무것도 못 한다. 자기 씨앗 s.rng(시험은 LU.nomad.rand). 정산 npc. */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const has = (id) => LU.conditions.has(id);
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  const RULE = {
    first: [2, 10], // 처음 오는 날
    stay: [10, 20],
    away: [15, 35],
    walk: 30,
    check: 'Farm Road 1', // 하베스트 거리 평소 갈래
    sit: { minutes: 60, stress: 200, trust: 2, cap: 20 },
    fix: { minutes: 180, hours: [8, 20], pay: 4000, trust: 4 },
    smuggle: { need: 20, minutes: 240, hours: [20, 4], pay: 25000, trust: 6, quiet: 3, crime: { base: 0.15, crime: 'thievery', pts: 40, caughtPts: 160, why: 'nomad_smuggle' } },
    convoy: { need: 40, minutes: 360, every: 3, pay: 40000, trust: 8, failTrust: 2, diff: 110, k: 20, kinds: { cut: 1, bruise: 2 } },
    kin: { need: 60, minutes: 120 },
    road: { days: 14, last: 3, pay: 60000, heat: 0.4, corp: 0.7, raid: 0.25, raidKinds: { cut: 1, bruise: 2 }, lost: 0.08, trust: 5, trauma: 150 },
    raid: 0.01,
    tau: 365,
  };

  LU.conditions.define({ id: 'nomadKin', effects: [A('mind.mood', 3), M('vehicle.crash', 0.8), A('police.flee', 0.05), M('social.impression', 0.95)] });
  LU.conditions.define({ id: 'onRoad', hidden: true, effects: [M('body.labour', 0.3), M('need.hungerRate', 0.25), M('need.thirstRate', 0.25), A('mind.stressPerHour', -20), A('body.tirednessPerHour', -200)] });

  const st = () => LU.state.sys('nomad');
  const today = () => LU.state.core().day;
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);
  const price = (p) => Math.round(LU.pay.price(p) / 100) * 100;
  const inHours = (h, w) => (w[0] < w[1] ? h >= w[0] && h < w[1] : h >= w[0] || h < w[1]);

  function rand() {
    if (LU.nomad && LU.nomad.rand) return LU.nomad.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x51a7d00d) >>> 0;
    return LU.rng._next(s);
  }
  const randInt = (a, b) => a + Math.floor(rand() * (b - a + 1));

  function fresh() {
    return { rng: null, here: false, until: null, trust: 0, kin: false, met: false, sat: null, fixed: null, ran: null, convoy: null, road: null, trips: 0, log: [], menu: false };
  }

  /** 지금 야영지에 있나 */
  const here = () => {
    const s = st();
    return !!(s && s.here);
  };
  const left = () => {
    const s = st();
    return s && s.here && s.until != null ? Math.max(0, s.until - today()) : null;
  };

  /* ---------- 막힘 ---------- */
  function blocked(kind, V, hour) {
    const s = st();
    if (!s || has('inLab')) return 'nomad.why.lab';
    if (!s.here) return 'nomad.why.gone';
    if (kind === 'sit') return s.sat === today() ? 'nomad.why.today' : null;
    if (kind === 'fix') {
      if (!inHours(hour, RULE.fix.hours)) return 'nomad.why.fixHours';
      return s.fixed === today() ? 'nomad.why.today' : null;
    }
    if (kind === 'smuggle') {
      if (s.trust < RULE.smuggle.need) return 'nomad.why.trust';
      if (!inHours(hour, RULE.smuggle.hours)) return 'nomad.why.night';
      return s.ran === today() ? 'nomad.why.today' : null;
    }
    if (kind === 'convoy') {
      if (s.trust < RULE.convoy.need) return 'nomad.why.trust';
      return s.convoy != null && today() - s.convoy < RULE.convoy.every ? 'nomad.why.convoyRest' : null;
    }
    if (kind === 'kin') {
      if (s.kin) return 'nomad.why.kin';
      return s.trust < RULE.kin.need ? 'nomad.why.trust' : null;
    }
    if (kind === 'road') {
      if (!s.kin) return 'nomad.why.notKin';
      if (left() > RULE.road.last) return 'nomad.why.notYet';
      return null;
    }
    return null;
  }

  function addTrust(x) {
    const s = st();
    s.trust = Math.round(clamp(s.trust + x, 0, 100) * 10) / 10;
  }

  /* ---------- 할 일 ---------- */
  function sit(V) {
    const s = st();
    if (blocked('sit', V)) return null;
    s.sat = today();
    LU.game.add('stress', -RULE.sit.stress, vars(V));
    if (s.trust < RULE.sit.cap) addTrust(Math.min(RULE.sit.trust, RULE.sit.cap - s.trust));
    return { trust: s.trust };
  }
  function fix(V, hour) {
    const s = st();
    if (blocked('fix', V, hour)) return null;
    s.fixed = today();
    const pay = price(RULE.fix.pay);
    LU.game.add('money', pay, vars(V));
    addTrust(RULE.fix.trust);
    LU.events.emit('nomad:job', { kind: 'fix' });
    return { pay };
  }
  function smuggle(V, hour) {
    const s = st();
    V = vars(V);
    if (blocked('smuggle', V, hour)) return null;
    s.ran = today();
    const S = RULE.smuggle;
    const pay = price(S.pay);
    const C = S.crime;
    const e = {
      V, base: C.base, price: pay, pts: C.pts, caughtPts: C.caughtPts, crime: C.crime, why: C.why, serious: false,
      title: 'nomad.scene', okKey: 'nomad.smuggle.ok', okVars: { pay: LU.game.money(pay) }, caughtKey: 'nomad.smuggle.caught',
      back: LU.actions.passage ? LU.actions.passage() : null, exitLabel: 'nomad.backCamp', result: null,
    };
    LU.events.emit('law:offense', e);
    const r = e.result || { caught: false };
    if (r.caught) {
      addTrust(S.quiet); // 입을 다물었다
      LU.events.emit('nomad:job', { kind: 'smuggle', caught: true });
      return { caught: true, pay: 0 };
    }
    if (V) LU.game.add('money', pay, V);
    addTrust(S.trust);
    LU.events.emit('nomad:job', { kind: 'smuggle', caught: false });
    return { caught: false, pay, scene: !!e.result };
  }
  function convoy(V) {
    const s = st();
    V = vars(V);
    if (blocked('convoy', V)) return null;
    const C = RULE.convoy;
    s.convoy = today();
    const q = { V, fight: true };
    LU.events.emit('body:power', q);
    const p = typeof q.power === 'number' ? q.power : 50;
    const win = rand() < 1 / (1 + Math.exp(-(p - C.diff) / C.k));
    if (win) {
      const pay = price(C.pay);
      LU.game.add('money', pay, V);
      addTrust(C.trust);
      LU.events.emit('nomad:job', { kind: 'convoy', win: true });
      return { win, pay };
    }
    LU.events.emit('body:hurt', { kinds: C.kinds, src: 'convoy' });
    addTrust(C.failTrust);
    LU.events.emit('nomad:job', { kind: 'convoy', win: false });
    return { win, pay: 0 };
  }
  function join() {
    const s = st();
    if (blocked('kin')) return false;
    s.kin = true;
    sync();
    LU.events.emit('nomad:kin', {});
    return true;
  }

  /** 길 따라 나가기: 결과를 정하고 14일 숨은 상태를 건다. 시간은 동작의 <<pass>>가 흘린다 */
  function road(V) {
    const s = st();
    V = vars(V);
    if (blocked('road', V)) return null;
    const R = RULE.road;
    const now = LU.clock.now();
    s.road = now + R.days * DAY;
    s.here = false;
    s.until = today() + R.days + randInt(RULE.away[0], RULE.away[1]);
    s.trips += 1;
    LU.conditions.apply('onRoad', { severity: 1, src: 'nomad', until: s.road });
    const out = { pay: price(R.pay), raid: false, lost: false };
    if (rand() < R.raid) {
      out.raid = true;
      LU.events.emit('body:hurt', { kinds: R.raidKinds, src: 'raid' });
    }
    if (rand() < R.lost) {
      out.lost = true;
      LU.game.add('trauma', R.trauma, V);
      LU.events.emit('nomad:lost', {});
      LU.events.emit('news:item', { key: 'news.nomad.lost', vars: {}, w: 1 });
    }
    LU.game.add('money', out.pay, V);
    addTrust(R.trust);
    LU.events.emit('nomad:away', { days: R.days, heat: R.heat, corp: R.corp });
    LU.events.emit('nomad:job', { kind: 'road' });
    return out;
  }
  /** 길에서 돌아옴: 원본 <<pass>>가 올린 피로를 비운다 */
  function back(V) {
    const VV = vars(V);
    if (VV && VV.statFreeze !== true) LU.game.add('tiredness', -2000, VV);
    // onRoad는 기한(until)에 저절로 풀린다: 이 화면 끝의 모드 틱이 14일을 셀 때까지 남아 있어야 피로·배고픔이 길 위 기준으로 쌓인다
  }

  function sync() {
    const s = st();
    if (!s) return;
    if (s.kin) LU.conditions.apply('nomadKin', { severity: 1, src: 'nomad' });
    else if (has('nomadKin')) LU.conditions.remove('nomadKin');
    if (s.road != null && LU.clock.now() >= s.road) s.road = null;
  }

  LU.registerSystem({ id: 'nomad', init: fresh });

  const safe = (f) => (e) => {
    try {
      if (!st()) return;
      f(e || {});
    } catch (err) {
      console.error('[LU] 떠돌이 일가 처리 실패', err);
    }
  };
  LU.events.on('passage:end', safe(() => sync()));

  LU.settle.on('npc', (ctx) => {
    const s = st();
    if (!s) return;
    const d = today();
    if (s.until == null) {
      s.until = d + randInt(RULE.first[0], RULE.first[1]);
      s.here = false;
    }
    // 야영지에 있는 동안 기업 보안이 밀어낼 수 있다
    if (s.here && !has('inLab') && RULE.raid > 0) {
      const days = Math.min(ctx.days, Math.max(0, s.until - d + ctx.days));
      if (rand() < 1 - Math.pow(1 - RULE.raid, Math.max(1, days))) {
        s.until = d;
        LU.events.emit('news:item', { key: 'news.nomad.raid', vars: {}, w: 1 });
        if (s.kin) {
          LU.events.emit('nomad:raided', {});
          ctx.report('nomad.report.raided', null, 'warn');
        }
      }
    }
    // 머물다 떠나기를 경과 날만큼 한 번에(한 바퀴가 10일 넘어 몇 번 안 돈다)
    let n = 0;
    while (s.until <= d && n < 400) {
      n += 1;
      s.here = !s.here;
      s.until += s.here ? randInt(RULE.stay[0], RULE.stay[1]) : randInt(RULE.away[0], RULE.away[1]);
      if (s.until > d) {
        if (s.here) {
          LU.events.emit('news:item', { key: 'news.nomad.arrive', vars: {}, w: 1 });
          if (s.met) ctx.report('nomad.report.arrive', { date: LU.clock.dateText(s.until) }, 'info');
        } else if (s.kin) ctx.report('nomad.report.left', null, 'info');
      }
    }
    if (!s.kin && s.trust > 0) s.trust = Math.round(s.trust * Math.exp(-ctx.days / RULE.tau) * 10) / 10;
    for (const l of s.log.splice(0)) ctx.report(l.key, l.vars, l.level);
    sync();
  });

  LU.nomad = { RULE, here, left, blocked, sit, fix, smuggle, convoy, join, road, back, sync, inHours, rand: null };
})(globalThis.LU);
