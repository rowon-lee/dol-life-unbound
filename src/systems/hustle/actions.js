/* 부업·거리 사건 동작.
 *   평범한 거리(평소 갈래: 다른 거리로 가는 링크가 둘 이상): 거리 사건이 생기면 안내 한 줄 + 고를 것들.
 *     "부업 앱" 펼침 → 배달·대리운전·전단지·고액 알바.
 *   인더스트리얼 골목(평소 갈래 확인 'Bus Station Back Entrance'): 새벽 인력시장.
 *   다른 화면으로 가면 거리 사건은 사라진다(쓰러진 사람을 두고 갔으면 죄책감). */
(function (LU) {
  'use strict';
  const H = () => LU.hustle;
  const st = () => LU.state.sys('hustle');
  const money = (p) => LU.game.money(p);
  const ALLEY = 'Industrial Alleyways';
  const STREET_GIGS = ['delivery', 'driver', 'flyer', 'courier'];

  function requires(passage, content) {
    const MAP = LU.vehicleData && LU.vehicleData.MAP;
    if (MAP && MAP[passage]) {
      let n = 0;
      for (const a of content.querySelectorAll('[data-passage]')) {
        const to = a.getAttribute('data-passage');
        if (to !== passage && MAP[to]) n++;
        if (n >= 2) return true;
      }
      return false;
    }
    if (passage === ALLEY) return !!content.querySelector('[data-passage="Bus Station Back Entrance"]');
    return true;
  }

  function gigRow(id, passage, V, now, vars) {
    const h = H();
    const a = { id: 'hsGig', arg: id, minutes: h.GIGS[id].minutes, label: 'hustle.gig.' + id, vars: vars || {} };
    const why = h.gigBlocked(id, passage, V, now.hour);
    if (why) a.disabled = why;
    return a;
  }

  function streetRows(passage, V, now) {
    const h = H();
    const s = st();
    const out = [];
    const e = s.enc;
    if (e && e.at === passage) {
      out.push({ label: 'hustle.enc.' + e.id, note: true });
      for (const c of Object.keys(h.ENCOUNTERS[e.id].choices)) {
        out.push({ id: 'hsEnc', arg: c, minutes: h.ENCOUNTERS[e.id].choices[c], label: 'hustle.choice.' + e.id + '.' + c });
      }
    }
    if (!LU.conditions.has('noPhone') || s.menu) {
      out.push({ id: 'hsMenu', minutes: 0, label: 'hustle.menu', vars: { open: s.menu ? '▾' : '▸', rating: s.app.rating.toFixed(2) } });
      if (s.menu) {
        const q = h.ride(passage);
        const r = q.k ? LU.t('vehicle.model.' + q.k) : LU.t('hustle.onFoot');
        for (const id of STREET_GIGS) {
          if (id === 'courier' && !(s.offer != null && LU.state.core().day < s.offer)) continue;
          out.push(gigRow(id, passage, V, now, { ride: r }));
        }
      }
    }
    return out;
  }

  LU.actions.register({
    ids: ['hsEnc', 'hsMenu', 'hsGig'],
    requires,
    available(passage, V, now) {
      const h = H();
      if (!h || !st()) return [];
      h.roll(passage, V, now);
      if (!LU.actions.decent(V)) return [];
      if (h.isStreet(passage)) return streetRows(passage, V, now);
      if (passage === ALLEY && h.inHours(now.hour, h.GIGS.labor.hours)) return [gigRow('labor', passage, V, now)];
      return [];
    },
    run(id, arg, V, now) {
      const h = H();
      const s = st();
      if (id === 'hsMenu') {
        s.menu = !s.menu;
        return null;
      }
      if (id === 'hsEnc') return h.choose(arg, V);
      if (id === 'hsGig') {
        const passage = LU.actions.passage();
        const r = h.work(arg, passage, V, now.hour);
        if (!r) return null;
        s.menu = false;
        if ((arg === 'delivery' || arg === 'driver') && r.banned) return { key: s.app.perm ? 'hustle.done.perm' : 'hustle.done.banned', vars: { amount: money(r.pay), days: h.RULE.app.banDays } };
        if (arg === 'delivery') return { key: r.crash ? 'hustle.done.deliveryCrash' : 'hustle.done.delivery.' + r.ride, vars: { amount: money(r.pay), rating: r.rating.toFixed(2) } };
        if (arg === 'driver') return { key: r.lines.length ? 'hustle.done.driver.' + r.lines[0].key.split('.').pop() : 'hustle.done.driver.ok', vars: Object.assign({ amount: money(r.pay), rating: r.rating.toFixed(2) }, r.lines.length ? r.lines[0].vars || {} : {}) };
        if (arg === 'flyer') return { key: r.fined ? 'hustle.done.flyerFined' : 'hustle.done.flyer', vars: { amount: money(r.pay) } };
        if (arg === 'labor') return { key: !r.picked ? 'hustle.done.laborNone' : r.owed ? 'hustle.done.laborOwed' : r.hurt ? 'hustle.done.laborHurt' : 'hustle.done.labor', vars: { amount: money(r.pay || 0) } };
        if (arg === 'courier') return { key: r.first ? 'hustle.done.courierFirst' : 'hustle.done.courier', vars: { amount: money(r.pay) } };
      }
      return null;
    },
  });

  /* ---------- 화면 ---------- */
  LU.panel.row({
    id: 'hustle',
    icon: 'phone',
    order: 46,
    get() {
      const s = st();
      if (!s || LU.state.core().day == null) return null;
      const label = LU.t('hustle.label');
      if (s.app.perm) return { label, desc: LU.t('hustle.row.perm'), level: 4, fill: 1 };
      if (H().appBanned()) return { label, desc: LU.t('hustle.row.banned', { days: s.app.ban - LU.state.core().day }), level: 4, fill: 0.8 };
      return null;
    },
  });

  LU.panel.add({
    id: 'hustle',
    icon: 'phone',
    order: 17.95, // 가게 다음
    html(V, esc) {
      const s = st();
      if (!s || LU.state.core().day == null || !(s.gigs > 0)) return '';
      const d = LU.state.core().day;
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      let out = '<h4>' + esc(LU.t('hustle.title')) + '</h4><ul class="lu-conds">';
      const a = s.app;
      const ban = a.perm ? LU.t('hustle.panelPerm') : H().appBanned() ? LU.t('hustle.panelBan', { days: a.ban - d }) : '';
      out += li(ban ? 'red' : '', LU.t('hustle.panelApp', { rating: a.rating.toFixed(2), jobs: a.jobs }), ban);
      out += li('', LU.t('hustle.panelEarned', { amount: money(s.earned) }), LU.t('hustle.panelGigs', { n: s.gigs }));
      if (s.owed.length) out += li('red', LU.t('hustle.panelOwed', { amount: money(s.owed.reduce((x, o) => x + o.amount, 0)) }), '');
      if (s.mule > 0) out += li('red', LU.t('hustle.panelMule', { n: s.mule }), '');
      return out + '</ul>';
    },
  });
})(globalThis.LU);
