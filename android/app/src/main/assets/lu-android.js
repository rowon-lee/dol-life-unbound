// 안드로이드 앱(android/) 안에서만 도는 작은 스크립트. 게임 페이지가 열리기 전에 들어간다.
// 게임의 "파일로 저장"은 FileSaver가 download 링크를 만들어 누르는 방식인데, WebView는 이걸 받지 못한다.
// 그래서 download 링크 누르기를 가로채 파일 내용을 앱(LUAndroid.save)에 넘기고, 앱이 다운로드 폴더에 쓴다.
(function (root) {
  'use strict';

  /** 바이트 → base64. 큰 저장 파일도 스택이 넘치지 않게 잘라서 바꾼다. */
  function toBase64(win, buf) {
    const bytes = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return win.btoa(s);
  }

  function install(win) {
    if (!win || win.__luAndroid || !win.LUAndroid) return false;
    win.__luAndroid = true;
    const bridge = win.LUAndroid;

    // blob 주소 → Blob. FileSaver가 40초 뒤 주소를 지워도 읽을 수 있게 최근 것 몇 개를 들고 있는다.
    const blobs = new Map();
    const make = win.URL.createObjectURL;
    win.URL.createObjectURL = function (obj) {
      const url = make.call(win.URL, obj);
      if (obj instanceof win.Blob) {
        blobs.set(url, obj);
        if (blobs.size > 8) blobs.delete(blobs.keys().next().value);
      }
      return url;
    };
    const blobOf = (href) => (blobs.has(href) ? Promise.resolve(blobs.get(href)) : win.fetch(href).then((r) => r.blob()));

    /** download 링크면 앱으로 넘기고 true */
    function grab(a) {
      if (!a || !a.getAttribute || a.getAttribute('download') === null) return false;
      const href = a.href || a.getAttribute('href') || '';
      if (!/^(blob|data):/.test(href)) return false;
      const name = a.getAttribute('download') || 'dol-save.txt';
      blobOf(href)
        .then((b) => b.arrayBuffer().then((buf) => bridge.save(name, b.type || 'application/octet-stream', toBase64(win, buf))))
        .catch((e) => bridge.fail(String((e && e.message) || e)));
      return true;
    }

    // 1) a.click()
    const A = win.HTMLAnchorElement.prototype;
    const click = A.click;
    A.click = function () {
      if (!grab(this)) return click.call(this);
    };
    // 2) 문서에 붙지 않은 링크에 click 이벤트 보내기(FileSaver 방식)
    const E = win.EventTarget.prototype;
    const dispatch = E.dispatchEvent;
    E.dispatchEvent = function (ev) {
      if (ev && ev.type === 'click' && this instanceof win.HTMLAnchorElement && grab(this)) return false;
      return dispatch.call(this, ev);
    };
    // 3) 화면에 있는 download 링크를 손가락으로 누름
    win.document.addEventListener(
      'click',
      (ev) => {
        const a = ev.target && ev.target.closest ? ev.target.closest('a[download]') : null;
        if (a && grab(a)) ev.preventDefault();
      },
      true
    );
    return true;
  }

  if (typeof module === 'object' && module && module.exports) module.exports = { install, toBase64 };
  else install(root);
})(typeof window !== 'undefined' ? window : globalThis);
