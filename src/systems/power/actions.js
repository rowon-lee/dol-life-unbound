/* 도시 권력 동작: 자리마다 사람을 만나는 곳이 다르다.
 *   시장 = 시청(Town Hall), 경찰서장 = 경찰서(Police Station), 법원장 = 지방법원(LU Court),
 *   상공회의소장 = 사무실 건물 로비(Office Lobby), 부두 조직 보스 = 술집 뒷자리(Pub, 20~3시).
 * 평소에는 한 줄("~ 사람들")만 보이고, 누르면 그 길의 얼굴들과 할 수 있는 일이 펼쳐진다(시간 없음).
 *   줄 대기(후원금) → 후원금 더 내기 · 뒷일(3시간, 신세와 약점) · 부탁(앉은 사람만, 신세를 쓴다) · 줄 끊기
 *   뒤처리 대상이면 약점을 쥐고 흥정. */
(function (LU) {
  'use strict';
  const P = () => LU.power;
  const st = () => LU.state.sys('power');
  const money = (p) => LU.game.money(p);
  let opened = null; // 펼친 곳(저장 안 함)

  const PLACES = {
    politics: { passage: 'Town Hall', check: 'Cliff Street' },
    police: { passage: 'Police Station', check: 'Barb Street' },
    court: { passage: 'LU Court', hours: [9, 18], weekdays: true },
    business: { passage: 'Office Lobby', check: 'High Street' },
    gang: { passage: 'Pub', check: 'Harvest Street', hours: 'gang' },
  };
  const BY_PASSAGE = {};
  for (const k of Object.keys(PLACES)) BY_PASSAGE[PLACES[k].passage] = k;
  const requires = {};
  for (const k of Object.keys(PLACES)) if (PLACES[k].check) requires[PLACES[k].passage] = PLACES[k].check;

  /** 그 사람들이 거기 있는 시각: 법원은 평일 9~18시, 뒷골목은 밤 20~3시 */
  function openAt(track, now) {
    const H = PLACES[track];
    if (!H.hours) return true;
    if (H.weekdays && (now.weekDay === 1 || now.weekDay === 7)) return false;
    const [a, b] = H.hours === 'gang' ? P().RULE.gangHours : H.hours;
    return a < b ? now.hour >= a && now.hour < b : now.hour >= a || now.hour < b;
  }

  function figRows(f, V, out) {
    const p = P();
    const t = p.tieOf(f.id);
    const vars = { name: p.nameOf(f) };
    const row = (a, price) => {
      a.vars = Object.assign({}, vars, a.vars || {});
      if (price != null && !LU.pay.canPay(price, V)) a.disabled = 'power.noMoney';
      out.push(a);
    };
    if (!t || t.state === 'over') {
      const price = p.pledgePrice(f);
      const other = p.tieIn(f.track);
      row({ id: 'powerPledge', arg: f.id, minutes: 30, label: other ? 'power.act.pledgeBetray' : 'power.act.pledge', vars: { price: money(price), other: other ? p.nameOf(p.figOf(other.fig)) : '' } }, price);
      return;
    }
    if (t.state === 'cut') {
      out.push({ label: 'power.act.burned', note: true, vars });
      return;
    }
    if (t.state === 'hunted') {
      const a = { id: 'powerLeverage', arg: f.id, minutes: 40, label: 'power.act.leverage', vars };
      if (t.dirt < p.RULE.leverage.dirt) a.disabled = 'power.act.leverageWeak';
      out.push(a);
      return;
    }
    const dp = p.donatePrice(f);
    row({ id: 'powerDonate', arg: f.id, minutes: 15, label: 'power.act.donate', vars: { price: money(dp) } }, dp);
    out.push({ id: 'powerErrand', arg: f.id, minutes: p.RULE.errand.minutes, label: 'power.act.errand.' + f.track, vars });
    if (f.seat) {
      const cost = p.askCost(f);
      const a = { id: 'powerAsk', arg: f.id, minutes: 30, label: 'power.act.ask.' + p.askWhat(f), vars: Object.assign({ cost }, vars) };
      if (t.favor < cost) {
        a.disabled = 'power.act.askFavor';
        a.disabledVars = { favor: Math.round(t.favor), cost };
      } else if (!p.canAsk(f)) a.disabled = 'power.act.askNothing.' + p.askWhat(f);
      out.push(a);
    }
    out.push({ id: 'powerCut', arg: f.id, minutes: 10, label: 'power.act.cut', vars });
  }

  function placeRows(track, V, now) {
    const p = P();
    const out = [];
    const seat = p.TRACKS[track].seat;
    const open = opened === track;
    if (!openAt(track, now)) return track === 'gang' ? [{ label: 'power.place.' + track, vars: { open: '▸' }, disabled: 'power.gangClosed', minutes: 0 }] : [];
    out.push({ id: 'powerOpen', arg: track, minutes: 0, label: 'power.place.' + track, vars: { open: open ? '▾' : '▸' } });
    if (!open) return out;
    out.push({ label: 'power.placeDesc.' + track, note: true });
    const h = p.holder(seat);
    const list = (h ? [h] : []).concat(p.contenders(track));
    for (const f of list) {
      const t = p.tieOf(f.id);
      out.push({
        label: f.seat ? 'power.figSeat' : 'power.figContender',
        note: true,
        vars: {
          name: p.nameOf(f), age: p.age(f), seat: p.seatName(seat), fac: p.facName(f.fac), line: f.line ? p.lineName(seat, f.line) : '',
          clout: Math.round(f.clout), years: f.since != null ? Math.max(0, Math.floor((LU.state.core().day - f.since) / 365.2425)) : 0,
          known: f.pid != null ? LU.t('power.known') : '', tie: t && t.state !== 'over' ? ' · ' + LU.t('power.tie.' + t.state) : '',
        },
      });
      figRows(f, V, out);
    }
    return out;
  }

  LU.actions.register({
    ids: ['powerOpen', 'powerPledge', 'powerDonate', 'powerErrand', 'powerAsk', 'powerCut', 'powerLeverage'],
    requires,
    available(passage, V, now) {
      const p = P();
      if (!p || p.RULE.off || !st() || !st().support) return [];
      const track = BY_PASSAGE[passage];
      if (!track || !LU.actions.decent(V)) return [];
      return placeRows(track, V, now);
    },
    run(id, arg, V, now) {
      const p = P();
      if (id === 'powerOpen') {
        opened = opened === arg ? null : arg;
        return null;
      }
      const f = p.figOf(arg);
      if (!f || !openAt(f.track, now)) return null;
      const v = { name: p.nameOf(f) };
      if (id === 'powerPledge') {
        const r = p.pledge(arg, V);
        if (!r) return null;
        return { key: r.betrayed ? 'power.done.pledgeBetray.' + f.track : 'power.done.pledge.' + f.track, vars: Object.assign(v, { price: money(r.price), other: r.betrayed ? p.nameOf(r.betrayed) : '' }) };
      }
      if (id === 'powerDonate') {
        const r = p.donate(arg, V);
        return r ? { key: 'power.done.donate', vars: Object.assign(v, { price: money(r.price), favor: Math.round(r.favor) }) } : null;
      }
      if (id === 'powerErrand') {
        const r = p.errand(arg, V);
        if (!r) return null;
        if (r.caught) return { key: 'power.done.errandCaught.' + f.track, vars: v };
        return { key: r.pay ? 'power.done.errandPaid.' + f.track : 'power.done.errand.' + f.track, vars: Object.assign(v, { pay: money(r.pay) }) };
      }
      if (id === 'powerAsk') {
        const r = p.ask(arg);
        return r ? { key: 'power.done.ask.' + r.what, vars: v } : null;
      }
      if (id === 'powerCut') {
        const r = p.cut(arg);
        return r ? { key: r.hunted ? 'power.done.cutHunted' : 'power.done.cut', vars: v } : null;
      }
      if (id === 'powerLeverage') {
        const r = p.leverage(arg, V);
        if (!r) return null;
        return { key: r.win ? 'power.done.leverageWin' : 'power.done.leverageLose.' + f.track, vars: Object.assign(v, { pay: money(r.pay) }) };
      }
      return null;
    },
  });

  LU.power.PLACES = PLACES;
})(globalThis.LU);
