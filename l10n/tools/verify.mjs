// 번역 검수: 번역 메모리의 (영어, 한국어) 짝을 값싼 모델에게 보여 주고, 다른 줄 번역이 밀려 들어갔거나
// 내용이 빠졌거나 영어가 남은 단위만 골라 받는다(ko/verify.json). 고른 단위는 redo 단계에서 다시 번역한다.
import { sha } from './game.mjs';
import { MODELS, usageCost } from './plan.mjs';

export const VERIFY_SYSTEM = `You are checking an English → Korean translation of the text-based adult game "Degrees of Lewdity". All characters are adults. You do not translate; you only report broken units.

Each request lists numbered units from game passages in reading order. Every unit shows the English source (EN) and the stored Korean translation (KO). Placeholders like ⟦3|he⟧ stand for game code; KO may move or drop pronoun placeholders, and {이/가}-style particle pairs are intentional.

Report a unit only when its KO is clearly broken:
- "other": KO translates a different unit (often the neighbour above or below: the translations slid by one or more lines), or a different sentence altogether.
- "missing": KO leaves out a whole sentence or a clear part of the meaning of EN.
- "english": KO leaves English words that should have been translated (well-known loanwords and names are fine).
- "wrong": KO means something clearly different from EN in this context. Buttons and links (marked (link)) count here too: a UI button "Help" that opens instructions must not be "돕는다" (to help someone).

Do not report style, word choice, honorifics, tone, explicitness, or small liberties. When in doubt, do not report.

Return JSON {"bad":[{"i":<unit number>,"why":"other|missing|english|wrong"}]} with only the broken units. Return {"bad":[]} when everything is fine.`;

export const VERIFY_SCHEMA = {
  type: 'object',
  properties: {
    bad: {
      type: 'array',
      items: {
        type: 'object',
        properties: { i: { type: 'integer' }, why: { type: 'string', enum: ['other', 'missing', 'english', 'wrong'] } },
        required: ['i', 'why'],
        additionalProperties: false,
      },
    },
  },
  required: ['bad'],
  additionalProperties: false,
};

/**
 * 검수 요청 묶음. 패시지 순서대로, 번역 메모리에 있는 단위만(사람이 고친 것·이미 검수한 요청은 빼고).
 * opts: { tm: Map, skip: Set(해시), done: Set(cid), maxChars, names?, only?: Set(해시) (이 단위만) }
 * 반환: [{ cid, body, items: [[번호, 해시]], chars }]
 */
export function verifyRequests(index, { tm, skip = new Set(), done = new Set(), maxChars = 14000, names, only } = {}) {
  const want = names ? new Set(names) : null;
  const seen = new Set();
  const out = [];
  let cur = null;
  const push = () => {
    if (cur && cur.items.length) {
      cur.cid = 'v' + sha(cur.items.map((x) => x[1]).join(','), 20);
      if (!done.has(cur.cid)) out.push(cur);
    }
    cur = null;
  };
  for (const p of index.passages) {
    if (want && !want.has(p.name)) continue;
    let header = false;
    for (const u of p.list) {
      if (seen.has(u.hash) || skip.has(u.hash) || !tm.has(u.hash) || (only && !only.has(u.hash))) continue;
      seen.add(u.hash);
      const ko = tm.get(u.hash);
      const line = `[N]${u.label ? ' (link)' : ''}\nEN: ${u.src}\nKO: ${ko}\n`;
      if (cur && cur.chars + line.length > maxChars) push();
      if (!cur) {
        cur = { cid: '', body: '', items: [], chars: 0 };
        header = false;
      }
      if (!header) {
        cur.body += `### Passage: ${p.name}\n`;
        header = true;
      }
      const n = cur.items.length + 1;
      cur.items.push([n, u.hash]);
      cur.body += line.replace('[N]', `[${n}]`);
      cur.chars += line.length;
    }
  }
  push();
  return out;
}

export function verifyParams(model, req) {
  const m = MODELS[model];
  return {
    model: m.id,
    max_tokens: 4000,
    system: [{ type: 'text', text: VERIFY_SYSTEM, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: req.body }],
    ...m.params,
    output_config: { ...(m.params.output_config || {}), format: { type: 'json_schema', schema: VERIFY_SCHEMA } },
  };
}

/** 비용 추정: 영어·한국어가 섞여 글자 2.2자당 1토큰, 출력은 단위 10개에 1개꼴로 잡는다 */
export function verifyEstimate(model, reqs) {
  let inTok = 0;
  let outTok = 0;
  for (const r of reqs) {
    inTok += r.body.length / 2.2;
    outTok += 20 + r.items.length * 1.5;
  }
  outTok *= 1 + MODELS[model].thinkingOverhead;
  const sys = (VERIFY_SYSTEM.length / 3.2) * reqs.length;
  const usd = usageCost(model, { input_tokens: inTok, output_tokens: outTok, cache_read_input_tokens: sys });
  return { requests: reqs.length, inTok: Math.round(inTok + sys), outTok: Math.round(outTok), usd };
}

/** 검수 결과 한 건 → [[해시, 이유]] (잘못 고른 번호는 버린다) */
export function verifyResult(req, data) {
  const byN = new Map(req.items);
  const bad = [];
  for (const x of (data && data.bad) || []) if (byN.has(x.i)) bad.push([byN.get(x.i), x.why]);
  return bad;
}
