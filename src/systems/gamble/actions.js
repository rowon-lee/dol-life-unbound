/* 도박 동작: 거리의 사설 토토 앱, 뒷골목 사무실 하우스, 슈퍼마켓 복권, 병원 로비 도박 상담·차단 프로그램, 사원 단도박 모임.
 * 거리는 부업 앱과 같은 평소 갈래(다른 거리로 가는 링크가 둘 이상), 슈퍼마켓은 쇼핑센터 링크, 병원 로비는 병원 앞 링크,
 * 사원은 울프 거리 링크가 있을 때만 붙인다. 생활 창 칸과 사이드바 줄도 여기서. */
(function (LU) {
  'use strict';

  const G = () => LU.gamble;
  const R = () => LU.gamble.RULE;
  const st = () => LU.state.sys('gamble');
  const today = () => LU.state.core().day;
  const money = (p) => LU.game.money(p);
  const MAP = () => (LU.vehicleData && LU.vehicleData.MAP) || {};
  const NEED = { Supermarket: 'Shopping Centre', 'Hospital Foyer': 'Hospital front', Temple: 'Wolf Street' };

  function requires(passage, content) {
    const M = MAP();
    if (M[passage]) {
      let n = 0;
      for (const a of content.querySelectorAll('[data-passage]')) {
        const to = a.getAttribute('data-passage');
        if (to !== passage && M[to]) n++;
        if (n >= 2) return true;
      }
      return false;
    }
    if (NEED[passage]) return !!content.querySelector('[data-passage="' + NEED[passage] + '"]');
    return true;
  }

  function totoRows(V) {
    const s = st();
    const out = [];
    if (LU.conditions.has('noPhone')) return out;
    out.push({ id: 'gbOpen', minutes: 0, label: 'gamble.act.menu', vars: { open: s.open ? '▾' : '▸' } });
    if (!s.open) return out;
    if (G().banned()) {
      out.push({ label: 'gamble.note.banned', note: true, vars: { days: s.ban - today() } });
      out.push({ id: 'gbUnban', minutes: 5, label: 'gamble.act.unban' });
      return out;
    }
    const T = R().toto;
    for (const stake of T.stakes) {
      const a = { id: 'gbToto', arg: stake, minutes: T.minutes, label: 'gamble.act.toto', vars: { amount: money(stake), back: money(Math.round(stake * T.pay)) } };
      if (!LU.pay.canPay(stake, V)) a.disabled = 'econ.notEnough';
      out.push(a);
    }
    return out;
  }

  function houseRows(V, now) {
    const H = R().house;
    if (!G().houseOpen(now)) return [];
    const cash = LU.game.get('money', V) || 0;
    return H.stakes.map((stake) => {
      const a = { id: 'gbHouse', arg: stake, minutes: H.minutes, label: 'gamble.act.house', vars: { amount: money(stake) } };
      if (cash < stake) a.disabled = 'gamble.why.cash';
      return a;
    });
  }

  LU.actions.register({
    ids: ['gbOpen', 'gbToto', 'gbUnban', 'gbHouse', 'gbLotto', 'gbCounsel', 'gbBan', 'gbMeet'],
    requires,
    available(passage, V, now) {
      const s = st();
      if (!s || !LU.actions.decent(V) || LU.conditions.has('inLab')) return [];
      if (MAP()[passage]) return totoRows(V);
      if (passage === R().house.place) return LU.conditions.has('crewMarked') ? [] : houseRows(V, now); // 조직에서 쫓겨났으면 사무실에 못 들어간다
      if (passage === R().lotto.place) {
        const L = R().lotto;
        const left = s.draw != null && s.draw >= today() ? L.perWeek - s.tickets : L.perWeek;
        const p = LU.pay.price(L.price);
        const a = { id: 'gbLotto', minutes: 5, label: 'gamble.act.lotto', vars: { price: money(p) } };
        if (left <= 0) a.disabled = 'gamble.why.lottoMax';
        else if (!LU.pay.canPay(p, V)) a.disabled = 'econ.notEnough';
        return [a];
      }
      if (passage === 'Hospital Foyer' && s.peak >= 10) {
        const C = R().counsel;
        const out = [];
        const a = { id: 'gbCounsel', minutes: C.minutes, label: 'gamble.act.counsel' };
        if (now.weekDay === 1 || now.weekDay === 7 || now.hour < C.hours[0] || now.hour >= C.hours[1]) a.disabled = 'gamble.why.counselClosed';
        out.push(a);
        if (!G().banned()) out.push({ id: 'gbBan', minutes: 20, label: 'gamble.act.ban', vars: { days: R().ban.days } });
        return out;
      }
      if (passage === 'Temple' && s.peak >= 20) {
        const M = R().meeting;
        const a = { id: 'gbMeet', minutes: M.minutes, label: 'gamble.act.meet' };
        if (M.days.indexOf(now.weekDay) < 0 || now.hour < M.from || now.hour >= M.to) a.disabled = 'gamble.why.meetClosed';
        else if (s.meet === today()) a.disabled = 'gamble.why.meetDone';
        return [a];
      }
      return [];
    },
    run(id, arg, V) {
      const s = st();
      if (!s) return null;
      if (id === 'gbOpen') {
        s.open = !s.open;
        return null;
      }
      if (id === 'gbToto') {
        const r = G().toto(Number(arg), V);
        if (!r) return null;
        const vars = { amount: money(r.stake), got: money(r.got), net: money(Math.abs(s.net)) };
        let key = r.scammed ? 'gamble.done.scammed' : r.won ? 'gamble.done.totoWon' : s.net < 0 ? 'gamble.done.totoLost' : 'gamble.done.totoLostUp';
        if (r.fined) key += 'Fined';
        return { key, vars };
      }
      if (id === 'gbUnban') {
        if (!G().removeBan()) return null;
        return { key: 'gamble.done.unban' };
      }
      if (id === 'gbHouse') {
        const r = G().house(Number(arg), V);
        if (!r) return null;
        const vars = { amount: money(r.stake), got: money(r.got) };
        if (r.raided) return { key: s.dep >= R().binge.at ? 'gamble.done.raidCharged' : 'gamble.done.raid', vars };
        if (r.won) return { key: 'gamble.done.houseWon', vars };
        return { key: r.rigged ? 'gamble.done.houseRigged' : 'gamble.done.houseLost', vars };
      }
      if (id === 'gbLotto') {
        const r = G().lotto(V);
        if (!r) return null;
        return { key: 'gamble.done.lotto', vars: { n: r.tickets, days: Math.max(0, r.draw - today()) } };
      }
      if (id === 'gbCounsel') {
        const first = G().counsel();
        return { key: first ? 'gamble.done.counsel' : 'gamble.done.counselAgain' };
      }
      if (id === 'gbBan') {
        G().installBan();
        s.open = false;
        return { key: 'gamble.done.ban', vars: { days: R().ban.days } };
      }
      if (id === 'gbMeet') {
        const betToday = s.last === today();
        G().meeting(V);
        return { key: betToday ? 'gamble.done.meetBet' : 'gamble.done.meet', vars: { days: G().quietDays() || 0 } };
      }
      return null;
    },
  });

  /* ---------- 화면 ---------- */
  function depWord(dep) {
    if (dep >= 80) return 'gamble.row.dep4';
    if (dep >= 60) return 'gamble.row.dep3';
    if (dep >= 45) return 'gamble.row.dep2';
    return 'gamble.row.dep1';
  }

  LU.panel.row({
    id: 'gamble',
    icon: 'dice',
    order: 22.6,
    get() {
      const s = st();
      if (!s || today() == null || s.dep < R().dep.show) return null;
      const lv = s.dep >= 80 ? 5 : s.dep >= 60 ? 4 : s.dep >= 45 ? 3 : 2;
      return { label: LU.t('gamble.label'), desc: LU.t(depWord(s.dep)), level: lv, fill: s.dep / 100 };
    },
  });

  LU.panel.add({
    id: 'gamble',
    icon: 'dice',
    order: 20.3, // 돈 다음, 빚 앞
    html(V, esc) {
      const s = st();
      if (!s || today() == null || !(s.bets > 0 || s.tickets > 0)) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      let out = '<h4>' + esc(LU.t('gamble.title')) + '</h4><ul class="lu-conds">';
      const net = s.won - s.wagered;
      out += li(net < 0 ? 'red' : '', LU.t('gamble.panel.total', { amount: money(s.wagered) }), LU.t(net < 0 ? 'gamble.panel.down' : 'gamble.panel.up', { amount: money(Math.abs(net)) }));
      if (s.dep >= R().dep.show) out += li(s.dep >= 60 ? 'red' : 'orange', LU.t(depWord(s.dep)), LU.t(s.dep >= R().binge.at ? 'gamble.panel.bingeDesc' : 'gamble.panel.depDesc'));
      const q = G().quietDays();
      if (q != null && q >= 7 && s.peak >= R().dep.show) out += li('green', LU.t('gamble.panel.quiet', { days: q }), s.meets ? LU.t('gamble.panel.meets', { n: s.meets }) : '');
      if (G().banned()) out += li('', LU.t('gamble.panel.ban', { days: s.ban - today() }), '');
      if (s.tickets > 0 && s.draw != null) out += li('', LU.t('gamble.panel.tickets', { n: s.tickets }), LU.t('gamble.panel.draw', { days: Math.max(0, s.draw - today()) }));
      return out + '</ul>';
    },
  });
})(globalThis.LU);
