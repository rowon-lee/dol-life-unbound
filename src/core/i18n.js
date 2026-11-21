/* 번역. 짧은 문자열은 키로 쓴다: LU.t('survival.hunger')
 * 문자열 표는 빌드 때 src/i18n/*.json 에서 i18n/strings.js 로 만들어진다.
 * 한국어에 키가 없으면 영어로, 영어에도 없으면 키 자체를 보여준다. */
(function (LU) {
  'use strict';
  const tables = {};
  const FALLBACK = 'en'; // 키가 없을 때 쓰는 언어
  const DEFAULT = 'ko'; // 처음 보여줄 언어

  function lang() {
    try {
      return (LU.state && LU.state.core().lang) || DEFAULT;
    } catch (e) {
      return DEFAULT;
    }
  }

  // 받침 유무로 조사 선택: LU.josa('사과', '을/를') → '사과를'
  function hasBatchim(word) {
    const ch = String(word).trim().slice(-1);
    const code = ch.charCodeAt(0);
    if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 !== 0;
    return /[013678lmnr]$/i.test(ch); // 숫자·영문은 대략적인 읽기 기준
  }
  function josa(word, pair) {
    const [withB, withoutB] = pair.split('/');
    return word + (hasBatchim(word) ? withB : withoutB);
  }

  function format(str, vars) {
    if (!vars) return str;
    // {name} 치환, {name|을/를} 은 조사 붙이기
    return str.replace(/\{(\w+)(?:\|([^}]+))?\}/g, (m, k, p) => {
      if (!(k in vars)) return m;
      return p ? josa(String(vars[k]), p) : String(vars[k]);
    });
  }

  LU.i18n = {
    register(code, table) {
      tables[code] = Object.assign(tables[code] || {}, table);
    },
    has(key, code) {
      return !!(tables[code || lang()] || {})[key];
    },
    languages() {
      return Object.keys(tables);
    },
    lang,
  };
  LU.t = function (key, vars) {
    const cur = tables[lang()] || {};
    const str = cur[key] != null ? cur[key] : (tables[FALLBACK] || {})[key];
    return format(str != null ? str : key, vars);
  };
  LU.josa = josa;
})(globalThis.LU);
