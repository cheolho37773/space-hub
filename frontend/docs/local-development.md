# 프런트엔드 로컬 실행

Node.js 24.22.2와 pnpm 10.34.9를 사용합니다. `frontend/`에서 아래 명령을 실행합니다.

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm build
```

## IntelliJ에서 실행

1. [로컬 PostgreSQL 실행 안내](../../backend/docs/local-database.md)와 [F02 백엔드 로컬 실행 안내](../../backend/docs/backend-development.md)에 따라 개발 DB와 백엔드를 준비합니다.
2. IntelliJ로 저장소를 열고 Node.js 및 pnpm 경로를 설정합니다. npm Run Configuration의 package.json은 실행할 역할의 파일, working directory는 해당 파일이 있는 폴더를 선택합니다.
3. `backend/package.json`의 `start:dev`를 실행합니다. 웹은 별도 구성을 만들어 `frontend/package.json`의 `dev`를 실행합니다.
4. 브라우저에서 [홈](http://127.0.0.1:5173/)을 열고 **서비스 상태**로 이동합니다. API 서버 **연결됨**, 데이터베이스 **준비 완료**, 마지막 확인 시각을 확인합니다. **다시 확인**을 선택하면 새 상태를 조회합니다. [서비스 상태 주소](http://127.0.0.1:5173/status)를 직접 열거나 새로고침해도 같은 화면을 확인할 수 있습니다.

## QA와 빌드 미리보기

| 명령 (frontend/) | 웹 | API 프록시 |
| --- | --- | --- |
| `pnpm dev` 또는 `pnpm preview` | `127.0.0.1:5173` | `127.0.0.1:3000` |
| `pnpm dev:qa` 또는 `pnpm preview:qa` | `127.0.0.1:5174` | `127.0.0.1:3001` |

`preview` 계열은 `pnpm build` 후 실행합니다. 둘 중 같은 포트를 쓰는 명령은 한 번에 하나 실행합니다. 이미 포트를 사용 중이면 서버가 오류를 표시합니다. QA API는 백엔드의 `start:test`를 사용합니다.

기본 설정에서 환경 파일은 선택 사항입니다. 프록시 설정을 명시하는 경우 [예시](../.env.example)를 사용합니다. QA 값은 `.env.qa`에, 개발 및 기본 미리보기 값은 각각 `.env.development`, `.env.production`에 둘 수 있습니다. 브라우저는 현재 출처의 `/api/health/live`와 `/api/health/ready`를 호출합니다.

## 이후 단계 인계

상태 확인은 화면에서만 보관하며 페이지 이동 시 진행 중인 요청을 취소합니다. 계정별 데이터를 추가할 때 로그아웃 또는 계정 전환 시 이전 계정의 진행 중인 요청을 취소하고 계정 키에 연결된 상태 및 캐시를 삭제합니다. 배포 단계에서는 SPA 경로 fallback과 동일 출처 `/api` 리버스 프록시가 필요합니다.

## F06 이메일 로그인·세션

[로그인](http://127.0.0.1:5173/login)에서 기존 승인 계정의 이메일과 비밀번호를 입력합니다. 회원가입·비밀번호 복구·Google 로그인은 후속 기능입니다. 성공하면 홈으로 이동하며 메뉴에서 본인 계정 상태와 로그아웃을 이용합니다. 승인 대기·반려 계정은 `/account-status`에서 본인 상태 확인과 로그아웃만 제공합니다. 운영자는 비밀번호 인증만 완료한 상태이며 관리 업무에는 후속 MFA가 필요합니다.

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

[회원가입](http://127.0.0.1:5173/signup)에서 **합성 정보만** 사용해 이메일·이름·비밀번호와 선택 부서를 입력합니다. 비밀번호는 유니코드 문자 기준15~128자이며 공백/붙여넣기를 허용합니다. 확인 입력은 서버로 보내지 않고 공백 부서는 생략합니다. 화면의 `local-signup-v1` 안내 버전을 제출하며 최종 법적 동의·이메일 소유 인증을 완료했다고 표시하지 않습니다.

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
