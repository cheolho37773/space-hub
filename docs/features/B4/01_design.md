# B4 설계 — F32 점검·공사 차단 + F33 운영자 예약 관리·강제 취소

D-91에 따라 PM이 한 파일로 설계했다. 2026-12-27 사용자 결정은 다음과 같다.
- **겹치는 예약:** 목록을 확인한 뒤 차단과 함께 운영자 취소로 처리한다.
- **차단 범위:** 한 건물 안에서 공간을 여러 개 선택할 수 있다(층 전체·건물 전체 선택 버튼 포함).
- **운영자 취소 사유:** 필수다. 예약자와 참석 회원에게 보인다.
- **운영자 열람:** 최소 정보만 본다(D-57·R-18 유지).

## 1. 공통

- 모든 API는 `/api/admin/...` 아래에 둔다.
  - 전체 운영자(SUPER_ADMIN)만 쓸 수 있다.
  - 쓰기에는 MFA 5분 이내 재인증이 필요하다(기존 `gate.initial(request, true, write)`).
  - Origin·CSRF를 검사하고, query·미정의 키는 거절한다.
- 사유는 trim 후 1~200자이고 제어 문자는 거절한다. 사유를 로그에 남기지 않는다.
- 시각 규칙:
  - 차단 시작·종료는 30분 단위다.
  - 시작은 현재 시각 이후(가장 가까운 30분 경계 포함)다.
  - 길이는 최대 30일이다(★).
- 운영자에게 보이는 예약 정보(최소):
  - 건물·층·공간 이름, 시간, 상태, 공개 여부
  - 예약자 이름(정지 여부 배지)
  - 공개(PUBLIC) 예약에 한해 제목
  - 비공개·상담실의 제목·설명·명단·직접 입력 정보는 보내지 않는다.

## 2. 운영자 예약 관리 (F33)

### `GET /api/admin/reservations`

- 쿼리:
  - `buildingId`(필수), `spaceId?`
  - `from`·`to`: 날짜 `YYYY-MM-DD`, Asia/Seoul. 기본 오늘~+30일, 최대 92일 범위.
  - `status=confirmed|cancelled|all`(기본 confirmed)
  - `organizer?`: 이름 부분 일치, 1~50자
  - `organizerSuspended=true?`: 정지 회원의 예약만(D-54 영향 목록)
  - `cursor?`: 30건 단위(★)
- 정렬은 `startAt` 오름차순, 그다음 id다.
- 항목: `{ id, version, startAt, endAt, status, visibility, title|null(PUBLIC만), cancelledAt, cancelSource, space{id,name,type}, floor{id,name}, organizer{ name, suspended } , editableByAdmin }`
  - `editableByAdmin`은 CONFIRMED이고 `endAt > now`일 때 true다. 진행 중인 예약도 운영자는 취소할 수 있다(Q-12).

### `POST /api/admin/reservations/:id/cancel`

- 본문: `{ version, reason }`. 사유는 필수다.
- CONFIRMED이고 `endAt > now`일 때만 처리한다.
- 처리 내용: `CANCELLED`, `cancelledAt`, `cancelledById=운영자`, `cancelReason`, `cancelSource='ADMIN'`, version+1, 이력 `CANCELLED`, outbox `RESERVATION_CANCELLED`. 점유는 트리거가 해제한다.
- 오류:
  - 종료됐거나 이미 취소된 예약은 409 `RESERVATION_NOT_EDITABLE`이다. 이미 운영자 취소된 같은 요청이면 200으로 현재 상태를 돌려준다.
  - version이 다르면 409 `RESERVATION_VERSION_CONFLICT`다.
  - 없으면 404 `RESERVATION_NOT_FOUND`다.
- 잠금은 B2 쓰기 순서를 따른다(advisory → actor → 조상 → 상세 advisory → 예약 FOR UPDATE).

### 상세(F26/B2 확장)

- FULL에 `cancelSource: 'SELF' | 'ADMIN' | 'BLOCK' | null`을 추가한다.
- `cancelSource`가 ADMIN·BLOCK이면 `cancelReason`을 예약자와 참석 회원(FULL 관계자)에게 보여 준다. 처리자는 이름 없이 "운영자"로만 표시한다.
- SELF 사유는 기존대로 예약자 본인에게만 보인다.
- 운영자에게 상세 FULL 예외는 없다(D-57).

### 비활성화·정지 연결(AC-B15, D-54)

- 공간·층·건물 비활성화 미리보기(기존 deactivate 흐름)에 "향후 확정 예약 N건" 숫자와 `예약 관리에서 보기` 링크(필터 적용)를 추가한다. 자동 취소는 하지 않는다(R-15).
- 회원 정지 화면에 "향후 예약 N건 — 예약 관리에서 보기" 링크를 추가한다. 링크는 `organizer` 이름 필터와 `organizerSuspended=true`를 건다. 자동 취소는 없다(D-54).

## 3. 점검·공사 차단 (F32)

### `POST /api/admin/space-blocks/preview`

- 본문: `{ buildingId, spaceIds: uuid[](1~200, 같은 건물의 활성 공간), startAt, endAt }`
- 응답: `{ conflicts: [운영자 최소 항목…], blockedAlready: [{ spaceId, startAt, endAt }] }`
  - `conflicts`는 겹치는 CONFIRMED 예약 전체이고 최대 500건이다. 넘으면 400 `BLOCK_TOO_MANY_CONFLICTS`로 기간을 줄이게 한다.
  - `blockedAlready`는 이미 겹치는 ACTIVE 차단이다. 이 경우 생성은 거절된다.

### `POST /api/admin/space-blocks`

- 본문: `{ buildingId, spaceIds, startAt, endAt, reason, cancelReservationIds: uuid[] }`
- 한 트랜잭션에서 처리한다.
  1. 조상과 대상 공간을 잠근다(정렬된 id 순).
  2. 현재 겹치는 예약 집합을 다시 계산한다. `cancelReservationIds`와 정확히 같지 않으면 409 `BLOCK_CONFLICTS_CHANGED`이고 아무것도 바꾸지 않는다. 화면은 미리보기를 다시 불러온다.
  3. 각 예약을 운영자 취소한다(`cancelSource='BLOCK'`, 사유 = 차단 사유).
  4. 공간마다 `space_blocks` 행을 만든다. 같은 `groupId`·사유·작성자를 쓴다.
- 겹치는 ACTIVE 차단이 있으면 409 `BLOCK_OVERLAP`이다. 동시에 들어온 예약이나 차단과 경합하면 기존 배제 제약(23P01)으로 409 `SPACE_TIME_CONFLICT`다(AC-B09). 전부 롤백한다.
- 응답은 `{ groupId, blocks: [{ id, spaceId, version }], cancelledReservationIds }`다.

### `GET /api/admin/space-blocks`

- 쿼리는 `buildingId`, `from`·`to`, `status=active|released|all`, `cursor`다.
- 항목은 `{ id, groupId, version, space{id,name}, floor{id,name}, startAt, endAt, status, reason, createdAt, createdBy{name}, releasedAt, releasedBy{name}|null }`이다.

### `POST /api/admin/space-blocks/:id/release`

- 본문은 `{ version }`이다.
- 처리 내용: `RELEASED`, `releasedAt`, `releasedById`. 점유는 트리거가 삭제하므로 바로 다시 예약할 수 있다.
- 이미 해제된 같은 요청이면 200, version이 다르면 409다.
- 종료된 차단의 해제는 409 `BLOCK_NOT_RELEASABLE`이다. 이력으로만 남는다.
- 한 그룹 전체 해제는 화면에서 그룹의 각 차단을 순서대로 호출한다(★ 초기).

### 시간표

- 기존 시간표가 ACTIVE 차단을 이미 표시한다. 화면 문구는 "점검·공사"로 바꾸고 사유는 보이지 않는다(일반 회원). 운영자 화면에서만 사유를 보여 준다.

## 4. DB (migration 1개, `scripts/f32-db.mjs`, shadow 없는 기존 경로)

| 대상 | 변경 |
| --- | --- |
| `space_blocks` | `reason VARCHAR(200)`, `groupId UUID`, `releasedAt`, `releasedById`(FK users Restrict) 추가 |
| | 기존 행은 `reason`·`groupId`가 NULL이라, CHECK는 새 행용으로 `NOT VALID`로 걸거나 기존 행에 기본값(`'기존 차단'`, 새 UUID)을 채운다. preflight로 기존 행 수를 보고 택한다 |
| | CHECK: RELEASED면 releasedAt·releasedById NOT NULL, ACTIVE면 NULL |
| `reservations` | `cancelSource VARCHAR(8)` 추가. CHECK: CANCELLED면 `SELF`·`ADMIN`·`BLOCK` 중 하나, CONFIRMED면 NULL. 기존 CANCELLED 행은 `SELF`로 채운다 |
| 권한(`space_hub_app`) | `space_blocks`에 INSERT와 열 단위 UPDATE(status·version·updatedAt·releasedAt·releasedById), `reservations`의 `cancelSource` UPDATE 추가 |
| 인덱스(B3 후속) | `reservations(organizerId, startAt)`, `reservation_participants(memberId)` 추가. 운영자 목록용 `reservations(status, startAt)`는 실측 후 판단 |

## 5. 화면 (운영 관리)

- **`예약 관리`**(운영 메뉴):
  - 건물 선택(필수), 공간·기간·상태·예약자 이름 필터, `정지 회원 예약만` 토글
  - 목록(최소 정보)과 더 보기
  - `취소` → 사유 필수 dialog. "예약자와 참석 회원에게 사유가 표시됩니다"를 안내한다.
  - MFA 재인증 필요 시 기존 흐름을 따른다.
- **`점검·공사 차단`**(운영 메뉴):
  - 건물 → 층별 공간 체크(층 전체·건물 전체 버튼) → 날짜·시작·종료 → 사유 → `미리보기`
  - 겹치는 예약 목록과 "확인하면 이 예약들이 운영자 취소됩니다(N건)" 체크를 보여 준다. 체크해야 `차단 생성`을 누를 수 있다.
  - 409 `BLOCK_CONFLICTS_CHANGED`이면 미리보기를 다시 부른다.
  - 차단 목록(활성·해제)과 `해제`(그룹 단위 버튼 포함)
- **예약 상세:** 운영자·차단 취소일 때 "운영자 취소 · 사유"를 표시한다.
- **비활성화 확인 dialog·회원 정지 화면:** 향후 예약 건수와 링크를 표시한다.
- 키보드, 44px, semantic 토큰, 1440·390, 다크를 지킨다.

## 6. 경계 포인트

- 운영자 항목 최소 필드(PRIVATE 제목 미포함)
- `cancelSource`별 사유 노출 범위
- preview와 생성의 `cancelReservationIds` 왕복
- 409 종류별 화면 처리
- MFA 403 흐름
- 시간표의 차단 표시 문구

## 7. 테스트

- **backend 단위:** 입력·사유 검증, 최소 필드 직렬화(PRIVATE 제목 없음), 충돌 집합 비교, `editableByAdmin`, `cancelSource` 노출.
- **QA(실제 DB/API, 합성 운영자·회원):**
  - 운영자 취소(진행 중 포함), 종료 409, 일반 회원 403, MFA 미재인증 403
  - PRIVATE 제목·명단 미노출, 정지 회원 필터
  - 차단 미리보기·생성 시 겹치는 예약 취소와 원자성(집합이 바뀌면 409·무변경)
  - 차단과 예약 동시 요청 시 공존 없음(AC-B09)
  - 해제 후 재예약 201
  - 예약자·참석 회원에게 사유 표시, 비활성화 미리보기 건수
- **브라우저 1회(1440 라이트):** 차단 생성(겹치는 예약 1건) → 시간표 표시 → 예약 관리에서 취소 → 상세 사유 표시.
- Codex 검수 1회.
