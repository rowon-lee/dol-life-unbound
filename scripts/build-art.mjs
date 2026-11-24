// 그림 모드 zip 만들기 (Actions의 art 워크플로가 부른다. 그림 파일은 저장소에 넣지 않는다.)
//   node scripts/build-art.mjs --vanilla <게임 img 폴더> --packs <팩 폴더들의 부모> [--out dist]
//   팩 폴더 이름은 art/packs.json 의 layers[].id. 결과: dist/<name>.mod.zip, dist/art-report.md
import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { makeZip } from './zip.mjs';
import { planArt, artBoot } from './art.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : d;
};

function walk(dir) {
  const out = [];
  const go = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) go(p);
      else if (e.isFile()) out.push(relative(dir, p).split(sep).join('/'));
    }
  };
  if (existsSync(dir)) go(dir);
  return out.sort();
}
const hash = (p) => createHash('sha1').update(readFileSync(p)).digest('hex');
const mb = (n) => (n / 1048576).toFixed(1) + ' MB';
const NOTICE = /(^|\/)(readme|license|licence|credits?|copying|notice)[^/]*$/i;

function main() {
  const cfg = JSON.parse(readFileSync(join(ROOT, 'art', 'packs.json'), 'utf8'));
  const vanillaDir = arg('--vanilla');
  const packsDir = arg('--packs');
  const outDir = arg('--out', join(ROOT, 'dist'));
  if (!vanillaDir || !packsDir) {
    console.error('사용: node scripts/build-art.mjs --vanilla <img 폴더> --packs <팩 폴더 부모>');
    process.exit(1);
  }
  const vanilla = walk(vanillaDir);
  const layers = cfg.layers.map((l) => ({ id: l.id, files: walk(join(packsDir, l.id)), remove: l.remove }));
  const empty = layers.filter((l) => !l.files.length).map((l) => l.id);
  if (empty.length) {
    console.error('받은 파일이 없는 팩:', empty.join(', '));
    process.exit(1);
  }
  const { files, stats } = planArt({ vanilla, layers });

  const entries = [];
  const paths = [];
  let sameAsVanilla = 0;
  let raw = 0;
  for (const [target, { layer, src }] of [...files].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const p = join(packsDir, layer, src);
    if (statSync(p).size === statSync(join(vanillaDir, target)).size && hash(p) === hash(join(vanillaDir, target))) {
      sameAsVanilla++;
      continue;
    }
    const data = readFileSync(p);
    raw += data.length;
    paths.push('img/' + target);
    entries.push({ name: 'img/' + target, data });
  }

  // 라이선스·안내 파일은 credits/<팩>/ 아래로 같이 넣는다
  const notices = [];
  for (const l of layers) {
    for (const f of l.files.filter((f) => NOTICE.test(f))) {
      const name = `credits/${l.id}/${f}`;
      notices.push(name);
      entries.push({ name, data: readFileSync(join(packsDir, l.id, f)) });
    }
  }
  const extraNotes = walk(join(packsDir, '_notes'));
  for (const f of extraNotes) {
    const name = `credits/${f}`;
    notices.push(name);
    entries.push({ name, data: readFileSync(join(packsDir, '_notes', f)) });
  }
  const credits = ['# 그림 출처', '', ...cfg.credits.map((c) => '- ' + c), ''].join('\n');
  entries.push({ name: 'credits/CREDITS.md', data: Buffer.from(credits, 'utf8') });
  notices.push('credits/CREDITS.md');

  const boot = artBoot(cfg, paths, notices);
  entries.unshift({ name: 'boot.json', data: Buffer.from(JSON.stringify(boot, null, 1), 'utf8') });
  mkdirSync(outDir, { recursive: true });
  const zip = makeZip(entries);
  const zipPath = join(outDir, `${cfg.name}.mod.zip`);
  writeFileSync(zipPath, zip);

  const vanillaBytes = vanilla.reduce((s, f) => s + statSync(join(vanillaDir, f)).size, 0);
  const lines = [
    `# ${cfg.nickName} v${cfg.version}`,
    '',
    `- zip: ${mb(zip.length)} (그림 ${paths.length}개, 풀면 ${mb(raw)})`,
    `- 원본 img: ${vanilla.length}개, ${mb(vanillaBytes)}`,
    `- 원본과 똑같아서 뺀 그림: ${sameAsVanilla}개`,
    '',
    '| 팩 | 받은 파일 | 쓴 그림 | 앞 팩을 덮음 | 대소문자 맞춤 | 얼굴 모양 폴더에서 옮김 | 원본에 없는 경로 | 그림 아님 | 뺌 |',
    '|---|---|---|---|---|---|---|---|---|',
    ...stats.map((s) => `| ${s.id} | ${s.total} | ${s.used} | ${s.overrides} | ${s.renamed} | ${s.moved} | ${s.unknown.length} | ${s.notImage} | ${s.removed} |`),
    '',
    '## 라이선스·안내 파일',
    '',
    ...(notices.length ? notices.map((n) => '- `' + n + '`') : ['- 없음']),
    '',
  ];
  for (const n of notices.filter((n) => n !== 'credits/CREDITS.md')) {
    const e = entries.find((x) => x.name === n);
    lines.push(`### ${n}`, '', '```', e.data.toString('utf8').slice(0, 4000), '```', '');
  }
  lines.push('## 원본에 없는 경로 (팩마다 앞 40개)', '');
  for (const s of stats) {
    if (!s.unknown.length) continue;
    lines.push(`- ${s.id}: ` + s.unknown.slice(0, 40).map((u) => '`' + u + '`').join(', '));
  }
  writeFileSync(join(outDir, 'art-report.md'), lines.join('\n') + '\n');
  console.log(lines.slice(0, 14).join('\n'));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
