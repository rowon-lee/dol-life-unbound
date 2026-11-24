import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { artGrid, launcherIcon, ICON_PATH } from '../scripts/android-icon.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

/** 앱 안 페이지 흉내: 앵커·문서·브리지만 */
function fakeWindow() {
  const saved = [];
  class Anchor extends EventTarget {
    constructor() {
      super();
      this.attrs = {};
      this.native = 0;
    }
    getAttribute(k) {
      return k in this.attrs ? this.attrs[k] : null;
    }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    }
    get href() {
      return this.attrs.href || '';
    }
    set href(v) {
      this.attrs.href = v;
    }
    set download(v) {
      this.attrs.download = v;
    }
    click() {
      this.native++;
    }
  }
  const win = {
    Blob,
    URL: { createObjectURL: (b) => 'blob:https://appassets.androidplatform.net/' + Math.random().toString(16).slice(2) },
    fetch: () => Promise.reject(new Error('no fetch')),
    btoa,
    HTMLAnchorElement: Anchor,
    EventTarget,
    document: { addEventListener() {} },
    LUAndroid: { save: (name, mime, b64) => saved.push({ name, mime, text: Buffer.from(b64, 'base64').toString('utf8') }), fail: (w) => saved.push({ fail: w }) },
  };
  return { win, saved, Anchor };
}

function loadShim() {
  const module = { exports: {} };
  new Function('module', read('android/app/src/main/assets/lu-android.js'))(module);
  return module.exports;
}

const settle = () => new Promise((r) => setTimeout(r, 20));

test('안드로이드: 게임의 파일로 저장(download 링크)을 앱 저장으로 돌린다', async () => {
  const { install } = loadShim();
  const { win, saved, Anchor } = fakeWindow();
  assert.equal(install(win), true);
  assert.equal(install(win), false); // 두 번 깔지 않는다

  // FileSaver 방식: 문서에 붙지 않은 링크에 click 이벤트
  const a = new Anchor();
  a.download = 'dol-1.save';
  a.href = win.URL.createObjectURL(new Blob(['한글 저장 ' + 'x'.repeat(70000)], { type: 'text/plain;charset=UTF-8' }));
  assert.equal(a.dispatchEvent(new Event('click')), false);
  // a.click()
  const b = new Anchor();
  b.download = 'b.txt';
  b.href = win.URL.createObjectURL(new Blob(['B']));
  b.click();
  await settle();
  assert.equal(saved.length, 2);
  assert.equal(saved[0].name, 'dol-1.save');
  assert.equal(saved[0].mime, 'text/plain;charset=utf-8');
  assert.ok(saved[0].text.startsWith('한글 저장 x') && saved[0].text.length === 6 + 70000);
  assert.equal(saved[1].text, 'B');
  assert.equal(b.native, 0);

  // 보통 링크는 그대로
  const c = new Anchor();
  c.href = 'https://example.com/';
  c.click();
  assert.equal(c.native, 1);
  let heard = 0;
  c.addEventListener('click', () => heard++);
  c.dispatchEvent(new Event('click'));
  assert.equal(heard, 1);
  // 브리지가 없으면(보통 브라우저) 아무것도 안 한다
  assert.equal(install({}), false);
});

test('안드로이드: 앱 아이콘은 모드 아이콘 heart와 같다', () => {
  const heart = artGrid('heart');
  assert.equal(heart.length, 14);
  assert.equal(readFileSync(ICON_PATH, 'utf8'), launcherIcon(heart), 'node scripts/android-icon.mjs로 다시 만드세요');
});

test('안드로이드: 앱 설정이 워크플로와 맞는다', () => {
  const java = read('android/app/src/main/java/net/lifeunbound/dol/MainActivity.java');
  const flow = read('.github/workflows/apk.yml');
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  // 앱이 여는 HTML을 워크플로가 그 자리에 넣는다
  assert.ok(java.includes('/assets/game/DoL-LifeUnbound.html'));
  assert.ok(flow.includes('android/app/src/main/assets/game'));
  assert.ok(flow.includes('DoL-LifeUnbound.html'));
  // 화면을 돌려도 게임이 다시 열리지 않게
  assert.match(manifest, /configChanges="[^"]*orientation[^"]*screenSize/);
  assert.ok(!manifest.includes('android.permission.INTERNET'));
  // 그림 팩이 들어가므로 공개 릴리스로 올리지 않는다
  assert.ok(flow.includes('--draft'));
  assert.ok(!/gh release (create|edit)[^\n]*--draft=false/.test(flow));
  assert.ok(read('.gitignore').includes('android/app/src/main/assets/game/'));
});
