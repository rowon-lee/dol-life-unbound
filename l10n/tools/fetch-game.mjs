// Actions에서 게임 빌드를 받는다: 이 저장소의 (임시 저장 포함) 릴리스 "game-<버전>"에 올린 파일.
// 원본 파일은 저장소에 커밋하지 않기 때문에 이렇게 따로 둔다.
//   GITHUB_TOKEN, GITHUB_REPOSITORY 필요.  사용: node l10n/tools/fetch-game.mjs [태그]  → 받은 파일 경로 출력
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const tag = process.argv[2] || 'game-0.5.12.13';
const repo = process.env.GITHUB_REPOSITORY;
const token = process.env.GITHUB_TOKEN;
if (!repo || !token) {
  console.error('GITHUB_REPOSITORY와 GITHUB_TOKEN이 필요해요');
  process.exit(1);
}
const headers = { Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28' };

const res = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=100`, { headers });
if (!res.ok) {
  console.error('릴리스 목록을 못 읽었어요:', res.status);
  process.exit(1);
}
const rel = (await res.json()).find((r) => r.tag_name === tag || r.name === tag);
const asset = rel && rel.assets.find((a) => /\.(zip|html\.gz|html)$/i.test(a.name));
if (!asset) {
  console.error(`릴리스 "${tag}"에 게임 파일(.zip / .html.gz)이 없어요. 릴리스 맨 아래 "Attach binaries" 칸에 올려 주세요.`);
  process.exit(1);
}
const bin = await fetch(asset.url, { headers: { ...headers, Accept: 'application/octet-stream' } });
if (!bin.ok) {
  console.error('게임 파일을 못 받았어요:', bin.status);
  process.exit(1);
}
const ext = asset.name.match(/\.(zip|html\.gz|html)$/i)[1].toLowerCase();
const out = join(ROOT, 'game', `game.${ext}`);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, Buffer.from(await bin.arrayBuffer()));
console.error(`받았어요: ${asset.name} (${asset.size} bytes)`);
console.log(out);
