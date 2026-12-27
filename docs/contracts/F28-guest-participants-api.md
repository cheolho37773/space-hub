# F28 직접 입력 참석자 API 계약 v1.1

2026-12-27 · 승인 [B1 설계](../features/B1/01_design.md) · 이슈 #103 · [F27 계약](F27-member-participants-api.md) 확장.

## 생성 `POST /api/spaces/:spaceId/reservations`

- 기존 JSON에 `guestParticipants?: { name: string; affiliation?: string | null }[]`를 추가한다. 생략하거나 빈 배열이면 기존과 같다.
- **검증:**
  - `name`은 trim 후 1~50 코드 포인트이며, 제어 문자(U+0000~001F, U+007F~009F)는 거절한다.
  - `affiliation`은 trim 후 0~50 코드 포인트이며, 빈 값이나 null은 null로 저장한다.
  - 객체의 미정의 키(`email` 포함)는 거절한다. 배열은 최대 50개다.
  - 위반하면 400 `RESERVATION_PARTICIPANTS_INVALID`를 반환한다.
- **동명이인:** 같은 `name`·`affiliation`이 반복돼도 허용하고 각각 행으로 저장한다.
- **총원:** `1 + memberParticipantIds.length + guestParticipants.length`다. 정원을 넘으면 400 `RESERVATION_CAPACITY_EXCEEDED`를 반환한다.
- **연결·발송 없음:** 회원 연결·User·초대·Slack·추가 outbox를 만들지 않는다. outbox는 기존과 같이 `reservationId`만 담는다.
- **멱등:**
  - `guestParticipants`가 없거나 비었으면 기존 fingerprint와 같다.
  - 있으면 정규화한 `(name, affiliation)`을 정렬한 목록(중복 유지)을 fingerprint에 포함한다.
  - 순서만 다르면 같은 요청이다. 같은 키에 다른 명단이 오면 409 `IDEMPOTENCY_MISMATCH`다.
- **트랜잭션:** 잠금 순서는 F27과 같다. GUEST 행은 같은 트랜잭션에서 INSERT한다.
- **로그:** 이름·소속을 로그와 오류 응답에 넣지 않는다.

## 상세 `GET /api/reservations/:id`

- FULL `participants`는 `({ kind: 'MEMBER'; name: string } | { kind: 'GUEST'; name: string; affiliation: string | null })[]`다.
  - 정렬은 MEMBER 먼저(행 id 순), 그다음 GUEST(`name` → `affiliation`(null 먼저) → 행 id 순)다. v1.1(2026-12-27 QA 관찰: 행 id가 무작위 UUID라 GUEST 표시 순서가 불안정).
- SUMMARY·404는 변경 없다. SUMMARY에는 `participants` 키가 없다.
- FULL 접근 판정은 기존 그대로 MEMBER 참석자만 기준이다. GUEST는 권한을 만들지 않는다.

## DB

`app.reservation_participants`의 변경 사항이다.

- `memberId`는 NULL을 허용한다.
- `displayName VARCHAR(50)`·`affiliation VARCHAR(50)` 열을 추가한다(둘 다 NULL 허용).
- CHECK `reservation_participants_kind_shape`:
  - MEMBER: memberId NOT NULL, displayName·affiliation NULL
  - GUEST: memberId NULL, displayName NOT NULL
- 기존 unique `(reservationId, memberId)`는 유지한다.
