/* 경제 (P2 첫 단계): 지갑, 하루 수입·지출 장부, 물가, 카페에서 사 먹기.
 *
 * 돈은 원본 $money(펜스, £1 = 100)를 그대로 쓴다. 원본 일자리·집세·쇼핑이 바꾼 돈도
 * 시간이 흐를 때마다 늘고 준 만큼 장부에 적는다(원본을 고치지 않고 읽기만 한다).
 * 모드가 파는 물건의 값은 물가 지수(cpi)를 곱해 정한다. 물가는 하루 정산 때 오른다.
 * 계좌·카드·대출은 다음 단계. */
(function (LU) {
  'use strict';

  const ECON = {
    inflationPerYear: 0.03, // 평균 연 3%
    noisePerDay: 0.0008, // 하루 흔들림(표준편차)
    reportStep: 0.01, // 지난번 알린 뒤로 1% 넘게 바뀌면 요약에 알린다
  };

  // 카페 메뉴 (기본 값, 펜스). 음식 효과는 생존 시스템이 'food:consumed'로 받는다
  const MENU = {
    cafeMeal: { price: 900, minutes: 20, food: { hunger: 1300, thirst: 400 } },
    cafeCoffee: { price: 300, minutes: 10, food: { thirst: 500, tiredness: -100 } },
    cafeBun: { price: 250, minutes: 5, food: { hunger: 400 } },
  };
  const CAFE_OPEN = [7, 20]; // 원본 Time.openingHours(): 7시~20시

  // 표준정규 난수 (Box-Muller, 시드 난수 사용)
  function gauss() {
    const u = 1 - LU.rng.random();
    const v = LU.rng.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  function price(base) {
    const s = LU.state.sys('economy');
    return Math.round((base * s.cpi) / 10) * 10; // 10펜스 단위
  }

  const sys = LU.registerSystem({
    id: 'economy',
    ECON,
    init() {
      return { cpi: 1, cpiReported: 1, lastMoney: null, today: { in: 0, out: 0 } };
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

  /** 모드가 돈을 쓸 때: 지갑에서 빼고 장부에도 바로 적는다(다음 틱에 두 번 세지 않게 기준도 옮긴다) */
  function spend(amount, V) {
    V = V || State.variables;
    if (!(LU.game.get('money', V) >= amount)) return false;
    const s = LU.state.sys('economy');
    LU.game.add('money', -amount, V);
    s.today.out += amount;
    if (s.lastMoney != null) s.lastMoney -= amount;
    LU.events.emit('economy:spent', { amount });
    return true;
  }

  LU.settle.on('economy', (ctx) => {
    const s = LU.state.sys('economy');
    // 어제 장부
    if (s.today.in || s.today.out) {
      ctx.report('econ.ledger', { in: LU.game.money(s.today.in), out: LU.game.money(s.today.out) });
    }
    s.today = { in: 0, out: 0 };
    // 물가: 지난 일수만큼 한 번에 (로그 정규 랜덤워크, 평균 연 3%)
    const drift = Math.log(1 + ECON.inflationPerYear) / 365;
    const step = drift * ctx.days + ECON.noisePerDay * Math.sqrt(ctx.days) * gauss();
    s.cpi = Math.max(0.2, s.cpi * Math.exp(step));
    const change = s.cpi / s.cpiReported - 1;
    if (Math.abs(change) >= ECON.reportStep) {
      ctx.report(change > 0 ? 'econ.pricesUp' : 'econ.pricesDown', { pct: Math.abs(Math.round(change * 1000) / 10) });
      s.cpiReported = s.cpi;
    }
  });

  LU.actions.register({
    ids: Object.keys(MENU),
    available(passage, V, now) {
      if (passage !== 'Ocean Breeze') return [];
      if (now.hour < CAFE_OPEN[0] || now.hour >= CAFE_OPEN[1]) return [];
      const money = LU.game.get('money', V);
      return Object.keys(MENU).map((id) => {
        const p = price(MENU[id].price);
        const a = { id, minutes: MENU[id].minutes, label: 'act.' + id, vars: { price: LU.game.money(p) } };
        if (money < p) a.disabled = 'econ.notEnough';
        return a;
      });
    },
    run(id, arg, V, now) {
      const item = MENU[id];
      if (!item || now.hour < CAFE_OPEN[0] || now.hour >= CAFE_OPEN[1]) return null;
      const p = price(item.price);
      if (!spend(p, V)) return null;
      LU.events.emit('food:consumed', Object.assign({ V }, item.food));
      return { key: 'act.done.' + id, vars: { price: LU.game.money(p) } };
    },
  });

  LU.economy = { MENU, price, spend, _sys: sys };
})(globalThis.LU);
