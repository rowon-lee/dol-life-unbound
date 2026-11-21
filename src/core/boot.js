/* 시작점. 패시지가 끝날 때마다 시계를 돌리고 화면을 갱신한다.
 * 원본 DoL 파일은 고치지 않고 SugarCube의 :passageend 이벤트만 구독한다. */
(function (LU) {
  'use strict';
  if (typeof document === 'undefined') return;

  function checkGameVersion() {
    try {
      const actual =
        (typeof StartConfig !== 'undefined' && StartConfig && StartConfig.version) || null;
      if (actual && actual !== LU.TARGET_GAME_VERSION) {
        LU.gameVersion = actual; // 패널에서 현재 언어로 경고를 그린다
        console.warn('[LU] target DoL ' + LU.TARGET_GAME_VERSION + ', game ' + actual);
      }
    } catch (e) {
      /* 버전을 못 읽어도 모드는 계속 동작 */
    }
  }

  function onPassageEnd() {
    try {
      LU.state.ensure();
      const V = State.variables;
      const before = V.tiredness + ':' + V.stress;
      LU.clock.tick(V);
      LU.events.emit('passage:end', V); // 원본이 바꾼 값(목욕 등)을 시간이 안 흘러도 바로 반영
      // 원본 사이드바는 이 이벤트보다 먼저 그려진다. 모드가 피로·스트레스를 바꿨으면 다시 그린다
      if (before !== V.tiredness + ':' + V.stress && typeof UIBar !== 'undefined' && UIBar.update) UIBar.update();
      LU.ui.render();
    } catch (e) {
      console.error('[LU] 패시지 처리 실패', e);
    }
  }

  // 패시지 안에서 번역 문자열 쓰기: <<lu_t "survival.hunger">>
  if (typeof Macro !== 'undefined' && Macro.add && !Macro.has('lu_t')) {
    Macro.add('lu_t', {
      handler() {
        this.output.appendChild(document.createTextNode(LU.t(String(this.args[0] || ''))));
      },
    });
  }

  checkGameVersion();
  jQuery(document).on(':passageend', onPassageEnd);
  console.log('[LU] ' + LU.t('core.loaded', { version: LU.version }));
})(globalThis.LU);
