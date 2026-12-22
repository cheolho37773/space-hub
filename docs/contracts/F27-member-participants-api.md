# F27 회원 참석자 API 계약 v1.0

2026-12-22 · 승인 PLAN-047 v1.0 · 이슈 #92 · 구현 계약.

## 회원 검색

`POST /api/reservation-participants/search`

- 기존 승인 활성 회원 세션과 Origin/CSRF 필수. query string/미정의 필드 거절.
- JSON `{ query: string, offset?: number }`, trim 후1~100자, offset 기본0·정수0~1000. 페이지20.
- 이름 또는 부서 부분 일치(대소문자 무시), wildcard는 문자. ACTIVE만, 본인 제외. 이름·부서(null 마지막)·ID 오름차순.
- 응답200 `{ items: [{ id: UUID, name: string, department: string | null }], nextOffset: number | null }`. 다음 offset이1000을 넘으면 null. 전체 건수/이메일/역할/상태/인증 필드 없음.
- Cache-Control no-store. 전용 rate 사용자/IP 각각 기존15분 고정 시간창 기준60회. 개발 resource rate 예외와 독립.
- 입력400 `PARTICIPANT_SEARCH_INPUT_INVALID`; 인증/권한/Origin/CSRF는 기존 공통 코드. rate429·서비스503도 기존 공통 처리. 검색어/본문을 로그에 남기지 않는다.

## 생성 확장

`POST /api/spaces/:spaceId/reservations`

기존 JSON에 `memberParticipantIds?: string[]` 추가. 추가 회원만 전달, 예약자는 서버에서 기본 포함. 생략/빈 배열은 기존과 동일. UUID 소문자·정렬 정규화. 최대999명. 중복/본인 재포함/잘못된 배열·UUID는400 `RESERVATION_PARTICIPANTS_INVALID`. 없는/비활성 회원은 상세 ID 없이409 `RESERVATION_PARTICIPANTS_UNAVAILABLE`. 총원은1+추가 회원 수, 정원 초과400 `RESERVATION_CAPACITY_EXCEEDED`.

기존 응답 키·성공201/멱등재생200·경고·공개 정책을 유지한다. 추가 회원이 없으면 기존 fingerprint와 호환. 있으면 구분 가능한 배열 필드 추가. 배열 순서만 다르면 같은 요청, 같은 키 다른 집합409 `IDEMPOTENCY_MISMATCH`. 이미 성공한 키는 후속 참석자 정지와 무관하게 최초 결과를 반환한다.

동일 트랜잭션에서 기존 회원 관리 advisory lock(193674,9)→actor User/MFA/session→정렬한 추가 회원 User→기존 건물/층/공간 순으로 잠근다. 현재 ACTIVE 확인·정원·시간/충돌·예약/참석자/이력/outbox/멱등 결과를 원자 처리한다. 기존 unique 유지, migration/권한/의존성 추가 없음. 구현 준비에서 권한 부족이나 주요 설계 차이가 드러나면 보고한다.

## UI·상세·개인정보

300ms debounce, 이전 검색 취소/세대 검사, 페이지 ID중복 제거. dialog 종료/로그아웃 시 메모리 비움. 본인 고정 칩·총원/정원·선택/제거·통신 실패와 빈 결과 구분. 직접 입력은 F28. 참석 회원에게 전체 상세 열람 권한이 생김을 안내. 기존 F26 FULL/SUMMARY/404 DTO와 권한 유지, 편집 권한 추가 없음. 검색은 이름·부서만, 검색/명단 URL·영속 브라우저 저장/원문 로그 금지.

요청 크기 호환: UUID999개는 기존 JSON32kb를 넘을 수 있으므로 예약 생성 POST 경로만64kb로 처리하고 나머지는32kb를 유지한다. Content-Type·단일 JSON parser·오류 로그 비노출·인증/CSRF 동작은 유지한다. 입력 배열 상한과 정원 검사는 별도 적용한다.
