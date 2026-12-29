# F15 로그인 수단 API 계약

버전 v1.0 · 2026-11-23 · [승인 계획](../plans/PLAN-018-F15-login-methods.md). 구현·합성 OIDC/실제 PostgreSQL API·대역 브라우저 검증 및 test/dev 적용 완료. 2026-11-24 실제 Google/IntelliJ 사용자 수용 완료를 보고받았다. [QA 원본](../../qa/reports/F15/runs.md)을 따른다.

## 공통 경계

ACTIVE 본인만 사용한다. 모든 쓰기는 기존 Origin·CSRF 검증과 no-store를 적용한다. RECOVERY_ONLY/PASSWORD_CHANGE_ONLY·MFA 미완료 운영자는 거절한다. 운영자는 기존 MFA freshness(RECENT5분/기존 DEV_SESSION 예외)를 추가 확인한다. URL/body의 userId·subject·issuer는 받지 않는다. 기존 F06 오류 envelope를 유지한다.

operation은 GOOGLE_LINK/GOOGLE_UNLINK/PASSWORD_ADD/PASSWORD_REMOVE, Google purpose는 LINK/REAUTH다. LINK는 GOOGLE_LINK만, REAUTH는 PASSWORD_ADD/PASSWORD_REMOVE만 허용한다. 사용자당 직접 credential 하나·Google identity 하나다. Google 전용 운영자 지정과 운영자 비밀번호 제거는 금지한다.

## 요청·응답

경로는 `/api/auth/login-methods` 아래다. 미기재 body는 `{}`다.

| 메서드·하위 경로 | 요청 | 200 응답 |
| --- | --- | --- |
| GET / | 없음 | `{methods:{password:boolean,google:boolean},canAddPassword:boolean,canRemovePassword:boolean,canLinkGoogle:boolean,canUnlinkGoogle:boolean}` |
| GET /events | `cursor?`, `limit?` 기본20/최대50 | `{items:[{id,operation,createdAt}],nextCursor:string\|null}` |
| POST /reauthenticate | `{operation,currentPassword}` | `{expiresAt:string}` |
| POST /google/start | `{purpose,operation}` | `{authorizationUrl:string}` |
| POST /google/inspect | `{}` | `{purpose:'LINK'\|'REAUTH',googleEmail:string\|null,expiresAt:string}` |
| POST /google/link | `{}` | `{reauthenticationRequired:true}` |
| POST /google/unlink | `{}` | `{reauthenticationRequired:true}` |
| POST /password | `{newPassword,newPasswordConfirmation}` | `{reauthenticationRequired:true}` |
| DELETE /password | `{}` | `{reauthenticationRequired:true}` |
| POST /cancel | `{}` | `{cancelled:true}` |

날짜는 UTC ISO8601이다. 이력은 createdAt 내림차순·동일 시각 id로 안정 정렬하고 opaque cursor를 사용한다. 다른 회원의 cursor로 정보가 노출되지 않도록 한다. frontend는 `/api/auth/login-methods`를 사용한다. methods는 연결 유무, can*는 현재 정책에 따른 허용 여부다. Google disabled 상태의 기존 identity는 google:true로 표시하지만 canRemovePassword/canLinkGoogle은 false다.

## 작업 순서

- GOOGLE_LINK: 현재 비밀번호 확인 → Google LINK start → callback → inspect/대상 확인 → link.
- GOOGLE_UNLINK: 현재 비밀번호 확인 → unlink. 정상 직접 credential이 남는지 최종 검사한다.
- PASSWORD_ADD: Google 전용 회원의 REAUTH start → callback → inspect/확인 → 새 비밀번호/확인 입력 → POST password.
- PASSWORD_REMOVE: 현재 비밀번호 확인 → 남길 Google의 REAUTH start → callback → inspect/확인 → DELETE password. MEMBER·Google enabled만 허용한다.

새 비밀번호는 기존 F07 정책을 사용하며 서비스 이메일을 직접 로그인 ID로 유지한다. 기존 비밀번호 변경은 F11이다. 재인증은 세션 절대/유휴 기한이나 MFA freshness를 연장하지 않는다.

Google 이메일 claim이 없으면 googleEmail은 null이며 “Google 이메일 정보 없음”으로 표시한다. 소유 확인은 검증된 provider/subject가 기준이다. 표시 이메일 누락을 이유로 기존 Google 회원의 비밀번호 추가를 차단하거나 서비스 이메일을 변경하지 않는다.

완료 화면은 inspect.purpose와 최신 methods/can*로 표시할 작업을 결정한다. LINK는 GOOGLE_LINK, REAUTH와 password:false는 PASSWORD_ADD, REAUTH와 password:true/google:true는 PASSWORD_REMOVE다. 허용되지 않는 조합·조회 사이 상태 변경은 재시작을 안내한다. 이 UI 구분은 인증 근거가 아니며 서버가 실제 operation을 최종 검사한다. 작업 종류 복원을 위해 비밀번호·증명이나 Google 이메일을 브라우저 저장소에 보존하지 않는다.

## Google callback·증명

기존 `GET /api/auth/google/callback`은 서버에 저장된 state 소속으로 F12/F15를 판별한다. F15 정상 callback은 작업 증명 쿠키를 발급하고303 `/security/login-methods/complete`로 이동한다. 실패도 같은 고정 화면에서 비밀 없는 오류 분류로 안내한다. 임의 returnTo는 허용하지 않는다. callback은 identity/credential/User/앱 세션을 변경하지 않는다.

callback에서 확인한 안전한 오류 분류는 operation·actor/session·generation·만료에 HMAC으로 묶은 별도 HttpOnly 쿠키로 전달할 수 있다. inspect는 현재 작업 바인딩을 먼저 검증하고 허용된 오류 코드만 반환한다. 이 값은 인증 증명이 아니며 원문 제공자 오류를 포함하지 않는다. 새 start/cancel/변경 성공·성공 callback에서 이전 오류 쿠키를 지운다. 다른 회원 subject 충돌 등의409를 단순 증명 만료410으로 바꾸지 않는다. 만료·삭제돼 소속을 확인할 수 없는 state는 기존 익명 callback의 안전한 실패 경로로 갈 수 있으며 인증/수단 변경은 일어나지 않는다.

F15 flow/proof는 F12 익명 SIGN_IN과 별도 테이블/쿠키다. HttpOnly·SameSite=Lax·host-only·path=/api, Secure는 기존 환경 정책을 따른다. JS에 증명 원문을 반환하지 않는다. operation/user/session hash/authVersion/context generation에 묶고 context는 SIGNED_IN으로 유지한다. Google 교환은 transaction 밖에서 수행하고 최종 적용 전 모두 재확인한다.

**PASSWORD_REMOVE/GOOGLE_LINK는 비밀번호 확인과 Google 인증을 모두 보존해야 한다.** 한 operation에 독립된 비밀번호 확인 시각/Google 확인 상태를 묶고 callback으로 선행 비밀번호 증명을 덮어쓰지 않는다. 다른 operation을 새로 시작하면 이전 작업을 무효화한다. 필요한 증명은 최종 transaction에서 한 번 소비한다.

OAuth 전체는 시작부터10분, 각 확인 증명은 발급부터5분이며 전체 기한을 넘지 않는다. 선행 비밀번호 증명이 만료되면 재시작을 안내하고 Google 성공만으로 보완하지 않는다. REAUTH는 기존 본인의 정확한 provider/subject, LINK는 새 Google subject의 소유 확인이다. 새 code/nonce/PKCE 교환을 요구하지만 Google 비밀번호 재입력을 강제한다고 설명하지 않는다. Google 이메일이 달라도 허용하며 서비스 이메일은 유지한다.

## 오류·호출 제한

401 세션 만료,403 상태/capability/MFA 부족,409 METHOD_ALREADY_LINKED/IDENTITY_UNAVAILABLE/LAST_LOGIN_METHOD/ADMIN_PASSWORD_REQUIRED/METHOD_STATE_CHANGED,400 입력/검증,410 증명 만료,429 호출 제한,503 Google disabled/설정 오류를 기존 error envelope로 반환한다. 기존 인증 함수의 오류 코드는 유지하며 신규 오류와 구분한다. 계정 전환·만료 뒤 callback/inspect를 성공으로 표시하지 않는다. 다른 회원 이메일/ID는 충돌 응답에 포함하지 않는다.

신규 start/재인증은 user/IP 각각15분10회, callback은IP15분30회, 최종 적용은user15분10회다. cancel/inspect도 기존 범용 API 제한을 따르고 비밀 비교 전에 해당 예산을 검사한다. F12 예산은 초기화하지 않는다.

## 성공·AuthState

수단 변경·정확한 authVersion 증가·append-only 이력·기존 세션 전체 철회를 원자 처리한다. 성공 commit 후 session/binding/operation 쿠키를 모두 제거한다. 이전 SIGNED_IN context를 다시 열지 않는다. frontend는 인증 상태를 갱신하고 로그인 화면에 “로그인 방법을 변경했습니다. 다시 로그인해 주세요.”를 표시한다. 실패 시 수단/이력/세션 부분 변경은 없다. 무효 증명 종료·호출 예산 소비는 별개다.

AuthState.authenticationMethod는 기존 PASSWORD/GOOGLE다. assurance에 GOOGLE_TOTP를 추가한다. Google primary 운영자는 MFA 전 GOOGLE_ONLY, 완료 후 GOOGLE_TOTP, 복구 제한 시 RECOVERY_ONLY다. 기존 mfa/freshness/capability를 유지하고 frontend decoder는 역할/인증수단/credential/MFA 조합을 검사한다. Google 운영자는 password와google을 모두 보유해야 한다. MFA 세션 회전에서도 GOOGLE과 최초 절대 기한을 유지한다.

## 소유권·검증

root만 이 계약을 수정한다. 구현은 backend→frontend→qa로 직렬 인계한다. 중요한 계약/보안 변경은 승인 범위를 검토하고, 의미를 유지하는 구체화도 담당자들에게 함께 알린다. 선택 검증·회차는 qa/reports/F15/runs.md에 인계한다. 인증 우회·증명 혼용·양 수단 동시 해제·운영자 MFA·기존 F12/F11/F08 수명주기를 집중 검증한다.
