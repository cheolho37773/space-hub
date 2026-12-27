# F32·F33 점검 차단·운영자 예약 관리 API 계약 v1.1

2026-12-27 · 승인 [B4 README](../features/B4/README.md).

계약 본문은 [B4 설계](../features/B4/01_design.md) 1~4절이다.
- 공통 규칙
- `/api/admin/reservations` 목록·취소
- 상세 `cancelSource`
- `/api/admin/space-blocks` preview·생성·목록·해제
- 비활성화·정지 건수
- DB

구현 중 바뀐 점은 아래에 기록한다. 아래 내용이 설계보다 우선한다.

## v1.1 구현 확정 사항

- **향후 예약 건수**
  - 회원 상세 응답에 `upcomingReservations: number`를 넣는다. 예약자 기준 CONFIRMED이고 `endAt > now`인 예약 수다.
  - 비활성화 쪽에는 기존 응답에 붙일 자리가 없어 API를 새로 둔다: `GET /api/admin/reservations/upcoming-count?buildingId&floorId?&spaceId?` → `{ upcomingConfirmed: number }`. SUPER_ADMIN 전용 읽기 API다.
  - 건물·층·공간 비활성화 확인 화면에서 이 API를 부른다.
- **차단 시작:** DB 시각 기준 `startAt >= now`이고 30분 경계여야 한다. 아니면 400이다.
- **응답**
  - 차단 생성은 201이다. 취소·해제·미리보기는 200이다.
  - 목록 응답은 `{ items, nextCursor }`다.
  - 차단 version이 맞지 않으면 409 `BLOCK_VERSION_CONFLICT`다. 이미 해제된 차단에 같은 version으로 다시 요청하면 200이다.
- **인덱스:** `space_blocks(groupId)`를 추가한다.

## 변경 이력

- v1.0 최초 확정.
- v1.1 구현 확정 사항(건수 API·필드, 시작 시각, 응답). 승인된 범위 안의 세부 조정이다.
