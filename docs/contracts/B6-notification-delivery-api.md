# B6 알림 발송 계약 v1.0

2026-12-28 · 승인 [B6 README](../features/B6/README.md). 이벤트·메시지·재시도·DB 규칙은 [B6 설계](../features/B6/01_design.md) 2~7절이 기준이다. 공통 규칙과 오류 형식은 [B5 계약](B5-slack-api.md)과 같다.

## `GET /api/admin/slack/delivery-summary` → 200

SUPER_ADMIN 전용 읽기 API다. 본문·쿼리는 없다. 쿼리를 보내면 400 `VALIDATION_FAILED`다. `Cache-Control: no-store`.

```json
{ "since": "2026-12-27T01:00:00.000Z", "sent": 12, "waiting": 1, "failed": 2, "skipped": 3,
  "failures": [{ "reason": "NOT_IN_CHANNEL", "count": 2 }], "lastSentAt": "2026-12-28T00:59:00.000Z" }
```

- 범위는 최근 24시간에 만들어진 전달 작업이다. `since`는 그 시작 시각이다.
- `waiting`은 `PENDING`·`PROCESSING`·`RETRY_WAIT`의 합이다.
- `failures`는 `FAILED`만 이유별로 묶는다. count 내림차순, 같으면 reason 오름차순이다. 없으면 빈 배열이다.
- `reason`: `TOKEN_INVALID`, `SCOPE_MISSING`, `UNREACHABLE`, `RATE_LIMITED`, `CHANNEL_NOT_FOUND`, `NOT_IN_CHANNEL`, `ARCHIVED`, `USER_NOT_FOUND`, `OTHER`.
- `lastSentAt`: 최근 24시간에 발송이 없으면 null이다.
- 수신자·예약·채널 정보는 넣지 않는다.

기존 예약·가입 API의 요청·응답은 바꾸지 않는다.

## 변경 이력

- v1.0 최초 확정(2026-12-28).
