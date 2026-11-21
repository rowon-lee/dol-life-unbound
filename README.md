# dol-life-unbound

Degrees of Lewdity 0.5.13.8 위에 올리는 인생 시뮬레이션 모드입니다.
신체·생리, 정신, 생존, 경제, 직업·교육, 관계, 법률, 의료, 도시, NPC, 아이템, 일생까지 12개 시스템을 단계적으로 붙입니다.

## 지금 들어 있는 것 (P0)
- 공통 코어: 저장 데이터, 상태·보정치, 이벤트, 일과 슬롯, 일일 정산 파이프라인, 시드 난수, 영어/한국어 번역
- 생존 시스템 최소판: 포만도와 휴식이 게임 시간에 따라 변함
- 날짜가 바뀌면 "밤사이 요약" 창
- 오른쪽 아래 **LU** 버튼: 상태 패널, 디버그 버튼, 언어 전환

## 코드스페이스에서 작업하기
1. 저장소에서 **Code → Codespaces → Create codespace**. 처음 열 때 Claude Code 설치와 테스트·빌드가 자동으로 돕니다.
2. 터미널에서 `claude`로 Claude Code를 실행합니다.
3. `npm run check`로 테스트와 빌드를 돌리면 `dist/LifeUnbound.mod.zip`이 생깁니다.

## 게임에서 시험하기
1. ModLoader가 들어간 DoL 0.5.13.8 빌드를 받습니다 ([DoLModLoaderBuild](https://github.com/Lyoko-Jeremie/DoLModLoaderBuild) 릴리스).
2. 방법 A (코드스페이스): HTML 파일을 코드스페이스의 `game/` 폴더에 올리고 `npm run serve`. **포트** 탭의 8080 주소를 엽니다.
3. 방법 B (내 PC): GitHub **Actions** 탭의 최신 build 실행에서 `LifeUnbound-mod`를 내려받아 압축을 한 번 풀고, 게임 HTML을 엽니다.
4. 게임의 Mod 관리 화면에서 `LifeUnbound.mod.zip`을 추가하고 새로고침합니다.
5. 오른쪽 아래 **LU** 버튼이 보이면 성공입니다. 패널의 "시간 출처"가 비어 있으면 시각 어댑터를 고쳐야 합니다.

DoL 원본 파일은 이 저장소에 올리지 마세요.
