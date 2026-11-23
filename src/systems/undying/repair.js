/* 죽지 않는 몸 (P5 영생, 2차): 장기 이식과 기계 부품.
 *
 * 죽지 않는 몸의 손상(dmg)은 저절로 줄지 않는다. 줄이는 길은 둘뿐이고, 둘 다 끝이 있다.
 *   이식(graft)  장기·눈. 손상이 바탕값(base)까지 내려간다. 죽지 않는 몸은 남의 장기를 끝까지 밀어낸다:
 *                거부 반응(rej 0~1)이 면역억제제를 먹어도 2년, 끊으면 20일이면 차고, 다 차면 이식 장기가 썩어
 *                그 자리는 기능을 잃는다(dmg 1)·감염(undying:surgery { infect }). 면역억제제를 먹는 동안은 잘 앓는다.
 *     병원      Hospital Foyer. 대기 등록(검사비, 병원 기록 +1) → 30~120일 뒤 장기가 나오면 7일 안에 와서 수술(값 전부, 기록 +1).
 *               안 오면 순번이 날아간다. 값은 천문학적이다(심장 £250,000).
 *     암시장    부두 뒷골목 무허가 시술소(Mer Street → LU Backroom, 21~4시, 현금만). 값은 병원의 30%이고 기다리지 않는다.
 *               대신 감염, 상한 장기(거부 반응이 반쯤 찬 채로 시작), 사기(마취에서 깨면 신장이 하나 비어 있다).
 *   기계(mech)   관절·신경·감각. 암시장 시술소에서 조악한 부품을 박는다. 바탕값이 이식보다 높고(덜 고쳐진다),
 *                마모(wear 0~1)가 45일이면 차서 정비를 받아야 한다. 다 닳으면 부품이 부서져 그 자리가 기능을 잃고 감염.
 *                몸 안의 쇠는 상태 mech로 무게·소리·쇠 냄새를 남긴다(옷으로 가릴 뿐 그림은 바꾸지 않는다).
 *   손상 = 바탕값 + 0.5 × (거부 반응 또는 마모) × (1 − 바탕값). 다시 죽어서 그 자리가 상하면 바탕값이 오른다(undying.damage).
 * 저장: parts[부위] = { kind: graft|mech, src: hospital|black|shop, base, rej|wear, since }, wait[부위] = { ready, until },
 *       supp = 면역억제제가 듣는 마지막 시각(분), suppFake = 가짜 약이 섞인 봉투
 * 이벤트: undying:surgery { part, kind, src, infect }, undying:graftFailed { part }, undying:mechBroke { part } */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const U = () => LU.undying;
  const st = () => LU.state.sys('undying');
  const now = () => LU.clock.now();
  const today = () => LU.state.core().day;
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const r3 = (x) => Math.round(x * 1000) / 1000;

  // 이식할 수 있는 부위와 병원 값(펜스, 물가 1). 암시장은 × RULE.blackMul
  const GRAFT = { heart: 25000000, lung: 18000000, liver: 15000000, kidney: 9000000, gut: 8000000, eye: 2500000 };
  // 기계 부품: 값, 박은 뒤 남는 바탕 손상
  const MECH = {
    knee: { price: 900000, base: 0.3 },
    spine: { price: 1800000, base: 0.35 },
    hand: { price: 600000, base: 0.35 },
    nerve: { price: 700000, base: 0.4 },
    ear: { price: 300000, base: 0.4 },
    eye: { price: 450000, base: 0.5 },
  };

  const RULE = {
    graftBase: { hospital: 0.08, black: 0.15 },
    blackMul: 0.3,
    registerFee: 30000, // 병원 이식 대기 등록(검사비)
    waitDays: [30, 120],
    readyDays: 7, // 장기가 나오면 이만큼 안에 와야 한다
    rejOnDays: 730, // 면역억제제를 먹으면 거부 반응이 차는 날수
    rejOffDays: 20, // 끊으면
    blackRotten: 0.25, // 암시장 장기가 상해 있을 확률(거부 반응 0.4에서 시작)
    blackInfect: 0.35, // 암시장 수술 뒤 감염
    blackScam: 0.1, // 사기: 장기는 안 바뀌고 신장이 비어 있다
    scamKidney: 0.5,
    hospitalInfect: 0.05,
    suppPrice: { hospital: 35000, black: 15000 }, // 14일치
    suppDays: 14,
    suppFake: 0.25, // 암시장 면역억제제가 가짜일 확률
    wearDays: 45, // 기계 부품이 다 닳는 날수
    serviceMul: 0.15, // 정비값 = 부품값 × 이만큼
    extra: 0.5, // 거부 반응·마모가 손상에 더하는 몫
    backroomHours: [21, 4], // 21시 ~ 다음 날 4시
    surgeryMinutes: { hospital: 480, black: 240, mech: 180, service: 60 },
  };

  const E = (stat, v) => (stat.indexOf('PerHour') > 0 || stat === 'mind.mood' ? { stat, add: v } : { stat, mul: v });
  LU.conditions.define({ id: 'immunoSupp', effects: [E('body.illness', 2.2), E('body.healRate', 0.8), E('mind.mood', -4)] });
  // 몸속 쇠붙이: 심각도 = 박은 부품 수 / 4
  LU.conditions.define({ id: 'mech', effects: [E('body.tirednessPerHour', 6), E('social.impression', 0.85), E('body.illness', 1.2)] });

  const parts = () => st().parts || (st().parts = {});
  const wait = () => st().wait || (st().wait = {});
  const suppOn = () => st().supp != null && st().supp > now();

  /** 그 부위 손상을 바탕값과 거부 반응·마모로 다시 맞춘다 */
  function refresh(p) {
    const s = st();
    const x = parts()[p];
    if (!x) return;
    const extra = x.kind === 'graft' ? x.rej : x.wear;
    s.dmg[p] = r3(Math.min(1, x.base + RULE.extra * extra * (1 - x.base)));
  }

  function syncConds() {
    const P = parts();
    const grafts = Object.keys(P).filter((p) => P[p].kind === 'graft').length;
    const mechs = Object.keys(P).filter((p) => P[p].kind === 'mech').length;
    if (grafts && suppOn()) LU.conditions.apply('immunoSupp', { severity: 1, src: 'undying' });
    else if (LU.conditions.has('immunoSupp')) LU.conditions.remove('immunoSupp');
    if (mechs) LU.conditions.apply('mech', { severity: clamp01(mechs / 4), src: 'undying' });
    else if (LU.conditions.has('mech')) LU.conditions.remove('mech');
    U().sync();
  }

  /* ---------- 값 ---------- */
  function graftPrice(p, src) {
    return LU.pay.price(GRAFT[p] * (src === 'black' ? RULE.blackMul : 1));
  }
  function mechPrice(p) {
    return LU.pay.price(MECH[p].price);
  }
  function servicePrice(p) {
    return LU.pay.price(MECH[p].price * RULE.serviceMul);
  }

  /** 고칠 만한 손상(금이 간 정도 넘게)인지 */
  const worth = (p) => (st().dmg[p] || 0) >= U().RULE.mild;

  /* ---------- 병원 이식 ---------- */
  /** 대기 등록. 검사하면서 병원 기록이 하나 는다 */
  function register(p) {
    const s = st();
    if (!GRAFT[p] || wait()[p] || !s.undying) return null;
    const days = Math.round(RULE.waitDays[0] + (RULE.waitDays[1] - RULE.waitDays[0]) * LU.rng.random());
    wait()[p] = { ready: today() + days, until: today() + days + RULE.readyDays, told: false };
    s.records += 1;
    return days;
  }

  /** 수술. src: hospital | black. 결과 { ok, scam?, rotten?, infect? } */
  function transplant(p, src) {
    const s = st();
    if (!GRAFT[p]) return null;
    const out = { ok: true };
    if (src === 'black' && LU.rng.random() < RULE.blackScam) {
      // 장기는 그대로고 신장 하나가 비어 있다
      out.ok = false;
      out.scam = true;
      const before = s.dmg.kidney || 0;
      s.dmg.kidney = r3(Math.min(1, before + RULE.scamKidney));
      if (parts().kidney) parts().kidney.base = r3(Math.min(1, parts().kidney.base + (s.dmg.kidney - before)));
    } else {
      const rotten = src === 'black' && LU.rng.random() < RULE.blackRotten;
      parts()[p] = { kind: 'graft', src, base: RULE.graftBase[src], rej: rotten ? 0.4 : 0, since: today() };
      out.rotten = rotten;
      refresh(p);
    }
    out.infect = LU.rng.random() < (src === 'black' ? RULE.blackInfect : RULE.hospitalInfect);
    if (src === 'hospital') {
      delete wait()[p];
      s.records += 1;
    }
    syncConds();
    LU.events.emit('undying:surgery', { part: p, kind: 'graft', src, infect: out.infect, scam: !!out.scam });
    return out;
  }

  /* ---------- 기계 부품 ---------- */
  function implant(p) {
    if (!MECH[p]) return null;
    const out = { ok: true, infect: LU.rng.random() < RULE.blackInfect };
    parts()[p] = { kind: 'mech', src: 'shop', base: Math.max(MECH[p].base, 0), wear: 0, since: today() };
    refresh(p);
    syncConds();
    LU.events.emit('undying:surgery', { part: p, kind: 'mech', src: 'black', infect: out.infect });
    return out;
  }

  function service(p) {
    const x = parts()[p];
    if (!x || x.kind !== 'mech') return false;
    x.wear = 0;
    refresh(p);
    syncConds();
    return true;
  }

  /* ---------- 면역억제제 ---------- */
  /** 14일치를 산다(먹는 것은 저절로). 암시장 약은 가짜일 수 있다: 그 14일은 듣지 않는다 */
  function buySupp(src) {
    const s = st();
    const fake = src === 'black' && LU.rng.random() < RULE.suppFake;
    const start = Math.max(now(), s.supp || 0);
    if (fake) {
      // 가짜 봉투: 기한은 늘지 않는다. 산 사람은 모른다
      s.suppFake = (s.suppFake || 0) + 1;
    } else s.supp = start + RULE.suppDays * DAY;
    syncConds();
    return !fake;
  }

  /* ---------- 정산 (body 단계, undying.js 다음) ---------- */
  LU.settle.on('body', (ctx) => {
    const s = st();
    if (!s || !s.undying) return;
    const V = typeof State !== 'undefined' ? State.variables : null;
    if (V && V.statFreeze === true) return;
    const T = now();
    const span = ctx.days * DAY;
    // 이번 정산 동안 면역억제제가 든 몫
    const covered = s.supp == null ? 0 : clamp01((s.supp - (T - span)) / span);
    for (const p of Object.keys(parts())) {
      const x = parts()[p];
      if (x.kind === 'graft') {
        x.rej = r3(Math.min(1, x.rej + ctx.days * (covered / RULE.rejOnDays + (1 - covered) / RULE.rejOffDays)));
        if (x.rej >= 1) {
          delete parts()[p];
          s.dmg[p] = 1;
          ctx.report('undying.report.graftFailed', { part: LU.t('undying.part.' + p) }, 'warn');
          LU.events.emit('undying:graftFailed', { part: p });
          LU.events.emit('undying:surgery', { part: p, kind: 'rot', src: x.src, infect: true });
          continue;
        }
        if (covered < 1 && x.rej >= 0.5) ctx.report('undying.report.rejecting', { part: LU.t('undying.part.' + p), pct: Math.round(x.rej * 100) }, 'warn');
      } else {
        x.wear = r3(Math.min(1, x.wear + ctx.days / RULE.wearDays));
        if (x.wear >= 1) {
          delete parts()[p];
          s.dmg[p] = 1;
          ctx.report('undying.report.mechBroke', { part: LU.t('undying.part.' + p) }, 'warn');
          LU.events.emit('undying:mechBroke', { part: p });
          LU.events.emit('undying:surgery', { part: p, kind: 'break', src: 'black', infect: true });
          continue;
        }
        if (x.wear >= 0.7) ctx.report('undying.report.mechWorn', { part: LU.t('undying.part.' + p), pct: Math.round(x.wear * 100) }, 'warn');
      }
      refresh(p);
    }
    // 병원 이식 대기
    const d = today();
    for (const p of Object.keys(wait())) {
      const w = wait()[p];
      if (d > w.until) {
        delete wait()[p];
        ctx.report('undying.report.waitLost', { part: LU.t('undying.part.' + p) }, 'warn');
      } else if (d >= w.ready && !w.told) {
        w.told = true;
        ctx.report('undying.report.organReady', { part: LU.t('undying.part.' + p), days: w.until - d + 1 }, 'warn');
      }
    }
    if (Object.keys(parts()).some((p) => parts()[p].kind === 'graft') && !suppOn()) ctx.report('undying.report.noSupp', null, 'warn');
    syncConds();
  });

  /* ---------- 화면 ---------- */
  U().partTag = (p, esc) => {
    const x = parts()[p];
    const w = wait()[p];
    let t = '';
    if (x) t = LU.t(x.kind === 'graft' ? 'undying.tag.graft.' + x.src : 'undying.tag.mech', { pct: Math.round((x.kind === 'graft' ? x.rej : x.wear) * 100) });
    else if (w) t = LU.t(today() >= w.ready ? 'undying.tag.ready' : 'undying.tag.waiting', { days: Math.max(0, (today() >= w.ready ? w.until : w.ready) - today()) });
    return t ? ' <span class="lu-warn">' + esc(t) + '</span>' : '';
  };
  /** 고친 부위는 망가진 설명 대신 고친 자리 설명 */
  U().partText = (p) => {
    const x = parts()[p];
    if (!x) return null;
    return LU.t(x.kind === 'graft' ? 'undying.fixText.graft.' + x.src : 'undying.fixText.mech.' + p);
  };
  U().panelExtra = (esc) => {
    const s = st();
    const grafts = Object.keys(parts()).filter((p) => parts()[p].kind === 'graft');
    if (!grafts.length) return '';
    if (suppOn()) return '<p class="lu-muted">' + esc(LU.t('undying.suppLeft', { days: Math.max(1, Math.ceil((s.supp - now()) / DAY)) })) + '</p>';
    return '<p class="lu-warn">' + esc(LU.t('undying.suppNone')) + '</p>';
  };

  Object.assign(LU.undying, {
    GRAFT, MECH, REPAIR: RULE,
    graftPrice, mechPrice, servicePrice, worth, register, transplant, implant, service, buySupp, suppOn, refreshPart: refresh, syncRepair: syncConds,
  });
})(globalThis.LU);
