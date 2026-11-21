import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMod } from './harness.mjs';

const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));

test('모바일 상태 칩: 괜찮은 줄은 빼고 나쁜 것부터, 이름은 두 글자', () => {
  const { LU } = loadMod();
  const chips = LU.mobile.chipsFrom([
    { label: '고통', desc: '아프지 않다', color: 'green' },
    { label: '스트레스', desc: '긴장했다', color: 'blue' },
    { label: '배고픔', desc: '굶주렸다', color: 'red' },
    { label: '위생', desc: '깨끗하다', color: 'teal' },
    { label: '', desc: '', color: null },
  ]);
  same(chips.map((c) => [c.label, c.color]), [['허기', 'red'], ['스트', 'blue']]);
  assert.equal(chips[0].full, '배고픔: 굶주렸다');
});

test('날씨 이름: 눈이 오면 비 대신 눈, 번역 키가 모두 있다', () => {
  const { LU } = loadMod();
  assert.equal(LU.mobile.weatherKey('clear', true), 'weather.clear');
  assert.equal(LU.mobile.weatherKey('heavyPrecipitation', true), 'weather.snow.heavyPrecipitation');
  assert.equal(LU.mobile.weatherKey('heavyPrecipitation', false), 'weather.heavyPrecipitation');
  assert.equal(LU.mobile.weatherKey(undefined), null);
  for (const n of ['clear', 'lightClouds', 'heavyClouds', 'lightPrecipitation', 'heavyPrecipitation', 'storm', 'thunderstorm']) {
    for (const snow of [false, true]) {
      const k = LU.mobile.weatherKey(n, snow);
      assert.notEqual(LU.t(k), k, k);
    }
  }
});
