// 번역 요청 만들기: 패시지 → 단위 → (번역 메모리에 없는 것만) 요청 묶음, 프롬프트, 비용 추정.
import { tokenize, makeUnits, collectWidgets } from './twee.mjs';
import { sha } from './game.mjs';

/** 모델 별칭 → API 설정. 가격은 100만 토큰당 달러(표준가). 배치는 이 값의 절반. */
export const MODELS = {
  opus: {
    id: 'claude-opus-5-5',
    price: { in: 4, out: 20, cacheRead: 0.2, cacheWrite: 5 },
    // Opus 5.5는 thinking을 끌 수 없다. effort를 낮춰 생각을 줄인다.
    params: { output_config: { effort: 'low' } },
    thinkingOverhead: 0.3,
  },
  sonnet: {
    id: 'claude-sonnet-5-5',
    price: { in: 2, out: 10, cacheRead: 0.1, cacheWrite: 2.5 },
    params: { thinking: { type: 'between_tools' } },
    thinkingOverhead: 0,
  },
  haiku: {
    id: 'claude-haiku-5-5',
    price: { in: 0.1, out: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
    params: { thinking: { type: 'disabled' } },
    thinkingOverhead: 0,
  },
};
export const BATCH_DISCOUNT = 0.5;

/** usage → 달러 (배치 할인 포함) */
export function usageCost(model, u) {
  const p = MODELS[model].price;
  const usd =
    ((u.input_tokens || 0) * p.in +
      (u.output_tokens || 0) * p.out +
      (u.cache_read_input_tokens || 0) * p.cacheRead +
      (u.cache_creation_input_tokens || 0) * p.cacheWrite) /
    1e6;
  return usd * BATCH_DISCOUNT;
}

/**
 * 게임 → 패시지별 단위 목록. 단위 해시 = 자리표시 문장(+라벨 여부)의 해시.
 * 반환: { passages: [{name, tags, units: [{hash, src, label}]}], byHash: Map(hash → unit 객체) }
 */
export function indexGame(game) {
  const widgets = collectWidgets(game.passages);
  const names = game.passages.map((p) => p.name);
  const passages = [];
  const byHash = new Map();
  for (const p of game.passages) {
    const pieces = tokenize(p.text, widgets);
    // 패시지 이름을 만드는 식("Tutorial " + _x)은 번역하면 이동이 깨진다
    for (const pc of pieces) {
      if (pc.t !== 'concat') continue;
      // 식 모양(문자열은 그대로, 값은 아무 글자)과 통째로 맞는 패시지 이름이 있으면 건드리지 않는다
      const re = new RegExp('^' + pc.ops.map((o) => (o.type === 'lit' ? o.s.slice(1, -1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '.+')).join('') + '$');
      if (names.some((n) => re.test(n))) Object.assign(pc, { t: 'code', k: 'struct' });
    }
    const units = makeUnits(pieces);
    const list = units.map((u) => {
      const hash = unitHash(u);
      if (!byHash.has(hash)) byHash.set(hash, u);
      return u.concat ? { hash, src: u.src, label: false, concat: true } : { hash, src: u.src, label: !!u.label };
    });
    passages.push({ name: p.name, tags: p.tags, pieces, units, list });
  }
  return { passages, byHash, widgets, start: game.start };
}

export function unitHash(u) {
  return sha((u.label ? 'L\u0000' : 'T\u0000') + u.src);
}

/** 시험 번역용 패시지 고르기: 문장이 적당히 있는 일반 패시지를 이름 해시 순으로 고르게 */
export function pickPilot(index, n = 50) {
  const cands = index.passages.filter((p) => {
    if (/widget/.test(p.tags)) return false;
    const chars = p.list.reduce((a, u) => a + u.src.length, 0);
    return chars >= 600 && chars <= 5000 && p.list.length >= 4;
  });
  return cands
    .map((p) => ({ p, k: sha('pilot:' + p.name) }))
    .sort((a, b) => (a.k < b.k ? -1 : 1))
    .slice(0, n)
    .map((x) => x.p.name);
}

/**
 * 요청 묶음 만들기.
 * opts: { names?: 패시지 이름 목록(없으면 전체), done: Set(이미 번역된 해시), maxChars, limit }
 * 반환: [{ cid, passages: [이름], items: [{ i, hash, src, label }] }]
 */
export function planRequests(index, { names, done = new Set(), maxChars = 6000, limit = Infinity } = {}) {
  const want = names ? new Set(names) : null;
  const taken = new Set();
  const reqs = [];
  let cur = null;
  const push = () => {
    if (cur && cur.items.length) reqs.push(cur);
    cur = null;
  };
  outer: for (const p of index.passages) {
    if (want && !want.has(p.name)) continue;
    const items = [];
    for (const u of p.list) {
      if (done.has(u.hash) || taken.has(u.hash)) continue;
      taken.add(u.hash);
      items.push(u);
    }
    if (!items.length) continue;
    // 큰 패시지는 여러 요청으로 나누고, 작은 패시지는 한 요청에 모은다
    let size = cur ? cur.chars : 0;
    for (const u of items) {
      if (!cur || size + u.src.length > maxChars) {
        push();
        if (reqs.length >= limit) break outer;
        cur = { cid: '', passages: [], groups: [], items: [], chars: 0 };
        size = 0;
      }
      if (cur.passages.at(-1) !== p.name) {
        cur.passages.push(p.name);
        cur.groups.push({ name: p.name, from: cur.items.length });
      }
      cur.items.push({ i: cur.items.length + 1, ...u });
      size += u.src.length;
      cur.chars = size;
    }
  }
  push();
  const out = reqs.slice(0, limit);
  out.forEach((r) => (r.cid = 'r' + sha(r.items.map((x) => x.hash).join(','), 20)));
  return out;
}

/** 한국어 번역 지시문 (모든 요청에 똑같이 들어가서 캐시된다) */
export const SYSTEM_PROMPT = `You are translating the English text of the text-based adult game "Degrees of Lewdity" into natural, fluent Korean for a Korean player. All characters in this game are adults (18+). Translate faithfully: keep every event, tone and level of explicitness as in the source, without censoring, softening, adding or explaining.

## Input
Each request holds numbered text units from one or more game passages, in reading order. Units under a passage header belong to that passage. Read the whole request first so the translation of each unit fits its context. Some consecutive units are alternative branches (only one is shown in game), so keep each unit self-contained.

Units marked (link) are clickable choices or buttons.

Units marked (pieces) are built by game code from text pieces and values: often combat action choices ("Grab ⟦1|pronouns.his⟧ ⟦2|penis⟧" → "⟦2⟧{을/를} 잡는다"), parts of the clothing or character descriptions, or short phrases that are joined to other text ("the ⟦1|description⟧" → "⟦1⟧", "and ⟦1|fullDescription⟧" → "그리고 ⟦1⟧"). Translate them as short Korean phrases in the same style as links. Values with pronoun hints (pronouns.his, _pron) can be dropped.

## Placeholders
Game code has been replaced by placeholders like ⟦3|he⟧. The part after | is only a hint showing what the code is; the number is what matters.
- Keep every placeholder exactly once, written as ⟦n⟧ or ⟦n|hint⟧. Never translate, change or invent placeholders.
- You may move placeholders to fit Korean word order.
- ⟦n|He⟧ (exactly "He", capital H) is not a pronoun: it prints the character's name or a short description such as "로빈" or "경찰관". Never drop it.
- Placeholders whose hint is a real pronoun (he, she, his, His, him, Him, himself, hers, hes, her, pher, phim, nnpc_he, nnpc_He, bhe, bHe, bhis, …) print Korean pronouns: "그"/"그녀"/"그것"/"그들" (his → "그의"/"그녀의", himself → "자신"). Korean usually omits pronouns, so drop these placeholders where natural, especially repeated subjects. When kept, use them like Korean words (e.g. "⟦2|his⟧ 손").
- Every other placeholder prints words decided at run time (a name, a noun like person/man/woman, a number, or a status notice).
- Whenever a particle directly follows ANY placeholder (pronouns and ⟦n|He⟧ included), write both forms in braces so the game picks the right one: {이/가}, {을/를}, {은/는}, {과/와}, {으로/로}, {아/야}, {이랑/랑}, {이나/나}. Never write a single form like ⟦1⟧가 or ⟦1⟧을(를). Example: "⟦1|person⟧{이/가} 웃는다."
- Placeholders with hints like stress, trauma, gstress, ltrauma, arousal, pain, pass, tearful are game effects or notices; keep them at the end of the sentence where they were.
- Never write SugarCube or HTML code yourself: no << >>, [[ ]], $variables or <tags>.

## Style
- Narration: plain declarative style (해라체: ~한다, ~했다), present tense like the source. The player character is "you": usually omit the subject; when it is needed, use "당신".
- Dialogue: natural spoken Korean in double quotes. Choose 반말 or 존댓말 from the relationship and keep it consistent for the same character: teachers, police and authority figures speak 반말 to the player; the player speaks 존댓말 to them; rude or threatening people use rough 반말; friends of the same age use 반말.
- Link units: short and natural. Actions as plain verb forms (Leave → "떠난다", Tease → "놀린다"), places and nouns as nouns (Next → "다음", Science classroom → "과학실").
- Keep numbers, times like (0:10), currency amounts and symbols as they are.
- Names: use the glossary when given. Otherwise transliterate names into Hangul (Robin → 로빈) and translate place descriptions by meaning.
- Sound effects and moans: use natural Korean equivalents.
- Do not leave English words untranslated except well-known loanwords.

## Output
Return JSON: {"t":[{"i":<unit number>,"ko":"<Korean text>"}, …]} with exactly one entry for every input unit, in order.`;

export const OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    t: {
      type: 'array',
      items: {
        type: 'object',
        properties: { i: { type: 'integer' }, ko: { type: 'string' } },
        required: ['i', 'ko'],
        additionalProperties: false,
      },
    },
  },
  required: ['t'],
  additionalProperties: false,
};

/** 요청에 나온 용어만 골라 넣는다 */
export function glossaryFor(req, glossary) {
  if (!glossary || !glossary.length) return [];
  const text = req.items.map((x) => x.src).join('\n');
  return glossary.filter((g) => g.en && g.ko && new RegExp(`\\b${escapeRe(g.en)}\\b`).test(text));
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function userMessage(req, glossary) {
  let s = '';
  const terms = glossaryFor(req, glossary);
  if (terms.length) {
    s += 'Glossary (always use these Korean renderings):\n';
    for (const g of terms) s += `${g.en} = ${g.ko}${g.note ? ` (${g.note})` : ''}\n`;
    s += '\n';
  }
  req.groups.forEach((g, k) => {
    const end = k + 1 < req.groups.length ? req.groups[k + 1].from : req.items.length;
    s += `### Passage: ${g.name}\n`;
    for (const it of req.items.slice(g.from, end)) s += `[${it.i}]${it.label ? ' (link)' : it.concat ? ' (pieces)' : ''} ${it.src}\n`;
    s += '\n';
  });
  return s;
}

/** 배치 요청 하나의 params */
export function requestParams(model, req, glossary) {
  const m = MODELS[model];
  return {
    model: m.id,
    max_tokens: 16000,
    system: [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: userMessage(req, glossary) }],
    ...m.params,
    output_config: { ...(m.params.output_config || {}), format: { type: 'json_schema', schema: OUTPUT_SCHEMA } },
  };
}

/**
 * 비용 추정(보수적으로). 영어 약 3.2자/토큰, 한국어 출력은 영어 입력 토큰의 2배로 잡는다.
 */
export function estimateCost(model, reqs, glossary) {
  const m = MODELS[model];
  const sysTok = SYSTEM_PROMPT.length / 3.2;
  let inTok = 0;
  let outTok = 0;
  for (const r of reqs) {
    inTok += userMessage(r, glossary).length / 3.2;
    outTok += (r.chars / 3.2) * 2 + r.items.length * 8;
  }
  outTok *= 1 + m.thinkingOverhead;
  // 첫 요청은 캐시 쓰기, 나머지는 절반만 캐시가 맞는다고 가정
  const cacheRead = sysTok * reqs.length * 0.5;
  const plainSys = sysTok * reqs.length * 0.5;
  const usd = usageCost(model, {
    input_tokens: inTok + plainSys,
    output_tokens: outTok,
    cache_read_input_tokens: cacheRead,
  });
  return { requests: reqs.length, inTok: Math.round(inTok + sysTok * reqs.length), outTok: Math.round(outTok), usd };
}
