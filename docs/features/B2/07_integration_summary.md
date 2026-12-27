# B2 통합 요약 — F29 예약 변경 + F30 본인 취소

| 요구 | 결과 | 근거 |
| --- | --- | --- |
| B2-01 DB | PASS | migration `20261227020000_f29_reservation_edit_cancel` 공용 DB 적용(23/0). 열 단위 UPDATE·participants DELETE 권한, CHECK 5종 거절 확인 |
| B2-02 변경 | PASS | 시간·공간(다른 층)·명단·설명 변경, 충돌 시 원본 유지, 오래된 version 409, 동시 2건 중 1건 성공, no-op, 상담실 PRIVATE |
| B2-03 취소 | PASS | 점유 해제 후 재예약 201, 중복 취소 200(이력·outbox 1건), 시작 후 409 |
| B2-04 상세 | PASS | editable, cancelledAt, 본인 cancelReason, 참석 회원에게 memberId·사유 비노출 |
| B2-05 화면 | PASS | 브라우저 1440 라이트: 변경 저장, 취소, 상태 표시, stale version 안내, dialog Tab |
| B2-06 QA | PASS | [runs.md](../../../qa/reports/B2/runs.md) 3/3회차 |

- 경계 검증: 5개 모두 PASS. FIX 1건(예약자 본인 행이 편집 명단에 중복)을 반영했다. 잠금 순서 교착 위험은 없다. [05_boundary_log.md](05_boundary_log.md)
- Codex r1: P0·P1 0건. P2 3건 모두 수용했다(날짜별 공간 목록, 재조회 오류 해제, 중첩 dialog Tab). r2는 생략했다.
- QA 결함 B2-D1(새 오류 코드 3개가 공통 오류 맵에 없어 본문 code가 일반값으로 나감)을 수정했고, 3/3회차에서 확인했다.
- 계약 v1.1: 편집용 FULL 필드(memberId·publicSummary), 명단 교체 규칙, 설명 빈 값, 화면 공간 범위(같은 건물)를 확정했다.
- 미검증·한계:
  - 진행 중과 종료 상태를 구분한 검증 없음. 시작 후 검증은 fixture로 과거 이동해서 했다.
  - 390·다크 화면(B8)
  - 브라우저에서 상담실 이동 UI와 시간 충돌 UI
  - 다른 건물로 공간 변경은 화면에서 지원하지 않는다(취소 후 새로 예약).
- 재시도:
  - QA 3/3. 1회차는 fixture 준비 누락, 2회차는 B2-D1이었다.
  - 경계 FIX 2/3, Codex 후속 1/3, B2-D1 1/3.
