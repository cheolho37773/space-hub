# B3 독립 QA 실행 기록

## 회차 1/3 (대상 HEAD e5ba434, 브랜치 feat/107-my-reservations)
- 준비: backend/scripts/f27-qa-server.mjs(myReservations 켜짐, 공용 DB, 접두어 f22-<uuid>) + 프런트 HEAD 빌드(vite preview 43122). DB 변경 없음.
- 준비 중 시행착오(제품 결함 아님): 예약자를 명단에 직접 넣으면 400 RESERVATION_PARTICIPANTS_INVALID. 예약자는 이미 참석자 행(MEMBER)을 갖고 있어 "둘 다" 상태가 자연 발생. 스크립트 단언 오류 2건 수정 후 fixture를 닫고(정리) 새 fixture로 재실행. 최종 결과만 api-1.json.
- API `qa/scripts/f31-api.mjs 1 <manifest> <fifo>` → `qa/reports/B3/api-1.json` 8개 시나리오 PASS.
  - baseline 빈 목록·no-store, 비인증 401, pending 403, suspended 401
  - 예약자(ORGANIZER)·참석(PARTICIPANT)·둘 다(ORGANIZER, 중복 없음), 직접 입력 이름=본인 이름 미연결, 다른 회원 예약 미포함, 항목 키 정확히 10개/하위 키 확인, 설명·명단·사유·타인 이름 미노출, editable(예약자 true/참석 false/진행 중 false), startAt 순간 일치
  - role 필터(organizer/participant/all 합), 참석자에서 제외(B2 PATCH) 즉시 사라짐
  - 취소 탭(CANCELLED, editable false, 사유 미노출, 참석자도 조회), 지난 탭 startAt 내림차순, 진행 중은 예정 맨 앞·past 제외, 종료 건은 예정 제외
  - 잘못된 쿼리 11종(scope/role 값·대소문자·중복·빈 값·미정의 키 limit/foo·cursor 쓰레기·변조·다른 형태) 모두 400 MY_RESERVATIONS_INPUT_INVALID
  - 21건 이상: 27건 → 페이지 [20,7], 중복·누락 없음, 정렬(startAt, id), total/count 필드 없음, 변조 커서 400
- 브라우저(1440 라이트) `f31-browser.mjs 1` → `browser-1.json` PASS: 홈 메뉴 "내 예약" → 예정 20건+더 보기→27건(진행 중 배지) → 지난 2 · 취소 1(취소됨) → 예정 복귀 → 참석 필터 빈 상태 → 내가 만든 20건 → 항목 클릭 상세 → 뒤로(탭·필터 URL 유지). 증거 qa/artifacts/B3/*.png.
- 미검증: 390·다크(B8), 동시성(읽기 전용 API), 세션 만료 UI, 비활성 건물/층/공간 예약 표시, 오류·재시도 UI.
- 정리: fixture close cleanupComplete=true(두 번), preview 종료.
