# B3 통합 요약 — F31 내 예약·참석 일정

| 요구 | 결과 | 근거 |
| --- | --- | --- |
| B3-01 API | PASS | 8개 시나리오. 역할·중복 제거, 직접 입력 미연결, 다른 회원 미포함, 키 10개 일치, 금지 필드 없음, 명단 제외 시 즉시 사라짐, 탭·정렬, 27건 페이지(20+7), 400 11종, 401/403 · [QA](../../../qa/reports/B3/runs.md) |
| B3-02 화면 | PASS | 브라우저 1440 라이트: 메뉴 → 탭 → 더 보기 → 필터 → 상세 → 뒤로(URL 유지) |
| B3-03 QA | PASS | 1/3회차 |

- 경계 검증 1개 PASS(FIX 0): [05_boundary_log.md](05_boundary_log.md)
- Codex 검수는 생략했다(D-91 B3).
- 미검증: 390·다크(B8), 비활성 공간 예약 표시, 세션 만료·오류·재시도 UI
- 후속 참고: 데이터가 늘면 `reservations(organizerId, startAt)`와 `reservation_participants(memberId)` 인덱스를 검토한다(B8 성능 점검).
