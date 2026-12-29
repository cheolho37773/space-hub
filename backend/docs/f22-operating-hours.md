# F22 운영 시간·휴무 인계

기준: [PLAN-032 v1.0](../../docs/plans/PLAN-032-F22-operating-hours-and-closures.md), [API 계약 v1.0](../../docs/contracts/F22-operating-hours-api.md), 이슈 #54 / `feat/54-operating-hours`, 기준 dev `fc3c0b8`. 기존 프로젝트 `/Users/jason/IdeaProjects/toy_project/space-hub`만 사용한다.

## 구현·보안

건물은 기본 주간24시간, 공간은 저장되지 않은 version0 INHERIT다. 요일0은 일요일이며 요일당 최대4개 구간/전체28개 입력을 검사한 뒤 인접 구간을 병합한다. 날짜는 실재 YYYY-MM-DD, 조회 최대31일, 새 휴무는 한국 오늘부터366일 뒤까지다. 기존 휴무 명시 해제는 과거도 가능하다. Asia/Seoul 기준으로 비활성→건물 휴무→공간 휴무→주간표 교집합을 적용한다. 예약/점검 충돌을 판정한 것으로 표시하지 않는다.

회원/관리자는 같은 공개 정책 DTO만 받으며 actor·이력·인증정보를 노출하지 않는다. 실제 기존 AuthService/BuildingService가 승인 상태·권한·MFA·Origin/CSRF를 검사하고, actor→건물→층→공간→정책 순으로 잠근 뒤 시간·권한·쓰기 Origin/CSRF를 다시 검사한다. 표/휴무의 expectedVersion은 같은 policy version을 공유한다. no-op도 먼저 version을 확인한다. 첫 공간 정책 생성은 상위 잠금+unique로 직렬화한다.

운영정책 변경 시 최소 이력과 policy version, 대상 resource version을 같은 트랜잭션에서 바꾼다. resource의 내부 `operatingRevision` 증가를 기존 DB trigger의 변경 감지에 포함해 직접 version 수정 거절과 F21 photoSet 보호를 유지한다. 삭제 manifest는 정책/구간/휴무/이력을 결정적 순서로 포함하고 영향 DTO에 운영 count4개를 추가했다. FK cascade는 해당 대상에만 적용한다.

서버 공통 함수는 `operating-policy.ts`의 `effectiveDay` / `operatingIntervalAllowed`와 `operating.service.ts`의 `loadOperatingSnapshot`이다. 후속 호출자는 기존 actor/resource 잠금을 가진 일관된 transaction에서 snapshot을 로드한다. 여러 한국 날짜를 넘는 구간은 각 날짜를 반열림 구간으로 모두 검사한다.

## 제한 DB 도구·실제 결과

backend 작업 디렉터리에서 다음 승인된 명령만 사용한다. 기존 `db.mjs prepare/create`의 shadow/F01 전제를 완화하거나 우회하지 않는다. 새 도구는 strict private migration URL·Docker 소유·정확한 dev/역할/PG18.7/포트·app 소유·F02·완료 이력/SQL 체크섬을 확인한다. deploy 직전 앱43121/43122가 비어 있어야 한다. shadow/test/계정/schema 생성·seed/reset/전체 삭제는 없다.

```sh
node scripts/f22-db.mjs status dev
node scripts/f22-db.mjs generate dev
node scripts/f22-db-check.mjs baseline dev
node scripts/f22-db.mjs deploy dev
node scripts/f22-db-check.mjs verify dev
```

baseline은 `.cache/F22/migration-before.json`을0600·배타 생성하므로 성공 후 반복하지 않는다. 실제로 기존 업무표36개의 건수, 회원 버전 합계, 리소스 id/status/version만 보호 기록으로 보관했다. 이름·이메일·비밀번호/해시·세션 토큰은 수집/출력하지 않았다. 기존 건물/층/공간은0개라 기존 건물 backfill 실적은0건이며 이를 실제 데이터 행 검증으로 확대하지 않는다.

추가 migration `20261202010000_f22_operating_hours`는 SQL transaction 안에 lock_timeout5초·statement_timeout60초를 설정했다. deploy 최초1회 **PASS/exit0**(기존17개→F22 포함18개)이며 중단 뒤 기존 cell의 결과를 회수했고 중복 실행하지 않았다. verify 최초1회 **PASS/exit0**: 기존 안전 집계/리소스 버전 보존, 적용 이력/체크섬, 기본정책 집계, 본인 합성 ID의 CHECK/unique/FK/overlap/INHERIT·직접 version 거절 **11개 SQLSTATE 일치**, resource version 증가·cascade를 확인한 뒤 전체 rollback했다. fixture 생성 전이므로 기존 건물0개에 대한24시간 집계는 빈 집합이며 신규 건물의 실제7일 정책은 독립 API에서 확인한다.

## 검증 회차·한계

| 범위 | 실제 결과 |
| --- | --- |
| status | 첫 배치 승격 호출은 중단으로 실행 여부 불명. 이후 root 읽기 status가 기존17개/F22만 pending을 확인(exit1은 의도된 pending) |
| generate 준비 | use_default1은 Docker gate에서 실패해 Prisma 진입0. 승격2에서 실제 generate 최초1회 PASS·shadow 연결false |
| build | 1차는 never 함수의 TS narrowing·불가능 분기 참조·Request 대역/union 타입 오류로 실패. 최소 수정 후2차 PASS. 재반복0 |
| 도구 대역 | `node --test --test-concurrency=1 tests/f22-db.test.mjs` 최초1회2/2 PASS |
| 정책/서비스/삭제 영향 | 아래 선택 명령 최초1회12/12 PASS. 01:10:47Z 시작, 실패/재실행0 |
| baseline/deploy/DB rollback 검증 | 각각 최초1회 PASS. baseline wx 재실행0, deploy 중복0, verify11개 정확 SQLSTATE 확인 |
| 실제 API/브라우저·사용자 로그인/MFA | 아직 미실행. 아래 전용 fixture의 source/문법 준비만 완료했으며 root 신호 전 기동하지 않음 |

```sh
node scripts/backend.mjs build
node scripts/backend.mjs test '--test-name-pattern=^(F22 |F20 deletion impact)' \
  dist/tests/f22-policy.test.js dist/tests/f22-service.test.js dist/tests/f20.test.js
```

컴파일 실패의 원인은 `const`에 추론된 never 함수가 unknown 분기를 좁히지 못한 것과 새 대역의 불완전 타입이었다. 선언형 never 함수·분기상 불가능한 참조 제거·비연결 표준 IncomingMessage/Socket·명시적 optional 검사로 수정했다. 정책/계약/검사를 완화하지 않았다. 새 스크립트는 기존 TypeScript 공백 편집 기능을 사용해 source token 동일을 확인했고 생성물은 새 주석의 trailing whitespace만 정리했다. 설치·의존성/lock 변경·다른 역할 폴더 쓰기는 없었다.

## 독립 API fixture·기동 전 인계

root의 별도 기동 신호와 빈 포트 gate 후 owner가 다음 명령을 최초1회 실행한다. 현재는 실행하지 않았다.

```sh
node scripts/f22-api.mjs start dev
```

공용 dev의 F22 적용 완료를 확인한 뒤 난수 namespace의 합성 계정4개(admin/member/pending/suspended)와 해당 계정의 합성 세션/MFA만 생성한다. 기존 계정·bootstrap·실제 auth/MFA/photo 키는 변경하지 않는다. actual AuthService/gate를 사용하지만 합성 세션 준비를 사용자 로그인·MFA 성공으로 주장하지 않는다. Google cleanup/사진 worker는 이 harness에서만 대체하고, 기존 DEV03 resource-rate 옵션은 메모리 true로 사용한다. 일반 설정/env·Auth/MFA/CSRF/Origin 보호는 변경하지 않는다.

safe stdout `F22_API_READY`는 PID/cwd·APIbase·manifest 경로·안전 boolean만 출력한다. private manifest는 `backend/.cache/F22/<namespace>/manifest.json`(파일0600/디렉터리0700)이다. QA는 파일을 직접 읽으며 synthetic cookie/CSRF를 채팅·로그에 복사하지 않는다.

```text
version=1, namespace, baseUrl=http://127.0.0.1:43121, origin=http://127.0.0.1:43122
syntheticOnly=true, realAuthGate=true, cleanupOwnedOnly=true, resourceRateOptIn=true, ready=true
roles: admin, member, pending, suspended, noMfa, recovery, expired
각 role: {cookie,csrf}; admin2는 없으며 동일 admin 동시 요청 사용
targets.primary: {buildingId,floorId,spaceId,secondSpaceId}
targets.secondary/deletion/inactiveBuilding/inactiveFloor/inactiveSpace: {buildingId,floorId,spaceId}
owned: owner가 기록한 본인 user/session/building/floor/space ID 배열
```

허용 경로는 위 본인 ID의 F22 경로·삭제 preview, deletion 대상의 제품 삭제뿐이다. 리소스 생성/비활성화는 owner 준비 단계에서만 허용한다. 목록·auth·Google·photo·health·다른 리소스 경로는 차단한다. 잠금 이후 만료는 기존 실제 gate를 사용하는 서버 대역 검사로 확인했으며 외부 DB 제어 hook은 제공하지 않는다. 관리 fresh MFA의 현재 정책/유효기간을 유지하므로 API 검증은 준비 직후 진행한다.

종료는 owner가 정확한 PID/cwd를 재확인한 뒤 해당 PID만 SIGTERM한다. 준비 중 신호도 준비 결과를 기다린 뒤 정리하며, bind 실패 시 다른 프로세스에 cleanup HTTP를 보내지 않는다. 본인 건물은 기존 제품 preview/delete 경로로 정리한다. 정리용 새 proof도 본인 합성 운영자 세션에만 한정한다. 이후 본인 세션→MFA factor→credential→회원 순으로 ID/namespace를 함께 제한해 제거하고 기존 안전 count를 비교한다. resource rate opt-in으로 공유 throttle 쓰기는0이며 전역 정리는 없다. private manifest의 role credential은 종료 시 제거한다.

```sh
node scripts/f22-api.mjs residual dev /absolute/backend/.cache/F22/<namespace>/manifest.json
```

residual은 파일0600·경로/namespace·DB 소유를 확인하고 본인 ID의 계정/세션/MFA/credential/리소스/정책/구간/휴무/이력 잔여 건수만 읽는다. 모두0이어야 정상 정리다. 실패하면 원본 상태·manifest를 보존하고 임의 전체 삭제나 비밀 재발급을 하지 않는다.

## IntelliJ·사용자 확인

기존 경로/작업 브랜치에서 backend package.json의 `start:dev`(또는 build 후 `start:debug`)를 backend cwd로 실행하고 frontend package.json의 `dev`를 frontend cwd로 실행한다. API43121·웹43122·공용 DB15432·debug9229를 유지한다. 기존 `.env.app.dev`/auth/MFA loader를 사용하며 비밀을 IDE 설정/채팅에 복사하지 않는다. 이번 migration은 적용 완료지만 계정/MFA 준비와 실제 사용자 Run은 별도 확인 대상이다.

운영자로 로그인/MFA 후 합성 테스트 건물 기본정보의 “운영 시간·휴무”에서24시간을 확인하고 휴무 등록→공간 상속→공간 표 축소/교집합→새로고침→일반회원 읽기→휴무 해제를 확인한다. 사용자 Run은 사용자가 종료하며 에이전트 fixture 서버와 동시에43121을 점유하지 않는다. 독립 QA 원본은 [F22 실행 기록](../../qa/reports/F22/runs.md)이다.

## 최종 실제 API 결과

API1은 기본정책 확인 뒤 도구 대기로 합성 proof가 만료되어 실패했다. 제품 MFA 기한을 바꾸지 않고 `node scripts/f22-api-check.mjs 2`로 준비·검증·정리를 한 명령으로 묶었다. API2는80요청 PASS, 기본정책은API1 증거 재사용. 두 fixture 정리 완료 및 마지막 잔여11종0을 확인했다. runner와 인계문서의 이전 “미실행” 표현은 준비 당시 기록이다. 실제 사용자 로그인/MFA 성공으로 확대하지 않는다. 상세 회차는 QA 원본을 따른다.
