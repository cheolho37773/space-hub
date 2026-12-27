# B2 독립 QA 실행 기록 (회차 1/3, 대상 f452c62)

- 결과: 준비 조건 대조에서 차단. API·브라우저 검증을 실행하지 않았다(데이터 생성 0, 정리할 데이터 없음).
- 차단 사유: 공용 fixture(backend/scripts/f22-qa-fixture.mjs)의 요청 허용 목록이 새 엔드포인트를 지원하지 않는다.
  - allowed()(118-146행)는 POST /api/spaces/:id/reservations만 허용하고, 미들웨어(약 296-305행)는 허용되지 않은 경로를 404로 막는다.
  - `PATCH /api/reservations/:id`, `POST /api/reservations/:id/cancel`은 허용 목록에 없어 항상 404가 된다. GET 상세만 reservationDetails 분기에 있다.
- 필요 조치(backend 담당): fixture에 두 경로를 소유 공간 예약에 한해 허용(예: reservationEdit 옵션)하고, 과거 시작 예약 시나리오용 시간 조작 방법(필요 시 fixture가 소유 예약의 startAt을 직접 갱신하는 명령) 제공.
- 이후 계획: 준비 완료 후 qa/scripts/f29-api.mjs·f29-browser.mjs 작성·실행.
