/* 은행 (경제 시스템): 계좌, 체크카드, 대출, 신용점수.
 * 원본 DoL에는 은행이 없다. 하이 스트리트 사무실 건물 로비(Office Lobby)에 지점을 두고,
 * 창구는 모드 패시지 "LU Bank"(src/twee/places.twee)다.
 *
 *   계좌   지갑 돈을 맡기고 찾는다. 연 1.5% 이자를 날마다 쌓아 두었다가 4주마다 넣어 준다.
 *          계좌를 만들면 체크카드가 함께 나온다. 지갑이 모자라면 모드 가게에서 카드로 낸다.
 *          급여(LU.pay.income)는 계좌가 있으면 계좌로 들어간다.
 *   대출   신용점수 450 이상이면 빌릴 수 있다. 26주 동안 매주 같은 돈을 계좌에서 자동으로 뺀다.
 *          이자율은 신용점수에 따라 연 10~35%. 못 내면 연체료가 붙고 점수가 떨어진다.
 *          4번 연속 못 내면 추심: 지갑에서 그 주 납부금만큼 가져간다.
 *   신용점수 300~850, 처음 600. 제때 내면 오르고, 연체하면 크게 떨어진다. 급여가 들어올 때마다 1점.
 *
 *   현금 한도 하루에 창구에서 찾을 수 있는 현금은 £2,000(물가 곱함). 큰돈은 며칠에 걸쳐 빼야 한다.
 *   추심    진료비 추심(med:collections)은 신용점수 −60. 집에서 쫓겨나면(housing:evicted) −50, 못 갚은 월세가 남으면 −60 더. 이혼(social:divorced { share })은 지갑·계좌의 그 몫이 넘어간다.
 *
 * 정산은 경과 일수로 한 번에 계산한다. 주마다 돌아오는 납부일만 그 수만큼 처리한다(대출 기간이 상한). */
(function (LU) {
  'use strict';

  const BANK = {
    place: 'LU Bank',
    lobby: 'Office Lobby',
    lobbyExit: 'High Street', // 로비가 평소 갈래로 그려졌을 때만 있는 원본 링크
    savingsAPR: 0.015,
    interestEvery: 28, // 이자를 넣어 주는 주기(일)
    termWeeks: 26,
    lateFee: 1000, // 연체료 £10
    minScore: 450,
    offers: [10000, 30000, 100000, 200000], // 빌릴 수 있는 돈(펜스)
    collectAfter: 4, // 연속 연체 이 횟수부터 추심
    cashPerDay: 200000, // 하루 현금 인출 한도 £2,000 (물가 곱함)
    score: { min: 300, max: 850, open: 10, paid: 4, missed: -35, closed: 15, collections: -60, evicted: -50, thin: 520, exposed: -80 },
    // 빌려준 명의가 범죄에 쓰였다(뒷골목 crew:nameUsed): 신용점수, 통장이면 지급 정지 일수
    named: { account: -150, phone: -40, ceo: -120 },
    frozenDays: 120,
  };

  // 지급 정지(대포통장): 돈은 들어오지만 찾지도 카드로 쓰지도 못한다
  LU.conditions.define({ id: 'accountFrozen', effects: [{ stat: 'mind.mood', add: -6 }, { stat: 'mind.stressPerHour', add: 3 }] });

  LU.conditions.define({
    id: 'debtOverdue',
    effects: [
      { stat: 'mind.stressPerHour', add: 8 },
      { stat: 'mind.mood', add: -10 },
    ],
  });

  const st = () => LU.state.sys('economy');
  const clampScore = (x) => Math.max(BANK.score.min, Math.min(BANK.score.max, Math.round(x)));

  /** 은행 영업시간: 월~금 9~17시, 토 9~13시 (weekDay 1~7 = 일~토) */
  function isOpen(now) {
    if (now.weekDay >= 2 && now.weekDay <= 6) return now.hour >= 9 && now.hour < 17;
    if (now.weekDay === 7) return now.hour >= 9 && now.hour < 13;
    return false;
  }

  /** 대출 심사에 쓰는 점수: 신용점수 + 보정치 econ.creditBonus(직위 신용 보증 등) */
  function effScore(s) {
    return clampScore(LU.mod.value('econ.creditBonus', s.credit.score));
  }

  /** 연이율: 점수 300 → 35%, 850 → 10% */
  function loanAPR(score) {
    const t = (clampScore(score) - BANK.score.min) / (BANK.score.max - BANK.score.min);
    // 기준금리(도시: 금리 인상·경제 위기가 보정치 econ.loanRate로 더한다)
    const extra = Math.max(-0.05, Math.min(0.2, LU.mod.value('econ.loanRate', 0)));
    return Math.round((0.35 - 0.25 * t + extra) * 1000) / 1000;
  }

  /** 매주 낼 돈 (원리금 균등, 펜스 올림) */
  function weekly(principal, apr, weeks) {
    const r = apr / 52;
    if (r <= 0) return Math.ceil(principal / weeks);
    return Math.ceil((principal * r) / (1 - Math.pow(1 + r, -weeks)));
  }

  /** 빌릴 수 있는 최대 금액 (펜스). 점수와 최근 4주 급여로 정한다 */
  function loanLimit(s) {
    const score = effScore(s);
    if (!s.bank || score < BANK.minScore) return 0;
    const byScore = ((score - BANK.minScore) / (BANK.score.max - BANK.minScore)) * 100000;
    const wages = s.wages.reduce((a, w) => a + w.amount, 0);
    return Math.min(300000, Math.round(byScore + wages * 2));
  }

  function offers(s) {
    const lim = loanLimit(s);
    return BANK.offers.filter((o) => o <= lim);
  }

  function syncOverdue(s) {
    const run = s.loan ? s.loan.run : 0;
    if (run > 0) LU.conditions.apply('debtOverdue', { severity: Math.min(1, run / 3), src: 'economy' });
    else if (LU.conditions.has('debtOverdue')) LU.conditions.remove('debtOverdue');
  }

  function today() {
    return LU.state.core().day;
  }

  /* ---------- 창구 동작 ---------- */
  function open(V) {
    const s = st();
    if (s.bank) return false;
    s.bank = { balance: 0, card: true, opened: today(), interest: 0, period: Math.floor(today() / BANK.interestEvery) };
    s.credit.score = clampScore(s.credit.score + BANK.score.open);
    LU.events.emit('bank:opened', {});
    return true;
  }

  function deposit(amount, V) {
    const s = st();
    if (!s.bank) return 0;
    amount = Math.min(amount, LU.game.get('money', V));
    if (!(amount > 0)) return 0;
    LU.economy.cash(-amount, V, false);
    s.bank.balance += amount;
    return amount;
  }

  /** 오늘 더 찾을 수 있는 현금 */
  function cashLeft(s) {
    const lim = Math.round(BANK.cashPerDay * LU.pay.level());
    if (!s.bank || s.bank.cashDay !== today()) return lim;
    return Math.max(0, lim - (s.bank.cashOut || 0));
  }

  /** 지급 정지 중인지(뒷골목 명의 통장) */
  function frozen(s) {
    return !!(s.bank && s.bank.frozen != null && s.bank.frozen > today());
  }

  function withdraw(amount, V) {
    const s = st();
    if (!s.bank || frozen(s)) return 0;
    amount = Math.min(amount, s.bank.balance, cashLeft(s));
    if (!(amount > 0)) return 0;
    if (s.bank.cashDay !== today()) {
      s.bank.cashDay = today();
      s.bank.cashOut = 0;
    }
    s.bank.cashOut += amount;
    s.bank.balance -= amount;
    LU.economy.cash(amount, V, false);
    return amount;
  }

  function borrow(amount, V) {
    const s = st();
    if (!s.bank || s.loan || offers(s).indexOf(amount) < 0) return null;
    const apr = loanAPR(effScore(s));
    s.loan = {
      principal: amount,
      owed: amount,
      apr,
      weekly: weekly(amount, apr, BANK.termWeeks),
      next: today() + 7, // 첫 납부일
      run: 0, // 연속 연체
      missed: 0,
      paid: 0,
    };
    s.bank.balance += amount; // 빌린 돈은 계좌로. 소득이 아니므로 장부에 적지 않는다
    LU.events.emit('bank:loan', { amount });
    return s.loan;
  }

  /** 미리 갚기: 한 주 치, 또는 전부 (계좌에서) */
  function repay(all) {
    const s = st();
    const L = s.loan;
    if (!s.bank || !L) return 0;
    const want = all ? L.owed : Math.min(L.weekly, L.owed);
    if (s.bank.balance < want) return 0;
    s.bank.balance -= want;
    s.today.out += want;
    L.owed -= want;
    if (L.owed <= 0) closeLoan(s, null);
    return want;
  }

  function closeLoan(s, ctx) {
    s.credit.score = clampScore(s.credit.score + BANK.score.closed);
    s.credit.paid += 1;
    s.loan = null;
    if (ctx) ctx.report('bank.loanPaid');
    LU.events.emit('bank:loanPaid', {});
    syncOverdue(s);
  }

  /* ---------- 정산 ---------- */
  LU.settle.on('economy', (ctx) => {
    const s = st();
    const day = today();
    const V = typeof State !== 'undefined' ? State.variables : null;
    // 예금 이자: 지난 일수만큼 한 번에 쌓고, 주기가 바뀌면 넣어 준다
    if (s.bank) {
      s.bank.interest += (s.bank.balance * BANK.savingsAPR * ctx.days) / 365;
      const period = Math.floor(day / BANK.interestEvery);
      if (s.bank.period == null) s.bank.period = period;
      if (period !== s.bank.period) {
        const p = Math.floor(s.bank.interest);
        s.bank.interest -= p;
        s.bank.period = period;
        if (p > 0) {
          s.bank.balance += p;
          s.today.in += p;
          ctx.report('bank.interest', { amount: LU.game.money(p) });
        }
      }
    }
    // 대출 납부: 지난 납부일 수만큼 (대출 기간이 상한이라 몇 번 안 돈다)
    const L = s.loan;
    if (L && s.bank) {
      let paid = 0;
      let missed = 0;
      let seized = 0;
      let guard = 0;
      while (s.loan && L.next <= day && guard++ < 520) {
        L.owed += Math.round((L.owed * L.apr) / 52); // 그 주 이자
        const due = Math.min(L.weekly, L.owed);
        if (s.bank.balance >= due) {
          s.bank.balance -= due;
          s.today.out += due;
          L.owed -= due;
          L.paid += 1;
          L.run = 0;
          paid += due;
          s.credit.score = clampScore(s.credit.score + BANK.score.paid);
        } else {
          L.owed += BANK.lateFee;
          L.run += 1;
          L.missed += 1;
          missed += 1;
          s.credit.missed += 1;
          s.credit.score = clampScore(s.credit.score + BANK.score.missed);
          // 추심으로 넘어간 첫 주: 은행이 법원에 지급명령을 낸다(법률 시스템)
          if (L.run === BANK.collectAfter) LU.events.emit('bank:collections', { amount: L.owed });
          if (L.run >= BANK.collectAfter && V) {
            // 추심: 지갑에서 그 주 납부금만큼
            const take = Math.min(LU.game.get('money', V), Math.min(L.weekly, L.owed));
            if (take > 0) {
              LU.economy.cash(-take, V);
              L.owed -= take;
              seized += take;
            }
          }
        }
        L.next += 7;
        if (L.owed <= 0) closeLoan(s, ctx);
      }
      if (paid) ctx.report('bank.loanPayment', { amount: LU.game.money(paid) });
      if (missed) ctx.report('bank.loanMissed', { n: missed, score: s.credit.score }, 'warn');
      if (seized) ctx.report('bank.collected', { amount: LU.game.money(seized) }, 'warn');
      syncOverdue(s);
    }
  });

  /* ---------- 링크 ---------- */
  const AMOUNTS = [1000, 5000];

  LU.actions.register({
    ids: ['bankOpen', 'bankDeposit', 'bankWithdraw', 'bankBorrow', 'bankRepay'],
    requires: { [BANK.lobby]: BANK.lobbyExit },
    available(passage, V, now) {
      const s = st();
      if (passage === BANK.lobby) {
        if (!LU.actions.decent(V)) return [];
        if (!isOpen(now)) return [{ label: 'bank.enter', disabled: 'bank.closed', minutes: 0 }];
        return [{ label: 'bank.enter', to: BANK.place, minutes: 1 }];
      }
      if (passage !== BANK.place) return [];
      const out = [];
      const leave = { label: 'bank.leave', to: BANK.lobby, minutes: 1, last: true };
      if (!isOpen(now)) return [{ label: 'bank.closedNow', note: true }, leave];
      if (!s.bank) {
        out.push({ id: 'bankOpen', label: 'bank.open', minutes: 15 });
        return out.concat(leave);
      }
      const money = LU.game.get('money', V);
      out.push({ label: 'bank.status', note: true, vars: { balance: LU.game.money(s.bank.balance), score: s.credit.score } });
      for (const a of AMOUNTS) if (money >= a) out.push({ id: 'bankDeposit', arg: a, label: 'bank.deposit', vars: { amount: LU.game.money(a) }, minutes: 2 });
      if (money > 0 && AMOUNTS.indexOf(money) < 0) out.push({ id: 'bankDeposit', arg: money, label: 'bank.depositAll', vars: { amount: LU.game.money(money) }, minutes: 2 });
      const bal = s.bank.balance;
      if (frozen(s)) out.push({ label: 'bank.frozen', note: true, vars: { days: s.bank.frozen - today() } });
      const left = frozen(s) ? 0 : cashLeft(s);
      const can = Math.min(bal, left);
      if (bal > 0 && left <= 0) out.push({ label: 'bank.withdrawAll', vars: { amount: LU.game.money(bal) }, disabled: frozen(s) ? 'bank.frozenShort' : 'bank.limitReached', minutes: 0 });
      for (const a of AMOUNTS) if (can >= a) out.push({ id: 'bankWithdraw', arg: a, label: 'bank.withdraw', vars: { amount: LU.game.money(a) }, minutes: 2 });
      if (can > 0 && AMOUNTS.indexOf(can) < 0) {
        out.push({ id: 'bankWithdraw', arg: can, label: can < bal ? 'bank.withdrawLimit' : 'bank.withdrawAll', vars: { amount: LU.game.money(can) }, minutes: 2 });
      }
      if (s.loan) {
        const L = s.loan;
        out.push({ label: 'bank.loanStatus', note: true, vars: { owed: LU.game.money(L.owed), weekly: LU.game.money(L.weekly), days: Math.max(0, L.next - now.dayIndex) } });
        const one = Math.min(L.weekly, L.owed);
        const r1 = { id: 'bankRepay', arg: 'week', label: 'bank.repayWeek', vars: { amount: LU.game.money(one) }, minutes: 5 };
        if (bal < one) r1.disabled = 'bank.lowBalance';
        out.push(r1);
        if (L.owed > one) {
          const r2 = { id: 'bankRepay', arg: 'all', label: 'bank.repayAll', vars: { amount: LU.game.money(L.owed) }, minutes: 5 };
          if (bal < L.owed) r2.disabled = 'bank.lowBalance';
          out.push(r2);
        }
      } else {
        const list = offers(s);
        const apr = loanAPR(effScore(s));
        if (!list.length) out.push({ label: 'bank.loan', disabled: effScore(s) < BANK.minScore ? 'bank.loanLowScore' : 'bank.loanNoIncome', minutes: 0 });
        for (const o of list) {
          out.push({
            id: 'bankBorrow',
            arg: o,
            minutes: 20,
            label: 'bank.borrow',
            vars: { amount: LU.game.money(o), apr: Math.round(apr * 1000) / 10, weeks: BANK.termWeeks, weekly: LU.game.money(weekly(o, apr, BANK.termWeeks)) },
          });
        }
      }
      return out.concat(leave);
    },
    run(id, arg, V, now) {
      if (!isOpen(now)) return null;
      const s = st();
      if (id === 'bankOpen') return open(V) ? { key: 'bank.done.open' } : null;
      if (id === 'bankDeposit') {
        const n = deposit(Number(arg), V);
        return n ? { key: 'bank.done.deposit', vars: { amount: LU.game.money(n), balance: LU.game.money(s.bank.balance) } } : null;
      }
      if (id === 'bankWithdraw') {
        const n = withdraw(Number(arg), V);
        return n ? { key: 'bank.done.withdraw', vars: { amount: LU.game.money(n), balance: LU.game.money(s.bank.balance) } } : null;
      }
      if (id === 'bankBorrow') {
        const L = borrow(Number(arg), V);
        return L ? { key: 'bank.done.borrow', vars: { amount: LU.game.money(L.principal), weekly: LU.game.money(L.weekly) } } : null;
      }
      if (id === 'bankRepay') {
        const n = repay(arg === 'all');
        if (!n) return null;
        return { key: s.loan ? 'bank.done.repay' : 'bank.done.repaidAll', vars: { amount: LU.game.money(n) } };
      }
      return null;
    },
  });

  /** 생활 창의 돈 칸 아래: 신용점수, 대출 */
  function bankPanel(esc) {
    const s = st();
    let h = '';
    if (s.bank) {
      h += '<p class="lu-muted">' + esc(LU.t('bank.panelCredit', { score: s.credit.score })) + (s.bank.card ? ' · ' + esc(LU.t('bank.card')) : '') + '</p>';
      if (frozen(s)) h += '<p class="lu-warn">' + esc(LU.t('bank.panelFrozen', { days: s.bank.frozen - today() })) + '</p>';
    } else {
      h += '<p class="lu-muted">' + esc(LU.t('bank.panelNone')) + '</p>';
    }
    if (s.loan) {
      const L = s.loan;
      h += '<p' + (L.run ? ' class="lu-warn"' : '') + '>' + esc(LU.t('bank.panelLoan', { owed: LU.game.money(L.owed), weekly: LU.game.money(L.weekly) })) +
        (L.run ? ' · ' + esc(LU.t('bank.panelOverdue', { n: L.run })) : '') + '</p>';
    }
    return h;
  }

  /* ---------- 다른 시스템의 일 (이벤트로만) ---------- */
  // 집에서 쫓겨남: 밀린 월세 때문이면 신용점수가 깎이고, 보증금으로도 못 메운 돈이 남으면 추심만큼 더
  LU.events.on('housing:evicted', (p) => {
    try {
      if (!p || p.why !== 'arrears') return;
      const s = st();
      s.credit.score = clampScore(s.credit.score + BANK.score.evicted + (p.debt > 0 ? BANK.score.collections : 0));
      s.credit.missed++;
    } catch (e) {
      /* 상태가 아직 없음 */
    }
  });
  // 탈것 할부를 두 번 걸러 차를 가져갔다: 연체와 같고, 남은 돈이 있으면 추심만큼 더
  LU.events.on('vehicle:repossessed', (p) => {
    try {
      const s = st();
      s.credit.score = clampScore(s.credit.score + BANK.score.missed * 2 + (p && p.owed > 0 ? BANK.score.collections : 0));
      s.credit.missed++;
    } catch (e) {
      /* 상태가 아직 없음 */
    }
  });
  // 개조 구독료가 밀려 회수됐다(개조 시스템): 탈것 회수와 같다
  LU.events.on('cyber:repossessed', (p) => {
    try {
      const s = st();
      s.credit.score = clampScore(s.credit.score + BANK.score.missed * 2 + (p && p.owed > 0 ? BANK.score.collections : 0));
      s.credit.missed++;
    } catch (e) {
      /* 상태가 아직 없음 */
    }
  });
  // 진료비 추심: 신용점수가 크게 깎인다
  LU.events.on('med:collections', () => {
    try {
      const s = st();
      s.credit.score = clampScore(s.credit.score + BANK.score.collections);
      s.credit.missed++;
    } catch (e) {
      /* 상태가 아직 없음 */
    }
  });
  // 판결로 압류한 돈이 은행 대출로 들어온다(법률 시스템). 실제로 갚은 만큼 e.applied에 더한다
  LU.events.on('law:paid', (e) => {
    try {
      const s = st();
      if (!e || e.creditor !== 'bank' || !s.loan) return;
      const n = Math.min(Math.round(e.amount || 0), s.loan.owed);
      if (n <= 0) return;
      s.loan.owed -= n;
      e.applied = (e.applied || 0) + n;
      if (s.loan.owed <= 0) closeLoan(s, null);
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 이혼: 지갑과 계좌의 몫(share)이 재산 분할로 넘어간다
  LU.events.on('social:divorced', (e) => {
    try {
      const s = st();
      const V = typeof State !== 'undefined' ? State.variables : null;
      const share = Math.max(0, Math.min(1, (e && e.share) || 0));
      if (!share) return;
      if (V) {
        const cut = Math.floor(LU.game.get('money', V) * share);
        if (cut > 0) LU.economy.cash(-cut, V);
      }
      if (s.bank && s.bank.balance > 0) {
        const cut = Math.floor(s.bank.balance * share);
        s.bank.balance -= cut;
        s.today.out += cut;
      }
    } catch (err) {
      console.error('[LU] 재산 분할 실패', err);
    }
  });

  // 뒷골목: 계좌가 있는지(명의를 빌려줄 수 있는지) 묻는다
  LU.events.on('bank:has', (e) => {
    try {
      const s = st();
      if (!e || !s) return;
      e.has = !!s.bank;
      e.frozen = frozen(s);
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  // 뒷골목: 빌려준 명의가 범죄에 쓰였다. 신용점수가 깎이고, 통장이면 지급 정지
  // 내 정보 팔기: 판 정보가 새어 나가 명의 도용 대출 시도가 신용 기록에 남는다
  LU.events.on('data:breach', (e) => {
    try {
      const s = st();
      if (!s || !e || !e.score) return;
      s.credit.score = clampScore(s.credit.score + e.score);
    } catch (err) {
      console.error('[LU] 정보 유출(은행) 실패', err);
    }
  });
  LU.events.on('crew:nameUsed', (e) => {
    try {
      const s = st();
      if (!e || !s || BANK.named[e.kind] == null) return;
      s.credit.score = clampScore(s.credit.score + BANK.named[e.kind]);
      s.credit.missed++;
      if (e.kind === 'account' && s.bank) {
        s.bank.frozen = today() + BANK.frozenDays;
        LU.conditions.apply('accountFrozen', { severity: 1, until: LU.clock.now() + BANK.frozenDays * 1440, src: 'bank' });
      }
    } catch (err) {
      console.error('[LU] 명의 도용(은행) 실패', err);
    }
  });

  // 개인파산(빚 시스템): 신청 때 대출과 계좌 돈을 알려 주고, 허가되면 계좌에서 남길 돈 위를 가져가고 대출을 지운다
  LU.events.on('debt:tally', (q) => {
    try {
      const s = st();
      if (!q || !s) return;
      if (s.loan && s.loan.owed > 0) q.claims.push({ creditor: 'bank', amount: s.loan.owed });
      if (s.bank) q.bank += Math.max(0, s.bank.balance);
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });
  LU.events.on('debt:liquidate', (e) => {
    try {
      const s = st();
      if (!e || !s.bank || !(s.bank.balance > 0)) return;
      const keep = Math.min(s.bank.balance, Math.max(0, e.keep || 0));
      const take = s.bank.balance - keep;
      e.keep = Math.max(0, (e.keep || 0) - keep);
      if (take <= 0) return;
      s.bank.balance = keep;
      s.today.out += take;
      e.taken = (e.taken || 0) + take;
    } catch (err) {
      console.error('[LU] 파산 계좌 정리 실패', err);
    }
  });
  LU.events.on('debt:discharged', () => {
    try {
      const s = st();
      s.loan = null;
      s.credit.score = BANK.score.min;
      s.credit.missed++;
      syncOverdue(s);
    } catch (err) {
      console.error('[LU] 파산 면책(은행) 실패', err);
    }
  });

  // 신분을 바꿨다(신분 시스템): 옛 이름 계좌·카드·대출은 보관함(past)으로. 계좌 돈은 찾지 못한다.
  // 새 이름은 기록이 없는 점수(thin)에서 시작한다. 들키면 옛 대출이 추심 상태로 돌아오고 점수가 둘 중 낮은 쪽에서 더 깎인다(계좌 돈은 동결된 채)
  LU.events.on('identity:changed', (e) => {
    try {
      const s = st();
      if (!s.past) s.past = [];
      s.past.push({ gen: ((e && e.gen) || 1) - 1, bank: s.bank, loan: s.loan, score: s.credit.score });
      if (s.past.length > 6) s.past.shift();
      s.bank = null;
      s.loan = null;
      s.credit = { score: BANK.score.thin, paid: 0, missed: 0 };
      s.wages = [];
      syncOverdue(s);
    } catch (err) {
      console.error('[LU] 신분 바꾸기(은행) 실패', err);
    }
  });
  LU.events.on('identity:exposed', () => {
    try {
      const s = st();
      let low = s.credit.score;
      for (const p of s.past || []) {
        low = Math.min(low, p.score);
        if (!p.loan || !(p.loan.owed > 0)) continue;
        if (s.loan) s.loan.owed += p.loan.owed;
        else {
          s.loan = p.loan;
          s.loan.next = today() + 7;
        }
        s.loan.run = Math.max(s.loan.run, BANK.collectAfter);
      }
      s.past = [];
      s.credit.score = clampScore(low + BANK.score.exposed);
      s.credit.missed++;
      if (s.loan && s.loan.owed > 0) LU.events.emit('bank:collections', { amount: s.loan.owed });
      syncOverdue(s);
    } catch (err) {
      console.error('[LU] 신분 들킴(은행) 실패', err);
    }
  });

  /* ---------- 상속(연금·상속 시스템) ----------
   * 옛 이름 계좌는 묶여 있지만 남의 손으로는 빠진다. 브로커가 카드로 비우거나(estate:drain), 변호사가 상속 재산으로 모은다(estate:open).
   * 상속 재산에서 옛 이름 대출부터 갚는다(estate:paid). */
  const pastOf = (gen) => (st().past || []).find((p) => p.gen === gen);
  LU.events.on('estate:drain', (e) => {
    try {
      const p = e && pastOf(e.gen);
      if (!p || !p.bank || !(p.bank.balance > 0)) return;
      e.taken = (e.taken || 0) + p.bank.balance;
      p.bank.balance = 0;
    } catch (err) {
      console.error('[LU] 옛 계좌 비우기 실패', err);
    }
  });
  LU.events.on('estate:open', (e) => {
    try {
      const p = e && pastOf(e.gen);
      if (!p) return;
      if (p.bank && p.bank.balance > 0) {
        const n = Math.round(p.bank.balance + Math.floor(p.bank.interest || 0));
        e.assets += n;
        e.parts.push({ what: 'bank', amount: n });
        p.bank.balance = 0;
        p.bank.interest = 0;
      }
      if (p.loan && p.loan.owed > 0) e.claims.push({ creditor: 'bank', amount: p.loan.owed });
    } catch (err) {
      console.error('[LU] 상속 재산(은행) 실패', err);
    }
  });
  LU.events.on('estate:paid', (e) => {
    try {
      const p = e && e.creditor === 'bank' && pastOf(e.gen);
      if (!p || !p.loan) return;
      p.loan.owed -= Math.round(e.amount || 0);
      if (p.loan.owed <= 0) p.loan = null;
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });

  Object.assign(LU.economy, { BANK, isOpen, cashLeft, effScore, loanAPR, weekly, loanLimit, offers, bankPanel, frozen, _bank: { open, deposit, withdraw, borrow, repay } });
})(globalThis.LU);
