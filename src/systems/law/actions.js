/* 법률 동작: 경찰서(벌금 내기·피해 신고·자수), 법원(출석·변호사·정식재판 청구·벌금·판결 채무),
 * 모드에서 저지르는 범죄(약국 진통제, 카페 무전취식, 슈퍼마켓 빵), 그 결과를 보여 주는 장면 패시지(LU Scene).
 *
 * 범죄: 잡힐 확률 = 기본 × 보정치 law.heat(도시: 그 구역 경찰·특별 단속) × 손재주(원본 $skulduggery).
 *   안 잡혀도 원본 범죄 수치가 조금 오른다(카메라에 남는다). 잡히면:
 *     원본 범죄 합계 2500 이상이거나 수배 중  → 원본 판결실(Police Cell)로 끌려간다
 *     처음이고 전과가 없으면                  → 훈방, 물건값 세 배 변상
 *     전과가 가벼우면                         → 약식명령 벌금 + 전과
 *     그 밖(무거운 전과·집행유예 중)          → 기소. 재판에서 실형이면 원본 감옥으로 */
(function (LU) {
  'use strict';
  const L = LU.law;
  const LAW = L.LAW;
  const st = () => LU.state.sys('law');
  const money = (p) => LU.game.money(p);
  const COURT = 'LU Court';
  const SCENE = 'LU Scene';
  const STATION = 'Police Station';
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const randInt = (a, b) => a + Math.floor(LU.rng.random() * (b - a + 1));

  // 모드 범죄. base 잡힐 확률, price 물건값(펜스, 물가 1), pts 안 잡혀도 오르는 원본 범죄 수치, back 달아나는 곳
  const THEFT = {
    painkiller: { place: 'Pharmacy', base: 0.3, price: 400, pts: 30, caughtPts: 120, minutes: 3, back: 'Hospital Foyer' },
    dash: { place: 'Ocean Breeze', base: 0.35, price: 900, pts: 40, caughtPts: 120, minutes: 25, back: 'Cliff Street', food: { hunger: 1300, thirst: 400, diet: 0.55 } },
    bread: { place: 'Supermarket', base: 0.25, price: 250, pts: 25, caughtPts: 100, minutes: 5, back: 'Shopping Centre', food: { hunger: 600, diet: 0.28 } },
  };
  const CAFE_OPEN = [7, 20];

  function courtOpen(now) {
    return now.weekDay >= 2 && now.weekDay <= 6 && now.hour >= LAW.open[0] && now.hour < LAW.open[1];
  }

  /* ---------- 장면 ---------- */
  function scene(title, lines, exits) {
    st().scene = { title, lines, exits };
  }
  function sceneTitle() {
    const sc = st().scene;
    return LU.t(sc ? sc.title : 'law.scene.title');
  }
  function sceneText() {
    const sc = st().scene;
    if (!sc) return LU.t('law.scene.empty');
    return sc.lines.map((l) => LU.t(l.key, l.vars)).join('<br><br>');
  }

  /* ---------- 범죄 ---------- */
  /** 잡힐 확률: 기본 × 단속(law.heat) × 손재주(원본 $skulduggery) */
  function chanceOf(base, V) {
    const skul = typeof V.skulduggery === 'number' ? clamp(V.skulduggery, 0, 1000) : 0;
    return clamp(base * LU.mod.value('law.heat', 1) * (1 - 0.3 * (skul / 1000)), 0.05, 0.9);
  }
  function caughtChance(kind, V) {
    return chanceOf(THEFT[kind].base, V);
  }

  /** 범죄 한 건: 잡혔는지 굴리고 결과 장면을 만든다(LU Scene).
   *  o = { base, price(변상 기준, 물가 반영된 펜스), pts, caughtPts, crime?, why, okKey, okVars?, caughtKey, caughtVars?, back, exitLabel?, warnKey?, title?, serious? }
   *  serious: 훈방·약식 벌금 없이 바로 기소(뒷골목의 마약·방화·주거침입 같은 무거운 범죄)
   *  → { caught, out?: warn | fine | charged | arrest } */
  function offense(o, V) {
    const s = st();
    const crime = o.crime || 'petty';
    if (LU.rng.random() >= chanceOf(o.base, V)) {
      LU.game.crime(crime, o.pts, V);
      scene(o.title || 'law.scene.theft', [{ key: o.okKey, vars: o.okVars }], [{ label: o.exitLabel || 'law.exit.slip', to: o.back, minutes: 2 }]);
      return { caught: false };
    }
    LU.game.crime(crime, o.caughtPts, V);
    return { caught: true, out: book(o, V) };
  }

  /** 잡힌 뒤: 체포·훈방·약식 벌금·기소를 정하고 장면을 만든다. 경찰 시스템의 불심검문도 이걸 쓴다(law:book).
   *  수배 중(wanted)이거나 경찰 수배 단계가 높으면(보정치 law.arrest 0.6 이상) 바로 판결실로 */
  function book(o, V) {
    const s = st();
    const crime = o.crime || 'petty';
    const lines = (o.pre || []).concat(o.caughtKey ? [{ key: o.caughtKey, vars: o.caughtVars }] : []);
    const toStation = [{ label: 'law.exit.station', to: STATION, minutes: 120, wiki: '<<endevent>>' }];
    const title = o.caughtTitle || 'law.scene.caught';
    let out;
    if (LU.game.crimes(V).total >= 2500 || LU.conditions.has('wanted') || LU.mod.value('law.arrest', 0) >= 0.6) {
      lines.push({ key: 'law.caught.arrest' });
      scene(title, lines, [{ label: 'law.exit.cell', to: 'Police Cell', minutes: 60, wiki: '<<endevent>>' }]);
      out = 'arrest';
    } else if (!o.serious && !L.recordSev() && !s.caught) {
      const pay = o.price * 3;
      if (pay > 0 && LU.pay.charge(pay, V, 'restitution')) lines.push({ key: o.warnKey || 'law.caught.warn', vars: { amount: money(pay) } });
      else lines.push({ key: o.warnBrokeKey || 'law.caught.warnBroke' });
      scene(title, lines, toStation);
      out = 'warn';
    } else if (!o.serious && L.recordSev() < 0.6 && !LU.conditions.has('probation')) {
      const amount = Math.round(LU.pay.price(randInt(10, 30) * 1000) / 1000) * 1000;
      L.addRecord('fine', { src: 'mod', crimes: [crime] });
      const f = L.issueFine(amount, o.why);
      lines.push({ key: 'law.caught.fine', vars: { amount: money(f.amount), days: LAW.fineDue } });
      scene(title, lines, toStation);
      out = 'fine';
    } else {
      const c = L.charge(o.why);
      lines.push({ key: 'law.caught.charged', vars: { days: c.hearing - LU.state.core().day } });
      scene(title, lines, toStation);
      out = 'charged';
    }
    s.caught += 1;
    return out;
  }

  function steal(kind, V) {
    const T = THEFT[kind];
    if (!T) return null;
    const r = offense({ base: T.base, price: LU.pay.price(T.price), pts: T.pts, caughtPts: T.caughtPts, why: 'theft', okKey: 'law.steal.ok.' + kind, caughtKey: 'law.steal.caught.' + kind, back: T.back }, V);
    if (!r.caught) {
      if (T.food) LU.events.emit('food:consumed', Object.assign({ V }, T.food));
      else LU.events.emit('law:stolen', { item: kind });
    }
    return r;
  }

  // 다른 시스템이 저지른 범죄(아이템: 밀주·짝퉁 뒷거래). 결과는 e.result에 적는다
  LU.events.on('law:offense', (e) => {
    try {
      if (!e || !st()) return;
      e.result = offense(e, e.V || State.variables);
    } catch (err) {
      console.error('[LU] 범죄 처리 실패', err);
    }
  });

  // 잡힌 뒤의 처리만(경찰 불심검문에서 나온 밀주·짝퉁, 뇌물). 결과는 e.result = { out }
  LU.events.on('law:book', (e) => {
    try {
      if (!e || !st()) return;
      const V = e.V || State.variables;
      if (e.crime && e.pts) LU.game.crime(e.crime, e.pts, V);
      e.result = { out: book(e, V) };
    } catch (err) {
      console.error('[LU] 범죄 처리 실패', err);
    }
  });
  // 다른 시스템이 장면 한 화면을 보여 준다(LU Scene). e = { title, lines: [{ key, vars }], exits: [{ label, to, minutes, wiki }] }
  LU.events.on('law:scene', (e) => {
    if (!e || !st()) return;
    scene(e.title || 'law.scene.title', e.lines || [], e.exits || []);
  });

  /* ---------- 동작 ---------- */
  const requires = { [STATION]: 'Barb Street', Pharmacy: 'Hospital Foyer', 'Ocean Breeze': 'Cliff Street', Supermarket: 'Shopping Centre' };

  function fineRows(V, out, here) {
    const s = st();
    const d = LU.state.core().day;
    for (const f of s.fines.slice(0, 5)) {
      if (f.contest) {
        out.push({ label: 'law.fineContested', note: true, vars: { n: f.n, amount: money(f.amount) } });
        continue;
      }
      const a = { id: 'lawPayFine', arg: f.n, minutes: 5, label: d > f.due ? 'law.payFineLate' : 'law.payFine', vars: { n: f.n, amount: money(f.amount), days: Math.max(0, f.due - d) } };
      if (!LU.pay.canPay(f.amount, V)) a.disabled = 'econ.notEnough';
      out.push(a);
      if (here === COURT && !f.warrant && d - f.day <= LAW.contestDays) out.push({ id: 'lawContest', arg: f.n, minutes: 20, label: 'law.contest', vars: { n: f.n, days: LAW.contestDays - (d - f.day) } });
    }
  }

  function courtRows(V, now) {
    const s = st();
    const out = [];
    if (!courtOpen(now)) return [{ label: 'law.court.closed', note: true }];
    if (s.scene && s.scene.jail) return out;
    const d = now.dayIndex;
    for (const c of s.cases) {
      const what = LU.t('law.case.' + c.type);
      if (c.hearing === d) {
        const a = { id: 'lawAttend', arg: c.n, minutes: c.type === 'contest' ? 60 : c.type === 'civil' ? 90 : 120, label: 'law.attend', vars: { what }, to: SCENE };
        if (now.hour < LAW.hearingHours[0]) a.disabled = 'law.attendWait';
        else if (now.hour >= LAW.hearingHours[1]) a.disabled = 'law.attendLate';
        out.push(a);
      } else out.push({ label: 'law.caseLine', note: true, vars: { what, days: c.hearing - d, lawyer: LU.t('law.lawyer.' + (c.lawyer || 'none')) } });
      if (!c.lawyer && c.hearing >= d) {
        const fee = L.lawyerFee(c, 'private');
        const a = { id: 'lawHire', arg: c.n, minutes: 40, label: 'law.hire', vars: { what, fee: money(fee) } };
        if (!LU.pay.canPay(fee, V)) a.disabled = 'econ.notEnough';
        out.push(a);
        if (c.type === 'criminal' || c.type === 'research') {
          const b = { id: 'lawPublic', arg: c.n, minutes: 30, label: 'law.hirePublic', vars: { what } };
          if (!L.publicOk(c, V)) b.disabled = 'law.notPoor';
          out.push(b);
        }
      }
    }
    fineRows(V, out, COURT);
    for (const j of s.judgments) {
      const total = j.owed + j.costs;
      const a = { id: 'lawPayJudgment', arg: j.n, minutes: 10, label: 'law.payJudgment', vars: { who: LU.t('law.creditor.' + j.creditor), amount: money(total) } };
      if (!LU.pay.canPay(total, V)) a.disabled = 'econ.notEnough';
      out.push(a);
    }
    if (!out.length) out.push({ label: 'law.court.nothing', note: true });
    return out;
  }

  function stationRows(V, now) {
    const s = st();
    const out = [];
    if (!LU.actions.decent(V)) return out;
    fineRows(V, out, STATION);
    for (const v of s.victims) {
      if (v.reported || v.status !== 'open' || now.dayIndex - v.day > LAW.victimReport) continue;
      out.push({ id: 'lawReport', arg: v.n, minutes: 40, label: 'law.report', vars: { amount: money(v.amount), days: now.dayIndex - v.day } });
    }
    if (LU.conditions.has('wanted')) out.push({ id: 'lawSurrender', minutes: 60, label: 'law.surrender', to: 'Police Cell', wiki: '<<endevent>>' });
    return out;
  }

  function theftRows(passage, V, now) {
    if (!LU.actions.decent(V)) return [];
    const out = [];
    for (const k of Object.keys(THEFT)) {
      const T = THEFT[k];
      if (T.place !== passage) continue;
      if (k === 'painkiller' && V.daily && V.daily.pharm && V.daily.pharm.closed) continue;
      if (k === 'dash' && (now.hour < CAFE_OPEN[0] || now.hour >= CAFE_OPEN[1])) continue;
      out.push({ id: 'lawSteal', arg: k, minutes: T.minutes, label: 'law.steal.' + k, to: SCENE });
    }
    return out;
  }

  LU.actions.register({
    ids: ['lawPayFine', 'lawContest', 'lawHire', 'lawPublic', 'lawAttend', 'lawPayJudgment', 'lawReport', 'lawSurrender', 'lawSteal', 'lawExit'],
    requires,
    available(passage, V, now) {
      if (passage === SCENE) {
        const sc = st().scene;
        const exits = sc && sc.exits && sc.exits.length ? sc.exits : [{ label: 'law.exit.leave', to: 'Barb Street', minutes: 0 }];
        return exits.map((x, i) => ({ id: 'lawExit', arg: i, label: x.label, vars: x.vars, to: x.to, minutes: x.minutes || 0, wiki: x.wiki || '' }));
      }
      if (passage === COURT) return courtRows(V, now);
      if (passage === STATION) return stationRows(V, now);
      return theftRows(passage, V, now);
    },
    run(id, arg, V, now) {
      const s = st();
      if (id === 'lawExit') {
        s.scene = null;
        return null;
      }
      if (id === 'lawSteal') {
        steal(arg, V);
        return null;
      }
      if (id === 'lawPayFine') {
        const f = L.payFine(arg, V);
        return f ? { key: 'law.done.payFine', vars: { n: f.n, amount: money(f.amount) } } : null;
      }
      if (id === 'lawSurrender') return null; // 원본 판결실이 형을 정한다. 수배 벌금은 거기서 치른 것으로 친다
      if (id === 'lawReport') {
        const v = s.victims.find((x) => x.n === arg);
        if (!v || v.reported) return null;
        v.reported = true;
        return { key: 'law.done.report' };
      }
      if (!courtOpen(now)) return null;
      if (id === 'lawContest') {
        const c = L.contest(arg);
        return c ? { key: 'law.done.contest', vars: { days: c.hearing - now.dayIndex } } : null;
      }
      if (id === 'lawHire' || id === 'lawPublic') {
        const c = L.caseOf(arg);
        const r = L.hire(arg, id === 'lawPublic' ? 'public' : 'private', V);
        if (!r) return null;
        return { key: id === 'lawPublic' ? 'law.done.public' : 'law.done.hire', vars: { fee: money(r.fee), what: LU.t('law.case.' + c.type) } };
      }
      if (id === 'lawPayJudgment') {
        const j = s.judgments.find((x) => x.n === arg);
        if (!j) return null;
        const total = j.owed + j.costs;
        if (!LU.pay.charge(total, V, 'judgment')) return null;
        L.applyPaid(total, V, j);
        return { key: 'law.done.payJudgment', vars: { amount: money(total) } };
      }
      if (id === 'lawAttend') {
        const c = L.caseOf(arg);
        if (!c || c.hearing !== now.dayIndex || now.hour < LAW.hearingHours[0] || now.hour >= LAW.hearingHours[1]) {
          scene('law.scene.court', [{ key: 'law.scene.late' }], [{ label: 'law.exit.court', to: COURT, minutes: 0 }]);
          return null;
        }
        const type = c.type;
        const v = L.attend(arg, V);
        if (!v) return null;
        const lines = [{ key: 'law.scene.hearing.' + type + (c.lawyer ? '.lawyer' : '') }, { key: v.key, vars: v.vars }];
        if (v.jail) {
          scene('law.scene.court', lines, [{ label: 'law.exit.jail', to: 'Police Prison Intro', minutes: 0, wiki: '<<endevent>><<generatePolice 1>>' }]);
          st().scene.jail = true;
        } else if (v.lab) {
          // 특수 보호 처분: 법정을 나서는 순간 연구소 이송이 기다린다(연구소 시스템이 law:committed를 받아 화면을 바꾼다)
          scene('law.scene.court', lines, [{ label: 'law.exit.lab', to: COURT, minutes: 0 }]);
        } else scene('law.scene.court', lines, [{ label: 'law.exit.court', to: COURT, minutes: 0 }]);
        return null;
      }
      return null;
    },
  });

  /* ---------- 화면 ---------- */
  function rowState() {
    const s = st();
    const d = LU.state.core().day;
    if (d == null) return null;
    if (LU.conditions.has('wanted')) return { key: 'wanted', level: 6 };
    const soon = s.cases.filter((c) => c.hearing >= d).sort((a, b) => a.hearing - b.hearing)[0];
    if (soon && soon.hearing - d <= 3) return { key: 'hearing', level: 5, vars: { days: soon.hearing - d } };
    if (s.fines.some((f) => !f.contest && d > f.due)) return { key: 'fineLate', level: 5 };
    if (s.judgments.length) return { key: 'garnish', level: 4 };
    if (s.cases.length) return { key: 'case', level: 4, vars: { days: soon ? soon.hearing - d : 0 } };
    if (s.fines.length) return { key: 'fine', level: 3 };
    if (LU.conditions.has('probation')) return { key: 'probation', level: 3 };
    if (L.recordSev() > 0) return { key: 'record', level: 2 };
    return null;
  }

  LU.panel.row({
    id: 'law',
    icon: 'cuffs',
    order: 40,
    get() {
      const r = rowState();
      if (!r) return null;
      return { label: LU.t('law.label'), desc: LU.t('law.row.' + r.key, r.vars), level: r.level, fill: r.level / 6 };
    },
  });

  LU.panel.add({
    id: 'law',
    icon: 'cuffs',
    order: 16,
    html(V, esc) {
      const s = st();
      const d = LU.state.core().day;
      if (d == null) return '';
      const rec = s.record.filter((r) => L.active(r, d));
      if (!rec.length && !s.fines.length && !s.cases.length && !s.judgments.length && !s.victims.some((v) => v.status === 'open') && s.probation == null) return '';
      let h = '<h4>' + esc(LU.t('law.title')) + '</h4><ul class="lu-conds">';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      for (const c of s.cases) h += li('red', LU.t('law.case.' + c.type), LU.t('law.panelCase', { days: c.hearing - d, lawyer: LU.t('law.lawyer.' + (c.lawyer || 'none')) }));
      for (const f of s.fines) h += li(d > f.due ? 'red' : '', LU.t('law.panelFine', { n: f.n, amount: money(f.amount), why: LU.t('law.why.' + f.why) }), f.contest ? LU.t('law.panelContested') : f.warrant ? LU.t('law.panelWarrant') : d > f.due ? LU.t('law.panelLate', { days: d - f.due }) : LU.t('law.panelDue', { days: f.due - d }));
      for (const j of s.judgments) h += li('red', LU.t('law.panelJudgment', { who: LU.t('law.creditor.' + j.creditor), amount: money(j.owed + j.costs) }), LU.t('law.panelGarnish', { pct: Math.round(j.rate * 100) }));
      if (s.probation != null && d < s.probation) h += li('', LU.t('law.panelProbation'), LU.t('law.panelDays', { days: s.probation - d }));
      for (const r of rec.slice(0, 5)) h += li('', LU.t('law.kind.' + r.kind), LU.t('law.panelRecord', { crimes: (r.crimes || []).map((k) => LU.t('law.crime.' + k)).join(', ') || LU.t('law.crime.none'), years: Math.max(1, Math.ceil((r.until - d) / 365)) }));
      for (const v of s.victims) if (v.status === 'open') h += li('', LU.t('law.panelVictim', { amount: money(v.amount) }), LU.t(v.reported ? 'law.panelReported' : 'law.panelUnreported'));
      return h + '</ul>';
    },
  });

  Object.assign(LU.law, { THEFT, steal, offense, book, chanceOf, caughtChance, sceneTitle, sceneText, courtOpen, rowState });
})(globalThis.LU);
