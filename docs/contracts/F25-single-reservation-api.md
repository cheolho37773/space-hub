# F25 단건 예약 생성 계약 v1.0

기준: [승인 PLAN-044 v1.0](../plans/PLAN-044-F25-single-reservation.md). 구현 담당자는 차이를 root에 보고하며 중요한 정책/API/DB 변경을 임의 확정하지 않는다.

## 요청

`POST /api/spaces/:spaceId/reservations`, 기존 세션 cookie·Origin/CSRF 보호, `Idempotency-Key: <UUID>` 필수. strict JSON `{ title: string, description?: string, startAt: ISO-offset-string, endAt: ISO-offset-string }`. 제목 trim 후1~100자, 설명 최대1000자. 다른 필드 거절. 사용자/공개범위/상태/참석자 ID는 서버 결정.

승인된 ACTIVE 회원, 활성 건물/층/공간만. 한국 시간00/30분 정렬, 최소30·최대120분, 과거 시작 금지, 한국 오늘~30일 뒤 시작일 포함. 자정 넘김은 양쪽 날짜 운영/휴무 확인. 인접 허용, CONFIRMED/ACTIVE 점유 겹침 거절. 예약자 본인 참석자1명을 포함하고 정원검사. 다른 공간 동시간 본인 예약은 허용하고 경고.

## 응답

201: `{ reservationId: UUID, spaceId: UUID, startAt: ISO, endAt: ISO, status: "CONFIRMED", version: 1, warnings: ("ORGANIZER_TIME_OVERLAP")[], replayed: boolean }`.

동일 세션/키/정규화본문 재시도는 동일 예약/최초 warnings·결과, replayed=true, 200. 서로 다른 본문409, 성공 후 예약 삭제된 키410. 키는 세션 범위, 재로그인 후 새 요청. 실패 트랜잭션은 예약/점유/참석자/이력/Outbox/성공결과를 남기지 않는다. 오류 응답은 기존 `{ error: { code, message, ... } }` envelope 형식을 유지하고 개인정보를 넣지 않는다. 필드 식별이 필요하면 안전한 code 목록으로 프론트가 매핑한다.

| 상태 | code |
| --- | --- |
| 400 | RESERVATION_INPUT_INVALID, RESERVATION_TITLE_INVALID, RESERVATION_DESCRIPTION_INVALID, RESERVATION_TIME_INVALID, RESERVATION_TIME_ALIGNMENT, RESERVATION_DURATION_INVALID, RESERVATION_START_PAST, RESERVATION_DATE_OUT_OF_RANGE, RESERVATION_OUTSIDE_OPERATING_HOURS, RESERVATION_CAPACITY_EXCEEDED, IDEMPOTENCY_KEY_INVALID |
| 401/403/404 | 기존 인증·회원·공간 gate 오류 계약 재사용 |
| 409 | SPACE_TIME_CONFLICT, IDEMPOTENCY_MISMATCH |
| 410 | IDEMPOTENCY_RESULT_REMOVED |
| 503 | RESERVATION_TEMPORARILY_UNAVAILABLE |

응답 no-store. 공용 시간표/현황은 F24 DTO 그대로 사용하며 예약자·제목·설명·명단·예약 ID를 공개하지 않는다. 생성 성공 응답의 ID는 요청자만 수신한다. 외부 Slack 발송 없음.

## 삭제 계약 확장

기존 삭제 impact counts에 reservationParticipants, spaceOccupancies, reservationChanges, outboxEvents를 추가한다(비음수 정수). 기존 reservations·spaceBlocks 포함 모든 값은 실제 행 수. 예약 생성 이후 stale preview를 거절하고 cascade로 같은 대상 종속 자료만 지운다. 세션 종속 멱등 결과는 삭제된 예약 FK를 NULL로 바꾸며 다음 재시도410. 세션/회원 원본을 부모 공간 삭제로 제거하지 않는다. 프론트의 strict parser와 QA fixture를 함께 갱신한다.

## F26 공개 의도 확장

2026-12-06 PLAN-046 승인으로 optional boolean `publicSummary`만 생성 요청에 추가한다. 안내 후 true를 보낸 새 일반 회의실 요청만 PUBLIC이며 상담실·생략/false·기존 데이터는 PRIVATE다. 생략/false는 저장된 기존 F25 fingerprint를 유지하고 true만 구분한다. 상세/시간표의 새 opt-in 참조와 권한별 필드는 [F26 계약](F26-reservation-details-api.md)을 따른다. 기존 생성 응답·기본 현황 DTO는 그대로다.
