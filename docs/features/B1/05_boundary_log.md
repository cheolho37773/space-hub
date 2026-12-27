# B1 경계 검증 로그

기준: [F28 계약](../../contracts/F28-guest-participants-api.md) · 커밋 c6d839a · 회차 1/3.

| 시각(KST) | 경계(엔드포인트 ↔ 훅/화면) | 패턴(#: 결과) | 판정 | 근거 파일:줄 | 조치 대상 |
| --- | --- | --- | --- | --- | --- |
| 2026-12-27 20:31 | POST /api/spaces/:spaceId/reservations `guestParticipants` ↔ reservation.ts·ReservationDialog·MemberParticipantPicker | 1:PASS 2:PASS(`guestParticipants`·`name`·`affiliation`) 3:PASS 4:N/A 5:PASS 6:PASS(본문 키 변경 없음) 7:PASS(빈 소속→null 양쪽) 8:PASS(GUEST 행 memberId null, User·outbox 추가 없음) 9:PASS(400 PARTICIPANTS_INVALID·CAPACITY_EXCEEDED→participants 필드, 409 IDEMPOTENCY_MISMATCH 입력 유지) 10:PASS(기존 CSRF·Idempotency-Key 경로) 11:N/A 12:PASS(50명 상한 양쪽, 총원 1+회원+직접입력 양쪽 동일) 13:PASS(서버가 재정렬하므로 화면 localeCompare 정렬과 달라도 fingerprint 동일, 같은 body는 같은 서버 입력) | PASS | participant-policy.ts:15-44, reservation-policy.ts:27,52,61, reservation.service.ts:93-97, guest-participants.ts:9-28, reservation.ts:30-46, MemberParticipantPicker.tsx:220,255-262, ReservationDialog.tsx:113 | 없음 |
| 2026-12-27 20:31 | GET /api/reservations/:id FULL·SUMMARY ↔ reservation-detail.ts·ReservationDetail.tsx | 1:PASS 2:PASS 3:PASS 4:N/A 5:PASS 6:N/A 7:PASS(affiliation null 파싱·표시) 8:PASS(SUMMARY에 participants 키 없음·FULL 판정은 kind MEMBER+memberId=actor만, GUEST memberId null) 9:N/A(변경 없음) 10:N/A 11:N/A 12:PASS(id asc 조회 후 MEMBER→GUEST 안정 분할) 13:N/A | PASS | reservation-detail-policy.ts:7,19-27, reservation-detail.service.ts:43-48,64-77, reservation-detail.ts:40-75, ReservationDetail.tsx:24 | 없음 |
| 2026-12-27 20:31 | DB migration 20261227010000 ↔ Prisma schema·서비스 INSERT | CHECK kind_shape가 기존 kind_check(kind='MEMBER')를 대체, MEMBER INSERT는 displayName·affiliation 미지정(NULL), GUEST INSERT는 memberId null·displayName 지정 | PASS | migration.sql:1-9, schema.prisma:784-796, reservation.service.ts:90-97 | 없음 |

비차단 참고(판정 영향 없음):
- 화면 입력 `maxLength=50`은 UTF-16 단위라 보조 평면 문자(이모지 등)는 서버 허용(50 코드 포인트)보다 먼저 막힌다. 서버보다 엄격한 쪽이라 경계 불일치는 아니다(MemberParticipantPicker.tsx:184,188).
- 로그 레코드(configure.ts:10-18)에는 본문이 없고 오류는 코드만 담는다. 삭제 manifest는 참석자 행을 HMAC·개수로만 쓴다(deletion.service.ts:34-56).
- `.cache/runs/B1/gen.log`의 `db:generate` 실패(SHADOW_DATABASE_URL 미설정)는 경계와 무관하다. 생성 클라이언트는 커밋돼 있고 build·unit·fe-test는 통과했다.
