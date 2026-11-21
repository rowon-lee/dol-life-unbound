// 대명사 위젯 한국어화: <<he>>, <<his>>, <<him>> 같은 위젯은 코드 안의 문자열("he", "she" …)을 출력한다.
// 번역문에 남은 대명사 자리표시가 영어로 나오지 않게, 위젯 정의 안의 문자열만 한국어로 바꾼다.
// 위젯 이름과 문자열 값으로만 찾으므로(영어 문장 아님) 다른 모드와 충돌이 적다.

const SUBJ = { he: '그', she: '그녀', it: '그것', one: '누군가', they: '그들' };
const MAPS = {
  he: SUBJ,
  hes: { "he's": '그', "she's": '그녀', "it's": '그것', 'one is': '누군가', "they're": '그들' },
  his: { his: '그의', her: '그녀의', its: '그것의', the: '그', their: '그들의' },
  hers: { his: '그의 것', hers: '그녀의 것', its: '그것의 것', theirs: '그들의 것' },
  him: { him: '그', her: '그녀', it: '그것', them: '그들' },
  himself: { himself: '자신', herself: '자신', itself: '자신', themself: '자신', themselves: '자신들' },
  pher: { his: '그의', her: '그녀의' },
  phim: { him: '그', her: '그녀' },
};

/** 위젯 이름 → 바꿀 표 (없으면 null). He(대문자)는 이름·묘사를 출력하는 다른 위젯이라 따로 다룬다. */
export function pronounMap(widget) {
  if (widget === 'He') return null;
  const m = widget.match(/^(?:nnpc_|b)?(he|hes|his|hers|him|himself|pher|phim)$/i);
  if (!m) return null;
  return MAPS[m[1].toLowerCase()] || null;
}

function replaceLiterals(body, map) {
  return body.replace(/"([^"\n]*)"/g, (all, s) => {
    const ko = map[s.toLowerCase()];
    return ko == null ? all : JSON.stringify(ko);
  });
}

/**
 * 패시지 본문에서 대명사 위젯 정의를 찾아 출력 문자열을 한국어로 바꾼다.
 * 반환: { text, changed }
 */
export function patchPronouns(text) {
  let changed = 0;
  const out = text.replace(/(<<widget\s+"([^"]+)"[^>]*>>)([\s\S]*?)(<<\/widget>>)/g, (all, open, name, body, close) => {
    let nb = body;
    if (name === 'He') {
      // "The doctor"처럼 앞에 붙는 관사를 뺀다. 이름·묘사 자체는 그대로 (런타임 문자열 번역은 따로).
      nb = nb.replace(/"The " \+ /g, '').replace(/"The pale figure"/g, '"창백한 형체"');
    } else {
      const map = pronounMap(name);
      if (!map) return all;
      nb = replaceLiterals(body, map);
    }
    if (nb !== body) changed++;
    return open + nb + close;
  });
  return { text: out, changed };
}

// <<possessedWord 'You'>>는 인자 글자를 그대로 출력한다(빙의 상태면 색만 바뀜). 번역문에 남은 이 위젯의 영어 인자를 바꾼다.
const POSSESSED = { you: '당신', your: '당신의', "you're": '당신', "you've": '당신', yourself: '자신' };

/** 본문의 <<possessedWord 'You' …>> 인자를 한국어로. 반환: { text, changed } */
export function patchPossessed(text) {
  let changed = 0;
  const out = text.replace(/(<<possessedWord\s+)(?:"([^"\n]+)"|'([^'\n]+)')/g, (all, head, a, b) => {
    const ko = POSSESSED[(a ?? b).toLowerCase()];
    if (!ko) return all;
    changed++;
    return `${head}'${ko}'`;
  });
  return { text: out, changed };
}
