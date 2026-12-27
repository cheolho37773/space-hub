# PLAN-029 — F21 공간 사진

버전 **v1.1 승인** · 작성일 **2026-11-27** · 승인일 **2026-11-30** · 작성자 orchestrator · 상태 **IN_PROGRESS**

승인 기록: 2026-11-27 직전 PLAN-029 v1.0 전체 요청에 사용자 **“승인 합니다.”**를 수신했다. v1.0 전체 범위의 backend→frontend→QA 직렬 구현을 승인받았다. 아래 미승인 표현은 작성 당시 이력이다. v0.1 조사 초안을 정책 답변과 읽기 전용 backend 검토로 상세화했다. [계획 Workflow](../../workflows/plan-feature.md) → 명시 승인 → [구현](../../workflows/implement-feature.md) → [QA](../../workflows/qa-feature.md)를 따른다.

## 1. 목표·범위·확정 정책

[체크리스트](../11-implementation-checklist.md)의 다음 기능 F21이다. 운영자가 공간 사진을 업로드·순서 변경·삭제하고, 승인 회원이 운영 중인 건물/층/공간 상세에서 사진을 조회한다. 기존 F20 기본 관리/삭제의 구현·자동 QA를 재사용하되 남아 있는 전체 사용자 수용은 임의 완료하지 않는다. UI03 v1.4 공개 위치 안내는 사용자 확인 완료, UI04 등 별도 확인 범위와 구분한다.

| 항목 | 기준 |
| --- | --- |
| 저장 | 사용자 확정 D-83: 로컬 비공개 폴더, 개발계 Docker 영속 볼륨. 웹 public/직접 공개 URL 금지 |
| 개수·용량·형식 | 사용자 확정 D-84: 공간당5장, 파일당5MB, JPEG/PNG/WebP. 이 계획에서5MB를5,000,000바이트로 고정 |
| 첫 사진·순서 | 제안: 등록 순서로 끝에 추가, 첫 사진이 대표. 전체 사진 ID 순서를 명시 저장하고 위/아래 이동 UI 제공 |
| 수정 권한 | 기존 전체 운영자·MFA/fresh·Origin/CSRF. 업로드/순서 변경은 ACTIVE 건물+층+공간, 사진 삭제는 중지 대상도 허용 |
| 조회 권한 | 기존 로그인/ACTIVE 회원과 부모·공간 상태 검사. 관리자는 중지 자원도 조회 가능. F11/복구·정지 등 기존 제한 유지 |
| 외부 전송 | 외부 사진 URL 가져오기·외부 저장소·Slack 전송 없음 |

현재 사진 모델/저장소/API는 없다. 이번에는 사진과 기존 부모 삭제의 연동까지 포함한다. 사진 편집·크롭 UI/태그/설명, 일괄 업로드·무제한 병렬·별도 썸네일 파일, 외부 공유/다운로드 링크, 예약/휴무·전체 Docker 배포·보존 기간 확정은 제외한다. 기존 계정/공간 데이터 초기화나 실제 업무 사진·자원 삭제를 수행하지 않는다.

## 2. 이미지·저장·설정

### 입력과 안전한 변환

- 한 요청에 파일1개와 expectedVersion1필드만 받는다. 알 수 없는 필드/추가 파일은 거절한다. 인증·MFA·Origin/CSRF·자원 쓰기 gate를 **multipart 파싱 전에 Guard에서** 실행하고 이후 controller에서 중복 rate 예약하지 않는다.
- 파일5,000,000바이트, multipart 전체6,000,000바이트, 필드64바이트/1개·파일1개·parts2, 요청30초/이미지 처리5초, 디코딩20,000,000픽셀을 상한으로 제안한다. Content-Length만 믿지 않고 청크 요청과 초과 입력도 실제 제한한다. 동시 이미지 처리2개·대기열 없음으로 제한해 초과 시503/Retry-After를 반환한다. DEV03 자원 rate 해제와 별개로 이 자원/형식 한도는 항상 적용한다.
- 확장자/MIME/시그니처와 실제 디코더 형식을 함께 검사한다. JPEG/PNG/WebP만 허용하고 SVG/GIF/애니메이션·다중 프레임·손상/위장 파일은 거절한다. sharp로 방향을 정규화하고 최대2048×2048 안에 비율 유지·확대 없이 WebP quality80으로 재인코딩한다. 메타데이터 유지 API를 호출하지 않고 EXIF/GPS/XMP 등 제거를 실제 결과로 검증한다. 결과도5MB 이하로 제한한다.
- 원본 파일/원본 파일명/메타데이터·평문 변환 이미지를 디스크나 로그에 저장하지 않는다. 업로드/변환은 제한된 메모리에서 처리한다. 새 runtime 의존성 후보는 공식 문서 기준 sharp0.35.5이며 승인 후 backend 내 정확 버전/잠금만 갱신한다. 현재 Nest multipart 기능을 재사용하고 다른 패키지는 필요성이 확인될 때 범위/이유를 기록한다.

### 비공개 저장·암호화

서버가 생성한 UUID 객체 키만 사용하고 사용자 경로/파일명은 받지 않는다. root는 환경별 `backend/.private/photos/dev`와 `test`로 분리해0700, 암호화 파일0600·Git/Docker 제외를 적용한다. 경로 정규화/realpath·일반 파일/비symlink·배타 생성·디렉터리 탈출 차단을 검증한다. 임의 경로나 기존 파일을 덮어쓰지 않는다.

변환 결과는 AES-256-GCM으로 암호화한다. 객체마다 새 nonce를 사용하고 keyId+target+objectId를 AAD에 결합한다. 조회는 **전체 인증 태그 검증을 마친 버퍼**만 반환하며 복호화 스트림의 일부 평문을 먼저 전송하지 않는다. 새 키는 MFA/Google/인증 키와 재사용하지 않는다.

`backend/.env.photos.dev`/`.env.photos.test`에 PHOTO_TARGET·PHOTO_ROOT·PHOTO_KEY_ID·PHOTO_ENCRYPTION_KEY를 둔다. 승인 후 backend 소유 준비 도구가 기존 파일을 덮지 않고0600/비추적 설정과 환경별 난수 키·비공개 root를 생성/검증한다. 예시는 변수/자리표시자만, 실제 값/키를 출력하지 않는다. 키 교체/기존 사진 재암호화는 자동 수행하지 않는다.

실제 main/start/watch/debug 경로는 사진 설정을 엄격 로딩·검증한다. 누락·오타·상속 충돌·다른 환경/root/키 재사용은 시작 거절한다. 기존 합성 AppModule fixture는 optional photoConfig의 부작용 없는 disabled DI 기본값을 사용할 수 있으나 **실제 main은 반드시 검증된 설정을 명시 주입**한다. disabled 상태의 사진 경로는503이며 가짜 성공/공개 fallback을 제공하지 않는다. 기존 일반 fixture를 사진 키/디스크 의존으로 대량 수정하지 않는다.

개발계는 향후 컨테이너 내부 비공개 root를 영속 볼륨에 마운트하도록 문서화한다. 이번 범위에서 전체 Compose 배포/공개 포트/TLS를 구성하지 않는다. 사진과 암호화 키의 백업·복원 조합/재삭제 경계는 안내하되 미정 보존 기간·스케줄을 임의 확정하지 않는다.

## 3. DB·이력·물리 파일 수명

### 사진과 기존 공간 버전

SpacePhoto에는 id/spaceId/storageObjectId/position/width/height/byteSize/createdAt을 저장한다. storageObjectId는 unique, position은0~4·공간별 유일 순서이며 재정렬 교환을 위해 지연 UNIQUE를 적용한다. 사진은 Space에 cascade 종속되고 별도 원본 이름/업로더 개인정보 snapshot을 보관하지 않는다.

Space에 내부 `photoSet`(기본 빈 문자열, 최대184자)을 추가한다. 순서대로 정렬된 최대5개 UUID 목록을 저장하고, 기존 amenitySet처럼 deferred 제약으로 실제 사진 ID/순서/소속·개수와 최종 일치를 검증한다. 부모가 삭제돼 없으면 검사를 건너뛴다. private photoSet은 DTO에 노출하지 않는다.

사진도 공간 변경에 포함한다. 기존 protect_space의 변경 tuple에 photoSet을 추가하고 runtime에는 UPDATE(photoSet)만 추가 허용하며 version 직접 쓰기는 계속 거부한다. 사진 추가/순서/삭제1회는 관계+photoSet1회 갱신→기존 Space.version+1·SpaceEvent UPDATED/changedFields=['photos']1개다. 같은 순서 no-op은 version/이력0이다. 기존 SpaceEvent shape의 UPDATED 허용 필드를 photos까지 확장하고 CREATED 필드/기존 이력은 보존한다. 독립 photoVersion/사진 이력 모델을 중복 생성하지 않는다.

### 파일 journal·재시작/실패

DB와 파일시스템이 하나의 transaction이라고 가정하지 않는다. 독립 PhotoStorageObject journal에 객체 키/암호화 keyId·최소 무결성 메타데이터·상태·기한·시도 횟수/안전 오류 코드를 저장한다. 부모/사진 삭제로 journal 자체를 cascade 삭제하지 않는다.

1. 정상 gate 후 짧은 DB transaction에서 STAGED journal과5분 lease를 만든다. journal 없이는 파일을 생성하지 않는다.
2. 변환/암호화 후 파일 writer가 해당 journal row를 잠근 짧은 별도 transaction에서 lease/상태를 재확인하고 배타 임시 파일→원자적 확정 경로 전환을 완료한다. 이 단계에서 부모 lock을 얻지 않는다. worker도 같은 row lock을 사용해 TTL 뒤 worker가 지운 다음 writer가 파일을 남기는 경합을 막는다.
3. 정규 User→MFA→정렬Session→Building→Floor→Space→journal 잠금 순서의 attach transaction에서 **현재** 권한/기한·ACTIVE 부모/공간·expectedVersion·현재5장 미만·확정 파일/lease를 재검사한다. SpacePhoto/ordered photoSet/이력과 ATTACHED 전이를 함께 commit한다. 실패 시 사진은 공개하지 않고 남은 STAGED를 정리 대상으로 둔다.
4. 사진 개별/부모 cascade 삭제의 DB trigger는 OLD.storageObjectId만으로 journal을 DELETE_PENDING으로 전환한다. trigger는 부모가 이미 없을 수 있음을 전제로 하고 원본 키/사진을 로그로 복사하지 않는다.
5. worker는 SKIP LOCKED·lease로 만료 STAGED/DELETE_PENDING을 선점한다. 임시/확정 암호화 파일 모두 삭제하고 없으면 성공으로 처리한다. 참조/상태를 재확인하며 ATTACHED 파일은 삭제하지 않는다. 정리는 최초 포함 최대5회(즉시/10초/60초/5분/30분) 후 DELETE_FAILED로 멈추고 안전 오류/건수로 운영자에게 알린다. 인증된 backend CLI의 상태 조회/실패 재처리 절차를 제공하며 무한 재시도하지 않는다. 이는 기능에 명시한 작업 재시도 정책이며 QA 동일 검증3회 한도와 별개다.

물리 파일 정리는 정상 삭제 뒤 즉시 시도하고 실패 시 영속 대기한다. 논리 삭제와 파일 정리 완료를 구분해 UI/안내에 설명한다. 원문 사진은 논리 삭제와 동시에 API 접근 불가다. journal은 필요한 정리 근거만 남기고 성공 뒤 제거한다. worker 시작/정지·중복 프로세스·DB 또는 파일 오류/프로세스 재시작을 검증한다. 원본 사진/키 분실 시 자동 재생성이나 성공 위장은 하지 않는다.

### 기존 부모 삭제/미리보기

resourceManifest에 안정적으로 정렬된 SpacePhoto ID/소속/순서/객체 참조·사진 메타데이터를 포함한다. 사진 변경은 기존 삭제/일괄 활성화의 정확 snapshot도 stale로 만든다. journal 재시도 시각/운영 상태는 manifest에서 제외해 물리 정리 작업만으로 미리보기가 만료되지 않게 한다.

삭제 impact에 **spacePhotos**1필드를 추가해 총9필드를 사용한다. 기존 건물/층/공간·설비/이력 수와 hasRelatedData 기준은 유지하고 사진 수를 합산한다. 서버/프론트 strict decoder·경고/합성 fixture·현재8필드 설명을 같이 갱신한다. 사진 변경 뒤 옛 확인 token 거절, 사진/부모 삭제 경합·독립 회원/설비/다른 공간 보존을 검사한다. 외부 파일 정리가 지연될 수 있음을 설명하고 즉시 영구 삭제 완료로 위장하지 않는다.

새 Prisma migration과 최소 runtime column/trigger 권한만 추가한다. 기존 migration 수정/reset/db push 금지다. test에서 실제 이미지·파일 root·legacy 공간 보존·권한을 먼저 검증한 뒤 dev 보존 migration을 적용한다. dev에는 사진 업로드/seed/실제 자원 삭제를 agent가 수행하지 않는다.

## 4. 고정할 API 계약

공통 prefix는 `/api/admin/buildings/:buildingId/floors/:floorId/spaces/:spaceId`, 일반은 admin만 뺀 같은 관계 경로다. ID와 사진 소속을 함께 검사한다. 관리자 쓰기는 기존 fresh/Origin/CSRF·F11/복구 제한을 적용하고, 읽기는 기존 자원 read 정책·no-store를 따른다.

Photo DTO는 `{id,position,width,height,byteSize,contentUrl}`다. contentUrl은 같은 원점의 해당 권한 경로 content API이며 저장 키/원본 파일명/암호화 정보는 반환하지 않는다. 관리자 목록은 `{photos,spaceVersion}`, 일반 목록은 `{photos}`다. 일반 DTO에 내부 버전/관리 필드를 늘리지 않는다.

| 요청 | 입력 | 결과 |
| --- | --- | --- |
| GET /photos (일반/관리) | body/query 없음 | 위 목록200·순서 position/id |
| GET /photos/:photoId/content (일반/관리) | body/query 없음 | 검증된 WebP200, no-store/nosniff/고정 inline disposition. raw 파일 경로 금지 |
| POST /photos (관리) | multipart file1+expectedVersion 엄격 양의 정수 문자열 | 201 `{photo,spaceVersion}`. 항상 끝에 추가 |
| PUT /photos/order (관리) | `{expectedVersion,photoIds}` 전체 현재 ID의 정확 permutation | 200 `{photos,spaceVersion}`, 같은 순서 no-op |
| DELETE /photos/:photoId (관리) | `{expectedVersion}` | 200 `{spaceVersion}`. 논리 삭제 확정 후 파일 정리 분리 |

사진 쓰기는 서버에서 현재 count/version을 다시 검사한다. 업로드/순서/삭제 결과 후 frontend가 공간 단건을 다시 조회해 버전을 맞춘다. 응답 유실은 목록/버전 명시 재조회로 판정하고 POST/DELETE를 자동 재전송하지 않는다. 사진 삭제 전 사진/대상을 확인하는 취소/확정 UI를 제공한다.

오류는 기존 공통 envelope/요청 ID를 유지한다. 기존401/403/404/429·SPACE_VERSION_CONFLICT/부모 상태409 외 새 PHOTO_NOT_FOUND404, PHOTO_LIMIT_REACHED409, PHOTO_INPUT_INVALID400, PHOTO_TYPE_UNSUPPORTED415, PHOTO_TOO_LARGE413, PHOTO_PROCESSING_BUSY503, PHOTO_STORAGE_UNAVAILABLE503을 공통 ErrorFilter까지 등록한다. 버전 충돌을 먼저 검사하며 정보 부족/저장소 손상을 빈 사진/성공으로 숨기지 않는다. 미등록/미지원 HTTP의 정확 매핑은 계약 문서에서 고정한다. 기존 auth나 JSON32kb 전역 한도를 파일 업로드 때문에 느슨하게 바꾸지 않는다.

승인 후 root가 `docs/contracts/F21-space-photos-api.md`에 위 정확 필드/경계를 정리하고 담당자들이 같은 계약으로 직렬 구현한다. 모호한 경로나 추가 응답을 임의 도입하지 않는다.

## 5. UI·권한 변경·오류

공간의 연결형 상세 내부에 사진 영역을 추가한다. 일반은 첫 사진/작은 순서 목록과 선택 미리보기, 없음/조회 실패를 구분한다. 운영자에게는 접을 수 있는 사진 관리 영역·단일 파일 선택/로컬 미리보기·명시 업로드/취소·순서 위아래/저장·사진 삭제 확인을 제공한다. 파일 선택만으로 업로드하지 않는다. 원본 파일명은 로컬 선택 표시 외 서버/로그에 저장하지 않는다.

각 이미지도 credentials 포함 API 조회로 받아서 관리하는 blob URL만 사용하고 계정/부모/공간 변경·해제 때 요청 취소/URL revoke·이전 사진/파일 선택/확인 상태를 폐기한다. 토큰/이미지를 localStorage/서비스워커/정적 캐시에 남기지 않는다. 바쁜 상태·5장 도달·부모 중지·만료·오류·stale를 구분하며 자동 재전송하지 않는다. 기존 공간 버튼/수정폼·단일 펼침·Light/Dark/44px/focus·모바일 줄바꿈을 유지한다. 새 갤러리 라이브러리·사진 편집 모달/다중 업로드는 없다.

부모 삭제 경고에는 사진 수와 물리 파일 정리 가능 지연을 추가한다. 삭제 후 파일 정리 실패는 backend의 안전 상태 로그/CLI 절차로 확인하며 원문 키/사진을 노출하는 새 전역 관리 화면은 만들지 않는다.

## 6. 역할·작업 순서·외부 준비

예상 backend15~22/frontend6~9/QA4~6/공통 문서5~6개다(Prisma 생성물 별도). DB/API/파일 수명에 걸치므로 병렬 분할하지 않고 하나의 계약 아래 **backend→frontend→독립 QA 직렬**로 실행한다. 같은 파일의 활성 작성자1명·폴더 밖 쓰기 금지를 유지한다.

| 역할 | 실제 배정·소유 범위 |
| --- | --- |
| root | 현재 세션, docs/계약·승인·결정·수동 안내/판정/공통 Workflow·정성 분석 |
| backend 구현 | 승인 후 기존 담당자 가능 시 재사용, GPT-6.1 Sol high·backend/**만 |
| frontend 구현 | 기존 frontend_ui03_gap 재사용 가능 시 GPT-6.1 Sol medium·frontend/**만 |
| 독립 QA | 기존 qa_ui03_gap 재사용 가능 시 Sol high·qa/**만 |
| 사전 읽기 검토 | backend_f21_plan_review Sol high. 파일/실행/DB/env 변경 없이11개 설계 주의사항만 전달, 구현 권한 없음 |

1. 명시 승인 후 root가 계약/실제 역할·파일 소유자를 고정한다. backend는 사용자3100/9229의 실제 PID/cwd부터 조회·판정한다. 실행 중이면 사용자 중지를 요청하고 답변+포트 해제를 회수한 **다음 호출**에서 source/watch 영향 변경을 시작한다. 타 프로젝트3000/5174나 사용자 프로세스는 종료하지 않는다.
2. backend가 선택 설정/이미지/암호화·journal/DB·API를 구현하고 실제 test15433 보존 migration·소유 test root에서 검사한다. 설치는 backend cwd의 `pnpm add --save-exact sharp@0.35.5`를 기준으로 실제 pnpm/패키지를 먼저 확인한다. native 빌드 허용이 필요한 경우 sharp만 최소 추가하고 승인 범위를 다른 install script로 넓히지 않는다.
3. 실제 scripts/package를 확인한 `node scripts/db.mjs generate test`·`pnpm build`·새 F21 선택 검사를 사용한다. test migration/이미지·파일 수명·HTTP fixture 도구는 backend/scripts와 tests 안에서 재사용/국소 추가하고 실제 명령·회차를 인계한다. test PASS 뒤 dev는 승인된 사진 설정 준비·보존 migration만 수행한다. 기존 env/비밀/키를 재생성하거나 출력하지 않는다.
4. backend source/dist·API/fixture/권한·제한검사와 UI contract를 동결한 뒤 frontend가 구현·type/build/의미 있는 파일 상태 검사·소유 QA 웹을 준비한다. 마지막에 QA가 개발 근거를 재사용해 남은 실PG/파일/이미지/UI 경계만 추가한다.
5. 각 소유자는 본인 테스트 API3001·웹5175만 준비/정리하고 사용자3100/5173/9229·타5174는 조작하지 않는다. known loopback 권한 경로·별도 gate 조회/판정을 사용한다. QA는 서비스 관리/폴더 밖 쓰기를 우회하지 않는다.
6. root가 최종 계약/체크리스트·수동 안내·결과/개선 기록을 통합한다. IntelliJ에서 사용자가 직접 준비한 테스트 사진으로 업로드/조회·순서/삭제·일반/중지 상태를 확인한 뒤 기능 완료를 판정한다.

실제 개발계 Docker 볼륨 생성/배포·외부 저장소 자격 정보는 필요 없다. photo root/키 준비·기존 dev 파일 보존은 backend의 승인된 도구로 수행한다. scripts/DB/웹의 모든 캐시·로그/생성물은 역할 경계 안이며 원본 사진·키·실사용자 자료를 증거에 넣지 않는다.

## 7. 검증 scope·완료 기준

| AC | 필수 검증 |
| --- | --- |
| F21-01 | 새 test/dev migration·기존 공간/회원/인증·기존 이력/권한 보존, runtime version/경로/삭제 직접 위조 차단 |
| F21-02 | JPEG/PNG/WebP 실제 decode→WebP·방향·EXIF/GPS 제거, 5MB/20MP/프레임/parts/청크·위장·손상·동시처리/시간 한도 |
| F21-03 | 인증 전 parse0·부모/소속/회원/운영자/MFA/OriginCSRF·대기 후 현재 권한/기한·일반 비활성404·이미지 no-store/tag 검증 실패 평문0 |
| F21-04 | 최대5장 동시 업로드·순서교환/정확 permutation·stale/동일순서no-op·version/이력1·실패 rollback |
| F21-05 | STAGED 생성전 파일0·writer/TTL/worker lock·중복worker·DB/FS 실패/재시작·5회후중단/실패 CLI·고아/물리정리·다른root 파일 보존 |
| F21-06 | 개별/건물/층/공간 cascade·impact9/사진수·같은수사진교체도 stale·정리job은snapshot영향0·다른공간/회원/설비 보존 |
| F21-07 | 실제 파일 선택은 명시 업로드만, 순서/취소/삭제확인·5장/오류/stale/응답유실 자동쓰기0·계정/공간전환 이전 blob/URL 폐기 |
| F21-08 | 관리/일반 이미지 접근·Light/Dark/360/1440·native file-picker 경계 구분·대표 최대4PNG/합성사진·비밀0 |
| F21-09 | IntelliJ 실제 테스트 이미지 업로드/표시·정렬/삭제·일반/운영중지 비공개 및 파일 정리 결과 사용자 수용 |

처음부터 scope를 **설정/이미지·암호화**, **DB migration/사진 버전·권한**, **API 접근/업로드·동시성**, **파일 journal/부모 삭제·재시작**, **UI 파일상태/권한전환**, **대표 시각**으로 나눈다. 개발자/QA/주 세션이 동일 항목을 실행하면 누적을 공유한다. 신규 F21 범위이며 기존 기능의 미해결 검증을 이름만 바꿔 초기화하지 않는다.

원본은 QA 단일 작성자의 `qa/reports/F21/runs.md`다. 최초 실패 포함 같은 scope3회·자동retry0·PASS 즉시 종료·4회 이상은 결과/원인·수정/다음 조치/추가 횟수를 제시해 별도 승인받는다. 테스트 DB/소유 임시 root의 합성 파일만 생성/삭제하고 actual dev 사진이나 실계정 파일은 건드리지 않는다. worker의 명시 재시도 시나리오 내부5회와 실패한 QA 실행 재시도 횟수는 구분한다.

현재 아직 실행한 검증은 없다. 준비/모의/실PG·실디스크·합성 UI/실 IntelliJ를 구분하고 실패/미실행을 성공 처리하지 않는다. 기존 전체 auth/Google/CSRF/UI03·UI04 suite는 반복하지 않는다.

## 8. 위험·복구·사용량·승인 요청

주요 위험은 비공개 사진 누출·디코딩 자원 고갈·DB와 파일의 불일치·부모 삭제 뒤 파일 잔류·키 분실이다. 위 guard/한도·재인코딩/태그검증·journal/정규 lock·영속유한정리로 대응한다. 미정 보존/백업 기간이나 외부 운영 인프라는 이번 승인으로 정하지 않는다.

키가 없거나 파일이 손상되면 해당 경로를503으로 막고 기존 사진을 자동 삭제/새키로 덮지 않는다. migration 실패는 상태/비밀 없는 로그를 확인해 멈추며 reset/기존 migration 변경/강제 데이터 삭제로 해결하지 않는다. 복구는 승인 범위의 소유 변경만 최소 보완·필요시 전진 migration으로 하고 DB/사진/키 백업 복원·파괴적 조치가 필요하면 별도 계획/승인을 요청한다.

OPS04 사용량 경계 미완료로 독립 정량 집계는 불가다. 승인 후 root만 Git 제외 `.cache/usage/F21/analysis.md`에 역할·실제 실패/재작업·검증된 개선을 기록한다. 새 collector/raw 대화·비밀 수집·외부 전송·강제 종료·토큰/절감률 추정은 없다.

**승인 요청: PLAN-029 v1.0 F21 전체 범위.** 사진 입력/비공개 암호화 저장·설정/키 준비·신규 test→dev 보존 migration/사진 API·UI·기존 부모 삭제 계약 확장/파일정리·한도 내 QA/문서화를 포함한다. 실제 dev 업무 사진/건물 삭제·전체 Docker 배포·Git stage/commit/push·다음 기능·QA 초과 실행은 포함하지 않는다. 코드/설정/테스트/설치·DB/서버 실행은 명시 승인 후에만 시작한다.

조사 근거: [OWASP File Upload Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)의 형식/권한·웹루트 밖 저장 기준, [sharp 공식 출력 문서](https://sharp.pixelplumbing.com/api-output/#keepmetadata)의 기본 메타데이터 제거, 실제 설치 Nest/Prisma·현재 소스/권한·읽기 전용 backend 검토를 사용했다. 공식 문서가 이번 계획의 실행 승인을 대신하지 않는다.

## 9. 승인 후 실행 기록

2026-11-27 사용자 **“승인 합니다.”**를 v1.0 전체 범위로 기록했다. source 변경 전 root의3100/9229 조회는 출력0/exit1로 listener없음을 회수·판정했다. 구현 시작 직전 owner가 다시 확인하고 다음 호출에서 변경하도록 인계했다. 사용자 프로세스를 대신 종료하지 않았다.

backend 실제 작성자는 사전 읽기 검토를 맡았던 `/root/backend_f21_plan_review`(GPT-6.1 Sol high)를 재사용한다. [고정 F21 계약](../contracts/F21-space-photos-api.md)을 작성한 뒤 구현을 위임했다. frontend와 QA는 backend source/DB/API 인계 전 실행하지 않는다. Git stage/commit/push는 승인되지 않았다.

backend 중간 인계: sharp0.35.5 고정 설치는 최초 sandbox DNS 실패 후 승인된 네트워크 경로의 준비2회차에 성공했다. photoSet/지연 제약·암호화 journal·엄격 설정/disabled DI·파싱 전 Guard/API·impact9를 작성했으며 build/migration/QA는 첫 실행 전이다. 파일 publication은 같은 root 안의 배타 hard-link→temp unlink로 덮어쓰기 없이 원자 확정한다. 승인된 원자/불변 파일 설계를 만족하는 내부 구현이며 제품/API 범위 변화는 없다.

후속 backend 보고: 첫 build1 PASS. 실제 test15433의 보존 capture 준비는 ECONNREFUSED로2회 실패했으며 기존 소유 space-hub-qa 컨테이너가 exited/unhealthy인 것을 확인했다. 실패를 환경 회차로 보존하고, 볼륨을 유지한 기존 up --no-recreate 복구→별도 healthy/소유 판정 후 남은 기본3회차에서 보존/migration 논리 실행을 이어가도록 조율했다. 이름/명령 변경으로 회차를 초기화하지 않으며3차 실패 시 해당 루프를 중단한다. 사용자/dev 자료 reset·볼륨 제거는 승인되지 않았다.

## 10. DB 검증 추가1회 요청 — 승인 대기

**승인 갱신:** 2026-11-27 직전 DB scope 추가1회(누적4) 요청에 사용자 **“승인 합니다.”**를 수신했다. §10의 backend 절대경로 고정·test 보존 capture→migration→사진 제약/권한→전후 check 한 논리 실행1회를 승인받았다. 아래 미승인 표현은 제안 당시 이력이다. 추가5회차나 dev 자료 probe/reset/볼륨 제거는 포함하지 않는다.

2026-11-27 · `AWAITING_ADDITIONAL_APPROVAL`. DB migration/보존 scope는 아래3회로 기본 상한에 도달했다. 결과를 보존하고 같은 수정/실행 루프를 중단했다. 독립 설정/이미지 검증은 기존 승인 범위에서 진행한다.

| 회차 | 결과 | DB 변경 여부 |
| --- | --- | --- |
| 1 | test15433 보존 capture의 ECONNREFUSED | 조회 연결 실패, migration0 |
| 2 | 같은 환경의 capture ECONNREFUSED | 조회 연결 실패, migration0 |
| 3 | 기존 DB up 후 healthy/15433을 별도 확인했으나 명령 cwd가 repo root여서 scripts/f21-preservation.mjs MODULE_NOT_FOUND | 스크립트 시작 실패, DB 조회/migration0 |

다음 조치는 **workdir를 `/Users/jason/sourceCode/space-hub/backend`로 고정**한 동일 논리 실행이다. 실행 전 실제 스크립트 경로·DB 소유/healthy 결과를 회수·판정한 뒤, 다음 호출에서 아래를 순서대로 수행한다. 첫 단계 실패 시 뒤 단계를 실행하지 않는다.

1. `node scripts/f21-preservation.mjs capture test` — 기존 데이터 보존 기준
2. `node scripts/db.mjs deploy test` — 승인된 F21 test migration
3. `node scripts/f21-db-check.mjs test` — 사진 관계/지연 순서·버전·runtime 권한/cascade journal의 소유 합성 검사
4. `node scripts/f21-preservation.mjs check test` — 전후 보존 비교

요청 범위는 **동일 DB scope 추가1회(누적4회차)**다. 단계별 명령이 달라도 한 논리 실행과 과거 실패를 연결해 기록하고 기존 검증을 삭제/약화하지 않는다. 새 제품 정책·dev migration/실제 자료 probe·DB reset·볼륨 제거·서버/다른 프로젝트 조작·설치·Git 전송은 이 추가 승인에 포함하지 않는다. 예상1~2분이며 실제 환경에 따라 달라질 수 있다.4차 실패 시 다시 중단하고 다음 횟수의 승인을 요청한다.

[AGENTS.md](../../AGENTS.md)의 **“4회차 이상은 사용자 명시적 승인 후에만”** 규칙에 따른 추가 요청이다. 승인 발언은 아직 없으며 현재 코드 수정/같은 DB 재실행은 하지 않는다. 원본에는 실제 시각·명령·실패와 복구 근거를 owner가 보존하고 QA가 `qa/reports/F21/runs.md`로 통합한다.

독립 진행 결과: 설정/이미지·암호화 scope1회차(5 tests) PASS를 회수했다. 실제 JPEG/PNG/WebP 변환·방향/확대 방지/EXIF 제거·위장/손상/애니메이션/5MB/20MP·슬롯2·GCM/AAD 변조·설정/disabled DI·입력 형식을 확인했다. DB scope의 실패/대기 상태를 초기화하거나 DB/기능 통과로 확대하지 않는다.

### 승인된 test DB4 결과

정확한 backend cwd의 추가4차는 capture→test migration→사진 제약/권한6개 합성 rollback 검사→전후 check 전체 PASS했다. 기존34개 테이블 행·역할/ACL·routines/trigger/constraint를 비교하고 F21의 명시 변경만 허용했다. 순서 교환/단일 버전/no-op·runtime 권한·부모 cascade 후 journal 보존을 확인했다. 각 단계의 실제 ISO시각·cwd/명령/결과를 backend verification에 기록했고 test DB scope는 성공 종료했다.

원계획의 남은 API/정리 검증과 별도 dev 대상의 최초 보존 migration은 이어서 수행한다. test4 재실행/실패 회차 초기화는 하지 않으며 dev도 실행 전 자체 healthy/정확한 target·watch gate를 별도 판정한다. stage 저장 실패의503 정규화 후 관련 build2를 진행 중이고, 통과한 이미지 scope는 반복하지 않는다.

후속 build2 PASS. API scope1회차는 세 시나리오 초반 실패 후 fixture 연결 정리/기본 reporter 지연으로120초 종료 대기가 초과됐다. owner가 소유 테스트 프로세스 종료를 확인했고 누적1FAIL로 기록했다. 최초 실패 상세는 당시 관측이 부족하므로 추정하지 않는다. 기존 출력/정적 대조·안전한 stage/status/code 조기 진단과 finally cleanup을 보완한 뒤 실패 범위2차만 진행하며 DB4/이미지1 PASS는 반복하지 않는다. 실패 fixture의 소유 namespace 정리/기존 baseline 보존도 원본에 구분한다.

API2는 실패했던3시나리오 전체 PASS·약10초 정상 종료했다. 정적 대조에서 fixture의 필수 guide 누락과 setup의 finally 밖 정리 경계를 찾아 guide:null/조기 진단/소유 기록·finally를 보완했다. 최초 오류 상세 미수집 한계를 유지한다. 남은 소유6개 합성계정/3부모를 정확한 실패 namespace/ID로 정리하고 기존14개 업무·인증 테이블 해시 보존을 확인했다. 최초 context/rate HMAC ID는 기록이 없어 추정 삭제하지 않았다는 한계도 인계에 남겼다. API2에서 업로드/WebP·순서/버전/no-op/동시5장·중지/삭제/impact9·multipart/청크 한도/새 오류를 확인하고 해당 범위는 성공 종료했다.

journal1은 실파일/고아/중복·재시작/배타 확정·5회/CLI, TTL잠금, 부모 cascade/같은 수 교체 stale·정리 snapshot 불변·태그 손상503 등3항목 PASS다. 마지막 I/O 후 만료는 평문 없이401을 올바르게 반환했으나 테스트가 SESSION_EXPIRED를 기대해 실패했다. 기존 실제 코드 SESSION_INVALID로 테스트 기대만 정합시켜 해당 항목2차만 수행하고 통과3개는 반복하지 않는다. 별도 dev 적용 전 소유 DB의 no-recreate/healthy15432와3100/9229 비점유를 회수·판정한 뒤 다음 호출에서 사진 설정/보존 migration을 진행한다.

journal의 실패 마지막 항목은2차 PASS했다. dev 사진 설정/최초 보존 migration도1차 PASS했으며 기존34개 테이블·권한/허용외 trigger를 보존했고 합성 dev 행/사진 probe는0이다. 이후 정적 점검에서 DB 전체 장애 시 per-object 시도 횟수를 기록하지 못해 주기 호출이 계속되는 경계를 발견했다. 연속 batch DB실패5회면 자동 worker를 멈추고 안전 terminal 로그를 남기는 최소 보완을 진행한다. 원래 유한 재시도 요구의 보장 범위이며 남은 build3·영향 worker 검사만 journal3으로 확인하고 IO 세션/API/이미지/DB 통과는 반복하지 않는다. 복구 뒤 명시 CLI나 사용자 재시작으로 재개하는 절차도 인계한다.

backend 최종 인계: build3·영향 journal3 PASS로 source/dist를 동결했다. 실제 test API3001 합성 gallery/empty fixture를 owner가 준비했고 정확한 허용 Origin은5174다. 임시5175 브라우저 대역과 실API 검증을 분리하며 Origin guard를 완화하지 않는다. 비공개 합성 fixtureJSON은 로컬 테스트 코드로만 읽고 값을 출력하지 않는다.

인계에는30초 요청/5초 이미지의 실제 만료 주입, filesystem await가 Prisma5초 transaction timeout보다 길어 lock이 풀리는 경우가 미검증이라고 명시됐다. 이에 root가 고난도 보조 `/root/f21_io_review`(GPT-6 Astra high)에 코드/문서 읽기만 위임했다. 실행/수정/DB 연결은0이다. 정적 검토에서 path/open 지연 뒤 lease/lock이 풀린 동안 worker가 아직 없는 파일과 journal을 정리하고, 이후 writer가 파일을 생성할 수 있는 순서를 발견했다. 이미 temp가 있는 경우의 hard-link 원자성만으로 이 앞선 경계를 보장하지 못한다. 실제 장애 주입 결과는 아니며 원인/최소 보완·추가 검증안 확인 후 진행한다. frontend 구현은 이 검토 동안 대기한다.

## 11. v1.1 — 지연 I/O·시간 초과 보완안과 추가 검증 요청

**승인 기록 (2026-11-30):** 사용자가 직전 안내의 “PLAN-029 v1.1 보완·추가 검증 승인” 요청에 **“승인 합니다.”**라고 답했다. 아래 보완 및 추가 backend build 1회·journal 검증 1회(각 누적 4회차), 기존 이미지 scope의 영향 2회차를 승인받았다. 아래 승인 대기 표현은 제안 당시 이력이다. 원래 F21의 frontend→QA 범위도 기존 v1.0 승인에 따라 계속한다. 추가 실행 실패 시 허용 횟수를 임의로 늘리지 않는다.

2026-11-27 읽기 검토 결과이며 **이 절의 수정·초과 검증은 아직 승인되지 않았다.** v1.0 및 test DB4 승인을 아래 추가 실행 승인으로 재사용하지 않는다. 실제 장애 주입 재현은 아직 0회다.

### 확인한 누락

- 파일 생성 전 path/open이 지연되면 DB transaction timeout·journal lease 만료 후 worker가 파일 부재를 확인하고 journal을 삭제할 수 있다. 그 뒤 writer가 재개해 파일을 생성하면 추적되지 않는 파일이 남는다. 이미 만들어진 tmp 이후의 hard-link/삭제 순서는 이 생성 전 경계를 보장하지 못한다.
- HTTP timeout의 interceptor finalize가 슬롯 반환·입력 버퍼 삭제를 하지만, 이미 시작한 Promise/이미지/FS 작업은 계속될 수 있다. 따라서 실제 동시 처리 2개와 버퍼 소유권 보장이 누락됐다. metadata 조회도 현재 이미지 timeout 적용 앞에 있다.

### 최소 수정·파일 소유권

backend 담당 `/root/backend_f21_plan_review`(GPT-6.1 Sol high)가 `backend/**`만 수정한다. 대상은 photo storage/controller/service/image와 관련 기존 테스트·인계 문서다. root는 계획·합의 계약·개선 기록만 수정한다. frontend·QA는 안정된 backend 인계 뒤 기존 순서로 진행한다.

1. FS 단계의 await 전후에 작업 취소/기한을 확인하고, 바깥 transaction Promise가 먼저 실패하더라도 계속 실행 중인 callback 자체의 finally에서 미연결 파일을 안전하게 정리한다. 진행 중 작업의 암호화 버퍼를 바깥 실패만으로 먼저 지우지 않는다. 기존 인증·버전·lease·참조 검사는 유지한다.
2. 늦은 파일 생성 직후 프로세스가 종료돼 finally가 실행되지 않는 경계를 위해 기존 worker에 제한된 고아 파일 점검을 추가한다. 검증된 비공개 root의 정확한 UUID tmp/enc 파일만 후보로 삼고, journal과 실제 SpacePhoto 참조가 모두 없음을 확인한다. 기존 regular/no-symlink/0600·inode/nlink 검증을 유지하고 한 주기 최대 10개 처리로 제한한다. 디렉터리는 점진적으로 순회하고 후속 주기·재시작에서도 누락 후보를 회수한다. 알 수 없는 이름·다른 파일·다른 root는 건드리지 않는다. 점검의 DB 실패도 기존 유한 중단 정책에 포함한다.
3. multipart 수신 중 실패는 interceptor가 정리하고, 서비스 작업이 시작되면 슬롯·입력 버퍼 소유권을 실제 작업에 인계한다. HTTP 응답 종료만으로 반환하지 않으며 실제 작업 Promise 정착 시 정확히 한 번 반환한다. 처리 중 새 요청이 들어와도 실제 작업 2개 제한을 유지한다.
4. metadata를 포함한 변환 시작부터 5초 기한을 적용하고 요청 전체 30초와 함께 취소 신호·후속 DB attach 차단을 처리한다. native/FS 실행의 즉시 강제 종료를 보장한다고 표현하지 않는다. 기한이 지나면 결과를 채택하지 않고 중단을 요청하며, 실제 작업 정착까지 슬롯을 보유한다. 별도 worker thread·새 의존성·새 DB 스키마는 추가하지 않는다. 이 기한 의미는 합의 계약에도 승인 후 명시한다.

### 실행 순서·검증 한도

| 범위 | 현재 누적 | 요청/예정 실행 | 판정 기준 |
| --- | --- | --- | --- |
| backend build | 3회, 마지막 PASS | **추가 1회, 누적 4회차 승인 요청** | 위 수정과 테스트가 실제 빌드됨 |
| journal/파일 정리 | 3회, 마지막 영향 검사 PASS | **추가 1회, 누적 4회차 승인 요청** | 지연 open→DB timeout·lease 만료→cleanup→writer 재개 및 늦은 생성 직후 crash→재시작 회수. 연결된 파일/다른 root 보존 |
| 설정/이미지·처리 슬롯 | 1회 PASS | 영향 경계만 2회차, 기본 한도 내 | metadata 포함 기한 초과·29초 수신 후 작업 중 요청 만료·진행 중 슬롯 거절·입력 버퍼 유지·정착 후 1회 반환 |

실제 production 기한/lease를 완화하지 않고 테스트에서 제어 가능한 지연·시계를 사용한다. 실 FS/DB timeout과 crash/restart 경계를 포함하고, 대역 검증과 실제 실행 범위를 구분한다. 기존 통과한 전체 API/이미지/DB 묶음은 반복하지 않는다. 같은 원인의 항목을 새 이름으로 나눠 회차를 초기화하지 않는다. 추가 실행이 실패하면 해당 루프를 멈추고 다음 승인을 요청한다.

기존 test API3001은 backend 소유 fixture다. 중지·재빌드·재기동이 필요하면 owner가 PID/cwd 결과를 먼저 회수·판정한 다음 별도 호출에서 처리한다. 사용자 IntelliJ·다른 프로젝트·개발 DB는 이 보완에서 조작하지 않는다. 설치·migration·DB reset·실제 사진 삭제·외부 전송·Git 작업은 없다. 예상 15~25분이며 실제 장애 주입 결과에 따라 달라질 수 있다.

위험은 고아 점검의 오삭제와 취소 후 늦은 완료다. 정확한 이름·root·파일 속성·DB 무참조 조건을 모두 만족해야 삭제하고, 파일이 뒤늦게 생긴 경우 후속 점검으로 회수한다. 안전성을 입증하지 못하면 사진 기능을 완료로 표시하지 않는다. 복구는 사용자 승인 범위에서 해당 코드만 되돌리고 미정리 파일·journal을 보존하는 방식이며, 데이터/볼륨 초기화는 하지 않는다.

[AGENTS.md](../../AGENTS.md)의 **“4회차 이상은 사용자 명시적 승인 후에만”** 규칙 때문에 추가 승인을 요청한다. 승인 전에는 이 절의 코드 수정·검증을 실행하지 않는다.

### v1.1 실행 결과 — 2026-11-30

- 승인된 backend build4 PASS, 이미지/작업 수명 영향2차 2/2 PASS. metadata 기한과 요청 만료 뒤 실제 작업 종료까지 슬롯·입력 버퍼를 유지하는 경계를 확인했다. 정량 사용량은 기존 OPS04 경계 미종료로 산출하지 않는다.
- journal4는 첫 하위 프로세스 이벤트 대기 15초 제한에서 실패했다(전체 약18초). 최초 대기 이벤트명 기록이 부족하므로 실제 실패한 이벤트명을 추정해 확정하지 않는다. 나머지 crash/restart·write-delay·고아 점검/보호 파일 시나리오는 미실행이다. 소유 child 종료·fixture 정리의 closed-preserved 기록을 회수했다. API는 재기동하지 않았다.
- 읽기 분석에서 설치 Prisma 7.10.1의 `_transactionWithCallback`이 callback 완료를 기다린 뒤 commit/rollback·외부 Promise 반환을 수행함을 확인했다. 테스트는 지연 callback을 release하기 전에 외부 Promise의 `DB_TX_FAILED`를 기다려 코드상 순환 대기가 된다. 실제 DB 내부 transaction 만료와 JavaScript Promise 실패 관측 시점을 같다고 가정한 fixture 오류다. 이 분석을 근거로 제품 소스 수정·빌드 반복 없이 다음 최소 검증안을 제안한다.

## 12. journal 5회차 — 진단·대기 순서 수정 승인 요청

**승인 기록 (2026-11-30):** 사용자가 직전 §12 테스트 최소 수정·journal 추가 1회 요청에 **“승인 합니다.”**라고 답했다. 테스트/child 대기 순서·진단 보강과 journal 누적 5회차 1회를 승인받았다. 제품 소스·빌드·개발 DB 변경은 포함하지 않는다. 아래 승인 대기 표현은 제안 당시 이력이다.

**승인 대기.** 사용자 v1.1의 journal4 1회는 소진됐으며 아래 테스트 수정·실행을 시작하지 않는다. 기존 실패를 집계에서 제외하거나 별도 scope로 초기화하지 않는다.

| 항목 | 범위 |
| --- | --- |
| 담당 | 기존 backend 담당자, `backend/tests/f21-io-recovery.test.mjs`·`backend/scripts/f21-late-io-child.mjs` 및 기존 verification/인계 기록만 |
| 최소 수정 | 기다리는 이벤트 이름·안전한 단계 시각을 즉시 기록한다. OPEN/WRITE_WAITING 이후 실제 DB 5초 transaction 만료와 worker의 같은 journal 잠금 획득·정리로 lock 해제를 관측하고, 그 뒤 writer를 release한다. expired transaction의 P2028 확인과 늦은 FS 완료/정리를 후속 판정한다. 외부 Promise 실패의 조기 발생을 전제로 삼지 않는다. |
| 요청 실행 | **journal scope 추가 1회, 누적 5회차**. 앞서 실패한 지연 I/O 경계와 그 때문에 미실행인 late-create 직후 crash→재시작 회수·bounded 점검/참조 파일 및 다른 root 보존을 한 논리 실행으로 확인한다. |
| 제외 | 제품 소스·API·DB 스키마·설정 변경, 빌드/이미지/API/기존 통과 전체 묶음 반복, dev DB/사용자 프로세스 조작, 설치·Git 전송 없음 |
| 예상 | 실제 검증 25~40초, 진단 수정·환경 사전 확인 포함 약 5분. 무근거 timeout 연장 없음. |

실행 전 절대 backend cwd·test DB healthy/15433·소유 프로세스를 회수·판정한 뒤 별도 호출에서 진행한다. 소유 합성 ID만 조작하고 안전한 단계명/오류 코드 외 파일·키·계정 값을 출력하지 않는다. 추가 1회가 실패하면 즉시 해당 수정·검증 루프를 멈추고 결과를 보고한다. 통과 전 F21 완료·frontend 인계를 하지 않는다.

이 요청은 [AGENTS.md](../../AGENTS.md)의 **“추가 한도를 소진하면 다시 승인받는다”** 규칙에 따른 것이다. 최초 fixture에서 실제 DB 만료와 callback Promise 정착을 구분하지 못한 점은 테스트 준비 오류이며, 제품 결함으로 확정하거나 실제 장애 주입 PASS로 표현하지 않는다.

### 승인된 journal5 결과 — 2026-11-30

journal5는 약19.6초에 PASS했다. 세 지연 모드에서 같은 journal의 최초 55P03 잠금 관측→실제 5초 만료 후 worker 정리→writer release→expired transaction P2028 probe를 확인했다. 늦은 open의 callback finally 정리, 생성 직후 child 종료74 뒤 재시작 회수, 지연 write 중 암호화 버퍼 유지, 주기당 제한된 점검과 연결 파일/다른 root 보존까지 도달해 통과했다. 안전 단계별 실제 시각은 backend의 `journal5-events` JSONL과 기존 verification에 남겼다. 제품 소스·build·이미지·dev DB 추가 변경/재실행은 0이다. backend source/dist 최종 동결과 fixture 인계 후 frontend를 시작하며 이 scope를 반복하지 않는다.

## 13. frontend fetch 수신자 최소 보완·UI 추가 검증 승인 요청

**2026-11-30 승인 대기.** backend v1.1 검증과 사진 UI 구현은 인계됐지만 독립 UI 검증이 다음과 같이 실패해 영향 수정·재실행을 멈췄다. F21 전체 완료·IntelliJ 수용은 아직 아니다.

| 실행 | 결과·도달 범위 |
| --- | --- |
| frontend 타입1/2·build1 | PASS. 타입1은 앞선 편집 경로 오류로 예정 소수정 전 버전이며 최종 타입2/build1은 현재 제품 코드다. 기존 bundle 500kB 초과 경고는 남아 있다. |
| UI 파일 상태 개발1 | Node 대역 5/5 PASS. 삭제 impact9 영향 선별검사도 별도 3/3 PASS. |
| 독립 브라우저 UI2 | sharp 하위 진입 경로를 확인하지 않고 가정해 ERR_MODULE_NOT_FOUND. 화면/파일 선택/캡처 0. 실제 실행 실패로 누적에 포함했다. |
| 독립 브라우저 UI3 | 설치 export를 확인해 준비를 고친 뒤 탐색했으나 첫 `photo-ready` 대기에서 timeout. 쓰기·실 API 변경·캡처 0, 파일 선택 이후 시나리오는 미도달. 최초 실패의 세부 DOM/요청 관측은 수집되지 않았다. |

### 읽기 분석과 최소 변경

`frontend/src/features/buildings/photos.ts`의 `send`가 `this.transport(path, init)`로 native fetch를 controller 객체 수신자로 호출한다. 기존 공간 controller는 지역 변수로 옮겨 일반 함수로 호출한다. 이는 검증된 [F08 수신자 교훈](../lessons-learned.md#f08-qa-fetch-01-브라우저-기본-함수의-수신자와-테스트-진단-단계)과 같은 정적 패턴이다. 현재 사진 단위 테스트의 arrow 대역은 수신자 오류를 검사하지 못했다. **이번 브라우저 timeout의 실제 원인은 관측 부족으로 미확정**이며, 동일 코드 패턴의 누락과 실패 재현 결과를 혼동하지 않는다.

- frontend 담당자는 `send`에서 `const transport = this.transport`를 두고 wrapper 내부를 `transport(path, init)`로 바꾸는 최소 수정만 한다. API 경로·헤더·body·권한·시간 한도·재시도 정책은 바꾸지 않는다.
- `frontend/tests/f21-photos.test.ts`에 일반 function 대역의 `this === undefined`를 검사하는 회귀 1개를 추가한다. 목록·공간·내용 조회와 명시 업로드의 공통 send 경계를 확인한다. 기존 통과 5개 전체는 반복하지 않는다.
- QA는 기존 `qa/scripts/f21-browser.mjs`에 안전한 단계별 요청 종류/개수·HTTP status/오류 코드, photo-ready의 section/목록 수/busy/이미지 준비 조건을 실패 전부터 기록한다. 개인정보·원본 body·키·파일명·쿠키·계정 값은 수집하지 않는다. 준비 경로·필수 DTO·선택자·현재 source fingerprint를 첫 실행 전에 읽기 대조한다.

### 요청 실행·역할·한도

| 순서 | 담당·범위 | 허용 요청 |
| --- | --- | --- |
| 1 | frontend_f21, frontend/**만 | 위 최소 수정·회귀 작성, 타입 3회차 1회·build 2회차 1회(기본 한도 내), native-style 회귀 선별 1회 |
| 2 | qa_f21, qa/**만 | 수정된 코드 fingerprint 인계 뒤 브라우저 추가 1회. 첫 사진 준비와 기존 미도달 파일 선택/취소·명시 쓰기·순서/삭제·오류/늦은 응답·대상/계정 전환·일반 회원·대표 시각 최대4PNG 확인 |

동일 UI 범위의 회차를 역할 변경으로 초기화하지 않기 위해 **추가 2회(개발 receiver 회귀를 누적4회차, 브라우저를 누적5회차)**로 보수적으로 승인 요청한다. 각각 한 번만 실행하고 해당 단계 실패 시 그 루프를 멈춘다. 단위 검사와 브라우저를 모두 포함한 허용 범위를 명시하며 별도 예산을 숨겨 만들지 않는다. 타입3/build2 통과 뒤 추가 코드 수정이 필요하면 검사 회차와 추가 승인 필요 여부를 다시 판단한다. 이미 통과한 backend build/image/API/DB/journal은 반복하지 않는다.

기존 소유 웹5175·API3001과 합성 대역을 사용한다. 웹5175의 실 API 쓰기 Origin 제한은 유지하고 대역 UI·실 backend 증거·실 사용자 수용을 구분한다. 설치·스키마·환경 변수·dev DB·사용자 프로세스·외부 전송·Git 변경은 없다. frontend와 QA는 직렬로 인계하고 각 역할 문서와 `qa/reports/F21/runs.md`에 명령·시각·결과를 남긴다. 예상 10~15분이며 추가 실행 실패 시 다음 승인 없이 수정·재실행하지 않는다.

최소 코드 수정은 원래 `send` 구간으로 복구 가능하며 데이터 되돌리기는 필요 없다. 이 요청은 [AGENTS.md](../../AGENTS.md)의 **“4회차 이상은 사용자 명시적 승인 후에만”** 규칙에 따른 것이다. 사용자 승인 전 이 절의 코드·테스트 수정이나 추가 검증을 시작하지 않는다.

### §13 재개 승인·현재 환경 보강 — 2026-12-01

- 승인 참조: §13 최소 수정·회귀/UI 추가 2회 검토 보고 직후 사용자 **“보강해야 될게 있으면 보강해주고, 작업 이어서 진행해줘.”** 요청. fetch 수신자 최소 수정·진단 보강, 타입3/build2 각 1회, UI 누적4 회귀 1회→누적5 브라우저 1회와 아래 현재 환경 준비를 승인 범위로 기록한다. 실패하면 해당 루프를 멈추며 과거 회차를 초기화하지 않는다.
- 이슈 #47과 기존 `47-f21` 브랜치를 재사용한다. 기준은 원격 최신 `d5439a44e70ce6a757a69711fac2059feebf5d21`, 작업 경로는 `/private/tmp/space-hub-f21`이다. 기존 `/Users/jason/IdeaProjects/toy_project/space-hub`의 dev·미커밋 문서·공용 DB 환경을 보존하고 브랜치를 전환하지 않는다. 예전 `/Users/jason/sourceCode/space-hub` 경로와 서비스 PID는 현재 자원으로 간주하지 않는다.
- 변경 예상은 약 9개 추적 파일(계획·개선 기록·Workflow, frontend source/test/인계문서, QA runner/회차/browser5 결과)과 Git 제외 fingerprint/최대4 합성 PNG다. 팀 재사용을 요청한 세션이므로 frontend 담당 `/root/frontend`→독립 QA `/root/qa` 순으로 인계한다. backend `/root/backend`는 backend 고정 잠금파일 의존성 복원만 맡으며 코드·DB·서비스를 변경하지 않는다. 역할별 폴더 소유권은 유지한다.
- 현재 의존성·서비스·fingerprint가 없으면 각 소유자가 기존 잠금파일의 frozen 설치만 복원한다. frontend/backend 내부 캐시·기존 ignore-scripts를 유지하고 package/lock·공개 환경·API 설정·의존성 버전을 바꾸지 않는다. QA의 기존 sharp 사용을 위한 backend 의존성 복원도 포함한다. 다른 프로젝트 자원·기존 프로세스를 종료하거나 DB/test fixture·사진 암호키를 준비하지 않는다.
- frontend는 타입3/build2/receiver4가 모두 통과한 뒤 최종 source fingerprint를 새 작업 경로의 비추적 파일에 기록한다. 기존 브라우저 runner의 fingerprint 형식·입력 목록을 대조한다. 빈 포트5175 gate를 회수한 다음 기존 `dev:qa --host 127.0.0.1 --port 5175 --strictPort`로 소유 웹만 기동하고 실제 PID/cwd를 인계한다. QA 종료 후 소유 웹을 정리한다.
- QA는 실행 번호5를 명시 허용하고 UI3 실패 원인을 확정하지 않은 상태로 요청/응답 상태·DOM 준비 하위조건·native 오류의 안전한 단계 진단을 보강한다. 실행 전 DTO/선택자·sharp 공식 export·Chrome 실행파일·웹 소유·새 fingerprint를 읽기로 대조한다. 실패 경로에서도 같은 진단이 남아야 하며 입력 경로·준비 오류를 성공으로 처리하지 않는다. 런타임 사전 확인을 목적으로 브라우저 시나리오를 추가 실행하지 않는다.
- UI5는 같은 원점 합성 API/이미지 응답을 사용하는 기존 시나리오 한 번이다. 실제 DB/API 쓰기·API3001 재기동·추가 DB/스키마·F21 migration 적용·seed·설치 패키지 추가·auth/photo 환경·외부 요청·Git commit/push/PR/병합은 제외한다. 공용 DB 사용 지시는 다른 worktree에도 유지한다. backend 기존 PASS를 현재 공용 DB의 사진 기능 PASS로 확대하지 않는다.
- 복원된 환경에 따라 과거 10~15분 예측은 달라질 수 있다. UI5 통과 후 실제 PNG를 확인하고 자동 QA와 미완료 IntelliJ/native picker 수용을 구분한다. 완료 기록에 명령·회차·source SHA·실제 결과·한계를 남긴다. 계측 경계가 확인되지 않으면 사용량 확인 불가로 기록하고 수치를 추정하지 않는다.

## 14. 재개 결과·테스트 MIME 수정 및 receiver 추가 1회 승인 요청

**승인 기록 (2026-12-01):** 직전 §14의 테스트 헤더 한 줄 정정·receiver 추가1회(누적5)와 미소진 브라우저1회(누적6 번호 조정) 요청에 사용자가 **“진행해주세요.”**라고 답했다. 이 범위의 frontend→QA 직렬 실행을 승인받았다. 아래 승인 대기 문구는 요청 당시 이력이다. 타입3/build2 PASS를 재사용하고 추가 타입/빌드·backend/API/DB/설치·Git 전송은 하지 않는다. 각 검증은 1회만 실행하고 실패하면 중단한다.

**2026-12-01 승인 대기.** §13 재개 범위에서 fetch bare 호출 최소 수정·frontend 진단 회귀·QA 진단 준비를 진행했다. 타입 누적3회차와 build 누적2회차는 PASS, receiver UI 누적4회차는 FAIL이다. 최초 실패 후 코드·테스트 수정/재실행·웹 기동·Chrome 시나리오는 중단했다. 기존 과거 QA 및 backend 제품 검사·공용 DB는 재실행/변경하지 않았다. 상세 실행 원본은 [QA 기록](../../qa/reports/F21/runs.md)과 [frontend 인계](../../frontend/docs/f21-space-photos.md)를 따른다.

### 확인된 원인·영향

신규 `frontend/tests/f21-photos.test.ts`의 receiver 회귀만 사진 내용 응답을 `Content-Type: image/png`로 작성했다. 실제 `PhotosController.load`와 기존 합성 transport는 `image/webp`를 요구한다. 신규 테스트에서 `this === undefined`·목록/단건/내용 호출은 통과했으나, 이 MIME 불일치로 content를 거절해 URL이 0개인 상태에서 기대1 assertion이 실패했다. 이후 명시 업로드 assertion에는 도달하지 못했다. 제품 MIME 기준을 완화할 문제가 아니라 이번 추가 테스트 fixture의 작성 오류다. 과거 UI3 timeout 원인 확정과는 구분한다.

### 다음 최소 조치·추가 실행 범위

| 항목 | 제안 |
| --- | --- |
| 수정 | frontend 담당자가 신규 receiver 테스트의 응답 헤더 한 줄만 `image/png`→`image/webp`로 정정. 제품 소스·기존5개 테스트·QA 기대값·API/DB/설정은 변경하지 않음 |
| 추가 요청 | receiver 선별검사 **1회 추가**, UI 누적 **5회차**. 실패 시 즉시 해당 루프 중단 |
| 기존 잔여 | §13에서 승인된 브라우저1회는 **미실행·미소진**. receiver PASS 뒤에만 실행하고 누적 **6회차**로 번호만 변경. 브라우저 실행 허용 총수는 증가하지 않음 |
| QA 파일 | 재승인 후 runner의 허용 실행번호·기록을6으로 대조하고 final fingerprint/소유 웹/DTO/도구 준비를 먼저 확인. UI4 실패·구형 UI2/3 기록은 덮어쓰지 않음 |
| 타입·빌드 | 제품소스는 타입3/build2 PASS와 동일. 테스트의 응답 MIME 상수 한 줄 정정만이므로 추가 typecheck/build를 요청하지 않음 |
| 검증 기준 | 수신자 undefined·사진 URL 생성·명시 업로드와 공통 send 후속 조회까지 도달. 성공 뒤 기존 브라우저의 파일/전환/명시쓰기/오류/대표4PNG 기준을 그대로 유지 |
| 준비·제외 | frozen 의존성 복원 완료. 추가 설치·실API/DB·migration·환경변수·사용자 프로세스 조작·Git 전송 없음. 웹5175 소유 확인 후 필요 시 frontend만 기동/종료 |
| 예상·복구 | 헤더 정정·소유 웹 준비·회귀/브라우저 및 기록 약5~10분. 데이터 롤백 없음. 준비 실패도 숨기지 않고 실제 회차에 포함 |

이 절의 테스트 수정·추가 검증은 사용자 승인 전 실행하지 않는다. 근거는 [AGENTS.md QA 규칙](../archive/codex-AGENTS-2026-12.md#qa-반복-제한초과-승인)의 **“추가 한도를 소진하면 다시 승인받는다”**다. 요청은 receiver 1회 추가와 기존 미사용 브라우저 1회의 실행번호 조정이며, 재승인되지 않은 반복 예산을 만들지 않는다.

### §14 승인 범위 실행 결과 — 2026-12-01

후속 GitHub 전송 승인(2026-12-01): 사용자가 **“임시 경로에서 작업한건 우선 푸쉬해주고, 앞으로는 기존 경로에서만 작업하도록 해주세요.”**라고 요청했다. `origin`=`https://github.com/cheolho37773/space-hub.git`, 대상은 기존 `47-f21` 브랜치다. 원격 기준 `d5439a44e70ce6a757a69711fac2059feebf5d21` 이후 이번 fetch 최소 수정·회귀 테스트·QA 진단/회차/browser6 안전 결과·계획/검증된 교훈과 기존 경로 고정 지침만 한 커밋으로 전송한다. 기존 dev의 무관한 미커밋 문서·비밀·환경·캐시·의존성·PNG·DB는 전송하지 않는다. `git diff --check`, 실제 변경/기록·비밀 제외·원격 기준을 확인한 뒤 커밋·일반 push를 수행하고 실제 SHA/원격 일치는 최종 완료 보고와 Git 제외 전송 기록에 남긴다. 현재 상태는 push 승인 확인/전송 준비다. 이번 요청은 PR/병합·force push·브랜치/작업 경로 삭제를 포함하지 않는다.

- frontend의 신규 receiver 테스트 응답 MIME 한 줄을 WebP로 정정했다. 제품 fetch 최소 수정본은 타입3/build2 PASS의 SHA와 동일하며 타입·빌드·기존5개 검사를 반복하지 않았다. receiver **누적5회차 단1회 1/1 PASS**(UTC00:06:11.905Z 시작, 00:06:12.145Z 완료 회수)로 목록·단건·내용·명시 업로드까지 도달했다.
- 읽기 대조한 runtime/test/config 15파일의 final fingerprint는 `fabf7e9a30576f4ff8c5d4850a66281c8c5fe07c83e4f5ce42a8e9a315cce1bb`다. 문서는 동결 대상에서 제외했다. 소유 웹5175/PID71080/cwd를 확인하고 이 fingerprint로 QA 실행 gate를 최종 정정했다.
- 독립 Chrome **누적6회차 단1회 PASS**, UTC00:08:32.124Z~00:08:37.038Z, 자동 retry0. 파일 선택/취소·명시 upload/order/delete·한도/오류/늦은 응답·공간/계정 전환·일반 회원/키보드·1440/360·라이트/다크 시나리오에 도달했다. source 동결 일치, fixtureFault false, 실제 API쓰기0·DB접근false·외부요청차단0이다. [실제 안전 결과](../../qa/reports/F21/browser-6.json)·[누적 명령/회차](../../qa/reports/F21/runs.md)를 원본으로 삼는다.
- 생성한 합성 PNG4개를 오케스트레이터가 직접 열어 사진표시·썸네일·관리자/회원 UI 구분·모바일 줄바꿈과 가로 잘림 없음을 확인했다. 브라우저 geometry의 noOverflow/minHeight44/imageDecoded/privateDomAbsent도 PASS했다. 추가 캡처·브라우저 실행은 하지 않았다. 실제 OS 파일 선택창·IntelliJ 사용자 수용·공용 dev의 사진 스키마/키/파일 저장·실사진·배포 검증은 이 결과에 포함하지 않는다.
- §13 재개 구간 사용량은 원래 checkout의 Git 제외 로컬 기록에 종료 스냅샷과 분석이 있다. 이번 §14는 별도 구간 ID `F21-S14`가 기존 CLI의 F/OPS+숫자 형식 검증에서 거절돼 수집을 시작하지 못했다. 이미 끝난 F21 기록을 덮거나 다른 기능 ID로 위장하지 않았으며 이번 구간 실제 사용량은 확인 불가다. 이전 숫자를 확장/추정하지 않는다.
- **§14 승인 범위의 코드 수정·자동 검증은 완료**다. F21 전체 사용자 수용과 현재 공용 DB의 실연동 완료는 구분하고 체크리스트 전체 완료로 표시하지 않는다. DB·backend·환경·추가 설치·Git commit/push/PR/병합 변경은 없다. 이번에 만든 Chrome/profile·소유 웹의 정리 결과는 역할별 인계·QA 기록에서 확인한다.
