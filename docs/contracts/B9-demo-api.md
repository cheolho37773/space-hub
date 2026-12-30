# B9 데모 API 계약

`APP_PROFILE=demo`에서만 유효하다. live에서는 아래 경로가 404이고 응답도 이전과 같다.

## `POST /api/demo/enter`

- 요청: `{ "role": "MEMBER" | "OPERATOR" }`. 다른 필드는 400.
- Origin과 `X-CSRF-Token`이 필요하다. 먼저 `GET /api/auth/session`을 부른다.
- 200: `GET /api/auth/session`과 같은 상태와 세션 쿠키. 이미 입장한 상태면 이전 세션을 끝내고 새 게스트를 만든다.
- 오류: 400 `VALIDATION_FAILED`, 403 `ORIGIN_FORBIDDEN`·`CSRF_INVALID`, 409 `OAUTH_RESTART_REQUIRED`(세션 조회를 다시 해야 함), 429 `AUTH_RATE_LIMITED`(IP 15분 30회, 전체 15분 300회), 503 `SERVICE_NOT_READY`(초기화 중 포함).

## 인증 상태에 더해지는 값

- `demo: { nextResetAt }`: 다음 초기화 **예정** 시각(ISO 8601). 실제 초기화를 보장하지 않는다.
- `mfa.freshnessPolicy: "DEMO_SESSION"`: 운영자 게스트의 `freshUntil`은 세션 만료 시각과 같다.

## 차단

- 허용 여부는 `backend/src/modules/demo/demo-routes.ts`가 기준이다. 차단되면 403 `DEMO_DISABLED`.
- 회원 정지·재활성화·역할 변경은 샘플 회원에게만 된다. 다른 게스트와 샘플 운영자는 403 `DEMO_DISABLED`.

## Job

| 명령 | 결과 코드 | 종료 코드 |
| --- | --- | --- |
| `demo-reset.js` | `RESET`, `SKIPPED_BUSY` | 0 |
| `demo-migrate.js` | `MIGRATED`, `NO_CHANGE`(둘 다 초기화 포함) | 0 |
| 공통 | `DATABASE_UNAVAILABLE`, `JOB_FAILED`, `MIGRATE_FAILED`, `DEMO_LOCK_BUSY`, `DEMO_LOCK_LOST` | 1 |
| 공통 | `DATABASE_URL_INVALID` | 2 |
| 공통 | `PROFILE_MISMATCH`, `NOT_DEMO_DATA`, `UNKNOWN_TABLES`(아무것도 지우지 않음) | 3 |
