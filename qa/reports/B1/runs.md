# B1 독립 QA 실행 기록 (회차 1/3, 대상 c6d839a)

- 준비: backend/scripts/f27-qa-server.mjs 합성 fixture(공용 DB, 접두어 f22-<uuid>) + frontend vite preview(43122, 빌드 dist). migration 20261227010000 적용 확인.
- API: `api-1.json` FAIL(QA 스크립트가 uuid 행 순서를 가정, 제품 결함 아님) → 스크립트 수정 후 `api-1b.json` 전부 PASS. `api-summary.json` PASS(PUBLIC 예약 비관계자 SUMMARY에 participants 키·게스트 이름 없음).
- 브라우저: `browser-1.json` 생성 시나리오 PASS(실제 API 201), 상세 단계 QA 대기 오류 → `browser-2.json` 상세 시나리오 PASS(생성 시나리오 재사용). 마지막 createReq 단언은 QA 스크립트 재사용 모드 결함이며 제품 무관.
- 증거: qa/artifacts/B1/*.png. 정리: fixture close cleanupComplete=true, preview 종료, GUEST 행·B1 예약 잔여 0 확인.
