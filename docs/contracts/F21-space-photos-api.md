# F21 공간 사진 API·상태 계약

기준: 사용자 승인 [PLAN-029 v1.1](../plans/PLAN-029-F21-space-photos.md), D-83~84. root가 관리하고 backend→frontend→QA가 같은 계약으로 직렬 구현한다. 사진의 환경/암호화·journal/worker·시험 한도는 계획을 함께 따른다. 기존 [F20](F20-spaces-and-deletion-api.md)·[UI03](UI03-resources-api.md)의 권한/동시성/오류 계약을 유지한다.

## 1. 공통 범위

관리 prefix `M=/api/admin/buildings/:buildingId/floors/:floorId/spaces/:spaceId`, 일반 prefix `R=/api/buildings/:buildingId/floors/:floorId/spaces/:spaceId`다. 모든 path ID는 UUID이며 실제 부모/사진 소속을 함께 검사한다. unknown query/body/part·GET body는 거부한다.

일반은 기존 ACTIVE 회원+ACTIVE 건물/층/공간만 사진 목록/내용을 읽는다. 존재하지 않거나 비공개 대상은 같은404다. 운영자는 기존 MFA로 중지 자원도 읽고 사진을 삭제할 수 있다. 업로드/순서 변경은 ACTIVE 부모와 ACTIVE 공간을 요구한다. 쓰기는 fresh MFA·Origin/CSRF·F11/복구 제한을 적용한다. 인증/권한·쓰기 gate는 multipart parsing 전에 수행하고 카운터를 중복 예약하지 않는다. DEV03 dev 자원 rate 예외는 적용할 수 있으나 파일/처리 한도는 생략하지 않는다.

SpacePhoto DTO는 정확6필드 `{id,position,width,height,byteSize,contentUrl}`이다. position은0부터 연속하는 정수·최대4, 크기는양수/width·height≤2048/byteSize≤5,000,000이다. contentUrl은 같은 원점의 해당 M 또는 R prefix `/photos/:photoId/content` 상대 경로다. 외부/다른 부모 URL·원본 파일명·저장 키·해시·암호화 키/nonce·DB 전체는 반환하지 않는다. 목록은 position/id 순서·최대5개다.

## 2. 경로·입출력

| 요청 | 입력 | 성공 |
| --- | --- | --- |
| GET M/photos | body/query 없음 | 200 `{photos:Photo[],spaceVersion:양의정수}` |
| GET R/photos | body/query 없음 | 200 `{photos:Photo[]}` |
| GET M 또는 R/photos/:photoId/content | body/query 없음 | 200 검증된WebP 바이너리 |
| POST M/photos | multipart file1·expectedVersion1 | 201 `{photo:Photo,spaceVersion:양의정수}` |
| PUT M/photos/order | JSON `{expectedVersion,photoIds}` | 200 `{photos:Photo[],spaceVersion:양의정수}` |
| DELETE M/photos/:photoId | JSON `{expectedVersion}` | 200 `{spaceVersion:양의정수}` |

expectedVersion은 기존 Space.version이다. multipart에서는 정확한 양의 십진 정수 문자열만, JSON에서는 안전한 양의 정수만 허용한다. 파일 part 이름은 `file`이며 추가/누락/중복 필드를 거절한다. 확장자/JPEG·PNG·WebP MIME·시그니처/실제 이미지 형식을 검사한다. 한 파일5,000,000바이트·multipart6,000,000바이트·20,000,000픽셀·파일1/필드1/parts2·필드64바이트·요청30초/처리5초/처리동시2·대기열없음 한도를 계획대로 적용한다. 청크 요청도 크기/시간 제한을 우회하지 못한다.

v1.1의 기한은 요청 시작부터 30초, metadata를 포함한 이미지 변환 시작부터 5초에 결과 채택을 중단하고 취소를 요청하는 기준이다. 실행 중인 native 변환/FS가 즉시 강제 종료된다고 보장하지 않는다. HTTP 응답이 먼저 종료돼도 실제 작업이 정착할 때까지 슬롯과 입력 버퍼 소유권을 유지하며, 취소·만료된 작업은 후속 attach를 수행하지 않는다. 수신 단계 실패와 서비스 작업 시작 후의 정리를 구분해 정확히 한 번 반환한다.

POST는 현재 사진 뒤에 추가한다. PUT은 현재 전체 사진 ID의 정확한 permutation이며 중복/타 공간/누락/추가 ID를 거절한다. 같은 순서 no-op은 기존version/이력 유지다. 사진 mutation은 공간 version+1/UPDATED `['photos']`1개이며 private photoSet/실제 관계 최종 일치를 검증한다. stale는 count/사진 상태 충돌보다 먼저409 SPACE_VERSION_CONFLICT로 처리한다. 단건 사진이 없어졌거나 다른 대상이면404 PHOTO_NOT_FOUND다. 일반 읽기로 버전/시각을 갱신하지 않는다.

파일 변환·I/O 대기 뒤 attach/변경 transaction과 내용 반환 전에는 기존 규약의 현재 actor/기한/부모·사진 참조를 확인한다. 정상 암호화 파일·ATTACHED 참조가 일치해야 내용을 제공한다. GCM 태그 검증 전에 평문 일부를 보내지 않는다. content는 `Content-Type:image/webp`, `Cache-Control:no-store`, `X-Content-Type-Options:nosniff`, 고정 `Content-Disposition:inline; filename="photo.webp"`를 사용한다. 원본 URL/정적 파일 서빙·외부 리디렉트/공개 fallback은 없다.

## 3. 실패·재조회

기존 envelope `{error:{code,message},requestId}`·권한401/403·관계404·자원rate429/Retry-After는 그대로다. 전역 JSON32kb 제한은 변경하지 않는다.

| 코드 | HTTP | 의미 |
| --- | --- | --- |
| VALIDATION_FAILED | 400 | 잘못된 path/JSON/정수/unknown 필드·중복/다른 공간 permutation |
| PHOTO_INPUT_INVALID | 400 | 잘못된 multipart·파일 누락/추가·손상/디코딩·애니메이션/다중프레임·픽셀/처리기한 위반 |
| PHOTO_TYPE_UNSUPPORTED | 415 | 미지원 확장자/MIME/실제 형식·불일치/위장 파일 |
| PHOTO_TOO_LARGE | 413 | 파일/전체 multipart 바이트 한도 초과 |
| PHOTO_NOT_FOUND | 404 | 사진 없음/다른 대상·권한상 숨김 |
| PHOTO_LIMIT_REACHED | 409 | 현재5장 도달 |
| SPACE_VERSION_CONFLICT | 409 | 공간/사진이 확인 이후 변경됨 |
| SPACE_STATE_CONFLICT | 409 | 업로드/정렬 시 공간 중지 |
| PHOTO_PROCESSING_BUSY | 503 | 처리 슬롯2개 사용 중, Retry-After1초 |
| PHOTO_STORAGE_UNAVAILABLE | 503 | 사진 설정/파일/암호화 무결성/정리 기반 사용 불가 |

기존 BUILDING/FLOOR_STATE_CONFLICT409·해당NOT_FOUND404를 유지한다. 새 코드의 실제 HTTP/ErrorFilter 매핑을 검증하며 원본 예외/파일명/키를 출력하지 않는다. 클라이언트는 실패·응답 유실 뒤 mutation을 자동 재전송하지 않고 사진 목록/공간 단건을 명시 재조회한다. content 오류를 빈 사진/성공으로 표시하지 않는다.

## 4. journal/부모 삭제의 외부 관측

사진 DB 참조 삭제는 즉시 API 접근을 막고, 암호화 파일은 독립 journal의 DELETE_PENDING으로 정리한다. 성공 후 파일과 journal을 정리하며 실패는 최초 포함5회의 유한 정책 뒤 DELETE_FAILED로 남겨 안전 로그/CLI로 조회·재처리한다. 원본 키/파일 내용을 UI에 내리지 않는다. 부모 cascade 뒤에도 journal은 살아 있어야 하며 실패를 숨긴 즉시 물리 삭제 완료 문구를 쓰지 않는다.

지연된 생성 직후 종료된 프로세스가 남긴 파일은 기존 worker의 제한된 고아 점검으로 후속 주기/재시작 때 회수한다. 검증된 private root의 정확한 UUID 파일·안전한 파일 속성과 journal/사진 참조 부재를 모두 확인한 후보만 다룬다. 다른 파일·경로는 보존하며 점검 실패를 정리 완료로 표시하지 않는다.

건물/층/공간 deletion-preview impact는 정확9필드로 확장한다: `{buildings,floors,spaces,spaceAmenityLinks,spacePhotos,buildingEvents,floorEvents,spaceEvents,hasRelatedData}`. 앞8개는0 이상의 안전 정수, 마지막은boolean이다. hasRelatedData는 대상 자신1개를 제외한 관계 건수 합이양수인지 판정한다. 기존 target4·token/5분·reason·204 삭제 응답은 유지한다.

resourceManifest에는 사진 ID/관계/순서/객체 참조·최소 메타데이터를 포함한다. 사진 변경은 삭제/activation의 정확 snapshot을 stale로 만들며 같은 수의 다른 사진 교체도 감지한다. journal 재시도/worker timestamp는 포함하지 않는다. activation impact4필드와 응답은 유지한다. 부모 삭제의 회원/공통 설비/다른 공간 보존·현재 순서/lock·재검사 규칙은 유지한다.

## 5. 역할 간 인계·검증

backend는 실제 이미지/암호화·test/dev 보존 migration·소유 파일 root·정리/경합·API 증거와 명령/누적 회차를 인계한다. frontend는 위 exact DTO/공간 version·blob URL 수명·본문/권한 변경 폐기를 지키고, 삭제 impact9/사진수·정리 안내를 갱신한다. QA는 합성 사진/실test파일과 개발 근거를 재사용하며 기존 API/인증 전체를 반복하지 않는다. 같은 scope 최초 포함3·4차 별도 승인은 [PLAN-029 §7](../plans/PLAN-029-F21-space-photos.md#7-검증-scope완료-기준)을 따른다.
