# F17 누적 검증 원본

승인 PLAN-009 v1.0 F17 · 2026-11-18 KST 사용자 **“PLAN-009 v1.0 F17 승인합니다.”**. QA `/root/qa_f06` · GPT-6.1 Sol/high · 쓰기 `qa/**`만. [계획 AC01~11](../../../docs/plans/PLAN-009-F17-admin-mfa-recovery.md), [MFA 계약 v1](../../../docs/contracts/F17-mfa-api.md), [backend 근거](../../../backend/docs/f17-verification.md), [실행 경계](../../../backend/docs/f17-mfa.md), [frontend 근거](../../../frontend/docs/f17-verification.md)를 따른다. 대상은 미커밋 F17 통합 working tree/test API3001·웹5174·PostgreSQL15433이다.

자동 retry0·동일 범위 최초 실패 포함3회·성공 즉시 종료. backend F17 build와 기존 실제 HTTP 통합은 각각3/3 소진했다. QA는 그 성공 묶음이나 F06/F07 전체를 재실행하지 않았으며 추가 fault/경계/동시성·실제 Chrome만 검증했다. 신규 설치·QA 서비스 시작/종료·Git·별도 usage 수집·사용자 OS클립보드 접근·실제 F05 운영자 등록/초기화0. OTP/seed/QR/복구코드/grant/키/원문 PII를 출력·리포트·HAR·민감 PNG에 남기지 않는다.

## 개발자 검증 인계

2026-11-18 KST. 초 단위 시각이 없는 행은 개발 인계에 제공되지 않았다. backend 명령 cwd `backend/`, frontend 명령 cwd `frontend/`. 자세한 원인은 위 역할 문서에 보존하고 아래는 회차 원본 요약이다.

| 범위 | 명령 | 누적 회차·실제 결과 |
| --- | --- | --- |
| 승인 패키지 | 공식 registry 정보 확인 후 정확버전 pnpm add --ignore-scripts | #1 PASS otplib13.5.0/qrcode1.5.4/@types1.5.2. 설치 scripts0 |
| Prisma 생성 | `node scripts/db.mjs generate dev` | #1 PASS, DB변경0 |
| F17 backend build | `node scripts/backend.mjs build` | #1 PASS 최초통합→canonical GCM 보완 후#2 PASS→verify 초기승격 한정 보완 후#3 PASS. 기본한도 소진, 추가build0 |
| 선택 암호/Guard/HTTP/설정 | `node scripts/backend.mjs test dist/tests/f17.test.js tests/f17-settings.test.mjs` | #1 PASS5/5: RFC6238 SHA1 공개6벡터/선행0/±1step/소비, GCM/AAD/target/key/nonce/tag·recovery HMAC세대, AuthState/Guard5분 equality·미래/readonly, 고정HTTP/no-store·키설정 |
| test MFA키 | `node scripts/mfa-prepare.mjs test` | #1 PASS0600·값비출력 |
| test migration/보존/최소권한 | `node scripts/f17-migration-check.mjs test` | #1 PASS 08:13:26.538Z. F01/F02/F05/F06/F07·세션/기존권한 동일. runtime bootstrap/metadata/DDL차단·offline SELECT/usedAt UPDATE만·승인/생성/삭제거절·audit append/id만 |
| 실제 HTTP 통합 | `node scripts/f17-qa-driver.mjs smoke test` | #1 FAIL fixture.create INSERT 컬럼6/VALUES5(updatedAt now()누락), HTTP0→fixture 최소수정 뒤#2 PASS. 등록/보안Guard·코드세대·취소기기유지·복구/재등록·재로그인·절대기한·offline·같은OTP2동시정확1성공·cleanup |
| GCM 변경 영향 | `node scripts/backend.mjs test --test-name-pattern='GCM binds' dist/tests/f17.test.js` | 해당 암호범위 누적#2 PASS1/1. decoder 비문자suffix 변조 포함 |
| verify/reauth 영향 단위 | `node scripts/backend.mjs test --test-name-pattern='verify cannot refresh' dist/tests/f17.test.js` | 신규#1 PASS1/1. 기존proof verify fresh/stale409·예약/감사·Cookie미발급 모의 |
| 실제 HTTP 영향 | `node scripts/f17-qa-driver.mjs reauth test` | 보수적 통합누적#3 PASS. verify409 후 미소비 새OTP+password reauth200·보안·절대기한보존. 기존전체smoke 미반복, 추가통합반복금지 |
| 신규 helper/CLI syntax | `node --check scripts/f17-qa-fixture.mjs`, `node --check scripts/offline-mfa.mjs` | 각#1 PASS. 실제 helper동작은 아래 독립 첫 검증과 구분 |
| backend 문서/비밀/로그/공백 | 역할별 읽기 검사·`git diff --check -- backend` | 각#1 PASS. test키0600/Git/Docker제외/용도분리·고정schema·비밀원문부재. QA Git명령0 |
| frontend 타입/bundle | `pnpm typecheck`, `pnpm build` | 각#1 PASS, Vite8.3.8·105modules |
| MFA 합성/SSR·경로 영향 | `node --disable-warning=ExperimentalWarning --test tests/mfa.test.ts tests/mfa-ui.test.ts tests/auth-ui.test.ts tests/signup-ui.test.ts` | #1 PASS10/10 |
| AuthState/transport/late/401/SELF_ONLY 영향 | `node --disable-warning=ExperimentalWarning --test --test-name-pattern='authentication transport\|late session\|login failure\|SELF_ONLY' tests/auth.test.ts` | #1 PASS4/4 |
| 가입 AuthState/계정변경/CSRF 영향 | `node --disable-warning=ExperimentalWarning --test --test-name-pattern='submits exact\|account state changes\|CSRF failure\|authenticated users' tests/signup.test.ts` | #1 PASS4/4. frontend 선택 합계18PASS |
| frontend 공백 | `git diff --check -- frontend` | 소유자 #1 PASS |
| dev migration·최소권한·보존 | `node scripts/f17-migration-check.mjs dev` | #1 PASS08:44:16.119Z. 기존data/session/grants/F01F02보존·offline usedAt열권한/감사보존·dev합성probe0 |
| dev MFA키 준비·분리 | `node scripts/mfa-prepare.mjs dev` + 소유자 읽기 보존검사 | #1 PASS08:44:34Z. key/target/auth/DB/bootstrap분리·0600/Git/Docker제외7boolean, 원문미출력 |

모의와 실제를 구분한다. RFC/정확5분 equality·미래시각/Guard·GCM canonical/설정누락/응답 형식은 개발 선택 단위·모의 근거다. 실제 DB outage나 감사쓰기 권한을 강제로 끊지 않았으며 개인 인증 앱·공개 TLS/KMS·운영키회전을 자동 검증했다고 표시하지 않는다. 실제 test DB 저장 암호 필드 fault와 원자적 code/grant/제한 경계는 아래 독립 추가 근거다.

## 예산·쓰기 경계·순서

첫 안전 읽기 `node backend/scripts/f17-qa-driver.mjs budget test` #1 PASS: 이전08:30Z 창은 자연 만료했고 현재 mfa-IP0/100·reset08:45Z/KST17:45였다. 실제 인증 시도만 예산을 소비했다. 성공 계정만 reset/IP유지, 로그인·가입 목적과 분리, 전체 카운터 삭제·시계 우회·소비 OTP 무작정 재시도0.

오프라인 fixture는 backend루트의0600 요청파일을 생성/삭제하므로 QA가 실행하면 역할 밖 간접쓰기다. QA는 이 메서드를 호출하지 않고 backend 소유자에게 **추가 offline 공격 경계만** 요청했다. root도 같은 test 합성 범위를 지시했다. backend fixture가 끝날 때까지 다른 DB fixture 변경을 대기한 뒤 직렬 인계했다. grant/자격 원문을 에이전트 메시지로 교환하지 않았다.

OTP는 서버 현재step±1만 사용하고 등록확정에서 소비한 step과 재로그인 검증은 다른 허용 step(+1)을 사용했다. 기기 교체/복구는 서로 다른 합성 factor로 구성했다. DB의 합성 pending/fresh/recovery/absolute 시각만 합의 helper로 조정했으며 production 시계/보안정책을 바꾸지 않았다. 마지막 IP제한 검사는 모든 실제 Chrome·정상 MFA 검증 뒤 배치했다.

## 추가 독립 실행·누적 회차

QA 명령 cwd repository root. 추가 offline만 backend 소유 실행이며 나머지는 QA 작성/실행이다. 알려진 loopback/Chrome/DB sandbox 제약은 도구 escalation 절차를 따랐다. 실행 전 권한 거절·실행된 환경 실패 없음. 내부 동시 요청은 계획된 한 시나리오이며 숨은 재시도가 아니다.

| 묶음·AC | 명령 | 회차·결과·안전 증거 |
| --- | --- | --- |
| 추가 offline 공격 AC05 | backend `node scripts/f17-offline-security-check.mjs test` | #1 PASS08:33:53.904Z. 추가범위10boolean, 원문없이 [backend 근거](../../../backend/docs/f17-verification.md) 재사용. 기존통합smoke 반복0 |
| 실제 GCM fault AC06/08 | `node qa/scripts/f17-http.mjs fault` | #1 PASS08:34:19.817Z. [결과](http-fault.json) |
| pending/fresh/version/absolute AC02/03/07/08 | `node qa/scripts/f17-http.mjs boundaries` | #1 PASS08:34:34.101Z. [결과](http-boundaries.json) |
| 복구코드 동시/만료/세대 AC04/07 | `node qa/scripts/f17-http.mjs recovery` | #1 PASS08:35:58.568Z. [결과](http-recovery.json) |
| Chrome 등록/코드보관/탭/fresh AC09 | `node qa/scripts/f17-browser.mjs registration` | #1 PASS08:37:50.968Z. [결과](browser-registration.json) |
| Chrome 교체/복구 AC03/04/09 | `node qa/scripts/f17-browser.mjs replace-recover` | #1 FAIL08:38:30.080Z. 초기등록2POST후 첫교체 password 입력 assertion, 추가인증POST0. [결과](browser-replace-recover.json) |
| 같은 Chrome 교체/복구 영향 | `node qa/scripts/f17-browser.mjs replace-recover 2` | 누적#2 PASS08:39:51.635Z. 준비된 password form enabled 대기 보완, 제품수정0·성공registration미반복. [결과](browser-replace-recover-2.json) |
| Chrome 오류 AC08/09 | `node qa/scripts/f17-browser.mjs errors` | #1 PASS08:40:30.629Z. [결과](browser-errors.json) |
| Chrome late seed AC09 | `node qa/scripts/f17-browser.mjs late` | #1 PASS08:41:03.236Z. [결과](browser-late.json) |
| 재인증/상태·역할·암호 경합 AC07 | `node qa/scripts/f17-http.mjs races` | #1 PASS08:41:12.740Z. [결과](http-races.json) |
| 계정/IP 원자제한 AC08 | `node qa/scripts/f17-http.mjs throttle` | #1 PASS08:41:41.156Z. [결과](http-throttle.json) |
| 실제 MFA후 로그 AC06/08 | inline Node read-only log schema/민감레이블 검사 | #1 PASS08:42:47.401Z. MFA요청로그178건·허용키만·합성이메일/otpauth/PHC/민감원문필드 없음·raw복사0. [결과](log-safety.json) |

추가 offline: 미승인grant401·타회원grant401·중복approve거절·expireOffline helper 첫실제동작 뒤 만료승인/승인후만료소비거절·role MEMBER→SUPER_ADMIN 복원 authVersion 변경 후 준비request승인거절·동일 승인grant2동시200/401·재사용401. runtime 승인 열 권한은 최초 test migration 실제DB증거를 재사용. 소유4회원/요청파일만 생성/정리하고 baseline보존 PASS. 실제 사람 신원 확인/실제dev승인으로 보고하지 않는다.

GCM실제fault: ciphertext/nonce/tag/keyId/factorVersion을 소유 factor에 각각 주입, finally에서 원값 복원. reauth는503 SERVICE_NOT_READY·Set-Cookie없음, 기존Cookie불변·복원후security200·실패감사5건 이상과 계정시도5/IP증가 유지. 긴 합성 seed/복구코드가 MFA DB 행에 원문으로 없음을 boolean으로 확인했다.

경계: 타세션 pending확정409/미활성·expirePending후409·역할복원/authVersion변경후옛pending401. status/security/session readonly는 idleExpiresAt불변. Origin/CSRF/추가키/객체400/403은 예약전 예산불변. ageFresh로5분이상 proof는 security읽기200을 유지하나 코드재발급/기기교체403 MFA_FRESH_REQUIRED, 정확 equality/미래는 개발단위 근거. factorVersion변조는security403·복원후200. 비밀번호변경·복원후옛관리세션401. nearAbsolute helper 첫실제검증에서 등록확정 회전의 idle이5초 absolute에 제한되고5.1초뒤401.

복구코드/세대: 같은코드2세션 동시200/401 정확1소비·미사용9개. expireRecovery 첫실제검증후 제한세션401, 새password-only 세션등록403, 남은미사용코드로복구재시작 RECOVERY_ONLY, 재인증403. 새등록후옛코드/옛seed401·새seed검증200·새10개. 단순 코드재발급은 기존factor/다른verified세션cookie·security200을 유지하고 옛generation코드만401. 원문 seed/옛·새코드는 DB에없음.

경합: 새 합성 factor별 reauth와 status 정지/복원·role 변경/복원·credential 변경/복원을 동시 실행. 변경 완료 뒤 현재/옛cookie의 security 모두401, 철회된MFA증명복원없음. 서버 시각/트랜잭션을 우회하지 않았다. 기본 logout/session경합은 F06 및 F17 개발증거 재사용, 신규별도무한반복 없음.

Chrome: 실제 Tab/Enter 로그인→등록/OTP확정→원문10코드가 자기echo/상태조회 뒤에도 유지→다른탭logout으로코드/개인상태정리. 재로그인은미검증→새허용step추가인증→코드재발급보관화면유지, refresh뒤원문재조회불가. ageFresh후 readonly변경신호로 UI가 재인증을 요구하고 코드재발급을 비활성화. 교체흐름은 pending만료오류시 seed/QR제거·기존기기유지→새기기확정→코드복구 RECOVERY_ONLY·관리/재발급없음→제한만료개인표시정리→password-only등록금지→다른미사용코드복구재시작→새등록10코드. pending QR/수동키/OTP 입력 화면에서360/1440 가로넘침없음·label/숫자키보드/6자리pattern/one-time-code·Tab/Enter 확인. 민감 화면 캡처0, seed는 DOM→프로세스메모리의 합성값만 사용했고 실제 개인 앱을 대신하지 않는다.

Chrome 오류/late: network/CSRF/503/429(42초) 대역은 POST각1·고정한국어·unsafe message비반사·password비움·키/QR안보임·자동재전송0. 대역으로 MFA예산소모0. 등록요청보류 중 중복Enter에도1POST, 계정상태재조회 시취소·늦은 seed응답미표시. 취소된request fulfill거절은 Network.loadingFailed canceled=true 확인시에만 허용. 등록scope local/sessionStorage0 및 알려진합성비밀console비노출·관찰된외부QR/HTTP접속없음, OS클립보드 API/편집paste명령0. 다른scope의민감상태정리와storage미사용은실제화면/선택개발증거를함께구분한다.

제한: factor없는 소유계정8동시 verify는5×403 MFA_REQUIRED/3×429, 실패감사8개·계정count6포화·IP8증가. 다른소유계정 예산으로 IP78부터20처리→98, 서로다른4계정동시 정확2×403/2×429. 이는 실제 인증시도 예약의 처리/차단이며 MFA성공이 아니다. 마지막 안전예산 **mfa-IP101포화/100·남0, reset2026-11-18T08:45:00Z / KST17:45**. testloopback의MFA429는 예상상태, dev target/로그인/가입과별도. 카운터삭제/만료정리재검사하지않는다.

## 실패·교훈

`F17-QA-READY-01`: Chrome 교체/복구 #1은 초기등록 후 화면의 성공문구만 기다리고 첫교체password를 입력하려다 assertion실패. 안전step fill-password와 MFA예산2소비로 교체POST 전실패를 확인했다. 원인 가설은 MfaPage의 readonly조회중 form disabled를 기다리지 않은 하네스다. 최초 DOM 세부상태는 미수집이므로 확정원인으로 과장하지 않는다. 해당 form/password 존재+enabled 조건을 기다리도록 QA start helper만 최소보완한 뒤 같은묶음#2 PASS. 제품수정/추가build/기존registration 재실행0, 최초실패 포함 누적2회·#3미사용. 예방: 동적보안화면은 문구뿐 아니라 실제 제어의 준비상태를 확인한 뒤 입력한다.

읽기진단 중 실제 존재하지 않는 보조파일/qa .gitignore 경로를 요청한 검색 오류는 앱검사가 아니며 안전성 통과 근거로 삼지 않았다. 실제 logger검사는 별도 #1 증거이고 artifact제외는 존재하는 루트 `.gitignore`를 기준으로 확인했다.

## AC 판정·남은 작업

| AC | 판정·실제/모의 경계 |
| --- | --- |
| AC01 | PASS 개발RFC6238/창/선행0 + 실제등록/검증·같은OTP2동시단일소비 개발smoke 증거 재사용 |
| AC02 | 자동범위PASS 개발대상/Guard정확5분·미래 + 실제password-only/security거절·factorVersion불일치·fresh기한·복구제한·readonly |
| AC03 | PASS 실제pending세션/회원버전·만료/기존factor유지·Chrome교체확정·옛seed/code철회·절대기한 |
| AC04 | PASS 실제HMAC원문부재·같은복구코드경쟁·10분만료·password-only등록금지·재시작·새10개·세대분리 |
| AC05 | PASS test소유offline추가공격/동시grant·최소권한·cleanup, 실제dev초기화/신원확인 자동실행0 |
| AC06 | 자동범위PASS 실제저장5필드fault/복원·DB원문부재/로그 + test설정0600/target분리개발증거. dev키 후속#1 PASS·실제DB outage/감사쓰기장애미주입 |
| AC07 | PASS 개발회전/절대기한/재로그인 + 실제nearAbsolute·회원상태/역할/암호변경경합·코드rotation다른증명유지 |
| AC08 | PASS 실제계정/IP원자제한·실패감사/예약유지·Origin/CSRF/추가키/no-store/고정로그. 일반로그인/가입직접영향선택18개 및 기존성공 재사용 |
| AC09 | 자동범위PASS 실제Chrome등록·코드·탭·교체·복구·만료·late·오류·360/1440·키보드/OTP레이블. 민감PNG/클립보드접근0·임시프로필정리 |
| AC10 | PASS. dev/test migration·키/권한/기존보존PASS(backend 후속각#1). 2026-11-19 KST 사용자 “인텔리제이에서도 확인 하였습니다.”를 직전 본인앱등록·TOTP·코드10개보관·logout/relogin새OTP 요청의 수동확인으로 기록. 자동검사와 구분하며 실제dev복구/초기화는실행하지않음 |
| AC11 | PASS. QA 계약/누적회차·보안경계·실제/모의/미검증기록, root usage finish1회·로컬analysis작성·공통교훈반영 완료 인계(2026-11-19 KST). root잠정/등록전누락/부모포함관계미확인에따른총합보류는 로컬기록에 명시, 수치복사없음. 기능완료와push승인을구분 |

최종 F17 판정: **구현·검증 완료**(2026-11-19 KST). 실행한 추가 제품시나리오 PASS·미해결 제품결함0, dev migration/키준비·AC10 사용자수동확인·AC11 root 분석/공통개선까지 완료됐다. Chrome 하네스 첫실패/누적회차는 유지한다. 실제DB/감사장애·QA의 개인기기 자동검증·실제dev초기화·공개TLS/KMS/운영키회전/보존배치는 미실행 경계를 유지한다.

## 환경·정리·소유권

- 테스트서비스 종료완료(소유자 인계 재사용): backend가 소유API PID42828/exec19371를 종료하고08:44:49Z 3001 listener없음을확인, frontend가 소유웹 PID45361/exec4471를종료하고exit143·5174 listener없음을확인했다. 로그는 각역할 `.cache/f17/`에보존. QA시작/종료0·사용자3000/5173/9229미접촉. dev migration/키준비는backend소유후속만수행, 실제F05운영자 등록/복구/초기화0.
- 매 독립fixture baseline user/credential/member-event/session/factor/enrollment/code/offline-request/security-event/bootstrap exact보존·소유합성cleanup PASS. owner offline요청파일도backend가정리. MFAcounter는남겨자연만료, 전체삭제0.
- Chrome 프로필은 `qa/artifacts/F17/chrome-*` 안에서 생성/종료삭제. QR/키/코드/OTP/grant·개인화면스크린샷/HAR/본문산출물0, OS클립보드읽기/쓰기0. 결과JSON은고정이름·상태·boolean·안전budget만 포함한다.

최종 문서/산출물검사(2026-11-18 KST): 로컬링크누락0·fence균형·텍스트후행공백0·임시Chrome프로필0·결과JSON민감원문필드0·artifact제외·clipboard접근코드0 확인. 앱/DB/Chrome 성공묶음·계측·Git 검사를 재실행하지 않았다.

최종상태 후속 반영(2026-11-18 KST): root의 dev migration/키준비 각최초1회·소유API/웹종료 결과를 재사용했다. 사용자 AC10 질문은 전달됐고 답변대기, AC11 공통교훈은 반영됐으며 usage finish/분석은 사용자확인후예정이다. 이 갱신에서는 앱·DB·Chrome·계측·Git 검사를 재실행하지 않았고 기존회차/실패/미검증경계를유지했다.
