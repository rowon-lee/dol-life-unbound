/* 개조 패거리 (사이버펑크 묶음 12).
 *
 * 버려진 구역을 나눠 가진 패거리 셋 GANGS: 녹슨 턱 jaw(개조 광신, 엘크 거리·공장 골목), 검은 물결 tide(부두 밀수, 메르 거리·상가 골목),
 *   골목 가족회 hearth(동네 자경단, 울프 거리·주택가 골목). 코뉴다투스 거리는 처음에 아무 패거리 것도 아니다. 땅 s.turf[구역] = 패거리.
 * 사이 rep[패거리] −100~100(180일 시간 상수로 0을 향해 돌아감).
 *   어울리기(하루 한 번 1시간, +3, 녹슨 턱은 넣은 개조 하나마다 +1 최대 +3: cyber:count 질의), 상납(7일에 한 번, +8),
 *   일 돕기(사이 15부터 하루 한 번: 녹슨 턱 개조 뜯기 망보기·검은 물결 밀수 짐 나르기는 법 law:offense, 골목 가족회 순찰은 맞을 수 있음, +6),
 *   다른 패거리는 그때마다 −3(녹슨 턱과 골목 가족회는 서로 −5). 녹슨 턱과 사이 40이면 60일에 한 번 공짜 싸구려 암시장 개조(cyber:gift 질의).
 *   40 위 gangAlly_<패거리>(녹슨 턱 body.power +8, 검은 물결 police.flee +0.1, 골목 가족회 city.mug ×0.6, 앞의 둘은 law.heat ×1.1),
 *   −40 밑 gangFoe(기분·스트레스): 그 패거리 땅 거리에서 시간당 낮 6%·밤 20%로 손을 씀(6시간 사이):
 *   녹슨 턱은 때리고 50%로 팔·다리·눈 개조를 뜯어 감(gang:rip 질의 → 개조), 검은 물결은 지갑 50~90%와 50% 폭행, 골목 가족회는 때리고 경찰에 사진(social:tipoff).
 *   사이가 −40~10이면 밤에 시간당 3%로 통행세(지갑 10%, 최소 £5).
 * 패거리 전쟁: 날마다 1/150로 두 패거리가 한 구역을 두고 10~25일 싸움(gangWar: city.mug ×1.3, 땅 거리 손쓰기 ×1.5, 일 돕기 보수 ×1.4·다칠 확률 ×2).
 *   돕던 쪽과 사이가 40 넘으면 상대 −10. 끝나면 (가진 땅 + 1) × 굴림 + 도운 횟수 × 0.15로 이긴 쪽이 그 구역을 가져감, 신문.
 * 이름을 바꾸면 사이 ×0.3, 밀고가 들키면(crew:expelled snitch) 모두 −30. 자기 씨앗 s.rng(시험은 LU.gangs.rand), 정산 npc. */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const has = (id) => LU.conditions.has(id);
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  // home 처음 땅, hours 거리에서 만날 수 있는 시각, job 일 돕기, foe 적에게 손쓰는 방식
  const GANGS = {
    jaw: {
      home: ['elk', 'industrial'], hours: [19, 5], foe: 'rip',
      job: { minutes: 120, hours: [21, 4], pay: [6000, 12000], crime: { base: 0.1, crime: 'assault', pts: 40, caughtPts: 150, why: 'gang_jaw' }, hurt: 0.08, kinds: { bruise: 2, cut: 1 } },
      ally: [A('body.power', 8), M('law.heat', 1.1)],
    },
    tide: {
      home: ['mer', 'commercial'], hours: [20, 4], foe: 'rob',
      job: { minutes: 180, hours: [22, 4], pay: [10000, 20000], crime: { base: 0.12, crime: 'thievery', pts: 40, caughtPts: 160, why: 'gang_tide' }, hurt: 0.05, kinds: { bruise: 2 } },
      ally: [A('police.flee', 0.1), M('law.heat', 1.1)],
    },
    hearth: {
      home: ['wolf', 'residential'], hours: [10, 23], foe: 'tip',
      job: { minutes: 120, hours: [19, 24], pay: [3000, 6000], crime: null, hurt: 0.15, kinds: { bruise: 3, cut: 1 } },
      ally: [M('city.mug', 0.6)],
    },
  };
  const TURF = ['elk', 'industrial', 'mer', 'commercial', 'wolf', 'residential', 'connudatus'];

  const RULE = {
    tau: 180,
    hang: { add: 3, chrome: 1, chromeMax: 3, minutes: 60, stress: 150 },
    tribute: { price: 10000, add: 8, every: 7 },
    job: { add: 6, need: 15, rival: 3, feud: 5 },
    feud: ['jaw', 'hearth'], // 서로 크게 미워하는 짝
    gift: { need: 40, every: 60, ids: ['skin', 'blade', 'arm', 'legs', 'glow'], add: 3 },
    ally: 40,
    foe: -40,
    hit: { day: 0.06, night: 0.2, gap: 6 * 60, ripOdds: 0.5, robMin: 0.5, robMax: 0.9, robHurt: 0.5, tip: 12, stress: 300, kinds: { bruise: 3, cut: 2 } },
    toll: { odds: 0.03, share: 0.1, min: 500, max: 10 },
    maxGap: 6 * 60, // 한 번에 굴리는 시간 상한(분)
    war: { odds: 1 / 150, days: [10, 25], mug: 1.3, hit: 1.5, pay: 1.4, hurt: 2, help: 0.15, ally: 10 },
    snitch: 30,
    wash: 0.3,
  };

  for (const g of Object.keys(GANGS)) LU.conditions.define({ id: 'gangAlly_' + g, effects: GANGS[g].ally });
  LU.conditions.define({ id: 'gangFoe', effects: [A('mind.mood', -5), A('mind.stressPerHour', 2)] });
  LU.conditions.define({ id: 'gangWar', hidden: true, effects: [M('city.mug', RULE.war.mug)] });

  const st = () => LU.state.sys('gangs');
  const today = () => LU.state.core().day;
  const now = () => LU.clock.now();
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);
  const hourOf = (T) => Math.floor((((T % DAY) + DAY) % DAY) / 60);
  const night = (h) => h >= 21 || h < 5;

  function rand() {
    if (LU.gangs && LU.gangs.rand) return LU.gangs.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x6a2c51d3) >>> 0;
    return LU.rng._next(s);
  }
  const randInt = (a, b) => a + Math.floor(rand() * (b - a + 1));

  function fresh() {
    const turf = {};
    for (const d of TURF) turf[d] = null;
    for (const g of Object.keys(GANGS)) for (const d of GANGS[g].home) turf[d] = g;
    return { rng: null, rep: { jaw: 0, tide: 0, hearth: 0 }, turf, war: null, last: null, lastHit: null, hung: {}, paid: {}, job: {}, gift: null, menu: false, hits: 0, jobs: 0, wars: 0, rips: 0, log: [] };
  }

  function inHours(h, [a, b]) {
    return a < b ? h >= a && h < b : h >= a || h < b;
  }
  const ownerOf = (d) => (st() && d && st().turf[d] !== undefined ? st().turf[d] : null);
  function ownerAt(passage) {
    const d = LU.city && LU.city.districtOf(passage);
    return d ? ownerOf(d) : null;
  }
  const turfOf = (g) => TURF.filter((d) => st().turf[d] === g);
  const atWar = (g) => {
    const w = st().war;
    return !!w && (w.a === g || w.b === g);
  };
  function standing(g) {
    const r = st().rep[g];
    if (r <= RULE.foe) return 'foe';
    if (r < -10) return 'cold';
    if (r < 15) return 'none';
    if (r < RULE.ally) return 'known';
    if (r < 75) return 'ally';
    return 'family';
  }
  function add(g, n) {
    const s = st();
    s.rep[g] = Math.round(clamp(s.rep[g] + n, -100, 100) * 10) / 10;
  }
  function rivals(g, n) {
    for (const o of Object.keys(GANGS)) {
      if (o === g) continue;
      const feud = RULE.feud.indexOf(g) >= 0 && RULE.feud.indexOf(o) >= 0;
      add(o, -(feud ? RULE.job.feud : n));
    }
  }
  function chrome(V) {
    const q = { V: vars(V), n: 0 };
    LU.events.emit('cyber:count', q);
    return q.n || 0;
  }
  const price = (p) => Math.round(LU.pay.price(p) / 100) * 100;
  const tributePrice = () => price(RULE.tribute.price);

  /* ---------- 동작 ---------- */
  function blocked(kind, g, V, h) {
    const s = st();
    const G = GANGS[g];
    if (!G) return 'gangs.why.none';
    if (has('streetRat')) return 'gangs.why.rat';
    if (s.rep[g] <= RULE.foe) return 'gangs.why.foe';
    if (kind === 'hang' && s.hung[g] === today()) return 'gangs.why.today';
    if (kind === 'tribute') {
      if (s.paid[g] != null && today() - s.paid[g] < RULE.tribute.every) return 'gangs.why.paid';
      if (LU.game.get('money', vars(V)) < tributePrice()) return 'gangs.why.cash';
    }
    if (kind === 'job') {
      if (s.rep[g] < RULE.job.need) return 'gangs.why.trust';
      if (s.job[g] === today()) return 'gangs.why.today';
      if (h != null && !inHours(h, G.job.hours)) return 'gangs.why.hours';
    }
    if (kind === 'gift') {
      if (g !== 'jaw' || s.rep[g] < RULE.gift.need) return 'gangs.why.trust';
      if (s.gift != null && today() - s.gift < RULE.gift.every) return 'gangs.why.gift';
      const q = { V: vars(V), ids: RULE.gift.ids, dry: true };
      LU.events.emit('cyber:gift', q);
      if (!q.id) return q.why || 'gangs.why.noGift';
    }
    return null;
  }

  function hang(g, V) {
    const s = st();
    if (blocked('hang', g, V)) return null;
    let n = RULE.hang.add;
    if (g === 'jaw') n += Math.min(RULE.hang.chromeMax, chrome(V) * RULE.hang.chrome);
    add(g, n);
    s.hung[g] = today();
    if (V) LU.game.add('stress', -RULE.hang.stress, vars(V));
    LU.events.emit('gang:hang', { g });
    return { add: n };
  }
  function tribute(g, V) {
    const s = st();
    if (blocked('tribute', g, V)) return 0;
    const p = tributePrice();
    LU.game.add('money', -p, vars(V));
    add(g, RULE.tribute.add);
    s.paid[g] = today();
    return p;
  }
  /** 일 돕기 → { ok, caught, got, hurt, lines } */
  function job(g, V, h) {
    const s = st();
    V = vars(V);
    if (blocked('job', g, V, h)) return null;
    const J = GANGS[g].job;
    const war = atWar(g);
    s.job[g] = today();
    const pay = price(randInt(J.pay[0], J.pay[1]) * (war ? RULE.war.pay : 1));
    const lines = [];
    let hurt = false;
    if (rand() < J.hurt * (war ? RULE.war.hurt : 1)) {
      hurt = true;
      LU.events.emit('body:hurt', { kinds: J.kinds, src: 'gangjob' });
      lines.push({ key: 'gangs.job.hurt' });
    }
    if (J.crime) {
      const C = J.crime;
      const e = {
        V, base: C.base, price: pay, pts: C.pts, caughtPts: C.caughtPts, crime: C.crime, why: C.why, serious: false,
        title: 'gangs.scene', okKey: 'gangs.job.ok.' + g, okVars: {}, caughtKey: 'gangs.job.caught.' + g,
        back: LU.actions.passage ? LU.actions.passage() : null, exitLabel: 'gangs.exit', result: null,
      };
      LU.events.emit('law:offense', e);
      const r = e.result || { caught: false };
      if (r.caught) {
        add(g, RULE.job.add / 2); // 입을 다물었다
        LU.events.emit('gang:job', { g, caught: true });
        return { ok: true, caught: true, got: 0, hurt, lines };
      }
    }
    if (V) LU.game.add('money', pay, V);
    add(g, RULE.job.add);
    rivals(g, RULE.job.rival);
    s.jobs += 1;
    if (war && s.war) s.war.help[g] = (s.war.help[g] || 0) + 1;
    lines.push({ key: 'gangs.job.paid', vars: { amount: LU.game.money(pay) } });
    LU.events.emit('gang:job', { g, caught: false });
    sync();
    return { ok: true, caught: false, got: pay, hurt, lines, scene: !!J.crime };
  }
  /** 녹슨 턱의 공짜 개조 → 개조 id 또는 null */
  function gift(V) {
    const s = st();
    if (blocked('gift', 'jaw', V)) return null;
    const q = { V: vars(V), ids: RULE.gift.ids };
    LU.events.emit('cyber:gift', q);
    if (!q.id) return null;
    s.gift = today();
    add('jaw', RULE.gift.add);
    LU.events.emit('gang:gift', { id: q.id });
    return { id: q.id, out: q.out };
  }

  /* ---------- 거리에서 ---------- */
  /** 패거리 땅 거리 화면이 끝날 때: 흐른 시간만큼 적에게 손쓰기·통행세를 굴린다. 결과 알림 줄 또는 null */
  function onStreet(V, passage, T) {
    const s = st();
    const last = s.last;
    s.last = T;
    const g = ownerAt(passage);
    if (!g || !V || V.statFreeze === true || !V.outside || last == null) return null;
    if (!LU.actions.decent(V)) return null;
    const gap = Math.min(RULE.maxGap, T - last);
    if (gap <= 0) return null;
    if (s.lastHit != null && T - s.lastHit < RULE.hit.gap) return null;
    const h = hourOf(T);
    const hrs = gap / 60;
    const r = s.rep[g];
    if (r <= RULE.foe) {
      const rate = (night(h) ? RULE.hit.night : RULE.hit.day) * (atWar(g) ? RULE.war.hit : 1);
      if (rand() < 1 - Math.pow(1 - rate, hrs)) return hit(g, V, passage);
    } else if (r < 10 && night(h) && LU.game.get('money', V) >= RULE.toll.min) {
      if (rand() < 1 - Math.pow(1 - RULE.toll.odds, hrs)) return toll(g, V);
    }
    return null;
  }
  function hit(g, V) {
    const s = st();
    const H = RULE.hit;
    s.lastHit = now();
    s.hits += 1;
    const lines = [LU.t('gangs.hit.' + g)];
    LU.game.add('stress', H.stress, V);
    const kind = GANGS[g].foe;
    if (kind === 'rip') {
      LU.events.emit('city:assaulted', { kinds: H.kinds, why: 'gang' });
      if (rand() < H.ripOdds) {
        const q = { V };
        LU.events.emit('gang:rip', q);
        if (q.id) {
          s.rips += 1;
          lines.push(LU.t('gangs.hit.ripped', { ware: LU.t('cyber.ware.' + q.id) }));
        }
      }
    } else if (kind === 'rob') {
      const cash = LU.game.get('money', V);
      const taken = cash > 0 ? LU.pay.lose(Math.round(cash * (H.robMin + (H.robMax - H.robMin) * rand())), V, 'gang') : 0;
      if (taken > 0) lines.push(LU.t('gangs.hit.robbed', { amount: LU.game.money(taken) }));
      if (rand() < H.robHurt) LU.events.emit('city:assaulted', { kinds: H.kinds, why: 'gang' });
    } else {
      LU.events.emit('city:assaulted', { kinds: H.kinds, why: 'gang' });
      LU.events.emit('social:tipoff', { heat: H.tip, who: 'gang' });
      lines.push(LU.t('gangs.hit.tipped'));
    }
    LU.events.emit('gang:hit', { g, kind });
    LU.actions.noteNow(lines, 'red');
    return { g, kind, lines };
  }
  function toll(g, V) {
    const s = st();
    const cash = LU.game.get('money', V);
    const want = Math.max(RULE.toll.min, Math.round(cash * RULE.toll.share));
    const taken = LU.pay.lose(Math.min(cash, want), V, 'gang');
    if (!(taken > 0)) return null;
    s.lastHit = now();
    add(g, 1);
    const lines = [LU.t('gangs.toll', { gang: LU.t('gangs.g.' + g), amount: LU.game.money(taken) })];
    LU.events.emit('gang:toll', { g, amount: taken });
    LU.actions.noteNow(lines, 'orange');
    return { g, kind: 'toll', taken, lines };
  }

  /* ---------- 전쟁 ---------- */
  function startWar() {
    const s = st();
    const gs = Object.keys(GANGS);
    const a = gs[Math.floor(rand() * gs.length)];
    const others = gs.filter((g) => g !== a);
    const b = others[Math.floor(rand() * others.length)];
    // 걸린 구역: b의 땅이나 주인 없는 땅
    const pool = TURF.filter((d) => s.turf[d] === b || s.turf[d] == null);
    if (!pool.length) return null;
    const d = pool[Math.floor(rand() * pool.length)];
    const days = randInt(RULE.war.days[0], RULE.war.days[1]);
    s.war = { a, b, d, start: today(), until: today() + days, help: {} };
    s.wars += 1;
    for (const [me, them] of [[a, b], [b, a]]) if (s.rep[me] >= RULE.ally) add(them, -RULE.war.ally);
    LU.events.emit('news:item', { key: 'news.gangs.war', vars: { a: LU.t('gangs.g.' + a), b: LU.t('gangs.g.' + b), district: LU.t('city.d.' + d) }, w: 3 });
    LU.events.emit('gang:war', { a, b, d });
    return s.war;
  }
  function endWar() {
    const s = st();
    const w = s.war;
    const score = (g) => (turfOf(g).length + 1) * rand() + (w.help[g] || 0) * RULE.war.help;
    const sa = score(w.a);
    const sb = score(w.b);
    const win = sa >= sb ? w.a : w.b;
    s.turf[w.d] = win;
    s.war = null;
    LU.events.emit('news:item', { key: 'news.gangs.won', vars: { gang: LU.t('gangs.g.' + win), district: LU.t('city.d.' + w.d) }, w: 2 });
    LU.events.emit('gang:warEnd', { win, d: w.d });
    return { win, d: w.d, helped: w.help[win] || 0 };
  }

  function sync() {
    const s = st();
    if (!s) return;
    for (const g of Object.keys(GANGS)) {
      const id = 'gangAlly_' + g;
      if (s.rep[g] >= RULE.ally) LU.conditions.apply(id, { severity: 1, src: 'gangs' });
      else if (has(id)) LU.conditions.remove(id);
    }
    const worst = Math.min(...Object.values(s.rep));
    if (worst <= RULE.foe) LU.conditions.apply('gangFoe', { severity: clamp(-worst / 100, 0.4, 1), src: 'gangs' });
    else if (has('gangFoe')) LU.conditions.remove('gangFoe');
    if (s.war) LU.conditions.apply('gangWar', { severity: 1, src: 'gangs' });
    else if (has('gangWar')) LU.conditions.remove('gangWar');
  }

  LU.registerSystem({ id: 'gangs', init: fresh });

  const safe = (f) => (e) => {
    try {
      if (!st()) return;
      f(e || {});
    } catch (err) {
      console.error('[LU] 패거리 처리 실패', err);
    }
  };
  LU.events.on('passage:end', safe((V) => {
    if (LU.state.core().lastStamp == null || has('inLab')) return;
    const passage = LU.actions.passage();
    if (LU.city && LU.city.plainStreet && !LU.city.plainStreet(passage)) {
      st().last = now();
      return;
    }
    onStreet(V, passage, now());
  }));
  LU.events.on('identity:changed', safe(() => {
    const s = st();
    for (const g of Object.keys(GANGS)) s.rep[g] = Math.round(s.rep[g] * RULE.wash * 10) / 10;
    sync();
  }));
  LU.events.on('crew:expelled', safe((e) => {
    if (e.why !== 'snitch') return;
    for (const g of Object.keys(GANGS)) add(g, -RULE.snitch);
    sync();
  }));

  LU.settle.on('npc', (ctx) => {
    const s = st();
    if (!s) return;
    for (const l of s.log.splice(0)) ctx.report(l.key, l.vars, l.level);
    // 사이는 0을 향해 돌아간다
    for (const g of Object.keys(GANGS)) s.rep[g] = Math.round(s.rep[g] * Math.exp(-ctx.days / RULE.tau) * 10) / 10;
    if (s.war && today() >= s.war.until) {
      const r = endWar();
      if (r.helped) ctx.report('gangs.report.won', { gang: LU.t('gangs.g.' + r.win), district: LU.t('city.d.' + r.d) }, 'good');
    }
    if (!s.war && !has('inLab') && rand() < 1 - Math.pow(1 - RULE.war.odds, Math.min(ctx.days, 60))) {
      const w = startWar();
      if (w && (s.rep[w.a] >= RULE.job.need || s.rep[w.b] >= RULE.job.need)) ctx.report('gangs.report.war', { a: LU.t('gangs.g.' + w.a), b: LU.t('gangs.g.' + w.b), district: LU.t('city.d.' + w.d) }, 'warn');
    }
    sync();
  });

  LU.gangs = { GANGS, TURF, RULE, inHours, ownerOf, ownerAt, turfOf, atWar, standing, add, chrome, tributePrice, blocked, hang, tribute, job, gift, onStreet, hit, toll, startWar, endWar, sync, rand: null };
})(globalThis.LU);
