// 그림 모드 계획: 원본 img 목록과 겹쳐 쓸 그림 팩(층) 목록을 받아, 최종으로 어떤 파일을 어디서 가져올지 정한다.
// 파일을 읽지 않는 순수 함수라 테스트에서 바로 쓴다. 실제 묶기는 build-art.mjs.
//  - 경로는 모두 img/ 아래 상대 경로("body/base-classic.png").
//  - 원본에 없는 경로는 게임이 부르지 않으므로 뺀다(모바일 용량). 대소문자만 다르면 원본 표기로 맞춘다.
//  - 같은 층 안에서 대소문자만 다른 파일이 여럿이면 원본과 똑같은 표기를 고른다.
//  - 뒤 층이 앞 층을 덮는다.
//  - 새 DoL은 입·눈물·홍조·립스틱을 얼굴 모양 폴더(face/<스타일>/<모양>/) 안으로 옮겼다. 0.5.12.13은 face/<스타일>/ 바로 아래에서
//    찾으므로, 그 층에 바로 아래 파일이 없고 기본 모양(default/) 안에 있으면 그것을 원본 경로로 쓴다(VARIANT_FALLBACK).
//    이게 없으면 Goose 초상의 입이 빠지고 원본 입이 원래 몸 자리에 그려진다.

export const IMAGE_EXT = /\.(png|gif|jpe?g|webp|svg)$/i;
/** 원본 경로 face/<스타일>/<파일> → 팩의 face/<스타일>/default/<파일> */
const FACE_TOP = /^(face\/[^/]+)\/([^/]+)$/;
const VARIANT_FALLBACK = 'default';

/**
 * @param {{ vanilla: string[], layers: { id: string, files: string[], remove?: string[] }[] }} input
 * @returns {{ files: Map<string, { layer: string, src: string }>, stats: object[] }}
 */
export function planArt({ vanilla, layers }) {
  const byLower = new Map();
  for (const v of vanilla) byLower.set(v.toLowerCase(), v);
  const files = new Map();
  const stats = [];
  for (const layer of layers) {
    const removed = new Set(layer.remove || []);
    const st = { id: layer.id, total: 0, used: 0, overrides: 0, renamed: 0, moved: 0, removed: 0, notImage: 0, unknown: [] };
    const own = new Map(); // 이 층의 그림 (소문자 → 팩 안 경로)
    const picked = new Map(); // 원본 경로 → 이 층의 파일
    for (const src of layer.files) {
      st.total++;
      if (removed.has(src)) {
        st.removed++;
        continue;
      }
      if (!IMAGE_EXT.test(src)) {
        st.notImage++;
        continue;
      }
      if (!own.has(src.toLowerCase())) own.set(src.toLowerCase(), src);
      const target = byLower.get(src.toLowerCase());
      if (!target) {
        st.unknown.push(src);
        continue;
      }
      const prev = picked.get(target);
      if (prev && prev === target) continue; // 이미 원본과 같은 표기를 골랐다
      picked.set(target, src);
    }
    for (const target of vanilla) {
      if (picked.has(target)) continue;
      const m = FACE_TOP.exec(target);
      if (!m) continue;
      const src = own.get(`${m[1]}/${VARIANT_FALLBACK}/${m[2]}`.toLowerCase());
      if (!src) continue;
      picked.set(target, src);
      st.moved++;
    }
    for (const [target, src] of picked) {
      st.used++;
      if (src !== target) st.renamed++;
      if (files.has(target)) st.overrides++;
      files.set(target, { layer: layer.id, src });
    }
    stats.push(st);
  }
  return { files, stats };
}

/** BeautySelectorAddon 모드 1 boot.json. paths는 zip 안 경로("img/…") */
export function artBoot({ name, nickName, version, type }, paths, extra = []) {
  return {
    name,
    nickName,
    version,
    styleFileList: [],
    scriptFileList: [],
    tweeFileList: [],
    imgFileList: [],
    additionFile: extra,
    additionBinaryFile: paths,
    addonPlugin: [
      {
        modName: 'BeautySelectorAddon',
        addonName: 'BeautySelectorAddon',
        modVersion: '^2.0.0',
        params: { type, imgFileList: paths },
      },
    ],
    dependenceInfo: [{ modName: 'BeautySelectorAddon', version: '^2.0.0' }],
  };
}
