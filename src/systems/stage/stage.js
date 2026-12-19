/* 공연·클럽 (사이버펑크 두 번째 묶음 23).
 *
 * 이름값 fame 0~100(180일 시간 상수로 잊힘). 공연할 때마다 무대 질 q(0~1)를 굴린다:
 *   q = 0.3 + 0.07 × 공연가 등급(role:rank 질의) + 0.3 × (인상 − 1) − 0.3 × 스트레스 비율 − 취기 + 굴림(±0.25).
 * 버스킹: 하이 거리(평소 갈래: 다른 거리 링크 둘 이상) 10~20시, 2시간, 하루 한 번. 팁 현금, 6% 모자째 털림.
 * 클럽(LU Club, 코뉴다투스 거리 지하, 22~5시):
 *   춤추기(입장료 £10, 1시간, 스트레스 −250·피로 +120·땀),
 *   오픈 마이크(월~목, 1시간, 하루 한 번, 팁 현금): 무대가 괜찮았던(q 0.6) 날이 두 번이고 이름값 10이면 정기 공연 자리,
 *   정기 공연(금·토, 2시간, 하루 한 번): 출연료 £60 × (1 + 이름값/20) × (0.5 + q) × 물가(LU.pay.income why stage),
 *     q 0.3 밑이면 이름값 −3·30%로 자리를 잃음.
 *   기업을 까는 노래(정기 공연 대신): 도시 위탁 기업(corp:info 질의, 없으면 아르겐트)을 겨눔. 이름값 ×1.6,
 *     corp:crossed { heat 8 }, stage:protest → 거리 평판, 25%는 클럽 주인이 겁을 먹고 30일 무대를 안 줌.
 * 이름값 20 위면 stageFame(인상 ×1.1·기분 +2).
 * 음반 계약(볼타 전력 = 언론 업종 기업): 이름값 40 위면 날마다 1.5%로 제안(7일). 계약금 £2,000 × 이름값/40(LU.pay.income why bonus),
 *   3년 동안 출연료 40%를 떼 가고 이름값 오름 ×1.5. 28일에 정기 공연 두 번을 못 채우거나 기업을 까는 노래를 부르면
 *   위약금 계약금 × 2 corp:sued { creditor: corp_volta }, 추문이 나면 계약금만큼 돌려 달라는 소송.
 * 스토커: 이름값 50 위면 날마다 0.6% × 이름값/50로 붙음(30~90일, stalked): 날마다 15%로 편지(스트레스)·집 앞(스트레스)·
 *   덮침(city:assaulted { why: stalker }, 끝남). 경찰서(평일 9~18시)에 신고하면 50%로 끝남.
 * 추문: 이름값 30 위면 날마다 0.4% × 숨긴 것 수(crewMember·drugDep·alcDep·gambleDep·policeWanted)로 기사가 남:
 *   이름값 −15, stage:scandal → 가면 평판, 신문, 음반 계약 끝.
 * 이름을 바꾸면 이름값·자리·계약·스토커가 사라짐(옛 이름의 계약은 따라오지 않음).
 * 자기 씨앗 s.rng(시험은 LU.stage.rand), 정산 npc, 기분 기억 stage:*, 동작·칸은 stage/actions.js. */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const has = (id) => LU.conditions.has(id);
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  const RULE = {
    club: 'LU Club',
    clubStreet: 'Connudatus Street',
    clubHours: [22, 5],
    buskStreet: 'High Street',
    buskHours: [10, 20],
    micDays: [2, 3, 4, 5], // 월~목
    gigDays: [6, 7], // 금·토
    fameTau: 180,
    q: { base: 0.3, rank: 0.07, impression: 0.3, stress: 0.3, drunk: 300, drunkLoss: 0.15, spread: 0.5 },
    busk: { minutes: 120, tip: [300, 2500], fame: 0.6, fameDiv: 30, steal: 0.06 },
    mic: { minutes: 60, tip: [500, 3000], fame: 2, good: 0.6, need: 2, fameNeed: 10 },
    gig: { minutes: 120, pay: 6000, fameDiv: 20, fame: 4, flop: 0.3, flopFame: 3, drop: 0.3 },
    protest: { fame: 1.6, heat: 8, cancel: 0.25, ban: 30, news: 40 },
    dance: { minutes: 60, fee: 1000, stress: -250, tired: 120, sweat: 80 },
    fameAt: 20,
    label: { corp: 'volta', fame: 40, odds: 0.015, window: 7, cool: 120, advance: 200000, years: 3, cut: 0.4, boost: 1.5, every: 28, need: 2, penalty: 2 },
    stalker: { fame: 50, odds: 0.006, days: [30, 90], act: 0.15, attack: 0.1, letter: 200, home: 500, report: 0.5 },
    scandal: { fame: 30, odds: 0.004, loss: 15, secrets: ['crewMember', 'drugDep', 'alcDep', 'gambleDep', 'policeWanted'] },
    rising: 60,
  };

  LU.conditions.define({ id: 'stageFame', effects: [M('social.impression', 1.1), A('mind.mood', 2)] });
  LU.conditions.define({ id: 'labelBound', effects: [A('mind.mood', -1)] });
  LU.conditions.define({ id: 'stalked', effects: [A('mind.mood', -5)] });

  const st = () => LU.state.sys('stage');
  const today = () => LU.state.core().day;
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const r1 = (x) => Math.round(x * 10) / 10;
  const inHours = (h, w) => (w[0] < w[1] ? h >= w[0] && h < w[1] : h >= w[0] || h < w[1]);
  const daily = (p, days) => 1 - Math.pow(1 - clamp(p, 0, 1), Math.max(1, days));
  const round100 = (x) => Math.round(x / 100) * 100;

  function rand() {
    if (LU.stage && LU.stage.rand) return LU.stage.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x5a6e1c37) >>> 0;
    return LU.rng._next(s);
  }
  function fresh() {
    return { rng: null, fame: 0, peak: 0, shows: 0, good: 0, booked: false, ban: 0, label: null, offer: null, cool: 0, stalker: null, reported: 0, done: {}, log: [], rising: false };
  }

  /* ---------- 무대 ---------- */
  function rank() {
    const q = { id: 'performer', rank: 0 };
    LU.events.emit('role:rank', q);
    return q.rank || 0;
  }
  /** 굴림 없는 무대 질(화면에 보이는 기대치) */
  function expect(V) {
    V = vars(V) || {};
    const Q = RULE.q;
    const max = Number(V.stressmax) || 10000;
    const stress = clamp((Number(V.stress) || 0) / max, 0, 1);
    const drunk = (Number(V.drunk) || 0) > Q.drunk ? Q.drunkLoss : 0;
    return clamp(Q.base + Q.rank * rank() + Q.impression * (LU.mod.value('social.impression', 1) - 1) - Q.stress * stress - drunk, 0, 1);
  }
  function roll(V) {
    return clamp(expect(V) + (rand() - 0.5) * RULE.q.spread, 0, 1);
  }
  function addFame(x) {
    const s = st();
    if (x > 0) x *= 1 - s.fame / 100;
    s.fame = r1(clamp(s.fame + x, 0, 100));
    s.peak = Math.max(s.peak, s.fame);
    if (!s.rising && s.fame >= RULE.rising) {
      s.rising = true;
      LU.events.emit('news:item', { key: 'news.stage.rising', vars: {}, w: 2 });
    }
    sync();
  }
  function sync() {
    const s = st();
    if (!s) return;
    if (s.fame >= RULE.fameAt) LU.conditions.apply('stageFame', { severity: s.fame / 100, src: 'stage' });
    else LU.conditions.remove('stageFame');
    if (s.label) LU.conditions.apply('labelBound', { severity: 1, src: 'stage' });
    else LU.conditions.remove('labelBound');
    if (s.stalker) LU.conditions.apply('stalked', { severity: 1, src: 'stage' });
    else LU.conditions.remove('stalked');
  }
  const doneToday = (k) => st().done[k] === today();
  const mark = (k) => (st().done[k] = today());

  /* ---------- 막힘 ---------- */
  function blocked(kind, V, now) {
    const s = st();
    if (!s || has('inLab')) return 'stage.why.lab';
    const h = now ? now.hour : null;
    const wd = now ? now.weekDay : null;
    if (kind === 'busk') {
      if (h != null && !inHours(h, RULE.buskHours)) return 'stage.why.buskHours';
      if (doneToday('busk')) return 'stage.why.today';
      return null;
    }
    if (h != null && !inHours(h, RULE.clubHours)) return 'stage.why.closed';
    if (kind === 'dance') return LU.pay.canPay(LU.pay.price(RULE.dance.fee), vars(V)) ? null : 'stage.why.money';
    if (kind === 'mic') {
      if (wd != null && RULE.micDays.indexOf(wd) < 0) return 'stage.why.micDays';
      if (doneToday('mic')) return 'stage.why.today';
      return null;
    }
    if (kind === 'gig' || kind === 'protest') {
      if (!s.booked) return 'stage.why.notBooked';
      if (s.ban > today()) return 'stage.why.banned';
      if (wd != null && RULE.gigDays.indexOf(wd) < 0) return 'stage.why.gigDays';
      if (doneToday('gig')) return 'stage.why.today';
      return null;
    }
    return null;
  }

  /* ---------- 공연 ---------- */
  function cash(amount, V) {
    LU.game.add('money', amount, vars(V));
  }
  /** 버스킹 → { q, tip, stolen } | null */
  function busk(V, now) {
    if (blocked('busk', V, now)) return null;
    const s = st();
    const B = RULE.busk;
    mark('busk');
    const q = roll(V);
    let tip = round100(LU.pay.price((B.tip[0] + q * (B.tip[1] - B.tip[0])) * (1 + s.fame / B.fameDiv)));
    const stolen = rand() < B.steal;
    if (stolen) tip = 0;
    else cash(tip, V);
    addFame(B.fame * q);
    s.shows += 1;
    LU.events.emit('stage:played', { kind: 'busk', q });
    return { q, tip, stolen };
  }
  /** 오픈 마이크 → { q, tip, booked } | null */
  function mic(V, now) {
    if (blocked('mic', V, now)) return null;
    const s = st();
    const C = RULE.mic;
    mark('mic');
    const q = roll(V);
    const tip = round100(LU.pay.price(C.tip[0] + q * (C.tip[1] - C.tip[0])));
    cash(tip, V);
    addFame(C.fame * q);
    s.shows += 1;
    if (q >= C.good) s.good += 1;
    let booked = false;
    if (!s.booked && s.good >= C.need && s.fame >= C.fameNeed && s.ban <= today()) {
      s.booked = true;
      booked = true;
    }
    LU.events.emit('stage:played', { kind: 'mic', q });
    return { q, tip, booked };
  }
  function target() {
    const q = { contract: null };
    LU.events.emit('corp:info', q);
    return q.contract || 'argent';
  }
  /** 정기 공연(protest면 기업을 까는 노래) → { q, pay, cut, flop, dropped, corp, cancelled, breach } | null */
  function gig(V, now, protest) {
    if (blocked(protest ? 'protest' : 'gig', V, now)) return null;
    const s = st();
    const G = RULE.gig;
    const L = RULE.label;
    mark('gig');
    const q = roll(V);
    const gross = round100(LU.pay.price(G.pay * (1 + s.fame / G.fameDiv) * (0.5 + q)));
    const cut = s.label ? round100(gross * L.cut) : 0;
    const pay = gross - cut;
    if (pay > 0) LU.pay.income(pay, vars(V), 'stage');
    const r = { q, pay, cut, flop: false, dropped: false, corp: null, cancelled: false, breach: false };
    let gain = G.fame * q * (s.label ? L.boost : 1);
    if (s.label) s.label.n += 1;
    s.shows += 1;
    if (protest) {
      const c = target();
      r.corp = c;
      gain *= RULE.protest.fame;
      LU.events.emit('corp:crossed', { corp: c, heat: RULE.protest.heat });
      LU.events.emit('stage:protest', { corp: c });
      if (s.fame >= RULE.protest.news) LU.events.emit('news:item', { key: 'news.stage.protest', vars: { corp: LU.t('corp.' + c) }, w: 2 });
      if (s.label) {
        r.breach = true;
        breach('protest');
      }
      if (rand() < RULE.protest.cancel) {
        r.cancelled = true;
        s.booked = false;
        s.ban = today() + RULE.protest.ban;
      }
    }
    if (q < G.flop) {
      r.flop = true;
      addFame(-G.flopFame);
      if (!r.cancelled && rand() < G.drop) {
        r.dropped = true;
        s.booked = false;
      }
    } else addFame(gain);
    LU.events.emit('stage:played', { kind: protest ? 'protest' : 'gig', q });
    if (r.flop) LU.events.emit('stage:flop', {});
    return r;
  }
  /** 춤추기 → 낸 입장료 | 0 */
  function dance(V, now) {
    if (blocked('dance', V, now)) return 0;
    V = vars(V);
    const D = RULE.dance;
    const fee = LU.pay.price(D.fee);
    if (!LU.pay.charge(fee, V, 'stage')) return 0;
    LU.game.add('stress', D.stress, V);
    LU.game.add('tiredness', D.tired, V);
    LU.game.add('hygiene', D.sweat, V);
    LU.events.emit('stage:danced', {});
    return fee;
  }

  /* ---------- 음반 계약 ---------- */
  function sign(V) {
    const s = st();
    const o = s.offer;
    if (!o || o.until < today() || s.label) return 0;
    s.offer = null;
    const d = today();
    s.label = { since: d, until: d + RULE.label.years * 365, adv: o.adv, check: d + RULE.label.every, n: 0 };
    LU.pay.income(o.adv, vars(V), 'bonus');
    sync();
    LU.events.emit('stage:signed', { corp: RULE.label.corp });
    return o.adv;
  }
  function decline() {
    const s = st();
    if (!s.offer) return false;
    s.offer = null;
    s.cool = today() + RULE.label.cool;
    return true;
  }
  /** 계약을 깸: 위약금 소송 */
  function breach(why) {
    const s = st();
    const L = s.label;
    if (!L) return 0;
    s.label = null;
    const amount = why === 'scandal' ? L.adv : L.adv * RULE.label.penalty;
    LU.events.emit('corp:sued', { creditor: 'corp_' + RULE.label.corp, amount });
    LU.events.emit('stage:dropped', { why, amount });
    s.cool = today() + RULE.label.cool;
    sync();
    return amount;
  }

  /* ---------- 스토커 신고 ---------- */
  function reportBlocked(now) {
    const s = st();
    if (!s || !s.stalker) return 'stage.why.noStalker';
    if (now && (now.weekDay < 2 || now.weekDay > 6 || now.hour < 9 || now.hour >= 18)) return 'stage.why.stationHours';
    if (s.reported === today()) return 'stage.why.today';
    return null;
  }
  function report(now) {
    if (reportBlocked(now)) return null;
    const s = st();
    s.reported = today();
    const ok = rand() < RULE.stalker.report;
    if (ok) {
      s.stalker = null;
      sync();
    }
    return { ok };
  }

  /* ---------- 듣기 ---------- */
  LU.events.on('identity:changed', () => {
    const s = st();
    if (!s) return;
    s.fame = 0;
    s.good = 0;
    s.booked = false;
    s.label = null;
    s.offer = null;
    s.stalker = null;
    s.rising = false;
    sync();
  });
  LU.events.on('lab:taken', () => {
    const s = st();
    if (!s) return;
    s.booked = false;
    s.stalker = null;
    sync();
  });

  LU.registerSystem({ id: 'stage', init: fresh });

  /* ---------- 정산 ---------- */
  LU.settle.on('npc', (ctx) => {
    const s = st();
    if (!s) return;
    for (const l of s.log.splice(0)) ctx.report(l.key, l.vars, l.level || 'info');
    if (has('inLab')) return;
    const d = today();
    const days = Math.max(1, ctx.days);
    s.fame = r1(s.fame * Math.exp(-ctx.days / RULE.fameTau));
    // 음반 계약: 28일마다 정기 공연 수, 기한
    const L = s.label;
    if (L) {
      if (d >= L.until) {
        s.label = null;
        ctx.report('stage.report.labelEnd', null, 'info');
        LU.events.emit('stage:freed', {});
      } else if (d >= L.check) {
        if (L.n < RULE.label.need) {
          const amount = breach('idle');
          ctx.report('stage.report.labelIdle', { amount: LU.game.money(amount) }, 'bad');
        } else {
          L.n = 0;
          L.check += RULE.label.every * Math.max(1, Math.floor((d - L.check) / RULE.label.every) + 1);
        }
      }
    }
    if (s.offer && s.offer.until < d) {
      s.offer = null;
      s.cool = d + RULE.label.cool;
    }
    if (!s.label && !s.offer && s.fame >= RULE.label.fame && d >= s.cool && rand() < daily(RULE.label.odds, days)) {
      s.offer = { until: d + RULE.label.window, adv: round100(LU.pay.price(RULE.label.advance * (s.fame / RULE.label.fame))) };
      ctx.report('stage.report.offer', { amount: LU.game.money(s.offer.adv) }, 'info');
    }
    // 추문
    const S2 = RULE.scandal;
    const secrets = S2.secrets.filter((id) => has(id));
    if (s.fame >= S2.fame && secrets.length && rand() < daily(S2.odds * secrets.length, days)) {
      const why = secrets[Math.floor(rand() * secrets.length)];
      addFame(-S2.loss);
      LU.events.emit('stage:scandal', { why });
      LU.events.emit('news:item', { key: 'news.stage.scandal', vars: {}, w: 2 });
      ctx.report('stage.report.scandal.' + why, null, 'bad');
      if (s.label) {
        const amount = breach('scandal');
        ctx.report('stage.report.labelScandal', { amount: LU.game.money(amount) }, 'bad');
      }
    }
    // 스토커
    const K = RULE.stalker;
    if (s.stalker && s.stalker.until <= d) {
      s.stalker = null;
      ctx.report('stage.report.stalkerGone', null, 'info');
    }
    if (!s.stalker && s.fame >= K.fame && rand() < daily(K.odds * (s.fame / K.fame), days)) {
      s.stalker = { until: d + K.days[0] + Math.floor(rand() * (K.days[1] - K.days[0])) };
      ctx.report('stage.report.stalker', null, 'warn');
    } else if (s.stalker && rand() < daily(K.act, days)) {
      const V = vars();
      if (rand() < K.attack) {
        s.stalker = null;
        LU.events.emit('city:assaulted', { kinds: { bruise: 2, cut: 1 }, why: 'stalker' });
        LU.events.emit('stage:stalker', { kind: 'attack' });
        ctx.report('stage.report.stalkerAttack', null, 'bad');
      } else {
        const home = rand() < 0.4;
        LU.game.add('stress', home ? K.home : K.letter, V);
        LU.events.emit('stage:stalker', { kind: home ? 'home' : 'letter' });
        ctx.report(home ? 'stage.report.stalkerHome' : 'stage.report.stalkerLetter', null, 'warn');
      }
    }
    sync();
  });

  LU.stage = {
    RULE, expect, blocked, busk, mic, gig, dance, sign, decline, breach, reportBlocked, report, target, sync, inHours, addFame,
    rand: null,
  };
})(globalThis.LU);
