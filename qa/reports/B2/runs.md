# B2 독립 QA 실행 기록

## 회차 1/3 (대상 f452c62): 준비 조건 차단
- fixture 허용 목록(backend/scripts/f22-qa-fixture.mjs)이 PATCH·cancel을 막아 미실행. 제품 결함 아님. 보강 커밋 후 재실행.

## 회차 2/3 (대상 HEAD a9ff807 이후, fixture 보강 포함)
- 준비: f27-qa-server.mjs(공용 DB, 접두어 f22-<uuid>) + vite preview 43122. migration 20261227020000 적용됨.
- API: `node qa/scripts/f29-api.mjs 2 <manifest> b <fifo>` → `qa/reports/B2/api-2b.json` 13개 시나리오 PASS. (api-2.json은 코드 단언이 결함을 잡아 중단된 첫 실행.)
- 브라우저(1440 라이트): `f29-browser.mjs 2` → `browser-2.json` PASS. 상세 → 변경(10:00→11:30) → 취소(사유) → 취소 상태·사유 표시. 증거 qa/artifacts/B2/*.png.
- 결함 B2-D1(코드 매핑): RESERVATION_VERSION_CONFLICT·RESERVATION_NOT_EDITABLE·RESERVATION_CANCEL_REASON_INVALID가 backend/src/common/http/error.filter.ts의 AUTH_ERRORS 맵에 없다. 상태 코드는 맞지만 본문 code가 HTTP_ERROR(409)·VALIDATION_FAILED(400)로 나온다. 계약 위반이고, 프런트가 코드로 분기하면(version 충돌 "새로 불러오기") 동작하지 않을 수 있다.
- 한계: 시작 후 409는 fixture 명령으로 start를 과거로 옮겨 검증(진행 중/종료 구분 안 함). 브라우저는 409 UI 경로·상담실 이동 UI 미검증.
- 정리: fixture close cleanupComplete=true, preview 종료, Chrome 프로필 삭제.

## 회차 3/3 (대상 424ed77, B2-D1 수정 + 9769e68 Codex P2)
- API: `f29-api-codes.mjs`(api-3-codes.json) 코드 본문 8건 PASS: VERSION_CONFLICT(PATCH·cancel), NOT_EDITABLE(취소됨·시작 후 PATCH/cancel), CANCEL_REASON_INVALID(201자·제어문자), 404 NOT_FOUND 유지. B2-D1 해소.
- 시작 후 검증 때 앞선 실행이 점유한 과거 슬롯과 겹쳐 fixture 이동 명령이 거절됨(QA 데이터 충돌) → 다른 과거 시각으로 재지정해 PASS.
- 브라우저(1440 라이트, browser-3.json) PASS: 미래 날짜 변경 dialog 공간 목록 3개·저장 활성, 변경 dialog 안 Tab 40회 dialog 밖 이탈 0, 오래된 version 저장 시 "다른 곳에서 변경되었습니다"+새로 불러오기 표시. (이번 회차는 성공 저장 대신 저장 가능 상태까지 확인; 성공 저장은 2/3에서 PASS.)
- 정리: fixture close cleanupComplete 확인, preview·Chrome 프로필 정리.
