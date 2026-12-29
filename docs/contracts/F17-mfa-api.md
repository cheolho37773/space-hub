# F17 운영자 MFA·복구 API 계약

후속 F11 경계: [F11 계약](F11-password-reset-api.md)의 PASSWORD_CHANGE_ONLY 세션은 모든 MFA endpoint에서 거절한다. 임시값으로 최초 비밀번호를 바꾸고 로그아웃한 뒤 새 정상 로그인에서 기존 INITIAL/VERIFY/RECOVERY 절차를 거친다. 비밀번호 초기화가 MFA 기기/복구 코드를 초기화하거나 MFA 완료를 부여하지 않는다.

후속 DEV01 확장: 사용자 승인된 [DEV01 freshness 계약](DEV01-mfa-freshness.md)이 AuthState.mfa/보안 요약에 `freshnessPolicy`를 추가한다. 기본5분은 유지하고 개발 전용 명시 설정만 세션 한정 예외를 허용한다. DEV01 구현/검증 상태는 PLAN-015를 따르며 아래 F17 완료 기록과 구분한다.

버전 **v1.0 승인 기준** · 2026-11-18 KST · 2026-11-19 사용자 확인 완료 · [PLAN-009](../plans/PLAN-009-F17-admin-mfa-recovery.md)과 함께 승인됨. 구현·독립 자동 QA·dev/test 적용·사용자 인증 앱 확인 완료. F06 AuthState의 아래 호환 변경과 MFA API를 하나의 계약으로 적용한다.

## 공통·AuthState 변경

ACTIVE/SUPER_ADMIN 대상, 유효 로그인 세션과 상태 변경의 정확한 Origin/X-CSRF-Token 필수. 기존 dev5173→API3000/test5174→API3001·HttpOnly/target쿠키·no-store·안전 requestId/고정 오류를 유지한다. 복구 세션은 제한된 등록/본인상태/logout만 가능하고 일반 관리/재인증/코드재발급은 거절한다.

F06 user/session/access/csrfToken은 유지한다. assurance는 NONE/PASSWORD_ONLY에 **PASSWORD_TOTP/RECOVERY_ONLY** 추가. `mfa`는 `{ required: boolean, factorState: "NONE"|"ACTIVE"|"RECOVERY_REQUIRED", verified: boolean, freshUntil: string|null }`를 추가한다. 일반/익명은 required=false/verified=false/freshUntil=null로 권한을 부여하지 않는다. 내부 factorVersion/sessionID/해시/seed는 포함하지 않는다. verified는 최신 factor·회원·session 버전으로 서버 판정한다.

번호검증·등록확정·복구·재인증으로 현재 세션이 바뀌면 응답의 `auth`에 새 AuthState/CSRF를 반환하고 새 Cookie를 설정한다. 기존 absoluteExpiresAt은 연장하지 않는다. 기존 로그인/읽기 응답은 AuthState 직접 형식이고 MFA 작업 응답은 아래 wrapper를 사용하므로 혼용하지 않는다. 상세 복구기한은 `recoveryExpiresAt`으로 제한 응답에만 전달한다.

## 엔드포인트

아래 경로의 기본 prefix는 `/api/auth/mfa`다. JSON 추가 키·배열·객체 입력을 거절하고 비밀번호/번호/코드를 URL에 넣지 않는다.

| 메서드·경로 | 입력 | 성공·권한/동작 |
| --- | --- | --- |
| GET `/status` | 없음 | 200 `{ factorState, enrollmentRequired, recoveryExpiresAt }`, 로그인한 운영자 본인만·readonly/no-idle-touch. seed/코드 목록 없음 |
| POST `/enrollment/start` | `{ password }` | 200 `{ enrollmentId, expiresAt, secret, otpauthUri, qrDataUrl }`. 최초 미등록 또는 유효 복구 전용 세션, 기기 교체는 fresh MFA 필요. QR/seed는 이 pending 생성 응답에서만 메모리로 표시 |
| POST `/enrollment/confirm` | `{ enrollmentId, code }` | 200 `{ auth, recoveryCodes: string[10] }`. 바인딩/5분/새TOTP 확인, 활성화·세션회전·원문코드1회발급 |
| POST `/enrollment/cancel` | `{ enrollmentId }` | 204, 해당 세션 pending만 취소. 기존 ACTIVE기기는 유지 |
| POST `/verify` | `{ code }` | 200 `{ auth }`, 현재 로그인의 미검증 PASSWORD_ONLY를 처음 승격·세션회전. 이미 유효 MFA인 세션은409 MFA_STATE_CONFLICT로 재인증 경로 유도, 복구 세션 거절 |
| POST `/reauth` | `{ password, code }` | 200 `{ auth }`, 중요작업용 최근5분 증명·세션회전. 원래 절대기한 유지 |
| GET `/security` | 없음 | 200 `{ factorState: "ACTIVE", recoveryCodesRemaining, freshUntil }`. 실제 AdminMfaGuard 적용·readonly/no-idle-touch 보안요약 |
| POST `/recovery-codes/rotate` | 본문 없음 | 200 `{ recoveryCodes: string[10] }`, FreshAdminMfaGuard·옛세대철회·원문1회. 다른세션의MFA상태/권한을변경하지않음 |
| POST `/recover` | `{ password, recoveryCode }` | 200 `{ auth, recoveryExpiresAt }`, 코드원자소비·옛TOTP/세션차단·10분재등록전용. 새기기확정전남은미사용코드로복구재시작가능 |
| POST `/recover-offline` | `{ password, grant }` | 200 `{ auth, recoveryExpiresAt }`, 소유자승인·미사용/유효10분·user/target/세대결합grant만. 관리 MFA 증명으로 취급하지 않음 |

복구 코드 재발급은 factor 기기교체와 구분한다. 같은 factorVersion을 사용하면서 복구 코드의 별도 generation만 새 값으로 바꾸고 예전 generation 모두 폐기한다. 이 작업 자체로 현재/다른 세션의 이미 유효한 TOTP 증명을 복원하거나 확대하지 않는다. 재발급 원문 유실 시 fresh MFA로 다시 재발급하고 DB에서 원문을 조회하지 않는다.

## 오류·제한

기존 envelope `{ error: { code, message, details? }, requestId }`. 고정 메시지/허용 필드명만, OTP·복구코드·암호문·키/DB예외 원문 비반사.

| HTTP | code/처리 |
| --- | --- |
| 400 | VALIDATION_FAILED/INVALID_JSON, 입력값 없는 형식 오류 |
| 401 | 기존 SESSION_* / INVALID_CREDENTIALS, MFA_INVALID(일반화된 인증수단 오답) |
| 403 | FORBIDDEN/ORIGIN_FORBIDDEN/CSRF_INVALID/MFA_REQUIRED/MFA_FRESH_REQUIRED/MFA_RECOVERY_RESTRICTED |
| 409 | MFA_STATE_CONFLICT / MFA_ENROLLMENT_EXPIRED(바인딩/만료·소비상태를 안전하게 안내) |
| 429 | AUTH_RATE_LIMITED + 정수 Retry-After |
| 503 | SERVICE_NOT_READY, DB/키/암호화/감사 기반 장애 |

일치한 코드의 내부 step/hash·어떤 복구코드가 맞았는지/남은원문은 반환하지 않는다. mfa-account5/mfa-ip100·고정15분 시도 예약, 성공 시 계정만 초기화. 로그인/가입 throttle과 목적 분리. 실패 이력/횟수는 응답 오류에도 보존하고 DB 장애를 성공/우회로 처리하지 않는다.

## 클라이언트·오프라인 경계

AuthState 세대/abort·메모리 저장·readonly 준비를 재사용하고 계정변경/로그아웃/세션회전 때 이전 seed/OTP/코드/응답을 정리한다. 인증 POST 자동 재시도0. 복구 코드·QR·키·grant를 로그/URL/history state/localStorage/sessionStorage/HAR/스크린샷/파일로 자동 저장하지 않는다. 사용자가 직접 별도 안전한 장소에 보관한다.

오프라인 prepare/approve는 HTTP 관리 API로 제공하지 않는다. PROJECT_OWNER의 사람 신원 확인·명시 승인,10분 request/file·DB 승인권한 분리·단일사용·감사를 [PLAN-009](../plans/PLAN-009-F17-admin-mfa-recovery.md)의 Tool 절차로 구현한다. 실제 dev 초기화를 에이전트가 자동 실행할 권한은 없다.
