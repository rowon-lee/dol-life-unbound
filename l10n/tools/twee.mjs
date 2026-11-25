// SugarCube 패시지 본문을 "코드 조각"과 "문장 조각"으로 나누고,
// 번역기에 보낼 단위(unit)를 만들고, 번역을 다시 끼워 넣는다.
//
// 원칙: 번역기는 코드를 절대 보지 않는다.
//  - 구조 코드(<<if>>, <<link>>, 줄바꿈, 블록 HTML …)는 단위를 끊는 경계가 된다. 순서가 그대로 남는다.
//  - 문장 안 코드(<<He>>, $var, <span> …)는 ⟦n|힌트⟧ 자리표시로 바뀐다. 어순에 맞게 옮길 수 있다.
//  - 모든 조각의 s를 이어 붙이면 원문과 똑같다(tokenize 불변식).

/** 항상 구조(경계)로 보는 매크로 */
const STRUCT_MACROS = new Set(
  (
    'if elseif else for break continue switch case default set unset run script widget silently nobr ' +
    'capture link button linkreplace linkappend linkprepend replace append prepend remove addclass removeclass ' +
    'toggleclass copy timed next repeat stop done goto include back return textbox textarea checkbox ' +
    'radiobutton listbox cycle option optionsfrom numberfield type do redo audio cacheaudio createaudiogroup ' +
    'createplaylist masteraudio playlist waitforaudio actions choice'
  ).split(' '),
);

/** 라벨(첫 인자)을 번역하는 링크류 매크로 */
const LINK_MACROS = new Set(['link', 'button', 'linkreplace', 'linkappend', 'linkprepend']);

/** 문장 안에서 쓰여도 한국어에서 빼도 되는 대명사 위젯 */
// 한국어에서 빼도 되는 대명사 위젯. <<He>>(대문자)는 대명사가 아니라 이름·묘사("로빈", "the doctor")를 출력하므로 뺄 수 없다.
const DROPPABLE = /^(?:(?:nnpc_|b)(?:he|He)|(?:nnpc_|b)?(?:he|his|His|him|Him|himself|Himself|hers|Hers|hes|Hes|she|She|her|Her|pher|pHer|phim|pHim))$/;

/** 문장 안 HTML로 보는 태그 (나머지는 구조) */
const INLINE_TAGS = new Set('span b i em strong u s small big a sup sub mark font abbr'.split(' '));

/** pos에서 시작하는 따옴표 문자열의 끝(닫는 따옴표 다음 위치). 못 찾으면 -1 */
function skipQuoted(s, pos) {
  const q = s[pos];
  for (let j = pos + 1; j < s.length; j++) {
    if (s[j] === '\\') {
      j++;
      continue;
    }
    if (s[j] === q) return j + 1;
    if (q !== '`' && s[j] === '\n') return -1;
  }
  return -1;
}

/** pos의 '<<'에서 시작하는 매크로의 끝 위치('>>' 다음). 못 찾으면 -1 */
function macroEnd(s, pos) {
  for (let j = pos + 2; j < s.length; j++) {
    const c = s[j];
    if (c === '/' && s[j + 1] === '*') {
      // 주석은 SugarCube처럼 통째로 건너뛴다 (/* doesn't … */ 의 따옴표는 문자열이 아니다)
      const e = s.indexOf('*/', j + 2);
      if (e < 0) return -1;
      j = e + 1;
    } else if (c === '"' || c === "'" || c === '`') {
      const e = skipQuoted(s, j);
      if (e < 0) return -1;
      j = e - 1;
    } else if (c === '>' && s[j + 1] === '>') {
      return j + 2;
    } else if (c === '<' && s[j + 1] === '<') {
      return -1; // 닫히지 않은 매크로
    }
  }
  return -1;
}

/** '[[' 링크의 끝(']]' 다음). 세터 [[a|b][$x to 1]] 도 포함 */
function linkEnd(s, pos) {
  let depth = 0;
  for (let j = pos; j < s.length; j++) {
    if (s[j] === '[') depth++;
    else if (s[j] === ']') {
      depth--;
      if (depth === 0) return j + 1;
    } else if (s[j] === '\n') return -1;
  }
  return -1;
}

function hintOf(code) {
  let h = code
    .replace(/^<<\/?|>>$/g, '')
    .replace(/^<\/?|\/?>$/g, '')
    .replace(/["'`]/g, '')
    .replace(/[⟦⟧|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (code.startsWith('</')) h = '/' + h.split(' ')[0];
  else if (code.startsWith('<') && !code.startsWith('<<')) h = h.split(' ')[0];
  return h.length > 24 ? h.slice(0, 24) : h;
}

const LETTERS = /[A-Za-z]{2,}/;

/**
 * 링크 안쪽 문자열 inner(= '[[' 와 ']]' 사이)를 라벨과 나머지로 가른다.
 * 반환: { pre, label, post, bare } — '[[' + pre + label + post + ']]' 가 원문.
 */
function splitLinkInner(inner) {
  const setter = inner.indexOf('][');
  const main = setter >= 0 ? inner.slice(0, setter) : inner;
  const tail = setter >= 0 ? inner.slice(setter) : '';
  let i = main.indexOf('|');
  if (i >= 0) return { pre: '', label: main.slice(0, i), post: main.slice(i) + tail, bare: false };
  i = main.indexOf('->');
  if (i >= 0) return { pre: '', label: main.slice(0, i), post: main.slice(i) + tail, bare: false };
  i = main.lastIndexOf('<-');
  if (i >= 0) return { pre: main.slice(0, i + 2), label: main.slice(i + 2), post: tail, bare: false };
  return { pre: '', label: main, post: tail, bare: true };
}

function labelTranslatable(label) {
  return LETTERS.test(label) && !/[$<>[\]]|\b_[A-Za-z]/.test(label);
}

/**
 * 본문 → 조각 배열.
 * 조각: { t: 'text' } | { t: 'code', k: 'struct'|'inline', hint?, drop?, html? } | { t: 'label', bare?, target? }
 */
export function tokenize(src, widgets = new Set()) {
  const out = [];
  let text = '';
  const flush = () => {
    if (text) out.push({ t: 'text', s: text });
    text = '';
  };
  const code = (s, k, extra = {}) => {
    flush();
    out.push({ t: 'code', s, k, ...extra });
  };
  let i = 0;
  while (i < src.length) {
    const rest2 = src.slice(i, i + 2);
    // 주석
    if (rest2 === '/*' || rest2 === '/%' || src.startsWith('<!--', i)) {
      const close = rest2 === '/*' ? '*/' : rest2 === '/%' ? '%/' : '-->';
      const e = src.indexOf(close, i + 2);
      const end = e < 0 ? src.length : e + close.length;
      code(src.slice(i, end), 'struct');
      i = end;
      continue;
    }
    if (rest2 === '<<') {
      const end = macroEnd(src, i);
      if (end < 0) {
        text += '<<';
        i += 2;
        continue;
      }
      const m = src.slice(i, end);
      const name = (m.match(/^<<\s*(\/?[\w-]+|=|-)/) || [])[1] || '';
      if (name === 'script') {
        const e = src.indexOf('<</script>>', end);
        const stop = e < 0 ? end : e + '<</script>>'.length;
        code(src.slice(i, stop), 'struct');
        i = stop;
        continue;
      }
      // 매크로 인자 안의 문장 문자열("<<possessedWord 'You'>> are naked!" 등)은 안쪽도 나눠서 번역한다
      const nested = splitMacroLiterals(m, name, widgets);
      if (nested) {
        flush();
        out.push(...nested);
        i = end;
        continue;
      }
      if (LINK_MACROS.has(name)) {
        // <<link "라벨" ...>> / <<link [[라벨|대상]]>>
        const head = m.match(/^<<\s*[\w-]+\s+/);
        if (head) {
          const a = head[0].length;
          const q = m[a];
          if (q === '"' || q === "'") {
            const e = skipQuoted(m, a);
            const label = e > 0 ? m.slice(a + 1, e - 1) : '';
            if (e > 0 && labelTranslatable(label) && !label.includes('\\')) {
              code(m.slice(0, a + 1), 'struct');
              out.push({ t: 'label', s: label, quote: q });
              code(m.slice(e - 1), 'struct');
              i = end;
              continue;
            }
          } else if (m.startsWith('[[', a)) {
            const le = linkEnd(m, a);
            if (le > 0) {
              const parts = splitLinkInner(m.slice(a + 2, le - 2));
              if (labelTranslatable(parts.label)) {
                code(m.slice(0, a + 2) + parts.pre, 'struct');
                out.push({ t: 'label', s: parts.label, bare: parts.bare });
                code(parts.post + m.slice(le - 2), 'struct');
                i = end;
                continue;
              }
              // 식으로 된 라벨: [["Wear " + _outfit.name + " and climb in bed"|_passage]]
              const cl = !parts.bare && /^["']/.test(parts.label) ? concatRuns(parts.label, 0) : [];
              if (cl.length === 1 && cl[0].a === 0 && cl[0].e === parts.label.length && concatCandidate(cl[0], parts.label)) {
                code(m.slice(0, a + 2) + parts.pre, 'struct');
                out.push({ t: 'concat', s: parts.label, ops: cl[0].ops.map((o) => ({ type: o.type, s: parts.label.slice(o.a, o.e) })) });
                code(parts.post + m.slice(le - 2), 'struct');
                i = end;
                continue;
              }
            }
          }
        }
        code(m, 'struct');
        i = end;
        continue;
      }
      const bare = name.replace(/^\//, '');
      if (name.startsWith('/') || STRUCT_MACROS.has(bare)) {
        code(m, 'struct');
      } else {
        const known = widgets.has(bare) || name === '=' || name === '-' || name === 'print';
        code(m, 'maybe', { hint: hintOf(m), drop: DROPPABLE.test(bare), known });
      }
      i = end;
      continue;
    }
    if (rest2 === '[[') {
      const end = linkEnd(src, i);
      if (end > 0) {
        const parts = splitLinkInner(src.slice(i + 2, end - 2));
        if (labelTranslatable(parts.label)) {
          code('[[' + parts.pre, 'struct');
          out.push({ t: 'label', s: parts.label, bare: parts.bare });
          code(parts.post + ']]', 'struct');
        } else {
          code(src.slice(i, end), 'struct');
        }
        i = end;
        continue;
      }
    }
    if (src[i] === '<' && /[A-Za-z/]/.test(src[i + 1] || '')) {
      const m = src.slice(i).match(/^<\/?([A-Za-z][\w-]*)(?:[^>"']|"[^"]*"|'[^']*')*>/);
      if (m) {
        const tag = m[1].toLowerCase();
        if (INLINE_TAGS.has(tag)) code(m[0], 'inline', { hint: hintOf(m[0]), html: true });
        else code(m[0], 'struct');
        i += m[0].length;
        continue;
      }
    }
    if ((src[i] === '$' || src[i] === '_') && /[A-Za-z]/.test(src[i + 1] || '')) {
      const prev = i > 0 ? src[i - 1] : ' ';
      if (src[i] === '$' || !/\w/.test(prev)) {
        const m = src.slice(i).match(/^[$_][A-Za-z_]\w*(?:\.[A-Za-z_]\w*|\[(?:[^\]"'\n]|"[^"\n]*"|'[^'\n]*')*\])*/);
        code(m[0], 'inline', { hint: m[0].slice(0, 24) });
        i += m[0].length;
        continue;
      }
    }
    if (src[i] === '\n') {
      const m = src.slice(i).match(/^\n[\t \n]*/);
      code(m[0], 'struct');
      i += m[0].length;
      continue;
    }
    text += src[i];
    i++;
  }
  flush();
  resolveMaybe(out);
  return out;
}

/** 안쪽 문자열을 나누지 않는 매크로 (조건·반복·JS 코드) */
const NO_NESTED = new Set('if elseif case switch for run script widget silently nobr capture'.split(' '));
const MARKUP = /<<|<[A-Za-z/]|\[\[/;

/** 매크로 안 문자열 하나가 번역할 문장인가 */
function nestedCandidate(m, a, e) {
  const q = m[a];
  const content = m.slice(a + 1, e - 1);
  if (q === '`' && content.includes('${')) return false;
  if (!MARKUP.test(content)) return false; // 표시 글자가 아닐 수도 있는 단순 문자열은 화면 글자 사전(strings)이 맡는다
  // 링크 라벨은 글자로 친다: <<link [[Danube Street (0:05)|Danube Street]]>>
  const labels = [...content.matchAll(/\[\[([^\]|]*?)(?:\||->|\]\])|<<(?:link|button)\s+(?:"([^"]*)"|'([^']*)')/g)].map((x) => x[1] ?? x[2] ?? x[3]);
  const words = content.replace(/<<(?:[^"'>]|"[^"]*"|'[^']*'|>(?!>))*>>|<[^>]*>|\[\[[^\]]*\]\]/g, ' ') + ' ' + labels.join(' ');
  // 역슬래시는 태그 속성의 \" 같은 코드 안에서만 허용한다 (글자 쪽에 있으면 건드리지 않는다)
  if (words.includes('\\')) return false;
  if (!/[A-Za-z]{2,}[^<>]*[A-Za-z]{2,}|[A-Za-z]{3,}/.test(words)) return false;
  // "a " + _x + " b" 처럼 이어 붙이는 조각은 문장이 아니다 (어순을 바꿀 수 없다)
  const before = m.slice(0, a).trimEnd();
  const after = m.slice(e).trimStart();
  if (/[^+]\+$|^\+$/.test(before) || after.startsWith('+')) return false;
  return true;
}

/** 인자 전체가 JS 식인 매크로 (안의 `…` 는 템플릿 문자열) */
const JS_ARGS = new Set(['set', 'print', '=', '-', 'run', 'unset']);

/** 이어 붙이는 식을 나눌 매크로 */
const CONCAT_MACROS = new Set(['set', 'print', '=']);

/** pos의 여는 괄호 (, [ 에 맞는 닫는 괄호 다음 위치. 못 찾으면 -1 */
function skipBalanced(s, pos) {
  const open = s[pos];
  const close = open === '(' ? ')' : ']';
  let depth = 0;
  for (let j = pos; j < s.length; j++) {
    const c = s[j];
    if (c === '"' || c === "'" || c === '`') {
      const e = skipQuoted(s, j);
      if (e < 0) return -1;
      j = e - 1;
    } else if (c === open) depth++;
    else if (c === close && --depth === 0) return j + 1;
  }
  return -1;
}

/** 피연산자 하나: 문자열, 괄호 식, 변수 경로($a.b[c], _x, fn(...)) → { type, a, e } 또는 null */
function operandAt(s, j) {
  while (s[j] === ' ' || s[j] === '\t') j++;
  const c = s[j];
  if (c === '"' || c === "'") {
    const e = skipQuoted(s, j);
    return e < 0 ? null : { type: 'lit', a: j, e };
  }
  if (c === '(') {
    const e = skipBalanced(s, j);
    return e < 0 ? null : { type: 'expr', a: j, e };
  }
  const m = s.slice(j).match(/^[$_A-Za-z][\w$]*/);
  if (!m || /^(?:to|is|isnot|and|or|not|gt|gte|lt|lte|eq|neq|def|ndef|true|false|null|undefined|new|typeof)$/.test(m[0])) return null;
  let e = j + m[0].length;
  for (;;) {
    if (s[e] === '.' && /[A-Za-z_$]/.test(s[e + 1] || '')) {
      e += 1 + s.slice(e + 1).match(/^[\w$]+/)[0].length;
    } else if (s[e] === '[' || s[e] === '(') {
      const f = skipBalanced(s, e);
      if (f < 0) return null;
      e = f;
    } else break;
  }
  return { type: 'expr', a: j, e };
}

/** "Grab " + $x + " " + _y 처럼 문자열과 값을 + 로 이어 붙인 식들. [{ a, e, ops }] */
function concatRuns(m, start) {
  const runs = [];
  for (let j = start; j < m.length - 2; j++) {
    const c = m[j];
    if (c !== '"' && c !== "'" && c !== '`') continue;
    const first = operandAt(m, j);
    if (!first) {
      const e = skipQuoted(m, j);
      if (e < 0) return runs;
      j = e - 1;
      continue;
    }
    const ops = [first];
    // 왼쪽에 붙은 변수: _pron + " skin"
    const left = m.slice(0, j).match(/((?:[$_][A-Za-z_][\w$]*(?:\.[A-Za-z_$][\w$]*)*\s*\+\s*)+)$/);
    if (left && !/(?:[\])+.$]|\b(?:is|isnot|eq|neq|gt|gte|lt|lte|==|===|!=|!==))\s*$/.test(m.slice(0, j - left[1].length))) {
      let k = j - left[1].length;
      for (const part of left[1].split('+').slice(0, -1)) {
        const a = k + part.length - part.trimStart().length;
        ops.unshift({ type: 'expr', a, e: a + part.trim().length, left: true });
        k += part.length + 1;
      }
      ops.sort((x, y) => x.a - y.a);
    }
    let e = first.e;
    for (;;) {
      const rest = m.slice(e).match(/^\s*\+(?![+=])\s*/);
      if (!rest) break;
      const op = operandAt(m, e + rest[0].length);
      if (!op) break;
      ops.push(op);
      e = op.e;
    }
    // 오른쪽 끝: 식이 끝나야 한다 (다른 연산자에 붙어 있으면 건드리지 않는다)
    const after = m.slice(e).match(/^\s*(\S{0,3})/)[1];
    if (ops.length > 1 && /^(?:\]|>>|\)|,|$)/.test(after)) runs.push({ a: ops[0].a, e, ops });
    j = e - 1;
  }
  return runs;
}

/** 이어 붙인 식이 번역할 문장인가: 글자가 있는 문자열 조각 + 값, 코드·파일 이름 모양이 아님 */
function concatCandidate(run, m) {
  const lits = run.ops.filter((o) => o.type === 'lit').map((o) => m.slice(o.a + 1, o.e - 1));
  if (!lits.length || run.ops.every((o) => o.type === 'lit')) return false;
  if (lits.some((t) => /[<>$\\\[\]{}=_\/`]|\.(png|gif|jpg|webp|mp3)|^\.|^#|\w\(|^\s*[a-z-]+:\s/.test(t))) return false;
  // 값 쪽에 영어 문자열이 든 식 (_n + " year" + (_n isnot 1 ? "s" : "")) 은 어순을 바꿀 수 없다
  if (run.ops.some((o) => o.type === 'expr' && /(["'`])[^"'`]*[A-Za-z][^"'`]*\1/.test(m.slice(o.a, o.e)))) return false;
  const text = lits.join(' ');
  if (!/[A-Za-z]{2,}/.test(text)) return false;
  // 문장 낱말: 소문자 낱말이 하나 이상, 또는 공백이 있는 대문자 시작 글 ("Grab ")
  if (!/[a-z]{2,}/.test(text)) return false;
  if (lits.every((t) => !/\s/.test(t))) return false; // 띄어쓰기 없이 붙이는 것은 이름·키 ($_loc + "Fall", "img")
  // 클래스·스타일·이름표 같은 값을 만드는 식
  const lhs = m.slice(0, run.a).match(/<<\s*set\s+([$_][\w$.]*)\s*(?:to|=|\+=)\s*$/);
  if (lhs && /class|cls|style|css|filter|passage|link|tag|key|id$/i.test(lhs[1])) return false;
  return true;
}

function concatHint(code) {
  const h = code.replace(/^[$_]+/, '').replace(/["'`\s]/g, '');
  const tail = h.split('.').slice(-2).join('.');
  return (tail.length > 24 ? tail.slice(-24) : tail) || 'value';
}

const PRONOUN_EXPR = /(?:pronouns\.(?:his|her|he|she|him|hers|himself)|^_pron\w*|^\$_pron\w*|^_his$|^_him$|^_he$)$/i;

// 이어 붙인 식에 남은 대명사 값(his, him …)은 실행 때 영어가 나오므로 한국어로 바꿔 주는 식으로 감싼다
const PRONOUN_KO = {
  his: '{his:"그의",her:"그녀의",its:"그것의",their:"그들의"}',
  him: '{him:"그",her:"그녀",it:"그것",them:"그들"}',
  he: '{he:"그",she:"그녀",it:"그것",they:"그들"}',
  hers: '{his:"그의 것",hers:"그녀의 것",its:"그것의 것",theirs:"그들의 것"}',
  himself: '{himself:"자신",herself:"자신",itself:"자신",themself:"자신",themselves:"자신들"}',
};
function pronounExpr(code) {
  const name = (code.match(/(?:pronouns\.|_)(his|hers|himself|him|he|she|her|pron\w*)$/i) || [])[1]?.toLowerCase() || '';
  const kind = name.startsWith('pron') || name === 'her' ? 'him' : name === 'she' ? 'he' : name;
  const map = PRONOUN_KO[kind];
  return map ? `(${map}[${code}] ?? ${code})` : code;
}

/**
 * 매크로 안의 문장 문자열을 조각으로 나눈다. 없으면 null.
 * 반환 조각은 이어 붙이면 m과 같다. 문자열 안쪽 조각에는 lit: true (번역문 따옴표 처리용).
 */
function splitMacroLiterals(m, name, widgets) {
  const bare = name.replace(/^\//, '');
  if (!bare || name.startsWith('/') || NO_NESTED.has(bare)) return null;
  const spans = [];
  const start = (m.match(/^<<\s*\S+/) || [''])[0].length;
  const runs = CONCAT_MACROS.has(bare) ? concatRuns(m, start).filter((r) => concatCandidate(r, m)) : [];
  const inRun = (j) => runs.some((r) => j >= r.a && j < r.e);
  let depth = 0;
  for (let j = start; j < m.length - 2; j++) {
    const c = m[j];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    if (c !== '"' && c !== "'" && c !== '`') continue;
    const e = skipQuoted(m, j);
    if (e < 0) return null;
    // 매크로 인자 자리의 `…` 는 문자열이 아니라 JS 식이다 (<<link `'Buy and send …' + $n`>>).
    // 안쪽을 글로 나누면 식의 따옴표가 깨진다. 식 안의 `…` (either(`…`), <<print `…`>>)는 템플릿 문자열이라 글로 본다.
    const exprArg = c === '`' && depth <= 0 && !JS_ARGS.has(bare);
    if (!exprArg && !inRun(j) && nestedCandidate(m, j, e)) spans.push([j, e, null]);
    j = e - 1;
  }
  for (const r of runs) spans.push([r.a, r.e, r]);
  spans.sort((x, y) => x[0] - y[0]);
  if (!spans.length) return null;
  const out = [];
  let k = 0;
  for (const [a, e, run] of spans) {
    if (run) {
      // 이어 붙인 식 전체가 한 조각. 번역하면 식을 새로 만든다 (makeUnits → concat 단위)
      out.push({ t: 'code', s: m.slice(k, a), k: 'struct' });
      const ops = run.ops.map((o) => ({ type: o.type, s: m.slice(o.a, o.e) }));
      out.push({ t: 'concat', s: m.slice(a, e), ops });
      k = e;
      continue;
    }
    out.push({ t: 'code', s: m.slice(k, a + 1), k: 'struct' });
    for (const p of tokenize(m.slice(a + 1, e - 1), widgets)) out.push({ ...p, lit: true });
    k = e - 1;
  }
  out.push({ t: 'code', s: m.slice(k), k: 'struct' });
  return out;
}

/** 'maybe' 매크로: 같은 줄에서 문장과 붙어 있으면 문장 안(inline), 아니면 구조 */
function resolveMaybe(pieces) {
  const hasWords = (p) => (p.t === 'text' && /\S/.test(p.s) && LETTERS.test(p.s)) || p.t === 'label';
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i];
    if (p.t !== 'code' || p.k !== 'maybe') continue;
    if (p.drop) {
      p.k = 'inline';
      continue;
    }
    let near = false;
    for (const dir of [-1, 1]) {
      for (let j = i + dir; j >= 0 && j < pieces.length; j += dir) {
        const q = pieces[j];
        if (q.t === 'code' && q.k === 'struct') break;
        if (q.t === 'label') break;
        if (hasWords(q)) {
          near = true;
          break;
        }
      }
      if (near) break;
    }
    p.k = near ? 'inline' : 'struct';
  }
}

/**
 * 조각 → 번역 단위.
 * 단위: { idx: [조각 번호], lead, trail, src(자리표시 문장), ph: [{code, drop, html}], label?, quote?, bare? }
 * 문장 단위는 구조 코드 사이의 (문장 + 문장 안 코드) 묶음. 링크 라벨은 따로 한 단위.
 */
export function makeUnits(pieces) {
  const units = [];
  let cur = [];
  const close = () => {
    if (cur.length) units.push(buildUnit(pieces, cur));
    cur = [];
  };
  pieces.forEach((p, i) => {
    if (p.t === 'label') {
      close();
      units.push(buildLabelUnit(p, i));
    } else if (p.t === 'concat') {
      close();
      units.push(buildConcatUnit(p, i));
    } else if (p.t === 'code' && p.k === 'struct') {
      close();
    } else {
      cur.push(i);
    }
  });
  close();
  return units.filter(Boolean);
}

function buildLabelUnit(p, i) {
  const m = p.s.match(/^(\s*)([\s\S]*?)(\s*)$/);
  return { idx: [i], lead: m[1], trail: m[3], src: m[2], ph: [], label: true, quote: p.quote, bare: p.bare, lit: !!p.lit };
}

/** 이어 붙인 식 → 단위. 문자열 조각은 문장, 값은 자리표시 ("Grab ⟦1|pronouns.his⟧ ⟦2|penis⟧") */
function buildConcatUnit(p, i) {
  let src = '';
  const ph = [];
  for (const o of p.ops) {
    if (o.type === 'lit') src += o.s.slice(1, -1);
    else {
      ph.push({ code: o.s, drop: PRONOUN_EXPR.test(o.s), html: false });
      src += `⟦${ph.length}|${concatHint(o.s)}⟧`;
    }
  }
  const m = src.match(/^(\s*)([\s\S]*?)(\s*)$/);
  return { idx: [i], lead: m[1], trail: m[3], src: m[2], ph, concat: true };
}

function buildUnit(pieces, idx) {
  let src = '';
  const ph = [];
  for (const i of idx) {
    const p = pieces[i];
    if (p.t === 'text') src += p.s;
    else {
      ph.push({ code: p.s, drop: !!p.drop, html: !!p.html });
      src += `⟦${ph.length}|${p.hint}⟧`;
    }
  }
  // 문장 글자가 없으면 번역하지 않는다
  const words = src.replace(/⟦[^⟧]*⟧/g, '');
  if (!LETTERS.test(words)) return null;
  // 제대로 못 읽은 코드 조각이 문장처럼 보이는 경우: 건드리지 않는다
  if (/<<|>>|\[\[|\]\]/.test(words)) return null;
  const m = src.match(/^(\s*)([\s\S]*?)(\s*)$/);
  const lit = idx.some((i) => pieces[i].lit);
  return lit ? { idx, lead: m[1], trail: m[3], src: m[2], ph, lit } : { idx, lead: m[1], trail: m[3], src: m[2], ph };
}

const PH_RE = /⟦(\d+)(?:\|[^⟧]*)?⟧/g;

/**
 * 번역문 검사. 문제가 있으면 이유 문자열, 없으면 null.
 */
export function checkTranslation(unit, ko) {
  if (typeof ko !== 'string' || !ko.trim()) return 'empty';
  if (/<<|>>|\[\[|\]\]|(^|[^\w])\$[A-Za-z]|<\/?[A-Za-z][^>]*>/.test(ko.replace(PH_RE, ''))) return 'code-in-text';
  if (unit.label) {
    if (PH_RE.test(ko)) return 'placeholder-in-label';
    PH_RE.lastIndex = 0;
    if (/[|\]\[]|->|<-/.test(ko)) return 'link-syntax-in-label';
    if (unit.quote && ko.includes(unit.quote)) return 'quote-in-label';
    if (ko.includes('\\')) return 'backslash-in-label';
    return null;
  }
  const seen = new Map();
  const order = [];
  for (const m of ko.matchAll(PH_RE)) {
    const n = Number(m[1]);
    if (n < 1 || n > unit.ph.length) return `unknown-placeholder-${n}`;
    seen.set(n, (seen.get(n) || 0) + 1);
    order.push(n);
  }
  for (let n = 1; n <= unit.ph.length; n++) {
    const c = seen.get(n) || 0;
    if (c > 1) return `duplicate-placeholder-${n}`;
    if (c === 0 && !unit.ph[n - 1].drop) return `missing-placeholder-${n}`;
  }
  // 문장 안 HTML 태그는 원래 순서를 지켜야 한다 (<span>…</span> 짝)
  const html = order.filter((n) => unit.ph[n - 1].html);
  for (let k = 1; k < html.length; k++) if (html[k] < html[k - 1]) return 'html-order';
  return null;
}

/** 번역문의 자리표시를 원래 코드로 되돌린다 (검사를 통과한 번역만) */
export function restore(unit, ko) {
  if (unit.concat) {
    // 문자열 조각과 값을 번역 어순대로 다시 이어 붙인 식: "" + $x + " 텍스트"
    const parts = [];
    let last = 0;
    // 소유격 대명사 값 뒤에 붙인 '의'는 뺀다 (값이 이미 "그의"가 된다)
    const text = (unit.lead + ko + unit.trail).replace(PH_RE, (all, n) => all + '\u0000').replace(/(⟦(\d+)(?:\|[^⟧]*)?⟧)\u0000의/g, (all, ph, n) =>
      /his$/i.test(unit.ph[Number(n) - 1].code) && unit.ph[Number(n) - 1].drop ? ph : ph + '의').replace(/\u0000/g, '');
    for (const m of text.matchAll(PH_RE)) {
      parts.push(JSON.stringify(text.slice(last, m.index)));
      const ph = unit.ph[Number(m[1]) - 1];
      parts.push(ph.drop ? pronounExpr(ph.code) : ph.code);
      last = m.index + m[0].length;
    }
    parts.push(JSON.stringify(text.slice(last)));
    return parts.filter((x, n) => !(x === '""' && n > 0 && n === parts.length - 1)).join(' + ');
  }
  const body = unit.label ? ko : ko.replace(PH_RE, (_, n) => unit.ph[Number(n) - 1].code);
  return unit.lead + body + unit.trail;
}

/**
 * 번역을 끼워 넣은 새 본문. translations: Map(unit 번호 → 한국어), 없거나 검사 실패면 원문 유지.
 * 반환: { text, applied, skipped: [{unit, reason}] }
 */
// 자리표시 바로 뒤에 조사를 한쪽만 쓴 경우(⟦1⟧가) 받침에 맞게 고를 수 있도록 {이/가} 형태로 바꾼다.
const PARTICLE_PAIRS = [
  ['이에요', '예요'], ['이었', '였'], ['이랑', '랑'], ['이나', '나'], ['이라', '라'], ['으로', '로'],
  ['이', '가'], ['을', '를'], ['은', '는'], ['과', '와'], ['아', '야'],
];
const PARTICLE_FORMS = new Map();
for (const [a, b] of PARTICLE_PAIRS) {
  PARTICLE_FORMS.set(a, `{${a}/${b}}`);
  PARTICLE_FORMS.set(b, `{${a}/${b}}`);
}
const PARTICLE_RE = new RegExp(
  `(⟦\\d+(?:\\|[^⟧]*)?⟧)(${[...PARTICLE_FORMS.keys()].sort((x, y) => y.length - x.length).join('|')})(?=[\\s.,!?…"'”’)\\]~-]|$)`,
  'g',
);
export function normalizeParticles(ko, unit) {
  // 여는 HTML 태그(<span ...>) 뒤의 '이'는 조사가 아니라 '이 물은'의 '이'다. 글자를 내지 않는 자리표시는 건너뛴다.
  const opensTag = (ph) => {
    const n = Number((ph.match(/^⟦(\d+)/) || [])[1]);
    const p = unit && unit.ph && unit.ph[n - 1];
    return !!(p && p.html && /^<[A-Za-z]/.test(p.code));
  };
  return ko
    .replace(/^\s*\(link\)\s*/, '') // 입력의 (link) 표시를 그대로 따라 쓴 경우
    .replace(/(⟦\d+(?:\|[^⟧]*)?⟧)(이|을|은|과|으로|아)\((가|를|는|와|로|야)\)/g, (m, ph, a, b) => `${ph}{${a}/${b}}`) // 을(를) 형태
    .replace(/(⟦\d+(?:\|[^⟧]*)?⟧)(가|를|는|와|로|야)\((이|을|은|과|으로|아)\)/g, (m, ph, b, a) => `${ph}{${a}/${b}}`) // 와(과) 형태
    .replace(/(⟦\d+(?:\|[^⟧]*)?⟧)\(으\)로/g, (m, ph) => `${ph}{으로/로}`) // (으)로
    .replace(/(⟦\d+(?:\|[^⟧]*)?⟧)\(이\)([가-힣]+)/g, (m, ph, b) => `${ph}{이${b}/${b}}`) // (이)라고
    .replace(PARTICLE_RE, (m, ph, p) => (opensTag(ph) ? m : ph + PARTICLE_FORMS.get(p)));
}

/** 코드 문자열 안에 들어갈 번역문: 따옴표는 둥근 따옴표로, 역슬래시는 뺀다 (자리표시는 따옴표가 없다) */
export function literalSafe(ko) {
  let open = true;
  return ko
    .replace(/\\/g, '')
    .replace(/"/g, () => ((open = !open) ? '”' : '“'))
    .replace(/'/g, '’')
    .replace(/`/g, '’');
}

export function applyTranslations(pieces, units, translations) {
  const repl = new Map(); // 조각 번호 → 대체 문자열 ('' = 지움)
  const skipped = [];
  let applied = 0;
  units.forEach((u, n) => {
    let ko = translations.get(n);
    if (ko === undefined) return;
    ko = normalizeParticles(ko, u);
    if (u.lit || u.concat) ko = literalSafe(ko);
    const why = checkTranslation(u, ko);
    if (why) {
      skipped.push({ unit: n, reason: why });
      return;
    }
    applied++;
    let out = restore(u, ko);
    if (u.label && u.bare) out = out + '|' + pieces[u.idx[0]].s; // [[Target]] → [[번역|Target]]
    repl.set(u.idx[0], out);
    for (const i of u.idx.slice(1)) repl.set(i, '');
  });
  const text = pieces.map((p, i) => (repl.has(i) ? repl.get(i) : p.s)).join('');
  return { text, applied, skipped };
}

/** 위젯 이름 모음 (<<widget "이름">>) */
export function collectWidgets(passages) {
  const set = new Set();
  for (const p of passages) for (const m of p.text.matchAll(/<<widget\s+["']([^"']+)["']/g)) set.add(m[1]);
  return set;
}
