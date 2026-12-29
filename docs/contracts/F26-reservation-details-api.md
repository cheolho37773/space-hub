# F26 예약 상세·비공개 열람 계약 v1.0

근거: [PLAN-046 v1.0](../plans/PLAN-046-F26-reservation-details.md), 2026-12-06 사용자 “승인합니다”. A 공개 정책 포함 전체 승인. 이슈 #90, `feat/90-reservation-details`, 기준 dev `2f4d84a`.

## 상세 조회

`GET /api/reservations/:reservationId`, 기존 cookie 세션, 승인·활성·비제한 회원만. 응답과 오류는 `Cache-Control: no-store`. 운영자도 동일 관계 검사를 받는다.

FULL: 예약자 또는 현재 MEMBER 참석자. SUMMARY: 관계없는 회원에게는 PUBLIC 일반 회의실만. 상담실과 PRIVATE는 관계없으면 거절한다. 비활성 건물/층/공간·삭제·없는 예약·비공개 무권한은 동일 404 `RESERVATION_NOT_FOUND`. UUID 오류400, 인증401/제한403은 기존 envelope. 잘못 저장된 PUBLIC 상담실도 관계자만 가능하다.

```ts
type Common = {
  id: string; version: number; status: 'CONFIRMED' | 'CANCELLED';
  startAt: string; endAt: string; title: string | null;
  space: {
    id: string; name: string; type: 'MEETING_ROOM' | 'CONSULTATION_ROOM';
    buildingId: string; buildingName: string; floorId: string; floorName: string;
  };
  organizer: { name: string };
};
type Detail =
  | (Common & { access: 'FULL'; description: string | null; participants: { name: string }[] })
  | (Common & { access: 'SUMMARY' });
```

전체 응답은 위 DTO 자체다. 이메일/연락처/회원ID/원본 DB 모델은 보내지 않는다. SUMMARY에는 description/participants 키도 없다. 표시 불가 회원은 안전한 일반 표시명(예: ‘탈퇴한 회원’)이며 실제 회원 상태/이메일을 유추하는 문자열은 제외한다. 이름 배열은 안정적인 순서다. nullable legacy 제목/설명을 클라이언트가 빈 상태로 표시한다. CONFIRMED/CANCELLED·과거도 읽을 수 있으나 변경 명령은 없다.

## 시간표 opt-in

F24 query에 `detailLinks=1`만 추가 허용한다. 생략은 기존 DTO 그대로. flag는 커서의 회원/건물/날짜/필터 범위에 포함한다.

- opt-in RESERVED 구간: `detailAccess: 'FULL' | 'SUMMARY' | 'NONE'`.
- FULL/SUMMARY에만 `reservationId: UUID`가 있다. NONE/BLOCKED에는 ID가 없다.
- BLOCKED는 기존 구간 그대로다. 제목/이름/설명/명단은 어떤 시간표 구간에도 없다.
- 예약별 원본 참조를 clipping/sort 전후 보존한다. 점유 합집합은 빈 시간 계산용이며 카드 참조를 합치지 않는다.
- F25 예약 팝업의 현황은 opt-in하지 않는다. 프론트 parser는 명시한 모드와 응답 형태를 검증한다.

## 생성 요청의 공개 의도

F25 strict JSON에 optional `publicSummary: boolean`만 확장한다. 새 UI는 일반 회의실의 제목·예약자 공개 안내와 함께 true를 보낸다. 서버는 true이면서 현재 MEETING_ROOM인 경우에만 PUBLIC으로 저장하고 나머지는 PRIVATE다. 상담실은 항상 PRIVATE. 기존 데이터는 변경하지 않는다.

공개 의도를 정규화해 fingerprint에 포함한다(생략과 false는 동일하며 기존 PRIVATE fingerprint를 유지하고 true만 추가 구분). 동일 키의 true/false 변경은409 IDEMPOTENCY_MISMATCH. organizer/status/임의 visibility 필드는 거절한다. 기존 성공 응답·시간/충돌·참석자·Outbox 계약은 유지한다. 기존 요청 결과의 재시도 호환도 담당자가 검토한다.

## 클라이언트·권한 수명

시간표 카드→native 상세 dialog, 직접 `/reservations/:id`는 같은 읽기 컴포넌트. 서버 응답으로만 접근 범위를 결정한다. 정보는 메모리에만 저장한다. 계정/세션/대상 변경 시 abort·늦은 응답 폐기·데이터 제거. 창 복귀 시 기존 화면/모달 위치를 유지하고 상세 권한을 재검증한다. 오류/정적 HTML/문서 제목/링크 미리보기에 비공개 원문을 넣지 않는다. 자동 polling·관리자 예외·변경/취소·참석자 편집은 제외한다.

## 기존 권한 안의 잠금 구현

예약·참석자 runtime 권한은 SELECT/INSERT이며 행 FOR SHARE에는 UPDATE 권한이 필요하다. 이를 확대하지 않고 상세는 actor → 상위 리소스/공간 행 잠금 → 예약별 transaction advisory lock 순서를 사용한다. ReadCommitted에서 현재 ACL과 허용 payload를 다시 읽고 인증을 재확인한다. 향후 참석 관계/예약 변경 writer는 같은 예약 키·순서로 직렬화해야 한다. 시간표 참조는 조회 snapshot 기준의 최소 권한이며 실제 상세 진입 시 현재 권한을 다시 검사한다. 정확한 advisory key는 backend 인계 기록으로 고정한다.
