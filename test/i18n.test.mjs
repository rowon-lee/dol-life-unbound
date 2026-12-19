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
  LU.state.core().lang = 'en';
  assert.equal(LU.t('survival.hunger'), 'Hunger');
  LU.state.core().lang = 'ko';
  assert.equal(LU.t('survival.hunger'), '배고픔');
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

test('기본 언어는 한국어, 패널에서 고른 적 없는 옛 세이브도 한국어로 바뀐다', () => {
  const ctx = loadMod();
  assert.equal(ctx.LU.t('survival.hunger'), '배고픔');
  ctx.State.variables.lu = { schema: 3, core: { lang: 'en' }, sys: {}, conds: [] };
  assert.equal(ctx.LU.state.ensure().core.lang, 'ko');
  ctx.State.variables.lu = { schema: 3, core: { lang: 'en', langChosen: true }, sys: {}, conds: [] };
  assert.equal(ctx.LU.state.ensure().core.lang, 'en');
});

test('조사 자리표시 앞에 같은 이름을 또 쓰지 않는다 ({job}{job|으로/로} → 인턴인턴으로)', () => {
  const { langs } = buildStrings();
  const dup = Object.entries(langs.ko).filter(([, v]) => /\{(\w+)\}\{\1\|/.test(v)).map(([k]) => k);
  assert.deepEqual(dup, []);
  const { LU } = loadMod();
  assert.equal(LU.t('job.needQual', { req: '회계 기초 자격증' }), '회계 기초 자격증이 필요하다');
});

test('조사 짝은 받침 있는 쪽이 앞이다({x|과/와}, 한 글자짜리나 거꾸로 쓴 짝 금지)', () => {
  const { langs } = buildStrings();
  const OK = new Set(['을/를', '이/가', '은/는', '과/와', '으로/로', '이에요/예요', '이라/라', '이랑/랑', '아/야', '이다/다', '이었다/였다', '이라는/라는', '이나/나', '이든/든', '이며/며', '이고/고', '이야/야', '이지만/지만', '이면/면', '이라고/라고']);
  const bad = [];
  for (const [k, v] of Object.entries(langs.ko)) for (const m of v.matchAll(/\{\w+\|([^}]+)\}/g)) if (!OK.has(m[1])) bad.push(k + ' ' + m[1]);
  assert.deepEqual(bad, []);
});

test('화면에 이름이 나오는 상태(보이는 상태, 기분을 움직이는 숨은 상태)는 모두 en/ko 이름이 있다', () => {
  const { LU } = loadMod();
  const miss = [];
  for (const id of LU.conditions.ids()) {
    const def = LU.conditions.def(id);
    const shown = !def.hidden || def.effects.some((e) => e.stat === 'mind.mood');
    if (!shown) continue;
    for (const c of ['en', 'ko']) if (!LU.i18n.has('cond.' + id, c)) miss.push(c + ':' + id);
  }
  assert.deepEqual(miss, []);
});

test('도시 권력 노선이 기분 까닭 줄에 날것 키(cond.pw_*)로 나오지 않는다', () => {
  const { LU } = loadMod();
  assert.equal(LU.t('cond.pw_mayor_austerity'), '시장의 긴축');
  assert.equal(LU.t('cond.pw_boss_drugs'), '부두 보스의 약 장사');
});

test('상태가 거는 보정치는 모두 생활 창에 보일 이름(stat.*)이 있다', () => {
  const { LU } = loadMod();
  const miss = new Set();
  for (const id of LU.conditions.ids()) for (const e of LU.conditions.def(id).effects) for (const c of ['en', 'ko']) if (!LU.i18n.has('stat.' + e.stat, c)) miss.add(c + ':' + e.stat);
  assert.deepEqual([...miss], []);
});
