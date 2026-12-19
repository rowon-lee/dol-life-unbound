/* 옛사람 (P5 일생, 인간관계 시스템 안): 이름을 바꿀 때 버린 사람들의 그 뒤.
 *
 * 이름을 바꾸면(identity:changed) social.js가 아는 사람 모두를 people에서 빼서 left로 옮긴다.
 *   그날의 관계(was: spouse·partner·ex·child·parent·null)와 친밀도, 그 사람이 알던 이름(gen), 버린 방식(how: left 말없이 | mourned 장례식에 옴)을 들고 간다.
 *   그 사람들이 기억하는 얼굴은 이름마다 faces[gen] = { look(그때 머리), voice(그때 말투 교정) }.
 *
 * 멀리서 흐르는 삶(정산 npc 단계, 흐른 날 수만큼 한 번에)
 *   늙고 죽는다(npc.js deathPerYear. 말없이 버림받은 가까운 사람은 PAST.hurt배). 도시를 떠나 소식이 끊긴다(lost).
 *   가까운 사람(관계가 있었거나 친밀도 30 이상)은 몇 달~몇 년마다 소식이 들린다: 재혼, 아이, 손주, 실직, 병, 흰머리,
 *   말없이 사라진 사람을 찾아다님(처음 몇 년, 자란 아이는 어른이 되어 다시 찾는다. social:searching → 신분 시스템 추적).
 *   가까운 사람이 죽으면 부고가 나고, 사원(Temple)에 빈소가 PAST.funeral.days일 선다.
 *
 * 마주침
 *   가까운 옛사람과 길에서 마주친다(정산, 찾고 있으면 더 자주). 그 사람이 지금 있는 원본 장소에 가면 멀리서 보인다(npc.js where).
 *   알아볼 확률 = 가까움 × 닮음(그때 머리·말투와 지금) × 얼굴(늙는 몸이면 해가 갈수록 변한다) × 믿음 × 상황 배수.
 *   죽지 않는 몸은 얼굴이 그대로라서 닮음이 줄지 않는다. 대신 사람들은 "그 사람일 리 없다"며 눈을 덜 믿고(belief, 해가 갈수록),
 *   장례식까지 치른 사람은 더 안 믿는다. 쳐다보기만 하고 지나간 사람은 다음에 더 쉽게 알아본다(doubt).
 *   알아보면(knows) 성격대로 신고할지 정한다(PAST.tell). 신고하면 social:recognized { told: true } → 신분 시스템이 위조를 드러낸다.
 *   다가가 말을 걸었는데 못 알아보면, 그 사람은 처음 보는 사람으로 people에 다시 생긴다(again). 가까워질수록 다시 알아볼 수 있다.
 *
 * 남으로 가는 장례식과 무덤
 *   빈소에 가면 방명록에 남의 이름을 쓰고 부의금을 낸다. 같은 이름 시절의 가족(배우자·아이·부모 등 옛사람)이 와 있어서 알아볼 수 있다.
 *   빈소가 지나면 옛 교회 묘지(Churchyard)에 무덤이 남는다. 성묘는 하루 한 번.
 *
 * 위조가 드러나면(identity:exposed) 옛사람들도 그 이름이 살아 있었다는 걸 신문으로 안다: 알아본 것으로 치고, 장례식에 왔던 사람은 등을 돌린다.
 * 다른 시스템과는 이벤트(social:recognized·searching·watched·strangerTo·pastDied·childDied·funeral·grave, news:item)와 결제 창구로만 이어진다. */
(function (LU) {
  'use strict';
  const S = LU.social;
  const N = LU.npc;
  const DAY = 1440;
  const YEAR = 365.2425;

  const PAST = {
    // 가까움: 관계가 있었으면 관계대로, 아니면 친밀도대로
    close: { spouse: 1, child: 1, partner: 0.9, parent: 0.8, ex: 0.7 },
    // 닮음: 그때와 같으면 더한다
    sim: { colour: 0.35, length: 0.2, style: 0.15, fringe: 0.1, voice: 0.2 },
    face: 15, // 늙는 몸: 얼굴이 변해 못 알아보게 되는 시간 상수(년)
    belief: 25, // 죽지 않는 몸: 같은 얼굴을 보고도 그 사람일 리 없다고 넘기는 시간 상수(년)
    beliefFloor: 0.15, // 아무리 오래돼도 남는 믿음(가까운 사람은 끝까지 의심한다)
    mourned: 0.5, // 장례식까지 치른 사람은 눈을 덜 믿는다
    meet: 0.0015, // 가까운 옛사람과 길에서 마주칠 확률(하루)
    searchMeet: 4, // 찾아다니면 배수
    tell: { cold: 0.5, bitter: 0.7, greedy: 0.85, fickle: 0.5, gossip: 0.9, addict: 0.6, warm: 0.15, loyal: 0.05 },
    family: 0.6, // 배우자·아이는 신고 확률이 이만큼 줄어든다
    news: [180, 600], // 소식 간격(일)
    lost: 0.02, // 1년에 도시를 떠나 소식이 끊길 확률
    hurt: 1.4, // 말없이 버림받은 가까운 사람의 죽을 확률 배수(술·약·자기 몸을 안 돌봄)
    ill: 2, // 앓는다는 소식 뒤 죽을 확률 배수
    searchYears: 3, // 말없이 사라지면 가까운 사람이 이 해 동안 찾아다닌다
    babyAge: 6, // 이 나이 밑에 버린 아이는 얼굴을 기억 못 한다(사진으로만)
    funeral: { days: 3, hours: [9, 18], gift: 5000, minutes: 90, watch: 30, mourners: 1.2 },
    live: { pass: 0.3, watch: 0.6, approach: 1.5, again: 0.04 }, // 상황 배수
  };

  const st = () => LU.state.sys('social');
  const today = () => LU.state.core().day;
  const now = () => LU.clock.now();
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const randInt = (a, b) => a + Math.floor(LU.rng.random() * (b - a + 1));
  const chance = (p, days) => 1 - Math.pow(1 - clamp01(p), days);
  const money = (p) => LU.game.money(p);
  const undying = () => LU.conditions.has('undying');

  function vars(V) {
    return V || (typeof State !== 'undefined' && State.variables ? State.variables : null);
  }

  const byId = (id) => st().left.find((p) => p.id === id);
  const alive = (p) => !p.gone;
  const yearsSince = (p) => Math.max(0, (today() - p.day) / YEAR);
  /** 문장에 넣는 햇수: 1년이 안 됐어도 1년으로 말한다 */
  const yearsText = (p) => Math.max(1, Math.round(yearsSince(p)));
  const kin = (p) => p.was === 'spouse' || p.was === 'partner' || p.was === 'ex' || p.was === 'child' || p.was === 'parent';
  /** 가까운 사람(관계가 있었거나 친구 이상) */
  const isClose = (p) => !!p.was || p.bond >= 30;
  const ageAt = (p, day) => Math.max(0, Math.floor((day - p.born) / YEAR));

  /** 화면용: 그 사람이 나에게 누구였는지 */
  function wasName(p) {
    if (p.was === 'child' || p.was === 'parent') return LU.t('soc.past.was.' + p.was + '.' + p.g);
    if (p.was) return LU.t('soc.past.was.' + p.was);
    return LU.t(p.bond >= 30 ? 'soc.past.was.friend' : 'soc.past.was.known');
  }
  const relKey = (p) => (p.was === 'child' ? 'child' : kin(p) ? 'kin' : 'friend');

  /* ---------- 알아보기 ---------- */
  function closeness(p) {
    let c = PAST.close[p.was] || (p.bond >= 60 ? 0.7 : p.bond >= 30 ? 0.45 : 0.2);
    // 아기 때 버린 아이는 얼굴을 모른다. 찾아다니는 아이는 사진 한 장을 들고 있다
    if (p.was === 'child' && ageAt(p, p.day) < PAST.babyAge) c = p.searching ? 0.5 : 0.1;
    return c;
  }

  /** 그 사람이 기억하는 얼굴(그때 머리·말투)과 지금이 얼마나 닮았는지 0~1 */
  function similarity(p, V) {
    const s = st();
    const face = s.faces[p.gen];
    if (!face) return 0.5;
    const L = LU.game.look(vars(V) || {});
    const W = PAST.sim;
    const f = face.look || {};
    let x = 0;
    if (f.colour === L.colour) x += W.colour;
    if (f.length === L.length) x += W.length;
    if (f.style === L.style) x += W.style;
    if (f.fringe === L.fringe) x += W.fringe;
    if (!s.voice || face.voice) x += W.voice; // 지금 교정한 말투가 그때 목소리와 다르면 빠진다
    return Math.round(clamp01(x) * LU.game.faceMul(f, L) * 100) / 100; // 얼굴을 고쳤으면 덜 닮는다
  }

  /** 마주쳤을 때 알아볼 확률(상황 배수 전) */
  function recognizeChance(p, V) {
    const y = yearsSince(p);
    let face = 1;
    let belief = 1;
    if (undying()) belief = Math.max(PAST.beliefFloor, Math.exp(-y / PAST.belief)) * (p.how === 'mourned' ? PAST.mourned : 1);
    else face = Math.exp(-y / PAST.face);
    return clamp01(closeness(p) * similarity(p, V) * face * belief * (1 + 0.5 * (p.doubt || 0)));
  }

  /** 한 번 마주친다 → 'knew' | 'stared' | 'unseen' */
  function roll(p, factor, V) {
    if (p.knows) return 'knew';
    const pr = Math.min(0.95, recognizeChance(p, V) * factor);
    const r = LU.rng.random();
    if (r < pr) return 'knew';
    if (r < Math.min(1, pr * 2.5)) {
      p.doubt = (p.doubt || 0) + 1;
      return 'stared';
    }
    return 'unseen';
  }

  /** 알아봤다: 성격대로 신고할지 정한다 → 신고했으면 true */
  function recognized(p, where) {
    p.knows = true;
    p.knewDay = today();
    p.searching = false;
    let tell = PAST.tell[p.t] != null ? PAST.tell[p.t] : 0.5;
    if (p.how === 'mourned') tell *= 1.3; // 묻은 사람이 살아서 걸어 다닌다
    if (p.was === 'spouse' || p.was === 'child') tell *= PAST.family;
    p.told = LU.rng.random() < clamp01(tell);
    LU.events.emit('social:recognized', { told: p.told, how: p.how, rel: p.was, gen: p.gen, where });
    return p.told;
  }

  /** 눈앞에서 알아봤다 → 'again'(이미 알던 사람) | 'told' | 'kept' */
  function knew(p, where) {
    if (p.knows) return 'again';
    return recognized(p, where) ? 'told' : 'kept';
  }

  /* ---------- 멀리서 흐르는 삶 ---------- */
  function die(p, d, log) {
    p.gone = 'dead';
    p.deadDay = d;
    const close = isClose(p);
    LU.events.emit('news:item', { key: 'news.obit', vars: { name: S.name(p), age: S.age(p) }, w: close ? 3 : 1 });
    if (!close) return;
    st().funerals.push({ who: p.id, day: d, until: d + PAST.funeral.days, went: false });
    log.push({ key: 'soc.past.report.died.' + relKey(p), p, level: 'warn' });
    LU.events.emit(p.was === 'child' ? 'social:childDied' : 'social:pastDied', {});
  }

  /** 소식 하나 → 보고 키 | null */
  function news(p, d) {
    const a = S.age(p);
    const y = yearsSince(p);
    const w = {};
    if (p.how === 'left' && !p.knows && !p.searched && y < PAST.searchYears && (kin(p) || p.bond >= 50)) w.searching = 4;
    if (p.was === 'child') {
      if (a < 18) w.grow = 3;
      else {
        if (p.how === 'left' && !p.knows && !p.sought) w.seek = 4; // 자란 아이가 사라진 부모를 찾는다
        if (!p.wed && a < 45) w.wed = 2;
        if (p.wed && a < 45 && p.kids < 3) w.kid = 2;
        if (!p.job) w.work = 1;
      }
    } else {
      if (!p.wed && a >= 20 && a < 60) w.wed = p.was === 'spouse' || p.was === 'partner' || p.was === 'ex' ? 2 : 1;
      if (p.wed && a < 45 && p.kids < 2) w.kid = 1;
      if (p.job) w.jobLost = 0.5;
    }
    if (a >= 45) w.aged = 2;
    if (a >= 30 && !p.ill) w.sick = 0.6;
    const keys = Object.keys(w);
    if (!keys.length) return null;
    let sum = 0;
    for (const k of keys) sum += w[k];
    let r = LU.rng.random() * sum;
    let ev = keys[keys.length - 1];
    for (const k of keys) {
      r -= w[k];
      if (r < 0) {
        ev = k;
        break;
      }
    }
    if (ev === 'searching' || ev === 'seek') {
      p.searching = true;
      if (ev === 'searching') p.searched = true;
      else p.sought = true;
      LU.events.emit('social:searching', { rel: p.was, how: p.how });
    } else if (ev === 'wed') p.wed = true;
    else if (ev === 'kid') p.kids += 1;
    else if (ev === 'work') p.job = N.pickJob();
    else if (ev === 'jobLost') p.job = null;
    else if (ev === 'sick') p.ill = true;
    const tail = ev === 'searching' || ev === 'wed' || ev === 'kid' ? '.' + relKey(p) : '';
    return 'soc.past.news.' + ev + tail;
  }

  LU.settle.on('npc', (ctx) => {
    const s = st();
    if (!s.left || !s.left.length) return;
    const V = vars();
    const d = today();
    const days = ctx.days;
    const R = LU.rng;
    const log = [];
    for (const p of s.left) {
      if (p.gone) continue;
      const close = isClose(p);
      if (p.next == null) p.next = d + randInt(PAST.news[0] / 3, PAST.news[1] / 3);
      // 죽음
      const mul = (p.how === 'left' && close ? PAST.hurt : 1) * (p.ill ? PAST.ill : 1);
      if (R.random() < chance((N.deathPerYear(p) * mul) / 365, days)) {
        die(p, d, log);
        continue;
      }
      // 도시를 떠나 소식이 끊긴다
      if (R.random() < chance(PAST.lost / 365, days)) {
        p.gone = 'lost';
        if (close) log.push({ key: 'soc.past.report.lost', p });
        continue;
      }
      if (!close) continue;
      // 소식
      if (d >= p.next) {
        const key = news(p, d);
        p.next = d + randInt(PAST.news[0], PAST.news[1]);
        if (key) log.push({ key, p, level: key.indexOf('.searching') > 0 || key.indexOf('.seek') > 0 ? 'warn' : 'info' });
      }
      // 처음 보는 사람으로 다시 가까워진 사이: 이야기할수록 얼굴이 겹친다
      if (p.again != null) {
        const q = S.byId(p.again);
        if (!q || !S.alive(q)) p.again = null;
        else if (!p.knows && now() - q.seen < Math.min(days, 7) * DAY && roll(p, PAST.live.again, V) === 'knew') {
          const told = recognized(p, 'again');
          S.shift(q, -40);
          if (q.rel === 'partner' || q.rel === 'spouse') S.breakUp(q, 'them');
          log.push({ key: 'soc.past.report.again.' + (told ? 'told' : 'kept'), p, level: 'warn' });
        }
        continue;
      }
      // 길에서 마주침
      if (S.age(p) < PAST.babyAge) continue;
      if (R.random() < chance(PAST.meet * (p.searching ? PAST.searchMeet : 1), days)) {
        const res = roll(p, 1, V);
        if (res === 'knew') {
          const k = knew(p, 'street');
          if (k === 'again') log.push({ key: 'soc.past.report.avoid', p });
          else log.push({ key: 'soc.past.report.knew.' + k + '.' + relKey(p), p, level: 'warn' });
        } else if (res === 'stared') log.push({ key: 'soc.past.report.stared', p, level: 'warn' });
        else {
          log.push({ key: 'soc.past.report.seen.' + relKey(p), p });
          LU.events.emit('social:watched', {});
        }
      }
    }
    // 지난 빈소는 거둔다(무덤은 남는다)
    s.funerals = s.funerals.filter((f) => d <= f.until);
    for (const x of log) ctx.report(x.key, Object.assign({ name: S.name(x.p), rel: wasName(x.p), age: S.age(x.p), years: yearsText(x.p), kids: x.p.kids }, x.vars || {}), x.level || 'info');
  });

  // 위조가 드러났다: 옛사람들도 신문에서 그 이름을 본다
  LU.events.on('identity:exposed', () => {
    try {
      const s = st();
      let mourned = 0;
      let left = 0;
      for (const p of s.left) {
        if (p.gone || p.knows || !isClose(p)) continue;
        p.knows = true;
        p.searching = false;
        if (p.how === 'mourned') {
          mourned += 1;
          p.bond = Math.min(p.bond, -40);
        } else left += 1;
      }
      if (mourned) s.log.push({ key: 'soc.past.report.exposed.mourned', vars: { n: mourned }, level: 'warn' });
      if (left) s.log.push({ key: 'soc.past.report.exposed.left', vars: { n: left }, level: 'warn' });
    } catch (e) {
      /* 상태가 아직 없음 */
    }
  });

  /* ---------- 동작: 멀리서 보기, 남으로 가는 장례식, 무덤 ---------- */
  const PLACE = { temple: 'Temple', street: 'Wolf Street', grave: 'Churchyard', forest: 'Forest' };
  const requires = {};
  if (LU.careerData) for (const k of Object.keys(LU.careerData.EXITS)) requires[k] = LU.careerData.EXITS[k];
  requires[PLACE.temple] = PLACE.street;
  requires[PLACE.grave] = PLACE.forest;
  const meetPlace = (passage) => passage in requires || /^LU /.test(passage);
  const browse = { who: null }; // 펼친 사람(저장 안 함)
  const giftPrice = () => LU.pay.price(PAST.funeral.gift);

  /** 지금 이 장소에 있는 옛사람 */
  function presentLeft(passage, now2) {
    return st().left.filter((p) => alive(p) && p.again == null && S.age(p) >= PAST.babyAge && N.where(p, now2) === passage);
  }
  const funeralOpen = (now2) => now2.hour >= PAST.funeral.hours[0] && now2.hour < PAST.funeral.hours[1];
  /** 빈소에 와 있는 같은 이름 시절의 가족 */
  function mourners(dead) {
    return st().left.filter((p) => p !== dead && alive(p) && p.gen === dead.gen && kin(p) && S.age(p) >= PAST.babyAge);
  }

  LU.actions.register({
    ids: ['pastSee', 'pastPass', 'pastWatch', 'pastApproach', 'pastFuneral', 'pastFuneralWatch', 'pastGrave'],
    requires,
    available(passage, V, now2) {
      const s = st();
      const out = [];
      if (!s || !s.left || !s.left.length || !LU.actions.decent(V)) return out;
      const d = today();
      if (passage === PLACE.temple) {
        for (const f of s.funerals) {
          const p = byId(f.who);
          if (!p || d > f.until || f.went) continue;
          const v = { name: S.name(p), rel: wasName(p), age: S.age(p) };
          if (!funeralOpen(now2)) {
            out.push({ label: 'act.pastFuneralClosed', note: true, vars: v });
            continue;
          }
          const price = giftPrice();
          out.push({ id: 'pastFuneral', arg: p.id, minutes: PAST.funeral.minutes, label: 'act.pastFuneral', vars: Object.assign({ price: money(price) }, v), disabled: LU.pay.canPay(price, V) ? null : 'econ.notEnough' });
          out.push({ id: 'pastFuneralWatch', arg: p.id, minutes: PAST.funeral.watch, label: 'act.pastFuneralWatch', vars: v });
        }
      }
      if (passage === PLACE.grave) {
        const graves = s.left.filter((p) => p.gone === 'dead' && isClose(p) && d > p.deadDay).sort((a, b) => b.deadDay - a.deadDay).slice(0, 6);
        for (const p of graves) {
          const a = { id: 'pastGrave', arg: p.id, minutes: 20, label: 'act.pastGrave', vars: { name: S.name(p), rel: wasName(p) } };
          if (p.grave === d) a.disabled = 'soc.past.graveToday';
          out.push(a);
        }
      }
      if (!meetPlace(passage)) return out;
      for (const p of presentLeft(passage, now2)) {
        const open = browse.who === p.id;
        out.push({ id: 'pastSee', arg: p.id, minutes: 0, label: 'act.pastSee', vars: { name: S.name(p), rel: wasName(p), age: S.age(p), open: open ? '▾' : '▸' } });
        if (!open) continue;
        const v = { name: S.name(p) };
        out.push({ id: 'pastPass', arg: p.id, minutes: 5, label: 'act.pastPass', vars: v });
        out.push({ id: 'pastWatch', arg: p.id, minutes: 20, label: 'act.pastWatch', vars: v });
        out.push({ id: 'pastApproach', arg: p.id, minutes: 15, label: p.knows ? 'act.pastFace' : 'act.pastApproach', vars: v });
      }
      return out;
    },
    run(id, arg, V, now2) {
      const s = st();
      const p = byId(arg);
      if (!p) return null;
      const d = today();
      const v = { name: S.name(p), rel: wasName(p), age: S.age(p), years: yearsText(p), kids: p.kids };
      if (id === 'pastSee') {
        browse.who = browse.who === p.id ? null : p.id;
        return null;
      }
      if (id === 'pastGrave') {
        if (p.gone !== 'dead' || p.grave === d) return null;
        p.grave = d;
        LU.events.emit('social:grave', {});
        return { key: 'act.done.pastGrave.' + relKey(p), vars: Object.assign(v, { age: ageAt(p, p.deadDay) }) };
      }
      if (id === 'pastFuneral' || id === 'pastFuneralWatch') {
        const f = s.funerals.find((x) => x.who === p.id && d <= x.until && !x.went);
        if (!f || !funeralOpen(now2)) return null;
        if (id === 'pastFuneralWatch') {
          f.went = true;
          LU.events.emit('social:funeral', {});
          return { key: 'act.done.pastFuneralWatch.' + relKey(p), vars: v };
        }
        const price = giftPrice();
        if (!LU.pay.charge(price, V, 'social')) return null;
        f.went = true;
        LU.events.emit('social:funeral', {});
        // 빈소를 지키는 가족: 같은 이름 시절의 사람들
        for (const m of mourners(p)) {
          if (roll(m, PAST.funeral.mourners, V) !== 'knew') continue;
          const told = recognized(m, 'funeral');
          return { key: 'act.done.pastFuneralKnew.' + (told ? 'told' : 'kept'), vars: Object.assign(v, { price: money(price), other: S.name(m), otherRel: wasName(m) }) };
        }
        return { key: 'act.done.pastFuneral.' + relKey(p), vars: Object.assign(v, { price: money(price) }) };
      }
      // 여기부터는 지금 그 사람이 여기 있어야 한다
      if (!alive(p) || p.again != null) return null;
      if (LU.actions.passage() != null && N.where(p, now2) !== LU.actions.passage()) return null;
      if (id === 'pastPass') {
        const r = roll(p, PAST.live.pass, V);
        if (r === 'knew') return { key: 'act.done.pastKnew.' + knew(p, 'live'), vars: v };
        return { key: r === 'stared' ? 'act.done.pastStared' : 'act.done.pastPass', vars: v };
      }
      if (id === 'pastWatch') {
        LU.events.emit('social:watched', {});
        const r = roll(p, PAST.live.watch, V);
        if (r === 'knew') return { key: 'act.done.pastKnew.' + knew(p, 'live'), vars: v };
        if (r === 'stared') return { key: 'act.done.pastStared', vars: v };
        const state = p.was === 'child' && S.age(p) < 18 ? 'grown' : p.wed && p.kids ? 'family' : p.wed ? 'wed' : S.age(p) >= 60 ? 'old' : 'alone';
        return { key: 'act.done.pastWatch.' + state, vars: v };
      }
      if (id === 'pastApproach') {
        browse.who = null;
        const r = roll(p, PAST.live.approach, V);
        if (r === 'knew') {
          const k = knew(p, 'live');
          if (k === 'again') return { key: 'act.done.pastFace.' + p.how, vars: v };
          return { key: 'act.done.pastApproachKnew.' + k + '.' + relKey(p), vars: v };
        }
        // 못 알아본다: 처음 보는 사람으로 다시 만난다
        const q = S.create({ src: 'street', g: p.g, t: p.t, job: p.job, hang: p.hang, bond: 4 });
        q.n = p.n;
        q.born = p.born;
        q.past = p.id;
        S.contact(q);
        p.again = q.id;
        LU.events.emit('social:strangerTo', {});
        return { key: 'act.done.pastStranger.' + relKey(p), vars: v };
      }
      return null;
    },
  });

  /* ---------- 화면 ---------- */
  function statusText(p) {
    if (p.gone === 'dead') return LU.t('soc.past.st.dead', { years: Math.floor((today() - p.deadDay) / YEAR), age: ageAt(p, p.deadDay) });
    if (p.gone === 'lost') return LU.t('soc.past.st.lost');
    const out = [];
    if (p.knows) out.push(LU.t(p.told ? 'soc.past.st.told' : 'soc.past.st.knows'));
    else if (p.searching) out.push(LU.t('soc.past.st.searching'));
    if (p.again != null) out.push(LU.t('soc.past.st.again'));
    if (p.wed) out.push(LU.t(p.kids ? 'soc.past.st.family' : 'soc.past.st.wed', { kids: p.kids }));
    if (p.ill) out.push(LU.t('soc.past.st.ill'));
    if (!out.length) out.push(LU.t('soc.past.st.alive'));
    return out.join(' · ');
  }

  LU.panel.add({
    id: 'socialPast',
    icon: 'people',
    order: 14.2, // 사람 다음
    html(V, esc) {
      const s = st();
      if (!s || !s.left || !s.left.some(isClose)) return '';
      const list = s.left.filter(isClose).sort((a, b) => (a.gone ? 1 : 0) - (b.gone ? 1 : 0) || (b.was ? 1 : 0) - (a.was ? 1 : 0) || b.bond - a.bond).slice(0, 10);
      let h = '<h4>' + esc(LU.t('soc.past.title')) + '</h4>';
      h += '<ul class="lu-conds">';
      for (const p of list) {
        const age = p.gone === 'dead' ? ageAt(p, p.deadDay) : S.age(p);
        h += '<li><span class="lu-cond lu-muted">' + esc(S.name(p)) + '</span> <span class="lu-muted">' +
          esc(wasName(p) + ' · ' + LU.t('soc.age', { age }) + ' · ' + (yearsSince(p) < 1 ? LU.t('soc.past.sinceNew') : LU.t('soc.past.since', { years: Math.floor(yearsSince(p)) }))) + '</span><br><span class="lu-muted">' + esc(statusText(p)) + '</span></li>';
      }
      h += '</ul>';
      const f = s.funerals.find((x) => !x.went && today() <= x.until);
      if (f && byId(f.who)) h += '<p class="lu-warn">' + esc(LU.t('soc.past.funeralLine', { name: S.name(byId(f.who)), days: f.until - today() })) + '</p>';
      return h;
    },
  });

  S.past = { PAST, PLACE, byId, isClose, closeness, similarity, recognizeChance, roll, recognized, knew, die, news, wasName, presentLeft, mourners, browse };
})(globalThis.LU);
