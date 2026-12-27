# PLAN-003 — F03 프론트엔드 기본 실행·디자인 기반

작성일 2026-11-17 KST · 버전 **v1.0** · 상태 **COMPLETED**

사용자 요청은 “깃허브에 PUSH 하지말고 다음 F03을 진행해줘.”다. F02 완료를 선행 조건으로 확인했다. 현재 승인 요청 범위는 아래 F03의 로컬 구현 및 검증이다. GitHub 반영은 이번 작업 범위에서 제외한다. 계획 작성 시점 기준 `5bb4ce1`, 작업 트리 clean, frontend에는 역할 지침만 있다. Node 24.22.2, pnpm 10.34.9와 설치된 IntelliJ·Chrome을 확인했다. 실행 중인 서버 및 포트 가용성은 구현 시작 전에 확인한다. [기능 계획 Workflow](../../workflows/plan-feature.md) · [F02 결과](PLAN-002-F02-backend-foundation.md)

## 1. 완료 후 사용 흐름

사용자가 IntelliJ에서 백엔드와 웹을 실행하고 `http://127.0.0.1:5173/`에 접속하면 space-hub의 공통 탐색 레이아웃과 실제 서비스 연결 상태를 확인할 수 있다. 상태 확인은 새로고침 버튼으로 다시 실행할 수 있다. 실패하면 원인에 맞는 안내와 다시 확인할 수 있는 버튼이 표시된다.

| 경로 | 화면과 동작 |
| --- | --- |
| `/` | space-hub 홈. 현재 제공하는 서비스 상태 화면으로 연결하는 공통 탐색과 시작 화면 |
| `/status` | 실제 API·DB 준비 상태, 마지막 확인 시각, 다시 확인 버튼. 안전하게 확인된 요청 ID는 장애 안내에 표시 가능 |
| 기타 경로 | 경로를 찾을 수 없다는 안내와 홈 링크. 사용자 입력 경로 원문은 표시하지 않음 |

Handly Rooms 공개 소개에서 공간 상태를 빠르게 파악하는 정보 배치와 친숙한 탐색을 참고한다. 색·간격·글자·로고는 space-hub에 맞춰 설계한다. 예약·로그인·좌석·운영 화면과 업무 데이터는 해당 기능 단계에서 구현한다. 홈에 가짜 예약·회의실·예약 가능 숫자를 표시하지 않는다. [Handly Rooms](https://about.handly.team/rooms) · [화면 및 UX 기획](../03-screen-and-ux.md)

## 2. 화면·컴포넌트 설계

- 데스크톱은 탐색 영역과 본문을 나누고, 좁은 화면에서는 상단 탐색과 한 열 레이아웃을 사용한다. 밝은 바탕, 읽기 쉬운 글자 위계, 단일 청록 계열 강조색으로 시작한다. 색상·간격·글꼴·모서리·포커스 CSS 변수를 공통 스타일로 둔다. 한글은 로컬 시스템 글꼴로 표시한다.
- 공통 Button, Input, 상태 표시와 로딩·오류·빈 상태 레이아웃을 만든다. 아직 사용처가 없는 입력과 빈 상태는 컴포넌트 검증에 사용한다. 실제 화면에는 필요한 탐색·상태·다시 확인 동작만 배치한다.
- 키보드 탐색·포커스 표시·본문 바로가기·레이블·상태 알림을 제공한다. 상태를 색과 텍스트로 함께 표현한다. 360·768·1440px에서 탐색 및 상태 영역이 잘리거나 가로로 넘치지 않는지 확인한다.
- 상태는 확인 중, 정상, API 응답 가능하나 DB 준비 안 됨, 연결 실패·시간 초과, 응답 형식 오류로 구분한다. 상태 요청은 페이지 진입과 사용자 재확인으로 실행한다. 중복 클릭과 화면 이동으로 이전 응답이 현재 화면을 덮지 않도록 취소·정리한다.

## 3. 기술·API·보안

| 항목 | 구현안 |
| --- | --- |
| 버전 | React/React DOM 19.3.1, TypeScript 6.0.3, Vite 8.3.8, @vitejs/plugin-react 6.3.0, React Router 8.5.1 Declarative 모드 제안. 설치 전에 정확한 공개 버전과 Node/peer 호환을 재확인하고 frontend lockfile에 고정 |
| 앱 구조 | CSR, BrowserRouter, CSS 변수/일반 CSS. 상태 확인은 Fetch와 화면 로컬 상태로 처리 |
| 개발 웹 | `127.0.0.1:5173`에서 Vite 실행, `strictPort` 적용 |
| QA 웹 | `127.0.0.1:5174` 제안. QA 모드가 QA API만 사용하도록 분리. 충돌 시 타 프로세스 중지 없이 보고 |
| API 프록시 | 브라우저는 동일 출처 `/api` 상대 경로를 요청. Vite가 개발은 `127.0.0.1:3000`, QA는 `127.0.0.1:3001`로 전달. 경로 rewrite 없이 전달. Vite preview를 검증에 쓰면 동일한 프록시를 명시 구성 |
| 공개 설정 | 개발 서버가 읽는 `API_PROXY_TARGET`은 모드별 허용 주소로 검증하고 브라우저에는 상수 `/api`만 사용. 절대 외부 주소·인증정보·임의 포트는 거절. `.env.example`에는 예시만 두며 DB 주소·OAuth/Slack 비밀은 포함하지 않음 |

Nest의 CORS를 넓히지 않고 동일 출처 프록시로 연결한다. 계정별 데이터는 향후 인증 단계에서 서버로부터 다시 읽는 구조로 두며, F03 상태 응답은 `no-store` 요청과 화면 메모리만 사용한다. 이후 계정 전환 시 진행 중인 요청 취소와 계정 키가 붙은 상태 삭제가 필요함을 인계 문서에 명시한다. 호스트에 배포할 때 필요한 SPA fallback 및 `/api` 리버스 프록시는 후속 배포 단계에서 구현한다. [Vite 서버 옵션](https://vite.dev/config/server-options) · [환경 변수](https://vite.dev/guide/env-and-mode)

| 실제 API | 판정 |
| --- | --- |
| `GET /api/health/live` | `200`과 `{ "status": "ok" }`를 확인해 서버 연결을 표시 |
| `GET /api/health/ready` | `200`과 `{ "status": "ready" }`를 확인해 DB 준비를 표시 |
| readiness `503 SERVICE_NOT_READY` | 살아 있는 API와 준비되지 않은 DB 상태를 구분 |
| 네트워크·시간 초과·예상하지 않은 본문 | 오류 상태를 표시하고 직접 다시 확인할 수 있도록 안내 |

Fetch 래퍼는 상태가 필요한 두 endpoint만 고정 경로로 호출한다. 응답을 런타임에서 검사하며 요청 제한 시간은 6초로 제안한다. HTTP 오류는 공통 `error.code`, `requestId` 계약과 `X-Request-ID`를 참고하되 화면 메시지는 안전한 문구에 매핑한다. 백엔드 오류 원문·스택·자격 정보는 표시하거나 기록하지 않는다. API·DB 스키마 변경 범위는 없다. [F02 API 계약](../contracts/F02-foundation-api.md)

버전 근거는 [React](https://react.dev/versions), [Vite 8.3.8](https://github.com/vitejs/vite/releases/tag/v8.3.8), [Vite React 플러그인](https://github.com/vitejs/vite-plugin-react/releases), [React Router](https://reactrouter.com/changelog)에서 확인했다. 설치·빌드 호환성은 승인 후 확인한다.

## 4. 담당·파일·실행 순서

계획 작성은 현재 오케스트레이션 세션에서 수행했다. 예상 변경은 약 18~25개 소스·설정·문서 파일이다. 구현 이후 검증하는 순서로 역할을 인계한다. 실제 호출 ID와 모델은 실행 시 기록한다.

| 역할 | 예정 배정 및 소유권 |
| --- | --- |
| frontend | GPT-6.1 Sol · medium. `frontend/package.json`, lockfile·설치 설정, `vite.config.ts`, `tsconfig*.json`, `index.html`, `src/app`, `src/features/status`, `src/shared/ui`, `src/shared/api`, 공통 CSS, `frontend/tests` 및 실행 안내서 |
| backend | F02 코드 변경 없이 기존 API 재사용. QA API가 내려가 있으면 필요할 때 기존 역할 담당 Sol · high가 승인된 기존 `start:test`로 준비 |
| QA | GPT-6.1 Sol · high. 준비된 앱 확인 및 `qa/reports/F03/runs.md` 기록. 브라우저 증거가 필요하면 `qa/artifacts/`에 저장 |
| 오케스트레이션 | `docs/plans/`, 합의 계약·체크리스트·통합 결과 관리 |

1. 승인 후 담당자는 frontend에서 버전과 peer 조건을 확인한다. pnpm 설치·캐시·잠금·빌드 산출물은 역할 폴더 안에 둔다. 전역 설치와 공유 의존성 잠금은 사용하지 않는다.
2. 공통 레이아웃·라우팅 및 상태 화면을 구현한다. 런타임 환경 검증, 모드별 Vite 프록시, API 응답 처리와 상태별 컴포넌트를 연결한다.
3. `frontend/`에서 `pnpm typecheck`, `pnpm build`, `pnpm test`를 제공한다. 프록시 검증 로직과 응답 판정·상태 전이에 필요한 작은 테스트를 작성한다. 범용 QA 패키지 구성은 F04에서 한다.
4. `pnpm dev` 및 QA 실행 스크립트를 준비해 API 주소·화면 경로·실행 로그·누적 검증 회차를 인계한다. 실패 응답의 대역 검증은 자체 테스트에 격리하고 실제 DB 중단으로 상태를 만들지 않는다.
5. QA가 준비된 웹/실제 API 연결과 화면·키보드 조작을 검증한다. 사용자 IntelliJ 확인은 frontend `package.json`의 `dev`, backend `package.json`의 `start:dev` 실행과 브라우저 `/status` 확인으로 기록한다. 사용자와 QA의 포트를 분리한다. [IntelliJ 스크립트 실행 안내](https://www.jetbrains.com/help/idea/npm-tool-window.html)

## 5. 검증·완료 기준

| ID | 확인할 결과 |
| --- | --- |
| F03-AC01 | 독립 lockfile, 타입 검사 및 빌드 통과. 잘못된 프록시 주소·대상 모드와 포트 충돌 거절 |
| F03-AC02 | 홈↔상태 이동, `/status` 직접 접근·새로고침, 미등록 경로에서 홈 복귀 |
| F03-AC03 | 브라우저의 동일 출처 요청이 지정 모드의 F02 API로 도달하고 실제 live/ready 200이 화면 상태에 반영됨. 브라우저 네트워크 기록과 백엔드 요청 ID로 확인 |
| F03-AC04 | 지연·503·네트워크 실패·잘못된 응답을 격리 대역으로 검증. 복구 및 수동 재확인, 오래된 요청 취소, 오류 원문 비노출 확인 |
| F03-AC05 | 360·768·1440px, 키보드 순서·포커스·레이블·상태 안내. 360px에서 가로 스크롤 없이 주요 기능 사용 |
| F03-AC06 | 빌드·브라우저 저장소의 비밀 및 업무 데이터 비노출. 개발과 QA 프록시 대상 분리 |
| F03-AC07 | IntelliJ에서 웹과 백엔드를 직접 실행하고 브라우저에서 실제 준비 상태를 확인한 결과 기록. CLI·브라우저 자동 결과와 사용자 Run 결과의 출처를 명시 |

브라우저 검증은 설치된 Chrome으로 진행할 수 있다. 실행 권한이 제한되면 사용자에게 해당 확인 항목과 직접 확인 방법을 제공한다. 통과한 검증의 불필요한 반복 없이, 동일 범위는 최초 포함 최대 3회로 기록한다. 실패하면 원인과 수정 결과를 연결해 관련 범위만 재검증하며 초과 전에 승인받는다. F03 완료 근거는 계획서와 QA 기록에 연결한다. [QA Workflow](../../workflows/qa-feature.md)

## 6. 위험·복구·승인

핵심 위험은 잘못된 프록시로 API 연결이 가짜로 통과하는 상황, 포트 충돌, 미래 기능을 완성한 것처럼 보이는 UI다. 실제 요청 근거, 모드별 주소 고정, 최소 화면 범위로 대응한다. 문제가 생기면 이번에 시작한 웹 프로세스만 중지해 원인을 확인한다. 백엔드 데이터와 사용자의 실행 프로세스는 복구 대상으로 삼지 않는다.

사용자가 **“PLAN-003 v1.0 F03 승인 합니다.”**라고 답했다. 승인 범위는 F03 로컬 구현, frontend 의존성 설치, 실제 API 연결, QA와 IntelliJ 확인이다. 프론트엔드 구현 담당은 `/root/frontend_f03`, GPT-6.1 Sol · medium이다. [구현 전 승인 규칙](../archive/codex-AGENTS-2026-12.md#구현-전-상세-계획사용자-승인-필수)

## 7. 구현 및 검증 기록

- 프론트엔드 담당이 홈, 서비스 상태, 미등록 경로를 구현했다. 개발은 `5173 → 3000`, QA는 `5174 → 3001`로 연결한다. [IntelliJ 및 로컬 실행 안내](../../frontend/docs/local-development.md)
- 의존성 설치 후 `pnpm typecheck`와 `pnpm build`는 각 첫 실행에 통과했다. HTML 속성 순서를 전제한 테스트를 고친 뒤 `pnpm test` 2회차에서 9개 테스트가 모두 통과했다.
- QA는 `/root/qa_f01` GPT-6.1 Sol · high가 담당한다. 백엔드 담당 `/root/backend_f01_impl` GPT-6.1 Sol · high가 기존 QA API의 준비 상태를 확인했다. QA 웹은 샌드박스 포트 바인딩 제한 후 권한 절차를 거쳐 실행했다. [QA 기록](../../qa/reports/F03/runs.md)
- 터미널에서 `http://127.0.0.1:5174/api/health/ready`를 호출해 HTTP 200과 `{"status":"ready"}`를 확인했다. 응답의 요청 ID `fe50cd2c-557f-4509-83f2-84b2dedbd356`가 QA 백엔드 3001의 로그와 일치했다. 별도 브라우저 확인은 QA 결과로 판정한다.
- 2026-11-17 KST에 사용자가 “인텔리제이에서 **API 서버 연결됨**과 **데이터베이스 준비 완료**가 표시되는지 확인 하였습니다.”라고 보고했다. F03-AC07의 IntelliJ 수동 확인을 통과로 기록한다. 이 확인은 독립 브라우저 QA의 대기 항목을 대신하지 않는다.
- 독립 QA의 기존 결과 파일을 회수해 화면 이동, 실제 API 연결 및 요청 ID 로그 매칭, 장애 복구·취소, 저장소·빌드 비밀 패턴 검사 1회차 통과를 확인했다. 최초 layout 검사는 키보드 Enter 재확인 시간 초과로 실패했다.
- 잔여 QA는 `/root/qa_f03_finish` GPT-6.1 Sol · high가 이어받았다. QA 도구의 macOS native 키 코드 혼용을 수정한 뒤 `node qa/scripts/f03-browser.mjs layout` 2회차가 통과했다. 360·768·1440px, 탭 순서·포커스, 실제 Enter 이벤트와 API 재조회를 확인했다. 제품 코드 변경 없이 해결했으며 이미 통과한 범위는 반복하지 않았다.
- `/root/frontend_f03_resume` GPT-6.1 Sol · medium이 QA 웹을 준비하고 동일 포트의 추가 실행이 `Port 5174 is already in use`로 거절되는 것을 1회 확인했다. `/root/backend_f03_resume` GPT-6.1 Sol · high는 기존 QA API·DB 정상 상태를 확인했다. 검증 후 이번에 시작한 QA 웹만 종료해 5174 포트를 해제했고 사용자 개발 서버와 기존 QA API는 유지했다.
- 2026-11-17 KST에 F03-AC01~07의 근거를 회수해 F03 완료로 기록했다. [QA 회차·결과](../../qa/reports/F03/runs.md) · [키 입력 재발 방지](../lessons-learned.md#f03-qa-key-01-macos-브라우저-키-입력의-플랫폼-코드-혼용). GitHub push는 사용자 지시에 따라 수행하지 않았으며 원격 반영은 미실행이다. F04는 시작하지 않았다.
