# DoL 한국어 번역 (DoL-KO 모드)

DoL 0.5.12.13 영어 원문을 Claude API로 한국어로 옮기는 도구입니다. 결과는 LifeUnbound와 따로 쓰는 번역 모드
`DoL-KO.mod.zip`이 됩니다. 게임 코드(매크로, 변수, 링크 대상)는 건드리지 않고 화면 글자만 바꿉니다.

## 어떻게 돌아가나
1. `tools/twee.mjs`가 패시지를 코드와 글로 나눕니다. 문장 안의 코드는 `⟦1⟧` 같은 자리표시로 바꿔서 보냅니다.
2. 같은 문장은 한 번만 번역합니다(해시 기준). 결과는 `ko/tm/*.json`(번역 메모리)에 쌓입니다.
3. 번역이 돌아오면 자리표시 개수·순서, 링크 글자 등을 검사하고, 통과한 것만 씁니다. 실패한 것은 `ko/failures.json`에 남고 한 번 더 보냅니다.
4. `tools/build-ko.mjs`가 번역 메모리를 원문에 끼워 넣어 모드 zip을 만듭니다.
   모드는 ModLoader가 다른 모드를 합치기 직전에 원본 패시지 본문을 바꿉니다(`mod/inject.js`).
   이름 뒤 조사 `{이/가}` 등은 화면에 나온 뒤 받침을 보고 고릅니다(`mod/screen.js`).

## 실행 (GitHub Actions)
- `ko/job.json`을 바꿔서 push하거나, **Actions → l10n → Run workflow**를 누르면 돕니다.
- API 키는 저장소 시크릿 `ANTHROPIC_API_KEY`를 씁니다. 키를 파일이나 로그에 넣지 마세요.
- 게임 파일은 이 저장소의 임시(draft) 릴리스 `game-0.5.12.13`에서 받습니다. 저장소에는 올리지 않습니다.
- 배치 API(반값)로 보내고 최대 약 5시간 기다립니다. 다 못 받으면 다음 실행 때 이어서 받습니다.
- 결과를 받을 때마다 봇이 같은 브랜치에 커밋합니다. 다 끝나면 **DoL-KO-mod** 아티팩트에 모드 zip이 올라갑니다.

## 비용 상한
- `job.json`의 `capUSD`: 이 작업에 쓸 최대 금액. 보내기 전에 예상 금액을 더해 보고 넘으면 멈춥니다.
- `ko/state.json`의 `maxTotalUSD`(기본 95): 지금까지 쓴 돈 전체의 한도.
- 비용만 미리 보기: `node l10n/tools/translate.mjs estimate --game <게임 zip 또는 html>`

## job.json 단계
| set | 뜻 |
|---|---|
| `glossary` | 인물·장소·수치 이름 용어집 만들기 (`ko/glossary.json`) |
| `pilot` | 시험 번역. 패시지 `count`개를 `models` 각각으로 번역해 `ko/pilot/<모델>.json`에 저장 (비교용) |
| `all` | 본 번역. `limit`으로 요청 수를 나눠서 보낼 수 있음. `ko/tm/`에 저장 |

## 게임에서 보기
`dist/DoL-KO.mod.zip`이 있으면 `npm run serve`가 LifeUnbound보다 먼저 자동으로 로드합니다.
내 PC에서는 Mod 관리 화면에서 `DoL-KO.mod.zip`을 LifeUnbound보다 먼저 추가합니다.

## 시험 번역 비교 페이지
`node l10n/tools/compare.mjs --game <게임 파일>` → `dist/l10n-compare.html`. 영어 원문과 모델별 번역을 나란히 보고,
더 나은 칸을 눌러 모델별로 몇 번 골랐는지 셀 수 있습니다. 게임 원문이 들어가므로 커밋하지 않습니다.

## 게임 코드가 만드는 화면 글자
사이드바 메뉴, 옷·가구 이름, 팁처럼 JS나 매크로 인자에서 만들어지는 글자는 `tools/strings.mjs`가 모아서
`ko/strings.json`(영어 → [한국어, 종류])로 번역합니다(job.json의 `"set": "strings"`).
게임 안에서는 `mod/screen.js`가 화면에 나온 글자만 바꿉니다. 게임 변수는 그대로라서 동작에 영향이 없습니다.
- 글자 덩어리 전체가 사전에 있으면 통째로, 한국어 문장 속 영어 이름은 낱말 단위로 바꿉니다.
- 잘못된 번역은 `ko/strings-overrides.json`에 적으면 우선합니다(`["", "skip"]`은 바꾸지 않음).

## 조각을 이어 붙인 문장
- 매크로 문자열 안의 문장(`<<set _t to "<<possessedWord 'You'>> are naked!">>`, `<<add_link "Travel<br>">>`)은
  `twee.mjs`가 안쪽도 번역 단위로 나눕니다. 번역문의 따옴표는 둥근 따옴표로 바꿔 넣습니다.
- 문자열과 값을 `+`로 이어 붙인 식(전투 행동 `"Grab " + $_target.pronouns.his + " " + _penis`)은 한 단위
  `Grab ⟦1⟧ ⟦2⟧`로 번역하고, 번역 어순대로 식을 다시 만듭니다(`"" + _penis + "{을/를} 잡는다"`).
  이름·키·클래스·패시지 이름을 만드는 식은 건드리지 않습니다.
- 그래도 어순을 못 바꾸는 위젯(사이드바 옷차림 설명)은 `ko/rewrites/*.txt`의 코드 패치(찾기 → 바꾸기)로
  한국어 문장 틀을 씁니다. 원본 버전이 달라 하나라도 못 찾으면 그 패시지는 보통 번역으로 돌아갑니다.
- `<<possessedWord 'You'>>`처럼 인자를 그대로 출력하는 위젯은 빌드 때 인자를 '당신', '당신의'로 바꿉니다.
