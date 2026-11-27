# F20 공간·부모 cascade 삭제 — backend 인계

기준: [PLAN-024 v1.0](../../docs/plans/PLAN-024-F20-space-management-and-cascade-delete.md), [고정 API](../../docs/contracts/F20-spaces-and-deletion-api.md). 2026-11-26 구현·제한 검증 PASS, build1 기준 source/dist 동결. 독립 QA·사용자 실제 수용은 후속이다. 사진/예약/참석자/Slack·직접 Space 삭제는 없다. 상담실 예약 상세 기본 PRIVATE 경계만 두며 회의실 공개 정책은 UNDECIDED다.

## 실제 파일·내부 설계

- `prisma/schema.prisma`, `prisma/migrations/20261126010000_f20_spaces_cascade/migration.sql`, 생성 Prisma: Space/Amenity/SpaceAmenity/SpaceEvent, 공통 설비4개와 건물→층→공간·종속 이력/연결 cascade. 독립 User/Amenity는 cascade 대상이 아니다.
- `src/modules/buildings/space-policy.ts`, `space.service.ts`, `space.controller.ts`: 두 유형의 일반/관리 조회·등록/수정/전이·공통 설비. `deletion-policy.ts`, `deletion.service.ts`: 정확한 영향 snapshot·5분 HMAC confirmation·원자 삭제. 기존 BuildingService의 initial/actor/safe3개만 내부 DI에서 재사용하도록 공개하고 Space 이름 충돌을 매핑했다. 기존 인증 정책/잠금/예산 동작은 재작성하지 않았다.
- `app.module.ts`, `common/http/configure.ts`, `error.filter.ts`: 연결·새 오류·amenities no-store prefix. 기존 buildings/admin buildings prefix가 새 하위 경로도 보호한다.
- `tests/f20.test.ts`, `scripts/f20-{migration-check,qa-fixture,qa-driver}.mjs`, 이 문서. 다른 역할/공통 문서·기존 migration·실제 비밀 설정은 수정하지 않았다.

Space.amenitySet은 **응답 비노출** 내부 canonical UUID 집합이다. 기본정보와 설비만 바뀐 경우를 합쳐 단일 Space UPDATE로 version+1을 만든다. Space/SpaceAmenity의 deferred constraint trigger는 transaction의 최종 현재 Space/실제 연결 집합을 비교한다. 여러 변경이 같은 transaction에 있어도 오래된 NEW snapshot을 검사하지 않는다. 직접 link 변경과 내부 집합이 다르면23514이며 parent cascade로 현재 Space가 사라진 경우만 생략한다. API/로그에 내부 집합을 내보내지 않는다.

runtime Building/Floor DELETE와 FK3개 CASCADE 전환은 승인된 변경이다. Space 직접 DELETE와 Building/Floor/SpaceEvent 직접 UPDATE/DELETE는 열지 않았다. FK cascade는 자식 이력 직접 DELETE 권한 없이 동작함을 실제 PG/runtime/API에서 검증했다. SpaceAmenity는 정합성을 만족하는 업무 변경용 INSERT/DELETE만, Amenity는 SELECT만 제공한다.

## API·DTO

일반 Space는 `{id,buildingId,floorId,name,type,capacity,guide,amenities:[{id,code,name}]}`, 관리 DTO는 `{status,version,createdAt,updatedAt}`만 더한다. UTC ISO times·null guide, 내부 nameKey/amenitySet/감사/예약 정보는 없다.

| 요청 | 실제 입력·성공 |
| --- | --- |
| GET `/api/amenities` | query/body 없음 → `{items:[{id,code,name,sortOrder}]}` |
| GET `/api/buildings/:b/floors/:f/spaces` | limit?,cursor? → `{items:Space[],nextCursor}` |
| GET 일반 base `/:spaceId` | query/body 없음 → `{space:Space}` |
| GET `/api/admin/buildings/:b/floors/:f/spaces` | status=ALL 기본/ACTIVE/INACTIVE,limit?,cursor? → 관리 items |
| GET 관리 base `/:spaceId` | query/body 없음 → 관리 space |
| POST 관리 base | `{name,type,capacity,guide,amenityIds}` →201 `{space:ManagedSpace}` |
| PATCH 관리 base `/:spaceId` | 위 필드+expectedVersion →200 관리 space |
| POST 관리 base `/:spaceId/deactivate` 또는 `/reactivate` | `{expectedVersion,reason}` →200 관리 space |
| GET `/api/admin/buildings/:id/deletion-preview` | `{target,impact,confirmationToken,expiresAt}` |
| GET `/api/admin/buildings/:b/floors/:f/deletion-preview` | 같은 구조 |
| DELETE `/api/admin/buildings/:id` 또는 `/:b/floors/:f` | `{confirmationToken}` →204/본문 없음 |

이름1~100 코드포인트·공백 정리/ASCII caseignore는 같은 floorId의 두 유형을 합쳐 UNIQUE다. 다른 층은 동명 가능하다. capacity1~1000 정수, guide null/최대1000, amenityIds 중복 없는 UUID 배열(빈 배열 허용), 모르는 설비400이다. 공통 code/name은 MONITOR/모니터, PROJECTOR/프로젝터, WHITEBOARD/화이트보드, VIDEO_CONFERENCE/화상회의다. guide/상태 사유는 기존 개행·탭 정책이며 전이 사유는 두 방향 모두1~500자다. 입력 추가 필드/GET body/잘못된 관계 UUID는400이다.

Space 목록은 createdAt/id ASC·기본20/최대50, actor/건물/층/일반관리/status에 묶인 서명 cursor다. no-op은 version/updatedAt/Event0, stale 검사는 no-op 전에 하므로409다. 설비 순서만 다른 같은 집합도 no-op이다. 층/건물 version은 공간 변경으로 증가하지 않는다. 부모 비활성은 관리자 읽기만 가능하고 쓰기는409, 일반 조회는 비활성/없는 대상 동일404다.

신규404 SPACE_NOT_FOUND,409 SPACE_NAME_CONFLICT/SPACE_VERSION_CONFLICT/SPACE_STATE_CONFLICT/DELETE_PREVIEW_STALE와 기존 건물/층·auth/400/401/403/429/503 envelope를 사용한다. 이동/직접 Space DELETE·예약 사용 수/영향0 위장 응답은 없다.

## 삭제 snapshot·인증·잠금

target은 `{kind:'BUILDING'|'FLOOR',id,name,version}` 정확4필드다. impact는 `{buildings,floors,spaces,spaceAmenityLinks,buildingEvents,floorEvents,spaceEvents,hasRelatedData}` 정확8필드다. 대상 자체도 count에 포함하며 전체 합에서 대상1건을 제외한 나머지가 있으면 hasRelatedData=true다. 생성 이력만 있는 대상도 경고 대상이다.

manifest는 잠금 후 정렬된 부모/층의 id·name·version, 공간 id/floorId/version, Building/Floor/SpaceEvent의 전체 현재 행, SpaceAmenity의 정확한 두 UUID를 포함한다. 같은 건수의 child/event/link 교체도 digest가 달라진다. 별도 HMAC purpose로 snapshot digest와 actor/session hash·epoch·target scope를 묶는다. 토큰에는 scope/digest/발급 시각만 있으며 원문 이력/이름/회원 정보가 없다. 만료300000ms부터409, 잘못된 서명/형식/다른 scope400, 삭제된 대상 재사용404다. final 삭제 후에도 auth/fresh와 토큰 만료를 확인해 commit 전에 rollback 가능하다.

모든 경로는 기존 authenticate(false)/ACTIVE/F11·복구 제한, 관리 MFA·쓰기 fresh/Origin/CSRF·공유 building 예산을 재사용한다. 조회/쓰기 모두 idle/lastSeen/최초절대기한·MFA·계정 버전을 연장하지 않는다. User→MFA→정렬Session→Building→정렬Floor→정렬Space 순서를 지키며, 읽기는 SHARE/쓰기는 UPDATE 잠금이다. 부모/공간/UNIQUE 대기 뒤와 commit 직전 현재 actor/기한을 재검사한다. 기존 Floor 쓰기도 Building 잠금을 사용하여 삭제와 직렬화된다. 독립 회원/Amenity·다른 부모는 삭제하지 않는다.

## 실제 실행·누적 회차

cwd `backend/`, 증거 `.cache/F20/`. 각 범위 **최초1회 PASS/실패0·자동 retry0·성공 후 반복0**다. 이전 전체 auth/Google/UI02/F19/CSRF01 suite·중복 typecheck는 실행하지 않았다.

| 범위 | 실제 명령 | 결과 |
| --- | --- | --- |
| 기존 test DB 상태 | `node scripts/local-db.mjs status test` | 소유 healthy 확인, 재시작0 |
| Prisma 생성 | `node scripts/db.mjs generate dev` | 1 PASS, `generate-1.log`, DB 적용 없음 |
| build | `pnpm build` | 1 PASS, 실제 script `node scripts/backend.mjs build`→tsc, `build-1.log` |
| 선택 단위 | `node --test dist/tests/f20.test.js` | 1 PASS/4 tests, `selected-1.log` |
| 실제 test migration·권한/보존 | `node scripts/f20-migration-check.mjs test` | 1 PASS, 2026-11-26T01:04:19.546Z, `migration-test-1.log` |
| 실제 test PG/Nest 최소 HTTP | `node scripts/f20-qa-driver.mjs smoke test` | 1 PASS, 2026-11-26T01:04:48.558Z, `http-1.log` |
| dev migration·보존 | `node scripts/f20-migration-check.mjs dev` | 1 PASS, 2026-11-26T01:05:40.776Z, `migration-dev-1.log`, probe NOT_RUN_DEV. **아래 실행 gate 위반과 별도 판정** |

첫 generate/build 전에 schema/FK/권한 expected diff·공유 DTO·설비 단일 version·정확한 manifest·실제 AuthState·2초DB/1초기한 fixture를 대조했다. Node mjs 문법과 신규 파일 token 동등성 가독성 정리를 확인했다. HTTP는 가짜 AuthState를 만들지 않고 실제 합성 login/MFA의 완전한 AuthService 응답을 사용한다.

단위4개는 두 유형/입력/상담 PRIVATE·회의실 UNDECIDED, 추가 필드/범위/설비 중복, 정확8개 영향 필드, actor/session/target/purpose·동일 개수 다른 ID digest·5분 exact TTL/변조를 확인했다.

test migration은 부모DELETE/기존FK3개CASCADE만 expected diff로 분리해 명시 검증하고, 나머지 기존 전체 row/auth/version/family/이력·table/column grants·CHECK·비내부 trigger·기타FK·F01/F02/bootstrap을 비교했다. 합성 rollback에서 같은 transaction의 여러 Space/설비 변경 뒤 최종 deferred 검사, 직접 link 불일치23514, Event 직접 삭제42501·Space 직접 삭제42501, 실제 runtime 부모 cascade와 독립 회원/설비/다른 부모 보존을 확인했다. 신규 Space/Event0, 공통 Amenity4개만 초기 migration에 생성한다.

최소 HTTP는 생성201/두 유형 합친 중복409·다른 층 동명, 안전 DTO/no-store·ASC cursor, 설비-only version정확+1/동일집합 no-op/stale, 양방향 상태, 부모 version불변을 확인했다. preview 정확8개·실제 종속 개수, child version 변경 후 stale409, 소유 Floor/Building 최종 DELETE204와 전 Space/Event/link cascade, 다른 부모/공통 catalog/회원·현재 MFA/기한/세 가지 계정 버전 보존·재사용404·cleanup/baseline PASS다. 실제 삭제는 test의 고유 소유 부모만 사용했다.

## 실행 gate 위반 — 완료와 별도

착수 때3000 listener를 보고했다. root가 사용자 “IntelliJ 백엔드를 중지했습니다”를 인계했지만, dev 직전 재확인에서도 **3000 listener 출력이 남아 있었다**. 담당자가 그 결과를 판단하기 전에 같은 도구 블록의 다음 dev 명령을 연속 실행한 오류가 발생했다. multi-port lsof는 exit1이어도 listener 출력이 있을 수 있으며 없음으로 간주하면 안 된다.

이미 시작된 dev1은 exit0/보존 PASS·NOT_RUN_DEV·Space/Event0으로 끝났지만, 이것은 **결과 판단 전 실행한 절차를 정당화하지 않는다**. 즉시 root에 오류와 실제 결과를 보고하고 추가 제품/DB/서비스 기동을 멈췄다. root의 후속 read-only 관측에서 해당 listener는 **별도 프로젝트 cwd로 확인**됐다. 따라서 space-hub 실행 중 migration으로 확정하지 않으며, 초기 포트만의 분류와 결과 회수 전 연속 실행 오류를 구분한다. 사용자 프로세스를 종료·변경하지 않았고 dev 행 삭제/공간 seed·실계정 변경도0이다. 승인된 공통 Amenity4개 초기 catalog와 부모DELETE/FK 변경만 적용했다.

재발 방지는 listener 조회 도구 결과의 **출력/PID/cwd를 회수·판단하는 경계**를 mutation 호출과 분리하는 것이다. listener가 있으면 소유/대상을 먼저 분류하고 root 지시에 따라 진행하며 종료코드만으로 자동 판정하지 않는다. root는 후속 확인 뒤 승인 범위의 별도 test3001 준비·인계 계속을 허용했다. dev schema는 완료됐지만 사용자 수동3000 포트 충돌 해소는 root가 조율한다. 이 기록은 기술 PASS와 운영 절차 오류를 분리한 것이며 재검사로 회차를 초기화하지 않는다.

## fixture·남은 QA

`scripts/f20-qa-fixture.mjs`의 `createSpaceFixture()`는 기존 F19→F18→F12 fixture를 확장한다. 그룹별1개 순차 사용, 실제 요청/hold 종료 후 close한다. 기존 fixture별 난수 HMAC quota 격리·실제 RS256 합성 OIDC·회원/OTP helper를 유지하고 전역 제한을 바꾸지 않는다.

```js
const fixture = await createSpaceFixture();
const { origin, port } = await fixture.startApi({ port: 0, sink: safeSink });
const admin = await fixture.create({ role: 'SUPER_ADMIN' });
const web = fixture.browser();
// 기존 web.auth(...)의 실제 login/MFA, web.request('/api/...',method,body).
const name = fixture.name('owned parent');
// own 부모 아래 Floor/Space 생성. preview token은 body memory에서만 사용.
const state = await fixture.inspectSpace(spaceId);
await fixture.close();
```

모든 성공 건물 이름은 name() prefix를 유지한다. `buildingNamespace`는 부모 수집용이며 `namespace`는 기존 Google subject용이다. 공간은 소유 부모 아래에만 만든다. browser는 생성201 Space id도 기억하며, 응답 유실은 own 부모 prefix로 수집한다. `inspectSpace(id)`는 `{exists,id?,floorId?,version?,status?,linkCount,events:[{action,previousVersion,nextVersion,changedFields}]}`만 반환한다. 삭제 뒤에도 기억한 own id를 조회할 수 있으며 이름/guide/내부 amenitySet·token은 반환하지 않는다.

close는 own SpaceEvent→SpaceAmenity→Space를 한 transaction에서 정리한 뒤 기존 F19 FloorEvent→Floor→BuildingEvent→Building→actor 정리를 호출한다. Space가 소멸하므로 deferred 검사도 정상 종료한다. 기존 Space/Event/link/catalog와 나머지 baseline을 각각 비교하며 owner HTTP에서 실제 PASS했다. 이미 product cascade로 지워진 own id도 안전하게0행 처리한다.

inherited `holdBuildingAction`은 실제 공유 gate.initial 통과 후 tx 전 actor 경합 신호다. `holdFloorParent`/`holdFloor`의 waiting은 실제 PG blocker이며1초 기한과2초DB 제한을 지킨다. `prepareBuildingDeadline(...,'IDLE'|'ABSOLUTE'|'FRESH',1000)`, `changeAccountActor`, `otp`, `ageFresh`, `accountState`, 합성 Google 흐름 등 기존 helper를 재사용할 수 있다. 불필요한 raw event 삭제/트리거 해제 helper를 만들지 않았다.

독립 QA는 같은 개수의 실제 자식 교체/연결·이력 snapshot, actor/session/target/만료·권한/부모 비활성, 생성/삭제·동명 경합/대기 뒤 기한·rollback, 빈 대상/이력만 있는 대상·계정 전환/유실/취소/keyboard/1440·360을 추가한다. owner 정상 전체·기존 auth/CSRF suite는 반복하지 않는다. 상세 회차 원본은 `qa/reports/F20/runs.md`에 QA가 통합한다.

## 서비스 상태

root의 후속 확인/계속 지시 뒤 **별도 도구 호출로**3001 listener없음을 확인하고 최종 build1로 `node scripts/backend.mjs start test > .cache/F20/api-test.log 2>&1`을 실행했다. API PID **49455**, wrapper PID **49453**, exec session **4212**, cwd `/Users/jason/sourceCode/space-hub/backend`, `127.0.0.1:3001`, ready200을 확인했다. DEV02 동안 같은 프로세스를 유지했고, F20 QA API 사용/fixture cleanup 종료 후 본인 PID/부모/cwd/명령/listener를 먼저 회수·판단한 뒤 **다음 도구 호출**에서 `kill -TERM 49453`으로 정상 종료했다. session exit0, 2026-11-26T01:47:28Z에3001 listener출력0/exit1 확인. 이번 정리에서 사용자3100/5173/9229·다른 프로젝트3000은 조회·조작하지 않았다. 서비스 준비/종료는 제품 회귀 suite 재실행이 아니다.

사용자3000/5173/9229의 기동·종료, Git stage/commit/push·의존성/실제 env 출력/별도 사용량 수집은 하지 않았다. 다른 프로젝트 프로세스도 조작하지 않았다. 사용자 수동 실행은 root의3000 충돌 조율 뒤 진행하며, 실제 공간 등록/부모 삭제 수용과 독립 QA는 미완료다. 기존 기술 PASS·dev 적용을 다시 실행하지 않는다.

현재 개발 주소는 후속 승인된 [DEV02 인계](dev02-api-port.md)의 **127.0.0.1:3100**이다. 위3000 기록은 당시 이력으로 보존한다. F20 business 검증은 build1 근거를 재사용하고 DEV02 설정이 포함된 최종 source/dist는 누적 build2다. QA API3001은 같은 소유 PID로 유지했으며 실제 사용자 frontend proxy/IntelliJ 수용은 DEV02 후속 단계다.

## 후속 QA·사용자 수용 대기

원본은 [qa/reports/F20/runs.md](../../qa/reports/F20/runs.md)다. root 통보 기준 독립 API snapshot/races-actors/locks3그룹은 각 최초1회 PASS, 각 fixture close/baseline도 완료했다. 필수 코드 결함·서명 변경 없이 owner의 정상/제약/migration PASS를 재사용했다. UI는 모든 API 전송 전 합성 대역 검증 단계로 진행 중이며, 최종 UI 판정은 QA 원본/root가 확정한다. backend가 종료 시점에 실제 사용자 수용이나 전체 UI 완료를 주장하지 않는다.

추가 요청·검사·build·migration 없이 이번에는 소유 API 정리와 기록만 갱신했다. 실제 IntelliJ 공간 등록·설비/상태·삭제 경고/취소/최종 삭제 및 DEV02 실제 기동 수용은 사용자 단계로 대기한다. 미래 예약/파일/Slack의 삭제 완료로 확대하지 않는다.
