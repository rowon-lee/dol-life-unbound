// 안드로이드 앱 아이콘: 모드 아이콘 "heart"(금 간 심장, 피 한 방울, src/core/art.js)를 앱 아이콘 벡터로 바꾼다.
//   node scripts/android-icon.mjs   → android/app/src/main/res/drawable/ic_launcher_fg.xml
// 결과는 커밋한다(빌드에 node가 없어도 되게). 시험이 art.js와 같은지 확인한다.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const ICON_PATH = join(ROOT, 'android/app/src/main/res/drawable/ic_launcher_fg.xml');

// 칸 글자 → 색. 바탕이 검정이라 글자색 단계는 밝은 회색으로 둔다. 피는 ui.css --lu-blood.
const PAINT = { '#': '#FFD8D2CC', '+': '#FF6E6A66', '-': '#FF34322F', '*': '#FFA32A22' };

/** art.js의 14×14 그림 하나를 읽는다 */
export function artGrid(name, src = readFileSync(join(ROOT, 'src/core/art.js'), 'utf8')) {
  const m = src.match(new RegExp('\\n\\s+' + name + ': \\[([\\s\\S]*?)\\]'));
  if (!m) throw new Error('art.js에 그림이 없어요: ' + name);
  return [...m[1].matchAll(/'([^']*)'/g)].map((x) => x[1]);
}

function rects(rows, ch) {
  let d = '';
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; ) {
      if (row[x] !== ch) {
        x++;
        continue;
      }
      let w = 1;
      while (row[x + w] === ch) w++;
      d += `M${x},${y}h${w}v1h-${w}z`;
      x += w;
    }
  });
  return d;
}

/** 적응형 아이콘 앞면(108dp). 그림은 안전 영역(가운데 66dp) 안 56dp에 4dp 칸으로 그린다. */
export function launcherIcon(rows) {
  const n = rows.length;
  const off = (27 - n) / 2; // 108dp = 27칸(4dp)
  const paths = Object.entries(PAINT)
    .map(([ch, color]) => [color, rects(rows, ch)])
    .filter(([, d]) => d)
    .map(([color, d]) => `        <path android:fillColor="${color}" android:pathData="${d}" />`)
    .join('\n');
  return `<?xml version="1.0" encoding="utf-8"?>
<!-- scripts/android-icon.mjs가 만든다. 손으로 고치지 말 것. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="27"
    android:viewportHeight="27">
    <group android:translateX="${off}" android:translateY="${off}">
${paths}
    </group>
</vector>
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(ICON_PATH, launcherIcon(artGrid('heart')));
  console.log('만들었어요:', ICON_PATH);
}
