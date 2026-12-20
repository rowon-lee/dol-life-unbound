/* 정신·심리 (P1 나머지): 기분.
 *
 * 기분은 -100(절망) ~ 100(아주 좋음). 원본에는 없는 모드 수치라 lu.sys.mind에 둔다.
 * 기분은 "목표"를 향해 천천히(시간 상수 4시간) 움직인다. 흐른 시간만큼 한 번에 계산한다(규칙 5).
 *   목표 = 기본 15
 *        + 보정치 mind.mood 합 (배고픔·탈수·불결·탈진·부상·감기·추위·더위·연체 등 각 상태가 건다)
 *        + 날씨 (바깥이면 그대로, 실내면 절반)
 *        − 원본 스트레스 비율 × 35 − 원본 트라우마 비율 × 30
 *        + 기억 (승진·해고·졸업 같은 일이 며칠 동안 남긴다)
 * 밥을 먹거나 씻거나 돈을 받으면 기분이 바로 조금 오른다(목표는 그대로라 몇 시간 뒤 돌아간다).
 * 기분이 다른 시스템에 주는 영향은 상태로만:
 *   cheerful  (40 이상)  집중력·인상·학습 ↑, 스트레스가 조금씩 풀린다
 *   gloomy    (-30 이하) 집중력·학습·인상 ↓
 *   depressed (-60 이하) 크게 ↓, 스트레스·피로가 더 쌓인다
 * 집중력(mind.focus)은 직업 근무 점수와 학업 진도가 읽는다. */
(function (LU) {
  'use strict';

  const MOOD = { base: 15, tau: 240, min: -100, max: 100, stressW: 35, traumaW: 30 };
  // 원본 날씨 이름 → 기분 (바깥 기준)
  const WEATHER = { clear: 6, lightClouds: 2, heavyClouds: -2, lightPrecipitation: -4, heavyPrecipitation: -6, storm: -8, thunderstorm: -8 };
  // 일이 남기는 기억: 며칠 동안 목표에 더해진다. 같은 일이 또 생기면 기간만 새로
  const MEMORY = {
    'job:hired': { add: 12, days: 3 },
    'job:promoted': { add: 20, days: 5 },
    'job:fired': { add: -25, days: 6 },
    'job:quit': { add: -4, days: 2 },
    'edu:certified': { add: 8, days: 2 },
    'edu:graduated': { add: 20, days: 7 },
    'bank:loanPaid': { add: 10, days: 3 },
    'body:injured': { add: -6, days: 1 },
    'body:healed': { add: 5, days: 1 },
    'body:recovered': { add: 6, days: 1 },
    'pay:income': { add: 5, days: 1 },
    'edu:schoolGraduated': { add: 25, days: 7 },
    'edu:retained': { add: -15, days: 4 },
    'edu:dropout': { add: -5, days: 2 },
    'life:birthday': { add: 10, days: 1 },
    'job:retired': { add: 6, days: 5 },
    'job:humiliated': { add: -15, days: 4 },
    'job:overtaken': { add: -18, days: 7 },
    'job:bossChanged': { add: -3, days: 2 },
    'job:scabbed': { add: -8, days: 4 },
    'job:struck': { add: 3, days: 2 },
    'job:strikeWon': { add: 12, days: 5 },
    'job:strikeLost': { add: -12, days: 5 },
    'job:offer': { add: 6, days: 2 },
    // 나이 들기
    'life:doubted': { add: -10, days: 3 },
    'life:strain': { add: -6, days: 2 },
    'life:aged': { add: -8, days: 3 },
    'social:peerDied': { add: -20, days: 10 },
    'social:noticed': { add: -12, days: 5 },
    'social:mirror': { add: -15, days: 7 },
    // 사람 (P3)
    'social:met': { add: 3, days: 1 },
    'social:partner': { add: 20, days: 5 },
    'social:married': { add: 25, days: 10 },
    'social:rejected': { add: -12, days: 3 },
    'social:breakup': { add: -15, days: 5 },
    'social:dumped': { add: -30, days: 10 },
    'social:betrayed': { add: -25, days: 7 },
    'social:helped': { add: 6, days: 2 },
    'social:letdown': { add: -8, days: 3 },
    'social:divorced': { add: -35, days: 14 },
    'social:grief': { add: -35, days: 21 },
    'social:moved': { add: -6, days: 2 },
    'social:abandoned': { add: -10, days: 3 },
    'social:refused': { add: -20, days: 10 },
    'social:orphaned': { add: -10, days: 5 },
    'social:parentFound': { add: -8, days: 5 },
    'social:child': { add: 15, days: 7 },
    'social:searching': { add: -10, days: 3 },
    'social:watched': { add: -8, days: 2 },
    'social:recognized': { add: -25, days: 7 },
    'social:strangerTo': { add: -15, days: 5 },
    'social:pastDied': { add: -25, days: 14 },
    'social:childDied': { add: -45, days: 30 },
    'social:funeral': { add: -30, days: 21 },
    'social:grave': { add: -5, days: 2 },
    // 의료 (P3)
    'med:billed': { add: -8, days: 2 },
    'med:collections': { add: -15, days: 5 },
    'med:diagnosed': { add: -6, days: 2 },
    'med:hospitalized': { add: -10, days: 3 },
    // 정신 치료
    'psych:therapy': { add: 6, days: 2 },
    'psych:exposure': { add: -8, days: 2 },
    'psych:held': { add: -25, days: 10 },
    'psych:admitted': { add: -6, days: 4 },
    'psych:called': { add: 3, days: 1 },
    'psych:relapse': { add: -15, days: 5 },
    'psych:stopped': { add: -6, days: 3 },
    // 법률·도시 (P4)
    'law:fined': { add: -10, days: 3 },
    'law:warrant': { add: -18, days: 5 },
    'law:charged': { add: -15, days: 5 },
    'law:convicted': { add: -25, days: 10 },
    'law:jailed': { add: -40, days: 21 },
    'law:acquitted': { add: 15, days: 4 },
    'law:sued': { add: -12, days: 4 },
    'law:judgment': { add: -20, days: 7 },
    'law:released': { add: 4, days: 2 },
    'city:mugged': { add: -22, days: 5 },
    'city:laidOff': { add: -10, days: 3 },
    // 집 (주거)
    'housing:moved': { add: 10, days: 3 },
    'housing:evicted': { add: -35, days: 10 },
    'housing:fraud': { add: -40, days: 21 },
    'housing:robbed': { add: -15, days: 4 },
    'housing:flooded': { add: -18, days: 5 },
    'housing:fire': { add: -30, days: 10 },
    'housing:rentLate': { add: -8, days: 2 },
    'housing:intrusion': { add: -10, days: 3 },
    // 가면
    'mask:collapse': { add: -35, days: 14 },
    'mask:held': { add: 4, days: 1 },
    'mask:missed': { add: -5, days: 2 },
    // 죽지 않는 몸
    'undying:drift': { add: -10, days: 4 },
    'undying:gained': { add: -30, days: 14 },
    'undying:revived': { add: -22, days: 6 },
    'undying:graftFailed': { add: -18, days: 5 },
    'undying:mechBroke': { add: -14, days: 4 },
    // 몸값 시장
    'market:sold': { add: -5, days: 2 },
    'market:harvested': { add: -20, days: 7 },
    'market:contract': { add: -6, days: 3 },
    'market:collected': { add: -15, days: 7 },
    'market:taken': { add: -35, days: 14 },
    'market:marked': { add: -25, days: 21 },
    // 술
    'drink:seizure': { add: -25, days: 7 },
    'drink:emergency': { add: -30, days: 10 },
    'air:sick': { add: -8, days: 4 },
    'air:emergency': { add: -30, days: 14 },
    // 기업 전속 계약
    'contract:signed': { add: 4, days: 3 },
    'contract:breached': { add: -15, days: 7 },
    'contract:bought': { add: 6, days: 4 },
    'contract:defected': { add: -6, days: 5 },
    // 내 시술소
    'ripper:opened': { add: 5, days: 3 },
    'ripper:death': { add: -20, days: 14 },
    'ripper:raided': { add: -15, days: 7 },
    // 공연·클럽
    'stage:danced': { add: 3, days: 1 },
    'stage:flop': { add: -5, days: 2 },
    'stage:signed': { add: 6, days: 4 },
    'stage:dropped': { add: -12, days: 7 },
    'stage:scandal': { add: -18, days: 10 },
    'stage:stalker': { add: -8, days: 4 },
    'surv:spotted': { add: -6, days: 2 },
    'surv:droned': { add: -5, days: 2 },
    'trial:dropped': { add: -5, days: 2 },
    'trial:emergency': { add: -15, days: 7 },
    'wipe:relapse': { add: -12, days: 7 },
    'wipe:leaked': { add: -8, days: 5 },
    'companion:reset': { add: -8, days: 4 },
    'companion:caught': { add: -10, days: 5 },
    'companion:breach': { add: -6, days: 3 },
    'race:lostCar': { add: -15, days: 7 },
    'scrap:stripped': { add: -10, days: 5 },
    'data:breach': { add: -6, days: 3 },
    'mega:death': { add: -8, days: 4 },
    'drone:lost': { add: -6, days: 3 },
    'insure:voided': { add: -12, days: 5 },
    'insure:settled': { add: 4, days: 2 },
    'bond:signed': { add: -4, days: 3 },
    'bond:missed': { add: -6, days: 3 },
    'bond:lost': { add: -12, days: 5 },
    'bond:free': { add: 10, days: 5 },
    'bounty:caught': { add: 5, days: 3 },
    'bounty:beaten': { add: -6, days: 3 },
    'unrest:marched': { add: 3, days: 2 },
    'unrest:gassed': { add: -8, days: 3 },
    'unrest:looted': { add: -3, days: 2 },
    'unrest:stopped': { add: -5, days: 2 },
    'drink:blackout': { add: -14, days: 3 },
    'drink:detox': { add: -8, days: 5 },
    'drink:meeting': { add: 4, days: 2 },
    'drink:sober': { add: 10, days: 4 },
    // 빚
    'debt:borrowed': { add: -4, days: 2 },
    'debt:harass': { add: -12, days: 4 },
    'debt:beaten': { add: -25, days: 7 },
    'debt:busted': { add: 8, days: 3 },
    'debt:bankrupt': { add: -16, days: 14 },
    // 도박
    'cyber:installed': { add: 6, days: 2 },
    'cyber:locked': { add: -14, days: 5 },
    'cyber:repossessed': { add: -25, days: 10 },
    'cyber:ripped': { add: -25, days: 10 },
    'cyber:episode': { add: -18, days: 7 },
    'cyber:ransom': { add: -10, days: 3 },
    // 응급 구조
    'rescue:saved': { add: -18, days: 10 },
    'rescue:alone': { add: -22, days: 10 },
    'rescue:clawback': { add: -15, days: 7 },
    'rescue:lapsed': { add: -6, days: 3 },
    'street:rose': { add: 8, days: 7 },
    'street:paid': { add: 3, days: 2 },
    'street:failed': { add: -5, days: 3 },
    'street:betrayed': { add: -15, days: 10 },
    'street:ratted': { add: -20, days: 14 },
    'role:ranked': { add: 5, days: 3 },
    'role:changed': { add: 3, days: 3 },
    'origin:goalMet': { add: 12, days: 10 },
    'origin:struck': { add: -8, days: 4 },
    'origin:enemyEnd': { add: 6, days: 7 },
    'origin:helped': { add: 5, days: 4 },
    'origin:allyLost': { add: -10, days: 10 },
    'net:sold': { add: 4, days: 2 },
    'net:burned': { add: -12, days: 7 },
    'net:traced': { add: -10, days: 5 },
    'net:raided': { add: -16, days: 10 },
    'drugs:overdose': { add: -12, days: 10 },
    'drugs:binge': { add: -6, days: 3 },
    'arms:jammed': { add: -6, days: 3 },
    'sense:played': { add: 3, days: 1 },
    'gang:hit': { add: -12, days: 7 },
    'gang:gift': { add: 4, days: 3 },
    'gang:hang': { add: 2, days: 1 },
    'corp:hit': { add: -10, days: 7 },
    'corp:cardLost': { add: -6, days: 5 },
    'media:published': { add: 4, days: 3 },
    'media:sued': { add: -8, days: 7 },
    'media:hushed': { add: -3, days: 5 },
    'nomad:kin': { add: 6, days: 14 },
    'nomad:raided': { add: -6, days: 7 },
    'nomad:lost': { add: -10, days: 14 },
    'sculpt:done': { add: -8, days: 10 },
    'backup:restored': { add: -20, days: 30 },
    'backup:lapsed': { add: -4, days: 3 },
    'pet:lost': { add: -10, days: 14 },
    'pet:reset': { add: -6, days: 5 },
    'pet:bit': { add: -3, days: 2 },
    'purist:joined': { add: 6, days: 14 },
    'purist:expelled': { add: -12, days: 21 },
    'purist:raided': { add: -6, days: 5 },
    'sculpt:botched': { add: -20, days: 30 },
    'chip:caught': { add: -14, days: 7 },
    'chip:fog': { add: -10, days: 10 },
    'sense:feedback': { add: -12, days: 7 },
    'sense:binge': { add: -8, days: 3 },
    'sense:leaked': { add: -10, days: 5 },
    'gamble:won': { add: 8, days: 1 },
    'gamble:lost': { add: -5, days: 1 },
    'gamble:binge': { add: -18, days: 5 },
    'gamble:scammed': { add: -14, days: 4 },
    'gamble:raided': { add: -12, days: 3 },
    'gamble:jackpot': { add: 25, days: 14 },
    'gamble:meeting': { add: 3, days: 2 },
    // 아이템
    'item:broke': { add: -4, days: 2 },
    'item:stolen': { add: -8, days: 4 },
    'item:lost': { add: -12, days: 5 },
    'item:fakeSpotted': { add: -14, days: 5 },
    'item:methanol': { add: -20, days: 10 },
    'item:pawnLost': { add: -6, days: 3 },
    // 신분
    'identity:changed': { add: -30, days: 14 },
    // 도시 권력
    'power:tied': { add: 3, days: 1 },
    'power:patronRose': { add: 12, days: 4 },
    'power:favor': { add: 5, days: 2 },
    'power:patronFell': { add: -10, days: 4 },
    'power:discarded': { add: -30, days: 14 },
    'power:purged': { add: -22, days: 7 },
    'power:scapegoat': { add: -28, days: 10 },
    'power:cleanup': { add: -20, days: 6 },
    'identity:scammed': { add: -20, days: 5 },
    'identity:exposed': { add: -35, days: 10 },
    'identity:recognized': { add: -12, days: 4 },
    'identity:stopped': { add: -15, days: 3 },
    'identity:rumor': { add: -10, days: 5 },
    'identity:outed': { add: -30, days: 14 },
    'identity:theory': { add: -15, days: 7 },
    'identity:bodyNamed': { add: -10, days: 4 },
    'identity:notebook': { add: -8, days: 3 },
    'identity:arrested': { add: -40, days: 21 },
    // 연금·상속
    'pension:granted': { add: 6, days: 5 },
    'pension:doubted': { add: -14, days: 5 },
    'pension:proved': { add: -18, days: 10 },
    'pension:checked': { add: -8, days: 3 },
    'estate:skimmed': { add: -12, days: 5 },
    'estate:forfeited': { add: -22, days: 7 },
    'estate:scammed': { add: -20, days: 6 },
    'lab:taken': { add: -40, days: 30 },
    'lab:punished': { add: -25, days: 14 },
    'lab:betrayed': { add: -30, days: 21 },
    'lab:escaped': { add: 15, days: 10 },
    'lab:recaptured': { add: -45, days: 30 },
    'law:committed': { add: -30, days: 14 },
    // 뒷골목
    'crew:joined': { add: 6, days: 3 },
    'crew:promoted': { add: 8, days: 4 },
    'crew:beaten': { add: -12, days: 4 },
    'crew:expelled': { add: -20, days: 14 },
    'crew:nameUsed': { add: -15, days: 7 },
    'crew:stiffed': { add: -18, days: 10 },
    'crew:killed': { add: -25, days: 30 },
    'crew:fell': { add: -10, days: 7 },
    'crew:left': { add: -6, days: 5 },
    // 경찰
    'police:stopped': { add: -6, days: 2 },
    'police:fled': { add: -4, days: 3 },
    'police:tackled': { add: -14, days: 5 },
    'police:arrested': { add: -12, days: 5 },
    'police:poster': { add: -10, days: 7 },
    'police:bounty': { add: -14, days: 10 },
    'police:stake': { add: -8, days: 4 },
    // 한탕
    'heist:done': { add: 6, days: 3 },
    'heist:caught': { add: -18, days: 7 },
    'heist:blood': { add: -20, days: 21 },
    'heist:exposed': { add: -14, days: 7 },
    'heist:aborted': { add: -6, days: 3 },
    // 탈것
    'vehicle:bought': { add: 6, days: 4 },
    'vehicle:crash': { add: -10, days: 5 },
    'vehicle:escaped': { add: 5, days: 2 },
    'vehicle:lost': { add: -10, days: 7 },
    'vehicle:impounded': { add: -6, days: 4 },
    'vehicle:clamped': { add: -5, days: 3 },
    'vehicle:repossessed': { add: -12, days: 10 },
    'vehicle:banned': { add: -6, days: 7 },
    'vehicle:exposed': { add: -14, days: 7 },
    'vehicle:brokenInto': { add: -4, days: 3 },
    // 사업체
    'business:opened': { add: 8, days: 5 },
    'business:fire': { add: -14, days: 10 },
    'business:raided': { add: -12, days: 7 },
    'business:threatened': { add: -6, days: 4 },
    'business:evicted': { add: -14, days: 10 },
    'business:audited': { add: -10, days: 7 },
    'business:burgled': { add: -6, days: 4 },
    'business:reported': { add: -3, days: 3 },
    // 부업·거리 사건
    'hustle:banned': { add: -6, days: 5 },
    'hustle:honest': { add: 3, days: 3 },
    'hustle:lost': { add: -10, days: 7 },
    'hustle:humiliated': { add: -4, days: 2 },
    'hustle:phished': { add: -12, days: 7 },
    'hustle:gave': { add: 2, days: 2 },
    // 특수부대
    'specops:selected': { add: 12, days: 7 },
    'specops:failed': { add: -10, days: 5 },
    'specops:promoted': { add: 8, days: 4 },
    'specops:dropped': { add: -15, days: 10 },
    'specops:mateKilled': { add: -30, days: 21 },
    'specops:civilian': { add: -25, days: 21 },
  };
  // 바로 오르는 기분
  const BUMP = { ate: 2, meal: 5, washed: 3 };

  // 기분 구간(위에서부터): 상태 줄 이름과 원본 색 단계
  const BANDS = [
    { min: 60, key: 'great', level: 0 },
    { min: 20, key: 'good', level: 0 },
    { min: -10, key: 'okay', level: 1 },
    { min: -30, key: 'low', level: 3 },
    { min: -60, key: 'gloomy', level: 4 },
    { min: -80, key: 'depressed', level: 5 },
    { min: -Infinity, key: 'despair', level: 6 },
  ];

  LU.conditions.define({
    id: 'cheerful',
    effects: [
      { stat: 'mind.focus', mul: 1.1 },
      { stat: 'social.impression', mul: 1.08 },
      { stat: 'edu.studyGain', mul: 1.1 },
      { stat: 'mind.stressPerHour', add: -12 },
    ],
  });
  LU.conditions.define({
    id: 'gloomy',
    effects: [
      { stat: 'mind.focus', mul: 0.9 },
      { stat: 'edu.studyGain', mul: 0.85 },
      { stat: 'social.impression', mul: 0.95 },
    ],
  });
  LU.conditions.define({
    id: 'depressed',
    effects: [
      { stat: 'mind.focus', mul: 0.75 },
      { stat: 'edu.studyGain', mul: 0.7 },
      { stat: 'social.impression', mul: 0.85 },
      { stat: 'mind.stressPerHour', add: 10 },
      { stat: 'body.tirednessPerHour', add: 5 },
    ],
  });

  const st = () => LU.state.sys('mind');
  const clamp = (x) => Math.max(MOOD.min, Math.min(MOOD.max, x));
  const ratio = (a, b) => (typeof a === 'number' && typeof b === 'number' && b > 0 ? Math.max(0, Math.min(1, a / b)) : 0);

  function vars(V) {
    return V || (typeof State !== 'undefined' ? State.variables : null);
  }

  function band(m) {
    return BANDS.find((b) => m >= b.min);
  }

  /** 기분 목표와 그 이유 [{ key, vars?, v }] */
  function target(V) {
    V = vars(V) || {};
    const parts = [];
    for (const m of LU.mod.list('mind.mood')) if (m.add) parts.push({ cond: m.src, label: m.label, v: m.add });
    const w = LU.game.weather(V);
    if (w && WEATHER[w.name] != null) {
      const v = WEATHER[w.name] * (w.outside ? 1 : 0.5);
      if (v) parts.push({ key: 'mood.why.weather', v });
    }
    const stress = -MOOD.stressW * ratio(V.stress, V.stressmax);
    if (stress <= -1) parts.push({ key: 'mood.why.stress', v: stress });
    const trauma = -MOOD.traumaW * ratio(V.trauma, V.traumamax);
    if (trauma <= -1) parts.push({ key: 'mood.why.trauma', v: trauma });
    const s = st();
    const now = LU.clock.now();
    for (const m of s.memories) if (m.until > now) parts.push({ key: 'mood.why.' + m.k.replace(':', '.'), v: m.add });
    let t = MOOD.base;
    for (const p of parts) t += p.v;
    return { value: clamp(t), parts };
  }

  function sync(id, active, severity) {
    if (active) LU.conditions.apply(id, { severity: Math.max(0.2, Math.min(1, severity)), src: 'mind' });
    else if (LU.conditions.has(id)) LU.conditions.remove(id);
  }

  function refresh() {
    const m = st().mood;
    sync('cheerful', m >= 40, (m - 40) / 60);
    sync('gloomy', m <= -30 && m > -60, (-30 - m) / 30);
    sync('depressed', m <= -60, (-60 - m) / 40);
  }

  /** 기분을 바로 바꾼다(목표는 그대로) */
  function bump(v) {
    const s = st();
    s.mood = clamp(s.mood + v);
    refresh();
  }

  /** 며칠 남는 기억 */
  function remember(k, add, days) {
    const s = st();
    const until = LU.clock.now() + days * 1440;
    const old = s.memories.find((m) => m.k === k);
    if (old) {
      old.until = Math.max(old.until, until);
      old.add = Math.abs(add) > Math.abs(old.add) ? add : old.add;
    } else s.memories.push({ k, add, until });
  }

  const sys = LU.registerSystem({
    id: 'mind',
    MOOD,
    init() {
      return { mood: MOOD.base, memories: [], low: 0 };
    },
    onTick(minutes, ctx) {
      const s = ctx.state;
      const now = LU.clock.now();
      s.memories = s.memories.filter((m) => m.until > now);
      const t = target(ctx.vars).value;
      s.mood = Math.round((t + (s.mood - t) * Math.exp(-minutes / MOOD.tau)) * 10) / 10;
      refresh();
    },
  });

  for (const k of Object.keys(MEMORY)) {
    LU.events.on(k, () => {
      try {
        LU.state.ensure();
        remember(k, MEMORY[k].add, MEMORY[k].days);
      } catch (e) {
        /* 상태가 아직 없음 */
      }
    });
  }
  // 기억 지우기: 최근 나쁜 기억을 지우면 기분이 나쁜 기억이 모두 사라진다
  LU.events.on('wipe:done', (e) => {
    try {
      if (!e || e.kind !== 'recent') return;
      const s = st();
      s.memories = s.memories.filter((m) => m.add >= 0);
      refresh();
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  LU.events.on('survival:ate', (p) => bump(p && p.amount >= 900 ? BUMP.meal : BUMP.ate));
  LU.events.on('survival:washed', () => bump(BUMP.washed));

  LU.settle.on('body', (ctx) => {
    const s = LU.state.sys('mind');
    const b = band(s.mood);
    // 우울한 날이 며칠째인지
    s.low = s.mood <= -30 ? s.low + ctx.days : 0;
    if (b.key === 'great') ctx.report('mood.report.great');
    else if (s.mood <= -30) ctx.report('mood.report.low', { mood: LU.t('mood.band.' + b.key) }, s.mood <= -60 ? 'warn' : 'info');
    if (s.low >= 3) ctx.report('mood.report.lowDays', { days: s.low }, 'warn');
  });

  function whyText(p) {
    const name = p.label ? LU.t(p.label) : p.cond ? LU.t('cond.' + p.cond.split(':')[0]) : LU.t(p.key);
    return name + ' ' + (p.v > 0 ? '+' : '') + Math.round(p.v);
  }

  // 사이드바 줄: 기분
  LU.panel.row({
    id: 'mood',
    icon: 'mood',
    order: 10,
    get() {
      const s = st();
      const b = band(s.mood);
      return { label: LU.t('mood.label'), desc: LU.t('mood.band.' + b.key), level: b.level, fill: (s.mood + 100) / 200, title: LU.t('mood.label') + ': ' + Math.round(s.mood) };
    },
  });

  // 생활 창: 마음 칸
  LU.panel.add({
    id: 'mind',
    icon: 'mood',
    order: 12,
    html(V, esc) {
      const s = st();
      const t = target(V);
      let h = '<h4>' + esc(LU.t('mood.title')) + '</h4>';
      h += '<p>' + esc(LU.t('mood.line', { band: LU.t('mood.band.' + band(s.mood).key), mood: Math.round(s.mood), target: Math.round(t.value) })) + '</p>';
      const why = t.parts.filter((p) => Math.abs(p.v) >= 1).sort((a, b) => Math.abs(b.v) - Math.abs(a.v)).slice(0, 6);
      if (why.length) h += '<p class="lu-muted">' + esc(LU.t('mood.why') + ': ' + why.map(whyText).join(', ')) + '</p>';
      return h;
    },
  });

  LU.mind = { MOOD, WEATHER, MEMORY, BANDS, band, target, bump, remember, refresh, _sys: sys };
})(globalThis.LU);
