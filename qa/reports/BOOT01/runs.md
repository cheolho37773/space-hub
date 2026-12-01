# BOOT01 공용 DB 최초 운영자 CLI 검증 기록

기준: [PLAN-030 v1.0](../../../docs/plans/PLAN-030-BOOT01-shared-db-bootstrap.md) §3~6, [QA Workflow](../../../workflows/qa-feature.md), [QA 지침](../../AGENTS.md). 이슈 [#51](https://github.com/cheolho37773/space-hub/issues/51), 작업 브랜치 `fix/51-bootstrap-shared-db`, 기준 dev `3fd68c063f9ade4eb7ce7e465178f63268f71b4d`. 기존 작업 경로 `/Users/jason/IdeaProjects/toy_project/space-hub`만 사용한다. QA 담당 `/root/qa`의 쓰기 범위는 `qa/**`다.

## 현재 판정·승인

**2회차 검증 묶음 PASS.** backend 순수 대역15/15 PASS를 재사용하고 독립 소스 검토 뒤 root 실행 신호로 실제 `check dev`를 단1회 실행했다. exit0·`BOOTSTRAP_CHECK_PASSED`·`ready: true`를 확인했다. 자동 retry0이며 3회차를 사용하지 않았다. 이는 해당 실행 시점의 읽기 사전 점검 PASS다. 운영자 생성·로그인·MFA·이후 입력 유효성을 보장하지 않는다.

- 2026-12-01 PLAN-030 v1.0 승인 요청에 사용자 **“승인 합니다.”** 응답. dev bootstrap 전용 helper·읽기 전용 check·순수 대역 회귀·독립 검토·기록을 승인했다.
- 사용자 최초 실패를 1회차로 유지하고, backend 순수 대역 단위 검사 1회와 QA의 공용 DB 읽기 check 1회를 **동일 문제의 2회차 검증 묶음**으로 관리한다. 담당자/명령별로 회차를 초기화하지 않는다. 추가 수정·재검증은 원인과 수정 근거가 있을 때만 3회차 안에서 진행하며, 4회차는 별도 사용자 승인 전 실행하지 않는다. 자동 retry0.
- 실제 운영자 생성·승격·입력 재발급·비밀/인증/MFA/사진 설정·DB/migration/seed/reset·새 DB/스키마·설치·서버·Git 작업은 제외한다. 사용자 미추적 `backend/.agents/`, `.claude/`, `.windsurf/`, `skills-lock.json`은 읽기/변경하지 않는다.
- 기존 `.env.bootstrap.dev`가 지금도 유효하다고 가정하지 않는다. 만료면 시간 조작·재발급 없이 고정 오류 코드와 미검증 범위를 기록한다. QA는 이메일·이름·비밀번호·URL·키·OTP·해시·env 원문을 읽거나 증거에 복사하지 않는다.

## 누적 실행 원본

| 회차 | 실행자·범위 | 실제 명령 | 시각 | 결과·근거 |
| ---: | --- | --- | --- | --- |
| 1 | 사용자·기존 최초 운영자 CLI | `pnpm bootstrap:admin -- dev` | 정확 시각 미수집 | FAIL `BOOTSTRAP_INPUT_OR_ENVIRONMENT`. Node24.22.3/선언24.22.2 경고 뒤 CLI는 실행됐으며 버전 경고를 원인으로 판정하지 않음 |
| 2 | backend·순수 대역 경계 회귀 | `node --test --test-concurrency=1 tests/bootstrap-local-settings.test.mjs` | 정확 시작/종료 미수집, backend 인계 기준 | PASS15/15, 최초1회, 재실행0 |
| 2 (같은 묶음) | QA·독립 검토/실제 읽기 check | `node scripts/bootstrap-admin.mjs check dev` | 2026-12-01T05:59:00.150026Z ~ 05:59:00.706381Z | PASS exit0, `BOOTSTRAP_CHECK_PASSED`/`ready: true`, 단1회·retry0 |

1회차 원인 근거는 root의 읽기 조사와 승인 계획에서 인계했다. 기존 migrate loader가 shadow URL을 필수로 요구하지만 공용 DB 설정에는 없고, 후속 기존 identity 검사는 없는 `public.f01_probe`를 필수 조회한다. 기존 F02-dev 표식과 app.foundation_probe·bootstrap singleton은 인계 당시 존재했으며 singleton 미초기화·사용자0·SUPER_ADMIN0이었다. 이는 이전 읽기 결과이며 QA가 현재 상태를 재조회하거나 입력 만료 여부를 재검증한 결과가 아니다. F01 표식 생성·seed나 shadow DB 추가로 우회하지 않는다.

## 2회차 준비·판정 기준

1. backend가 dev 전용 helper·CLI 변경·순수 대역 회귀의 실제 명령·시각·대상·결과를 인계한다. QA는 통과한 회귀를 반복하지 않는다. 공통 `settings.mjs`·`createTargetClient`/`assertDatabaseIdentity`·제품 `bootstrap.ts`의 기존 보호를 변경하지 않았는지 독립 읽기 검토한다.
2. helper가 shadow 없이 명시적인 dev 대상만 허용하고, 입력 파일 권한/허용 키/부모 환경 충돌·고정 DB/역할/schema·Docker 소유·단일 컨테이너/healthy·F02 표식·migration/테이블·초기화 상태 검사를 유지하는지 확인한다. 잘못된 대상/권한/소유·누락/불일치 표식·실패 migration·회원 존재/이미 초기화 거절은 backend 순수 대역 증거와 코드를 대조한다.
3. `check dev` 경로가 `bootstrapAdmin`이나 계정 생성·DB 쓰기를 호출하지 않는지 확인한다. 입력60분·쓰기 직전 만료 재검사·singleton/회원 잠금·빈 회원 검사·원자적 transaction·재초기화 금지가 기존 run 경로에 유지돼야 한다. check 통과를 실제 run/로그인/MFA 성공으로 확대하지 않는다.
4. 실행 전에 helper와 CLI의 파일/캐시 부작용을 읽기로 확인한다. backend 폴더에 cache·생성물 쓰기가 있으면 owner/root가 처리하거나 범위를 명시 조율하기 전 QA가 실행하지 않는다. 최종 출력은 허용된 단계·boolean·count·고정 오류 코드만 남기며 원문 비밀·계정·DB 예외는 수집하지 않는다.
5. backend 인계와 root 신호가 모두 도착한 뒤 cwd `/Users/jason/IdeaProjects/toy_project/space-hub/backend`에서 `node scripts/bootstrap-admin.mjs check dev`를 **단1회** 실행한다. 실제 공용 DB `127.0.0.1:15432 / space_hub_dev` 하나의 읽기 check만 허용한다. 실제 계정 run/prepare·입력 재발급·별도 SQL·DB/서버 변경은 하지 않는다.
6. exit code·안전 출력·정확 실행 시각·도달 단계·실패 코드·미검증을 기록한다. 만료/환경 거절도 숨기지 않는다. 준비·코드·대역·실 DB 읽기 결과와 실패/미실행을 구분하고, 동일 DB 상태 불변은 허용된 flags/count 증거가 있을 때만 판정한다.

## 독립 검토·실제 check 증거

- backend 구현4개 파일과 순수 대역 회귀 코드를 읽었다. 공통 loader의 shadow 필수 조건을 그대로 두고 dev CLI만 새 helper로 연결한다. shadow 선택값은 기존 URL 계약으로 검증만 하며 연결/생성하지 않는다. root의 공통 `settings.mjs`·`bootstrap-settings.mjs`·제품 `bootstrap.ts` diff0 인계를 재사용했고 QA가 Git 명령으로 반복하지 않았다.
- 입력 검사는 기존 정확 키·0600 regular-file·symlink 거절·크기 제한·부모 환경 충돌·60분 유효기간을 유지한다. 코드/대역에서 잘못된 DB/역할/schema·Docker 소유·권한·migration·F02/F01 값 불일치와 회원 존재/초기화 완료를 거절함을 확인했다. 실제 잘못된 자격이나 다른 DB에 접속하는 추가 실험은 하지 않았다.
- 실제 CLI의 `command === 'check'`는 `{ readOnly: true }` client를 사용하며 `bootstrapAdmin` 분기로 진입하지 않는다. migrator와 F01 읽기용 관리자 연결 모두 `default_transaction_read_only=on` 및 `BEGIN READ ONLY → SELECT → ROLLBACK`이며 연결을 종료한다. 관리자 자격은 읽기 식별 전용이다. 기존 `local-db status dev`는 소유 label/컨테이너/볼륨/네트워크·Docker 상태 조회만 하고 up/verify/seed를 호출하지 않는다. source 검토상 check 경로의 파일/캐시 생성0이다.
- 기존 run의 입력 해시·singleton FOR UPDATE·회원 테이블 잠금·빈 회원 확인·쓰기 직전 만료 재검사·원자적 COMMIT/ROLLBACK·재초기화 금지를 읽기로 확인했다. QA는 run/prepare를 실행하거나 DB를 수정해 이 경계를 재현하지 않았다.
- 정확 실행 시각과 원문 비노출을 위해 안전한 inline wrapper가 backend cwd에서 위 Node CLI를 정확히1회 호출했다. stdout/stderr는 메모리에서 고정 event/phase/code·boolean·`values: hidden`만 허용 목록으로 투영했다. 예상외 출력0줄이며 계정/URL/해시/env 원문을 기록하지 않았다. 안전 실행 원본은 [check-dev-2.json](check-dev-2.json)이다. wrapper는 QA 증거 파일만 작성했고 backend 산출물·환경을 생성하지 않았다.
- 실행 source SHA-256: `scripts/bootstrap-admin.mjs` = `7dc6b012a04b4c41b5ef2305755bdd2c745583eb88becb779df447fd8bd8c22d`, `scripts/bootstrap-local-settings.mjs` = `f027b58a4aac9227cf29114db9b569fb3ca330c6322575274235841d8b45be75`. 실제 check 안전 출력은 `event: BOOTSTRAP_CHECK_PASSED`, `phase: ready`, `ready: true`, `values: hidden`이다.
- 실제 공용 dev DB 준비 gate를 읽기 통과했으며 계정 생성/입력 재발급/DB 쓰기·migration·seed·추가DB·설치·서버/Git 작업0이다. check 전후 별도 SQL snapshot은 실행하지 않아 독립적인 before/after count 비교 결과는 없다. 데이터 비변경 판단의 근거는 check의 읽기 전용 트랜잭션·쓰기 호출 부재이며, 과거 사용자/SUPER_ADMIN0을 이번 직접 조회 숫자로 재기록하지 않는다.

## 미완료·사용자 인계 경계

backend 인계·독립 코드 검토·읽기 check는 완료했다. 운영자 생성·MFA·로그인 성공은 사용자가 직접 실행/확인하기 전 미완료로 유지한다. 최종 root 보고에는 승인 계획 §6에 따른 기존 경로의 IntelliJ Terminal 사전 check·기존 run 명령·기대값 `INITIAL_ADMIN_CREATED`·고정 오류 전달·만료/이미 초기화 우회 금지를 포함하도록 인계한다. 점검 후에도 입력이 만료되거나 DB 상태가 바뀔 수 있으므로 계정 생성 가능을 단정하지 않는다. 이 안내는 지금 계정 생성을 승인하거나 실행한 기록이 아니다.

메타데이터는 root가 F05/BOOT01 보완 구간으로 등록했으며 QA는 별도 수집하지 않는다. 이전 F05/F21 전체 사용량으로 해석하거나 미수집 수치를 추정하지 않는다.
