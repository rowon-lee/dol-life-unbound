// 게임 코드가 만드는 화면 글자(런타임 문자열) 모으기와 번역 요청.
// 패시지 본문 번역(twee.mjs)은 코드 밖의 글만 다룬다. 사이드바 메뉴, 옷·가구 이름, 팁처럼
// JS(user script)나 매크로 인자 안의 문자열로 만들어지는 글자는 여기서 모아 따로 번역하고,
// 게임 안에서는 화면에 나온 글자만 바꾼다(mod/screen.js). 게임 변수와 로직은 그대로다.
import { sha } from './game.mjs';

const LIT = /"((?:\\.|[^"\\\n])*)"|'((?:\\.|[^'\\\n])*)'|`((?:\\.|[^`\\])*)`/g;

/** 화면 글자일 수 있는 문자열인가 (넉넉하게 고르고, 아닌 것은 모델이 skip으로 표시) */
export function maybeText(s) {
  if (!/[A-Za-z]{2}/.test(s) || s.length > 400) return false;
  if (/\$|\$\{|<<|>>|[<>{}=;\\]|=>|function|\bpx\b|https?:|\.(png|gif|jpe?g|js|css|svg|webp|mp3|ogg)\b/.test(s)) return false;
  // 공백 없는 식별자 모양(snake_case, camelCase, 경로, 숫자 섞임)
  if (!/\s/.test(s.trim()) && /[_.\/#:\[\]]|\d|[a-z][A-Z]/.test(s)) return false;
  // 소문자로만 된 긴 한 단어는 대개 변수 이름 (analchastity 등). 짧은 낱말(white, chair)은 남긴다.
  if (/^[a-z]+$/.test(s) && s.length > 12) return false;
  if (/^[a-z]+(-[a-z]+)+$/.test(s)) return false; // css 클래스 (text-align-center)
  if (/^[a-z-]+( [a-z0-9-]+)+$/.test(s) && /-/.test(s)) return false; // "gold m-0" 같은 클래스 목록
  return true;
}

/**
 * user script와 패시지 코드 조각에서 문자열 모으기.
 * 반환: [{ s, src }] (src = 'js' 또는 처음 나온 패시지 이름), 출처별로 묶인 순서
 */
export function collectStrings(game, index) {
  const seen = new Map();
  const add = (s, src) => {
    if (maybeText(s) && !seen.has(s)) seen.set(s, src);
  };
  for (const m of game.userScript.matchAll(LIT)) {
    const lit = m[1] ?? m[2] ?? m[3];
    add(lit, 'js');
    // HTML이 든 JS 문자열("<span class='green'>It's warm.</span>")은 화면에서 태그 사이 글자가 따로 나온다
    if (/<[A-Za-z\/]/.test(lit) && !/\$\{|<</.test(lit)) for (const seg of htmlSegments(lit)) add(seg, 'js');
  }
  for (const p of index.passages) {
    for (const pc of p.pieces) {
      if (pc.t !== 'code') continue;
      for (const m of pc.s.matchAll(LIT)) add(m[1] ?? m[2] ?? m[3], p.name);
      // 따옴표 없는 버튼 글자: <<button CHARACTERISTICS>>
      const b = pc.s.match(/^<<(?:button|link)\s+([A-Za-z][A-Za-z' ]*?)\s*>>$/);
      if (b) add(b[1], p.name);
    }
  }
  return [...seen.entries()].map(([s, src]) => ({ s, src }));
}

/** HTML 문자열에서 태그 사이 글자 조각 (앞뒤 공백 제거, 두 낱말 이상) */
export function htmlSegments(lit) {
  return lit
    .replace(/\\(["'])/g, '$1')
    .split(/<[^>]*>/)
    .map((x) => x.trim())
    .filter((x) => /[A-Za-z]{2,}\s+[A-Za-z]{2,}/.test(x) && !/[<>{}=;\\]/.test(x));
}

export const stringKey = (s) => sha('S\u0000' + s);

export const STRINGS_SYSTEM = `You are localizing the text-based adult game "Degrees of Lewdity" into Korean. All characters are adults (18+); translate faithfully without censoring.

You get string literals taken from the game's JavaScript and macro code. Some are text the player sees (menu buttons, labels, item and clothing names, colours, descriptions, tips, messages); many are internal values (variable names, ids, CSS classes, tags, keys, debug or error messages for developers) that the player never sees.

For each string return:
- kind: "ui" (button, menu, heading, short label), "term" (a noun phrase that can appear inside a sentence: item, clothing, furniture, body part, colour, place, NPC title or description), "text" (a full sentence or message shown to the player), or "skip" (internal value, code, developer message, or not shown to the player; also anything you are unsure is visible).
- ko: the Korean translation, or "" for skip.

Rules:
- Translate the exact string only. Keep leading/trailing spaces, numbers, punctuation and symbols like £ as they are.
- ui: short and natural (CHARACTERISTICS → "특성", SAVES → "저장", Next → "다음"). Keep all-caps English menus as normal Korean words.
- term: a plain Korean noun phrase without particles (white sundress → "하얀 선드레스", basic desk → "기본 책상"). Colours alone as adjectives in noun form (white → "하얀색").
- text: narration in 해라체 (~한다), player is "you" (omit or "당신"); tips and system messages may be plain.
- Use the glossary when a name appears in it.
- Never write code, HTML, << >>, $variables or braces.

Return JSON: {"t":[{"i":<number>,"kind":"ui|term|text|skip","ko":"..."}]} with one entry for every input string, in order.`;

export const STRINGS_SCHEMA = {
  type: 'object',
  properties: {
    t: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          i: { type: 'integer' },
          kind: { type: 'string', enum: ['ui', 'term', 'text', 'skip'] },
          ko: { type: 'string' },
        },
        required: ['i', 'kind', 'ko'],
        additionalProperties: false,
      },
    },
  },
  required: ['t'],
  additionalProperties: false,
};

export const RETRY_NOTE = `Second look: the strings below were marked "skip" before, but many of them are shown to players: clothing, colour, hair, furniture, body-part, place, animal, food or item names, adjectives used in descriptions, and short labels. Translate those. Use "skip" only for clear internal values: words glued together without spaces (actioncarry, plainpanties), variable or key names, event or passage names used as ids, CSS/HTML words, and developer or debug text.

`;

/** 예전에 skip으로 표시된 것 중 화면 글자일 수 있는 것 (다시 보내기) */
export function retrySkipList(strings, passageNames) {
  const out = [];
  for (const [en, [, kind]] of Object.entries(strings)) {
    if (kind !== 'skip' || passageNames.has(en)) continue;
    if (!/^[A-Za-z][A-Za-z '\-]*[A-Za-z]$/.test(en) || en.split(' ').length > 4 || /[a-z][A-Z]/.test(en)) continue;
    if (/^[A-Z][a-z]+( [A-Z][a-z']+)+$/.test(en)) continue; // 이벤트 이름 모양 (Bully Strip Flaunt)
    out.push({ s: en, src: 'js' });
  }
  return out;
}

/** 요청 묶기: 출처가 같은 문자열끼리, 요청당 약 maxChars 글자 */
export function stringsRequests(list, { done = new Set(), maxChars = 4000, glossary = [], note = '' } = {}) {
  const todo = list.filter((x) => !done.has(stringKey(x.s)));
  const reqs = [];
  let cur = [];
  let size = 0;
  const flush = () => {
    if (!cur.length) return;
    let body = note;
    const terms = glossary.filter((g) => cur.some((x) => x.s.includes(g.en)));
    if (terms.length) body += 'Glossary:\n' + terms.map((g) => `${g.en} = ${g.ko}`).join('\n') + '\n\n';
    let src = null;
    cur.forEach((x, n) => {
      if (x.src !== src) {
        src = x.src;
        body += `### From ${src === 'js' ? 'game JavaScript' : `passage code: ${src}`}\n`;
      }
      body += `[${n + 1}] ${JSON.stringify(x.s)}\n`;
    });
    const items = cur.map((x, n) => [n + 1, x.s]);
    reqs.push({ cid: 's' + sha(note + cur.map((x) => x.s).join('\u0000'), 20), body, items, chars: size });
    cur = [];
    size = 0;
  };
  for (const x of todo) {
    if (size + x.s.length > maxChars || cur.length >= 150) flush();
    cur.push(x);
    size += x.s.length + 8;
  }
  flush();
  return reqs;
}

/** 번역 검사: 문제 있으면 이유, 괜찮으면 null */
export function checkString(en, ko, kind) {
  if (kind === 'skip') return null;
  if (!ko || !ko.trim()) return 'empty';
  if (/<<|>>|\[\[|\]\]|\$[A-Za-z_]|[<>{}]/.test(ko)) return 'code-in-text';
  return null;
}

/**
 * 게임 안에서 쓸 사전: { exact: {en: ko}, terms: [[en, ko], …] (긴 것부터) }
 * terms는 한국어 문장 속에 남은 영어 이름(옷, 가구 등)을 바꾸는 데 쓴다.
 */
export function runtimeDict(strings, overrides = {}) {
  strings = { ...strings, ...overrides };
  const exact = {};
  const terms = [];
  // 한국어 문장 속 낱말 바꾸기에서 뺄 흔한 영어 낱말 (영어 이름의 일부일 때 오역 방지)
  const STOP = new Set(('the and you your for with not are was were his her him hers she they them their it its one all off on in out up down yes no none some any ' +
    'can could will would should may might must has have had but nor yet too very more most less long new old under over into onto from than then ' +
    'this that these those what when where who why how here there just only also back away again still even ever never now soon').split(' '));
  for (const [en, v] of Object.entries(strings)) {
    const [ko, kind] = v;
    if (kind === 'skip' || !ko || en.startsWith('_')) continue;
    const key = en.trim();
    if (!key) continue;
    exact[key] = ko.trim();
    if ((kind === 'term' || kind === 'ui') && key.length >= 3 && !STOP.has(key.toLowerCase()) && /^[A-Za-z][A-Za-z '\-]*[A-Za-z]$/.test(key)) {
      terms.push([key, ko.trim()]);
    }
  }
  // 사람이 skip으로 고친 것은 null로 남겨서 대소문자 무시 찾기로도 바뀌지 않게 한다
  for (const [en, v] of Object.entries(overrides)) if (v[1] === 'skip' && !en.startsWith('_')) exact[en.trim()] = null;
  terms.sort((a, b) => b[0].length - a[0].length || (a[0] < b[0] ? -1 : 1));
  return { exact, terms };
}
