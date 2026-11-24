// 게임 빌드(ModLoader zip 또는 HTML)에서 패시지와 user script를 읽는다. 의존성 없음.
import { readFileSync } from 'node:fs';
import { inflateRawSync, gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';

/** zip 안 파일 목록 → [{ name, read() }] (중앙 디렉터리만 읽는 최소 구현) */
export function readZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('zip 끝 레코드를 찾지 못했어요');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = [];
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('zip 중앙 디렉터리가 이상해요');
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28);
    const xlen = buf.readUInt16LE(p + 30);
    const clen = buf.readUInt16LE(p + 32);
    const off = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nlen);
    files.push({
      name,
      read() {
        const ln = buf.readUInt16LE(off + 26);
        const lx = buf.readUInt16LE(off + 28);
        const start = off + 30 + ln + lx;
        const data = buf.subarray(start, start + csize);
        if (method === 0) return Buffer.from(data);
        if (method === 8) return inflateRawSync(data);
        throw new Error(`지원하지 않는 압축 방식 ${method}: ${name}`);
      },
    });
    p += 46 + nlen + xlen + clen;
  }
  return files;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function unescapeHtml(s) {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENTITIES[e] ?? m;
  });
}

/** 게임 HTML 문자열 → { passages: [{name, tags, text}], userScript, version } */
export function parseGameHtml(html) {
  const a = html.indexOf('<tw-storydata');
  const b = html.indexOf('</tw-storydata>', a);
  if (a < 0 || b < 0) throw new Error('tw-storydata를 찾지 못했어요');
  const sd = html.slice(a, b);
  const passages = [];
  const startnode = (sd.match(/^<tw-storydata[^>]*\sstartnode="(\d+)"/) || [])[1];
  let start = null;
  const re = /<tw-passagedata([^>]*)>([\s\S]*?)<\/tw-passagedata>/g;
  for (const m of sd.matchAll(re)) {
    const attr = (k) => {
      const r = m[1].match(new RegExp(`\\s${k}="([^"]*)"`));
      return r ? unescapeHtml(r[1]) : '';
    };
    passages.push({ name: attr('name'), tags: attr('tags'), text: unescapeHtml(m[2]) });
    if (startnode && attr('pid') === startnode) start = attr('name');
  }
  const us = html.match(/<script[^>]*id="twine-user-script"[^>]*>([\s\S]*?)<\/script>/);
  const userScript = us ? us[1] : '';
  const v = userScript.match(/version:\s*"([\d.]+)"/);
  // CSS 클래스 이름: 게임 JS가 문자열로 넘기는 색 이름(span(text, "pink"))은 번역하면 안 된다
  const css = (html.match(/<style[^>]*id="twine-user-stylesheet"[^>]*>([\s\S]*?)<\/style>/) || [])[1] || '';
  const classes = new Set([...css.matchAll(/\.([A-Za-z][\w-]*)/g)].map((m) => m[1]));
  for (const m of userScript.matchAll(/class=\\?["']([\w -]+)|classList\.add\(\s*["']([\w-]+)/g)) for (const w of (m[1] || m[2]).split(' ')) if (w) classes.add(w);
  for (const w of ['red', 'pink', 'blue', 'lblue', 'green', 'teal', 'purple', 'gold', 'lewd', 'orange', 'yellow', 'black', 'white', 'grey', 'brown', 'def', 'sub', 'brat', 'meek']) classes.add(w);
  return { passages, userScript, version: v ? v[1] : null, start, classes };
}

/** zip 또는 html 경로 → parseGameHtml 결과 */
export function loadGame(path) {
  let buf = readFileSync(path);
  if (buf[0] === 0x1f && buf[1] === 0x8b) buf = gunzipSync(buf); // .html.gz
  if (buf.readUInt32LE(0) === 0x04034b50) {
    const files = readZip(buf);
    const f =
      files.find((x) => /\.mod\.html$/.test(x.name) && !/polyfill/.test(x.name)) ||
      files.find((x) => /\.html$/.test(x.name));
    if (!f) throw new Error('zip 안에 게임 HTML이 없어요');
    return parseGameHtml(f.read().toString('utf8'));
  }
  return parseGameHtml(buf.toString('utf8'));
}

export function sha(s, n = 16) {
  return createHash('sha256').update(s).digest('hex').slice(0, n);
}
