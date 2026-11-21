/* Life Unbound — 전역 네임스페이스.
 * 모든 모드 코드는 window.LU 아래에만 붙는다. 원본 DoL 전역은 건드리지 않는다.
 * 브라우저(게임)와 Node(테스트) 양쪽에서 로드되므로 DOM에 직접 의존하지 않는다. */
(function (root) {
  'use strict';
  const LU = root.LU || {};
  LU.version = '0.0.1';
  LU.TARGET_GAME_VERSION = '0.5.12.13';
  LU.data = LU.data || {}; // 정의 데이터(아이템, 상태 종류 등). 저장되지 않는다.
  LU.systems = LU.systems || {}; // 등록된 시스템
  LU.log = function (...args) {
    if (LU.debug) console.log('[LU]', ...args);
  };
  LU.debug = false;

  /* 시스템 등록: { id, init(state), onTick(minutes, ctx), migrate?(state, from) }
   * init은 V.lu.sys[id]가 없을 때 초기값을 돌려준다. */
  LU.registerSystem = function (def) {
    if (!def || !def.id) throw new Error('LU.registerSystem: id가 필요합니다');
    if (LU.systems[def.id]) throw new Error('LU.registerSystem: 중복 id ' + def.id);
    LU.systems[def.id] = def;
    return def;
  };

  root.LU = LU;
})(typeof window !== 'undefined' ? window : globalThis);
