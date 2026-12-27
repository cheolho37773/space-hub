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
