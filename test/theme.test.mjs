import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod } from './harness.mjs';

// 아주 작은 가짜 DOM: 형제 노드 줄을 만든다
function line(...nodes) {
  const parent = { tagName: 'DIV', classList: { contains: (c) => c === 'passage' } };
  nodes.forEach((n, i) => {
    n.previousSibling = nodes[i - 1] || null;
    n.parentElement = parent;
    if (n.textContent == null) n.textContent = '';
    if (!n.querySelector) n.querySelector = () => null;
  });
  return nodes;
}
const text = (t) => ({ nodeType: 3, textContent: t });
const elm = (tag, extra) => Object.assign({ nodeType: 1, tagName: tag }, extra);

test('줄 첫머리 링크(아이콘 뒤 포함)는 선택지, 문장 속 링크는 아니다', () => {
  const { LU } = loadMod();
  const isChoice = LU.theme._isChoice;
  let [, , , a] = line(text('문장.'), elm('BR'), elm('IMG'), elm('A'));
  assert.equal(isChoice(a), true);
  [, a] = line(text('베일리는 사무실로 돌아간다. | '), elm('A'));
  assert.equal(isChoice(a), false);
  [a] = line(elm('A'));
  assert.equal(isChoice(a), true);
  [, , a] = line(elm('BR'), text('  \n '), elm('A'));
  assert.equal(isChoice(a), true);
});

test('모바일 상태 이름은 두 글자로', () => {
  const { LU } = loadMod();
  const s = LU.theme._shortName;
  assert.equal(s('스트레스'), '스트');
  assert.equal(s('통제력'), '통제');
  assert.equal(s(' 고통 '), '고통');
  assert.equal(s('새로운상태'), '새로');
});
