# F15 로그인 수단 백엔드 인계

기준: [PLAN-018 v1.0](../../docs/plans/PLAN-018-F15-login-methods.md), [F15 계약](../../docs/contracts/F15-login-methods-api.md). 사용자 “PLAN-018 v1.0 F15 승인합니다.” 범위다. **최종 build3 PASS 뒤 제품 TS/dist 동결**, frontend → 독립 QA 순서로 인계한다. dev15432는 독립 QA 후 최초1회 적용/보존까지 완료했으며 사용자 실제 Google 수용은 별도다. 기존 사용자 변경과 staged font/docs는 보존했다.

## 파일·보안 경계

신규 `src/modules/auth/login-method-{service,policy,controller}.ts`, `prisma/migrations/20261123070000_f15_login_methods/migration.sql`, `tests/f15.test.ts`, `scripts/f15-{migration-check,qa-driver,callback-check}.mjs`를 추가했다. schema/생성 Prisma, app.module, AuthService/AuthBrowserContext/Google controller, MFA 회전·HTTP 오류/header, 기존 F12 소유 fixture를 필요한 범위만 수정했다. 새 의존성·비밀 파일 생성/변경은 없다.

ACTIVE 본인만 변경한다. recovery-only/F11 제한 세션은 막고 운영자는 기존 fresh TOTP(RECENT/기존 DEV_SESSION)를 추가 확인한다. Google 이메일 불일치는 허용하되 서비스 이메일/이름은 바꾸지 않는다. 다른 User의 subject·마지막 수단·운영자 password 제거는 최종 잠긴 현재 값으로 거절한다. Google disabled면 연결/REAUTH/password 제거를 막고 정상 password가 있는 Google 해제는 허용한다.

F15 DB/쿠키는 F12 익명 flow/proof와 별도다. 하나의 LoginMethodOperation에 독립 passwordUntil과 googleUntil/sealedClaims를 보관하여 callback이 선행 비밀번호 증명을 덮어쓰지 않는다. PASSWORD_REMOVE는 양쪽 증명이 모두 필요하다. tokenHash/user/sessionHash/authVersion/context generation·operation에 묶이며 context는 SIGNED_IN으로 유지한다. 외부 OIDC 교환 중 transaction을 유지하지 않는다. 최종 순서는 context → 필요 provider/sub advisory193675 → User → MFA → Session → 수단/작업이다. 같은 User 잠금 아래 마지막 수단과 역할·상태·epoch·proof를 다시 검사한다.

ProviderIdentity INSERT/DELETE는 새 trigger가 epoch를 정확히1회 증가시킨다. 기존 password INSERT/DELETE trigger를 재사용하며 서비스 중복 증가는 없다. 기존 identity UPDATE는 계속 금지하고 runtime DELETE만 추가했다. LoginMethodEvent는 user/operation/operationId/시각만 남기는 append-only/operationId unique다. 성공한 수단 변경·epoch/이력·전체 세션 철회·작업 소비가 원자 처리되고 commit 뒤 session/binding/operation/error cookie를 지운다. DB의 이전 SIGNED_IN context를 OPEN으로 다시 열지 않는다. 실패는 수단/이력/세션을 부분 변경하지 않는다.

Google 운영자는 password+Google 연결이 있어야 로그인할 수 있다. 새 로그인은 MFA 전 GOOGLE_ONLY, 기존 TOTP 후 GOOGLE_TOTP, 복구 중 RECOVERY_ONLY다. MFA rotate는 authenticationMethod와 최초 absoluteExpiresAt을 보존한다. 등록/중요 재인증의 현재 password·새기기 proof·기기/epoch·DEV01 경계는 그대로다. Google 전용 운영자 지정은 기존 F10 제한을 유지한다. 신규 Google 가입은 provider trigger 뒤 최신 epoch로 세션을 발급한다.

## 실제 DTO·frontend 영향

경로 `/api/auth/login-methods`. 모든 body/query는 고정 allowlist다. userId/subject/issuer/returnTo는 입력으로 받지 않는다.

| API | 실제 결과 |
| --- | --- |
| GET base | `{methods:{password,google},canAddPassword,canRemovePassword,canLinkGoogle,canUnlinkGoogle}` |
| GET `/events?limit=&cursor=` | `{items:[{id,operation,createdAt}],nextCursor}`; 기본20/최대50, actor에 묶인 서명 cursor |
| POST `/reauthenticate` `{operation,currentPassword}` | `{expiresAt}`; GOOGLE_LINK/GOOGLE_UNLINK/PASSWORD_REMOVE만 |
| POST `/google/start` `{purpose,operation}` | `{authorizationUrl}`; LINK는 GOOGLE_LINK, REAUTH는 PASSWORD_ADD/PASSWORD_REMOVE만 |
| POST `/google/inspect` `{}` | `{purpose:'LINK'|'REAUTH',googleEmail:string|null,expiresAt}` |
| POST `/google/link`, `/google/unlink`, DELETE `/password` `{}` | `{reauthenticationRequired:true}` |
| POST `/password` `{newPassword,newPasswordConfirmation}` | `{reauthenticationRequired:true}` |
| POST `/cancel` `{}` | `{cancelled:true}`; session 유지 |

AuthState의 기존 authenticationMethod/loginMethods는 유지하고 assurance에 GOOGLE_TOTP를 추가했다. **session.ts strict decoder 외 mfa.ts의 PASSWORD_TOTP 판정 및 MfaPages.tsx의 같은 조건도 GOOGLE_TOTP를 수용해야 한다.** nullable googleEmail은 ‘Google 이메일 정보 없음’으로 표시하며 sub가 소유 근거다. 성공 후 상태 갱신/새 로그인, 실패 후 자동 POST 재전송0을 유지한다.

신규 오류는 METHOD_ALREADY_LINKED/IDENTITY_UNAVAILABLE/LAST_LOGIN_METHOD/ADMIN_PASSWORD_REQUIRED/METHOD_STATE_CHANGED409, METHOD_PROOF_EXPIRED410이다. 기존 세션/CSRF/MFA/Google disabled·provider 오류를 유지한다. callback은 서버 state 소속으로만 F12/F15를 판별하며 F15는 고정 `/security/login-methods/complete`로303 이동한다. 삭제/정리돼 소속을 알 수 없는 state는 기존 F12 고정 실패 경로로 안전하게 처리할 수 있다.

callback 실패 분류는 별도 HttpOnly `sh_method_error_<target>` cookie에 허용 code/짧은 만료/state hash/HMAC만 담는다. HMAC은 operation id/user/session/epoch/context generation에도 묶인다. inspect는 현재 actor/operation을 먼저 확인한 뒤 현재 flow와 서명·만료를 검증하고 안전한409/503 등을 반환한다. 인증 증명으로 사용하지 않으며 provider 원문/subject/Google 이메일/token은 error cookie에 없다. 새 reauth/start/cancel/변경 성공과 성공 callback은 이전 오류를 지운다. 이미 대체/성공한 flow의 늦은 오류는 현재 결과를 오염시키지 못한다.

OAuth/작업은 최대10분, 각 확인은5분이며 session/ID token 만료를 넘지 않는다. 만료는 즉시 사용 불가다. Google proof의 암호화 이메일 payload는 googleUntil 만료 후 기존 시작/1분 정리에서 null 처리하고, operation 전체는 technical expiry에 삭제한다. 이 마지막 payload 정리는 최종 build로 정적 확인했고 실제 만료/청소 관측은 독립 QA 범위다.

start/재인증은 합산 user/IP 각각10회/15분, callback IP30, 적용 user10이다. inspect/cancel/읽기는 기존 auth 계열100회 수준의 별도 user/IP 예산을 사용한다. F12 예산은 건드리지 않는다.

## 실제 검증·회차

cwd `backend/`, 기존 `backend.mjs test`에는 내부 build가 없다. 동일 scope 최초 실패 포함3회·성공 종료, 자동 retry0이다. QA 원본은 후속 `qa/reports/F15/runs.md`에 통합한다. 증거는 `.cache/F15/`에 있다.

| 범위 | 명령·결과 |
| --- | --- |
| schema 준비 | `node scripts/db.mjs generate dev` 최초FAIL P1012 → 합성 URL `prisma validate` 진단 동일FAIL → 누락한 신규 Event 닫는괄호만 수정한 generate2 PASS. 진단 포함 동일 schema3회, 추가 생성0/DB접속0 |
| build | `node scripts/backend.mjs build`: 1PASS(최초 제품),2PASS(callback 오류분류/REF01),3PASS(최종 만료payload/허용code·가독성). 4회차 미승인·미실행 |
| 선택 정책 | `node scripts/backend.mjs test dist/tests/f15.test.js`: 최초3개 PASS, 재실행0 |
| test migration | `node scripts/f15-migration-check.mjs test`: 최초1PASS, 07:53:13.466Z |
| 최소 실제 HTTP | `node scripts/f15-qa-driver.mjs smoke test`: 최초 네 수단변경/두proof/epoch/이력/oldcookie는 통과 후 helper가 logout204를200으로 기대해FAIL. helper 기대만 고쳐 `... remaining test` 누적2PASS(07:56:46.079Z). 통과한 네 변경 재실행0, 실패 logout/미도달 admin·signup만 실행 |
| 오류 영향만 | `node scripts/f15-callback-check.mjs test`: 최초 helper import SyntaxError(합성 SQL 따옴표, fixture/DB 시작0), 수정+문법 확인 후 누적2PASS(08:03:53.109Z). 기존 네 변경·정책·전체HTTP 반복0 |

실제 HTTP는 서명된 합성 OIDC+실 openid-client/Nest/PostgreSQL이다. LINK→REMOVE→ADD→UNLINK 각1 epoch/append-only 이력/전체 철회·성공 cookie 정리/새 bootstrap, 양 password+Google 증명 보존·이메일 변경0·정확 sub 재인증, Google 운영자 MFA rotate/절대기한 보존·운영자 password 제거 거절, F12 signup 최신 epoch를 확인했다. 원격 Google 인증으로 표시하지 않는다. 오류 영향은 타 회원 sub409/provider503·선행 PW proof 보존·null email·새 start/성공 callback/cancel 오류 clear, 변경·세션 철회0을 확인했다. 각 fixture cleanup/기존 baseline PASS다.

test migration은 소유15433/PG18.7/migrator/F01F02 identity 확인, 기존 모든 User/두version/credential/MFA/session·Google 연결/심사/F11/상태/역할/보안 이력/bootstrap·기존 CHECK/grants 보존(승인 DELETE grant2곳 제외)을 비교했다. 신규 operation/flow/event0, 한정 DELETE·identity UPDATE 거절·append-only를 확인했다. rollback 합성 probe만으로 provider/password INSERT/DELETE 각각 epoch+1·audit 중복/변조 거절·proof 필드CHECK/작업 삭제 cascade를 확인했다. dev probe/실제 계정 변경은 없다.

신규 TS3파일과 지원 스크립트/테스트는 REF01 줄바꿈·2칸 포맷을 적용했고 parser leaf token 동등성으로 whitespace-only 정리를 확인했다. node --check 및 handwritten diff 공백 검사도 통과했다. 최종 build3 이후 독립 QA 결함 근거 전 source/추가 build를 하지 않는다.

## 소유 fixture와 독립 QA 준비

`createGoogleAuthFixture`는 기존 `scripts/f12-qa-fixture.mjs`를 확장해 재사용한다. `startApi({port=0,sink})→{origin,port}`는 별도 loopback 임의 포트와 fixture별 난수 AuthConfig.secret/실test DB·실제 JWT 검증을 사용한다. ordinary3001과 달리 Google test transport가 메모리에 주입된다. 새 고정 비밀/.env/임의 IP 우회/기존 throttle 삭제는 없다. 같은 fixture 안 IP 예산은 공유하므로 각 그룹은 순차 fixture 한 개와 close/baseline으로 운영한다.

- `browser(copyFrom?)`는 소유 메모리 cookie/CSRF client/clone이다. `auth(suffix,method?,body?,headers?)`, `request(path,...)`를 사용한다. snapshot·config·code/state/token을 출력하지 않는다.
- `code(authorizationUrl,{subject?,email?,emailVerified?,fault?})→{subject,callbackPath}`. namespace는 own만, email:null을 지원한다. fault는 nonce/issuer/expired/unavailable이며 마지막은 token endpoint503 합성이다. 외부 Google 요청은 없다.
- `holdExchange()→release`, `await release.entered`, `release.waiting()`으로 실제 교환 진입을 관측하고 release한다. context 대기는 기존 `holdBrowserContext(browser)→release({revokeSession?})`, await release.waiting()이다. 단순 sleep을 경합 증거로 쓰지 않는다.
- `create(options)`, `otp(seed,offset)`, `ageFresh(user,seconds)`, `setStatus(subject,status)`, `setRole(subject,role)`, `addCredential(subject)`는 기존 소유 합성만 지원한다. 실제 MFA/승인은 실제 API를 사용한다.
- 신규 `attachIdentity(user,subject)`는 own user와 이미 발급한 own subject만의 충돌 사전조건이다. 정상 INSERT/epoch trigger를 사용하며 product 연결 성공이라고 표시하지 않는다.
- 신규 `inspectMethodOperation(browser)`는 operation/expired, passwordProofLive/googleProofLive/googleClaimsStored, errorCookiePresent/currentBrowser/currentSession bool만 반환한다. hash/token/Google 이메일/원문은 없다. `expireMethodProof(browser,'password'|'google')`는 own proof deadline을 createdAt+1ms로 당기는 사전조건이며 전체 작업 기한이나 trigger를 해제하지 않는다.
- `inspectUser`/`inspectBrowser`는 기존 안전 상태/count만, `inspectSubject`는 own Google 계정만이다. 일반 `budget()`은 F12/기존 auth IP 예산용이며 F15 operation 예산을 반환한다고 가정하지 않는다. 필요한 F15 예산은 고정10/30/100 범위와 실제 요청 수를 구분한다.
- close는 own method operation/events(연쇄 flow 포함)·새 Google 연결·기존 합성 자료를 정리하고 기존 baseline을 비교한다. flow/proof/Google 이메일·코드/임시원문은 메모리 외 출력0이다. 다른 fixture/DB 작업과 병렬 실행하지 않는다.

남은 독립 범위는 잘못된/재사용/만료·actor/session/generation 교체 증명, 양 수단 동시 제거/역할·정지/F11과 경합, 만료 Google payload의 실제 정리, 새 오류 cookie 변조/지연, 실제 UI/키보드/좁은 화면 및 실제 Google 사용자 수용이다. 기존 성공 범위와 공유 한도는 위 회차를 재사용한다.

## 서비스·dev/사용자 순서

최종 ordinary QA API는 `node scripts/backend.mjs start test > .cache/F15/api-final-test.log 2>&1`, PID **23655**, exec session **48206**, cwd `/Users/jason/sourceCode/space-hub/backend`, target test/Google enabled=false·ready200이다. 중간 build2 PID22666/session37259는 최종 build3 전 owner 종료했고 listener 없음 후 최종 서비스만 시작했다. QA 요청 종료/cleanup 완료 후 owner가 최종 API를 정상 종료한다.

사용자3000/9229 listener 없음 사전 확인, 사용자3000/5173/9229 조작0이다. **새 source가 F15 테이블을 읽으므로 독립 QA→root 요청의 dev15432 migration/보존 적용 전 IntelliJ backend를 먼저 재시작하지 않는다.** 예정 dev 명령은 `node scripts/f15-migration-check.mjs dev`이며 아직 실행하지 않았다. 실제 Google 설정/기존 key/enabled값은 읽어 출력·덮어쓰기·재생성하지 않았다. 새 의존성/Git/별도usage수집0, OPS04 활성 충돌에 따른 정량 집계 불가는 root 기록을 따른다.


## 최종 독립 QA·dev 적용·서비스 종료

독립 QA는 추가 API proof/concurrency/actors/errors 각각 최초1회 PASS, 각 fixture.close/기존 baseline 보존 PASS를 인계했다. UI workflow/errors/late도 최초1회 PASS이며1440 상단 정렬 diff0/360 가로 overflow0·프로필 close·원문 잔존0이다. 실제 googleClaimsStored=false/PW proof 유지로 만료 payload 정리를 관측했고, 양 수단 동시 제거·동일 sub 경합1승자, entered 뒤 상태/역할/F11 및 실제 blocker 후 철회 거절, signed error 변조/늦은 오류 오염0을 확인했다. 기존 개발자 성공 범위를 재실행한 것으로 집계하지 않으며 상세 시나리오·회차는 QA 원본을 따른다. 실제 Google 인증은 여전히 실행하지 않았다.

### dev15432 최초1회 적용·보존

root 요청 후 실제 `scripts/f15-migration-check.mjs dev` 분기를 읽어 test 외에는 synthetic probe가 실행되지 않음을 확인했다. 사용자3000/9229 listener가 사전·완료 후 없었고 사용자 프로세스를 시작·종료하지 않았다.

실제 명령은 `node scripts/f15-migration-check.mjs dev > .cache/F15/migration-dev-1.log 2>&1`, cwd `backend/`, **최초1회 PASS/exit0**, **2026-11-23 08:45:44.035Z (17:45:44 KST)**다. 내부 실행은 `node scripts/db.mjs deploy dev`다. 소유 space-hub-local loopback15432/PG18.7 digest·볼륨·네트워크, migrator/DB/F01F02 identity 확인 후 baseline을 메모리에만 두고 전후 비교했다.

기존 모든 User/두version/status/role/credential/MFA/session·Google identity·심사/F11/상태/역할/보안 이력/bootstrap와 기존 CHECK를 보존했다. 기존 grant는 승인된 provider/password DELETE 추가 두 곳을 제외하고 보존했으며 새 DELETE 허용·identity UPDATE 거절·append-only 이벤트 SELECT/INSERT 및 UPDATE/DELETE 거절·기존 bootstrap/migration/schema 권한 제한도 확인했다. 새 operation/flow/event는0건, 기존 authenticationMethod/identity 연결은 그대로다. provider epoch trigger는 추가만 했고 기존 User epoch를 backfill하거나 기존 credential/MFA를 변경하지 않았다.

`singleEpochAndAppendOnlyProbe:NOT_RUN_DEV`는 의도한 미실행이다. test에서 이미 확인한 probe/새 trigger 동작은 재실행하지 않았다. dev 합성 probe·실사용자 상태/비밀번호/MFA 변경·reset/bootstrap·generate/build4·선택/HTTP 성공 검사 반복은0이다. 실제 Google 환경 파일 값을 읽어 출력·덮어쓰기·재생성하지 않았다.

### QA API 종료와 사용자 재실행

QA가 모든 요청/fixture·임의 API 종료·cleanup을 확인한 뒤 owner가 ordinary API3001 PID23655의 cwd/dist main 명령/listener 소유를 다시 확인하고 SIGTERM 종료했다. exec48206 종료·3001 listener 없음, 완료 후 재확인 시각 **08:45:50Z**다. launcher exit1은 의도한 자식 SIGTERM 종료이며 제품 검사 실패가 아니다. 현재 QA ordinary3001은 **중지**, 사용자3000/9229도 listener가 없고 사용자5173은 조작하지 않았다.

**이제 F15 dev schema가 준비됐으므로 사용자가 기존 IntelliJ backend 구성을 직접 재시작할 수 있다.** F12에서 준비한 Google client/redirect/key 설정을 그대로 재사용하며 F15용 새 키·패키지·환경 파일 준비는 필요 없다. 실제 값을 채팅이나 로그로 공유하지 않는다.

사용자 수동 확인은 가상 일반회원으로 기존 비밀번호 확인 → 서비스 이메일과 다른 미연결 Google 계정 인증 → 연결 확인 → 전체 로그아웃 → 원하는 수단으로 새 로그인을 먼저 확인한다. 이미 다른 User에 연결된 Google이면409로 거절하며 자동 병합하지 않는다. Google 전용 가상회원은 정확한 기존 Google REAUTH 후 새 비밀번호/확인을 추가한다. 비밀번호 제거에는 현재 PW와 남길 Google 증명이 모두 필요하고 마지막 수단/운영자 password는 제거할 수 없다. 운영자 Google 로그인은 먼저 본인 password+fresh MFA로 연결하고, 새 Google 로그인 뒤 기존 TOTP까지 완료해야 관리 기능을 쓸 수 있다. 성공 때 모든 세션이 종료되는 것은 정상 동작이다.

최종 상태는 **구현·자동 QA·test/dev 보존 적용 완료 / 사용자 실제 Google·IntelliJ 수용 대기 / Git 전송 미실행**이다. OPS04 활성 충돌에 따른 F15 독립 정량 집계 불가는 root 기록을 유지하며 별도 수집하지 않았다.
