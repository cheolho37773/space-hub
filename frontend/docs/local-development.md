# 프런트엔드 로컬 실행

Node.js 24.22.2와 pnpm 10.34.9를 사용합니다. 현재 저장소 경로는 `/Users/jason/IdeaProjects/toy_project/space-hub`이며 `frontend/`에서 아래 명령을 실행합니다.

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm build
```

## IntelliJ에서 실행

1. [로컬 PostgreSQL 실행 안내](../../backend/docs/local-database.md)와 [F02 백엔드 로컬 실행 안내](../../backend/docs/backend-development.md)에 따라 개발 DB와 백엔드를 준비합니다.
2. IntelliJ로 저장소를 열고 Node.js 및 pnpm 경로를 설정합니다. npm Run Configuration의 package.json은 실행할 역할의 파일, working directory는 해당 파일이 있는 폴더를 선택합니다.
3. `backend/package.json`의 `start:dev`를 실행합니다(API43121). 이전 수동 `API_PORT=3000` 또는 `3100` override는 `43121`로 바꾸거나 제거합니다. 다른 프로젝트의 포트는 변경하지 않습니다. 웹은 별도 구성을 만들어 `frontend/package.json`의 `dev`를 실행합니다. `API_PROXY_TARGET` override가 있으면 `http://127.0.0.1:43121`로 맞추거나 제거합니다. 브라우저 자동 열기 URL은 `http://127.0.0.1:43122/`로 맞추며 디버그 attach9229는 유지합니다.
4. 브라우저에서 [홈](http://127.0.0.1:43122/)을 열고 **서비스 상태**로 이동합니다. API 서버 **연결됨**, 데이터베이스 **준비 완료**, 마지막 확인 시각을 확인합니다. **다시 확인**을 선택하면 새 상태를 조회합니다. [서비스 상태 주소](http://127.0.0.1:43122/status)를 직접 열거나 새로고침해도 같은 화면을 확인할 수 있습니다.

## QA와 빌드 미리보기

| 명령 (frontend/) | 웹 | API 프록시 |
| --- | --- | --- |
| `pnpm dev` 또는 `pnpm preview` | `127.0.0.1:43122` | `127.0.0.1:43121` |
| `pnpm dev:qa` 또는 `pnpm preview:qa` | `127.0.0.1:5174` | `127.0.0.1:3001` |

`preview` 계열은 `pnpm build` 후 실행합니다. 둘 중 같은 포트를 쓰는 명령은 한 번에 하나 실행합니다. 이미 포트를 사용 중이면 서버가 오류를 표시합니다. QA API는 백엔드의 `start:test`를 사용합니다.

### DEV04 포트 변경 검증 (2026-12-01)

PLAN-031 v1.0 승인 범위에서 development와 production 로컬 preview를 웹43122/API43121로 맞췄습니다. QA5174/3001, strict loopback, `/api` prefix와 다른 모드 대상 거절은 유지합니다. 실제 Vite `.env` 파일은 없어 생성·수정하지 않았습니다. 수정 대상은 `config/proxy.ts`, `tests/proxy.test.ts`, `.env.example`, 이 문서의 4개입니다.

아래 명령은 현재 저장소의 `frontend/`에서 각 최초1회, 자동재시도0으로 실행했습니다. 상세 누적 원본은 [DEV04 QA 기록](../../qa/reports/DEV04/runs.md)에 통합합니다.

| 명령 | UTC 시각 | 결과 |
| --- | --- | --- |
| `node --disable-warning=ExperimentalWarning --test tests/proxy.test.ts` | 2026-12-01 12:43:24.678~12:43:24.864Z | 1회차 PASS 2/2, exit0 |
| `pnpm typecheck` | 2026-12-01 12:43:29.770Z 시작, 12:43:33.671Z 완료 회수 | 1회차 PASS, exit0 |
| `pnpm build` | 2026-12-01 12:43:37.742Z 시작, 실행 약0.403초 | 1회차 PASS, exit0 |

실제 Node24.22.3은 engine24.22.2와 다른 경고가 있었고 기존 단일 bundle >500kB 경고도 남습니다. 타입·빌드 오류는 없습니다. 이 단계에서 서버 기동·HTTP·브라우저·DB 작업은 하지 않았으며 통합 smoke와 실제 사용자 로그인·Google·사진 수용의 성공으로 확대하지 않습니다.

후속 root 기동 신호를 받은 뒤43122 LISTEN 없음(exit1)을 먼저 회수하고 별도 명령 `pnpm dev --host 127.0.0.1 --port 43122 --strictPort`로 웹을 준비했습니다. sandbox listen EPERM 뒤 권한 승인 경로로 기동해 Vite8.3.8 ready99ms를 확인했습니다. exec session24728, 실제 node PID26168이며 2026-12-01T12:45:38Z `lsof`로 `127.0.0.1:43122` LISTEN과 현재 `frontend/` cwd를 확인했습니다. frontend의 HTTP·브라우저 요청은0이며 QA가 root 신호 후 통합 health/proxy 묶음을 실행합니다. 종료는 frontend 소유자가 담당합니다.

QA 인계상 2026-12-01T12:46:49Z 직접 API와 웹 프록시 경유 live/ready 총4요청이 모두 HTTP200으로 통과했습니다. 완료 신호 뒤 `lsof`로 PID26168·frontend cwd 소유를 재확인하고 권한 승인 경로에서 `kill -TERM 26168`만 실행했습니다(exit0). session24728 종료코드143(SIGTERM)을 회수했고 2026-12-01T12:47:29.028Z 포트43122 LISTEN 없음(exit1)을 확인했습니다. 다른 프로세스 조작·추가 HTTP·추가 검사0이며 실제 로그인·Google·사진·IntelliJ 사용자 수용은 미검증입니다.

기본 설정에서 환경 파일은 선택 사항입니다. 프록시 설정을 명시하는 경우 [예시](../.env.example)를 사용합니다. QA 값은 `.env.qa`에, 개발 및 기본 미리보기 값은 각각 `.env.development`, `.env.production`에 둘 수 있습니다. 브라우저는 현재 출처의 `/api/health/live`와 `/api/health/ready`를 호출합니다.

## 이후 단계 인계

상태 확인은 화면에서만 보관하며 페이지 이동 시 진행 중인 요청을 취소합니다. 계정별 데이터를 추가할 때 로그아웃 또는 계정 전환 시 이전 계정의 진행 중인 요청을 취소하고 계정 키에 연결된 상태 및 캐시를 삭제합니다. 배포 단계에서는 SPA 경로 fallback과 동일 출처 `/api` 리버스 프록시가 필요합니다.

## F06 이메일 로그인·세션

[로그인](http://127.0.0.1:43122/login)에서 기존 승인 계정의 이메일과 비밀번호를 입력합니다. 회원가입·비밀번호 복구·Google 로그인은 후속 기능입니다. 성공하면 홈으로 이동하며 메뉴에서 본인 계정 상태와 로그아웃을 이용합니다. 승인 대기·반려 계정은 `/account-status`에서 본인 상태 확인과 로그아웃만 제공합니다. 운영자는 비밀번호 인증만 완료한 상태이며 관리 업무에는 후속 MFA가 필요합니다.

웹은 동일 출처 `/api/auth/{session,login,logout}`를 사용합니다. 시작·창 복귀·다른 탭의 변경·만료 시각의 확인은 유휴시간을 늘리지 않는 `session`만 사용하며, 주기 polling이나 자동 heartbeat를 하지 않습니다. CSRF와 개인 상태는 메모리에만 보관합니다. 로그인 자격은 자동 재전송하지 않습니다. 로그아웃 네트워크 실패 시 이름·이메일을 숨기고 완료 미확인 및 직접 재시도를 안내합니다. 다른 탭에는 인증 값 없이 변경 신호만 전송합니다.

IntelliJ 개발 확인: 백엔드 `start:dev`와 웹 `dev` 실행 → 로그인 → 새로고침 후 메뉴의 본인 정보 유지 → 로그아웃 → 새로고침 후 익명 메뉴를 확인합니다. 자격정보를 명령·문서·스크린샷에 복사하지 않습니다. QA는 test 계정과 웹5174/API3001을 사용하며 개발 계정을 변경하지 않습니다.

F06 선택 검증(자동 재시도 없음):

```sh
pnpm typecheck
node --disable-warning=ExperimentalWarning --test tests/auth.test.ts tests/auth-ui.test.ts tests/ui.test.ts
pnpm build
```

합성 단위 검사는 자격 재전송 금지·이전 응답 무시·로그아웃 실패·SELF_ONLY·고정 오류/returnTo를 확인합니다. 실제 HTTP·Chrome·만료/탭 동기화·360/1440px와 사용자 IntelliJ 확인은 독립 QA/사용자 검증 기록을 기준으로 구분합니다.

## F07 로컬 회원가입·승인 대기

[회원가입](http://127.0.0.1:43122/signup)에서 **합성 정보만** 사용해 이메일·이름·비밀번호와 선택 부서를 입력합니다. 비밀번호는 유니코드 문자 기준15~128자이며 공백/붙여넣기를 허용합니다. 확인 입력은 서버로 보내지 않고 공백 부서는 생략합니다. 화면의 `local-signup-v1` 안내 버전을 제출하며 최종 법적 동의·이메일 소유 인증을 완료했다고 표시하지 않습니다.

가입201 응답을 확인한 경우에만 일시 메모리의 신청 접수 안내를 표시합니다. `/signup-complete` 직접 접근·새로고침은 실제 생성 성공을 보증하지 않는 일반 안내입니다. 가입만으로 로그인되지 않습니다. 별도로 로그인하면 기존 본인 상태 화면에서 승인 대기를 확인합니다. 로그인 중에는 신청 폼을 제공하지 않으며 현재 계정을 유지합니다. 409 또는 네트워크 응답 유실 시 자동 재신청하지 않고 로그인으로 상태를 확인할 수 있습니다.

IntelliJ 확인: API `start:dev`/웹 `dev` 실행 → 합성 정보로 회원가입 → 신청 완료 → 로그인 → 본인 승인 대기 → 로그아웃. 사용자 생성 dev 회원을 자동 삭제하지 않습니다. 메일/Google/승인 관리/복구 기능은 이번 범위가 아닙니다.

F07 선택 검증:

```sh
node --disable-warning=ExperimentalWarning --test tests/signup.test.ts tests/signup-ui.test.ts tests/auth-ui.test.ts tests/ui.test.ts
node --disable-warning=ExperimentalWarning --test --test-name-pattern='authentication transport' tests/auth.test.ts
pnpm typecheck
pnpm build
```

F06 중 전체 인증 묶음은 재실행하지 않습니다. 새 가입 transport가 재사용하는 공통 auth response 추출 영향과 로그인 화면의 신규 가입 링크·공통 Input/Feedback 영향만 선택 검증합니다. 실제 DB/Chrome 흐름과 제한 예산은 독립 QA 기록을 따릅니다.

## F17 운영자 추가 인증·복구

운영자는 비밀번호 로그인 후 `/security/mfa`에서 인증 앱 등록 또는 추가 인증을 진행합니다. 일반 회원 흐름은 유지합니다. 최초 등록은 현재 비밀번호 확인 → QR 또는 수동 키 등록 → 앱의 새 6자리 번호 확인 → 복구 코드 10개 일회 표시 순서입니다. 등록 키·QR·복구 코드를 채팅/로그/스크린샷으로 보내지 말고, 복구 코드는 본인만 접근하는 안전한 장소에 직접 보관하세요. 화면 이탈·새로고침 후 원문을 다시 조회할 수 없습니다.

매 로그인마다 MFA를 요구하며 중요 작업은 최근5분 비밀번호+새 번호 재인증을 요구합니다. 이미 추가 인증한 세션에 번호만 입력해 중요 작업 기한을 늘리는 흐름은 제공하지 않습니다. 새 기기 확정은 옛 기기·복구 코드·다른 세션을 무효화하며, 취소/확정 전에는 기존 기기를 유지합니다. 복구 코드 재발급은 기기를 유지하고 옛 복구 코드만 무효화합니다. MFA를 상시 끄는 옵션은 없습니다.

`/security/mfa/recover`는 현재 비밀번호와 미사용 복구 코드 또는 프로젝트 소유자가 신원 확인·오프라인 Tool에서 명시 승인한 grant를 받습니다. 복구는 최대10분 새 기기 등록만 허용하며 관리 권한이나 비밀번호 초기화를 제공하지 않습니다. 실제 dev 운영자의 복구 prepare/approve/reset은 에이전트가 실행하지 않습니다.

IntelliJ 사용자 확인: API `start:dev`/웹 `dev` → 본인 운영자 로그인 → 본인 인증 앱 등록 → 실제 TOTP 확인 → 새 복구 코드 안전한 장소에 직접 보관 → 로그아웃/재로그인 때 추가 인증 다시 요구되는지 확인. 실제 기기 seed/OTP/코드는 에이전트에게 전달하지 않습니다. 사용자 OS클립보드를 읽거나 바꾸는 QA 자동화를 하지 않습니다.

F17 검증은 `tests/mfa.test.ts`/`tests/mfa-ui.test.ts`와 mfa AuthState/response 추출·로그인/가입 영향 선택 범위, 최종 `pnpm typecheck`/`pnpm build`를 사용합니다. 실제 명령·회차/결과·서비스 인계는 [F17 frontend 검증](f17-verification.md)에 기록하며 과거 F06/F07 전체 성공 묶음은 반복하지 않습니다.
