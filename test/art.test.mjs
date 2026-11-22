import test from 'node:test';
import assert from 'node:assert/strict';
import { planArt, artBoot } from '../scripts/art.mjs';

const vanilla = ['body/base-classic.png', 'hair/sides/messy ponytail/shoulder.png', 'sex/a/chest.png', 'misc/icon.gif'];

test('그림 모드: 뒤 팩이 앞 팩을 덮고, 원본에 없는 경로와 그림 아닌 파일은 뺀다', () => {
  const { files, stats } = planArt({
    vanilla,
    layers: [
      { id: 'a', files: ['body/base-classic.png', 'misc/icon.gif', 'extra/new.png', 'README.md'] },
      { id: 'b', files: ['body/base-classic.png'] },
    ],
  });
  assert.equal(files.get('body/base-classic.png').layer, 'b');
  assert.equal(files.get('misc/icon.gif').layer, 'a');
  assert.equal(files.has('extra/new.png'), false);
  assert.equal(files.size, 2);
  assert.deepEqual(stats[0].unknown, ['extra/new.png']);
  assert.equal(stats[0].notImage, 1);
  assert.equal(stats[1].overrides, 1);
});

test('그림 모드: 대소문자만 다르면 원본 표기로 맞추고, 같은 팩에 둘 다 있으면 원본 표기를 고른다', () => {
  const { files, stats } = planArt({
    vanilla,
    layers: [
      { id: 'a', files: ['hair/sides/messy ponytail/Shoulder.png'] },
      { id: 'b', files: ['body/base-classic.png', 'BODY/Base-Classic.png'] },
    ],
  });
  assert.equal(files.get('hair/sides/messy ponytail/shoulder.png').src, 'hair/sides/messy ponytail/Shoulder.png');
  assert.equal(stats[0].renamed, 1);
  assert.equal(files.get('body/base-classic.png').src, 'body/base-classic.png');
  assert.equal(stats[1].renamed, 0);
});

test('그림 모드: remove에 적힌 팩 안 경로는 빼서, 앞 팩 그림이 남는다', () => {
  const { files, stats } = planArt({
    vanilla,
    layers: [
      { id: 'a', files: ['sex/a/chest.png'] },
      { id: 'b', files: ['sex/a/chest.png'], remove: ['sex/a/chest.png'] },
    ],
  });
  assert.equal(files.get('sex/a/chest.png').layer, 'a');
  assert.equal(stats[1].removed, 1);
});

test('그림 모드: boot.json은 BeautySelectorAddon 모드 1(type + imgFileList)로 쓴다', () => {
  const boot = artBoot({ name: 'X', nickName: 'x', version: '1.0.0', type: 'T' }, ['img/a.png'], ['credits/CREDITS.md']);
  const p = boot.addonPlugin[0];
  assert.equal(p.modName, 'BeautySelectorAddon');
  assert.equal(p.params.type, 'T');
  assert.deepEqual(p.params.imgFileList, ['img/a.png']);
  assert.deepEqual(boot.additionBinaryFile, ['img/a.png']);
  assert.deepEqual(boot.imgFileList, []);
  assert.deepEqual(boot.dependenceInfo, [{ modName: 'BeautySelectorAddon', version: '^2.0.0' }]);
});
