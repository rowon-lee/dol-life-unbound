/* 법률·범죄 (P4). 원본 DoL의 범죄 수치·체포·형벌(칼 씌우기·사회봉사·감옥)은 그대로 두고,
 * 그 위에 실제 사법 절차가 남기는 것들을 얹는다. 분위기대로 한 번 걸리면 오래 따라다닌다.
 *
 *   전과   원본이 형을 내리면(Police Community Start·Police Pillory Start·Police Prison Intro 패시지) 기록이 남는다.
 *          모드 법원 판결도 같다. 형의 실효(실제 법): 벌금 2년, 사회봉사 3년, 집행유예 유예기간 + 2년, 칼 씌우기 5년, 실형 10년.
 *          전과 상태(record, 심각도 = 가장 무거운 기록)가 채용(career.hire)·인상·신용을 깎고,
 *          직업 시스템이 결격 기준(career/jobs.js CLEAN)으로 입사를 막거나 당연퇴직시킨다.
 *   벌금   원본 사회봉사·칼 씌우기에는 약식명령 벌금이 같이 나온다(형사 비용, 범죄 합계 × 5펜스, 물가).
 *          30일 안에 경찰서·법원에서 낸다. 7일 안에는 법원에 정식재판을 청구할 수 있다.
 *          기한을 넘기면 노역장 유치 수배: 원본 범죄 수치(obstruction)가 오르고 수배 상태(wanted)가 된다.
 *          원본 경찰이 잡아 형을 내리면 그 벌금은 몸으로 치른 것으로 친다. 늦게라도 내면 모드가 올린 몫을 되돌린다.
 *   재판   모드 법원(LU Court, 클리프 거리 시청 옆). 사건: 정식재판(벌금 다툼), 형사(모드에서 잡힌 범죄 전과자),
 *          민사(병원·은행 추심이 내는 지급명령). 재판일(평일) 10~16시에 출석한다. 변호사(사선·국선)와
 *          법 지식(보정치 law.defense: 변호사·법관·검사 직위, 법학과)이 결과를 돕는다.
 *          안 나가면: 정식재판은 취하, 형사는 구인장(수배), 민사는 의제자백으로 진다.
 *          민사에서 지면 판결 채무: 계좌 압류(law:seize), 급여 압류(보정치 econ.garnish), 압류한 돈은 채권자에게(law:paid).
 *          형사 실형이면 법정 구속: 원본 범죄 수치를 형기(합계 / 250일)만큼 올리고 원본 감옥으로 보낸다.
 *   피해   거리에서 강도를 당하면(city:mugged) 경찰서에 신고할 수 있다. 잡히는 일은 거의 없다.
 *   연구   연구소 시스템이 죽지 않는 몸을 연구 대상으로 청구하면(lab:petition { why, weight }) 비공개 심리(research)가 열린다.
 *          지면 특수 보호 처분, 안 나가면 궐석으로 같은 처분: law:committed { absent } → 연구소가 데려간다.
 *          연구소에 갇혀 있는 동안(상태 inLab) 다른 재판은 미뤄지고, 끌려가면(lab:taken) 연구 심리는 닫힌다.
 * 정산은 social 단계(관계·사건). 다른 시스템과는 상태·보정치·이벤트·결제 창구로만 이어진다. */
(function (LU) {
  'use strict';

  const DAY = 1440;
  const LAW = {
    // 원본 형벌 패시지 → 기록 종류
    sentence: { 'Police Community Start': 'community', 'Police Pillory Start': 'pillory', 'Police Prison Intro': 'prison' },
    cell: 'Police Cell', // 원본 판결실. 여기서 범죄 수치를 미리 적어 둔다(형벌 패시지에서 지워질 수 있어서)
    // 기록 종류: 무게(전과 상태 심각도), 실효 기간(일)
    kinds: {
      deferred: { w: 0.1, days: 730 }, // 선고유예
      fine: { w: 0.3, days: 730 },
      community: { w: 0.4, days: 1095 },
      suspended: { w: 0.6, days: 730 }, // 집행유예: 유예기간 + 2년(공무원 결격 기준). 유예기간은 판결 때 더한다
      pillory: { w: 0.6, days: 1825 },
      prison: { w: 1, days: 3650 },
    },
    fineRate: 5, // 약식명령 벌금 = 원본 범죄 합계 × 5펜스
    fineMin: 3000,
    fineMax: 60000,
    // 경찰서 처벌이 갚아 주는 수배 벌금(펜스, 물가 곱함). 감옥은 전부
    serve: { community: 20000, pillory: 50000 },
    fineDue: 30,
    contestDays: 7, // 정식재판 청구 기한
    warrantBase: 400, // 미납 수배 때 올리는 원본 범죄 수치(+ 벌금 £1당 2)
    hearing: { contest: [14, 28], criminal: [14, 28], civil: [21, 35], research: [14, 28] },
    hearingHours: [10, 16], // 출석 가능 시각(시작)
    open: [9, 18], // 법원 문 여는 시각(평일)
    fee: { private: { criminal: 150000, civil: 80000, contest: 40000, research: 300000 }, poor: 50000 },
    // 연구 대상 심리(연구소 시스템의 청구): 기각 확률 = 기본 − 청구 무게 + 변호, 그 밖에는 특수 보호 처분(연구소로 이송)
    research: { dismiss: 0.25, weight: 0.15, defense: 0.6, min: 0.03 }, // 수임료(펜스), 국선 기준(가진 돈)
    lawyer: { private: 0.25, public: 0.08 },
    costs: 0.12, // 민사 패소 소송비용
    interest: 0.12, // 소송촉진법 지연이자(연)
    garnish: { full: 0.5, part: 0.25 }, // 급여 압류 몫(전부 인용·분할)
    seizeEvery: 28,
    victimSolve: 0.004, // 신고한 강도가 잡힐 확률(하루)
    victimClose: 90,
    victimReport: 14, // 이 날 안에만 신고를 받는다
    jail: [30, 90], // 실형 일수
    plead: 0.7, // 죄를 다 인정한 사건(총대)이 판결 점수에 더하는 몫: 거의 실형
  };

  LU.conditions.define({
    id: 'record',
    effects: [
      { stat: 'career.hire', add: -0.3 },
      { stat: 'social.impression', mul: 0.85 },
      { stat: 'econ.creditBonus', add: -50 },
      { stat: 'mind.mood', add: -6 },
    ],
  });
  LU.conditions.define({ id: 'wanted', effects: [{ stat: 'mind.mood', add: -10 }, { stat: 'mind.stressPerHour', add: 8 }] });
  LU.conditions.define({ id: 'probation', effects: [{ stat: 'mind.stressPerHour', add: 3 }, { stat: 'career.hire', add: -0.1 }] });
  LU.conditions.define({ id: 'onTrial', effects: [{ stat: 'mind.mood', add: -8 }, { stat: 'mind.stressPerHour', add: 6 }] });
  LU.conditions.define({ id: 'garnish', effects: [{ stat: 'econ.garnish', add: 0.5 }, { stat: 'mind.mood', add: -8 }, { stat: 'econ.creditBonus', add: -40 }] });
  LU.conditions.define({ id: 'fineOverdue', effects: [{ stat: 'mind.mood', add: -5 }, { stat: 'mind.stressPerHour', add: 4 }] });

  const st = () => LU.state.sys('law');
  const today = () => LU.state.core().day;
  const now = () => LU.clock.now();
  const money = (p) => LU.game.money(p);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const randInt = (a, b) => a + Math.floor(LU.rng.random() * (b - a + 1));
  const round10 = (p) => Math.round(p / 1000) * 1000; // £10 단위

  function vars(V) {
    return V || (typeof State !== 'undefined' && State.variables ? State.variables : null);
  }

  const sys = LU.registerSystem({
    id: 'law',
    LAW,
    init() {
      return { next: 1, record: [], fines: [], cases: [], judgments: [], victims: [], scene: null, pend: null, last: null, added: 0, probation: null, caught: 0, log: [], past: [] };
    },
    migrate(s, from) {
      // 16: 옛 이름 보관함(신분 시스템)
      if (from < 16 && !s.past) s.past = [];
    },
  });

  /* ---------- 전과 ---------- */
  const active = (r, d) => r.until > (d == null ? today() : d);

  function recordSev(d) {
    let sev = 0;
    for (const r of st().record) if (active(r, d)) sev = Math.max(sev, (LAW.kinds[r.kind] || LAW.kinds.fine).w);
    return sev;
  }

  /** 기록을 남긴다. opts: { crimes, days(실효 기간 덮어쓰기), src } */
  function addRecord(kind, opts) {
    opts = opts || {};
    const s = st();
    const K = LAW.kinds[kind] || LAW.kinds.fine;
    const d = today();
    const r = { n: s.next++, day: d, kind, until: d + (opts.days != null ? opts.days : K.days), src: opts.src || 'dol' };
    if (opts.crimes && opts.crimes.length) r.crimes = opts.crimes.slice(0, 3);
    s.record.unshift(r);
    if (s.record.length > 20) s.record.length = 20;
    sync();
    if (kind === 'fine' || kind === 'deferred') LU.events.emit('law:fined', { kind });
    else LU.events.emit('law:convicted', { kind, sev: K.w });
    if (kind === 'prison') LU.events.emit('law:jailed', {});
    // 무거운 형은 지역 신문에 실린다(이름은 빼고). 칼 씌우기는 다들 봤다
    if (K.w >= 0.6) {
      LU.events.emit('news:item', { key: 'news.you.' + kind, w: 4 });
      if (LU.conditions.def('rumor')) LU.conditions.apply('rumor', { severity: 1, until: now() + 14 * DAY, src: 'law' });
    }
    return r;
  }

  /** 범죄 수치가 큰 종류부터 */
  function topCrimes(types) {
    return Object.keys(types || {})
      .filter((k) => types[k] > 0)
      .sort((a, b) => types[b] - types[a]);
  }

  /* ---------- 벌금 ---------- */
  function issueFine(amount, why, opts) {
    opts = opts || {};
    const s = st();
    const d = today();
    // 경찰서장·법원장 노선(도시 권력: 단속·엄벌·물렁함)이 보정치 law.fine으로 곱한다
    amount = LU.mod.value('law.fine', amount);
    const f = { n: s.next++, amount: Math.round(amount), why, day: d, due: d + LAW.fineDue, contest: null, warrant: 0 };
    s.fines.push(f);
    s.log.push({ key: 'law.report.fined', vars: { n: f.n, amount: money(f.amount), why: LU.t('law.why.' + why), days: LAW.fineDue }, level: 'warn' });
    sync();
    return f;
  }

  function fineOf(n) {
    return st().fines.find((f) => f.n === n);
  }

  /** 수배를 걸며 올린 원본 범죄 수치를 되돌린다(늦게라도 냈을 때) */
  function liftWarrant(pts, V) {
    const s = st();
    const back = Math.min(pts, s.added);
    if (back > 0) {
      LU.game.crime('obstruction', -back, V);
      s.added -= back;
    }
  }

  function payFine(n, V) {
    V = vars(V);
    const f = fineOf(n);
    if (!f || f.contest) return null;
    const how = LU.pay.charge(f.amount, V, 'fine');
    if (!how) return null;
    const s = st();
    s.fines.splice(s.fines.indexOf(f), 1);
    if (f.warrant) liftWarrant(f.warrant, V);
    sync();
    return f;
  }

  /* ---------- 사건 ---------- */
  function weekdayOnOrAfter(d) {
    for (let i = 0; i < 7; i++) {
      const wd = LU.clock.weekDay(d + i);
      if (wd >= 2 && wd <= 6) return d + i;
    }
    return d;
  }

  function newCase(type, extra) {
    const s = st();
    const [a, b] = LAW.hearing[type];
    const c = Object.assign({ n: s.next++, type, filed: today(), hearing: weekdayOnOrAfter(today() + randInt(a, b)), lawyer: null, missed: 0, warrant: 0 }, extra || {});
    s.cases.push(c);
    sync();
    return c;
  }

  const caseOf = (n) => st().cases.find((c) => c.n === n);

  /** 정식재판 청구: 벌금 n번을 다툰다 */
  function contest(n) {
    const f = fineOf(n);
    if (!f || f.contest || f.warrant || today() - f.day > LAW.contestDays) return null;
    const c = newCase('contest', { fine: n });
    f.contest = c.n;
    return c;
  }

  /** 민사: 채권자(med | bank)가 지급명령을 낸다. 같은 채권자 사건·판결이 이미 있으면 그대로 */
  function sue(creditor, amount) {
    const s = st();
    if (!(amount > 0)) return null;
    if (s.cases.some((c) => c.type === 'civil' && c.creditor === creditor) || s.judgments.some((j) => j.creditor === creditor)) return null;
    const c = newCase('civil', { creditor, claim: Math.round(amount) });
    s.log.push({ key: 'law.report.sued', vars: { who: LU.t('law.creditor.' + creditor), amount: money(c.claim), days: c.hearing - today() }, level: 'warn' });
    LU.events.emit('law:sued', { creditor });
    return c;
  }

  /** 형사 기소. opts.plead: 피고인이 죄를 다 인정한다(뒷골목 총대) → 판결이 무거운 쪽으로 기운다 */
  function charge(why, opts) {
    const c = newCase('criminal', Object.assign({ why }, opts && opts.plead ? { plead: true } : {}));
    st().log.push({ key: 'law.report.charged', vars: { why: LU.t('law.why.' + why), days: c.hearing - today() }, level: 'warn' });
    LU.events.emit('law:charged', {});
    return c;
  }

  /** 법 지식·변호사 */
  function defense(c) {
    const cred = Math.max((LU.conditions.get('credential', 'law') || {}).severity || 0, (LU.conditions.get('chipCred', 'law') || {}).severity || 0);
    let d = LU.mod.value('law.defense', 0) + 0.15 * cred;
    if (c && c.lawyer) d += LAW.lawyer[c.lawyer] || 0;
    return clamp(d, 0, 0.8);
  }

  function lawyerFee(c, kind) {
    if (kind === 'public') return 0;
    return round10(LU.pay.price(LAW.fee.private[c.type] || LAW.fee.private.civil));
  }

  /** 국선변호인: 형사 사건이고 가진 돈이 기준보다 적을 때 */
  function publicOk(c, V) {
    return (c.type === 'criminal' || c.type === 'research') && !LU.pay.canPay(LU.pay.price(LAW.fee.poor), vars(V));
  }

  function hire(n, kind, V) {
    const c = caseOf(n);
    if (!c || c.lawyer) return null;
    if (kind === 'public') {
      if (!publicOk(c, V)) return null;
      c.lawyer = 'public';
      return { fee: 0 };
    }
    const fee = lawyerFee(c, 'private');
    if (!LU.pay.charge(fee, vars(V), 'lawyer')) return null;
    c.lawyer = 'private';
    return { fee };
  }

  /* ---------- 판결 ---------- */
  function closeCase(c) {
    const s = st();
    const i = s.cases.indexOf(c);
    if (i >= 0) s.cases.splice(i, 1);
  }

  /** 정식재판: 무죄·감액·유지·증액(형종상향은 안 되고 액수는 오를 수 있다) */
  function verdictContest(c) {
    const f = fineOf(c.fine);
    closeCase(c);
    if (!f) return { key: 'law.verdict.contest.gone' };
    f.contest = null;
    f.due = Math.max(f.due, today() + 14);
    const r = LU.rng.random() - defense(c) * 0.5;
    if (r < 0.1) {
      const s = st();
      s.fines.splice(s.fines.indexOf(f), 1);
      // 그 벌금과 같은 날의 원본 기록 하나를 지운다(무죄)
      const rec = s.record.find((x) => x.day === f.day && x.kind !== 'prison');
      if (rec) s.record.splice(s.record.indexOf(rec), 1);
      LU.events.emit('law:acquitted', {});
      sync();
      return { key: 'law.verdict.contest.acquit' };
    }
    if (r < 0.4) {
      f.amount = round10(f.amount / 2);
      return { key: 'law.verdict.contest.cut', vars: { amount: money(f.amount) } };
    }
    if (r < 0.85) return { key: 'law.verdict.contest.same', vars: { amount: money(f.amount) } };
    f.amount = round10(f.amount * 1.3);
    return { key: 'law.verdict.contest.up', vars: { amount: money(f.amount) } };
  }

  /** 실형: 원본 범죄 수치를 형기만큼 올린다(원본 감옥 형기 = 합계 / 250일). 큰 종류부터 채운다 */
  function jailCrime(days, V) {
    const need = days * 250 - LU.game.crimes(V).total;
    let left = Math.max(0, need);
    for (const k of ['thievery', 'petty', 'obstruction', 'trespassing', 'destruction', 'resisting', 'assault']) {
      if (left <= 0) break;
      left -= LU.game.crime(k, left, V);
    }
    return Math.max(0, need) - left;
  }

  /** 형사: 전과·집행유예가 무겁게 친다 */
  function verdictCriminal(c, V) {
    const s = st();
    closeCase(c);
    const priors = s.record.filter((r) => active(r) && r.kind !== 'deferred').length;
    const onProbation = s.probation != null && today() < s.probation;
    const score = LU.rng.random() * 0.6 + 0.22 * priors + (onProbation ? 0.5 : 0) - defense(c) * 0.6 + (c.missed ? 0.15 : 0) + (c.plead ? LAW.plead : 0);
    if (score < 0.12) {
      addRecord('deferred', { src: 'court', crimes: [c.why] });
      return { key: 'law.verdict.criminal.deferred' };
    }
    if (score < 0.45) {
      const amount = round10(LU.pay.price(randInt(30, 80) * 1000));
      addRecord('fine', { src: 'court', crimes: [c.why] });
      issueFine(amount, 'court');
      return { key: 'law.verdict.criminal.fine', vars: { amount: money(amount) } };
    }
    if (score < 0.8 && !onProbation) {
      const months = randInt(4, 10);
      const years = randInt(1, 2);
      s.probation = today() + years * 365;
      addRecord('suspended', { src: 'court', crimes: [c.why], days: LAW.kinds.suspended.days + years * 365 });
      return { key: 'law.verdict.criminal.suspended', vars: { months, years } };
    }
    const days = randInt(LAW.jail[0], LAW.jail[1]);
    jailCrime(days, V);
    s.probation = null;
    addRecord('prison', { src: 'court', crimes: [c.why] });
    return { key: onProbation ? 'law.verdict.criminal.revoked' : 'law.verdict.criminal.prison', vars: { days }, jail: days };
  }

  /** 판결 채무를 만든다: 계좌를 바로 압류하고 급여를 압류한다 */
  function judgment(creditor, claim, rate, V, filed) {
    const s = st();
    const years = Math.max(0, (today() - (filed != null ? filed : today())) / 365);
    const owed = Math.round(claim * (1 + LAW.interest * years));
    const j = { n: s.next++, creditor, owed, costs: Math.round(claim * LAW.costs), rate, day: today(), seized: today() };
    s.judgments.push(j);
    LU.events.emit('law:judgment', { creditor });
    seize(j, V);
    sync();
    return j;
  }

  function seize(j, V) {
    const e = { amount: j.owed + j.costs, taken: 0 };
    LU.events.emit('law:seize', e);
    j.seized = today();
    if (e.taken > 0) {
      applyPaid(e.taken, V, j);
      st().log.push({ key: 'law.report.seized', vars: { amount: money(e.taken), who: LU.t('law.creditor.' + j.creditor) }, level: 'warn' });
    }
    return e.taken;
  }

  /** 압류한 돈을 판결 채무에: 소송비용 먼저, 나머지는 채권자에게. 채권자 빚이 이미 없으면 판결도 끝 */
  function applyPaid(amount, V, only) {
    const s = st();
    let left = Math.round(amount);
    for (const j of s.judgments.slice()) {
      if (left <= 0) break;
      if (only && j !== only) continue;
      const c = Math.min(left, j.costs);
      j.costs -= c;
      left -= c;
      if (left > 0 && j.owed > 0) {
        const want = Math.min(left, j.owed);
        const e = { creditor: j.creditor, amount: want, applied: 0 };
        LU.events.emit('law:paid', e);
        const got = Math.min(want, e.applied || 0);
        j.owed -= got;
        left -= got;
        if (got < want) j.owed = 0; // 채권자 쪽 빚이 다 갚아졌다
      }
      if (j.owed <= 0 && j.costs <= 0) {
        s.judgments.splice(s.judgments.indexOf(j), 1);
        s.log.push({ key: 'law.report.judgmentDone', vars: { who: LU.t('law.creditor.' + j.creditor) } });
      }
    }
    if (left > 0) LU.pay.income(left, vars(V), 'refund'); // 더 가져간 돈은 돌려준다
    sync();
    return amount - left;
  }

  /** 민사: 기각은 드물고, 대개 진다. 출석하고 변호사가 있으면 분할로 */
  function verdictCivil(c, V) {
    closeCase(c);
    const r = LU.rng.random() - defense(c) * 0.5;
    if (r < 0.06) return { key: 'law.verdict.civil.dismissed' };
    const part = r < 0.5;
    const j = judgment(c.creditor, c.claim, part ? LAW.garnish.part : LAW.garnish.full, V, c.filed);
    return { key: part ? 'law.verdict.civil.part' : 'law.verdict.civil.full', vars: { amount: money(j.owed + j.costs) } };
  }

  /** 연구 대상 심리: 대개 특수 보호 처분. 지면 law:committed */
  function verdictResearch(c, absent) {
    closeCase(c);
    const R = LAW.research;
    const p = clamp(R.dismiss - R.weight * (c.weight || 0) + R.defense * (absent ? 0 : defense(c)) * 0.5, R.min, 0.9);
    sync();
    if (!absent && LU.rng.random() < p) {
      LU.events.emit('law:researchDismissed', {});
      return { key: 'law.verdict.research.dismissed' };
    }
    LU.events.emit('law:committed', { why: c.why, absent: !!absent });
    return { key: absent ? 'law.verdict.research.absent' : 'law.verdict.research.committed', lab: true };
  }

  /** 재판에 나간다 → 판결 { key, vars, jail?, lab? } */
  function attend(n, V) {
    const c = caseOf(n);
    if (!c || c.hearing !== today()) return null;
    if (c.type === 'contest') return verdictContest(c);
    if (c.type === 'research') return verdictResearch(c, false);
    if (c.type === 'civil') return verdictCivil(c, V);
    if (c.warrant) {
      liftWarrant(c.warrant, V);
      c.warrant = 0;
    }
    return verdictCriminal(c, V);
  }

  /* ---------- 원본 형벌 ---------- */
  function onPassage(V, passage) {
    const s = st();
    if (passage === LAW.cell) {
      s.pend = { day: today(), crimes: LU.game.crimes(V) };
      return;
    }
    const kind = LAW.sentence[passage];
    if (!kind) return;
    if (s.last && s.last.p === passage && now() - s.last.t < 6 * 60) return; // 새로고침·되돌아오기
    s.last = { p: passage, t: now() };
    const snap = s.pend && today() - s.pend.day <= 1 ? s.pend.crimes : LU.game.crimes(V);
    s.pend = null;
    const crimes = topCrimes(snap.types);
    addRecord(kind, { crimes, src: 'dol' });
    // 벌금을 몸으로 치렀다(노역장 유치): 수배 걸린 벌금을 형의 무게만큼(LAW.serve, 감옥은 전부) 갚은 것으로 친다.
    // 사회봉사·공개 처벌로 큰 벌금을 지우던 구멍을 막는다: 남은 돈은 그대로 수배 벌금으로 남는다
    let cap = kind === 'prison' ? Infinity : LU.pay.price(LAW.serve[kind] || 0);
    let served = 0;
    for (const f of s.fines.filter((x) => x.warrant).sort((a, b) => a.day - b.day)) {
      if (cap <= 0) break;
      const take = Math.min(cap, f.amount);
      cap -= take;
      f.amount -= take;
      if (f.amount <= 0) {
        s.fines.splice(s.fines.indexOf(f), 1);
        served++;
      }
    }
    const left = s.fines.filter((x) => x.warrant).reduce((a, x) => a + x.amount, 0);
    if (served) s.log.push({ key: 'law.report.served', vars: { n: served } });
    if (left > 0) s.log.push({ key: 'law.report.servedLeft', vars: { amount: LU.game.money(left) } });
    s.added = 0;
    for (const c of s.cases) c.warrant = 0;
    if (kind === 'prison') s.probation = null; // 집행유예도 끝(실효)
    else {
      const amount = clamp(round10(snap.total * LAW.fineRate), LAW.fineMin, LAW.fineMax);
      issueFine(round10(LU.pay.price(amount)), 'summary');
    }
    sync();
  }

  /* ---------- 상태 맞추기 ---------- */
  function sync() {
    const s = st();
    const d = today();
    if (d == null) return;
    const sev = recordSev(d);
    if (sev > 0) LU.conditions.apply('record', { severity: sev, src: 'law' });
    else if (LU.conditions.has('record')) LU.conditions.remove('record');
    const wanted = s.fines.some((f) => f.warrant) || s.cases.some((c) => c.warrant);
    if (wanted) LU.conditions.apply('wanted', { severity: 1, src: 'law' });
    else if (LU.conditions.has('wanted')) LU.conditions.remove('wanted');
    const over = s.fines.some((f) => !f.contest && d > f.due);
    if (over || s.fines.length) LU.conditions.apply('fineOverdue', { severity: over ? 1 : 0.3, src: 'law' });
    else if (LU.conditions.has('fineOverdue')) LU.conditions.remove('fineOverdue');
    if (s.probation != null && d < s.probation) LU.conditions.apply('probation', { severity: 1, src: 'law' });
    else {
      if (s.probation != null) s.probation = null;
      if (LU.conditions.has('probation')) LU.conditions.remove('probation');
    }
    const trial = s.cases.some((c) => c.type === 'criminal' || c.type === 'research');
    if (trial) LU.conditions.apply('onTrial', { severity: 1, src: 'law' });
    else if (LU.conditions.has('onTrial')) LU.conditions.remove('onTrial');
    const rate = s.judgments.reduce((a, j) => Math.max(a, j.rate), 0);
    if (rate > 0) LU.conditions.apply('garnish', { severity: rate / 0.5, src: 'law' });
    else if (LU.conditions.has('garnish')) LU.conditions.remove('garnish');
  }

  /* ---------- 정산 (social 단계) ---------- */
  LU.settle.on('social', (ctx) => {
    const s = st();
    const d = today();
    const V = vars();
    // 벌금 기한: 넘기면 노역장 유치 수배
    for (const f of s.fines) {
      if (f.contest || f.warrant || d <= f.due) continue;
      const pts = LAW.warrantBase + Math.floor(f.amount / 100) * 2;
      const got = LU.game.crime('obstruction', pts, V);
      f.warrant = Math.max(1, got);
      s.added += got;
      ctx.report('law.report.warrant', { n: f.n, amount: money(f.amount) }, 'warn');
      LU.events.emit('law:warrant', {});
    }
    // 재판일을 넘긴 사건
    for (const c of s.cases.slice()) {
      if (d <= c.hearing) continue;
      if ((V && V.location === 'prison') || LU.conditions.has('inLab')) {
        c.hearing = weekdayOnOrAfter(d + 14); // 갇혀 있으면 미뤄진다
        continue;
      }
      if (c.type === 'contest') {
        closeCase(c);
        const f = fineOf(c.fine);
        if (f) {
          f.contest = null;
          f.due = Math.max(f.due, d + 7);
        }
        ctx.report('law.report.contestDropped', { n: c.fine }, 'warn');
      } else if (c.type === 'research') {
        verdictResearch(c, true);
        ctx.report('law.report.researchAbsent', null, 'warn');
      } else if (c.type === 'civil') {
        const j = judgment(c.creditor, c.claim, LAW.garnish.full, V, c.filed);
        closeCase(c);
        ctx.report('law.report.default', { who: LU.t('law.creditor.' + c.creditor), amount: money(j.owed + j.costs) }, 'warn');
      } else {
        c.missed += 1;
        c.hearing = weekdayOnOrAfter(d + randInt(10, 20));
        if (!c.warrant) {
          const got = LU.game.crime('obstruction', LAW.warrantBase + 200, V);
          c.warrant = Math.max(1, got);
          s.added += got;
          LU.events.emit('law:warrant', {});
        }
        ctx.report('law.report.noShow', { days: c.hearing - d }, 'warn');
      }
    }
    // 판결 채무: 주기마다 계좌를 다시 압류
    for (const j of s.judgments.slice()) if (d - j.seized >= LAW.seizeEvery) seize(j, V);
    // 피해 신고
    for (const v of s.victims.slice()) {
      if (v.status !== 'open') continue;
      if (v.reported && LU.rng.random() < 1 - Math.pow(1 - LAW.victimSolve, ctx.days)) {
        v.status = 'solved';
        const back = Math.floor(v.amount / 2);
        if (back > 0) LU.pay.income(back, V, 'recovered');
        ctx.report('law.report.solved', { amount: money(back) });
      } else if (d - v.day > LAW.victimClose) {
        v.status = 'closed';
        if (v.reported) ctx.report('law.report.unsolved');
      }
    }
    s.victims = s.victims.filter((v) => v.status === 'open' || d - v.day <= LAW.victimClose + 30).slice(0, 8);
    // 집행유예가 끝났다
    if (s.probation != null && d >= s.probation) {
      s.probation = null;
      ctx.report('law.report.probationEnd');
    }
    // 재판이 코앞
    for (const c of s.cases) {
      const left = c.hearing - d;
      if (left >= 0 && left <= 2) ctx.report(left === 0 ? 'law.report.hearingToday' : 'law.report.hearingSoon', { days: left, what: LU.t('law.case.' + c.type) }, 'warn');
    }
    for (const x of s.log) ctx.report(x.key, x.vars || null, x.level || 'info');
    s.log = [];
    sync();
  });

  /* ---------- 다른 시스템의 일 ---------- */
  // 개인파산(빚 시스템): 민사 판결·소송 중인 빚을 알리고, 면책되면 지운다.
  // 벌금, 세금, 일부러 남을 해친 피해 배상, 밀린 직원 급여는 파산으로 안 지워진다(NO_DISCHARGE).
  // 병원·은행 소송은 그쪽 장부(청구서·대출)가 이미 알리므로 소송비용만 센다
  const NO_DISCHARGE = ['tax', 'victims', 'victim', 'elite_victim', 'staff'];
  const BOOKED = ['med', 'bank'];
  LU.events.on('debt:tally', (q) => {
    try {
      const s = st();
      if (!q || !s) return;
      for (const j of s.judgments) {
        if (NO_DISCHARGE.indexOf(j.creditor) >= 0) continue;
        const n = (BOOKED.indexOf(j.creditor) >= 0 ? 0 : j.owed) + (j.costs || 0);
        if (n > 0) q.claims.push({ creditor: j.creditor, amount: n });
      }
      for (const c of s.cases) {
        if (c.type !== 'civil' || NO_DISCHARGE.indexOf(c.creditor) >= 0 || BOOKED.indexOf(c.creditor) >= 0) continue;
        if (c.claim > 0) q.claims.push({ creditor: c.creditor, amount: c.claim });
      }
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  LU.events.on('debt:discharged', () => {
    try {
      const s = st();
      s.judgments = s.judgments.filter((j) => NO_DISCHARGE.indexOf(j.creditor) >= 0);
      s.cases = s.cases.filter((c) => c.type !== 'civil' || NO_DISCHARGE.indexOf(c.creditor) >= 0);
      sync();
    } catch (err) {
      console.error('[LU] 파산 면책(법) 실패', err);
    }
  });
  LU.events.on('med:collections', (e) => {
    try {
      sue('med', e && e.amount);
    } catch (err) {
      console.error('[LU] 병원 소송 실패', err);
    }
  });
  LU.events.on('bank:collections', (e) => {
    try {
      sue('bank', e && e.amount);
    } catch (err) {
      console.error('[LU] 은행 소송 실패', err);
    }
  });
  LU.events.on('pay:garnished', (e) => {
    try {
      if (e && e.amount > 0) applyPaid(e.amount);
    } catch (err) {
      console.error('[LU] 급여 압류 실패', err);
    }
  });
  LU.events.on('city:mugged', (e) => {
    try {
      const s = st();
      s.victims.unshift({ n: s.next++, day: today(), amount: Math.round((e && e.amount) || 0), reported: false, status: 'open' });
      if (s.victims.length > 8) s.victims.length = 8;
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  /* ---------- 지하 연구소 (연구소 시스템) ---------- */
  // 연구 대상으로 청구됐다: 비공개 심리를 연다(이미 열려 있으면 그대로)
  LU.events.on('lab:petition', (e) => {
    try {
      const s = st();
      if (s.cases.some((c) => c.type === 'research')) return;
      const c = newCase('research', { why: (e && e.why) || 'records', weight: (e && e.weight) || 0 });
      s.log.push({ key: 'law.report.research', vars: { why: LU.t('law.researchWhy.' + c.why), days: c.hearing - today() }, level: 'warn' });
      LU.events.emit('law:charged', { kind: 'research' });
    } catch (err) {
      console.error('[LU] 연구 대상 청구(법) 실패', err);
    }
  });
  // 끌려갔다: 연구 심리는 더 열 필요가 없다
  LU.events.on('lab:taken', () => {
    try {
      const s = st();
      const n = s.cases.length;
      s.cases = s.cases.filter((c) => c.type !== 'research');
      if (s.cases.length !== n) sync();
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });

  /* ---------- 신분 (신분 시스템) ----------
   * 이름을 바꾸면 전과·벌금·사건·판결·집행유예는 옛 이름 보관함(past)으로 간다. 모드가 수배로 올린 원본 범죄 수치는 되돌리고,
   * 원본 범죄 수치도 얼굴만 아는 만큼 남긴다(세탁 절반, 사망 처리 2할). 들키면 보관함이 전부 돌아오고 공문서 위조 행사로 기소된다.
   * 재판일이 지난 사건은 다음 정산에서 불출석으로, 기한이 지난 벌금은 수배로 바로 이어진다. */
  const LEFT = { wash: 0.5, death: 0.2 }; // 원본 범죄 수치 중 남는 몫
  function washName(e, V) {
    V = vars(V);
    const s = st();
    if (!s.past) s.past = [];
    s.past.push({ gen: (e.gen || 1) - 1, record: s.record, fines: s.fines, cases: s.cases, judgments: s.judgments, probation: s.probation });
    if (s.past.length > 6) s.past.shift();
    if (s.added > 0) {
      LU.game.crime('obstruction', -s.added, V);
      s.added = 0;
    }
    const left = LEFT[e.kind] != null ? LEFT[e.kind] : LEFT.wash;
    const C = LU.game.crimes(V);
    for (const k of Object.keys(C.types)) if (C.types[k] > 0) LU.game.crime(k, -Math.round(C.types[k] * (1 - left)), V);
    s.record = [];
    s.fines = [];
    s.cases = [];
    s.judgments = [];
    s.probation = null;
    s.pend = null;
    sync();
  }
  function nameExposed() {
    const s = st();
    for (const p of s.past || []) {
      s.record = s.record.concat(p.record || []);
      s.fines = s.fines.concat(p.fines || []);
      s.cases = s.cases.concat(p.cases || []);
      s.judgments = s.judgments.concat(p.judgments || []);
      if (p.probation != null && (s.probation == null || p.probation > s.probation)) s.probation = p.probation;
    }
    s.record.sort((a, b) => b.day - a.day);
    if (s.record.length > 20) s.record.length = 20;
    s.past = [];
    charge('forgery');
    sync();
  }
  LU.events.on('identity:changed', (e) => {
    try {
      washName(e || {});
    } catch (err) {
      console.error('[LU] 신분 바꾸기(법) 실패', err);
    }
  });
  LU.events.on('identity:exposed', () => {
    try {
      nameExposed();
    } catch (err) {
      console.error('[LU] 신분 들킴(법) 실패', err);
    }
  });

  /* ---------- 상속(연금·상속 시스템) ----------
   * 옛 이름의 상속 재산에서 그 이름 앞 벌금과 판결 소송비용을 먼저 걷는다(creditor 'law').
   * 판결 원금은 은행·병원이 자기 빚으로 청구하니, 그쪽이 받은 만큼 같은 채권자의 판결 원금도 줄인다. */
  const pastOf = (gen) => (st().past || []).find((p) => p.gen === gen);
  LU.events.on('estate:open', (e) => {
    try {
      const p = e && pastOf(e.gen);
      if (!p) return;
      const n = (p.fines || []).reduce((a, f) => a + f.amount, 0) + (p.judgments || []).reduce((a, j) => a + (j.costs || 0), 0);
      if (n > 0) e.claims.unshift({ creditor: 'law', amount: n }); // 국가 채권이 먼저
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  LU.events.on('estate:paid', (e) => {
    try {
      const p = e && pastOf(e.gen);
      if (!p) return;
      let left = Math.round(e.amount || 0);
      if (e.creditor === 'law') {
        for (const f of p.fines || []) {
          const pay = Math.min(left, f.amount);
          f.amount -= pay;
          left -= pay;
        }
        p.fines = (p.fines || []).filter((f) => f.amount > 0);
        for (const j of p.judgments || []) {
          const pay = Math.min(left, j.costs || 0);
          j.costs -= pay;
          left -= pay;
        }
      } else {
        for (const j of p.judgments || []) {
          if (j.creditor !== e.creditor) continue;
          const pay = Math.min(left, j.owed);
          j.owed -= pay;
          left -= pay;
        }
      }
      p.judgments = (p.judgments || []).filter((j) => j.owed > 0 || j.costs > 0);
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 도시 권력: 버린 패트론이 누명을 씌우거나(frame), 떨어진 패트론이 희생양으로 내밀거나(bribery), 뒷일이 걸렸다(errand)
  LU.events.on('power:charge', (e) => {
    try {
      charge((e && e.why) || 'frame');
    } catch (err) {
      console.error('[LU] 권력 기소(법) 실패', err);
    }
  });
  // 뒷골목: 단속에 걸린 조직원(범죄단체 활동), 대신 들어가는 총대(plead)
  // 한탕: 지문·공범의 자백·일련번호 지폐로 뒤늦게 기소된다
  LU.events.on('heist:charge', (e) => {
    try {
      charge((e && e.why) || 'heist_pawn', e);
    } catch (err) {
      console.error('[LU] 한탕 기소(법) 실패', err);
    }
  });
  // 탈것: 딱지·무면허·무보험 같은 벌금, 뺑소니·도주·보험 사기 기소, 보험 없이 낸 사고의 손해배상
  LU.events.on('vehicle:fine', (e) => {
    try {
      if (e && e.amount > 0) issueFine(e.amount, e.why || 'vehicle_parking');
    } catch (err) {
      console.error('[LU] 탈것 벌금(법) 실패', err);
    }
  });
  LU.events.on('vehicle:charge', (e) => {
    try {
      charge((e && e.why) || 'vehicle_hitrun', e);
    } catch (err) {
      console.error('[LU] 탈것 기소(법) 실패', err);
    }
  });
  LU.events.on('vehicle:sued', (e) => {
    try {
      if (e && e.amount > 0) sue(e.creditor || 'victim', e.amount);
    } catch (err) {
      console.error('[LU] 탈것 소송(법) 실패', err);
    }
  });
  // 기자: 근거가 약한 기사로 걸린 명예훼손 소송
  LU.events.on('media:sued', (e) => {
    try {
      if (e && e.amount > 0) sue(e.creditor || 'corp_halcyon', e.amount);
    } catch (err) {
      console.error('[LU] 명예훼손 소송(법) 실패', err);
    }
  });
  // 기업 지배: 기업을 건드린 사람에게 거는 민사 소송
  LU.events.on('corp:sued', (e) => {
    try {
      if (e && e.amount > 0) sue(e.creditor || 'corp_halcyon', e.amount);
    } catch (err) {
      console.error('[LU] 기업 소송(법) 실패', err);
    }
  });
  // 사업체: 점검·단속·세무조사 벌금, 하우스·방화·세탁·조세 포탈 기소, 밀린 급여·월세 소송
  LU.events.on('business:fine', (e) => {
    try {
      if (e && e.amount > 0) issueFine(e.amount, e.why || 'biz_hygiene');
    } catch (err) {
      console.error('[LU] 사업체 벌금(법) 실패', err);
    }
  });
  LU.events.on('business:charge', (e) => {
    try {
      charge((e && e.why) || 'biz_tax_evasion', e);
    } catch (err) {
      console.error('[LU] 사업체 기소(법) 실패', err);
    }
  });
  LU.events.on('business:sued', (e) => {
    try {
      if (e && e.amount > 0) sue(e.creditor || 'landlord', e.amount);
    } catch (err) {
      console.error('[LU] 사업체 소송(법) 실패', err);
    }
  });
  // 부업·거리 사건: 불법 광고물·야바위 벌금, CCTV로 찾아온 기소(주운 지갑·쓰러진 사람·폭행·현금 수거책), 손님·피해자 소송
  // 도박(도박 시스템): 사설 토토 계좌 추적·하우스 단속은 벌금, 의존이 깊으면 상습도박 기소
  LU.events.on('gamble:fine', (e) => {
    try {
      if (e && e.amount > 0) issueFine(e.amount, e.why || 'gamble_online');
    } catch (err) {
      console.error('[LU] 도박 벌금(법) 실패', err);
    }
  });
  LU.events.on('gamble:charge', (e) => {
    try {
      charge((e && e.why) || 'gamble_habit', e);
    } catch (err) {
      console.error('[LU] 도박 기소(법) 실패', err);
    }
  });
  LU.events.on('hustle:fine', (e) => {
    try {
      if (e && e.amount > 0) issueFine(e.amount, e.why || 'hustle_flyer');
    } catch (err) {
      console.error('[LU] 부업 벌금(법) 실패', err);
    }
  });
  LU.events.on('hustle:charge', (e) => {
    try {
      charge((e && e.why) || 'hustle_wallet', e);
    } catch (err) {
      console.error('[LU] 거리 사건 기소(법) 실패', err);
    }
  });
  LU.events.on('hustle:sued', (e) => {
    try {
      if (e && e.amount > 0) sue(e.creditor || 'client', e.amount);
    } catch (err) {
      console.error('[LU] 부업 소송(법) 실패', err);
    }
  });
  // 친구 보증: 친구가 떼먹은 대출을 대부업체가 보증인에게 받아 낸다
  LU.events.on('social:sued', (e) => {
    try {
      if (!e || !(e.amount > 0)) return;
      const creditor = e.creditor || 'guarantee';
      // 보증 빚은 여러 번 생길 수 있다: 진행 중인 사건이나 판결 채무에 더한다
      const s = st();
      const c = s.cases.find((x) => x.type === 'civil' && x.creditor === creditor);
      const j = !c && s.judgments.find((x) => x.creditor === creditor);
      if (c) c.claim += Math.round(e.amount);
      else if (j) j.owed += Math.round(e.amount);
      else sue(creditor, e.amount);
    } catch (err) {
      console.error('[LU] 보증 소송(법) 실패', err);
    }
  });
  // 특수 직업: 과잉 진압·경호 중 폭행·여권법(기소), 다친 사람 가족의 민사
  LU.events.on('specops:charge', (e) => {
    try {
      charge((e && e.why) || 'elite_force', e);
    } catch (err) {
      console.error('[LU] 특수 직업 기소(법) 실패', err);
    }
  });
  LU.events.on('specops:sued', (e) => {
    try {
      if (e && e.amount > 0) sue(e.creditor || 'elite_victim', e.amount);
    } catch (err) {
      console.error('[LU] 특수 직업 소송(법) 실패', err);
    }
  });
  // 개조(개조 시스템): 발작 중 폭행 기소, 회수 뒤 남은 구독료·회사 지원 반환 소송
  LU.events.on('surv:fine', (e) => {
    try {
      if (e && e.amount > 0) issueFine(e.amount, e.why || 'surv_jammer');
    } catch (err) {
      console.error('[LU] 감시망 벌금(법) 실패', err);
    }
  });
  LU.events.on('drone:fine', (e) => {
    try {
      if (e && e.amount > 0) issueFine(e.amount, e.why || 'drone_unreg');
    } catch (err) {
      console.error('[LU] 드론 벌금(법) 실패', err);
    }
  });
  LU.events.on('unrest:fine', (e) => {
    try {
      if (e && e.amount > 0) issueFine(e.amount, e.why || 'unrest_curfew');
    } catch (err) {
      console.error('[LU] 시위·통행금지 벌금(법) 실패', err);
    }
  });
  LU.events.on('stock:charge', (e) => {
    try {
      charge((e && e.why) || 'stock_insider', e);
    } catch (err) {
      console.error('[LU] 내부자 거래 기소(법) 실패', err);
    }
  });
  LU.events.on('stock:fine', (e) => {
    try {
      if (e && e.amount > 0) issueFine(e.amount, e.why || 'stock_disgorge');
    } catch (err) {
      console.error('[LU] 부당이득 환수(법) 실패', err);
    }
  });
  LU.events.on('insure:charge', (e) => {
    try {
      charge((e && e.why) || 'insure_fraud', e);
    } catch (err) {
      console.error('[LU] 보험 사기 기소(법) 실패', err);
    }
  });
  LU.events.on('drone:charge', (e) => {
    try {
      charge((e && e.why) || 'drone_armed', e);
    } catch (err) {
      console.error('[LU] 드론 기소(법) 실패', err);
    }
  });
  LU.events.on('cyber:fine', (e) => {
    try {
      if (e && e.amount > 0) issueFine(e.amount, e.why || 'cyber_illegal');
    } catch (err) {
      console.error('[LU] 개조 벌금(법) 실패', err);
    }
  });
  LU.events.on('sense:charge', (e) => {
    try {
      charge((e && e.why) || 'sense_evidence', e);
    } catch (err) {
      console.error('[LU] 감각 녹화 기소(법) 실패', err);
    }
  });
  LU.events.on('race:charge', (e) => {
    try {
      charge((e && e.why) || 'race_street', e);
    } catch (err) {
      console.error('[LU] 거리 경주 기소(법) 실패', err);
    }
  });
  LU.events.on('ripper:charge', (e) => {
    try {
      charge((e && e.why) || 'ripper_unlicensed', e);
    } catch (err) {
      console.error('[LU] 내 시술소 기소(법) 실패', err);
    }
  });
  LU.events.on('net:charge', (e) => {
    try {
      charge((e && e.why) || 'net_intrusion', e);
    } catch (err) {
      console.error('[LU] 넷 침입 기소(법) 실패', err);
    }
  });
  // 넷 침입으로 시청 민원 서버의 벌금 기록을 지웠다: 가장 최근 벌금 하나(이의신청 중인 것 빼고)
  LU.events.on('net:wiped', (e) => {
    try {
      if (!e || e.what !== 'fine') return;
      const s = st();
      const f = s.fines.filter((x) => !x.contest).sort((a, b) => b.day - a.day)[0];
      if (!f) return;
      s.fines.splice(s.fines.indexOf(f), 1);
      if (f.warrant) liftWarrant(f.warrant, vars());
      sync();
      e.done = true;
    } catch (err) {
      console.error('[LU] 벌금 기록 지우기(법) 실패', err);
    }
  });
  LU.events.on('cyber:charge', (e) => {
    try {
      charge((e && e.why) || 'cyber_assault', e);
    } catch (err) {
      console.error('[LU] 개조 기소(법) 실패', err);
    }
  });
  LU.events.on('cyber:sued', (e) => {
    try {
      if (!e || !(e.amount > 0)) return;
      // 계약이 여러 개일 수 있다: 진행 중인 사건이나 판결 채무에 더한다
      const creditor = e.creditor || 'cyberCorp';
      const s = st();
      const c = s.cases.find((x) => x.type === 'civil' && x.creditor === creditor);
      const j = !c && s.judgments.find((x) => x.creditor === creditor);
      if (c) c.claim += Math.round(e.amount);
      else if (j) j.owed += Math.round(e.amount);
      else sue(creditor, e.amount);
    } catch (err) {
      console.error('[LU] 개조 소송(법) 실패', err);
    }
  });
  // 다른 시스템이 저지른 범죄가 안 잡혀도 원본 범죄 수치에 남긴다(경찰 수배가 이걸 센다)
  LU.events.on('law:crime', (e) => {
    if (!e || !e.crime || !(e.pts > 0)) return;
    LU.game.crime(e.crime, e.pts, e.V || vars());
  });
  LU.events.on('crew:charge', (e) => {
    try {
      charge((e && e.why) || 'crew_gang', e);
    } catch (err) {
      console.error('[LU] 뒷골목 기소(법) 실패', err);
    }
  });
  // 뒷골목: 빌려준 명의가 범죄에 쓰였다. 통장 = 전자금융거래법 + 피해자 손해배상, 휴대폰 = 전기통신사업법 + 통신사 요금,
  // 바지사장 = 조세범처벌법 + 세무서 체납 세금
  const NAME_CASE = { account: { why: 'crew_mule', creditor: 'victims' }, phone: { why: 'crew_burner', creditor: 'telecom' }, ceo: { why: 'crew_shell', creditor: 'tax' } };
  LU.events.on('crew:nameUsed', (e) => {
    try {
      const N = e && NAME_CASE[e.kind];
      if (!N) return;
      if (e.charge) charge(N.why);
      if (e.claim > 0) sue(N.creditor, e.claim);
    } catch (err) {
      console.error('[LU] 명의 사건(법) 실패', err);
    }
  });
  // 뒷골목 밀고: 털어놓은 값으로 내 형사 사건 하나(가장 최근)를 없앤다
  LU.events.on('crew:snitched', (e) => {
    try {
      const s = st();
      const c = s.cases.filter((x) => x.type === 'criminal').sort((a, b) => b.filed - a.filed)[0];
      if (!c) return;
      closeCase(c);
      if (e) e.dropped = true;
      sync();
    } catch (err) {
      console.error('[LU] 밀고(법) 실패', err);
    }
  });
  // 도시 권력: 줄을 댄 경찰서장이 벌금을, 법원장이 사건을 덮는다. dry면 덮을 게 있는지만 알려 준다
  LU.events.on('power:fix', (e) => {
    try {
      if (!e) return;
      const s = st();
      if (e.what === 'fine') {
        const f = s.fines.filter((x) => !x.contest).sort((a, b) => b.day - a.day)[0];
        if (e.dry) e.can = !!f;
        else if (f) {
          s.fines.splice(s.fines.indexOf(f), 1);
          if (f.warrant) liftWarrant(f.warrant, vars());
          e.done = true;
        }
      } else if (e.what === 'case') {
        const c = s.cases.filter((x) => x.type !== 'civil').sort((a, b) => a.hearing - b.hearing)[0];
        if (e.dry) e.can = !!c;
        else if (c) {
          closeCase(c);
          if (c.type === 'contest') {
            const f = fineOf(c.fine);
            if (f) s.fines.splice(s.fines.indexOf(f), 1);
          }
          e.done = true;
        }
      }
      if (e.done) sync();
    } catch (err) {
      console.error('[LU] 권력 덮기(법) 실패', err);
    }
  });

  LU.events.on('passage:end', (V) => {
    try {
      if (LU.state.core().lastStamp == null) return;
      onPassage(V, LU.actions.passage());
      sync();
    } catch (e) {
      console.error('[LU] 법률 갱신 실패', e);
    }
  });

  LU.law = {
    LAW, recordSev, addRecord, issueFine, payFine, fineOf, contest, sue, charge, defense, lawyerFee, publicOk, hire,
    attend, verdictResearch, judgment, applyPaid, seize, jailCrime, onPassage, sync, caseOf, weekdayOnOrAfter, active, washName, nameExposed,
    _sys: sys,
  };
})(globalThis.LU);
