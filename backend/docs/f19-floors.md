# F19 건물별 층 — backend 인계

기준: [PLAN-023 v1.0](../../docs/plans/PLAN-023-F19-floor-management.md), [고정 API](../../docs/contracts/F19-floors-api.md). 2026-11-25 backend 구현·test/dev 보존·선택 검증 완료, **build1 기준 source/dist 동결**이다. 후속 독립 API3그룹과 UI 대역 최초 PASS 통보를 받았으며 사용자 수용은 대기다. 실제 공간·예약·층 삭제/이동/활성 상태를 추가하지 않았다. CSRF01 잔여 동시 발급 경계와 UI01/OPS04를 완료 처리하지 않는다.

## 실제 변경

- `prisma/schema.prisma`, `prisma/migrations/20261125010000_f19_floors/migration.sql`, 생성 Prisma client: Floor/FloorEvent를 추가한다. 기존 테이블의 scalar·이전 migration/trigger를 바꾸지 않았다.
- `src/modules/buildings/floor-policy.ts`: 기존 buildingName 정규화/positive-safe-integer 버전과 페이지 limit를 재사용하고 sortOrder0~9999·서명된3키 오름차순 cursor만 추가한다.
- 기존 `building.service.ts`: 층 목록/등록/수정 메서드. 기존 initial/actor/권한·building-read/write rate를 그대로 사용하여 endpoint별 추가 예산을 만들지 않는다. 별도 인증 추상화·새 역할/건물별 회원 권한은 없다.
- 기존 `building.controller.ts`: 일반 GET/관리 GET·POST·PATCH 네 경로만 연결한다. 기존 건물 prefix no-store가 그대로 적용된다. `common/http/error.filter.ts`에 FLOOR 오류3개를 추가한다.
- `tests/f19.test.ts`, `scripts/f19-{migration-check,qa-fixture,qa-driver}.mjs`, 이 문서. 다른 역할 폴더·공통 계약·실제 설정은 수정하지 않았다.

Floor는 id/buildingId/name/nameKey/sortOrder/version/times이며 건물 FK Restrict, `(buildingId,nameKey)` UNIQUE다. 이름은 기존과 같은 trim/연속 공백 정리·ASCII A–Z만 caseignore·1~100 코드포인트다. 다른 건물 동명/B1·지하1층 별칭은 별개다. 순서는0~9999, 동률은 createdAt/id 오름차순이다. DB default0과 달리 POST/PATCH 계약 본문은 sortOrder를 명시한다.

DB trigger가 id/buildingId/createdAt/version 직접 변경을 막고 실제 name/sortOrder 변경에만 version+1, no-op은 updatedAt까지 보존한다. runtime Floor SELECT/INSERT 및 name/nameKey/sortOrder/updatedAt만 UPDATE, DELETE 없음. FloorEvent는 CREATED/UPDATED·actor ID·버전·changedFields·시각만 append-only로 보관하며 원문 전후 이름/순서·이메일/IP/UA/인증정보는 복사하지 않는다. 이력 조회 API/UI는 F34 후속이다.

## 인증·잠금·관계

기존 BuildingService의 authenticate(false), ACTIVE·복구/F11 제한, 관리자 valid MFA·쓰기 fresh MFA와 Origin/CSRF를 재사용한다. 기존 RECENT/DEV_SESSION·Google+MFA 동작은 변경하지 않았다. 층 조회/쓰기는 auth/profile/status version·MFA·세션 family·기한·lastSeenAt을 갱신하지 않는다.

순서는 User→MFA→본인 정렬 Session→Building→Floor다. 목록은 부모 공유 잠금, 쓰기는 부모 UPDATE 잠금으로 상태 변경과 직렬화한다. 잠금 획득 뒤 actor/current time을 다시 검사한다. 수정은 floorId **및 buildingId**로 잠그고 조회한 뒤 version을 no-op보다 먼저 비교한다. 층 잠금 대기 뒤에도 현재 기한을 검사하고 모든 실제 쓰기/Event 후 commit 직전 재검사한다. 새 UNIQUE 대기에도 실패 시 원자 rollback하며 이미 선점한 actor 잠금만 재확인한다.

부모 비활성은 관리자 목록만 허용, 등록/수정409다. 일반 목록에서 비활성/없는 부모는 같은404다. 부모 권한/상태를 검사한 뒤 층 관계를 검사하여 타 건물/없는 floorId는 동일404이며 foreign row를 먼저 잠그지 않는다. 층 변경은 Building.version/BuildingEvent를 증가시키지 않는다.

## 실제 API/DTO

| 요청 | 본문·쿼리 | 성공 |
| --- | --- | --- |
| GET `/api/buildings/:buildingId/floors` | limit?,cursor? | 200 `{items:Floor[],nextCursor}` |
| GET `/api/admin/buildings/:buildingId/floors` | limit?,cursor? | 200 `{items:ManagedFloor[],nextCursor}` |
| POST `/api/admin/buildings/:buildingId/floors` | `{name,sortOrder}` | 201 `{floor:ManagedFloor}` |
| PATCH `/api/admin/buildings/:buildingId/floors/:floorId` | `{name,sortOrder,expectedVersion}` | 200 `{floor:ManagedFloor}` |

Floor는 `{id,buildingId,name,sortOrder}`, ManagedFloor는 여기에 `{version,createdAt,updatedAt}`만 추가한다. 시각은 UTC ISO 문자열, nextCursor는 string/null이다. nameKey/DB 모델 전체·감사 actor는 응답하지 않는다. id/buildingId/status/version 등 추가 본문·unknown query·잘못된 UUID·GET body는400이다. 소속 건물은 path로만 지정한다.

limit 기본20/최대50, `(sortOrder,createdAt,id)` 오름차순 cursor는 actor·건물·일반/관리 조회 범위·3키에 서명된다. 다른 건물/actor/조회 종류·변조는400이다. 실시간 목록이므로 동시 정렬 수정의 snapshot을 보장하지 않으며 쓰기 뒤 첫 페이지부터 명시 재조회한다.

기존401/403/429/503 envelope,404 BUILDING_NOT_FOUND/FLOOR_NOT_FOUND,409 FLOOR_NAME_CONFLICT/FLOOR_VERSION_CONFLICT/BUILDING_STATE_CONFLICT를 사용한다. unknown field·순서 타입/범위는 VALIDATION_FAILED400이다. stale no-op도409, 현재값 no-op200/층 버전·이력0이다. 쓰기 자동 재전송·삭제 endpoint·공간/예약 수0 등 미구현 위장 응답은 없다.

## 실제 실행·회차·증거

cwd `backend/`, 비민감 증거 `.cache/F19/`. 각 범위는 **최초1회 PASS/실패0·성공 후 반복0·자동 retry0**다. 이전 전체 auth/Google/MFA/CSRF01/F18 suite와 중복 typecheck는 실행하지 않았다.

| 범위 | 실제 명령 | 결과 |
| --- | --- | --- |
| 기존 test DB 사전 가동 | `node scripts/local-db.mjs status test` | 소유 space-hub-qa running/healthy·127.0.0.1:15433, 재시작0 |
| Prisma 생성 | `node scripts/db.mjs generate dev` | 1 PASS, `generate-1.log`, schema 생성만/DB 적용 없음 |
| build | `pnpm build` | 1 PASS, 실제 script `node scripts/backend.mjs build`→tsc, `build-1.log` |
| 선택 단위 | `node --test dist/tests/f19.test.js` | 1 PASS/3 tests, `selected-1.log` |
| test migration·보존/권한/제약 | `node scripts/f19-migration-check.mjs test` | 1 PASS, 2026-11-25T06:40:51.905Z, `migration-test-1.log` |
| 실제 test PG/Nest 최소 HTTP | `node scripts/f19-qa-driver.mjs smoke test` | 1 PASS, 2026-11-25T06:41:34.007Z, `http-1.log` |
| test PASS 후 dev migration·보존 | `node scripts/f19-migration-check.mjs dev` | 1 PASS, 2026-11-25T06:42:04.581Z, `migration-dev-1.log`, probe NOT_RUN_DEV |

첫 generate/build 전에 schema 관계·native UUID·건물별 UNIQUE·정규화·DTO/201·타입·FloorEvent→Floor→BuildingEvent→Building→actor cleanup·현재 기한 재검사·기존2초 DB/5초 transaction timeout과1초 합성 기한을 함께 대조했다. 신규/관련 가독성 정리는 token 동일성을 확인했고 첫 build 전에 마쳤다. 기존 controller의 같은 시그니처2곳 공백 줄바꿈 이외 무관한 기능 변경은 없다. mjs 문법/관련 공백 검사 PASS다.

선택 단위는 자유 이름/Unicode·정규화/별칭 구분, 입력·범위·관계/권한 주입 거절,3키 cursor·actor/부모/조회 종류 binding을 확인했다.

test migration은 기존 모든 app row·table/column grants·CHECK·비내부 trigger·F01/F02/bootstrap의 현재값을 비교했다. 새로운 Floor/Event0, runtime 최소 권한·삭제/수동 version/이동 거절, 같은 부모 중복/다른 부모 동명, FK/범위/canonical name/Event shape, actual version+1/no-op0·부모 version불변을 소유 rollback에서 확인했다. probe/actor 정리 후 baseline 일치다. 이전 F16 최초 version/family default 가정을 반복하지 않았다.

최소 HTTP는 실제 합성 직접 운영자 MFA 후 등록201·B1/별관·건물별 중복/다른 건물 동명·일반/관리 DTO·no-store·동률 정렬/페이지·다른 부모 cursor400·수정/no-op/stale·층 이력 최소 증가·부모 버전 불변·foreign/missing floor404·비활성 부모 admin read-only를 확인했다. 계정 세 가지 버전/현재 MFA와 양 역할 조회 기한을 보존했다. **실제 PG waiter를 관측**한 뒤 부모 hold의 INACTIVE commit으로 신규 층409/행 증가0, 별도 층 hold에서 RECENT 만료1초+60ms 후 수정403/층·Event 불변을 확인했다. 제품 timeout을 바꾸지 않았다. cleanup/baseline PASS다. 부모 hold의 raw 상태 변경은 소유 합성 precondition이며 실제 F18 상태 전이 감사 성공으로 해석하지 않는다.

## 소유 fixture 실제 서명

`scripts/f19-qa-fixture.mjs`의 `createFloorFixture()`가 기존 F18→F12 회원/OTP/Nest/browser를 재사용한다. 그룹별 fixture1개를 순차 사용하고 요청/hold를 모두 완료한 뒤 close한다. fixture별 난수 HMAC으로 기존 quota를 분리하며 값/정책을 약화하거나 전역 counter를 삭제하지 않는다.

```js
const fixture = await createFloorFixture();
const { origin, port } = await fixture.startApi({ port: 0, sink: safeSink });
const admin = await fixture.create({ role: 'SUPER_ADMIN' });
const browser = fixture.browser();
// browser.auth(...)로 기존 합성 login/MFA. 일반 API는 browser.request('/api/...', ...).
const parent = await browser.request('/api/admin/buildings', 'POST', { name: fixture.name('parent') });
const buildingId = parent.body.building.id;
const result = await browser.request(`/api/admin/buildings/${buildingId}/floors`, 'POST', { name: 'B1', sortOrder: 0 });
const floorId = result.body.floor.id;
const state = await fixture.inspectFloor(floorId);
const release = await fixture.holdFloorParent(buildingId);
// HTTP가 실제 대기 중인지 release.waiting()으로 관측한 뒤 해제한다.
await release({ status: 'INACTIVE' });
await fixture.close();
```

- 모든 소유 건물 이름은 기존 `fixture.name(...)` prefix를 유지한다. `buildingNamespace`는 건물 수집용, 기존 `namespace`는 Google subject용으로 구분한다. 층 이름은 그 own 부모 안에서 자유롭게 사용한다. 소유 부모 밑의 층 id만 수집/정리한다.
- `inspectFloor(floorId)` → `{id,buildingId,sortOrder,version,events:[{action,previousVersion,nextVersion,changedFields}]}`. 원문 층 이름·인증 비밀은 반환하지 않는다. `floorCount(buildingId)` → 소유 부모의 정수 개수다.
- `holdFloor(floorId)` → 비동기 release 함수/`.waiting():Promise<boolean>`. 실제 own Floor FOR UPDATE를 보유한다. 변경 인자는 받지 않는다.
- `holdFloorParent(buildingId)` → 비동기 `release({status?:'ACTIVE'|'INACTIVE'})`, `.waiting()`. 실제 own Building FOR UPDATE를 보유하며 release에서 선택적으로 정상 trigger를 통한 raw 상태 precondition을 commit한다. 없음은 변경 없이 해제한다. 실제 관리 API 감사 생성으로 주장하지 않는다.
- waiting은 pg_blocking_pids 기반의 **실제 blocker 의존성**이며 blind sleep이 아니다. 기존 DB statement/query timeout2초 이내에 해제한다.
- inherited `holdBuildingAction(userOrId)`/`release.entered`는 실제 initial 인증/CSRF/MFA/quota 후 final tx 전에 대기하므로 actor 상태/role/epoch 재검사에 쓸 수 있다. DB wait 증거는 아니다. `changeAccountActor`, `ageFresh`, `accountState`, `otp`, `attachIdentity`, Google RS256 transport 등 기존 capability를 유지했다.
- inherited `prepareBuildingDeadline(userOrId,'IDLE'|'ABSOLUTE'|'FRESH',ms=1000)` → `{expiresAt}`는 own 검증된 세션만 바꾸는 합성 precondition이다. 1초 기한과 만료 후60ms를 사용한 owner 검사는 기존2초 제한 안에서 PASS했다. 제품 보안 정책을 변경하지 않는다.
- close는 own FloorEvent→Floor를 먼저 정리·기존 floor baseline 비교한 후 기존 F18 BuildingEvent→Building→인증 actor cleanup을 호출한다. 실패 응답 유실로 새 층 id를 받지 못했어도 소유 부모 prefix로 수집한다. HTTP에서 실제 FK 정리와 전체 baseline PASS다.

독립 QA는 동시 수정/동명1승자, 부모/층/계정 최종 경합 중 추가 case, Google 운영자/복구/F11·Origin/CSRF와 타 actor cursor, UI 건물/계정 전환·late/uncertain·정렬 변경·1440/360/키보드를 추가한다. owner의 정상 전체·이미 PASS한 parent/FRESH 대기 case는 반복하지 않는다. 실제 공유 회차 원본은 QA가 `qa/reports/F19/runs.md`에 통합한다.

## API 서비스·dev·IntelliJ

ordinary API는 최종 build1에서 `node scripts/backend.mjs start test > .cache/F19/api-test.log 2>&1`로 준비했다. API PID **71642**, wrapper PID **71640**, exec session **44822**, cwd `/Users/jason/sourceCode/space-hub/backend`, listener `127.0.0.1:3001`, ready200을 확인했다. QA API 사용·fixture cleanup 종료 후 PID/부모/cwd/실제 명령을 재확인하고 `kill -TERM 71640`으로 본인 wrapper/API만 정상 종료했다. 2026-11-25T07:06:53Z 확인 시 `lsof -nP -iTCP:3001 -sTCP:LISTEN` 출력0/exit1로 listener가 없었다. 사용자3000/5173/9229는 조회·시작·종료하지 않았다(이번 서비스 정리 범위).

착수 시 사용자 Node PID28828의3000/9229 listener를 확인해 root에 보고했다. 사용자의 “IntelliJ 백엔드를 중지했습니다” 확인을 root에서 받은 뒤, dev 적용 직전 `lsof -nP -iTCP:3000 -iTCP:9229 -sTCP:LISTEN` 출력0/exit1을 재확인했다. test PASS 후 승인된 기존 dev 추가 migration을 최초1회 적용했다.

dev 결과는 2026-11-25T06:42:04.581Z(15:42:04 KST), exit0/PASS다. 소유 DB identity/migrator, 기존 건물/회원/credential/identity/MFA/session/현재 version·family/이력·grants/CHECK/trigger/F01/F02/bootstrap 보존과 신규 Floor/Event0·최소 runtime 권한을 확인했다. dev probe/seed·실계정/실건물 편집·reset/db push/기존 migration 수정은0이다. 실제 `.env` 값을 출력하거나 덮어쓰지 않았고 의존성/Git쓰기/별도 사용량 수집도 없다.

**IntelliJ backend 재실행 가능**(dev schema 적용 완료)이다. F19 화면은 frontend 직렬 구현·QA 후 사용자가 기존 건물 상세의 층 탭에서 B1/별관 등록·순서 수정·일반 정렬 조회·비활성 부모 읽기 전용을 수동 확인한다. F20 공간/예약 영향은 구현하지 않았으며 원문 비밀번호/쿠키/OTP는 수용 증거에 남기지 않는다. 사용자 프로세스 자동 기동과 수동 수용 완료 주장은 하지 않았다.

## 후속 QA·최종 대기

원본은 [qa/reports/F19/runs.md](../../qa/reports/F19/runs.md)다. root/QA 담당 통보 기준 API races/actors/isolation-time 각 최초1회 PASS·fixture3개 close/baseline PASS다. 기존 owner의 time/최소 HTTP/dev PASS는 재사용했고 backend에서 반복하지 않았다. QA 담당 최종 통보로 UI 전체 대역 최초1회 PASS·Chrome/profile/요청 정리 완료도 확인했다. 대역 UI는 실API 요청0 범위이며 실제 사용자의 IntelliJ 화면 수용과 구분한다.

추가 제품 수정·build/generate/migration/선택 검사·HTTP 실행 없이 API 종료와 이 기록만 갱신했다. 사용자 수동 F19 수용은 아직 대기이며, 완료 여부와 공통 체크리스트는 root가 사용자 답변으로 확정한다.
