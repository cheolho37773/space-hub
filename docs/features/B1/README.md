# B1 — F28 직접 입력 참석자

상태: **완료(병합 대기)** · [통합 요약](07_integration_summary.md) · 규모 L(스키마 변경), 설계는 PM 단일 파일(D-91)

## 승인 요청 요약

- **목표:** 회원 검색에서 찾지 못한 사람을 이름(필수)·소속(선택)으로 예약 명단에 추가한다. 계정·초대·알림은 만들지 않는다.
- **범위:** 예약 **생성** 시 직접 입력과 상세 FULL 명단 표시. 예약 변경 시 편집은 B2에서 한다.
- **핵심 결정(사용자 답변 2026-12-27):**
  - 이메일은 받지 않는다.
  - 직접 입력 정보는 예약 관계자(FULL)에게만 보인다.
  - 보존 기간은 예약과 같고, 정리는 B7에서 한다.
  - 이름 1~50자, 소속 0~50자, 최대 50명, 동명이인은 경고 후 허용한다.
- **DB:** `reservation_participants`의 `memberId`를 NULL 허용으로 바꾸고 `displayName`·`affiliation`·kind CHECK를 추가한다. migration 1개, 기존 데이터 이동은 없다.
- **API:**
  - 생성 요청에 `guestParticipants`를 추가한다.
  - 상세 FULL `participants[]`에 `kind`(+GUEST `affiliation`)를 추가한다. 하위 호환이다.
  - 새 오류 코드는 없다.
- **위험:**
  - 공용 DB migration은 backend만 직렬로 적용하며, 실행 전 `/shared-db-guard`를 거친다.
  - FULL/SUMMARY 경계가 깨지면 개인정보가 노출된다. 그래서 경계 검증, QA, Codex 검수에서 중점적으로 본다.
- **예상 파일:**
  - backend: schema, migration, reservation-policy, participant-policy, reservation.service, reservation-detail.service, 테스트
  - frontend: ReservationDialog, reservation.ts, 상세 표시, 테스트
  - qa: 통합 테스트 1개
- **검증:** [01_design.md](01_design.md) 5절. 기능별 QA는 통합 테스트 + 브라우저 1회, Codex 검수 1회.
- **설계:** [01_design.md](01_design.md) · 요구: [00_requirements.json](00_requirements.json)

## 승인 기록

- 2026-12-27 사용자 "네 진행해줘" — 승인 요청 요약과 01_design.md 전체 승인.
- GitHub: 이슈 #103, 기준 `origin/dev` `f3176d8`, 브랜치 `feat/103-guest-participants`.
