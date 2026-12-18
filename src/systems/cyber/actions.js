/* 개조 동작: 병원 로비 "보철·개조 센터"(평일 9~18시), 부두 뒷골목 시술소(LU Backroom, 21~4시, 현금), 거리에서 몸값 송금.
 * 병원 로비는 병원 앞 링크, 거리는 부업 앱과 같은 평소 갈래(다른 거리로 가는 링크가 둘 이상)일 때만 붙인다.
 * 생활 창 칸과 사이드바 인간성 줄도 여기서. */
(function (LU) {
  'use strict';

  const C = () => LU.cyber;
  const R = () => LU.cyberData.RULE;
  const st = () => LU.state.sys('cyber');
  const today = () => LU.state.core().day;
  const money = (p) => LU.game.money(p);
  const cash = (V) => LU.game.get('money', V) || 0;
  const MAP = () => (LU.vehicleData && LU.vehicleData.MAP) || {};
  const BACKROOM = 'LU Backroom';
  const ware = (id) => LU.t('cyber.ware.' + id);
  const ORDER = ['port', 'arm', 'gun', 'legs', 'eye', 'blade', 'wire', 'reflex', 'cortex', 'mood', 'skin', 'liver', 'lung', 'glow'];
  const SLOTS = ['arm', 'legs', 'eye'];

  let desk = false; // 센터 목록을 펼쳤는지
  let pick = null; // 고른 개조(값 내는 방법을 펼침)
  let grade = 'std'; // 병원에서 고른 등급
  let bpick = null; // 시술소에서 고른 개조(등급을 펼침)

  function requires(passage, content) {
    if (passage === 'Hospital Foyer') return !!content.querySelector('[data-passage="Hospital front"]');
    if (MAP()[passage]) {
      let n = 0;
      for (const a of content.querySelectorAll('[data-passage]')) {
        const to = a.getAttribute('data-passage');
        if (to !== passage && MAP()[to]) n++;
        if (n >= 2) return true;
      }
      return false;
    }
    return true;
  }

  function deskClosed(now) {
    const H = R().desk.hours;
    return now.weekDay === 1 || now.weekDay === 7 || now.hour < H[0] || now.hour >= H[1];
  }
  function backroomOpen(now) {
    const H = R().black.hours;
    return now.hour >= H[0] || now.hour < H[1];
  }

  function deskRows(V, now) {
    const s = st();
    const out = [{ label: 'cyber.deskDesc', note: true, vars: { hum: Math.round(s.hum), min: R().evalMin } }];
    const closed = deskClosed(now);
    const M = R().desk.minutes;
    // 구독 밀린 돈·일시 상환
    for (const c of s.subs) {
      if (c.owe > 0) {
        const a = { id: 'cwArrears', arg: c.id, minutes: M.talk, label: c.ghost ? 'cyber.act.arrearsGhost' : 'cyber.act.arrears', vars: { ware: ware(c.id), amount: money(c.owe) } };
        if (c.orphan) a.disabled = 'cyber.why.orphan';
        else if (!LU.pay.canPay(c.owe, V)) a.disabled = 'econ.notEnough';
        out.push(a);
      }
      const all = C().debtOf(c);
      if (!c.orphan && all > 0) {
        const a = { id: 'cwPayoff', arg: c.id, minutes: M.talk, label: 'cyber.act.payoff', vars: { ware: ware(c.id), amount: money(all) } };
        if (!LU.pay.canPay(all, V)) a.disabled = 'econ.notEnough';
        out.push(a);
      }
    }
    // 정비(등록 개조)
    for (const id of ORDER) {
      const x = s.ware[id];
      if (!x || x.tier !== 'full' || !x.reg || (x.wear < 0.3 && !x.broke && !C().dated(id))) continue;
      const p = C().servicePrice(id);
      const a = { id: 'cwService', arg: id + ':hospital', minutes: M.service, label: id === 'glow' ? 'cyber.act.restyle' : 'cyber.act.service', vars: { ware: ware(id), price: money(p), pct: Math.round(x.wear * 100) } };
      if (x.bricked) a.disabled = 'cyber.why.bricked';
      else if (closed) a.disabled = 'cyber.why.closed';
      else if (!LU.pay.canPay(p, V)) a.disabled = 'econ.notEnough';
      out.push(a);
    }
    // 잘린 자리
    for (const slot of SLOTS) {
      if (!s.lost[slot]) continue;
      const p = C().priceOf('basic_' + slot, 'hospital');
      const a = { id: 'cwBuy', arg: slot + ':basic', minutes: M.basic, label: 'cyber.act.basic.' + slot, vars: { price: money(p) } };
      if (closed) a.disabled = 'cyber.why.closed';
      else if (!LU.pay.canPay(p, V)) a.disabled = 'econ.notEnough';
      out.push(a);
    }
    // 새 개조
    for (const id of ORDER) {
      const W = C().WARE[id];
      if (!W.legal) continue;
      const x = s.ware[id];
      if (x && x.tier === 'full') continue;
      out.push({ id: 'cwPick', arg: id, minutes: 0, label: 'cyber.act.pick', vars: { ware: ware(id), price: money(C().priceOf(id, 'hospital')), open: pick === id ? '▾' : '▸' } });
      if (pick !== id) continue;
      out.push({ label: 'cyber.desc.' + id, note: true });
      const other = R().grades.hospital.find((g) => g !== grade) || 'std';
      out.push({ id: 'cwGrade', arg: other, minutes: 0, label: 'cyber.act.grade', vars: { grade: LU.t('cyber.grade.' + grade), other: LU.t('cyber.grade.' + other) } });
      out.push({ label: 'cyber.gradeDesc.' + grade, note: true });
      for (const plan of ['cash', 'sub', 'corp']) {
        const vars = { ware: ware(id), price: money(C().priceOf(id, 'hospital', grade)), down: money(C().downOf(id, grade)), fee: money(C().feeOf(id, grade)), n: R().sub.n, years: Math.round(R().corp.bond / 365) };
        const a = { id: 'cwBuy', arg: id + ':' + plan + ':' + grade, minutes: M.full, label: 'cyber.act.buy.' + plan, vars };
        const why = C().blocked(id, 'hospital', plan, V, grade);
        const need = plan === 'cash' ? C().priceOf(id, 'hospital', grade) : plan === 'sub' ? C().downOf(id, grade) : 0;
        if (why) a.disabled = why;
        else if (closed) a.disabled = 'cyber.why.closed';
        else if (need > 0 && !LU.pay.canPay(need, V)) a.disabled = 'econ.notEnough';
        if (plan === 'corp' && why === 'cyber.why.noJob') continue;
        out.push(a);
      }
    }
    return out;
  }

  function backroomRows(V, now) {
    const s = st();
    const out = [{ label: 'cyber.backroomDesc', note: true }];
    const open = backroomOpen(now);
    const row = (a, price) => {
      if (!open) a.disabled = 'undying.backroomClosed';
      else if (cash(V) < price) a.disabled = 'undying.cashOnly';
      out.push(a);
    };
    for (const id of ORDER) {
      const x = s.ware[id];
      if (!x || x.tier !== 'full' || x.wear < 0.2) continue;
      const p = C().servicePrice(id);
      const a = { id: 'cwService', arg: id + ':black', minutes: R().desk.minutes.service, label: 'cyber.act.serviceBlack', vars: { ware: ware(id), price: money(p), pct: Math.round(x.wear * 100) } };
      if (x.bricked) {
        a.disabled = 'cyber.why.bricked';
        out.push(a);
      } else row(a, p);
    }
    for (const slot of SLOTS) {
      if (!s.lost[slot]) continue;
      const p = C().priceOf('basic_' + slot, 'black');
      row({ id: 'cwBlack', arg: slot + ':basic', minutes: R().desk.minutes.basic, label: 'cyber.act.blackBasic.' + slot, vars: { price: money(p) } }, p);
    }
    if (!(LU.conditions.has('graduate') || LU.conditions.has('dropout'))) return out;
    for (const id of ORDER) {
      const x = s.ware[id];
      if (x && x.tier === 'full') continue;
      out.push({ id: 'cwPickB', arg: id, minutes: 0, label: 'cyber.act.pickBlack', vars: { ware: ware(id), price: money(C().priceOf(id, 'black', 'cheap')), open: bpick === id ? '▾' : '▸' } });
      if (bpick !== id) continue;
      out.push({ label: 'cyber.desc.' + id, note: true });
      out.push({ label: 'cyber.backroomGrades', note: true });
      for (const g of R().grades.black) {
        const p = C().priceOf(id, 'black', g);
        const a = { id: 'cwBlack', arg: id + ':full:' + g, minutes: R().desk.minutes.full, label: 'cyber.act.black', vars: { ware: ware(id), price: money(p), grade: LU.t('cyber.grade.' + g) } };
        const why = C().blocked(id, 'black', 'cash', V, g);
        if (why) {
          a.disabled = why;
          out.push(a);
        } else row(a, p);
      }
    }
    return out;
  }

  LU.actions.register({
    ids: ['cwDesk', 'cwPick', 'cwGrade', 'cwPickB', 'cwBuy', 'cwArrears', 'cwPayoff', 'cwService', 'cwBlack', 'cwRansom'],
    requires,
    available(passage, V, now) {
      const s = st();
      if (!s || LU.conditions.has('inLab')) return [];
      if (passage === BACKROOM) return backroomRows(V, now);
      if (!LU.actions.decent(V)) return [];
      if (passage === 'Hospital Foyer') {
        const adult = LU.conditions.has('graduate') || LU.conditions.has('dropout');
        if (!adult && !Object.keys(s.ware).length && !s.subs.length) return [];
        const owe = s.subs.some((c) => c.owe > 0);
        const out = [{ id: 'cwDesk', minutes: 0, label: desk ? 'cyber.deskClose' : owe ? 'cyber.deskOwe' : 'cyber.desk' }];
        if (desk) out.push(...deskRows(V, now));
        return out;
      }
      if (MAP()[passage] && s.ransom) {
        const r = s.ransom;
        const a = { id: 'cwRansom', minutes: 10, label: 'cyber.act.ransom', vars: { ware: ware(r.id), amount: money(r.amount), days: Math.max(0, r.due - today()) } };
        if (LU.conditions.has('noPhone')) a.disabled = 'cyber.why.noPhone';
        else if (!LU.pay.canPay(r.amount, V)) a.disabled = 'econ.notEnough';
        return [a];
      }
      return [];
    },
    run(id, arg, V, now) {
      const s = st();
      if (!s) return null;
      if (id === 'cwDesk') {
        desk = !desk;
        pick = null;
        if (!s.seen) {
          s.seen = true;
          C().sync();
        }
        return null;
      }
      if (id === 'cwPick') {
        pick = pick === arg ? null : arg;
        grade = 'std';
        return null;
      }
      if (id === 'cwGrade') {
        if (R().grades.hospital.indexOf(arg) >= 0) grade = arg;
        return null;
      }
      if (id === 'cwPickB') {
        bpick = bpick === arg ? null : arg;
        return null;
      }
      const [what, how, g] = String(arg || '').split(':');
      if (id === 'cwBuy') {
        if (deskClosed(now || { weekDay: 2, hour: 12 })) return null;
        const r = C().install(what, { src: 'hospital', plan: how, grade: g || 'std' }, V);
        if (!r) return null;
        pick = null;
        grade = 'std';
        const key = how === 'basic' ? 'cyber.done.basic.' + what : 'cyber.done.' + how;
        return { key, vars: { ware: ware(what), price: money(r.paid), lost: r.lost, hum: Math.round(s.hum), fee: money(C().feeOf(what, g || 'std')) }, more: r.infect ? [{ key: 'cyber.done.infect' }] : undefined };
      }
      if (id === 'cwBlack') {
        if (now && !backroomOpen(now)) return null;
        const r = C().install(what, { src: 'black', plan: how === 'basic' ? 'basic' : 'cash', grade: g || 'std' }, V);
        if (!r) return null;
        bpick = null;
        const more = [];
        if (r.junk) more.push({ key: 'cyber.done.junk' });
        if (r.infect) more.push({ key: 'cyber.done.infect' });
        return { key: how === 'basic' ? 'cyber.done.blackBasic' : 'cyber.done.black', vars: { ware: ware(what), price: money(r.paid), lost: r.lost, hum: Math.round(s.hum) }, more: more.length ? more : undefined };
      }
      if (id === 'cwArrears') {
        const amt = C().payArrears(arg, V);
        if (amt == null) return null;
        return { key: 'cyber.done.arrears', vars: { ware: ware(arg), amount: money(amt) } };
      }
      if (id === 'cwPayoff') {
        const amt = C().payOff(arg, V);
        if (amt == null) return null;
        return { key: 'cyber.done.payoff', vars: { ware: ware(arg), amount: money(amt) } };
      }
      if (id === 'cwService') {
        const p = C().service(what, how === 'black' ? 'black' : 'hospital', V);
        if (p == null) return null;
        return { key: 'cyber.done.service', vars: { ware: ware(what), price: money(p) } };
      }
      if (id === 'cwRansom') {
        const r = C().payRansom(V);
        if (!r) return null;
        return { key: r.again ? 'cyber.done.ransomAgain' : 'cyber.done.ransom', vars: { amount: money(r.paid) } };
      }
      return null;
    },
  });

  /* ---------- 화면 ---------- */
  function humWord(h) {
    if (h >= 85) return 'cyber.row.hum1';
    if (h >= 70) return 'cyber.row.hum2';
    if (h >= 50) return 'cyber.row.hum3';
    if (h >= 30) return 'cyber.row.hum4';
    return 'cyber.row.hum5';
  }

  LU.panel.row({
    id: 'cyber',
    icon: 'chip',
    order: 22.7,
    get() {
      const s = st();
      if (!s || today() == null || (s.hum >= 100 && !Object.keys(s.ware).length)) return null;
      const h = s.hum;
      const lv = h >= 85 ? 1 : h >= 70 ? 2 : h >= 50 ? 3 : h >= 30 ? 4 : h >= 15 ? 5 : 6;
      return { label: LU.t('cyber.label'), desc: LU.t(humWord(h)), level: lv, fill: h / 100 };
    },
  });

  LU.panel.add({
    id: 'cyber',
    icon: 'chip',
    order: 11.8, // 연구소 다음, 마음 앞
    html(V, esc) {
      const s = st();
      if (!s || today() == null) return '';
      const ids = ORDER.filter((id) => s.ware[id]);
      const lost = SLOTS.filter((k) => s.lost[k] != null);
      if (!ids.length && !lost.length && !s.subs.length && s.hum >= 100) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      let out = '<h4>' + esc(LU.t('cyber.title')) + '</h4><ul class="lu-conds">';
      out += li(s.hum < 30 ? 'red' : s.hum < 70 ? 'orange' : '', LU.t('cyber.panel.hum', { hum: Math.round(s.hum), cap: Math.round(s.cap) }), LU.t(humWord(s.hum) + 'Desc'));
      for (const id of ids) {
        const x = s.ware[id];
        if (x.tier === 'basic') {
          out += li('', LU.t('cyber.panel.basic.' + id), '');
          continue;
        }
        const c = C().subOf(id);
        let tag;
        if (x.bricked) tag = LU.t('cyber.tag.bricked');
        else if (x.broke) tag = LU.t('cyber.tag.broke');
        else if (x.strike) tag = LU.t('cyber.tag.strike');
        else if (c && c.lockAt != null) tag = LU.t(c.orphan ? 'cyber.tag.orphan' : 'cyber.tag.locked', { days: Math.max(0, R().sub.repoDays - (today() - c.lockAt)) });
        else if (x.glitch === today()) tag = LU.t('cyber.tag.glitch');
        else tag = LU.t('cyber.tag.wear', { pct: Math.round(x.wear * 100) });
        if (C().dated(id) && !x.broke) tag = LU.t('cyber.tag.dated');
        let how = LU.t('cyber.grade.' + C().gradeOf(x)) + ' · ' + LU.t('cyber.plan.' + (x.src === 'black' ? 'black' : x.plan));
        if (c) how += ' · ' + LU.t('cyber.panel.sub', { left: c.left, fee: money(c.fee) });
        if (x.bond) how += ' · ' + LU.t('cyber.panel.bond', { days: Math.max(0, x.bond.until - today()) });
        out += li(C().working(id) ? '' : 'red', ware(id) + ' — ' + tag, how);
      }
      for (const c of s.subs) if (c.ghost) out += li('red', LU.t('cyber.panel.ghost', { ware: ware(c.id) }), LU.t('cyber.panel.sub', { left: c.left, fee: money(c.fee) }));
      for (const k of lost) out += li('red', LU.t('cyber.panel.lost.' + k), LU.t('cyber.panel.lostDesc'));
      if (s.ransom) out += li('red', LU.t('cyber.panel.ransom', { ware: ware(s.ransom.id), amount: money(s.ransom.amount) }), LU.t('cyber.panel.ransomDays', { days: Math.max(0, s.ransom.due - today()) }));
      if (s.hunted != null && s.hunted >= today()) out += li('red', LU.t('cyber.panel.hunted'), LU.t('cyber.panel.huntedDays', { days: s.hunted - today() }));
      if (s.episodes) out += li('', LU.t('cyber.panel.episodes', { n: s.episodes }), '');
      return out + '</ul>';
    },
  });
})(globalThis.LU);
