/* 합성 반려동물 동작: 쇼핑센터(평소 갈래 확인 High Street, 9~20시) "반려 로봇 매장" 펼침,
 * 부두 컨테이너 야시장(21~4시) "중고 반려 로봇" 펼침, 사는 집에서 쓰다듬기. 생활 창 칸. */
(function (LU) {
  'use strict';
  const X = () => LU.pet;
  const st = () => LU.state.sys('pet');
  const money = (p) => LU.game.money(p);
  let open = null;

  function livesHere(passage) {
    if (passage !== 'LU Home') return true;
    const q = {};
    LU.events.emit('housing:where', q);
    return !!q.street;
  }
  const nameOf = (p) => LU.t('pet.name.' + p.name);
  const dis = (a, why) => {
    if (why) a.disabled = why;
    return a;
  };

  function shopRows(where, V) {
    const x = X();
    const p = st().p;
    const on = open === where;
    const out = [{ id: 'petOpen', arg: where, minutes: 0, label: (on ? 'pet.close.' : 'pet.open.') + where }];
    if (!on) return out;
    out.push({ label: 'pet.desc.' + where, note: true });
    if (!p) {
      for (const id of Object.keys(x.MODELS)) {
        if (x.MODELS[id].legal !== (where === 'shop')) continue;
        const m = x.MODELS[id];
        out.push(dis({ id: 'petBuy', arg: id, minutes: 20, label: 'pet.buy.' + id, vars: { price: money(x.priceOf(id)), fee: money(Math.round(LU.pay.price(m.fee) / 100) * 100) } }, x.buyBlocked(id, V)));
      }
      return out;
    }
    if (x.MODELS[p.id].legal !== (where === 'shop')) {
      out.push({ label: 'pet.notHere', note: true, vars: { name: nameOf(p) } });
      return out;
    }
    const why = x.fixBlocked(where, V);
    if (why !== 'pet.why.fine') out.push(dis({ id: 'petFix', arg: where, minutes: 60, label: p.broken ? 'pet.fixBroken' : 'pet.fix', vars: { name: nameOf(p), price: money(x.fixPrice()), wear: Math.round(p.w) } }, why));
    if (where === 'shop') {
      if (p.locked != null) out.push(dis({ id: 'petUnlock', minutes: 10, label: 'pet.unlock', vars: { name: nameOf(p), price: money(p.owed) } }, x.unlockBlocked(V)));
      out.push({ id: 'petReturn', minutes: 10, label: 'pet.giveBack', vars: { name: nameOf(p) } });
    } else out.push(dis({ id: 'petSell', minutes: 10, label: 'pet.sell', vars: { name: nameOf(p), price: money(x.sellPrice()) } }, x.sellBlocked()));
    return out;
  }

  function homeRows() {
    const x = X();
    const p = st().p;
    if (!p) return [];
    return [dis({ id: 'petStroke', minutes: x.RULE.pet.minutes, label: 'pet.stroke', vars: { name: nameOf(p) } }, x.petBlocked())];
  }

  LU.actions.register({
    ids: ['petOpen', 'petBuy', 'petFix', 'petUnlock', 'petReturn', 'petSell', 'petStroke'],
    requires(passage, content) {
      if (typeof content === 'string') return true;
      if (passage === X().RULE.shop.place) return !!content.querySelector('[data-passage="High Street"]');
      return true;
    },
    available(passage, V, now) {
      const x = X();
      if (!x || !st() || LU.conditions.has('inLab')) return [];
      if (passage === x.RULE.shop.place && x.inHours(now.hour, x.RULE.shop.hours) && LU.actions.decent(V)) return shopRows('shop', V);
      if (passage === x.RULE.market.place && x.inHours(now.hour, x.RULE.market.hours)) return shopRows('market', V);
      if (LU.actions.isHome(passage) && livesHere(passage)) return homeRows();
      return [];
    },
    run(id, arg, V) {
      const x = X();
      if (id === 'petOpen') {
        open = open === arg ? null : arg;
        return null;
      }
      if (id === 'petBuy') {
        const r = x.buy(arg, V);
        if (!r) return null;
        open = null;
        return { key: 'pet.done.buy.' + arg, vars: { price: money(r.price), name: LU.t('pet.name.' + r.name) } };
      }
      if (id === 'petFix') {
        const name = nameOf(st().p);
        const r = x.fix(arg, V);
        return r ? { key: 'pet.done.fix', vars: { price: money(r.price), name } } : null;
      }
      if (id === 'petUnlock') {
        const name = nameOf(st().p);
        const r = x.unlock(V);
        return r ? { key: 'pet.done.unlock', vars: { price: money(r.price), name } } : null;
      }
      if (id === 'petReturn') {
        const r = x.giveBack();
        open = null;
        return r ? { key: 'pet.done.giveBack', vars: { name: LU.t('pet.name.' + r.name) } } : null;
      }
      if (id === 'petSell') {
        const r = x.sell(V);
        open = null;
        return r ? { key: 'pet.done.sell', vars: { price: money(r.price), name: LU.t('pet.name.' + r.name) } } : null;
      }
      if (id === 'petStroke') {
        const name = nameOf(st().p);
        const r = x.stroke(V);
        return r ? { key: 'pet.done.stroke', vars: { name } } : null;
      }
      return null;
    },
  });

  LU.panel.add({
    id: 'pet',
    icon: 'heart',
    order: 20.9, // 인격 백업 다음
    html(V, esc) {
      const s = st();
      const p = s && s.p;
      if (!p) return '';
      const x = X();
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const state = p.broken ? 'broken' : p.locked != null ? 'locked' : 'ok';
      const out = [li(state === 'ok' ? 'green' : 'red', LU.t('pet.panel.pet', { name: nameOf(p), kind: LU.t('pet.kind.' + p.id) }), LU.t('pet.panel.' + state, { bond: Math.round(p.bond), wear: Math.round(p.w) }))];
      if (x.MODELS[p.id].legal && p.locked == null) out.push(li('', LU.t('pet.panel.fee', { price: money(x.feeOf()) }), LU.t('pet.panel.feeDesc', { days: Math.max(0, p.paid - LU.state.core().day) })));
      if (p.locked != null) out.push(li('red', LU.t('pet.panel.owed', { price: money(p.owed) }), LU.t('pet.panel.owedDesc', { days: Math.max(0, p.locked + x.RULE.repo - LU.state.core().day) })));
      return '<h4>' + esc(LU.t('pet.title')) + '</h4><ul class="lu-conds">' + out.join('') + '</ul>';
    },
  });
})(globalThis.LU);
