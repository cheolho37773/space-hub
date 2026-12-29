# F20 공간 관리·건물/층 삭제 API 계약

기준: [PLAN-024 v1.0](../plans/PLAN-024-F20-space-management-and-cascade-delete.md), 2026-11-26 사용자 **“승인 합니다.”** 전체 승인. root만 수정하며 backend→frontend→QA가 같은 계약으로 직렬 인계한다. [F18](F18-buildings-api.md)/[F19](F19-floors-api.md)의 auth·rate·Origin/CSRF·fresh/잠금/기한·오류 envelope를 재사용한다. endpoint 추가로 요청 예산을 초기화하지 않는다.

## DTO·입력

Space 일반 DTO는 `{id,buildingId,floorId,name,type,capacity,guide,amenities:[{id,code,name}]}`다. 관리 ManagedSpace는 여기에 `{status,version,createdAt,updatedAt}`를 추가한다. guide는null/문자열, 날짜는 UTC ISO, UUID는 정규 형식, version은 양의 정수다. nameKey·감사 actor·예약/참석자 정보·DB 전체는 반환하지 않는다.

이름은 앞뒤/연속 공백을 정리한1~100 Unicode 코드포인트, 같은 floorId 내에서 두 유형을 합쳐 ASCII A–Z 대소문자를 무시한 중복을 금지한다(D-79). 다른 층/건물의 동명은 허용한다. type은 MEETING_ROOM/CONSULTATION_ROOM, capacity는1~1000 정수, guide는null 또는 최대1000자다. amenityIds는중복 없는 UUID 배열(빈 배열 허용)이며 모르는 ID는400이다. 코드포인트/제어문자 처리는 기존 건물 입력 기준을 재사용한다.

설비 초기4개 code/name은 MONITOR/모니터, PROJECTOR/프로젝터, WHITEBOARD/화이트보드, VIDEO_CONFERENCE/화상회의다. 공통 목록은 읽기만 제공한다. 독립 설비 원본·회원은 부모 cascade 삭제 대상이 아니며 SpaceAmenity 연결은 대상이다.

## 공간·설비 경로

일반 base=`/api/buildings/:buildingId/floors/:floorId/spaces`, 관리 base=`/api/admin/buildings/:buildingId/floors/:floorId/spaces`.

| 요청 | 입력 | 성공 |
| --- | --- | --- |
| GET /api/amenities | query/body 없음 | 200 `{items:[{id,code,name,sortOrder}]}` |
| GET 일반 base | limit?,cursor? | 200 `{items:Space[],nextCursor}` |
| GET 일반 base/:spaceId | query/body 없음 | 200 `{space:Space}` |
| GET 관리 base | status=ALL 기본/ACTIVE/INACTIVE,limit?,cursor? | 200 `{items:ManagedSpace[],nextCursor}` |
| GET 관리 base/:spaceId | query/body 없음 | 200 `{space:ManagedSpace}` |
| POST 관리 base | `{name,type,capacity,guide,amenityIds}` | 201 `{space:ManagedSpace}` |
| PATCH 관리 base/:spaceId | 위 필드 + expectedVersion | 200 `{space:ManagedSpace}` |
| POST 관리 base/:spaceId/deactivate 또는 /reactivate | `{expectedVersion,reason}` | 200 `{space:ManagedSpace}` |

일반은 ACTIVE 회원·ACTIVE 건물·ACTIVE 공간만, 관리 조회는 기존 MFA 완료·복구 제한을 따른다. 공간 생성/수정/상태 변경은 ACTIVE 부모와 fresh MFA를 요구한다. 상태 전이 양방향 reason은 trim 후1~500자, 생성 상태 ACTIVE, 동일 목표 상태 명령은409다. 부모 이동·직접 공간 DELETE는 없다.

목록 기본20/최대50, createdAt/id 오름차순이다. cursor는 actor/건물/층/일반-관리/status와 정렬키에 묶인 서명 값이다. 일반 DTO에는 status/version/times를 추가하지 않는다. 이름/유형/정원/설비/안내의 실제 변경만 Space.version+1·이력1, 동일 값 no-op은updatedAt까지 불변이다. expectedVersion은no-op보다 먼저 검사한다. 설비 변경도 하나의 버전/이력으로 원자 처리하며 부모 Building/Floor.version은 증가시키지 않는다.

unknown body/query·잘못된 UUID/범위·GET body는400 VALIDATION_FAILED, cursor 변조/타 actor/부모/조회 범위도400. 권한 검사 후 path 건물/층/공간 관계를 함께 검사한다. 부모/공간 비활성 일반 조회와 없는 대상은동일404다. 기존 BUILDING_NOT_FOUND/FLOOR_NOT_FOUND·새 SPACE_NOT_FOUND,409 SPACE_NAME_CONFLICT/SPACE_VERSION_CONFLICT/SPACE_STATE_CONFLICT/BUILDING_STATE_CONFLICT와 기존401/403/429/503 envelope를 사용한다.

## 삭제 preview·확정

| 요청 | 입력 | 성공 |
| --- | --- | --- |
| GET /api/admin/buildings/:id/deletion-preview | query/body 없음 | 200 `{target,impact,confirmationToken,expiresAt}` |
| GET /api/admin/buildings/:buildingId/floors/:floorId/deletion-preview | query/body 없음 | 같은 구조 |
| DELETE /api/admin/buildings/:id | `{confirmationToken}` | 204,body 없음 |
| DELETE /api/admin/buildings/:buildingId/floors/:floorId | `{confirmationToken}` | 204,body 없음 |

target=`{kind:'BUILDING'\|'FLOOR',id,name,version}`.

impact=`{buildings,floors,spaces,spaceAmenityLinks,buildingEvents,floorEvents,spaceEvents,hasRelatedData}`. 각 count는0 이상의 안전한 정수이며 **대상 자신도 해당 종류의 건수에 포함**한다. 건물 삭제는buildings=1, 층 삭제는buildings=0/floors=1이다. hasRelatedData는대상 자신1건을 제외한 층/공간/연결/종속 이력의 합이0보다 큰지로 판정한다. 생성 이력도 삭제 대상이므로 이력만 있는 대상도 관련 데이터가 있는 것으로 경고한다.

현재 삭제 범위는 Building→Floor→Space와 종속 BuildingEvent/FloorEvent/SpaceEvent/SpaceAmenity 전체다(D-76~78). 직접 이력 UPDATE/부모와 무관한 임의 이력 DELETE 권한을 열지 않는다. 독립 회원/Amenity·다른 대상 데이터는보존한다. 운영 중/비활성 여부나 자식 존재 때문에 삭제를 막지 않는다.

preview는운영자 MFA 완료만으로 조회할 수 있고 최종 DELETE는fresh MFA·Origin/CSRF를 재검사한다. confirmationToken은기존 HMAC의 별도 purpose로 actor/세션·target·정확한 종속 snapshot·5분 만료에 묶는다. target version/건수만 비교하지 말고 child ID/version·이력/연결을 포함한 digest로 같은건수 교체도 검출한다. 토큰 원문은 로그/URL/저장소/화면에 노출하지 않고 frontend 메모리에만 보관한다.

DELETE transaction의 User→MFA→정렬Session→Building→정렬Floor→정렬Space 잠금 뒤 현재 auth/기한·서명·snapshot을 재검사하고 부모 삭제/cascade를 원자 수행한다. 모든 자식 쓰기가 같은 부모 잠금 규약을 따라 preview 후 신규 연결·자식 변경과의 경합을 보호한다. 잘못된 token은400, 만료/영향 변경은409 DELETE_PREVIEW_STALE, 없는 대상/타 부모는기존404, 권한은기존403이다. 동일 요청을 자동 재전송하지 않고 이미 삭제한 대상은404다.

UI는삭제선택→영향조회→경고 dialog→취소/최종삭제다. 대상과영향이 불명확하면 최종삭제를 막고0건으로 위장하지 않는다. 취소/Escape/바깥닫힘은DELETE0, 최종확인만DELETE1회다. 409는새 preview/사용자 재확인, 유실은불확실 상태/명시조회로 처리한다. 성공하면선택/자식폼/cursor/preview를 폐기하고 목록을다시읽는다. 클라이언트 확인flag만으로 서버삭제를 승인하지 않는다.

## 범위·인계

아직 없는 예약/참석자·사진/파일·운영시간/차단·Slack/백업은이번 구현의 실제 삭제 완료 범위가 아니다. 해당 기능 도입 시 관계 manifest/preview/부모잠금/cascade·외부 처리 검증을 함께 추가한다. 상담실 예약 상세 기본비공개 경계를 유지하고 F20에서는 예약 개인정보 자체를 만들거나 노출하지 않는다. 회의실 제목/명단 공개 Q-11은후속 결정 전미정이다.

일반/관리 건물상세의 공간탭·층선택·목록/상세/단일폼, 삭제dialog를추가하되 기존UI02/층탭·인증은보존한다. 실제role별명령/fixture/서비스·DOM은소유인계문서로확정한다. 원본은QA단일작성자 `qa/reports/F20/runs.md`, 동일범위최초포함3회·자동retry0·4차전사용자승인이다. test합성데이터삭제만실행하고 dev는migration보존검사만수행한다. Git stage/commit/push·사용자프로세스조작은포함하지않는다.

## F24 확장 — 2026-12-04

현재 삭제 impact는 기존 건수(사진/운영 정책 포함)에 reservations·spaceBlocks를 추가한14개 count와 hasRelatedData다. 새 두 건수는 취소/해제 상태도 포함하며 frontend strict parser와 경고에 같이 반영했다. snapshot은 새 레코드 id/version/status/startAt/endAt/updatedAt을 포함해 같은 건수 변경도 stale로 처리한다. Space FK cascade를 통해 건물/층/공간 삭제 시 모두 제거하고 회원 원본은 유지한다. 앞선 미구현 문구는 F20 당시 범위이며 현재 신규 테이블/시각은 [F24 계약](F24-daily-timetable-api.md)을 따른다.
