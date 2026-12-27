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

## v1.2 Codex 후속 (2026-12-27)

- **그룹 조회:** `GET /api/admin/space-blocks?buildingId=&groupId=`
  - `buildingId`와 `groupId`만 보낸다. 다른 쿼리를 함께 보내면 400 `ADMIN_RESERVATIONS_INPUT_INVALID`다.
  - 그 건물에서 같은 그룹에 속한 차단을 상태와 기간에 상관없이 최대 200건 돌려준다. 정렬은 `startAt`, 그다음 `id`다.
  - 200건을 넘으면 `nextCursor`가 null이 아니다. 이 경우 화면은 그룹 해제를 진행하지 않고 안내만 한다.
  - 화면은 "그룹 전체 해제" 전에 이 API로 그룹의 전체 구성원을 받는다.
- **운영 화면 데이터 출처**
  - 건물: `GET /api/admin/buildings?status=ALL`. 비활성 건물도 포함하고, 차단 생성은 활성 건물만 쓴다.
  - 차단 대상 공간: 운영자 층·공간 API를 쓴다. 오늘 운영 시간과 상관없이 활성 공간이 모두 나온다.
- **DB:** migration `20261227040000_f32_cancel_source_not_null`
  - CANCELLED 예약은 `cancelSource IS NOT NULL`이어야 한다.
  - `f32-db.mjs` preflight는 다음 경우 중단한다.
    - 기존 RELEASED 차단이 있을 때
    - CANCELLED이면서 `cancelSource`가 NULL인 행이 있을 때

## 변경 이력

- v1.0 최초 확정.
- v1.1 구현 확정 사항(건수 API·필드, 시작 시각, 응답). 승인된 범위 안의 세부 조정이다.
- v1.2 Codex P2 후속(그룹 조회, 운영 데이터 출처, cancelSource 제약 보강).
