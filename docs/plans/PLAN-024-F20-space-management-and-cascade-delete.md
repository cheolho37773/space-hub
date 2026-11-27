# PLAN-024 — F20 회의실·상담실 기본 관리와 건물·층 삭제

버전 **v1.2** · 작성일 **2026-11-25 KST** · 변경일 **2026-11-26 KST** · 작성자 orchestrator · 상태 **IN_PROGRESS — 구현/독립 QA 완료·IntelliJ 사용자 수용 대기**. 기존 승인·실행·실패 이력은 보존한다.

v1.2 추가 승인 기록: 2026-11-26 직전 모바일 다크 삭제창 재촬영1회(UI 누적5차) 요청에 사용자 **“승인 합니다.”**를 수신했다. QA helper 좌표계 최소 수정·소유 웹 준비/정리·사진1장만 허용하며 제품 코드/타입/build/API/DB 검증 반복이나6차 실행은 포함하지 않는다.

v1.1 추가 승인 기록: 2026-11-26 직전 삭제창 최소 수정·frontend 타입/빌드 각1회(누적2차)·남은 UI 추가1회(누적4차) 요청에 사용자 **“승인 합니다.”**를 수신했다. 이 한정 범위만 수행하며 추가5차·API/DB 재검증·Git push는 포함하지 않는다.

승인 기록: 2026-11-26 직전 PLAN-024 v1.0 F20 전체 승인 요청에 사용자 **“승인 합니다.”**를 수신해 이 버전의 전체 범위 승인으로 기록했다. backend→frontend→QA 직렬 구현에 착수한다. plan 파일은 착수 시 이미 사용자 staged 상태였으며 다른 문서/기존 F19 기록과 함께 보존한다. Git stage/commit/push·실제 dev 데이터 삭제는 수행하지 않는다. 아래 승인 전 표현은 작성 당시 이력이다.

## 1. 목표·승인 상태

사용자의 “다음 단계를 진행해주세요.”에 따라 [F20 체크리스트](../11-implementation-checklist.md#f20-회의실상담실-기본-관리)를 계획한다. F19는 사용자 **“F19 수동 확인 완료”** 응답으로 마감했다. F20 이름 중복은 사용자 **“같은 건물·같은 층에서만 중복 금지 (권장)”** 선택으로 확정했다(D-79). 건물·층의 모든 종속 데이터 cascade 삭제와 관련 데이터 경고/최종 확인은 D-76~78 확정 요구다.

이 문서는 **구현 승인 전 상세 계획**이다. 현재 작업은 문서·관련 코드 조회와 기획만 수행했다. 코드/테스트·설정 작성·설치·서버/DB 변경·실제 삭제를 시작하지 않는다. 승인 후에도 개발 검증의 삭제는 소유 test DB 합성 데이터만 사용하며 dev 데이터는 삭제하지 않는다.

기준은 [요구사항 SPACE-03·06~07](../02-functional-requirements.md), [결정 기록](../08-decisions-and-open-questions.md), [도메인](../05-domain-and-data.md), [UX](../03-screen-and-ux.md), [보안](../09-privacy-and-security.md)과 기존 [F18](../contracts/F18-buildings-api.md)/[F19](../contracts/F19-floors-api.md) 계약이다. [계획](../../workflows/plan-feature.md) → 승인 → [구현](../../workflows/implement-feature.md)·[QA](../../workflows/qa-feature.md)·[자기 개선](../../workflows/self-improvement.md)을 따른다.

## 2. 범위·정책

| 항목 | 상태·적용 |
| --- | --- |
| 공간 유형 | 기존 요구: MEETING_ROOM/CONSULTATION_ROOM |
| 이름 중복 | D-79 확정: 두 유형을 합쳐 같은 floorId에서 공백 정리·ASCII A–Z 대소문자 무시. 다른 층/건물의 동명 허용 |
| 기본 입력 | 승인 요청안: 이름1~100 Unicode 코드포인트, 수용 인원1~1000 정수, 위치/이용 안내 선택·최대1000자, 설비 선택 |
| 설비 | 승인 요청안: 공통 목록의 모니터/프로젝터/화이트보드/화상회의4개를 초기 migration으로 제공하고 다중 선택. 공통 목록 관리 페이지·자유 입력/사용자별 설비는 제외 |
| 수정·관계 | 승인 요청안: 이름/유형/정원/설비/안내 수정 가능. 소속 건물·층 이동은 제외. ID/버전/내부 필드는 서버 소유 |
| 운영 상태 | 승인 요청안: ACTIVE 생성, INACTIVE/ACTIVE 전이는 별도 명령. 양방향 사유 필수·최대500자. 직접 공간 삭제는 이번에 제공하지 않고 부모 삭제 시 cascade에 포함 |
| 일반 조회 | 기존 원칙: ACTIVE 회원은 모든 ACTIVE 건물의 ACTIVE 공간 메타데이터 조회. 상담실의 존재/설비와 예약 개인정보는 구분 |
| 상담실 비공개 | 승인 요청안: 상담실 예약 상세 기본 비공개(R-08)를 후속 예약 생성 경계에 명시. F20은 예약/참석자 데이터 자체를 만들거나 노출하지 않음. 회의실 제목/명단 공개 기준 Q-11은 F26 전 별도 결정하며 임의 확정하지 않음 |
| 비활성 부모 | 기존 F19 재사용: 관리 조회만 허용, 공간 생성/수정/상태 변경 차단. 회원에게 비활성/없는 부모·공간은 동일404 |
| 건물·층 삭제 | D-76~78 확정: ACTIVE/INACTIVE 여부나 종속 데이터 존재로 삭제를 금지하지 않음. 소속 하위 데이터 전체 cascade, 관련 데이터가 있으면 영향 경고와 취소/최종 삭제 |
| 관리자 인증 | 기존 정책: 관리 조회 MFA 완료·쓰기/최종 삭제 fresh MFA+Origin/CSRF. RECENT/DEV_SESSION·Google+MFA·복구/F11 제한 유지 |

F21 사진 업로드/저장소, F22 운영 시간, F23 검색 필터, F24 이후 예약·참석자·차단, Slack·보존 기간/파기 자동화·공개 배포는 제외한다. 해당 데이터가 아직 없으므로 미래 데이터까지 삭제 검증 완료라고 주장하지 않는다. 다만 각 기능 도입 시 cascade/삭제 영향 연결을 필수 수용 기준으로 남긴다.

## 3. DB·변경 보호

- `Space`: UUID id, floorId FK, name/nameKey, type, capacity, guide?, status, version, createdAt/updatedAt. 이름 UNIQUE는 `(floorId,nameKey)`, 조회용 부모/상태/안정 정렬 인덱스·type/capacity/version CHECK를 둔다. buildingId는 Floor에서 파생해 중복 저장하지 않는다.
- `Amenity`: UUID id, 안정 code, 표시명, sortOrder의 공통4개. `SpaceAmenity`는 `(spaceId,amenityId)` UNIQUE와 FK로 연결한다. 연결 삭제가 공통 설비 원본을 삭제하지 않도록 한다.
- `SpaceEvent`: 공간/actor ID, CREATED/UPDATED/DEACTIVATED/REACTIVATED, previous/nextVersion, changedFields, state reason?, createdAt. 원문 전후 안내·이름/설비 목록·이메일/IP/UA·토큰을 이력에 복사하지 않는다. 조회 UI/API는 F34로 연결한다.
- UPDATE/설비 연결/이력은 원자적으로 처리하고 실제 설비 변경도 Space.version을 한 번 증가시킨다. expectedVersion 검사는 no-op보다 먼저, 동일 값은 version/updatedAt/이력 불변. 실제 FK·CHECK·버전 보호 방식은 기존 DB 권한 경계와 함께 backend가 검증한다.
- 기존 Floor→Building, BuildingEvent→Building, FloorEvent→Floor와 신규 Space→Floor·SpaceEvent/SpaceAmenity→Space를 부모 삭제 cascade에 맞춰 변경한다. actor 회원·공통 Amenity 원본·다른 건물/층은 삭제하지 않는다.
- 관련 이력도 D-76~77의 종속 데이터 삭제에 포함한다. 현재 append-only/최소 권한이 부모 cascade를 막거나, 반대로 이력의 직접 임의 삭제를 열지 않도록 FK/권한/보호를 함께 검증한다. 기존 이력 UPDATE·부모 삭제와 무관한 임의 이력 DELETE 권한을 일괄 부여하지 않는다.
- 추가 Prisma migration으로만 적용한다. migration 자체는 기존 건물/층/이력/회원·세션을 삭제/수정하지 않고 기존 role/trigger·auth 데이터를 보존한다. test 검증 뒤 dev 보존 적용, reset/db push·기존 migration 재작성 금지다.

공간 변경·삭제는 기존 User→MFA→정렬 Session→Building→Floor→Space 순서를 유지하고 부모 존재/상태·현재 actor/세션/fresh를 transaction 안에서 검사한다. 건물 삭제는 자식 Floor/Space를 id 순서로 잠그고 모든 생성/수정 경로가 같은 부모 잠금 규약을 지켜 삭제와 신규 연결이 교차하지 않게 한다. FK/UNIQUE/부모 대기 뒤와 최종 commit 전 현재 시각의 기한을 재검사한다. 공간 변경은 Building/Floor 자체 version을 변경하지 않는다.

## 4. 공간 API 계약안

승인 후 root가 `docs/contracts/F20-spaces-and-deletion-api.md`를 작성한다. JSON 필드/오류를 고정하고 backend→frontend가 동일하게 사용한다.

일반 Space DTO: `{id,buildingId,floorId,name,type,capacity,guide,amenities:[{id,code,name}]}`. 관리 DTO는 여기에 `{status,version,createdAt,updatedAt}`만 추가한다. 시각은 UTC ISO, 내부 nameKey/이력/actor·DB 전체는 반환하지 않는다.

| 경로 | 입력·응답 |
| --- | --- |
| GET /api/amenities | `{items:[{id,code,name,sortOrder}]}`. 기존 인증 가능한 ACTIVE 회원만, 별도 쓰기 API 없음 |
| GET /api/buildings/:buildingId/floors/:floorId/spaces | limit?,cursor? → `{items:Space[],nextCursor}` |
| GET 위 경로/:spaceId | `{space:Space}` |
| GET /api/admin/buildings/:buildingId/floors/:floorId/spaces | status=ALL 기본/ACTIVE/INACTIVE,limit?,cursor? → `{items:ManagedSpace[],nextCursor}` |
| GET 관리 경로/:spaceId | `{space:ManagedSpace}` |
| POST 관리 목록 경로 | `{name,type,capacity,guide,amenityIds}` →201 `{space:ManagedSpace}` |
| PATCH 관리 경로/:spaceId | 같은 기본정보 + expectedVersion →200 `{space:ManagedSpace}` |
| POST 관리 경로/:spaceId/deactivate 또는 /reactivate | `{expectedVersion,reason}` →200 `{space:ManagedSpace}` |

관리 경로는 위 admin 목록 경로를 뜻한다. guide는null/문자열, amenityIds는 배열(빈 배열 허용), 중복/없는 ID는400. 알 수 없는 query/body·잘못된 UUID/범위·GET body도400. 목록 기본20/최대50, createdAt/id 안정 오름차순과 actor/건물/층/조회 종류/status에 묶인 서명 cursor를 사용한다. F23의 날짜/정원/설비 검색은 추가하지 않는다.

새 오류는404 SPACE_NOT_FOUND,409 SPACE_NAME_CONFLICT/SPACE_VERSION_CONFLICT/SPACE_STATE_CONFLICT와 기존 BUILDING_NOT_FOUND/FLOOR_NOT_FOUND/BUILDING_STATE_CONFLICT·401/403/429/503을 사용한다. path의 건물/층/공간 관계를 함께 검증하고 권한 확인 전에 존재를 누출하지 않는다. 조회/쓰기 제한은 기존 건물 예산을 재사용하며 endpoint 추가로 초기화하지 않는다.

## 5. 건물·층 삭제 API와 확인 흐름

| 경로 | 입력·응답 |
| --- | --- |
| GET /api/admin/buildings/:id/deletion-preview | `{target:{kind,id,name,version},impact,confirmationToken,expiresAt}` |
| GET /api/admin/buildings/:buildingId/floors/:floorId/deletion-preview | 위와 같은 구조, kind=FLOOR |
| DELETE /api/admin/buildings/:id | `{confirmationToken}` →204 |
| DELETE /api/admin/buildings/:buildingId/floors/:floorId | `{confirmationToken}` →204 |

impact는 현재 실제 존재하는 building/floor/space·설비 연결·건물/층/공간 이력 건수와 hasRelatedData를 구분한다. 삭제 대상 자체와 관련 데이터의 포함 기준을 계약에 명시하며 아직 없는 예약/사진/Slack을0건 처리 완료로 표시하지 않는다. 이력의 actor ID·이메일·개인정보 원문은 미리보기에 노출하지 않는다.

흐름은 **삭제 선택 → 실제 영향 조회 → 경고 확인창 → 취소 또는 최종 삭제**다. 관련 데이터가 있으면 대상 이름·함께 영구 삭제될 항목/건수를 명확히 경고한다. 관련 데이터가 없는 경우도 대상 확인은 제공한다. 기본 초점은 취소, Escape/바깥 닫힘은 삭제 요청0이다. 추가 이름 입력·브라우저 alert 연속 실행 같은 별도 절차는 도입하지 않는다.

confirmationToken은 기존 서버 HMAC을 분리된 용도로 재사용해 actor/세션·대상/관계 snapshot·발급 시각/5분 만료에 묶고 frontend 메모리에만 둔다. 새 비밀 설정은 없다. snapshot은 단순 대상 version/건수만이 아니라 자식 ID/버전·종속 이력/연결까지 포함해 같은 건수의 교체도 검출한다. 최종 삭제는 현재 권한/fresh/Origin/CSRF·서명/만료·잠금 후 snapshot을 다시 확인한다.

영향/대상이 달라졌거나 토큰이 만료되면409 DELETE_PREVIEW_STALE로 삭제하지 않고 새 영향과 재확인을 요구한다. 잘못된 토큰은400, 없는/타 부모 대상은404, 권한은기존403이다. 최종 확인창을 열었다는 클라이언트 flag만으로 삭제하지 않는다. 서버 transaction에서 한 번의 부모 삭제와 cascade가 모두 성공하거나 모두 rollback돼야 한다. 동일 토큰 재사용도 이미 없는 대상404이며 쓰기 자동 재시도는 하지 않는다.

F20이 실제 삭제하는 데이터는 현재 존재하는 Building/Floor/Space·종속 Event/SpaceAmenity다. 독립 회원/공통 설비 정의와 다른 건물·층은 보존한다. 미래 예약/참석자/사진/운영시간/알림 기능은 해당 migration·preview manifest·부모 잠금 규약·삭제 검증을 함께 추가해야 한다. DB 밖 파일/외부 메시지/백업의 처리 방식은 각 연동 단계에서 실제 도구/보존 정책과 함께 설계하며 이번 구현 완료로 위장하지 않는다.

## 6. UI·개인정보·실패 대응

- 기존 `/buildings`·`/admin/buildings` 건물 상세에 **공간** 탭을 추가한다(일반3/관리6탭). 층 선택 후 공간 목록·상세를 조회한다. 새로운 사이드 메뉴는 만들지 않는다. 공간 상세는 기본정보·설비·운영 상태를 카드/탭으로 구분하고 등록/수정 폼은 하나만 연다.
- 일반 회원은 ACTIVE 공간 메타데이터만 조회한다. 관리자는 층/이름/유형/정원·설비/안내를 분리해 입력하고 현재 층은 생성 후 이동하지 못하게 한다. 상담실 예약 개인정보를 예시로 표시하지 않는다. 예약 시간표/예약 가능 여부/가짜 예약 수는 추가하지 않는다.
- 건물 삭제는 기존 운영 상태 영역의 별도 삭제 동작, 층 삭제는 층 목록의 행 동작으로 제공한다. 상태 변경과 삭제를 구분하고 삭제 경고는 테마 토큰·키보드 초점/취소·모바일 긴 이름을 지원하는 dialog로 구성한다.
- 삭제 preview 조회 실패는0건/안전으로 표시하지 않고 최종 삭제를 막는다. DELETE 성공 후 대상/자식 선택·폼·cursor·preview를 폐기하고 부모/목록을 다시 읽는다. 응답 유실은 결과 불확실로 안내하고 명시 조회만 허용한다. 자동 DELETE 재전송·가짜 성공/로컬 목록만 삭제는 금지한다.
- 409는 최신 목록/preview를 다시 조회한 뒤 사용자 판단을 받는다. 계정/건물/층·탭 변경 때 이전 GET/POST/DELETE·폼/preview를 abort/generation으로 분리한다. 인증 상태 불확실·fresh 만료 시 기존 보호를 유지한다.
- 기존 UI02 상단/두 모드·44px/focus·2칸 들여쓰기와 scoped CSS를 유지한다. 새 개인정보·Slack/Google 외부 전송·환경변수/패키지·연락 창구·이메일 변경은 없다. 보안 로그의 기존 개인정보 최소화는 유지한다.

## 7. 역할·작업 순서·실행 도구

예상 수동 변경은 backend10~14파일·frontend6~8·QA4~5·공통 문서4~5개다(Prisma 생성물은 별도). 여러 역할에 걸친 DB/권한·API 변경이므로 병렬 분할하지 않고 root가 계약을 통일해 **backend→frontend→독립 QA**로 직렬 인계한다. 이전 담당자를 재사용하고 같은 파일은 활성 작성자1명만 수정한다.

| 담당 | 모델·소유 경계·결과 |
| --- | --- |
| root | 현재 세션 설정. docs/계약/계획·결정·수동 안내·판정/개선, 역할 코드 직접 수정 없음 |
| backend_f08_resume | GPT-6.1 Sol high. backend/**만: 모델/추가 migration·공간/설비/삭제 서버·선택 테스트·test fixture/서비스·인계 |
| frontend_f08_resume | GPT-6.1 Sol medium. frontend/**만: 건물 상세 연결/공간 UI/controller·삭제 dialog·관련 CSS·선택 테스트/서비스·인계 |
| qa_f08 | GPT-6.1 Sol high. qa/**만: 추가 경합/보안/삭제·브라우저/시각·회차/증거 |

기존 BuildingService 인증/잠금/시간 검사를 재사용하되 커진 기능은 필요한 공간/삭제 전용 모듈·policy로 분리하고 무관한 리팩터링은 하지 않는다. backend는 schema/제약·snapshot/토큰/잠금 순서·설비 변경 버전/이력을 첫 build 전에 대조하고 실제 API/명령/fixture를 확정해 인계한다. frontend는 그 뒤 실제 DTO/DOM에 맞춰 구현한다.

도구는 기존 Prisma Migrate·역할 package scripts·Node/Chrome를 재사용한다. backend `pnpm build`·새 선택 테스트 `node --test dist/tests/<실제F20파일>.js`·기존방식 test/dev 보존 migration·최소 실제 API driver, frontend `pnpm typecheck`·새 선택 파일만 Node 실행·`pnpm build`를 기준으로 실제 파일/인자를 소유자가 실행 전 확인한다. 새 의존성/루트 잠금·CI 변경은 없다. 기존 전체 auth/Google/UI02/F19 suite는 반복하지 않는다.

test DB는 기존 Docker healthy/포트·권한 맥락부터 확인해 불필요한 재시작을 피한다. API3001/웹5174는 각 역할 소유자가 준비·종료한다. 사용자3000/5173/9229는 조작하지 않는다. dev migration 전에 사용자 backend가 실행 중이면 중지 확인을 받은 뒤 보존 적용하고 재실행 시점을 안내한다. dev는 기존 데이터 비교만 하며 실제 건물/층/공간 삭제 probe·seed는 실행하지 않는다. 실제 dev 삭제는 사용자 본인이 테스트용 대상으로 UI 확인할 때만 수행한다.

OPS04 시작 경계 미종료로 독립 정량 집계 불가는 유지한다. `.cache/usage/F20/analysis.md`에 역할·실제 재작업/개선만 남기고 raw 로그 수집·중복 collector·강제 경계 종료·토큰/절감률 추정은 하지 않는다.

## 8. 검증·완료 기준

| AC | 필요한 검증 |
| --- | --- |
| F20-01 | test→dev 추가 migration의 현재 데이터/권한/trigger 보존. dev 삭제0. 공간/설비 연결·FK/check/unique·최소 권한과 cascade 범위 |
| F20-02 | 두 유형 생성/조회/수정·정원/설비/안내·D-79 중복/다른 층 동명·설비 변경 version·no-op/stale·상태 사유·관리/회원 DTO·cursor |
| F20-03 | 권한/Origin/CSRF/fresh·복구/F11·부모 비활성/관계·잠금/UNIQUE 대기 후 기한/역할 재검사·1승자/rollback |
| F20-04 | 합성 건물/층의 비어있음/종속 있음 preview·DELETE와 전 하위/event/link 삭제, 독립 회원/공통 설비/다른 건물·층 보존·원자성 |
| F20-05 | preview 후 이름/버전/자식 교체·같은 건수 교체/신규 연결·만료/세션 변경/변조·재사용 거부. 동시 생성/삭제·직접 이력 삭제 제한 |
| F20-06 | 공간 탭/폼·일반/비활성·삭제 경고의 정확한 대상/범위·취소/닫힘 DELETE0·최종확인 POST가 아닌 DELETE1회·성공/유실/409·계정/부모 전환 후기 폐기 |
| F20-07 | 1440/360 Light/Dark·긴 이름/정원/설비·dialog focus/Tab/Escape/취소·삭제 키보드, 대표 PNG 최대6장. 나머지는 실제 DOM 검사 |
| F20-08 | IntelliJ 사용자 실제 공간 등록/수정/상태와 테스트용 건물·층의 경고/취소/최종 삭제 확인 |

API/실PG·브라우저 대역·사용자 실제 수용을 구분한다. backend의 정상/제약/migration 증거를 QA가 재사용하고 추가 관계/preview 경합·보안/시각만 독립 확인한다. 신규 엄격 AuthState 대역은 access뿐 아니라 회원 상태·flag/expiry·MFA/assurance 조합까지 첫 실행 전에 대조한다. 잠금 fixture는 기존2초 DB 제한에 맞추고 실제 waiter를 관측한다. 개인정보·쿠키/confirmationToken/OTP·복구코드·실제 계정 데이터는 증거에 복사하지 않는다.

원본은 QA 단일 작성자의 `qa/reports/F20/runs.md`다. 동일 검증은 최초 실패 포함3회·자동retry0·성공 후 종료한다. 담당자/명령/문서 변경으로 초기화하지 않으며 실패한 범위만 근거 있게 재검증한다. 4차 이상은 원인/기존 결과·다음 조치/범위/횟수/예상시간을 제시해 별도 사용자 승인을 받는다. 사용자가 확인하기 전 전체 완료로 표시하지 않는다.

## 9. 위험·복구·승인 요청

이번에 중요한 위험은 cascade 누락/타 대상 삭제, preview 이후 데이터 변경, 이력 보호의 과도한 완화, 삭제 응답 유실의 중복 요청이다. 관계 manifest·명시 확인/서버 snapshot·부모 잠금·최소 권한·원자 rollback·자동 재전송 금지로 검증한다. 미래 테이블/외부 파일/알림/백업은 현재 테스트 범위와 분리한다.

migration 실패는 적용 상태/비밀 없는 로그를 확인하고 중단한다. 기존 migration 재작성·DB reset/강제 rollback은 하지 않는다. 파괴적 복구가 필요하면 별도 계획/승인을 요청한다. 개발 소스 복구도 이번 소유 변경에만 한정하며 사용자 staged/기존 변경을 덮어쓰지 않는다. F20 UI 삭제는 사용자가 경고 후 최종 확인한 테스트 대상을 실제로 삭제하는 기능이며 서비스 내 되돌리기를 제공하지 않는다.

**승인 범위는 PLAN-024 v1.0 F20 전체 범위**다. 공간 기본 관리와 기존 건물·층 cascade 삭제/경고 확인, test·dev 보존 migration·한도 내 QA·사용자 안내를 포함한다. 실제 사용자 데이터의 에이전트 삭제·공개 배포·Git commit/push·다음 F21·QA 초과 실행은 포함하지 않는다. 실제 승인 발언은 위 기록과 같다.

## 10. 실행 인계

착수 시3000 listener를 space-hub 백엔드로 판단해 dev migration을 보류했다. 2026-11-26 사용자 **“IntelliJ 백엔드를 중지했습니다”**를 수신해 test PASS 후 적용 직전 listener 재확인·dev 보존 migration을 수행하도록 backend에 인계했다. 이후 root가 lsof cwd로 확인한 결과 이 listener는 **별도 프로젝트**였으며 포트만으로 space-hub 프로세스로 분류한 초기 판단을 정정했다. 사용자 프로세스는 종료/기동하지 않았다.

dev 적용 절차 오류: backend는 재확인 명령의 결과를 판단하기 전에 같은 도구 블록에서 다음 dev migration을 이어 실행했다. dev1은2026-11-26T01:05:40.776Z/exit0/PASS, 기존 자료·auth·승인 변경 외 권한/제약/trigger 보존과 dev 삭제 probe0을 확인했다. 결과 PASS와 절차 위반을 분리한다. space-hub가 실행 중이었다고 확정하지 않으며 이미 적용한 migration을 반복하지 않는다. 이후 gate 확인과 변경 실행을 도구 호출 단계부터 분리하고 대상 cwd/PID를 확인하도록 개선한다. F20 test API3001은 별도로 준비하고, 사용자 수동 확인 시3000 충돌 처리는 사용자가 결정한다.

backend 내부 설계: 설비만 바꾸는 경우에도 Space.version을 정확1회 증가시키고 연결 테이블과의 정합성을 지키도록 응답 비노출 amenitySet과 deferred constraint 검증을 사용한다. 현재 Space/연결의 commit 상태를 검사하고 parent cascade로 Space가 소멸한 경우만 해당 검사를 생략한다. 내부 구현 선택이며 API/개인정보/환경변수·사용자 정책은 확대하지 않는다. 기존 BuildingService의 인증/트랜잭션 경계를 최소 재사용하고 전체 인증 구조는 재작성하지 않는다.

backend 결과: [최종 인계](../../backend/docs/f20-spaces-and-deletion.md)의 Prisma 생성1/build1/선택4건1/test migration1/실HTTP1/dev migration1은 기술적으로 최초 PASS했다. 공간/설비 변경·no-op/정확8필드preview·child 변경stale409·test 소유 건물/층의 실제204cascade와 독립 원본 보존·cleanup을 확인했다. dev gate 절차 오류는 위와 별도 기록했다. QA3001/PID49455(wrapper49453)/exec4212 ready200을 준비했다.

사용자가 다른 프로젝트3000을 유지하고 space-hub 개발 포트 변경을 선택해 별도 [PLAN-025 DEV02](PLAN-025-DEV02-development-api-port.md)를 승인받았다. backend dev3100 변경·누적 build2/config1/read-onlybind·health1은 완료됐으며 F20 사업 로직/DB 검사를 반복하지 않았다. frontend는 F20 UI와3100 proxy를 함께 반영하도록 직렬 인계했다. QA·실제 사용자 수용은 아직 대기이며 전체 완료가 아니다.

frontend 완료: [F20 인계](../../frontend/docs/f20-spaces-and-deletion.md)·[DEV02 인계](../../frontend/docs/dev02-api-port.md)에 따라 타입1·새 선택12건1(F20 10/proxy2)·공동 build1이 모두 최초 PASS했다. 관리6/일반3탭·단일 공간 폼/공통 설비/상태, 정확한 preview·native dialog·취소/204·부모/계정 세대 보호, dev/preview3100·QA3001 고정을 구현했다. 환경 override 수정 대상은0이며 실제 비밀/사용자 프로세스를 조작하지 않았다. JS532.67kB chunk 권고 경고는 기록하되 범위 외 분할·재빌드를 추가하지 않았다. QA웹5174/PID62994/exec82135 ready72ms와 기존API3001을 source 동결 후 독립 QA로 인계했다.

[F20·DEV02 수동 확인 안내](../f20-dev02-intellij-check.md)를 작성해 사용자에게 실제3100 재기동/연결·테스트용 건물/층의 공간/삭제 확인을 요청했다. 독립 API/브라우저·사용자 수용은 아직 대기이며 같은 검사로 두 계획을 중복 집계하지 않는다.

## 11. v1.1 추가 승인안 — 삭제창 Tab 경계 보완(F20-UI-FOCUS-01)

### 확인 결과·남은 문제

[F20 QA 원본](../../qa/reports/F20/runs.md)에 독립 API3그룹 최초 PASS·각 fixture/baseline 정리를 기록했다. 동일 건수의 child ID/연결 교체 stale409·actor/session/target 혼용400·실제 blocker 뒤 절대 세션 만료 DELETE401/자식 보존을 확인했다. DEV02는 strict backend 설정/프록시 연결 정적 검토를 통과했고3100 health를 반복하지 않았다.

UI 누적1차는 층 select 준비 WAIT_TIMEOUT으로 공간GET/쓰기/PNG0이었다. 입력의 정확 실패 원인은 미확정이며 제품 수정 없이 표준 value/change를 setup으로 명시했다. 누적2차는 공간 workflow를 PASS하고1440/360×Light/Dark PNG4장을 시각 PASS했지만, native dialog Tab 구간에서 평가가 중단됐다. 누적3차에 각 키/초점/인증 조회를 관측했다. Tab1은 취소→최종 삭제로 정상 이동했으나 **Tab2 뒤 window blur/focus 증가·session GET1→2·active BODY·auth bootstrap과 dialog/account 소실**을 재현했다. 기존 auth 변화 시 화면/preview 폐기 경로와 정합하며, native Tab 경계의 필수 검증은 실패다. browser chrome의 정확한 초점 대상까지 관측했다고 확대하지 않는다.

기본3회 한도는 모두 사용했다. 브라우저/profile/fixture는 정리했고 추가 코드 수정/4차 실행은 하지 않았다. 제품에 Tab 직접 닫기 코드는 없고 showModal·Escape 취소는 별개다. 실제 인증 변화 시 preview 폐기 정책을 없애는 우회 수정은 하지 않는다. 남은 것은 dialog 취소/Escape/최종 DELETE·stale/유실·late 및 dialog 대표 PNG2장이다. 이미 통과한 공간 workflow/API/PNG4는 반복하지 않는다.

### 최소 수정·검증 범위

1. frontend_f08_resume(Sol medium)가 **DeletionDialog.tsx**에서 Tab 경계만 보완한다. 현재 dialog의 활성·보이는 탭 대상을 기준으로 마지막→첫 대상, Shift+Tab 첫→마지막을 preventDefault+명시 focus로 순환시킨다. 단일 대상/동적 disabled도 고려하며 Ctrl/Alt/Meta의 브라우저/OS 단축키는 가로채지 않는다. Escape·취소·auth/session 변화 폐기·API/토큰/CSRF·다른 컴포넌트는 바꾸지 않는다. 새 라이브러리/전역 focus manager·관련 없는 스타일 수정은 없다.
2. 타입 검사와 production build를 **frontend 누적2차로 각각1회** 수행한다. 이벤트/초점 동작은 아래 실제 브라우저가 검증하며, 기존 controller 전체 unit/API/DB/DEV02 health는 반복하지 않는다. frontend 인계 문서에 변경과 실제 회차를 짧게 기록한다.
3. source 동결 뒤 qa_f08(Sol high)이 `qa/scripts/f20-browser.mjs 4 remaining`에 해당하는 **누적4차 단1회**를 실행한다. 동일 scope를 새 ID로 초기화하지 않는다. native Tab/Shift+Tab 경계 순환·Escape/취소/바깥닫힘 DELETE0·최종 native Enter DELETE1/204, stale 재확인/유실 명시조회·계정/부모 전환의 미도달 항목을 확인한다. 기존 diagnostic과 실패 증거는 보존하고 background 인증 조회가 예기치 않게 증가하지 않는지 함께 관측한다.
4. dialog의 desktop Light/360 Dark **PNG2장만** 새 revision에 추가한다. 기존 workflow PNG4와 합쳐 총6장으로 유지한다. type/build 성공 후 반복하지 않고4차 성공 시 즉시 종료한다. 실패하면 추가5차 전에 다시 사용자 승인을 요청하며 수정·재실행 루프를 계속하지 않는다. 준비/수정/검증 예상5~10분이며 환경 차단 시 분리 보고한다.

쓰기 경계는 frontend 코드/역할 문서·QA 실행기/원본·root 계획/개선으로 유지한다. 소유 QA웹5174만 frontend가 준비/정리하고 사용자3100/5173/9229·다른 프로젝트3000은 조작/요청하지 않는다. 실API/DB·migration·새 패키지·Git stage/commit/push·사용량 원본 수집은 없다. DEV02의 기존 통과 결과와 별도 사용자 수용은 그대로 보존한다. 복구는 이번 focus handler의 소유 변경만 대상으로 한다.

설계/정리 회수: frontend 담당자는 단일/알 수 없는 현재 초점·0개 후보·disabled/hidden/inert 변화를 고려하는 해당 handler와 역할 문서2파일만의 최소안을 읽기 검토로 확인했다. 실제 수정/검증은 하지 않았다. 소유 Vite5174/PID62994를 SIGTERM1회로 종료해 exec82135 exit143/listener없음을 확인했고 backend API3001도 이미 정리됐다. 추가 승인 전 모든 제품 실행 루프를 멈춘 상태다.

**승인 범위: PLAN-024 v1.1의 삭제창 초점 최소 수정 + frontend 타입/빌드 각1회(누적2차) + 미완료 UI 추가1회(누적4차).** 실제 승인 발언은 위 추가 승인 기록과 같다. 이번 추가 실행 후 성공 시 종료하며 미해결이면5차 전에 별도 승인받는다.

## 12. v1.2 추가 승인안 — 모바일 다크 삭제창 사진1장

v1.1 결과: frontend2파일 최소 patch 후 타입2/build2가 각각1회 PASS했다. 승인된 UI4 remaining은2026-11-26T02:04:32.486Z/exit0으로 **기능 PASS**다. native Tab4회·Shift+Tab 경계에서 focus1/blur0/session GET1을 유지했고 Escape/취소/바깥 클릭 DELETE0·native Enter DELETE1/204·비활성 층 삭제·stale/유실/errors/late를 확인했다. 기존 공간 workflow/API/DEV02 검사는 반복하지 않았다.

사진 직접 검토에서는 desktop 삭제창은 PASS했으나 **360×1000 다크 사진이 잘려 시각 미완료**다. 현재 capture helper의 modal 분기는 문서 원점 `clip={x:0,y:0,...}`과 captureBeyondViewport=true를 고정했고, 직전 trigger scrollIntoView가 있는 상태에서 viewport와 문서 좌표를 혼용했다. 당시 scrollX/Y·modal rect를 저장하지 않아 정확한 offset을 사후 확정하지는 않는다. 원본 사진에는 dialog 상단이 y약885부터 보이고1000에서 잘려 건수·버튼 영역이 없다. 제품 기능 PASS와 촬영 준비 FAIL을 분리한다.

추가 승인 요청 범위는 **모바일 다크 삭제창 사진1장만의 UI 누적5차 단1회**다. qa_f08(Sol high)이 기존 실행기에서 합성 dialog 준비만 수행한다.360px/다크를 먼저 맞추고 삭제창을 연 뒤 modal rect가 viewport 안에 있고 필요한 내용/버튼이 보이는지 안전 수치·boolean으로 확인한다. `Page.captureScreenshot`은 modal 캡처에서 **clip을 생략하고 captureBeyondViewport=false**로 현재 viewport만 촬영한다. email/비밀 마스킹·token 미노출·font 준비를 유지한다. 현재 실제 좌표는 이번에 관측하며 원인값을 임의 보정하지 않는다.

새 사진은 별도 revision에1장만 저장하고 직접 검토한다. 기존 대표5장+새 모바일1장으로 유효 대표6장을 구성하며, 잘린 원본1장을 보존해 실제 파일은총7장이다. native 키보드/CRUD/오류/late/API/DB·type/build·DEV02 health는 전부 반복하지 않고 제품 코드도 수정하지 않는다. QA는 helper/회차·사진만, frontend는 소유 웹5174 준비/정리와 역할 문서만, root는 계획/판정·개선만 변경한다. 사용자3100/5173/9229·다른 프로젝트3000·backend3001은 건드리지 않는다.

기존 Chromium/profile은 정리됐고 새 실행도 종료 후 제거한다. 소유 Vite는 frontend가 미사용/PID/cwd gate를 먼저 회수한 뒤 별도 호출에서 준비하고 본인 PID만 종료한다. 사진 준비/검토 예상2~3분(웹 준비 별도)이다.1회 성공하면 종료하고 실패 시 추가6차 전 사용자 승인을 받는다. 원본은 `qa/reports/F20/runs.md`이며 기능 성공·촬영 실패와 각 실제 회차를 보존한다. 사용자 IntelliJ 수용도 별도 대기다.

**승인 범위: PLAN-024 v1.2, 모바일 다크 삭제창 재촬영1회(UI 누적5차)와 QA helper의 좌표계 최소 수정·소유 웹 준비/정리.** 실제 승인 발언은 위 추가 승인 기록과 같다. 추가 기능/제품 코드·데이터 삭제·마이그레이션·타입/빌드·Git push는 포함하지 않는다. 성공 후 종료하고 미해결이면6차 전에 별도 승인받는다.

v1.2 결과: 승인된 `node qa/scripts/f20-browser.mjs 5 capture-mobile-dialog` 단1회가2026-11-26T02:18:41.237Z/exit0 PASS했다. 현재360×1000·scrollX0/scrollY733·modal rect(18,151.6875)~(342,848.3125)를 실제 관측하고 clip 없이 viewport만 촬영해 경고/7건수/2버튼의 전체 시각을 확인했다. 과거4차의 미측정 좌표로 확대 해석하지 않는다. 대표6장과 잘린 원본1장(총7파일)을 보존했고 기능/API/DB/type/build/health는 반복하지 않았다. 원본은 [F20 QA](../../qa/reports/F20/runs.md), 새 사진은 qa/artifacts/F20/delete-dialog-viewport-5-360-dark.png다.

소유 Vite5174/PID87769는 metadata/listener 판단 후 별도 SIGTERM으로 종료했고 exec7380 exit143/listener없음을 확인했다. API3001·read-only3100 하네스와 Chrome/profile/fixture도 이미 정리됐다. **F20-01~07 자동/시각 검증 완료, F20-08 실제 IntelliJ 수용 대기**다. DEV02도 실제5173→3100 사용자 수용 전 전체 완료로 표시하지 않는다. Git stage/commit/push는 수행하지 않았다.
