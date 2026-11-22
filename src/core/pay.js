/* 결제 창구. 시스템이 돈을 받거나 낼 때 쓰는 공통 통로다(규칙 3: 시스템끼리 직접 부르지 않는다).
 * 경제 시스템이 창구를 맡으면(LU.pay.use) 카드·계좌·장부·물가가 반영되고,
 * 없으면 원본 지갑($money)만 쓴다.
 *   LU.pay.level()                  물가 지수 (없으면 1)
 *   LU.pay.price(base)              물가와 보정치 econ.priceMul(직원 할인 등)을 곱한 값, 10펜스 단위
 *   LU.pay.canPay(amount, V)        낼 수 있는지
 *   LU.pay.charge(amount, V, why)   내기 → 'cash' | 'card' | null(못 냄)
 *   LU.pay.income(amount, V, why)   받기 → 'account' | 'cash'  (급여 등)
 *   LU.pay.lose(amount, V, why)     지갑에서 잃기(강도·소매치기). 카드·계좌는 건드리지 않는다 → 실제로 잃은 돈 */
(function (LU) {
  'use strict';
  let provider = null;

  const wallet = {
    level: () => 1,
    canPay: (amount, V) => LU.game.get('money', V) >= amount,
    charge(amount, V) {
      if (LU.game.get('money', V) < amount) return null;
      LU.game.add('money', -amount, V);
      return 'cash';
    },
    income(amount, V) {
      LU.game.add('money', amount, V);
      return 'cash';
    },
    lose(amount, V) {
      const take = Math.min(amount, LU.game.get('money', V));
      if (take > 0) LU.game.add('money', -take, V);
      return take;
    },
  };

  const cur = () => provider || wallet;
  const vars = (V) => V || State.variables;

  LU.pay = {
    use(p) {
      provider = p;
    },
    level() {
      const l = cur().level();
      return typeof l === 'number' && l > 0 ? l : 1;
    },
    price(base) {
      const v = LU.mod ? LU.mod.value('econ.priceMul', base * LU.pay.level()) : base * LU.pay.level();
      return Math.round(v / 10) * 10;
    },
    canPay(amount, V) {
      return amount <= 0 || !!cur().canPay(amount, vars(V));
    },
    charge(amount, V, why) {
      if (!(amount > 0)) return 'cash';
      const how = cur().charge(Math.round(amount), vars(V), why || '');
      if (how) LU.events.emit('pay:charged', { amount: Math.round(amount), how, why: why || '' });
      return how;
    },
    lose(amount, V, why) {
      if (!(amount > 0)) return 0;
      const p = cur().lose ? cur() : wallet;
      const n = Math.max(0, Math.round(p.lose(Math.round(amount), vars(V), why || '') || 0));
      if (n) LU.events.emit('pay:lost', { amount: n, why: why || '' });
      return n;
    },
    income(amount, V, why) {
      if (!(amount > 0)) return null;
      const how = cur().income(Math.round(amount), vars(V), why || '');
      LU.events.emit('pay:income', { amount: Math.round(amount), how, why: why || '' });
      return how;
    },
  };
})(globalThis.LU);
