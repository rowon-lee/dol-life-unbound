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
    // 게임 코드가 영어 틀로 만드는 문장(젖은 옷 등)
    var pt = patterns(t);
    if (pt !== null) return pt;
    // 한국어 문장 속에 남은 영어 이름만 바꾼다. 영어만 있는 글자는 낱말이 모두 사전에 있을 때만
    // ("lissome girl" → "나긋나긋한 소녀"). 영어 문장은 어순이 깨지므로 그대로 둔다.
    if (d.termRe) {
      var r = terms(t);
      // 이름 사이에 남은 영어 이음말: "mousy boy and slender boy" → "수수한 소년{과/와} 날씬한 소년"
      // (원본 formatList·묘사 위젯이 이어 붙인 것). 조사는 아래 2)에서 받침에 맞게 고른다.
      if (r !== t || HANGUL.test(t)) {
        var g = glue(r);
        if (HANGUL.test(t) || !LATIN.test(g)) return g;
      }
      if (HANGUL.test(t) || !LATIN.test(r)) return r;
    }
    return t;
  }

  function terms(t) {
    var d = loadDict();
    if (!d || !d.termRe) return t;
    d.termRe.lastIndex = 0;
    return t.replace(d.termRe, function (m, pre, w) {
      var v = d.termMap[w.toLowerCase()];
      return v === undefined ? m : pre + v;
    });
  }

  function glue(r) {
    return r
      .replace(/,?\s+and\s+(?=\S)/g, '{과/와} ')
      .replace(/,?\s+or\s+(?=\S)/g, ' 또는 ')
      .replace(/(^|\s)(?:your|the|an?)\s+(?=\S)/g, '$1');
  }

  // 영어 틀 문장. 값 자리는 사전 낱말로 바꾼다. 맞는 틀이 없으면 null.
  var WATER = { liquid: '액체', water: '물', semen: '정액', goo: '점액', nectar: '꿀물', slime: '슬라임' };
  function val(x) {
    var k = x.trim();
    var w = WATER[k.toLowerCase()];
    return w || glue(terms(k));
  }
  var PATTERNS = [
    [/^(\w[\w ]*?) soaks through your (.+?), exposing your (.+?)\.?$/, function (m) {
      return val(m[1]) + '{이/가} 당신의 ' + val(m[2]) + '에 스며들어 ' + val(m[3]) + '{이/가} 비친다.';
    }],
    [/^Your bodily fluids soak through your (.+?), exposing your (.+?)\.?$/, function (m) {
      return '체액이 당신의 ' + val(m[1]) + '에 스며들어 ' + val(m[2]) + '{이/가} 비친다.';
    }],
    [/^Your (.+?) (?:has|have) dried, concealing your (.+?)\.?$/, function (m) {
      return '당신의 ' + val(m[1]) + '{이/가} 말라서 ' + val(m[2]) + '{이/가} 다시 가려진다.';
    }],
    [/^Your (.+?) (?:is|are) (wet|drying out|damp|dry)\.?$/, function (m) {
      var how = { wet: '젖었다', 'drying out': '마르고 있다', damp: '축축하다', dry: '말랐다' }[m[2]];
      return '당신의 ' + val(m[1]) + '{이/가} ' + how + '.';
    }],
    [/^You feel (\d+) squids tease your (.+?), and other parts of your body\.?$/, function (m) {
      return '오징어 ' + m[1] + '마리가 당신의 ' + val(m[2]) + ' 등 몸 곳곳을 희롱한다.';
    }],
    // 밤사이·하루 메시지(원본 JS)
    [/^Despite everything, you have managed to remain a pure (.+?)\. The thought makes you happy\.?$/, function (m) {
      return '그 모든 일을 겪고도 당신은 순결한 ' + val(m[1]) + '{으로/로} 남았다. 그 생각을 하면 기분이 좋아진다.';
    }],
    [/^Your makeup is washed away(, revealing your natural beauty)?\.$/, function (m) {
      return m[1] ? '화장이 씻겨 나가고 타고난 얼굴이 드러난다.' : '화장이 씻겨 나간다.';
    }],
    [/^You feel more confident at (science|maths|english|history)\.$/, function (m) {
      return SUBJECT[m[1]] + '에 자신감이 붙는다.';
    }],
    [/^The (science|maths|english|history) curriculum has outpaced your understanding(, weakening your trait)?\.$/, function (m) {
      return SUBJECT[m[1]] + ' 진도를 따라가지 못하고 있다' + (m[2] ? '. 과목 등급이 떨어진다.' : '.');
    }],
    [/^Your (.+?) feel heavy and sensitive\.$/, function (m) {
      return '당신의 ' + val(m[1]) + '{이/가} 묵직하고 예민하다.';
    }],
    [/^Your (.+?) feel light\. They are no longer so sensitive\.$/, function (m) {
      return '당신의 ' + val(m[1]) + '{이/가} 가벼워졌다. 더는 그렇게 예민하지 않다.';
    }],
    [/^(A familiar uncertainty fills your being\. |Familiar whispers fill your ears\. )?Your Hypnotic (\w+) has faded\.$/, function (m) {
      var lead = m[1] ? (/uncertainty/.test(m[1]) ? '익숙한 불안이 온몸을 채운다. ' : '익숙한 속삭임이 귓속을 채운다. ') : '';
      return lead + '최면 효과(' + val(m[2]) + '){이/가} 풀렸다.';
    }],
    // 일지 날짜(원본 getFormattedDate: "Monday the 5th of September" 또는 "Monday, September 5th")
    [/^It is (.+?), (\d+)\.$/, function (m) {
      return '오늘은 ' + m[2] + '년 ' + kdate(m[1]) + '이다.';
    }, function (m) { return !!kdate(m[1]); }],
    [/^School term (starts|finishes) on (.+?)\.$/, function (m) {
      return '학기는 ' + kdate(m[2]) + '에 ' + (m[1] === 'starts' ? '시작한다.' : '끝난다.');
    }, function (m) { return !!kdate(m[2]); }],
    [/^School term has finished\. Next term starts on (.+?)\.$/, function (m) {
      return '학기가 끝났다. 다음 학기는 ' + kdate(m[1]) + '에 시작한다.';
    }, function (m) { return !!kdate(m[1]); }],
  ];
  var SUBJECT = { science: '과학', maths: '수학', english: '영어', history: '역사' };
  var MONTH = { January: 1, February: 2, March: 3, April: 4, May: 5, June: 6, July: 7, August: 8, September: 9, October: 10, November: 11, December: 12 };
  var WEEKDAY = { Monday: '월요일', Tuesday: '화요일', Wednesday: '수요일', Thursday: '목요일', Friday: '금요일', Saturday: '토요일', Sunday: '일요일' };
  // "Monday the 5th of September" / "the 5th of September" / "Monday, September 5th" / "September 5th" → "9월 5일 월요일"
  function kdate(t) {
    var m = t.match(/^(?:(\w+) )?the (\d+)(?:st|nd|rd|th) of (\w+)$/) || null, wd, d, mo;
    if (m) { wd = m[1]; d = m[2]; mo = m[3]; }
    else {
      m = t.match(/^(?:(\w+), )?(\w+) (\d+)(?:st|nd|rd|th)$/);
      if (!m) return '';
      wd = m[1]; mo = m[2]; d = m[3];
    }
    if (!MONTH[mo] || (wd && !WEEKDAY[wd])) return '';
    return MONTH[mo] + '월 ' + d + '일' + (wd ? ' ' + WEEKDAY[wd] : '');
  }
  function patterns(t) {
    var key = t.trim();
    for (var i = 0; i < PATTERNS.length; i++) {
      var m = key.match(PATTERNS[i][0]);
      if (m && (!PATTERNS[i][2] || PATTERNS[i][2](m))) {
        var lead = t.match(/^\s*/)[0];
        var trail = t.match(/\s*$/)[0];
        return lead + PATTERNS[i][1](m) + trail;
      }
    }
    return null;
  }

  // ---------- 2) 조사 ----------
  // 영어 틀 문장이 글자 조각 여럿으로 나뉜 경우(위젯 출력이 끼어든 <span>)는 조각을 합쳐서 틀에 맞춘다.
  function fixSplit(root) {
    if (!root.querySelectorAll || !loadDict()) return;
    var spans = root.querySelectorAll('span');
    for (var i = 0; i < spans.length; i++) {
      var el = spans[i];
      var kids = el.childNodes;
      if (kids.length < 2) continue;
      if (el.closest && el.closest('.error, .error-source')) continue;
      var onlyText = true;
      for (var k = 0; k < kids.length; k++) if (kids[k].nodeType !== 3) onlyText = false;
      if (!onlyText || !LATIN.test(el.textContent)) continue;
      var r = patterns(el.textContent);
      if (r !== null) el.textContent = r;
    }
  }

  function fix(root) {
    if (!root || !document.createTreeWalker) return;
    fixSplit(root);
    // 패시지 원본(tw-storydata)과 스크립트는 건너뛴다
    var w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: function (node) {
        if (node.nodeType === 3) return NodeFilter.FILTER_ACCEPT;
        var t = node.tagName;
        if (t === 'TW-STORYDATA' || t === 'SCRIPT' || t === 'STYLE' || t === 'TEXTAREA' || t === 'INPUT') return NodeFilter.FILTER_REJECT;
        // 오류 보고는 원문 그대로 둔다(신고할 때 코드가 읽혀야 한다)
        if (node.classList && (node.classList.contains('error') || node.classList.contains('error-source'))) return NodeFilter.FILTER_REJECT;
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
