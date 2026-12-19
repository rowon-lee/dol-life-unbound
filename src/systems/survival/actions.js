/* 생활·생존 동작: 고아원 부엌(Kitchen)과 화장실(Bathroom).
 * 링크를 붙이는 틀은 core/actions.js. 원본 목욕은 원래대로 $hygiene을 0으로 만든다.
 * 다른 시스템(예: 경제의 카페)이 음식을 주면 'food:consumed' 이벤트로 받는다. */
(function (LU) {
  'use strict';

  const AMOUNT = {
    meal: { hunger: 1400, thirst: 300, diet: 0.6 }, // 고아원 식사 (diet = 식단 질, 아이템 시스템이 읽는다)
    snack: { hunger: 300, diet: 0.3 }, // 냉장고 간식
    dish: { hunger: 900, diet: 0.65 }, // 직접 만든 요리 한 접시
    water: { thirst: 700 },
    washUp: { hygiene: 300 }, // 세면대에서 얼굴·손 씻기
  };
  const SNACKS_PER_DAY = 2;

  /** 고아원 식사 시간: 아침 6~8시, 저녁 17~19시 (원본 부엌 묘사가 7시 아침, 18시 저녁) */
  function mealSlot(hour) {
    if (hour >= 6 && hour <= 8) return 'breakfast';
    if (hour >= 17 && hour <= 19) return 'dinner';
    return null;
  }

  function dishes(V) {
    const setupFood = typeof setup !== 'undefined' && setup && setup.foodstuff;
    const out = [];
    if (!setupFood || !V.foodstuff) return out;
    for (const key of Object.keys(V.foodstuff)) {
      const def = setupFood[key];
      if (def && def.category === 'dish' && V.foodstuff[key].amount > 0) {
        out.push({ key, name: def.name || key, amount: V.foodstuff[key].amount });
      }
    }
    return out;
  }

  /** 먹고 마시고 씻은 효과. tiredness는 커피 같은 것(음수면 덜 피곤) */
  function apply(amount, V) {
    if (amount.hunger) LU.survival.eat(amount.hunger, V, amount.diet);
    if (amount.thirst) LU.survival.drink(amount.thirst, V);
    if (amount.hygiene) LU.survival.clean(amount.hygiene, V);
    if (amount.tiredness) {
      LU.game.add('tiredness', amount.tiredness, V);
      LU.survival.refresh(V);
    }
  }

  // 패시지가 끝날 때마다 원본 값으로 상태를 맞춘다(목욕으로 위생 0, 디버그로 바꾼 값 등)
  LU.events.on('passage:end', (V) => LU.survival.refresh(V));

  // 다른 시스템이 준 음식: { hunger?, thirst?, tiredness?, hygiene?, diet?(식단 질 0~1), V? }
  LU.events.on('food:consumed', (p) => apply(p, p.V || State.variables));

  LU.actions.register({
    ids: ['meal', 'snack', 'dish', 'water', 'washUp'],
    available(passage, V, now) {
      const s = LU.state.sys('survival');
      const out = [];
      if (passage === 'Kitchen') {
        // 고아원을 나간 뒤(주거 시스템의 movedOut)에는 고아원 밥이 없다
        if (LU.conditions.has('movedOut')) out.push({ label: 'act.noMealMovedOut', note: true });
        else {
          const slot = mealSlot(now.hour);
          if (slot && s.meal !== now.day + ':' + slot) out.push({ id: 'meal', minutes: 20, label: 'act.meal.' + slot });
          const used = s.snacks && s.snacks.day === now.day ? s.snacks.n : 0;
          if (used < SNACKS_PER_DAY) out.push({ id: 'snack', minutes: 5, label: 'act.snack', vars: { left: SNACKS_PER_DAY - used } });
        }
        for (const d of dishes(V)) out.push({ id: 'dish', arg: d.key, minutes: 10, label: 'act.dish', vars: { food: d.name, amount: d.amount } });
        out.push({ id: 'water', minutes: 1, label: 'act.water' });
      } else if (passage === 'Bathroom') {
        out.push({ id: 'water', minutes: 1, label: 'act.tapWater' });
        out.push({ id: 'washUp', minutes: 5, label: 'act.washUp', wiki: '<<wash_face>><<wash_hands>>' });
      }
      return out;
    },
    run(id, arg, V, now) {
      const s = LU.state.sys('survival');
      if ((id === 'meal' || id === 'snack') && LU.conditions.has('movedOut')) return null;
      if (id === 'meal') {
        const slot = mealSlot(now.hour);
        if (!slot || s.meal === now.day + ':' + slot) return null;
        s.meal = now.day + ':' + slot;
        apply(AMOUNT.meal, V);
        return { key: 'act.done.meal' };
      }
      if (id === 'snack') {
        if (!s.snacks || s.snacks.day !== now.day) s.snacks = { day: now.day, n: 0 };
        if (s.snacks.n >= SNACKS_PER_DAY) return null;
        s.snacks.n += 1;
        apply(AMOUNT.snack, V);
        return { key: 'act.done.snack' };
      }
      if (id === 'dish') {
        const d = dishes(V).find((x) => x.key === arg);
        if (!d || !LU.game.takeFood(arg, V)) return null;
        apply(AMOUNT.dish, V);
        return { key: 'act.done.dish', vars: { food: d.name } };
      }
      if (id === 'water') {
        apply(AMOUNT.water, V);
        LU.events.emit('water:tap', { V, home: null });
        return { key: 'act.done.water' };
      }
      if (id === 'washUp') {
        apply(AMOUNT.washUp, V);
        return { key: 'act.done.washUp' };
      }
      return null;
    },
  });

  LU.survival.AMOUNT = AMOUNT;
  LU.survival.SNACKS_PER_DAY = SNACKS_PER_DAY;
  LU.survival.mealSlot = mealSlot;
})(globalThis.LU);
