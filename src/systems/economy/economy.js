/* 경제 (P2): 지갑, 하루 수입·지출 장부, 물가, 카페에서 사 먹기, 그리고 결제 창구(LU.pay).
 * 계좌·카드·대출·신용점수는 bank.js (같은 경제 시스템).
 *
 * 돈은 원본 $money(펜스, £1 = 100)를 그대로 쓴다. 원본 일자리·집세·쇼핑이 바꾼 돈도
 * 시간이 흐를 때마다 늘고 준 만큼 장부에 적는다(원본을 고치지 않고 읽기만 한다).
 * 모드가 파는 물건의 값은 물가 지수(cpi)를 곱해 정한다. 물가는 하루 정산 때 오른다.
 * 다른 시스템(직업·학업)은 LU.pay로 돈을 내고 받는다. 그러면 지갑이 모자랄 때 카드로 내고,
 * 급여는 계좌가 있으면 계좌로 들어간다. */
(function (LU) {
  'use strict';

  const ECON = {
    inflationPerYear: 0.03, // 평균 연 3%
    noisePerDay: 0.0008, // 하루 흔들림(표준편차)
    reportStep: 0.01, // 지난번 알린 뒤로 1% 넘게 바뀌면 요약에 알린다
  };

  // 카페 메뉴 (기본 값, 펜스). 음식 효과는 생존 시스템이 'food:consumed'로 받는다
  const MENU = {
    cafeMeal: { price: 900, minutes: 20, food: { hunger: 1300, thirst: 400, diet: 0.55 } },
    cafeCoffee: { price: 300, minutes: 10, food: { thirst: 500, tiredness: -100 } },
    cafeBun: { price: 250, minutes: 5, food: { hunger: 400, diet: 0.3 } },
  };
  const CAFE_OPEN = [7, 20]; // 원본 Time.openingHours(): 7시~20시

  // 표준정규 난수 (Box-Muller, 시드 난수 사용)
  function gauss() {
    const u = 1 - LU.rng.random();
    const v = LU.rng.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  function st() {
    return LU.state.sys('economy');
  }

  /** 모드 가게 값: 물가 × 보정치(직원 할인 등), 10펜스 단위 */
  function price(base) {
    return LU.pay.price(base);
  }

  function fresh() {
    return {
      cpi: 1,
      cpiReported: 1,
      lastMoney: null,
      today: { in: 0, out: 0 },
      bank: null, // 계좌: { balance, card, opened, interest } (bank.js)
      credit: { score: 600, paid: 0, missed: 0 },
      loan: null,
      wages: [], // 최근 28일 급여 [{ day, amount }] (대출 한도 계산)
      past: [], // 버린 이름의 계좌·대출·점수(신분 시스템, bank.js)
    };
  }

  const sys = LU.registerSystem({
    id: 'economy',
    ECON,
    init: fresh,
    migrate(s, from) {
      if (from < 5) {
        const d = fresh();
        for (const k of ['bank', 'credit', 'loan', 'wages']) if (s[k] === undefined) s[k] = d[k];
      }
      if (from < 16 && !s.past) s.past = [];
    },
    onTick(minutes, ctx) {
      const s = ctx.state;
      const V = ctx.vars;
      if (typeof V.money !== 'number') return;
      if (s.lastMoney != null) {
        const d = V.money - s.lastMoney;
        if (d > 0) s.today.in += d;
        else if (d < 0) s.today.out -= d;
      }
      s.lastMoney = V.money;
    },
  });

  /** 지갑 돈을 옮긴다. ledger가 false면 장부에 적지 않는다(계좌로 옮기기 등) */
  function cash(delta, V, ledger) {
    const s = st();
    const before = LU.game.get('money', V);
    const after = LU.game.add('money', delta, V);
    const d = after - before;
    if (s.lastMoney != null) s.lastMoney += d; // 다음 틱에 두 번 세지 않게 기준도 옮긴다
    if (ledger !== false) {
      if (d > 0) s.today.in += d;
      else s.today.out -= d;
    }
    return d;
  }

  function cardBalance() {
    const b = st().bank;
    // 지급 정지(뒷골목 명의 통장)면 카드가 막힌다
    if (b && b.frozen != null && b.frozen > LU.state.core().day) return 0;
    return b && b.card ? b.balance : 0;
  }

  // 결제 창구: 지갑 먼저, 모자라면 체크카드(계좌). 받는 돈은 계좌가 있으면 계좌로.
  LU.pay.use({
    level: () => st().cpi,
    canPay: (amount, V) => LU.game.get('money', V) >= amount || cardBalance() >= amount,
    charge(amount, V) {
      const s = st();
      if (LU.game.get('money', V) >= amount) {
        cash(-amount, V);
        return 'cash';
      }
      if (cardBalance() >= amount) {
        s.bank.balance -= amount;
        s.today.out += amount;
        return 'card';
      }
      return null;
    },
    lose(amount, V) {
      const take = Math.min(amount, LU.game.get('money', V));
      return take > 0 ? -cash(-take, V) : 0;
    },
    income(amount, V, why) {
      const s = st();
      if (why === 'wage') {
        s.wages.push({ day: LU.state.core().day, amount });
        // 꾸준한 소득은 신용점수에 조금씩 도움이 된다
        s.credit.score = Math.min(850, s.credit.score + 1);
        // 원천징수(연금 보험료 등, 보정치 econ.withhold 0~0.3): 받기 전에 뗀다
        const w = Math.max(0, Math.min(0.3, LU.mod.value('econ.withhold', 0)));
        const held = Math.floor(amount * w);
        if (held > 0) {
          amount -= held;
          LU.events.emit('pay:withheld', { amount: held });
        }
        // 급여 압류(법원 판결, 보정치 econ.garnish 0~0.5): 그 몫은 받기 전에 떼어 간다
        const g = Math.max(0, Math.min(0.5, LU.mod.value('econ.garnish', 0)));
        const cut = Math.floor(amount * g);
        if (cut > 0) {
          amount -= cut;
          LU.events.emit('pay:garnished', { amount: cut });
        }
      }
      if (s.bank) {
        s.bank.balance += amount;
        s.today.in += amount;
        return 'account';
      }
      cash(amount, V);
      return 'cash';
    },
  });

  /** 모드가 돈을 쓸 때 (카페 등). 지갑이 모자라면 카드. 성공하면 'cash' | 'card' */
  function spend(amount, V) {
    V = V || State.variables;
    const how = LU.pay.charge(amount, V, 'shop');
    if (how) LU.events.emit('economy:spent', { amount, how });
    return how;
  }

  LU.settle.on('economy', (ctx) => {
    const s = st();
    // 어제 장부
    if (s.today.in || s.today.out) {
      ctx.report('econ.ledger', { in: LU.game.money(s.today.in), out: LU.game.money(s.today.out) });
    }
    s.today = { in: 0, out: 0 };
    // 물가: 지난 일수만큼 한 번에 (로그 정규 랜덤워크, 평균 연 3%). 경기·사건이 보정치 econ.inflation으로 바꾼다
    const infl = Math.max(-0.5, LU.mod.value('econ.inflation', ECON.inflationPerYear));
    const drift = Math.log(1 + infl) / 365;
    const step = drift * ctx.days + ECON.noisePerDay * Math.sqrt(ctx.days) * gauss();
    s.cpi = Math.max(0.2, s.cpi * Math.exp(step));
    const change = s.cpi / s.cpiReported - 1;
    if (Math.abs(change) >= ECON.reportStep) {
      ctx.report(change > 0 ? 'econ.pricesUp' : 'econ.pricesDown', { pct: Math.abs(Math.round(change * 1000) / 10) });
      s.cpiReported = s.cpi;
    }
    // 오래된 급여 기록은 버린다
    const day = LU.state.core().day;
    s.wages = s.wages.filter((w) => day - w.day < 28);
  });

  // 계좌 압류(법원 판결): 계좌에 있는 만큼 가져간다. 가져간 돈은 e.taken에 적는다
  LU.events.on('law:seize', (e) => {
    try {
      const s = st();
      if (!e || !s.bank || !(s.bank.balance > 0)) return;
      const n = Math.min(Math.round(e.amount || 0), s.bank.balance);
      if (n <= 0) return;
      s.bank.balance -= n;
      s.today.out += n;
      e.taken = (e.taken || 0) + n;
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });

  LU.actions.register({
    ids: Object.keys(MENU),
    available(passage, V, now) {
      if (passage !== 'Ocean Breeze') return [];
      if (now.hour < CAFE_OPEN[0] || now.hour >= CAFE_OPEN[1]) return [];
      return Object.keys(MENU).map((id) => {
        const p = price(MENU[id].price);
        const a = { id, minutes: MENU[id].minutes, label: 'act.' + id, vars: { price: LU.game.money(p) } };
        if (!LU.pay.canPay(p, V)) a.disabled = 'econ.notEnough';
        return a;
      });
    },
    run(id, arg, V, now) {
      const item = MENU[id];
      if (!item || now.hour < CAFE_OPEN[0] || now.hour >= CAFE_OPEN[1]) return null;
      const p = price(item.price);
      const how = spend(p, V);
      if (!how) return null;
      LU.events.emit('food:consumed', Object.assign({ V }, item.food));
      return { key: 'act.done.' + id + (how === 'card' ? '.card' : ''), vars: { price: LU.game.money(p) } };
    },
  });

  // 생활 창: 돈 칸
  LU.panel.add({
    id: 'money',
    icon: 'coin',
    order: 20,
    html(V, esc) {
      const s = st();
      if (!V || typeof V.money !== 'number' || !s) return '';
      let h = '<h4>' + esc(LU.t('econ.money')) + '</h4>';
      h += '<p>' + esc(LU.t('econ.wallet')) + ' <span class="gold">' + esc(LU.game.money(V.money)) + '</span>';
      if (s.bank) h += ' · ' + esc(LU.t('bank.account')) + ' <span class="gold">' + esc(LU.game.money(s.bank.balance)) + '</span>';
      h += ' · ' + esc(LU.t('econ.cpi')) + ' ' + (s.cpi * 100).toFixed(1) + '</p>';
      h += '<p class="lu-muted">' + esc(LU.t('econ.today', { in: LU.game.money(s.today.in), out: LU.game.money(s.today.out) })) + '</p>';
      if (LU.economy && LU.economy.bankPanel) h += LU.economy.bankPanel(esc);
      return h;
    },
  });

  LU.economy = { MENU, ECON, price, spend, cash, _sys: sys };
})(globalThis.LU);
