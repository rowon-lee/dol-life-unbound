// 테스트용 정적 서버. game/ 의 DoL HTML과 dist/ 의 모드 zip을 같은 주소로 내보낸다.
//   http://localhost:8080/            → game/ 안의 HTML (ModLoader 포함 빌드)
//   http://localhost:8080/modList.json → ["dist/LifeUnbound.mod.zip"]
//     ModLoader의 RemoteLoader가 이 목록을 읽어 모드를 자동으로 로드한다.
//     그래서 npm run build 후 새로고침만 하면 된다 (Mod 관리 화면에 zip을 올릴 필요 없음).
// 코드스페이스에서는 "포트" 탭의 8080 주소로 사지방 브라우저에서 연다.
import { createServer } from 'node:http';
import { readFile, readdir, stat } from 'node:fs/promises';
import { join, extname, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 8080);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.zip': 'application/zip', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.webp': 'image/webp',
};

async function resolve(urlPath) {
  const clean = normalize(decodeURIComponent(urlPath.split('?')[0])).replace(/^([/\\])+/, '');
  if (clean.startsWith('..')) return null;
  if (clean.startsWith('dist')) return join(ROOT, clean);
  let p = join(ROOT, 'game', clean);
  try {
    if ((await stat(p)).isDirectory()) {
      const files = (await readdir(p)).filter((f) => f.endsWith('.html'));
      // ModLoader 빌드에는 .mod.html 과 .mod-polyfill.html 이 같이 있다. 일반판을 먼저 고른다.
      const html = files.find((f) => f.endsWith('.mod.html')) || files.find((f) => !f.includes('polyfill')) || files[0];
      if (!html) return null;
      p = join(p, html);
    }
  } catch {
    return null;
  }
  return p;
}

createServer(async (req, res) => {
  if ((req.url || '').split('?')[0] === '/modList.json') {
    // MODS="dist/a.mod.zip,dist/b.mod.zip" 로 바꿀 수 있다. 기본: 한국어 번역 모드(있으면) + LifeUnbound + 그림 모드(있으면)
    const boot = JSON.parse(await readFile(join(ROOT, 'src', 'boot.json'), 'utf8'));
    let list = [`dist/${boot.name}.mod.zip`];
    if (await stat(join(ROOT, 'dist', 'DoL-KO.mod.zip')).catch(() => null)) list = ['dist/DoL-KO.mod.zip', ...list];
    // 그림 모드(Actions art 워크플로가 만든 것)를 dist/ 에 넣어 두면 같이 로드한다
    if (await stat(join(ROOT, 'dist', 'LifeUnbound-Art.mod.zip')).catch(() => null)) list = [...list, 'dist/LifeUnbound-Art.mod.zip'];
    if (process.env.MODS) list = process.env.MODS.split(',').filter(Boolean);
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    return res.end(JSON.stringify(list));
  }
  const file = await resolve(req.url || '/');
  if (!file) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    return res.end('없음. game/ 폴더에 DoL(ModLoader 포함) HTML을 넣었는지 확인하세요.');
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end();
  }
}).listen(PORT, () => console.log(`http://localhost:${PORT} 에서 게임을 열 수 있어요`));
