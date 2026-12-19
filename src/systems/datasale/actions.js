/* 내 정보 팔기 동작: 집에서 휴대폰으로 "내 정보 팔기" 펼침(묶음 팔기·계속 공유 켜고 끄기),
 * 시청(Town Hall, 평소 갈래 확인 Cliff Street, 평일 9~17시) "개인정보 삭제 요청". 생활 창 칸. */
(function (LU) {
  'use strict';
  const X = () => LU.datasale;
  const st = () => LU.state.sys('datasale');
  const money = (p) => LU.game.money(p);
  const HALL = 'Town Hall';
  let open = false;

  // 쫓겨나 잠긴 집 앞에서는 안 보임
  function livesHere(passage) {
    if (passage !== 'LU Home') return true;
    const q = {};
    LU.events.emit('housing:where', q);
    return !!q.street;
  }

  function homeRows(V) {
    const x = X();
    const s = st();
    const out = [{ id: 'dsOpen', minutes: 0, label: 'datasale.open', vars: { open: open ? '▾' : '▸' } }];
    if (!open) return out;
    out.push({ label: 'datasale.desc', note: true, vars: { exp: Math.round(s.exposure) } });
    for (const k of Object.keys(x.KINDS)) {
      const K = x.KINDS[k];
      if (K.needs && !LU.conditions.has(K.needs) && !s.sold[k]) continue;
      const a = { id: 'dsSell', arg: k, minutes: 15, label: 'datasale.sell.' + k, vars: { price: money(x.price(k)) } };
      const why = x.blocked(k);
      if (why) {
        a.disabled = why;
        a.disabledVars = { days: Math.max(0, x.RULE.every - (LU.state.core().day - (s.sold[k] || 0))) };
      }
      out.push(a);
    }
    if (x.kindsSold().length) {
      out.push({ id: 'dsShare', minutes: 5, label: s.share ? 'datasale.share.off' : 'datasale.share.on', vars: { price: money(Math.round(x.RULE.share.each * LU.pay.level()) * x.kindsSold().length) } });
    }
    return out;
  }

  LU.actions.register({
    ids: ['dsOpen', 'dsSell', 'dsShare', 'dsErase'],
    requires: { [HALL]: 'Cliff Street' },
    available(passage, V, now) {
      const s = st();
      if (!X() || !s || LU.conditions.has('inLab')) return [];
      if (passage === HALL) {
        if (!LU.actions.decent(V)) return [];
        const any = Object.keys(X().KINDS).some((k) => s.sold[k] != null);
        if (!any) return [];
        const a = { id: 'dsErase', minutes: 40, label: 'datasale.erase', vars: { price: money(LU.pay.price(X().RULE.erase.price)) } };
        const why = X().eraseBlocked(V, now);
        if (why) a.disabled = why;
        return [a];
      }
      if (LU.conditions.has('noPhone')) return [];
      if (!LU.actions.isHome(passage) || !livesHere(passage)) return [];
      return homeRows(V);
    },
    run(id, arg, V, now) {
      const x = X();
      if (id === 'dsOpen') {
        open = !open;
        return null;
      }
      if (id === 'dsSell') {
        const r = x.sell(arg, V);
        if (!r) return null;
        return { key: 'datasale.done.' + arg, vars: { price: money(r.pay) } };
      }
      if (id === 'dsShare') {
        const on = x.toggleShare();
        return { key: on ? 'datasale.done.shareOn' : 'datasale.done.shareOff', vars: { days: x.RULE.share.every } };
      }
      if (id === 'dsErase') {
        const r = x.erase(V, now);
        if (!r) return null;
        return { key: r.ok ? (r.kept ? 'datasale.done.erasedKept' : 'datasale.done.erased') : 'datasale.done.refused', vars: { price: money(r.price) } };
      }
      return null;
    },
  });

  LU.panel.add({
    id: 'datasale',
    icon: 'phone',
    order: 16.31, // 감시망 다음, 신분 앞
    html(V, esc) {
      const s = st();
      if (!s || !X().kindsSold().length) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const sold = Object.keys(X().KINDS).filter((k) => s.sold[k] != null).map((k) => LU.t('datasale.kind.' + k)).join(', ');
      const out = [li('', LU.t('datasale.panel.sold', { list: sold }), LU.t('datasale.panel.earned', { price: money(s.earned) }))];
      const e = Math.round(s.exposure);
      out.push(li(e >= 40 ? 'red' : e >= 15 ? 'orange' : '', LU.t('datasale.panel.exposure', { exp: e }), LU.t('datasale.panel.exposureDesc')));
      if (s.share) out.push(li('', LU.t('datasale.panel.share')));
      if (s.breaches) out.push(li('', LU.t('datasale.panel.breaches', { n: s.breaches })));
      return '<h4>' + esc(LU.t('datasale.title')) + '</h4><ul class="lu-conds">' + out.join('') + '</ul>';
    },
  });
})(globalThis.LU);
