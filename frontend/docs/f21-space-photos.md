# F21 frontend 구현·검증 인계

기준: [PLAN-029 v1.1](../../docs/plans/PLAN-029-F21-space-photos.md), [사진 API 계약](../../docs/contracts/F21-space-photos-api.md). 담당 `frontend_f21`, 배정 GPT-6.1 Sol medium. backend→frontend→QA 직렬 인계이며 `frontend/**`만 변경했다. Git stage/commit/push, backend/env/DB 조작, 별도 사용량 수집은 하지 않았다.

## 구현 결과

기존 연결형 공간 상세 안에 첫 사진 대표 표시, 작은 순서 목록·선택 미리보기, 사진 없음·목록 오류·개별 내용 오류 구분을 추가했다. 기존 공간 작업 버튼·수정폼·단일 펼침 구조와 탭 수를 유지한다. 새 패키지는 없다.

접을 수 있는 사진 관리는 단일 JPEG/PNG/WebP 파일 선택·로컬 미리보기·명시 업로드/취소, 위아래 순서 변경·명시 저장/취소, 사진별 삭제 준비·확정/취소로 구성했다. 파일 선택만으로 쓰지 않는다. 최대 5장·5,000,000바이트를 클라이언트에서 먼저 검사하며 실제 이미지 검증은 backend가 맡는다. 업로드/정렬은 ACTIVE 부모·공간과 fresh 인증을 요구하고 삭제는 중지 자원도 허용한다.

기존 `authResponse`의 credentials same-origin/no-store/redirect error와 CSRF·인증 갱신 흐름을 재사용한다. multipart Content-Type은 직접 지정하지 않는다. exact6 DTO·position 연속/유일성·동일 부모의 정확한 상대 content 경로를 검사하고, content도 인증 fetch 후 blob URL로만 표시한다. 계정/부모/층/공간 전환·해제에서 요청 abort, 후기 응답 폐기, 이미지와 선택 파일 URL revoke, 확인·선택 상태 폐기를 적용한다. 토큰·사진을 영구 클라이언트 저장소에 기록하지 않는다.

사진 mutation 성공 후 사진 목록과 공간 단건을 함께 다시 조회하여 최신 공간 version을 부모 목록·상세에 반영한다. version 불일치·응답 유실 등 쓰기 실패는 추가 쓰기를 차단하고 명시 재조회를 요구한다. 자동 재전송은 없다. deletion-preview의 exact impact는 9필드이며 사진 건수와 접근 차단/물리 파일 정리 지연 안내를 추가했다. activation impact4는 변경하지 않았다.

## 변경 파일

- 신규 `src/features/buildings/photos.ts`: 엄격 DTO·파일 검사, 요청/쓰기/오류·blob 수명 controller.
- 신규 `src/features/buildings/SpacePhotos.tsx`: 상세 사진·관리 UI.
- `src/features/buildings/SpacePages.tsx`, `spaces.ts`: 상세 삽입·단건 최신 공간 반영.
- `src/features/buildings/deletion.ts`, `DeletionDialog.tsx`: impact9·사진 수·정리 안내.
- `src/app/styles.css`: 기존 테마 토큰, 44px·wrap·모바일 사진 스타일.
- 신규 `tests/f21-photos.test.ts`: 파일/URL/actor·쓰기 상태 경계 5검사.
- `tests/f20-spaces-deletion.test.ts`, `ui03-resources.test.ts`: 새 impact9 fixture·사진 summary 기대값.
- 이 문서. 총 11개 추적 대상 파일이다. dist·Vite cache·fingerprint는 비추적 생성물이다.

## 실제 검증·누적 회차

모든 명령 cwd는 `/Users/jason/sourceCode/space-hub/frontend`, 자동 retry0이다. backend의 기존 PASS scope는 반복하지 않았다. QA 단일 원본 `qa/reports/F21/runs.md`로 통합하며 동일 실행은 중복 집계하지 않는다.

| 범위 | 실제 명령 | UTC 시각 | 누적 결과 |
| --- | --- | --- | --- |
| 타입 | `pnpm typecheck` | 1차 정확 시작/종료 미수집, 06:18:31Z 이전 완료 | 1차 PASS. 직전 편집 실패로 예정 소수정 전 버전 검사임을 구분 |
| 최종 타입 | `pnpm typecheck` | 2026-11-30 06:19:04~06:19:05Z | 2차 PASS |
| 프로덕션 build | `pnpm build` | 2026-11-30 06:19:04Z | 1차 PASS. Vite 기존 단일 bundle >500kB 경고; 오류 아님 |
| UI 파일상태/권한전환 | `node --disable-warning=ExperimentalWarning --test tests/f21-photos.test.ts` | 2026-11-30 06:19:04Z | 1차 PASS 5/5 |
| 삭제 impact 변경 영향 | `node --disable-warning=ExperimentalWarning --test --test-name-pattern='F20 preview\|F20 폼/평문\|UI03 SPACE' tests/f20-spaces-deletion.test.ts tests/ui03-resources.test.ts` | 2026-11-30 06:19:57~06:19:58Z | 1차 PASS 3/3. 기존 전체 suite 반복 아님 |
| 공백·패치 | `git diff --check -- frontend` (저장소 cwd) | 정확 시각 미수집, 06:19:58Z 이후 | PASS |
| 대표 시각 | 미실행 | — | 0회, QA 담당 |
| native file picker | 미실행 | — | 0회. Node File/FormData 검사는 실제 OS 대화상자가 아님 |

UI 상태 검사 근거는 exact6/외부·쿼리·다른 부모 URL 거절, 중복·비연속 사진, 타입·용량, impact9·구형8 거절, 선택·취소 쓰기0, multipart CSRF와 Content-Type 미설정, 명시 upload/order/delete·단건4회 최신조회, stale/응답유실 쓰기1 이후 추가쓰기0·명시 reload, content 오류와 비어있지 않은 사진 목록 구분, inactive 삭제/fresh만료 차단, actor 전환 blob revoke·후기응답 폐기다. 모의 transport/합성 File과 Node blob 검증이며 실 HTTP·native decode·브라우저 관측과 구분한다.

마지막 테스트 파일의 `4/8→4/9`, summary dt `7→8` 및 사진 안내 assertion 갱신은 타입/빌드 이후 영향 검증 전에 반영했다. 제품 소스는 타입2/build1/UI-state1의 검사본과 같다. 해당 세 숫자/문자열 기대값만 바뀌어 제품 빌드와 타입 검사를 반복하지 않았다.

## 오류·개선 기록

기존 `F06-CWD-01` 재발: frontend cwd에서 `frontend/tests/...` 상대 경로를 쓴 Python 편집이 FileNotFoundError로 실패했고 같은 호출의 뒤 typecheck가 실행됐다. 편집 실패1, 의도한 소수정 미반영·소스 손상0이며 타입1은 실제 실행으로 집계했다. 원인은 작업 cwd와 경로 prefix의 중복 및 편집/검증을 같은 호출에 둔 것이다. 저장소 절대 cwd를 명시한 별도 편집2에서 성공을 회수·rg 확인한 다음 별도 type2를 실행하여 PASS했다. root에 즉시 전달했다. 편집 성공 회수 전 검증을 실행하지 않는 기존 Workflow 예방책을 그대로 적용한다. 새 QA 예산을 만들지 않았다.

## 독립 QA용 소유 웹

`lsof -nP -iTCP:5175 -sTCP:LISTEN`에서 LISTEN 없음(exit1)을 회수한 뒤 별도 호출에서 승인된 loopback 권한 경로로 실행했다.

- 명령: `pnpm dev:qa --host 127.0.0.1 --port 5175 --strictPort`
- URL: `http://127.0.0.1:5175/`
- 실제 node PID `81894`, cwd `/Users/jason/sourceCode/space-hub/frontend` 확인.
- exec session `36680`, frontend 소유. QA 종료 후 해당 소유 서비스만 정리한다. 사용자 5173/3100/9229·다른 5174 조작0.
- backend 소유 test API3001은 Origin5174만 허용한다. 5175의 UI 쓰기 검증은 route 대역으로 구분하고 별도 기존 실 API 증거를 재사용한다. Origin/CSRF guard 완화·가짜 헤더·실API 성공 위장은 금지한다.

source 최종 fingerprint는 Git 제외 `.cache/F21/source-freeze.json`에 기록한다. 테스트 합성 자격 정보 fixture는 읽거나 출력하지 않았다.

## 남은 검증·한계

QA는 개발자 PASS 범위를 반복하지 않고 실제 브라우저의 상세 통합/일반 사용자, max5, 공간·부모·계정 전환 중 URL/파일/확인 폐기, Light/Dark·360/1440·focus/44px·오류/정렬·삭제 상태를 추가 확인한다. 대표 합성 스크린샷은 최대4장이다. 브라우저 setInputFiles는 실제 OS file-picker 대화상자 검증과 구분한다. 현재 frontend는 브라우저 캡처0이다. 실 이미지 decode·업로드·암호화·journal·DB/권한의 backend 기존 결과와 합성 UI를 구분한다. F21-09 IntelliJ 실제 사용자 수용과 물리 정리 확인은 아직 미완료다.

## §13 재개 실행 — 2026-12-01 KST

작업 cwd는 `/private/tmp/space-hub-f21/frontend`다. `photos.ts`의 공통 send는 지역 `transport`를 일반 함수로 호출하도록 최소 수정했고, 일반 function의 `this === undefined`를 검사하는 receiver 회귀 1개를 추가했다. API·권한·body·정책은 변경하지 않았다. 기존 5개 테스트는 실행하지 않았다.

기존 backend cache의 pnpm10.34.9 실행파일을 읽기 재사용했다. 설치 명령은 `TMPDIR="$PWD/.cache/F21/tmp" XDG_CACHE_HOME="$PWD/.cache/F21/pnpm-cache" npm_config_cache="$PWD/.cache/F21/pnpm-cache" node /Users/jason/IdeaProjects/toy_project/space-hub/backend/.cache/corepack/v1/pnpm/10.34.9/bin/pnpm.cjs install --frozen-lockfile --ignore-scripts --store-dir .cache/F21/pnpm-store --cache-dir .cache/F21/pnpm-cache --fetch-retries 0`이다. 첫 sandbox 실행은 registry DNS ENOTFOUND로 종료했고 require_escalated 재실행에서 29개 설치를 완료했다. 설치 준비 오류는 UI 시나리오 실행이 아니다. Node 실제 버전24.22.3은 package engine24.22.2와 다르다는 경고가 있었으며 의존성·잠금·package는 변경하지 않았다.

| 검증 범위 | 실제 명령 | 실제 UTC 시각 | 누적 결과 |
| --- | --- | --- | --- |
| 타입 | 위 pnpm 실행파일로 `typecheck` | 2026-11-30 23:58:03.800Z 시작, 23:58:07.471Z 완료 회수 | 3회차 PASS, exit0 |
| build | 위 pnpm 실행파일로 `build` | 2026-11-30 23:58:11.900Z 시작, 23:58:17.735Z 완료 회수 | 2회차 PASS, exit0. 기존 >500kB 경고 |
| 신규 receiver만 | `node --disable-warning=ExperimentalWarning --test --test-name-pattern='F21 receiver:' tests/f21-photos.test.ts` | 2026-11-30 23:58:22.196Z 시작, 약79ms | UI 누적4회차 FAIL 0/1, exit1. 재시도0 |

실패 증거는 `tests/f21-photos.test.ts:100`의 사진 blob URL 수 기대1/실제0이다. 읽기 분석에서 신규 대역이 content 응답을 `image/png`로 만든 실수를 확인했다. 제품 load는 `image/webp`만 허용하므로 이미지 오류로 처리되어 URL이 생성되지 않았다. 이 실행에서는 목록·공간·내용 요청의 일반 function receiver assertion까지 통과했지만 명시 업로드는 미도달했다. 브라우저 UI3 timeout의 실제 원인은 여전히 미확정이다.

승인된 실패 중단 조건에 따라 테스트의 MIME 수정·재실행을 하지 않았다. 다음 제안은 **테스트 대역 Content-Type만 기존 계약의 image/webp로 수정**하고 receiver 선별 회귀 1회를 추가 승인받는 것이다. 제품 코드는 타입3/build2 이후 변경하지 않았다. 신규 fingerprint는 전체 PASS 뒤 생성 조건을 충족하지 못해 만들지 않았고 포트 조회·웹 기동·독립 QA 실행도 하지 않았다. DB/API/환경변수/비밀/Git 작업 및 별도 사용량 수집은 없다. 후속 실행 회차는 오케스트레이터가 사용자 추가 승인에 맞춰 조정하며 과거 회차를 초기화하지 않는다.

추가 승인안은 receiver 누적5회차 1회 후 PASS 시 미소진 브라우저 1회를 누적6회차로 재번호하는 것이다. 테스트 헤더 상수만 변경하는 경우 제품 소스가 그대로이므로 기존 타입3/build2를 재실행할 필요가 없다. 실행 응답을 재실행 없이 옮긴 비추적 증거는 `frontend/.cache/F21/receiver4-evidence.json`이며 SHA-256은 `046bf70f2e16dbfb4277c4c7cdda5778ec180241b1024911b993a0228d09159c`다. 제품 `photos.ts` SHA-256은 `452532c38587061756fcac2a921688776035385dbfdb6fc7a4dce19919e0abca`, 실패 시점 테스트 SHA-256은 `0a3137eda52e2a9a1d46e7bf6b8c2a9e229139402ac3705f29c8d39734542439`다. 이 증거는 PASS source-freeze가 아니며 수집하지 않은 원본 전체 로그라고 표시하지 않는다.

## §14 승인 실행·QA 인계 — 2026-12-01

사용자 “진행해주세요.” 승인 기록을 확인하고 신규 receiver fixture의 content 응답 헤더만 `image/png`→`image/webp`로 정정했다. 제품 소스·기존5개 테스트·설정·의존성은 변경하지 않았다. 타입3/build2 PASS를 재사용하여 추가 실행0이다.

- cwd `/private/tmp/space-hub-f21/frontend`, 실제 명령 `node --disable-warning=ExperimentalWarning --test --test-name-pattern='F21 receiver:' tests/f21-photos.test.ts`.
- UI 누적5회차: 2026-12-01T00:06:11.905Z 시작, 00:06:12.145Z 완료 회수, runner76.528167ms, exit0, 1/1 PASS, 자동재시도0. 목록·공간·내용의 수신자 undefined·blob URL 생성·명시 업로드까지 도달했다.
- 포트 gate `lsof -nP -iTCP:5175 -sTCP:LISTEN`: LISTEN 없음(exit1)을 회수한 후 별도 호출로 웹을 시작했다. sandbox 시작은 listen EPERM으로 종료했고 권한 승인 경로로 같은 명령을 실행해 기동했다. 이 준비는 브라우저 시나리오 실행이 아니다.
- 웹 실제 명령 `node /Users/jason/IdeaProjects/toy_project/space-hub/backend/.cache/corepack/v1/pnpm/10.34.9/bin/pnpm.cjs dev:qa --host 127.0.0.1 --port 5175 --strictPort`, URL `http://127.0.0.1:5175/`, exec session76803, node PID71080. 00:06:39Z LISTEN 확인 및 `lsof -a -p 71080 -d cwd`로 위 frontend cwd 확인. 추가 ps 조회는 sandbox 차단되어 정보를 얻지 못했다. 다른 서비스 조작0이며 QA 종료 뒤 이 소유 웹만 정리한다.
- QA runner의 `freeze.files` 상대경로→SHA256 형식을 읽기 대조했다. root의 보강 지시에 따라 기존 frontend 변경11파일 중 수시 갱신할 이 문서는 제외하고 제품7·테스트3과 관련 config/package5파일의 명시적 목록으로 비추적 `.cache/F21/source-freeze.json`에 최종 SHA를 기록한다. UI6 브라우저는 root의 별도 준비 신호 후 QA가 한 번만 실행하며 현재 frontend 브라우저 실행0이다. freeze 이후 source/test/config는 변경하지 않는다.
- 실행 증거 `.cache/F21/receiver5-evidence.json`, source/test SHA·freeze 파일 SHA는 root/QA 메시지로 인계한다. 제품 photos.ts SHA가 앞선 타입3/build2와 동일함을 확인한다. DB/API/env/Git/추가설치/별도사용량 수집0.

QA UI 누적6회차는 QA 인계상 1회 exit0 PASS이며 root가 합성 PNG4장(1440/360·라이트/다크·관리자/회원)을 직접 확인했다. 실제 사진/API/DB 및 native picker·IntelliJ 사용자 수용의 PASS로 확대하지 않는다. 최종 freeze SHA-256은 `fabf7e9a30576f4ff8c5d4850a66281c8c5fe07c83e4f5ce42a8e9a315cce1bb`이며 source/test/config 추가 변경·추가 검증0이다. QA 종료 후 LISTEN PID71080·cwd `/private/tmp/space-hub-f21/frontend`를 다시 확인하고 해당 PID에만 `kill -TERM 71080`을 실행했다. sandbox 권한 거절 뒤 require_escalated 실행 exit0, session76803의 종료코드143(SIGTERM) 회수 및 2026-12-01T00:10:58Z 포트5175 LISTEN 없음 확인으로 정리를 마쳤다. 다른 프로세스·포트·DB 조작0이다.
