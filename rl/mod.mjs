// 모드 스크립트(src/)를 함수 하나로 묶는다. 부를 때마다 새 전역 객체에 모드를 새로 올린다.
// Node(학습)와 브라우저(학습 보기 화면)가 같은 묶음을 쓴다.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildStrings } from '../scripts/build.mjs';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
// 원본 게임 전역(없는 것으로 둔다). 모드는 typeof로 확인하고 없으면 건너뛴다
export const GLOBALS = ['globalThis', 'State', 'window', 'document', 'jQuery', 'C', 'Time', 'Weather', 'setup', 'StartConfig', 'UIBar', 'Macro', 'Engine'];

/** 모드 스크립트를 boot.json 순서대로 이은 함수 본문 */
export function modSource() {
  const boot = JSON.parse(readFileSync(join(SRC, 'boot.json'), 'utf8'));
  return boot.scriptFileList
    .map((rel) => '{\n' + (rel === 'i18n/strings.js' ? buildStrings().js : readFileSync(join(SRC, rel), 'utf8')) + '\n}')
    .join('\n;\n');
}

export function nodeBoot() {
  return new Function(...GLOBALS, modSource());
}
