# B2 — F29 예약 변경 + F30 본인 취소

상태: **완료(병합 대기)** · [통합 요약](07_integration_summary.md) · 규모 L(DB·권한·동시성), 설계는 PM 단일 파일(D-91)

## 승인 요청 요약

- **목표:** 예약자가 시작 전 예약을 바꾸거나 취소한다. 실패하면 원래 예약을 그대로 유지하고, 취소하면 같은 시간을 바로 다시 예약할 수 있다.
- **핵심 결정(사용자 답변 2026-12-27):**
  - Q-12: 시작 전까지만 본인이 처리하고, 이후는 운영자(B4)가 처리한다.
  - 취소 사유는 선택 입력, 최대 200자다.
  - 공간 변경을 허용하고, 새 공간 기준으로 다시 검사한다.
- **API:** `PATCH /api/reservations/:id`(version 필수), `POST /api/reservations/:id/cancel`, 상세에 `editable`·`cancelledAt`(+본인 `cancelReason`).
  - 새 오류 코드: `RESERVATION_VERSION_CONFLICT`, `RESERVATION_NOT_EDITABLE`(둘 다 409).
- **DB:** 예약에 취소 열 3개와 CHECK를 추가하고, 이력·outbox 종류를 늘리고, 앱 계정에 필요한 열만 UPDATE와 참석자 DELETE 권한을 준다. migration은 1개다.
- **범위 밖:** 운영자 변경·강제 취소(B4), 알림 발송(B6), 반복 예약, 조기 종료, 연장.
- **위험:**
  - 동시 변경과 원자성: 예약 행 잠금 + version + 트리거로 막는다.
  - 공용 DB 권한 변경: migration으로만 하고, 열 단위로 최소한만 준다.
  - 공간 변경 시 공개 범위 재계산: 상담실은 비공개.
- **예상 파일:**
  - backend: schema, migration, f29-db.mjs, reservation 정책·서비스·상세, 테스트
  - frontend: 상세·dialog 변경 모드·취소 dialog, 테스트
  - qa: 통합·브라우저 스크립트
- **검증:** [01_design.md](01_design.md) 6절. 통합 테스트 + 브라우저 1회, Codex 검수 1회.

## 승인 기록

- 2026-12-27 사용자 "네 진행해줘" — 승인 요청 요약과 01_design.md 전체 승인.
- GitHub: 이슈 #105, 기준 `origin/dev` `f25bdf9`, 브랜치 `feat/105-reservation-edit-cancel`.
