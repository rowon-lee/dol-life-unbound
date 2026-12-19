/* 거리 경주 동작.
 *   스타피시 거리(평소 갈래: 다른 거리 링크 둘 이상) 22~4시 "거리 경주" 펼침: 판 넷, 질소 쓰기 켜고 끄기. 결과는 LU Scene.
 *   부두 컨테이너 야시장(LU Night Market, 21~4시) "튜닝 부품" 펼침: 엔진 손보기·질소(현금). 생활 창 칸. */
(function (LU) {
  'use strict';
  const X = () => LU.race;
  const st = () => LU.state.sys('race');
  const money = (p) => LU.game.money(p);
  const pct = (x) => Math.round(x * 100);
  const MARKET = 'LU Night Market';

  let open = false;
  let shop = false;
  let nitro = false;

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
    if (x && passage === x.RULE.street) return twoStreets(passage, content);
    return true;
  }

  function raceRows(V, now) {
    const x = X();
    const s = st();
    const out = [{ id: 'raceOpen', minutes: 0, label: 'race.open', vars: { open: open ? '▾' : '▸' } }];
    if (!open) return out;
    const car = x.ride();
    if (car) out.push({ label: 'race.desc', note: true, vars: { car: LU.t('vehicle.model.' + car.k), rep: Math.round(s.rep), tune: x.tuneOf(car) } });
    else out.push({ label: 'race.descNoCar', note: true });
    if (s.nitro > 0) out.push({ id: 'raceNitro', minutes: 0, label: nitro ? 'race.nitroOn' : 'race.nitroOff', vars: { n: s.nitro } });
    for (const tier of Object.keys(x.TIERS)) {
      const T = x.TIERS[tier];
      if (s.rep < T.need - 10) continue; // 이름이 한참 모자라면 판이 있는 줄도 모른다
      const a = { id: 'raceGo', arg: tier, minutes: x.RULE.minutes, to: 'LU Scene', label: 'race.go.' + tier, vars: { stake: money(LU.pay.price(T.stake)), odds: car ? pct(x.expect(tier, V, nitro && s.nitro > 0)) : 0 } };
      const why = x.blocked(tier, V, now);
      if (why) {
        a.disabled = why;
        a.disabledVars = { need: T.need };
        delete a.to;
      }
      out.push(a);
    }
    return out;
  }

  function shopRows(V, now) {
    const x = X();
    const s = st();
    const out = [{ id: 'raceShop', minutes: 0, label: 'race.shop', vars: { open: shop ? '▾' : '▸' } }];
    if (!shop) return out;
    out.push({ label: 'race.shopDesc', note: true });
    const car = x.anyCar();
    const t = { id: 'raceTune', minutes: 120, label: 'race.buyTune', vars: { price: money(x.nextTune()), lvl: (car ? x.tuneOf(car) : 0) + 1 } };
    const why = x.tuneBlocked(V, now);
    if (why) t.disabled = why;
    out.push(t);
    const n = { id: 'raceBuyNitro', minutes: 10, label: 'race.buyNitro', vars: { price: money(LU.pay.price(x.RULE.nitro.price)), n: s.nitro, max: x.RULE.nitro.max } };
    const why2 = x.nitroBlocked(V, now);
    if (why2) n.disabled = why2;
    out.push(n);
    return out;
  }

  LU.actions.register({
    ids: ['raceOpen', 'raceNitro', 'raceGo', 'raceShop', 'raceTune', 'raceBuyNitro'],
    requires,
    available(passage, V, now) {
      const x = X();
      if (!x || !st() || LU.conditions.has('inLab') || !LU.actions.decent(V)) return [];
      if (passage === x.RULE.street && x.inHours(now.hour, x.RULE.hours)) return raceRows(V, now);
      if (passage === MARKET && x.marketOpen(now)) return shopRows(V, now);
      return [];
    },
    run(id, arg, V, now) {
      const x = X();
      if (id === 'raceOpen') {
        open = !open;
        return null;
      }
      if (id === 'raceShop') {
        shop = !shop;
        return null;
      }
      if (id === 'raceNitro') {
        nitro = !nitro;
        return null;
      }
      if (id === 'raceGo') {
        const r = x.run(arg, V, now, nitro);
        if (!r) return null;
        open = false;
        if (!r.raided) LU.events.emit('law:scene', { title: 'race.scene', lines: r.lines, exits: [{ label: 'race.exit', to: x.RULE.street, minutes: 1 }] });
        return null;
      }
      if (id === 'raceTune') {
        const r = x.tune(V, now);
        if (!r) return null;
        return { key: 'race.done.tune', vars: { price: money(r.price), lvl: r.lvl } };
      }
      if (id === 'raceBuyNitro') {
        const r = x.buyNitro(V, now);
        if (!r) return null;
        return { key: 'race.done.nitro', vars: { price: money(r.price), n: r.n } };
      }
      return null;
    },
  });

  LU.panel.add({
    id: 'race',
    icon: 'car',
    order: 17.85, // 탈것 다음
    html(V, esc) {
      const s = st();
      if (!s || (!s.races && !s.nitro && !s.tune)) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const out = [li('', LU.t('race.panel.rep', { rep: Math.round(s.rep) }), LU.t('race.panel.record', { races: s.races, wins: s.wins }))];
      if (s.tune || s.nitro) out.push(li('', LU.t('race.panel.gear', { lvl: s.tune ? s.tune.lvl : 0, n: s.nitro })));
      if (LU.conditions.has('raceGuilt')) out.push(li('red', LU.t('cond.raceGuilt'), LU.t('race.panel.guilt')));
      return '<h4>' + esc(LU.t('race.title')) + '</h4><ul class="lu-conds">' + out.join('') + '</ul>';
    },
  });
})(globalThis.LU);
