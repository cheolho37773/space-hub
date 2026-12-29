# DEV01 — 개발 전용 MFA freshness 계약

버전 v1.0 · 2026-11-20 · [승인 계획 PLAN-015](../plans/PLAN-015-DEV01-development-mfa-session.md). F06/F17 기존 경로·요청/오류/인증·세션·CSRF를 유지하는 응답 필드 추가 계약이다.

## 서버 정책과 응답

- 공개 enum은 `freshnessPolicy: 'RECENT' | 'DEV_SESSION'`이다. 클라이언트 입력·URL·쿠키로 선택할 수 없다.
- 모든 AuthState 응답의 `mfa` 객체에 서버가 이 필드를 추가한다. 정책은 검증된 런타임 설정에서 나온다. 일반/익명에게 필드가 있어도 인증·관리 권한은 부여하지 않는다.
- GET `/api/auth/mfa/security` 보안 요약에도 같은 필드를 추가한다. 기존 `factorState`, `recoveryCodesRemaining`, `freshUntil`은 유지한다.
- RECENT의 정상 MFA 세션은 `freshUntil=min(mfaVerifiedAt+300000ms, absoluteExpiresAt)`이며 경계 시각 이상은 fresh가 아니다.
- DEV_SESSION의 정상 MFA 세션은 `freshUntil=absoluteExpiresAt`다. 절대/유휴 만료·철회·승인/역할·인증 기기 버전·복구 전용 제한을 계속 검사한다. 미인증은 기존대로verified=false/freshUntil=null이다.
- fresh 판정은 Guard와 트랜잭션 내부 검사에 모두 적용한다. 수동 재인증·현재 비밀번호·새 기기 등록 증명 등 기존 요청 검증은 변경하지 않는다.

## 클라이언트 호환과 표시

- 새 decoder는 정책 필드 누락을RECENT로 정규화한다. 명시적으로 알 수 없는 enum/null/잘못된 타입은 오류다.
- AuthState에서 verified DEV_SESSION은freshUntil과session.absoluteExpiresAt의 시각이 일치해야 한다. MfaSecurity 단독 응답에는 session이 없으므로 이 비교를 가정하지 않는다.
- 기존 isFresh의 서버freshUntil 비교를 유지한다. 클라이언트가 개발 환경을 추측해 시간 제한을 해제하지 않는다.
- 검증된 DEV_SESSION에만 개발용 세션 유지 안내/반복 재인증 폼 숨김을 적용한다. RECENT/누락 응답은 기존5분 안내/폼을 유지한다. 미인증/복구 전용 흐름은 기존대로다.

## 설정 경계

backend `.env.app.dev`의 `DEV_MFA_SESSION_FRESHNESS=true`만 개발 예외를 활성화한다. 미지정/false는RECENT, test true/오타/상속 충돌/검증된dev·NODE_ENV·loopback 불일치는 시작 거절이다. frontend 환경 변수가 아니다. 현재 지원하지 않는 production target을 이 계약으로 허용하지 않는다. false/키 삭제 후 backend 재시작 시 기존mfaVerifiedAt로 즉시RECENT를 재평가한다. DB/schema/마이그레이션 변경은 없다.
