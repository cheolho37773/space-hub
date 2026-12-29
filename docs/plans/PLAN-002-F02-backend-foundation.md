# PLAN-002 — F02 백엔드 기본 실행·Prisma·기본 보안

작성일: 2026-11-17 KST · 버전: **v1.0** · 상태: **COMPLETED**

## 1. 요청·승인과 현재 상태

| 항목 | 내용 |
| --- | --- |
| 사용자 요청 | F01 및 Compose 수정 이후 “다음 단계를 진행해줘.” |
| 이번 단계 | 체크리스트 F02 구현 및 검증 완료 |
| 실제 승인 | 현재 채팅의 사용자 답변 **“PLAN-002 v1.0 F02 승인 합니다.”**, 기록일 2026-11-17 KST. v1.0 F02 전체 범위 승인 |
| Workflow | [기능 계획](../../workflows/plan-feature.md), 승인 후 구현·QA Workflow 적용 |
| 기준 | [F02 체크리스트](../11-implementation-checklist.md#f02-백엔드-기본-실행prisma기본-보안), 06 아키텍처·09 보안·10 실행·12 비밀 관리, AC-E01/E02의 백엔드 부분 |
| 승인 요청 | 아래 F02 패키지·코드·로컬 DB 권한/앱 스키마·합성 마이그레이션/검증·IntelliJ 인계 |
| 승인하지 않은 것 | F03 이후 구현, Git commit/push, 배포·외부 메시지 발송·도구 설치/업그레이드 |
| 완료 근거 | 자동 검증 AC01~09 통과 및 사용자 IntelliJ 수동 검증 AC10 통과 |

관측한 저장소 기준: **main / 6ac68d0**, 계획 작성 전 작업 트리 clean, remote 이름 origin 존재. 원격과 동기화됐거나 이전 기능이 push됐다는 의미는 아니다. backend에 package.json·잠금 파일·Prisma schema는 아직 없다. Node **24.22.2**, pnpm **10.34.9**, 설치 IntelliJ **2026.2.4**를 확인했다. NodeJS 플러그인 디렉터리는 존재하지만 활성화·구독·디버거 사용 가능은 미검증이다.

F01의 마지막 실제 검증은 PostgreSQL **18.7/ARM64**, 개발 **15432**, QA **15433**이다. 이번 계획 단계에서 Docker 명령·DB 접속·실제 .env 열람·설치·소스/실행 설정 생성은 하지 않았다. 현재 DB 기동·포트·권한은 승인 후 재확인한다.

## 2. 목표와 범위

IntelliJ 또는 동일한 패키지 명령으로 NestJS API를 직접 실행·디버깅하고, Docker PostgreSQL에 **일반 앱 계정**으로 연결한다. Prisma Migrate의 첫 이력을 개발/QA에 적용하며, 기본 보안 처리를 실제 검증한다.

### 포함

- backend 독립 패키지·잠금·TypeScript/ESM 빌드·실행·테스트 구성.
- 개발/QA별 앱·마이그레이션 자격 정보, 최소 권한 역할, app 스키마와 합성 기술 모델 하나.
- liveness/readiness, 환경 검증, 입력 검증, 공통 오류·요청 ID·비밀을 제외한 로그, 기본 보안 헤더.
- 실제 Prisma CRUD·권한 거절·동일 migration 적용·기존 F01 표식 보존·실패 경로 검사.
- IntelliJ Run/Debug 안내와 실제 사용자 확인 기록, 역할별 토큰·QA 회차·원격 반영 상태 기록.

### 제외

회원/인증/OAuth/예약/건물/Slack·업무 테이블·초기 운영자, 프론트엔드, F04의 범용 QA 환경, Redis, 개발계 Dockerfile/배포·TLS 구성은 제외한다. 서비스가 만들어졌다는 이유로 인증·개인정보 보호 전체를 완료했다고 표시하지 않는다. 로그인 rate limit·쿠키/CSRF는 실제 인증 기능 계획에서 다룬다. 기존 DB/볼륨 초기화·삭제, 사용자 프로세스 종료, Git 초기화·remote 설정·commit/push도 이번 승인 범위 밖이다.

## 3. 승인받을 실행 기준

| 항목 | 제안 | 적용·이유 |
| --- | --- | --- |
| 런타임/패키지 관리자 | 기존 Node 24.22.2 / pnpm 10.34.9 | 전역 설치·업그레이드 없이 사용 |
| NestJS | common/core/platform-express/testing **12.5.1** | 버전군 일치. CLI **12.0.13**을 backend 개발 의존성으로 설치 |
| TypeScript | **6.0.3**, type: module / NodeNext | Nest 12 ESM 기준, CLI의 TS 범위와 일치 |
| Prisma | prisma / @prisma/client / @prisma/adapter-pg **7.10.1** | 세 패키지 정확히 고정. prisma@latest/8 RC 사용 금지 |
| 기본 의존성 | pg 8.23.1, rxjs 7.8.2, reflect-metadata 0.2.2, helmet 8.3.0, class-validator 0.15.1, class-transformer 0.5.1 | 공식 registry에서 확인한 제안. 타입 패키지도 호환 버전으로 lock |
| API | 개발 127.0.0.1:3000 / QA 127.0.0.1:3001 | 승인 후 충돌 검사. 충돌 시 임의 종료·변경하지 않고 보고 |
| 디버그 | 개발 127.0.0.1:9229 | 외부 바인딩 금지, 충돌 시 보고 |
| DB | F01의 개발/QA DB·포트·이미지 유지 | 기존 컨테이너 구성 수정·이미지 교체 불필요 |
| DB 스키마 | 두 DB의 app | public.f01_probe를 이동·삭제·Prisma baseline에 편입하지 않음 |
| 테스트 | tsc로 컴파일한 코드 + Node 내장 test·@nestjs/testing, QA는 Node 스크립트 | 별도 Vitest/Jest/변환기·범용 QA 패키지 설치 불필요 |

버전 판단의 근거는 [Nest migration 안내](https://docs.nestjs.com/migration-guide), [Nest 패키지 메타데이터](https://registry.npmjs.org/@nestjs%2fcore/12.5.1), [Prisma CLI 7.10.1 메타데이터](https://registry.npmjs.org/prisma/7.10.1), [Prisma 지원 상태](https://www.prisma.io/docs/orm/release-status)다. 문서의 최신 경로는 Prisma 8 RC 내용으로 이동할 수 있으므로 **v7 문서·명령만** 사용한다. 실제 설치 시 동일 버전의 peer/engine·보안/무결성 조건을 확인하고 중요한 비호환이 있으면 버전을 조용히 교체하지 않는다.

처음부터 확정한 기술 스택·역할 폴더·DB 포트·사용자 IntelliJ 실행 방식은 다시 질문하지 않는다. 이번 제안은 계획 승인으로 채택한다. 앱 실행을 막지 않는 제품 정책 미정 사항은 해당 기능 단계에 남긴다.

## 4. DB·권한·마이그레이션 설계

### 역할과 관리 범위

두 PostgreSQL 서버는 F01에서 분리되어 있다. 각 서버에 같은 역할 이름을 사용하되 비밀번호는 환경마다 다르게 생성한다.

| 계정 | 권한 | 사용 경로 |
| --- | --- | --- |
| 기존 F01 관리자 | 기존 초기 superuser, 권한/DB 준비·F01 DB 관리에만 사용 | F01 DB 관리 도구·승인된 bootstrap만, API 사용 금지 |
| space_hub_migrator | app 소유, 그 안의 migration DDL·metadata 관리 | Prisma CLI만, 앱에 전달 금지 |
| space_hub_app | app USAGE + FoundationProbe의 명시적 CRUD만 | API·합성 seed/CRUD 검사 |

두 새 역할은 NOSUPERUSER·NOCREATEDB·NOCREATEROLE·NOREPLICATION·NOBYPASSRLS이며 앱은 migrator 멤버가 아니다. `_prisma_migrations` 권한과 광범위한 default/table grants는 앱에 부여하지 않는다. 추후 업무 테이블 권한은 해당 migration에서 명시한다.

bootstrap은 지정된 F01 컨테이너/서버·DB·관리자·소유 label을 검증하고, 예상하지 못한 역할·app 스키마·사용자 테이블이 있으면 덮어쓰지 않고 중단한다. 기존 public 표식은 알려진 F01 표식인지 읽어 확인한다. **해당 두 DB에서만 public 스키마의 PUBLIC 권한을 제한**해 앱의 public 접근을 막고 관리자의 표식 접근은 유지한다. 이는 이번 승인에 포함하는 ACL 변경이다. 다른 DB·프로젝트의 ACL은 변경하지 않는다.

역할·스키마/ACL provisioning SQL도 backend 안에서 버전 관리한다. app의 소유자는 migrator로 명시하고, 앱 테이블 DDL·모델별 GRANT는 Prisma migration 이력에 둔다. 비밀번호 DDL은 매개변수화된 PostgreSQL format의 %I/%L로 안전하게 구성해 메모리에서 실행한다. 값·SQL 원문·URL·드라이버 오류 원문을 명령 인자/로그에 넣지 않는다. 기존 역할의 비밀번호를 자동 교체하지 않는다.

### shadow와 초기 모델

- 개발 PostgreSQL 서버에만 **space_hub_shadow** DB를 새로 만들고 migrator가 소유하게 한다. PUBLIC CONNECT를 제한하며 앱의 접속은 거절한다. migrator의 CREATEDB는 켜지 않는다.
- shadow URL이 개발/QA URL과 같거나 DB 이름·호스트·포트가 허용 대상과 다르면 실행하지 않는다. migrate dev의 자동 soft reset은 **전용 shadow만** 허용한다. 개발/QA DB·app·public의 reset은 허용하지 않는다.
- Prisma datasource는 `schemas = ["app"]`, 모델은 `@@schema("app")`, CLI URL은 `schema=app`으로 고정한다. PrismaPg adapter에도 app 스키마를 명시한다. generator는 prisma-client / `moduleFormat = "esm"`, 출력은 backend/src/generated/prisma다.
- FoundationProbe 모델 하나: id 문자열 PK(최대 64), marker 합성 문자열(최대 64). app.foundation_probe에 매핑한다. 개인정보·예약/회원 모델은 만들지 않는다.
- `migrate dev --create-only --name foundation`으로 초기 SQL을 생성해 범위·GRANT·삭제 여부를 검토한다. **같은 SQL 이력**을 `migrate deploy`로 개발·QA에 적용한다. QA deploy에는 shadow가 필요 없다.
- generate와 seed는 별도로 명시 실행한다. seed는 **앱 전용 환경으로 실행하는 독립 Node 진입점**이며 migration용 prisma.config.ts를 로드하거나 migrator 자격 정보를 요구하지 않는다. 컴파일한 seed가 환경별 고정 F02 표식 하나를 upsert하며 관리자/회원 계정은 생성하지 않는다. CRUD 테스트는 실행별 합성 ID만 만들고 해당 ID만 정리한다.
- db push·migrate reset·force reset·드리프트에 대한 자동 초기화를 사용하지 않는다. 실패한 migration은 상태·영향을 보고하고 전진 수정 계획을 정한다. baseline/resolve로 적용된 척하지 않는다.

F02 이후 F01의 전체 verify는 업무용/새 테이블을 감지해 거절할 수 있다. 이 보호를 완화하거나 기존 F01 QA를 무조건 반복하지 않는다. F02 검증에서는 public 표식의 보존을 읽기 확인한다. [v7 shadow 동작](https://www.prisma.io/docs/orm/v7/prisma-migrate/understanding-prisma-migrate/shadow-database)과 [개발/배포 migration 흐름](https://www.prisma.io/docs/orm/v7/prisma-migrate/workflows/development-and-production)을 적용한다.

## 5. 환경 파일·비밀·설치 경계

| 파일 | 내용·소비자 |
| --- | --- |
| 기존 backend/.env | F01 관리자 설정 그대로 보존. F01 DB 관리 도구·bootstrap만 읽음 |
| backend/.env.app.dev / .env.app.test | 대상별 DATABASE_URL, API_HOST, API_PORT, NODE_ENV. 앱 전용 |
| backend/.env.migrate.dev / .env.migrate.test | 대상별 MIGRATION_DATABASE_URL, 개발 파일의 SHADOW_DATABASE_URL. Prisma CLI 전용 |
| backend/.env.app.example / .env.migrate.example | 실제 값 없는 변수 계약·자리표시자 |

실제 파일은 모두 0600·Git 제외다. 기존 파일은 그대로 보존하고 새 파일은 배타적으로 생성한다. 준비 도중 일부 파일/역할만 생겼으면 상태를 보고하고 자동 덮어쓰기·자격 정보 재생성·권한 초기화를 하지 않는다. API 프로세스에는 선택한 앱 파일의 값만 전달하고 관리자·migrator·shadow 비밀번호를 전달하지 않는다. 부모 셸 계약 값 충돌은 변수 이름만 알리고 거절한다. URL 구성에는 사용자/비밀번호 URI 인코딩을 적용한다.

Prisma CLI는 prisma.config.ts에 지정한 migration URL만 사용한다. 런타임 설정과 자동으로 섞지 않는다. 개발/QA DB 이름·포트·schema와 역할을 확인해 잘못된 대상에 migration·seed를 실행하지 않는다. 일반 로그/에러 응답·테스트 assertion에는 비밀 비교값·전체 환경을 출력하지 않는다.

설치는 backend에서 로컬 pnpm으로만 한다. packageManager와 정확한 버전/lock을 기록하며 pnpm store/cache·Node/Prisma 임시/생성물은 backend/.cache·backend/node_modules·backend/src/generated 안으로 제한한다. 허용한 패키지에 필요한 설치 스크립트만 확인해 승인 범위에서 실행하고 전역 설정·전역 도구·루트 workspace/잠금 파일은 만들지 않는다. 경계를 지킬 수 없는 도구 동작은 중단·보고한다. 생성물과 캐시는 루트 .gitignore에 오케스트레이터가 제외한다.

## 6. API·기본 보안 계약

로컬 HTTP는 loopback 개발용이다. 개발계 TLS·외부 공개는 이 단계에 포함하지 않는다. 런타임은 Nest/Express를 사용하고 TypeScript decorator metadata를 컴파일한다. Node의 단순 TS stripping을 Nest 빌드 대체로 사용하지 않는다.

| 메서드·경로 | 정상 응답 | 실패·노출 기준 |
| --- | --- | --- |
| GET /api/health/live | 200, {status: ok} | DB 연결 여부와 무관한 프로세스 생존 |
| GET /api/health/ready | 200, {status: ready} | 실제 Prisma로 app.foundation_probe 조회. 연결·migration 미적용/권한 오류면 503 SERVICE_NOT_READY |
| 미등록 API 경로 | 해당 없음 | 404 NOT_FOUND, 공통 오류 형식 |

표의 객체는 필드 설명이며 실제 본문은 JSON이다. health 응답에 DB 주소·계정·버전·원본 오류를 노출하지 않는다. readiness는 connect/query timeout 각 2초·작은 pool(최대 5)로 제한하고 응답 5초 이내를 검증한다. DB 장애 시 프로세스는 살아 있게 하며 ready만 503으로 처리한다. SIGTERM/SIGINT에서 HTTP·DB pool·watch 자식 프로세스를 정상 종료한다.

- 공통 오류: `{error:{code,message,details?},requestId}`. 400 VALIDATION_FAILED/INVALID_JSON, 404 NOT_FOUND, 413 PAYLOAD_TOO_LARGE, 500 INTERNAL_ERROR, 503 SERVICE_NOT_READY. details는 안전한 필드명/검증 코드만 담고 입력값·stack·SQL·URL은 담지 않는다.
- 요청 ID는 **서버가 UUID 생성**하며 X-Request-ID 응답 헤더와 오류 본문·로그에 같은 값을 사용한다. 클라이언트가 준 임의 ID는 그대로 신뢰하지 않는다.
- 전역 ValidationPipe: whitelist·forbidNonWhitelisted·transform. 암묵적 임의 타입 변환은 끄고 검증 대상/value 출력도 끈다. 아직 제품 DTO가 없으므로 전용 **테스트 fixture controller**로 정상/추가 필드/잘못된 타입을 검사하며 제품에 echo/test API를 노출하지 않는다.
- Helmet·x-powered-by 제거, JSON body 제한 32KiB, trust proxy 비활성. CORS는 F02에서 기본 비활성이고 쿠키 자격 증명 허용 없음. F03에서 웹 origin을 정해 allowlist를 연결한다. CORS를 인증 수단으로 간주하지 않는다.
- 로그는 시각·서버 요청 ID·HTTP 메서드·일치한 라우트 템플릿(미등록은 고정값)·상태·소요 시간·안전한 오류 코드만 허용한다. 원문 URL/query/body/Authorization/Cookie·DB URL·원본 예외는 제외한다. 일반 운영 감사 로그 구현은 후속 업무다.

[Nest 입력 검증](https://docs.nestjs.com/techniques/validation)·[오류 처리](https://docs.nestjs.com/exception-filters)·[보안 헤더](https://docs.nestjs.com/security/helmet)의 API를 기준으로 실제 버전 동작을 검사한다. 로그인·가입·개인정보 접근 API가 생기기 전 별도 인증/권한/CSRF 계약을 승인받는다.

## 7. 구현 파일·소유권·인계

예상 **30~40개 명시적 코드/설정/문서 파일**과 lock/Prisma 생성물이다. 생성 파일 전체를 미리 빈 파일로 만들지 않는다. 20~49개 작업이지만 의존성이 있으므로 backend 구현 후 QA로 **직렬 인계**한다. 상시 frontend 팀이나 병렬 DB 설계는 필요 없다.

| 경로·파일 묶음 | 단독 작성자·책임 |
| --- | --- |
| backend/package.json, pnpm-lock.yaml, .npmrc, tsconfig*.json, nest-cli.json | backend: 독립 패키지·버전·빌드·캐시 경계 |
| backend/src/main.ts, app.module.ts, common/config·http, modules/health, common/prisma | backend: 부팅·설정·오류·로그·상태·Prisma 서비스 |
| backend/prisma.config.ts, prisma/schema.prisma, migrations/…foundation/migration.sql·migration_lock.toml, prisma/seed.ts | backend: v7 이력·생성·합성 데이터 |
| backend/src/generated/prisma/** | backend 생성물, 비추적 |
| backend/scripts의 앱 실행·환경/권한 준비·migration/seed 진입점, infra/db/bootstrap SQL | backend: 명시 대상·선택 비밀·권한·정상 종료 |
| 위 환경 파일과 예시, backend/tests/*.test.ts, backend/docs/backend-development.md | backend: 단위/실제 DB 검사·IntelliJ 인계 |
| qa/scripts/f02-check.mjs, qa/reports/F02/runs.md 및 비밀 없는 증거 | qa: 독립 API/보안·결과·회차 기록. 패키지/프레임워크 설치 없음 |
| .gitignore, docs/plans·contracts·usage·관련 진행 문서 | 오케스트레이터: 공통 계약·승인·통합·토큰/push 상태 |

같은 파일 동시 수정·폴더 밖 쓰기를 금지한다. QA가 환경을 변경하거나 서버를 시작/중지해야 하면 backend에 요청한다. 프론트엔드 파일은 수정하지 않는다.

현재 실제 배정은 오케스트레이터 주 세션, **/root/backend_f01_impl, GPT-6.1 Sol/high의 backend 구현**, **/root/qa_f01, GPT-6.1 Sol/high의 QA**다. 같은 backend 담당의 읽기 전용 계획 검토가 선행됐다. frontend는 미호출이다. QA는 독립 절차/보고서를 준비하고, 실제 runtime 검증은 backend 환경 준비·인계 후에만 수행한다. 실제 배정이 바뀌면 기록한다.

## 8. 승인 후 실행 순서·Tool 계약

아래 명령은 **구현할 진입점 제안**이다. 아직 package.json·코드가 없으므로 실행하지 않았다. backend 작업 디렉터리 기준이며 실제 제공 help·결과로 인계를 갱신한다.

1. 실제 Node/pnpm·DB 소유권/상태·API/debug 포트·Git 제외·IntelliJ 기능 전제 재확인. 기존 DB가 중지됐으면 F01 도구로 해당 프로젝트만 시작할 수 있다. 도구 설치/GUI 시작·타 프로세스 종료는 하지 않는다.
2. 오케스트레이터가 .gitignore와 F02 API 계약 문서를 준비하고 backend가 패키지/설정·선택 환경 로딩/검증을 작성한다.
3. `pnpm install`로 backend 의존성/lock을 만들고 타입·peer/ESM·캐시/설치 스크립트 경계를 확인한다. 자동 전역 설치나 외부 생성 템플릿 실행은 없다.
4. `pnpm db:prepare -- dev`, `… -- test`: 새 역할·환경 파일·app 스키마 ACL·개발 shadow 준비. 실제 .env 내용을 화면에 출력하지 않는다.
5. `pnpm db:migrate:create`: 개발 migration 전용 환경으로 create-only. SQL을 검토하고 두 환경의 `pnpm db:migrate -- dev|test`로 같은 이력을 적용한다. `pnpm db:generate`와 migration status를 명시 확인한다.
6. `pnpm typecheck`, `pnpm build` 후 `pnpm db:seed -- dev|test`로 컴파일한 seed를 앱 전용 환경에서 실행한다. 이어 `pnpm test`의 컴파일된 Node test에서 설정·DTO·오류/로그·실제 앱 CRUD/권한·readiness 장애 경로를 검사한다. 프레임워크 내부 자동 실패 재시도는 없다.
7. backend가 개발/QA API를 준비하고 `pnpm start:dev`, `pnpm start:test`의 주소·프로세스·종료 방법·누적 회차를 QA에 인계한다. `pnpm start`는 빌드한 JS, `pnpm start:debug`는 loopback inspector로 실행하도록 제공한다.
8. QA가 `node qa/scripts/f02-check.mjs --base-url http://127.0.0.1:3001`로 준비된 API만 검사한다. DB 권한 부정 검사는 backend의 명시 준비 테스트/결과와 연결하고 본인 범위 밖 설정·seed를 수정하지 않는다.
9. 사용자 IntelliJ Run/Debug 확인을 받는다. 자동 검증·수동 확인·미검증을 분리해 기록하고, 필요한 확인이 남으면 F02를 완료 체크하지 않는다.
10. 오케스트레이터가 역할별 사용량·실행 증거·계획 상태·체크리스트를 갱신한다. **F03을 자동 구현하지 않으며 GitHub push도 별도 승인 전에는 하지 않는다.**

## 9. QA·수용 기준

| ID | 시나리오 | 완료 근거 |
| --- | --- | --- |
| F02-AC01 | 정확한 패키지/lock, tsc/NodeNext ESM·생성 client 빌드 | 타입·빌드 성공, backend 밖 생성물 없음 |
| F02-AC02 | 환경 누락·예시·상속 충돌·잘못된 역할/대상·URL 인코딩 | 값 없는 오류로 시작/변경 중단. 실제 비밀 비노출 |
| F02-AC03 | 동일 migration 개발/QA 적용·상태 및 실제 앱 Prisma CRUD/seed | 두 app 스키마 일치, 각 환경 합성 표식·자체 실행 ID CRUD 성공 |
| F02-AC04 | 앱 DDL·public probe·migration metadata·shadow 접근 | 앱으로 각 접근이 실제 거절됨. migrator non-superuser, 앱 멤버십 없음 |
| F02-AC05 | 기존 F01 표식·볼륨/프로젝트 보존 | 관리자 읽기로 각 표식 확인, app과 분리. 기존 데이터 삭제 없음 |
| F02-AC06 | live/ready 성공, 실제 연결 실패/미적용 schema | 정상 live/ready 200. 잘못된 합성 접속 설정의 격리 테스트 앱은 live 200·ready 503/5초 이내. 기존 DB를 끄거나 훼손하지 않음 |
| F02-AC07 | 테스트 fixture DTO·잘못된 JSON·body 초과·미등록 경로 | 400/413/404·공통 오류·원문/입력값/stack 비노출, fixture 미배포 |
| F02-AC08 | 요청 ID·로그·헤더·CORS·비밀 파일 | 서버 UUID 일관성, 악성 입력 미반영, 헤더 적용·임의 origin 허용 없음·로그 허용 필드/0600/추적 제외 |
| F02-AC09 | 시작/종료·개발/QA 격리 | 지정 서버만 실행·정상 종료, 다른 프로세스·DB에 영향 없음 |
| F02-AC10 | IntelliJ에서 사용자 API Run·Debug·중단점·중지/재실행 | 실제 확인 시점·방식·결과. 안내 문서만 있으면 미검증 |

DB·Prisma 통합 테스트는 실제 PostgreSQL을 사용한다. 단위 테스트의 가짜 provider 통과를 실제 DB 실패/권한 검증으로 표시하지 않는다. 테스트의 임시 오류 controller/provider는 테스트 앱에만 둔다. 테스트가 만드는 합성 행은 자기 실행 ID만 정리한다. 비밀번호 일치 검사 실패도 값이 출력되지 않는 boolean assertion을 사용한다.

동일 검증 범위는 **개발자·QA·오케스트레이터 합쳐 최초 포함 최대 3회**다. 통과하면 종료한다. build/typecheck·동일 DB/보안 묶음은 불필요하게 반복하지 않으며 전체 묶음 재실행에 포함된 기존 항목도 누적한다. 실패 시 근거 있는 최소 수정 후 관련 범위만 재검증하고, 4회차 전 사용자에게 추가 횟수 승인을 받는다. 실패한 제품 검증을 skip하거나 새 이름으로 회차를 초기화하지 않는다. 실행·실패·수정·누적 회차는 qa/reports/F02/runs.md에 기록한다. 승인 전 실행은 0회였으며, 승인 후 실제 결과는 아래 진행 기록과 QA 보고서에 반영한다.

## 10. IntelliJ 사용자 확인·위험·복구

- 기존 IDE를 사용한다. Node.js/JavaScript 디버그 기능 활성화·구독은 사용자 확인 항목이다. 필요한 기능이 없으면 설치/구독을 임의 변경하지 않고 안내한다.
- 안내서에 backend 작업 디렉터리·Node/pnpm 위치·package script·선택 환경 파일·API URL·9229·중단점 위치·종료 방법을 기록한다. NPM/pnpm Run configuration 또는 빌드 JS의 Node.js Run configuration으로 재현한다. 공유 .idea·실제 비밀을 포함한 IDE 설정 파일은 만들지 않는다.
- 공식 [Node.js 실행/디버깅](https://www.jetbrains.com/help/idea/running-and-debugging-node-js.html)·[패키지 실행 설정](https://www.jetbrains.com/help/idea/run-debug-configuration-npm.html)을 참고하되 설치된 2026.2.4 UI와 지원 여부는 직접 확인한다. 본 계획은 IDE 기능을 확인했다고 주장하지 않는다.
- 연결/권한·패키지/ESM·drift 오류를 가짜 성공으로 처리하지 않는다. 문제 발생 시 소유자가 수정하며 중요한 버전·데이터·보안 범위 변경은 계획 수정/재승인 대상이다.
- 복구는 이번 API 프로세스 중지와 새 산출물·환경 상태의 보존을 기본으로 한다. DB/볼륨·app 스키마·새 역할을 자동 삭제하지 않는다. ACL 복구가 필요하면 사전 기록한 해당 DB의 원래 ACL만 확인해 복원하며 타 작업의 변경을 덮어쓰지 않는다. migration rollback 대신 영향 검토 후 전진 수정을 원칙으로 한다.
- QA/개발 DB에 예상 외 실제 데이터·다른 소유자가 발견되면 bootstrap·migration을 중단한다. 패키지 설치·DB 변경·로컬 앱 실행에 필요한 도구 권한 승인은 구현계획 승인과 별도로 적용한다.

## 11. 토큰·원격 반영·승인 요청

F02 완료 시 docs/usage/F02-token-usage.md에 계획 검토부터 구현·QA까지의 역할·실제 모델·측정 구간·입력/출력/전체 토큰·근거를 기록한다. 현재 런타임은 작업별 실측값을 제공하지 않으므로 확인 불가 사유를 기록하며 추정하지 않는다. 미호출 역할은 해당 구간 0, 호출된 역할은 수치 없으면 확인 불가로 구분한다. 부모/자식 중복 합산·다른 기능의 채팅 누적값 혼합은 금지한다.

GitHub 상태는 **F02 완료 · push 미실행**이다. 원격 반영에는 대상과 전송 범위에 대한 별도 push 승인이 필요하다.

**승인 요청: PLAN-002 v1.0 F02 전체 범위.** 제안 버전·권한 분리·해당 DB public ACL 제한·개발 shadow 생성/soft reset·첫 기술 모델/migration·로컬 패키지 설치/앱 실행/합성 검증을 포함한다. IntelliJ 실제 사용자 확인까지 완료 근거를 모은 뒤 F02 완료 보고에서 멈춘다. F03·Git commit/push는 포함하지 않는다.

## 12. 변경·검토 기록

| 버전·일자 | 내용 | 승인 |
| --- | --- | --- |
| v1.0 / 2026-11-17 | F01 증거/현재 Git·도구 확인, backend Sol/high 읽기 검토, 정식 버전군·권한/스키마·API·IntelliJ·QA/토큰/push 기준 제안 | 미승인 |
| 승인 기록 / 2026-11-17 | 사용자 원문 “PLAN-002 v1.0 F02 승인 합니다.” 수신, backend Sol/high 구현 착수 | v1.0 F02 전체 승인, F03·commit/push 제외 |

### 구현 및 검증 결과

백엔드 실행 결과와 독립 QA, 사용자 IntelliJ 검증 결과를 정리했다.

| 범위 | 실제 결과·회차 |
| --- | --- |
| 사전 환경 | Engine 29.9.2·Compose 5.6.1·local context 및 API/debug 포트 확인 통과 |
| 설치 | DNS ENOTFOUND 1회차 실패 후 권한 절차의 2회차 성공, 고정 버전 345개 패키지. 엔진 처리 별도 성공 |
| 준비 | 개발·QA prepare 각각 1회 성공. 새 환경 파일 4개 0600, 기존 F01 표식 보존 |
| Prisma | create-only·개발/QA 동일 migration deploy·generate·앱 권한 seed 모두 각 1회 성공 |
| 타입/빌드 | 테스트 optional URL TS2345 수정 후 typecheck 2회차 성공. build 1·2·3회차 성공 후 사용자 추가 승인한 4회차도 성공, 최신 로그 정규화 반영 |
| 실제 DB 통합 | 앱 Prisma CRUD·DDL/public/metadata/shadow 접근 거절·비-superuser 속성 1회차 통과. 잘못된 암호의 격리 앱 live 200/ready 503도 1회차 통과 |
| 설정/HTTP fixture | 설정 2회차 통과. HTTP fixture는 parser cause 및 fallback 정규화 수정 후 3회차 전체 통과. 설정·DB 통과 범위는 재실행하지 않음 |
| 독립 QA HTTP | 승인된 공유 4회차 1회 통과, 11개 시나리오. live/ready 200, ready 57ms, JSON 32768/32769 경계·오류·UUID·헤더·CORS·제품 fixture 부재 확인 |
| 로그/저장 | 별도 첫 검사 통과: 실제 환경 파일 5개 0600, 일반 파일 129개 자격 정보 일치 0, 요청 입력 로그 일치 0, 응답/로그 UUID·상태 11개 연결 |
| 상태/수명주기 | 개발/QA migration status 각 1회 성공. 첫 watch/debug 수명주기에서 실제 시작·live/ready·loopback inspector·SIGTERM 자식 정리·포트 해제 통과 |
| IntelliJ 수동 검증 (AC10) | 사용자 직접 확인. Run·Debug, 중단점 적중·Continue, 중지 후 재실행 모두 통과 |

초기 migration은 `20261117011945_foundation`이며 app.foundation_probe 생성과 앱 CRUD GRANT만 담는다. 프로비저닝에는 public schema의 PUBLIC ACL 제한과 해당 DB의 PUBLIC CREATE/TEMPORARY 권한 제거를 포함해 앱의 임시/스키마 DDL도 막는다. 기존 관리자 표식 접근은 유지한다. 원래 ACL은 비추적 backend/.cache/f02에 보관한다.

### 추가 실행 승인·허용 범위

- 수정 내용은 backend/src/common/http/configure.ts에서 Nest 12의 고정 미등록 fallback `*path`를 계약의 `UNMATCHED`로 정규화하는 것이다. 테스트 기대값은 낮추지 않았으며 승인된 빌드 4회차에 dist까지 반영됐다.
- 빌드는 3회를 사용했으므로 **추가 1회, 총 4회**를 요청했다. HTTP fixture는 2회 실행했으며 기본 3회차가 남아 있다. 그 통과 후 독립 QA의 같은 parser/오류 검사를 수행하려면 **추가 HTTP 1회, 공유 총 4회**가 필요하다. backend 3회 + QA 3회로 회차를 초기화하지 않는다.
- 사용자 원문 **“추가 빌드 1회·HTTP 1회 승인 합니다.”**를 2026-11-17 KST에 수신했다. **빌드 4회차 1회와 독립 QA를 포함한 공유 HTTP 총 4회까지** 승인됐다. 순서는 build4 → 기본 HTTP fixture3 → 통과 시 독립 QA HTTP4다. 실패하면 해당 루프를 멈추고 승인 범위 밖 추가 실행을 하지 않는다.
- fresh build·HTTP 성공 이후의 첫 watch/debug 시작·종료 관찰은 이미 승인된 AC09 수명주기 시나리오 1회다. watch 도구의 변경 없는 소스 내부 컴파일도 실행 기록에 명시한다. 빌드 실패를 우회하거나 수정본 검증을 대신하려고 watch를 시작하지 않는다.
- **빌드 4회차·HTTP fixture 3회차·독립 QA HTTP 4회차 모두 통과**했다. 승인한 횟수 안에서 검증을 마쳤다.

### 완료 근거

독립 HTTP 실행은 2026-11-17T01:58:39.267~01:58:39.361Z, 저장/로그 검사 기록은 01:58:50.138Z다. [QA 보고서](../../qa/reports/F02/runs.md), [HTTP 결과](../../qa/reports/F02/http-result.json), [저장/로그 결과](../../qa/reports/F02/security-result.json)에 원문 비밀 없이 기록했다. 최종 실제 Git 검사에서도 관리자/앱/migration 환경 파일은 제외되며 추적 중인 실제 환경 파일은 없다.

2026-11-17 KST에 사용자가 “IntelliJ에서 Run·Debug, 중단점 적중 및 Continue, 중지 후 재실행까지 모두 확인했습니다.”라고 보고했다. 이 확인으로 AC10을 통과 처리하고 F02를 완료했다. [IntelliJ 안내](../../backend/docs/backend-development.md) · [역할별 토큰 기록](../usage/F02-token-usage.md)

추가 근거: [Prisma v7 PostgreSQL 지원](https://www.prisma.io/docs/orm/v7/reference/supported-databases), [v7 client generator](https://www.prisma.io/docs/orm/v7/prisma-schema/overview/generators), [PostgreSQL 권한](https://www.postgresql.org/docs/18/ddl-priv.html). 계획서와 공식 자료를 읽는 것은 구현 실행 허가를 대신하지 않는다.
