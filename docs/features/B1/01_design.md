# B1 설계 — F28 직접 입력 참석자

D-91에 따라 PM이 API·DB·화면을 한 파일로 설계했다. 근거 요구는 [00_requirements.json](00_requirements.json)에 있다. 사용자 답변 B1-Q1~Q4는 2026-12-27에 받았다.

## 1. DB (migration 1개, 공용 DB 직렬 적용)

`app.reservation_participants`의 변경 사항이다.

| 열 | 변경 |
| --- | --- |
| `memberId` | NOT NULL → **NULL 허용**. FK·`onDelete: Restrict`는 유지한다 |
| `displayName` | 신규 `VARCHAR(50)` NULL. 직접 입력 이름 |
| `affiliation` | 신규 `VARCHAR(50)` NULL. 직접 입력 소속(선택) |
| `kind` | 값 `MEMBER`·`GUEST` |

- CHECK `reservation_participants_kind_shape`:
  - `kind='MEMBER'`: `memberId` NOT NULL, `displayName`·`affiliation` NULL
  - `kind='GUEST'`: `memberId` NULL, `displayName` NOT NULL
- 기존 unique `(reservationId, memberId)`는 유지한다. PostgreSQL에서 NULL끼리는 충돌하지 않아 동명이인 GUEST를 여러 행으로 저장할 수 있다.
- 기존 행은 모두 MEMBER이고 memberId가 있어 CHECK를 그대로 만족한다. 데이터 이동은 없다.
- 이메일 열은 만들지 않는다(B1-Q1).
- 보존 기간은 예약과 같다(B1-Q3). 정리 작업은 B7에서 만든다.

## 2. API (F27 계약 v1.0 → F28 확장, `docs/contracts/F28-guest-participants-api.md`로 확정)

### 생성 `POST /api/spaces/:spaceId/reservations`

기존 JSON에 `guestParticipants?: { name: string; affiliation?: string | null }[]`를 추가한다.

- **검증:**
  - 이름은 trim 후 1~50자(코드 포인트)이고 제어 문자는 거절한다. 소속은 trim 후 0~50자이며 빈 값은 null로 저장한다.
  - 미정의 키와 `email`은 거절한다. 배열은 최대 50개다.
  - 위반하면 400 `RESERVATION_PARTICIPANTS_INVALID`를 반환한다(기존 코드 재사용).
- **동명이인:** 같은 이름이 여러 번 와도 허용한다. 경고와 확인은 화면 책임이다(AC-P06).
- **총원:** `1 + memberParticipantIds 수 + guestParticipants 수`다. 정원을 넘으면 기존 400 `RESERVATION_CAPACITY_EXCEEDED`를 반환한다(AC-P08).
- **회원과 연결하지 않음:** 이름이 회원과 같아도 회원 연결, 계정, 초대, Slack, outbox를 만들지 않는다(AC-P04, AC-P07 취지). outbox 이벤트는 기존처럼 `reservationId`만 담는다.
- **멱등:**
  - 직접 입력이 없으면 기존 fingerprint를 그대로 쓴다.
  - 있으면 `(name, affiliation)`을 정규화·정렬한 목록(중복 유지)을 fingerprint에 넣는다.
  - 순서만 다르면 같은 요청으로 본다. 같은 키에 다른 명단이 오면 409 `IDEMPOTENCY_MISMATCH`다.
- **트랜잭션:** 기존 잠금 순서는 그대로다. 직접 입력 행은 회원 참석자 행과 같은 트랜잭션에 INSERT한다. 직접 입력에는 잠글 회원이 없다.
- **요청 크기:** 50명 × 100자 수준이라 기존 64kb 이내다.
- **로그:** 이름과 소속을 로그·오류에 남기지 않는다.

### 상세 `GET /api/reservations/:id` (F26)

- FULL `participants`를 `{ kind: 'MEMBER'; name } | { kind: 'GUEST'; name; affiliation: string | null }` 배열로 바꾼다.
  - 정렬: MEMBER 먼저(기존 id 순), 그다음 GUEST(이름 → 소속 → id 순. 행 id가 무작위라 안정 순서를 위해 QA 후 변경).
  - 기존 `{ name }`에 키만 더한 하위 호환 확장이다.
- SUMMARY·404에는 변화가 없다. 비관계자에게는 participants 키가 없다(B1-Q2).
- 접근 판정(FULL)은 기존 그대로 MEMBER 참석자만 기준으로 한다. GUEST는 권한을 만들지 않는다.

## 3. 화면 (`frontend/src/features/buildings/ReservationDialog.tsx`·`reservation.ts`)

- **진입:** 회원 검색 결과 아래에 항상 `찾는 사람이 없나요? 직접 입력`을 둔다. 결과가 있어도 진입할 수 있다(Q-09 확정).
- **오류 구분:** 검색 실패는 오류와 재시도로 표시하고 빈 결과로 보여 주지 않는다(AC-P03).
- **입력 폼:**
  - 이름(필수, 50자)과 소속(선택, 50자)을 받는다.
  - 안내 문구: "명단 확인에 필요한 최소 정보만 입력하세요. 계정·초대·알림은 만들어지지 않습니다."
- **명단 칩:**
  - 회원 칩과 `직접 입력` 배지 칩을 구분한다. 제거할 수 있고, 본인 고정 칩은 기존 그대로다.
  - 총원/정원 표시에 직접 입력 인원을 포함한다.
- **같은 이름 경고:** 회원이든 직접 입력이든 같은 이름이 이미 명단에 있으면 "같은 이름이 이미 명단에 있습니다. 그래도 추가할까요?"로 확인한 뒤 추가한다(AC-P06).
- **상세 화면:** FULL 명단에서 직접 입력 항목은 `이름 (소속) · 직접 입력`으로 표시한다.
- **메모리:** dialog를 닫거나 로그아웃하면 메모리를 비운다. URL·브라우저 저장소에 넣지 않는다(기존 규칙).

## 4. 경계 검증 포인트 (boundary-verifier)

- 요청 키 `guestParticipants`, 객체 키 `name`·`affiliation`.
- 응답 `participants[].kind`.
- 400·409 코드 매핑.
- 정원 계산이 서버와 화면에서 같은지.
- SUMMARY에서 키가 없는지.

## 5. 테스트

- **backend 단위(`test:unit`):** 검증 경계(0·1·50·51자, 제어 문자, email 키, 51명), fingerprint(순서 무관, 중복 유지, 직접 입력이 없을 때 기존과 같음), FULL DTO 정렬과 SUMMARY 키 없음.
- **frontend:** 직접 입력 전환, 오류와 빈 결과 구분, 동명 경고, payload, 칩 구분.
- **QA(실제 DB/API, 합성 데이터):**
  - 이름만 201
  - 정원 초과 400
  - 멱등 재생과 불일치 409
  - User 행 수가 변하지 않음
  - FULL과 SUMMARY 비교
  - CSRF·비인증 거절
  - CHECK 위반 INSERT 거절(롤백)
  - 브라우저 핵심 흐름 1회(1440 라이트)
- Codex 검수는 1회(D-91 B1 대상)다.
