/* 사망 기록과 전담 형사 (P5 영생, 신분 시스템 안).
 *
 * 사진판(board)
 *   형사의 책상에는 사진판이 하나 있다. 사망 위조 미제 파일(identity.js의 files)마다 시신 옆에 붙은 산 사람 사진,
 *   병원 사망 기록(죽지 않는 몸이 응급실에서 사망 진단을 받고 몇 시간 뒤 걸어 나간 기록, undying:revived cause hospital),
 *   검문 때 찍힌 사진, 신고서에 붙은 사진, 체포 때 찍은 얼굴이 쌓인다(photos). 사진마다 그때 머리 색·길이·모양과 말투가 남는다.
 *   사진 두 장이 RULE.match 넘게 닮으면 같은 얼굴로 묶인다. 묶인 두 장 사이에 사망 기록이 끼어 있고 RULE.theoryYears년이 넘게
 *   벌어져 있으면 형사는 "나이를 먹지 않는 사람"이라는 가설을 세운다(stage 3, 상태 theorized). 단계는 내려가지 않는다.
 *     1 파일이 열림  2 같은 얼굴로 묶임  3 늙지 않는다는 가설
 *
 * 형사는 늙는다
 *   사건이 열리면 형사 한 사람이 맡는다(det: 이름, 맡을 때 나이 age0, 맡은 날 start, 몇 번째 담당 n). 형사는 날마다 늙고
 *   RULE.det.retire살에 정년 퇴임하며, 그 전에 재직 중 죽거나(die) 다른 부서로 옮기기도 한다(quit, 가설이 선 뒤에는 잘 안 떠난다).
 *   떠나면 사진판은 후임에게 넘어가고, 후임은 얼굴을 외우지 못한 채 시작해서 의심이 handover만큼 남는다.
 *   같은 얼굴로 묶인 사진판을 두고 정년 퇴임한 형사는 퇴직한 뒤에도 혼자 파일을 들여다본다(retiree): 의심에 retireeHeat를 더하고,
 *   가끔 편지를 보낸다. 그가 죽으면 부고가 나고 그의 수첩이 후임 책상으로 넘어가 의심이 notebook만큼 뛴다.
 *   빨리감기 대비로 형사 교대는 경과한 날 안에서 한 번에 계산한다(하루씩 돌지 않는다).
 *
 * 시신이 다른 사람으로 밝혀진다
 *   사망 위조에 쓴 무연고 시신은 해가 갈수록 다른 사람으로 밝혀질 확률이 오른다(유전자 기록이 쌓인다, dna × (1 + 년/10), 최대 ×3).
 *   밝혀지면 그 파일은 '시신이 안 맞음'(doubted)이 되고 의심이 dnaJump만큼 뛰며, 위조 이름으로 사는 중이면 옛 이름을 찾는 손도 다시 붙는다.
 *
 * 체포
 *   가설이 선 뒤 죽지 않는 몸이
 *     위조 서류로 살다 형사 검문에서 들키면(identity:exposed why detective) 그 자리에서,
 *     다른 자리에서 위조가 들키면 arrest.onExpose 확률로(서류 조회에 사진판의 얼굴이 같이 뜬다),
 *     본명으로 살면서(신고됐거나 위조가 드러난 뒤) 의심이 검문 문턱을 넘으면 검문 때 arrest.realPass × (1 − 닮음)으로만 버티고
 *   체포된다. identity:arrested { by: 'detective', why, undying, files, records, years, arrests, held: false }를 보낸다.
 *   연구소가 사람을 데려가면 held를 true로 바꾼다. false로 남으면 '나이를 먹지 않은 죄'는 없어서 72시간 뒤 풀려나고,
 *   arrest.cooldown일 동안은 다시 잡지 않는다(사진판에는 체포 때 찍은 얼굴이 한 장 더 붙는다).
 *
 * 정산은 npc 단계, identity.js 다음에 돈다. 의심 목표(heatTarget)에 caseHeat를, 검문 확률에 stopMul을 identity.js가 더해 읽는다. */
(function (LU) {
  'use strict';

  const YEAR = 365.2425;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const clamp01 = (x) => clamp(x, 0, 1);
  const r2 = (x) => Math.round(x * 100) / 100;

  const RULE = {
    match: 0.6, // 사진 두 장이 같은 얼굴로 묶이는 닮음
    theoryYears: 10, // 같은 얼굴 두 장(하나는 사망 기록) 사이가 이만큼 벌어지면 "늙지 않는다"
    theoryHeat: 15, // 가설이 서면 의심 목표에 더함
    hospitalHeat: 6, // 병원 사망 기록 한 장이 더하는 의심(닮음 1 기준)
    stopMul: 2, // 가설이 선 뒤 검문 확률 배수
    photoKeep: 40,
    det: {
      age: [28, 40], // 맡을 때 나이
      retire: 60,
      die: 0.006, // 한 해 재직 중 사망
      quit: 0.03, // 한 해 전출
      quitTheory: 0.3, // 가설이 선 뒤 전출 배수
      handover: 0.6, // 교대 뒤 남는 의심
      retireeHeat: 8,
      retireeDies: [72, 88],
      letter: 0.004, // 퇴직 형사 편지, 하루
      notebook: 12, // 퇴직 형사가 죽으면 수첩이 넘어가며 뛰는 의심
      chainKeep: 12,
    },
    dna: 0.035, // 위조 시신 하나가 한 해에 다른 사람으로 밝혀질 확률(기본)
    dnaJump: 15,
    arrest: { onExpose: 0.5, realPass: 0.35, cooldown: 90 },
  };

  LU.conditions.define({ id: 'theorized', effects: [{ stat: 'mind.mood', add: -8 }, { stat: 'mind.stressPerHour', add: 5 }] });

  const I = () => LU.identity;
  const st = () => LU.state.sys('identity');
  const today = () => LU.state.core().day;
  const started = () => LU.state.core().lastStamp != null;
  const randInt = (a, b) => a + Math.floor(LU.rng.random() * (b - a + 1));
  const isUndying = () => LU.conditions.has('undying');

  function vars(V) {
    return V || (typeof State !== 'undefined' && State.variables ? State.variables : null);
  }

  function freshCase() {
    return { stage: 0, det: null, chain: [], retiree: null, photos: [], arrests: 0, lastArrest: null, lastDay: null, opened: null, told: {} };
  }
  /** 사건 기록(스키마 17 전 세이브는 처음 읽을 때 채운다) */
  function cs() {
    const s = st();
    if (!s.case) s.case = freshCase();
    return s.case;
  }

  /* ---------- 사진 ---------- */
  /** 지금 얼굴을 사진판에 붙인다. src: hospital | stop | outed | arrest */
  function photo(src, V) {
    const s = st();
    const c = cs();
    c.photos.push({ src, day: today(), look: LU.game.look(vars(V) || {}), voice: !!s.voice, gen: s.gen });
    if (c.photos.length > RULE.photoKeep) {
      // 오래된 길거리 사진부터 버린다. 사망 기록은 남긴다
      const i = c.photos.findIndex((p) => p.src !== 'hospital');
      c.photos.splice(i >= 0 ? i : 0, 1);
    }
  }
  const isDeath = (p) => p.src === 'file' || p.src === 'hospital';

  /** 사진 두 장의 닮음 0~1 (identity.js similarity와 같은 무게, 말투는 둘 다 교정 전일 때만 같다) */
  function pairSim(a, b) {
    const W = I().RULE.sim;
    const x = a.look || {};
    const y = b.look || {};
    let v = 0;
    if (x.colour === y.colour) v += W.colour;
    if (x.length === y.length) v += W.length;
    if (x.style === y.style) v += W.style;
    if (x.fringe === y.fringe) v += W.fringe;
    if (!a.voice && !b.voice) v += W.voice;
    return r2(clamp01(v) * LU.game.faceMul(x, y));
  }

  /** 사진판 → { photos, deaths, hospital, seen, pairs, years } */
  function board() {
    const s = st();
    const c = cs();
    const list = s.files.map((f) => ({ src: 'file', day: f.day, look: f.look, voice: f.voice })).concat(c.photos);
    let pairs = 0;
    let span = 0;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        if (pairSim(a, b) < RULE.match) continue;
        pairs += 1;
        if (isDeath(a) || isDeath(b)) span = Math.max(span, Math.abs(a.day - b.day) / YEAR);
      }
    }
    const hospital = c.photos.filter((p) => p.src === 'hospital').length;
    return { photos: list.length, deaths: s.files.length + hospital, hospital, seen: list.length - s.files.length - hospital, pairs, years: Math.floor(span), span };
  }

  function stageOf(B) {
    const s = st();
    if (B.deaths && B.span >= RULE.theoryYears && B.pairs) return 3;
    if (B.deaths && B.pairs) return 2;
    if (B.deaths || s.outed) return 1;
    return 0;
  }

  /** identity.js heatTarget에 더하는 몫: 병원 사망 기록마다 닮은 만큼, 가설, 퇴직 형사 */
  function caseHeat(V) {
    const s = st();
    if (!s || !s.case) return 0;
    const c = s.case;
    let t = 0;
    for (const p of c.photos) if (p.src === 'hospital') t += RULE.hospitalHeat * I().similarity(p, V);
    if (c.stage >= 3) t += RULE.theoryHeat;
    if (c.retiree) t += RULE.det.retireeHeat;
    return t;
  }
  const stopMul = () => {
    const s = st();
    return s && s.case && s.case.stage >= 3 ? RULE.stopMul : 1;
  };

  /* ---------- 형사 ---------- */
  const ageOf = (p, day) => p.age0 + (day - p.start) / YEAR;

  function newDet(day) {
    const s = st();
    const c = cs();
    const used = [s.name].concat(c.chain).concat(c.det ? [c.det] : []).filter(Boolean);
    let n = null;
    for (let i = 0; i < 40; i++) {
      n = { f: randInt(0, I().RULE.names.first - 1), l: randInt(0, I().RULE.names.last - 1) };
      if (!used.some((u) => u.f === n.f && u.l === n.l)) break;
    }
    return { f: n.f, l: n.l, age0: randInt(RULE.det.age[0], RULE.det.age[1]), start: day, n: c.det ? c.det.n + 1 : 1 };
  }
  const detName = (p) => I().nameText(p ? { f: p.f, l: p.l } : null);
  /** 기간 글자: 한 해가 넘으면 년, 아니면 개월 */
  const spanText = (days) => (days >= YEAR ? LU.t('identity.case.years', { n: Math.floor(days / YEAR) }) : LU.t('identity.case.months', { n: Math.max(1, Math.round(days / 30.44)) }));

  /** 사건을 연다. identity.js가 먼저 이름을 붙여 둔 형사가 있으면 그 사람이 맡는다 */
  function openCase(day, say) {
    const s = st();
    const c = cs();
    if (c.det) return;
    c.det = newDet(day);
    if (s.detective) Object.assign(c.det, { f: s.detective.f, l: s.detective.l });
    c.lastDay = day;
    c.opened = day;
    const age = Math.floor(c.det.age0);
    say('identity.case.report.assigned', { name: detName(c.det), age, left: RULE.det.retire - age });
  }

  /** 형사가 떠나고 후임이 온다. why: retired | died | quit */
  function handover(day, why) {
    const s = st();
    const c = cs();
    const old = c.det;
    c.chain.push({ f: old.f, l: old.l, n: old.n, from: old.start, to: Math.round(day), why, age: Math.floor(ageOf(old, day) + 1e-6) });
    if (c.chain.length > RULE.det.chainKeep) c.chain.shift();
    if (why === 'retired' && c.stage >= 2) c.retiree = { f: old.f, l: old.l, age0: ageOf(old, day), start: day, dies: randInt(RULE.det.retireeDies[0], RULE.det.retireeDies[1]) };
    c.det = newDet(day);
    s.heat = r2(s.heat * RULE.det.handover);
  }

  /** d0~d1 사이 형사의 정년·사망·전출을 한 번에 */
  function advanceDetectives(d0, d1, say) {
    const c = cs();
    const D = RULE.det;
    let t = d0;
    const events = [];
    for (let guard = 0; guard < 200 && t < d1 && c.det; guard++) {
      const det = c.det;
      const retireDay = det.start + (D.retire - det.age0) * YEAR;
      const end = Math.min(d1, retireDay);
      const len = Math.max(0, end - t);
      const rate = (D.die + D.quit * (c.stage >= 3 ? D.quitTheory : 1)) / YEAR;
      if (len > 0 && LU.rng.random() < 1 - Math.exp(-rate * len)) {
        const when = t + LU.rng.random() * len;
        const why = LU.rng.random() < D.die / (D.die + D.quit) ? 'died' : 'quit';
        events.push(why);
        handover(when, why);
        t = when;
        continue;
      }
      if (retireDay <= d1) {
        events.push('retired');
        handover(retireDay, 'retired');
        t = retireDay;
        continue;
      }
      break;
    }
    // 긴 빨리감기면 마지막 두 번만 말한다
    const show = events.slice(-2);
    for (let i = 0; i < show.length; i++) {
      const k = c.chain.length - show.length + i;
      const old = c.chain[k];
      const next = k + 1 < c.chain.length ? c.chain[k + 1] : c.det;
      const tenure = spanText(old.to - old.from);
      const opened = c.opened != null ? c.opened : c.chain[0].from;
      say('identity.case.report.handover.' + old.why, { old: detName(old), name: detName(next), age: old.age, tenure, n: next.n }, 'warn');
      LU.events.emit('news:item', { key: 'news.identity.case.' + old.why, vars: { name: detName(old), tenure, span: spanText(old.to - opened) }, w: old.why === 'retired' ? 1 : 2 });
    }
  }

  /** 퇴직 형사: 편지, 죽음과 수첩 */
  function advanceRetiree(d0, d1, say) {
    const s = st();
    const c = cs();
    const R = c.retiree;
    if (!R) return;
    const dieDay = R.start + (R.dies - R.age0) * YEAR;
    if (dieDay <= d1) {
      c.retiree = null;
      s.heat = clamp(s.heat + RULE.det.notebook, 0, 100);
      say('identity.case.report.retireeDied', { old: detName(R), age: R.dies, name: detName(c.det) }, 'warn');
      LU.events.emit('news:item', { key: 'news.identity.case.obituary', vars: { name: detName(R), age: R.dies }, w: 2 });
      LU.events.emit('identity:notebook', {});
      return;
    }
    if (LU.rng.random() < 1 - Math.pow(1 - RULE.det.letter, Math.max(0, d1 - d0))) {
      say('identity.case.report.letter', { old: detName(R), age: Math.floor(ageOf(R, d1)) }, 'warn');
    }
  }

  /** 위조 시신이 다른 사람으로 밝혀진다 */
  function advanceDna(days, say) {
    const s = st();
    const d = today();
    for (const f of s.files) {
      if (f.named) continue;
      const years = Math.max(0, (d - f.day) / YEAR);
      const rate = RULE.dna * Math.min(3, 1 + years / 10);
      if (LU.rng.random() >= 1 - Math.exp((-rate * days) / YEAR)) continue;
      f.named = true;
      f.doubted = true;
      s.heat = clamp(s.heat + RULE.dnaJump, 0, 100);
      if (I().forged()) s.trail = Math.max(s.trail, I().RULE.trail.doubted);
      const span = spanText(d - f.day);
      say('identity.case.report.bodyNamed', { span }, 'warn');
      LU.events.emit('news:item', { key: 'news.identity.case.bodyNamed', vars: { span }, w: 3 });
      LU.events.emit('identity:bodyNamed', { years: Math.floor(years) });
    }
  }

  /* ---------- 체포 ---------- */
  function cooling() {
    const c = cs();
    return c.lastArrest != null && today() - c.lastArrest < RULE.arrest.cooldown;
  }

  /** 체포. say가 없으면 다음 정산 보고에 싣는다 */
  function arrest(why, say, V) {
    const s = st();
    const c = cs();
    if (!isUndying() || c.stage < 3 || cooling()) return null;
    const B = board();
    c.arrests += 1;
    c.lastArrest = today();
    const e = { by: 'detective', why, undying: true, files: s.files.length, records: B.deaths, years: B.years, arrests: c.arrests, held: false };
    LU.events.emit('identity:arrested', e);
    photo('arrest', V);
    const tell = say || ((key, v, level) => s.log.push({ key, vars: v, level }));
    const v = { name: detName(c.det), n: B.deaths, years: B.years };
    tell('identity.case.report.arrested', v, 'warn');
    s.fresh.push({ key: 'identity.case.fresh.arrested', vars: v });
    if (e.held) {
      LU.events.emit('news:item', { key: 'news.identity.case.arrested', vars: v, w: 3 });
    } else {
      tell('identity.case.report.released', v, 'warn');
      LU.events.emit('news:item', { key: 'news.identity.case.released', vars: v, w: 3 });
    }
    return e;
  }

  /* ---------- 상태 ---------- */
  function sync() {
    const c = st().case;
    const on = !!(c && c.stage >= 3);
    if (on && !LU.conditions.has('theorized')) LU.conditions.apply('theorized', { severity: 1, src: 'identity' });
    else if (!on && LU.conditions.has('theorized')) LU.conditions.remove('theorized');
  }

  /* ---------- 정산 (npc 단계, identity.js 다음) ---------- */
  LU.settle.on('npc', (ctx) => {
    const s = st();
    const c = cs();
    const V = vars();
    const d = today();
    const say = (key, v, level) => ctx.report(key, v, level || 'info');
    const B0 = board();
    const want = stageOf(B0);
    // 사건이 열린다
    if (!c.det && (want >= 1 || s.heat >= I().RULE.heat.show)) openCase(d, say);
    if (c.det) {
      const from = c.lastDay == null ? d : c.lastDay;
      if (d > from) {
        advanceDna(d - from, say);
        advanceDetectives(from, d, say);
        advanceRetiree(from, d, say);
      }
      c.lastDay = d;
      s.detective = { f: c.det.f, l: c.det.l };
    }
    // 사진판 단계
    const B = board();
    const stage = Math.max(c.stage, stageOf(B));
    if (stage > c.stage) {
      for (let k = c.stage + 1; k <= stage; k++) {
        if (k < 2 || c.told[k]) continue;
        c.told[k] = true;
        say('identity.case.report.stage.' + k, { name: detName(c.det), n: B.deaths, pairs: B.pairs, years: B.years }, 'warn');
        LU.events.emit('news:item', { key: 'news.identity.case.stage.' + k, vars: { n: B.deaths, years: B.years }, w: k });
        if (k === 3) LU.events.emit('identity:theory', { years: B.years });
      }
      c.stage = stage;
    }
    // 본명으로 사는 죽지 않는 몸: 검문은 곧 체포
    if (c.stage >= 3 && isUndying() && !I().forged() && s.heat >= I().RULE.heat.stop && !cooling()) {
      const lawHeat = Math.max(0.2, LU.mod.value('law.heat', 1));
      const p = I().RULE.heat.stopRate * lawHeat * RULE.stopMul;
      if (LU.rng.random() < 1 - Math.pow(1 - clamp01(p), ctx.days)) {
        s.stops += 1;
        const sim = s.files.concat(c.photos).reduce((a, f) => Math.max(a, I().similarity(f, V)), 0);
        if (LU.rng.random() < RULE.arrest.realPass * (1 - sim)) {
          say('identity.case.report.stoppedReal', { name: detName(c.det) }, 'warn');
          LU.events.emit('identity:stopped', { real: true });
        } else arrest('detective', say, V);
      }
    }
    sync();
  });

  /* ---------- 사진이 붙는 자리 ---------- */
  const safe = (fn) => (e) => {
    try {
      if (started() && st()) fn(e || {});
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  };
  LU.events.on('undying:revived', safe((e) => {
    if (e.cause !== 'hospital') return;
    photo('hospital');
    st().log.push({ key: 'identity.case.report.hospital', vars: { n: board().hospital }, level: 'warn' });
  }));
  LU.events.on('identity:stopped', safe(() => photo('stop')));
  // 새 얼굴이 주민 기록에 올라가면 맡은 형사가 그 사진을 받는다(얼굴 고치기 시스템)
  LU.events.on('sculpt:registered', safe(() => {
    if (st().case && st().case.photos.length) photo('sculpt');
  }));
  LU.events.on('identity:outed', safe(() => photo('outed')));
  LU.events.on('identity:exposed', safe((e) => {
    const c = cs();
    if (!e.undying || c.stage < 3 || cooling()) return;
    if (e.why === 'detective' || LU.rng.random() < RULE.arrest.onExpose) arrest(e.why);
  }));

  /* ---------- 화면 ---------- */
  LU.panel.add({
    id: 'identityCase',
    icon: 'idcard',
    order: 16.6, // 신분 다음
    html(V, esc) {
      if (!started()) return '';
      const s = st();
      const c = s.case;
      if (!c || !c.det) return '';
      const d = today();
      const B = board();
      let h = '<h4>' + esc(LU.t('identity.case.title')) + '</h4>';
      h += '<p>' + esc(LU.t('identity.case.detLine', { name: detName(c.det), age: Math.floor(ageOf(c.det, d)), n: c.det.n, left: Math.max(0, Math.ceil(RULE.det.retire - ageOf(c.det, d))) })) + '</p>';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      let ul = li(c.stage >= 3 ? 'red' : c.stage >= 2 ? 'gold' : '', LU.t('identity.case.stage.' + Math.max(1, c.stage)), LU.t('identity.case.board', { deaths: B.deaths, seen: B.seen }) + (B.hospital ? ' ' + LU.t('identity.case.boardHospital', { hospital: B.hospital }) : ''));
      if (B.pairs) ul += li(c.stage >= 3 ? 'red' : '', LU.t('identity.case.pairs', { pairs: B.pairs }), LU.t('identity.case.pairsDesc', { span: spanText(B.span * YEAR) }));
      if (c.retiree) ul += li('red', LU.t('identity.case.retiree', { name: detName(c.retiree), age: Math.floor(ageOf(c.retiree, d)) }), LU.t('identity.case.retireeDesc'));
      if (c.arrests) ul += li('red', LU.t('identity.case.arrests', { n: c.arrests }), cooling() ? LU.t('identity.case.cooling', { days: RULE.arrest.cooldown - (d - c.lastArrest) }) : '');
      h += '<ul class="lu-conds">' + ul + '</ul>';
      if (c.chain.length) h += '<p class="lu-muted">' + esc(LU.t('identity.case.chain', { list: c.chain.slice(-4).map((p) => detName(p) + LU.t('identity.case.why.' + p.why, { age: p.age })).join(', ') })) + '</p>';
      return h;
    },
  });

  Object.assign(LU.identity, { CASE: RULE, caseHeat, stopMul, board, pairSim, photo, arrest, caseOf: cs });
})(globalThis.LU);
