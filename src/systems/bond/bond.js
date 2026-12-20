/* 빚 노동 계약(사이버펑크 네 번째 묶음 35).
 *
 * 오르카 해운이 빚을 대신 갚아 주고 그 값을 화물선 노동으로 받아 간다.
 * 사무실 건물 로비(Office Lobby, 평일 9~18시) "오르카 해운 채무 인수 상담" 펼침. 졸업·자퇴 뒤, 빚(debt:tally 질의 total)이 £2,000 × 물가를 넘어야.
 *   선불금 = min(빚, £30,000 × 물가)을 받고(LU.pay.income why bond) 계약 빚은 선불금 × 1.3. 상태 bondBound(기분 −3·채용 −0.1).
 *   21~35일마다 배가 뜬다(s.call). 그날부터 3일 안에 메르 거리(평소 갈래 확인 Docks)에서 오르카 화물선에 오른다:
 *     14일 바다(원본 <<pass>>, 숨은 상태 atSea: 배고픔·목마름 0.25배, 스트레스·피로 안 쌓임, 일터·학교는 빠짐, 돌아오면 LU.bond.back()이 피로를 비움).
 *     항해마다 남은 빚에 이자 3%가 먼저 붙고, 품삯 £2,000 − 침상·밥 £400 − 장비 대여 £200을 빚에서 깎는다(× 물가). 10%는 선장이 품삯을 반만 쳐 줌.
 *     30% 다침 body:hurt { src: sea }, 4% 동료가 바다에 빠져 죽음(원본 트라우마 +80, 신문), 항해마다 원본 트라우마 +15.
 *   배를 놓치면 위약금 £500 × 물가가 빚에 붙고, 두 번째부터 오르카 사람이 찾아와 때림 city:assaulted { why: bond },
 *   세 번이면 오르카가 남은 빚 전부로 소송(corp:sued { creditor: corp_orca })하고 계약이 끝남(bond:sued).
 *   빚이 0 밑이면 끝(bond:free). 로비에서 남은 빚을 한 번에 내면 끝나지만, 항해 세 번 전이면 £2,000 × 물가를 더 냄.
 * 계약 빚은 파산으로 지워지지 않는다(debt:tally에 안 넣음, 사채처럼).
 * 이름을 바꾸면 50%로 오르카가 놓치고(계약이 사라짐), 아니면 새 이름까지 찾아와 corp:crossed { corp: orca, heat: 20 }.
 * 연구소 안에서는 배가 오지 않는다. 자기 씨앗 s.rng(시험은 LU.bond.rand). */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const has = (id) => LU.conditions.has(id);
  const A = (stat, add) => ({ stat, add });
  const M = (stat, mul) => ({ stat, mul });

  const RULE = {
    minDebt: 200000,
    maxAdvance: 3000000,
    markup: 1.3,
    voyage: { days: 14, pay: 200000, board: 40000, gear: 20000, interest: 0.03, cut: 0.1, hurt: 0.3, kinds: ['bruise', 'sprain', 'cut', 'fracture'], lost: 0.04, lostTrauma: 80, trauma: 15 },
    call: { gap: [21, 35], window: 3, first: [3, 7] },
    miss: { fee: 50000, beat: 2, sue: 3, kinds: ['bruise', 'bruise', 'fracture'] },
    early: { voyages: 3, fee: 200000 },
    lose: 0.5,
    heat: 20,
  };

  LU.conditions.define({ id: 'bondBound', effects: [A('mind.mood', -3), A('career.hire', -0.1)] });
  LU.conditions.define({ id: 'atSea', hidden: true, effects: [M('body.labour', 0.3), M('need.hungerRate', 0.25), M('need.thirstRate', 0.25), A('mind.stressPerHour', -20), A('body.tirednessPerHour', -200)] });

  const st = () => LU.state.sys('bond');
  const today = () => LU.state.core().day;
  const vars = (V) => V || (typeof State !== 'undefined' ? State.variables : null);
  const r100 = (x) => Math.round(x / 100) * 100;
  const lvl = (p) => r100(p * LU.pay.level());

  function rand() {
    if (LU.bond && LU.bond.rand) return LU.bond.rand();
    const s = st();
    if (!s) return LU.rng.random();
    if (s.rng == null) s.rng = (LU.state.core().rng ^ 0x0bd0a11c) >>> 0;
    return LU.rng._next(s);
  }
  const randInt = (a, b) => a + Math.floor(rand() * (b - a + 1));

  function fresh() {
    return { rng: null, on: false, debt: 0, advance: 0, voyages: 0, missed: 0, call: null, sea: null, total: 0, log: [] };
  }

  const adult = () => has('graduate') || has('dropout');
  function owed() {
    const q = { claims: [], cash: 0, bank: 0, car: 0 };
    LU.events.emit('debt:tally', q);
    return q.claims.reduce((a, c) => a + (c.amount || 0), 0);
  }
  function offer() {
    return Math.min(r100(owed()), lvl(RULE.maxAdvance));
  }

  function signBlocked() {
    const s = st();
    if (!s) return 'bond.why.none';
    if (s.on) return 'bond.why.have';
    if (!adult()) return 'bond.why.student';
    if (owed() < lvl(RULE.minDebt)) return 'bond.why.debt';
    return null;
  }

  function sync() {
    const s = st();
    if (!s) return;
    if (s.on) LU.conditions.apply('bondBound', { severity: 1, src: 'bond' });
    else if (has('bondBound')) LU.conditions.remove('bondBound');
    if (s.sea != null && LU.clock.now() >= s.sea) s.sea = null;
  }

  /** 계약 → { advance, debt } | null */
  function sign(V) {
    const s = st();
    V = vars(V);
    if (signBlocked()) return null;
    const adv = offer();
    s.on = true;
    s.advance = adv;
    s.debt = r100(adv * RULE.markup);
    s.voyages = 0;
    s.missed = 0;
    s.call = today() + randInt(RULE.call.first[0], RULE.call.first[1]);
    LU.pay.income(adv, V, 'bond');
    sync();
    LU.events.emit('bond:signed', { advance: adv, debt: s.debt });
    return { advance: adv, debt: s.debt };
  }

  function end(why) {
    const s = st();
    s.on = false;
    s.call = null;
    s.debt = 0;
    sync();
    LU.events.emit('bond:ended', { why });
  }

  /** 지금 배에 오를 수 있나(배가 뜨는 날부터 3일) */
  const boarding = () => {
    const s = st();
    return !!(s && s.on && s.call != null && today() >= s.call && today() < s.call + RULE.call.window);
  };

  function boardBlocked() {
    const s = st();
    if (!s || !s.on) return 'bond.why.none';
    if (s.sea != null) return 'bond.why.atSea';
    if (!boarding()) return 'bond.why.noShip';
    return null;
  }

  /** 화물선에 오른다: 결과를 정하고 14일 숨은 상태를 건다. 시간은 동작의 <<pass>>가 흘린다 */
  function board(V) {
    const s = st();
    V = vars(V);
    if (boardBlocked()) return null;
    const R = RULE.voyage;
    s.sea = LU.clock.now() + R.days * DAY;
    LU.conditions.apply('atSea', { severity: 1, src: 'bond', until: s.sea });
    const interest = r100(s.debt * R.interest);
    const cut = rand() < R.cut;
    const pay = lvl(R.pay * (cut ? 0.5 : 1));
    const minus = lvl(R.board) + lvl(R.gear);
    const out = { interest, pay, minus, cut, hurt: false, lost: false, free: false };
    s.debt = Math.max(0, s.debt + interest - (pay - minus));
    s.voyages += 1;
    s.total += 1;
    s.call = today() + R.days + randInt(RULE.call.gap[0], RULE.call.gap[1]);
    if (V && V.statFreeze !== true) LU.game.add('trauma', R.trauma, V);
    if (rand() < R.hurt) {
      out.hurt = true;
      LU.events.emit('body:hurt', { kinds: [R.kinds[Math.floor(rand() * R.kinds.length)]], src: 'sea' });
    }
    if (rand() < R.lost) {
      out.lost = true;
      if (V && V.statFreeze !== true) LU.game.add('trauma', R.lostTrauma, V);
      LU.events.emit('news:item', { key: 'news.bond.lost', vars: {}, w: 1 });
      LU.events.emit('bond:lost', {});
    }
    out.debt = s.debt;
    LU.events.emit('bond:voyage', { pay, debt: s.debt });
    if (s.debt <= 0) {
      out.free = true;
      end('free');
      LU.events.emit('bond:free', {});
    }
    sync();
    return out;
  }
  /** 바다에서 돌아옴: 원본 <<pass>>가 올린 피로를 비운다(atSea는 기한에 저절로 풀린다) */
  function back(V) {
    const VV = vars(V);
    if (VV && VV.statFreeze !== true) LU.game.add('tiredness', -2000, VV);
  }

  function buyoutPrice() {
    const s = st();
    if (!s || !s.on) return 0;
    return s.debt + (s.voyages < RULE.early.voyages ? lvl(RULE.early.fee) : 0);
  }
  function buyout(V) {
    const s = st();
    V = vars(V);
    if (!s || !s.on || s.sea != null) return null;
    const p = buyoutPrice();
    if (!LU.pay.charge(p, V, 'bond')) return null;
    end('buyout');
    return { price: p };
  }

  LU.registerSystem({ id: 'bond', init: fresh });

  // 배를 놓쳤는지
  LU.settle.on('npc', (ctx) => {
    const s = st();
    if (!s || !s.on) return;
    if (has('inLab')) {
      if (s.call != null && s.call < today()) s.call = today() + 1;
      return;
    }
    let n = 0;
    while (s.on && s.call != null && s.sea == null && today() >= s.call + RULE.call.window && n < 20) {
      n += 1;
      s.missed += 1;
      s.debt += lvl(RULE.miss.fee);
      s.call += RULE.call.window + randInt(RULE.call.gap[0], RULE.call.gap[1]);
      LU.events.emit('bond:missed', { missed: s.missed });
      if (s.missed >= RULE.miss.sue) {
        LU.events.emit('corp:sued', { creditor: 'corp_orca', amount: s.debt });
        LU.events.emit('bond:sued', { amount: s.debt });
        ctx.report('bond.report.sued', { amount: LU.game.money(s.debt) }, 'bad');
        end('sued');
        break;
      }
      if (s.missed >= RULE.miss.beat) {
        LU.events.emit('city:assaulted', { kinds: RULE.miss.kinds, why: 'bond' });
        ctx.report('bond.report.beaten', { fee: LU.game.money(lvl(RULE.miss.fee)) }, 'bad');
      } else ctx.report('bond.report.missed', { fee: LU.game.money(lvl(RULE.miss.fee)) }, 'warn');
    }
    if (s.on && boarding() && s.notified !== s.call) {
      s.notified = s.call;
      ctx.report('bond.report.call', { days: s.call + RULE.call.window - today() }, 'warn');
    }
    sync();
  });

  const safe = (f) => (e) => {
    try {
      if (st()) f(e || {});
    } catch (err) {
      console.error('[LU] 빚 노동 계약 처리 실패', err);
    }
  };
  LU.events.on('passage:end', safe(() => sync()));
  LU.events.on('identity:changed', safe(() => {
    const s = st();
    if (!s.on) return;
    if (rand() < RULE.lose) end('identity');
    else LU.events.emit('corp:crossed', { corp: 'orca', heat: RULE.heat });
  }));

  LU.bond = { RULE, owed, offer, sign, signBlocked, board, boardBlocked, boarding, back, buyout, buyoutPrice, sync, rand: null };
})(globalThis.LU);
