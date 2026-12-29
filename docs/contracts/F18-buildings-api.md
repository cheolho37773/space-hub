# F18 건물 API 계약

현재 삭제 확장: 승인된 [F20 계약](F20-spaces-and-deletion-api.md)의 건물/층 삭제 preview·최종 DELETE와 parent cascade가 추가됐다. 아래 삭제 미제공·runtime DELETE 없음 표현은 해당 기능 최초 구현 당시 이력이며, 현재 삭제 범위/권한은 F20 계약을 함께 적용한다.

v1.0 · 2026-11-24 · [승인 계획](../plans/PLAN-020-F18-buildings.md). 구현·실제 PostgreSQL/합성 인증 API·대역 브라우저와 test/dev 적용 완료. 같은 날 IntelliJ 사용자 수용 완료를 보고받았다. [QA 원본](../../qa/reports/F18/runs.md)을 따른다.

## 정책·필드

한 회사·모든 ACTIVE 회원의 모든 운영 건물 조회, 전체 운영자만 관리한다. 일반/관리 조회 모두 읽기 전용 인증으로 idle/lastSeenAt을 연장하지 않는다. 관리 조회는 운영자 MFA 완료, 쓰기는 기존 fresh MFA·Origin/CSRF, 제한 세션/정지·탈퇴·미승인은 차단한다. 기존 DEV_SESSION·GOOGLE_TOTP·F11/F17 제한을 유지한다. no-store에 신규 두 prefix를 등록한다.

일반 Building DTO는 `{id,name,address,locationGuide,timeZone}`다. 관리 DTO는 여기에 `{status,version,createdAt,updatedAt}`를 추가한다. 주소/안내는 null 허용, timeZone은 항상 Asia/Seoul, status는 ACTIVE/INACTIVE다. 관리 이력/사유를 일반 DTO에 넣지 않는다. 날짜는 UTC ISO8601이다.

name 필수 최대100자·공백 정리, 주소 선택 최대300자, 위치 안내 선택 최대1000자다. 빈 선택 값은 null. 이름/주소 제어문자는 거절하고 안내/상태 사유는 개행·탭만 예외로 허용한다. HTML 실행0이다. 서버가 nameKey를 계산하고 DB UNIQUE로 전상태 중복을 차단한다. 공백 정리·영문 A–Z 대소문자 무시를 동일 기준으로 적용하며 전각/약어 등을 자동 병합하지 않는다. nameKey/id/timeZone/status/version을 입력으로 받지 않는다.

필드 길이는 Unicode 코드포인트 기준으로 일치시킨다. native 입력의 UTF-16 길이 제한만으로 서버가 허용한 문자열을 더 짧게 차단하지 않도록 한다.

## API

| 메서드·경로 | 요청 | 성공 응답 |
| --- | --- | --- |
| GET /api/buildings | q?, limit?, cursor? | 200 `{items:[일반 DTO],nextCursor}` 운영 중만 |
| GET /api/buildings/:id | 없음 | 200 `{building:일반 DTO}` |
| GET /api/admin/buildings | q?,status?,limit?,cursor? | 200 `{items:[관리 DTO],nextCursor}` 기본status=ALL |
| GET /api/admin/buildings/:id | 없음 | 200 `{building:관리 DTO,reservationImpact:{state:'NOT_IMPLEMENTED'}}` |
| POST /api/admin/buildings | `{name,address?,locationGuide?}` | 201 `{building:관리 DTO}` ACTIVE/version1 생성 |
| PATCH /api/admin/buildings/:id | `{name,address,locationGuide,expectedVersion}` | 200 `{building:관리 DTO}` |
| POST /api/admin/buildings/:id/deactivate | `{expectedVersion,reason}` | 200 `{building:관리 DTO}` |
| POST /api/admin/buildings/:id/reactivate | `{expectedVersion,reason}` | 200 `{building:관리 DTO}` |
| GET /api/admin/buildings/:id/events | limit?,cursor? | 200 `{items:[{id,action,previousVersion,nextVersion,changedFields,reason,actor:{id,name},createdAt}],nextCursor}` |

상태 필터는 ACTIVE/INACTIVE/ALL만, q는 trim 후최대100자·일반 문자 부분 검색이다. SQL wildcard를 임의 실행하지 않는다. 목록은 createdAt/id 안정 내림차순·기본20/최대50·actor/읽기종류/필터에 묶인 서명 cursor다. events도 동일 순서·건물별 cursor다. unknown body/query와 잘못된 UUID는400이다. 생성 선택필드는 생략/null 가능하며 PATCH는 두 선택필드를 null 또는 문자열로 명시한다.

## 변경·경합·이력

expectedVersion은 양의 안전 정수다. version 검사를 no-op보다 먼저 수행하고 stale이면409다. 같은 기본정보는 no-op200/버전·이력0, 같은 목표상태 명령은409/이력0이다. 상태 전이 사유는 두 방향 모두 trim 후필수 최대500자다.

모든 쓰기는 User→MFA→본인 정렬Session→Building 잠금과 최종 actor/epoch/상태/역할/fresh 검사 후 원자 변경·이력 저장한다. 건물명 UNIQUE의 알려진 충돌은409, 동시 변경은 버전1승자다. Account authVersion/profileVersion·세션·MFA를 건물 변경으로 바꾸지 않는다.

events action은 CREATED/UPDATED/DEACTIVATED/REACTIVATED다. 변경 필드명/버전·상태 사유·처리자 ID/현재 이름·시각만 반환하고 이름/주소/위치 원문 전후 snapshot·actor 이메일·token/IP/UA는 복사하지 않는다. 생성 previousVersion은 null, nextVersion1, reason은 null이다. 일반 수정 reason은 null, 상태 전이 reason은 필수다. 이력은 append-only, Building 삭제 API/권한은 없다.

## 오류·미구현 경계

기존400/401/403/429 envelope,404 BUILDING_NOT_FOUND,409 BUILDING_NAME_CONFLICT/BUILDING_VERSION_CONFLICT/BUILDING_STATE_CONFLICT를 사용한다. 일반 endpoint에서 비활성/없는 대상은 동일404다. 일반 회원의 관리 endpoint는403이며 존재 조회보다 권한 검사가 먼저다. 조회 user/IP별15분100회, 쓰기 user/IP별15분20회, 기존 인증 예산 초기화0이다.

예약 영향은 미구현 상태를 명시하고 가짜 count0·영향없음을 반환하지 않는다. UI는 예약 기능 도입 후 제공된다고 안내하며 내부 기능 ID를 표시하지 않는다. 미래 예약용 서버 전용 상태 확인 경계는 transaction에서 Building 공유 잠금과 현재 ACTIVE 검사를 수행한다. F18은 실제 예약·층/공간을 생성하지 않으며 재활성화로 공간 상태를 일괄 변경하지 않는다.

## 화면·인계

일반 `/buildings`, 관리 `/admin/buildings`. 관리 상세는 기본정보·위치 안내·상태·이력 탭으로 구분하고 이력 탭 첫 선택에 조회, 버튼은 새로고침이다. 입력/명시 상태 확인·사유·409 재조회·응답 유실 불확실 상태를 처리하고 쓰기 자동 retry0이다. 계정/역할 전환 시 abort/generation·이전 관리 캐시 제거, 문의 창구/이메일 수정0이다.

root만 계약을 수정한다. backend→frontend→QA 직렬 인계, 각 소유 폴더만 쓰고 실제 회차는 qa/reports/F18/runs.md 원본으로 공유한다. 같은 검증 최초 포함3회·성공종료·추가4회이상 사용자 승인이다. 실제 PG/합성 인증 API·대역 UI·사용자 IntelliJ 수용을 구분한다.
