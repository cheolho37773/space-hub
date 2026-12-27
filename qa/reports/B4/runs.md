# B4 독립 QA 실행 기록

## 회차 1/3 (대상 HEAD cfeb347, 브랜치 feat/109-blocks-admin-reservations)
- 준비: backend/scripts/b4-qa-server.mjs(공용 DB, 접두어 f22-<uuid>, adminReservations) + 프런트 HEAD 빌드(scratch outDir, vite preview 43122). DB 스키마 변경 없음.
- API `qa/scripts/f32-api.mjs` → `api-1.json`(전체 15개 중 12 PASS, 3건은 하네스 단언 오류) → `api-2.json`(수정 후 해당 시나리오만 재실행: permissions·counts PASS). 필터의 잘못된 쿼리 11종은 `.cache` 임시 호출로 모두 400 확인.
  - 하네스 오류(제품 결함 아님): non-UUID spaceId·buildingId 누락은 fixture 범위 게이트가 404로 먼저 막음, expired 세션은 401이 맞음, 건수 API 결합 오류 확인 위치.
- 통과 범위: 운영자 목록 최소 필드(PRIVATE·상담실 title null, 설명·명단 없음), 필터(공간·이름 부분일치·상태·정지), 92일 OK/93일 400, 커서 30(32건 -> [30,2]), 취소(진행 중 200, 재요청 200 version 불변, 종료/SELF 취소 409 RESERVATION_NOT_EDITABLE, version 409, 사유 누락·공백·201자·제어문자·여분 키 400, 없는 id 404), 권한(일반 회원 6개 API 403, 비인증 401, noMfa MFA_REQUIRED 403, recovery 403, CSRF/Origin 누락·불일치 403, 쿼리 400), 사유 노출(ADMIN·BLOCK은 예약자·참석 회원, 처리자 이름·id 없음, SELF는 예약자만, 비관계자 404), 차단 preview(conflicts 최소 필드, blockedAlready), 생성(집합 불일치 4종 + 늦게 생긴 예약 409 BLOCK_CONFLICTS_CHANGED·DB 무변경, 성공 201 cancelSource BLOCK·그룹·사유, 겹침 BLOCK_OVERLAP, 인접 허용, 과거/30분 아님/30일 초과/타 건물 400), 시간표 BLOCKED·사유 미노출, 해제(200, 재요청 200, version 409, 해제 후 재예약 201, 종료 차단 BLOCK_NOT_RELEASABLE), 건수 API=DB(건물·층·공간), 정지 회원 필터·배지.
- AC-B09: 12라운드(예약 vs 차단 동시) 공존 0, DB 겹침 0, 한쪽만 201(예약 승 -> 차단 BLOCK_CONFLICTS_CHANGED, 차단 승 -> 예약 SPACE_TIME_CONFLICT). 6요청 burst(예약3+차단3)에서 승자 정확히 1.
- 브라우저(1440 라이트) `f32-browser.mjs` → `browser-1c.json` PASS(1·1b는 하네스 문제: 날짜 중복 예약, 세션 mock 필드, DB 단언 범위, 네비게이션 경합). 차단 폼 -> 미리보기(겹침 1건·확인 전 버튼 비활성) -> 확인 체크 -> 생성 -> 시간표 `timetable-event--blocked` "점검·공사" -> 예약 관리 취소 dialog(사유 필수 안내) -> 예약자(운영자 취소+사유)·차단 취소 예약자(점검·공사로 취소+사유), 운영자 이름 없음. 건물·층 목록(/api/buildings, floors)만 fixture 행으로 mock, 나머지는 실제 API. 증거 qa/artifacts/B4/*.png.
- 미검증: MFA 5분 경과 후 쓰기 403(이 환경 runtime이 DEV_SESSION이라 10분 경과 쓰기가 200, 정책은 설정 의존), 회원 상세 upcomingReservations·비활성화 확인 건수 UI·회원 정지 링크(fixture가 /api/admin/members 미노출, 건수 API 자체는 검증), 390·다크(B8).
- 정리: fixture close cleanupComplete=true, preview 종료(43122 listener 없음), 임시 Chrome 프로필·scratch 제거.
