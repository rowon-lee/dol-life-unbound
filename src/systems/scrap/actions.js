/* 고철장 동작.
 *   공장 골목(평소 갈래 확인 Bus Station Back Entrance) "고철장" 펼침: 뒤지기(낮 입장료·밤 담 넘기), 시체 뜯기·신고, 고철장에 넘기기.
 *   부두 컨테이너 야시장(LU Night Market 21~4시): 부품 넘기기 한 줄.
 *   집: "부품 재조립" 펼침(가방에 공구함). 생활 창 칸. */
(function (LU) {
  'use strict';
  const X = () => LU.scrap;
  const st = () => LU.state.sys('scrap');
  const money = (p) => LU.game.money(p);
  const pct = (x) => Math.round(x * 100);
  const MARKET = 'LU Night Market';

  let open = false;
  let bench = false;

  function livesHere(passage) {
    if (passage !== 'LU Home') return true;
    const q = {};
    LU.events.emit('housing:where', q);
    return !!q.street;
  }
  const stock = (s) => s.kg + s.board + s.servo + s.core;

  function yardRows(V, now) {
    const x = X();
    const s = st();
    const out = [{ id: 'scrapOpen', minutes: 0, label: 'scrap.open', vars: { open: open ? '▾' : '▸' } }];
    if (!open) return out;
    const night = x.isNight(now.hour);
    out.push({ label: night ? 'scrap.descNight' : 'scrap.descDay', note: true });
    const go = { id: 'scrapGo', minutes: night ? x.RULE.night.minutes : x.RULE.day.minutes, label: night ? 'scrap.goNight' : 'scrap.goDay', vars: { fee: money(LU.pay.price(x.RULE.day.fee)) } };
    if (night) go.to = 'LU Scene';
    const why = x.goBlocked(V, now);
    if (why) {
      go.disabled = why;
      delete go.to;
    }
    out.push(go);
    const b = x.bodyHere(now);
    if (b) {
      if (b.core) out.push({ id: 'scrapStrip', minutes: 20, label: 'scrap.strip' });
      out.push({ id: 'scrapReport', minutes: 30, label: 'scrap.report' });
    }
    if (x.isDay(now.hour) && x.yardOffer() > 0) out.push({ id: 'scrapSellYard', minutes: 10, label: 'scrap.sellYard', vars: { pay: money(x.yardOffer()), kg: s.kg, n: s.board } });
    return out;
  }

  function benchRows() {
    const x = X();
    const s = st();
    const out = [{ id: 'scrapBench', minutes: 0, label: 'scrap.bench', vars: { open: bench ? '▾' : '▸' } }];
    if (!bench) return out;
    out.push({ label: 'scrap.benchDesc', note: true, vars: { kg: s.kg, board: s.board, servo: s.servo, core: s.core } });
    for (const kind of Object.keys(x.RULE.build)) {
      const why = x.buildBlocked(kind);
      if (kind === 'ripper' && why === 'scrap.why.noRipper') continue; // 시술소가 없으면 줄도 없다
      const a = { id: 'scrapBuild', arg: kind, minutes: x.RULE.minutes, label: 'scrap.build.' + kind, vars: { odds: pct(x.odds(kind)) } };
      if (why) a.disabled = why;
      out.push(a);
    }
    return out;
  }

  LU.actions.register({
    ids: ['scrapOpen', 'scrapGo', 'scrapStrip', 'scrapReport', 'scrapSellYard', 'scrapSellMarket', 'scrapBench', 'scrapBuild'],
    requires: { 'Industrial Alleyways': 'Bus Station Back Entrance' },
    available(passage, V, now) {
      const x = X();
      const s = st();
      if (!x || !s || LU.conditions.has('inLab') || !LU.actions.decent(V)) return [];
      if (passage === x.RULE.place) return yardRows(V, now);
      if (passage === MARKET && x.inHours(now.hour, x.RULE.market.hours) && x.marketOffer() > 0) {
        return [{ id: 'scrapSellMarket', minutes: 10, label: 'scrap.sellMarket', vars: { pay: money(x.marketOffer()), board: s.board, servo: s.servo, core: s.core } }];
      }
      if (LU.actions.isHome(passage) && livesHere(passage) && (stock(s) > 0 || bench)) return benchRows();
      return [];
    },
    run(id, arg, V, now) {
      const x = X();
      if (id === 'scrapOpen') {
        open = !open;
        return null;
      }
      if (id === 'scrapBench') {
        bench = !bench;
        return null;
      }
      if (id === 'scrapGo') {
        const r = x.scavenge(V, now);
        if (!r || r.scene) return null;
        return { key: r.lines[0].key, vars: r.lines[0].vars, more: r.lines.slice(1) };
      }
      if (id === 'scrapStrip') {
        const r = x.strip(V, now);
        return r ? { key: 'scrap.done.strip' } : null;
      }
      if (id === 'scrapReport') {
        const r = x.report(V, now);
        return r ? { key: r.suspect ? 'scrap.done.reportSuspect' : 'scrap.done.report' } : null;
      }
      if (id === 'scrapSellYard') {
        const r = x.sellYard(V, now);
        return r ? { key: 'scrap.done.sellYard', vars: { pay: money(r.pay) } } : null;
      }
      if (id === 'scrapSellMarket') {
        const r = x.sellMarket(V, now);
        return r ? { key: r.hot ? 'scrap.done.sellHot' : 'scrap.done.sellMarket', vars: { pay: money(r.pay) } } : null;
      }
      if (id === 'scrapBuild') {
        const r = x.build(arg);
        if (!r) return null;
        const ware = r.ware ? LU.t('cyber.ware.' + r.ware) : '';
        return { key: 'scrap.done.' + arg + (r.ok ? 'Ok' : 'Fail'), vars: { ware } };
      }
      return null;
    },
  });

  LU.panel.add({
    id: 'scrap',
    icon: 'car',
    order: 17.86, // 거리 경주 다음
    html(V, esc) {
      const s = st();
      if (!s || (!s.finds && !stock(s))) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      const out = [li('', LU.t('scrap.panel.stock', { kg: s.kg, board: s.board, servo: s.servo, core: s.core }), LU.t('scrap.panel.record', { finds: s.finds, built: s.built }))];
      if (s.hot) out.push(li('red', LU.t('scrap.panel.hot', { n: s.hot }), LU.t('scrap.panel.hotDesc')));
      return '<h4>' + esc(LU.t('scrap.title')) + '</h4><ul class="lu-conds">' + out.join('') + '</ul>';
    },
  });
})(globalThis.LU);
