/* 출신 경로 화면과 동작.
 *   원수 자리(ENEMIES[].place, 평소 갈래 확인 check)에서 끝내기 줄: 싸움·화해·입막음 돈·빚 갚기.
 *   은인 자리(ALLIES[].place)에서 은인이 부탁한 일(LU Scene, 법 law:offense).
 *   생활 창 칸(출신·원수·은인·인생 목표)과 원수가 손쓸 만큼 미워할 때 사이드바 줄. */
(function (LU) {
  'use strict';
  const O = () => LU.origin;
  const st = () => LU.state.sys('origin');
  const money = (p) => LU.game.money(p);

  // 원수 자리와 은인 자리가 겹치지 않으니 패시지마다 확인 링크는 하나다
  const need = {};
  function buildNeed() {
    const x = O();
    for (const E of Object.values(x.ENEMIES)) need[E.place] = E.check;
    for (const A of Object.values(x.ALLIES)) need[A.place] = A.check;
  }

  function enemyRow(V, now) {
    const s = st();
    const x = O();
    const k = s.enemy.k;
    const E = x.ENEMIES[k];
    const vars = { who: LU.t('origin.enemy.' + k) };
    const a = { id: 'originConfront', label: 'origin.confront.' + E.end, vars, minutes: E.end === 'fight' ? 30 : 40 };
    if (E.end === 'hush') {
      vars.amount = money(x.hushFee());
      if (!LU.pay.canPay(x.hushFee(), V)) a.disabled = 'econ.notEnough';
    } else if (E.end === 'pay') {
      vars.amount = money(x.debtFee());
      if (!LU.pay.canPay(x.debtFee(), V)) a.disabled = 'econ.notEnough';
    }
    if (!x.enemyOpen(now)) a.disabled = 'origin.why.notHere';
    return a;
  }

  LU.actions.register({
    ids: ['originConfront', 'originFavor'],
    requires(passage, content) {
      if (!O()) return true;
      if (!Object.keys(need).length) buildNeed();
      const to = need[passage];
      if (!to) return true;
      for (const el of content.querySelectorAll('[data-passage]')) if (el.getAttribute('data-passage') === to) return true;
      return false;
    },
    available(passage, V, now) {
      const s = st();
      if (!O() || !s || !s.bg || !LU.actions.decent(V)) return [];
      const out = [];
      if (s.enemy && O().ENEMIES[s.enemy.k].place === passage) out.push(enemyRow(V, now));
      if (O().allyOpen(passage)) {
        out.push({ id: 'originFavor', label: 'origin.favor.' + s.ally.k, vars: { days: Math.max(0, s.ally.ask.until - LU.state.core().day) }, minutes: O().RULE.ally.minutes, to: 'LU Scene' });
      }
      return out;
    },
    run(id, arg, V, now) {
      if (id === 'originConfront') return O().confront(V, now);
      if (id === 'originFavor') {
        O().favor(V);
        return null;
      }
      return null;
    },
  });

  function hateWord(h) {
    return LU.t('origin.hate.' + (h >= 60 ? 'high' : h >= 30 ? 'mid' : 'low'));
  }

  LU.panel.row({
    id: 'origin',
    icon: 'knife',
    order: 42.3,
    get() {
      const s = st();
      if (!s || !s.enemy || s.enemy.hate < 60) return null;
      return { label: LU.t('origin.label'), desc: LU.t('origin.row', { who: LU.t('origin.enemy.' + s.enemy.k) }), level: 4, fill: s.enemy.hate / 100 };
    },
  });

  LU.panel.add({
    id: 'origin',
    icon: 'idcard',
    order: 30.4, // 역할 앞
    html(V, esc) {
      const s = st();
      if (!s || !s.bg || LU.state.core().day == null) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const rows = [];
      rows.push(li('', LU.t('origin.panel.bg', { bg: LU.t('origin.bg.' + s.bg) }), LU.t('origin.panel.bgDesc.' + s.bg)));
      if (s.enemy) {
        const E = O().ENEMIES[s.enemy.k];
        rows.push(li(s.enemy.hate >= 60 ? 'red' : 'orange', LU.t('origin.panel.enemy', { who: LU.t('origin.enemy.' + s.enemy.k), hate: hateWord(s.enemy.hate) }), LU.t('origin.panel.enemyWhere.' + E.end)));
      }
      if (s.ally) {
        const ask = s.ally.ask;
        rows.push(li(ask ? 'orange' : 'green', LU.t('origin.panel.ally', { who: LU.t('origin.ally.' + s.ally.k) }), ask ? LU.t('origin.panel.allyAsk', { days: Math.max(0, ask.until - LU.state.core().day) }) : LU.t('origin.panel.allyDesc')));
      }
      if (s.goal) rows.push(li('', LU.t('origin.panel.goal', { goal: LU.t('origin.goal.' + s.goal.k) }), LU.t('origin.panel.goalDesc.' + s.goal.k)));
      if (s.met.length) rows.push(li('green', LU.t('origin.panel.met'), s.met.map((g) => LU.t('origin.goal.' + g)).join(', ')));
      return '<h4>' + esc(LU.t('origin.title')) + '</h4><ul class="lu-conds">' + rows.join('') + '</ul>';
    },
  });
})(globalThis.LU);
