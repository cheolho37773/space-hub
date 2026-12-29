# F24 일간 공간 시간표 API — v1.0

PLAN-043 v1.1 승인. F24는 실제 PostgreSQL 조회와 합성 점유 검증까지이며 예약 생성·취소·변경 및 관리자 차단 명령은 제공하지 않는다.

## 요청

`GET /api/buildings/:buildingId/timetable`

활성·승인 회원에게 활성 건물/층/공간만 반환한다. query는 date(실제 YYYY-MM-DD, 생략 시 한국 오늘), floorId/type/capacity/amenityIds, limit/cursor다. 필터 형식은 F23과 같고 설비는 최대4개·AND, 인원1~1000, limit 기본20·최대50다. start/end·status·알 수 없는 키·body를 거부한다. 커서는 회원·건물·날짜·정규화 필터·limit에 묶인다.

## 응답200

```text
{
  date, timeZone: "Asia/Seoul", asOf: UTC_ISO,
  items: [{
    space: {id,buildingId,floorId,name,type,capacity,guide,amenities,buildingName,floorName},
    operatingIntervals: [{startAt: UTC_ISO,endAt: UTC_ISO}],
    busyIntervals: [{startAt: UTC_ISO,endAt: UTC_ISO,kind: "RESERVED" | "BLOCKED"}],
    unoccupiedIntervals: [{startAt: UTC_ISO,endAt: UTC_ISO}]
  }],
  nextCursor: string | null
}
```

모든 구간은 [startAt,endAt)이며 조회 날짜 한국 자정~다음 자정 안으로 자른다. 화면에서는 다음 자정 끝을24:00으로 표시한다. CONFIRMED 예약/ACTIVE 차단만 점유에 포함하고 CANCELLED/RELEASED는 제외한다. 운영 구간은 F22 건물→층→공간 교집합·상위 휴무다. 미점유 구간은 운영 구간에서 예약/차단 합집합을 뺀 결과이며 운영 외의 기존 점유도 숨기지 않는다.

예약/차단 ID·예약자/처리자·제목·명단·설명·사유·version·내부 모델 전체는 응답하지 않는다. 모든 예약은 예약됨, 차단은 이용 제한으로 표시한다. 공개 상세 정책과 실제 예약 확정은 후속이다.

공간 createdAt/id 순서의 페이지별 묶음 조회와 RepeatableRead 트랜잭션, 기존 actor/상위 리소스·정책 잠금과 인증 재확인을 사용한다. 같은 날짜라도 조회 이후 현황은 달라질 수 있으며 asOf는 조회 시각이다. 확정 시점의 충돌 방지는 F25다.

예약과 차단은 각각 최대5000개/요청이다.5001개를 감지하면 전체503 TIMETABLE_LIMIT_EXCEEDED로 실패하고 일부를 빈 시간으로 표시하지 않는다. 다른 오류는 기존400/401/403/404/429/503 envelope다. 프론트는 오류를0건·미점유로 위장하지 않는다.

## DB 및 삭제 계약

최소 Reservation/SpaceBlock 모델은 시간·상태·공간/회원 FK·version/timestamp만 보유한다. 예약/차단의 실제 생성·충돌 무결성·참석자/Outbox는 이번 범위가 아니다. runtime은 새 두 테이블 SELECT만 가능하다.

Space 삭제는 두 테이블을 CASCADE 삭제하며 건물/층 삭제는 기존 연결을 통해 전파된다. 회원 원본은 보존한다. F20 deletion-preview의 reservations/spaceBlocks에 취소/해제를 포함한 전체 건수를 넣고 id/version/status/시간/updatedAt을 snapshot digest에 넣는다. 같은 건수라도 내용 변경 시 기존 확인 토큰을 거부한다. 자세한 내용은 F20 계약의 F24 확장 절을 따른다.

## F26 opt-in 확장

2026-12-06 PLAN-046 승인으로 `detailLinks=1`일 때만 권한별 예약 참조를 제공한다. 생략 시 위 DTO를 유지한다. 상세 접근·식별자 생략·커서 범위는 [F26 계약](F26-reservation-details-api.md)을 따른다. 실제 상세는 별도 API에서 현재 권한을 재검사하며 시간표에는 제목·이름·명단·설명이 없다.
