import test from 'node:test';
import assert from 'node:assert/strict';
import { embedMods, modName, README } from '../scripts/build-full.mjs';

test('전체 버전: 내장 모드 목록 끝에 모드 zip을 붙인다', () => {
  const html = '<script>window.modDataValueZipList = ["QUFB","QkJC"];</script><p>x]</p>';
  const out = embedMods(html, [Buffer.from('ko'), Buffer.from('lu')]);
  const list = JSON.parse(out.match(/window\.modDataValueZipList = (\[[^\]]*\])/)[1]);
  assert.deepEqual(list, ['QUFB', 'QkJC', Buffer.from('ko').toString('base64'), Buffer.from('lu').toString('base64')]);
  assert.ok(out.endsWith('<p>x]</p>'));
  // 빈 목록
  assert.deepEqual(JSON.parse(embedMods('window.modDataValueZipList = [];', [Buffer.from('a')]).match(/(\[.*\])/)[1]), ['YQ==']);
  assert.throws(() => embedMods('<html></html>', [Buffer.from('a')]), /modDataValueZipList/);
  assert.equal(modName('dist/DoL-KO.mod.zip'), 'DoL-KO');
  assert.ok(README(['DoL-KO', 'LifeUnbound']).includes('DoL-KO, LifeUnbound'));
});
