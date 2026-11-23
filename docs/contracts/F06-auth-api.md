# F06 인증 API 계약

후속 F11 확장: 승인된 [F11 계약](F11-password-reset-api.md)의 `PASSWORD_CHANGE_ONLY`, `passwordChangeRequired`/`passwordChangeExpiresAt`와 제한 capability를 적용했다. F11 자동 QA·test/dev 적용·사용자 IntelliJ 수용을 완료했다. 임시 로그인은 비밀번호 변경만 가능하고, 변경 후 모든 세션을 종료한 뒤 정상 로그인/MFA를 다시 거친다. 기본 F06/DEV01의 정상 세션 수명과 Cookie/CSRF는 유지한다.

후속 DEV01 확장: AuthState.mfa의 정책 표시 필드와 개발 예외의freshUntil은 [DEV01 계약](DEV01-mfa-freshness.md)을 함께 적용한다. 기존 경로/세션/CSRF 기준은 유지한다.

후속 호환 확장: F17 구현으로 현재 AuthState의 `assurance`와 `mfa` 요약은 [F17 계약](F17-mfa-api.md)을 함께 적용한다. 아래 F06의 원래 필드/경로·쿠키·오류 기준은 유지하며, MFA 완료 미발급 설명은 F06 단계의 범위다.

버전: **v1.0 승인 기준** · 2026-11-18 KST · [PLAN-007](../plans/PLAN-007-F06-direct-auth-sessions.md)과 함께 승인됨. backend/frontend 구현·독립 자동 QA·dev/test 적용·사용자 IntelliJ 확인 완료. 검증 범위와 근거는 [QA 기록](../../qa/reports/F06/runs.md)을 따른다.

## 대상·공통 규칙

- 개발 웹5173 → API3000, QA 웹5174 → API3001의 기존 동일 출처 `/api` 프록시를 사용한다. CORS 허용 범위를 넓히지 않는다.
- 모든 응답은 `Cache-Control: no-store`, 기존 `X-Request-ID`와 비밀 없는 로그 규칙을 유지한다. JSON 본문에 추가 wrapper를 넣지 않는다.
- Cookie 원문·세션 식별자·해시·authVersion·환경 설정은 JSON/오류/로그로 반환하지 않는다. CSRF 토큰만 브라우저 메모리에 전달한다.

## 성공 응답

세션 상태 본문은 다음 필드를 사용한다. 실제 값 대신 타입/의미를 명시한다.

| 필드 | 형식·의미 |
| --- | --- |
| user | null 또는 `{ id, email, name, status, role }`. status/role은 F05 enum. 본인 정보만 |
| session | null 또는 `{ absoluteExpiresAt, idleExpiresAt }`. UTC ISO 시각, 내부 세션 ID 제외 |
| access | `ANONYMOUS` / `SELF_ONLY` / `MEMBER`. 서버가 판정하며 프론트엔드 표시는 권한 검사를 대신하지 않음 |
| assurance | `NONE` / `PASSWORD_ONLY`. F06은 MFA 완료를 발급하지 않음 |
| csrfToken | 유효 형식의 불투명 CSRF 문자열. local/sessionStorage·URL·로그에 저장하지 않음 |

| 메서드·경로 | 요청 | 응답·동작 |
| --- | --- | --- |
| GET `/api/auth/session` | 본문 없음 | 200 위 상태. 익명/무효 세션은 user/session null과 익명 CSRF. 유효 세션은 본인 상태·세션용 CSRF. **유휴시간 연장 없음**. DB 장애는503이며 익명 성공으로 숨기지 않음 |
| POST `/api/auth/login` | JSON `{ email, password }`, `X-CSRF-Token`, 허용 Origin | 200 위 상태, 새 세션 Cookie 발급·현재 브라우저 이전 세션 철회·익명 CSRF Cookie 정리. 다른 필드 거절 |
| GET `/api/auth/me` | 세션 Cookie | 200 위 상태. 인증된 명시적 요청으로 유휴 만료를 갱신하되 절대 만료를 넘지 않음. 무효/만료는401 |
| POST `/api/auth/logout` | 본문 없음, 세션용 `X-CSRF-Token`, 허용 Origin | 204 빈 본문, 현재 세션 서버 철회·Cookie 제거. 이미 없는 세션은 허용 Origin에서 멱등204. 유효 세션의 CSRF 누락/오류는403 |

초기 자격이 맞는 ACTIVE는 MEMBER 접근, PENDING/REJECTED는 SELF_ONLY 세션만 발급한다. SUSPENDED/WITHDRAWN은 세션을 발급하지 않는다. SELF_ONLY는 본인 상태 조회/로그아웃에 한정하며 미래 업무 API의 ACTIVE 검사를 통과하지 않는다.

## Cookie·CSRF

- target별 Cookie 이름을 분리한다: `sh_session_dev` / `sh_session_test`, 익명 CSRF는 `sh_csrf_dev` / `sh_csrf_test`. Cookie는 포트로 격리되지 않으므로 이름으로 dev/test 충돌을 막는다.
- 로컬은 HttpOnly·SameSite=Lax·Path=/api·Domain 미지정이다. 현재 HTTP loopback dev/test에만 Secure=false 예외를 허용하며 공개/HTTPS 배포는 Secure 필수다. Cookie 생성/제거 옵션을 일치시킨다.
- 세션 원문은 무작위32byte base64url이며 Set-Cookie로만 전달한다. DB에는 SHA-256 해시만 저장한다. 중복/비정상 Cookie 값은 거절하고 임의 URL/본문의 session ID를 받지 않는다.
- 익명 CSRF는 nonce·발급 시각의 HMAC 서명 Cookie와 동일한 헤더를 검증한다(유효15분). 인증 후 CSRF는 서버 비밀과 현재 세션 해시에 결합한 HMAC 토큰으로 교체한다. Origin·토큰·세션 바인딩을 모두 확인한다.
- dev는 Origin `http://127.0.0.1:5173`, test는 `http://127.0.0.1:5174`만 상태 변경에 허용한다. Origin 누락/null/외부값과 교차 환경 토큰을 거절한다. `SameSite`만으로 CSRF를 대체하지 않는다.

## 오류

기존 형태 `{ error: { code, message, details? }, requestId }`를 유지한다. 메시지는 고정 허용 문구이며 프론트엔드는 code를 한국어 안내로 매핑한다. 입력 값·계정 존재 여부·원문 예외를 반사하지 않는다.

| HTTP | 허용 code·처리 |
| --- | --- |
| 400 | `VALIDATION_FAILED`, `INVALID_JSON` 등 기존 공통 규칙 |
| 401 | `INVALID_CREDENTIALS`, `SESSION_REQUIRED`, `SESSION_EXPIRED`, `SESSION_INVALID`. 없는 이메일/틀린 비밀번호는 같은 INVALID_CREDENTIALS |
| 403 | `MEMBER_UNAVAILABLE`(자격 확인 후 이용 불가), `CSRF_INVALID`, `ORIGIN_FORBIDDEN`, `FORBIDDEN`, `MFA_REQUIRED`(후속 관리자 Guard) |
| 429 | `AUTH_RATE_LIMITED`, 안전한 정수 초의 `Retry-After`. 계정 존재를 구분하지 않음 |
| 503 | `SERVICE_NOT_READY`. DB/인증 기반 장애를 인증 실패·로그아웃 성공으로 처리하지 않음 |

로그인 제한은 승인된 PostgreSQL 기반 계정당5회/15분·IP당100회/15분이다. 올바른 로그인 성공 시 해당 이메일 창 카운터만 초기화하고 IP 카운터는 유지한다. 시도 예약·차단은 원자적으로 처리한다. 개별 무효 세션의 내부 이유를 외부에 자세히 설명하지 않는다.

프론트엔드는 password 재전송을 자동 재시도하지 않는다. CSRF 오류는 상태를 다시 준비한 뒤 사용자 재제출을 받으며 401은 사용자 상태·CSRF·진행 중 개인 요청을 정리한다. 네트워크 실패를 로그아웃 완료로 표시하지 않는다.
