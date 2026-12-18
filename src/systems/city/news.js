/* 뉴스 (P4, 도시·세계 시스템 안): 하루 정산의 마지막 단계(news).
 * 그날 생긴 일을 지역 신문 한 부로 묶는다. 어느 시스템이든 news:item { key, vars, w }를 보내면 기사 후보가 된다
 *   (도시 사건·경기, 아는 사람의 부고(인간관계), 주인공의 무거운 형(법률, 이름은 빼고), 거리 강도).
 * 기사가 모자라면 세상 사정으로 채운다: 주마다 실업률·물가, 날씨가 험하면 날씨, 그 밖에는 경기에 맞는 짧은 기사.
 * 신문은 최근 5부만 둔다. 밤사이 요약에는 머리기사 한 줄만 올린다. */
(function (LU) {
  'use strict';
  const C = LU.city;
  const NEWS = {
    perPaper: 3,
    keep: 5,
    // 경기별 짧은 기사 갈래 수(news.filler.<경기>.<번호>), 늘 있는 기사(news.filler.any.<번호>)
    filler: { boom: 4, normal: 5, slump: 6, crisis: 6, any: 14 },
    usedKeep: 12, // 최근에 쓴 짧은 기사는 다시 안 쓴다
  };

  const st = () => LU.state.sys('city').news;
  const today = () => LU.state.core().day;

  LU.events.on('news:item', (e) => {
    try {
      if (!e || !e.key) return;
      const q = st().queue;
      q.push({ key: e.key, vars: e.vars || null, w: e.w || 1 });
      if (q.length > 30) q.splice(0, q.length - 30);
    } catch (err) {
      /* 상태가 아직 없음 */
    }
  });

  function fillers(phase) {
    const N = st();
    const out = [];
    for (const g of [phase, 'any']) for (let i = 0; i < (NEWS.filler[g] || 0); i++) out.push('news.filler.' + g + '.' + i);
    return out.filter((k) => N.used.indexOf(k) < 0);
  }

  /** 오늘 신문 기사 [{ key, vars }] */
  function compose(V) {
    const city = LU.state.sys('city');
    const N = city.news;
    const d = today();
    const items = N.queue.slice().sort((a, b) => b.w - a.w);
    N.queue = [];
    const out = [];
    const seen = new Set();
    for (const x of items) {
      const sig = x.key + JSON.stringify(x.vars || {});
      if (seen.has(sig)) continue;
      seen.add(sig);
      out.push({ key: x.key, vars: x.vars });
      if (out.length >= NEWS.perPaper) break;
    }
    // 주간 경제 기사
    if (out.length < NEWS.perPaper && (N.weekly == null || d - N.weekly >= 7)) {
      const prev = N.lastUnemp;
      N.weekly = d;
      N.lastUnemp = city.unemp;
      const dir = prev == null || Math.abs(city.unemp - prev) < 0.2 ? 'flat' : city.unemp > prev ? 'up' : 'down';
      out.push({ key: 'news.econ.unemp.' + dir, vars: { pct: city.unemp.toFixed(1) } });
      const infl = C.inflationYear();
      if (out.length < NEWS.perPaper && infl != null && Math.abs(infl) >= 2) out.push({ key: infl > 0 ? 'news.econ.cpiUp' : 'news.econ.cpiDown', vars: { pct: Math.abs(infl).toFixed(1) } });
    }
    // 험한 날씨
    const w = LU.game.weather(V);
    if (out.length < NEWS.perPaper && w && typeof w.air === 'number' && w.outside !== undefined) {
      if (w.air >= 30) out.push({ key: 'news.weather.hot' });
      else if (w.air <= -3) out.push({ key: 'news.weather.cold' });
      else if (w.name === 'thunderstorm' || w.name === 'storm') out.push({ key: 'news.weather.storm' });
    }
    // 짧은 기사
    let pool = fillers(city.phase);
    while (out.length < NEWS.perPaper && pool.length) {
      const k = pool.splice(Math.floor(LU.rng.random() * pool.length), 1)[0];
      out.push({ key: k, vars: null });
      N.used.unshift(k);
    }
    if (N.used.length > NEWS.usedKeep) N.used.length = NEWS.usedKeep;
    return out;
  }

  LU.settle.on('news', (ctx) => {
    const N = st();
    const V = typeof State !== 'undefined' ? State.variables : null;
    const items = compose(V);
    if (!items.length) return;
    N.papers.unshift({ day: today(), items });
    if (N.papers.length > NEWS.keep) N.papers.length = NEWS.keep;
    ctx.report('news.paper', { headline: LU.t(items[0].key, items[0].vars || undefined) });
  });

  LU.panel.add({
    id: 'news',
    icon: 'news',
    order: 62,
    html(V, esc) {
      const N = st();
      if (!N || !N.papers.length) return '';
      let h = '<h4>' + esc(LU.t('news.title')) + '</h4>';
      for (const p of N.papers.slice(0, 2)) {
        h += '<p class="lu-muted">' + esc(LU.clock.dateText(p.day)) + '</p><ul class="lu-conds">';
        for (const x of p.items) h += '<li>' + esc(LU.t(x.key, x.vars || undefined)) + '</li>';
        h += '</ul>';
      }
      return h;
    },
  });

  LU.news = { NEWS, compose };
})(globalThis.LU);
