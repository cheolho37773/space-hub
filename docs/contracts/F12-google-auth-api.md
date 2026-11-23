# F12 Google 인증·가입 합의 계약

버전 **v1.0 승인 기준** · 2026-11-23 · [PLAN-017](../plans/PLAN-017-F12-google-signin.md)의 사용자 **“승인합니다.”** 범위다. 아래는 승인된 계획의 인증 흐름·DB·AuthState·API·외부 경계를 공통 인계 원본으로 고정한 것이다. 실제 실행/검증은 별도 QA 원본에 기록하며 실제 Google 설정/확인을 대역과 구분한다.

최종 수용: 구현·독립 QA·test/dev 보존 PASS 후 사용자 **“전체 수동 확인 완료”**로 실제 Google/IntelliJ 수용을 마쳤다. [QA 원본](../../qa/reports/F12/runs.md)의 자동/대역/사용자 보고·회차 한계를 유지한다. 계정 연결/F15·Google 전용 운영자·공개 배포는 이번 계약 범위 밖이다.

## 3. 인증 흐름·신뢰 경계

1. 로그인/가입 화면이 `GET /api/auth/providers`로 기능 사용 가능 여부를 확인한다. 설정이 없으면 Google 버튼은 준비 중으로 안내하고 직접 로그인은 정상 제공한다.
2. 기존 `/auth/session` 익명 bootstrap에서 CSRF와 함께 단기 HttpOnly 브라우저 바인딩/공유 context를 준비한다. 같은 브라우저의 상태 읽기는 유효한 context를 임의로 교체하지 않는다. 복원 완료 후 POST start에서 Origin/CSRF/context를 확인하고 난수 state/nonce/PKCE를 만든다. 이전 흐름은 context generation을 올려 취소한다.
3. Google의 고정 authorization endpoint로 최상위 이동한다. 응답은 code만 받는 서버 흐름이며 scope=`openid email`, PKCE S256, nonce/state, 계정 선택을 사용한다. implicit/popup/One Tap·자동 로그인 SDK는 도입하지 않는다.
4. Google이 **웹 origin의 `/api/auth/google/callback`**으로 돌아오면 기존 Vite /api 프록시가 backend에 전달한다. callback은 교차 사이트 GET이라 Origin 필수 검사를 기계적으로 재사용하지 않고 state+바인딩 cookie+만료/일회 claim으로 검증한다.
5. 짧은 DB claim transaction 후 Google token 교환/ID token 검증을 수행한다. 네트워크 호출 중 User/Session 잠금을 유지하지 않는다. state/nonce/PKCE·서명/알고리즘·issuer/audience/azp·시간·sub를 검증하며 실패하면 재시작을 안내한다.
6. **callback GET에서는 서비스 로그인 세션을 발급하지 않는다.** 검증 결과만 단기 HttpOnly 증명으로 보관하고 code/state 없는 고정 `/auth/google/complete`로303 이동한다. 실패/동의 취소는 고정 `/auth/google/failed`로 이동한다.
7. 완료 화면에서 현재 로그인 상태/익명 CSRF를 다시 확인하고 POST finish를 실행한다. 이미 다른 계정으로 로그인돼 있으면 교체하지 않는다. 기존 sub 연결이면 원자적으로 증명을 최종 소비하고 세션을 발급한다. 미연결은 증명을 REGISTER_PENDING으로 전이하고 추가 정보 폼을 반환하며 아직 최종 소비/서비스 세션 발급은 하지 않는다. 같은 유효 증명으로 정보 폼 복원만 가능하다.
8. POST signup에서 REGISTER_PENDING 단계·현재 binding generation·sub 미연결과 입력을 최종 재검증한 뒤 User/Identity/Review/Event/SELF_ONLY Session과 증명 최종 소비를 한 transaction으로 처리한다. 이메일 중복이나 sub 경합이면 전체 rollback하고 원문 없는 충돌/재시작 안내만 반환한다. 이미 연결된 sub의 이름/이메일 변경이나 다른 계정 연결로 전환하지 않는다.
9. 성공/취소/만료/직접 로그인/로그아웃 시 흐름과 증명을 정리한다. 응답 유실 때 POST를 자동 재전송하지 않고 기존 `/auth/session` 읽기로 결과를 확인하거나 사용자가 다시 시작한다.

콜백의 state 재사용·동시 callback은 정확히 하나만 처리한다. 처리 중 다른 로그인/취소가 발생하면 최종 흐름 소비 조건을 다시 확인해 폐기한다. 계정 입력 변경/이탈·늦은 응답은 frontend generation/AbortController 및 현재 auth와 대조한다.

### OIDC 라이브러리

backend에 **openid-client 6.9.1**을 정확한 버전 후보로 추가한다. 현재 프로젝트 Node24.22.2/ESM과 공식 문서의 Node20+ 기준을 대조했다. 설치는 승인 후 backend 안에서만 하고 registry 배포/버전·lock을 확인한다. 후보가 배포되지 않았거나 API가 다르면 설치를 강행하지 않고 차이를 보고한다. 별도 Passport/Google SDK·JWT 구현·새 테스트 프레임워크는 추가하지 않는다.

authorizationCodeGrant의 expectedState/expectedNonce/pkceCodeVerifier·ID token 기대를 명시한다. canonical issuer는 `https://accounts.google.com`, 허용 endpoint/JWKS는 Google 공식 metadata와 대조해 제한한다. 요청 인자/Host/query로 issuer·token/JWKS URL을 받지 않는다. timeout을 제한하고 code 교환 자동 재시도는 끈다. test adapter만 의존성 주입으로 합성 provider/JWKS를 사용하며 dev 설정으로 임의 provider를 활성화하지 못한다.

## 4. DB·기존 인증 영향

| 대상 | 변경·제약 |
| --- | --- |
| AuthBrowserContext | PII 없는 bindingHash UNIQUE·generation·phase·expiresAt. 익명 bootstrap에서 생성/재사용, idle 기술수명20분. 로그인/start/cancel/logout의 성공 변경과 finish/signup가 같은 row를 잠그거나 CAS해 한 의도만 세션을 발급. 만료 context는 새 bootstrap 필요 |
| ProviderIdentity | userId FK Restrict, provider GOOGLE CHECK, subject 최대255자. UNIQUE(provider,subject), UNIQUE(userId,provider). 기존 계정 자동 backfill 없음, provider token/사진 저장 없음 |
| GoogleAuthFlow | stateHash UNIQUE, bindingHash, 암호화한 nonce/PKCE verifier, phase/expiry. STARTED→PROCESSING 일회 claim, 성공/취소 시 소비/삭제. nonce/verifier는 교환에 원문이 필요하므로 hash만 저장하지 않고 별도 AES-256-GCM 키/AAD로 보호 |
| GoogleSignupProof | opaque token hash·bindingHash/context generation·phase·만료·암호화한 최소 검증 claim. VERIFIED→REGISTER_PENDING(미연결)→최종 소비 또는 VERIFIED→기존 연결 로그인/최종 소비. raw ID/access/refresh token 저장 없음 |
| Session | authenticationMethod PASSWORD/GOOGLE, 기존 row 기본 PASSWORD. 기존 status/authVersion·절대/유휴 만료·MFA proof와 철회 유지 |
| 첫 가입 이력 | 기존 공통 reason SIGNUP_PENDING_APPROVAL 재사용. GOOGLE_SIGNUP을 source CHECK·round1 필드 CHECK(membership_source_fields)·runtime protect_membership_review()의 INSERT/첫 round 검증에 함께 반영. helper에 명시적 source 입력, 기존 DIRECT_SIGNUP/RESUBMISSION/LEGACY 불변·권한 보존. Google을 직접 가입으로 기록하지 않음 |
| 권한·정리 | identity 최소 SELECT/INSERT, F15 이전 임의 변경/삭제 금지. 흐름/증명에 필요한 claim/소비/만료 정리 권한만 추가. 만료는 즉시 거절하고 서버 시작/매1분 정리로 만료 payload를 삭제. 서버 중단 중에도 인증은 만료되며 재시작 시 먼저 정리 |

signup의 기존 무credential helper/회원 심사 흐름을 재사용한다. User.email UNIQUE는 유지한다. **브라우저 context→provider/sub 조율→정렬 User→MFA→Session→흐름/증명 소비** 순서로 고정한다. 직접 password login/logout·OAuth start/cancel·finish/signup가 공유 context의 같은 generation/phase를 동일 최종 transaction에서 재검사/전이한다. password 검증 전의 generation과 최종 generation이 다르거나 이미 로그인 성공으로 닫혔으면 세션을 추가 발급하지 않는다. cookie 존재/익명 조회 결과만으로 이 경합을 보호했다고 보지 않는다.

binding cookie가 없는 낡은 클라이언트는 bootstrap/CSRF 복원을 요구한다. 첫 start와 직접 login이 서로 다른 context를 만들지 않게 익명 bootstrap을 선행시키며, binding 준비 요청도 IP 제한/만료 정리를 적용한다. 취소/다른 로그인 뒤 늦은 callback이 증명 cookie를 설정해도 현재 context generation과 다르면 발급/사용 불가다. callback은 서비스 세션 cookie를 쓰지 않는다. context 정리 시 그 context의 단기 flow/proof를 먼저 지우며 새 generation을 과거 증명과 재사용하지 않는다.

정상8h 세션의 로그아웃은20분 context가 없거나 만료됐다는 이유로 막지 않는다. 현재 세션/CSRF로 기존 철회를 처리하고 존재하는 context만 무효화한다. 새 익명 로그인/start/finish에는 유효한 bootstrap context를 요구한다. context 신규 생성은 IP당100회/15분으로 제한하고 유효 context 재사용은 이 생성 한도를 소비하지 않는다.

단기 claim은 별도 tx이며 외부 네트워크를 DB 잠금 안에 넣지 않는다. 동일 sub/이메일 동시 신청, password login과 finish/signup/start/cancel, 승인/정지·역할 변경/자격 초기화 경합을 실제 test DB로 확인한다. 기존 관리자 업무는 context 잠금을 나중에 획득하도록 바꾸지 않아 역순 잠금을 만들지 않는다.

AuthService에 검증된 서버 identity용 session 발급 공통 경계를 최소 추출한다. password 검증을 생략하는 공개 API/임의 userId 발급 경로는 만들지 않는다. 발급 직전 status/authVersion·현재 credential 제한·Google 운영자 제한을 다시 확인하고 commit 후에만 cookie를 쓴다. Google 인증은 로컬 TOTP proof나 DEV_SESSION fresh를 부여하지 않는다.

### AuthState 계약 확장

- `authenticationMethod: null | 'PASSWORD' | 'GOOGLE'`, `loginMethods: { password:boolean, google:boolean }`를 추가한다. anonymous는 null/false/false다. 가입 증명은 AuthState 세션으로 표현하지 않는다.
- 기존 assurance는 유지하고 Google MEMBER용 `GOOGLE_ONLY`만 추가한다. PASSWORD_ONLY라고 잘못 표시하지 않는다. 인증수단과 실제 MFA/credential 조합은 서버에서 유도하고 frontend는 잘못된 조합을 거절한다.
- frontend typed fixture/엄격 decoder/기존 mfa·회원·심사·F11 소비자를 같은 계약으로 갱신한다. Google 전용 회원에게 현재 비밀번호 폼을 제공하지 않고 서비스 비밀번호가 없음을 안내한다. 직접 URL/API도 기존 credential 검증으로 차단한다.
- 이 변경은 기존 세션을 삭제/승인하거나 비밀번호를 생성하지 않는다. 기존 row의 default PASSWORD와 기존 모든 로그인·상태·MFA 동작을 영향 검사로 확인한다.

## 5. API·웹 계약

모든 JSON 오류는 기존 안전 envelope를 유지한다. 승인된 API 계약은 이 파일을 공통 기준으로 사용한다.

| API | 입력·결과 |
| --- | --- |
| GET /api/auth/providers | `{google:{enabled:boolean}}`; 비밀/연결 검증 원문 미포함 |
| POST /api/auth/google/start | `{}` + 익명 Origin/CSRF →200 `{authorizationUrl}` + HttpOnly binding cookie |
| GET /api/auth/google/callback | code/state 또는 제공자 오류, 크기/중복 query 검증 →303 고정 완료/실패 경로. auth cookie 발급 없음 |
| POST /api/auth/google/finish | `{}` + 익명 Origin/CSRF/증명 cookie →200 `{nextAction:'SIGNED_IN',auth:AuthState}` 또는 `{nextAction:'COMPLETE_PROFILE',profile:{email:string|null,emailReadOnly:boolean},expiresAt}` |
| POST /api/auth/google/signup | `{name,email,department?}` + 익명 Origin/CSRF/증명 →201 `{nextAction:'PENDING',auth:AuthState}`. sub/provider/emailReadOnly는 요청값을 신뢰하지 않고 증명에서 결정 |
| POST /api/auth/google/cancel | `{}` + Origin/해당 CSRF →204. 현재 binding의 flow/proof만 취소, 이미 있는 다른 정상 세션을 Google 계정으로 바꾸지 않음 |

400 VALIDATION_FAILED/OAUTH_FLOW_INVALID/OAUTH_EXPIRED, 401 SESSION_*는 실제 세션 오류, 403 MEMBER_UNAVAILABLE/OAUTH_LOGIN_METHOD_UNSUPPORTED, 409 SIGNUP_NOT_ALLOWED/SIGNIN_NOT_ALLOWED/SIGNUP_UNAVAILABLE/OAUTH_RESTART_REQUIRED, 429 AUTH_RATE_LIMITED, 503 OAUTH_NOT_CONFIGURED/OAUTH_PROVIDER_UNAVAILABLE/SERVICE_NOT_READY를 구분한다. provider 원문·code/token/sub/email을 오류에 복사하지 않는다. 인증 실패를 성공으로 처리하지 않는다.

새 웹 경로 `/auth/google/complete`, `/auth/google/failed`, `/signup/google`. Shell의 인증 복원 중에는 보호 폼을 선표시하지 않는다. Google 추가 정보와 직접 가입은 명확히 구분하며 임의 password·userId·role·provider를 전송하지 않는다. direct 로그인/기존 MFA·F11 강제 변경 우선순위는 유지한다. retry/다중 submit은 차단하고 성공 후 기존 상태 라우팅을 사용한다.

구현 정합 기록: 기존 공통 익명 가입 검사를 재사용한 start/finish/signup는 유효한 현재 로그인 세션에409 SIGNUP_NOT_ALLOWED를 반환한다. context의 로그인 완료/최종 cookie 검사에서는409 SIGNIN_NOT_ALLOWED다. 둘 다 현재 계정 교체/추가 연결 없이 거절하며 frontend는 현재 상태 재확인과 재시작을 안내한다. 두 코드의 정합을 위해 불필요하게 제품 재빌드하지 않고 기존 코드 별칭을 명시한다.

기존 인증 수명주기 복구: 유효한 기존 PASSWORD 세션의 명시 재로그인은 서버 actor/현재 generation과 최종 잠금 후 이전 세션 검증을 거쳐200/이전 세션 철회를 유지한다. Google/익명의 SIGNED_IN 거절 기본값은 바꾸지 않는다. 비밀번호 변경·재신청의 성공 commit 뒤에는 session과 binding cookie를 함께 제거해 새 bootstrap을 허용하되 이전 DB context를 닫힌 채 보존한다. 일반 token 없는 GET의 의도 재개 금지·GET 세션 유휴 미연장은 유지하며 독립 QA로 확인했다.

Google 버튼은 공식 HTML/배포 자산 가이드에 맞춰 ‘Google로 계속하기’로 표시한다. 원래 Google 로고/색·패딩을 보존하고 local asset을 사용해 불필요한 제3자 script/image 요청을 만들지 않는다. 이 버튼 외에는 UI01의 field/select/toolbar/글자 위계를 재사용한다.

## 6. 비밀·외부 설정·로그

- dev: origin `http://127.0.0.1:5173`, callback `http://127.0.0.1:5173/api/auth/google/callback`; test는5174와 소유 API3001/DB15433. localhost와127.0.0.1을 섞지 않는다. 실제 Cloud 등록은 dev callback만 우선한다.
- backend 비추적 `.env.google.dev`/`.env.google.test`: GOOGLE_OAUTH_ENABLED(false 기본), GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI, GOOGLE_FLOW_ENCRYPTION_KEY. 예시에는 자리표시자만, 실제 key는 로컬 prepare 도구가 생성/검증하며 출력하지 않는다. frontend env에 secret/key를 넣지 않는다.
- enabled=false/파일 미준비는 직접 로그인을 막지 않는다. enabled=true인데 필수값/정확한 redirect/key 형식이 틀리면 변수명만 알리고 안전하게 시작 실패한다. .env Git/Docker 제외·0600·IntelliJ 로딩을 역할 스크립트에 연결한다.
- cookie는 환경별 이름·HttpOnly/SameSite=Lax/host-only. binding은 login/logout에서도 읽어 취소할 수 있는 `/api` path, 증명은 `/api/auth/google` path. HTTP/secure=false 예외는 기존 loopback dev/test에만 한정한다.
- callback/private API no-store/no-cache·Referrer-Policy:no-referrer. backend는 기존 고정 route 템플릿 로그만 사용하고 Vite proxy 오류에도 query/code/state가 원문 출력되지 않는지 확인한다. 브라우저 URL/storage/trace/PNG에 ID/access/refresh token·proof를 넣지 않는다.
- start는 IP당10회/15분, callback30회/15분, finish는 binding10회/IP30회/15분 제안. signup은 기존 가입 한도를 재사용한다. 계정 자동 정지는 없다. 실패 후 POST/code 교환 자동 retry를 하지 않는다.
- Google에 client ID/redirect/scope/state/PKCE challenge/nonce와 사용자 동의가 전달된다. app의 연락 이메일/이름은 Google 인증 후 목적에 맞게 입력·저장한다. 장기 token·광고·캘린더 연동은 없다. 개인정보 정책/외부 이전 검토의 공개 전 게이트는 별도로 유지한다.

