/* 떠돌이 일가 동작과 화면: 하베스트 거리(평소 갈래 확인 'Farm Road 1') → 옛 국도 휴게소 터 야영지(LU Caravan).
 * 야영지 안: 모닥불·정비·밀수 운반·호송·일가 되기·길 따라 나가기. 생활 창 칸. */
(function (LU) {
  'use strict';
  const X = () => LU.nomad;
  const st = () => LU.state.sys('nomad');
  const money = (p) => LU.game.money(p);
  const PLACE = 'LU Caravan';
  const STREET = 'Harvest Street';
  const DAY = 1440;

  function streetRow() {
    const x = X();
    const s = st();
    if (!s.here && !s.met) return [];
    const a = { label: 'nomad.go', to: PLACE, minutes: x.RULE.walk };
    if (!s.here) a.disabled = 'nomad.why.gone';
    return [a];
  }

  function campRows(V, now) {
    const x = X();
    const s = st();
    const R = x.RULE;
    s.met = true;
    const out = [];
    if (!s.here) {
      out.push({ label: 'nomad.empty', note: true });
      out.push({ label: 'nomad.exit', to: STREET, minutes: R.walk, last: true });
      return out;
    }
    out.push({ label: s.kin ? 'nomad.statusKin' : 'nomad.status', note: true, vars: { trust: Math.round(s.trust), days: x.left() } });
    const row = (id, kind, label, minutes, vars) => {
      const a = { id, minutes, label, vars: vars || {} };
      const why = x.blocked(kind, V, now.hour);
      if (why) a.disabled = why;
      return a;
    };
    out.push(row('nomadSit', 'sit', 'nomad.sit', R.sit.minutes));
    out.push(row('nomadFix', 'fix', 'nomad.fix', R.fix.minutes, { pay: money(Math.round(LU.pay.price(R.fix.pay) / 100) * 100) }));
    const sm = row('nomadSmuggle', 'smuggle', 'nomad.smuggle', R.smuggle.minutes, { pay: money(Math.round(LU.pay.price(R.smuggle.pay) / 100) * 100) });
    sm.to = 'LU Scene'; // 범죄 일은 법이 장면을 만든다
    out.push(sm);
    out.push(row('nomadConvoy', 'convoy', 'nomad.convoy', R.convoy.minutes, { pay: money(Math.round(LU.pay.price(R.convoy.pay) / 100) * 100) }));
    if (!s.kin) out.push(row('nomadJoin', 'kin', 'nomad.join', R.kin.minutes));
    else {
      const r = row('nomadRoad', 'road', 'nomad.road', 0, { days: R.road.days });
      if (!r.disabled) r.wiki = '<<pass ' + R.road.days * DAY + '>><<run LU.nomad.back()>>';
      out.push(r);
    }
    out.push({ label: 'nomad.exit', to: STREET, minutes: R.walk, last: true });
    return out;
  }

  LU.actions.register({
    ids: ['nomadSit', 'nomadFix', 'nomadSmuggle', 'nomadConvoy', 'nomadJoin', 'nomadRoad'],
    requires: { [STREET]: X() ? X().RULE.check : 'Farm Road 1' },
    available(passage, V, now) {
      if (!X() || !st() || LU.conditions.has('inLab')) return [];
      if (passage === PLACE) return campRows(V, now);
      if (passage === STREET && LU.actions.decent(V)) return streetRow();
      return [];
    },
    run(id, arg, V, now) {
      const x = X();
      if (id === 'nomadSit') return x.sit(V) ? { key: 'nomad.done.sit' } : null;
      if (id === 'nomadFix') {
        const r = x.fix(V, now.hour);
        return r ? { key: 'nomad.done.fix', vars: { pay: money(r.pay) } } : null;
      }
      if (id === 'nomadSmuggle') {
        const r = x.smuggle(V, now.hour);
        if (!r || r.caught || r.scene) return null; // 법이 장면을 띄운다
        return { key: 'nomad.smuggle.ok', vars: { pay: money(r.pay) } };
      }
      if (id === 'nomadConvoy') {
        const r = x.convoy(V);
        if (!r) return null;
        return r.win ? { key: 'nomad.done.convoyWin', vars: { pay: money(r.pay) } } : { key: 'nomad.done.convoyLost' };
      }
      if (id === 'nomadJoin') return x.join() ? { key: 'nomad.done.join' } : null;
      if (id === 'nomadRoad') {
        const r = x.road(V);
        if (!r) return null;
        const lines = [LU.t('nomad.road.back', { pay: money(r.pay), days: x.RULE.road.days })];
        if (r.raid) lines.push(LU.t('nomad.road.raid'));
        if (r.lost) lines.push(LU.t('nomad.road.lost'));
        return { key: 'nomad.after', vars: { text: lines.join(' ') } };
      }
      return null;
    },
  });

  LU.panel.add({
    id: 'nomad',
    icon: 'car',
    order: 17.4, // 기자 다음
    html(V, esc) {
      const s = st();
      const x = X();
      if (!s || !x || (!s.met && !s.kin)) return '';
      const out = [];
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      out.push(li(s.kin ? 'green' : '', LU.t(s.kin ? 'nomad.panel.kin' : 'nomad.panel.trust', { trust: Math.round(s.trust) }), LU.t(s.kin ? 'nomad.panel.kinDesc' : 'nomad.panel.trustDesc')));
      out.push(li('', LU.t(s.here ? 'nomad.panel.here' : 'nomad.panel.gone', { days: x.left() }), ''));
      if (s.trips) out.push(li('', LU.t('nomad.panel.trips', { n: s.trips }), ''));
      return '<h4>' + esc(LU.t('nomad.title')) + '</h4><ul class="lu-conds">' + out.join('') + '</ul>';
    },
  });
})(globalThis.LU);
