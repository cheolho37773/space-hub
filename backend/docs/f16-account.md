# F16 본인 정보·로그인 세션 인계

기준: [PLAN-019 v1.2](../../docs/plans/PLAN-019-F16-account-and-sessions.md), [고정 API 계약 v1.0](../../docs/contracts/F16-account-api.md). 2026-11-24 backend 구현·제한 검증 완료, 제품 source/dist 동결. 독립 QA 완료 후 root 요청에 따른 dev15432 적용·보존 검증도 최초 1회 PASS다. 실제 Google·실제 사용자 변경은 실행하지 않았다.

## 실제 변경 범위

- `src/modules/auth/account-{policy,service,controller}.ts`: ACTIVE 본인 profile, family 단위 세션 조회·종료. 이메일은 영구 조회 전용이며 이름·부서만 수정한다. 일반 회원 쓰기는 기본 세션+CSRF, 운영자 쓰기는 fresh MFA가 추가로 필요하다. F11 강제 변경·RECOVERY_ONLY는 기존 전용 경로를 사용한다.
- `prisma/schema.prisma`, `prisma/migrations/20261124010000_f16_account_sessions/migration.sql`: User.profileVersion, Session.familyId, append-only AccountEvent와 runtime SELECT/INSERT 권한. 기존 행은 profileVersion=1, 각 Session.familyId=그 행 id로 채운다. 시간으로 과거 로그인을 합치지 않는다.
- `auth.service.ts`, `mfa.service.ts`: 실제 actor 조회에 familyId 전달, 새 로그인은 DB UUID default, MFA 회전은 기존 familyId·authenticationMethod·최초 absoluteExpiresAt를 복사한다. Actor 타입의 optional 표시는 기존 제한적 대역 호환용이며 실제 회전은 familyId 없는 actor를 거부한다.
- `member-policy.ts`: 기존 텍스트 검증을 `memberText`로 노출하여 재사용한다. `app.module.ts`, `error.filter.ts`, 생성 Prisma client에 연결한다. 기존 F11/F15 비밀번호·수단 변경 후 전체 세션 및 binding 정리는 변경하지 않았다.
- `tests/f16.test.ts`, 기존 F17 typed actor의 family 필드, 아래 migration/HTTP 도구와 F12 fixture 확장.

profileVersion은 실제 name/department 변경에만 DB trigger가 정확히 1 증가한다. 같은 값은 0 증가·감사행 0이며, stale expectedVersion은 no-op 요청도 409다. 기존 F08 재신청도 동일 trigger를 적용받는다. authVersion/statusVersion은 profile 변경으로 증가하지 않는다.

모든 account 경로는 authenticate(false)로 시작한다. User→MFA→정렬된 본인 Session 잠금 후 actorInTransaction에서 상태/epoch/만료/철회/쓰기 MFA를 다시 검사한다. 읽기·종료는 idle/lastSeen/절대기한을 늘리지 않는다. 현재 family 또는 전체 종료는 commit 후 session/browser binding/F15 작업·오류 쿠키를 제거하고 기존 SIGNED_IN context row는 닫힌 채 둔다. User 뒤에 context DB 잠금을 추가하지 않았다.

## 실제 DTO·응답

접두사는 `/api/auth/account`다. 오류의 기존 SESSION_* 401, MFA 403, VALIDATION_FAILED 400, SERVICE_NOT_READY 503 계약을 유지하며 profile 충돌은 ACCOUNT_PROFILE_CONFLICT 409다.

| 요청 | 본문·쿼리 | 응답 |
| --- | --- | --- |
| GET `/profile` | 없음 | `{profile:{email,name,department,profileVersion}}` |
| PATCH `/profile` | `{name,department,expectedVersion}` | 같은 profile DTO |
| GET `/sessions` | `limit` 기본20/최대50, 선택 `cursor` | `{items:[{id,current,issuedAt,lastSeenAt,idleExpiresAt,absoluteExpiresAt,authenticationMethod}],nextCursor}` |
| DELETE `/sessions/:id` | 본문 없음 | 204, 응답 본문 없음 |
| POST `/sessions/revoke-others` | `{}` | 200 `{revokedCount}` |
| POST `/sessions/revoke-all` | `{}` | 204, 응답 본문 없음 |

department는 null/빈 문자열/공백이면 null, 이름·비어 있지 않은 부서는 기존 100자/제어문자 정책이다. expectedVersion은 양의 safe integer다. 이메일·권한 등 추가 필드는 400이다. session의 id는 물리 row가 아닌 안정적인 family UUID이며 대표 row는 최신 createdAt/물리 id로 고른다. 반환 필드는 원문 token/hash/IP/UA/epoch/MFA proof를 포함하지 않는다. cursor는 actor에 서명된다.

revokedCount는 현재 epoch·미철회·미만료인 본인 로그인 family 중 새로 종료한 개수다. 과거 만료 family는 세지 않는다. 선택된 family의 이전 회전 행도 함께 차단한다. 유효 UUID인 타인/없음/종료된 대상은 204·감사 증가 0이다. 다른 전체 종료는 현재 family/MFA/쿠키/버전/기한을 유지한다. 전체 종료는 해당 트랜잭션 시점의 본인 세션을 막으며 미래 로그인을 차단하는 기능이 아니다.

## 실행·누적 회차

작업 cwd는 `backend/`, 비민감 증거는 `.cache/F16/`다. 아래 각 범위는 **최초 1회 PASS, 실패 0회, 성공 후 재실행 0회**다. 자동 retry는 없다. runner의 build와 선택 test를 분리하여 build를 중복 실행하지 않았다.

| 범위 | 실제 명령 | 결과·증거 |
| --- | --- | --- |
| Prisma 생성 | `node scripts/db.mjs generate dev` | 1 PASS, DB 적용 없음, `generate-1.log` |
| build | `node scripts/backend.mjs build` | 1 PASS, `build-1.log` |
| 선택 단위/공유 검증 영향 | `node scripts/backend.mjs test --test-name-pattern='F16 |F07 policy:' dist/tests/f16.test.js dist/tests/f07.test.js` | 새 F16 2 + 기존 공유 입력 정책 1 PASS, `selected-1.log` |
| 실제 test PG migration·권한·보존 | `node scripts/f16-migration-check.mjs test` | 1 PASS, 2026-11-24T05:23:17.210Z, `migration-test-1.log` |
| 실제 Nest/test PG·서명 합성 OIDC 최소 HTTP | `node scripts/f16-qa-driver.mjs smoke test` | 1 PASS, 2026-11-24T05:24:20.668Z, `http-1.log` |
| QA 후 실제 dev PG migration·보존 | `node scripts/f16-migration-check.mjs dev` | 1 PASS, 2026-11-24T05:58:32.285Z, `migration-dev-1.log`, dev probe 없음 |

각 신규 mjs와 수정 fixture의 `node --check` 통과, 관련 수동 작성 파일 `git diff --check` 통과. 첫 build 전에 Prisma 타입/SQL native UUID/HTTP204/회전·clear 호출부/fixture 필수 필드/REF01 가독성을 대조했다. 같은 토큰을 유지하는 공백 정리는 첫 build 전에 끝냈다. 기존 성공 F11/F15/F17 전체 검사는 반복하지 않았다.

test migration은 소유 DB identity 확인 후 기존 모든 app 테이블(신규 컬럼 투영 제외)·grants/CHECK·F01/F02/bootstrap baseline을 비교했다. 자체 합성 기존 행 2개의 동일 시각 세션도 서로 다른 family로 backfill하고 실제 AuthService.actorInTransaction으로 기존 token 인증을 확인했다. profile 1회 증가/no-op/수동 counter 위조·family 재배정 거절, AccountEvent 최소 INSERT 및 UPDATE/DELETE 거절은 소유 rollback에서 확인했다. 가짜 AccountEvent 0, 합성 정리 후 기존 baseline 일치다.

최소 HTTP는 profile 증가/no-op/stale-no-op 충돌, 읽기 기한·두 epoch 보존, 안전 DTO·서명 페이지, 만료 family 제외한 others count·반복 no-op, 타인/미존재/종료204·감사0, 현재/전체 종료4종 쿠키 정리와 새 bootstrap/login, 실제 Google 운영자 MFA 회전의 동일 family·방법·최초절대기한 보존과 fresh 쓰기 경계를 확인했다. Google identity 연결은 소유 fixture precondition이며 기존 F15 연결 suite를 재검사한 것은 아니다. 모든 임시 원문은 메모리만 사용했고 출력하지 않았다.

## 독립 QA fixture·준비

소유 helper는 `scripts/f12-qa-fixture.mjs`의 기존 `createGoogleAuthFixture()`를 확장했다. 독립 QA는 test15433에서 그룹별 한 fixture를 순차 사용하고 `finally { await fixture.close(); }`로 종료한다. fixture마다 난수 AuthConfig HMAC secret으로 기존 quota를 분리하며 제한값/전역 counter는 바꾸지 않는다. 실제 Google/사용자 `.env` 값은 불필요하다.

```js
const fixture = await createGoogleAuthFixture();
const { origin, port } = await fixture.startApi({ port: 0, sink: safeSink });
const user = await fixture.create({ role: 'MEMBER', status: 'ACTIVE' });
const browser = fixture.browser();
// 기존 browser.auth(path, method, body, headers), code(), otp(), attachIdentity() 재사용
const state = await fixture.accountState(user); // 또는 소유 user.id
await fixture.expireFamily(user, familyId);
const release = fixture.holdAccountAction(user);
const pending = browser.auth('account/profile', 'PATCH', body);
await release.entered;
await fixture.changeAccountActor(user, { status: 'SUSPENDED' });
release();
await pending;
await fixture.close();
```

- `accountState(userOrId)` → `{authVersion,statusVersion,profileVersion,families:[{id,rows,timeValidNonrevoked}],events:[{operation,fields,revokedCount}]}`. timeValidNonrevoked는 시간·철회만의 진단 개수이며 epoch를 포함한 전체 인증 판정이 아니다.
- `expireFamily(userOrId,familyId)`는 소유 family만 과거 idle로 만든다. `changeAccountActor(userOrId,{status?,role?})`는 소유 합성 행만 잠그고 정상 trigger 경로로 바꾸는 경합 precondition이며 실제 관리 감사 성공으로 간주하지 않는다.
- `holdAccountAction(userOrId)` → 동기 release 함수, `release.entered:Promise<void>`. 실제 AccountService.initial의 인증/쓰기 MFA/CSRF/quota가 끝난 뒤 final transaction 전에 1회 대기한다. sleep이나 PostgreSQL 잠금 대기 증거로 해석하지 않는다. 동시에 1개만 유지하며 close도 해제한다.
- 기존 create는 F11/F09 helper를 재사용하여 생성 후 profile을 보완하므로 profileVersion을 1로 가정하지 않는다. GET profile의 값을 expectedVersion으로 사용한다.
- `fixture.browser(existingBrowser)`는 같은 쿠키/token/family 복제다. 독립 로그인 family를 만들려면 `fixture.browser()`의 새 browser로 로그인한다. MFA 회전 뒤에도 목록에서 같은 id/current가 유지된다.
- close는 소유 AccountEvent를 **User보다 먼저** 삭제하고 생성/기존 fixture 계정의 FK 정리 순서를 지킨다. baseline에 account_events도 포함하며 최소 HTTP에서 실제 close/baseline PASS를 확인했다. 타인/기존 자료는 정리하지 않는다.

독립 QA에는 동시 profile 요청 1승자/409, final actor 상태·역할·epoch·만료 변경, 종료/회전/로그인의 경합, 타인·만료 cursor, RECOVERY_ONLY/F11 제한 추가 경계와 UI generation/late 응답을 인계했다. root 최종 인계 기준 API profile/actors/families 각 최초 PASS·3개 fixture cleanup/baseline PASS, UI workflow/errors/late 최초 자동 PASS 및 소유 CSS 수정 후 layout 2차 PASS로 필수 미완료·추가 결함은 없다. 세부 원본은 QA 소유 `qa/reports/F16/`이며 backend에서 기존 성공 범위를 반복하지 않았다.

## QA 서비스·개발자 실행

ordinary test API는 `node scripts/backend.mjs start test > .cache/F16/api-test.log 2>&1`로 최종 build에서 준비했다. API PID **11971**, 시작 wrapper PID **11969**, cwd `/Users/jason/sourceCode/space-hub/backend`, listener `127.0.0.1:3001`, `/api/health/ready` 200을 확인했다. exec 세션 번호는 기록 복구에서 확인되지 않아 PID/cwd/명령으로 소유권을 확인했다. QA cleanup·사용 종료 통보 후 2026-11-24T05:58Z에 본인 wrapper/child/cwd/명령을 재확인하고 `kill -TERM 11969`로 정상 종료했다. 이후 `lsof -nP -iTCP:3001 -sTCP:LISTEN` 출력 0/종료코드1로 listener 없음 확인. 사용자 3000/5173/9229는 조작하지 않았다.

ordinary API는 기존 test 설정을 사용한다. 합성 Google 프로토콜 검증은 위 fixture의 별도 loopback port와 서명된 합성 transport를 사용한다. 이 준비는 실제 Google 성공을 뜻하지 않는다.

**dev15432 migration 최초 1회 PASS**. 독립 QA 통과 후 root 요청을 받아 사용자 3000/9229 listener를 먼저 읽기 확인했다. `lsof -nP -iTCP:3000 -iTCP:9229 -sTCP:LISTEN` 출력 0/종료코드1로 실행 중인 listener가 없었으며 사용자 프로세스를 종료하지 않았다. dev 분기·하위 Prisma deploy 명령·소유 DB identity 검사와 probe 미실행 조건을 읽기 대조한 뒤 다음 기존 도구를 최초 1회 실행했다.

```sh
cd backend
node scripts/f16-migration-check.mjs dev
```

2026-11-24T05:58:32.285Z(14:58:32 KST), 종료코드0/PASS. 소유 Docker/DB identity와 migrator 경로를 확인하고 기존 자료/두 epoch/credential/MFA/identity/session/심사·이력/grants/CHECK 및 F01/F02/bootstrap 보존을 확인했다. 모든 기존 User.profileVersion=1, 모든 기존 Session.familyId=row.id, 신규 AccountEvent=0, runtime 최소 SELECT/INSERT 허용·UPDATE/DELETE 거절 및 기존 보안 권한 보존이 PASS다. `probe: NOT_RUN_DEV`이며 합성 행/실제 사용자 변경·reset/bootstrap·추가 build/generate/test/HTTP는 실행하지 않았다. 비민감 결과는 `.cache/F16/migration-dev-1.log`에 보관한다.

이제 사용자가 기존 IntelliJ backend/frontend를 직접 재실행할 수 있다. 별도 합성 일반 회원으로 이름·부서만 수정하고 새로고침 후 유지, 두 브라우저의 family 목록·다른 로그인 종료와 현재/전체 종료 후 새 로그인, 이메일 조회 전용을 수동 확인한다. 운영자 쓰기는 기존 MFA 흐름을 사용한다. 실제 Google 원격 인증과 사용자 수동 확인은 이번 자동 검증 결과와 별도로 남는다. 자동 기동·실제 계정 편집·사용자 Google 설정/비밀 파일 변경은 하지 않았다.
