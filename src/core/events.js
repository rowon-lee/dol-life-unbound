/* 이벤트 버스. 시스템끼리는 서로를 직접 부르지 않고 이벤트로만 소통한다.
 * 구독은 저장되지 않는다(코드가 로드될 때마다 다시 등록). */
(function (LU) {
  'use strict';
  const handlers = {};
  LU.events = {
    on(name, fn) {
      (handlers[name] = handlers[name] || []).push(fn);
      return () => this.off(name, fn);
    },
    off(name, fn) {
      handlers[name] = (handlers[name] || []).filter((h) => h !== fn);
    },
    emit(name, payload) {
      for (const fn of handlers[name] || []) {
        try {
          fn(payload);
        } catch (e) {
          console.error('[LU] 이벤트 처리 실패', name, e);
        }
      }
    },
  };
})(globalThis.LU);
