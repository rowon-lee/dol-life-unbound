/* 술 동작: 병원 로비 간 검사·해독 입원, 약국 날트렉손, 사원 금주 모임. 생활 창 칸과 사이드바 줄.
 * 병원 로비·약국은 의료와 같은 평소 갈래(Hospital front·Hospital Foyer 링크), 사원은 울프 거리 링크가 있을 때만 붙인다. */
(function (LU) {
  'use strict';

  const D = () => LU.drink;
  const R = () => LU.drink.RULE;
  const st = () => LU.state.sys('drink');
  const today = () => LU.state.core().day;
  const money = (p) => LU.game.money(p);

  LU.actions.register({
    ids: ['drinkCheck', 'drinkDetox', 'drinkNal', 'drinkMeet'],
    requires: { 'Hospital Foyer': 'Hospital front', Pharmacy: 'Hospital Foyer', Temple: 'Wolf Street' },
    available(passage, V, now) {
      const s = st();
      const out = [];
      if (!s || !LU.actions.decent(V)) return out;
      const drinker = s.peak >= R().depShow || s.load >= R().safe || s.liver >= R().liver.hepatitis;
      if (passage === 'Hospital Foyer') {
        if (drinker || LU.conditions.has('liverDisease')) {
          const p = LU.pay.price(R().check.fee);
          const a = { id: 'drinkCheck', minutes: R().check.minutes, label: 'drink.act.check', vars: { price: money(p) } };
          if (!LU.pay.canPay(p, V)) a.disabled = 'econ.notEnough';
          out.push(a);
        }
        if (s.dep >= R().wdAt) {
          const a = { id: 'drinkDetox', minutes: 0, wiki: '<<pass ' + R().detox.minutes + '>><<run LU.drink.discharge()>>', label: 'drink.act.detox', vars: { price: money(LU.pay.price(R().detox.fee)) } };
          if (s.detox != null && LU.clock.now() < s.detox) a.disabled = 'drink.why.inDetox';
          out.push(a);
        }
      } else if (passage === 'Pharmacy' && s.rx && !(V.daily && V.daily.pharm && V.daily.pharm.closed)) {
        const p = LU.pay.price(R().nal.price);
        const a = { id: 'drinkNal', minutes: 5, label: 'drink.act.nal', vars: { price: money(p), days: R().nal.days } };
        if (s.nal != null && s.nal >= today()) a.disabled = 'drink.why.nalOn';
        else if (!LU.pay.canPay(p, V)) a.disabled = 'econ.notEnough';
        out.push(a);
      } else if (passage === 'Temple' && drinker) {
        const M = R().meeting;
        const open = M.days.indexOf(now.weekDay) >= 0 && now.hour >= M.from && now.hour < M.to;
        const a = { id: 'drinkMeet', minutes: M.minutes, label: 'drink.act.meet' };
        if (!open) {
          a.disabled = 'drink.why.meetClosed';
        } else if (s.meet === today()) a.disabled = 'drink.why.meetDone';
        out.push(a);
      }
      return out;
    },
    run(id, arg, V) {
      const s = st();
      if (!s) return null;
      if (id === 'drinkCheck') {
        const p = LU.pay.price(R().check.fee);
        const how = LU.pay.charge(p, V, 'medical');
        if (!how) return null;
        const r = D().check(V);
        const dep = r.dep >= 60 ? 'deep' : r.dep >= R().depShow ? 'dep' : 'heavy';
        return { key: 'drink.done.check.' + (r.stage || 'clean'), vars: { price: money(p), dep: LU.t('drink.depWord.' + dep) } };
      }
      if (id === 'drinkDetox') {
        if (s.dep < R().wdAt) return null;
        D().detox(V);
        return { key: 'drink.done.detox', vars: { price: money(LU.pay.price(R().detox.fee)) } };
      }
      if (id === 'drinkNal') {
        const p = LU.pay.price(R().nal.price);
        if (!LU.pay.charge(p, V, 'medical')) return null;
        D().startNal(V);
        return { key: 'drink.done.nal', vars: { price: money(p), days: R().nal.days } };
      }
      if (id === 'drinkMeet') {
        const drankToday = s.day === today() && s.n > 0;
        const first = s.meets === 0;
        D().meeting(V);
        const sober = D().soberDays();
        if (drankToday) return { key: 'drink.done.meetDrunk' };
        if (first) return { key: 'drink.done.meetFirst' };
        return { key: 'drink.done.meet', vars: { days: sober == null ? 0 : sober } };
      }
      return null;
    },
  });

  /* ---------- 화면 ---------- */
  function depWord(dep) {
    if (dep >= 80) return 'drink.row.dep4';
    if (dep >= 60) return 'drink.row.dep3';
    if (dep >= 40) return 'drink.row.dep2';
    return 'drink.row.dep1';
  }

  LU.panel.row({
    id: 'drink',
    icon: 'bottle',
    order: 22.5, // 병 다음
    get() {
      const s = st();
      if (!s || LU.state.core().day == null) return null;
      const label = LU.t('drink.label');
      if (LU.conditions.has('alcWithdrawal')) {
        const c = LU.conditions.get('alcWithdrawal');
        return { label, desc: LU.t('drink.row.withdrawal'), level: c.severity >= 0.6 ? 6 : 5, fill: Math.max(0.6, c.severity) };
      }
      if (s.dep >= R().depShow) {
        const lv = s.dep >= 80 ? 5 : s.dep >= 60 ? 4 : s.dep >= 40 ? 3 : 2;
        return { label, desc: LU.t(depWord(s.dep)), level: lv, fill: s.dep / 100 };
      }
      return null;
    },
  });

  LU.panel.add({
    id: 'drink',
    icon: 'bottle',
    order: 11.2, // 병 다음, 죽지 않는 몸 앞
    html(V, esc) {
      const s = st();
      if (!s || LU.state.core().day == null) return '';
      if (!(s.peak >= 10 || s.load >= 1 || s.liver >= R().liver.hepatitis || (s.day === today() && s.n > 0))) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      let out = '<h4>' + esc(LU.t('drink.title')) + '</h4><ul class="lu-conds">';
      const n = s.day === today() ? s.n : 0;
      out += li(n >= 5 ? 'red' : '', LU.t('drink.panel.today', { n: Math.round(n * 10) / 10 }), LU.t('drink.panel.avg', { n: (Math.round(s.load * 10) / 10).toFixed(1) }));
      if (s.dep >= R().depShow) out += li(s.dep >= 60 ? 'red' : 'orange', LU.t(depWord(s.dep)), LU.t('drink.panel.depDesc'));
      const sober = D().soberDays();
      if (sober != null && sober >= 1 && s.peak >= R().depShow) out += li('green', LU.t('drink.panel.sober', { days: sober }), s.meets ? LU.t('drink.panel.meets', { n: s.meets }) : '');
      if (s.dx && D().liverStage(s.liver)) out += li(s.liver >= R().liver.cirrhosis ? 'red' : 'orange', LU.t('drink.liver.' + D().liverStage(s.liver)), LU.t('drink.liverDesc.' + D().liverStage(s.liver)));
      if (s.nal != null && s.nal >= today()) out += li('', LU.t('drink.panel.nal', { days: s.nal - today() }), '');
      if (s.fails) out += li('red', LU.t('drink.panel.fails', { n: s.fails }), '');
      return out + '</ul>';
    },
  });
})(globalThis.LU);
