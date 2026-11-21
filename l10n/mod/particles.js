/* DoL 한국어 번역 모드: 조사 고르기.
 * 번역문에는 이름처럼 게임 중에 정해지는 말 뒤에 {이/가}, {을/를} 같은 표시가 있다.
 * 화면에 나온 글자를 보고 앞 글자의 받침에 맞는 쪽으로 바꾼다. */
(function () {
  'use strict';
  var RE = /\{(이|을|은|과|으로|아|이랑|이나|이라|이었|이에요|이여)\/(가|를|는|와|로|야|랑|나|라|였|예요|여)\}/g;

  // 받침: 0 없음, 1 있음, 2 ㄹ받침
  function batchim(ch) {
    if (!ch) return 0;
    var c = ch.charCodeAt(0);
    if (c >= 0xac00 && c <= 0xd7a3) {
      var j = (c - 0xac00) % 28;
      return j === 0 ? 0 : j === 8 ? 2 : 1;
    }
    if (ch >= '0' && ch <= '9') return '0136781'.indexOf(ch) >= 0 ? (ch === '1' || ch === '7' || ch === '8' ? 2 : 1) : 0;
    var l = ch.toLowerCase();
    if (l === 'l') return 2;
    if ('mnbkpt'.indexOf(l) >= 0) return 1;
    return 0;
  }

  function pick(prev, a, b) {
    var k = batchim(prev);
    if (a === '으로') return k === 1 ? a : b; // ㄹ받침 뒤에는 '로'
    return k ? a : b;
  }

  function lastChar(s) {
    var m = s.match(/([^\s"'“”‘’()[\]{}.,!?…·~-])[\s"'“”‘’)\]]*$/);
    return m ? m[1] : '';
  }

  function fix(root) {
    if (!root || !document.createTreeWalker) return;
    // 패시지 원본(tw-storydata)과 스크립트는 건너뛴다
    var w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: function (node) {
        if (node.nodeType === 3) return NodeFilter.FILTER_ACCEPT;
        var t = node.tagName;
        if (t === 'TW-STORYDATA' || t === 'SCRIPT' || t === 'STYLE' || t === 'TEXTAREA') return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_SKIP;
      },
    });
    var prev = '';
    var n;
    while ((n = w.nextNode())) {
      var t = n.nodeValue;
      if (t.indexOf('{') >= 0 && RE.test(t)) {
        RE.lastIndex = 0;
        var out = '';
        var last = 0;
        var m;
        while ((m = RE.exec(t))) {
          var before = out + t.slice(last, m.index);
          var p = lastChar(before) || prev;
          out = before + pick(p, m[1], m[2]);
          last = m.index + m[0].length;
        }
        out += t.slice(last);
        n.nodeValue = out;
        t = out;
      }
      var lc = lastChar(t);
      if (lc) prev = lc;
    }
  }

  window.DolKo = window.DolKo || {};
  window.DolKo.fixParticles = fix;
  window.DolKo.pickParticle = pick;

  // 게임이 시작된 뒤 화면(body)의 변화를 모아서 고친다. 패시지 원본(tw-storydata)은 건너뛴다.
  var observing = false;
  function watch() {
    if (observing || typeof MutationObserver === 'undefined') return;
    var story = document.body;
    if (!story) return;
    observing = true;
    var queued = false;
    new MutationObserver(function () {
      if (queued) return;
      queued = true;
      // 한 번에 모아서 처리 (링크를 누르면 바뀌는 부분 <<replace>> 등)
      setTimeout(function () {
        queued = false;
        fix(story);
      }, 0);
    }).observe(story, { childList: true, subtree: true, characterData: true });
  }
  if (typeof jQuery !== 'undefined') {
    jQuery(document).on(':passagedisplay', function () {
      fix(document.body);
      watch();
    });
  }
})();
