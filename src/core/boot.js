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
        LU.versionWarning = LU.t('core.gameVersionMismatch', { target: LU.TARGET_GAME_VERSION, actual });
        console.warn('[LU]', LU.versionWarning);
      }
    } catch (e) {
      /* 버전을 못 읽어도 모드는 계속 동작 */
    }
  }

  function onPassageEnd() {
    try {
      LU.state.ensure();
      LU.clock.tick(State.variables);
      LU.ui.render();
    } catch (e) {
      console.error('[LU] 패시지 처리 실패', e);
    }
  }

  // 패시지 안에서 번역 문자열 쓰기: <<lu_t "survival.satiety">>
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
