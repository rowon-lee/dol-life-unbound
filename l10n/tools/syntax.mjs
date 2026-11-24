// 번역한 패시지의 코드가 SugarCube에서 읽히는지 검사한다. 의존성 없음.
//   - 매크로 인자: 따옴표 짝, 역따옴표(`…`) 식, set·if·print·run 같은 식 매크로의 식
//   - HTML 속성 식(@class="…")과 링크 [[글|대상][식]]의 식
//   - 링크 대상(패시지 이름)이 번역으로 바뀌지 않았는지
// 원본에서도 읽히지 않는 것(검사기가 모르는 문법)은 원본과 견줘서 빼고, 번역으로 새로 깨진 것만 알린다.
import vm from 'node:vm';

// SugarCube 2 매크로 정규식 (markup/parserlib.js)
export const MACRO_RE =
  /<<(\/?[A-Za-z][\w-]*|[=-])(?:\s*)((?:(?:\/\*[^*]*\*+(?:[^/*][^*]*\*+)*\/)|(?:\/\/.*\n)|(?:`(?:\\.|[^`\\])*`)|(?:"(?:\\.|[^"\\])*")|(?:'(?:\\.|[^'\\])*')|(?:\[(?:[<>]?[Ii][Mm][Gg])?\[[^\r\n]*?\]\]+)|[^>]|(?:>(?!>)))*)>>/gm;

// 인자 전체를 식으로 읽는 매크로
const EXPR_MACROS = new Set(['if', 'elseif', 'print', '=', '-', 'switch']);
const STMT_MACROS = new Set(['set', 'run']);
// 인자를 읽지 않거나 특별한 문법이라 건너뛰는 매크로
const RAW_MACROS = new Set(['for', 'script', 'unset', 'widget', 'remember', 'forget', 'else', 'nobr', 'silently', 'capture']);

const TOKEN_TABLE = {
  def: '"undefined" !== typeof',
  eq: '==',
  gt: '>',
  gte: '>=',
  is: '===',
  isnot: '!==',
  lt: '<',
  lte: '<=',
  ndef: '"undefined" === typeof',
  neq: '!=',
  not: '!',
  and: '&&',
  or: '||',
  to: '=',
};
const PARSE_RE = new RegExp(
  [
    '(""|\'\')',
    '("(?:\\\\.|[^"\\\\])+")',
    "('(?:\\\\.|[^'\\\\])+')",
    '([=+\\-*\\/%<>&\\|\\^~!?:,;\\(\\)\\[\\]{}]+)',
    '([^"\'=+\\-*\\/%<>&\\|\\^~!?:,;\\(\\)\\[\\]{}\\s]+)',
  ].join('|'),
  'g',
);
const VAR_RE = /^[$_][$A-Z_a-z][$0-9A-Z_a-z]*/;

/** TwineScript → JS (SugarCube Scripting.parse와 같은 방식) */
export function desugar(src) {
  let code = src;
  const re = new RegExp(PARSE_RE.source, 'g');
  let m;
  while ((m = re.exec(code)) !== null) {
    if (!m[5]) continue;
    let token = m[5];
    if (token === '$' || token === '_') continue;
    if (VAR_RE.test(token)) {
      const rep = token[0] === '$' ? 'State.variables.' : 'State.temporary.';
      code = code.slice(0, m.index) + rep + code.slice(m.index + 1);
      re.lastIndex += rep.length - 1;
      continue;
    }
    if (/^\s*:/.test(code.slice(re.lastIndex))) continue; // { to: 1 } 같은 속성 이름
    if (token === 'is') {
      const ahead = code.slice(re.lastIndex).match(/^\s+not\b/);
      if (ahead) {
        code = code.slice(0, re.lastIndex) + code.slice(re.lastIndex + ahead[0].length);
        token = 'isnot';
      }
    }
    if (Object.prototype.hasOwnProperty.call(TOKEN_TABLE, token)) {
      const rep = TOKEN_TABLE[token];
      code = code.slice(0, m.index) + rep + code.slice(m.index + m[5].length);
      re.lastIndex = m.index + rep.length;
    }
  }
  return code;
}

function compiles(js) {
  try {
    new vm.Script(js);
    return true;
  } catch (e) {
    return e.message;
  }
}

/** 식이 읽히는가 → true 또는 오류 문자열 */
export function exprOk(src, stmt = false) {
  const js = desugar(src);
  return compiles(stmt ? `(function(){${js}\n})` : `(function(){return (${js}\n);})`);
}

/** pos의 여는 괄호에 맞는 닫는 괄호 다음 위치 (따옴표·역따옴표·주석 안은 건너뜀). 못 찾으면 -1 */
function balancedEnd(s, pos) {
  const stack = [];
  const pair = { '{': '}', '(': ')', '[': ']' };
  for (let j = pos; j < s.length; j++) {
    const c = s[j];
    if (c === '"' || c === "'" || c === '`') {
      let k = j + 1;
      for (; k < s.length; k++) {
        if (s[k] === '\\') k++;
        else if (s[k] === c) break;
      }
      if (k >= s.length) return -1;
      j = k;
    } else if (c === '/' && s[j + 1] === '*') {
      const k = s.indexOf('*/', j + 2);
      if (k < 0) return -1;
      j = k + 1;
    } else if (pair[c]) stack.push(pair[c]);
    else if (c === '}' || c === ')' || c === ']') {
      if (stack.pop() !== c) return -1;
      if (!stack.length) return j + 1;
    }
  }
  return -1;
}

/** SugarCube 매크로 인자 토큰 (macro/macroargs: parseArgs 와 같은 규칙) → [{ type, text }] 또는 오류 문자열 */
export function lexArgs(raw) {
  const out = [];
  let i = 0;
  const n = raw.length;
  while (i < n) {
    const c = raw[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1;
      for (; j < n; j++) {
        if (raw[j] === '\\') j++;
        else if (raw[j] === c) break;
      }
      if (j >= n) return `unterminated ${c}`;
      out.push({ type: c === '`' ? 'expr' : 'str', text: raw.slice(i + 1, j) });
      i = j + 1;
      continue;
    }
    if (c === '[' && /^\[(?:[<>]?[Ii][Mm][Gg])?\[/.test(raw.slice(i))) {
      // [[링크]] 또는 [img[…]]: ]]까지
      let depth = 0;
      let j = i;
      for (; j < n; j++) {
        if (raw[j] === '[') depth++;
        else if (raw[j] === ']') {
          depth--;
          if (depth === 0) break;
        }
      }
      if (j >= n) return 'unterminated [[';
      out.push({ type: 'link', text: raw.slice(i, j + 1) });
      i = j + 1;
      continue;
    }
    if (c === '{' || /^[A-Za-z_$][\w$]*\s*\(/.test(raw.slice(i)) || (c === '[' && raw[i + 1] !== '[')) {
      // 객체 식 ({ step: 1, value: () => `…` })·함수 부르기 (either("a", "b")): 짝이 맞는 괄호까지 한 식
      const e = balancedEnd(raw, c === '{' || c === '[' ? i : raw.indexOf('(', i));
      if (e < 0) return `unterminated ${c}`;
      out.push({ type: 'expr', text: raw.slice(i, e) });
      i = e;
      continue;
    }
    let j = i;
    while (j < n && !/\s/.test(raw[j])) j++;
    out.push({ type: 'bare', text: raw.slice(i, j) });
    i = j;
  }
  return out;
}

/** [[글|대상][식]] → { target, setter } */
export function parseLink(s) {
  const m = s.match(/^\[\[([\s\S]*?)\]((?:\[[\s\S]*?\])*)\]$/);
  if (!m) return null;
  const inner = m[1];
  let target = inner;
  if (inner.includes('|')) target = inner.slice(inner.lastIndexOf('|') + 1);
  else if (inner.includes('->')) target = inner.slice(inner.lastIndexOf('->') + 2);
  else if (inner.includes('<-')) target = inner.slice(0, inner.indexOf('<-'));
  const setter = m[2] ? m[2].slice(1, -1) : '';
  return { target: target.trim(), setter };
}

/**
 * 패시지 본문의 코드 문제 목록 → [{ kind, code, why }]
 * kind: macro(인자를 못 읽음) · attr(@속성 식) · link(링크 식)
 */
export function codeProblems(text) {
  const out = [];
  for (const m of text.matchAll(MACRO_RE)) {
    const name = m[1];
    const raw = m[2];
    const bare = name.replace(/^\//, '');
    if (name.startsWith('/') || RAW_MACROS.has(bare)) continue;
    if (EXPR_MACROS.has(bare) || STMT_MACROS.has(bare)) {
      if (!raw.trim()) continue;
      const ok = exprOk(raw, STMT_MACROS.has(bare));
      if (ok !== true) out.push({ kind: 'macro', code: m[0], why: ok });
      continue;
    }
    const toks = lexArgs(raw);
    if (typeof toks === 'string') {
      out.push({ kind: 'macro', code: m[0], why: toks });
      continue;
    }
    for (const t of toks) {
      if (t.type === 'expr') {
        const ok = exprOk(t.text);
        if (ok !== true) out.push({ kind: 'macro', code: m[0], why: ok });
      } else if (t.type === 'link') {
        const l = parseLink(t.text);
        if (l && l.setter) {
          const ok = exprOk(l.setter, true);
          if (ok !== true) out.push({ kind: 'link', code: m[0], why: ok });
        }
      }
    }
  }
  // @class="식" 처럼 SugarCube가 식으로 읽는 HTML 속성
  for (const m of text.matchAll(/\s@[\w-]+\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    const src = m[1] ?? m[2];
    const ok = exprOk(src);
    if (ok !== true) out.push({ kind: 'attr', code: m[0].trim(), why: ok });
  }
  // 본문의 [[글|대상][식]] 링크
  for (const m of text.matchAll(/\[\[[^\]]*\](?:\[[^\]]*\])*\]/g)) {
    const l = parseLink(m[0]);
    if (l && l.setter) {
      const ok = exprOk(l.setter, true);
      if (ok !== true) out.push({ kind: 'link', code: m[0], why: ok });
    }
  }
  return out;
}

/** 본문 링크가 가리키는 패시지 이름들 ([[…|대상]], <<link "글" "대상">>, <<goto "대상">>) */
export function linkTargets(text) {
  const out = new Set();
  for (const m of text.matchAll(/\[\[[^\]]*\](?:\[[^\]]*\])*\]/g)) {
    const l = parseLink(m[0]);
    if (l && l.target && !/[$_]|\(|`/.test(l.target)) out.add(l.target);
  }
  for (const m of text.matchAll(MACRO_RE)) {
    if (!/^(?:link|button|goto|linkreplace|actionsLink|choice)$/.test(m[1])) continue;
    const toks = lexArgs(m[2]);
    if (typeof toks === 'string') continue;
    const strs = toks.filter((t) => t.type === 'str');
    const target = m[1] === 'goto' ? strs[0] : toks.length >= 2 && toks[1].type === 'str' ? toks[1] : null;
    if (target && !/<<|\$|_\w/.test(target.text)) out.add(target.text);
  }
  return out;
}

/** 닫는 짝이 있는 매크로마다 (여는 수 − 닫는 수) */
export function balance(text) {
  const open = {};
  const close = {};
  for (const m of text.matchAll(MACRO_RE)) {
    if (m[1].startsWith('/')) close[m[1].slice(1)] = (close[m[1].slice(1)] || 0) + 1;
    else open[m[1]] = (open[m[1]] || 0) + 1;
  }
  const out = {};
  for (const k of Object.keys(close)) out[k] = (open[k] || 0) - close[k];
  return out;
}

/**
 * 원본과 번역 본문을 견줘 번역으로 새로 생긴 문제 → [{ kind, code, why }] (없으면 빈 배열)
 * names: 있는 패시지 이름 Set (주면 없는 패시지로 가는 새 링크도 잡는다)
 */
export function newProblems(original, translated, names = null) {
  const before = codeProblems(original);
  const after = codeProblems(translated);
  // 원본에도 같은 매크로에서 같은 이유로 못 읽는 것은 검사기 한계로 본다
  const key = (p) => `${p.kind} ${(p.code.match(/^<<\/?[\w=-]+/) || [''])[0]} ${p.why}`;
  const left = new Map();
  for (const p of before) left.set(key(p), (left.get(key(p)) || 0) + 1);
  const out = [];
  for (const p of after) {
    const c = left.get(key(p)) || 0;
    if (c > 0) left.set(key(p), c - 1);
    else out.push(p);
  }
  // 여는·닫는 매크로 짝 (<<if>>…<</if>>): 번역이 매크로를 글 속으로 옮기거나 지우면 짝이 어긋난다
  const ba = balance(original);
  const bb = balance(translated);
  for (const k of new Set([...Object.keys(ba), ...Object.keys(bb)])) {
    if ((ba[k] || 0) !== (bb[k] || 0)) out.push({ kind: 'balance', code: `<<${k}>>`, why: `<<${k}>> open/close ${ba[k] || 0} → ${bb[k] || 0}` });
  }
  if (names) {
    const orig = linkTargets(original);
    for (const t of linkTargets(translated)) {
      if (!orig.has(t) && !names.has(t)) out.push({ kind: 'target', code: t, why: 'no such passage' });
    }
  }
  return out;
}
