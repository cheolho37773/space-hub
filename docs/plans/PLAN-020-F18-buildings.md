# PLAN-020 — F18 건물 관리

버전 **v1.0** · 작성일·완료일 **2026-11-24 KST** · 작성자 orchestrator · 상태 **COMPLETED**

## 최신 판정

2026-11-24 사용자 **“확인하였습니다.”**를 직전 F18 IntelliJ 확인 안내의 수용 완료로 기록했다. AC10은 사용자 보고 근거로 PASS이며 F18 전체 완료로 반영한다. 실제 사용자 화면을 에이전트가 직접 관측·자동 검사했다는 의미로 확대하지 않는다. 아래 단계별 대기 표현은 진행 당시 이력이다.

구현·독립 자동/시각 QA·test/dev 보존 적용을 마쳤다. backend generate/선택3개/test migration/기본 HTTP는 최초 PASS, 정적 QA의 잠금 대기 시간 경계 보완 뒤 최종 build2·시간 검사2 PASS다. frontend type1/선택10개1 PASS 후 Asia/Seoul 표시 보완의 UTC SSR 영향UI2·build2 PASS이며 기존 controller9개는 반복하지 않았다. 이후 상태 배지 CSS만 수정하고 실제 브라우저 영향으로 확인했으며 다시 번들 검사하지 않았다. [QA 원본](../../qa/reports/F18/runs.md)을 단일 실행/회차 근거로 유지한다.

독립 API races/actors/isolation3그룹은 각각 최초 PASS·fixture cleanup/baseline PASS다. UI1은 탭/이력/수정/전이를 통과한 뒤 생성 입력 관측에서 중단됐고, 별도 긴 이름 옆 배지 시각 결함을 발견했다. 입력은 제품 원인을 확정하지 못해 코드 변경 없이 준비/관측을 보완했다. 배지는 건물 전용 CSS로 수정하고 미완료 create/errors/late·배지 표시만2차에 PASS했다. 원래/수정 PNG를 보존하고 기존 통과 탭/PATCH/전이·API·레이아웃 전체를 반복하지 않았다. **2차 입력이 즉시 정상이었다는 사실로 1차 원인을 controlled 지연이라고 확정하지 않는다.** 구버전 시간 공격을 실제 재현한 검사와도 구분한다.

dev `node scripts/f18-migration-check.mjs dev` 최초1회 PASS/exit0(2026-11-24T07:58:07.804Z). 기존 회원/현재 프로필·로그인 버전/family·credential/identity/MFA/세션/이력·table/column 권한/CHECK/trigger/F01F02/bootstrap을 보존하고 신규 Building/Event0을 확인했다. dev probe/실건물 seed·사용자 값 변경은 없다. 사용자3000/9229 listener 없음·임의 종료0, 소유 API3001/PID69033(부모69031)와 웹5174/PID74767은 정상 종료됐다.

AC01~10 PASS로 구현·독립 QA·test/dev 보존 적용·사용자 수용을 마쳤다. [수동 확인 안내](../f18-intellij-check.md)의 사용자 보고와 자동 검사를 구분하며, 실제 예약 기능/영향이 구현됐다고 확대하지 않는다. 에이전트 Git stage/commit/push 미실행·사용자 staged 변경 보존, UI01/OPS04 별도 대기 유지다. 정량 사용량 집계 불가와 실제 반복 원인/예방은 Git 제외 로컬 분석 및 [검증된 교훈](../lessons-learned.md#f18-lock-deadline-01-리소스-잠금-대기-뒤-인증-기한-재확인)으로 분리했다.

승인 기록: 2026-11-24 사용자 **“PLAN-020 v1.0 승인합니다.”**를 수신했다. v1.0 전체 구현·기본 한도 내 검증·test/dev 보존 적용을 시작하며, 아래 미승인 표현은 초안 당시 이력이다. Git stage/commit/push·공개 배포·QA 초과 승인은 포함하지 않는다. [F18 API 계약](../contracts/F18-buildings-api.md)을 고정해 직렬 인계한다. OPS04 start만 있고 finish가 없는 기존 경계 충돌로 독립 정량 집계는 하지 않는다.

## 1. 목표·승인 상태

backend 초기 generate/build/선택3개/test migration/최소 실제 HTTP는 각각 최초1회 PASS였다. source 동결 후 읽기 전용 QA에서 건물 잠금 대기 중 세션·MFA 기한이 경과하는 경로의 최종 재검사 누락을 발견했고, owner가 코드 경로를 확인했다. Building 잠금 직후와 unique 대기 등을 지난 최종 commit 전 재검사를 추가하는 최소 보완·추가 build2·신규 시간 경계 검사 최초1회를 진행한다. 기존 통과 전체 검사는 반복하지 않는다. API/정책은 동일하므로 frontend 독립 구현은 계속하며 최종 통합은 복구된 backend 인계 후다. 실제 구버전 공격 재현을 수행했다는 의미로 확대하지 않는다.

시간 경계 보완 결과: build2 PASS에서 source/dist를 다시 동결했다. 신규 시간 경계 최초 실행은 합성 대기2.5초가 기존 DB2초 제한을 넘어503으로 실패했고, 제품 코드 변경 없이 helper 기한1초로 맞춘 동일 범위2회차에 PASS했다(2026-11-24T07:25:33.424Z). 실제 PG 대기 후 IDLE 수정/ABSOLUTE no-op의401, RECENT 전이·unique 대기 생성의403과 건물/이력 rollback을 확인했다. 기본 정상 검사·migration·선택 단위는 반복하지 않았다. [backend 최종 인계](../../backend/docs/f18-buildings.md)를 frontend/QA에 전달했다. API 필드 길이는 실제 서버/DB와 동일한 코드포인트 기준으로 계약을 구체화했다.

frontend 인계: [화면·DTO·DOM·실제 회차](../../frontend/docs/f18-buildings.md)에 따라 type1·선택10건1 PASS, 브라우저 기본 시간대 의존 한 곳을 Asia/Seoul로 고친 뒤 UTC SSR 영향 UI2·최종 build2 PASS다. 기존 controller9건은 반복하지 않았고 source를 동결했다. 소유 웹5174/PID74767과 최종 API3001/PID69033을 준비해 독립 QA로 인계했다. 실제 브라우저/시각·독립 경계·dev 적용·사용자 수용은 아직 남아 있다.

사용자 “다음 단계 진행해줘.”에 따라 [F18 체크리스트](../11-implementation-checklist.md#f18-건물-관리)를 계획한다. 선행 F08·F10과 인증 F11/F12/F15/F16/F17은 완료했다. **이 상세 계획의 구현 승인은 아직 없다.** 현재까지 문서·코드 조회, 기존 backend 담당자의 읽기 전용 검토와 이 계획 작성만 수행했다. 코드/테스트/실행 설정·설치·서비스·DB 변경은 하지 않았다.

전체 운영자는 건물을 등록·수정·비활성화·재활성화하고, 승인된 ACTIVE 회원은 모든 운영 중 건물을 조회하도록 한다. [SPACE-01/06/07](../02-functional-requirements.md#2-건물공간-관리), D-02~04·D-56, [도메인 기획](../05-domain-and-data.md), [보안 기준](../09-privacy-and-security.md)이 기준이다. [계획 Workflow](../../workflows/plan-feature.md)를 재사용하며 승인 후 구현·QA Workflow를 따른다.

## 2. 정책·범위

| 항목 | 상태 | 처리 |
| --- | --- | --- |
| 조직·이용 범위 | 기존 확정 | 한 회사의 여러 건물, 모든 ACTIVE 회원은 모든 운영 중 건물 조회·이용. 건물 관리자/회원별 건물 허용 목록 없음 |
| 등록 항목 | 사용자 확정 | 건물명 필수, 주소·위치 안내 선택 |
| 시간대 | 사용자 확정 | 모든 건물 Asia/Seoul 고정. 건물별 선택/수정·다국가 지원은 고도화 |
| 상태 전이 사유 | 사용자 확정 | 비활성화·재활성화 모두 직접 입력 필수, 각각 최대500자 |
| 초기 상태·삭제 | 승인 요청안 | 생성 시 ACTIVE. 삭제 API/버튼·물리 삭제 없이 INACTIVE로 운영 중단, 재활성화 가능 |
| 건물명 중복 | 승인 요청안 | 앞뒤/연속 공백을 정리하고 영문 대소문자를 무시한 이름 키로 회사 전체 중복 차단. 비활성 이름도 재사용 불가. 전각/약어 등 다른 표기를 임의 같은 이름으로 병합하지 않음 |
| 수정 범위 | 승인 요청안 | 이름·주소·위치 안내만 수정. 상태는 사유가 필요한 별도 명령, 시간대·ID·버전 직접 변경 금지 |
| 일반 조회 | 승인 요청안 | 운영 중 건물만 목록/상세. 비활성·없는 ID는 동일404. 비활성 이력·운영 사유는 전체 운영자만 열람 |
| 관리자 인증 | 기존 정책 재사용 | 관리 조회는 기존 운영자 MFA 완료, 쓰기는 fresh MFA·Origin/CSRF. RECENT5분/DEV_SESSION 예외·GOOGLE_TOTP·복구 제한 유지 |
| 기존 예약 영향 | 기존 요구·단계 분리 | 상위 건물 비활성은 향후 신규 예약 금지, 기존 예약 자동 취소/삭제 없음. 실제 영향 목록은 F33. 이번에는 미제공 상태로 표시하고 예약 수0·영향 없음으로 위장하지 않음 |

사용자 선택은 “건물명 필수, 주소·위치 안내 선택 (권장)”, “모든 건물 Asia/Seoul 고정, 다국가 지원은 고도화 (권장)”, “두 작업 모두 사유 필수·최대 500자 (권장)”이다. 승인 요청안은 이 버전 전체 승인 시 채택한다.

포함: 건물 목록·상세·등록·기본정보 수정·비활성화/재활성화·관리 이력, 본인 권한에 따른 메뉴/데이터 분리, 운영 상태 확인 공통 경계, test/dev 추가 migration·보존 검증·IntelliJ 수용.

제외: F19 층·F20 공간·사진·운영 시간/휴무·지도 API/주소 검색·좌표/파일 업로드·예약 생성·실제 예약 영향/취소·Slack·건물별 관리자/사용자 권한·다국가 시간대·삭제·배포. 문의 창구 보류와 서비스 이메일 변경 금지는 유지한다. 다른 기능의 운영자 개인정보 예외 열람 권한을 추가하지 않는다.

## 3. 현재 상태와 백엔드 설계

현재 Prisma에 Building/Floor/Space/Reservation은 없다. 새 buildings 모듈을 추가하고 기존 회원 관리·MFA·페이지/입력 검증 패턴을 필요한 범위만 재사용한다. 회원·운영자 읽기는 authenticate(false) 등 읽기 전용 경계를 사용해 건물 조회로 lastSeenAt/유휴 만료를 연장하지 않는다. 기존 touch=true Guard를 그대로 사용하지 않는다.

### 모델·검증·마이그레이션

- Building: UUID id, name(최대100자), nameKey(unique), address(nullable·최대300자), locationGuide(nullable·최대1000자), timeZone(Asia/Seoul), status(ACTIVE/INACTIVE), version(양의 정수·기본1), createdAt/updatedAt.
- name은 공백 정리 후 빈 값 금지, address/locationGuide는 비었으면 null. 이름/주소의 제어문자를 거절하고 위치 안내/사유는 개행·탭을 허용하되 NUL/기타 제어문자를 거절한다. HTML/Markdown 실행 없이 일반 텍스트로 표시한다. 서버가 nameKey를 계산하고 클라이언트의 키 입력은 받지 않는다.
- normalized nameKey의 DB UNIQUE로 동시 등록/이름 변경 중복도 차단한다. API 정규화와 DB 제약의 입력/기준을 첫 generate 전에 대조한다. id/timeZone은 변경 불가이며 실제 필드/상태가 바뀔 때만 version+1, version 위조·감소는 DB에서 거절한다. 실제 생성 후 version=1, 같은 기본정보 저장은 version/이력 증가0이다.
- BuildingEvent: id, buildingId, actorUserId, action(CREATED/UPDATED/DEACTIVATED/REACTIVATED), previousVersion/nextVersion, changedFields, reason(nullable), createdAt. 생성은 previousVersion=null/nextVersion=1, 상태 전이는 사유 필수다. 주소/위치 안내·이름 원문 전후 snapshot이나 actor 이메일을 복사하지 않는다. 운영자 이력 응답은 action/버전/변경 항목/사유/처리자 최소 이름·시각만 제공한다.
- 새 Prisma migration 하나로 두 모델·unique/시간대/상태·사유/버전 제약/인덱스와 필요한 runtime 권한을 추가한다. Building은 SELECT/INSERT/제한 UPDATE, BuildingEvent는 SELECT/INSERT만 허용하고 DELETE·이력 UPDATE는 부여하지 않는다. 기존 회원/인증/프로필/세션·기존 이력/권한을 보존한다. 기존 migration 수정/reset·초기 건물 자동 seed는 하지 않는다.

### 쓰기·잠금·상태

쓰기 초기 인증·MFA/CSRF·호출 제한 후 transaction에서 actor User → MFA → 본인 정렬 Session → 대상 Building 순으로 잠그고 현재 ACTIVE·SUPER_ADMIN·epoch·세션·fresh MFA를 다시 확인한다. 회원 관리용 전역 advisory lock을 이유 없이 복제하지 않는다. 등록/수정/상태 변경과 BuildingEvent는 원자 처리하며 실패 시 부분 저장을 남기지 않는다. 건물 변경은 계정 버전·세션·MFA·로그인 만료 기한을 바꾸지 않는다.

수정/상태 전이는 expectedVersion을 먼저 검사한다. stale 입력은 내용이 같아도409이며 재조회 후 다시 결정한다. 기본정보 no-op은200/이력0, 이미 목표 상태인 활성/비활성 명령은409/이력0이다. 등록 응답 유실 시 이름 유일성으로 중복 생성을 막고 목록/상세 확인을 안내한다. 모든 쓰기 자동 재전송0이다.

향후 예약 코드가 호출할 서버 전용 `운영 중 건물 확인` 경계를 둔다. 반드시 transaction의 해당 건물 공유 잠금과 현재 status 검사로 비활성화와 직렬화하도록 정의한다. F18의 독립 실제 PG 검사로 비활성 건물 거절을 확인하되 가짜 예약 endpoint/예약 행은 만들지 않는다. F19/F20/F33에서 건물→층/공간→예약 순서로 통합할 계약을 남긴다. 건물 재활성화가 개별 공간의 독립 비활성 상태를 자동 되돌린다고 설계하지 않는다.

## 4. API 계약안

승인 후 root가 `docs/contracts/F18-buildings-api.md`로 고정한다. 신규 경로이므로 기존 HTTP privatePrefixes에 `/api/buildings`와 `/api/admin/buildings`를 등록해 no-store를 적용한다. 기존 오류 envelope·CSRF/Origin·접근 제한을 재사용한다.

| 메서드·경로 | 요청·응답 |
| --- | --- |
| GET /api/buildings | `q?`,`limit?`,`cursor?` → `{items:[{id,name,address,locationGuide,timeZone}],nextCursor}`; ACTIVE 회원, 운영 중만 |
| GET /api/buildings/:id | `{building:{id,name,address,locationGuide,timeZone}}`; 비활성/없는 대상404 |
| GET /api/admin/buildings | `q?`,`status=ACTIVE\|INACTIVE\|ALL`,`limit?`,`cursor?` → `{items:[관리 DTO],nextCursor}`; 기본 ALL |
| GET /api/admin/buildings/:id | `{building:관리 DTO,reservationImpact:{state:'NOT_IMPLEMENTED'}}` |
| POST /api/admin/buildings | `{name,address,locationGuide}` →201 `{building:관리 DTO}`; 선택 필드는 생략/null 허용, ACTIVE로 생성 |
| PATCH /api/admin/buildings/:id | `{name,address,locationGuide,expectedVersion}` →200 `{building:관리 DTO}` |
| POST /api/admin/buildings/:id/deactivate | `{expectedVersion,reason}` →200 `{building:관리 DTO}` |
| POST /api/admin/buildings/:id/reactivate | `{expectedVersion,reason}` →200 `{building:관리 DTO}` |
| GET /api/admin/buildings/:id/events | `limit?`,`cursor?` → `{items:[관리 이력],nextCursor}` |

관리 DTO는 일반 DTO에 status/version/createdAt/updatedAt만 추가한다. 정상/관리 API를 분리해 일반 회원에게 관리 사유·처리자·비활성 정보를 내려준 뒤 CSS로 숨기지 않는다. query/body allowlist로 userId/role/회사/관리 범위·status/timeZone 직접 입력을 거절한다. PATCH는 선택 필드도 명시한 전체 기본정보 저장 방식이다.

검색 q는 trim 후최대100자·일반 텍스트 부분 일치, SQL parameter 사용·와일드카드 문자도 입력 문자로 처리한다. 페이지는 기본20/최대50, createdAt/id 안정 내림차순과 scope/actor/필터에 묶인 서명 cursor다. 날짜는 UTC ISO8601, 화면 시각은 한국 표준시로 표시한다. 읽기 user/IP별15분100회, 쓰기 user/IP별15분20회로 제안하며 기존 인증 예산은 초기화하지 않는다.

400 입력·UUID/필터·cursor 오류,401 세션,403 회원 상태/역할/MFA/CSRF,404 BUILDING_NOT_FOUND,409 BUILDING_NAME_CONFLICT/BUILDING_VERSION_CONFLICT/BUILDING_STATE_CONFLICT,429 호출 제한을 구분한다. 일반 endpoint에서 비활성의 존재 여부를 별도 오류로 누설하지 않는다. 없는 건물 이력 요청도 관리자404다. 예약 영향 미구현 상태는0건과 구분하며 F33 이후 실제 처리/실패 상태로 확장한다.

## 5. 화면·디자인·개인정보

ACTIVE 회원용 `/buildings`에서 운영 중 건물 목록·검색·기본 상세를 제공하고, `/admin/buildings`에서 관리자 상태 필터·등록·상세/편집·상태 변경·이력 탭을 제공한다. 탐색은 기존 권한 메뉴 패턴을 따르고 미완료 층/공간/예약 버튼을 작동하는 기능처럼 만들지 않는다.

UI01의 카드·제목/설명 위계·버튼·1440/360 반응형을 재사용한다. 목록/상세의 윗단을 맞추고 입력을 기본정보·위치 안내·운영 상태·변경 이력으로 구분한다. F16 교훈에 따라 공통 CSS의 직접 자식 구조·고정 grid 열을 확인하며 새 건물 화면에만 필요한 스타일을 적용한다. 이력 탭은 처음 선택할 때 바로 조회하고 수동 버튼은 새로고침 역할로 둔다.

주소/위치 안내 없음·빈 목록·검색 결과 없음·로드 실패·404·409·MFA 필요·권한 변경·세션 만료를 구분한다. 상태 변경은 현재 건물/전이/사유를 확인하고 명시 실행한다. 향후 예약 영향은 “예약 기능 도입 후 확인할 수 있습니다”처럼 사용자 관점으로 안내하며 구현 단계 ID나 허위0건을 표시하지 않는다.

계정/역할 전환·이탈 시 abort/generation으로 관리 상세·사유·이력을 폐기한다. 중복 클릭과 응답 유실 재전송을 막고 uncertain이면 명시 재조회한다. keyboard/label/오류 연결·초점·긴 건물명/위치 안내의 줄바꿈을 확인한다. 이력 사유에 불필요한 개인정보를 입력하지 않도록 짧게 안내하고 원문을 로그/URL/캡처에 복사하지 않는다. 외부 지도/지오코딩·사진·새 개인정보 수집·Slack/메일 전송은 없다.

## 6. 역할·순서·Tool

예상 수동 파일은 backend12~16개, frontend6~8개, QA3~5개, 공통 문서4~6개이며 Prisma 생성물은 별도다. 고정 API/운영 상태 계약이 여러 계층을 연결하므로 root 조율 아래 backend→frontend→독립 QA로 소스를 직렬 인계한다. 읽기 전용 검토만 독립 수행하며 같은 파일 작성자는 한 명이다.

| 단계 | 실제 담당·모델 | 소유 범위·산출물 |
| --- | --- | --- |
| 승인·계약·통합 | root·부모 설정 | docs/plans·contracts·체크리스트·공통 Workflow/효율 기록 |
| DB/API | backend_f08_resume·GPT-6.1 Sol high | backend/**만: buildings 모듈·schema/migration/생성물·HTTP privatePrefixes/오류·선택 tests/소유 fixture/보존 도구·docs |
| 화면 | frontend_f08_resume·GPT-6.1 Sol medium | frontend/**만: 건물 목록/관리·API/controller/타입·탐색·선택 tests/디자인/docs |
| 독립 검증 | qa_f08·GPT-6.1 Sol high | qa/**만: API 경합·보안/경계·실제 UI·qa/reports/F18/runs.md |

기존 Node/Nest/Prisma와 package의 build·선택 Node test, frontend typecheck/test/build, QA CDP/HTTP 도구를 재사용한다. F18 신규 스크립트는 승인 후 실제 파일/인자를 확인해 역할 폴더에서 실행하며 예정 이름을 실행 완료로 기록하지 않는다. 새 패키지/루트 잠금·도구/CI·별도 secret 생성은 필요 없다.

소유 fixture는 기존 F09/F17 회원·MFA와 F12 startApi/browser·fixture별 난수 HMAC을 재사용한다. F18 wrapper가 own 건물/event ID를 관리해 Event→Building→actor 순서로 정리하고 기존 baseline을 비교한다. 운영자 입력 권한과 조건 변경은 실제 API/명시한 합성 precondition을 구분한다. test DB15433/API3001/웹5174는 owner가 준비하고 dev15432/API3000/웹5173/Debug9229를 임의 종료하지 않는다. schema 변경 전 사용자 watch가 실행 중이면 자동 재시작 위험을 알리고 중지 확인을 받는다.

첫 generate/build 전에 schema 괄호·정규화/unique·SQL native 타입·fixture의 실제 상태코드/필수 DTO·FK cleanup·공통 CSS/DOM·REF01 가독성을 함께 대조한다. 진행 파일/로그 전체 반복 읽기 대신 경로·결과·회차로 인계하고 통과 검사를 다시 실행하지 않는다. 다른 역할의 간접 로그/캐시/설정 쓰기도 금지하며 필요 시 소유자에게 요청한다.

사용량은 [정책](../13-local-usage-metadata-policy.md)에 따라 시작 시 메타데이터 경계만 확인한다. OPS04 충돌이 지속되면 집계 불가로 기록하고 중복 수집/강제 종료/가짜 수치를 만들지 않는다. root만 Git 제외 `.cache/usage/F18/`에 최소 정성 분석을 남기며 본문·비밀·외부 전송·상시 감시는 금지한다. 역할별 실제 재실행 원인과 검증된 예방만 완료 후 Workflow에 반영한다.

## 7. 검증·수용 기준

| AC | 기대 결과 |
| --- | --- |
| AC01 | 필수 이름/선택 주소·안내/공백·길이/제어문자/일반 텍스트·Asia/Seoul 고정·추가 필드 거절 |
| AC02 | 정규화 이름 중복/동시 생성·이름 변경 중복409, 비활성 이름도 보호·계정/건물 데이터 부분 변경0 |
| AC03 | ACTIVE 일반 회원 모든 운영 건물만 조회, 비활성/없는404·관리 이력/사유 누출0·pending/recovery/임시 자격 차단 |
| AC04 | 직접/Google 운영자 기존 MFA/fresh 쓰기, 일반 회원/미완료 운영자/계정 변경 도중 권한 우회0·조회 idle 연장0 |
| AC05 | 수정 version+1/no-op0/stale no-op409, 동시 변경1승자·이력1, 상태 전이 사유500/이미 같은 상태409·실패 이력0 |
| AC06 | 비활성→일반 조회 제외·공통 예약 가능 경계 거절, 재활성→조회 복구. 기존 예약 자동 취소0·미구현 영향 가짜0건 표시0 |
| AC07 | actor 정지/역할 회수/epoch·세션 만료와 건물 처리 경합에서 최종 거절·부분 저장0. 상태 확인 공유 잠금과 비활성화의 순서 보장 |
| AC08 | 새 테이블/grants/unique/버전·사유/시간대 제약, 삭제·이력 변조 거절. test/dev 기존 회원·credential/identity/MFA/세션/기존 이력·권한 보존 |
| AC09 | 목록·상세·등록/수정·이력 자동조회·빈/오류/충돌·불확실 응답/중복0·late/계정 전환·1440/360·keyboard·윗단/긴 텍스트 layout |
| AC10 | IntelliJ 운영자 등록·수정·비활성/재활성·사유/이력 확인, 일반 회원 운영 건물 조회·비활성 제외/접근 제한 확인 |

개발자는 정책/DTO·실test PostgreSQL 최소 HTTP·보존 검사를 실행하고 독립 QA는 통과한 정상 흐름 전체를 반복하지 않는다. 동시 이름/버전·전이·actor 변경·검색/cursor scope·개인정보/권한과 UI 시각/지연·계정 전환을 추가한다. 고정 대역 UI·실제 PG/합성 인증과 사용자 IntelliJ 수용을 구분한다. 예약 API가 아직 없으므로 공통 상태 검사 통과를 실제 예약 충돌 검사 완료로 확대하지 않는다.

QA 한 명이 `qa/reports/F18/runs.md`를 단일 실행/회차 원본으로 관리한다. 동일 범위는 최초 실패 포함 최대3회·자동 retry0·성공 즉시 종료다. 실패 항목만 원인/최소 수정 근거로 재검증하며 담당자/명령/기능 이름으로 한도를 초기화하지 않는다. 4회차 이상은 기존 결과·남은 원인·최소 조치·범위/추가 횟수·예상 시간을 제시해 별도 승인받는다. 스타일만 고친 경우 동작 전체/type/build를 무조건 반복하지 않는다.

권한 우회·허위 예약 영향·비활성 건물 이용 허용·기존 회원/세션 손상·관리 사유 누출은 완료 차단이다. test→개발/독립 QA→dev 보존 적용→AC10 사용자 확인까지 충족한 뒤 F18을 완료 체크한다. [자기 개선 Workflow](../../workflows/self-improvement.md)와 같은3회 한도 안에서 검증된 교훈만 남긴다.

## 8. 환경·위험·복구

로컬 PostgreSQL Docker·Prisma Migrate와 기존 IntelliJ 실행을 유지한다. 새 외부 연동/비밀/메일/지도 서비스·공개 네트워크·비용·개발계 Docker 배포/이미지 변경은 없다. [환경/비밀 관리](../12-environment-and-secrets.md)의 비추적 .env·Git/Docker 제외·설정 로딩 기준을 재사용하고 원문을 읽어 출력하거나 덮어쓰지 않는다.

위험은 건물명 중복 경쟁, 상태 변경과 향후 예약 검사 경쟁, 주소/위치 안내의 긴 텍스트·관리 사유 노출, 기존 테스트 fixture의 신규 FK 정리 누락이다. DB unique/버전·상태 공유 잠금 계약·DTO 분리/일반 텍스트·own Event 우선 정리로 줄인다. test에서 소유 DB/이전 baseline/grants 보존을 먼저 검증하고 QA 후 dev에 적용한다. dev 전 사용자 서버가 실행 중이면 중지를 요청하며 임의 종료하지 않는다.

실패 시 적용된 migration/보존 상태를 확인하고 원인에 맞는 전진 수정을 검토한다. volume/reset/drop·실제 건물/이력 삭제·기존 세션 복원·비밀 출력으로 복구하지 않는다. 새 데이터가 생긴 뒤 무조건 이전 schema로 되돌리지 않는다. 파괴적 복구·중요 계약/정책/외부 영향 변경은 별도 사용자 승인 대상이다.

## 9. 검토·승인 요청

승인 요청은 **PLAN-020 v1.0 F18 전체 범위**다. 건물명 필수·주소/안내 선택·한국 시간대 고정, 전체 운영자 관리·모든 ACTIVE 회원 운영 건물 조회, 사유가 필요한 비활성/재활성·이력과 미래 예약 상태 검사 경계를 구현한다. 실제 층/공간·예약 영향은 다음 기능으로 분리한다.

승인 전 구현하지 않는다. 승인 후 공통 계약→backend/test→frontend→독립 QA→dev 보존→사용자 수용 순서로 진행하고 F19를 자동 구현하지 않는다. Git stage/commit/push·공개 배포·QA3회 초과는 승인 범위에 포함되지 않는다. push는 별도 사용자 승인을 따른다.

| 버전·날짜 | 내용 | 실제 승인 |
| --- | --- | --- |
| v1.0 · 2026-11-24 | 사용자3정책 선택·기존 확정 범위·읽기 전용 코드 검토를 반영한 상세 계획 | 구현 승인 없음 |
| v1.0 · 2026-11-24 승인 | 전체 구현·기본 한도 검증·test/dev 보존 적용 승인 | 사용자 “PLAN-020 v1.0 승인합니다.” |
| v1.0 · 2026-11-24 자동 검증 후 | 시간 경계·표시 보완/독립 QA·dev 적용·소유 서비스 정리 완료, 최초 입력 관측 원인 미확정 한계 보존 | AC10 IntelliJ 사용자 확인 요청·전체 완료 대기 |
| v1.0 · 2026-11-24 완료 | IntelliJ 사용자 보고로 AC10 PASS·F18 전체 완료. 추가 제품 검사/서비스/DB/Git 작업 없음 | 사용자 “확인하였습니다.” |
