/* 지하 연구소 동작.
 *   수용실(LU Lab)      침대(LU Lab Bed → 원본 수면), 버티기(하루·한 주·한 달·한 해), 태도 바꾸기, 직원에게 말 걸기,
 *                       직원의 제안대로 나가기, 탈출을 꾀하기. 장면은 LU Lab Scene.
 *   데려감              데리러 올 사람이 정해지면(pending) 다음 평범한 화면을 이송 장면으로 바꾼다:
 *                       급한 이송(arrest·법정)은 어디서든(전투·노출·기절 갈래가 아닐 때), 나머지는 밤의 평범한 거리나 집에서.
 *                       갇혀 있는데 연구소 밖 화면이 그려지면(되돌리기 등) 수용실로 돌려보낸다.
 *   집                  표적(marked)이면 명함 번호로 전화하기.
 *   부두 뒷골목 시술소  목덜미 칩 빼기(현금). */
(function (LU) {
  'use strict';
  const L = () => LU.lab;
  const st = () => LU.state.sys('lab');
  const money = (p) => LU.game.money(p);
  const DAY = 1440;

  const PLACE = { cell: 'LU Lab', bed: 'LU Lab Bed', sleep: 'LU Lab Sleep', scene: 'LU Lab Scene', backroom: 'LU Backroom' };
  const LAB = [PLACE.cell, PLACE.bed, PLACE.sleep, PLACE.scene];
  const ENDURE = [1, 7, 30, 365];
  const STREET = /Street$/;

  function cellRows(V) {
    const s = st();
    if (s.status !== 'held') return [{ label: 'lab.exit.street', to: 'Danube Street', minutes: 0 }];
    const out = [{ label: 'lab.act.bed', to: PLACE.bed, minutes: 0 }];
    // 버티기: 시간은 링크에서 흘린다(배지에 몇백 시간이 찍히지 않게 minutes 0)
    for (const d of ENDURE) out.push({ id: 'labEndure', arg: d, minutes: 0, wiki: '<<pass ' + d * DAY + '>>', label: 'lab.act.endure.' + d });
    out.push({ id: 'labStance', arg: s.stance === 'comply' ? 'watch' : 'comply', minutes: 0, label: 'lab.act.stance.' + (s.stance === 'comply' ? 'watch' : 'comply') });
    if (s.staff) {
      const a = { id: 'labTalk', minutes: 20, label: 'lab.act.talk', vars: { name: L().staffName(s.staff) } };
      if (s.talked === LU.state.core().day) a.disabled = 'lab.why.talked';
      out.push(a);
      if (s.staff.offered) out.push({ id: 'labInsider', minutes: 60, label: 'lab.act.insider', vars: { name: L().staffName(s.staff) }, to: PLACE.scene });
    }
    const a = { id: 'labEscape', minutes: 30, label: s.opp ? 'lab.act.escapeOpp.' + s.opp.kind : 'lab.act.escape', to: PLACE.scene };
    const why = L().cantEscape();
    if (why) a.disabled = why;
    out.push(a);
    return out;
  }

  function sceneRows() {
    const sc = st().scene;
    const exits = sc && sc.exits && sc.exits.length ? sc.exits : [{ label: 'lab.exit.cell', to: st().status === 'held' ? PLACE.cell : 'Danube Street' }];
    return exits.map((x, i) => ({ id: 'labExit', arg: i, label: x.label, to: x.to, minutes: x.minutes || 0 }));
  }

  LU.actions.register({
    ids: ['labEndure', 'labStance', 'labTalk', 'labInsider', 'labEscape', 'labExit', 'labCall', 'labChip'],
    available(passage, V) {
      const s = st();
      if (!s) return [];
      if (passage === PLACE.cell) return cellRows(V);
      if (passage === PLACE.scene) return sceneRows();
      if (s.status === 'held') return [];
      if (passage === PLACE.backroom && s.chip && LU.conditions.has('undying')) {
        const price = L().chipPrice();
        const a = { id: 'labChip', minutes: 90, label: 'lab.act.chip', vars: { price: money(price) } };
        const now = LU.actions.nowInfo(V);
        if (now && LU.market && LU.market.backroomOpen && !LU.market.backroomOpen(now)) a.disabled = 'undying.backroomClosed';
        else if (LU.game.get('money', V) < price) a.disabled = 'undying.cashOnly';
        return [a];
      }
      if (LU.actions.isHome(passage) && LU.actions.decent(V) && LU.conditions.has('marked') && LU.conditions.has('undying') && !s.pending) {
        return [{ id: 'labCall', minutes: 15, label: 'lab.act.call', vars: { amount: money(L().signPay()) } }];
      }
      return [];
    },
    run(id, arg, V) {
      const s = st();
      if (id === 'labExit') {
        s.scene = null;
        return null;
      }
      if (id === 'labEndure') {
        if (s.status !== 'held') return null;
        return { key: 'lab.done.endure.' + arg };
      }
      if (id === 'labStance') {
        const x = L().setStance(arg);
        return x ? { key: 'lab.done.stance.' + x } : null;
      }
      if (id === 'labTalk') return L().talk();
      if (id === 'labInsider') {
        L().insider(V);
        return null;
      }
      if (id === 'labEscape') {
        L().attempt(V);
        return null;
      }
      if (id === 'labCall') {
        const r = L().sign(V);
        return r ? { key: 'lab.done.call', vars: { amount: money(r.amount), days: r.days } } : null;
      }
      if (id === 'labChip') {
        const r = L().removeChip(V);
        return r ? { key: r.infect ? 'lab.done.chipInfect' : 'lab.done.chip', vars: { price: money(r.price) } } : null;
      }
      return null;
    },
  });

  /* ---------- 데려감 ---------- */
  /** 원본 거리가 평소 갈래로 그려졌는지: 다른 거리로 가는 링크가 둘 이상(몸값 시장 납치와 같은 기준) */
  function plainStreet(passage, content) {
    if (!content || !content.querySelectorAll) return true;
    let n = 0;
    for (const a of content.querySelectorAll('[data-passage]')) {
      const to = a.getAttribute('data-passage');
      if (to !== passage && STREET.test(to)) n++;
      if (n >= 2) return true;
    }
    return false;
  }

  /** 이 화면을 이송 장면으로 바꿀지: 'pickup' | 'return' | null */
  function takeover(passage, V, now, content) {
    const s = st();
    if (!s || !V || !passage || LAB.indexOf(passage) >= 0) return null;
    if (V.combat === 1 || V.statFreeze === true) return null;
    if (s.status === 'held') return 'return';
    const P = s.pending;
    // :passagerender는 모드 틱보다 먼저라서 날짜는 원본 시각(now.dayIndex)으로 본다
    const day = now && now.dayIndex != null ? now.dayIndex : LU.state.core().day;
    if (!P || !LU.conditions.has('undying') || day < P.after) return null;
    if (V.location === 'prison' || !LU.actions.decent(V)) return null;
    if (/^LU (Scene|Mask Scene)$/.test(passage)) return null; // 법·가면 장면은 끝까지 보여 준다
    if (P.urgent) return 'pickup';
    const night = now && (now.hour >= 21 || now.hour < 5);
    if (LU.actions.isHome(passage)) return 'pickup';
    if (night && STREET.test(passage) && V.outside && plainStreet(passage, content)) return 'pickup';
    return null;
  }

  if (typeof document !== 'undefined' && typeof jQuery !== 'undefined') {
    // 동작 링크(core/actions.js)가 붙은 뒤에 돈다: 화면을 통째로 바꾼다
    jQuery(document).on(':passagerender', (ev) => {
      try {
        if (LU.state.core().lastStamp == null) return;
        const name = ev.passage && ev.passage.title;
        const V = State.variables;
        const kind = takeover(name, V, LU.actions.nowInfo(V), ev.content);
        if (!kind) return;
        const link = kind === 'return' ? LU.t('lab.exit.cell') : LU.t('lab.pickup.go');
        const to = kind === 'return' ? PLACE.cell : PLACE.scene;
        State.temporary.luLab = { link, to };
        const w = '<span class="lu-place"><<print LU.t("lab.scene.pickup")>></span><br><br><<print LU.lab.pickupText(' + JSON.stringify(kind) + ')>><br><br><div class="lu-actions"><<link `_luLab.link` `_luLab.to`>>' + (kind === 'pickup' ? '<<run LU.lab.intake()>>' : '') + '<</link>></div>';
        jQuery(ev.content).empty().append(jQuery('<div>').wiki(w).contents()); // 글 노드까지(children()은 요소만 옮긴다)
      } catch (e) {
        console.error('[LU] 연구소 이송 화면 실패', e);
      }
    });
  }

  /** 이송 화면 본문 */
  function pickupText(kind) {
    const s = st();
    if (kind === 'return' || !s.pending) return LU.t('lab.returnText');
    return LU.t('lab.pickup.' + s.pending.how);
  }

  Object.assign(LU.lab, { PLACE, LAB, ENDURE, takeover, plainStreet, pickupText });
})(globalThis.LU);
