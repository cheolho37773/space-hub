# F11 비밀번호 찾기·재설정 백엔드 인계

기준: [PLAN-016 v1.0](../../docs/plans/PLAN-016-F11-password-reset.md), [확정 API 계약](../../docs/contracts/F11-password-reset-api.md). 사용자 승인 2026-11-23 09:45 KST. backend·frontend 구현과 독립 QA 최종 PASS 후, root 요청으로 dev15432 마이그레이션까지 완료했다. 성공 검사는 반복하지 않는다. 사용자 수동 확인은 별도다.

## 구현과 계약

- `src/modules/auth/password-reset*.ts`: 익명 신청, 운영자 조회·심사·재발급, 한도·서명 커서·요청/이벤트 원자 처리. `password-change.service.ts`는 본인 변경을 담당한다.
- `auth-capability.ts`, `auth.service.ts`, `mfa-freshness.ts`: 기본 APPLICATION 차단과 SESSION_READ/PASSWORD_CHANGE/LOGOUT 명시 허용. 기존 인증·세션 epoch·철회·절대/유휴 만료·MFA/DEV01 정책을 재사용한다.
- `password-policy.ts`는 기존 가입 비밀번호 규칙을 공유한다. `signup-policy.ts`는 같은 함수를 호출한다. `auth-security.ts`/`error.filter.ts`는 안전한 오류 코드와 재처리 상태만 반환한다.
- `app.module.ts`, `common/http/configure.ts`: DI·컨트롤러 등록, 새 auth/admin 경로의 성공·오류 모두 `Cache-Control: no-store, no-cache`. 패키지 변경은 실행 스크립트 두 개뿐이며 의존성 추가는 없다.
- `prisma/schema.prisma`, 새 `20261123010000_f11_password_reset/migration.sql`, 생성 Prisma: 임시 자격 정보 세 필드, reset 요청/append-only 이벤트, PENDING partial unique, actor+operation unique, CHECK·전이·권한. native SQL migration을 작성하고 Prisma generate/deploy를 사용했다. `migrate dev/create`, reset, bootstrap은 실행하지 않았다.

일반 회원·SUPER_ADMIN의 직접 자격 정보가 있는 ACTIVE/PENDING/REJECTED 계정이 대상이다. 처리자는 다른 SUPER_ADMIN이며 본인 처리는 금지한다. 비밀번호·세션만 바꾸고 status/role/MFA는 보존한다. 다른 운영자가 없는 오프라인 복구와 외부 메일 전달은 구현 범위 밖이다.

| API | 입력/반환 핵심 |
| --- | --- |
| POST `/api/auth/password-reset-requests` | `{email}` → 202 `{accepted:true}`. 익명/기존 세션 CSRF 지원 |
| POST `/api/auth/password/change` | `{currentPassword,newPassword,newPasswordConfirmation}` → `{changed:true,nextAction:'LOGIN'}` |
| POST `/api/admin/password-reset-requests/search` | `{status?,limit?,cursor?}` → `{items,nextCursor}`; 기본 PENDING/20, 최대50 |
| GET `/api/admin/password-reset-requests/:id` | 요청 DTO |
| GET `.../:id/history?limit=&cursor=` | `{items,nextCursor}`, 항목 `{id,action,createdAt,reason,actor:{id,name}\|null}` |
| POST `.../:id/approve`, `.../:id/reissue` | `{expectedVersion,reason,operationId,identityConfirmed:true}` → `{request,temporaryPassword}` |
| POST `.../:id/reject` | `{expectedVersion,reason,operationId}` → `{request}` |

요청 DTO는 `{id,status,version,createdAt,decidedAt,issuedAt,expiresAt,target:{id,name,email,status,role},reviewer:{id,name}|null,reason,allowedActions,restrictionCode}`다. 목록 reason은 null이며 상세에만 실제 사유를 준다. 상태는 PENDING/ISSUED/EXPIRED/REJECTED/COMPLETED/CANCELLED, actions는 APPROVE/REJECT/REISSUE다. EXPIRED는 ISSUED의 만료 시각에서 파생한다. 검색·이력 cursor는 서명되고 처리자·검색 상태 또는 요청 이력에 묶인다.

`AuthState`에는 `passwordChangeRequired:boolean`, `passwordChangeExpiresAt:string|null`이 항상 추가된다. 임시 로그인은 `access:'PASSWORD_CHANGE_ONLY'`, 기존 assurance PASSWORD_ONLY이며 MFA 등록·검증·복구도 차단한다. 최초 변경 → 전체 로그아웃 → 정상 새 로그인 → 기존 F17 등록/검증 순서를 따른다. 기존 RECOVERY_ONLY는 비밀번호 변경을 허용하지 않는다. 일반 SUPER_ADMIN의 본인 변경에는 현재 RECENT/DEV_SESSION 정책의 fresh MFA가 필요하다.

틀린 현재 비밀번호는 **401 INVALID_CREDENTIALS**이며 유효한 현재 세션/쿠키를 유지한다. SESSION_REQUIRED/SESSION_INVALID와 구분하여 UI에서 무조건 로그아웃하지 않아야 한다. PASSWORD_CHANGE_REQUIRED는403, PASSWORD_CONFIRMATION_MISMATCH는400이다. 동일 operationId 재전송은 **409 RESET_ALREADY_PROCESSED**와 안전한 `details:{status,version}`만 반환하며 원문을 다시 반환하지 않는다. 명시 재발급에는 새 operationId/최신 version을 쓴다.

## 원자성·비밀·존재 비노출

난수24bytes base64url 임시 비밀번호는30분 유효하다. hash만 DB에 저장하고 commit 후 승인/재발급 응답에서만 원문을 반환한다. 원문 GET·이력·로그·캐시·파일 저장은 없다. hash 변경은 기존 trigger로 authVersion을 정확히 한 번 증가시키며 전체 기존 세션을 철회한다. 제한 세션의 절대 만료는 임시 만료와8시간 중 이른 시각, 유휴는 그 범위 안30분이다.

운영자 쓰기는 기존 advisory(193674,9) → 정렬 User → MFA → Session → reset request 잠금을 사용하고 **모든 잠금 대기 후** 실제 actor/capability/freshness·현재 대상 상태/credential snapshot을 다시 확인한다. 본인 변경도 User → MFA → Session → request 순서를 따른다. audit 실패는 자격 정보/세션/요청을 함께 rollback한다.

stale PENDING은 후속 신청/상세 처리에서 CANCELLED로 정리한다. 다른 요청의 임시 자격 정보를 새 승인으로 대체하면 이전 ISSUED도 CANCELLED가 된다. 현재 credential pointer·authVersion snapshot이 맞지 않는 ISSUED에는 재발급을 허용하지 않는다. 검색만으로는 정리 쓰기를 하지 않는다.

알 수 없는 계정·제외 대상·중복·계정별 신청한도 초과는 같은202다. 정상202에는 비동기 최소150ms response floor를 공통 적용해 빠른 존재 분기를 완화한다. 정확한 네트워크 시간 동일성은 보장하지 않는다. IP429/전역DB503은 숨기지 않는다. 대상 요청/이벤트 저장 실패만503이 되는 장애 상황은 정상202 floor와 별개이며 존재 비노출의 남은 한계다. 요청은15분 email3/IP30, 처리·본인변경은 각각 identity10/IP30이며 기존 HMAC throttle 저장소를 사용한다.

## 실제 실행과 누적 회차

모든 명령 cwd는 `backend/`다. Node24.22.2/TypeScript6.0.3/Prisma7.10.1, test DB는 소유 identity 확인한 PostgreSQL18.7 `space-hub-qa` loopback15433이다. `backend.mjs test`는 build를 내부 실행하지 않으므로 build1회 후 선택 JS만 실행했다. 최초 실패 포함 최대3회 규칙을 적용하며 아래 모두 **최초1회 PASS, 실패0, 재실행0**이다.

| 범위 | 실제 명령 | 결과/증거 (`backend/.cache/F11/`) |
| --- | --- | --- |
| Prisma 생성 | `node scripts/db.mjs generate dev` | PASS, `generate-1.log`; DB 접속 없이 생성만 |
| build | `node scripts/backend.mjs build` | PASS, `build-1.log` |
| F11 정책/핵심 서비스 | `node scripts/backend.mjs test dist/tests/f11-policy.test.js dist/tests/f11-service.test.js` | 7/7 PASS, `selected-1.log` |
| test migration·보존/권한 | `node scripts/f11-migration-check.mjs test` | 01:12:26.668Z PASS, `migration-test-1.log` |
| 선택 영향 | `node scripts/backend.mjs test --test-name-pattern='F06 session read-only\|F07 policy:\|DEV01 AuthService DI' dist/tests/f06.test.js dist/tests/f07.test.js dist/tests/dev01-policy.test.js` | 3/3 PASS, `affected-1.log` |
| 실제 HTTP 최소 흐름 | `node scripts/f11-qa-driver.mjs smoke test` | 01:15:40.471Z PASS, `http-1.log`; 소유 합성 cleanup·기존 baseline 보존 |

스크립트 `node --check`도 통과했다. 단위7개는 입력 원문/확인·서명커서·capability/MFA·한도·실제 AuthService 두 경로·원자 audit/replay/reissue 핵심·민감 응답 headers/로그를 확인한다. 실제 Nest HTTP 단위는 임의 loopback listener와 제한 대역이며 DB 실증으로 표시하지 않는다.

test migration은 기존 모든 User 두 version/status/role·credential·MFA·session·심사/상태/역할/보안 이력·기존 CHECK/grants·bootstrap/F01F02 보존, 신규 default false/null·가짜 reset row0, runtime 최소권한을 확인했다. 신규 합성 rollback probe만으로 PENDING unique·메타데이터 위조 방지·epoch1회·CHECK·operation unique·append-only·요청 삭제/대상 변경 거절을 확인했다.

개발 실제 HTTP는 같은202/정상 floor·대상 제외/중복·commit 원문1회/hash 일치/GET 비노출·epoch1회/이전 세션 철회·제한 세션 만료와 기본차단·틀린 현재 비밀번호와 session 오류 구분·최초/일반 변경 및 status/role/MFA 보존을 확인했다. replay/reissue 전체 HTTP, 운영자 MFA 변형, Guard 후 경합·실패 경계는 독립 QA 추가 범위다. F17/F08/F09/F10 전체 성공 검사는 반복하지 않았다. QA 원본은 [qa/reports/F11/runs.md](../../qa/reports/F11/runs.md)에 통합한다.

## 독립 QA fixture와 서비스

`scripts/f11-qa-fixture.mjs` exports:

```js
const fixture = await createPasswordResetFixture();
const user = await fixture.create({ role, status, credential, name, department });
const browser = createPasswordResetBrowser();
await browser.request('/api/auth/session');
fixture.otp(seed, offset); // 소유 합성 MFA 전용
await fixture.ageFresh(user, seconds);
await fixture.expireTemporary(user);
await fixture.credentialMatches(user, password); // bool만 반환
await fixture.inspect(user);
await fixture.budget(user); // user 생략 시 IP 잔여량
const release = await fixture.holdAdministration();
// HTTP 진입 후 실제 advisory 미부여 waiter 여부 확인. 시간 대기만으로 Guard 통과를 단정하지 않는다.
await release.waiting();
await release({ user, role: 'MEMBER' }); // status도 가능, 소유 합성만
await fixture.close();
```

`holdUser(user, change)`도 제공하지만 User lock 이전 Guard 대기와 tx 경합을 구분해야 한다. `holdAdministration`은 변경할 필드를 user/role/status로 제한하며 비밀번호 변경 option은 없다. 비밀번호 경합은 실제 소유 HTTP로 구성한다. fixture/DB는 QA 한 명만 직렬 소유한다. 새 export/API를 추정해 중복 fixture를 만들지 않는다.

inspect는 credentialDigest/MFA digest만 제공하고 원본 hash/원문을 반환하지 않는다. `activeSessions`는 epoch를 제외한 nonrevoked/timevalid 물리 row 수이므로 실제 세션 유효성은 HTTP로 확인한다. `expireTemporary`는 테스트 사전조건으로 own request의 시각/version과 own credential 시각을 바꾸며 제품 audit 실행으로 표시하지 않는다. fixture close는 own reset 행/metadata만 정리하고 F09/F17 소유 합성 cleanup·기존 baseline 비교를 재사용한다. public throttle은 다른 실행과 공유하므로 임의 삭제하지 않고 budget/15분 reset을 확인한다.

API 실행은 `node scripts/backend.mjs start test > .cache/F11/api-test.log 2>&1`, PID **37650**, exec session **20113**, cwd `/Users/jason/sourceCode/space-hub/backend`, `127.0.0.1:3001`이었다. 시작 전 listener 없음, 시작 후 소유 cwd와 readiness200을 확인했다. 독립 QA가 HTTP 1회 추가7경계 및 소유 cleanup/기존 baseline 보존 PASS(01:44:18Z), 실제 API 요청 종료를 통보했다. 이후 owner가 PID/cwd/실제 dist/src/main.js 명령을 재확인하고 `kill -TERM 37650`으로 종료했다. 2026-11-23 01:50:54Z listener 없음·exec session 종료 확인(launcher exit1: 의도한 자식 SIGTERM 후 종료, 제품 검사 실패 아님). 사용자3000/5173/9229는 조작하지 않았다. 당시 독립 Chrome은 마지막 필터 준비3회 FAIL로 상한 중단했다. 이후 사용자 추가 승인에 따른 QA 최종 결과는 아래에 별도로 기록한다. API 재시작이나 성공 제품 검사 반복은 하지 않았다.

## 독립 QA 최종 판정·dev 적용·IntelliJ 안내

root 최종 인계에 따라 독립 HTTP 최초1회 추가7경계 PASS와 기존 UI 앞3조건 PASS를 재사용했다. 마지막 Chrome 조건은 사용자 추가 승인 범위 **9차 PASS, 10차 미실행**이다. logout204/익명 ready/실제 Network cancel → 다른 MEMBER 로그인 → 늦은 fulfill REJECTED_AFTER_OBSERVED_CANCEL, 임시 원문의 DOM/input·storage 잔존0을 확인했다. frontend key 두 곳은 사용자 승인 후 소유자가 수정했다. QA 상세 회차·승인·미실행 구분은 [QA 원본](../../qa/reports/F11/runs.md)을 따른다. backend가 Chrome를 재실행하거나 QA 원본을 수정하지 않았다.

**dev15432 F11 migration 적용 완료:** `node scripts/f11-migration-check.mjs dev > .cache/F11/migration-dev-1.log 2>&1`, cwd `backend/`, 최초 **1회 PASS/exit0**, 시각 **2026-11-23 03:18:33.354Z (12:18:33 KST)**. 내부 실제 적용 명령은 `node scripts/db.mjs deploy dev`다. 사전과 완료 후 사용자3000/9229 listener 없음, QA3001 listener 없음이며 해당 프로세스를 시작·정지하지 않았다.

스크립트의 dev 분기를 실행 전 읽기 확인했다. 소유 `space-hub-local`의 loopback15432·PostgreSQL18.7 digest·볼륨/네트워크와 migrator·DB명·F01/F02 marker를 확인한 후 baseline을 메모리에만 보관하고 deploy했다. 기존 모든 User의 status/role/authVersion/statusVersion, credential 원래 필드, MFA·enrollment/recovery·session, 심사·상태·역할·보안 이력, 기존 CHECK/grants와 bootstrap/F01F02가 동일함을 확인했다. 신규 credential metadata는 전체 false/null, reset 요청·이벤트는0건이다. runtime 요청 SELECT/INSERT·DELETE거절, 이벤트 SELECT/INSERT·UPDATE/DELETE거절, 기존 bootstrap/migration/schema 권한 제한이 보존됐다.

결과의 `transitionProbe:NOT_RUN_DEV`는 의도한 미실행이다. dev 합성 probe·실제 사용자 비밀번호/status/role/MFA/credential 변경, reset/bootstrap 재실행, 테스트 migration/기존 성공 제품 검사 반복은0이다. 실제 비밀번호 변경·심사는 독립 testDB HTTP 증거를 재사용하며 dev에서 실행하지 않았다. 증거는 `backend/.cache/F11/migration-dev-1.log`와 `verification.json`에 있으며 원문/실제 자료는 출력하지 않는다.

**이제 사용자가 기존 IntelliJ backend 실행 구성을 직접 재시작할 수 있다.** 새 Actor 조회에 필요한 F11 credential 컬럼이 dev에도 적용됐다. backend3000/디버그9229와 frontend5173은 사용자 소유이며 자동으로 시작하지 않았다.

안전한 수동 확인안:

1. 별도 브라우저와 실제 계정으로 오해하지 않을 가상 일반회원만 사용해 비밀번호 찾기를 신청한다.
2. 다른 MFA 운영자가 대상을 확인하고 사유·본인 확인 체크 후 승인한다. 응답 원문은 한번만 확인하고 사용자에게 직접 전달한다. 캡처·문서·로그·브라우저 저장소에 남기지 않는다.
3. 가상회원이 임시 비밀번호로 로그인하면 최초 변경 화면만 이용할 수 있는지 확인한다. 현재 임시 비밀번호·새 비밀번호·확인을 입력하면 전체 로그아웃된다.
4. 새 비밀번호로 정상 로그인한다. 운영자 대상 시험이 필요하면 별도 가상 운영자만 사용하고, 정상 새 로그인 뒤 기존 F17 MFA 등록/검증을 진행한다. 실제 초기 운영자 변경이나 bootstrap 재실행은 필요 없다.
5. 응답을 잃었으면 같은 operationId로 원문을 복원하지 않는다. 최신 상세/version 확인 후 명시 재발급하며 이전 임시 비밀번호와 세션은 무효가 된다.

남은 항목은 사용자의 IntelliJ 실행·수동 확인이다. 외부 메일/전달 연동·공개 운영 배포·다른 운영자 없는 오프라인 복구는 범위 밖이다. 계측 원본/usage 별도 수집, Git 쓰기, 실제 `.env` 변경은 하지 않았다.
