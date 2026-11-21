/* 먹고 마시고 씻는 동작.
 * 원본 패시지를 고치지 않고, SugarCube의 :passagerender 때 원본 부엌(Kitchen)·화장실(Bathroom)
 * 패시지 아래에 링크를 덧붙인다. 위치는 패시지 이름(코드)으로만 찾으므로 번역 모드와 충돌하지 않는다.
 * 링크는 원본 방식 그대로 <<pass N>>로 시간을 흘린다. 원본 목욕은 원래대로 $hygiene을 0으로 만든다.
 *
 * available()/run()은 DOM 없이 돌아서 Node 테스트로 검사한다. */
(function (LU) {
  'use strict';

  const AMOUNT = {
    meal: { hunger: 1400, thirst: 300 }, // 고아원 식사
    snack: { hunger: 300 }, // 냉장고 간식
    dish: { hunger: 900 }, // 직접 만든 요리 한 접시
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

  function nowInfo() {
    const cur = LU.clock.current();
    if (!cur) return null;
    return { day: cur.gameDay, hour: Math.floor(cur.minuteOfDay / 60) };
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

  /** 이 패시지에서 할 수 있는 동작 목록 */
  function available(passage, V, now) {
    now = now || nowInfo();
    if (!now) return [];
    const s = LU.state.sys('survival');
    const out = [];
    if (passage === 'Kitchen') {
      const slot = mealSlot(now.hour);
      if (slot && s.meal !== now.day + ':' + slot) {
        out.push({ id: 'meal', minutes: 20, label: 'act.meal.' + slot });
      }
      const used = s.snacks && s.snacks.day === now.day ? s.snacks.n : 0;
      if (used < SNACKS_PER_DAY) out.push({ id: 'snack', minutes: 5, label: 'act.snack', vars: { left: SNACKS_PER_DAY - used } });
      for (const d of dishes(V)) out.push({ id: 'dish', arg: d.key, minutes: 10, label: 'act.dish', vars: { food: d.name, amount: d.amount } });
      out.push({ id: 'water', minutes: 1, label: 'act.water' });
    } else if (passage === 'Bathroom') {
      out.push({ id: 'water', minutes: 1, label: 'act.tapWater' });
      out.push({ id: 'washUp', minutes: 5, label: 'act.washUp', wiki: '<<wash_face>><<wash_hands>>' });
    }
    return out;
  }

  function apply(amount, V) {
    if (amount.hunger) LU.survival.eat(amount.hunger, V);
    if (amount.thirst) LU.survival.drink(amount.thirst, V);
    if (amount.hygiene) LU.survival.clean(amount.hygiene, V);
  }

  /** 동작 실행. 결과 메시지 키를 돌려준다(실패면 null) */
  function run(id, arg, V, now) {
    V = V || State.variables;
    now = now || nowInfo();
    const s = LU.state.sys('survival');
    if (id === 'meal') {
      const slot = now && mealSlot(now.hour);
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
      return { key: 'act.done.water' };
    }
    if (id === 'washUp') {
      apply(AMOUNT.washUp, V);
      return { key: 'act.done.washUp' };
    }
    return null;
  }

  let flash = null; // 다음 화면에 한 번 보여줄 결과 문장

  LU.actions = {
    AMOUNT,
    SNACKS_PER_DAY,
    mealSlot,
    available,
    run,
    /** 링크에서 부른다 */
    click(id, arg) {
      flash = run(id, arg);
    },
  };

  if (typeof document === 'undefined' || typeof jQuery === 'undefined') return;

  const hm = (m) => '(' + Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0') + ')';

  jQuery(document).on(':passagerender', (ev) => {
    try {
      const name = ev.passage && ev.passage.title;
      const acts = available(name, State.variables);
      const msg = flash;
      flash = null;
      if (!acts.length && !msg) return;
      // 링크 글자는 임시 변수로 넘겨서 따옴표·특수문자 걱정을 없앤다
      State.temporary.luActs = acts.map((a) => ({
        text: LU.t(a.label, a.vars) + ' ' + hm(a.minutes),
        to: name,
      }));
      let w = '<div class="lu-actions">';
      if (msg) w += '<span class="lu-actions-msg">' + '<<print LU.t(' + JSON.stringify(msg.key) + ', ' + JSON.stringify(msg.vars || {}) + ')>></span><br>';
      acts.forEach((a, i) => {
        w += '<<link `_luActs[' + i + '].text` `_luActs[' + i + '].to`>>' +
          '<<run LU.actions.click(' + JSON.stringify(a.id) + ', ' + JSON.stringify(a.arg == null ? null : a.arg) + ')>>' +
          (a.wiki || '') + '<<pass ' + a.minutes + '>><</link>><br>';
      });
      w += '</div>';
      jQuery(ev.content).append(jQuery('<div>').wiki(w).children());
    } catch (e) {
      console.error('[LU] 동작 링크 붙이기 실패', e);
    }
  });
})(globalThis.LU);
