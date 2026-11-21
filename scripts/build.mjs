// src/ → dist/LifeUnbound.mod.zip
//  1. src/i18n/*.json 을 i18n/strings.js 로 변환
//  2. boot.json 에 적힌 파일이 다 있는지 확인
//  3. zip으로 묶고, 빠진 번역 키를 보고
import { readFileSync, readdirSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeZip } from './zip.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src');
const DIST = join(ROOT, 'dist');

export function buildStrings() {
  const dir = join(SRC, 'i18n');
  const langs = {};
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    langs[f.replace(/\.json$/, '')] = JSON.parse(readFileSync(join(dir, f), 'utf8'));
  }
  const js =
    '/* 자동 생성 파일: src/i18n/*.json 을 고치세요. */\n' +
    Object.entries(langs)
      .map(([code, table]) => `globalThis.LU.i18n.register(${JSON.stringify(code)}, ${JSON.stringify(table, null, 1)});`)
      .join('\n') +
    '\n';
  return { langs, js };
}

export function missingKeys(langs, base = 'en') {
  const out = {};
  const baseKeys = Object.keys(langs[base] || {});
  for (const [code, table] of Object.entries(langs)) {
    if (code === base) continue;
    const miss = baseKeys.filter((k) => !(k in table));
    const extra = Object.keys(table).filter((k) => !(k in langs[base]));
    out[code] = { miss, extra };
  }
  return out;
}

function main() {
  const boot = JSON.parse(readFileSync(join(SRC, 'boot.json'), 'utf8'));
  const { langs, js } = buildStrings();
  const generated = { 'i18n/strings.js': Buffer.from(js, 'utf8') };

  const listed = [
    ...boot.styleFileList,
    ...boot.scriptFileList,
    ...boot.tweeFileList,
    ...boot.imgFileList,
    ...(boot.additionFile || []),
  ];
  const entries = [{ name: 'boot.json', data: Buffer.from(JSON.stringify(boot, null, 2), 'utf8') }];
  const missing = [];
  for (const rel of listed) {
    if (generated[rel]) {
      entries.push({ name: rel, data: generated[rel] });
    } else if (existsSync(join(SRC, rel))) {
      entries.push({ name: rel, data: readFileSync(join(SRC, rel)) });
    } else {
      missing.push(rel);
    }
  }
  if (missing.length) {
    console.error('boot.json 에 적혔지만 없는 파일:', missing.join(', '));
    process.exit(1);
  }

  mkdirSync(DIST, { recursive: true });
  const out = join(DIST, `${boot.name}.mod.zip`);
  writeFileSync(out, makeZip(entries));
  console.log(`만들었어요: dist/${boot.name}.mod.zip (${entries.length}개 파일, v${boot.version})`);

  for (const [code, { miss, extra }] of Object.entries(missingKeys(langs))) {
    if (miss.length) console.warn(`[번역] ${code}에 없는 키 ${miss.length}개: ${miss.join(', ')}`);
    if (extra.length) console.warn(`[번역] ${code}에만 있는 키 ${extra.length}개: ${extra.join(', ')}`);
    if (!miss.length && !extra.length) console.log(`[번역] ${code}: 빠진 키 없음`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
