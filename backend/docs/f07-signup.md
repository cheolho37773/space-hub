# F07 직접 가입·승인 대기

원본: [PLAN-008](../../docs/plans/PLAN-008-F07-direct-signup-pending.md), [가입 API v1.0](../../docs/contracts/F07-signup-api.md). 실행 증거는 [backend F07 검증](f07-verification.md), 독립 판정은 QA가 생성할 `qa/reports/F07/runs.md`를 따른다.

## 실행·데이터 변경

기존 Node24.22.2/Nest12.5.1/Prisma7.10.1과 `pnpm start:test`/`pnpm start:dev`/`pnpm start:debug`를 재사용한다. 신규 패키지·비밀·메일·외부 조회는 없다. F05 bootstrap/기존 계정/비밀 파일을 다시 준비하거나 초기화하지 않는다.

`20261118100000_f07_signup_notice` migration은 기존 `member_security_event_reason` CHECK에 `DIRECT_SIGNUP_LOCAL_V1` 한 값만 추가한다. 기존 MEMBER_CREATED/PENDING·SIGNUP_PENDING_APPROVAL과 BOOTSTRAP_COMPLETED/ACTIVE·OFFLINE_INITIAL_ADMIN 제한을 모두 유지한다. 기존행 검증을 포함해 단일 transaction으로 교체한다. schema/client는 바뀌지 않아 Prisma generate를 실행하지 않았다. 계획의 무migration 가정과 실제 F05 CHECK 불일치는 root에 먼저 보고해 최소 기술 보완으로 승인 범위 내 처리했다.

test 적용/보존 확인은 `node scripts/f07-migration-check.mjs test`다. 기존 db tool을 호출하고 전후 F05/F06 회원/자격/이벤트/초기화 표식과 runtime 권한·F01/F02를 비교한다. 새/기존 허용 reason 및 금지 상태 조합7개는 test에서만 rollback transaction으로 검사한다. 독립 QA PASS 후 소유자가 `node scripts/f07-migration-check.mjs dev`를 최초1회 실행해 **2026-11-18T03:50:03.678Z dev 적용/보존 PASS**를 확인했다. dev에서는 합성행을 만들지 않고 제약 metadata/기존행/권한을 읽기 검증했다. 사용자 프로세스는 재시작하지 않았다.

QA API3001은 소유자가 독립 QA 종료 후 정리했다. 사용자 IntelliJ에서 backend dev/debug와 기존 frontend dev를 직접 실행해 `/signup`에서 합성정보 회원가입·실제 붙여넣기·별도 로그인·승인 대기·로그아웃을 수동 확인하면 된다. 사용자 생성 dev 회원은 자동 삭제하지 않는다. 실제 명령/회차와 현재 남은 확인은 [검증 인계](f07-verification.md)에 기록했다.

## 가입 정책·보안

`POST /api/auth/signup`은 익명 CSRF/정확한 Origin을 확인한다. 로그인 여부 확인은 세션의 idle을 연장하지 않는다. 유효한 세션이 있으면409 SIGNUP_NOT_ALLOWED이며 기존 회원/세션을 유지한다. 가입 성공201은 `{ status: "PENDING", nextAction: "LOGIN" }`만 반환하고 session을 만들거나 cookie를 발급하지 않는다.

이메일·이름·선택 부서는 기존 member-policy를 재사용한다. 공백 부서는 생략하고 추가 키/권한/배열/객체는 거절한다. 신규 비밀번호는 Unicode code point15~128·1024 UTF-8 byte 이하이며 NUL/잘못된 surrogate를 거절한다. 공백/유니코드를 허용하고 trim·NFC·대소문자 변환 없이 원문을 F05 Argon2id로 해시한다. 기존 계정 비밀번호에는 이 신규 정책을 적용하지 않는다.

`signup-blocklist.ts`의 **local-common-v1**은 프로젝트가 직접 유지하는 작은 로컬 목록이다. 예측 가능한 반복 단어·연속 숫자·키보드 패턴·널리 쓰인 예시 구문을 담았으며 외부 유출 데이터셋을 가져온 목록이나 전면 유출 확인이 아니다. 비교에만 소문자화를 적용하고 저장 원문을 바꾸지 않는다. 목록을 바꾸면 버전/합성 경계 검사를 함께 검토하며 승인된 비밀번호 정책을 임의로 확대하지 않는다. 후보 비밀번호를 외부로 보내지 않는다.

서버 고지 버전은 `local-signup-v1`이며 생성 이벤트 reason은 `DIRECT_SIGNUP_LOCAL_V1`로 고정한다. 법적 동의·이메일 소유 인증·운영자 승인 완료 이력이 아니다. User(PENDING/MEMBER)·credential·MEMBER_CREATED event는 한 transaction에서 생성한다. 이메일 UNIQUE 충돌은409, 기반 오류는503이며 일부 생성이나 기존 계정 덮어쓰기를 하지 않는다.

F06 고정15분 AuthThrottle을 재사용하되 signup-email/signup-ip HMAC domain은 login의 throttle-email/throttle-ip와 분리한다. 검증된 제출을 해시 전에 이메일3/IP10으로 예약하고 성공해도 초기화하지 않는다. DB장애 시503, 메모리 fallback 없음. 기존 로그/Origin/CSRF/cookie/no-store 규칙을 유지한다.

## test fixture·예산·cleanup

`node scripts/f07-qa-driver.mjs smoke test`는 **가입 제출1회**만 사용한다. 실제 signup→DB(PENDING/MEMBER·hash·고지event)→SELF_ONLY login→인증 중 signup409/idle 불변→logout→합성 cleanup을 검사한다. 409 인증 중 가입은 카운터를 소비하지 않는다. `budget test`는 읽기만 하고 가입을 실행하지 않는다. stdout은 boolean·횟수·만료시각만 출력한다. 로그인/가입 카운터를 지우지 않는다.

독립 QA는 `scripts/f07-qa-fixture.mjs`를 동적 import해 `createSignupFixture()`/`createSignupBrowser()`를 사용한다. fixture가 test DB·컨테이너·F01/F02 소유권을 먼저 확인한다. 반환하는 자격/HTTP body/CSRF/cookie는 메모리에만 둔다.

- `fixture.candidate({ password?, name?, department? })`: 무작위 `f07.UUID@space-hub.invalid` 후보를 등록하고 합성 가입 body를 메모리로 반환한다. 실제 HTTP/API가 생성한 행은 이 등록 이메일로 찾아 소유 ID에 연결한다.
- `fixture.inspect(candidate)`: 소유 후보만 조회해 상태/역할·부서 존재/일치·hash 방식/원문 검증·고지event·session 수를 반환한다. 회원 ID/이메일/이름/부서 원문·PHC는 반환하지 않는다.
- `fixture.budget(candidate?)`: signup IP10/login IP100의 현재 count/remaining와 공통 창 resetAt, 소유 후보가 있으면 signup email3 예산을 반환한다. 키/비밀은 반환하지 않는다.
- `fixture.preserved()`: 소유 합성 후보를 제외한 기존 user/credential/event/bootstrap 전후 비교 boolean. 다른 fixture와 동시 생성/변경하지 않고 순차 시나리오에서 사용한다.
- `fixture.close()`: 등록한 합성 후보가 실제 생성된 경우 그 ID의 session/credential/event/user만 정리한다. F05 초기 운영자/다른 가입/전체 throttle은 건드리지 않는다. cleanup 후 기존 baseline도 확인한다.
- `browser.request('session'|'signup'|'login'|'me'|'logout', method?, body?, headers?)`: 3001 test Origin/쿠키/CSRF를 메모리로 관리하고 결과를 반환한다. `browser.hasSession()`은 session cookie 존재 boolean만 반환한다.

한 창의 signup-IP10 예산은 실제 성공/중복/Chrome 흐름에 먼저 배정하고, 한도 검증을 마지막에 한다. 만료를 기다리는 대신 카운터를 삭제하거나 고정된 합성 성공을 반환하지 않는다. 로그/오류/스크린샷/HAR에 자격·CSRF·cookie·PHC를 저장하지 않는다.
