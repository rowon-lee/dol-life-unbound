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

test('모바일 얼굴: 그림 모드(Goose 얼굴 초상)가 있으면 초상 쪽을 자르고, 없으면 원본 머리 쪽을 자른다', () => {
  const { LU } = loadMod();
  assert.deepEqual(LU.mobile.faceCrop([]), LU.mobile.CROPS.vanilla);
  assert.deepEqual(LU.mobile.faceCrop(['LifeUnbound', 'DoL-KO']), LU.mobile.CROPS.vanilla);
  assert.deepEqual(LU.mobile.faceCrop(['LifeUnbound', 'LifeUnbound-Art']), LU.mobile.CROPS.closeup);
  for (const r of Object.values(LU.mobile.CROPS)) assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.size <= 256 && r.y + r.size <= 256);
});

test('모드 그림: 아이콘은 12×12 격자에 바깥 1칸을 비우고, 탭·상태 줄이 쓰는 이름이 다 있다', () => {
  const { LU } = loadMod();
  for (const [name, rows] of Object.entries(LU.art._grid)) {
    assert.equal(rows.length, 12, name);
    for (const r of rows) assert.match(r, /^[#+.]{12}$/, name);
    // 모두 같은 크기로 보이게: 맨 윗줄·맨 아랫줄·양 끝 칸은 빈칸, 진한 칸이 있다
    assert.equal(rows[0], '............', name);
    assert.equal(rows[11], '............', name);
    for (const r of rows) assert.ok(r[0] === '.' && r[11] === '.', name);
    assert.ok(rows.some((r) => r.includes('#')), name);
  }
  // 반투명 칸은 따로 흐린 path로 그린다
  assert.match(LU.art.icon('people'), /fill-opacity="0\.42"/);
  assert.doesNotMatch(LU.art.icon('cross'), /fill-opacity/);
  for (const n of ['heart', 'person', 'star', 'people', 'save', 'more', 'bowl', 'drop', 'soap', 'mood', 'bone', 'thermo', 'cross', 'coin', 'case', 'book', 'bill', 'hourglass']) {
    assert.match(LU.art.icon(n), /^<svg class="lu-i"/, n);
  }
  assert.equal(LU.art.icon('없는이름'), '');
});

test('계급장: 육군은 이병 막대 1개 ~ 병장 4개, 하사 갈매기, 준위 고리, 소위 다이아, 소령 무궁화, 대장 별 4개', () => {
  const { LU } = loadMod();
  const s = (r) => LU.art.insigniaShape('army', r, 19);
  same([s(0).mark, s(0).count], ['bar', 1]);
  same([s(3).mark, s(3).count], ['bar', 4]);
  same([s(4).mark, s(4).count], ['chevron', 1]);
  same([s(8).mark, s(8).count], ['ring', 1]);
  same([s(9).mark, s(9).count], ['diamond', 1]);
  same([s(12).mark, s(12).count], ['flower', 1]);
  same([s(18).mark, s(18).count, s(18).tier], ['star', 4, 4]);
});

test('계급장: 제복 직업은 맨 아래 막대 1개에서 맨 위 별 4개까지, 나머지 직업은 칸 막대', () => {
  const { LU } = loadMod();
  const top = LU.art.insigniaShape('police', 10, 11);
  same([top.mark, top.count], ['star', 4]);
  const low = LU.art.insigniaShape('fire', 0, 11);
  same([low.mark, low.count], ['bar', 1]);
  same(LU.art.insigniaShape('corp', 0, 13), { meter: 1, of: 5 });
  same(LU.art.insigniaShape('corp', 12, 13), { meter: 5, of: 5 });
  assert.match(LU.art.insignia('army', 5, 19), /^<svg class="lu-ins lu-ins-t1"/);
});

test('장소 머리 그림: 모드 장소 패시지에만 있다', () => {
  const { LU } = loadMod();
  for (const p of Object.keys(LU.art.PLACE)) assert.match(LU.art.banner(p), /^<svg class="lu-banner"/, p);
  for (const p of ['LU Bank', 'LU Jobs', 'LU Training', 'LU Base', 'LU Fire Station', 'LU School Office', 'LU Court', 'LU Realty', 'LU Lab']) assert.ok(LU.art.PLACE[p], p);
  // 같은 장소는 늘 같은 그림, 장소마다 다른 그림
  assert.equal(LU.art.banner('LU Bank'), LU.art.banner('LU Bank'));
  const all = Object.keys(LU.art.PLACE).map((p) => LU.art.banner(p));
  assert.equal(new Set(all).size, all.length);
  // 빗줄기·건물은 모두 정수 픽셀(흐린 사선 없음)
  assert.doesNotMatch(LU.art.banner('LU Court'), /stroke-width/);
  assert.equal(LU.art.banner('Bedroom'), '');
  assert.equal(LU.art.banner('LU Scene'), '');
});
