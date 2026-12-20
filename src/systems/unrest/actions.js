/* 시위·폭동·통행금지 동작.
 *   클리프 거리(평소 갈래: 다른 거리 링크 둘 이상): 시청 앞 시위가 열려 있으면 안내 줄과 "시위에 나간다"(10~18시, 2시간).
 *   폭동이 난 구역의 도시 거리·골목(평소 갈래: 다른 도시 구역 링크가 있음): 안내 줄과 "약탈에 낀다"(20~4시, 1시간, LU Scene).
 *   통행금지 시각(22~5시)이면 거리마다 안내 줄. 생활 창 칸. */
(function (LU) {
  'use strict';
  const X = () => LU.unrest;
  const st = () => LU.state.sys('unrest');
  const money = (p) => LU.game.money(p);
  const PROTEST = 'Cliff Street';

  function otherLinks(passage, content, need, map) {
    let n = 0;
    for (const a of content.querySelectorAll('[data-passage]')) {
      const to = a.getAttribute('data-passage');
      if (to !== passage && map[to]) n++;
      if (n >= need) return true;
    }
    return false;
  }
  function requires(passage, content) {
    if (typeof content === 'string') return true;
    if (passage === PROTEST) {
      const MAP = LU.vehicleData && LU.vehicleData.MAP;
      return MAP ? otherLinks(passage, content, 2, MAP) : true;
    }
    const B = LU.city && LU.city.BY_PASSAGE;
    return B ? otherLinks(passage, content, 1, B) : true;
  }

  /** 민심 단계 이름 */
  function band(t) {
    return t >= 65 ? 'boil' : t >= 50 ? 'hot' : t >= 35 ? 'sour' : 'calm';
  }

  LU.actions.register({
    ids: ['unrestMarch', 'unrestLoot'],
    requires,
    available(passage, V, now) {
      const x = X();
      const s = st();
      if (!x || !s || !LU.actions.decent(V)) return [];
      if (LU.conditions.has('inLab') || LU.conditions.has('onRoad') || LU.conditions.has('atSea')) return [];
      const out = [];
      if (passage === PROTEST && x.protestOn()) {
        out.push({ label: 'unrest.protestHere.' + s.protest.cause, note: true, vars: { crack: Math.round(x.crackOdds() * 100) } });
        const a = { id: 'unrestMarch', minutes: x.RULE.protest.minutes, label: 'unrest.march' };
        const why = x.marchBlocked(now.hour);
        if (why) a.disabled = why;
        out.push(a);
      }
      if (x.inRiot(passage)) {
        out.push({ label: 'unrest.riotHere', note: true });
        const a = { id: 'unrestLoot', minutes: x.RULE.loot.minutes, label: 'unrest.loot', to: 'LU Scene' };
        const why = x.lootBlocked(now.hour, passage);
        if (why === 'unrest.why.lootHours') delete a.to;
        if (why) a.disabled = why;
        out.push(a);
      }
      if (x.curfewHour(now.hour) && x.RULE.street.test(passage)) out.push({ label: 'unrest.curfewHere', note: true });
      return out;
    },
    run(id, arg, V, now) {
      const x = X();
      if (id === 'unrestMarch') {
        const r = x.march(V, now.hour);
        if (!r) return null;
        const more = [];
        if (r.crack) more.push({ key: 'unrest.done.gassed' });
        if (r.arrested) more.push({ key: 'unrest.done.arrested', vars: { fine: money(r.fine) } });
        return { key: 'unrest.done.march.' + r.cause, more };
      }
      if (id === 'unrestLoot') {
        const r = x.loot(V, now.hour);
        if (!r || r.scene || r.caught) return null;
        return { key: 'unrest.loot.ok', vars: { pay: money(r.pay) } };
      }
      return null;
    },
  });

  LU.panel.add({
    id: 'unrest',
    icon: 'flame',
    order: 20.7, // 빚 노동 계약 다음
    html(V, esc) {
      const x = X();
      const s = st();
      if (!x || !s) return '';
      const t = Math.round(s.tension);
      const b = band(t);
      if (b === 'calm' && !x.protestOn() && !x.riotOn()) return '';
      const d = LU.state.core().day;
      const li = (cls, a, c) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (c ? ' <span class="lu-muted">' + esc(c) + '</span>' : '') + '</li>';
      const out = [li(b === 'boil' ? 'red' : '', LU.t('unrest.panel.tension.' + b, { t }), LU.t('unrest.panel.tensionDesc'))];
      if (x.protestOn()) out.push(li('', LU.t('unrest.panel.protest', { days: s.protest.until - d + 1 }), LU.t('unrest.panel.cause.' + s.protest.cause)));
      if (x.riotOn()) {
        out.push(li('red', LU.t('unrest.panel.riot.' + s.riot.zone, { days: s.riot.until - d + 1 }), LU.t('unrest.panel.riotDesc')));
        out.push(li('red', LU.t('unrest.panel.curfew'), LU.t('unrest.panel.curfewDesc', { fine: money(LU.pay.level() * x.RULE.curfew.fine) })));
      }
      return '<h4>' + esc(LU.t('unrest.title')) + '</h4><ul class="lu-conds">' + out.join('') + '</ul>';
    },
  });
})(globalThis.LU);
