# F18 건물 관리 — backend 인계

기준은 [PLAN-020 v1.0](../../docs/plans/PLAN-020-F18-buildings.md)과 [API 계약 v1.0](../../docs/contracts/F18-buildings-api.md)이다. 2026-11-24 backend 구현·제한 검증 완료, **시간 경계 최소 보완을 포함한 build2 기준 source/dist 동결**이다. 독립 QA 후 root 요청에 따른 dev15432 적용·보존 검사도 최초1회 PASS다. 실제 건물 seed·사용자 계정 변경·외부 Google/지도/예약 실행은 없다.

## 구현 파일·동작

- `src/modules/buildings/building-policy.ts`: 입력 allowlist, 공백 정리/ASCII A–Z 소문자 nameKey, 코드포인트 길이·제어문자, 선택 항목 null, positive safe-integer version, literal 검색.
- `building.service.ts`, `building.controller.ts`: 일반/관리 목록·상세, 생성201, 수정200, 상태 전이200, 관리자 이력. 모든 경로 authenticate(false), 읽기·쓰기 모두 세션 기한/lastSeen 불연장. 운영자 읽기는 valid MFA, 쓰기는 fresh MFA+Origin/CSRF. 기존 DEV_SESSION/GOOGLE_TOTP·F11/복구 제한은 기존 인증 경계를 재사용한다. 기존 공통 Guard의 touch 동작을 변경하지 않았다.
- `building-availability.ts`: 서버 전용 `requireOperatingBuilding(tx,id)`가 실제 `FOR SHARE` 후 ACTIVE를 검사한다. 미존재404 BUILDING_NOT_FOUND, 비활성409 BUILDING_STATE_CONFLICT다. 호출자는 인증/actor 잠금 뒤 같은 transaction을 유지하고 향후 Building→Floor/Space→Reservation 순서를 따라야 한다. 실제 예약 생성·취소·충돌 검사를 구현한 것으로 해석하지 않는다.
- `prisma/schema.prisma`, `prisma/migrations/20261124020000_f18_buildings/migration.sql`, 생성 Prisma: Building·BuildingEvent만 추가한다. 이름 UNIQUE는 비활성도 유지한다. timeZone=Asia/Seoul, 최초 ACTIVE/version1, 실제 기본정보/상태 변경만 DB version+1, no-op0. id/timeZone/createdAt/version 수동 변경을 보호한다. Building runtime SELECT/INSERT와 업무 컬럼만 UPDATE, DELETE 없음. Event SELECT/INSERT만 허용한다.
- `app.module.ts`, `common/http/error.filter.ts`, `common/http/configure.ts`: DI/오류와 `/api/buildings`, `/api/admin/buildings` no-store prefix 추가. 기존 인증/회원/계정 서비스 로직은 변경하지 않았다.
- `tests/f18.test.ts`, `scripts/f18-{migration-check,qa-fixture,qa-driver}.mjs`, F12 fixture의 테스트 전용 BuildingService 진입 대기 helper.

API/DB 이름 정규화는 같은 ECMAScript 공백 목록으로 trim/연속 공백을 단일 공백으로 바꾸고 ASCII A–Z만 소문자로 만든다. 전각·비ASCII 대소문자·약어를 병합하지 않는다. SQL nameKey는 C collation UNIQUE다. 이름/주소는 제어문자를 거절하고 위치 안내·사유는 개행/탭만 허용한다. 입력/DB 길이는 코드포인트 기준이다. 일반 텍스트이며 원문 전후 snapshot을 이력에 복사하지 않는다.

쓰기 transaction은 User→MFA→본인 정렬 Session→대상 Building 순서다. 최종 actorInTransaction과 ACTIVE/운영자/MFA/fresh/epoch 검사를 다시 수행한다. F09 회원 관리용 advisory를 복제하지 않았다. 이름 중복 DB 충돌은409, expectedVersion을 no-op 전에 비교하여 stale no-op도409, 같은 목표 상태 명령도409다. 변경과 최소 Event는 원자 처리한다. 건물 변경은 authVersion/statusVersion/profileVersion·MFA·세션 family/쿠키/기한을 바꾸지 않는다.

후속 정적 검토에서 Building 잠금 대기 후 시각이 지난 경계를 발견했다. 수정/전이는 대상 잠금 획득 직후 같은 actor 검사를 다시 호출하여 no-op에도 현재 만료/freshness를 적용한다. 생성/수정/전이는 Event 저장 후 commit 직전에도 같은 검사를 호출하여 이름 UNIQUE 대기까지 원자 rollback한다. 이미 선점한 actor User/MFA/Session만 재확인하며 역순 신규 잠금을 추가하지 않는다. API·DB 정책은 변경하지 않았다.

## 실제 DTO·API

일반 DTO는 `{id,name,address,locationGuide,timeZone}`다. 관리 DTO는 여기에 `{status,version,createdAt,updatedAt}`만 추가한다. 주소/안내는 null, 시간은 UTC ISO8601이다. nameKey/관리 사유·처리자/계정 이메일은 일반 DTO에 없다.

| 요청 | 실제 입력 | 성공 응답 |
| --- | --- | --- |
| GET `/api/buildings` | q?, limit?, cursor? | `{items:[일반 DTO],nextCursor}` ACTIVE만 |
| GET `/api/buildings/:id` | 없음 | `{building:일반 DTO}` 비활성/미존재 동일404 |
| GET `/api/admin/buildings` | q?, status=ACTIVE/INACTIVE/ALL?, limit?, cursor? | `{items:[관리 DTO],nextCursor}` 기본ALL |
| GET `/api/admin/buildings/:id` | 없음 | `{building:관리 DTO,reservationImpact:{state:'NOT_IMPLEMENTED'}}` |
| POST `/api/admin/buildings` | `{name,address?,locationGuide?}` | 201 `{building:관리 DTO}` |
| PATCH `/api/admin/buildings/:id` | `{name,address,locationGuide,expectedVersion}` | 200 `{building:관리 DTO}` |
| POST `/api/admin/buildings/:id/deactivate` | `{expectedVersion,reason}` | 200 `{building:관리 DTO}` |
| POST `/api/admin/buildings/:id/reactivate` | 같은 전이 입력 | 200 `{building:관리 DTO}` |
| GET `/api/admin/buildings/:id/events` | limit?, cursor? | `{items:[{id,action,previousVersion,nextVersion,changedFields,reason,actor:{id,name},createdAt}],nextCursor}` |

생성 선택 항목은 생략/null 가능, PATCH는 null 또는 문자열을 명시한다. 공백 선택 값은 null이다. 이름100/주소300/안내1000/전이 사유500자이며 두 전이 사유 모두 필수다. timeZone/status/id/nameKey/권한/회사 등 추가 body/query는400이다. GET 본문도400이다. 관리자 권한은 대상 조회보다 먼저 검사한다.

q는 trim 최대100자, name/address/locationGuide의 문자 부분 검색이며 `%`, `_`, `\`도 literal이다. 페이지 기본20/최대50, createdAt/id 내림차순이고 cursor는 actor·일반/관리 읽기 종류·q·status 또는 building별 events에 묶어 서명한다. 읽기100/쓰기20회는 각각 user/IP·15분 예산이며 기존 인증 예산을 초기화하지 않는다.

기존400/401/403/429/503 envelope를 유지한다. 신규404 BUILDING_NOT_FOUND,409 BUILDING_NAME_CONFLICT/BUILDING_VERSION_CONFLICT/BUILDING_STATE_CONFLICT를 구분한다. 예약 영향은 미구현 상태만 반환하며 count0 또는 영향 없음으로 표시하지 않는다. 삭제 endpoint·층/공간·지도·건물별 접근 권한은 없다.

## 실제 검증·공유 회차

cwd `backend/`, 캐시 `.cache/F18/`. 최초 정상 범위는 각1회 PASS 후 종료했다. 새 시간 경계 발견에 필요한 build2와 해당 범위만 추가 검증했다. test runner는 build를 내장하지 않으며 별칭 typecheck로 build 회차를 우회하지 않았다. 기존 F11/F15/F16/F17 성공 suite·첫 최소 HTTP·migration·선택 단위는 반복하지 않았다. 자동 retry0이다.

| 범위 | 실제 명령 | 결과 |
| --- | --- | --- |
| schema 생성 | `node scripts/db.mjs generate dev` | 1 PASS, DB 적용 없음, `generate-1.log` |
| build | `node scripts/backend.mjs build` | 누적2회 모두 PASS. 최초 `build-1.log`, 시간 경계 보완 후 최종 `build-2.log` |
| 선택 단위 | `node scripts/backend.mjs test dist/tests/f18.test.js` | 1 PASS/3 tests, `selected-1.log` |
| 실제 test PG migration/보존·제약 | `node scripts/f18-migration-check.mjs test` | 1 PASS, 2026-11-24T07:17:05.565Z, `migration-test-1.log` |
| 실제 Nest/test PG 최소 HTTP | `node scripts/f18-qa-driver.mjs smoke test` | 1 PASS, 2026-11-24T07:17:38.117Z, `http-1.log` |
| 새 잠금 대기 후 시간 경계 | `node scripts/f18-time-boundary-check.mjs test` | 누적2회: 최초 준비 실패, 최소 대기 조정 후 2차 PASS 2026-11-24T07:25:33.424Z, `time-boundary-1.log`/`time-boundary-2.log` |
| QA 후 dev PG migration·보존 | `node scripts/f18-migration-check.mjs dev` | 최초1회 PASS, 2026-11-24T07:58:07.804Z, `migration-dev-1.log`, dev probe 없음 |

첫 generate/build 전에 schema/SQL native UUID·공백 정규화 UNIQUE·실제 DTO·201·fixture namespace·Event→Building→actor FK 정리·REF01·epoch/기한 보존을 정적으로 대조했다. 신규 8파일 공백 정리는 token 동일성을 확인하여 첫 build 전에 끝냈다. 관련 mjs 문법 검사와 수동 작성 파일 공백 검사를 통과했다.

선택 단위는 공백/ASCII key·Unicode 별도·코드포인트 길이/빈 선택 값/사유, 권한·timeZone·상태 주입과 제어문자/길이/버전, literal 패턴과 서명 cursor scope를 확인했다.

test migration은 소유 DB identity·migrator를 확인하고 기존 모든 app 자료(신규 테이블·자체 actor 제외)·table/column grants·CHECK·trigger·F01/F02/bootstrap을 전후 비교했다. **현재 profileVersion/family/epoch 값을 그대로 비교**하며 F16 최초 default/backfill 가정을 재사용하지 않는다. 신규 행0, limited update/삭제 거절·event append-only, API/DB 정규화 벡터, 비활성 이름 UNIQUE, version/no-op, 고정 시간대·잘못된 event/사유 거절은 소유 rollback에서 확인했다. probe/actor 정리 후 baseline 일치다.

최소 HTTP는 실제 직접 운영자 MFA 완료 후 생성/목록·상세·수정/no-op/stale·비활성/재활성·사유·이력, 일반/관리 DTO/no-store, `%_\` literal 검색·서명 페이지, 일반회원/미완료 운영자/대기회원 거절, 비활성 공통 공유잠금 경계 거절/복구를 확인했다. 모든 읽기/쓰기 후 세션 기한·MFA·세 가지 계정 버전 불변, own cleanup/baseline PASS다. 공통 경계의 **동시 공유잠금/비활성화 직렬화**는 독립 QA 추가 범위이며 실제 예약 완료 근거가 아니다. Google 운영자 추가 경계도 QA가 기존 서명 합성 OIDC로 검증할 수 있다.

최초 최소 HTTP는 build1 근거이며 변경된 시간 경계는 build2로 따로 검증했다. 시간 경계1차는 합성 deadline 2.5초가 기존 Prisma statement_timeout/query_timeout 2초를 넘어 IDLE 첫case에서503으로 끝났다. 기존 timeout을 약화하지 않고 fixture deadline만 1초로 조정했다. 제품 소스 추가 수정·build3 없이 2차에 실제 PG waiter를 관측하고 만료60ms 후 해제하여 IDLE 수정401/ABSOLUTE no-op401/RECENT 만료 전이403을 확인했다. 모두 Building/version/Event 불변이며 이름 UNIQUE에 실제 대기한 생성도 freshness 만료403과 Building/Event rollback을 확인했다. cleanup/baseline PASS, 동일 시간 범위 잔여 기본1회이며 성공 후 종료했다. 첫 실패를 새 이름으로 초기화하지 않는다.

## QA fixture 실제 사용

`scripts/f18-qa-fixture.mjs`의 `createBuildingFixture()`가 기존 F12/F11/F09/F17 합성 회원·OTP·브라우저·Nest API를 재사용한다. 그룹별 하나를 순차 사용하고 요청/hold가 끝난 뒤 반드시 close한다. fixture별 난수 AuthConfig HMAC으로 기존 quota만 분리하며 제한값·전역 counter 삭제는 변경하지 않는다. 실제 Google 키는 불필요하다.

```js
const fixture = await createBuildingFixture();
const { origin, port } = await fixture.startApi({ port: 0, sink: safeSink });
const admin = await fixture.create({ role: 'SUPER_ADMIN' });
const browser = fixture.browser();
// 기존 browser.auth(...)로 login/MFA; 일반 경로는 browser.request('/api/...', ...).
const input = { name: fixture.name('synthetic'), address: null, locationGuide: null };
const result = await browser.request('/api/admin/buildings', 'POST', input);
const id = result.body.building.id;
const state = await fixture.inspectBuilding(id);
await fixture.operating(id);
const release = await fixture.holdOperating(id);
// release.entered는 실제 requireOperatingBuilding + FOR SHARE 진입 완료다.
// 다른 요청이 잠금에 대기하는지 release.waiting() boolean으로 확인할 수 있다.
await release();
await fixture.close();
```

- `name(suffix='building')`는 F18 소유 prefix를 붙인다. **모든 성공 건물 생성/변경 이름은 이 helper의 namespace를 유지**한다. `buildingNamespace`는 F18 검색/정리용이며 기존 `namespace`는 합성 Google subject용 F12 namespace 그대로다. 서로 섞지 않는다. prefix를 포함하여 이름100자 한도를 지킨다.
- `browser(copyFrom?)`: 기존 쿠키/CSRF 메모리 브라우저이며 `request(path,method='GET',body?,headers?)` → `{status,body,headers}`다. 생성201 응답의 own id를 기록한다. 응답 유실 시에도 고유 nameKey prefix로 소유 id를 수집한다. 원문 cookie/token을 로그나 tool에 전달하지 않는다.
- `inspectBuilding(id)` → `{id,status,version,events:[{action,previousVersion,nextVersion,changedFields}]}`; 원문 이름/주소/안내·사유·인증정보는 반환하지 않는다. own id만 허용한다.
- `operating(id)`는 실제 Prisma runtime transaction에서 공통 `requireOperatingBuilding`을 호출한다. `holdOperating(id)`는 같은 실제 공유잠금을 유지하고 release 함수(비동기), `.entered`, `.waiting():Promise<boolean>`, `.done`을 제공한다. 최대20초 내 해제한다. waiting은 실제 해당 backend PID에 차단된 waiter 존재 여부이며 sleep 증거가 아니다.
- 기존 F12 fixture 확장의 `holdBuildingAction(userOrId)` → 동기 release 함수+`release.entered:Promise<void>`. 실제 BuildingService.initial 인증/MFA/CSRF/quota 완료 뒤 final tx 전에 1회 대기한다. `changeAccountActor(userOrId,{status?,role?})`와 결합해 최종 actor 재검사를 검증할 수 있다. **DB lock wait 증거는 아니다**. `ageFresh`, `otp`, `accountState`, `attachIdentity`, `holdExchange` 등 기존 함수 서명을 유지했다.
- `prepareBuildingDeadline(userOrId,kind,milliseconds=1000)`는 own 검증된 세션만 변경하는 합성 precondition이다. kind는 IDLE/ABSOLUTE/FRESH, 허용 milliseconds는1000~10000이며 `{expiresAt}`를 반환한다. FRESH는 RECENT 만료만 가까이 두고 기기/증명 버전은 유지한다. 기존 DB statement/query timeout2초를 바꾸지 않으므로 실제 대기 검증은 기본1초로 충분한 여유를 두어야 한다. 실제 사용자 또는 운영 정책 변경 기능이 아니다.
- `holdBuildingName(name)`은 F18 namespace 이름의 소유 미확정 INSERT로 UNIQUE 대기를 만들고, 비동기 release에서 항상 ROLLBACK한다. `.waiting():Promise<boolean>`은 실제 blocker PID의 waiter 존재다. 가짜 Event를 만들거나 커밋하지 않는다. 시간 경계2차에서 사용·정리 PASS다.
- close는 hold 해제→own BuildingEvent→Building→기존 fixture actor 순서다. 전체 기존 건물/event baseline과 기존 인증 baseline을 비교한다. smoke에서 실제 FK cleanup/baseline PASS다. 타인/기존 건물을 삭제하지 않는다. fixture 요청은 모두 await하여 완료한 뒤 close한다.

독립 QA 추가 범위: 동시 이름/버전 1승자·반대 전이 경합, 최종 actor 상태/role/epoch/세션/시간 경계, 실제 shared-lock 대기/비활성화 순서, Google 운영자/복구/F11 제한, actor/필터/cursor 오용·관리 사유 미노출, UI account generation/late·uncertain/중복·1440/360/키보드. 개발자가 통과한 정상 흐름 전체는 반복하지 않고 원본 `qa/reports/F18/runs.md`에 공유 회차로 통합한다.

최종 root 인계 기준 독립 API races/actors/isolation 각 최초 PASS·fixture3개 close/baseline PASS다. UI1의 기존 자동 PASS 항목은 재사용했고 create 입력 관측 실패(원인 미확정)·긴 이름 badge 시각 결함만 최소 보완 후 미완료 create/errors/late+badge UI2 PASS·PNG 직접 검토를 완료했다. 기존 API/시간 경계/완료 UI 전체를 반복하지 않았다. 모든 fixture/Chrome/profile/요청 사용 종료 통보를 받은 뒤 아래 서비스 정리와 dev 적용을 실행했다. QA 원본은 QA 담당자가 관리한다.

## 서비스 종료·dev 적용

최초 ordinary API PID62473/wrapper62471/session76240은 시간 경계 수정 전에 소유 명령을 재확인한 뒤 SIGTERM으로 정상 종료했고 listener 없음 확인했다. 최종 ordinary API는 `node scripts/backend.mjs start test > .cache/F18/api-build2-test.log 2>&1`로 build2/test15433에서 준비했다. API PID **69033**, wrapper PID **69031**, exec session **61892**, cwd `/Users/jason/sourceCode/space-hub/backend`, listener `127.0.0.1:3001`, ready endpoint200을 확인했다. 최종 QA 사용 종료 후 PID/부모/cwd/실제 명령을 재확인하고 `kill -TERM 69031`로 본인 wrapper/API만 정상 종료했다. 이후 `lsof -nP -iTCP:3001 -sTCP:LISTEN` 출력0/exit1로 listener 없음 확인했다. 기존 사용자3000/5173/9229는 조작하지 않았다.

ordinary 서비스는 기존 test 설정을 사용한다. Google 합성 프로토콜은 fixture가 준비하는 별도 loopback port·RS256 transport를 사용한다. 사용자 `.env`·Google 설정을 읽어 출력하거나 덮어쓰지 않았다.

**dev15432 migration 최초1회 PASS.** 독립 QA 완료 후 root 요청을 받아 먼저 사용자3000/9229 listener를 확인했다. `lsof -nP -iTCP:3000 -iTCP:9229 -sTCP:LISTEN` 출력0/exit1로 실행 중인 listener가 없어 사용자 프로세스 종료 없이 진행했다. 기존 도구의 dev 분기·하위 deploy 명령·identity/보존·합성 probe 미실행 조건을 읽기 확인한 뒤 다음 명령을 최초1회 실행했다.

```sh
cd backend
node scripts/f18-migration-check.mjs dev
```

2026-11-24T07:58:07.804Z(16:58:07 KST), exit0/PASS. 소유 Docker/DB identity·migrator 경로를 확인하고 기존 회원/credential/identity/MFA/session/각 version·family/기존 이력의 **현재값 그대로**, table/column grants·CHECK·trigger·F01/F02/bootstrap을 전후 보존 비교했다. F16 초기 profileVersion=1/familyId=row.id 가정을 반복하지 않았다. 신규 Building/Event0, Building 최소 조회/등록·업무 컬럼 UPDATE와 삭제/immutable 컬럼 UPDATE 거절, Event append-only, 기존 보안 권한이 PASS다. `probe: NOT_RUN_DEV`이며 합성 probe/건물 seed·실제 사용자 값 변경·reset/bootstrap·새 build/generate/test/HTTP는 실행하지 않았다. 비민감 증거는 `.cache/F18/migration-dev-1.log`에 보관한다.

이제 사용자가 기존 IntelliJ backend/frontend를 직접 재실행할 수 있다. 운영자는 `/admin/buildings`에서 MFA 완료 후 건물 등록·수정·no-op·비활성/재활성 사유와 이력, 일반 ACTIVE 회원은 별도 브라우저 `/buildings`에서 운영 건물 조회·비활성 제외/상세404를 수동 확인한다. 실제 사용할 건물 입력은 사용자가 직접 결정하며 자동 seed하지 않았다. 사용자 수동 수용은 자동 검증과 별도이며 실제 예약 영향 검증은 F33이다. F18 공통 경계를 예약 구현 완료로 확대하지 않는다.
