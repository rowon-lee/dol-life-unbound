/* 공연·클럽 동작.
 *   하이 거리(평소 갈래: 다른 거리 링크 둘 이상): 버스킹(10~20시).
 *   코뉴다투스 거리(같은 평소 갈래): 지하 클럽(LU Club, 22~5시)으로.
 *   LU Club: 춤추기·오픈 마이크·정기 공연·기업을 까는 노래·음반 계약 제안, 코뉴다투스 거리로 나가기.
 *   경찰서(Police Station, 평소 갈래 확인 Barb Street): 스토커 신고. 생활 창 칸. */
(function (LU) {
  'use strict';
  const X = () => LU.stage;
  const st = () => LU.state.sys('stage');
  const money = (p) => LU.game.money(p);
  const pct = (x) => Math.round(x * 100);

  function twoStreets(passage, content) {
    const MAP = LU.vehicleData && LU.vehicleData.MAP;
    if (!MAP) return true;
    let n = 0;
    for (const a of content.querySelectorAll('[data-passage]')) {
      const to = a.getAttribute('data-passage');
      if (to !== passage && MAP[to]) n++;
      if (n >= 2) return true;
    }
    return false;
  }
  function requires(passage, content) {
    const x = X();
    if (!x) return true;
    if (passage === x.RULE.buskStreet || passage === x.RULE.clubStreet) return twoStreets(passage, content);
    if (passage === 'Police Station') return !!content.querySelector('[data-passage="Barb Street"]');
    return true;
  }

  function clubRows(V, now) {
    const x = X();
    const s = st();
    const R = x.RULE;
    const exit = { label: 'stage.exit', to: R.clubStreet, minutes: 5, last: true };
    if (!x.inHours(now.hour, R.clubHours)) return [{ label: 'stage.clubClosed', note: true }, exit];
    const out = [{ label: 'stage.clubDesc', note: true, vars: { fame: Math.round(s.fame), q: pct(x.expect(V)) } }];
    const row = (id, kind, label, minutes, vars) => {
      const a = { id, arg: kind, minutes, label, vars: vars || {} };
      const why = x.blocked(kind, V, now);
      if (why) a.disabled = why;
      return a;
    };
    out.push(row('stageDance', 'dance', 'stage.dance', R.dance.minutes, { price: money(LU.pay.price(R.dance.fee)) }));
    out.push(row('stageMic', 'mic', 'stage.mic', R.mic.minutes));
    if (s.booked || s.ban > LU.state.core().day) {
      const pay = Math.round(LU.pay.price(R.gig.pay * (1 + s.fame / R.gig.fameDiv)) / 100) * 100;
      out.push(row('stageGig', 'gig', 'stage.gig', R.gig.minutes, { pay: money(pay) }));
      const c = x.target();
      out.push(row('stageProtest', 'protest', s.label ? 'stage.protestLabel' : 'stage.protest', R.gig.minutes, { corp: LU.t('corp.' + c) }));
    } else out.push({ label: 'stage.notBooked', note: true, vars: { good: s.good, need: R.mic.need } });
    if (s.offer && s.offer.until >= LU.state.core().day) {
      out.push({ label: 'stage.offerDesc', note: true, vars: { corp: LU.t('corp.' + R.label.corp), amount: money(s.offer.adv), cut: pct(R.label.cut), years: R.label.years, need: R.label.need, days: s.offer.until - LU.state.core().day } });
      out.push({ id: 'stageSign', minutes: 30, label: 'stage.sign', vars: { amount: money(s.offer.adv) } });
      out.push({ id: 'stageDecline', minutes: 5, label: 'stage.decline' });
    }
    out.push(exit);
    return out;
  }

  LU.actions.register({
    ids: ['stageBusk', 'stageDance', 'stageMic', 'stageGig', 'stageProtest', 'stageSign', 'stageDecline', 'stageReport'],
    requires,
    available(passage, V, now) {
      const x = X();
      if (!x || !st() || LU.conditions.has('inLab') || !LU.actions.decent(V)) return [];
      const R = x.RULE;
      if (passage === R.club) return clubRows(V, now);
      if (passage === R.buskStreet) {
        const a = { id: 'stageBusk', minutes: R.busk.minutes, label: 'stage.busk', vars: { q: pct(x.expect(V)) } };
        const why = x.blocked('busk', V, now);
        if (why === 'stage.why.buskHours') return [];
        if (why) a.disabled = why;
        return [a];
      }
      if (passage === R.clubStreet) {
        const a = { label: 'stage.go', to: R.club, minutes: 5 };
        if (!x.inHours(now.hour, R.clubHours)) a.disabled = 'stage.why.closed';
        return [a];
      }
      if (passage === 'Police Station' && st().stalker) {
        const a = { id: 'stageReport', minutes: 60, label: 'stage.report' };
        const why = x.reportBlocked(now);
        if (why) a.disabled = why;
        return [a];
      }
      return [];
    },
    run(id, arg, V, now) {
      const x = X();
      if (id === 'stageBusk') {
        const r = x.busk(V, now);
        if (!r) return null;
        return { key: r.stolen ? 'stage.done.buskStolen' : 'stage.done.busk.' + band(r.q), vars: { tip: money(r.tip) } };
      }
      if (id === 'stageDance') {
        const fee = x.dance(V, now);
        return fee ? { key: 'stage.done.dance', vars: { price: money(fee) } } : null;
      }
      if (id === 'stageMic') {
        const r = x.mic(V, now);
        if (!r) return null;
        const lines = [LU.t('stage.done.mic.' + band(r.q), { tip: money(r.tip) })];
        if (r.booked) lines.push(LU.t('stage.done.booked'));
        return { key: 'stage.after', vars: { text: lines.join(' ') } };
      }
      if (id === 'stageGig' || id === 'stageProtest') {
        const r = x.gig(V, now, id === 'stageProtest');
        if (!r) return null;
        const lines = [];
        if (r.corp) lines.push(LU.t('stage.done.protest', { corp: LU.t('corp.' + r.corp) }));
        lines.push(LU.t(r.flop ? 'stage.done.flop' : 'stage.done.gig.' + band(r.q), { pay: money(r.pay) }));
        if (r.cut) lines.push(LU.t('stage.done.cut', { cut: money(r.cut) }));
        if (r.breach) lines.push(LU.t('stage.done.breach'));
        if (r.cancelled) lines.push(LU.t('stage.done.cancelled', { days: x.RULE.protest.ban }));
        if (r.dropped) lines.push(LU.t('stage.done.dropped'));
        return { key: 'stage.after', vars: { text: lines.join(' ') } };
      }
      if (id === 'stageSign') {
        const adv = x.sign(V);
        return adv ? { key: 'stage.done.sign', vars: { amount: money(adv), corp: LU.t('corp.' + x.RULE.label.corp) } } : null;
      }
      if (id === 'stageDecline') return x.decline() ? { key: 'stage.done.decline' } : null;
      if (id === 'stageReport') {
        const r = x.report(now);
        return r ? { key: r.ok ? 'stage.done.reportOk' : 'stage.done.reportNo' } : null;
      }
      return null;
    },
  });

  /** 무대 질 → 결과 문장 갈래 */
  function band(q) {
    return q >= 0.6 ? 'good' : q >= 0.3 ? 'ok' : 'bad';
  }

  LU.panel.add({
    id: 'stage',
    icon: 'star',
    order: 17.42, // 떠돌이 일가 다음, 얼굴 고치기 앞
    html(V, esc) {
      const s = st();
      if (!s || (!s.shows && !s.label && !s.stalker)) return '';
      const x = X();
      const d = LU.state.core().day;
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const out = [li('', LU.t('stage.panel.fame', { fame: Math.round(s.fame) }), LU.t('stage.panel.fameDesc', { shows: s.shows }))];
      if (s.booked) out.push(li('', LU.t('stage.panel.booked'), LU.t('stage.panel.bookedDesc')));
      else if (s.ban > d) out.push(li('red', LU.t('stage.panel.banned', { days: s.ban - d }), ''));
      if (s.label) out.push(li('', LU.t('stage.panel.label', { corp: LU.t('corp.' + x.RULE.label.corp), years: Math.max(0, Math.ceil((s.label.until - d) / 365)) }), LU.t('stage.panel.labelDesc', { n: s.label.n, need: x.RULE.label.need, days: Math.max(0, s.label.check - d), cut: pct(x.RULE.label.cut) })));
      if (s.stalker) out.push(li('red', LU.t('stage.panel.stalker'), LU.t('stage.panel.stalkerDesc')));
      return '<h4>' + esc(LU.t('stage.title')) + '</h4><ul class="lu-conds">' + out.join('') + '</ul>';
    },
  });
})(globalThis.LU);
