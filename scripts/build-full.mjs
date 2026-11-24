// 전체 버전 만들기: ModLoader 게임 HTML에 모드 zip들(DoL-KO, LifeUnbound, 그림 모드)을 내장 모드로 넣는다.
// ModLoader는 HTML 안 window.modDataValueZipList(base64 zip 목록)를 내장 모드로 먼저 읽는다(애드온 23개도 여기 있다).
// 그래서 받은 사람은 Mod 관리 화면에서 zip을 올릴 필요 없이 HTML 하나만 열면 된다.
//
//   node scripts/build-full.mjs --game <게임 폴더(HTML + img)> --mods a.mod.zip,b.mod.zip --out <폴더>
//
// 게임 원본과 그림 팩이 들어가므로 결과는 저장소에 커밋하지 않고, Actions(full)가 비공개 draft 릴리스에만 올린다.
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const KEY = 'window.modDataValueZipList = [';

/** HTML의 내장 모드 목록 끝에 zip들을 붙인다. 목록 순서대로 로드되므로 애드온 뒤에 온다. */
export function embedMods(html, zips) {
  const at = html.indexOf(KEY);
  if (at < 0) throw new Error('ModLoader 내장 모드 목록(window.modDataValueZipList)을 찾지 못했어요. ModLoader 빌드가 맞는지 확인하세요.');
  const end = html.indexOf(']', at + KEY.length);
  if (end < 0) throw new Error('내장 모드 목록의 끝을 찾지 못했어요');
  const empty = !html.slice(at + KEY.length, end).trim();
  const add = zips.map((z) => JSON.stringify(Buffer.from(z).toString('base64'))).join(',');
  return html.slice(0, end) + (empty ? '' : ',') + add + html.slice(end);
}

/** 파일 이름 → 모드 이름 (DoL-KO.mod.zip → DoL-KO) */
export const modName = (zip) => basename(zip).replace(/\.mod\.zip$/, '');

export const README = (mods) => `Degrees of Lewdity 0.5.12.13 + Life Unbound 전체 버전

이 폴더의 HTML 하나만 열면 됩니다. 모드는 HTML 안에 들어 있어서 Mod 관리 화면에 zip을 따로 올리지 않아도 됩니다.
- DoL-LifeUnbound.html: 보통 브라우저용
- DoL-LifeUnbound-polyfill.html: 오래된 휴대폰 브라우저에서 화면이 안 뜰 때
- img 폴더는 HTML과 같은 곳에 두세요(원본 그림).

들어 있는 모드(로드 순서): ${mods.join(', ')}

주의
- 예전에 Mod 관리 화면에서 DoL-KO·LifeUnbound zip을 직접 넣었다면, 같은 모드가 두 번 로드되지 않게 거기서 지우세요.
- 그림 모드는 옵션 > 성능의 "플레이어·NPC 피부색 시각 표현"을 꺼야 제대로 보입니다.
- 그림 팩(Goose 얼굴 초상, mysterious 전투 그림)은 재배포가 금지된 개인용입니다. 이 파일을 다른 사람에게 주지 마세요.
`;

function arg(name, d) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : d;
}

function main() {
  const game = arg('game');
  const out = arg('out', 'dist/full');
  const mods = (arg('mods', '') || '').split(',').filter(Boolean);
  if (!game || !mods.length) {
    console.error('사용: node scripts/build-full.mjs --game <게임 폴더> --mods a.mod.zip,b.mod.zip --out <폴더>');
    process.exit(1);
  }
  for (const m of mods) if (!existsSync(m)) throw new Error(`모드 zip이 없어요: ${m}`);
  const names = mods.map(modName);
  if (new Set(names).size !== names.length) throw new Error('같은 모드가 두 번 들어 있어요');
  const zips = mods.map((m) => readFileSync(m));
  mkdirSync(out, { recursive: true });
  const htmls = readdirSync(game).filter((f) => f.endsWith('.html'));
  let made = 0;
  for (const f of htmls) {
    const target = f.includes('polyfill') ? 'DoL-LifeUnbound-polyfill.html' : f.endsWith('.mod.html') ? 'DoL-LifeUnbound.html' : null;
    if (!target) continue;
    const html = embedMods(readFileSync(join(game, f), 'utf8'), zips);
    writeFileSync(join(out, target), html);
    console.log(`만들었어요: ${join(out, target)} (${(Buffer.byteLength(html) / 1e6).toFixed(1)}MB)`);
    made++;
  }
  if (!made) throw new Error('ModLoader 게임 HTML(*.mod.html)을 찾지 못했어요');
  writeFileSync(join(out, '읽어 주세요.txt'), README(names));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
