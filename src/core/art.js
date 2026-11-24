/* 모드 그림: 아이콘, 계급장, 장소 머리 그림. 모두 코드로 그리는 작은 SVG(픽셀 격자, 직각)라 파일이 없다.
 *   LU.art.icon(이름)                → 12×12 픽셀 아이콘 (글자색 currentColor)
 *   LU.art.insignia(직업, 직급, 직급 수) → 계급장 (군은 실제 한국군 체계, 제복 직업은 같은 틀을 나눠 씀, 나머지는 칸 막대)
 *   LU.art.banner(장소)              → 모드 장소 머리 그림 (어두운 거리, 비, 불 꺼진 창)
 * 원본 화면 색을 따르도록 색은 CSS 변수(var(--gold) 등)와 currentColor만 쓴다. DOM이 없어도 문자열만 만든다(Node 테스트). */
(function (LU) {
  'use strict';

  /* ---------- 픽셀 격자 → SVG ----------
   * 그림 규칙(모든 아이콘 공통):
   *  - 16×16 격자에 바깥 1칸은 늘 비운다. 그림은 가운데 14×14에만 그려서 모든 아이콘이 같은 크기·같은 바닥선에 선다.
   *  - 색은 글자색(currentColor) 세 단계와 피 한 가지: '#' 진하게, '+' 반(그림자·두 번째 사람·유리 테),
   *    '-' 옅게(유리 속·김·거품·종이), '*' 피(--lu-blood, 망가진 자리 한 군데에만). '.'은 빈칸.
   *  - 1칸 테두리만 있는 외곽선 그림은 안 쓴다. 덩어리로 채우고 속은 빈칸(구멍)이나 흐린 칸으로 판다.
   *  - 망가짐은 금 한 줄·이 빠진 가장자리·피 한 방울로 한 군데만. 쓰는 사람이 뜻을 먼저 읽어야 한다. */
  /** ch 칸을 가로로 이어 붙인 사각형 path로 */
  function gridPath(rows, ch) {
    let d = '';
    rows.forEach((row, y) => {
      let x = 0;
      while (x < row.length) {
        if (row[x] !== ch) {
          x++;
          continue;
        }
        let w = 1;
        while (row[x + w] === ch) w++;
        d += 'M' + x + ' ' + y + 'h' + w + 'v1h-' + w + 'z';
        x += w;
      }
    });
    return d;
  }
  const SIZE = 16;
  /** 14×14 그림 → 바깥 1칸을 비운 16×16 격자 */
  function pad(rows) {
    const empty = '.'.repeat(SIZE);
    return [empty].concat(rows.map((r) => '.' + r + '.'), [empty]);
  }
  // 칸 글자 → 칠하는 방법
  const TONES = [
    ['#', 'fill="currentColor"'],
    ['+', 'fill="currentColor" fill-opacity="0.5"'],
    ['-', 'fill="currentColor" fill-opacity="0.22"'],
    ['*', 'fill="var(--lu-blood, #9b2a24)"'],
  ];

  // 14×14. 위 규칙대로. 주석은 무엇을 그렸는지.
  const ART = {
    // 생활: 가운데로 금이 간 심장, 끝에서 피가 한 방울 떨어진다
    heart: [
      '..............',
      '..####..####..',
      '.######+#####.',
      '.#####+######.',
      '.######+#####.',
      '.#######+####.',
      '..#####+####..',
      '...###+####...',
      '....###+##....',
      '.....##+#.....',
      '......##......',
      '.......*......',
      '.......*......',
      '..............',
    ],
    person: [
      '..............',
      '.....####.....',
      '....######....',
      '....######....',
      '....######....',
      '....######....',
      '.....####.....',
      '......++......',
      '...###..###...',
      '..####++####..',
      '.############.',
      '.############.',
      '.############.',
      '.############.',
    ],
    star: [
      '......##......',
      '......##......',
      '.....####.....',
      '.....####.....',
      '##############',
      '.############.',
      '..##########..',
      '...########...',
      '...########...',
      '..####..####..',
      '..###....###..',
      '.###......###.',
      '.##........##.',
      '..............',
    ],
    // 사람: 앞사람은 진하게, 뒷사람은 흐리게
    people: [
      '.........+++..',
      '..###...+++++.',
      '.#####..+++++.',
      '.#####..+++++.',
      '.#####...+++..',
      '..###.........',
      '........++++++',
      '.#####.+++++++',
      '#######+++++++',
      '#######+++++++',
      '#######+++++++',
      '#######+++++++',
      '#######+++++++',
      '#######+++++++',
    ],
    save: [
      '############..',
      '###++++++####.',
      '###++++..+####',
      '###++++..+####',
      '###++++++#####',
      '##############',
      '##############',
      '##----------##',
      '##-########-##',
      '##----------##',
      '##-######---##',
      '##----------##',
      '##----------##',
      '##############',
    ],
    more: [
      '..............',
      '..............',
      '..............',
      '..............',
      '..............',
      '..............',
      '.##...##...##.',
      '.##...##...##.',
      '..............',
      '..............',
      '..............',
      '..............',
      '..............',
      '..............',
    ],
    // 배고픔: 김이 식어 가는 빈 그릇, 금이 간 옆면
    bowl: [
      '....-....-....',
      '...-....-.....',
      '....-....-....',
      '...-....-.....',
      '..............',
      '##############',
      '#++++++++++++#',
      '##############',
      '.##########+#.',
      '.#########+##.',
      '..#######+##..',
      '...########...',
      '....######....',
      '...########...',
    ],
    drop: [
      '......##......',
      '......##......',
      '.....####.....',
      '.....####.....',
      '....######....',
      '...########...',
      '..##########..',
      '..#.########..',
      '.##.#########.',
      '.##.#########.',
      '.##########++.',
      '..########++..',
      '...#######+...',
      '.....####.....',
    ],
    // 위생: 닳아 가운데가 파인 비누, 거품
    soap: [
      '.........--...',
      '........-..-..',
      '...--....--...',
      '..-..-........',
      '...--...-.....',
      '.......-.-....',
      '........-.....',
      '..............',
      '..####..####..',
      '.############.',
      '##############',
      '##############',
      '++++++++++++++',
      '.++++++++++++.',
    ],
    // 기분: 꽉 찬 얼굴, 눈 밑 그늘, 처진 입
    mood: [
      '....######....',
      '..##########..',
      '.############.',
      '##############',
      '###..####..###',
      '###..####..###',
      '##++######++##',
      '##############',
      '####......####',
      '###.######.###',
      '.############.',
      '.############.',
      '..##########..',
      '....######....',
    ],
    bolt: [
      '........#####.',
      '.......#####..',
      '......#####...',
      '.....#####....',
      '....#####.....',
      '...#####......',
      '..###########.',
      '.......####...',
      '......####....',
      '.....####.....',
      '....###.......',
      '...###........',
      '..##..........',
      '.#............',
    ],
    // 몸: 가운데가 부러져 어긋난 뼈, 부러진 자리에 피
    bone: [
      '.##...........',
      '####..........',
      '#####.........',
      '.#####........',
      '..#####.......',
      '...####.......',
      '....##*.......',
      '.......*##....',
      '.......####...',
      '.......#####..',
      '........#####.',
      '.........#####',
      '..........####',
      '...........##.',
    ],
    // 체온: 비어 있는 관, 오른쪽 눈금
    thermo: [
      '......##......',
      '.....####.....',
      '.....#..#..++.',
      '.....#..#.....',
      '.....#..#..+..',
      '.....#..#.....',
      '.....#..#..++.',
      '.....#..#.....',
      '.....####..+..',
      '....######....',
      '...########...',
      '...+#######...',
      '...++######...',
      '....++####....',
    ],
    cross: [
      '.....####.....',
      '.....####.....',
      '.....####.....',
      '.....####.....',
      '.....####.....',
      '##############',
      '##############',
      '##############',
      '##############',
      '.....####.....',
      '.....####.....',
      '.....####.....',
      '.....####.....',
      '.....####.....',
    ],
    pill: [
      '..............',
      '...+++++####..',
      '..++++++#####.',
      '..++++++#####.',
      '...+++++####..',
      '..............',
      '..............',
      '......####....',
      '.....######...',
      '.....######...',
      '.....#####+...',
      '......##++....',
      '..............',
      '..............',
    ],
    // 돈: 이 빠진 동전에 파운드 표
    coin: [
      '....######....',
      '..##########..',
      '.#########....',
      '.#####...####.',
      '#####.###.####',
      '#####.########',
      '###.....######',
      '#####.########',
      '####.#########',
      '###.......####',
      '.############.',
      '.############.',
      '..##########..',
      '....######....',
    ],
    bank: [
      '......##......',
      '....######....',
      '..##########..',
      '##############',
      '++++++++++++++',
      '..............',
      '.##.##..##.##.',
      '.##.##..##.##.',
      '.##.##..##.##.',
      '.##.##..##.##.',
      '.##.##..##.##.',
      '##############',
      '++++++++++++++',
      '--------------',
    ],
    // 청구서: 귀퉁이 접힌 종이, 글줄은 구멍, 빨간 연체 도장, 찢긴 아래
    bill: [
      '.########++...',
      '.########+++..',
      '.########++++.',
      '.############.',
      '.#.......####.',
      '.############.',
      '.#.........##.',
      '.############.',
      '.#....#######.',
      '.######****##.',
      '.######*..*##.',
      '.######****##.',
      '.############.',
      '.#.#.#.#.#.#..',
    ],
    case: [
      '..............',
      '.....####.....',
      '....#....#....',
      '....#....#....',
      '##############',
      '##############',
      '##############',
      '++++++++++++++',
      '######..######',
      '######..######',
      '##############',
      '##############',
      '##############',
      '.##........##.',
    ],
    // 학업: 펼친 책, 글줄과 가운데 접힌 자리는 흐리게
    book: [
      '..............',
      '###........###',
      '######..######',
      '######++######',
      '#++++#++#++++#',
      '######++######',
      '#+++##++##+++#',
      '######++######',
      '#++++#++#++++#',
      '######++######',
      '#++###++###++#',
      '######++######',
      '##############',
      '..............',
    ],
    skull: [
      '..............',
      '...########...',
      '..#######+##..',
      '.#######+####.',
      '##############',
      '##...####...##',
      '##...####...##',
      '##############',
      '######..######',
      '.############.',
      '..##########..',
      '..#.#.##.#.#..',
      '..##########..',
      '..............',
    ],
    // 집: 기와가 빠진 지붕, 금 간 유리창 하나와 문
    house: [
      '......##......',
      '.....####.....',
      '....######....',
      '...###++###...',
      '..####++####..',
      '.############.',
      '##############',
      '.############.',
      '.#---####...#.',
      '.#---####...#.',
      '.#-+-####...#.',
      '.########...#.',
      '.########...#.',
      '.########...#.',
    ],
    rain: [
      '.....####.....',
      '...########...',
      '..##########..',
      '.############.',
      '##############',
      '##############',
      '.++++++++++++.',
      '..............',
      '..#...#...#...',
      '.#...#...#....',
      '..............',
      '....#...#...#.',
      '...#...#...#..',
      '..............',
    ],
    cuffs: [
      '..............',
      '..............',
      '..............',
      '.####....####.',
      '##..##..##..##',
      '#....#..#....#',
      '#....#++#....#',
      '#....#..#....#',
      '##..##..##..##',
      '.####....####.',
      '..............',
      '..............',
      '..............',
      '..............',
    ],
    // 신문: 흐린 종이에 진한 제목·기사, 더 흐린 사진
    news: [
      '..............',
      '++++++++++++++',
      '+############+',
      '++++++++++++++',
      '+-----+######+',
      '+-----++++++++',
      '+-----+######+',
      '+-----++++++++',
      '+-----+######+',
      '++++++++++++++',
      '+#####+######+',
      '++++++++++++++',
      '+#####+####+++',
      '++++++++++++++',
    ],
    // 가면: 기운 눈구멍 둘, 오른쪽 뺨에서 턱까지 금
    mask: [
      '..##########..',
      '.############.',
      '##############',
      '##############',
      '#....####....#',
      '##....##....##',
      '###########+##',
      '##########+###',
      '.#########+##.',
      '.########+###.',
      '..#######+##..',
      '...#####+##...',
      '....######....',
      '..............',
    ],
    // 죽지 않는 몸: 흐리게 멎어 있던 선이 한 번 크게 뛴다
    pulse: [
      '..............',
      '.......#......',
      '.......#......',
      '......##......',
      '......#.#.....',
      '......#.#.....',
      '......#.#.....',
      '.....#..#.....',
      '-----#..#..###',
      '.........#.#..',
      '.........#.#..',
      '.........#.#..',
      '..........#...',
      '..............',
    ],
    // 신분증: 흐린 사진 칸에 머리, 글줄은 구멍, 오른쪽 아래 귀퉁이가 잘려 나감
    idcard: [
      '..............',
      '..............',
      '##############',
      '#++++#########',
      '#+##+#......##',
      '#+##+#########',
      '#++++#....####',
      '#####+########',
      '##############',
      '#..........###',
      '#############.',
      '############..',
      '..............',
      '..............',
    ],
    // 나이: 위는 거의 다 빠지고 아래에 쌓인 모래, 유리는 흐리게
    hourglass: [
      '##############',
      '.+----------+.',
      '..+--------+..',
      '...+------+...',
      '....+-##-+....',
      '.....+##+.....',
      '......##......',
      '......##......',
      '.....+##+.....',
      '....+-##-+....',
      '...+--##--+...',
      '..+-######-+..',
      '.+##########+.',
      '##############',
    ],
    // 실험 플라스크: 흐린 유리, 바닥에 고인 약과 거품
    flask: [
      '....######....',
      '.....+--+.....',
      '.....+--+.....',
      '.....+--+.....',
      '....+----+....',
      '...+------+...',
      '..+--------+..',
      '.+----------+.',
      '.+####.#####+.',
      '+######.#####+',
      '+############+',
      '+############+',
      '++++++++++++++',
      '..............',
    ],
    // 혈액 봉투: 걸이, 위는 빈 자리, 아래는 피, 눈금, 관 끝에 맺힌 피
    bag: [
      '.....####.....',
      '.....#..#.....',
      '..##########..',
      '..#--------#..',
      '..#--------#..',
      '..#********#..',
      '..#**.*****#..',
      '..#********#..',
      '..#**.*****#..',
      '..#********#..',
      '...########...',
      '......##......',
      '......##......',
      '.......*......',
    ],
    // 칼(뒷골목): 진한 날, 손잡이 반칠, 날 끝 아래로 떨어진 피 한 방울
    knife: [
      '............#.',
      '...........##.',
      '..........###.',
      '.........###..',
      '........###...',
      '.......###....',
      '......###.....',
      '..#..###......',
      '..#####.......',
      '..+++#....*...',
      '.+++......*...',
      '+++......***..',
      '++.......***..',
      '..............',
    ],
    // 경광등(경찰 수배): 위로 퍼지는 빛줄기, 반칠한 유리 덮개, 진한 받침
    siren: [
      '......##......',
      '.#....##....#.',
      '..#........#..',
      '..............',
      '.....####.....',
      '....#++++#....',
      '...#++++++#...',
      '...#++--++#...',
      '...#++--++#...',
      '...#++++++#...',
      '..##########..',
      '.############.',
      '.############.',
      '..............',
    ],
  };
  const ICONS = {};
  const SVGS = {};
  for (const k of Object.keys(ART)) {
    ICONS[k] = pad(ART[k]);
    SVGS[k] = TONES.map(([ch, paint]) => {
      const d = gridPath(ICONS[k], ch);
      return d ? '<path ' + paint + ' d="' + d + '"/>' : '';
    }).join('');
  }

  /** 16×16 아이콘. 없는 이름이면 빈 문자열 */
  function icon(name, cls) {
    const p = SVGS[name];
    if (!p) return '';
    return (
      '<svg class="lu-i' + (cls ? ' ' + cls : '') + '" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" shape-rendering="crispEdges">' + p + '</svg>'
    );
  }

  /* ---------- 계급장 ---------- */
  // 한 개 모양 (7×7 격자, '+'는 반투명 면). 사병 막대는 한 칸 안에 위로 쌓고, 나머지는 가로로 늘어놓는다.
  const MARK = {
    bar: null, // 막대 n개를 한 칸에 쌓는다(barCell)
    chevron: ['.......', '#.....#', '##...##', '.##.##.', '..###..', '...#...', '.......'],
    diamond: ['...#...', '..###..', '.#####.', '#######', '.#####.', '..###..', '...#...'],
    flower: ['..#.#..', '.##.##.', '###.###', '...#...', '###.###', '.##.##.', '..#.#..'],
    star: ['...#...', '..###..', '#######', '.#####.', '..###..', '.##.##.', '##...##'],
    ring: ['..###..', '.#...#.', '#..#..#', '#.###.#', '#..#..#', '.#...#.', '..###..'],
  };
  function barCell(n) {
    const rows = ['.......', '.......', '.......', '.......', '.......', '.......', '.......'];
    const top = (7 - (2 * n - 1)) / 2;
    for (let i = 0; i < n; i++) rows[top + i * 2] = '#######';
    return rows;
  }
  /** 한국 육군 19단계: 이병~병장 막대, 하사~원사 갈매기, 준위 고리, 소위~대위 다이아, 소령~대령 무궁화, 준장~대장 별 */
  const ARMY = [
    ['bar', 1], ['bar', 2], ['bar', 3], ['bar', 4],
    ['chevron', 1], ['chevron', 2], ['chevron', 3], ['chevron', 4],
    ['ring', 1],
    ['diamond', 1], ['diamond', 2], ['diamond', 3],
    ['flower', 1], ['flower', 2], ['flower', 3],
    ['star', 1], ['star', 2], ['star', 3], ['star', 4],
  ];
  // 제복 직업(경찰·소방·해경·세관): 같은 틀을 직급 수에 맞춰 나눈다
  const UNIFORM = ['police', 'fire', 'coastguard', 'customs', 'security'];
  const TIERS = [['bar', 3], ['diamond', 3], ['flower', 3], ['star', 4]];

  /** 계급장 모양: [모양, 개수, 등급(0 사병·1 부사관·2 위관·3 영관·4 장성)] 또는 칸 막대 { meter: n, of: 5 } */
  function insigniaShape(field, rank, total) {
    const n = Math.max(1, total | 0);
    const r = Math.max(0, Math.min(n - 1, rank | 0));
    if (field === 'army' && n === ARMY.length) {
      const [m, c] = ARMY[r];
      return { mark: m, count: c, tier: r < 4 ? 0 : r < 9 ? 1 : r < 12 ? 2 : r < 15 ? 3 : 4 };
    }
    if (UNIFORM.includes(field)) {
      // 맨 아래 직급 = 막대 1개, 맨 위 = 별 4개. 그 사이는 고르게
      const slots = TIERS.reduce((s, t) => s + t[1], 0); // 13
      const k = n === 1 ? slots - 1 : Math.round((r * (slots - 1)) / (n - 1));
      let acc = 0;
      for (let t = 0; t < TIERS.length; t++) {
        if (k < acc + TIERS[t][1]) return { mark: TIERS[t][0], count: k - acc + 1, tier: t === 0 ? 0 : t + 1 };
        acc += TIERS[t][1];
      }
    }
    return { meter: Math.max(1, Math.ceil(((r + 1) / n) * 5)), of: 5 };
  }

  function insignia(field, rank, total) {
    const s = insigniaShape(field, rank, total);
    if (s.meter) {
      // 칸 막대: 찬 칸은 글자색, 빈 칸은 바닥만 남은 흐린 칸
      let d = '';
      let e = '';
      for (let i = 0; i < s.of; i++) {
        if (i < s.meter) d += 'M' + i * 4 + ' 1h3v5h-3z';
        else e += 'M' + i * 4 + ' 5h3v1h-3z';
      }
      return (
        '<svg class="lu-ins lu-ins-meter" viewBox="0 0 19 7" width="19" height="7" aria-hidden="true" shape-rendering="crispEdges">' +
        '<path fill="currentColor" d="' + d + '"/>' + (e ? '<path fill="currentColor" fill-opacity="0.35" d="' + e + '"/>' : '') + '</svg>'
      );
    }
    const cells = s.mark === 'bar' ? [barCell(s.count)] : Array.from({ length: s.count }, () => MARK[s.mark]);
    const w = cells.length * 8 - 1;
    const full = Array.from({ length: 7 }, (_, y) => cells.map((g) => g[y]).join('.'));
    return (
      // 군복에 꿰매 붙인 천 조각처럼 흐린 바탕 위에 올린다
      '<svg class="lu-ins lu-ins-t' + s.tier + '" viewBox="-2 -1 ' + (w + 4) + ' 9" width="' + (w + 4) * 2 + '" height="18" aria-hidden="true" shape-rendering="crispEdges">' +
      '<rect x="-2" y="-1" width="' + (w + 4) + '" height="9" fill="currentColor" fill-opacity="0.13"/>' +
      '<path fill="currentColor" d="' + gridPath(full, '#') + '"/><path fill="currentColor" fill-opacity="0.45" d="' + gridPath(full, '+') + '"/></svg>'
    );
  }

  /* ---------- 장소 머리 그림 ----------
   * 160×40 밤거리. 모든 장소가 같은 틀을 쓴다:
   *  하늘(위는 검고 지평선은 가로등 빛에 뿌옇게, 2×2 디더) → 장소마다 다른 먼 건물 줄 → 가운데 장소 건물
   *  → 젖은 길(불빛이 세로로 번진 반사) → 가로등 하나(깜빡임) → 1×2 픽셀 빗줄기.
   * 지하 연구소만 하늘 없이 콘크리트·형광등. 색은 모두 ui.css의 --lu-* 변수. 난수 대신 장소 이름으로 고정한 수열을 쓴다. */
  const PLACE = {
    'LU Bank': 'bank',
    'LU Jobs': 'jobs',
    'LU Training': 'training',
    'LU Base': 'base',
    'LU Fire Station': 'fire',
    'LU School Office': 'school',
    'LU Court': 'court',
    'LU Realty': 'realty',
    'LU Clinic': 'clinic',
    'LU Backroom': 'backroom',
    'LU Broker': 'broker',
    'LU Pawnshop': 'pawn',
    'LU Lab': 'lab',
    'LU Den': 'den',
  };
  /** 장소 이름으로 고정한 수열(0~1). 게임 난수(LU.rng)를 건드리지 않는다 */
  function seq(key) {
    let h = 2166136261;
    for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
    return () => {
      h = Math.imul(h ^ (h >>> 15), 2246822507);
      h = Math.imul(h ^ (h >>> 13), 3266489909);
      h ^= h >>> 16;
      return (h >>> 0) / 4294967296;
    };
  }
  function rect(x, y, w, h, fill, extra) {
    return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + fill + '"' + (extra || '') + '/>';
  }
  /** 창 줄: lit에 든 칸만 불이 켜져 있다 */
  function windows(x0, y0, cols, rows, lit, gx, gy, w, h) {
    gx = gx || 5;
    gy = gy || 6;
    w = w || 3;
    h = h || 3;
    let s = '';
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const on = lit.includes(y * cols + x);
        s += rect(x0 + x * gx, y0 + y * gy, w, h, on ? 'var(--lu-lit)' : 'var(--lu-win)');
      }
    }
    return s;
  }
  // 2×2 디더 무늬(색마다 하나). 같은 id가 여러 그림에 있어도 내용이 같아 상관없다.
  const DEFS =
    '<defs>' +
    '<pattern id="lu-dh" width="2" height="2" patternUnits="userSpaceOnUse"><rect width="1" height="1" fill="var(--lu-haze)"/><rect x="1" y="1" width="1" height="1" fill="var(--lu-haze)"/></pattern>' +
    '<pattern id="lu-dl" width="2" height="2" patternUnits="userSpaceOnUse"><rect width="1" height="1" fill="var(--lu-lit)"/><rect x="1" y="1" width="1" height="1" fill="var(--lu-lit)"/></pattern>' +
    '<pattern id="lu-dc" width="2" height="2" patternUnits="userSpaceOnUse"><rect width="1" height="1" fill="var(--lu-cold)"/><rect x="1" y="1" width="1" height="1" fill="var(--lu-cold)"/></pattern>' +
    '<pattern id="lu-d0" width="2" height="2" patternUnits="userSpaceOnUse"><rect width="1" height="1" fill="var(--lu-b0)"/><rect x="1" y="1" width="1" height="1" fill="var(--lu-b0)"/></pattern>' +
    '<pattern id="lu-ds" width="2" height="2" patternUnits="userSpaceOnUse"><rect width="1" height="1" fill="var(--lu-snow)"/><rect x="1" y="1" width="1" height="1" fill="var(--lu-snow)"/></pattern>' +
    '</defs>';
  const DITHER = { haze: 'url(#lu-dh)', lit: 'url(#lu-dl)', cold: 'url(#lu-dc)', dark: 'url(#lu-d0)' };

  /** 박공 지붕(픽셀 계단): x..x+w, 꼭대기 y0, 높이 h */
  function gable(x, y0, w, h, fill) {
    let s = '';
    for (let i = 0; i < h; i++) {
      const inset = Math.round(((h - 1 - i) * (w / 2 - 1)) / h);
      s += rect(x + inset, y0 + i, w - inset * 2, 1, fill);
    }
    return s;
  }

  // 가운데 건물: x 44~116 안에. 바닥은 길 위(y 36).
  const CENTER = {
    bank(sc) {
      // 박공과 기둥 넷, 창마다 쇠창살, 계단. 오른쪽 벽의 현금인출기만 차갑게 켜져 있다.
      let s = gable(54, 2, 52, 7, 'var(--lu-b2)') + rect(54, 9, 52, 2, 'var(--lu-b3)');
      s += rect(56, 11, 48, 21, 'var(--lu-b1)');
      for (let i = 0; i < 4; i++) s += rect(59 + i * 12, 12, 4, 19, 'var(--lu-b2)') + rect(59 + i * 12, 12, 1, 19, 'var(--lu-b3)');
      s += rect(76, 22, 8, 10, 'var(--lu-win)');
      for (let i = 0; i < 3; i++) s += rect(77 + i * 3, 22, 1, 10, 'var(--lu-b2)');
      s += rect(97, 22, 4, 5, 'var(--lu-cold)') + rect(98, 27, 2, 1, 'var(--lu-b0)');
      s += figure(93, sc && sc.rain ? 'umbrella' : 'stand'); // 현금인출기 앞에서 잔액을 들여다보는 사람
      s += rect(52, 32, 56, 2, 'var(--lu-b2)') + rect(50, 34, 60, 2, 'var(--lu-b1)');
      return s;
    },
    court() {
      // 은행보다 높고 좁은 기둥, 창 없는 벽, 박공 위 저울, 지붕 깃대에 반쯤 내린 깃발
      let s = gable(52, 4, 56, 8, 'var(--lu-b2)') + rect(52, 12, 56, 2, 'var(--lu-b3)') + rect(54, 14, 52, 20, 'var(--lu-b1)');
      for (let i = 0; i < 6; i++) s += rect(56 + i * 9, 15, 3, 18, 'var(--lu-b2)') + rect(56 + i * 9, 15, 1, 18, 'var(--lu-b3)');
      s += rect(79, 5, 2, 4, 'var(--lu-b0)') + rect(75, 6, 10, 1, 'var(--lu-b0)') + rect(75, 7, 2, 2, 'var(--lu-b0)') + rect(83, 7, 2, 2, 'var(--lu-b0)');
      s += rect(104, 0, 1, 12, 'var(--lu-b3)') + rect(105, 5, 6, 3, 'var(--lu-red)');
      s += rect(77, 25, 6, 9, 'var(--lu-win)') + rect(50, 34, 60, 2, 'var(--lu-b2)');
      return s;
    },
    jobs() {
      // 고용센터: 낮은 건물, 셔터 앞 게시판에 덕지덕지 붙은 구인 쪽지, 문 앞에 선 줄
      let s = rect(50, 12, 60, 24, 'var(--lu-b1)') + rect(48, 10, 64, 3, 'var(--lu-b2)');
      s += rect(54, 14, 22, 3, 'var(--lu-cold)') + windows(80, 15, 5, 1, [0, 1], 5, 6, 4, 4);
      s += rect(54, 20, 24, 12, 'var(--lu-b2)');
      const notes = [[55, 21], [59, 22], [63, 21], [68, 21], [72, 22], [56, 25], [61, 26], [66, 25], [71, 26], [57, 29], [64, 29], [70, 29]];
      for (const [x, y] of notes) s += rect(x, y, 3, 2, 'var(--lu-paper)');
      s += rect(84, 22, 8, 14, 'var(--lu-win)') + rect(85, 23, 6, 1, 'var(--lu-lit)');
      // 줄 선 사람 넷: 머리, 어깨, 다리
      for (let i = 0; i < 4; i++) {
        const x = 96 + i * 5;
        s += rect(x + 1, 27, 2, 2, 'var(--lu-b0)') + rect(x, 29, 4, 5, 'var(--lu-b0)') + rect(x + 1, 34, 1, 2, 'var(--lu-b0)') + rect(x + 2, 34, 1, 2, 'var(--lu-b0)');
      }
      s += rect(95, 26, 7, 1, 'var(--lu-b0)') + rect(98, 25, 1, 1, 'var(--lu-b0)'); // 맨 앞 사람 우산
      return s;
    },
    realty() {
      // 좁은 1층 가게: 진열창을 매물 쪽지가 칸칸이 덮고, 위층은 불 꺼진 원룸 창. 문에 '임대' 쪽지
      let s = rect(60, 2, 40, 34, 'var(--lu-b1)') + windows(63, 5, 6, 2, [7], 6, 6, 4, 4);
      s += rect(58, 18, 44, 3, 'var(--lu-b2)') + rect(62, 19, 20, 1, 'var(--lu-lit)');
      s += rect(62, 22, 24, 12, 'var(--lu-lit)');
      for (let y = 0; y < 3; y++) for (let x = 0; x < 6; x++) s += rect(63 + x * 4, 23 + y * 4, 3, 3, (x + y) % 4 === 1 ? 'var(--lu-win)' : 'var(--lu-paper)');
      s += rect(89, 22, 8, 14, 'var(--lu-win)') + rect(91, 25, 4, 3, 'var(--lu-paper)');
      return s;
    },
    training() {
      // 시립 전문학교 실습동: 톱니 지붕 공장 건물, 굴뚝, 불 하나 켜진 실습실
      let s = rect(48, 14, 66, 22, 'var(--lu-b1)');
      for (let i = 0; i < 5; i++) {
        const x = 48 + i * 13;
        for (let k = 0; k < 6; k++) s += rect(x, 13 - k, 13 - k * 2, 1, 'var(--lu-b2)');
        s += rect(x + 11, 8, 2, 6, 'var(--lu-win)');
      }
      s += rect(104, 0, 4, 14, 'var(--lu-b2)') + rect(104, 0, 4, 1, 'var(--lu-b3)');
      s += windows(52, 19, 8, 1, [5], 7, 6, 5, 5) + rect(76, 27, 10, 9, 'var(--lu-b2)');
      for (let i = 0; i < 3; i++) s += rect(76, 28 + i * 3, 10, 1, 'var(--lu-b0)');
      return s;
    },
    school() {
      // 고등학교 본관: 가운데 시계탑(시계는 멈춤), 양쪽 교실 줄, 교무실 창 하나만 켜짐
      let s = rect(46, 14, 68, 22, 'var(--lu-b1)') + rect(46, 13, 68, 1, 'var(--lu-b3)') + rect(73, 2, 14, 12, 'var(--lu-b2)');
      s += gable(71, 0, 18, 3, 'var(--lu-b2)') + rect(77, 5, 6, 6, 'var(--lu-paper)') + rect(80, 6, 1, 3, 'var(--lu-b0)') + rect(80, 8, 2, 1, 'var(--lu-b0)');
      s += windows(49, 17, 4, 3, [9], 5, 6, 3, 4) + windows(91, 17, 4, 3, [], 5, 6, 3, 4);
      s += rect(76, 26, 8, 10, 'var(--lu-win)') + rect(76, 26, 8, 1, 'var(--lu-b3)');
      return s;
    },
    base() {
      // 군항: 회색 군함 한 척, 크레인 끝 빨간 경고등, 바다에 흔들리는 불빛
      let s = rect(0, 32, 160, 8, 'var(--lu-sea)');
      s += '<path d="M44 26H124L118 33H50z" fill="var(--lu-b2)"/>' + rect(44, 26, 80, 1, 'var(--lu-b3)');
      s += rect(62, 19, 34, 7, 'var(--lu-b1)') + rect(70, 12, 14, 7, 'var(--lu-b1)') + rect(76, 4, 2, 8, 'var(--lu-b2)') + rect(72, 6, 10, 1, 'var(--lu-b2)');
      s += windows(65, 21, 6, 1, [2], 5, 6, 3, 2) + rect(52, 23, 8, 3, 'var(--lu-b1)') + rect(56, 22, 10, 1, 'var(--lu-b2)');
      s += rect(128, 4, 3, 28, 'var(--lu-b2)') + rect(110, 4, 32, 2, 'var(--lu-b2)') + rect(113, 6, 1, 10, 'var(--lu-b3)') + rect(141, 3, 2, 2, 'var(--lu-red2)');
      for (let i = 0; i < 6; i++) s += rect(66 + i * 3 + (i % 2), 34 + (i % 3), 2, 1, 'var(--lu-lit)', ' opacity="0.5"');
      return s;
    },
    clinic() {
      // 3층 상가: 층마다 간판, 3층 의원 간판만 차갑게 켜진 십자. 1층은 셔터, 계단 입구만 열려 있다
      let s = rect(62, 2, 36, 34, 'var(--lu-b1)') + rect(62, 2, 36, 1, 'var(--lu-b3)');
      s += rect(64, 4, 32, 5, 'var(--lu-b2)') + rect(66, 5, 20, 3, 'var(--lu-cold)') + rect(90, 4, 2, 6, 'var(--lu-red2)') + rect(88, 6, 6, 2, 'var(--lu-red2)');
      s += windows(65, 11, 6, 1, [3], 5, 6, 3, 3);
      s += rect(64, 16, 32, 4, 'var(--lu-b2)') + rect(66, 17, 12, 2, 'var(--lu-win)') + rect(80, 17, 14, 2, 'var(--lu-win)');
      s += windows(65, 22, 6, 1, [], 5, 6, 3, 3);
      s += rect(64, 27, 22, 9, 'var(--lu-b2)');
      for (let i = 0; i < 3; i++) s += rect(64, 28 + i * 3, 22, 1, 'var(--lu-b0)');
      s += rect(88, 27, 8, 9, 'var(--lu-win)') + rect(89, 28, 6, 1, 'var(--lu-cold)');
      s += figure(100, 'smoke'); // 계단 입구에서 담배 피우는 사람
      return s;
    },
    backroom() {
      // 부두 창고 뒷문: 반쯤 내린 셔터, 문 위 알전구 하나, 문턱 앞 물웅덩이에 붉은 물
      let s = rect(0, 34, 160, 6, 'var(--lu-sea)') + gable(50, 4, 60, 4, 'var(--lu-b2)') + rect(52, 8, 56, 26, 'var(--lu-b1)');
      s += rect(58, 14, 28, 20, 'var(--lu-b2)');
      for (let i = 0; i < 4; i++) s += rect(58, 15 + i * 3, 28, 1, 'var(--lu-b0)');
      s += rect(58, 28, 28, 6, 'var(--lu-win)') + rect(62, 30, 6, 4, 'var(--lu-b0)');
      s += rect(92, 20, 9, 14, 'var(--lu-win)') + rect(95, 16, 3, 2, 'var(--lu-lit)', ' class="lu-flicker"') + rect(91, 18, 11, 1, 'var(--lu-b3)');
      s += rect(90, 34, 10, 1, 'var(--lu-red)') + rect(93, 35, 5, 1, 'var(--lu-red)');
      s += figure(103, 'sit'); // 차례를 기다리다 벽에 기대 주저앉은 사람
      return s;
    },
    broker() {
      // 골목 안쪽 인쇄소: 셔터는 내려 있고, 쪽문 위 간판 불만 반쯤 켜져 있다. 이층 창 하나에 복사기 불빛
      let s = rect(50, 4, 60, 32, 'var(--lu-b1)') + rect(50, 4, 60, 2, 'var(--lu-b3)');
      s += rect(54, 9, 30, 5, 'var(--lu-b2)') + rect(56, 10, 12, 3, 'var(--lu-lit)') + rect(70, 10, 12, 3, 'var(--lu-win)');
      s += rect(54, 17, 30, 19, 'var(--lu-b2)');
      for (let i = 0; i < 6; i++) s += rect(54, 18 + i * 3, 30, 1, 'var(--lu-b0)');
      s += rect(89, 9, 12, 7, 'var(--lu-cold)') + rect(89, 12, 12, 1, 'var(--lu-b1)');
      s += rect(90, 21, 10, 15, 'var(--lu-win)') + rect(93, 18, 4, 2, 'var(--lu-red2)');
      return s;
    },
    pawn() {
      // 단층 전당포: 쇠창살 진열창 안에 휴대폰·공구, 간판 불은 반만, 옆 골목 뒷문 위 알전구
      let s = rect(52, 12, 50, 24, 'var(--lu-b1)') + rect(50, 10, 54, 3, 'var(--lu-b2)') + rect(50, 10, 54, 1, 'var(--lu-b3)');
      s += rect(56, 14, 36, 4, 'var(--lu-b2)') + rect(58, 15, 14, 2, 'var(--lu-lit)') + rect(74, 15, 16, 2, 'var(--lu-win)');
      s += rect(56, 21, 26, 11, 'var(--lu-lit)', ' opacity="0.55"');
      s += rect(59, 28, 3, 4, 'var(--lu-b0)') + rect(65, 27, 6, 2, 'var(--lu-b0)') + rect(74, 26, 2, 6, 'var(--lu-b0)') + rect(73, 26, 4, 1, 'var(--lu-b0)');
      for (let i = 0; i < 7; i++) s += rect(56 + i * 4, 21, 1, 11, 'var(--lu-b2)');
      s += rect(56, 32, 26, 1, 'var(--lu-b2)') + rect(86, 21, 10, 15, 'var(--lu-b2)') + rect(90, 28, 1, 1, 'var(--lu-b3)');
      s += rect(112, 24, 8, 12, 'var(--lu-win)') + rect(114, 21, 3, 2, 'var(--lu-lit)', ' class="lu-flicker"');
      return s;
    },
    den() {
      // 공단 컨테이너 사무실: 두 단으로 쌓은 컨테이너, 위 칸 하나에만 창을 뚫어 형광등, 철계단, 아래 열린 문 안의 사람,
      // 시동을 켠 채 서 있는 차(전조등), 담배 피우며 망보는 사람
      let s = '';
      for (let i = 0; i < 3; i++) {
        const x = 44 + i * 25;
        s += rect(x, 24, 24, 12, 'var(--lu-b1)');
        for (let k = 1; k < 24; k += 3) s += rect(x + k, 25, 1, 10, 'var(--lu-b2)');
      }
      for (let i = 0; i < 2; i++) {
        const x = 56 + i * 25;
        s += rect(x, 13, 24, 11, 'var(--lu-b2)');
        for (let k = 1; k < 24; k += 3) s += rect(x + k, 14, 1, 9, 'var(--lu-b1)');
      }
      s += rect(84, 16, 10, 5, 'var(--lu-cold)', ' class="lu-flicker"') + rect(84, 18, 10, 1, 'var(--lu-b1)');
      for (let i = 0; i < 5; i++) s += rect(106 + i * 2, 22 - i * 2, 3, 1, 'var(--lu-b3)');
      s += rect(70, 26, 8, 10, 'var(--lu-lit)') + rect(73, 29, 2, 2, 'var(--lu-b0)') + rect(72, 31, 4, 5, 'var(--lu-b0)');
      s += rect(14, 29, 26, 5, 'var(--lu-b2)') + rect(19, 25, 14, 4, 'var(--lu-b2)') + rect(21, 26, 10, 2, 'var(--lu-win)');
      s += rect(17, 34, 4, 2, 'var(--lu-b0)') + rect(33, 34, 4, 2, 'var(--lu-b0)') + rect(40, 30, 2, 2, 'var(--lu-lit)') + rect(42, 30, 8, 2, 'var(--lu-lit)', ' opacity="0.35"');
      s += figure(124, 'smoke');
      return s;
    },
    fire() {
      // 소방서: 차고 셋 중 하나만 열려 붉은 차 앞머리가 보인다, 호스를 말리는 망루
      let s = rect(48, 10, 52, 26, 'var(--lu-b1)') + rect(48, 10, 52, 1, 'var(--lu-b3)') + rect(100, 0, 12, 36, 'var(--lu-b2)');
      s += rect(52, 13, 44, 4, 'var(--lu-red)');
      for (let i = 0; i < 3; i++) s += rect(52 + i * 15, 20, 13, 16, 'var(--lu-b2)');
      for (let i = 0; i < 4; i++) s += rect(52, 21 + i * 3, 13, 1, 'var(--lu-b0)') + rect(82, 21 + i * 3, 13, 1, 'var(--lu-b0)');
      s += rect(67, 20, 13, 16, 'var(--lu-win)') + rect(69, 27, 9, 9, 'var(--lu-red2)') + rect(70, 28, 7, 3, 'var(--lu-win)') + rect(69, 33, 2, 1, 'var(--lu-lit)') + rect(76, 33, 2, 1, 'var(--lu-lit)');
      s += windows(103, 3, 1, 4, [1], 5, 7, 6, 4) + rect(110, 6, 1, 22, 'var(--lu-b3)');
      return s;
    },
  };

  /** 먼 건물 줄: 장소마다 다른 높이, 불은 거의 다 꺼져 있다 */
  function skyline(rnd, snow) {
    let s = '';
    let x = -2;
    while (x < 160) {
      const w = 8 + Math.floor(rnd() * 12);
      const top = 12 + Math.floor(rnd() * 13);
      if (x + w < 44 || x > 116) {
        s += rect(x, top, w, 40 - top, 'var(--lu-b0)');
        if (snow) s += rect(x, top, w, 1, 'var(--lu-snow)', ' opacity="0.55"');
        if (rnd() < 0.35) s += rect(x + 1 + Math.floor(rnd() * Math.max(1, w - 3)), top - 3, 1, 3, 'var(--lu-b0)'); // 안테나
        for (let wy = top + 3; wy < 33; wy += 4) for (let wx = x + 2; wx < x + w - 2; wx += 3) if (rnd() < 0.06) s += rect(wx, wy, 1, 2, 'var(--lu-lit)', ' opacity="0.7"');
      } else {
        s += rect(x, top + 6, w, 34 - top, 'var(--lu-b0)');
      }
      x += w;
    }
    return s;
  }

  /** 사람 그림자: 'stand' 선 사람, 'umbrella' 우산 쓴 사람, 'sit' 벽에 기대 주저앉은 사람, 'smoke' 담배 피우는 사람(불씨) */
  function figure(x, kind) {
    const c = 'var(--lu-b0)';
    if (kind === 'sit') return rect(x + 1, 30, 2, 2, c) + rect(x, 32, 4, 3, c) + rect(x + 3, 34, 4, 2, c);
    let s = rect(x + 1, 27, 2, 2, c) + rect(x, 29, 4, 5, c) + rect(x + 1, 34, 1, 2, c) + rect(x + 2, 34, 1, 2, c);
    if (kind === 'umbrella') s += rect(x - 2, 25, 8, 1, c) + rect(x - 1, 24, 6, 1, c) + rect(x + 2, 26, 1, 1, c);
    if (kind === 'smoke') s += rect(x + 4, 29, 1, 1, c) + rect(x + 5, 29, 1, 1, 'var(--lu-ember)', ' class="lu-flicker"') + rect(x + 5, 26, 1, 2, 'var(--lu-haze)');
    return s;
  }

  /** 시각·날씨 → 그림 상태. 원본이 없으면(시험) 비 오는 밤 */
  function scene(env) {
    env = env || {};
    const h = typeof env.hour === 'number' ? env.hour : 22;
    const phase = h >= 20 || h < 5 ? 'night' : h < 7 || h >= 17 ? 'dusk' : 'day';
    const w = env.weather || 'lightPrecipitation';
    const fall = { lightPrecipitation: 1, heavyPrecipitation: 2, storm: 3, thunderstorm: 3 }[w] || 0;
    return { phase, weather: w, fall, snow: !!env.snow && fall > 0, rain: !env.snow && fall > 0, clouds: fall > 0 || w === 'heavyClouds', thunder: w === 'thunderstorm' };
  }

  function sky(rnd, sc) {
    // 위는 어둡고 지평선은 도시 불빛에 뿌옇다. 흐리면 위에 구름 띠, 맑은 밤이면 흐린 별 몇 개
    let s = rect(0, 0, 160, 40, 'var(--lu-sky)') + rect(0, 18, 160, 10, DITHER.haze) + rect(0, 28, 160, 12, 'var(--lu-haze)');
    if (sc.clouds) {
      let x = -6;
      while (x < 160) {
        const w = 14 + Math.floor(rnd() * 22);
        const y = Math.floor(rnd() * 5);
        s += rect(x, y, w, 3 + Math.floor(rnd() * 3), DITHER.haze) + rect(x + 3, y + 1, w - 6, 2, 'var(--lu-haze)');
        x += w - 4;
      }
    } else if (sc.phase === 'night') {
      for (let i = 0; i < 14; i++) s += rect(Math.floor(rnd() * 160), Math.floor(rnd() * 14), 1, 1, 'var(--lu-rain)', ' opacity="' + (0.4 + rnd() * 0.5).toFixed(2) + '"');
    }
    if (sc.thunder) {
      // 번개: 하늘을 가르는 꺾인 선과 화면 전체 번쩍임
      s += '<g class="lu-thunder"><rect width="160" height="40" fill="var(--lu-snow)" opacity="0.18"/>' +
        '<path d="M122 0h2v6h-2zM120 6h2v5h-2zM121 11h2v4h-2zM119 15h2v4h-2z" fill="var(--lu-snow)"/></g>';
    }
    return s;
  }

  function street(rnd, lampX, sc) {
    // 길: 연석, 아스팔트. 젖었으면 불빛이 세로로 번지고 웅덩이가 생긴다. 눈이면 하얗게 덮인다
    let s = rect(0, 36, 160, 1, 'var(--lu-b2)') + rect(0, 37, 160, 3, 'var(--lu-street)');
    if (sc.snow) return s + rect(0, 36, 160, 2, 'var(--lu-snow)', ' opacity="0.7"') + rect(0, 38, 160, 2, 'url(#lu-ds)', ' opacity="0.5"');
    if (sc.phase !== 'day') s += rect(lampX - 3, 37, 7, 3, DITHER.lit, ' opacity="0.45"');
    if (sc.rain) for (let i = 0; i < 5; i++) s += rect(4 + Math.floor(rnd() * 150), 38 + (i % 2), 4 + Math.floor(rnd() * 6), 1, 'var(--lu-haze)');
    return s;
  }

  function lamp(x, sc) {
    // 가로등: 기둥, 팔, 등. 낮에는 꺼져 있고, 밤에는 아래로 디더 빛 원뿔. 등과 빛은 같이 깜빡인다
    let s = rect(x, 12, 1, 24, 'var(--lu-b3)') + rect(x - 4, 12, 5, 1, 'var(--lu-b3)') + rect(x - 6, 12, 3, 2, 'var(--lu-b2)');
    if (sc.phase === 'day') return s + rect(x - 6, 14, 3, 1, 'var(--lu-win)');
    s += '<g class="lu-flicker">' + rect(x - 6, 14, 3, 1, 'var(--lu-lit)') + '<path d="M-6 15h3l4 21h-11z" transform="translate(' + x + ' 0)" fill="' + DITHER.lit + '" opacity="0.22"/></g>';
    return s;
  }

  function weather(rnd, sc) {
    // 비는 1×2, 눈은 1×1. 같은 무늬를 한 화면 위에 하나 더 두고 아래로 흘려서 끊김 없이 떨어진다
    if (!sc.fall) return '';
    const n = sc.snow ? [0, 28, 50, 70][sc.fall] : [0, 34, 64, 96][sc.fall];
    let d = '';
    for (let i = 0; i < n; i++) {
      const x = Math.floor(rnd() * 160);
      const y = Math.floor(rnd() * 40);
      d += sc.snow ? 'M' + x + ' ' + y + 'h1v1h-1zM' + x + ' ' + (y - 40) + 'h1v1h-1z' : 'M' + x + ' ' + y + 'h1v2h-1zM' + x + ' ' + (y - 40) + 'h1v2h-1z';
    }
    let s = '<g class="' + (sc.snow ? 'lu-snowfall' : 'lu-rainfall lu-rain' + sc.fall) + '"><path d="' + d + '" fill="var(' + (sc.snow ? '--lu-snow' : '--lu-rain') + ')"/></g>';
    if (sc.rain) {
      let sp = '';
      for (let i = 0; i < 6 + sc.fall * 4; i++) sp += 'M' + Math.floor(rnd() * 160) + ' 37h1v1h-1z';
      s += '<path class="lu-flicker" d="' + sp + '" fill="var(--lu-rain)" opacity="0.7"/>';
    }
    return s;
  }

  function lab() {
    // 지하: 콘크리트 벽 이음매, 천장 형광등 하나(차갑게 깜빡임), 투입구 달린 철문, 바닥 배수구, 천장에서 떨어지는 물
    let s = rect(0, 0, 160, 40, 'var(--lu-b1)') + rect(0, 0, 160, 5, 'var(--lu-b0)') + rect(0, 5, 160, 1, 'var(--lu-b2)');
    for (let x = 0; x < 160; x += 20) s += rect(x, 6, 1, 30, 'var(--lu-b0)');
    for (let y = 14; y < 36; y += 10) s += rect(0, y, 160, 1, 'var(--lu-b0)');
    s += '<g class="lu-flicker">' + rect(60, 6, 40, 2, 'var(--lu-cold)') + rect(56, 8, 48, 8, DITHER.cold, ' opacity="0.35"') + '</g>';
    s += rect(66, 12, 28, 24, 'var(--lu-b2)') + rect(66, 12, 28, 1, 'var(--lu-b3)') + rect(68, 14, 24, 20, 'var(--lu-b1)');
    s += rect(74, 18, 12, 3, 'var(--lu-win)') + rect(86, 24, 3, 4, 'var(--lu-b3)') + rect(72, 30, 16, 1, 'var(--lu-b2)');
    s += rect(0, 36, 160, 4, 'var(--lu-street)') + rect(0, 36, 160, 1, 'var(--lu-b2)') + rect(110, 37, 8, 2, 'var(--lu-win)');
    for (let i = 0; i < 4; i++) s += rect(112 + i * 2, 37, 1, 2, 'var(--lu-b2)');
    s += rect(40, 6, 1, 2, 'var(--lu-rain)') + rect(40, 14, 1, 2, 'var(--lu-rain)') + rect(39, 37, 3, 1, 'var(--lu-rain)') + rect(130, 22, 1, 2, 'var(--lu-rain)');
    for (let i = 0; i < 5; i++) s += rect(10 + i * 4, 20, 1, 6, 'var(--lu-b0)'); // 벽에 그은 날짜
    s += rect(9, 23, 21, 1, 'var(--lu-b0)');
    return s;
  }

  /** 장소 머리 그림. env = { hour, weather(원본 Weather.name), snow }. 없으면 비 오는 밤 */
  function banner(passage, env) {
    const kind = PLACE[passage];
    if (!kind) return '';
    let s;
    let cls = 'lu-banner';
    if (kind === 'lab') s = lab();
    else {
      const sc = scene(env);
      cls += ' lu-' + sc.phase;
      const rnd = seq(kind);
      const lampX = rnd() < 0.5 ? 20 + Math.floor(rnd() * 16) : 126 + Math.floor(rnd() * 16);
      s = sky(seq(kind + ':sky'), sc) + skyline(rnd, sc.snow) + CENTER[kind](sc) + street(rnd, lampX - 5, sc) + lamp(lampX, sc) + weather(seq(kind + ':' + sc.weather), sc);
    }
    return '<svg class="' + cls + '" viewBox="0 0 160 40" preserveAspectRatio="xMidYMid slice" role="img" aria-hidden="true" shape-rendering="crispEdges">' + DEFS + s + '</svg>';
  }

  LU.art = { icon, insignia, insigniaShape, banner, names: () => Object.keys(ICONS), PLACE, _grid: ICONS };

  // 모드 장소 패시지 맨 위에 머리 그림을 붙인다(패시지 이름 기준이라 번역 모드와 안 부딪힘)
  if (typeof document === 'undefined' || typeof jQuery === 'undefined') return;
  jQuery(document).on(':passagerender', (ev) => {
    try {
      const V = typeof State !== 'undefined' && State.variables;
      const w = V && LU.game && LU.game.weather ? LU.game.weather(V) : null;
      const hour = typeof Time !== 'undefined' && typeof Time.hour === 'number' ? Time.hour : undefined;
      const svg = banner(ev.passage && ev.passage.title, { hour, weather: w && w.name, snow: w && w.snow });
      if (svg) jQuery(ev.content).prepend(svg);
    } catch (e) {
      console.error('[LU] 장소 그림 실패', e);
    }
  });
})(globalThis.LU);
