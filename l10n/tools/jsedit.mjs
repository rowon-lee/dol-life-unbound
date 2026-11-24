// 게임 JS가 만드는 문장 번역: 원본 user script에서 영어 문장 조각이 든 부분(자위 장면 effects.js 등)을
// 묶음으로 보내 "찾기 → 바꾸기" 코드 조각을 받는다. 받은 조각은 코드 모양이 그대로인지(문자열 밖 낱말·숫자·기호,
// 문자열 속 태그·매크로, CSS 색 이름) 검사해서 통과한 것만 ko/script.json에 넣는다.
// 게임에서는 mod/inject.js가 원본 스크립트에 그대로 바꿔 넣는다.
import { sha } from './game.mjs';
import { MODELS, usageCost } from './plan.mjs';

// ---------- 낱말 나누기 ----------
/**
 * 아주 작은 JS 토큰 나누기. 반환: [{ t: 'str'|'tpl'|'id'|'num'|'punc', v, code? }]
 * 템플릿 문자열의 ${…} 안 코드는 code(토큰 배열)로 함께 준다. 주석·공백은 버린다.
 */
export function jsTokens(src) {
  const out = [];
  let i = 0;
  const n = src.length;
  const prevSig = () => out[out.length - 1];
  while (i < n) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const e = src.indexOf('*/', i + 2);
      i = e < 0 ? n : e + 2;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && src[j] !== c) j += src[j] === '\\' ? 2 : 1;
      out.push({ t: 'str', v: src.slice(i + 1, j) });
      i = j + 1;
      continue;
    }
    if (c === '`') {
      let j = i + 1;
      let text = '';
      const code = [];
      while (j < n && src[j] !== '`') {
        if (src[j] === '\\') {
          text += src.slice(j, j + 2);
          j += 2;
        } else if (src[j] === '$' && src[j + 1] === '{') {
          let depth = 1;
          let k = j + 2;
          while (k < n && depth) {
            if (src[k] === '{') depth++;
            else if (src[k] === '}') depth--;
            else if (src[k] === '"' || src[k] === "'" || src[k] === '`') {
              const q = src[k];
              k++;
              while (k < n && src[k] !== q) k += src[k] === '\\' ? 2 : 1;
            }
            k++;
          }
          code.push(...jsTokens(src.slice(j + 2, k - 1)));
          text += '\u0000';
          j = k;
        } else text += src[j++];
      }
      out.push({ t: 'tpl', v: text, code });
      i = j + 1;
      continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i + 1;
      while (j < n && /[\w$]/.test(src[j])) j++;
      out.push({ t: 'id', v: src.slice(i, j) });
      i = j;
      continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      let j = i + 1;
      while (j < n && /[\w.]/.test(src[j])) j++;
      out.push({ t: 'num', v: src.slice(i, j) });
      i = j;
      continue;
    }
    if (c === '/') {
      // 정규식 글자(앞이 값이 아니면)
      const p = prevSig();
      const isValue = p && (p.t === 'id' || p.t === 'num' || p.t === 'str' || p.t === 'tpl' || (p.t === 'punc' && /^[)\]}]$/.test(p.v)));
      if (!isValue) {
        let j = i + 1;
        let cls = false;
        while (j < n && (cls || src[j] !== '/')) {
          if (src[j] === '\\') j++;
          else if (src[j] === '[') cls = true;
          else if (src[j] === ']') cls = false;
          j++;
        }
        j++;
        while (j < n && /[a-z]/.test(src[j])) j++;
        out.push({ t: 'num', v: src.slice(i, j) });
        i = j;
        continue;
      }
    }
    const three = src.slice(i, i + 3);
    const two = src.slice(i, i + 2);
    const op = ['===', '!==', '**=', '...', '>>>', '&&=', '||=', '??='].includes(three)
      ? three
      : ['==', '!=', '<=', '>=', '&&', '||', '??', '?.', '=>', '++', '--', '+=', '-=', '*=', '/='].includes(two)
        ? two
        : c;
    out.push({ t: 'punc', v: op });
    i += op.length;
  }
  return out;
}

const flat = (toks) => toks.flatMap((x) => (x.t === 'tpl' ? [x, ...flat(x.code)] : [x]));
const TAG_RE = /<<[^>]*>>|<\/?[A-Za-z][^<>]*>/g;

/** 코드 모양: 문자열 밖 토큰(+, 괄호, 쉼표는 순서를 바꿀 수 있어 뺌)과 문자열 속 태그·매크로, 보호할 낱말 */
export function codeShape(src, protect = new Set()) {
  const toks = flat(jsTokens(src));
  const code = [];
  const tags = [];
  const kept = [];
  for (const x of toks) {
    if (x.t === 'str' || x.t === 'tpl') {
      tags.push(...(x.v.match(TAG_RE) || []));
      if (x.t === 'str' && protect.has(x.v)) kept.push(x.v);
      if (x.t === 'tpl') code.push('`'); // 템플릿 문자열은 템플릿으로 남긴다
    } else if (!(x.t === 'punc' && /^[+(),]$/.test(x.v))) code.push(x.t + ':' + x.v);
  }
  const sort = (a) => a.slice().sort().join('\u0001');
  return { code: sort(code), tags: sort(tags), kept: sort(kept) };
}

const stringsOf = (src) => flat(jsTokens(src)).filter((x) => x.t === 'str' || x.t === 'tpl').map((x) => x.v.replace(TAG_RE, ' '));

/**
 * 바꾸기 조각 하나 검사. 통과하면 null, 아니면 이유.
 * - 찾기 조각이 묶음 안에 정확히 한 번 있고, 영어 문장이 든 문자열이 있어야 한다.
 * - 문자열 밖 코드(낱말·숫자·연산자), 문자열 속 태그·매크로, CSS 색 이름 같은 보호 낱말이 그대로여야 한다.
 */
export function checkEdit(chunk, find, rep, protect) {
  if (typeof find !== 'string' || typeof rep !== 'string' || !find) return 'empty';
  const at = chunk.indexOf(find);
  if (at < 0) return 'not-found';
  if (chunk.indexOf(find, at + 1) >= 0) return 'not-unique';
  if (find === rep) return 'same';
  if (!stringsOf(find).some((s) => !protect.has(s) && /[A-Za-z]{2,}/.test(s) && /[\s.,!?]/.test(s))) return 'no-english';
  let a, b;
  try {
    a = codeShape(find, protect);
    b = codeShape(rep, protect);
  } catch {
    return 'tokenize';
  }
  if (a.code !== b.code) return 'code-changed';
  if (a.tags !== b.tags) return 'tags-changed';
  if (a.kept !== b.kept) return 'protected-changed';
  return null;
}

/** 묶음에 조각을 차례로 적용(겹치거나 못 찾으면 그 조각은 버림) → { text, ok: [[찾기, 바꾸기]], fail: [[찾기, 이유]] } */
export function applyEdits(chunk, edits, protect) {
  let text = chunk;
  const ok = [];
  const fail = [];
  for (const [find, rep] of edits) {
    const why = checkEdit(text, find, rep, protect);
    if (why) {
      fail.push([find, why]);
      continue;
    }
    text = text.replace(find, () => rep);
    ok.push([find, rep]);
  }
  return { text, ok, fail };
}

// ---------- 묶음 만들기 ----------
/** user script → 파일별 { name, start, text } */
export function scriptFiles(code) {
  const marks = [...code.matchAll(/\/\* twine-user-script #\d+: "([^"]+)" \*\//g)];
  return marks.map((m, k) => {
    const start = m.index;
    const end = k + 1 < marks.length ? marks[k + 1].index : code.length;
    return { name: m[1].replace(/\\\\/g, '/'), start, text: code.slice(start, end) };
  });
}

/** 화면에 나오는 영어 문장 조각이 남아 있는지(이미 화면 글자 사전에 통째로 있는 문장은 뺌) */
// 화면에 글을 내는 호출의 문자열 인자. wide면 동작 이름·설명(text: "…", result.text = `…`)과 return "…"도 본다.
const CALL_RE = /(?:sWikifier|wikifier|Wikifier\.wikifyEval|element|span|otherElement|fragment\.append)\(\s*(?:"[a-z]+",\s*)?([`"'])((?:(?!\1)[^\\]|\\.)*?)\1/g;
const WIDE_RE = /(?:(?:sWikifier|wikifier|Wikifier\.wikifyEval|element|span|otherElement|fragment\.append)\(\s*(?:"[a-z]+",\s*)?|\btext\s*:\s*|\.text\s*\+?=\s*|\breturn\s+)([`"'])((?:(?!\1)[^\\]|\\.)*?)\1/g;
export function englishPieces(text, known = new Set(), wide = false) {
  const out = [];
  const re = wide ? WIDE_RE : CALL_RE;
  re.lastIndex = 0;
  for (const m of text.matchAll(re)) {
    for (const part of m[2].split(/<<[^>]*>>|<[^>]*>|\$\{[^}]*\}/)) {
      const x = part.trim();
      if (/[A-Za-z]{2,}\s+[A-Za-z]{2,}/.test(x) && !known.has(x.toLowerCase())) out.push(x);
    }
  }
  return out;
}

/**
 * 보낼 묶음: 고른 파일을 줄 단위로 maxChars 안에서 자르고, 영어 문장 조각이 든 묶음만.
 * opts: { files: [파일 이름 끝부분], maxChars, known: Set(소문자 문장), done: Set(cid) }
 */
export function scriptChunks(code, { files, maxChars = 7000, known = new Set(), done = new Set(), wide = false } = {}) {
  const out = [];
  for (const f of scriptFiles(code)) {
    if (files && !files.some((x) => f.name.endsWith(x))) continue;
    const lines = f.text.split('\n');
    let cur = [];
    let size = 0;
    const flush = () => {
      if (!cur.length) return;
      const text = cur.join('\n');
      cur = [];
      size = 0;
      const pieces = englishPieces(text, known, wide);
      if (!pieces.length) return;
      const cid = 'j' + sha(f.name + '\u0000' + text, 20);
      if (!done.has(cid)) out.push({ cid, file: f.name, text, pieces: pieces.length });
    };
    for (const line of lines) {
      // 묶음은 들여쓰기가 얕은 줄(새 문장·새 갈래)에서 끊는다
      if (size + line.length > maxChars && /^\t{0,2}\S/.test(line)) flush();
      cur.push(line);
      size += line.length + 1;
      if (size > maxChars * 1.6) flush();
    }
    flush();
  }
  return out;
}

// ---------- 요청 ----------
export const SCRIPT_SYSTEM = `You translate the player-visible English text inside JavaScript code of the text-based adult game "Degrees of Lewdity" into natural Korean. All characters are adults (18+). Translate faithfully without censoring or softening.

You get one chunk of a game script. Return edits that replace code fragments of the chunk with the same code whose player-visible English is Korean.

## Edits
- "find" is an exact, contiguous substring of the chunk (copy it character for character, including quotes, spaces, tabs and escapes). It must occur only once in the chunk, so include enough surrounding code. Keep it as short as possible: usually one string literal, or one string expression with its + concatenations, or one call like sWikifier("...").
- "replace" is the new code for that fragment.
- Only edit text the player reads: arguments of sWikifier/wikifier/Wikifier.wikifyEval/span/otherElement/fragment.append and strings that are clearly built into those sentences.
- Never change anything else: variable and function names, numbers, operators, conditions, object keys, CSS colour or class names (span(text, "pink") keeps "pink"), HTML tags and attributes, SugarCube macros like <<arousal 600 "masturbation">> or <<gstress>> (keep them exactly, in the same strings), and strings used for logic or comparison.
- You may reorder string pieces and values inside a + concatenation or a template literal to fit Korean word order, keep the same values and the same number of each value. You may merge or split string literals within the concatenation. Keep the code valid JavaScript with the same quote style escaping rules (escape quotes inside strings).
- If a sentence is split across several separate calls (for example span("Your ") then span(name) then span(" is wet")), you may translate each piece so the joined result reads naturally in Korean, even if a piece becomes empty "".

## Korean
- Narration in plain declarative style (해라체: ~한다), present tense. The player is "you": usually omit the subject, or use "당신".
- Dialogue: natural spoken Korean.
- When a particle follows a value that is filled in at run time (a name, an item, a body part from a variable), write both forms in braces so the game picks one: {이/가}, {을/를}, {은/는}, {과/와}, {으로/로}. Example: span(toyName) followed by "{을/를} 쥔다".
- Keep numbers and symbols as they are.

Return JSON {"e":[{"find":"…","replace":"…"}]}. Return {"e":[]} if nothing in the chunk is player-visible English.`;

export const SCRIPT_SCHEMA = {
  type: 'object',
  properties: {
    e: {
      type: 'array',
      items: {
        type: 'object',
        properties: { find: { type: 'string' }, replace: { type: 'string' } },
        required: ['find', 'replace'],
        additionalProperties: false,
      },
    },
  },
  required: ['e'],
  additionalProperties: false,
};

export function scriptParams(model, chunk, glossary = []) {
  const m = MODELS[model];
  const terms = glossary.filter((g) => chunk.text.includes(g.en));
  let body = '';
  if (terms.length) body += 'Glossary (always use these Korean renderings):\n' + terms.map((g) => `${g.en} = ${g.ko}`).join('\n') + '\n\n';
  body += `File: ${chunk.file}\n\n${chunk.text}`;
  return {
    model: m.id,
    max_tokens: 32000,
    system: [{ type: 'text', text: SCRIPT_SYSTEM, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: body }],
    ...m.params,
    output_config: { ...(m.params.output_config || {}), format: { type: 'json_schema', schema: SCRIPT_SCHEMA } },
  };
}

/** 비용 추정: 입력은 코드 3자당 1토큰, 출력은 바꾸는 부분(찾기+바꾸기)이 묶음의 절반쯤이라 보고 넉넉히 */
export function scriptEstimate(model, chunks) {
  let inTok = 0;
  let outTok = 0;
  for (const c of chunks) {
    inTok += c.text.length / 3;
    outTok += (c.text.length * 0.9) / 2.5;
  }
  outTok *= 1 + MODELS[model].thinkingOverhead;
  const sys = (SCRIPT_SYSTEM.length / 3.2) * chunks.length;
  return { requests: chunks.length, inTok: Math.round(inTok + sys), outTok: Math.round(outTok), usd: usageCost(model, { input_tokens: inTok, output_tokens: outTok, cache_read_input_tokens: sys }) };
}
