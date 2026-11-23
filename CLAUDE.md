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
  - `game.js` 원본 `$` 변수 어댑터 `LU.game.add(name, delta)`. 원본에 쓰는 곳은 여기뿐이고(읽기 전용 도우미: `look` 머리 색·길이·모양, `transforms`, `crimes` 등), 쓸 수 있는 변수와 범위는 `LIMITS`에 적는다.
  - `rng.js` 시드 난수 `LU.rng` (Math.random 금지), `ui.js`/`ui.css` 화면(원본 사이드바 `#statmeters`에 배고픔·목마름·위생 줄, `#overlayButtons`에 "생활" 버튼과 생활 창, 밤사이 요약. 원본 색 클래스·CSS 변수를 따르고, 사이드바가 다시 그려지면 MutationObserver로 다시 붙인다), `boot.js` 시작점
- `src/core/theme.js`/`theme.css` — 원본 화면 다듬기(`html.lu-theme`): 한국어 낱말 단위 줄바꿈, 줄 첫머리 링크를 선택지 버튼으로(`a.lu-choice`, 시간은 배지), 모바일 상태 줄 두 글자 이름, 사이드바 상태 줄 접기. 켜고 끄기는 기기별 `localStorage`.
- `src/core/mobile.js`/`mobile.css` — 모바일 화면 틀(`html.lu-mobile`, 다듬기가 켜져 있고 폭 800px 이하): 위 상태바(시각·요일·날씨·돈, 나쁜 상태 칩), 아래 탭(생활·캐릭터·특성·사회·저장·더보기). 캐릭터 탭은 원본 사이드바를 서랍으로 열고(`UIBar.unstow`), 특성·사회·저장·더보기는 원본 사이드바 버튼을 순서대로 대신 누른다(0 특성, 1 사회, 마지막 저장). 원본 오버레이(z 1000) 아래, 서랍(z 50) 아래에 둔다(상태바·탭 z 40). 전투(`#listContainer`가 있으면 `html.lu-combat`)에서는 탭을 숨기고 원본 "다음"(`#next`)·"전투 메뉴"(`#cbtToggleMenu`)를 바닥에 두며, 행동 라디오는 " | " 글자만 지우고 CSS로 칩 모양으로 바꾼다. 원본 창(`#customOverlay`)은 화면 전체로. 상태바 얼굴은 원본 `#img canvas.mainCanvas`(256×256)의 머리 부분을 잘라 그리고(그림 모드 `LifeUnbound-Art`가 있으면 오른쪽 위 Goose 얼굴 초상 쪽, `LU.mobile.faceCrop`), 선택지 앞 원본 아이콘은 버튼 안(`.lu-ico`)으로 옮긴다.
- `src/core/art.js` — 모드가 직접 그리는 그림(파일 없이 코드로 만드는 픽셀 SVG, 직각, 색은 currentColor·CSS 변수): `LU.art.icon(이름)` 12×12 아이콘(탭·상태 칩·생활 창 제목), `LU.art.insignia(직업, 직급, 직급 수)` 계급장(육군은 막대·갈매기·고리·다이아·무궁화·별, 제복 직업은 같은 틀을 나눔, 나머지는 칸 막대), `LU.art.banner(패시지)` 모드 장소 머리 그림(:passagerender 때 맨 위에, 법원 포함, LU Scene은 없음). 칸은 `panel.add({ icon })`, 상태 줄은 `panel.row({ icon })`로 아이콘을 단다. 청구서는 쪽지 모양(`.lu-doc`, 연체 도장 `.lu-stamp`).
- `src/core/actions.js` — 원본 패시지 아래에 붙는 동작 링크의 공통 틀. 시스템은 `LU.actions.register({ ids, requires?, available, run })`로 동작을 등록한다. `requires: { 패시지: 원본 링크 대상 }`이면 그 원본 링크(평소 갈래의 나가는 길)가 그려졌을 때만 붙인다(이벤트·기절·노출 갈래 피하기). 동작은 `to`(다른 패시지로), `last`(맨 아래), `note`(안내 줄), `disabled`(흐린 줄 + 이유)를 쓸 수 있다. 시각(`now`)은 원본 변수를 바로 읽는다(:passagerender가 모드 틱보다 먼저라서). `LU.actions.decent(V)` = 노출·기절이 아님. `LU.actions.isHome(passage)` = 집 패시지(`Bedroom`과 주거가 더한 `LU Home`). 원격 근무·방에서 연락은 이걸로 집을 확인한다.
- `src/core/pay.js` — 결제 창구 `LU.pay`(level/price/canPay/charge/income). 시스템은 돈을 이걸로만 주고받는다. 경제가 창구를 맡아 지갑 → 체크카드 순으로 내고, 받는 돈(급여)은 계좌가 있으면 계좌로.
- `src/core/panel.js` — 생활 창 칸 등록 `LU.panel.add({ id, order, html(V, esc) })`, 사이드바 상태 줄 등록 `LU.panel.row({ id, order, get(V) → { label, desc, level(0~6 원본 색 단계), fill } })`. `ui.js`가 순서대로 그린다(상태 줄은 배고픔·목마름·위생 아래, 모바일 칩도 이 줄을 읽는다).
- `src/twee/places.twee` — 모드 장소 패시지(`LU Bank`, `LU Jobs`, `LU Training` = 시립 전문학교, `LU Base` = 해군 기지, `LU Fire Station` = 소방서, `LU School Office` = 고등학교 교무실, `LU Court` = 지방법원(클리프 스트리트에서), `LU Scene` = 모드 장면 한 화면(본문은 `LU.law.sceneText()`), `LU Realty` = 부동산 중개소, `LU Home`·`LU Home Bed`·`LU Home Sleep` = 모드 집, `LU Clinic` = 3층 의원(비급여 처방, 사무실 로비에서), `LU Mask Scene` = 회식·파티 한 화면(본문은 `LU.mask.sceneText()`), `LU Backroom` = 부두 뒷골목 시술소(머 스트리트에서, 밤에만), `LU Broker` = 인쇄소 뒷방 위조 브로커(울프 스트리트에서, 20~4시)). 링크는 actions가 붙이므로 원본 "링크 없음" 검사를 피하려고 `exitCheckBypass` 태그를 단다. 새 패시지는 이렇게 몇 개만(수천 개 대체는 금지, 번역 모드 쪽 이유).
- `src/systems/<id>/` — 12개 시스템. 지금은 `body`(부위 부상·통증·골절, 감기, 체온 영향. 화장실 응급처치는 `body/actions.js`. 상태 인스턴스에 치료 상태 `care`를 적고, `med:treat` 이벤트로 진료를 받는다), `mind`(기분 -100~100, 목표를 향해 4시간 시간 상수로 움직임. 목표 = 기본 + 보정치 `mind.mood` 합 + 날씨 − 스트레스·트라우마 + 일이 남긴 기억), `survival`(배고픔·목마름·위생, 부엌·화장실 동작), `economy`(지갑·장부·물가, 카페 / `bank.js` 계좌·체크카드·대출·신용점수, 사무실 건물 로비 은행), `career`(직업 68개(직급 454개), 직업마다 실제 직급표(군인 이병~대장 19단계, 회사원 인턴~회장 13단계, 경찰 순경~치안총감 등). 정의 데이터는 `career/jobs.js`(`LU.careerData`), 직급 이름은 i18n `job.<직업>.<직급>`. 근무지는 원본 장소(EXITS)와 모드 패시지 `LU Base`(부두에서)·`LU Fire Station`(바브 스트리트에서)·`LU Bank`. 수습 14일, 4주마다 인사평가(S~D, 호봉), 진급 심사(직급별 실제 근속 연한·근무 수·평가·자격, 위로 갈수록 자리가 적음), D 두 번이면 강등·해고, 직위 권한), `education`(원본 성적·결석을 4주 성적표로, 무단결석 상태, 시립 전문학교 학과 12개 × 과목 3개, 과목 자격증·졸업장 / `school.js` 고등학교 학적: 7월 여름 학기 마지막 날이 지나면 졸업 심사(결석 300번 넘거나 F 셋이면 유급), 복도 → 교무실에서 자퇴, 졸업·자퇴 뒤 원본 결석 벌점 비우기), `life`(`life/age.js` 나이: 학생인 동안 18살에 멈추고 `graduate`/`dropout` 상태가 생기면 흐름, 원본 생일마다 한 살, 외형은 안 바꿈, 생애 단계 상태 `age_<단계>`는 노화 효과 자리), `med`(의료: 폐렴·상처 감염→패혈증·영양실조·우울증·불면증·만성 통증. 진단 전에는 증상으로만 보임(상태 인스턴스 `label`). 진료비는 무겁고 외상이면 청구서(14일 기한, 주마다 연체료 5%, 28일 더 지나면 추심 `med:collections` → 은행 신용점수 −60). 원본 기절 뒤 `Hospital Bed`에서 깨면 응급 청구서. 처방약은 진단 뒤 약국에서 사고, 진통제는 자주 먹으면 의존·금단. 병원 로비·약국 동작은 `med/actions.js`), `social`(인간관계·가족·NPC 자율. `people.js` 이름·성격·일정 데이터, `social.js` 관계(친밀도가 연락 없으면 시듦, 연인·결혼·이혼, 외로움 `lonely`, 생부모 찾기, 정산 social 단계), `npc.js` 사람들의 일정(근무지·쉬는 곳을 시각에서 계산, 저장 안 함)과 삶(실직·병·이사·죽음·돈 부탁·뒷말·바람, 정산 npc 단계), `actions.js` 만나서 하는 일·방에서 연락·시청 출생 기록), `law`(법률·범죄. `law/law.js` 전과(`record`, 심각도=가장 무거운 형), 벌금 고지서(30일 기한, 넘기면 수배 `wanted`·원본 방해죄 점수), 사건(형사·민사·이의신청), 지방법원 공판(평일 10~16시, 안 나가면 형사는 수배, 민사는 궐석 판결), 변호사(사선·국선, 보정치 `law.defense`), 집행유예 `probation`, 민사 판결 뒤 급여 압류(`econ.garnish`)·28일마다 계좌 압류(`law:seize`), 원본 경찰서 판결(`Police Cell` → 공개 처벌·사회봉사·감옥)을 전과·벌금으로 적음. `law/actions.js` 훔치기(약국 진통제·카페 먹튀·슈퍼 빵, 걸리면 훈방·벌금·기소·체포), 법원·경찰서 동작(벌금 내기·이의신청·강도 신고·자수)), `city`(도시·세계. `city/city.js` 구역 17곳(범죄·경찰·부유), 경기 국면(호황·보통·불황·위기, 숨은 상태 `econ_<국면>`), 실업률·구역 범죄율(OU 잡음으로 긴 빨리감기도 범위 안), 도시 사건 10종(`ev_<id>` 상태: 정리해고·범죄 물결·단속·살인·전염병·물가 충격·금리 인상·공장 화재·약물 과다·스캔들), 거리 강도(평범한 거리 패시지, 밤·범죄 구역일수록), 정산 npc 단계 / `city/news.js` 정산 news 단계의 지역 신문. 어느 시스템이든 `news:item { key, vars, w }`를 보내면 기사 후보)가 있다. `housing`(주거: `housing/homes.js` 정의 데이터 `LU.housingData`, `housing/housing.js` 집 사다리 쪽방·고시원 → 반지하 → 원룸 → 오피스텔 → 아파트 → 펜트하우스. 졸업·자퇴 뒤에만, 베일리 집세가 밀려 있지 않을 때만 나간다. 부동산은 Office Lobby → `LU Realty`(일요일 빼고 9~19시), 월세(보증금 + 4주마다 월세·관리비)와 전세, 오피스텔 위로는 최근 28일 급여 심사. 집은 집마다 원본 거리(`HOMES[].street`, 평소 갈래 확인 링크 `check`)에서 `LU Home`으로. 원본 수면 위젯(`generateSleepLinks`→`<<sleep>>`)으로 자고 `$location`은 `lu_home`(고아원 밤 사건 없음). 월세 자동 납부, 4주짜리 방은 7일, 계약한 집은 두 번 밀리면 쫓겨나 고아원으로. 계약 만료 때 집주인 성격(숨김: decent·greedy·fraud)대로 인상·퇴거 통보·전세 사기. 위험: 도난·빈대·외풍·소음·화재·침수·곰팡이·창밖 시선·집주인 무단 출입. 모드 집에 사는 동안 원본 `$renttime`을 7로 붙잡아 베일리가 집세를 걷지 않고(사용자 결정 2026-11-22), 고아원 침대에서 자면 놓는다), `mask`(가면·이중생활: `mask/mask.js` 티 7가지(피로·손떨림·냄새·얼굴빛·굶주림·통증·병색)를 다른 시스템 상태와 원본 수치에서 읽고, 가리개(화장·향수·보정 정장·클리닉 약 넷, 의료의 `painkiller`·`rx_antidepressant` 상태)가 가린 나머지로 한계를 계산. 가면 = min(버틸 힘, 한계). 버틸 힘은 밖에서 티만큼 닳고 집(`LU.actions.isHome`·고아원 안)에서 찬다. 평판(`respected`, 기본 15 위로 쌓인 만큼만 효과)은 가면을 쓴 채 근무·회식·파티를 버티면 오른다. 가면이 낮을 때 인사평가 면담(`job:review`)·회식(근무 뒤 초대, `Pub`)·토요일 저택 파티(평판 50 이상, `Danube Street`)·근무 중에 확률로 무너짐(금단 발작·구토·폭언) → 평판 0, 낙인 `disgraced`, `mask:collapse`. 각성제·신경안정제 의존·금단, 각성제 반동, 항우울제 중단 증상. 외형 그림은 안 바꾸고 글로만. `mask/actions.js` 클리닉·화장품 가게(`Cosmetics Store`)·양복점(`Tailor Shop`)·손질(집·`Bathroom`·`Shopping Centre Restroom`·`Office Lobby`)·회식·파티), `undying`(죽지 않는 몸, P5 영생 1차: `undying/undying.js`. 원본 변신(`LU.game.transforms`가 `$wolfgirl`·`$wolfbuild` 등 8가지를 읽기만)이 끝 단계(6, 타락천사 4)에서 쌓임이 선(완성 문턱 + 20)을 넘으면 넘침만큼 변이 `drift`가 쌓임(정산 body, 겹치면 빨리). 원본은 타락천사 4단계부터 `$fallenbuild`를 더 올리지 않아서, 타락천사만 끝 단계로 지낸 날수 `fallenDays`(20일 뒤부터 50일에 걸쳐 넘침 0→1)로 센다. 25 `tfDrift`, 60 되돌릴 수 없음(안 줄어듦), 100 `undying` 영구. 죽었어야 할 일(원본 기절 → `Hospital Bed`의 `med:hospitalized`, 패혈증 끝(의료가 `undying:revived`로 지움), 96시간 굶주림, 체온 34.5 밑 60분)마다 깨어나며(`revive`) 부위 손상 `dmg`(심장·폐·간·신장·위장·무릎·허리·손가락·신경·뇌·눈·귀·혀, 0~1, 줄지 않음) → 상태 `scar_<부위>` 보정치. 골절이 붙을 때·맞을 때·발작 때도 틀어지고(`wound`), 1년에 두 번쯤 닳음. 병원 기록 `records`(나중 연구소 길). 가면이 `scar_nerve`·관절·`scar_liver`·심장·폐를 티로 읽음. P5 2차 `undying/repair.js`: 고치는 길은 이식(`GRAFT` 장기·눈)과 기계 부품(`MECH` 관절·신경·감각)뿐, 저장 `parts[부위] = { kind, src, base, rej|wear }`. 손상 = 바탕값 + 0.5 × 거부 반응·마모 × (1 − 바탕값), 다시 다치면 바탕값이 오름(`damage`). 이식은 거부 반응이 면역억제제(`supp` 기한, 상태 `immunoSupp` 감기 ×2.2)를 먹어도 2년, 끊으면 20일이면 차서 장기가 썩음(dmg 1, `undying:graftFailed`). 기계는 45일이면 닳아 부서짐(`undying:mechBroke`), 정비로 0. 상태 `mech`(피로·인상·가면 냄새 티). 수술·썩음·부서짐은 `undying:surgery { infect }` → 의료가 감염. `undying/actions.js`: 병원 로비 "장기 이식 창구"(대기 등록 → 30~120일 뒤 7일 안에 값 전부, 기록 +1), 머 스트리트(죽지 않는 몸일 때만) → `LU Backroom` 부두 뒷골목 시술소(21~4시, 현금만, 병원 값의 30%, 사기·상한 장기·감염, 가짜 면역억제제)), `identity`(신분 세탁·사망 위조, P5: `identity/identity.js`. 울프 스트리트(평소 갈래 확인 `Temple`) → `LU Broker`(20~4시, 현금만, 졸업·자퇴 뒤만)에서 서류 셋(싸구려·보통·정교한 = 품질 `q`, 만드는 날, 브로커가 돈만 받고 사라질 확률) + 말투 교정 + 사망 위조(죽지 않는 몸만, 무연고 시신). 받은 서류는 14일 안에 "옛 이름을 버린다" → `identity:changed { kind: wash|death, gen, q, room, district, doubted }`. 받는 쪽: 직업 `leave('vanished')`, 주거 옛 집·보증금 버리고 다른 구역 쪽방·고시원(`room`) 4주 선불, 은행 계좌·대출·점수를 `past`로(점수 520), 의료 청구서·법(전과·벌금·사건·판결·집행유예)을 `past`로(원본 범죄 수치는 세탁 절반·사망 2할만 남김), 학업 자격증·졸업장 지움, 사람 모두 `gone: left|mourned`, 가면 평판 기본값·낙인 지움. 위조 서류를 쓰는 자리(`job:hired`·`bank:opened`·`housing:moved`·`law:charged|convicted|fined`·`med:hospitalized`)마다 (1 − q) × `RULE.use`로 들킴, 옛 이름에 전과가 있으면 경찰 지문(`prints`). 옛 이름 추적 `trail`(바꿀 때 수배·재판·빚 상태로 정함, 날마다 들킬 확률). 들키면 `identity:exposed` → 각 시스템이 `past`를 되돌리고 법이 공문서 위조 기소, 은행 옛 대출 추심, 직업 다음 정산에 해고(`job.firedForgery`), 상태 `burnedName`. 사망 위조마다 미제 파일 `files`(그때 겉모습 `LU.game.look`: 머리 색·길이·모양, 말투). 형사 의심 `heat` = 파일마다 지금 얼굴과 닮은 만큼(60일 시간 상수), 40 `recognized`, 80부터 검문(통과 = q × (1 − 0.5 × 닮음)). 죽지 않는 몸이 한 이름으로 30년이면 `agelessRumor`, 35년 신문, 40년부터 날마다 신고(위조면 들킴, 본명이면 `identity:outed`). 죽지 않는 몸의 새 서류는 19~23살: 상태 `paperAge`가 `life.age`를 깎아 직업 정년·채용이 서류 나이를 본다. 정산 npc 단계) 시스템이 있다. 음식을 주는 시스템은 `food:consumed` 이벤트를 보낸다.
- 몸·마음 연결: 상태마다 `mind.mood`(기분 목표), 몸은 `body.labour`(0.5 밑이면 `career/jobs.js`의 `RISK`에 있는 몸 쓰는 직업 근무 막힘), `body.workPerf`(근무 점수), `body.healRate`(굶주림·탈수가 절반), `body.injuryRisk`(탈진 2배), `body.illness`(감기, 추위·젖음·불결·탈진), `need.hungerRate`·`need.thirstRate`·`need.hygieneRate`(체온, 생존이 읽음). 직업은 `job:worked`에 `risk`·`kinds`를 실어 보내고 몸이 근무 중 부상을 굴린다.
- 사람·의료 연결: 사람은 `job:hired`(동료가 생김)·`job:worked`·`job:fired`·`med:hospitalized`(병문안)를 받고 `social:*`(기분 기억)·`social:divorced { share }`(은행이 지갑·계좌를 나눔)를 보낸다. 의료는 몸 상태(`flu`, 부상, `care`)와 생존·기분 상태를 읽고, `body.painFloor`(몸의 고통 바닥)·`body.labour` 등 보정치를 건다. 원본 인물 호감도(`$NPCName[].love`)는 기댈 사람으로 읽기만 한다.
- 법·도시 연결: 법은 원본 범죄 `$crime`을 `LU.game.crime(type, delta)`로만 바꾼다. 빚은 `med:collections`·`bank:collections`에서 민사 소송이 되고, 판결 돈은 `law:paid { creditor }`로 의료·은행이 장부에서 깎는다. 강도 피해는 `city:mugged`(법이 피해 사건으로, 기분이 기억으로), 다치면 `city:assaulted { kinds }`(몸). 훔친 진통제는 `law:stolen`(의료). 직업은 전과 심각도가 `career/jobs.js`의 `CLEAN` 문턱 이상이면 입사 막힘·해고(`job.firedRecord`), 도시가 `city:layoffs { sector, share }`로 정리해고를 보내면 직급이 낮고 수습일수록 잘린다. 도시가 거는 보정치: `law.heat`(단속·순찰), `econ.inflation`, `econ.loanRate`(은행 대출 금리), `npc.death`·`npc.jobLoss`·`npc.jobFind`(NPC 삶), `mind.mood`. 돈을 빼앗는 일은 `LU.pay.lose`(현금만).
- 가면 연결: 직업은 `job:review { collapse, hard, lines }`를 보내 면담 자리를 묻고(무너지면 D·강등, 평판이 높았거나 직위가 높으면 두 단계, 맨 아래·수습이면 해고 `job.firedCollapse`), 보정치 `career.review`(평판 +, 낙인 −)를 평가 점수에 더한다. `mask:collapse { where, kind, field, standing, rank, hard }`를 직업(일터·회식이면 경고, 꽉 차면 다음 정산에 해고), 사람(동료 −25, 나머지 −5~−12, `rumor` 21일), 의료(발작이면 구급차 청구서 `seizure`), 기분(기억)이 받는다. 가면은 `job:hired`·`job:worked`(근무 뒤 굴림·회식 초대)·`job:promoted`·`job:fired`·`law:convicted`·`housing:evicted`를 받는다. 직위는 `pos_*` 상태 심각도로만 읽는다.
- 주거 연결: 집 상태 `home_<집>`(기분·인상·감기·신용 보정치), `movedOut`(숨김, 생존이 고아원 부엌 밥·간식을 끊는다), `rentOverdue`·`bedbugs`·`mold`·`flooded`·`drafty`·`emptyHouse`(펜트하우스 + 외로움). 이벤트 `housing:moved`·`housing:evicted { why, debt }`(은행 신용점수 −50, 빚이 남으면 −60 더)·`housing:fraud`·`housing:robbed`·`housing:flooded`·`housing:fire`·`housing:rentLate`·`housing:intrusion`(모두 기분 기억). 입주 심사는 `pay:income`(why `wage`)를 직접 센다.
- 직업·학업 연결: 학업이 `cert`(part=과목)·`credential`(part=학과, 심각도=딴 비율) 상태를 두고, 직업이 그것만 읽는다. 직업은 직위 상태 `pos_<직업>`(숨김, 심각도=직급/맨 위 직급)로 권한 보정치를 건다: `econ.priceMul`(모드 가게 값, `LU.pay.price`가 읽음), `econ.creditBonus`(은행 `effScore`), `social.impression`, `edu.studyGain`. 근무지 권한 동작(직원 식사·휴게실·커피 등), 부하에게 근무 맡기기(관리자), 집에서 근무(사무·IT)는 직업 시스템 안에 있다. 그 밖에 직업이 읽는 보정치: `career.wage.<분야>`, `career.hire`, `mind.focus`, `life.age`(나이. 정년 `career/jobs.js`의 `RETIRE`: 기본 60, 직업별·군 계급별 실제 정년, 정년이 되면 물러나고 그 나이부터는 입사·진급 못 함).
- `src/i18n/en.json`, `ko.json` — 화면 문자열. 빌드 때 `i18n/strings.js`로 생성된다(직접 만들지 말 것).

## 그림 모드 (`art/`, 별도 모드 LifeUnbound-Art)
- 캐릭터·옷·전투 그림은 기존 리텍스쳐를 쓴다(사용자 선택: Goose 얼굴 초상 + mysterious 전투 미화). 모드 아이콘·UI 그림은 직접 그린다.
- 그림 파일은 저장소에 넣지 않는다. GitHub Actions `art` 워크플로가 `art/packs.json`의 팩을 DoL Plus 저장소(gitgud)에서 받아 순서대로 겹치고(뒤가 이김), 원본 img에 없는 경로와 원본과 똑같은 그림은 빼서 `LifeUnbound-Art.mod.zip`을 만든 뒤 draft 릴리스(`packs.json`의 `release`)에만 올린다. 출처·라이선스 파일은 zip 안 `credits/`, 요약은 `art-report.md`.
- 묶는 로직은 `scripts/art.mjs`(순수, 테스트 `test/art.test.mjs`)와 `scripts/build-art.mjs`. boot.json은 BeautySelectorAddon 모드 1(`params.type` + `imgFileList`).
- ModLoader 2.101.1 빌드에는 ImageLoaderHook 2.101.0·BeautySelectorAddon 2.9.0 등 23개 애드온이 내장돼 있다(HTML의 `modDataValueZipList`). `npm run serve`는 `dist/LifeUnbound-Art.mod.zip`이 있으면 같이 로드한다.
- mysterious는 원본 옵션 > 성능의 "플레이어·NPC 피부색 시각 표현"을 꺼야 제대로 보인다.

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
- 고통 `$pain`(0~200, `<<pain>>`이 과학 등급·음주·체온으로 보정, 시간당 30씩 줄어듦, 소프트 모드는 늘 0). 20부터 "눈물이 고인다", 40부터 흐른다, 60부터 운다. 모드는 부상 고통 바닥을 최대 30까지만 둔다.
- 체온·날씨: 원본에 이미 있다. `$player.bodyTemperature`(기본 37, 33 밑·41 위면 기절), `Weather.name`(clear, lightClouds, heavyClouds, lightPrecipitation, heavyPrecipitation, storm, thunderstorm), `Weather.temperature`·`insideTemperature`·`apparentTemperature`, `Weather.wetness`(0~1), `$outside`. 원본 체온은 이미 36 밑·38 위에서 피로·고통·스트레스에 영향을 준다(`setup.WeatherTemperature.effects`). 모드는 `LU.game.weather(V)`로 읽기만 한다(Node 테스트는 `V.luWeather` 흉내값).
- 병원: `Hospital Foyer`(평소 갈래 나가는 길 `Hospital front`), 약국 `Pharmacy`(로비로 가는 `Hospital Foyer` 링크, 약사가 쫓아낸 날은 `$daily.pharm.closed`). 고아원 화장실은 `Bathroom`. 스트레스·저체온으로 기절하면 원본이 `Hospital Bed`(배고픔·목마름·피로·위생 0)로 보낸다(`Passout hospital`, `Ambulance rescue` 등에서).
- 원본 인물: `$NPCName`(배열, `setup.NPCNameList` 순서, 각 `{ nam, love, lust, dom, trust, trauma, ... }`). 모드는 `love`만 읽는다.
- 요일: 원본 `Time.weekDay`(1~7 = 일~토, 세이브마다 `$weekDayOffset`이 다를 수 있음). 코어는 `LU.clock.weekDay(dayIndex)`로 원본에 맞춘다(원본이 없으면 서기 1년 1월 1일 = 월요일).
- 학교: 과목 등급 `$sciencetrait`·`$mathstrait`·`$englishtrait`·`$historytrait`(-1 F, 0 D, 1 C, 2 B, 3 A, 4 A*). 빠진 수업은 원본이 자정마다 `$schoolLessonsMissed.<과목>`에 더한다(누계). 원본 일자리 돈은 `<<money N "출처">>`로 들어오고 `$moneyStats[출처]`에 쌓인다.
- SugarCube 패시지 순서: `:passagestart` → 본문(잠자기처럼 본문 안에서 자정이 지나기도 함) → `:passagerender` → PassageDone → `:passagedisplay` → `UIBar.update()`(StoryCaption 사이드바) → `:passageend`(모드 틱). 사이드바가 읽을 원본 값을 미리 고치려면 `:passagedisplay`에서.
- 나이·학교: 원본에는 나이가 없고 생일 `$birthmonth`("september")·`$birthday`(3)만 있다. 학교는 끝나지 않고 학기(방학 달 4·7·8·12, 방학은 그 달 첫 월요일부터, 학기 끝은 그 3일 전 금요일)만 돈다. 결석 벌점 `$lessonmissed`(50 이상이면 StoryCaption이 비행 +50), 어제 빠진 수업 `$lessonmissedtext`.
- 패시지 끝 "링크 없음" 검사(StoryCaption의 `_link`)는 :passagerender 전에 돈다. 링크를 모드가 붙이는 새 패시지에는 `exitCheckBypass` 태그를 단다.
- 베일리 집세: `$renttime`(남은 날, 0 이하면 베일리가 걷으러 옴), `$rentday`, `$rentmoney`. 원본은 농장 오두막·사원에 살아도 베일리가 찾아와 걷는다. 원본 수면은 `generateSleepLinks "<잘 패시지>"` → 그 패시지에서 `<<sleep>>`·`<<wakingEffects $sleepHoursTotal>>`·`<<sleepeffects>>`(Temple Sleep이 가장 단순한 본보기). `<<sleephour>>`의 `$location` switch는 "home"(로빈·카일라·베일리 깨우기)·"temple"·"asylum" 등만 있어 모르는 값이면 사건이 없다.
- 거리 평소 갈래 확인 링크(2026-11-22): Harvest Street → `Farm Road 1`, Mer Street → `Docks`, Domus Street → `Orphanage`, Barb Street → `Police Station`, Nightingale Street → `Hospital front`, Wolf Street → `Temple`, Danube Street → `Forest`. 거리는 `dangerEvent()`면 사건 갈래가 그려져 링크가 안 붙는다.
- 돈: `$money`(펜스, £1 = 100). 원본 `formatMoney()`는 임시 변수 `_printmoney`를 건드려서 모드는 `LU.game.money()`를 쓴다. 집세는 원본 Bailey(`$rentmoney`, 주마다)가 이미 받는다. 카페 `Ocean Breeze` 영업은 `Time.openingHours()` = 7~20시. 원본에는 은행이 없다.

## 아직 확인 못 한 것
- ModLoader `dependenceInfo`의 `GameVersion`이 4자리 버전을 받는지. 확인 전까지 비워 둔다.

## ModLoader에서 확인한 것 (DoL-ModLoader-2.101.1, 안의 게임은 DoL 0.5.12.13)
- 모드 zip이 RemoteLoader(`modList.json`)로 정상 로드되고, `scriptFileList`는 게임 스크립트에 합쳐져 `State`·`Macro`를 그대로 쓴다.
- 0.5.12.13도 `$startDate`·`$timeStamp`·`$sleepStat`·`StartConfig.version`이 같다.
- 타이틀 화면에서는 `$timeStamp`가 음수다. 시계는 이때 읽지 않는다.
- 헤드리스 시험: 게임 HTML + `modList.json`을 HTTP로 띄우고 Playwright로 Start2 → Next → Next → "Wear Pyjamas and climb in bed" → "Sleep for 8 hours"를 누르면 수면·정산을 확인할 수 있다.
  - 나이 확인 창은 `localStorage.verifiedAge = 'true'`로 넘기고, 첫 화면은 "게임 시작" 버튼(`<a>`가 아님)을 누른다. 장소 시험은 `Time.pass(초)` 뒤 `SugarCube.Engine.play('Office Lobby')`. 시간을 크게 건너뛰면 굶주림·스트레스가 쌓여 기절 갈래가 그려지니 값을 낮춰 두고 본다.
- `tweeFileList`에 새 패시지 몇 개(모드 장소)를 넣어도 로딩·시작 패시지는 괜찮다(2026-11-22 확인).
- 근무지 평소 갈래 나가는 길(동작 틀 `requires`)은 `career/jobs.js`의 `EXITS`에 있다. 2026-11-22 실제 게임에서 원본 근무지 29곳과 모드 근무지 3곳, 집(Bedroom) 모두 근무 링크가 붙는 것 확인. Riding School·Farmers Centre는 첫 방문 때 소개 갈래(다음 링크만)라 링크가 안 붙고, 두 번째부터 붙는다. Photo(사진관)는 원본 이야기(`$photo`, 낮에만)로 열려서 근무지로 쓰지 않는다. Town Hall은 Cliff Street에 있다.
