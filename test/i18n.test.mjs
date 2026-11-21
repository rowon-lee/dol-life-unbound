import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod } from './harness.mjs';
import { buildStrings, missingKeys } from '../scripts/build.mjs';

test('영어·한국어 키가 서로 같다', () => {
  const { langs } = buildStrings();
  const r = missingKeys(langs);
  assert.deepEqual(r.ko, { miss: [], extra: [] });
});

test('언어를 바꾸면 번역이 바뀌고, 없는 키는 영어로 대체된다', () => {
  const { LU } = loadMod();
  assert.equal(LU.t('survival.satiety'), 'Satiety');
  LU.state.core().lang = 'ko';
  assert.equal(LU.t('survival.satiety'), '포만도');
  LU.i18n.register('en', { 'only.en': 'English only' });
  assert.equal(LU.t('only.en'), 'English only');
  assert.equal(LU.t('no.such.key'), 'no.such.key');
});

test('조사 자동 선택', () => {
  const { LU } = loadMod();
  assert.equal(LU.josa('사과', '을/를'), '사과를');
  assert.equal(LU.josa('수박', '을/를'), '수박을');
  LU.i18n.register('ko', { 'x.ate': '{food|을/를} 먹었어요.' });
  LU.state.core().lang = 'ko';
  assert.equal(LU.t('x.ate', { food: '빵' }), '빵을 먹었어요.');
});
