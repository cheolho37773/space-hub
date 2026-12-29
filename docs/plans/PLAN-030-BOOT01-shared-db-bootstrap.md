# PLAN-030 — BOOT01 공용 로컬 DB 최초 운영자 CLI 호환 보완

버전 **v1.0** · 작성일 **2026-12-01** · 작성자 orchestrator · 상태 **COMPLETED**

승인 기록(2026-12-01): 직전 v1.0 CLI 보완·회귀·공용 DB 읽기 check·문서화 요청에 사용자가 **“승인 합니다.”**라고 답했다. 이 범위만 승인하며 실제 운영자 생성·입력 재발급·DB/migration/seed·최종 push는 제외한다. 아래 미승인 문구는 제안 당시 이력이다. 기존 경로에서 backend→QA 직렬로 진행하고 사용자 최초 실패1회에 이어 검증2회차 묶음을 수행한다.

실행 배정: 이슈 [#51](https://github.com/cheolho37773/space-hub/issues/51), 브랜치 `fix/51-bootstrap-shared-db`, 기준 최신 dev `3fd68c063f9ade4eb7ce7e465178f63268f71b4d`. 작업 경로는 기존 프로젝트만 사용한다. 구현은 `/root/backend`, 읽기 전용 독립 check/회차 기록은 `/root/qa`, 공통 문서는 `/root`가 맡는다. F05의 BOOT01 보완 구간으로 로컬 사용량을 새 계측하고 이전 F05/F21 전체 사용량으로 해석하지 않는다.

## 1. 목표·승인 요청 범위

사용자의 `pnpm bootstrap:admin -- dev`가 `BOOTSTRAP_INPUT_OR_ENVIRONMENT`로 거절된 원인을 해결한다. 기존 공용 DB 하나를 유지하고, 최초 운영자 생성 CLI가 shadow DB 없이 안전하게 준비 상태를 확인한 뒤 기존 일회성 초기화 로직을 사용할 수 있게 한다. **계정 생성 자체는 이번 구현/QA에서 실행하지 않고, 수정 후 사용자가 IntelliJ Terminal에서 재실행한다.**

근거: [계획 Workflow](../../workflows/plan-feature.md), [자기 개선 Workflow](../../workflows/self-improvement.md), [공통 지침](../../AGENTS.md), 기존 [최초 운영자 안내](../../backend/docs/f05-members-bootstrap.md). 구현·테스트·설정/DB 쓰기는 상세 계획의 명시 승인 전 시작하지 않는다. 현재 요청은 오류 보고이며 이 계획 승인을 받은 것으로 기록하지 않는다.

## 2. 확인한 원인·현재 상태

- 사용자 실행은 Node 버전 경고 뒤 실제 CLI가 실행되어 고정 오류 코드로 종료됐다. `24.22.2` 선언과 설치 `24.22.3` 차이는 별도 경고이며 이를 근거로 Node 버전을 바꾸지 않는다.
- 읽기 확인 시 `.env.bootstrap.dev`는 일반 파일·0600·dev·필수 입력 존재·60분 제한 안이며 만료되지 않았다. 비밀번호/이메일/이름 원문은 출력하지 않았다. 승인 후에도 유효하다고 가정하지 않고 실행 시 다시 검사한다.
- `.env.migrate.dev`에는 migration URL이 있지만 shadow URL이 없다. `bootstrap-admin → createTargetClient('migrate') → loadTargetEnv`가 shadow URL을 필수로 요구하므로 공용 DB 구성과 충돌한다.
- 후속 `assertDatabaseIdentity`도 과거 F01/F02 기술 표식을 필수로 읽는다. 실제 공용 DB 읽기 SQL1회에서 **public.f01_probe 없음**, app.foundation_probe 있음·F02 행/`F02-dev` 일치, bootstrap singleton 있음·미초기화, 사용자/SUPER_ADMIN 각0명을 확인했다. 따라서 shadow 요건을 수정해도 없는 F01 테이블 조회가 후속 차단이다. 기존 공유 함수는 여러 QA fixture·사진 정리 등에서도 사용하므로 그 계약을 일괄 변경하지 않는다.
- 기존 경로는 `/Users/jason/IdeaProjects/toy_project/space-hub`이며 새 worktree/clone을 만들지 않는다. 사용자 생성 미추적 `backend/.agents/`, `.claude/`, `.windsurf/`, `skills-lock.json`은 읽기/변경/삭제/커밋 대상에서 제외한다.

## 3. 포함·제외 및 보안 불변 조건

포함: dev bootstrap 전용 설정/DB 식별 검증, 읽기 전용 `check dev`, 안전한 단계별 오류 코드, 최소 회귀·사전 점검, IntelliJ 사용자 인계 문서.

제외: 새 DB/스키마/shadow/test 생성, migration/reset/seed·가짜 표식 추가, 실제 계정 생성/승격/비밀번호 교체, bootstrap 입력 재발급·기존 파일 덮어쓰기, 인증/MFA/사진 키 준비, frontend·API·제품 데이터 모델 변경, 공통 migrate dev의 shadow 보호 완화, 의존성/Node 버전 변경.

기존 최초 운영자 생성의 입력60분·비밀번호 형식/해시·bootstrap singleton 잠금·회원 테이블 잠금·빈 회원 검사·쓰기 직전 만료 재검사·원자적 commit/rollback·완료 뒤 재초기화 금지는 그대로 유지한다. 실제 비밀/URL/PHC/회원 원문은 로그·문서·커밋에 넣지 않는다. DB 쓰기 권한은 기존 migrator만 사용하고 관리자 계정은 필요한 읽기 식별 확인에만 제한한다.

## 4. 최소 설계·파일 소유권

실제 변경은 **9개**(계획된 코드·문서8개와 안전한 check 결과 JSON1개)이며 backend 구현→독립 QA 확인으로 직렬 인계했다. 결과 JSON은 승인된 읽기 점검의 증거이며 추가 제품/DB 범위를 만들지 않는다. 작은 변경이라 역할별 구현을 병렬 분할하지 않았고 오케스트레이터가 공통 문서·Git을 조율했다.

| 경로 | 담당 | 변경 |
| --- | --- | --- |
| `backend/scripts/bootstrap-local-settings.mjs` 신규 | 기존 backend 담당 `/root/backend`, Sol high 지정 | bootstrap dev에 한정한 설정·DB identity/ready 검사 |
| `backend/scripts/bootstrap-admin.mjs` | backend | dev run을 새 helper로 연결, 읽기 전용 check dev·안전 오류 단계/코드 추가 |
| `backend/tests/bootstrap-local-settings.test.mjs` 신규 | backend | 설정·identity·CLI check의 정상/거절/비밀 비노출 회귀 |
| `backend/docs/f05-members-bootstrap.md` | backend | 공용 DB용 check→prepare→run 순서·오류 대응·일회성/만료·IntelliJ 인계 |
| `qa/reports/BOOT01/runs.md`, `check-dev-2.json` | 기존 QA `/root/qa`, Sol high 지정 | 사용자 실패와 실제 검증 누적·안전한 읽기 점검 결과/한계 기록 |
| 이 계획·`docs/lessons-learned.md`·관련 Workflow 필요한 절 | orchestrator | 승인/원인/검증 결과·예방책 기록 |

### 설정과 대상 식별

- dev 전용 helper는 `.env.migrate.dev`의 `MIGRATION_DATABASE_URL`을 필수로, 기존 shadow URL이 있으면 선택값으로 검증한다. shadow를 생성/접속하지 않는다. 현재 `readPrivateEnv`와 `validateUrl`을 재사용해0600·허용 키·빈값/자리표시자·부모 환경 충돌·127.0.0.1:15432/space_hub_dev·space_hub_migrator·schema=app 계약을 유지한다. 예상하지 않은 키·다른 대상/역할은 거절한다.
- 공통 `settings.mjs`의 migration/create 검증 및 기존 `createTargetClient`/`assertDatabaseIdentity`와 test 경로는 변경하지 않는다. 새 경로는 bootstrap CLI의 dev에만 명시 연결한다.
- 현재 Docker 소유 label·단일 컨테이너·healthy·고정 이미지·loopback 포트·볼륨/네트워크를 확인한다. 연결된 DB의 이름·현재 역할·서버 버전/내부 포트와 기존 `app` 스키마/필수 테이블·bootstrap singleton·적용된 F05 이력을 읽기 확인한다. 잘못된 대상/권한/실패 migration이면 쓰기 전에 거절한다.
- 과거 F01 표식은 존재하면 값 일치를 검사하고, 없을 때는 실제 소유·DB/역할·migration/스키마 검사를 필수로 사용한다. 표식을 만들거나 과거 QA를 완료한 것처럼 꾸미지 않는다. **정상 F02-dev 표식 검사는 유지**하고 누락/불일치 시 거절하며 자동 seed하지 않는다. 현재 DB의 F02는 읽기 진단에서 정상임을 확인했다.

### 읽기 전용 check와 오류

- `node scripts/bootstrap-admin.mjs check dev`는 입력 유효성·설정·소유·DB identity·초기화 가능 상태를 읽기 전용으로 확인하고 **bootstrapAdmin을 호출하지 않는다**. 실제 쓰기 가능성/DB 상태는 run의 원래 transaction 안에서 다시 검증한다.
- 표준 출력에는 단계명·준비 boolean·허용된 오류 코드만 남긴다. 파일 누락/권한·입력 만료·migration 설정·Docker 소유·DB 연결/identity·이미 초기화/회원 존재를 구분하되 경로·URL·DB 예외 원문을 노출하지 않는다. 기존 상위 오류 envelope와 일회성 도메인 오류는 유지한다.
- 새 입력을 만들거나 만료 파일을 재생성하지 않는다. 만료되면 그 사실과 필요한 사용자 조치를 보고하고 멈춘다. 모든 계정 생성은 사용자가 기존 run 명령으로 명시 실행한다.

## 5. 실행 순서·검증·회차

1. 사용자 v1.0 명시 승인 후 기존 경로에서 이슈·dev 기반 작업 브랜치를 준비한다. 현재 사용자 미추적 파일을 보존한다. 최종 push는 다시 별도 승인받고 성공 후 PR/dev 병합은 추가 승인 없이 진행한다.
2. backend 담당이 위 CLI 전용 변경·회귀를 작성한다. 제품 `bootstrap.ts`·공통 설정·기존 QA fixture를 수정하지 않는다.
3. 승인 범위의 문법/설정 회귀를 한 묶음으로 실행한다. 정상 shadow 없음/선택값, 잘못된 대상/역할/스키마/권한/부모 환경, F01 부재/값 불일치, DB 연결 실패/불명 소유, 이미 완료/회원 존재, check의 계정쓰기0·비밀 비노출을 검사한다. 새 DB 없이 순수 입력/대역으로 경계를 검증한다.
4. QA는 준비된 명령과 인계 결과를 재사용하고 실제 공용 DB의 check dev를 **읽기 전용으로 1회** 확인한다. 계정/데이터 변경·추가 DB·서버 재기동·전체 F05/F21 QA를 수행하지 않는다. CLI run은 사용자 재실행까지 남긴다.
5. 현재 오류의 사용자 실제 run 실패를 **1회차**로 기록한다(정확 시각은 미수집). 승인 후 관련 회귀+check를 **2회차 검증 묶음**으로 진행하며 원인 있는 추가 수정·재검증은 총3회 상한 안에서만 한다. 입력 파일 만료 등 새 환경 실패도 숨기지 않고 기록한다. 계정 생성 재시도를 에이전트가 대신 수행해 회차를 늘리지 않는다.
6. 완료 보고에 변경 파일·실제 명령/결과·입력 파일 만료 등 미준비 항목·사용자 재실행 절차를 포함한다. 준비가 확인되지 않은 상태를 생성 가능/로그인 가능으로 단정하지 않는다.

완료 기준: 공용 DB 전용 CLI가 shadow 없이 안전하게 검증되고, check가 계정/상태를 쓰지 않으며, 사용자의 기존 run 명령을 위한 준비 상태와 정확한 실패 이유를 확인할 수 있다. **운영자 생성 완료·MFA 등록·로그인 성공은 별도 사용자 실행/확인 전 미완료**다.

## 6. IntelliJ 수동 확인 인계

기존 프로젝트의 `backend` Terminal에서 `node scripts/bootstrap-admin.mjs check dev`로 사전 확인한다. 준비 PASS이고 입력이 유효한 경우 `pnpm bootstrap:admin -- dev`를 사용자가 실행한다. 성공 기대값은 `INITIAL_ADMIN_CREATED`다. 계정 값은 비추적 `backend/.env.bootstrap.dev`를 IntelliJ에서 직접 확인하며 채팅에 복사하지 않는다. 웹5173/API3100은 기존 실행 안내를 따르고 실제 계정 로그인·MFA 등록은 사용자가 확인한다.

사전 확인이 실패하면 같은 run을 반복하지 않고 단계·고정 오류 코드만 전달한다. 입력 만료/기존 계정·초기화 완료를 reset이나 임의 SQL로 우회하지 않는다.

## 7. 위험·복구·승인 기록

위험은 bootstrap 경계의 불필요한 확장이다. dev CLI adapter만 추가하고 공유 QA/test·migrate dev 보호·계정 transaction을 유지한다. 변경 후 실패하면 기존 입력·DB 상태를 보존한 채 코드만 승인 범위에서 정정한다. 새 계정을 에이전트가 만들지 않으므로 계정 롤백/삭제는 없다.

v1.0은 위 사용자 승인으로 실행을 완료했다. 자동 계정 생성/입력 재발급·Git push는 승인/실행 범위에 포함하지 않는다. 최초 운영자 생성·로그인/MFA 수용은 사용자 실행 전 미완료다.

## 8. 실제 결과·최종 인계 — 2026-12-01

- backend 대역 회귀는 누적 **2회차 묶음의 첫 실행 15/15 PASS**, 재실행0이다. `node --test --test-concurrency=1 tests/bootstrap-local-settings.test.mjs`로 무shadow·선택shadow 검증/엄격한 공통 shadow 보호·입력/파일/상속 보호·Docker/역할/스키마·migration/F02/F01·일회성/기존회원 거절·check의 readonly/계정함수 호출0·안전 오류·기존 test 분기 재사용을 확인했다. 새 helper/admin/test의 `node --check`도 PASS다.
- QA 실제 `node scripts/bootstrap-admin.mjs check dev`는 backend cwd에서 **단1회 PASS**, UTC05:59:00.150026~05:59:00.706381, exit0, `BOOTSTRAP_CHECK_PASSED`/phase ready/ready true다. 사용자 최초 run 실패1회에 이어 같은2회차 묶음으로 기록했고 새 예산을 만들지 않았다. [회차/검토](../../qa/reports/BOOT01/runs.md)·[안전 결과](../../qa/reports/BOOT01/check-dev-2.json)가 원본이다.
- dev의 migrator와 F01 확인 관리자 연결 모두 실제 READ ONLY transaction/ROLLBACK을 사용하며 check 분기는 bootstrapAdmin을 호출하지 않는다. 기존 공통 settings/bootstrap-settings·제품 bootstrap.ts는 git diff0이고 기존 account transaction/만료/잠금·test 경로는 유지했다. 입력·환경파일·DB/표식·migration/seed·계정 생성·설치·서비스 기동·Git 전송은 하지 않았다. 독립 DB 전후 snapshot은 찍지 않았으며 위 소스 검토/readonly 실행 근거와 구분한다.
- 수정 후 IntelliJ Terminal에서 `cd /Users/jason/IdeaProjects/toy_project/space-hub/backend` → `node scripts/bootstrap-admin.mjs check dev` → 준비 PASS이고 입력이 유효한 경우 사용자가 `pnpm bootstrap:admin -- dev`를 실행한다. 성공 기대 event는 `INITIAL_ADMIN_CREATED`다. 입력 만료 등 코드가 나오면 같은 쓰기를 반복하거나 파일/DB를 초기화하지 말고 해당 phase/code만 전달한다. 자격 정보는 비추적 `.env.bootstrap.dev`에서 사용자가 직접 확인한다.
- 점검 시 app/migrate/auth/mfa/photo dev 설정 파일과 frontend 의존성 경로는 존재했다. 실제 로그인/MFA·F21 사진 연동을 검증한 것은 아니다. 사용자 수동 확인은 기존 backend `start:dev`(3100)·frontend `dev`(5173) 실행 후 로그인·MFA 순서로 진행하며, 키/OTP/비밀번호는 전달받지 않는다.
- 기능 사용량은 F05의 이번 BOOT01 보완 등록 구간만 로컬 Git 제외 기록으로 종료·분석하고 이전 F05 전체나 청구 총합으로 확대하지 않는다. frontend는 미호출이다. 최종 push는 사용자 별도 승인 대기이며, 승인 후 PR/dev 병합은 기존 지침에 따라 추가 승인 없이 진행한다.
