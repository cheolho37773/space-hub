# PLAN-018 — F15 로그인 수단 연결·해제

버전 **v1.0** · 작성일 **2026-11-23 KST** · 완료일 **2026-11-24 KST** · 작성자 orchestrator · 상태 **COMPLETED**

## 최신 판정

2026-11-24 사용자 **“인텔리제이에서 확인하였습니다.”**를 수신했다. 직전 안내한 실제 Google·IntelliJ 확인에 대한 사용자 수용 완료로 AC10을 PASS 처리하고 F15 전체 완료로 반영한다. 실제 인증 화면을 에이전트가 관측·자동 검증했다는 의미로 확대하지 않는다. 아래 과거 대기 표현은 당시 실행 이력이다.

승인 범위의 구현과 자동 검증을 마쳤다. 독립 API proof/concurrency/actors/errors 네 fixture 및 브라우저 workflow/errors/late 세 그룹이 각각 최초1회 PASS했다. 실제 PG에서 양 수단 동시 해제/같은 subject 연결1승자·중간 상태/권한/F11 변경 차단·만료 Google payload 정리/PW 증명 유지·오류 쿠키 변조/지연 차단을 확인했다. UI1440 카드 top 차이0·360 overflow0, 취소·계정 전환·저장소 비밀 미보존을 확인했다. 실제 Google 연동이 아닌 합성 OIDC API와 API 대역 브라우저 검증을 구분한다. [QA 원본](../../qa/reports/F15/runs.md)을 단일 실행 근거로 유지한다.

dev는 `node scripts/f15-migration-check.mjs dev` 최초1회 PASS(2026-11-23T08:45:44.035Z). 기존 계정/credential/Google 연결/MFA/세션/버전·CHECK를 보존하고 신규3테이블·한정 DELETE/재배정 UPDATE 금지·append-only 권한을 확인했다. dev probe는 실행하지 않았다. 사용자3000/9229 listener 사전/후 없음·임의 종료0, 소유 API3001/PID23655와 웹5174/PID28164는 소유자가 종료했다. 기존 Google 비밀/설정을 덮어쓰지 않았다.

구현·독립 자동 QA·test/dev 보존 적용과 AC10 사용자 수용을 모두 마쳤다. Git stage/commit/push는 실행하지 않았고 기존 staged font 상태도 보존했다. UI01/OPS04는 별도 대기 상태다. 정량 사용량 집계 불가와 실제 재실행 원인/개선은 Git 제외 로컬 분석으로 분리했다.

승인 기록: 2026-11-23 사용자 **“PLAN-018 v1.0 F15 승인합니다.”**를 확인했다. v1.0 전체 구현·기본 한도 내 검증·test/dev 보존 적용 범위로 착수한다. Git commit/push·공개 배포·QA 초과 승인은 포함하지 않는다. 아래 미승인 표현은 초안 작성 당시 이력이다. API 계약은 [F15 계약](../contracts/F15-login-methods-api.md)으로 고정한다. OPS04 start만 있고 finish가 없는 상태를 확인했으므로 겹치는 독립 사용량 계측은 하지 않으며 정량 집계 불가로 분리한다.

backend 인계: [실제 DTO·검증·fixture](../../backend/docs/f15-login-methods.md)를 기준으로 최종 build3 PASS에서 코드/dist를 동결했다. 선택 정책3개 최초 PASS·test migration 최초 PASS, 최소 HTTP는 최초 성공한 네 변경을 재사용하고 logout helper 기대값 오류/미도달 항목만 누적2회차 PASS다. callback 오류 분류 영향은 helper 구문 오류 수정 후 누적2회차 PASS다. schema 준비는 generate 실패·같은 오류 validate 진단·수정 후 generate 성공의 총3회다. backend build/schema 추가 실행은 승인되지 않았다. 만료 Google payload의 실제 정리는 독립 QA에 남겼다. dev 적용은 아직 없으며 frontend 담당자에게 직렬 인계했다.

frontend 인계: [화면·DTO·DOM·검증](../../frontend/docs/f15-login-methods.md)에 따라 type2 PASS(첫 실행 새 테스트 리터럴 타입 추론 오류), 선택15건 최초 PASS·build 최초 PASS에서 코드를 동결했다. inspect의 Google 증명 기한을 전체 작업 보장 시각으로 표시하지 않고 선행 비밀번호 만료/서버410 재시작을 안내한다. QA5174 준비 후 독립 QA로 인계했다. 정적 QA 사전 검토에서 확정된 인증 우회 결함은 발견하지 못했으며 실행 판정은 아직 남아 있다.

## 1. 승인 상태·기준

사용자의 “확인하였다. 다음을 진행해줘.”에 따라 F12 다음 초기 인증 기능인 F15를 계획한다. **이 문서의 구현 승인은 아직 없다.** 현재까지 문서·코드 조회, backend 읽기 전용 검토와 공식 자료 확인만 수행했다. 코드·테스트·설정 작성, 설치, 서비스 실행, DB 변경은 하지 않았다.

기준은 [F15 체크리스트](../11-implementation-checklist.md#f15-로그인-수단-연결해제), AUTH-05, D-36·D-38·D-47·D-59·D-60, [보안 기획](../09-privacy-and-security.md), [완료된 F12](PLAN-017-F12-google-signin.md)다. [계획 Workflow](../../workflows/plan-feature.md)를 따르며 승인 후 [구현](../../workflows/implement-feature.md)·[QA](../../workflows/qa-feature.md) 매뉴얼을 적용한다.

승인 요청은 아래 F15 전체 범위다. QA 기본 3회 초과, Git commit/push, 공개 배포는 포함하지 않는다. 사용자 승인 발언·시점·승인 버전은 실제 답변을 받은 뒤 기록한다.

## 2. 목표·범위

직접 가입 회원이 기존 계정을 유지하면서 Google을 연결하고, Google 가입 회원은 같은 서비스 이메일에 직접 비밀번호를 추가할 수 있게 한다. 연결 현황과 변경 이력을 본인이 확인하고, 마지막 사용 가능한 로그인 수단은 제거하지 못한다. 다른 계정으로 정보·권한·예약을 합치지 않는다.

포함:

- 본인 로그인 수단 조회, Google 연결·해제, 직접 비밀번호 최초 추가·제거.
- 현재 계정 재인증과 연결 대상 Google 계정 인증, 일회 증명·경합 보호.
- 직접 비밀번호를 보유한 운영자의 Google 로그인 및 기존 MFA·복구 연계.
- 수단 변경 이력, 기존 세션 전체 철회, 변경 후 새 로그인 안내.
- test/dev 추가 마이그레이션, 기존 데이터 보존 검증, 실제 Google/IntelliJ 사용자 확인.

제외: 다른 회원 계정 병합·수단 강제 이전, 운영자에 의한 타인 수단 편집, Google 전용 운영자 지정, 이메일 변경(F16), 비밀번호 변경/분실 복구 재구현(F11), Kakao/Naver, Slack/이메일 신규 발송, 배포·추가 의존성 설치. 기존 패키지로 수행하며 새로운 의존성이 필요하면 영향부터 재검토한다.

## 3. 정책·결정

| 항목 | 상태 | 처리 |
| --- | --- | --- |
| 서비스와 Google 이메일 불일치 | 사용자 확정 | “서로 달라도 본인 인증 후 연결 허용 (권장)” 선택. 이메일 동일 여부로 연결·병합하지 않는다. 서비스 이메일·이름·부서는 유지한다. |
| 운영자 Google 로그인 | 사용자 확정 | “운영자도 Google 로그인 + 기존 MFA 허용 (권장)” 선택. 직접 비밀번호 보유를 유지하고 매 로그인 기존 MFA를 적용한다. |
| 변경 가능 상태 | 이번 승인 요청안 | ACTIVE 본인만 수단을 변경한다. PENDING/REJECTED는 기존 상태 확인·재신청만, SUSPENDED/WITHDRAWN·RECOVERY_ONLY·PASSWORD_CHANGE_ONLY는 변경 불가다. |
| 현재 계정 재인증 | 이번 승인 요청안 | 비밀번호 보유자는 현재 비밀번호를 확인한다. Google 전용 회원이 비밀번호를 추가할 때는 이미 연결된 정확한 Google 계정으로 새 인증 절차를 완료한다. |
| 운영자 추가 인증 | 기존 확정 유지 | 위 본인 확인 외 기존 서비스 MFA가 필요하다. 기본 최근5분, DEV01은 동일 유효 세션의 기존 개발 예외만 유지한다. Google 인증으로 MFA를 대체하지 않는다. |
| 마지막 수단 | 이번 승인 요청안 | Google 해제는 정상 직접 비밀번호가 있을 때만, 직접 비밀번호 제거는 활성 Google 연동 및 해당 계정의 새 인증 확인 후만 가능하다. SUPER_ADMIN은 비밀번호 제거 불가다. |
| 수단 수 | 이번 승인 요청안 | 회원당 PASSWORD 1개·GOOGLE 1개. 다른 Google로 바꾸려면 직접 비밀번호를 확보한 뒤 기존 Google 해제→새 연결 순서다. |
| 증명 유효기간 | 이번 승인 요청안 | OAuth 진행은 시작부터10분, 재인증/연결 완료 증명은 발급부터5분이며 OAuth 전체 기한을 넘지 않는다. 최종 작업에 한 번만 사용한다. |
| 공급자 비활성 | 이번 승인 요청안 | Google disabled/설정 오류이면 연결·Google 재인증·비밀번호 제거를 차단한다. 비밀번호가 있으면 Google 해제는 허용한다. 기존 Google 전용 계정의 장애 복구를 자동 우회하지 않는다. |
| 성공 후 세션 | 이번 승인 요청안 | 모든 기존 세션 철회 및 현재 브라우저 session/binding/작업 증명 쿠키 제거. 새 로그인으로 다음 수단을 확인한다. |

위 “승인 요청안”은 아직 확정 결정이 아니다. 이 버전 전체 승인 시 채택한다. 공급자 자체 장애 이후까지 Google 전용 회원의 접속을 보장하는 것은 아니므로 비밀번호 제거 화면에 복구 의존성을 설명한다.

## 4. 백엔드·DB 설계

### 4.1 인증 경계와 흐름

1. 인증된 본인이 로그인 수단 화면에 진입한다. 서버가 ACTIVE·capability·제한 세션·현재 역할·authVersion을 검증한다.
2. Google 연결은 현재 비밀번호 재확인 및 운영자 MFA 확인 후 시작한다. PASSWORD_ADD는 Google 전용 계정에 연결된 정확한 subject 재인증, PASSWORD_REMOVE는 현재 비밀번호와 남길 Google 계정 재인증, GOOGLE_UNLINK는 현재 비밀번호 확인을 요구한다.
3. 서버의 로그인 수단 전용 흐름/증명은 operation·actorUserId·현재 session hash·authVersion·브라우저 binding/generation에 묶는다. 클라이언트가 보낸 사용자 ID·subject를 소유 근거로 삼지 않는다.
4. LINK 대상의 새 Google 인증을 검증한다. 이미 다른 User에 연결된 provider/subject는 최종 transaction에서도 충돌로 거절한다. 자기 계정에 이미 연결돼 있으면 상태 충돌로 처리하며 추가 이력·세션 철회를 만들지 않는다.
5. callback은 검증된 단기 증명만 발급하고 고정된 완료 화면으로 이동한다. GET callback 자체에서 수단/계정/앱 세션을 변경하지 않는다. 확인 화면에서 POST로 최종 적용하며 REAUTH는 정확히 기존 본인 subject일 때만 인정한다.
6. 최종 적용에서 세션·상태·역할·epoch·MFA·증명·남길 수단을 다시 검사하고 수단 변경/버전 증가/이력/모든 세션 철회를 한 transaction으로 처리한다. 실패하면 수단/이력/세션은 그대로다. 무효·재사용·실패 증명은 재사용을 막기 위해 종료할 수 있다.
7. commit 성공 뒤 쿠키를 지우고 재로그인을 안내한다. 응답 손실 후 같은 요청을 보내도 변경·이력은 중복 생성하지 않으며 새 로그인/현황 조회로 결과를 확인한다.

F12 익명 SIGN_IN·SIGNUP과 인증된 LINK·REAUTH는 별도 DB 흐름/증명 테이블과 별도 작업 쿠키로 분리한다. 공용 callback은 서버가 저장한 state의 소속으로만 분기하며 query의 purpose/returnTo를 신뢰하지 않는다. 기존 F12 finish/signup은 F15 증명을 소비할 수 없다. 로그인 중인 context를 OPEN/OAUTH로 되돌리지 않고 SIGNED_IN 상태에서 검증된 actor의 F15 generation만 갱신한다. 새 작업 시작·계정 전환·로그아웃·세션 철회·만료 시 이전 결과 적용을 막는다.

Google 인증은 기존 openid-client6.9.1의 고정 Google issuer, state·nonce·PKCE S256·서명·audience·만료 검증을 재사용한다. 새 authorization 요청과 정확한 subject 확인이 기준이다. **Google 계정 선택 화면이 매번 Google 비밀번호 입력을 강제한다는 보장은 하지 않는다.** 공식 문서는 prompt의 none/consent/select_account와 설정이 필요한 auth_time 요청을 설명하며, 현재 서비스는 별도 Google 인증시각 설정을 사용하지 않는다. 검증되지 않은 prompt=login/max_age 동작에 의존하지 않는다. 이 한계는 Google 전용 회원의 재인증 안내와 실제 수용 확인에 명시한다. [Google OIDC 공식 문서](https://developers.google.com/identity/openid-connect/openid-connect#authenticationuriparameters)

### 4.2 데이터·마이그레이션·동시성

- ProviderIdentity의 기존 provider/subject·user/provider unique를 유지한다. issuer는 고정 GOOGLE provider와 서버 검증으로 정규화한다. 임의 issuer/사용자 재배정 UPDATE는 허용하지 않는다. 해제에 필요한 DELETE만 runtime에 추가한다.
- ProviderIdentity INSERT/DELETE에 User.authVersion 증가 trigger를 추가한다. PasswordCredential INSERT/DELETE는 기존 증가 trigger를 재사용하므로 서비스에서 중복 증가시키지 않는다. 비밀번호 제거에 필요한 DELETE 권한만 추가한다. 기존 F12 신규 가입도 증가 후 최신 epoch로 세션을 발급해야 한다.
- 신규 로그인 수단 흐름은 목적·사용자·session hash·authVersion·generation·state hash·nonce/PKCE 암호화 payload·상태·기한, 증명은 operation·바인딩·암호화 최소 claims·사용 시각을 보관한다. 상태/일회 사용·기한 CHECK와 조회/정리 인덱스를 둔다. 토큰·authorization code는 영속 저장하지 않는다.
- 신규 append-only LoginMethodEvent에는 본인 ID·작업 종류·시각·operation ID만 남긴다. 비밀번호·원문 subject·Google 이메일·토큰·IP 원문은 남기지 않는다. operation unique로 중복 이력을 막고 runtime UPDATE/DELETE는 부여하지 않는다. 자기 계정 조회만 허용한다.
- Google 이메일은 연결 확인 시에만 proof의 암호화 payload에서 사용하고 종료/만료 후 제거한다. ProviderIdentity에 표시용 이메일을 새로 영속 저장하지 않는다. 기존 연결은 “Google 연결됨”으로 표시하며 원문 sub를 노출하지 않는다.
- 잠금은 기존 순서를 재사용한다: 필요한 browser context → provider/subject 조율 → 정렬된 User → MFA → Session → 수단/흐름/증명. DB 잠금 중 Google 네트워크 교환은 하지 않는다. 서로 다른 계정의 같은 subject 연결, 양 수단 동시 해제, F10 승격/회수·정지·F11 초기화와의 경합을 재검사한다.
- 마지막 수단·운영자 비밀번호 보호는 잠긴 최신 User 기준의 서비스 불변조건으로 강제하며 runtime 권한만으로 안전하다고 간주하지 않는다. Google 설정 활성 여부도 검사하되 공급자 현재 가용성을 확정하는 지표로 표현하지 않는다.
- 기존 데이터 backfill/계정 연결은 하지 않는다. 기존 credentials·MFA·역할·상태·심사·이력을 보존한다. 만료 흐름 정리는 기존 청소 주기를 재사용하고 F15 테이블만 확장한다. 보안 이력의 보존/파기는 기존 정책에 맞추며 이 계획에서 임의 보존기간을 만들지 않는다.

### 4.3 운영자 Google 로그인·MFA

AuthService의 Google SUPER_ADMIN 일괄 차단을 직접 비밀번호 보유 운영자에 한해 확장한다. Google primary 인증 후에는 기존 MFA 등록/검증 전 관리 기능을 차단한다. AuthState에 GOOGLE_TOTP를 추가하고 GOOGLE_ONLY/RECOVERY_ONLY·factor version·epoch를 서버가 계산한다. 프론트 strict decoder도 같은 계약을 사용한다.

MfaService의 세션 회전이 기본값 PASSWORD로 바뀌지 않도록 authenticationMethod를 보존한다. 등록·교체·재인증의 기존 현재 비밀번호 요건, 복구 코드 제한, 오프라인 복구 권한, 최초 로그인 기준 절대8시간·유휴30분·DEV01 경계를 유지한다. Google 전용 회원은 운영자로 지정할 수 없으며 먼저 비밀번호를 추가해야 한다. MFA 미완료 운영자가 로그인 수단 변경을 통해 MFA를 우회할 수 없다.

## 5. API·UI 계약안

승인 후 root가 `docs/contracts/F15-login-methods-api.md`를 작성해 backend/frontend에 같은 계약을 인계한다. 아래 경로는 새 API 설계안이며 이미 존재한다고 주장하지 않는다. 기존 API 오류 envelope/CSRF·Origin·no-store 정책을 재사용한다.

| 메서드·경로 | 요청/응답 핵심 | 권한·부작용 |
| --- | --- | --- |
| GET /api/auth/login-methods | `{ methods:{password,google}, canAddPassword, canRemovePassword, canLinkGoogle, canUnlinkGoogle }` | ACTIVE 본인, 서버 계산 boolean. 비밀·subject 없음 |
| GET /api/auth/login-methods/events | `cursor?`, `{items:[{id,operation,createdAt}],nextCursor}` | 본인 이력, 최신순·UTC ISO8601·기본20/최대50 |
| POST /api/auth/login-methods/reauthenticate | `{operation,currentPassword}` → `{expiresAt}`와 HttpOnly 일회 작업 증명 | 비밀번호 확인·운영자 MFA, proof 원문을 JS에 주지 않음 |
| POST /api/auth/login-methods/google/start | `{purpose:'LINK'|'REAUTH',operation}` → `{authorizationUrl}` | LINK는 현재 계정 재인증 증명 필요, REAUTH는 기존 Google 수단 필요 |
| GET /api/auth/google/callback | 기존 callback에서 state 소속으로 분기 | F15는 작업 proof만 발급 후303 /security/login-methods/complete |
| POST /api/auth/login-methods/google/inspect | `{}` → `{purpose,googleEmail:string\|null,expiresAt}` | 현재 actor/증명 확인, 완료 화면의 대상 확인 전용·no-store |
| POST /api/auth/login-methods/google/link | `{}` → `{reauthenticationRequired:true}` | LINK·기존 계정 재인증 모두 확인 후 연결/철회 |
| POST /api/auth/login-methods/google/unlink | `{}` → 같은 성공 응답 | 현재 비밀번호 증명·남길 credential 확인 |
| POST /api/auth/login-methods/password | `{newPassword,newPasswordConfirmation}` → 같은 성공 응답 | Google 전용·본인 Google REAUTH 증명, 서비스 이메일 유지 |
| DELETE /api/auth/login-methods/password | `{}` → 같은 성공 응답 | MEMBER만, 현재 비밀번호+남길 Google REAUTH 증명 |
| POST /api/auth/login-methods/cancel | `{}` → `{cancelled:true}` | 해당 브라우저 작업만 폐기, 로그인 세션 유지 |

작업 종류는 GOOGLE_LINK/GOOGLE_UNLINK/PASSWORD_ADD/PASSWORD_REMOVE다. 서버가 조합을 허용 목록으로 제한하고 purpose·operation 혼용을 거절한다. currentPassword/newPassword는 서버 요청 로그·브라우저 저장소에 저장하지 않는다. 새 비밀번호는 F07의15~128자·Unicode/공백·흔한 비밀번호 차단·기존 byte 한도·Argon2id 정책을 재사용한다. 기존 비밀번호 변경은 F11로 안내한다.

401 세션 만료,403 상태/추가 인증/역할 제한,409 METHOD_ALREADY_LINKED·IDENTITY_UNAVAILABLE·LAST_LOGIN_METHOD·ADMIN_PASSWORD_REQUIRED·METHOD_STATE_CHANGED,400 검증 실패,410 작업 만료,429 호출 제한을 공통 형식으로 정의한다. 타 회원 정보는 충돌 응답에 포함하지 않는다. 공급자 disabled는503으로 안전하게 거절한다. 신규 시작/재인증은 user와IP별15분10회, callback은IP별15분30회, 최종 적용은 user별15분10회를 상한으로 제안한다. 기존 F12 예산은 초기화/완화하지 않는다.

UI는 `/security/login-methods`에서 계정 이메일, 직접 로그인 카드, Google 카드, 변경 이력을 구분한다. UI01의 색상·카드·버튼·폼 간격과 상단 정렬을 재사용한다. 기존 두 인증 화면 전체를 다시 디자인하지 않는다. Google 연결 전 현재 비밀번호 → Google 계정 선택 → 서비스 계정/Google 이메일 확인 → 명시 연결 버튼 순서다. Google 전용 회원은 재인증 후 새 비밀번호/확인을 입력한다. 제거 시 남는 수단·세션 종료를 안내하고 확인한다. 운영자 비밀번호 제거는 사유와 함께 비활성화한다.

목록 로딩/이력 빈 상태/Google 취소/만료/네트워크 오류/충돌·재조회·버튼 중복 제출을 처리한다. 계정 전환이나 늦은 응답이 이전 회원의 이메일·이력을 렌더링하지 않도록 요청 취소와 actor/generation 검사를 한다. 키보드·label·오류 연결·모바일 카드 한 열·완료 안내 focus를 지원한다. 원문 증명은 URL/localStorage/sessionStorage/React 상태에 넣지 않는다.

## 6. 역할·순서·Tool

예상 대상은 backend 약15~20개, frontend 약6~8개, QA 약3~5개, 공통 문서 약4~6개다. 인증·MFA·DB 권한을 가로지르므로 병렬로 구현하지 않는다. 오케스트레이터가 계약을 고정하고 기존 소유자를 **backend → frontend → QA** 순서로 재사용한다. 같은 파일 작성자는 한 명이며 다른 영역은 수정 요청으로 인계한다.

| 단계 | 담당·실제 배정 | 범위·완료 산출물 |
| --- | --- | --- |
| P0 승인·계약 | root, 부모 모델 유지 | 이 계획 승인 기록·공통 F15 계약·체크리스트. 현재 backend 읽기 전용 검토만 완료 |
| B1 DB·정책·흐름 | backend_f08_resume, GPT-6.1 Sol high | backend/**만: Prisma schema/추가 migration, 로그인 수단 service/controller·proof/policy, Google callback/auth/browser context·MFA 영향, 선택 tests·fixture·docs |
| B2 일괄 검증·인계 | 같은 backend | 변경 타입/SQL/모든 session 회전·삭제 경로를 먼저 대조한 뒤 build·선택 테스트·test migration·최소HTTP, 실제 DTO/시나리오/회차 인계 |
| F1 화면·상태 | frontend_f08_resume, GPT-6.1 Sol medium | frontend/**만: 로그인 수단 화면/API·라우트/탐색·AuthState strict decoder·관련 MFA 화면 영향·선택 tests·docs |
| Q1 독립 검증 | qa_f08, GPT-6.1 Sol high | qa/**만: F15 API/경계/브라우저 검사와 qa/reports/F15/runs.md. 개발자 통과 전체 반복 없이 추가 위험 중심 |
| P1 통합·dev·수용 | root 조율, backend dev 적용 | QA 후 dev 보존 마이그레이션·사용자 재실행 안내·실제 Google/IntelliJ 결과·판정/개선 기록 |

패키지 스크립트 확인 결과 backend `pnpm build`와 `node scripts/backend.mjs test <선택된 dist/tests/...>`를 재사용할 수 있다. frontend는 `pnpm typecheck`, 선택 파일을 지정한 기존 Node test runner, `pnpm build`를 사용한다. QA의 기존 `pnpm test`는 F15 전용이 아니므로 전체 실행하지 않고 기존 CDP/HTTP helper를 이용한 `qa/scripts/f15-*.mjs`를 승인 후 준비한다. 새 스크립트/테스트 이름은 작성·존재 확인 뒤 실행 기록에 확정한다. 현재 이를 실행한 것은 아니다.

DB는 기존 Docker dev15432/test15433, API는 사용자3000/에이전트3001, 웹은5173/5174를 유지한다. 실제 명령·대상·로그 경로를 소유자가 확인하고 backend/scripts의 DB/마이그레이션·F12 합성 OIDC fixture를 재사용한다. 테스트 자료는 합성 계정에만 만들고 종료 시 원래 baseline을 확인한다. 사용자 IntelliJ 프로세스가 실행 중이면 스키마 적용 전 중지를 요청하며 에이전트가 종료하지 않는다. 사용자 실행과 충돌하는 포트를 임의 변경하거나 점유하지 않는다.

모든 생성물·캐시·의존성·로그는 소유 역할 폴더 안, 공통 문서는 root가 작성한다. 인계는 공통 계약·변경 요약·실제 명령/결과/회차를 한 번에 전달하고 중간 전체 로그 반복 읽기·상시 진행 조회를 하지 않는다. B1은 데이터/계약과 인증 흐름을 중간 산출물로 묶되 코드 동시 작성자는 늘리지 않는다.

사용량은 [정책](../13-local-usage-metadata-policy.md)을 따른다. UI01/OPS04 미종료 경계 때문에 F12와 마찬가지로 현재 F15 독립 정량 집계 가능 여부가 미확정이다. 승인 후 경계 메타데이터만 확인하고 충돌이 유지되면 수치를 만들거나 기존 경계를 강제 종료하지 않는다. 완료 시 역할별 재실행·문맥 반복 원인과 개선을 정성 분석하며 기록은 Git 제외 `.cache/usage/F15/`에 한정한다. 본문·비밀 수집/외부 전송은 하지 않는다.

## 7. 검증·완료 기준

공통 원본은 승인 후 QA 한 명이 작성할 `qa/reports/F15/runs.md`다. 개발자의 실행도 같은 범위 누적 회차로 인계한다. 초기 build 전에 API/타입/fixture 필수 필드·SQL native cast·인증수단 회전 보존과 session/binding 제거 호출부를 함께 대조해 F12의 반복 빌드를 예방한다.

| AC | 검증 범위·기대 결과 |
| --- | --- |
| AC01 | PASSWORD 회원의 다른 이메일 Google 연결, 같은 User/상태/역할·서비스 이메일 보존, 새 Google 로그인 성공. 새 User/자동 병합 없음 |
| AC02 | Google 전용 회원은 정확한 연결 계정의 새 인증 후만 비밀번호 추가, 직접 로그인 성공. 다른 subject·이메일만 같은 계정은 실패 |
| AC03 | 마지막 수단 제거 금지, Google disabled 시 비밀번호 제거 금지, 운영자 비밀번호 제거 금지. 양 수단 동시 해제도 최소 하나 유지 |
| AC04 | 타 회원 subject 연결·LINK/REAUTH/SIGN_IN 증명 혼용·다른 session/user/generation·만료/재사용·CSRF/Origin 우회 거절 |
| AC05 | 운영자 Google primary 후 MFA 전 관리 차단, TOTP 후 GOOGLE_TOTP, 회전/재인증/복구에서 GOOGLE 보존. 기본5분/DEV01·8h/30m 유지 |
| AC06 | PENDING/REJECTED/정지/탈퇴/RECOVERY_ONLY/강제변경 차단. F10 승격/회수·F11 초기화·세션 철회가 교환 도중 발생해도 최종 적용 차단 |
| AC07 | 변경·epoch·이력·전체 세션 철회 원자성, 성공 후 쿠키 제거/새 로그인, 실패 시 부분 변경 없음. F12 익명 signup 최신epoch·F11/F08 재로그인 회귀 없음 |
| AC08 | 실제 PostgreSQL unique/grant/CHECK/trigger/immutable 재배정 방지·기존 dev/test 자료 보존. identity 변경 버전 증가 정확히1회 |
| AC09 | 화면 카드 정렬·동작·로딩/빈 이력/오류·취소·지연·계정 전환·중복 클릭·키보드·모바일, 이전 회원/비밀 노출 없음 |
| AC10 | 사용자 IntelliJ에서 실제 다른 이메일 Google 연결/로그인, Google 전용 비밀번호 추가, 운영자 Google+MFA, 해제 후 기존 수단 거절·남은 수단 로그인 확인 |

backend는 정책/서명 검증의 기존 통과를 재사용하고 새 목적 분리·잠금·수단 변경·MFA 영향에 선택 테스트를 추가한다. 첫 test migration/최소 HTTP에 AC01~08을 묶어 fixture/실제 DTO를 인계한다. QA는 추가 경합·악의적 증명·브라우저 경계를 독립 검증하고 같은 정상 흐름 전체를 반복하지 않는다. 소유 fixture에서 기존 계정 복제·원문 비밀 출력 없이 운영자/전용 회원을 합성한다.

서명된 합성 OIDC·test PostgreSQL 검사와 실제 Google 사용자 수용은 구분한다. 실제 Google 비밀번호 입력 강제·서비스 외 Google 계정 보안 설정·실제 계정 복구를 자동 검증했다고 보고하지 않는다. 실제 수용은 사용자가 제공하는 성공/문제 결과만 기록하고 비밀번호·OTP·QR·복구 코드·OAuth 값은 받지 않는다.

**동일 검증 범위는 최초 실패 포함 최대3회**, 통과 시 종료·자동 재시도0. build를 typecheck 등으로 이름만 바꿔 한도를 우회하지 않는다. 변경/오류 근거가 있는 실패 항목만 재검증한다. 4회차 이상은 기존3회 결과·최소 수정·추가 횟수/범위/예상 시간을 제시해 별도 승인받는다. 실패 원인/예방책은 [자기 개선 Workflow](../../workflows/self-improvement.md)에 따라 증거가 있는 내용만 [개선 기록](../lessons-learned.md)에 남긴다.

인증 우회·수단 소실·계정 오연결·기존 MFA/세션 회귀·정보 노출은 완료 차단이다. 자동 QA·test/dev 보존·AC10 사용자 확인까지 충족해야 F15 전체 완료로 체크한다. 미실행/외부 설정 대기는 별도 표기한다.

## 8. 외부 설정·위험·복구

기존 backend 비추적 `.env.google.dev/test`의 GOOGLE_OAUTH_ENABLED/CLIENT_ID/CLIENT_SECRET/REDIRECT_URI/FLOW_ENCRYPTION_KEY를 재사용한다. 기존 callback URI와 openid email scope를 유지하며 Cloud 새 클라이언트·추가 scope·새 비밀 입력은 원칙적으로 필요 없다. 실제 값 열람/출력/덮어쓰기는 하지 않는다. 프론트엔드에 secret을 주지 않으며 [환경 가이드](../12-environment-and-secrets.md)의 Git/Docker 제외·로딩·키 관리 기준을 유지한다. 외부 전송은 사용자 동작에 따른 기존 Google 인증뿐이며 Slack/메일 통지 연동은 후속 단계다. 이번에는 화면 성공 안내·본인 변경 이력을 제공한다.

가장 큰 위험은 인증수단 제거 후 접속 장애, 운영자 MFA 우회, 서로 다른 Google 계정 오연결, F12 익명 흐름 회귀다. 본인/목적 바인딩·명시 확인·남길 수단 증명·운영자 비밀번호 유지·최종 transaction 검사로 줄인다. 다만 Google 기존 로그인 세션을 통한 재인증은 기기 잠금 해제나 Google 비밀번호 재입력을 보장하지 않는다는 한계가 남는다.

마이그레이션은 추가 방식이며 기존 자료를 reset/drop하지 않는다. test에서 보존/최소권한·정상 신규 가입을 먼저 검증한 뒤 dev에 적용한다. dev 전 사용자 backend 중지 확인과 대상 DB/마이그레이션 상태·기존 자료의 비민감 baseline을 확인한다. 실패 시 서비스를 재개하기 전에 원인과 적용 상태를 확인한다. 코드만 과거로 되돌려 새 GOOGLE_TOTP/trigger와 불일치를 만들지 않는다.

이미 수단을 변경했다면 삭제한 credential/연결을 자동 복원하지 않는다. 기존 승인된 복구 절차 또는 별도 승인된 전진 수정으로 해결한다. 운영 데이터·볼륨 삭제/원문 비밀 백업/강제 계정 변경은 이 승인에 포함하지 않는다. 개발계 Docker 배포·이미지/CI 구성도 이번 대상이 아니다.

## 9. 검토·승인 요청과 이력

승인 요청: **PLAN-018 v1.0 F15 전체 범위**. 핵심은 다른 이메일 연결 허용, 직접 비밀번호를 유지하는 운영자의 Google+MFA 로그인, ACTIVE 본인만 변경, 마지막 수단 보호, 변경 후 모든 세션 종료다.

승인 후 계약 고정 → backend 구현/test 검증 → frontend → 독립 QA → dev 보존 적용 → 사용자 실제 확인 순서로 진행한다. 승인 전에는 구현하지 않는다. Git commit/push는 실행하지 않으며 기능 완료와 push 승인을 분리한다.

| 버전·날짜 | 내용 | 실제 승인 |
| --- | --- | --- |
| v1.0 · 2026-11-23 | F12 이후 F15 상세 계획. 이메일 불일치 연결/운영자 Google+MFA에 사용자 선택 반영, 나머지 세부안 승인 요청 | 구현 승인 없음 |
| v1.0 · 2026-11-23 승인 후 | 전체 구현 승인, 공통 계약 고정·backend 착수. 기존 Google claim의 이메일 누락을 보존하도록 inspect 표시값만 nullable로 구체화. 소유 기준 provider/subject·수단 정책 변화 없음 | 사용자 “PLAN-018 v1.0 F15 승인합니다.” |
| v1.0 · 2026-11-23 자동 검증 후 | backend/frontend·독립 API/UI·test/dev 보존 적용 완료, 소유 서비스 정리. 실제 Google/IntelliJ 수용 요청 | 기존 승인 범위, AC10 답변 대기 |
| v1.0 · 2026-11-24 완료 | 사용자 IntelliJ 확인 보고를 AC10 PASS로 기록, F15 전체 완료. 추가 제품 검증/서비스/DB/Git 작업 없음 | 사용자 “인텔리제이에서 확인하였습니다.” |
