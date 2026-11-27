# UI03 건물·층·공간 상태 인계

기준: [PLAN-026 v1.0](../../docs/plans/PLAN-026-UI03-resource-details-and-state-policy.md), [고정 API 계약](../../docs/contracts/UI03-resources-api.md). backend 단독 작성, source/dist는 **build2 이후 동결**했다. 기존 F20/DEV02·사용자 staged 변경을 보존했고 Git/의존성/env/usage 변경은 없다.

## 구현·계약

- Floor에 ACTIVE/INACTIVE·인덱스·DB 상태 version 생성을 추가했다. 일반 Floor DTO는 기존 `{id,buildingId,name,sortOrder}`, 관리 DTO에만 status/version/시각이 포함된다. 일반 목록·단건과 공간 조회는 ACTIVE 부모/대상만 허용한다. 관리 읽기는 중지 부모에서도 허용한다.
- `GET /api[/admin]/buildings/:buildingId/floors/:floorId`→`{floor}`. 층 `POST .../deactivate|reactivate`는 `{expectedVersion,reason}`→`{floor}`. stale 우선, 같은 목표 상태409, 상위 중지409다.
- 건물 중지는 실제 ACTIVE 층/공간을, 층 중지는 ACTIVE 공간을 같은 transaction에서 중지한다. 변경 행만 version+1/Event1, 이미 중지 행은 시각/버전/이력 불변이다. 실제 요청 actor·operationId·cause를 연결한다. 건물/층 개별 활성화는 해당 대상만 바꾼다.
- 건물/층의 `POST .../descendants/activation-preview {reason}`→`{target,impact,reason,confirmationToken,expiresAt}`. target은4필드, impact는 `{floorsToActivate,spacesToActivate,floorsAlreadyActive,spacesAlreadyActive}`다. `POST .../descendants/activate {confirmationToken,reason}`→`{affected:{floors,spaces}}`. ACTIVE 부모의 **모든 하위**가 범위이며 개별 중지 대상도 포함한다. 이미 ACTIVE는0/no-op, 상위 version은 불변이다.
- 직접 공간 `GET .../spaces/:spaceId/deletion-preview`, `DELETE .../spaces/:spaceId {confirmationToken}`→204. target.kind SPACE, 기존 impact8필드 유지, 부모/형제/공통설비·회원 보존이다. 모든 삭제 manifest에 Floor.status·새 시스템 이력이 포함된다.
- 활성화/삭제 HMAC purpose를 분리했고 actor/session/epoch/부모관계·정확 ID/status/version/events/links 및 활성화 사유를 묶는다.5분/같은 건수 교체 감지, 오류는 `ACTIVATION_PREVIEW_STALE`, `DELETE_PREVIEW_STALE`, `FLOOR_STATE_CONFLICT` 등 고정 계약과 같다. 다른 action/actor/서명400, 사유·snapshot/만료 변경409다.
- 기존 authenticate(false)/MFA/fresh·Origin/CSRF·building 공유 rate를 재사용한다. User→MFA→정렬 Session→Building→정렬 Floor→정렬 Space, 대기 뒤/commit 전 auth·현재 기한을 확인한다. 기존 idle/절대기한·MFA/epoch는 변경하지 않는다. 새 경로는 기존 private prefix/no-store 범위 안이다.

제품 파일: `prisma/schema.prisma`, `prisma/migrations/20261126020000_ui03_resource_state/migration.sql`, `src/app.module.ts`, `src/common/http/error.filter.ts`, `src/modules/buildings/{building.service,building.controller,space.service,space.controller,deletion-policy,deletion.service,resource-state,resource-manifest,activation-policy,activation.service,activation.controller}.ts`.

## Migration 허용 diff·보존

Floor 새 상태는 기존 부모에서 파생하며 **기존 version/createdAt/updatedAt/이름/관계 보존**이다. 각 기존 Floor에 INITIALIZED 시스템 이력1을 남기며 reason에 초기 상태와 부모 파생 근거를 기록한다. 기존 INACTIVE 건물 아래 ACTIVE Space만 INACTIVE/version+1/현재 updatedAt와 시스템 DEACTIVATED1을 추가한다. 기존 CREATED/audit 행 재작성·가짜 운영자 생성은 없다.

Floor/SpaceEvent의 source는 DB default USER(`Prisma @default(dbgenerated(...))`), SYSTEM_MIGRATION은 actorNULL·고정 `UI03_RESOURCE_STATE_V1` 근거 필수다. runtime은 source/migrationKey 컬럼 INSERT 권한이 없으며 USER actor 필수다. 실제 Prisma HTTP 쓰기가 이 제한 아래 성공하여 DB default 생략 INSERT 경로를 확인했다. 기존 이력에 source USER/새 nullable 필드가 추가되는 것만 허용했다. FloorEvent action VARCHAR16/reason500, 상태 CHECK·operation metadata와 BuildingEvent operationId를 추가했다. Event 임의 UPDATE/DELETE는 계속 금지하며 runtime Space DELETE만 추가했다.

상태 정합화 뒤 deferred 제약은 ACTIVE Floor→ACTIVE Building, ACTIVE Space→두 ACTIVE 부모를 최종 현재 행에서 확인한다. 부모 삭제로 소멸한 행은 검사하지 않는다. service 전파/audit와 DB 불변식은 별도 책임이다.

`scripts/ui03-migration-check.mjs`는 실제 owned DB identity/migrator·F01/F02·기존 전체 app 자료/계정/인증/MFA/권한/함수·trigger/FK를 비교한다. 허용된 상태/새 audit·column grant/Space DELETE만 별도 판정한다. test에서 소유 legacy 조합을 먼저 만들고 정합화·위조 차단·불일치 commit 거절·SPACE DELETE rollback을 확인한 뒤 소유 부모만 정리했다. dev에는 합성 seed/삭제/행 변경 probe가 없다.

## 실제 명령·누적 회차

Node24.22.2/pnpm10.34.9. 기존 runner의 build는 tsc1회, 선택 test는 build를 포함하지 않는다. 자동 retry0이며 아래 PASS는 재실행하지 않았다. 상세 비민감 증거는 [verification.json](../.cache/UI03/verification.json)과 같은 폴더의 로그다. QA 원본은 QA 소유 `qa/reports/UI03/runs.md`에 통합한다.

| 범위 | 실제 명령(backend cwd) | 누적 결과 |
| --- | --- | --- |
| Prisma generate | `node scripts/db.mjs generate test` | 1 PASS |
| build | `pnpm build` | 1 PASS,2 PASS |
| 새 정책 선택 | `node --test dist/tests/ui03.test.js` | 1 PASS(2 tests) |
| test migration/legacy·권한 | `node scripts/ui03-migration-check.mjs test` | 1 PASS,2026-11-26T03:33:13.174Z |
| API 상태·일괄 | `node scripts/ui03-qa-driver.mjs state test` | 1 FAIL(테스트 Space 입력 guide 누락400), driver에 guide:null 최소 수정→2 PASS,03:34:05.874Z |
| API 관계·SPACE 삭제 | `node scripts/ui03-qa-driver.mjs relations test` | 1 FAIL(신규 activation 오류 allowlist 누락으로409 HTTP_ERROR), 두 신규 오류 등록/build2→2 PASS,03:35:01.137Z |
| dev migration/보존 | `node scripts/ui03-migration-check.mjs dev` | 1 PASS,03:35:30.948Z |

build1 상태·일괄2PASS의 업무 코드는 build2에서 그대로이며 build2 변경은 ErrorFilter에 두 고정 코드 추가뿐이다. 기존 정책/상태 PASS를 반복하지 않았다. test migration은 합성 Floor 초기화2·legacy Space 정합화1, cleanup 후 기존 baseline 변화0이다. dev는 기존 Floor 초기화2·legacy Space 변경0, 기존 unrelated 자료/권한·보안 보존 PASS, probe NOT_RUN_DEV다. 이 건수는 실제 확인값이며 일반 환경에0을 가정하지 않는다.

최초 watch gate에서3100 space-hub 실행을 PID/cwd로 확인해 변경을 대기했다. 사용자 “백엔드 중지했습니다.” 이후3100 비어 있음을 회수한 다음 호출에서 착수했다. dev 직전3100/9229 listener없음과15432 owned healthy를 **별도 조회→판정→다음 호출 적용**으로 처리했다. 다른 프로젝트3000 조회/요청/조작0, 사용자 프로세스 기동/종료0이다. `ps` 기본 sandbox 거절은 검사 실행 회차가 아니며 소유 API 한 PID만 별도 권한 조회로 확인했다.

## 합성 fixture·독립 QA

`scripts/ui03-qa-fixture.mjs`의 `await createResourceStateFixture()`는 기존 F20/F19/F18/F12 fixture를 확장한다. 그룹별 직렬1개를 만들고 반드시 `await fixture.close()`한다. namespace·고유 합성 계정/실MFA·난수 AuthConfig HMAC으로 기존 제한값을 유지하면서 예산을 격리한다. 기존 전역 카운터 삭제·실 계정/실 Google 요청은 없다.

```js
const fixture = await createResourceStateFixture();
const { origin, port } = await fixture.startApi({ port: 0, sink: () => {} });
const admin = await fixture.create({ role: 'SUPER_ADMIN' });
const web = fixture.browser(); // web.request('/api/...', method, body)
const name = fixture.name('owned building');
// 기존 login + enrollment/start/confirm + fixture.otp(secret) 사용, 원문 출력0.
// 모든 계정·건물 이름은 이 fixture의 소유 namespace만 사용한다.
await fixture.close();
```

- `inspectResource('FLOOR'|'SPACE', id)`는 존재하는 **소유** 행의 status/version/시각·이력 action/source/migrationKey/operationId/cause를 반환한다. 삭제 확인은 기존 `inspectSpace(id).exists`/`inspectFloor`를 사용한다. 원문 token/hash/쿠키·actor 개인정보·사유를 새 관측에 반환하지 않는다.
- `holdSpace(id)`→`release()` 및 `release.waiting():Promise<boolean>`는 실제 PG blocker 존재를 확인한다. 기존 `holdFloor(id)`, `holdFloorParent(buildingId)`, `holdOperating(buildingId)`도 재사용 가능하다. **holdFloorParent의 release({status})로 중지만 단독 주입하면 새 불변식이 거절할 수 있으므로 release()만 사용하고 실제 상태는 API로 바꾼다.**
- `holdBuildingAction(actor)`의 entered→release는 첫 gate 뒤 transaction 진입 전 계정/기한 변화 준비용이다. `prepareBuildingDeadline(actor,'IDLE'|'ABSOLUTE'|'FRESH',1000)`은 기존 제한을 완화하지 않고 합성 verified session만 조정한다. 실제 waiter 확인 후2초 DB timeout 안에서1초 기한을 넘겨 release하는 기존 bounded 방식을 사용한다.
- 소유 event→link→space→floor→building→actor cleanup과 각 기존 baseline 비교를 재사용했다. 신규 legacy 시스템 행은 migration test의 명시 소유 부모 cascade로만 정리했다. UI03 suite를 QA 이름으로 반복하지 말고 추가 race/actor/rollback/동일건수 교체·대기 뒤 기한 및 UI 경계를 검증한다.

아직 독립 검증하지 않은 범위: 실 PG 동시1승자/actor 변경/잠금 대기 뒤 deadline·전체 전파 rollback, 동일 건수 교체/시스템 이력 변경에 따른 preview stale, UI/keyboard/360·1440/사용자 수용. 이미 통과한 개발 scope와 분리하되 동일 문제 회차는 공유한다. 실제 Google/예약/사진은 이번 범위가 아니다.

## QA 서비스·사용자 실행

ordinary QA API는 최종 build2로 준비했다. 시작 전3001 listener없음을 회수했다.

- 명령: `node scripts/backend.mjs start test`
- PID **39133**, wrapper **39131**, exec session **23458**, cwd `/Users/jason/sourceCode/space-hub/backend`
- 주소 `http://127.0.0.1:3001`, loopback listener, 준비 health1회 ready200
- 로그 `backend/.cache/UI03/api-test.log`, 상태 **owner 정상 종료 완료**(2026-11-26T04:52:01Z).

dev migration은 완료되어 IntelliJ backend(API3100) 재시작은 스키마 측면에서 가능하다. frontend UI03는 아직 직렬 구현 전이므로 기능 전체 사용자 수용은 대기한다. 소유 QA3001과 사용자3100은 target/DB가 다르며 사용자 프로세스를 대신 실행하지 않았다. 수동 확인은 사용자 소유 테스트 건물/층/공간으로 중지 전파→상위 단독 활성화→별도 전체 하위 활성화 및 테스트 공간 삭제를 확인한다. 실제 업무 리소스 삭제를 권장/자동 수행하지 않는다.


## 최종 QA 서비스 정리

QA의 fixture/Chrome/profile/요청 사용 종료 통보와 root 종료 지시를 받은 뒤, 별도 조회에서3001 listener PID39133·wrapper39131·backend cwd·`start test`/최종 dist 명령이 소유 기록과 일치함을 확인했다. 그 결과를 회수·판정한 다음 호출에서 `kill -TERM 39131`로 정상 종료했다. exec23458은 exit0,2026-11-26T04:52:01Z 확인에서3001 listener 출력 없음이다. 사용자3100/9229·다른 프로젝트3000·DB 접촉0, 추가 제품 검사/build/migration/source 수정0이다. dev 기존1PASS를 재사용하며 사용자 수용은 root 안내에 따른다.
