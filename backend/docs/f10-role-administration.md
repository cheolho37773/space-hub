# F10 운영자 권한 지정·회수 backend 인계

기준: [PLAN-013 v1.0](../../docs/plans/PLAN-013-F10-role-administration.md), [F10 API 계약 v1.0](../../docs/contracts/F10-role-administration-api.md). 사용자 “PLAN-013 v1.0 F10 승인합니다”(2026-11-19 17:33 KST) 전체 승인 뒤 `/root/backend_f08_resume`(GPT-6.1 Sol high)가 backend/**만 수정했다. 독립 QA 누적 원본은 QA가 작성할 `qa/reports/F10/runs.md`이며 아래 개발 실행을 재사용하고 중복 집계하지 않는다.

## 구현·파일·동작

- `prisma/schema.prisma`·새 `20261119090000_f10_member_roles/migration.sql`: MemberRoleEvent(id/userId/actorId/action/previousRole/nextRole/memberStatusAtChange/두 version/reason/시각/requestId), FK RESTRICT·올바른 MEMBER↔SUPER_ADMIN/ACTIVE/version+1/actor≠subject/사유 CHECK·회원/시각/id index·user/nextVersion UNIQUE. runtime SELECT/INSERT만 허용한다. 기존 User/statusVersion/authVersion trigger·모든 심사/상태/보안 CHECK·권한·migration은 변경하지 않았다. 기존 역할에 가짜 event를 만들지 않는다. Prisma 생성물만 공식 generator로 갱신했다.
- `src/modules/member-administration/member-role-{policy,controller,service}.ts`: strict 역할/사유 입력, `GET :id/role-history`·`POST :id/role`, 운영자 지정/회수·별도 페이지 이력. MemberDetail에 `allowedRoleChanges`/`roleRestrictionCode`만 추가하고 기존 최소 목록은 유지했다.
- `member-admin-lock.ts`: 검증된 F09 잠금 순서를 공통 helper로 옮겼다. 상태/역할 변경 모두 **동일 advisory `(193674,9)` → actor/subject User ID 정렬 → MFA 요소 → 각 Session ID 정렬**로 잠근다. 기존 actor/member/detail transaction 경계는 role service가 재사용하도록 내부 공개 메서드로 사용하며 HTTP 노출 경로는 controller만 정의한다. 무관한 인증/조회 구조는 재작성하지 않았다.
- `member-admin-throttle.service.ts`: 기존 원자 DB counter 알고리즘을 유지하고 역할 목적 `member-admin-role`100/운영자/15분만 추가했다. 기존 search60/status100/login/MFA quota는 유지했다. `app.module.ts`와 고정 `error.filter.ts`에 provider/controller·새 오류만 연결했다. no-store/고정 로그는 기존 `/api/admin/members` 경계를 그대로 사용한다.
- `tests/f10.test.ts`·영향 F09 test mock1곳, `scripts/f10-{migration-check,qa-fixture,qa-driver}.mjs`, 기존 F09 fixture 옵션/소유 cleanup을 확장했다. package의 `test:f10`/`qa:f10` 진입점만 추가했으며 새 dependency/lockfile/환경 변수는 없다.

### 전이·권한·MFA

다른 ACTIVE 회원만 현재와 다른 두 역할로 변경한다. 본인/비활성·동일 역할·stale version·마지막 ACTIVE/SUPER_ADMIN 보호를 검사하고, 지정은 `PasswordCredential.count({userId})`로 현재 직접 로그인 credential의 **존재만** 확인한다. production API는 비밀번호 hash를 읽거나 DTO/로그로 반환하지 않는다. credential이 없으면 ADMIN_LOGIN_METHOD_UNSUPPORTED로 차단하고 비밀번호를 생성하지 않는다.

Guard 이후에도 business transaction의 잠금 대기 뒤 actor 최신 ACTIVE/SUPER_ADMIN·세션/authVersion·factor/MFA·fresh5분을 재검사한다. User.role 변경→기존 DB trigger의 statusVersion/authVersion 증가→역할 event→대상 모든 세션 철회가 원자 commit되며 감사 실패는 전체 rollback이다. status/credential/MFA 요소·복구 코드는 변경하지 않는다. 자동 retry0이다.

새 운영자는 모든 옛 일반 세션이 무효화되고 새 로그인부터 F17 등록/검증을 요구한다. 미완료 관리403, F17 완료 뒤 관리 가능하다. 회수 후 옛 운영자 세션도 무효화되고 새 일반 로그인은 관리403이다. 기존 factor를 지우지 않으며 재지정 후 새 로그인에서는 기존 factor를 다시 검증해야 한다. SUSPENDED 대상 역할 변경을 거절하므로 F09 최신 정지 event와 statusVersion의 출처 증명을 깨뜨리지 않는다.

회사 전체 두 역할만 유지한다. BUILDING_ADMIN/건물 선택/담당 관계·예외 열람 권한·민감 정보 API·새 운영자 자격 초기화·예약/Slack/메일은 만들지 않았다. Q-19/22 보존·처리 근거는 미정이며 이번 구현으로 확정하지 않는다.

## 실행·실패 원인·누적 회차

cwd는 `/Users/jason/sourceCode/space-hub/backend`, 자동 retry0이다. 실제 package/scripts·DB/fixture 컬럼·정렬 잠금·UUID/requestId 기본타입·native 호출·Origin/CSRF/cookie path와 역할/MFA 조합을 정적으로 대조했다. 아래 첫 build의 **반환 객체 literal widening**, 첫 unit의 **조회 id를 무시한 mock**은 사전 점검에서 놓쳐 실행에서 발견했고 최소 수정했다. 성공 항목은 반복하지 않았다.

| 순서·범위 | 누적 회차 | 실제 명령·결과·수정 근거 |
| --- | --- | --- |
| Prisma client 생성 | 1/3 | `node scripts/db.mjs generate dev` PASS. schema 생성만, dev DB 접속/변경0 |
| build/타입 첫 실행 | 1/3 | `node scripts/backend.mjs build` FAIL TS2322: 검증한 role을 반환한 객체의 role 속성이 string으로 넓어져 Prisma enum 경계와 불일치 |
| role 입력 타입 최소 수정 뒤 build | 2/3 | `memberRoleInput` 반환형의 role을 MEMBER/SUPER_ADMIN union으로 명시한 뒤 같은 build PASS. 검증/정책/런타임 동작 변경0 |
| F10 새 선택 unit/HTTP | 1/3 | `node scripts/backend.mjs test dist/tests/f10.test.js` 3PASS/tx1FAIL. 자기 id 조회에도 mock이 subject row를 반환해 본인 차단 기대를 잘못 구성함 |
| F09 공통 lock/상세·throttle 영향만 | 1/3 | `node scripts/backend.mjs test --test-name-pattern='F09 status transactions\|F09 search/status throttles' dist/tests/f09.test.js` PASS2/2. F09/F17 전체 묶음 재실행0 |
| test 새 migration/보존/권한 | 1/3 | `node scripts/f10-migration-check.mjs test` **PASS 2026-11-19T08:41:06.195Z**. 기존 User role/status/두 version·credential/MFA/session/심사·상태이력/CHECK/grants/F01/F02/bootstrap 보존, 가짜event0·새 SELECT/INSERT만·전이/ACTIVE/version/사유CHECK·UPDATE/DELETE 거절·소유 probe rollback/cleanup |
| dev 새 migration/기존 보존·권한 | 1/3 | `node scripts/f10-migration-check.mjs dev` **PASS 2026-11-19T09:04:32.333Z**. 사전 읽기에서 pending은 새 F10 하나·기존 역할 schema 없음·미완료 migration0 확인. 기존 User 상태/역할/두 version·credential/MFA/session·모든 심사/상태/보안 이력·grants/CHECK/F01/F02/bootstrap 보존, 가짜roleevent0·새 SELECT/INSERT만 허용. dev 합성 probe/초기 운영자 변경0 |
| mock 조회 의미 수정 반영 build | 3/3 | mock `findUnique`가 요청 id에 맞는 actor/subject를 반환하도록 한 곳 수정한 뒤 build PASS. 제품 source 수정0. build는 총3회 사용했으며 추가 build 전에 별도 사용자 승인이 필요함 |
| 실패한 tx unit만 재검증 | 해당 범위2/3 | `node scripts/backend.mjs test --test-name-pattern='F10 role transaction shares' dist/tests/f10.test.js` PASS1/1. 이미 통과한 다른3항목/F09 영향/migration 재실행0 |
| 실제 HTTP/DB | 1/3 | `node scripts/f10-qa-driver.mjs smoke test` **PASS 2026-11-19T08:45:10.124Z**. 아래 실제 범위/소유 cleanup·기존 baseline 보존 |
| 로그·문서·스크립트 정적 확인 | 1/3 | 새 mjs `node --check`, API 고정 JSON 허용 필드·실제 id/q 비노출, local 링크·표/fence·공백 확인 PASS. 실제 제품 검증 대체0 |

첫4개 F10 unit 중 정책/사유·credential 존재 query, 별도 rolequota/DB실패안전, 실제 Nest parser/auth no-store/고정 로그는1차 PASS다. role transaction의 advisory 첫 잠금·정렬/MFA/Session·대기 후 fresh/권한 재검사·본인/마지막 운영자·credential/버전·감사 fault rollback·세션 철회는2차 PASS다. 최초 실패를 없애거나 새 테스트 이름으로 회차를 초기화하지 않는다.

검증된 예방안: 경계 validator가 union 값을 객체 속성으로 반환할 때도 반환형을 명시해 literal widening을 확인한다. 조회 mock은 actor/subject id를 구분하고 실제 ORM처럼 조회 시점 snapshot을 반환해야 보호 조건을 검증할 수 있다. 이번 mock 수정은 제품 차단 조건을 약화하지 않았다. 공통 교훈 반영은 root가 맡는다.

### 실제 HTTP 통과 범위

- 상세 역할 가능 목록·기존 role history 빈 목록, 자기/비활성/credential 없는 대상 거절. BUILDING_ADMIN/추가 buildingIds/query·CSRF·일반 관리 접근 차단.
- ACTIVE MEMBER1→SUPER_ADMIN2, plain/CRLF 정규화500 Unicode code point 사유/event, 기존 status/credential 보존. 옛 일반 세션401·새 로그인 MFA NONE/미검증 관리403→실제 test F17 등록/확인 후 관리200.
- SUPER_ADMIN2→MEMBER3에서 기존 factor/recovery/credential/심사 identity digest 보존, 모든 옛 일반/운영자 cookie401, 새 MEMBER 로그인 MFA 불필요·관리403.
- 재지정 MEMBER3→SUPER_ADMIN4에서 기존 요소 보존, 새 로그인 ACTIVE factor/미검증→기존 요소 TOTP 검증 뒤 관리200. 자동 MFA 등록/인증0.
- 역할 history actor id/name만·500자 사유 보존·페이지 정렬/중복0·다른 actor/subject cursor400, 같은 역할/stale409·새 event 추가0.
- 동일 회원/version 동시 지정 정확1건200/1건409/event1개. F09 정지와 role 지정 동시성 정확1승자/1충돌, SUSPENDED에서 role409 후 statusVersion/정지 출처 F09 유지·재활성화 원래 역할 보존.
- MFA 운영자2명 상호 동시 회수 정확1성공/늦은 actor401·403, 자체 대상 중 SUPER_ADMIN1명 유지/기존 ACTIVE 상태·비밀번호 보존. 기존 실제 운영자/다른 fixture는 변경하지 않았다.

모의/미검증: 전체 DB를 운영자1명으로 만들어 마지막 운영자 방어를 실제 시험하지 않았다. 정확한 count1·감사 fault rollback/rolequota DB 장애·잠금 뒤 actor/fresh 재검사는 unit 증거이고 실제 상호 회수/F09 경합은 위 HTTP 증거다. 실제 장시간 lock-wait freshness/권한 철회·DB/감사 outage·role100 한도 전량/동시 quota·복구 전용 조합·Chrome/late·사용자 IntelliJ는 개발 통과만으로 완료를 주장하지 않으며 독립 QA 원본을 따른다.

독립 QA 결과: root/QA에게 HTTP1차·Chrome REAL1차·EDGES1차 모두 PASS(2026-11-19T09:02:49Z), 제품 결함0·자체 fixture cleanup/기존 baseline 보존·모든 Chrome/요청 종료·프로필 삭제 PASS를 인계받았다. 상세 실제/모의·독립 미검증 범위와 누적 실행 원본은 `qa/reports/F10/runs.md`로 통합하며 backend가 성공 검사를 반복하지 않았다. 독립 QA 통과 뒤 원래 승인 범위의 dev 새 migration만 적용했다.

## QA API·환경·소유권

**QA API `http://127.0.0.1:3001` 종료 완료**. 실행 당시 PID44251, exec세션59968, cwd backend, 명령 `node scripts/backend.mjs start test`, 로그 `backend/.cache/F10/api-test.log`(0600)였다. 시작 전 listener 부재, 시작 후 cwd/ready200·실제 HTTP 통과를 확인했다. QA의 요청/Chrome 종료·합성 cleanup/기존 baseline 보존·추가 API 필요 없음 최종 통보와 root 종료 요청을 받은 뒤, PID44251의 명령 backend/dist/src/main.js·cwd backend를 재확인하고 SIGTERM으로 본인 API만 종료했다. `lsof -nP -iTCP:3001 -sTCP:LISTEN`에서 listener 없음과 exec세션 종료를 확인했다. 직접 자식 SIGTERM을 wrapper가 exit1로 반환한 것은 의도한 서비스 종료이며 검증 실패/재실행이 아니다. QA웹5174 종료는 frontend 소유다.

개발/QA 검증은 test15433/space_hub_test·기존 named volume만 사용했다. 독립 QA 통과 뒤 root 요청으로 dev15432에 새 F10 migration/기존 보존 도구를1회 실행했다. 기존 자료는 전후 메모리 비교만 하고 개인정보/비밀 원문을 stdout·파일에 저장하지 않았다. dev 분기의 `transitionProbe: NOT_RUN_DEV`는 실제 dev 역할 전이 검증이 아니며 가상 계정/역할 변경 probe를 만들지 않았다. 기존 User 상태/role/statusVersion/authVersion·모든 인증/심사/상태/보안 자료는 그대로 보존했다. dev 합성 probe·실제 초기 운영자의 상태/역할/MFA/credential 변경·bootstrap 재실행·사용자3000/5173/9229 조작0. 신규 dependency/비밀/환경 변수·외부 전송·Git stage/commit/push·별도 역할 사용량 수집0이다.

회차/기계 판정은 비추적 `backend/.cache/F10/verification.json`, 출력은 같은 폴더의 `generate-1.log`, `build-{1,2,3}.log`, `unit-1.log`, `unit-transaction-2.log`, `affected-f09-1.log`, `migration-test-1.log`, `migration-dev-1.log`, `http-1.log`다. 전체 자료 원문 대신 최소 결과와 실패 고정 타입만 기록했다. QA 누적 원본은 이 실행을 링크로 재사용한다. build3/3 상한을 유지하며 이번 dev 적용/문서 갱신에서 제품 source/build·성공 검사/test migration을 재실행하지 않았다.

## test fixture·직렬 QA 인계

`scripts/f10-qa-fixture.mjs`의 `createRoleAdminFixture()`/`createRoleAdminBrowser()`는 기존 F09/F17 소유 fixture·memory-cookie browser를 재사용한다. 역할 event baseline/cleanup 옵션만 활성화했다. 다른 fixture가 동시에 생성/변경되지 않도록 직렬 실행하고 test identity/F01/F02를 확인한다.

- `fixture.create({ role?,status?,name?,department?,credential? })`: 자기 무작위 합성 계정만 만든다. 기본 ACTIVE/MEMBER/credential=true. credential=false는 자기 생성 credential만 제거해 지원 불가 사전조건을 만들며 타 계정에 적용할 수 없다. SUPER_ADMIN은 실제 test F17 등록/검증을 완료한 뒤 관리에 쓴다.
- `fixture.inspect(user)`: 자기 status/role/statusVersion·passwordOriginalMatches boolean·상태 events·추가 roleEvents만 반환한다. synthetic reason이 있어 반환 객체 전체를 출력하지 않는다.
- `fixture.identityDigest(user)`: 자기 credential/MFA/recovery/기존 심사 자료를 메모리 hash로 비교한다. 상태/역할 전이 앞뒤·새 MFA verify 이전에 비교한다. factor 사용 step/시각은 MFA 동작 자체가 바꾸므로 그것을 역할 변경 결함으로 오판하지 않는다.
- `fixture.otp(seed,offset=0)`, `ageFresh(user,seconds=300)`, `holdUser(user,{status?,role?})`는 기존 자기 소유 제약을 유지한다. confirm이 소비한 step과 재검증 step을 계획하고 holdUser 반환 release를 반드시 호출한다. 개인 기기/클립보드/실제 초기 운영자 MFA는 접근하지 않는다.
- `fixture.close()`는 자기 role events→status events→기존 F17 소유 자료를 정리하고 기존 event/User/credential/MFA/session/bootstrap baseline을 대조한다. 원래 이력·다른 fixture·전체 counter 삭제0. Chrome/요청 종료 뒤 close한다.
- Browser `request('/api/...',method?,body?,headers?)`/`auth(path,...)`/`snapshot()`은 자기 쿠키/CSRF를 메모리로만 유지한다. 이름·사유/이메일·password·seed/OTP/쿠키/CSRF를 stdout/콘솔·HAR·민감 스크린샷·문서에 남기지 않는다. 실제 cookie host127.0.0.1/path`/api`를 명시하고 logout204·익명 준비·최종 redirect를 기다린다. 정상 로그인 redirect를 이전 보호 URL 대기로 오판하지 않는다.

독립 QA는 개발 성공 검사를 반복하지 않고 실제 추가 권한/경합·Chrome 경계를 검증한다. build는 누적3회 사용 완료이므로 추가 source/test 변경의 build가 필요하면 먼저 root를 통해 사용자 추가 승인을 받는다. 다른 QA 범위도 최초 포함3회/성공 종료·초과 승인 규칙을 공유한다.

## 남은 확인

frontend/독립 QA·test/dev migration 결과를 인계했다. 사용자 IntelliJ 가상 대상 지정→새 로그인/MFA→관리→회수→새 일반 로그인, root 사용량 종료/통합 판정이 남았다. test Chrome 통과로 사용자 IntelliJ 확인 완료를 주장하지 않는다. 사용자 초기 운영자는 actor로만 쓰고 권한 회수/정지·MFA/credential 변경 대상에 넣지 않는다. 건물 관리자/예외 열람·Google 전용 운영자 MFA·예약/Slack/메일·최종 회사 방침 완료를 주장하지 않는다.

## 사용자 IntelliJ 수동 확인

1. 기존 [backend 실행 안내](backend-development.md#intellij-실제-rundebug-확인)·[frontend 실행 안내](../../frontend/docs/local-development.md#intellij에서-실행)를 따른다. 본인의 기존 Run을 사용하거나 backend package.json `start:dev`(cwd backend)·frontend package.json `dev`(cwd frontend)를 실행한다. 터미널 대응 명령은 각 폴더의 `pnpm start:dev`, `pnpm dev`다. 같은 포트에 Run을 겹치지 않으며 최신 기능 반영이 필요할 때만 본인이 자기 Run을 재시작한다. 비밀 값을 IDE에 복사하지 않는다.
2. 일반 브라우저 `http://127.0.0.1:5173`에서 본인 초기 운영자로 로그인하고 개인 MFA를 직접 완료해 `/admin/members`의 회원 관리로 이동한다. 본인 초기 운영자는 조치하는 계정으로만 사용한다.
3. 별도 시크릿 창에서 기존 직접 로그인 credential이 있는 가상 ACTIVE 일반 회원으로 로그인한다. 새 PENDING 가상 회원이면 기존 F08 심사에서 승인하고 다시 로그인한다. 실제 직원·초기 운영자를 지정/회수 검증 대상으로 선택하지 않는다.
4. 초기 운영자 창에서 해당 가상 일반 회원 상세의 ‘운영자 권한’에서 지정 사유를 입력해 회사 전체 운영자로 지정한다. 최근5분 MFA 재인증 요구 시 본인이 완료한 뒤 대상을 다시 선택하고 직접 결정한다. 건물 범위/민감 정보 예외 열람을 추가 부여하는 작업이 아님을 확인한다.
5. 가상 회원의 옛 일반 세션이 차단되는지 확인한다. 같은 가상 이메일/비밀번호로 새 로그인한 뒤 관리 접근이 MFA 완료 전 차단되고 F17 등록/검증 안내가 나오는지 확인한다. 새 factor가 없으면 본인이 test용 인증 앱으로 등록/확인하고, 기존 요소가 있으면 기존 요소를 검증한다. 가상 계정의 새 복구 코드도 본인이 안전한 장소에 보관한다.
6. 가상 운영자의 MFA 완료 후 회원 관리 접근을 확인한다. 초기 운영자 창에서 동일 가상 계정을 일반 회원으로 회수하는 사유를 입력해 회수하고 역할 이력을 확인한다. 초기 운영자 자신의 권한은 회수하지 않는다.
7. 가상 계정의 옛 운영자 세션이 차단되고, 새 로그인은 MEMBER·MFA 요구 없음·관리 접근 거절인지 확인한다. 이메일/비밀번호·기존 factor가 보존되는지 확인하되 추가 재지정 검사는 필수가 아니다. 본인이 시작한 Run만 종료한다.

확인 시점·단계별 성공 여부·고정 오류 코드만 보고하면 된다. QR/seed/OTP/복구 코드·비밀번호/쿠키·실제 개인정보/민감 스크린샷을 채팅에 보내지 않는다. 사용자 dev 가상 계정/권한 이력도 자동 삭제하지 않는다. 별도 Run/Debug 확인은 기존 start:debug/9229 안내를 본인이 수행하며 에이전트는 사용자 포트를 조작하지 않았다.
