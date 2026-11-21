/* DoL 한국어 번역 모드: 화면 글자 고치기.
 * 1) 게임 코드(JS, 매크로 인자)가 만드는 영어 글자를 사전(ko/strings.json)으로 바꾼다.
 *    게임 변수는 건드리지 않고 화면에 나온 글자만 바꾸므로 게임 동작은 그대로다.
 *    - 글자 덩어리 전체가 사전에 있으면 통째로 (메뉴 버튼, 팁, 옷 이름)
 *    - 한국어 문장 속에 남은 영어 이름(옷, 가구 등)은 낱말 단위로
 * 2) 번역문에는 이름처럼 게임 중에 정해지는 말 뒤에 {이/가}, {을/를} 같은 표시가 있다.
 *    앞 글자의 받침에 맞는 쪽으로 고른다. 그래서 1)을 먼저 한다. */
(function () {
  'use strict';
  // {이/가} 같은 표시. 번역이 순서를 바꾸거나({와/과}) 다른 어미를 쓴 경우({이다/다})도 받는다.
  var RE = /\{([가-힣]{1,6})\/([가-힣]{1,6})\}/g;
  // 받침 있을 때 / 없을 때
  var PAIRS = [
    ['이', '가'], ['을', '를'], ['은', '는'], ['과', '와'], ['으로', '로'], ['아', '야'], ['이랑', '랑'],
    ['이나', '나'], ['이라', '라'], ['이었', '였'], ['이에요', '예요'], ['이여', '여'], ['으로서', '로서'], ['으로써', '로써'],
  ];
  var KNOWN = {};
  for (var q = 0; q < PAIRS.length; q++) KNOWN[PAIRS[q][0] + '/' + PAIRS[q][1]] = true;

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

  // 받침 있는 쪽이 앞에 오도록 맞춘다. 모르는 짝이면 null.
  function order(a, b) {
    if (KNOWN[a + '/' + b]) return [a, b];
    if (KNOWN[b + '/' + a]) return [b, a];
    if (a === '이' + b) return [a, b]; // {이다/다} {이라고/라고} {이야/야}
    if (b === '이' + a) return [b, a];
    if (a.slice(0, 2) === '이었' && b === '였' + a.slice(2)) return [a, b]; // {이었으면/였으면}
    if (b.slice(0, 2) === '이었' && a === '였' + b.slice(2)) return [b, a];
    if (a.slice(0, 2) === '으로' && b === a.slice(1)) return [a, b];
    return null;
  }

  function pick(prev, a, b) {
    if (a === b) return a;
    var o = order(a, b);
    if (!o) return a; // 알 수 없는 짝({에/에게} 등)은 앞쪽
    var k = batchim(prev);
    if (o[0].slice(0, 2) === '으로') return k === 1 ? o[0] : o[1]; // ㄹ받침 뒤에는 '로'
    return k ? o[0] : o[1];
  }

  function lastChar(s) {
    var m = s.match(/([^\s"'“”‘’()[\]{}.,!?…·~-])[\s"'“”‘’)\]]*$/);
    return m ? m[1] : '';
  }

  // ---------- 1) 사전 ----------
  var dict = null; // { exact: {en: ko}, lower: {en소문자: ko}, termRe: RegExp, termMap: {en소문자: ko} }
  function loadDict() {
    if (dict) return dict;
    var d = window.DolKo && window.DolKo.strings;
    if (!d) return null;
    var lower = {};
    for (var k in d.exact) {
      if (!Object.prototype.hasOwnProperty.call(d.exact, k)) continue;
      var lk = k.toLowerCase();
      // 대소문자만 다른 것이 여럿이면 null(바꾸지 않음) 우선
      if (!(lk in lower) || d.exact[k] === null) lower[lk] = d.exact[k];
    }
    var termMap = {};
    var parts = [];
    for (var i = 0; i < d.terms.length; i++) {
      termMap[d.terms[i][0].toLowerCase()] = d.terms[i][1];
      parts.push(d.terms[i][0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    }
    dict = {
      exact: d.exact,
      lower: lower,
      termMap: termMap,
      termRe: parts.length ? new RegExp('(^|[^A-Za-z])(' + parts.join('|') + ')(?![A-Za-z])', 'gi') : null,
    };
    return dict;
  }
  var LATIN = /[A-Za-z]{2}/;
  var HANGUL = /[\uac00-\ud7a3]/;
  function translateText(t) {
    if (!LATIN.test(t)) return t;
    var d = loadDict();
    if (!d) return t;
    var key = t.trim();
    var ko = d.exact[key];
    if (ko === undefined) ko = d.lower[key.toLowerCase()];
    if (ko === null) return t; // 사람이 '바꾸지 않음'으로 고친 글자
    if (ko !== undefined) {
      var lead = t.match(/^\s*/)[0];
      var trail = t.match(/\s*$/)[0];
      return lead + ko + trail;
    }
    // 한국어 문장 속에 남은 영어 이름만 바꾼다. 영어만 있는 글자는 낱말이 모두 사전에 있을 때만
    // ("lissome girl" → "나긋나긋한 소녀"). 영어 문장은 어순이 깨지므로 그대로 둔다.
    if (d.termRe) {
      d.termRe.lastIndex = 0;
      var r = t.replace(d.termRe, function (m, pre, w) {
        var v = d.termMap[w.toLowerCase()];
        return v === undefined ? m : pre + v;
      });
      if (HANGUL.test(t) || !LATIN.test(r)) return r;
    }
    return t;
  }

  // ---------- 2) 조사 ----------
  function fix(root) {
    if (!root || !document.createTreeWalker) return;
    // 패시지 원본(tw-storydata)과 스크립트는 건너뛴다
    var w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: function (node) {
        if (node.nodeType === 3) return NodeFilter.FILTER_ACCEPT;
        var t = node.tagName;
        if (t === 'TW-STORYDATA' || t === 'SCRIPT' || t === 'STYLE' || t === 'TEXTAREA' || t === 'INPUT') return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_SKIP;
      },
    });
    var prev = '';
    var n;
    while ((n = w.nextNode())) {
      var t = n.nodeValue;
      var tt = translateText(t);
      if (tt !== t) {
        n.nodeValue = tt;
        t = tt;
      }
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
  window.DolKo.translateText = translateText;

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
