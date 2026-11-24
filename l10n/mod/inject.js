/* DoL 한국어 번역 모드: 패시지 본문 바꾸기.
 * ModLoader가 모드들을 합치기 직전(beforePatchModToGame)에 원본 패시지 본문을 번역본으로 바꾼다.
 * 그래서 시작 패시지의 pid 같은 속성은 그대로이고, 다른 모드의 패치는 번역본 위에 적용된다. */
(function () {
  'use strict';
  var NAME = 'DoL-KO';
  var mu = window.modUtils;
  if (!mu || !mu.getAddonPluginManager) {
    console.error('[DoL-KO] ModLoader를 찾지 못했어요');
    return;
  }
  mu.getAddonPluginManager().registerAddonPlugin(NAME, 'DoLKoPassages', {
    beforePatchModToGame: async function () {
      var t0 = Date.now();
      var mz = mu.getModZip(NAME);
      var zip = mz && mz.zip && mz.zip.file ? mz.zip : mz;
      var f = zip && zip.file && zip.file('ko/passages.json');
      if (!f) {
        console.error('[DoL-KO] ko/passages.json 이 모드 zip에 없어요');
        return;
      }
      var data = JSON.parse(await f.async('string'));
      var root = document.getElementsByTagName('tw-storydata')[0];
      var nodes = root ? root.getElementsByTagName('tw-passagedata') : [];
      var n = 0;
      for (var i = 0; i < nodes.length; i++) {
        var name = nodes[i].getAttribute('name');
        if (Object.prototype.hasOwnProperty.call(data, name)) {
          nodes[i].textContent = data[name];
          n++;
        }
      }
      // 게임 JS가 만드는 문장(자위 장면 등): 원본 user script의 코드 조각을 번역본으로 바꾼다.
      // 원본 버전이 달라 찾는 조각이 정확히 한 번 나오지 않으면 그 조각은 건너뛴다.
      var jf = zip.file('ko/script.json');
      var nj = 0;
      var sn = root && root.querySelector('script#twine-user-script, script[role="script"]');
      if (jf && sn) {
        var edits = JSON.parse(await jf.async('string'));
        var code = sn.textContent;
        for (var e = 0; e < edits.length; e++) {
          var at = code.indexOf(edits[e][0]);
          if (at < 0 || code.indexOf(edits[e][0], at + 1) >= 0) continue;
          code = code.slice(0, at) + edits[e][1] + code.slice(at + edits[e][0].length);
          nj++;
        }
        sn.textContent = code;
      }
      if (window.modSC2DataManager && window.modSC2DataManager.flushAfterPatchCache) window.modSC2DataManager.flushAfterPatchCache();
      // 게임 코드가 만드는 화면 글자 사전 (ko/screen.js가 씀)
      var sf = zip.file('ko/strings.json');
      var ns = 0;
      if (sf) {
        window.DolKo = window.DolKo || {};
        window.DolKo.strings = JSON.parse(await sf.async('string'));
        ns = Object.keys(window.DolKo.strings.exact).length;
      }
      var msg = '[DoL-KO] 번역된 패시지 ' + n + '개, 화면 글자 ' + ns + '개, 스크립트 조각 ' + nj + '개 적용 (' + (Date.now() - t0) + 'ms)';
      console.log(msg);
      try {
        mu.getLogger().log(msg);
      } catch (e) {}
    },
  });
})();
