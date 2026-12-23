# 문명 보드게임 (civ5) — 작업 안내

사용자가 만든 문명풍 보드게임(규칙서: `docs/rules.md`)을 구현한 TypeScript 프로토타입. 지금은 **온라인 전환 단계**다. 먼저 `docs/online-plan.md`를 읽을 것. 규칙 작업은 모두 `main`에 병합되어 있고, 온라인 작업은 `main`에서 `online/server` 브랜치를 따서 시작한다.

## 사용자와 일하는 방식
- 사용자는 한국어를 쓴다. 답변도 한국어로 한다.
- **작업이 끝날 때마다 실행 명령을 함께 준다** (사용자의 상시 요청). `npm test`는 넣지 않는다. 저장소의 `civ5.bat`(윈도우, → `scripts/run.ps1`)와 `civ5.sh`(맥·리눅스, Finder 더블클릭은 `civ5.command`)가 최신 코드 받기 → 패키지가 바뀐 때만 `npm install` → 실행을 한 번에 한다. **안내는 share 버전만 한다** (사용자 요청, 아래 고정 두 줄). 맥이면 `./civ5.sh share`. 스크립트의 다른 모드(인자 없음 = 핫시트, `online`, `dev <브랜치>`)는 사용자가 물을 때만 알려 준다.
- 게임 데이터(카드·기술·불가사의)는 사용자가 이미지나 표로 준다. 이미지는 직접 읽고, 데이터 파일에 옮기고, 테스트로 검증한다. **사용자가 정한 숫자와 규칙은 임의로 바꾸지 않는다.** 애매하면 `docs/open-questions.md`에 적고 물어본다.
- 밸런스를 바꾸자는 얘기가 나오면 AI 시뮬레이션으로 근거 수치를 먼저 보여 준다. 표본이 작으면(예: 30판) 그렇다고 말한다.
- **문명별 승률은 그 문명이 나오는 판 400판 기준으로 잰다** (사용자 결정): 그 문명을 매 판 넣고 3·4·5인을 고르게 섞어 400판(2인은 돌리지 않음), 상대는 무작위. 기대 승률은 1/인원 평균(약 26%).
- **작업이 끝나면 항상 `main`에 병합한다** (사용자의 상시 요청: 사용자는 `cd ~/civ5` → `.\civ5.bat share` 두 줄로만 실행하며 이 명령은 `main`을 받는다). 검증(`tsc`·`oxlint`·`vitest`)을 통과한 뒤 PR을 만들어 병합하고, 병합 뒤 `main`에서 받아 쓸 수 있다고 알려 준다. 사용자가 병합하지 말라고 하면 따른다 (기존 PR #1, #2는 초안 상태로 둠).
- 실행 명령 안내는 항상 이 두 줄로 고정한다:
  ```powershell
  cd ~/civ5
  .\civ5.bat share
  ```

## 구조
- `src/engine/` — 순수 규칙 엔진. `createGame`, `apply(state, action)`(새 상태 반환, 규칙 위반은 `RuleError`), `actorOf`, `aiStep`. 상태는 순수 JSON, 난수는 상태 안의 시드(결정적).
- `src/engine/data/*.json` — 문명·기술·군사 카드·불가사의·정책·타일 160장. 나중에 Java 등으로 옮길 때 그대로 쓴다.
- `src/engine/ai.ts` — 규칙 검증용 휴리스틱 AI. 튜닝값은 `AI_TUNE`. AI끼리 돌리는 게임만 최대 180라운드(`MAX_ROUNDS`, 시뮬레이션용)에서 무승부로 끝난다. 사람이 하는 게임(핫시트에 사람 자리가 있거나 온라인)은 `roundLimit: null`로 끝없이 계속되며, 화면·도감에서 180라운드를 언급하지 않는다.
- `src/ui/` — React 핫시트 화면.
- `src/ui/world3d/` — 3D 화면(시제품): three.js. 설정의 "3D 전체 화면"을 켜면 `WorldBackdrop`/`WorldView`가 모든 문명 영토를 섬처럼 한 지도에 그리고 패널은 그 위에 뜬다. 패널 속 `<Board>`는 직접 그리지 않고 `BoardStore`(`WorldBoardCtx`)에 props를 넘겨 지도에서 같은 일(일꾼 배치·목표 고르기·타일 붙이기)을 한다. 새 지형은 떨어져 붙는다. 시연 화면 `?lab=world`, 모든 지형+자원 조합과 도시·유닛·개발 예시를 늘어놓은 도감 `?lab=tiles`(`&q=산`처럼 이름으로 거를 수 있음). 타일은 부품 조립(`models.ts`): 바닥판(VARCO로 그린 지형 바닥 그림 `ground/*.webp`, 옆면은 흙 그림. 호수·오아시스는 물가까지 그린 타일 한 장짜리 그림, 습지는 물웅덩이 그림 위에 갈대 덤불) + 숲·정글 테두리 나무 + 가운데 자원/언덕/산(자원은 언덕 위) + 앞 왼쪽 모서리(`FRONT`) 일꾼 무리(발밑 원판은 땅·바다 모두 녹색 `WORKER_COLOR`)·깃발(장군 = 깃발, 몽골은 깃발이 일꾼을 에워쌈, 바다는 배). 나무(정글 나무·야자 포함)·동물·작물·산·일꾼·성·광산은 VARCO 3D 모형(`parts/*.glb`, 텍스처를 살린 채 줄인 것, `parts.ts`가 불러옴. meshopt 압축이라 `MeshoptDecoder` 필요). 언덕은 코드로 그린다(`hillModel`: 타일 끝 모서리에서 0으로 시작해 가운데로 완만하게 오르는 낮은 둔덕, 사용자 요청). 산도 같은 방식의 낮은 바위 기슭(`FOOT_H`) 위에 산 모형을 올린다. 광물은 바위 없이 땅(언덕이면 경사면)에 바로 박는다(`hillOre`, 산 위에서만 바위 둔덕. 알루미늄은 은회색 금속 덩어리). 개발(규칙서 4장의 관련 기술 연구, `developTech`)하면 석유는 시추 시설(`oilRig`, 바다도 같은 타워를 말뚝 위 갑판에. 개발한 자원 하나에는 기호 하나), 금·보석·소금·구리는 광산 본부(소금도 개발 전엔 흰 덩어리로 땅에 박힘), 석탄은 공장, 알루미늄은 연구소, 우라늄은 방사능 기호 노란 드럼통(`mineModel`)으로, 보너스 받는 생물은 한 마리에서 두 마리로, 밀·향은 덜 익은 빛깔(`UNRIPE`)에서 익은 모습으로, 바나나·코코아는 같은 크기 나무 여러 그루 + 테두리 나무마다 열매(`fruit` 묶음)로, 게·진주는 가운데 어선 갑판에 잡힌 것으로, 고래는 물줄기(`whaleSpout`)에서 몸을 드러낸 모습으로, 설탕은 사탕수수 옆 설탕 양동이로(`grownModel`, 모두 `developedModel`이 고른다) 바뀐다(원석 묶음 `ore`는 감춤. 지형·언덕·테두리 나무는 그대로 두고 자원이 있던 가운데 자리만 대신하며, 숲·정글이면 건물을 작게). 도시는 성 모형(수도는 크게, 두 번째 도시는 작게)이고, 도시를 막 세우면 성이 땅에서 솟아오른다(`WorldScene.raise`). VARCO GLB는 `tools/models/bake.mjs`로 줄여 넣는다(의존성 따로). three.js는 켤 때만 불러온다(lazy).
- `Dockerfile`, `docs/deploy.md` — 서버를 Google Cloud Run(무료 사용량)에 올리는 이미지와 순서. 최대 인스턴스 1(방이 한 프로세스 메모리·임시 폴더에 있으므로). 클라우드에서는 같은 와이파이 주소를 숨긴다(`K_SERVICE` 등). 공개 서버용 방 제한·자동 정리는 `server/hub.ts`(`HubLimits`).
- `agent.bat` / `agent.sh` → `tools/agent/agent.mjs` — 사용자가 자기 PC에서 API 크레딧으로 Claude(Agent SDK)에게 이 저장소 일을 시키는 도우미. 의존성은 `tools/agent/package.json`에 따로 둔다 (게임 `npm install`과 분리).
- `src/engine/__tests__/` — 엔진 테스트(Vitest). 비용·수치를 하드코딩한 테스트가 있으니 데이터를 바꾸면 같이 고친다.

## 검증 (작업마다)
```
npx tsc -b
npx oxlint
npx vitest run
npm run build:single    # 오프라인 단일 HTML (dist-single/civ5.html)
```

## 알아 둘 점
- 커밋에는 모델 이름을 넣지 않는다. 커밋·PR 끝에 붙일 줄은 세션이 알려 주는 것을 따른다.
- `pkill -f vite`를 쓰지 말 것 (셸이 같이 죽는다). 개발 서버는 `ps -eo pid,args | awk '$2 ~ /node/ && /vite/ {print $1}'`로 찾아 끈다.
- 시뮬레이션은 임시 테스트 파일(`src/engine/__tests__/tmp.test.ts`)로 돌리고, 끝나면 **지우고 커밋하지 않는다.** 결과는 `/tmp` 파일에 `appendFileSync`로 쓴다 (vitest가 console을 가린다).
- UI 확인은 Playwright(`/opt/pw-browsers/chromium`, `playwright-core`는 스크래치패드에 설치)로 한다. 핫시트 전투 UI는 저장 상태를 `localStorage['civ5-save-v1']`에 넣고 "이어하기"로 불러와 재현한다.
- 비공개 정보(손에 든 타일, 군사 카드 방향, 전투 배치)는 핫시트에서는 가림막으로 가리고, 온라인에서는 서버가 걸러 보내야 한다 (`docs/online-plan.md` 3.2).
