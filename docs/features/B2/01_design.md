# B2 설계 — F29 예약 변경 + F30 본인 취소

D-91에 따라 PM이 단일 파일로 작성했다. 사용자 결정(2026-12-27)은 다음과 같다.
- **Q-12:** 예약자는 시작 전까지만 변경·취소할 수 있다. 시작 후에는 운영자(B4)가 처리하고, 조기 종료·연장은 없다.
- **취소 사유:** 선택 입력이며 최대 200자다.
- **공간 변경:** 허용한다. 새 공간 기준으로 다시 검사하고, 공개 범위도 다시 정한다.

## 1. 권한·시점

| 동작 | 누가 | 언제 |
| --- | --- | --- |
| 변경 | 예약자 본인(ACTIVE·현재 세션·Origin/CSRF) | `CONFIRMED` 상태이고 `startAt > now` |
| 취소 | 예약자 본인 | `CONFIRMED`이고 `startAt > now` |
| 조회 | 기존 F26 규칙 | 종료·취소된 예약도 조회 가능(AC-B14) |

- 참석 회원·직접 입력 참석자·운영자에게는 이번 범위에서 변경·취소 권한이 없다. 운영자 처리는 B4다.
- 예약자가 아니거나 예약이 보이지 않으면 404 `RESERVATION_NOT_FOUND`다. F26처럼 존재 여부를 드러내지 않는다.
- 시작됐거나 종료·취소된 예약은 409 `RESERVATION_NOT_EDITABLE`다. 조회는 가능하다.

## 2. API

### 변경 `PATCH /api/reservations/:id`

- 본문: `{ version: number, spaceId?, startAt?, endAt?, title?, description?, publicSummary?, memberParticipantIds?, guestParticipants? }`
  - 보낸 필드만 바꾼다.
  - 참석자 배열을 보내면 명단 전체를 교체한다. 예약자는 항상 포함되며 제거할 수 없다.
  - 검증은 생성(F25·F27·F28)과 같다. 시간은 30분 단위, 최대 2시간, 30일 이내, 과거 시작 금지다.
  - 새 공간에 대해 운영 시간·휴무·정원·충돌을 모두 다시 검사한다. 정원 계산은 `1 + 회원 + 직접 입력`이다.
  - 공개 범위는 새 공간 유형과 `publicSummary`로 다시 계산한다(상담실이면 PRIVATE).
- `version`이 현재 값과 다르면 409 `RESERVATION_VERSION_CONFLICT`다. 이때 아무것도 바뀌지 않는다(AC-B12).
- 시간이 충돌하면 기존 409 `SPACE_TIME_CONFLICT`다. 원래 예약·점유·명단은 그대로 유지한다(AC-B10). 한 트랜잭션에서 처리하고, 실패하면 전부 롤백한다.
- 중복 제출: 같은 `version`으로 두 번 보내면 두 번째는 409 `RESERVATION_VERSION_CONFLICT`다. 화면은 이를 "이미 변경됨, 새로 불러오기"로 처리한다(AC-B13).
- 바뀐 것이 없으면(no-op) 200으로 현재 값을 돌려준다. version을 올리지 않고 이력도 남기지 않는다.
- 성공하면 200 `{ reservationId, version, status, spaceId, startAt, endAt, warnings }`다.
  - 경고 `ORGANIZER_TIME_OVERLAP`은 생성과 같은 기준이다.
  - 처리 내용은 `version+1`, 이력 `UPDATED`, outbox `RESERVATION_UPDATED` 1건이다. 점유는 기존 트리거가 version과 함께 갱신한다.
- 잠금 순서는 생성과 같다(advisory → actor → 회원 → 건물/층/공간). 그 뒤 `SELECT … FROM app.reservations WHERE id=… FOR UPDATE`로 예약 행을 잠근다.
  - 공간을 바꾸면 새 공간의 조상 체인만 잠근다. 기존 공간 행은 잠그지 않는다. 기존 점유 행은 예약 행 잠금과 트리거로 보호된다.

### 취소 `POST /api/reservations/:id/cancel`

- 본문: `{ version: number, reason?: string | null }`
  - `reason`은 trim 후 0~200자다. 제어 문자는 거절하고, 빈 값은 null로 저장한다.
- 처리 내용:
  - `status=CANCELLED`, `cancelledAt=now`, `cancelledById=본인`, `cancelReason`, `version+1`
  - 이력 `CANCELLED`, outbox `RESERVATION_CANCELLED` 1건
  - 점유는 트리거가 삭제하므로 같은 시간을 바로 다시 예약할 수 있다(AC-B11).
- 이미 취소된 예약에 같은 요청이 오면 200으로 현재 취소 상태를 돌려준다. 이력·outbox는 추가하지 않는다(중복 효과 방지).
- version이 다르고 상태가 CONFIRMED면 409 `RESERVATION_VERSION_CONFLICT`다.
- 응답은 200 `{ reservationId, version, status: 'CANCELLED', cancelledAt }`이다.

### 상세 (F26 확장)

- FULL에 `cancelledAt: string | null`과 `editable: boolean`을 추가한다. `editable`은 예약자이고, CONFIRMED이고, 시작 전일 때 true다.
- `cancelReason`은 예약자 본인에게만 FULL로 보낸다. 그 밖의 사람에게는 키 자체가 없다.
- SUMMARY는 바뀌지 않는다.

## 3. DB (migration 1개, `scripts/f29-db.mjs`, shadow 없는 기존 경로)

| 대상 | 변경 |
| --- | --- |
| `reservations` | `cancelledAt TIMESTAMPTZ(3)`, `cancelledById UUID` FK users(Restrict), `cancelReason VARCHAR(200)` 추가 |
| | CHECK: CANCELLED면 cancelledAt·cancelledById NOT NULL, CONFIRMED면 세 열 모두 NULL |
| `reservation_changes` | action CHECK를 `CREATED`·`UPDATED`·`CANCELLED`로 확장 |
| `outbox_events` | kind CHECK를 `RESERVATION_CREATED`·`RESERVATION_UPDATED`·`RESERVATION_CANCELLED`로 확장 |
| 권한(`space_hub_app`) | `reservations`에 필요한 열만 UPDATE를 준다(spaceId·startAt·endAt·title·description·visibility·status·version·updatedAt·취소 3열) |
| | `reservation_participants`에 DELETE를 준다(명단 교체) |

- 기존 데이터는 모두 CONFIRMED이고 취소 열이 NULL이라 CHECK를 만족한다. 그래도 preflight로 위반 건수가 0인지 확인한다.
- 트리거는 기존 `sync_space_occupancy`를 그대로 쓴다. UPDATE 시 점유 갱신·삭제가 이미 구현돼 있다.

## 4. 화면

- **예약 상세:** `editable`이면 `변경`·`취소` 버튼을 보여 준다. 아니면 숨기고, 상태 안내(시작됨·종료·취소됨)를 표시한다.
- **변경:** 기존 예약 dialog를 변경 모드로 다시 쓴다.
  - 현재 값을 미리 채운다. 대상은 공간·시간·제목·설명·공개·참석자(회원·직접 입력)다.
  - 저장할 때 `version`을 보낸다.
  - 409 충돌이 나면 입력을 유지한 채 안내하고 다른 시간을 고르게 한다.
  - 409 버전 충돌이 나면 "다른 곳에서 변경되었습니다. 새로 불러오기"를 표시한다.
- **취소:** 확인 dialog에서 사유(선택, 200자)와 "취소하면 이 시간을 다른 사람이 예약할 수 있습니다" 안내를 보여 준다. 성공하면 상세를 새로 불러오고, 시간표가 열려 있으면 갱신한다.
- 상세에 취소 상태·시각을 표시한다. 취소 사유는 예약자 본인에게만 보인다.
- 키보드·44px·semantic 토큰·1440·390·다크는 기존 규칙을 따른다.

## 5. 경계 포인트

- PATCH 부분 필드·참석자 전체 교체 규칙
- version 전달과 갱신
- 409 세 종류(시간 충돌·버전 충돌·변경 불가)와 404의 화면 매핑
- `editable` 계산이 서버와 같은지
- 취소 후 시간표 반영
- `cancelReason` 노출 범위

## 6. 테스트

- **backend 단위:** 시점·권한 판정(시작 직전·직후 경계), PATCH 입력 병합, 참석자 교체, no-op, 사유 검증, 상세 `editable`·`cancelReason` 노출.
- **QA(실제 DB/API, 합성):**
  - 변경 성공(시간·공간·명단), 충돌 시 원본 유지, 오래된 version 409, 동시 변경 2건 중 1건만 성공
  - 취소 후 같은 시간 재예약 201, 중복 취소 200(이력 1건), 시작 후 409, 비예약자 404
  - CSRF·비인증 거절, DB CHECK 위반 거절(롤백)
- **브라우저 1회(1440 라이트):** 상세 → 변경 → 저장 → 취소 → 상태 표시.
- Codex 검수 1회.
