# B1 통합 요약 — F28 직접 입력 참석자

| 요구 | 결과 | 근거 |
| --- | --- | --- |
| B1-01 DB | PASS | migration `20261227010000_f28_guest_participants` 공용 DB 적용(status 22/0)과 CHECK 위반 5종이 23514로 거절됨 · [QA](../../../qa/reports/B1/runs.md) |
| B1-02 생성 API | PASS | 이름만 201, 검증 400, 정원 400, 멱등 200/409, User 행 불변 |
| B1-03 상세 | PASS | FULL에 kind·affiliation 포함, SUMMARY에 키 없음, 비공개는 404 |
| B1-04 화면 | PASS | 브라우저 1440 라이트에서 직접 입력 → 동명 경고 → 배지 → 생성 → 상세 흐름 확인 |
| B1-05 QA | PASS | API 시도 1은 QA 스크립트 순서 가정 오류로 실패. 수정 후 api-1b PASS(같은 회차) |

- 경계 검증: [05_boundary_log.md](05_boundary_log.md) 3개 경계 모두 PASS다.
- Codex r1: P0·P1 0건, P2 1건 수용(`f28-db.mjs` preflight를 미적용일 때만 실행). r2는 생략했다(D-91).
- QA 관찰 반영: GUEST 표시 순서를 이름 → 소속 → id로 고정했다(계약 v1.1). 단위 테스트는 갱신했고, QA API 비교는 집합 기준이라 다시 돌리지 않았다.
- 미검증:
  - 390·다크 화면(B8에서 확인)
  - 실제 로그인부터 이어지는 전체 E2E(브라우저 QA의 인증·목록은 합성 대역)
  - 이름·소속이 로그에 남지 않는지 실제 로그 점검(코드 경계 검증으로만 확인)
- 재시도: backend 마이그레이션 적용 2/3(shadow 설정), Codex 후속 1/3, QA 1/3.
