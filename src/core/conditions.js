/* 상태(Condition)와 보정치(Modifier).
 * 부상, 질병, 중독, 굶주림, 실업까지 전부 같은 형태의 상태로 표현한다.
 *   정의: LU.conditions.define({ id, effects: [{ stat, mul?, add? }], decay? })
 *   인스턴스(저장됨): { id, part?, severity(0~1), since(분), until?(분), src?, label?(화면 이름 키), care?(몸: 치료 상태) }
 * 보정치는 저장하지 않고, 활성 상태에서 매번 계산한다. 그래서 세이브가 작고
 * "왜 이 수치인지"를 출처와 함께 보여줄 수 있다. */
(function (LU) {
  'use strict';
  const defs = {};

  function list() {
    return LU.state.root().conds;
  }

  LU.conditions = {
    define(def) {
      if (!def || !def.id) throw new Error('condition id가 필요합니다');
      defs[def.id] = Object.assign({ effects: [] }, def);
    },
    def(id) {
      return defs[id];
    },
    /** 정의된 상태 id 전부(시험·점검용) */
    ids() {
      return Object.keys(defs);
    },
    all() {
      return list();
    },
    has(id, part) {
      return list().some((c) => c.id === id && (part == null || c.part === part));
    },
    get(id, part) {
      return list().find((c) => c.id === id && (part == null || c.part === part));
    },
    /** 같은 id(+부위)가 있으면 심각도를 갱신, 없으면 추가 */
    apply(id, opts) {
      if (!defs[id]) throw new Error('정의되지 않은 condition: ' + id);
      opts = opts || {};
      const now = LU.clock ? LU.clock.now() : 0;
      let c = this.get(id, opts.part);
      const isNew = !c;
      if (isNew) {
        c = { id, severity: 0, since: now };
        if (opts.part != null) c.part = opts.part;
        list().push(c);
      }
      c.severity = clamp01(opts.severity != null ? opts.severity : c.severity || 1);
      if (opts.until != null) c.until = opts.until;
      if (opts.src != null) c.src = opts.src;
      if (isNew) LU.events.emit('condition:added', c);
      return c;
    },
    remove(id, part) {
      const arr = list();
      for (let i = arr.length - 1; i >= 0; i--) {
        const c = arr[i];
        if (c.id === id && (part == null || c.part === part)) {
          arr.splice(i, 1);
          LU.events.emit('condition:removed', c);
        }
      }
    },
    /** 만료된 상태 정리 (정산 때 호출) */
    expire(now) {
      const arr = list();
      for (let i = arr.length - 1; i >= 0; i--) {
        if (arr[i].until != null && arr[i].until <= now) {
          const c = arr.splice(i, 1)[0];
          LU.events.emit('condition:removed', c);
        }
      }
    },
  };

  /** 어떤 수치에 걸린 보정치 목록: [{ src, mul, add }] */
  function modifiersFor(stat) {
    const out = [];
    for (const c of list()) {
      const d = defs[c.id];
      if (!d) continue;
      for (const e of d.effects) {
        if (e.stat !== stat) continue;
        // 심각도에 비례: mul 0.6 이고 severity 0.5 → 0.8
        const s = c.severity == null ? 1 : c.severity;
        out.push({
          src: c.id + (c.part ? ':' + c.part : ''),
          label: c.label || null, // 화면에 보일 이름 키(없으면 cond.<id>). 진단 전의 병은 증상 이름
          mul: e.mul != null ? 1 + (e.mul - 1) * s : 1,
          add: e.add != null ? e.add * s : 0,
        });
      }
    }
    return out;
  }

  LU.mod = {
    list: modifiersFor,
    /** 기본값에 보정치를 적용: 덧셈 먼저, 곱셈 나중 */
    value(stat, base) {
      let add = 0;
      let mul = 1;
      for (const m of modifiersFor(stat)) {
        add += m.add;
        mul *= m.mul;
      }
      return (base + add) * mul;
    },
  };

  function clamp01(x) {
    return Math.max(0, Math.min(1, Number(x) || 0));
  }
})(globalThis.LU);
