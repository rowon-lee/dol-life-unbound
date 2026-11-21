// 한국어 번역 모드 zip 만들기: 게임 + 번역 메모리 → dist/DoL-KO.mod.zip
//   node l10n/tools/build-ko.mjs --game <zip|html|html.gz> [--pilot sonnet] [--out dist/DoL-KO.mod.zip]
// 번역된 패시지를 ko/passages.json(이름 → 본문)에 담고, ko/inject.js가 ModLoader가 모드를 합치기 직전에
// 원본 패시지 본문을 바꾼다. tweeFileList로 수천 개를 대체하면 로딩이 몇 분씩 걸리고(경고가 패시지마다 찍힘)
// 시작 패시지의 pid가 사라져 게임이 안 켜지기 때문이다. 다른 모드(LifeUnbound)의 패치는 그 뒤에 적용된다.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGame } from './game.mjs';
import { applyTranslations } from './twee.mjs';
import { indexGame } from './plan.mjs';
import { loadTm } from './translate.mjs';
import { patchPronouns } from './pronouns.mjs';
import { runtimeDict } from './strings.mjs';
import { makeZip } from '../../scripts/zip.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * 번역 적용 → twee 패시지 목록.
 * 반환: { entries: [{name, tags, text}], stats }
 */
export function translatePassages(index, tm) {
  const entries = [];
  const stats = { passages: 0, unitsTotal: 0, unitsApplied: 0, skipped: {}, pronounWidgets: 0 };
  for (const p of index.passages) {
    stats.unitsTotal += p.units.length;
    const tr = new Map();
    p.list.forEach((u, n) => {
      if (tm.has(u.hash)) tr.set(n, tm.get(u.hash));
    });
    let text = null;
    if (tr.size) {
      const r = applyTranslations(p.pieces, p.units, tr);
      for (const s of r.skipped) stats.skipped[s.reason] = (stats.skipped[s.reason] || 0) + 1;
      if (r.applied) {
        stats.passages++;
        stats.unitsApplied += r.applied;
        text = r.text;
      }
    }
    // 대명사 위젯(<<he>> 등)은 번역 여부와 상관없이 한국어로 출력하게 바꾼다
    if (/widget/.test(p.tags)) {
      const pr = patchPronouns(text ?? p.pieces.map((x) => x.s).join(''));
      if (pr.changed) {
        stats.pronounWidgets += pr.changed;
        text = pr.text;
      }
    }
    if (text != null) entries.push({ name: p.name, tags: p.tags, text });
  }
  return { entries, stats };
}

/** 모드 zip 파일 목록 */
export function modFiles(entries, version, strings = {}, overrides = {}) {
  const passages = Object.fromEntries(entries.map((e) => [e.name, e.text]));
  const boot = {
    name: 'DoL-KO',
    nickName: 'DoL 한국어',
    version,
    styleFileList: [],
    scriptFileList_inject_early: ['ko/inject.js'],
    scriptFileList: ['ko/screen.js'],
    tweeFileList: [],
    imgFileList: [],
    additionFile: ['ko/passages.json', 'ko/strings.json'],
    addonPlugin: [],
    dependenceInfo: [],
  };
  const read = (f) => readFileSync(join(ROOT, 'l10n', 'mod', f));
  return [
    { name: 'boot.json', data: Buffer.from(JSON.stringify(boot, null, 2)) },
    { name: 'ko/inject.js', data: read('inject.js') },
    { name: 'ko/screen.js', data: read('screen.js') },
    { name: 'ko/passages.json', data: Buffer.from(JSON.stringify(passages)) },
    { name: 'ko/strings.json', data: Buffer.from(JSON.stringify(runtimeDict(strings, overrides))) },
  ];
}

/** twee 파일들로 나누기 (파일당 약 2MB) */
export function toTweeFiles(entries, maxBytes = 2_000_000) {
  const files = [];
  let cur = '';
  for (const e of entries) {
    const head = `:: ${e.name}${e.tags ? ` [${e.tags}]` : ''}\n`;
    const block = head + e.text + '\n\n';
    if (cur && Buffer.byteLength(cur) + Buffer.byteLength(block) > maxBytes) {
      files.push(cur);
      cur = '';
    }
    cur += block;
  }
  if (cur) files.push(cur);
  return files;
}

function arg(name, d) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : d;
}

function main() {
  const gamePath = arg('game', join(ROOT, 'game', 'game.zip'));
  const pilot = arg('pilot', null);
  const out = arg('out', join(ROOT, 'dist', pilot ? `DoL-KO-pilot-${pilot}.mod.zip` : 'DoL-KO.mod.zip'));
  const game = loadGame(gamePath);
  const index = indexGame(game);
  const tm = pilot
    ? new Map(Object.entries(JSON.parse(readFileSync(join(ROOT, 'l10n', 'ko', 'pilot', `${pilot}.json`), 'utf8'))))
    : loadTm();
  const { entries, stats } = translatePassages(index, tm);
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const sp = join(ROOT, 'l10n', 'ko', 'strings.json');
  const op = join(ROOT, 'l10n', 'ko', 'strings-overrides.json');
  const strings = existsSync(sp) ? JSON.parse(readFileSync(sp, 'utf8')) : {};
  const overrides = existsSync(op) ? JSON.parse(readFileSync(op, 'utf8')) : {}; // 사람이 고친 것이 우선
  const rd = runtimeDict(strings, overrides);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, makeZip(modFiles(entries, pkg.version, strings, overrides)));
  console.log(`화면 글자 사전 ${Object.keys(rd.exact).length}개 (낱말 ${rd.terms.length}개)`);
  const pct = ((100 * stats.unitsApplied) / Math.max(1, stats.unitsTotal)).toFixed(1);
  console.log(`만들었어요: ${out}`);
  console.log(`번역된 패시지 ${stats.passages}개, 문장 단위 ${stats.unitsApplied}/${stats.unitsTotal} (${pct}%)`);
  console.log(`한국어로 바꾼 대명사 위젯 ${stats.pronounWidgets}개`);
  if (Object.keys(stats.skipped).length) console.log('검사에서 빠진 번역:', stats.skipped);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
