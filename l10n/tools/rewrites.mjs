// 영어 조각을 이어 붙여 문장을 만드는 위젯(옷차림 설명 등)은 문장 번역으로 어순을 바꿀 수 없다.
// 이런 패시지는 l10n/ko/rewrites/*.txt의 코드 패치(찾기 → 바꾸기)로 한국어 문장 틀을 만든다.
// 패치가 있는 패시지는 번역 메모리를 쓰지 않고 패치만 적용한다(패시지 안 글자를 모두 패치가 맡는다).
// 원본 게임 버전이 달라 찾는 글이 하나라도 없으면 그 패시지는 원문 그대로 둔다.
// '=== after: 패시지' 아래 패치는 번역 메모리를 적용한 뒤의 글에 덧댄다(큰 패시지의 일부만 고칠 때).
// 이때 찾는 글은 번역된 글 기준이고, 하나라도 못 찾으면 덧대기만 건너뛴다(번역은 그대로).
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

/** 패치 파일 글 → [{ passage, after, find, all, replace }] */
export function parseRewrites(src) {
  const out = [];
  let passage = null;
  let after = false;
  let cur = null;
  let mode = null;
  let buf = [];
  const end = () => {
    const s = buf.join('\n').replace(/^\n+|\n+$/g, '');
    if (mode === 'find') cur = { passage, after, find: s, all: cur?.allNext ?? false, replace: null };
    else if (mode === 'replace' && cur) {
      cur.replace = s;
      out.push(cur);
      cur = null;
    }
    buf = [];
  };
  for (const line of src.split('\n')) {
    const m = line.match(/^=== ((passage|after): (.+)|find all|find|replace)\s*$/);
    if (m) {
      end();
      if (m[3]) {
        passage = m[3].trim();
        after = m[2] === 'after';
        mode = null;
      } else if (m[1] === 'replace') mode = 'replace';
      else {
        mode = 'find';
        cur = { allNext: m[1] === 'find all' };
      }
      continue;
    }
    if ((mode === null && /^#/.test(line)) || /^## /.test(line)) continue; // '## '는 패치 사이 어디서나 주석
    if (mode) buf.push(line);
  }
  end();
  return out;
}

/** l10n/ko/rewrites/*.txt 읽기 → Map(패시지 이름 → 패치 목록) */
export function loadRewrites(dir) {
  const map = new Map();
  if (!existsSync(dir)) return map;
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.txt')).sort()) {
    for (const r of parseRewrites(readFileSync(join(dir, f), 'utf8'))) {
      if (!map.has(r.passage)) map.set(r.passage, []);
      map.get(r.passage).push(r);
    }
  }
  return map;
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** 공백·줄바꿈 차이를 무시하는 찾기 정규식 */
function findRe(find, all) {
  return new RegExp(find.trim().split(/\s+/).map(esc).join('\\s+'), all ? 'g' : '');
}

/**
 * 패치 적용. 반환: { text, missed: [find …] }. 하나라도 못 찾으면 text는 원문 그대로.
 * find(정확히 한 번)가 두 번 이상 나와도 실패로 본다.
 */
export function applyRewrites(text, patches) {
  let out = text;
  const missed = [];
  for (const p of patches) {
    const re = findRe(p.find, true);
    const n = (out.match(re) || []).length;
    if (n === 0 || (!p.all && n > 1)) {
      missed.push(p.find);
      continue;
    }
    // 바꾸는 글의 $ 는 그대로 넣는다
    out = out.replace(re, () => p.replace);
  }
  return missed.length ? { text, missed } : { text: out, missed };
}
