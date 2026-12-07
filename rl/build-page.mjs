// 학습 보기 화면 만들기: node rl/build-page.mjs <run.json ...> [--out rl/out/page]
// worker.js = 모드(BOOT 함수) + env + agent + cats + 일꾼 코드. 브라우저가 eval 없이 그대로 돌린다.
// data.json = 학습 곡선, 리플레이(문장은 표로 묶어 줄임), 1년 살기, 다 배운 AI 가중치.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { modSource, GLOBALS } from './mod.mjs';
import { catOf, CATS } from './cats.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const oi = args.indexOf('--out');
const OUT = oi >= 0 ? args[oi + 1] : join(HERE, 'out', 'page');
const runs = args.filter((a, i) => a.endsWith('.json') && i !== oi + 1);
// 중간에 멈춘 학습은 로그(10판마다 한 줄)에서 곡선만 읽는다
const logs = args.filter((a) => a.endsWith('.log'));
const fromLog = (f) =>
  readFileSync(f, 'utf8')
    .split('\n')
    .map((l) => l.match(/^ep (\d+) .*?score (-?\d+) net £(-?\d+) rank (\d+) pass (\d+) rent (\d+)\/(\d+)/))
    .filter(Boolean)
    .map((m) => [+m[1], +m[2], +m[5], +m[6], +m[7], +m[4], +m[3]]);
mkdirSync(OUT, { recursive: true });

// ES 모듈 → 일반 스크립트 조각
const plain = (file) =>
  readFileSync(join(HERE, file), 'utf8')
    .replace(/^import .*$/gm, '')
    .replace(/^export (?=(class|function|const|let) )/gm, '');

const worker = [
  '// 자동 생성: rl/build-page.mjs',
  'function BOOT(' + GLOBALS.join(', ') + ') {\n' + modSource() + '\n}',
  plain('plans.mjs'),
  plain('env.mjs'),
  plain('agent.mjs'),
  plain('cats.mjs'),
  readFileSync(join(HERE, 'page', 'worker-main.js'), 'utf8'),
].join('\n;\n');
writeFileSync(join(OUT, 'worker.js'), worker);

/** 리플레이 걸음들을 줄인다: 문장은 표에 한 번만 */
function pack(log, table) {
  const id = (s) => {
    if (!s) return -1;
    let i = table.idx.get(s);
    if (i == null) {
      i = table.list.length;
      table.list.push(s);
      table.idx.set(s, i);
    }
    return i;
  };
  return log.map((s) => [s.t, s.end, catOf(s.key, s.notes), id(s.place), id(s.act), id(s.result), id((s.notes || []).join(' ')), s.score, s.money]);
}

if (runs.length) {
  const data = runs.map((f) => JSON.parse(readFileSync(f, 'utf8')));
  // 다 배운 AI를 1년 살게 한 점수가 가장 높은 학습을 보여 준다
  const tail = (r) => r.longRun.score;
  let best = 0;
  data.forEach((r, i) => {
    if (tail(r) > tail(data[best])) best = i;
  });
  const table = { list: [], idx: new Map() };
  const B = data[best];
  const out = {
    cats: CATS,
    days: B.days,
    episodes: B.episodes,
    best,
    // [판, 점수, 기절, 집세 낸, 못 낸, 직급, 순자산]
    curves: data.map((r) => r.curve.map((c) => [c.ep, c.score, c.passouts, c.rentPaid, c.rentMissed, c.rank, c.net])).concat(logs.map(fromLog)),
    partial: logs.map((f) => fromLog(f).slice(-1)[0][0]),
    replays: B.replays.map((r) => ({ episode: r.episode, score: Math.round(r.score), parts: r.parts, stats: r.stats, steps: pack(r.log, table) })),
    long: { days: Math.round(B.longRun.days), score: Math.round(B.longRun.score), parts: B.longRun.parts, stats: B.longRun.stats, steps: pack(B.longRun.log, table) },
    agent: B.agent,
    sec: data.map((r) => Math.round(r.sec)),
  };
  out.text = table.list;
  writeFileSync(join(OUT, 'data.json'), JSON.stringify(out));
  console.log('data.json', (JSON.stringify(out).length / 1e6).toFixed(2), 'MB, best run', best + 1);
}
copyFileSync(join(HERE, 'page', 'index.html'), join(OUT, 'index.html'));
console.log('page →', OUT, 'worker', (worker.length / 1e6).toFixed(2), 'MB');
