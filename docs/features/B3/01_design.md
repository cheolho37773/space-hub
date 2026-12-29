# B3 설계 — F31 내 예약·참석 일정

D-91에 따라 PM이 한 파일로 설계한다. DB와 권한은 바꾸지 않는다. 아래 기본값(★)은 계획 승인으로 함께 확정한다.

## 1. API `GET /api/me/reservations`

- 활성 승인 회원 세션이 필요하다. 조회라서 CSRF는 받지 않는다(기존 GET 규칙). 응답은 `Cache-Control: no-store`다.
- 쿼리:

  | 이름 | 값 | 기본 |
  | --- | --- | --- |
  | `scope` | `upcoming` · `past` · `cancelled` | `upcoming` |
  | `role` | `all` · `organizer` · `participant` | `all` |
  | `cursor` | 이전 응답의 `nextCursor` | 없음 |

  미정의 키와 잘못된 값은 400 `MY_RESERVATIONS_INPUT_INVALID`다.
- **대상(ATT-08):** `organizerId = 본인`이거나 `reservation_participants`에 `kind='MEMBER' AND memberId = 본인` 행이 있는 예약만 본다.
  - 직접 입력(GUEST) 이름·소속으로는 절대 연결하지 않는다.
  - 참석자에서 빠진 예약은 즉시 목록에서 사라진다.
- **중복 제거:** 예약 하나당 항목 하나다. 예약자이면서 참석자 행도 있으면 `role: 'ORGANIZER'`로 보낸다.
- **scope 기준(★):** 기준 시각은 DB 시각이다.

  | scope | 조건 | 정렬 |
  | --- | --- | --- |
  | `upcoming` | CONFIRMED, `endAt > now`(진행 중 포함) | `startAt` 오름차순 |
  | `past` | CONFIRMED, `endAt <= now` | `startAt` 내림차순 |
  | `cancelled` | CANCELLED | `startAt` 내림차순 |

  같은 시각이면 id 순으로 정렬한다.
- **페이지(★):** 20건씩이고, 커서는 불투명 문자열(`startAt`+id)이다. `nextCursor`가 null이면 마지막이다. 전체 건수는 보내지 않는다.
- **항목:** `{ id, title, startAt, endAt, status, role, editable, space: { id, name, type }, floor: { id, name }, building: { id, name } }`
  - 모두 본인이 관계자(FULL)인 예약이라 제목을 보낸다. 제목이 없으면 null이다.
  - `editable`은 B2와 같은 기준이다. 예약자이고, CONFIRMED이고, 시작 전이면 true다.
  - 비활성 건물·층·공간의 예약도 본인 기록이므로 표시한다. 이름만 보내고 상태는 보내지 않는다.
  - 설명·명단·사유·다른 회원 정보는 보내지 않는다. 상세는 기존 `GET /api/reservations/:id`로 본다.
- 로그에 쿼리 값을 남기지 않는다.

## 2. 화면 `/my-reservations`

- 공통 탐색에 `내 예약` 메뉴를 추가한다. 예약할 수 있는 회원에게 보이고, 시간표·공간 찾기와 같은 권한 조건이다.
- 탭은 `예정`·`지난`·`취소`이고, 필터는 `전체`·`내가 만든`·`참석`이다. 탭·필터 값은 URL 쿼리로 둔다. 개인정보가 아니라서 새로 고쳐도 유지된다.
- **항목:** 날짜·시간(Asia/Seoul), 제목(없으면 `제목 없음`), 건물·층·공간, 역할 배지(`내가 만든` / `참석`), 상태(진행 중·취소됨).
  - 누르면 `/reservations/:id` 상세로 간다. 변경·취소는 상세에서 한다(B2).
- 상태별 표시:
  - 로딩, 빈 결과("예정된 예약이 없습니다" 등 탭별 문구), 오류와 재시도
  - `더 보기` 버튼으로 다음 페이지를 불러온다.
  - 세션이 만료되면 기존 처리를 따른다.
- 상세에서 변경·취소하고 돌아오면 목록을 다시 불러온다.
- semantic 토큰, 키보드, 44px, 1440·390, 다크를 지킨다.

## 3. 경계 포인트

- 쿼리 이름과 값, 커서 왕복, 역할·상태 표시, `editable`.
- 시간 표시가 Asia/Seoul인지.
- 응답에 금지 필드(설명·명단·사유)가 없는지.

## 4. 테스트

- **backend 단위:** 입력 검증, scope 조건·정렬, 중복 제거와 예약자 우선, 커서 인코딩.
- **frontend:** 탭·필터와 요청 파라미터, 항목 표시, 빈 상태, 더 보기.
- **QA(실제 DB/API, 합성):**
  - 예약자, 참석 회원, 둘 다인 경우(중복 없음)
  - 참석자에서 빠진 뒤 사라지는지
  - 직접 입력 이름이 본인 이름과 같아도 연결되지 않는지
  - 취소 탭, 지난 탭(fixture로 과거 이동)
  - 페이지 넘김
  - 비인증 401
  - 다른 회원의 예약이 섞이지 않는지
- **브라우저 1회(1440 라이트):** 메뉴 → 목록 → 탭 전환 → 상세 이동.
- Codex 검수는 생략한다(D-91 B3).
