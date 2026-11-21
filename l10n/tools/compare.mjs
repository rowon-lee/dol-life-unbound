// 시험 번역 비교 페이지: 영어 원문과 모델별 번역을 패시지별로 나란히 보여 주는 HTML 한 장.
//   node l10n/tools/compare.mjs --game <zip|html|html.gz> [--ko l10n/ko] [--out dist/l10n-compare.html]
// 결과 HTML에는 게임 원문이 들어가므로 저장소에 커밋하지 않는다(dist/는 gitignore).
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGame } from './game.mjs';
import { indexGame } from './plan.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const MODEL_ORDER = ['opus', 'sonnet', 'haiku'];

const readJson = (p, d) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : d);

/** 비교 데이터 만들기 (HTML과 분리해서 테스트하기 쉽게) */
export function compareData(index, koDir) {
  const names = readJson(join(koDir, 'pilot', 'passages.json'), []);
  // 기본 모델 순서 + 예전 시험 결과(sonnet-v1 등)는 뒤에
  const files = existsSync(join(koDir, 'pilot'))
    ? readdirSync(join(koDir, 'pilot')).filter((f) => f.endsWith('.json') && f !== 'passages.json').map((f) => f.slice(0, -5))
    : [];
  const rank = (m) => (MODEL_ORDER.includes(m) ? MODEL_ORDER.indexOf(m) : MODEL_ORDER.length);
  const models = files.sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1));
  const tm = Object.fromEntries(models.map((m) => [m, readJson(join(koDir, 'pilot', `${m}.json`), {})]));
  const failures = readJson(join(koDir, 'failures.json'), {});
  const state = readJson(join(koDir, 'state.json'), { batches: [] });
  // 모델별 비용은 가장 최근 시험 작업의 것만 (예전 결과 파일은 비용 표시 없음)
  const cost = {};
  const lastJob = {};
  for (const b of state.batches || []) if (b.kind === 'pilot') lastJob[b.model] = b.job;
  for (const b of state.batches || []) {
    if (b.kind !== 'pilot' || b.job !== lastJob[b.model]) continue;
    cost[b.model] = (cost[b.model] || 0) + (b.costUSD ?? 0);
  }
  const byName = new Map(index.passages.map((p) => [p.name, p]));
  const passages = [];
  const stats = Object.fromEntries(models.map((m) => [m, { ok: 0, fail: 0, chars: 0 }]));
  for (const name of names) {
    const p = byName.get(name);
    if (!p) continue;
    const seen = new Set();
    const rows = [];
    for (const u of p.list) {
      if (seen.has(u.hash)) continue;
      seen.add(u.hash);
      const ko = {};
      for (const m of models) {
        const t = tm[m][u.hash];
        if (t != null) {
          ko[m] = t;
          stats[m].ok++;
          stats[m].chars += t.length;
        } else {
          ko[m] = null;
          stats[m].fail++;
        }
      }
      const f = failures[u.hash];
      rows.push({ en: u.src, label: u.label, ko, why: f ? f.last : null });
    }
    passages.push({ name, rows });
  }
  // 전체 번역 비용 어림: 시험에 쓴 돈 × (전체 고유 문장 글자 수 / 시험 고유 글자 수)
  let totalChars = 0;
  for (const u of index.byHash.values()) totalChars += u.src.length;
  const pilotSeen = new Map();
  for (const p of passages) for (const r of p.rows) pilotSeen.set((r.label ? 'L' : 'T') + r.en, r.en.length);
  let pilotChars = 0;
  for (const n of pilotSeen.values()) pilotChars += n;
  return { models, passages, stats, cost, totalChars, pilotChars, glossary: readJson(join(koDir, 'glossary.json'), []) };
}

function arg(name, d) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : d;
}

function main() {
  const game = loadGame(arg('game', join(ROOT, 'game', 'game.zip')));
  const koDir = arg('ko', join(ROOT, 'l10n', 'ko'));
  const out = arg('out', join(ROOT, 'dist', 'l10n-compare.html'));
  const data = compareData(indexGame(game), koDir);
  const tpl = readFileSync(join(ROOT, 'l10n', 'tools', 'compare.html'), 'utf8');
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, tpl.replace('/*__DATA__*/null', json));
  console.log(`만들었어요: ${out} (패시지 ${data.passages.length}개, 모델 ${data.models.join(', ')})`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
