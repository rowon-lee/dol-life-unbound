/* 현상금 사냥 동작.
 *   경찰서(Police Station, 평소 갈래 확인 Barb Street) 8~20시 "현상금 게시판" 펼침: 사냥꾼 면허, 수배자 셋 맡기, 맡은 일 그만두기.
 *   맡은 수배자가 숨은 구역 거리·골목(평소 갈래: 다른 도시 구역 링크가 있음): 안내 줄, "수소문한다"(2시간), 찾았으면 "덮친다"(1시간).
 *   생활 창 칸. */
(function (LU) {
  'use strict';
  const X = () => LU.bounty;
  const st = () => LU.state.sys('bounty');
  const money = (p) => LU.game.money(p);
  const pct = (x) => Math.round(x * 100);
  const STATION = 'Police Station';

  let open = false;

  function cityLink(passage, content) {
    const B = LU.city && LU.city.BY_PASSAGE;
    if (!B) return true;
    for (const a of content.querySelectorAll('[data-passage]')) {
      const to = a.getAttribute('data-passage');
      if (to !== passage && B[to]) return true;
    }
    return false;
  }
  function requires(passage, content) {
    if (typeof content === 'string') return true;
    if (passage === STATION) return !!content.querySelector('[data-passage="Barb Street"]');
    return cityLink(passage, content);
  }

  const aliasOf = (t) => LU.t('bounty.alias.' + t.alias);
  const placeName = (d) => LU.t('city.d.' + d);
  function tVars(t) {
    return { alias: aliasOf(t), crime: LU.t('bounty.crime.' + t.crime), lvl: t.level, pay: money(X().payOf(t)), place: placeName(t.d), days: Math.max(0, t.until - LU.state.core().day) };
  }
  const inHours = (h) => {
    const H = X().RULE.license.hours;
    return h >= H[0] && h < H[1];
  };

  function boardRows(V) {
    const x = X();
    const s = st();
    const out = [{ id: 'bountyOpen', minutes: 0, label: 'bounty.open', vars: { open: open ? '▾' : '▸' } }];
    if (!open) return out;
    out.push({ label: 'bounty.desc', note: true });
    if (!x.licensed()) {
      const a = { id: 'bountyLicense', minutes: 30, label: 'bounty.license', vars: { fee: money(x.licenseFee()) } };
      const why = x.licenseBlocked(V);
      if (why) a.disabled = why;
      out.push(a);
      return out;
    }
    out.push({ label: 'bounty.licensed', note: true, vars: { days: s.license.until - LU.state.core().day, n: s.caught } });
    if (s.hunt) {
      out.push({ label: 'bounty.huntNow', note: true, vars: Object.assign(tVars(s.hunt), { trail: Math.round(s.hunt.trail) }) });
      out.push({ id: 'bountyDrop', minutes: 0, label: 'bounty.drop', vars: { alias: aliasOf(s.hunt) } });
    }
    if (!s.board.length) out.push({ label: 'bounty.empty', note: true });
    for (const t of s.board) {
      const a = { id: 'bountyTake', arg: t.n, minutes: 10, label: t.armed ? 'bounty.takeArmed' : 'bounty.take', vars: tVars(t) };
      const why = x.takeBlocked(t.n);
      if (why) a.disabled = why;
      out.push(a);
    }
    return out;
  }

  function huntRows(passage, V, now) {
    const x = X();
    const t = x.hereHunt(passage);
    if (!t) return [];
    const out = [{ label: t.trail >= x.RULE.track.need ? 'bounty.foundHere' : 'bounty.huntHere', note: true, vars: { alias: aliasOf(t), trail: Math.round(t.trail) } }];
    if (t.trail < x.RULE.track.need) {
      const a = { id: 'bountyTrack', minutes: x.RULE.track.minutes, label: 'bounty.track' };
      const why = x.trackBlocked(passage);
      if (why) a.disabled = why;
      out.push(a);
    } else {
      const a = { id: 'bountyRaid', minutes: x.RULE.raid.minutes, label: t.armed ? 'bounty.raidArmed' : 'bounty.raid', vars: { alias: aliasOf(t), odds: pct(x.odds(V, now.hour)) } };
      const why = x.raidBlocked(passage);
      if (why) a.disabled = why;
      out.push(a);
    }
    return out;
  }

  LU.actions.register({
    ids: ['bountyOpen', 'bountyLicense', 'bountyTake', 'bountyDrop', 'bountyTrack', 'bountyRaid'],
    requires,
    available(passage, V, now) {
      const x = X();
      if (!x || !st() || !LU.actions.decent(V)) return [];
      if (LU.conditions.has('inLab') || LU.conditions.has('onRoad') || LU.conditions.has('atSea')) return [];
      if (passage === STATION) return inHours(now.hour) ? boardRows(V) : [];
      return huntRows(passage, V, now);
    },
    run(id, arg, V, now) {
      const x = X();
      if (id === 'bountyOpen') {
        open = !open;
        return null;
      }
      if (id === 'bountyLicense') {
        const fee = x.buyLicense(V);
        if (fee == null) return null;
        return { key: 'bounty.done.license', vars: { fee: money(fee) } };
      }
      if (id === 'bountyTake') {
        const t = x.take(Number(arg));
        if (!t) return null;
        return { key: 'bounty.done.take', vars: tVars(t) };
      }
      if (id === 'bountyDrop') {
        const t = st().hunt;
        if (!t || !x.drop()) return null;
        return { key: 'bounty.done.drop', vars: { alias: aliasOf(t) } };
      }
      if (id === 'bountyTrack') {
        const t = st().hunt;
        const r = x.track();
        if (!r) return null;
        const more = [];
        if (r.alerted) more.push({ key: 'bounty.done.alerted' });
        if (r.found) more.push({ key: 'bounty.done.found', vars: { alias: aliasOf(t) } });
        return { key: 'bounty.done.track', vars: { add: r.add, trail: Math.round(r.trail) }, more };
      }
      if (id === 'bountyRaid') {
        const t = st().hunt;
        const r = x.raid(V, now.hour);
        if (!r) return null;
        if (!r.win) return { key: 'bounty.done.lose', vars: { alias: aliasOf(t), place: placeName(r.fled) } };
        const more = [];
        if (r.veil) more.push({ key: 'bounty.done.veil' });
        if (r.hurt) more.push({ key: 'bounty.done.hurt' });
        return { key: 'bounty.done.win', vars: { alias: aliasOf(t), pay: money(r.pay) }, more };
      }
      return null;
    },
  });

  LU.panel.add({
    id: 'bounty',
    icon: 'scope',
    order: 20.8, // 시위·폭동 다음
    html(V, esc) {
      const x = X();
      const s = st();
      if (!x || !s || (!s.license && !s.caught)) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const d = LU.state.core().day;
      const out = [];
      if (x.licensed()) out.push(li('', LU.t('bounty.panel.license', { days: s.license.until - d })));
      else out.push(li('', LU.t('bounty.panel.noLicense')));
      if (s.hunt) out.push(li('', LU.t('bounty.panel.hunt', { alias: aliasOf(s.hunt), place: placeName(s.hunt.d) }), LU.t('bounty.panel.trail', { trail: Math.round(s.hunt.trail) })));
      out.push(li('', LU.t('bounty.panel.record', { n: s.caught, earned: money(s.earned) })));
      return '<h4>' + esc(LU.t('bounty.title')) + '</h4><ul class="lu-conds">' + out.join('') + '</ul>';
    },
  });
})(globalThis.LU);
