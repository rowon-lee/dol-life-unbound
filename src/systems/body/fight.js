/* 맨주먹 싸움판: 단련한 몸으로 도시 최강자까지 오르는 길.
 *
 * 공장 골목(Industrial Alleyways, 평소 갈래 확인 'Bus Station Back Entrance'), 밤 21~4시, 하룻밤에 한 판(1시간).
 * 순위표 RULE.size명. 처음에는 순위 밖(size + 1). 바로 위 순위나 다섯 계단 위에 도전한다.
 *   상대 힘 Q(순위) = bottom + (top − bottom) × ((size − 순위) / (size − 1))^curve. 1위는 top.
 *   이길 확률 = 1 / (1 + e^(−(내 힘 − 상대 힘) / spread)). 내 힘 = 몸 시스템의 힘(training.js, 끝이 없음) × 몸 상태(근육통·부상·피로).
 *   이기면 그 순위를 빼앗고(상대는 한 칸 아래로) 상금, 숙련 +1. 지면 숙련 +0.5만.
 *   다칠 확률: 지면 lose, 이겨도 win(× body.injuryRisk). 타박상·베인 상처·뇌진탕·골절. 고통·피로·스트레스.
 *   판마다 원본 폭행 수치(assault)가 오른다: 경찰 수배가 이걸로 오른다.
 * 1위 = 상태 champion(도시 최강자). 7일마다 도전자가 오고, 도전자는 막을 때마다 강해진다(× (1 + grow)^막은 횟수).
 *   기한 3일 안에 안 나가면 1위를 빼앗긴다(2위로). 지면 2위로 내려간다. 끝이 없다: 오래 버틸수록 더 센 사람이 온다. */
(function (LU) {
  'use strict';
  const B = LU.body;
  const st = () => LU.state.sys('body');
  const PLACE = 'Industrial Alleyways';

  const RULE = {
    size: 60,
    top: 260,
    bottom: 40,
    curve: 1.6,
    spread: 15,
    far: 5, // 다섯 계단 위 도전
    hours: [21, 4],
    minutes: 60,
    prize: { base: 500, perRank: 150, champ: 30000 }, // 펜스
    hurt: { lose: 0.45, win: 0.15, kinds: { bruise: 4, cut: 3, concussion: 1.5, fracture: 0.6 } },
    pain: [20, 60],
    tired: 300,
    stress: { win: -300, lose: 600 },
    mastery: { win: 1, lose: 0.5 },
    crime: 30, // 원본 폭행 수치
    defend: { every: 7, grace: 3, grow: 0.04 },
  };

  LU.conditions.define({
    id: 'champion',
    effects: [
      { stat: 'mind.mood', add: 6 },
      { stat: 'social.impression', mul: 1.1 },
      { stat: 'city.mug', mul: 0.5 },
    ],
  });

  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const today = () => LU.state.core().day;
  const round100 = (p) => Math.round(p / 100) * 100;
  const R = () => (B.fightRand ? B.fightRand() : LU.rng.random());

  function ring() {
    const s = st();
    if (!s.ring) s.ring = { rank: RULE.size + 1, best: RULE.size + 1, wins: 0, losses: 0, last: null, champ: null, defended: 0, due: null };
    return s.ring;
  }

  /** 순위의 상대 힘 */
  function rival(rank) {
    const r = ring();
    if (rank <= 1 && r.rank === 1) return RULE.top * Math.pow(1 + RULE.defend.grow, r.defended); // 1위를 노리는 도전자
    const x = clamp((RULE.size - rank) / (RULE.size - 1), 0, 1);
    return RULE.bottom + (RULE.top - RULE.bottom) * Math.pow(x, RULE.curve);
  }

  /** 지금 몸으로 낼 수 있는 힘 */
  function myPower(V) {
    let p = B.power(V);
    const sore = LU.conditions.get('sore');
    if (sore) p *= 1 - 0.15 * (sore.severity || 0);
    p *= clamp(LU.mod.value('body.workPerf', 1), 0.3, 1.3);
    const fat = clamp(LU.game.get('tiredness', V) / LU.game.max('tiredness', V), 0, 1);
    return p * (1 - 0.3 * fat);
  }

  const odds = (mine, theirs) => 1 / (1 + Math.exp(-(mine - theirs) / RULE.spread));

  function inHours(h) {
    const [a, b] = RULE.hours;
    return a <= b ? h >= a && h < b : h >= a || h < b;
  }

  function blocked(V, now) {
    if (!inHours(now.hour)) return 'ring.why.hours';
    if (ring().last === today()) return 'ring.why.tonight';
    if (LU.conditions.has('starving') || LU.conditions.has('dehydrated') || LU.conditions.has('exhausted')) return 'ring.why.weak';
    if (LU.mod.value('body.labour', 1) < 0.5) return 'ring.why.hurt';
    return null;
  }

  /** 한 판. kind: next | far | defend. → { win, rank, prize, hurt, champ, odds } */
  function fight(kind, V) {
    const r = ring();
    let target;
    if (kind === 'defend') {
      if (r.rank !== 1) return null;
      target = 1;
    } else target = Math.max(1, r.rank - (kind === 'far' ? RULE.far : 1));
    if (kind !== 'defend' && r.rank === 1) return null;
    const theirs = rival(target);
    const p = odds(myPower(V), theirs);
    const win = R() < p;
    r.last = today();
    const out = { win, odds: p, hurt: null, prize: 0, champ: false, lostTitle: false };
    if (win) {
      r.wins++;
      if (kind === 'defend') {
        r.defended++;
        r.due = today() + RULE.defend.every;
        out.prize = round100(LU.pay.price(RULE.prize.champ * Math.pow(1 + RULE.defend.grow, r.defended)));
      } else {
        r.rank = target;
        r.best = Math.min(r.best, target);
        out.prize = round100(LU.pay.price(RULE.prize.base + RULE.prize.perRank * (RULE.size - target)));
        if (target === 1) {
          out.champ = true;
          r.champ = today();
          r.defended = 0;
          r.due = today() + RULE.defend.every;
          LU.events.emit('news:item', { key: 'news.ring.champion', w: 2 });
        }
      }
      LU.game.add('money', out.prize, V);
    } else {
      r.losses++;
      if (kind === 'defend') loseTitle('lost');
      out.lostTitle = kind === 'defend';
    }
    out.rank = r.rank;
    B.addMastery(win ? RULE.mastery.win : RULE.mastery.lose);
    LU.game.add('tiredness', RULE.tired, V);
    LU.game.add('stress', win ? RULE.stress.win : RULE.stress.lose, V);
    LU.game.add('pain', RULE.pain[0] + (RULE.pain[1] - RULE.pain[0]) * R(), V);
    if (R() < (win ? RULE.hurt.win : RULE.hurt.lose) * LU.mod.value('body.injuryRisk', 1)) {
      const type = pick(RULE.hurt.kinds);
      const inj = B.injure(type, null, { src: 'fight' });
      if (inj) out.hurt = B.injuryName(inj);
    }
    LU.events.emit('law:crime', { crime: 'assault', pts: RULE.crime, V });
    LU.events.emit('body:fought', { win, rank: r.rank, champ: r.rank === 1 });
    sync();
    return out;
  }

  function loseTitle(why) {
    const r = ring();
    r.rank = 2;
    r.champ = null;
    r.due = null;
    r.lostWhy = why;
    sync();
  }

  function pick(w) {
    let sum = 0;
    for (const k in w) sum += w[k];
    let x = R() * sum;
    for (const k in w) {
      x -= w[k];
      if (x <= 0) return k;
    }
    return Object.keys(w)[0];
  }

  function sync() {
    const r = ring();
    if (r.rank === 1) LU.conditions.apply('champion', { severity: 1, src: 'body' });
    else if (LU.conditions.has('champion')) LU.conditions.remove('champion');
  }

  // 도전을 피하면 1위를 빼앗긴다
  LU.settle.on('body', (ctx) => {
    try {
      const r = st() && st().ring;
      if (!r || r.rank !== 1 || r.due == null) return;
      if (today() > r.due + RULE.defend.grace) {
        loseTitle('dodged');
        ctx.report('ring.report.stripped', null, 'warn');
      } else if (today() >= r.due) ctx.report('ring.report.due', { days: r.due + RULE.defend.grace - today() }, 'warn');
    } catch (e) {
      console.error('[LU] 싸움판 정산 실패', e);
    }
  });

  LU.actions.register({
    ids: ['ring'],
    requires: { [PLACE]: 'Bus Station Back Entrance' },
    available(passage, V, now) {
      if (passage !== PLACE || !LU.actions.decent(V) || V.statFreeze === true) return [];
      if (!inHours(now.hour)) return [];
      const r = ring();
      const why = blocked(V, now);
      const mine = myPower(V);
      const row = (arg, target) => {
        const a = { id: 'ring', arg, minutes: RULE.minutes, label: 'ring.' + arg, vars: { rank: target, pct: Math.round(odds(mine, rival(target)) * 100) } };
        if (why) a.disabled = why;
        return a;
      };
      const out = [];
      if (r.rank === 1) {
        if (r.due != null && today() >= r.due) out.push(row('defend', 1));
        else out.push({ label: 'ring.champNote', note: true, vars: { days: Math.max(0, (r.due || today()) - today()), n: r.defended } });
        return out;
      }
      out.push(row('next', Math.max(1, r.rank - 1)));
      if (r.rank - 1 > RULE.far) out.push(row('far', r.rank - RULE.far));
      return out;
    },
    run(id, arg, V) {
      if (id !== 'ring') return null;
      const r = fight(arg, V);
      if (!r) return null;
      const vars = { rank: r.rank, amount: LU.game.money(r.prize), pct: Math.round(r.odds * 100), hurt: r.hurt ? ' ' + LU.t('ring.hurt', { what: r.hurt }) : '' };
      let key;
      if (arg === 'defend') key = r.win ? 'ring.done.defended' : 'ring.done.lostTitle';
      else if (r.champ) key = 'ring.done.champion';
      else key = r.win ? 'ring.done.win' : 'ring.done.lose';
      return { key, vars };
    },
  });

  LU.panel.add({
    id: 'ring',
    icon: 'knife',
    order: 10.5, // 몸 다음
    html(V, esc) {
      const r = st() && st().ring;
      if (!r || !(r.wins + r.losses > 0)) return '';
      const li = (cls, a, b) => '<li><span class="lu-cond' + (cls ? ' ' + cls : '') + '">' + esc(a) + '</span>' + (b ? ' <span class="lu-muted">' + esc(b) + '</span>' : '') + '</li>';
      let h = '<h4>' + esc(LU.t('ring.title')) + '</h4><ul class="lu-conds">';
      h += li(r.rank === 1 ? 'gold' : '', r.rank > RULE.size ? LU.t('ring.panelUnranked') : LU.t('ring.panelRank', { rank: r.rank }), LU.t('ring.panelRecord', { w: r.wins, l: r.losses, best: Math.min(r.best, RULE.size) }));
      h += li('', LU.t('ring.panelPower', { p: Math.round(B.power(V)) }), r.rank === 1 ? LU.t('ring.panelDefended', { n: r.defended }) : '');
      return h + '</ul>';
    },
  });

  // 다른 시스템이 지금 낼 수 있는 힘을 묻는다. q = { V? } → q.power(몸 상태를 곱한 힘), q.base(힘)
  LU.events.on('body:power', (q) => {
    try {
      const V = q.V || State.variables;
      q.power = myPower(V);
      q.base = B.power(V);
    } catch (err) {
      console.error('[LU] 힘 묻기 실패', err);
    }
  });

  B.RING = RULE;
  B.ring = ring;
  B.rival = rival;
  B.fight = fight;
  B.fightOdds = (V, rank) => odds(myPower(V), rival(rank));
  B.fightRand = null;
})(globalThis.LU);
