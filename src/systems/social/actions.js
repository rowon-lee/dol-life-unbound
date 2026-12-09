/* 사람 동작: 만나서 하는 일, 집에서 연락하기, 시청에서 생부모 찾기.
 *   어디서든(평소 갈래인 원본 장소) 그 시각에 거기 있는 아는 사람 → 누르면 할 일이 펼쳐진다.
 *     이야기하기, 같이 밥 먹기(카페·술집, 내가 산다), 돈 빌려 달라고 하기, 빌린 돈 갚기, 부탁받은 돈 빌려주기·거절하기,
 *     사귀자고 하기, 청혼하기(학교를 떠난 뒤), 헤어지기·이혼하기, 바람 용서하기.
 *   쉬는 곳(HANG)  낯선 사람에게 말 걸기(하루 세 번). 대개 무시당한다.
 *   방(Bedroom)    연락하기: 답이 없는 일이 많다. 열여덟 살 밑의 아이와 시간 보내기(하루 한 번).
 *   시청(Town Hall) 출생 기록 열람 신청(한 번).
 * 돈은 LU.pay로만 주고받는다. 결과는 친밀도와 이벤트로만 남긴다. */
(function (LU) {
  'use strict';
  const S = LU.social;
  const N = LU.npc;
  const DATA = LU.peopleData;
  const R = S.REL;

  const st = () => LU.state.sys('social');
  const today = () => LU.state.core().day;
  const money = (p) => LU.game.money(p);
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const FOOD = ['Ocean Breeze', 'Pub'];
  const MEAL = { price: 1400, food: { hunger: 1200, thirst: 400 } }; // 한 사람 몫(펜스). 둘 다 내가 낸다
  const STRANGERS_PER_DAY = 3;
  const browse = { person: null, phone: false }; // 펼친 목록(저장 안 함)

  const imp = () => LU.mod.value('social.impression', 1);
  const leftSchool = () => LU.conditions.has('graduate') || LU.conditions.has('dropout');
  const freeForLove = (p) => !p.rel && !S.partner() && p.src !== 'family';

  // 동작을 붙일 원본 장소: 직업 데이터의 근무지(평소 갈래 확인 링크 포함) + 모드 근무지
  const requires = {};
  if (LU.careerData) for (const k of Object.keys(LU.careerData.EXITS)) requires[k] = LU.careerData.EXITS[k];
  requires['Town Hall'] = 'Cliff Street';
  const meetPlace = (passage) => passage in requires || /^LU /.test(passage);

  function talkToday(p) {
    if (p.talkDay !== today()) {
      p.talkDay = today();
      p.talks = 0;
    }
  }

  /** 무시할 확률 */
  function ignoreChance(p) {
    let x = 0.35 - p.bond / 150 + S.trait(p).ignore - (imp() - 1);
    if (p.rel === 'partner' || p.rel === 'spouse') x -= 0.25;
    if (p.rel === 'ex') x += 0.3;
    return Math.max(0.03, Math.min(0.9, x));
  }

  /** 펼친 사람 한 명의 할 일 */
  function personRows(p, passage, V) {
    const out = [];
    const vars = { name: S.name(p) };
    const pre = { arg: p.id, vars };
    const row = (id, minutes, label, extra) => out.push(Object.assign({ id, minutes, label }, pre, extra || {}));
    row('socTalk', 15, 'act.socTalk');
    if (FOOD.indexOf(passage) >= 0) {
      const price = LU.pay.price(MEAL.price * 2);
      row('socMeal', 60, 'act.socMeal', { vars: Object.assign({ price: money(price) }, vars), disabled: LU.pay.canPay(price, V) ? null : 'econ.notEnough' });
    }
    if (p.ask) {
      row('socLend', 5, 'act.socLend', { vars: Object.assign({ price: money(p.ask.amount) }, vars), disabled: LU.pay.canPay(p.ask.amount, V) ? null : 'econ.notEnough' });
      row('socRefuse', 2, 'act.socRefuse');
    }
    if (p.owes) row('socRepay', 5, 'act.socRepay', { vars: Object.assign({ price: money(p.owes) }, vars), disabled: LU.pay.canPay(p.owes, V) ? null : 'econ.notEnough' });
    else if (p.bond >= 30 && p.rel !== 'ex') row('socBorrow', 5, 'act.socBorrow');
    if (freeForLove(p) && p.bond >= R.confessBond) row('socConfess', 10, 'act.socConfess');
    if (p.rel === 'partner') {
      if (p.cheat) row('socForgive', 15, 'act.socForgive');
      const ring = LU.pay.price(R.ring);
      const ready = today() - p.since >= R.marryDays && p.bond >= R.marryBond;
      if (ready) {
        const a = { vars: Object.assign({ price: money(ring) }, vars) };
        if (!leftSchool()) a.disabled = 'soc.stillStudent';
        else if (!LU.pay.canPay(ring, V)) a.disabled = 'econ.notEnough';
        row('socPropose', 20, 'act.socPropose', a);
      }
      row('socBreakup', 10, 'act.socBreakup');
    }
    if (p.rel === 'spouse') {
      if (p.cheat) row('socForgive', 15, 'act.socForgive');
      const fee = LU.pay.price(R.divorceFee);
      row('socDivorce', 30, 'act.socDivorce', { vars: Object.assign({ price: money(fee) }, vars), disabled: LU.pay.canPay(fee, V) ? null : 'econ.notEnough' });
    }
    if (LU.friends) for (const r of LU.friends.personRows(p, passage, V)) out.push(r);
    return out;
  }

  /** 방에서 연락할 수 있는 사람 */
  function phoneList() {
    return st().people.filter((p) => S.alive(p) && (p.rel || p.bond >= 10) && !(p.rel === 'child' && S.age(p) < 12));
  }

  LU.actions.register({
    ids: ['socPerson', 'socTalk', 'socMeal', 'socLend', 'socRefuse', 'socRepay', 'socBorrow', 'socConfess', 'socForgive', 'socPropose', 'socBreakup', 'socDivorce', 'socStranger', 'socPhone', 'socCall', 'socRecords', 'socKid'],
    requires,
    available(passage, V, now) {
      const s = st();
      const out = [];
      if (!s || !LU.actions.decent(V)) return out;
      if (LU.actions.isHome(passage)) {
        for (const p of s.people) {
          if (!S.alive(p) || !N.minor(p) || p.rel !== 'child') continue;
          const a = { id: 'socKid', arg: p.id, minutes: 30, label: 'act.socKid', vars: { name: S.name(p), age: S.age(p) } };
          if (p.talkDay === today() && p.talks > 0) a.disabled = 'soc.kidDone';
          out.push(a);
        }
        const list = phoneList();
        if (list.length) {
          out.push({ id: 'socPhone', minutes: 0, label: 'act.socPhone', vars: { open: browse.phone ? '▾' : '▸' } });
          if (browse.phone) {
            for (const p of list) {
              const a = { id: 'socCall', arg: p.id, minutes: 5, label: 'act.socCall', vars: { name: S.name(p), rel: S.relName(p) } };
              if (LU.conditions.has('noPhone')) a.disabled = 'soc.noPhone'; // 휴대폰이 없다(아이템 시스템)
              else if (p.called === today()) a.disabled = 'soc.calledToday';
              out.push(a);
            }
          }
        }
        return out;
      }
      if (!meetPlace(passage)) return out;
      for (const p of N.present(passage, now)) {
        const open = browse.person === p.id;
        out.push({ id: 'socPerson', arg: p.id, minutes: 0, label: 'act.socPerson', vars: { name: S.name(p), rel: S.relName(p), open: open ? '▾' : '▸' } });
        if (open) for (const r of personRows(p, passage, V)) out.push(r);
      }
      if (DATA.HANG.indexOf(passage) >= 0) {
        const n = s.strangers.day === today() ? s.strangers.n : 0;
        const a = { id: 'socStranger', minutes: 10, label: 'act.socStranger' };
        if (n >= STRANGERS_PER_DAY) a.disabled = 'soc.strangersDone';
        out.push(a);
      }
      if (passage === 'Town Hall' && !s.search) {
        const fee = LU.pay.price(R.records);
        out.push({ id: 'socRecords', minutes: 30, label: 'act.socRecords', vars: { price: money(fee) }, disabled: LU.pay.canPay(fee, V) ? null : 'econ.notEnough' });
      }
      return out;
    },
    run(id, arg, V, now) {
      const s = st();
      if (id === 'socPerson') {
        browse.person = browse.person === arg ? null : arg;
        return null;
      }
      if (id === 'socPhone') {
        browse.phone = !browse.phone;
        return null;
      }
      if (id === 'socStranger') return stranger(V, now);
      if (id === 'socRecords') {
        if (s.search) return null;
        const fee = LU.pay.price(R.records);
        if (!LU.pay.charge(fee, V, 'records')) return null;
        const [a, b] = R.recordsDays;
        s.search = { asked: today(), done: today() + a + Math.floor(LU.rng.random() * (b - a + 1)), result: null };
        return { key: 'act.done.socRecords', vars: { price: money(fee) } };
      }
      const p = S.byId(arg);
      if (!p || !S.alive(p)) return null;
      const vars = { name: S.name(p) };
      if (id === 'socCall') return LU.conditions.has('noPhone') ? null : call(p, vars);
      if (id === 'socKid') {
        if (p.rel !== 'child' || !N.minor(p) || !LU.actions.isHome(LU.actions.passage() || 'Bedroom')) return null;
        talkToday(p);
        if (p.talks > 0) return null;
        p.talks++;
        S.shift(p, (3 + 3 * LU.rng.random()) * (1 - Math.max(0, p.bond) / 130));
        S.contact(p);
        const a = S.age(p);
        return { key: 'act.done.socKid.' + (a < 4 ? 'baby' : a < 12 ? 'kid' : 'teen'), vars: Object.assign({ age: a }, vars) };
      }
      // 여기부터는 만나서 하는 일: 그 사람이 지금 여기 있어야 한다
      if (N.where(p, now) !== LU.actions.passage() && LU.actions.passage() != null) return null;
      talkToday(p);
      if (id === 'socTalk') return talk(p, vars);
      if (id === 'socMeal') {
        const price = LU.pay.price(MEAL.price * 2);
        if (!LU.pay.charge(price, V, 'social')) return null;
        LU.events.emit('food:consumed', Object.assign({ V }, MEAL.food));
        const gain = (6 + 6 * LU.rng.random()) * S.trait(p).gain * imp() * (1 - Math.max(0, p.bond) / 120) / (1 + p.talks);
        p.talks++;
        S.shift(p, gain);
        S.contact(p);
        return { key: 'act.done.socMeal', vars: Object.assign({ price: money(price) }, vars) };
      }
      if (id === 'socLend') {
        if (!p.ask || !LU.pay.charge(p.ask.amount, V, 'social')) return null;
        p.lent += p.ask.amount;
        p.never = p.never || LU.rng.random() < 0.6; // 대개 돌려받지 못한다
        const amount = p.ask.amount;
        p.ask = null;
        S.shift(p, 8);
        S.contact(p);
        return { key: 'act.done.socLend', vars: Object.assign({ price: money(amount) }, vars) };
      }
      if (id === 'socRefuse') {
        if (!p.ask) return null;
        p.ask = null;
        S.shift(p, -12);
        return { key: 'act.done.socRefuse', vars };
      }
      if (id === 'socRepay') {
        if (!p.owes || !LU.pay.charge(p.owes, V, 'social')) return null;
        const amount = p.owes;
        S.shift(p, today() > p.owesDue ? 2 : 5);
        p.owes = 0;
        p.owesDue = null;
        return { key: 'act.done.socRepay', vars: Object.assign({ price: money(amount) }, vars) };
      }
      if (id === 'socBorrow') {
        if (p.owes || p.bond < 30) return null;
        const yes = clamp01((p.bond - 30) / 80) * (p.t === 'greedy' ? 0.3 : 1) * (p.job ? 1 : 0.3);
        if (LU.rng.random() >= yes) {
          S.shift(p, -8);
          return { key: 'act.done.socBorrowNo', vars };
        }
        const amount = LU.pay.price(Math.round((20 + p.bond) / 10) * 1000);
        LU.pay.income(amount, V, 'borrowed');
        p.owes = amount;
        p.owesDue = today() + 14;
        S.shift(p, -4);
        return { key: 'act.done.socBorrow', vars: Object.assign({ price: money(amount) }, vars) };
      }
      if (id === 'socConfess') {
        if (!freeForLove(p) || p.bond < R.confessBond) return null;
        const yes = clamp01((p.bond - 50) / 50) * imp() * (p.t === 'fickle' ? 1.2 : 1);
        if (LU.rng.random() < yes) {
          p.rel = 'partner';
          p.since = today();
          S.shift(p, 10);
          S.contact(p);
          LU.events.emit('social:partner', {});
          return { key: 'act.done.socConfessYes', vars };
        }
        S.shift(p, -20);
        LU.events.emit('social:rejected', {});
        return { key: 'act.done.socConfessNo', vars };
      }
      if (id === 'socForgive') {
        if (!p.cheat) return null;
        p.cheat = false;
        p.forgiven = (p.forgiven || 0) + 1;
        S.shift(p, -5);
        return { key: 'act.done.socForgive', vars };
      }
      if (id === 'socPropose') {
        if (p.rel !== 'partner' || !leftSchool() || today() - p.since < R.marryDays || p.bond < R.marryBond) return null;
        const ring = LU.pay.price(R.ring);
        if (!LU.pay.charge(ring, V, 'social')) return null; // 반지는 거절당해도 돌려받지 못한다
        if (LU.rng.random() < clamp01((p.bond - 70) / 30) && !p.cheat) {
          p.rel = 'spouse';
          p.since = today();
          S.shift(p, 10);
          S.contact(p);
          LU.events.emit('social:married', {});
          return { key: 'act.done.socProposeYes', vars };
        }
        S.shift(p, -15);
        LU.events.emit('social:rejected', {});
        return { key: 'act.done.socProposeNo', vars: Object.assign({ price: money(ring) }, vars) };
      }
      if (id === 'socBreakup') {
        if (p.rel !== 'partner') return null;
        S.breakUp(p, 'me');
        browse.person = null;
        return { key: 'act.done.socBreakup', vars };
      }
      if (id === 'socDivorce') {
        if (p.rel !== 'spouse') return null;
        const fee = LU.pay.price(R.divorceFee);
        if (!LU.pay.charge(fee, V, 'legal')) return null;
        S.breakUp(p, 'me');
        browse.person = null;
        return { key: 'act.done.socDivorce', vars: Object.assign({ price: money(fee) }, vars) };
      }
      return null;
    },
  });

  const TALK_ANNOY = 3;
  function talk(p, vars) {
    if (p.sick || LU.rng.random() < ignoreChance(p)) {
      S.shift(p, -1);
      return { key: 'act.done.socIgnored.' + Math.floor(LU.rng.random() * 3), vars };
    }
    S.contact(p);
    // 기분이 바닥이면 말이 꼬인다
    if (LU.conditions.has('depressed') && LU.rng.random() < 0.35) {
      S.shift(p, -3);
      return { key: 'act.done.socTalkBad', vars };
    }
    // 하루에 TALK_ANNOY번 넘게 붙잡고 말을 걸면 귀찮아한다(같은 사람에게 수십 번 말을 거는 반복을 막는다)
    if (p.talks >= TALK_ANNOY) {
      p.talks++;
      S.shift(p, -2);
      return { key: 'act.done.socTalkPester', vars };
    }
    const gain = (3 + 4 * LU.rng.random()) * S.trait(p).gain * imp() * (1 - Math.max(0, p.bond) / 110) / (1 + p.talks);
    p.talks++;
    S.shift(p, gain);
    if (p.cheat) return { key: 'act.done.socTalkCheat', vars };
    return { key: gain >= 3 ? 'act.done.socTalk' : 'act.done.socTalkMeh', vars };
  }

  function call(p, vars) {
    if (p.called === today()) return null;
    p.called = today();
    let yes = 0.15 + p.bond / 120 - S.trait(p).ignore;
    if (p.rel === 'partner' || p.rel === 'spouse') yes += 0.3;
    if (p.sick) yes -= 0.2;
    if (LU.rng.random() >= Math.max(0.03, Math.min(0.95, yes))) return { key: 'act.done.socNoReply', vars };
    S.shift(p, 1.5 * S.trait(p).gain);
    S.contact(p);
    return { key: 'act.done.socCall', vars };
  }

  function stranger(V, now) {
    const s = st();
    const passage = LU.actions.passage();
    if (s.strangers.day !== today()) s.strangers = { day: today(), n: 0 };
    if (s.strangers.n >= STRANGERS_PER_DAY) return null;
    s.strangers.n++;
    let p = 0.22 * imp();
    if (LU.conditions.has('depressed')) p *= 0.6;
    if (LU.conditions.has('lonely')) p *= 0.85; // 외로움은 티가 난다
    if (LU.rng.random() >= p) return { key: 'act.done.socStrangerNo.' + Math.floor(LU.rng.random() * 4) };
    const person = S.create({ src: 'street', hang: passage && DATA.HANG.indexOf(passage) >= 0 ? passage : undefined, bond: 6 + Math.floor(LU.rng.random() * 7), age: [18, 45] });
    if (LU.rng.random() < 0.55) person.job = N.pickJob();
    S.contact(person);
    LU.events.emit('social:met', {});
    return { key: 'act.done.socStranger', vars: { name: S.name(person) } };
  }

  S.personRows = personRows;
  S.browse = browse;
})(globalThis.LU);
