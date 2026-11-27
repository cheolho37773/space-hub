# F19 건물별 층 API 계약

현재 삭제 확장: 승인된 [F20 계약](F20-spaces-and-deletion-api.md)의 건물/층 삭제 preview·최종 DELETE와 parent cascade가 추가됐다. 아래 삭제 미제공·runtime DELETE 없음 표현은 해당 기능 최초 구현 당시 이력이며, 현재 삭제 범위/권한은 F20 계약을 함께 적용한다.

기준: [PLAN-023 v1.0](../plans/PLAN-023-F19-floor-management.md), 2026-11-25 사용자 전체 승인. 공통 계약은 root만 수정하며 backend→frontend→QA 직렬 인계한다. 기존 [F18 계약](F18-buildings-api.md)의 인증·오류 envelope·권한/기한/Origin/CSRF·제한 규칙을 재사용한다.

## 필드·정렬

일반 Floor: `{id,buildingId,name,sortOrder}`. 관리 ManagedFloor: 일반 필드 + `{version,createdAt,updatedAt}`. id/buildingId는 UUID, 시각은 UTC ISO 문자열이다. 회원 이메일·사용자/세션·내부 nameKey·DB 모델 전체는 반환하지 않는다.

name은 앞뒤/연속 공백을 정리한1~100 Unicode 코드포인트 문자열, sortOrder는0~9999 정수(폼 기본0)다. 같은 buildingId에서 영문 대소문자를 무시한 정규화 nameKey가 같으면409, 다른 건물의 같은 층 이름은 허용한다. 이는 층 이름만의 정책이며 회의실/상담실 이름 정책이 아니다. 건물 이동·삭제·층 운영 상태 변경 API는 없다.

## 경로

| 경로 | 입력 | 성공 |
| --- | --- | --- |
| GET /api/buildings/:buildingId/floors | limit?,cursor? | 200 `{items:Floor[],nextCursor:string\|null}` |
| GET /api/admin/buildings/:buildingId/floors | limit?,cursor? | 200 `{items:ManagedFloor[],nextCursor:string\|null}` |
| POST /api/admin/buildings/:buildingId/floors | `{name,sortOrder}` | 201 `{floor:ManagedFloor}` |
| PATCH /api/admin/buildings/:buildingId/floors/:floorId | `{name,sortOrder,expectedVersion}` | 200 `{floor:ManagedFloor}` |

limit 기본20/최대50, sortOrder/createdAt/id 오름차순이다. 같은 순서 값을 허용한다. cursor는 건물·actor/조회 범위·정렬키에 묶인 서명 값이며 다른 건물/회원/일반-관리 범위에서 재사용 불가다. 실시간 목록이므로 동시 정렬 수정 시 snapshot을 보장하지 않으며 쓰기 후 첫 페이지부터 조회한다. unknown query/body·잘못된 UUID·범위·타입은400 VALIDATION_FAILED, 타 건물/변조 cursor도400이다. GET body도 허용하지 않는다.

expectedVersion은 양의 정수로 stale 검사를 no-op보다 먼저 한다. stale409, 같은 값 no-op200/버전·이력0, 실제 변경만 층 version+1·FloorEvent1이다. 층 변경으로 Building.version은 증가시키지 않는다. 쓰기 body의 id/buildingId/version 등 추가 필드는 거절한다.

## 권한·관계·오류

일반 조회는 ACTIVE 회원과 ACTIVE 건물만, 관리 조회는 기존 운영자 MFA 완료·복구 제한 규칙을 따른다. 비활성 건물은 관리 읽기만 가능하고 층 쓰기는409 BUILDING_STATE_CONFLICT다. 일반 조회의 비활성/없는 건물은 동일404 BUILDING_NOT_FOUND. 부모 건물 존재/권한 확인 후 floorId와 buildingId를 함께 묶어 찾고 타 건물/없는 층은 동일404 FLOOR_NOT_FOUND다. 권한 없는 사용자에게 존재 정보를 먼저 노출하지 않는다.

기존401/403/429/503 envelope와409 FLOOR_NAME_CONFLICT/FLOOR_VERSION_CONFLICT를 사용한다. 변경은 Origin/CSRF·fresh MFA·현재 actor/세션을 요구하며 기존 건물 요청 예산을 재사용해 endpoint 추가로 예산을 초기화하지 않는다. Building→Floor 관계 잠금과 기존 User/MFA/Session 순서, 잠금/UNIQUE 대기 후 현재 시각 재검사, 행·이력 원자성은 서버에서 보장한다.

## 화면·증거 경계

기존 건물 상세의 ‘층’ 탭에서 첫 선택 자동 조회, 별도 버튼은 새로고침이다. 관리자는 등록/수정 폼 하나만 열고 비활성 건물은 읽기 안내한다. 회원은 정렬된 목록만 본다. 계정/건물 변경 때 이전 응답·폼/관리 캐시를 버리고409/응답 유실은 명시 조회로 확인하며 쓰기를 자동 재전송하지 않는다.

FloorEvent는 CREATED/UPDATED·actor ID·버전·changedFields·시각의 append-only 기록이다. 원문 전후 값/이메일/토큰·IP/UA를 추가 저장하지 않고 이력 조회 UI/API는 이번에 제공하지 않는다. F34 연계 경계로 남긴다. 아직 구현하지 않은 공간/예약 영향이나 사용 수를0으로 위장하지 않는다.

실제 실행/회차는 `qa/reports/F19/runs.md` 단일 원본이다. 동일 범위 최초 실패 포함3회·자동retry0·추가4회 이상 별도 사용자 승인, 개발 통과 결과는 독립 QA가 재사용한다. 계약 변경 필요 시 root에 먼저 요청하고 역할 폴더 밖 원본을 직접 수정하지 않는다.
