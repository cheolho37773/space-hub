# F08 가입 심사·재신청 backend 인계

기준: [PLAN-011 v1.0](../../docs/plans/PLAN-011-F08-membership-review.md), [API 계약 v1.0](../../docs/contracts/F08-membership-review-api.md). 작성자 `/root/backend_f06` · GPT-6.1 Sol/high · 2026-11-19 KST. 사용자 명시 승인 뒤 backend/**만 수정했다. 독립 판정/누적 회차 원본은 QA가 작성할 `qa/reports/F08/runs.md`다.

재개 담당 `/root/backend_f08_resume`가 기존 증거·서비스 소유권을 인계받았다. 독립 QA의 추가 승인 Chrome4차 PASS와 cleanup/baseline 보존 결과를 root에게 인계받은 뒤, 원래 승인 범위의 dev 적용·보존 검사를 수행했다. 기존 통과 검사·test migration 재실행과 제품 source/build 변경은 하지 않았다.

## 구현·API 경계

- `membership-review/`의 policy/throttle/service/controller: 관리 목록/상세/회원별 이력/승인·반려, 본인 최신/이력/재신청. DTO/경로/오류는 계약 그대로다. **관리 목록 rejectionReason은 항상 null**이며 detail/history에서만 실제 사유를 반환한다. 본인 DTO에는 reviewer/applicant 개인정보를 추가하지 않는다.
- `members/pending-member.ts`: F07 가입과 내부 MembersService가 같은 transaction capability로 User(PENDING/MEMBER)·credential(가입 시)·기존 MEMBER_CREATED·Review1·SUBMITTED event를 생성한다. 가입 HTTP requestId를 새 event에 연결하고 내부 경로는 서버 UUID를 생성한다. F05 ACTIVE 운영자 생성은 바꾸지 않았다. 후속 Google 가입도 이 PENDING 생성 경계를 재사용하되 OAuth/그 경로의 source 확장은 별도 계획 대상이다.
- 새 MembershipReview/Event 모델과 `20261119040000_f08_membership_review`: 기존 MEMBER/PENDING·REJECTED만 round1 LEGACY_IMPORT, 원래 시각/심사자/사유를 만들지 않고 submittedAt=null/importedAt만 기록한다. 기존 REJECTED는 legacyDecisionUnknown=true다. ACTIVE/SUPER_ADMIN·SUSPENDED/WITHDRAWN에는 가짜 신청을 만들지 않는다.
- DB CHECK/transition trigger는 새 PENDING/version1·순차 차수, PENDING→APPROVED/REJECTED version2, snapshot/source/제출·이관시각 불변·완료 결정 재작성 금지를 보호한다. runtime의 legacy 직접 INSERT도 거절한다. pending partial UNIQUE와 user/round UNIQUE, FK와 상태/정렬 index를 사용한다. 기존 MemberSecurityEvent enum/CHECK·migration은 수정하지 않았다.
- runtime은 Review SELECT/INSERT와 status/version/reviewerId/reviewedAt/rejectionReason의5열 UPDATE만, 새 audit는 INSERT/id RETURNING만 허용한다. DELETE·snapshot/식별/제출 필드 UPDATE·감사 payload 열람/수정·기존 bootstrap/metadata/DDL은 차단한다.
- 결정/재신청은 정렬된 User→MFA 요소→해당 Session→Review 순서로 선잠금한다. Review 잠금 뒤 actor/authVersion·현재 factor/MFA/fresh5분·대상/latest/version을 재검사한다. 상태/프로필·Review/event·대상 세션 철회가 한 transaction이고 감사 실패도 rollback한다. 재신청 Cookie 제거는 commit 후에만 한다.
- 재신청은 이름·선택 부서만 받는다. 미입력/공백 부서는 새 프로필/새 snapshot에서 null로 처리한다. 이메일/비밀번호/역할과 과거 사유/snapshot은 유지한다. 반려 사유는 CRLF→LF·trim·Unicode code point1~500·LF 외 제어문자/잘못된 surrogate 거절·일반 text다.
- 기존 Origin/세션 CSRF·Guard를 재사용하고 새 두 경로 namespace도 parser/미등록 경로 오류까지 no-store다. 로그는 고정 route/requestId/상태만 사용한다. 관리 조회는 readonly MFA guard, 변경은 fresh guard와 transaction 재검사다. 본인 조회는 같은 transaction에서 서버 세션 actor만 사용한다.
- 기술 throttle: `membership-resubmit-member`3/`membership-resubmit-ip`30, `membership-review-actor`100·고정15분 창. login/signup/MFA와 HMAC 목적을 분리하고 성공 시에도 이 업무 카운터를 지우지 않는다. DB 원자 예약/일정 키 순서/bounded 만료 정리/503 실패 안전을 유지한다.

## 실제 검증·누적 회차

cwd는 backend, 자동retry0이다. build가 tsc 타입 검사도 하므로 별도 typecheck를 반복하지 않았다. F17/REF01·기존 기능 전체 묶음을 재실행하지 않았다.

| 범위 | 회차 | 실제 명령/결과 |
| --- | --- | --- |
| client 생성 | 1/3 | `node scripts/db.mjs generate dev` PASS. schema 기반 생성만, dev DB 접속/변경 없음 |
| F08 통합 build | 1/3 | `node scripts/backend.mjs build` FAIL TS2345: 기본값 randomUUID()의 template-literal 추론이 검증한 requestId:string을 막음 |
| F08 통합 build | 2/3 | 동일 명령 PASS. helper 경계의 `requestId: string = randomUUID()` 명시타입만 보완 |
| F08 선택 단위·HTTP | 1/3 | `node scripts/backend.mjs test dist/tests/f08.test.js` PASS4/4: 사유/프로필/UUID/version/cursor, 공통 생성5단계, 정렬 잠금·tx fresh/OCC·감사 fault rollback 모의, 새 namespace no-store/고정 비밀 없는 오류·로그 |
| 변경 영향 기존 생성/가입만 | 1/3 | `node scripts/backend.mjs test --test-name-pattern='F05 member creation\|F07 atomic creation\|F07 HTTP contract' dist/tests/f05.test.js dist/tests/f07.test.js` PASS3/3. 공통 helper로 바뀐 세 경로만 검증 |
| test migration·legacy/보존/권한 | 1/3 | `node scripts/f08-migration-check.mjs test` **PASS 2026-11-19T03:22:46.572Z**. 자기 legacy6종 중 PENDING/REJECTED만 이관, 미상 null·기존 data/MFA/session/grants/F01/F02 보존·새5열만 UPDATE/완료 결정 재작성·이력 DELETE/감사 payload 거절·rollback/cleanup |
| 실제 HTTP/DB smoke | 1/3 | `node scripts/f08-qa-driver.mjs smoke test` **PASS 2026-11-19T03:26:02.099Z**. 실제 가입→Review1/audits/credential→운영자 반려→본인 사유·세션 철회→프로필만 재신청 round2→승인/재로그인ACTIVE·목록사유null/최소DTO·일반관리거절·stale409·승인/반려2동시 정확1성공·cleanup |
| dev migration·이관/기존 보존·권한 | 1/3 | `node scripts/f08-migration-check.mjs dev` **PASS 2026-11-19T05:19:50.352Z**. 사전 읽기에서 pending은 새 F08 하나·기존 Review 없음·미완료 migration0 확인. 기존 data/credential/운영자/MFA/session/bootstrap·기존 grants/F01/F02 보존, 대상 legacy 이관·미상 null·새5열 UPDATE/감사 append-only 권한 PASS. dev 합성 fixture/transition probe0 |

모의: 감사 저장 실패/전체 transaction rollback, actor freshness 경계·OCC/잠금 순서는 선택 unit 증거다. 실제 test DB/HTTP는 정상 전이·정확1세트·기존 보존·권한·동시 결정1승자의 증거다. 실제 DB outage·잠금 대기 중5분 경과/독립 추가 경합·Chrome은 위 결과로 대신하지 않고 독립 QA가 보완한다.

첫 build 전 설계·SQL/fixture 컬럼·값·타입·잠금 순서를 검토했다. 첫 오류는 UUID 기본값의 추론된 타입과 외부 검증 string 경계 차이였고 명시 타입으로2회에 해결했다. source/정책/검증 기준을 약화하지 않았다. 구체 stdout는 비밀 없이 요약했고 검증 근거는 `backend/.cache/F08/verification.json`에도 기록한다.

## QA API·환경·책임

**QA API `http://127.0.0.1:3001` 종료 완료**. 기존 종단 검증 실행은 PID78971, exec세션84986, cwd `/Users/jason/sourceCode/space-hub/backend`, 명령 `node scripts/backend.mjs start test`, 로그 `backend/.cache/F08/api-test.log`였다. 시작 전3001 listener 부재를 확인하고 실제 smoke로 준비를 확인했다. 재개 시 같은 PID/cwd·readiness200을 확인해 서버를 재시작하지 않았다. QA가 Chrome 종료·임시 프로필 삭제·fixture cleanup/baseline PASS·추가 실행0을 확인한 뒤 backend가 자기 PID에 SIGTERM을 보냈고 `lsof -nP -iTCP:3001 -sTCP:LISTEN`에서 listener 없음을 확인했다. 사용자3000/5173/9229는 조작하지 않았다. QA 웹5174 종료 책임은 frontend다.

사용자 “F08 남은 경계 검증 1회 승인합니다.”(2026-11-19 14:51 KST)를 root에게 인계받아 기존 도구로 API3001을 다시 준비했다. 시작 전 listener 없음 → `node scripts/backend.mjs start test` → PID77817/exec세션17335/cwd backend·readiness200을 확인했다. 로그는 `backend/.cache/F08/api-edges-test.log`(0600)이며 기존 test15433/빌드만 사용했다. source/build·설치·migration/dev DB·backend fixture 재실행0, 합성 baseline은 QA만 직렬 관리했다. edges1회 종료 후 기존 로그의 고정 route/시각/상태·errorCode 순서만 분석해 인계했다(새 요청/비밀 출력0). QA cleanup/baseline 보존·Chrome/요청 종료와 root의 분석 완료/종료 지시를 받고, PID77817의 명령이 backend/dist/src/main.js이고 cwd가 backend임을 재확인한 뒤 SIGTERM으로 종료했다. `lsof -nP -iTCP:3001 -sTCP:LISTEN`에서 listener 없음을 확인했다. 추가 승인 전 재실행하지 않는다.

사용자 “F08 마지막 계정 전환 검증 1회 승인합니다.”(2026-11-19 15:03 KST)를 root에게 인계받아 같은 test 도구/빌드로 마지막 조건의 누적2차 서비스만 지원했다. 시작 전3001 listener 없음, 실행 PID83126/exec세션74164/cwd backend, readiness200 확인. 로그는 `backend/.cache/F08/api-account-switch-test.log`(0600)다. QA가 검증 종료·합성 cleanup/기존 baseline 보존·Chrome 프로필 삭제·추가 실행0을 확인한 후 명령/cwd 소유권을 재확인하고 PID83126에 SIGTERM을 보냈다. listener 없음과 세션 종료를 확인했다. 직접 API 자식에 보낸 종료 신호를 wrapper가 exit1로 반환한 것은 의도한 서비스 종료이며 검증 재실행으로 계산하지 않는다. 분석은 기존 고정 로그의 마지막 `GET /api/admin/membership-applications/:id`200(06:05:53.820Z) → `POST /api/auth/logout`204(06:05:53.834Z) 순서만 인계했으며 응답 쿠키/본문을 조회하지 않았다. source/build·의존성·DB/schema/dev·backend fixture 검사 재실행과 사용자 포트 조작은0이다. 최종 조건의 미통과/하네스 원인 분석과 다음 승인은 QA/root 기록을 따른다.

사용자 “F08 마지막 조건 3회차 검증 1회 승인합니다”(2026-11-19 15:15 KST)를 root에게 인계받아 마지막 조건의 누적3차 서비스만 지원했다. 시작 전 listener 없음 → 같은 test 시작 명령/기존 빌드 → PID88773/exec세션19315/cwd backend·readiness200을 확인했다. 로그는 `backend/.cache/F08/api-account-switch-3-test.log`(0600)다. QA는 마지막 조건 **3차 PASS 2026-11-19T06:17:45.637Z**·fixture cleanup/기존 baseline 보존·Chrome 프로필 삭제·요청 종료·추가 API 필요 없음을 통보했다. backend는 PID88773의 명령/cwd를 재확인하고 SIGTERM으로 종료한 뒤3001 listener 없음·exec세션 종료를 확인했다. wrapper exit1은 앞선 직접 자식 종료와 같은 신호 반환이다. source/build·설치·DB/schema/dev·fixture 검사 재실행·사용자3000/5173/9229 조작은0이다. 성공한 검증은 반복하지 않았다.

DB는 test15433/space_hub_test·기존 named volume만 사용했다. 기존 실제 운영자·개인 MFA·F05 표식/비밀을 변경하지 않았고 합성 운영자/신청자만 생성했다. 사용자3000/5173/9229 프로세스는 시작/종료/재시작하지 않았다. 신규 dependency·비밀/환경 변수·외부 전송·Slack/메일0, Git stage/commit/push0, 별도 사용량 수집0이다.

smoke 후 예산: signup IP1/10·남은9, resubmit IP1/30·남은29, resetAt **2026-11-19T03:30:00.000Z / KST12:30**. 운영자는 자기 합성 계정100회/창이고 smoke에 사용한 계정/신청은 정리됐다. 새 fixture는 `budget(candidate?, operator?)`로 현재 예산을 읽는다. 전체 카운터를 지우지 않는다. 본인 재신청/심사 경합·권한 시나리오를 먼저 배정하고 한도 검증은 마지막에 한다.

## test fixture 사용·소유권

`scripts/f08-qa-fixture.mjs`를 동적 import해 `createReviewFixture()`/`createReviewBrowser()`를 사용한다. runtime/migrator 설정은 기존 `.env.app.test`/`.env.migrate.test` loader를 읽고 소유권/F01/F02·역할/target을 검증한다. 실제 URL/비밀번호·seed/OTP/CSRF/cookie·사유/프로필 원문은 stdout/로그/스크린샷/HAR에 복사하지 않는다. 모든 반환 자격/HTTP body는 메모리에만 둔다.

- `await fixture.candidate({ name?, department?, password? })`: 아직 존재하지 않는 무작위 f08.UUID 합성 이메일을 사전 등록하고 signup body를 반환한다. 실제 API 생성 행을 등록 이메일로 claim하고 동일 ID인지를 확인한다.
- `await fixture.directPending(overrides?)`: test 합성 경계에서 같은 공통 pending helper/실제 app 권한을 사용해 신청/credential을 원자 생성한다. public signup 검증을 대신하지 않으며 공개 API quota를 소모하지 않는 test 사전조건이다.
- `await fixture.createOperator()`, `fixture.otp(seed, offset?)`: F17 소유 합성 운영자/앱 seed만 사용한다. 등록 확인에서 current step을 소비했으면 재인증에는 다음 새 step을 배치한다. 개인 인증 앱/클립보드는 사용하지 않는다.
- `fixture.ageFresh(operator)` / `changeOperator(operator,{ status, role, password })`: F17 helper가 자신이 만든 운영자만 변경한다. 타 회원/실제 운영자를 변경하지 않는다.
- `await fixture.inspect(candidate)`: 자기 신청자의 현재 상태/역할·기존 비밀번호 원문 일치 boolean·기존 생성 event 수·자기 review/snapshot/reason/event kind를 반환한다. 반환하는 profile/reason도 합성 값만이고 객체 전체를 출력하지 않는다.
- `await fixture.budget(candidate?, operator?)`: resubmit-IP30/signup-IP10·자기 member3/심사 actor100의 count/remaining/resetAt만 반환한다. HMAC 키/비밀은 반환하지 않는다.
- `await fixture.close()`: 등록 후보로 실제 생성된 user ID의 ReviewEvent→Review→MFA/Session/credential/member event/user를 정리한 다음 자체 운영자를 정리한다. 원래 review/event와 기존 회원/MFA/세션/bootstrap baseline을 비교한다. 실제 기존 회원·다른 fixture·전체 카운터를 삭제하지 않는다.
- browser `request('/api/...', method?, body?, headers?)`, `auth('session|login|mfa/...', ...)`: test 동일 Origin/쿠키/CSRF를 메모리 관리하고 Set-Cookie 제거·MFA auth wrapper의 새 CSRF를 반영한다. `snapshot()`은 자기 쿠키 재사용 경합용 메모리 값이며 출력/저장하지 않는다.

fixture baseline 비교가 겹치지 않도록 다른 fixture의 생성/변경과 직렬화한다. QA는 준비된 API와 자신의 test 실행 환경만 사용하고 backend 서비스를 시작/종료하거나 로그/설정을 다른 폴더에 쓰지 않는다. `f08-migration-check.mjs`는 backend 소유자의 migration/보존 도구이며 QA가 임의 dev/test deploy를 반복하지 않는다.

## dev 적용·보존 증거

기존 `f08-migration-check.mjs`를 dev15432에1회 실행했다. 이 도구의 dev 분기는 합성 회원 생성·rollback 전이 probe를 실행하지 않는다. 기존 자료는 메모리에서 전후 비교하고 원문을 출력·파일 저장하지 않았다. 증거는 `backend/.cache/F08/migration-dev.log`와 `verification.json`의 `devMigration`이다. 명령 stdout의 `ownedLegacyCases: 0`, `transitionProbe: NOT_RUN_DEV_OR_EXISTING_SCHEMA`를 실제 dev 전이 검증으로 해석하지 않는다. runtime 권한은 실제 카탈로그의 허용/거절 플래그와 UPDATE 열 범위를 확인한 결과다.

새 migration의 legacy Review/Event 추가 외에 기존 User 상태/역할·credential·MFA·세션·bootstrap/표식과 기존 권한을 보존했다. reset/drop/db push/volume 삭제·bootstrap 재실행·실제 운영자 변경·dev 합성 probe·사용자 자료 삭제는0이다. 기존 사용자 dev 이관/향후 수동 생성 심사 이력은 자동 삭제하지 않는다.

## 사용자 IntelliJ 수동 확인

사용자가 “IntelliJ 수동 확인을 완료하였습니다.”라고 명시 보고한 결과를 root에게 인계받았다(2026-11-19). 사용자 보고에 따른 수동 확인 완료이며 에이전트가 IntelliJ를 직접 관측했다고 표시하지 않는다. 아래는 재사용할 확인 안내다. 기존 [backend 실행 안내](backend-development.md#intellij-실제-rundebug-확인)와 [frontend 실행 안내](../../frontend/docs/local-development.md#intellij에서-실행)를 따른다.

1. 기존 본인 실행이 있으면 그 IntelliJ Run을 사용한다. 새 실행이 필요하면 backend package.json의 `start:dev`(cwd `backend/`), frontend package.json의 `dev`(cwd `frontend/`)를 각각 실행한다. 대응 터미널 명령은 각 폴더의 `pnpm start:dev`, `pnpm dev`다. 비밀 값을 IDE에 복사하지 않고 기존 wrapper/env 로딩을 유지한다. 같은 포트에 두 실행을 띄우지 않는다.
2. 일반 브라우저 `http://127.0.0.1:5173`에서 본인 운영자로 로그인하고 기존 개인 MFA를 직접 완료한다. ‘가입 신청 심사’ 또는 `/admin/membership-applications`를 연다. 에이전트에게 비밀번호·OTP·seed/복구 코드를 보내지 않는다.
3. 별도 시크릿 창/브라우저에서 실제 개인정보 대신 합성 이름·부서·존재하지 않는 합성 이메일로 `/signup`에서 가입한다. 합성 신청자로 로그인한 뒤 `/account-status`의 승인 대기와1차 신청을 확인한다.
4. 운영자 창에서 해당 합성 신청을 선택해 합성 사유로 반려한다. 최근5분 MFA 재인증을 요구하면 본인이 완료한 뒤 신청을 다시 선택하고 직접 결정한다. 신청자 창은 세션 종료 후 같은 이메일/비밀번호로 재로그인해 반려 사유/1차 이력을 확인한다.
5. 신청자 창에서 이름·선택 부서만 수정해 재신청한다. 로그인 안내 후 같은 이메일/비밀번호로 다시 로그인해2차 PENDING과 과거 사유/이력 보존을 확인한다.
6. 운영자 창에서 최신2차 신청을 승인한다. 신청자는 다시 로그인해 ACTIVE 승인 안내를 확인한다. 디버깅이 필요하면 본인이 기존 Run을 중지하고 `start:debug`와127.0.0.1:9229 Attach를 사용한다. 완료 시 자신이 시작한 Run만 중지한다.

확인 시점·각 단계 성공 여부·고정 오류 코드만 전달하면 된다. 합성 계정의 비밀번호/OTP/쿠키·실제 개인정보·민감 스크린샷을 결과 기록에 넣지 않는다. 사용자가 만든 dev 합성 계정/심사 이력도 자동 삭제하지 않는다.

## 남은 확인

최종 계정 전환 조건은 QA의 승인된 누적3차에서 통과했다. root의 통합·최종 AC 판정·사용량 종료/분석이 남았다. 독립 실제 HTTP/Chrome 통과 범위와 실제 DB/감사 outage·logout/password 경합 등은 [QA 기록](../../qa/reports/F08/runs.md)의 실제/모의 구분을 유지한다. 현재 실제 공간/예약·Google·Slack·이메일 소유 인증·회사 최종 보존/처리방침 완료를 주장하지 않는다. Git commit/push0이다.
