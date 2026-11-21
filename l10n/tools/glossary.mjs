// 용어집: 게임에서 후보를 뽑고(무료), Claude에게 번역안을 받는다.

/** 자주 쓰는 능력치·상태 이름 (사이드바와 본문에 계속 나온다) */
const STATS = [
  'Stress', 'Trauma', 'Arousal', 'Fatigue', 'Tiredness', 'Pain', 'Control', 'Awareness', 'Purity', 'Allure',
  'Willpower', 'Beauty', 'Physique', 'Suspicion', 'Delinquency', 'Status', 'Crime', 'Love', 'Lust', 'Dominance',
  'Trust', 'Jealousy', 'Rage', 'Corruption', 'Submissiveness', 'Insecurity', 'Hallucinations', 'Skulduggery',
  'Athletics', 'Swimming', 'Dancing', 'Tending', 'Housekeeping', 'Seduction', 'Science', 'Maths', 'English', 'History',
];

const STOP = new Set(
  (
    'The A An And But Or If You Your You\'re It It\'s Its He She His Her They Their Them We Our I My Me This That These ' +
    'Those There Here What When Where Who Why How Then As At In On Of To For With From By Not No Yes Oh Ah Um Hey ' +
    'Please Thank Thanks Okay OK Well So Just Now Still Even Maybe Sorry Good Come Go Let Don\'t Can\'t Is Are Was ' +
    'Do Does Did Have Has Had Be Been Will Would Could Should May Might Must One Two Three All Some Any Every Each ' +
    'Mr Mrs Ms Miss Sir Madam Dr Doctor Next Leave Back Stay'
  ).split(' '),
);

/** NPC 이름 목록 (setup.NPCNameList) */
export function npcNames(passages) {
  for (const p of passages) {
    const m = p.text.match(/setup\.NPCNameList\s*(?:to|=)\s*\[([^\]]*)\]/);
    if (m) return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  }
  return [];
}

/**
 * 후보 뽑기: NPC 이름 + 능력치 + 문장 중간에 자주 나오는 대문자 낱말/구 + 자주 나오는 링크 문구.
 * 반환: [{ en, kind, count, example }]
 */
export function glossaryCandidates(index, passages, { minCount = 12, maxProper = 350, maxLinks = 80 } = {}) {
  const out = new Map();
  const add = (en, kind, count, example) => {
    if (!out.has(en)) out.set(en, { en, kind, count, example });
  };
  for (const n of npcNames(passages)) add(n, 'npc', 0, '');
  for (const s of STATS) add(s, 'stat', 0, '');

  const counts = new Map();
  const examples = new Map();
  const linkCounts = new Map();
  const lower = new Map(); // 소문자로도 자주 쓰이면 고유명사가 아니다
  for (const p of index.passages) {
    for (const u of p.list) {
      if (u.label) {
        linkCounts.set(u.src, (linkCounts.get(u.src) || 0) + 1);
        continue;
      }
      const text = u.src.replace(/⟦[^⟧]*⟧/g, ' ');
      // 문장 첫 낱말은 빼고, 대문자로 시작하는 1~3 낱말 묶음
      for (const m of text.matchAll(/\b[a-z]+\b/g)) lower.set(m[0], (lower.get(m[0]) || 0) + 1);
      for (const m of text.matchAll(/(?<![.!?"“]\s)(?<!^)\b([A-Z][a-z]+(?:\s+(?:of\s+|the\s+)?[A-Z][a-z]+){0,2})(?:'s)?\b/g)) {
        const w = m[1].replace(/\s+/g, ' ');
        if (STOP.has(w) || STOP.has(w.split(' ')[0])) continue;
        counts.set(w, (counts.get(w) || 0) + 1);
        if (!examples.has(w)) examples.set(w, text.slice(Math.max(0, m.index - 60), m.index + w.length + 60).trim());
      }
    }
  }
  [...counts]
    .filter(([w, c]) => c >= minCount && (w.includes(' ') || (lower.get(w.toLowerCase()) || 0) < c * 0.3))
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxProper)
    .forEach(([w, c]) => add(w, 'proper', c, examples.get(w)));
  [...linkCounts]
    .filter(([w]) => w.length <= 40)
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxLinks)
    .forEach(([w, c]) => add(w, 'link', c, ''));
  return [...out.values()];
}

export const GLOSSARY_SYSTEM = `You are preparing a Korean translation glossary for the English text game "Degrees of Lewdity" (set in the English town of Bailey's orphanage, a school, a forest, a seaside town; adult characters only). The glossary keeps names and recurring terms consistent across a large translation.

For each candidate, decide whether it is a real recurring term worth fixing (a person's name, a place, an institution, a creature, an item, a stat, a game mechanic, or a frequent UI choice). Drop ordinary words that only happen to be capitalized.

Rules:
- People's names: transliterate by English pronunciation into standard Korean (Robin → 로빈, Whitney → 휘트니, Kylar → 카일러). Titled names keep the title in Korean order (Doctor Harper → 하퍼 박사).
- Places: translate the generic part by meaning and transliterate the proper part (Domus Street → 도무스 거리, the Forest → 숲). Keep it short and natural.
- Stats and mechanics: use short, clear Korean words a Korean gamer would understand (Stress → 스트레스, Trauma → 트라우마, Arousal → 흥분, Purity → 순결).
- Link candidates are clickable choices: short plain verb forms for actions (Leave → 떠난다), nouns for places/things (Next → 다음).
- note: a very short Korean note only when the choice needs a reason (otherwise empty string).

Return JSON {"terms":[{"en":"…","ko":"…","kind":"npc|place|stat|item|creature|group|mechanic|link|other","note":"…"}]} with only the terms you keep.`;

export const GLOSSARY_SCHEMA = {
  type: 'object',
  properties: {
    terms: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          en: { type: 'string' },
          ko: { type: 'string' },
          kind: { type: 'string' },
          note: { type: 'string' },
        },
        required: ['en', 'ko', 'kind', 'note'],
        additionalProperties: false,
      },
    },
  },
  required: ['terms'],
  additionalProperties: false,
};

/** 후보를 요청 여러 개로 나눈다 (한 요청 약 150개) */
export function glossaryRequests(cands, per = 150) {
  const reqs = [];
  for (let i = 0; i < cands.length; i += per) {
    const part = cands.slice(i, i + per);
    const body =
      'Candidates (kind, count in text, example context):\n' +
      part.map((c) => `- ${c.en} [${c.kind}${c.count ? `, ${c.count}` : ''}]${c.example ? ` — "${c.example}"` : ''}`).join('\n');
    reqs.push({ cid: `g${String(reqs.length).padStart(3, '0')}`, body, size: part.length });
  }
  return reqs;
}
