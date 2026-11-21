// 테스트용 정적 서버. game/ 의 DoL HTML과 dist/ 의 모드 zip을 같은 주소로 내보낸다.
//   http://localhost:8080/            → game/ 안의 HTML
//   http://localhost:8080/dist/...    → 빌드한 모드 zip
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
      const html = (await readdir(p)).find((f) => f.endsWith('.html'));
      if (!html) return null;
      p = join(p, html);
    }
  } catch {
    return null;
  }
  return p;
}

createServer(async (req, res) => {
  const file = await resolve(req.url || '/');
  if (!file) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    return res.end('없음. game/ 폴더에 DoL(ModLoader 포함) HTML을 넣었는지 확인하세요.');
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end();
  }
}).listen(PORT, () => console.log(`http://localhost:${PORT} 에서 게임을 열 수 있어요`));
