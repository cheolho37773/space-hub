# F29·F30 예약 변경·본인 취소 API 계약 v1.1

2026-12-27 · 승인 [B2 README](../features/B2/README.md) · 이슈 #105.

계약 본문은 [B2 설계](../features/B2/01_design.md) 1·2·3절이다(권한·시점, `PATCH /api/reservations/:id`, `POST /api/reservations/:id/cancel`, 상세 확장, DB). 이 파일은 확정 시점을 기록하고, 구현 중 바뀌는 점을 적는다.

## 확정 요점

- 공통:
  - 활성 승인 회원 세션, Origin/CSRF 필수
  - query string·미정의 키 거절
  - 이름·사유·명단을 로그·오류에 넣지 않음
- 오류 코드:

| 코드 | 상황 |
| --- | --- |
| 404 `RESERVATION_NOT_FOUND` | 예약자가 아니거나 존재하지 않음 |
| 409 `RESERVATION_NOT_EDITABLE` | 시작·종료·취소됨 |
| 409 `RESERVATION_VERSION_CONFLICT` | version 불일치 |
| 409 `SPACE_TIME_CONFLICT` | 시간 충돌 |
| 400 `RESERVATION_INPUT_INVALID` 등 | 생성 검증 코드 재사용 |
| 400 `RESERVATION_CANCEL_REASON_INVALID` | 사유 형식 오류 |

- 응답:
  - PATCH 200 `{ reservationId, spaceId, startAt, endAt, status, version, warnings }`
  - cancel 200 `{ reservationId, status: 'CANCELLED', version, cancelledAt }`
- 상세 FULL 추가 필드:
  - `editable: boolean`
  - `cancelledAt: string | null`
  - `cancelReason?: string | null`: 예약자 본인일 때만 키가 있다.

## v1.1 보완 (2026-12-27, 구현 중 확인)

- **상세 FULL에서 `editable=true`일 때만**(예약자 본인, 시작 전) 아래 값을 추가한다.
  - MEMBER 참석자에 `memberId`를 넣는다. 회원 검색 응답과 같은 수준의 식별자다.
  - `publicSummary: boolean`을 넣는다. 의미는 `visibility === 'PUBLIC'`이다.
  - 그 밖의 FULL·SUMMARY는 v1.0과 같다.
- **PATCH 참석자:** `memberParticipantIds`나 `guestParticipants` 중 하나라도 있으면 명단 전체를 교체한다. 없는 키는 빈 배열로 본다. 빈 배열은 허용한다. 예약자는 항상 유지한다.
- **PATCH `description`:** `''`나 공백은 생성과 같이 null로 저장한다.
- **화면의 공간 변경:** 같은 건물의 모든 층에서 기존 `GET /api/buildings/:buildingId/spaces/search`로 고른다. 서버는 어떤 활성 공간이든 다시 검사한다. 다른 건물로 옮기려면 취소 후 새로 예약한다.

## 변경 이력

- v1.0 최초 확정.
- v1.1 FULL 편집용 필드(memberId·publicSummary), 명단 교체 규칙, 설명 빈 값, 화면 공간 범위.
