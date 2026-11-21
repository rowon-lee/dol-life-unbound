/* 시드 난수 (mulberry32). 상태를 V.lu.core.rng에 저장해서
 * 불러오기로 결과를 다시 뽑을 수 없게 하고, 버그를 재현할 수 있게 한다. */
(function (LU) {
  'use strict';
  function next(core) {
    let t = (core.rng = (core.rng + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  LU.rng = {
    /** 0 이상 1 미만 */
    random() {
      return next(LU.state.core());
    },
    /** min 이상 max 이하 정수 */
    int(min, max) {
      return min + Math.floor(this.random() * (max - min + 1));
    },
    chance(p) {
      return this.random() < p;
    },
    _next: next,
  };
})(globalThis.LU);
