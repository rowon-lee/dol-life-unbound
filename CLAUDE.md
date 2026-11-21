# dol-life-unbound — Claude Code 작업 규칙

Degrees of Lewdity(DoL) **0.5.12.13 영문판** 위에 올리는 인생 시뮬레이션 모드다.
기준 빌드는 `DoL-ModLoader-2.101.1` (안의 게임이 0.5.12.13). 2026-11-21 사용자가 0.5.13.8 대신 이 빌드로 정함.
sugarcube-2-ModLoader용 모드 zip(`dist/LifeUnbound.mod.zip`)으로 배포한다.
설계 문서: https://claude.ai/artifact/BBpm2VD9Ewx5pD4iv82bWd

## 작업 환경
- 사용자는 터미널이 없는 PC에서 GitHub Codespaces로 작업한다. 명령은 코드스페이스 터미널에서 돈다.
- 외부 npm 패키지는 꼭 필요할 때만 추가한다. 지금은 의존성 0개다.

## 명령
- `npm test` — Node 내장 테스트 (`test/*.test.mjs`). 게임 없이 코어 로직을 검사한다.
- `npm run build` — `src/` → `dist/LifeUnbound.mod.zip`. 빠진 번역 키도 보고한다.
- `npm run check` — 테스트 + 빌드.
- `npm run serve` — `game/`(DoL HTML, 커밋 안 함)와 `dist/`를 8080 포트로 제공.

## 구조
- `src/boot.json` — ModLoader 모드 정의. **새 스크립트는 `scriptFileList`에 로드 순서대로 추가**해야 zip에 들어간다.
- `src/core/` — 공통 코어. 시스템들은 이것만 쓴다.
  - `state.js` 저장 데이터 `State.variables.lu` (schema, core, sys, conds) + 마이그레이션
  - `conditions.js` 상태(Condition)와 보정치(`LU.mod.value(stat, base)`)
  - `events.js` 이벤트 버스, `clock.js` DoL 시각 읽기(고정 슬롯 없음, 행동마다 흐른 시간만큼 계산), `settle.js` 일일 정산 파이프라인
  - `i18n.js` 번역 `LU.t(key, vars)`, 조사 `{name|을/를}`
  - `game.js` 원본 `$` 변수 어댑터 `LU.game.add(name, delta)`. 원본에 쓰는 곳은 여기뿐이고, 쓸 수 있는 변수와 범위는 `LIMITS`에 적는다.
  - `rng.js` 시드 난수 `LU.rng` (Math.random 금지), `ui.js`/`ui.css` 화면(원본 사이드바 `#statmeters`에 배고픔·목마름·위생 줄, `#overlayButtons`에 "생활" 버튼과 생활 창, 밤사이 요약. 원본 색 클래스·CSS 변수를 따르고, 사이드바가 다시 그려지면 MutationObserver로 다시 붙인다), `boot.js` 시작점
- `src/core/theme.js`/`theme.css` — 원본 화면 다듬기(`html.lu-theme`): 한국어 낱말 단위 줄바꿈, 줄 첫머리 링크를 선택지 버튼으로(`a.lu-choice`, 시간은 배지), 모바일 상태 줄 두 글자 이름, 사이드바 상태 줄 접기. 켜고 끄기는 기기별 `localStorage`.
- `src/core/mobile.js`/`mobile.css` — 모바일 화면 틀(`html.lu-mobile`, 다듬기가 켜져 있고 폭 800px 이하): 위 상태바(시각·요일·날씨·돈, 나쁜 상태 칩), 아래 탭(생활·캐릭터·특성·사회·저장·더보기). 캐릭터 탭은 원본 사이드바를 서랍으로 열고(`UIBar.unstow`), 특성·사회·저장·더보기는 원본 사이드바 버튼을 순서대로 대신 누른다(0 특성, 1 사회, 마지막 저장). 원본 오버레이(z 1000) 아래, 서랍(z 50) 아래에 둔다(상태바·탭 z 40). 전투(`#listContainer`가 있으면 `html.lu-combat`)에서는 탭을 숨기고 원본 "다음"(`#next`)·"전투 메뉴"(`#cbtToggleMenu`)를 바닥에 두며, 행동 라디오는 " | " 글자만 지우고 CSS로 칩 모양으로 바꾼다. 원본 창(`#customOverlay`)은 화면 전체로. 상태바 얼굴은 원본 `#img canvas.mainCanvas`(256×256)의 머리 부분을 잘라 그리고, 선택지 앞 원본 아이콘은 버튼 안(`.lu-ico`)으로 옮긴다.
- `src/core/actions.js` — 원본 패시지 아래에 붙는 동작 링크의 공통 틀. 시스템은 `LU.actions.register({ ids, available, run })`로 동작을 등록한다.
- `src/systems/<id>/` — 12개 시스템. 지금은 `survival`(배고픔·목마름·위생, 부엌·화장실 동작)과 `economy`(지갑·장부·물가, 카페)가 있다. 음식을 주는 시스템은 `food:consumed` 이벤트를 보낸다.
- `src/i18n/en.json`, `ko.json` — 화면 문자열. 빌드 때 `i18n/strings.js`로 생성된다(직접 만들지 말 것).

## 한국어 번역 (`l10n/`, 별도 모드 DoL-KO)
- 원본 영어를 Claude 배치 API로 번역하는 도구. 설명은 `l10n/README.md`. 테스트는 `test/l10n.test.mjs`.
- 실행은 GitHub Actions `l10n` 워크플로(`l10n/ko/job.json` push 또는 수동). 키는 시크릿 `ANTHROPIC_API_KEY`, 게임은 draft 릴리스 `game-0.5.12.13`.
- **API를 쓰는 실행(job.json 변경)은 사용자 허락을 받고 한다.** `capUSD`(작업)·`maxTotalUSD`(전체 95달러) 상한을 지킨다.
- 모드는 `inject.js`가 `beforePatchModToGame` 훅에서 원본 패시지 본문을 바꾼다. tweeFileList로 수천 개를 대체하면 로딩이 몇 분 걸리고 시작 패시지 pid가 사라져서 쓰지 않는다.
- `l10n/ko/` 아래 JSON(번역 메모리, 상태)은 봇이 커밋한다. 손으로 고칠 때는 실행 중이 아닌지 확인한다.

## 규칙
1. **DoL 원본 파일은 저장소에 넣지 않는다.** `game/`은 gitignore 대상이다.
2. 모드 상태는 `State.variables.lu` 아래에만 둔다. 원본 변수(`$` 변수)는 읽기만 하고, 써야 하면 코어에 어댑터를 만든다.
3. 시스템끼리 서로의 내부를 부르지 않는다. 연결은 상태(Condition), 보정치, 이벤트로만 한다.
4. 정산 단계 순서는 `settle.js`의 `STAGES`에서만 정한다: body → npc → work → economy → social → news.
5. 갱신 함수는 경과 시간(`minutes`, `ctx.days`)을 받아 한 번에 계산한다. 하루씩 반복하지 않는다(빨리감기 대비).
6. 정의 데이터(아이템, 상태 종류)는 코드에 두고 저장하지 않는다. 저장에는 id와 바뀐 값만 둔다.
7. 저장 형태를 바꾸면 `state.js`의 `SCHEMA`를 올리고 마이그레이션을 추가한다.
8. 화면에 보이는 모든 문자열은 `LU.t()`로 쓰고 en/ko 둘 다에 키를 넣는다.
9. 원본 패시지를 패치할 때는 영어 문장이 아니라 위젯 호출·변수명 같은 코드 부분을 기준으로 잡는다(번역 모드와 충돌 방지).
10. 새 로직에는 `test/`에 테스트를 추가한다.

## DoL 원본에서 확인한 것 (2026-11-21, 0.5.13.8 순정 HTML 분석 + 0.5.12.13 ModLoader 빌드 헤드리스 플레이, 두 버전 동일)
- 시각: `$startDate`(서기 1년 0시부터의 초, 기본 2022-09-04 07:00) + `$timeStamp`(시작일부터의 초). JS에서는 `Time.hour`, `Time.minute`, `Time.days`, `Time.pass(초)`.
- 수면: `<<sleephour>>`가 한 시간 잘 때마다 `$sleepStat`(누계)과 `$sleepHoursTotal`(이번 잠)을 1씩 올린다. 코어는 `$sleepStat` 증가분을 잠으로 친다.
- 게임 버전: user script의 `StartConfig.version` (기준 "0.5.12.13"). 다르면 패널에 경고만 띄운다.
- 피로: 원본 `$tiredness`(0 ~ `C.tiredness.max` = 2000)를 그대로 쓴다. 모드 전용 휴식 수치는 없다(스키마 2에서 제거).
- **시간·수면은 원본 그대로 둔다.** 모드는 원본 시각을 바꾸거나 고정 일과 슬롯을 만들지 않는다. 행동마다 원본이 흘린 시간만 읽는다.
- 원본 소스를 보려면: 게임 HTML의 `<script id="twine-user-script">`(JS)와 `<tw-passagedata>`(패시지)를 뽑아서 읽는다. 원본 파일은 커밋하지 않는다.
- 배고픔·목마름·위생: 원본에 `$hunger`·`$thirst`·`$hygiene`(0~2000, 클수록 나쁨, 단계 경계 1/400/800/1200/1600/2000)이 있지만 시간이 흘러도 오르지 않는다. 모드가 시간에 따라 올리고(스키마 3, 모드 전용 포만도 제거), 원본 목욕·샤워(`$hygiene` 0)·병원(셋 다 0)·장면 속 `<<hunger -N>>`은 그대로 둔다. `<<drench>>`는 `$hygiene`을 3000으로 둔다.
- 원본에는 주인공이 평소에 밥을 먹는 동작이 없다. 요리(`$foodstuff[key].amount`, `setup.foodstuff[key].category === "dish"`)는 만들기만 한다. 모드가 `:passagerender` 때 `Kitchen`·`Bathroom` 패시지 아래에 링크를 붙인다(패시지 이름 기준이라 번역 모드와 안 부딪힘).
- `$statFreeze`가 켜져 있으면 모드도 원본 수치를 바꾸지 않는다.
- 돈: `$money`(펜스, £1 = 100). 원본 `formatMoney()`는 임시 변수 `_printmoney`를 건드려서 모드는 `LU.game.money()`를 쓴다. 집세는 원본 Bailey(`$rentmoney`, 주마다)가 이미 받는다. 카페 `Ocean Breeze` 영업은 `Time.openingHours()` = 7~20시. 원본에는 은행이 없다.

## 아직 확인 못 한 것
- ModLoader `dependenceInfo`의 `GameVersion`이 4자리 버전을 받는지. 확인 전까지 비워 둔다.

## ModLoader에서 확인한 것 (DoL-ModLoader-2.101.1, 안의 게임은 DoL 0.5.12.13)
- 모드 zip이 RemoteLoader(`modList.json`)로 정상 로드되고, `scriptFileList`는 게임 스크립트에 합쳐져 `State`·`Macro`를 그대로 쓴다.
- 0.5.12.13도 `$startDate`·`$timeStamp`·`$sleepStat`·`StartConfig.version`이 같다.
- 타이틀 화면에서는 `$timeStamp`가 음수다. 시계는 이때 읽지 않는다.
- 헤드리스 시험: 게임 HTML + `modList.json`을 HTTP로 띄우고 Playwright로 Start2 → Next → Next → "Wear Pyjamas and climb in bed" → "Sleep for 8 hours"를 누르면 수면·정산을 확인할 수 있다.
