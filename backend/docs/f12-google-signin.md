# F12 Google 인증·가입 백엔드 인계

기준: [PLAN-017 v1.0](../../docs/plans/PLAN-017-F12-google-signin.md), [F12 API 계약](../../docs/contracts/F12-google-auth-api.md). 사용자 “승인합니다.” 범위의 backend 구현과 제한 검증을 마쳤다. 최초 제품 TS/build3 인계 후 독립 QA에서 재로그인 회귀를 확인했다. 사용자 추가 승인에 따른 재로그인 build4와 F11/F08 binding 정리 build5 PASS 후 제품 TS/dist를 다시 동결했고 실패했던 회귀만 QA에 인계한다. **dev15432 migration 최초1회 적용/보존 PASS, 실제 Google 인증은 미검증**이다. 이후 사용자가 dev client ID/secret 입력 완료·enabled=false 유지를 보고했으며 해당 파일은 다시 열거나 덮어쓰지 않았다.

## 변경 범위와 실제 동작

- `src/modules/auth/google.controller.ts`, `google.service.ts`, `google-provider.ts`, `google-crypto.ts`: Authorization Code/OIDC, 실제 openid-client6.9.1 검증, 일회 callback/proof와 가입, 고정 redirect·암호화 payload·정리.
- `auth-browser-context.ts`, `auth.service.ts`: browser context/generation 직렬화, PASSWORD/GOOGLE 공통 세션 발급, AuthState 필드. 기존 세션/MFA/F11 정책을 유지한다.
- `pending-member.ts`, `prisma/schema.prisma`, `20261123040000_f12_google_auth/migration.sql` 및 생성 Prisma: identity/context/flow/proof, Session.authenticationMethod 기본 PASSWORD, GOOGLE_SIGNUP source의 목록·필드CHECK·runtime trigger 세 곳 확장. 기존 공통 reason SIGNUP_PENDING_APPROVAL을 재사용한다.
- `app.module.ts`, `common/http/configure.ts`, `error.filter.ts`: DI/컨트롤러, Google 경로 no-store/no-cache와 no-referrer, 안전 오류.
- `scripts/google-settings.mjs`, `google-prepare.mjs`, `.env.google.example`, `scripts/backend.mjs`, `tsconfig.json`, package/lock: 설정·실행 로딩과 정확한 의존성 pin. 새 의존성은 openid-client6.9.1 한 개이며 전이 jose/oauth4webapi도 lock에 기록한다.
- 선택 테스트 `tests/f12.test.ts`, 도구 `scripts/f12-migration-check.mjs`, `f12-qa-fixture.mjs`, `f12-qa-driver.mjs`.

Google callback GET은 서비스 세션 cookie를 발급하지 않는다. 검증된 일회 증명만 만들고 `/auth/google/complete` 또는 `/auth/google/failed`로303 이동한다. 익명 Origin/CSRF POST finish에서 기존 sub 로그인 또는 REGISTER_PENDING 전이가 일어난다. POST signup은 원자적으로 User/identity/Google 출처 첫 심사·이력/SELF_ONLY 세션을 만들고 증명을 소비한다. 이름·이메일은 필수, 부서는 선택이다. 정상화 가능한 verified provider 이메일은 서버에서 고정하고, 없으면 연락 이메일을 입력받되 소유 확인 완료라고 표시하지 않는다.

기존 email 일치 자동 연결·병합·로그인은 없다. 기존 sub만 로그인하며 provider 이메일 변경도 User.email/name에 자동 반영하지 않는다. 신규 회원은 MEMBER/PENDING/credential0이다. PENDING/REJECTED는 SELF_ONLY, ACTIVE MEMBER는 일반 이용, SUSPENDED/WITHDRAWN은 발급 거절이다. Google SUPER_ADMIN 또는 mustChangePassword 계정에는 Google 세션을 발급하지 않는다. F10 직접 credential 조건/F11 현재 비밀번호·임시 비밀번호/기존 TOTP와 DEV01을 우회하지 않는다.

잠금은 context → provider/sub advisory namespace193675 → 정렬 User → MFA → Session → flow/proof 소비다. 기존 관리 namespace193674와 분리했다. 외부 token 교환 동안 DB/User 잠금을 유지하지 않는다. password login은 검증 전 context generation과 최종 generation이 일치할 때만 성공하고 context를 SIGNED_IN으로 닫는다. callback이 늦게 proof cookie를 쓰더라도 다른 의도로 바뀐 generation은 사용할 수 없다. 로그아웃은 없거나 만료된20분 context 때문에 정상8h 세션 철회를 막지 않는다. 기존 관리 서비스 잠금 순서는 바꾸지 않았다.

## frontend DTO·오류·DI

기존 AuthState에 항상 다음을 추가한다.

```ts
authenticationMethod: null | 'PASSWORD' | 'GOOGLE';
loginMethods: { password: boolean; google: boolean };
```

anonymous는 null/false/false다. Google MEMBER assurance는 GOOGLE_ONLY, 기존 PASSWORD_ONLY/PASSWORD_TOTP/RECOVERY_ONLY는 유지한다. Google 계정에서는 password false/google true, 직접 계정에서는 true/false다. F15 연결은 없고 모순 조합은 decoder에서 거절해야 한다. 기존 F11 passwordChangeRequired/passwordChangeExpiresAt·MFA freshnessPolicy도 그대로다. F08 심사 source decoder에 GOOGLE_SIGNUP을 추가해야 한다.

| API | 실제 반환 |
| --- | --- |
| GET `/api/auth/providers` | `{google:{enabled:boolean}}` |
| POST `/api/auth/google/start` `{}` | `{authorizationUrl}`; `/auth/session`에서 준비한 binding cookie 재사용 |
| GET `/api/auth/google/callback` |303 고정 경로, app session cookie0 |
| POST `/api/auth/google/finish` `{}` | `{nextAction:'SIGNED_IN',auth}` 또는 `{nextAction:'COMPLETE_PROFILE',profile:{email:string|null,emailReadOnly:boolean},expiresAt}` |
| POST `/api/auth/google/signup` `{name,email,department?}` |201 `{nextAction:'PENDING',auth}` |
| POST `/api/auth/google/cancel` `{}` |204, 현재 binding flow/proof만 취소 |

현재 로그인 상태를 초기 helper가 발견하면 기존409 SIGNUP_NOT_ALLOWED, context SIGNED_IN/최종 세션 cookie 검사는409 SIGNIN_NOT_ALLOWED다. 두 경우 모두 자동 계정 전환/연결을 하지 않는다. 이 실제 구분은 root에 계약 정합 메모로 인계했다. OAUTH_RESTART_REQUIRED409는 bootstrap/의도 재시작, OAUTH_FLOW_INVALID/OAUTH_EXPIRED400은 흐름 실패, MEMBER_UNAVAILABLE/OAUTH_LOGIN_METHOD_UNSUPPORTED403은 상태/수단 제한이다. callback은 원문 없이 고정 실패 경로로만 이동한다. code/provider 원문/claim/토큰은 오류나 로그에 복사하지 않는다. POST 자동 retry는 하지 않는다.

`AppModule.register(runtime, authConfig?, mfaConfig?, googleConfig?)`는 마지막 선택 인자를 추가해 기존3인자 호출을 보존한다. AuthService constructor는 기존3인자를 유지하며 browser service를 소유한다. 공유 issueSession은 서비스 내부 transaction용이고 공개 임의 userId API가 아니다. testTransport는 target test에서만 주입 가능하다. production/dev는 고정 Google issuer/endpoints/JWKS이며 설정으로 임의 issuer를 받지 않는다.

## 실제 검증·누적 회차

명령 cwd는 `backend/`. test runner는 build를 내부 실행하지 않는다. 자동 retry0이며 성공한 범위는 반복하지 않았다. 원본 로그는 `backend/.cache/F12/`, 독립 QA 회차 원본은 `qa/reports/F12/runs.md`에 후속 통합한다.

| 범위 | 명령·결과 | 누적 |
| --- | --- | --- |
| registry/설치 | `pnpm view openid-client@6.9.1 version engines dependencies --json`, `pnpm add --save-exact openid-client@6.9.1 --reporter append-only` | view 사전 명령 `--dir .` 해석 EACCES 실패 후 정확 명령 성공, 실제 install1PASS |
| private 설정 준비 | `node scripts/google-prepare.mjs dev`, `node scripts/google-prepare.mjs test` | 각 최초1PASS, 새 파일0600/false·생성 key만, 실제 client0 |
| Prisma 생성 | `node scripts/db.mjs generate dev` |1PASS, DB 접속/적용 없이 생성만 |
| build | `node scripts/backend.mjs build` |1FAIL →2PASS →3PASS(마지막),4미실행 |
| 신규 정책/OIDC | `node scripts/backend.mjs test dist/tests/f12.test.js` | 최초3개 중2PASS/설정1FAIL |
| 실패한 설정만 | `node scripts/backend.mjs test --test-name-pattern='F12 configuration' dist/tests/f12.test.js` |2회차1PASS; 기존2개 반복0 |
| 선택 영향 | `node scripts/backend.mjs test --test-name-pattern='F11 real AuthService defaults\|DEV01 AuthService DI' dist/tests/f11-service.test.js dist/tests/dev01-policy.test.js` |2개 최초1PASS |
| test migration | `node scripts/f12-migration-check.mjs test` |최초1PASS, 2026-11-23 05:22:57.257Z |
| 최소 실제 HTTP | `node scripts/f12-qa-driver.mjs smoke test` |1FAIL →2FAIL →3PASS, 2026-11-23 05:27:55.799Z;4미실행 |

build1 실패는 openid-client FetchBody의 Uint8Array<ArrayBufferLike>와 Node fetch BodyInit 타입 차이다. byte array를 복사 ArrayBuffer로 정규화하여 unsafe cast 없이 build2에서 통과했다. 선택 설정 실패는 공백 포함 합성 secret이 실제 허용 형식과 달랐기 때문이며 테스트 입력만 고쳤다. 실제 서명/JWKS/RS256·nonce/issuer/audience/만료/미래iat/서명불일치/ID token 누락·PKCE/state·code 교환 retry0 두 항목은 최초 통과했다.

HTTP1은 callback/profile 구간 실패이며 첫 로그에 상세 status가 없어 그 회차의 정확한 실패 응답은 미확정이다. 이후 정적 확인한 advisory SQL의 native 반환·인자 문제를 기존 helper와 같은 `SELECT 1 FROM pg_advisory_xact_lock(..., value::int)`로 고쳤다. **이 제품 수정은 build3 전에 했다:** source 14:26:20KST → dist14:26:21, source/dist 모두 동일 SQL이다. HTTP2에서 callback303완료·finish200은 확인했으나 fixture 이메일 localpart77자가 기존64자 제한에 걸려 emailReadOnly 기대가 실패했다. mjs 기본 합성 이메일만 적합한40자로 고친 후 HTTP3에서 전체 통과했다. build3 이후 제품 TS/dist 직접 수정0이며 추가 build 승인은 사용하지 않았다.

실제 HTTP는 합성 메모리 OIDC issuer transport와 실제 서명 openid-client·Nest·PostgreSQL 경계다. Google 외부 요청이나 실제 Google 계정으로 통과했다고 표시하지 않는다. callback proof-only, 신규 PENDING/credential0/source, 동일 sub 재로그인/email 자동 변경0, context 만료 후 logout204, 기존 PASSWORD 로그인, 소유 cleanup·기존 baseline 보존을 확인했다. ACTIVE는 소유 fixture 사전조건이며 실제 운영자 승인 흐름 실증은 독립 QA 추가 범위다. 추가 동시성/취소/일회 재사용·상태/MFA/F11 변형은 QA가 기존 성공 증거와 구분해 검사한다.

test migration은 owned15433/PG18.7/F01F02/migrator identity 확인 후 기존 User/두version/credential/MFA/session/심사·보안·상태·역할·F11 이력/bootstrap와 grants·변경대상 외 CHECK 보존, Session 기존 PASSWORD 기본값·identity backfill0·임시행0을 대조했다. runtime 소유 rollback probe만으로 GOOGLE_SIGNUP source INSERT/credential0/authVersion0/statusVersion1·provider unique/UPDATE DELETE 거절·잘못된 session method CHECK를 확인했다. dev는 아직 실행하지 않았다.

신규 mjs 5개의 가독성 정리는 whitespace만 적용하고 TypeScript parser leaf token 동일성을 확인했다. 이 보조 정리 도구는 최초 괄호 SyntaxError → 단순 scanner의 template 표현식 비교 불일치로 쓰기 전 중단 → parser leaf token 비교로3회차 PASS였다. 앞2회 파일 변경0, 제품 TS 변경0이며 의미 있는 검사는 재실행하지 않았다. 정리 후 각 `node --check` PASS. 별도 검증 한도 초기화로 표시하지 않는다.

## 독립 QA fixture

`import { createGoogleAuthFixture } from '../backend/scripts/f12-qa-fixture.mjs'`의 실제 도구다. QA는 frontend 완료 후 root 직렬 지시에 따라 소유 fixture 한 개만 사용한다.

```js
const fixture = await createGoogleAuthFixture();
const { origin, port } = await fixture.startApi({ port: 0, sink: safeLogSink });
const browser = fixture.browser();
await browser.auth('session');
const started = await browser.auth('google/start', 'POST', {});
const { subject, callbackPath } = fixture.code(started.body.authorizationUrl, {
  // subject 생략 시 새 소유 namespace, email 생략 시 적합한 합성 이메일
  emailVerified: true
});
await browser.request(callbackPath); // code/state는 메모리만, 출력/trace/PNG0
await browser.auth('google/finish', 'POST', {});
await fixture.inspectSubject(subject);
await fixture.close();
```

- `startApi({port=0,sink=()=>{}})`는 실제 built AppModule+실test DB를 loopback 임의 포트에서 실행한다. 실제 HTTP에서 Origin은 항상5174이고 callback redirectUri도5174다. OIDC의 고정 URL을 메모리 test transport로 가로채며 실제 서명·JWT 검증은 재사용한다. 외부 issuer 서버나 테스트용 원문 발급 endpoint를 노출하지 않는다. ordinary API3001과 다른 임의 포트를 쓸 수 있다.
- `browser.request(path,method='GET',body?,headers?)`, `.auth(suffix,...)`는 수동303 처리/메모리 cookies·CSRF를 지원한다. `.snapshot()`에는 쿠키/CSRF가 있으므로 로그·tool·보고서에 넘기지 않는다. 이 간이 client는 cookie path/expiry를 실제 Chrome처럼 강제하지 않으므로 실제 브라우저 경계와 구분한다.
- `code(authorizationUrl,{subject?,email?,emailVerified=true,fault?})`는 `{subject,callbackPath}`를 메모리에 반환한다. subject는 fixture.namespace 하위만 허용한다. fault는 nonce/issuer/expired 합성 장애다. `.config`도 synthetic key가 있는 메모리 객체이므로 직렬화/출력하지 않는다.
- `holdExchange()` → idempotent release function을 반환한다. `await release.entered`는 유효한 합성 code/PKCE를 확인한 **실제 token 교환 transport 진입** 시 resolve된다. `release.waiting()`은 진입 후 아직 해제하지 않았는지 bool이다. 먼저 callback 요청을 시작하고 entered를 기다린 다음 취소/다른 로그인을 처리하고 release한다. sleep만으로 진입·경합을 증명하지 않는다. timeout/실패 시 finally에서 release하고 fixture.close한다. 이 신호는 외부 교환 진입이며 Guard 통과나 특정 DB lock 대기를 별도로 증명하지는 않는다.
- 각 fixture는 런타임 메모리의 독립 난수 AuthConfig.secret을 AppModule에 명시 주입한다. target/test origin·실제 IP·제한값은 유지한다. start IP10/15분 등의 HMAC counter가 fixture 사이에 격리되며 포트로 예산이 분리된다고 가정하지 않는다. 같은 fixture 안에서는 모든 browser가 여전히 IP 예산을 공유한다. secret·설정 객체를 출력하지 않는다. auth_throttles 기존/전역 counter 삭제는0이며 그룹별 순차 fixture 하나와 close/baseline으로 운영한다. `budget()`은 start/callback/finish/bootstrap/signup/mfa/passwordLogin 각각 `{count,remaining,limit}`와 resetAt만 반환한다. finish binding별10 제한과 가입 email별3/MFA account별5 제한도 그대로이며 이 IP 예산 표와 구분한다.
- `create(options)`는 기존 소유 F11/F09/F17 합성 회원 생성이며 role/status/credential/name/department를 받는다. 반환하는 합성 password는 API 호출 메모리에서만 사용한다. `otp(seed,offset=0)`는 기존 F11→F17 helper를 그대로 재사용하고 offset은 -1/0/1만 허용한다. `ageFresh(user,seconds=300)`도 기존 helper이며 fixture.create로 만든 회원에만 적용한다. 실제 운영자 심사는 create({role:'SUPER_ADMIN'}) → 실제 password login → enrollment/start(password) → enrollment/confirm(enrollmentId,otp(secret)) → 실제 F08 승인 API를 사용한다. MFA 인증 완료를 fixture가 직접 표시하지 않는다.
- `inspectSubject(subject)`는 소유 Google 계정의 id/status/role/두version/credentialCount/reviews만 반환하고 그 소유권을 등록한다. `setStatus(subject,status)`는 소유 합성 사전조건으로 ACTIVE/SUSPENDED/WITHDRAWN/REJECTED만, `setRole(subject,'MEMBER'|'SUPER_ADMIN')`도 해당 소유 Google 회원만 바꾼다. 이는 복원/비정상 상태에 대한 방어 검증용으로 실제 F10 역할 지정 성공이나 audit 실행이라고 표시하지 않는다. 정상 trigger/version을 유지하며 trigger를 해제하지 않는다.
- `addCredential(subject)`는 credential이 없는 소유 Google 회원에만 런타임 난수 hash를 추가하는 합성 legacy/dual-method 사전조건이다. 비밀번호/hash를 반환하지 않고 credential 중복은 거절한다. 제품 F15 연결 기능을 추가한 것이 아니다. F11 제한을 구성하려면 이후 **실제 public reset request → 다른 소유 MFA 운영자의 실제 F11 승인**을 사용한다. 임시 원문은 해당 API 응답 메모리에만 두고 mustChangePassword를 직접 true로 조작하지 않는다. 기존 Google-only 계정의 F11 제외와 이 합성 dual-method 상태의 Google 우회 거절을 구분한다.
- `inspectUser(userOrId)`는 이미 소유권이 있는 local/Google 회원의 status/role/양version/credentialPresent/mustChangePassword/temporaryExpired/resetRequestPresent/factorState와 session total/revoked/timeValidNonrevoked 수만 반환한다. 원문/hash/token은 반환하지 않는다. timeValidNonrevoked는 epoch/상태/MFA를 포함한 실제 인증 판정이 아니므로 API 결과와 구분한다.
- `inspectBrowser(browser)`는 fixture.browser로 만든 browser만 허용한다. context는 present/phase/generation/expired, flows는 total/started/processing, 현재 proof는 present/phase/expired/currentGeneration, 현재 session은 present/revoked/epochMatches/expired/authenticationMethod만 반환한다. 식별자·hash·쿠키·token·payload는 없다. 이 메타데이터도 실제 AuthService 허용 판정을 대신하지 않는다. `expireContext(browser)`는 own binding만 만료시킨다.
- `close()`는 API를 닫고 own context/flow/proof·Google identity·가입 자료와 기존 합성 helper 자료만 지우며 기존 전체 baseline을 대조한다. 임시 credential/hash/token을 원문으로 반환하지 않는다. 다른 fixture/DB 작업과 병렬 실행하지 않는다.

## private 설정 준비와 사용자 실제 설정 순서

이번에 실제 실행한 준비 명령은 `node scripts/google-prepare.mjs dev`와 `... test`다. `backend/.env.google.dev`, `.env.google.test`를 각각0600으로 생성했고 당시 enabled=false·실제 client ID/secret 미입력이었다. 이후 사용자는 `.env.google.dev`에 client ID/secret을 직접 입력하고 enabled=false를 유지했다고 보고했다. 그 실제 파일을 다시 읽거나 출력·재생성하지 않았다. prepare는 기존 파일을 덮어쓰지 않는다. 생성된 **GOOGLE_FLOW_ENCRYPTION_KEY는 사용자가 수정·공유·삭제하지 않는다.** 미완료 flow/proof가 무효가 되므로 임의 재생성하지 않는다. 실제 파일은 Git/Docker에서 제외된다.

1. 독립 QA 후 root가 dev migration/보존을 요청하고 적용 결과를 알리기 전까지 사용자의 backend3000/9229는 재시작하지 않는다. F12 source는 새 컬럼/테이블을 읽는다.
2. 사용자 Google Cloud Web application client 설정은 [설정 안내](../../docs/google-oauth-setup.md)를 따른다. redirect는 `http://127.0.0.1:5173/api/auth/google/callback` 정확히 하나를 우선 등록한다. localhost/127.0.0.1을 섞지 않는다.
3. 로컬에서 **backend/.env.google.dev**에 GOOGLE_CLIENT_ID와 GOOGLE_CLIENT_SECRET 두 값을 사용자가 직접 입력한다. GOOGLE_REDIRECT_URI와 생성 GOOGLE_FLOW_ENCRYPTION_KEY는 유지한다. 채팅·스크린샷·Git·frontend env로 보내지 않는다.
4. Google 준비와 dev migration 완료 후 GOOGLE_OAUTH_ENABLED=true로 바꾸고 사용자가 기존 IntelliJ backend 실행 구성을 직접 재시작한다. scripts/backend.mjs는 Google 설정도 먼저 검증한다. 잘못된 true 설정은 안전하게 시작 실패하며 실제값을 출력하지 않는다.
5. 직접 로그인 기본 동작·Google 동의/취소·가상 신규 PENDING→운영자 승인→Google 재로그인을 사용자가 확인한다. 현재는 실제 Google/실사용자 수용 미검증이다. test 파일은 합성 전용이며 dev key/client를 복사하지 않는다.
6. 해제하려면 backend를 직접 중지하고 GOOGLE_OAUTH_ENABLED=false로 바꾼 뒤 재시작한다. 기존 identity/회원/세션을 삭제하거나 bootstrap/reset을 실행하지 않는다. Google 전용 사용자는 신규 Google 로그인을 할 수 없음을 구분한다.

## 소유 서비스·남은 순서

최초 ordinary QA API는 `node scripts/backend.mjs start test > .cache/F12/api-test.log 2>&1`, PID44142, exec session40767, cwd `/Users/jason/sourceCode/space-hub/backend`, `127.0.0.1:3001`이다. Google enabled=false, 시작 전 listener 없음/시작 후 ready200·소유 cwd 확인. 해당 최초 서비스는 재로그인 수정 전 owner가 정상 종료했다. 현재 build4 서비스는 아래 후속 기록을 따른다. fixture.startApi 임의 listener는 fixture.close가 닫는다. 사용자3000/5173/9229는 시작·정지하지 않았다.

frontend 최종 PASS 인계를 받았으며 다음 단계는 이 fixture 보완 인계 후 root gate에 따른 독립 QA, root 별도 요청에 따른 dev15432 migration 최초 적용·보존, 사용자 IntelliJ 실제 Google 인증 수용이다. 이번 원격 Google token 교환0·실계정 password/status/role/MFA 변경0·계측 별도수집0·Git 쓰기0이다. OPS04 활성 충돌로 F12 정량 집계 불가 상태는 root 기록을 따른다.


### QA helper 보완 기록

root 요청으로 `scripts/f12-qa-fixture.mjs`와 이 문서만 보완했다. 실제 교환 entered 신호·소유 계정 사전조건/안전 관측·기존 MFA/OTP helper·독립 난수 AuthConfig.secret 주입을 추가하고, 새로 허용한 소유 Google credential/F11/MFA/역할 사전조건의 cleanup도 own generated id에 한정해 확장했다. `node --check scripts/f12-qa-fixture.mjs` 최초1회 PASS, helper export/기존 위임 메서드·소유권/SQL 필드·삭제 대상은 읽기 검토했다. helper를 DB에서 실행하거나 기존 HTTP3/제품 검사/build를 다시 실행하지 않았다. 따라서 보완 helper의 실제 경합·관측 결과는 독립 QA에서 검증할 범위이며 이번 문법 검사로 PASS라고 확대하지 않는다. 당시 일반 API3001은 PID44142/session40767이었으며 현재 build4 서비스 정보는 아래 후속 기록을 따른다.


## 추가 승인: F06 재로그인 회귀 최소 복구

독립 QA 첫 회귀 범위(2026-11-23 05:49:58Z)는 유효 PASSWORD session+세션 CSRF의 POSTlogin에409 SIGNIN_NOT_ALLOWED를 확인했다. F06의 재로그인200/기존 브라우저 세션 철회 계약과 충돌하므로 PASS로 표시하지 않았다. 사용자 **“재로그인 최소 수정과 추가 빌드 1회(누적 4회차)를 승인 합니다.”** 승인 후 다음 최소 변경만 수행했다.

- `auth-browser-context.ts`: `snapshot(request,allowSignedIn=false)`를 추가했다. Google/익명 caller는 기본false를 유지한다.
- `auth.service.ts`: 처음에 서버가 검증한 old actor가 있을 때만 PASSWORD login의 snapshot/최종 lock에서 SIGNED_IN을 허용한다. context captured generation 비교는 그대로다. 정렬 User→MFA 뒤 이전 Session을 FOR UPDATE하고 owner/tokenHash/issuedVersion·실제 actor의 현재 epoch/철회/만료를 다시 검사한다. 초기 old 검증 후 철회된 요청이 익명 새 로그인으로 승격하지 못하며 실패는 SESSION_INVALID401로 중단한다. 성공은 이전 철회·새 INSERT·context generation 전이가 같은 transaction이다. request body/query 우회 flag는 없다.
- 인증된 GETsession도 없는/만료된 browser context를 bootstrap한다. 기존 service session의 idle/absolute 시각은 늘리지 않으며 현재 유효 context generation을 바꾸지 않는다.

추가 실제 명령 `node scripts/backend.mjs build > .cache/F12/build-4.log 2>&1`은 승인된 **누적4회차 단1회 PASS/exit0**,5차 미실행이다. 기존 HTTP3·서명/OIDC·영향 PASS·migration은 반복하지 않았다. 이 수정의 실제 재로그인/중간 철회/만료 context 복원은 독립 QA 회귀2회차에서 확인할 범위이며 build PASS를 실제 HTTP PASS로 확대하지 않는다.

QA 보조 API도 소유 fixture에 최소 추가했다. `fixture.browser(existingOwnedBrowser)`는 cookie/CSRF 메모리 복사 client를 만들며 원문을 출력하지 않는다. 새 client는 같은 context를 가리키므로 context가 독립됐다고 가정하지 않는다. 재로그인 전 clone을 보관하여 이후 이전 쿠키401/새 쿠키200을 각각 확인할 수 있다.

`const release = await fixture.holdBrowserContext(browser)`는 own context row만 잠근다. `await release.waiting()`은 해당 backend PID를 실제 blocker로 기다리는 PG 요청이 존재하는지 bool만 반환한다. initial old 검증 뒤 snapshot context 대기를 확인한 다음 `await release({revokeSession:true})`하면 같은 own 현재 세션만 정상 SQL로 철회하고 context generation은 바꾸지 않은 채 commit한다. 이후 최종 old 검사 거절을 관측할 수 있다. 옵션 생략은 변경 없이 release다. 다른 회원/세션·원문/hash/PG PID/SQL은 반환하지 않는다. User 잠금은 context 뒤에 획득한다. Prisma statement timeout2초보다 오래 보류하지 않고, finally에서 release하거나 fixture.close한다. 이 신호는 context lock 대기이며 최종 issueSession 내부 도달을 별도로 증명하지 않는다. `node --check scripts/f12-qa-fixture.mjs` PASS, 실제 helper DB 실행은 QA가 담당한다.

최초 API PID44142의 cwd/명령/3001 listener 소유를 재확인하고 SIGTERM으로 종료했으며 exec40767 종료·listener 없음 확인 후 새 빌드로 재시작했다. 현재 명령은 `node scripts/backend.mjs start test > .cache/F12/api-test-build4.log 2>&1`, PID **61330**, exec session **49485**, cwd `backend/`, target test/Google enabled=false, ready200이다. 사용자3000/5173/9229는 조작하지 않았고 dev migration·사용자 dev 설정 열람/수정0을 유지한다. QA가 완료하면 owner가 서비스 종료한다.


### build4 독립 QA 및 추가 승인 대기 중 서비스 종료

독립 QA 인계: 재로그인2회차 PASS(이전 쿠키401/새 쿠키200, 만료 context bootstrap·GET idle 불연장·실제 blocker 뒤 old 중간 철회401/신규 session0), context/races 최초 PASS. F11 변경 성공 뒤 새 로그인409 및 F08 실제 반려→재신청 성공 뒤 Google start409는 각각 최초 FAIL로 정적 회귀가 실제 확인됐다. 해당 성공 응답의 binding cookie clear 최소 복구/build5는 추가 승인 전이므로 수정·컴파일하지 않았다. QA의 fixture.close/baseline 완료 통보 뒤 대기 서비스만 정리했다.

2026-11-23 06:12:06Z owner가 build4 API3001 PID61330의 cwd/명령/dist main/listener 소유를 재확인하고 SIGTERM 종료했다. exec49485 종료·3001 listener 없음 확인. launcher exit1은 의도한 자식 SIGTERM 종료이며 제품 검사 실패가 아니다. 사용자3000/5173/9229·dev 환경 파일·DB는 조작하지 않았다. 현재 ordinary API3001은 **중지 상태**, dev migration도 **미적용**이다. 재개는 사용자 추가 승인 후 root 인계 순서를 따른다.


## 추가 승인: F11 변경/F08 재신청 성공 후 binding 정리

사용자 “승인합니다.”로 직전 두 성공 응답의 최소 복구와 추가 build1회(누적5)가 승인됐다. 제품 수정은 다음3파일뿐이다.

- `auth-browser-context.ts`의 `clearBinding(response)`는 기존 target별 cookie 이름과 동일 HttpOnly/SameSite=Lax/secure/path=/api로 binding cookie만 삭제한다. DB context row·SIGNED_IN phase·generation은 바꾸지 않는다.
- `password-change.service.ts`와 `membership-review/review.service.ts`의 resubmit은 성공 transaction commit 뒤 기존 clearSession 바로 다음에 clearBinding을 호출한다. 실패·일반 GET·logout을 일괄 변경하지 않았으며 User 뒤 context DB 잠금을 추가하지 않았다.

다음 GETsession은 binding이 없어 새 OPEN context를 준비한다. 이전 context는 계속 닫혀 있으므로 늦은 이전 login/proof의 의도를 다시 열지 않는다. F11 임시 최초 변경과 일반 변경, F08 직접/Google 반려 후 재신청의 새 로그인 복원을 위한 동일 lifecycle 수정이다. 기존 AuthService 대역은 해당 success 경로를 직접 호출하지 않는 decide 전용 또는 실제 AppModule이어서 새 mock 필드 추가는 필요 없음을 정적으로 확인했다.

실제 명령 `node scripts/backend.mjs build > .cache/F12/build-5.log 2>&1`은 승인된 **누적5회차 단1회 PASS/exit0**,6차 미실행이다. source/dist의 clearBinding 선언과 두 caller를 대조했고 제품 소스는 고정했다. 기존 재로그인2/context/races/서명/OIDC/최소HTTP3·frontend 통과 검사는 반복하지 않았다. 실패한 password-change2/states2는 독립 QA가 검사하며 build PASS를 HTTP 복구 PASS로 표시하지 않는다. migration/실제 dev 환경 파일/의존성/사용자 계정 조작0이다.

현재 ordinary QA API는 `node scripts/backend.mjs start test > .cache/F12/api-test-build5.log 2>&1`, PID **73833**, exec session **94216**, cwd `backend/`, target test/Google enabled=false, ready200이다. 시작 전 listener 없음, 소유 cwd·listener를 확인했다. 이전 build4 PID61330은 이미 owner 종료됐으며 사용자3000/5173/9229는 조작하지 않았다. QA 완료 통보 후 이 build5 서비스도 owner가 종료한다. dev15432는 여전히 미적용이다.


## 최종 독립 QA·dev 적용·사용자 활성화 인계

root 최종 판정으로 필수 자동 QA가 통과했다. 기존 relogin2/context1/races1/UI(최초 일부+나머지2회차)는 재사용하고 build5의 실패 범위만 추가 확인했다. password-change2는 **2026-11-23 06:16:58.958Z PASS**(변경 뒤 이전401/새 비밀번호 로그인200), states2는 **06:17:17.528Z PASS**(실제 반려/재신청 후 같은 browser start200, 실제 MFA 운영자 승인 후 Google MEMBER/ACTIVE 로그인)다. 실제 entered 신호 뒤 정지/탈퇴403, 합성 Google ADMIN403, 실제 F11 reset mustChange 상태의 Google 우회403과 각 cleanup/기존 baseline/원문 잔존0도 인계받았다. 상세 원본은 QA 보고서를 따른다. 실제 Google은 실행하지 않았다.

### dev15432 최초1회 적용

실제 명령은 `node scripts/f12-migration-check.mjs dev > .cache/F12/migration-dev-1.log 2>&1`, cwd `backend/`, **최초1회 PASS/exit0**, **2026-11-23 06:19:25.645Z (15:19:25 KST)**다. 내부 배포 명령은 `node scripts/db.mjs deploy dev`다. 실행 전 dev 분기를 읽어 probe가 test에서만 실행됨을 확인했다. 사용자3000/9229 listener는 사전/완료 후 없었고 해당 프로세스를 종료·시작하지 않았다.

소유 space-hub-local loopback15432·PostgreSQL18.7 digest·볼륨/네트워크·migrator/DB명·F01/F02 marker를 확인하고 기존 baseline을 메모리에만 보관해 deploy 전후 비교했다. 기존 모든 User/두 version/credential/MFA/session·심사/상태/역할/보안/F11 이력/bootstrap, 기존 grants와 변경 대상 외 CHECK를 보존했다. 승인 범위의 F08 source 두 CHECK/trigger 확장은 적용했으며 기존 심사 행은 동일하다. 기존 모든 Session.authenticationMethod는 PASSWORD, provider identity backfill0, 새 context/flow/proof 포함 신규 행0이다. identity SELECT/INSERT 및 UPDATE/DELETE 거절, 기존 bootstrap/migration/schema 권한 제한도 보존됐다.

`googleSignupSourceRuntimeCheck:NOT_RUN_DEV`는 의도한 dev 미실행이다. test에서 통과한 native source/권한/전이 증거를 재사용했고 dev 합성 probe·실사용자 status/role/password/MFA 변경·reset/bootstrap·성공 제품 검사/build6은0이다. 사용자가 입력한 `.env.google.dev`/key/enabled=false 파일은 다시 읽거나 출력·재생성·덮어쓰지 않았다.

### 서비스 종료와 이후 사용자 실행

QA가 모든 fixture/요청/임의 API 종료·cleanup을 통보한 뒤 owner가 ordinary API3001 PID73833의 cwd와 dist main 명령·listener 소유를 재확인하고 SIGTERM 종료했다. exec94216 종료·3001 listener 없음 확인, 완료 후 재확인 시각06:19:32Z다. launcher exit1은 의도한 자식 SIGTERM에 따른 종료다. 현재 ordinary QA API3001은 **중지**, 사용자3000/9229도 listener가 없으며 frontend5173은 조작하지 않았다.

**이제 dev schema가 준비됐으므로 사용자가 Google 활성화 후 기존 IntelliJ backend 구성을 직접 재시작할 수 있다.** 실제 사용자 보고상 client ID/secret은 이미 로컬에 입력했고 enabled=false다. 사용자 단계는 다음과 같다.

1. `backend/.env.google.dev`에서 GOOGLE_OAUTH_ENABLED만 true로 바꾼다. 이미 입력한 GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET와 생성 GOOGLE_FLOW_ENCRYPTION_KEY는 유지한다. GOOGLE_REDIRECT_URI는 `http://127.0.0.1:5173/api/auth/google/callback` 그대로 유지한다. 파일0600과 Git/Docker 제외를 유지하고 채팅에 값을 붙이지 않는다.
2. 기존 IntelliJ backend 실행 구성을 직접 시작한다. 실행 도구 `scripts/backend.mjs`가 `loadGoogleSettings('dev')` → `validateGoogleSettings`를 시작 전에 호출하고 실제값 없이 오류를 알린다. 검사 이름은 GOOGLE_OAUTH_ENABLED true/false, GOOGLE_CLIENT_ID의 Google client 형식, GOOGLE_CLIENT_SECRET printable8~512bytes, GOOGLE_FLOW_ENCRYPTION_KEY canonical32bytes/base64url43자, target dev의 고정 GOOGLE_REDIRECT_URI, inherited 환경 충돌/미허용 변수/파일 private 로딩이다. 잘못된 enabled=true 설정은 시작 실패하며 직접 로그인을 가짜 성공 처리하지 않는다. 이번 인계에서 실제 dev 값 검사는 실행하지 않았다.
3. 브라우저5173에서 Google 동의/취소·callback·가상 신규 PENDING→운영자 승인→Google 재로그인을 직접 확인한다. code/state/token/proof·실계정 정보는 로그/스크린샷/보고서에 남기지 않는다. 자동 QA의 합성 issuer 통과를 실제 Google 수용으로 대신하지 않는다.
4. 문제가 있으면 원문 없이 오류코드/고정 경로만 공유한다. 비활성화 복귀는 사용자가 backend를 중지하고 GOOGLE_OAUTH_ENABLED=false 후 재시작한다. identity/User/session을 삭제하거나 DB reset/bootstrap은 하지 않는다.

최종 상태는 **구현·필수 자동 QA·test/dev migration 완료 / 사용자 실제 Google 인증 수용 대기 / Git 전송 미실행**이다. 별도 usage 수집은 하지 않았고 OPS04 활성 충돌의 F12 정량 집계 불가는 root 기록을 유지한다.
