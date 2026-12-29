# UI03 건물·층·공간 상태와 조회·삭제 확장 계약

기준: [PLAN-026 v1.0](../plans/PLAN-026-UI03-resource-details-and-state-policy.md), 2026-11-26 사용자 **“승인 합니다.”** 전체 승인. root만 수정하고 backend→frontend→QA가 직렬 인계한다. [F18](F18-buildings-api.md)/[F19](F19-floors-api.md)/[F20](F20-spaces-and-deletion-api.md)의 기존 계약은 아래 변경과 함께 적용한다.

## 1. 공통 권한·DTO

일반 회원은 ACTIVE 건물/층/공간만 목록·단건 조회한다. 관리자는 기존 운영자 MFA·복구/F11 제한을 따른다. 쓰기와 일괄 preview/confirm은 fresh MFA·Origin/CSRF·기존 building 요청 예산을 사용하며 조회가 idle/절대기한·버전을 연장하지 않는다. DEV_SESSION/RECENT·Google+MFA·API3100/웹5173·QA3001/5174는 그대로다.

일반 Floor=`{id,buildingId,name,sortOrder}`. ManagedFloor는 여기에 `{status,version,createdAt,updatedAt}`를 추가한다. status는ACTIVE/INACTIVE, version은양의 정수, 날짜는UTC ISO다. 기존 Space/ManagedSpace·Building DTO는 유지한다. 감사 source/actor·migrationKey/operationId·내부 필드/DB 전체는 노출하지 않는다.

unknown query/body·잘못된 UUID/필드·GET body는400 VALIDATION_FAILED. 일반 비활성/없는 부모·대상은 같은404 BUILDING_NOT_FOUND/FLOOR_NOT_FOUND/SPACE_NOT_FOUND다. 먼저 auth/권한을 검사하고 path의 building/floor/space 관계를 함께 묶어 검사한다. 기존401/403/429/503과새409 FLOOR_STATE_CONFLICT/ACTIVATION_PREVIEW_STALE를 사용한다.

## 2. 층 조회·직접 상태 변경

| 요청 | 입력 | 성공 |
| --- | --- | --- |
| GET /api/buildings/:buildingId/floors/:floorId | query/body 없음 | 200 `{floor:Floor}` |
| GET /api/admin/buildings/:buildingId/floors/:floorId | query/body 없음 | 200 `{floor:ManagedFloor}` |
| POST /api/admin/buildings/:buildingId/floors/:floorId/deactivate | `{expectedVersion,reason}` | 200 `{floor:ManagedFloor}` |
| POST 위 경로/reactivate | 같은 body | 200 `{floor:ManagedFloor}` |

기존 Floor list·등록/수정 경로는 유지한다. 관리 list는ACTIVE/INACTIVE 모두, 일반은ACTIVE만 조회한다. 기존 limit/cursor·sortOrder/createdAt/id 오름차순과건물별 이름 정책은 유지한다. 임의 상태 필터·이동/버전 주입은 추가하지 않는다.

reason은기존 정책의 trim·1~500 코드포인트, expectedVersion은양의 정수다. stale를 먼저 검사하고 현재 목표 상태와 같은 직접 명령은409다. 층 생성·일반 수정·직접 상태 변경은ACTIVE 건물을 요구한다. Space 생성/수정/상태 변경은ACTIVE 건물+층을 요구하며 층 중지 충돌은FLOOR_STATE_CONFLICT다. 관리 읽기는상위 중지 상태에서도 가능하다.

## 3. 중지 전파·상위 단독 활성화

- 기존 건물 deactivate는건물을INACTIVE로 바꾸고 해당 ACTIVE 층/공간도모두INACTIVE로 바꾼다. 응답은기존 `{building}`를 유지한다.
- 층 deactivate는해당 층과ACTIVE 하위 공간을모두INACTIVE로 바꾼다. 이미INACTIVE인 하위는버전/updatedAt/이력 불변이다.
- 건물 reactivate는건물만, 층 reactivate는층만ACTIVE로 바꾼다. 하위의 상태를 자동 복원하지 않는다. 층 활성화는ACTIVE 건물, 공간 활성화는두 ACTIVE 부모를 요구한다.
- 실제 변경된각 resource는version+1/이력1, 요청actor와상위 원인/operationId를추적한다. 상위가아닌 resource를 바꾸는개별/일괄 명령이그 상위 version을증가시키지 않는다. 전체전파/이력은한 transaction에서모두성공하거나rollback한다.
- User→MFA→정렬Session→Building→정렬Floor→정렬Space 순서와같은부모잠금규약을사용한다. 잠금/UNIQUE 대기뒤와commit전현재auth/기한을재검사한다. DB deferred 불변식은ACTIVE Floor→ACTIVE Building, ACTIVE Space→두 ACTIVE 부모다.

운영중지는데이터보존이며예약자동삭제/취소가아니다. 이후예약기능은이부모상태규약을연결한다.

## 4. 별도 전체 하위 일괄 활성화

| 요청 | 입력 | 성공 |
| --- | --- | --- |
| POST /api/admin/buildings/:buildingId/descendants/activation-preview | `{reason}` | 200 `{target,impact,reason,confirmationToken,expiresAt}` |
| POST /api/admin/buildings/:buildingId/floors/:floorId/descendants/activation-preview | 같은 body | 같은 구조 |
| POST 위 건물/층 descendants/activate | `{confirmationToken,reason}` | 200 `{affected:{floors,spaces}}` |

target은기존4필드 `{kind:'BUILDING'\|'FLOOR',id,name,version}`다. impact는정확4필드 `{floorsToActivate,spacesToActivate,floorsAlreadyActive,spacesAlreadyActive}`이며0이상의안전정수다. **하위만 집계**하므로층 target의floors 두 count는0이다. preview.reason은정규화된사유다.

범위는항상전체하위다. ACTIVE 건물에서는모든소속 Floor+Space, ACTIVE 층에서는모든소속 Space다. 개별로중지했던대상도포함하므로UI에서경고/사유/건수를명시한뒤확정한다. subset ID배열·상태값은body에받지않는다. 부모가중지이면BUILDING_STATE_CONFLICT/FLOOR_STATE_CONFLICT409다. 이미ACTIVE인행은변경하지않고, 변경예정0이면0건안내/실제최종명령도no-op200·이력0을유지한다.

preview는resource상태를바꾸지않는다. 기존HMAC에삭제와다른purpose/action scope로actor/세션·부모·정확한하위ID/status/version/이력/연결snapshot·정규화reason hash·5분만료를묶는다. confirm은같은reason을보내고잠금후권한/기한·signature·snapshot/사유를재검사한다. 다른actor/세션/target/action·변조는400, 만료/영향변경은409 ACTIVATION_PREVIEW_STALE로변경0/새preview·재확인이다. 같은건수교체도검출한다. token은frontend메모리만사용한다.

전체변경/이력은원자적이며부분성공·자동재전송은없다. 응답affected는실제상태를바꾼행수다. 직접상위활성화버튼과이일괄명령은분리한다.

## 5. SPACE 삭제 확장

| 요청 | 입력 | 성공 |
| --- | --- | --- |
| GET /api/admin/buildings/:buildingId/floors/:floorId/spaces/:spaceId/deletion-preview | query/body 없음 | 기존 `{target,impact,confirmationToken,expiresAt}` |
| DELETE /api/admin/buildings/:buildingId/floors/:floorId/spaces/:spaceId | `{confirmationToken}` | 204,본문 없음 |

기존삭제target4필드의kind에SPACE를추가한다. impact8필드는그대로이며SPACE는buildings0/floors0/spaces1/buildingEvents0/floorEvents0·해당SpaceEvent/SpaceAmenity건수다. hasRelatedData는대상1건을제외한합으로판정한다. 독립User/Amenity·부모Floor/Building·다른공간은보존한다. runtime Space DELETE만추가하고Event직접임의변조는금지한다.

ACTIVE/INACTIVE 부모/공간모두관리삭제가능하며fresh/Origin/CSRF·5분정확snapshot·path관계·경고/취소/최종DELETE1/204·재사용404·rollback은F20과동일하다. Floor.status/시스템이력/일괄변경도기존BUILDING/FLOOR/SPACE manifest에포함한다. 삭제와활성화확인token을서로재사용할수없다. 미래예약/파일/Slack/백업삭제완료를위장하지않는다.

## 6. 시스템 이력·현재 화면 연결

legacy정합화는Floor새속성의부모기준초기화(기존version/time유지·INITIALIZED근거)와INACTIVE 건물아래기존ACTIVE Space만실제INACTIVE+1/시스템이력1이다. USER actor필수·SYSTEM_MIGRATION actorNULL/migration근거필수로구분하고runtime은시스템출처컬럼을쓰지못하게한다. 기존이력값·auth/MFA·독립데이터를보존하며가짜사용자/CREATED재작성은없다. 이내부감사필드는이번UI/API에노출하지않는다.

관리상세4탭/basic세부카드·층아코디언상세·일반/관리공간공통새로고침을사용한다. 새로고침은한generation의부모/층목록·선택층단건·공간첫페이지로유효선택을유지하며페이지밖선택도복원한다. 일부조회실패를전체성공으로표시하지않고없는/비공개층은선택/공간을비운다. 부모/계정변경·취소·유실·409에서이전폼/cursor/token을재사용하지않는다. 일괄은별도inline사유→영향→확정으로제공하고공간삭제만기존native dialog를확장한다.

실제검증scope/회차는실행전에정의하고 `qa/reports/UI03/runs.md`에통합한다. 기존F20/DEV02통과를재사용하되새상태/대상/refresh경계는추가검증한다. 동일scope최초실패포함3회·자동retry0·4회이상별도사용자승인,시각scope는사전에기능과분리한다. source/서비스/metadata소유권·사용자중지gate·dev삭제0/Gitpush별도승인은계획을따른다.
