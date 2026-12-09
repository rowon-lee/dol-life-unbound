/* 친구 관계 깊이(같은 사람 시스템, 정산 npc 단계 · npc.js 다음): 친구의 부탁, 일자리 소개, 보증, 같이 마시는 술, 비밀과 배신.
 *
 *   친구의 부탁(need)  친밀도 30 넘는 사람에게 일이 생긴다: 말로 들어 줄 일(잘림·이별·잠 못 드는 밤)은 집에서 전화로 1시간,
 *                     가서 할 일(이사·병원·부모상)은 집에서 나가 4시간(피로 +300). 이틀 안에 안 하면 친밀도 −15, 실망 letdown +1.
 *                     들어 주면 친밀도 +10~14, 신세 favor +1(돈 빌리기·소개가 잘 된다).
 *   일자리 소개        직업이 있고 친밀도 45 넘는 사람에게 30일에 한 번. 붙으면 숨은 상태 referred 14일(career.hire +0.2).
 *   보증              친밀도 40 넘는 사람이 대출 보증을 부탁한다(성격 ask 배수). 서 주면 90~180일 뒤 만기에 성격만큼 떼먹는다
 *                     (중독자 70%, 욕심 50%, 떠났거나 죽었으면 85%). 떼먹으면 대부업체가 보증인에게 민사 소송 social:sued { creditor: guarantee }.
 *   같이 술           술집에서 둘 다 내가 산다. 원본 취기 +180(세 잔, 술 시스템이 센다), 친밀도가 밥보다 많이 오른다.
 *   비밀과 배신        친밀도 60 넘는 사람과 제대로 이야기하거나 같이 마시면 지금의 비밀(조직·수배·한탕·술·도박·사채)을 안다(knows).
 *                     그 사람이 −15 밑으로 돌아서면 날마다 3%(입이 가벼우면 3배, 원한이 많으면 2배, 의리 있으면 0)로 털어놓는다:
 *                     조직·수배·한탕은 경찰에 social:tipoff { what, heat }(경찰 주목), 나머지는 뒷말 rumor 21일.
 * 저장(사람마다): need { k, until }, letdown, favor, knows[], guarAsk { amount, until }, guar { amount, due }, refDay.
 * 난수는 자기 씨앗 s.fr.rng. 받는 것: 없음(상태만 읽는다). 보내는 것: social:helped, social:letdown, social:sued, social:tipoff, social:betrayed, social:referred. */
(function (LU) {
  'use strict';
  const S = LU.social;
  const N = LU.npc;
  const DAY = 1440;
  const st = () => LU.state.sys('social');
  const today = () => LU.state.core().day;
  const now = () => LU.clock.now();
  const money = (p) => LU.game.money(p);
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const chance = (p, days) => 1 - Math.pow(1 - Math.min(1, Math.max(0, p)), days);
  /** 친구 일의 난수: 저장된 자기 씨앗(s.fr.rng)으로 굴린다(다른 시스템의 난수 순서를 건드리지 않는다). 시험은 LU.friends.rand로 바꾼다 */
  function rand() {
    if (LU.friends && LU.friends.rand) return LU.friends.rand();
    const s = st();
    if (!s.fr) s.fr = { rng: null };
    if (s.fr.rng == null) s.fr.rng = (LU.state.core().rng ^ 0x5bd1e995) >>> 0;
    return LU.rng._next(s.fr);
  }

  const RULE = {
    need: {
      bond: 30, odds: 0.012, sickOdds: 0.08, days: 2, letdown: -15,
      talk: { kinds: ['fired', 'breakup', 'night'], minutes: 60, gain: 10, stress: 100 },
      go: { kinds: ['moving', 'sick', 'funeral'], minutes: 240, gain: 14, tired: 300 },
    },
    refer: { bond: 45, every: 30, days: 14, favor: 0.15 },
    guar: {
      bond: 40, odds: 0.0015, amount: [200000, 800000], term: [90, 180], days: 5, sign: 10, refuse: -10, broke: -40, kept: 5,
      fail: { addict: 0.7, greedy: 0.5, fickle: 0.35, bitter: 0.3, gossip: 0.25, cold: 0.2, warm: 0.1, loyal: 0.05 }, gone: 0.85,
    },
    drink: { price: 1200, drunk: 180, minutes: 90, gain: 8, place: 'Pub' }, // 취기는 마시는 90분 동안 깨는 만큼 더 올려 세 잔으로 셈
    secret: {
      learn: 60, spill: -15, odds: 0.03, heat: 20, rumor: 21,
      mul: { gossip: 3, bitter: 2, loyal: 0 },
      kinds: { crew: ['crewMember'], wanted: ['policeWanted', 'wanted'], heist: ['hotMoney', 'heistBlood'], drink: ['alcDep'], gamble: ['gambleDep'], shark: ['sharkDebt'] },
      police: ['crew', 'wanted', 'heist'],
    },
  };

  LU.conditions.define({ id: 'referred', hidden: true, effects: [{ stat: 'career.hire', add: 0.2 }] });

  /** 지금 가진 비밀 */
  function secrets() {
    const out = [];
    for (const k of Object.keys(RULE.secret.kinds)) if (RULE.secret.kinds[k].some((id) => LU.conditions.has(id))) out.push(k);
    return out;
  }
  /** 가까운 사람이 지금의 비밀을 안다(force: 술김에 친밀도와 상관없이) */
  function learn(p, force) {
    if (!p || !S.alive(p) || (!force && p.bond < RULE.secret.learn)) return;
    const k = secrets();
    if (!k.length) return;
    const have = p.knows || [];
    p.knows = have.concat(k.filter((x) => have.indexOf(x) < 0));
  }
  // 제대로 연락하면(이야기·밥·전화) 가까운 사람은 비밀을 알게 된다
  const contact0 = S.contact;
  S.contact = function (p, half) {
    contact0(p, half);
    if (p && !half) learn(p);
  };

  /* ---------- 부탁 ---------- */
  function helpRows() {
    const s = st();
    const out = [];
    for (const p of s.people) {
      if (!S.alive(p) || !p.need || p.need.until < today()) continue;
      const go = RULE.need.go.kinds.indexOf(p.need.k) >= 0;
      const a = { id: 'frHelp', arg: p.id, minutes: go ? RULE.need.go.minutes : RULE.need.talk.minutes, label: 'fr.act.help.' + p.need.k, vars: { name: S.name(p) } };
      if (!go && LU.conditions.has('noPhone')) a.disabled = 'soc.noPhone';
      out.push(a);
    }
    return out;
  }
  function help(p, V) {
    if (!p || !p.need || p.need.until < today()) return null;
    const k = p.need.k;
    const go = RULE.need.go.kinds.indexOf(k) >= 0;
    if (!go && LU.conditions.has('noPhone')) return null;
    const R = go ? RULE.need.go : RULE.need.talk;
    p.need = null;
    p.favor = (p.favor || 0) + 1;
    S.shift(p, R.gain * S.trait(p).gain);
    S.contact(p);
    if (go) LU.game.add('tiredness', R.tired, V);
    else LU.game.add('stress', R.stress, V); // 남의 이야기를 밤새 들으면 내 스트레스도 오른다
    LU.events.emit('social:helped', {});
    return { key: 'fr.done.help.' + k, vars: { name: S.name(p) } };
  }

  /* ---------- 소개 ---------- */
  function canRefer(p) {
    return S.alive(p) && !!p.job && p.bond >= RULE.refer.bond && p.rel !== 'ex' && p.rel !== 'child' && (p.refDay == null || today() - p.refDay >= RULE.refer.every);
  }
  function refer(p) {
    if (!canRefer(p)) return null;
    p.refDay = today();
    const yes = clamp01((p.bond - 40) / 60 + RULE.refer.favor * (p.favor || 0));
    if (rand() >= yes) {
      S.shift(p, -3);
      return { key: 'fr.done.referNo', vars: { name: S.name(p) } };
    }
    if (p.favor) p.favor--;
    LU.conditions.apply('referred', { severity: 1, until: now() + RULE.refer.days * DAY, src: 'social' });
    LU.events.emit('social:referred', { field: p.job });
    return { key: 'fr.done.refer', vars: { name: S.name(p), field: LU.t('field.' + p.job), days: RULE.refer.days } };
  }

  /* ---------- 보증 ---------- */
  function sign(p) {
    if (!p || !p.guarAsk || p.guarAsk.until < today() || p.guar) return null;
    const G = RULE.guar;
    const term = G.term[0] + Math.floor(rand() * (G.term[1] - G.term[0] + 1));
    p.guar = { amount: p.guarAsk.amount, due: today() + term };
    p.guarAsk = null;
    S.shift(p, G.sign);
    return { key: 'fr.done.sign', vars: { name: S.name(p), price: money(p.guar.amount), days: term } };
  }
  function refuseGuar(p) {
    if (!p || !p.guarAsk) return null;
    p.guarAsk = null;
    S.shift(p, RULE.guar.refuse);
    return { key: 'fr.done.refuseGuar', vars: { name: S.name(p) } };
  }
  /** 만기: 떼먹으면 보증인에게 소송 */
  function settleGuar(s, p, ctx) {
    const G = RULE.guar;
    const fail = p.gone ? G.gone : G.fail[p.t] != null ? G.fail[p.t] : 0.2;
    const amount = p.guar.amount;
    p.guar = null;
    if (rand() < fail) {
      S.shift(p, G.broke);
      ctx.report(p.gone ? 'fr.report.guarGone' : 'fr.report.guarBroke', { name: S.name(p), price: money(amount) }, 'bad');
      LU.events.emit('social:sued', { creditor: 'guarantee', amount });
      LU.events.emit('social:betrayed', {});
    } else {
      S.shift(p, G.kept);
      ctx.report('fr.report.guarKept', { name: S.name(p), price: money(amount) });
    }
  }

  /* ---------- 같이 술 ---------- */
  function drink(p, V) {
    const D = RULE.drink;
    const price = LU.pay.price(D.price * 2);
    if (!LU.pay.charge(price, V, 'social')) return null;
    LU.game.add('drunk', D.drunk + D.minutes, V);
    p.talks = p.talkDay === today() ? p.talks || 0 : 0;
    p.talkDay = today();
    const gain = (D.gain + 6 * rand()) * S.trait(p).gain * LU.mod.value('social.impression', 1) * (1 - Math.max(0, p.bond) / 120) / (1 + p.talks);
    p.talks++;
    S.shift(p, gain);
    S.contact(p);
    // 술김에 털어놓는다: 친구면 다 안다
    const told = secrets().length && p.bond >= 30;
    if (told) learn(p, true);
    return { key: told ? 'fr.done.drinkTold' : 'fr.done.drink', vars: { name: S.name(p), price: money(price) } };
  }

  /** 펼친 사람 줄(사람 동작이 그 사람 줄 아래에 붙인다) */
  function personRows(p, passage, V) {
    const out = [];
    const vars = { name: S.name(p) };
    if (passage === RULE.drink.place && p.rel !== 'child' && p.rel !== 'parent') {
      const price = LU.pay.price(RULE.drink.price * 2);
      out.push({ id: 'frDrink', arg: p.id, minutes: RULE.drink.minutes, label: 'fr.act.drink', vars: Object.assign({ price: money(price) }, vars), disabled: LU.pay.canPay(price, V) ? null : 'econ.notEnough' });
    }
    if (p.job && p.bond >= RULE.refer.bond && p.rel !== 'ex' && p.rel !== 'child') {
      const a = { id: 'frRefer', arg: p.id, minutes: 15, label: 'fr.act.refer', vars: Object.assign({ field: LU.t('field.' + p.job) }, vars) };
      if (!canRefer(p)) a.disabled = 'fr.why.referred';
      out.push(a);
    }
    if (p.guarAsk && p.guarAsk.until >= today()) {
      out.push({ id: 'frSign', arg: p.id, minutes: 30, label: 'fr.act.sign', vars: Object.assign({ price: money(p.guarAsk.amount) }, vars) });
      out.push({ id: 'frRefuseGuar', arg: p.id, minutes: 5, label: 'fr.act.refuseGuar', vars });
    }
    return out;
  }

  LU.actions.register({
    ids: ['frHelp', 'frRefer', 'frSign', 'frRefuseGuar', 'frDrink'],
    available(passage, V) {
      if (!st() || !LU.actions.decent(V) || LU.conditions.has('inLab')) return [];
      return LU.actions.isHome(passage) ? helpRows() : [];
    },
    run(id, arg, V, nowI) {
      const p = S.byId(arg);
      if (!p || !S.alive(p)) return null;
      if (id === 'frHelp') return help(p, V);
      // 여기부터는 만나서 하는 일: 그 사람이 지금 여기 있어야 한다
      const here = LU.actions.passage();
      if (here != null && N.where(p, nowI) !== here) return null;
      if (id === 'frRefer') return refer(p);
      if (id === 'frSign') return sign(p);
      if (id === 'frRefuseGuar') return refuseGuar(p);
      if (id === 'frDrink') return here === RULE.drink.place || here == null ? drink(p, V) : null;
      return null;
    },
  });

  /* ---------- 정산 (npc 단계, npc.js 다음) ---------- */
  LU.settle.on('npc', (ctx) => {
    const s = st();
    const d = today();
    const days = ctx.days;
    for (const p of s.people) {
      if (p.guar && d >= p.guar.due) settleGuar(s, p, ctx);
      if (p.gone) continue;
      const young = N.minor(p);
      // 부탁을 못 들어줬다
      if (p.need && p.need.until < d) {
        const k = p.need.k;
        p.need = null;
        p.letdown = (p.letdown || 0) + 1;
        S.shift(p, RULE.need.letdown);
        ctx.report('fr.report.letdown.' + k, { name: S.name(p) }, 'warn');
        LU.events.emit('social:letdown', {});
      }
      if (p.guarAsk && p.guarAsk.until < d) p.guarAsk = null;
      if (young || p.rel === 'child') continue;
      // 새 부탁
      if (!p.need && p.bond >= RULE.need.bond) {
        const sick = p.sick > 0;
        if (rand() < chance(sick ? RULE.need.sickOdds : RULE.need.odds, days)) {
          let k;
          if (sick) k = 'sick';
          else if (!p.job && p.src !== 'orphanage' && rand() < 0.5) k = 'fired';
          else {
            const pool = ['breakup', 'night', 'moving', 'funeral'];
            k = pool[Math.floor(rand() * pool.length)];
          }
          p.need = { k, until: d + RULE.need.days };
          ctx.report('fr.report.need.' + k, { name: S.name(p), days: RULE.need.days }, 'warn');
        }
      }
      // 보증 부탁
      if (!p.guar && !p.guarAsk && p.bond >= RULE.guar.bond && p.rel !== 'parent' && rand() < chance(RULE.guar.odds * S.trait(p).ask, days)) {
        const [a, b] = RULE.guar.amount;
        p.guarAsk = { amount: LU.pay.price(Math.round((a + (b - a) * rand()) / 10000) * 10000), until: d + RULE.guar.days };
        ctx.report('fr.report.guarAsk', { name: S.name(p), price: money(p.guarAsk.amount), days: RULE.guar.days }, 'warn');
      }
      // 비밀을 아는 사람이 돌아섰다
      if (p.knows && p.knows.length && p.bond <= RULE.secret.spill) {
        const mul = RULE.secret.mul[p.t] != null ? RULE.secret.mul[p.t] : 1;
        if (mul > 0 && rand() < chance(RULE.secret.odds * mul, days)) {
          const what = p.knows[Math.floor(rand() * p.knows.length)];
          p.knows = p.knows.filter((x) => x !== what);
          if (RULE.secret.police.indexOf(what) >= 0) LU.events.emit('social:tipoff', { what, heat: RULE.secret.heat });
          else LU.conditions.apply('rumor', { severity: 1, until: now() + RULE.secret.rumor * DAY, src: 'social' });
          ctx.report('fr.report.spill.' + what, { name: S.name(p) }, 'bad');
          LU.events.emit('social:betrayed', {});
        }
      }
    }
  });

  /** 사람 칸 한 줄에 덧붙일 말 */
  function status(p) {
    const out = [];
    const d = today();
    if (p.need && p.need.until >= d) out.push(LU.t('fr.st.need.' + p.need.k, { days: p.need.until - d }));
    if (p.guarAsk && p.guarAsk.until >= d) out.push(LU.t('fr.st.guarAsk', { price: money(p.guarAsk.amount) }));
    if (p.guar) out.push(LU.t('fr.st.guar', { price: money(p.guar.amount), days: Math.max(0, p.guar.due - d) }));
    if (p.knows && p.knows.length) out.push(LU.t(p.bond <= RULE.secret.spill ? 'fr.st.knowsCold' : 'fr.st.knows'));
    if (p.letdown) out.push(LU.t('fr.st.letdown', { n: p.letdown }));
    return out;
  }

  LU.friends = { RULE, secrets, learn, help, refer, canRefer, sign, refuseGuar, drink, personRows, status, rand: null };
})(globalThis.LU);
