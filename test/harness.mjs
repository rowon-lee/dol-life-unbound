// 테스트용: 게임 없이 src 스크립트를 boot.json 순서대로 새 컨텍스트에 로드한다.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { buildStrings } from '../scripts/build.mjs';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');

export function loadMod() {
  const ctx = { console, State: { variables: {} }, performance };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  const boot = JSON.parse(readFileSync(join(SRC, 'boot.json'), 'utf8'));
  for (const rel of boot.scriptFileList) {
    const code = rel === 'i18n/strings.js' ? buildStrings().js : readFileSync(join(SRC, rel), 'utf8');
    vm.runInContext(code, ctx, { filename: rel });
  }
  ctx.LU.state.ensure();
  return ctx;
}

/** DoL 시각 흉내: days일 + time분 */
export function at(days, hh, mm = 0) {
  return { days, time: hh * 60 + mm };
}
