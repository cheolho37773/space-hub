# F06 직접 로그인·서버 세션

원본: [PLAN-007](../../docs/plans/PLAN-007-F06-direct-auth-sessions.md), [API 계약 v1.0](../../docs/contracts/F06-auth-api.md).

## 실행과 설정

`pnpm auth:prepare -- test` / `pnpm auth:prepare -- dev`는 각각 `.env.auth.test` / `.env.auth.dev`를 새 무작위32byte secret으로0600 생성한다. 기존 파일은 검증만 하고 덮어쓰지 않는다. 다른 target과 같은 secret·대상 불일치·상속 충돌·symlink·권한 오류는 거절한다. 예시는 `.env.auth.example`이다. 앱 설정 loader는 F05 bootstrap/migration secret을 읽지 않는다. `.env.auth.*`는 Git/Docker 제외다.

API 시작 시 기존 `pnpm start:test`, IntelliJ `pnpm start:dev` / `start:debug`가 앱 target에 맞는 auth 파일을 추가로 읽는다. auth 파일 생성이나 DB migration 이후 사용자 dev 프로세스 재시작은 사용자가 직접 한다. loopback/포트/프록시 규칙은 유지한다. 이 구현은 HTTP `127.0.0.1` 두 Origin만 허용한다. 운영 HTTPS·Secure·신뢰 프록시 설정을 검증한 구현은 별도 배포 범위다.

2026-11-18 독립 QA PASS 뒤 dev migration/auth 준비·F05 보존·환경 분리·최소권한 확인을 완료했다. 실행/회차는 [backend 검증 인계](f06-verification.md)에 기록했다. QA API3001은 소유자가 종료했고 dev API는 자동 시작하지 않았다. IntelliJ에서 위 dev 명령과 기존 frontend dev를 실행한 뒤 기존 `backend/.env.bootstrap.dev`의 dev 자격으로 로그인→새로고침→로그아웃 수동 확인이 남아 있다. bootstrap 초기화 CLI는 다시 실행하지 않는다.

## 구현 경계

- PostgreSQL session 원문은32byte cookie만, DB에는 SHA-256 hash만 저장한다. 일반/운영자 모두8시간 절대·30분 유휴 만료다. `session` 읽기는 유휴 갱신 없음, `me`/SessionGuard의 명시 요청만 갱신한다.
- 세션/사용자 행을 잠근 검증·touch·logout과 로그인 발급·현재 cookie 회전을 트랜잭션으로 처리한다. authVersion trigger는 상태/역할/이메일과 credential 생성·변경·삭제를 반영한다. 업무 쓰기 권한은 향후 업무 트랜잭션에서도 재확인해야 한다.
- SessionGuard / ActiveMemberGuard / AdminMfaGuard는 별도다. PENDING/REJECTED는 SELF_ONLY, SUSPENDED/WITHDRAWN은 신규/기존 사용을 차단한다. **F06 AdminMfaGuard는 언제나 MFA_REQUIRED**로 차단하고 F17 구현 전 MFA를 발급하지 않는다.
- 익명 CSRF는 서명·15분 만료·cookie/header 일치, 인증 CSRF는 target/세션 hash 바인딩 HMAC이다. Origin은 정확 비교한다. Cookie는 target 분리·HttpOnly·SameSite=Lax·Path=/api·Domain 미지정이다.
- 고정15분 창 이메일5/IP100회를 PostgreSQL에 예약한다. HMAC 가명 키·일정 잠금 순서·bounded 만료 창 정리를 사용한다. 성공 시 이메일만 초기화한다. DB 실패 시503이며 메모리 fallback은 없다. trust proxy=false이므로 로컬 프록시 IP는 loopback으로 합쳐지는 한계가 있다.
- 모든 auth 경로 응답은 parser/미등록 경로 오류를 포함해 no-store다. 고정 오류/기존 safe request log를 유지한다. 세션/CSRF/자격/PHC/원문 DB 예외는 로그하지 않는다.

## QA 인계와 test 전용 fixture

코드 빌드 후 `pnpm test:f06`는 F06 단위·HTTP 보안 경계를 검증한다. 기존 HTTP 회귀는 `node scripts/backend.mjs test dist/tests/http.test.js`다. 자동 retry는0이다. 실제 실행/누적 회차는 인계와 [QA 원본](../../qa/reports/F06/runs.md)을 따른다.

`node scripts/f06-qa-driver.mjs snapshot test`는 소유권·F01/F02/완료 표식을 확인한다. `smoke test`는 준비된 API3001에서 기존 test 운영자 로그인/me/logout·합성 회원 rotation/hash-only/상태 복원 철회/idle 만료/SELF_ONLY를 검증한다. stdout은 안전한 boolean 결과만 출력한다. 자격·cookie·CSRF는 메모리에만 둔다. 기존 F05의60분 창은 초기화용으로 로그인 credential을 만료시키지 않는다. bootstrap 재실행/비밀번호 재설정은 없다.

독립 QA는 `scripts/f06-qa-fixture.mjs`의 `readTestLogin()`와 `createTestFixture()`를 동적 import할 수 있다. `readTestLogin()`은0600 test 파일의 target/email/password 로그인 필드만 읽고 반환값을 출력하지 않는다. fixture는 migrator로 test DB/컨테이너 소유권을 먼저 확인한다. `create({status,role})`, `change(id,{status,role,email,credential})`, `expire(id,'idle'|'absolute')`, `revoke(id)`, `sessions(id)`, `tokenStoredAsHash(id,token)`, `snapshot()`, `close()`를 제공한다. 식별자 변경은 `f06.*@space-hub.invalid`에 한정한다. `sessions`는 원문/hash 없이 시각/버전/길이만 반환한다.

fixture 변경·정리는 해당 인스턴스가 생성한 합성 ID만 허용한다. `close()`는 합성 session/credential/event/user만 삭제하며 초기 운영자·완료 표식은 보존한다. throttle 만료 창은 서비스의 bounded 정리를 따르고 QA에서 전체 카운터를 지우지 않는다. fixture·HTTP 요청 결과·credential 객체 전체를 stdout/assertion report에 출력하지 않는다. 브라우저/HAR에는 credential/cookie/header를 저장하지 않는다.

독립 QA 지원 메서드: `nearAbsolute(id)`는 소유 합성 회원의 철회되지 않은 세션만 lastSeen=현재, idle=2초 후, absolute=5초 후로 조정하고 시각만 반환한다. `me`의 절대 상한과 만료 경합을 실제 DB에서 검증할 때 사용하며 런타임 정책/옵션을 바꾸지 않는다. `ipBudget()`는 현재15분 창의 loopback IP count/remaining/resetAt만 반환한다. `runtimePrivileges()`는 별도 test app 연결로 bootstrap/metadata/schema 최소권한과 신규 session/throttle 권한을 boolean으로 읽기 검증한다. HMAC 키·secret·session 원문/hash는 반환하지 않는다. API 재시작 지속성 검증은 QA가 메모리에 유효 세션을 준비한 시점에 backend 소유자와 협의해3001 소유 PID만 재시작한다.
