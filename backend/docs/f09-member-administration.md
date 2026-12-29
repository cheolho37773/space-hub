# F09 회원 조회·정지·재활성화 backend 인계

기준: [PLAN-012 v1.0](../../docs/plans/PLAN-012-F09-member-administration.md), [F09 API 계약 v1.0](../../docs/contracts/F09-member-administration-api.md). 사용자 “PLAN-012 v1.0 F09 승인합니다.”(2026-11-19 15:43 KST) 전체 승인 뒤 `/root/backend_f08_resume`(GPT-6.1 Sol high)가 backend/**만 수정했다. 누적 독립 QA 원본은 QA 담당자가 작성할 `qa/reports/F09/runs.md`이며 아래 실제 실행을 재사용하고 중복 집계하지 않는다.

## 구현·파일·계약

- `src/modules/member-administration/`: strict 입력/리터럴 검색·scope cursor, 분리 throttle, 최소 DTO/검색·상세·이력·상태 변경 service/controller를 추가했다. 기존 F08 validators(사유/UUID/version/object), F17 Guard·actorInTransaction·MFA 잠금, AuthSecurity/세션 철회 경계를 재사용했다.
- `prisma/schema.prisma`와 새 `20261119070000_f09_member_administration/migration.sql`: User.statusVersion(기존/신규1), DB 생성 trigger, MemberStatusEvent와 FK RESTRICT/전이·버전·자기처리 금지 CHECK·회원/시각 index·user/nextVersion UNIQUE. 새 event는 runtime SELECT/INSERT만 가능하고 UPDATE/DELETE는 금지한다. 기존 MemberSecurityEvent enum/CHECK·migration·권한은 바꾸지 않았다. Prisma 생성물은 공식 generator로 갱신했다.
- `src/app.module.ts`, `src/common/http/{configure,error.filter}.ts`: 새 controller/provider, `/api/admin/members` 전체(파서/미등록 경로 포함)의 no-store·고정 오류를 연결했다. 기존 로그 스키마·로그인/세션 정책은 유지했다.
- `tests/f09.test.ts`, `scripts/f09-{migration-check,qa-fixture,qa-driver}.mjs`: 선택 단위·HTTP, 실제 새 migration/보존·권한, test 소유 합성 fixture와 실제 통합 검증. `scripts/f08-qa-fixture.mjs`의 기존 memory-cookie browser 허용 경로에 F09 prefix만 추가해 재사용했다. `package.json`에 `test:f09`/`qa:f09` 실행 진입점만 추가했다. 의존성 추가·lockfile 변경0이다.

### 상태·잠금·원자성

statusVersion은 authVersion과 별개인 공개 충돌 확인 값이다. DB trigger는 INSERT1만 허용하고, UPDATE 입력이 이전 version과 다르면 거절한 뒤 상태/역할이 바뀔 때만 old+1을 계산한다. 이름/부서·credential/MFA/authVersion 갱신만으로는 증가하지 않는다. F08 승인/반려 같은 기존 정상 상태 변경에도 증가하므로 오래된 F09 화면이 충돌한다.

상태 변경 transaction의 첫 잠금은 **`pg_advisory_xact_lock(193674,9)` → actor/대상 User ID 정렬 → 각 MFA 요소 → 각 Session ID 정렬**이다. 모든 잠금을 기다린 뒤 같은 transaction에서 actor 세션/authVersion/ACTIVE/SUPER_ADMIN·factorVersion/MFA·fresh5분을 다시 검사한다. F09 변경끼리 직렬화하고 본인/마지막 ACTIVE 운영자 보호·버전/상태 검사를 한 뒤 User 변경/새 event/모든 대상 세션 철회를 원자 commit한다. 감사 저장 실패는 전체 rollback이다. 자동 retry는 없다. [PostgreSQL18 transaction advisory lock](https://www.postgresql.org/docs/18/explicit-locking.html#ADVISORY-LOCKS)과 [Prisma7 매개변수 raw query](https://www.prisma.io/docs/orm/v7/prisma-client/using-raw-sql/raw-queries)를 확인했다.

재활성화 출처는 **최신 event가 SUSPENDED·ACTIVE→SUSPENDED이고 nextVersion이 현재 statusVersion과 일치**해야 한다. 단순히 과거 정지 event가 있다는 이유로 복원하지 않는다. 기존 SUSPENDED는 가짜 사유/이력을 만들지 않고 UNKNOWN/STATUS_ORIGIN_UNKNOWN으로 차단한다. 향후 F10의 정지 중 역할 변경은 version 연결과 advisory 순서를 후속 계약에서 조율해야 하며 이번에는 역할 변경 API를 구현하지 않았다.

### 검색·개인정보

검색 POST body만 q를 받고 Origin/CSRF를 검사한다. readonly Guard와 transaction 재검증 모두 idle을 연장하지 않는다. 이름/이메일/부서에 `ILIKE` 매개변수를 바인딩하고 `%`, `_`, 역슬래시를 escape해 리터럴로 검색한다. cursor에는 at/id와 actor·q·상태·역할 조건의 분리 목적 HMAC만 들어가며 검색어 원문을 저장하지 않는다. createdAt DESC/id DESC·기본20/최대50이다.

목록/상세는 계약의 최소 필드만 반환하며 사유는 권한 있는 운영자 status-history에만 반환한다. 정지/재활성화 사유는 F08의 trim/CRLF→LF·1~500 Unicode code point·LF 외 제어문자/잘못된 surrogate 거절·평문 경계를 재사용한다. 새 throttle은 `member-admin-search`60/`member-admin-status`100·각15분/운영자로 기존 quota와 분리했다. DB 장애는503으로 실패 안전이며 성공 후 카운터를 지우지 않는다.

예약 자동 취소·예약 영향 API/가짜0건 응답·Slack/메일 발송은 없다. 영향 확인/처리는 F33에서 연결한다. Q-19/22 회사 보존·처리 근거는 미정으로 유지한다.

## 실제 검증·누적 회차

cwd는 `/Users/jason/sourceCode/space-hub/backend`, 자동 retry0이다. 검증 전 fixture enum/statusVersion/실제 MFA·세션 조합·UUID 문자열 경계·잠금 순서·명령/cwd·기존 환경 권한 경계를 정적으로 확인했다. build에 타입 검사가 포함되므로 별도 typecheck를 반복하지 않았다. 성공한 F08/F17 전체 묶음과 F09 통과 검사를 재실행하지 않았다.

| 범위 | 회차 | 실제 명령·결과 |
| --- | --- | --- |
| Prisma client 생성 | 1/3 | `node scripts/db.mjs generate dev` PASS. schema 생성만, dev DB 접속/변경0 |
| F09 통합 build/타입 | 1/3 | `node scripts/backend.mjs build` PASS |
| F09 선택 단위/HTTP 모의 | 1/3 | `node scripts/backend.mjs test dist/tests/f09.test.js` PASS4/4. 검색/cursor/사유, advisory 우선·정렬 잠금/fresh/OCC/본인·마지막 운영자/미상 출처, 감사 fault rollback, throttle 목적/DB실패안전, 새 namespace parser/auth/unmatched no-store·고정 로그 |
| test 새 migration/보존/권한 | 1/3 | `node scripts/f09-migration-check.mjs test` **PASS 2026-11-19T06:52:39.510Z**. 기존 자료/심사/credential/MFA/session/bootstrap/F01/F02/기존grants·MemberSecurityEvent CHECK 보존, 기존version1·가짜event0·위조INSERT/UPDATE 거절·이름갱신불변/상태역할증가·runtime append-only 권한·자체 probe rollback/cleanup |
| dev 새 migration/기존 보존·초기 version/권한 | 1/3 | `node scripts/f09-migration-check.mjs dev` **PASS 2026-11-19T07:26:00.208Z**. 사전 읽기에서 pending이 새 F09 하나·기존 상태이력 schema 없음·미완료 migration0 확인. 기존 사용자/심사/credential/MFA/session/bootstrap/F01/F02/기존grants·CHECK 보존·statusVersion 초기1·가짜event0·runtime SELECT/INSERT만 허용 확인. dev 합성 probe/운영자 변경0 |
| 실제 HTTP/DB 통합·F08 영향 경계 | 1/3 | `node scripts/f09-qa-driver.mjs smoke test` **PASS 2026-11-19T06:56:28.888Z**. 아래 실제 범위·합성 cleanup/기존 baseline 보존 |
| 로그 경계 | 1/3 | backend API log JSON의 허용7필드와 route의 실제 UUID/검색값 비노출 확인 PASS55요청. 본문/쿠키/사유/프로필 원문 출력0 |
| 문서/스크립트 정적 검사 | 1/3 | 새 mjs `node --check`, local 링크·표/fence·공백 확인 PASS. 제품 검사를 대신하는 증거로 쓰지 않음 |

실제 HTTP 통과 범위:

- 실제 PostgreSQL `%`/`_`/역슬래시 리터럴·대소문자 무시 검색, 최소 목록 DTO, HMAC cursor 다음 페이지 중복0/필터 변경400, 일반 회원 관리 거절·잘못된 Origin/CSRF403.
- 본인 정지/가입대기 전이/기존 미상 정지 복원409, 상세 UNKNOWN·이력 originKnown=false, 빈 사유400·500 Unicode code point 사유 보존과 이력 pagination·처리자 최소 id/name.
- 일반 회원 ACTIVE1→SUSPENDED2→ACTIVE3, 정지 후 옛 세션401/신규 로그인403, 재활성화 후 옛 세션도401/새 로그인200. 비밀번호·기존 credential/심사 identity digest 보존.
- 동일 회원/version의 동시 정지 정확1건200/1건409·version 한 단계·event1개만. stale version409.
- 다른 SUPER_ADMIN 정지/재활성화에서 credential/MFA/factor·복구 코드 보존, 기존 세션 철회·새 로그인 후 MFA 다시 필요. 별도 MFA 완료 운영자2명의 상호 동시 정지에서 정확1성공/늦은 actor401·403, 자기 합성 운영자 중 정확1ACTIVE/1SUSPENDED 유지.
- 기존 F08 전체 재실행 대신 영향받은 경계만 확인: 공통 pending helper로 생성→기존 F08 승인→새 User.statusVersion2 확인, 예전 F09 expectedVersion1은409. 기존 Review/version/cleanup은 보존.

모의와 미검증: 정확한 마지막 운영자 count1 보호·감사 저장 fault/전체 rollback·throttle DB 장애는 선택 unit 증거다. 실제 상호 정지는 자체 합성 운영자2명으로 확인했으며 기존 실제 운영자를 변경해 전체 DB를 운영자1명으로 만든 검증은 하지 않았다. 실제 lock-wait fresh/권한 철회·DB outage/감사 장애 주입·throttle 전량/동시 한도 등은 개발 검증만으로 완료를 주장하지 않고 독립 QA 원본의 실제/모의·미검증 구분을 따른다.

독립 QA 인계: root/QA에게 HTTP1차 PASS·Chrome EDGES1차 PASS·REAL3차 PASS(2026-11-19T07:24:52Z)와 자체 cleanup/기존 baseline 보존·프로필 삭제·요청 종료를 인계받았다. REAL1/2차는 보호 페이지에서 정상 로그인 redirect 뒤 QA navigate가 원래 URL을 기다려 timeout한 하네스 기대/라벨 문제였으며 제품 source 수정0이다. 누적3차를 최초1회로 다시 계산하지 않는다. 상세 원본은 QA 담당자의 `qa/reports/F09/runs.md`로 통합하며 backend가 QA 회차를 별도 실행하지 않았다.

실행 출력 원본은 비추적 `backend/.cache/F09/{generate-1,build-1,unit-1,migration-test-1,migration-dev-1,http-1}.log`와 `verification.json`에 최소 필드로 기록한다. backend 실패/수정 재검증0이다.

## QA API·환경·책임

**QA API `http://127.0.0.1:3001` 종료 완료**. 실행 당시 PID3946, exec세션97391, cwd backend, 명령 `node scripts/backend.mjs start test`, 로그 `backend/.cache/F09/api-test.log`(0600)였다. 시작 전 listener 없음·실행 후 cwd/ready200·실제 통합 통과를 확인했다. QA가 합성 cleanup/기존 baseline 보존·Chrome/프로필 삭제·요청 종료·추가 API 필요 없음을 확인하고 root가 종료를 요청한 뒤, backend가 PID3946 명령 backend/dist/src/main.js·cwd backend를 재확인하고 SIGTERM으로 자기 API만 종료했다. `lsof -nP -iTCP:3001 -sTCP:LISTEN`에서 listener 없음과 exec세션 종료를 확인했다. wrapper exit1은 직접 자식에 보낸 SIGTERM을 wrapper가 신호 종료로 반환한 것으로 검증 실패/재실행이 아니다. QA웹5174 종료는 frontend 소유다.

개발/QA 검증은 test15433/space_hub_test·기존 named volume만 사용했다. 독립 QA 통과 후 root 요청으로 dev15432에 새 F09 migration을1회 적용했다. 전후 기존 자료는 메모리에서만 비교하고 개인정보/비밀 원문을 stdout·파일에 저장하지 않았다. dev 분기의 `transitionProbe: NOT_RUN_DEV`는 실제 dev 전이 검증이 아니며 합성 계정/사유를 생성하지 않았다. 기존 SUSPENDED에 가짜 event를 만들지 않았다. 실제 dev 운영자 state/role/MFA/credential·bootstrap 재실행·사용자3000/5173/9229 조작0, 신규 비밀/환경 변수·외부 전송·의존성 설치·Git stage/commit/push·별도 사용량 수집0이다.

## 합성 fixture·직렬 QA 인계

`scripts/f09-qa-fixture.mjs`의 `createMemberAdminFixture()`/`createMemberAdminBrowser()`를 재사용한다. 기존 test app/migrator loader·F01/F02 identity와 F17 합성 소유권을 유지한다. 자기 fixture만 직렬 실행하고 다른 fixture/기존 자료와 baseline이 겹치지 않게 한다. HTTP body·cookie/CSRF·MFA seed/OTP·개인정보를 stdout/스크린샷/HAR/콘솔/문서에 복사하지 않는다.

- `fixture.create({ role?, status?, name?, department? })`: test에서만 새 무작위 이메일·임의 합성 비밀번호로 소유 계정을 만든다. 기본 MEMBER/ACTIVE, SUPER_ADMIN이면 별도 실제 test MFA 등록을 완료한 뒤 사용한다. PENDING/REJECTED 직접 생성은 F09 전이 거절의 사전조건이며 F07 공개 가입 증거로 쓰지 않는다.
- `fixture.otp(seed, offset=0)`: 자기 seed만 사용, offset -1/0/1. enrollment confirm이 current step을 소비했다면 새 로그인 verify/reauth에는 새 허용 step을 계획한다. 개인 앱/클립보드·실제 운영자 MFA는 접근하지 않는다.
- `fixture.inspect(user)`: 자기 status/role/statusVersion·비밀번호 원문 일치 boolean과 자기 상태 event만 반환한다. synthetic reason 포함 반환 객체 전체를 출력하지 않는다.
- `fixture.identityDigest(user)`: 자기 credential/MFA/recovery/기존 심사 이력의 메모리 hash 비교용 값이다. 로그인/MFA 자체가 factor 사용시각/step을 바꾸므로 상태 전이 전후, 새 verify 이전에 비교한다.
- `fixture.ageFresh(user, seconds=300)`: 자기 유효 MFA 세션의 확인 시각만 테스트 사전조건으로 조절한다. 잠금 대기 후 경계를 검증하려면299초 등 실제 서버 시각을 고려한다.
- `fixture.holdUser(user,{ status?,role? })`: 자기 User에 한정한 별도 test transaction 잠금/선택 변경, 반환한 `release(commit=true)`를 반드시 호출한다. F09 고정 advisory는 `(193674,9)`이며 사용자/다른 fixture 행을 잠그거나 변경하지 않는다. 실제 운영자/전체 데이터 변경은 이 helper로 승인되지 않는다.
- `await fixture.close()`: 자기 MemberStatusEvent부터 제거하고 기존 F17 소유 cleanup을 실행해 기존 사용자/credential/MFA/session/bootstrap baseline과 새 상태 이력 baseline을 대조한다. 실제 기존 회원/이력·다른 fixture·전체 카운터는 삭제하지 않는다. browser/요청 종료 후 close한다.
- browser는 기존 memory-cookie/CSRF browser를 재사용하며 `/api/admin/members`와 기존 auth/F08 경계만 허용한다. `request(path,method?,body?,headers?)`, `auth(path,...)`, `snapshot()`은 메모리 전용이다. 실제 서버 cookie metadata는 host127.0.0.1·path`/api`다. CDP 주입에서도 path를 명시하고 쿠키1개인지 원문 없는 metadata로 확인한다. logout은 UI의 user=null만 기다리지 않고 실제204 응답/익명 session·cookie0 이후 다른 계정 login/form을 진행한다.

QA는 현재 준비된 API와 자신의 폴더만 사용하고 backend source/로그/설정·서비스·migration을 실행하거나 수정하지 않는다. 개발 성공 검사를 반복하지 않고 독립 경계·경합·Chrome의 추가 가치를 검증한다. 동일 범위 최초 포함 최대3회·성공 종료·초과 사용자 승인 규칙을 유지한다.

## 남은 범위·사용자 수동 확인

frontend/독립 QA와 test/dev migration 결과를 인계했다. 사용자 IntelliJ 본인 운영자 MFA+가상 일반 회원 정지/재활성화, root 사용량 종료/통합 판정이 남았다. test Chrome/CLI 통과로 사용자 IntelliJ 확인 완료를 주장하지 않는다.

1. 기존 [backend IntelliJ 안내](backend-development.md#intellij-실제-rundebug-확인)·[frontend 실행 안내](../../frontend/docs/local-development.md#intellij에서-실행)에 따라 본인의 Run을 사용한다. backend package.json의 `start:dev`(cwd backend), frontend package.json의 `dev`(cwd frontend)를 실행한다. 터미널 대응 명령은 각 폴더에서 `pnpm start:dev`, `pnpm dev`다. 이미 실행 중이면 동일 포트에 새 Run을 겹치지 않고, 최신 기능 반영이 필요할 때만 본인이 자기 Run을 재시작한다. 환경 파일 비밀을 IDE에 복사하지 않는다.
2. 일반 브라우저 `http://127.0.0.1:5173`에서 본인 운영자로 로그인해 개인 MFA를 직접 완료하고 ‘회원 관리’ 또는 `/admin/members`를 연다. 실제 운영자 계정 자체를 정지하지 않는다.
3. 별도 시크릿 창에서 가상 이름/부서·합성 이메일로 만든 ACTIVE 일반 회원을 로그인한다. 새 PENDING 계정이면 기존 F08 ‘가입 신청 심사’에서 합성 회원만 승인한 뒤 신청자가 다시 로그인한다. 기존 개인정보/실제 직원을 검증용으로 사용하지 않는다.
4. 운영자 창에서 그 합성 일반 회원을 검색하고 상세의 상태/version을 확인한다. 정지 사유를 입력해 확인 후 정지한다. 최근5분 MFA 재인증을 요구하면 본인이 완료하고 대상을 다시 선택해 직접 결정한다.
5. 회원 창에서 기존 세션이 차단되는지 확인하고 같은 이메일/비밀번호의 신규 로그인도 거절되는지 확인한다. 운영자 상세/이력에서 정지·사유를 확인한다. 예약 자동 취소/영향0건으로 해석하지 않고 F33 연결 안내를 확인한다.
6. 운영자 창에서 합성 재활성화 사유를 입력해 재활성화한다. 회원의 옛 세션은 계속 무효이며 새 로그인부터 ACTIVE 이용이 가능하고, 이름/이메일/비밀번호는 그대로인지 확인한다. 상태 이력에 정지/재활성화2건과 증가한 version을 확인한다.

확인 시점·고정 오류 코드·각 단계 성공 여부만 보고하면 된다. 비밀번호/OTP/쿠키·실제 개인정보/민감 화면을 에이전트에게 전달하지 않는다. 사용자 dev 생성 자료/심사·상태 이력은 자동 삭제하지 않는다. Run/Debug 확인이 필요하면 기존 start:debug/9229 안내를 본인이 수행하고 자기가 시작한 Run만 종료한다.
