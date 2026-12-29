# F02 QA 실행 기록

## 기준·승인·담당

- [승인 계획 PLAN-002 v1.0](../../../docs/plans/PLAN-002-F02-backend-foundation.md), [API 계약 v1.0](../../../docs/contracts/F02-foundation-api.md).
- 사용자 승인 원문: `PLAN-002 v1.0 F02 승인 합니다.` (2026-11-17 KST, 오케스트레이터 인계).
- QA 담당 `/root/qa_f01`, GPT-6.1 Sol / high. 단독 작성·변경 범위 `qa/**`.
- backend 담당이 서비스·패키지·빌드·환경·DB·수명주기를 준비한다. QA는 준비된 API의 독립 HTTP 검증과 코드/보안 읽기 검토만 수행한다. 프레임워크 설치·DB 변경·외부 폴더 쓰기 없음.
- 실제 입력/출력/전체 토큰 수는 이 런타임에서 제공되지 않아 확인 불가. F01 또는 채팅 누적값으로 추정하지 않는다.

## 수용 기준·현재 판정

| AC | 검증 범위·증거 담당 | 현재 판정 | 공유 누적 회차 |
| --- | --- | --- | --- |
| F02-AC01 | 정확한 의존성/lock·NodeNext ESM·생성 client·typecheck/build (backend) | 승인된 build4 통과·최신 로그 수정 컴파일 반영 | typecheck 2/3 통과, build 4/4 통과 |
| F02-AC02 | 필수/예시/상속 충돌·역할/대상·URL 인코딩·안전한 오류 (backend, QA 코드 검토) | backend 합성 config·대상 불일치 회귀 통과 | config 2/3 |
| F02-AC03 | 동일 migration 양 환경·status·실제 Prisma CRUD/seed (backend) | **통과**: 같은 이력 deploy·status·seed·실제 CRUD | 각 준비/적용/status/seed 1, 실제 DB 1/3 |
| F02-AC04 | 실제 앱 DDL/public/metadata/shadow 거절·역할 속성 (backend) | **실제 두 PostgreSQL 통과**; QA 재실행 없음 | 실제 DB 1/3, 통과 종료 |
| F02-AC05 | F01 표식·named volume·프로젝트 보존 (backend 관리자 읽기) | backend prepare/deploy의 소유권·관리자 표식 읽기 통과 | 각 대상 prepare/deploy 1, 반복 없음 |
| F02-AC06 | 실제 정상 live/ready (QA), 격리 잘못된 DB 앱의 live200/ready503·5초 제한 (backend) | **통과**: 실제 틀린 암호 장애 + QA 정상 live/ready200·ready57ms | 실제 장애 1/3, QA 정상 경로는 HTTP 공유 4/4 |
| F02-AC07 | fixture DTO (backend), 배포 fixture 부재·invalid JSON·32KiB 경계·404·공통 오류 (QA) | **통과**: fixture3 + 독립 API11사례/실제 fixture 경로 미노출 | HTTP 공유 4/4, 통과 종료 |
| F02-AC08 | UUID/최소 로그·헤더·CORS·0600/제외·비밀 비노출 (backend+QA) | **통과**: 5파일0600·129일반파일 일치0·11응답/허용로그 연결·Git 제외 확인 | HTTP 공유 4/4, storage/log 1/3 통과 |
| F02-AC09 | 지정 서버 시작/종료·개발/QA 격리 (backend) | **통과**: 계획된 watch/debug·자기 그룹 SIGTERM·포트 해제, QA만3001 유지 | lifecycle 1/3, QA 시작1 |
| F02-AC10 | 사용자 IntelliJ Run/Debug·중단점·중지/재실행 | **통과**. 2026-11-17 KST 사용자 직접 확인 | 사용자 수동 확인 |

## 회차 운영·실행 경계

- 동일 범위는 backend/root/QA 합산 최초 포함 3회, 내부 자동 실패 재시도 없음. 통과하면 종료한다.
- 실패 시 원인·최소 수정·관련 범위를 기록한 뒤 다음 회차만 수행한다. 새 명령/담당자로 예산을 초기화하지 않는다. 4회차 이상은 사용자 추가 승인 후에만 가능하다.
- backend F01 preflight `check` 1회 통과를 인계받았다. 이는 F02 DB/HTTP 검증을 대체하지 않는다. API/debug 후보 포트 3000/3001/9229 사용 가능도 backend 사전 점검 인계이며 QA는 재실행하지 않았다.
- 준비된 서비스와 실제 backend 누적 실행·명령·시각·대상 버전·결과 인계 후에만 QA 도구를 실행했다. QA 자체 HTTP는 1회이며 기존 fixture와 합산한 공유 HTTP **4/4**다. 실제 환경 파일은 최종 저장 검사에서 일시적으로 읽었고 값은 저장·출력하지 않았다.

## 준비한 QA 검증

[Node 표준 라이브러리 HTTP 검사](../../scripts/f02-check.mjs)를 사용한다. 정상 health, 미등록 경로, 원문 노출 없는 공통 오류, 서버 UUID/클라이언트 ID 무시, Helmet 헤더·x-powered-by 제거, 임의 Origin/CORS 자격 증명 비허용, malformed JSON, 정확한 32KiB/초과 body를 확인한다. 테스트 전용 fixture의 실제 경로는 backend 인계/소스 검토 후 `--fixture-path`로 지정한다.

실제 HTTP 응답 원문·입력 sentinel·환경 값·인증 헤더는 결과에 저장하지 않는다. 로그 연결에는 서버 UUID와 허용 필드 검사 결과만 사용한다. ready 성공만으로 격리 장애 경로·DB 권한 부정 검사를 대신 통과 처리하지 않는다.

제품에 없어야 하는 실제 fixture 경로는 `/api/__test/validation` (POST)과 `/api/__test/failure` (GET)로 소스/담당자 인계에서 확인했고 최종 명령에 각각 `--fixture-path`를 전달했다. [저장·요청 로그 검사](../../scripts/f02-security-check.mjs)도 준비 서버 로그 인계 후 한 번 실행했다. 정확한 명령·시각·결과는 아래 최종 실행 기록에 있다.

## 인계·정적 검토

2026-11-17: 루트/QA 지침·QA Workflow·승인 계획·API 계약 읽기 완료. backend 구현 진행 중. 안정된 소스·실제 fixture 경로·서버 주소/로그·backend 테스트 결과/공유 회차를 기다린다.

초기 읽기 검토: package.json의 승인 버전 고정·독립 packageManager, TypeScript NodeNext/ESM·decorator metadata, Prisma app 전용 schema/생성 경로, bootstrap의 public/app ACL 제한, settings의 exact0600·역할/DB/포트/schema 검증·선택 환경 전달을 확인했다. 실제 설치·빌드·권한 성공 판정은 아니다. watch는 Nest 직접 자식에 signal을 전달하므로 후손 프로세스/DB pool까지 종료되는지 backend 실제 수명주기 증거로 확인해야 한다.

후속 정적 검토: `scripts/db.mjs`의 `%I/%L` SQL 생성에 `format` 인자의 명시적 `::text`가 반영됐음을 확인했다. F01 컨테이너 소유권/loopback/이미지/표식 점검, 예상 자원 존재 시 준비 중단, app/migrator 분리, shadow 연결 제한을 검토했다. 예상하지 못한 일반 역할 거절 보강은 오케스트레이터가 backend에 요청한 상태이며 준비 전 반영 확인이 남았다. HTTP는 요청 UUID/Helmet을 body parser보다 먼저 적용하고 오류를 고정 메시지로 변환하며 요청 원문 대신 route template/UNMATCHED만 로그에 사용한다. readiness는 app Prisma의 실제 표식 조회, 최대 pool 5와 connect/query 2초 제한이다. 현재 제품 AppModule에 fixture controller는 없다. 실행 성공의 근거로 대신 사용하지 않는다.

정적 읽기 중 아직 없는 `backend/tests`를 명시한 `rg --files`가 종료 2를 반환해 뒤의 읽기가 실행되지 않았다. 존재가 확인된 소스 경로의 직접 읽기로 범위를 바로잡았다. 테스트/검증이 아닌 파일 탐색 실패이며 DB·HTTP 회차에는 포함하지 않는다.

오케스트레이터 인계: Git check-ignore로 실제 환경 파일 대상/캐시/생성물 제외와 예시 허용, 현재 추적 환경 파일 없음 확인. QA가 동일 검사를 반복하지 않았다. 준비 후 HTTP 합성 sentinel의 backend 로그 포함 여부, 각 응답 UUID의 로그 연결, 허용 필드 집합을 원문 복사 없이 확인한다.

## 실제 실행 기록

### backend 준비 인계 — 설치 환경

오케스트레이터 checkpoint (2026-11-17): 첫 `pnpm` 설치 프로세스가 시작된 뒤 sandbox DNS `ENOTFOUND`로 실패했다. 같은 설치 범위 1회차 환경 실패로 기록하며 DB/HTTP QA로 세지 않는다. 권한 경계를 따라 `require_escalated`로 재실행한 2회차 다운로드가 진행 중이다 (session 48708). 설치 성공·보안/무결성 확인은 아직 인계받지 않았다. 실제 기능 테스트/QA HTTP는 0회다.

후속 checkpoint: 위 설치 2회차가 exit 0으로 완료되어 345개 패키지를 설치했다. 설치 lifecycle script 자동 실행은 없었고 승인 범위의 Prisma engine postinstall은 backend가 다음 단계로 준비 중이다. 설치 환경 실패는 2회차에 해결됐으며 DB/HTTP 검증은 여전히 미실행이다.

초기 Docker socket 권한 거절은 F01 준비 상태 읽기 단계이며 DB QA 실행이 아니다. 권한 거절을 DB 중지/포트 비사용 근거로 삼지 않는다.

최초 실제 QA 실행 때 정확한 명령·UTC 시각·대상 파일 해시·HTTP/DB 실제/대역 구분·결과·누적 회차를 기록한다.

### backend 실제 실행 checkpoint — 공유 누적 기록

근거: backend 담당 인계와 [비밀 없는 checkpoint](../../../backend/.cache/f02/backend-checkpoint.json). 이 파일의 `recordedAt=2026-11-17T01:48:31.534Z`는 **수집 시각**이며 실행 시각이 아니다. 도구 출력이 절대 실행 시각을 제공하지 않아 추정하지 않는다. 아래 명령의 작업 디렉터리는 `backend/`다. QA가 같은 통과 범위를 재실행하지 않았다.

| 범위 | 실제 명령 | 누적·결과 |
| --- | --- | --- |
| 설치 | `node scripts/backend.mjs install` | 1 DNS 실패 → 2 escalated 성공, 345패키지/lock, 자동 lifecycle script 없음 |
| 승인된 engine 설치 | `node scripts/backend.mjs engines` | 1 성공 |
| 역할/파일/app 준비 | `node scripts/db.mjs prepare dev`, `node scripts/db.mjs prepare test` | 각 1 성공, 기존 F01 표식 유지 |
| migration 작성 | `node scripts/db.mjs create dev` | 1 성공, create-only `20261117011945_foundation` |
| migration 적용 | `node scripts/db.mjs deploy dev`, `node scripts/db.mjs deploy test` | 각 1 성공, 동일 검토 SQL/F01 표식 유지 |
| client 생성 | `node scripts/db.mjs generate dev` | 1 성공 |
| typecheck | `pnpm typecheck` | 1 TS2345 optional URL 실패 → typed runtime URL로 수정 → 2 성공 |
| build | `pnpm build` | 1/2/3 모두 성공. 2는 config 회귀 추가, 3은 parser cause/선택 대상 보강 반영. 이후 로그 정규화 소스는 아직 미컴파일 |
| 앱 전용 seed | `pnpm db:seed -- dev`, `pnpm db:seed -- test` | 각 1 성공, 환경별 F02 표식 |
| config 합성 2사례 | `pnpm test` | scope 1 성공 |
| 실제 두 DB CRUD/권한 | `pnpm test` | scope 1 성공·종료. 앱 Prisma 자체 실행 ID CRUD/정리, role 속성/비멤버십, app DDL/public/metadata 접근 및 개발 shadow 연결 실제 거절 |
| 실제 틀린 암호 장애 | `pnpm test` | scope 1 성공·종료. 격리 실제 앱 live200, ready503/5초 이내; 대역 아님 |
| HTTP fixture | `pnpm test` | 공유 scope 1 실패: Nest12 래핑 parser 오류를 VALIDATION_FAILED로 응답 |
| config 추가 회귀 | `node scripts/backend.mjs test dist/tests/config.test.js dist/tests/http.test.js` | config scope 2 성공. 선택 dev에 test 환경 파일 내용을 복사한 불일치 거절 포함 |
| HTTP fixture 재검증 | `node scripts/backend.mjs test dist/tests/config.test.js dist/tests/http.test.js` | HTTP 공유 scope 2 실패: parser/413/UUID/비노출/헤더는 통과했으나 미등록 route 로그가 `UNMATCHED` 대신 Nest 고정 fallback `*path` |

`pnpm test`에 여러 범위가 들어 있어도 같은 실행을 중복 집계하지 않는다. config·실제 DB·실제 장애·HTTP는 검증 목적별 범위이며, HTTP fixture와 QA blackbox의 parser/privacy/log 항목은 **동일 공유 범위**다. QA의 새 3회 예산을 만들지 않는다. 실제 DB 통과 범위는 이 HTTP 결함 때문에 다시 실행하지 않는다. 명시 `db:status`, 준비 서버, 수명주기·최종 QA는 아직 실행되지 않았다.

### HTTP 결함의 원인·최소 수정·현재 차단

1회 실패 원인: Nest12가 Express parser 오류를 HttpException으로 래핑하면서 원래 `type`을 `cause.type`에 보관했다. backend filter가 고정 type만 안전하게 읽도록 보강했고 원문 body/message는 읽지 않는다. build 3 후 HTTP 2에서 malformed JSON/413 기대 코드가 통과했다.

2회 실패 원인: Nest12 미등록 경로 핸들러의 route template은 고정 문자열 `*path`였다. backend 소스에 이 값만 `UNMATCHED`로 정규화하는 최소 수정을 준비했다. 입력 경로나 query를 로그에 되돌리지 않는다. 현재 컴파일 산출물은 이 마지막 수정을 포함하지 않는다.

| 2026-11-17 정적 읽기 대상 | SHA-256·상태 |
| --- | --- |
| `backend/src/common/http/configure.ts` | `aa8fe6d46a12417130f60b8eab4a6ea0d3ca816cfd116bb0202b736f963bc4b8` — `*path` 정규화 있음 |
| `backend/dist/src/common/http/configure.js` | `c4beed9858e9289b9993ebaa3c8e5c81fa0711726b255ccd1302f67f6a1f0894` — 정규화 없음, **소스보다 오래됨** |
| `backend/src/common/http/error.filter.ts` | `42d88ed75c9c327b655d5d3a6924b17e97c01d1aec87af43291d73bdb79a6fda` — 안전한 cause.type 처리 |
| `backend/dist/src/common/http/error.filter.js` | `0a5b6d7c0ef6cd5cbaa23b742fce6f926ff7972cedabda7fb220c6c8d6f32dc4` — cause.type 처리 반영 |

처음 이 checkpoint를 기록할 때는 추가 승인 대기 상태여서 의존 실행을 중단했다. 이후 아래 명시적 추가 승인·실행 인계를 받았다. 실패 또는 추가 한도 소진 시 다시 멈춰 기록하며 전체 기능을 완료로 표시하지 않는다.

### 사용자 추가 승인·컴파일 갱신·HTTP 3회차

- 사용자 승인 원문: **`추가 빌드 1회·HTTP 1회 승인 합니다.`** (2026-11-17, 오케스트레이터의 현재 채팅 발언 참조 인계).
- 허용 범위: build 추가 1회로 총4, HTTP 추가 1회로 공유 총4. QA 전용 새 3회 예산이 아니다. HTTP4 실패 시 5회차 또는 추가 소스 수정에 필요한 build5는 사용자 재승인 전 실행하지 않는다.
- backend 인계: `pnpm build` **4회차 exit0**, 이어 `node scripts/backend.mjs test dist/tests/http.test.js`의 HTTP fixture **3회차 exit0·전체 assertion 통과**. config/실제 DB 통과 범위는 반복하지 않았다. 절대 실행 시각은 인계되지 않아 추정하지 않는다.
- QA 정적 확인: `backend/dist/src/common/http/configure.js`에 `matchedPath !== '*path'` 정규화가 실제로 포함됐다. 갱신된 SHA-256 `dcf0ace79f674c631d40d6e8660b33f233be431d774fb53e7d66aea5dcbdb309`. 위 소스 해시와 filter 소스/산출물 해시는 그대로다. 이전 산출물 stale 상태는 이번 build4로 해소됐다.
- backend checkpoint JSON은 아직 이전 승인 대기 시점 자료이므로 최신 실행은 이 인계 기록과 최종 checkpoint를 구분한다.
- 현재 backend가 AC09 수명주기·준비 API와 로그를 준비 중이다. QA HTTP4와 독립 storage/log 검사는 **아직 0회·인계 대기**다. 실제 환경 파일 읽기 없음.

### 최종 서비스 인계·backend 잔여 범위

2026-11-17T01:56:59Z backend 준비 인계: `http://127.0.0.1:3001`의 QA 앱, 소유 실행 session 84097, `backend/.cache/f02/api-test.log` mode0600. API_STARTED의 test 대상·loopback 주소 확인을 인계받았다. 개발 3000/debug9229는 사용자 수동 확인을 위해 비워 두었고 QA가 접근/조작하지 않았다.

업데이트된 checkpoint/manifest의 `recordedAt=2026-11-17T01:56:59.542Z` 역시 **수집 시각**이다. 절대 실행 시각이 없는 backend 명령에 이 값을 실행 시각으로 복사하지 않았다.

| 실제 backend 명령 (작업 디렉터리 backend) | 공유 회차·결과 |
| --- | --- |
| `pnpm build` | 사용자 추가 승인 build4 통과, 최신 fallback 수정 반영 |
| `node scripts/backend.mjs test dist/tests/http.test.js` | HTTP fixture3 전체 통과, config/실제 DB 재실행 없음 |
| `node scripts/db.mjs status dev`, `node scripts/db.mjs status test` | 각 1 통과 |
| `node scripts/lifecycle-check.mjs` | 계획된 lifecycle1 통과: watch live/ready200, 자기 자식 그룹 SIGTERM·3000 해제, compiled debug/loopback inspector·9229 해제 |
| `node scripts/backend.mjs start test > .cache/f02/api-test.log 2>&1` | QA 시작1, 127.0.0.1:3001 실행 유지 |

watch의 변경 없는 소스 초기 내부 컴파일은 계획된 수명주기 첫 실행의 일부로 backend/root가 기록했으며 명시 build 재시도로 숨겨 실행하지 않았다. QA는 별도 빌드·수명주기를 수행하지 않았다.

### 독립 QA HTTP — 승인된 공유 4회차 통과·종료

저장소 루트에서 실행:

```sh
node qa/scripts/f02-check.mjs --base-url http://127.0.0.1:3001 --fixture-path /api/__test/validation --fixture-path /api/__test/failure
```

- 시작 `2026-11-17T01:58:39.267Z`, 종료 `2026-11-17T01:58:39.361Z`, exit0. 도구 권한 승인은 구현/추가 회차 승인과 별도로 받았다.
- 도구 SHA-256 `ac88ba4a99d206d2d1ccb5ce8a41da4da6782f79a8ae0f5ca4e80f87bdc5b884`.
- [응답별 상태·서버 UUID·소요 시간](http-result.json)에 11사례 전체 통과를 저장했다. 원문 응답/요청값/자격 정보는 저장하지 않았다.
- 정상 live200, 실제 app DB ready200/57ms. 미등록404 NOT_FOUND, malformed JSON400 INVALID_JSON, 정확한 32768바이트 JSON은 제한에 걸리지 않아404, 32769바이트 JSON은413 PAYLOAD_TOO_LARGE.
- 모든 응답의 서버 UUID·요청 간 유일성·클라이언트 ID 미신뢰, 오류 body/header UUID 일치, 고정 안전 오류 필드를 확인했다. 입력 sentinel·원문 경로·query·인증값·DB URL/stack 비노출.
- Helmet nosniff/frame/CSP·x-powered-by 부재, 임의 Origin과 OPTIONS에서 CORS 허용/자격 증명 헤더 부재를 확인했다. preflight 응답은404였다.
- 실제 두 fixture 경로 각각 GET/POST 모두404. 제품 앱에 테스트 DTO/오류 API가 없음을 확인했다. fixture DTO 자체의 검증은 backend 테스트 앱 결과와 구분한다.
- 이 실행은 QA 내부 최초이지만 **공유 HTTP4**다. 승인된 총4회를 사용해 통과 종료했으며 추가 HTTP 재실행 없음.

### 실제 비밀 저장·요청 로그 — 독립 1회차 통과·종료

저장소 루트에서 실행:

```sh
node qa/scripts/f02-security-check.mjs --log-file backend/.cache/f02/api-test.log
```

- 시각 `2026-11-17T01:58:50.138Z`, exit0, 독립 storage/log1회차 통과. 도구 SHA-256 `3284bc8cf3a072d7629f67e631e3010086eba23ccbd2e8594b079abf11b53658`.
- [검사 개수·결과](security-result.json): 실제 관리자/app/migrate 환경 파일 총5개가 regular/non-symlink·exact0600. 비밀은 메모리 비교에만 사용했다. 일반 소스/설정/문서/컴파일 산출물 등129파일에서 실제 암호/접속 URL 일치0. node_modules·전체 의존성 캐시는 검사하지 않았고 선택한 API 로그는 별도로 검사했다.
- 실제 자격 정보·합성 sentinel·raw URL/Authorization 형태의 로그 일치0. 원문 로그를 QA 보고서나 채팅에 복사하지 않았다.
- 요청 로그11개 모두 허용 키/고정 route template·UNMATCHED/안전 method·status·duration·오류 code 형식. HTTP 응답11개 각각의 서버 UUID/status가 로그 한 건과 정확히 연결됐다.
- 오케스트레이터가 실제 파일 생성 후 Git 제외/추적 상태를 다시 확인했다: 실제5경로 모두 ignored, 현재 tracked 없음. QA가 같은 통과 Git 범위를 다시 실행하지 않았다.

### 최종 판정·인계 경계

**F02 완료.** 자동 검증 AC01~09와 사용자 직접 확인 AC10을 통과했다. 2026-11-17 KST 사용자가 IntelliJ 확인 결과를 현재 채팅에 남겼다.

> IntelliJ에서 Run·Debug, 중단점 적중 및 Continue, 중지 후 재실행까지 모두 확인했습니다. F02 완료로 반영해줘.

실제 PostgreSQL CRUD·권한/잘못된 암호 장애와 대역 fixture 검사를 구분했다. readiness의 장애 주입은 실제 틀린 암호에 한정하며 미적용 스키마·모든 장애 유형을 각각 주입했다고 주장하지 않는다. 보안 검사는 로컬 개발 기반 범위이며 업무 인증/OAuth·예약 권한·운영 배포/TLS를 완료했다는 뜻이 아니다. CLI inspector/lifecycle 통과는 IntelliJ 사용자 중단점 적중을 대신하지 않는다.

마지막 승인 범위 내 누적: install2, typecheck2, 명시 build4/승인4, config2, 실제 DB1, 실제 잘못된 암호 장애1, HTTP4/승인4, storage/log1, lifecycle1, 양쪽 prepare/deploy/status/seed 각1. 통과 범위 추가 실행 없음. QA 입력/출력/전체 토큰의 실측값은 제공되지 않아 확인 불가이며 추정하지 않는다. F03·Git commit/push·배포 없음. QA 서버3001은 backend가 준비한 상태로 유지하며 QA가 개발 포트나 프로세스를 조작하지 않았다.

## 결함·미검증·추가 승인

설치 DNS·typecheck optional URL 오류는 각 2회차에 해결됐다. HTTP parser 오류는 2회차에서 관련 항목 통과했고 `UNMATCHED` 로그 수정은 승인된 build4 후 HTTP fixture3 및 독립 HTTP4 통과로 검증됐다. 저장/로그 검사·수명주기·명시 migration status도 위 근거로 통과했다.

승인된 추가 build/HTTP는 모두 사용했으며 관련 5회차는 사용자 추가 승인 후에만 실행할 수 있다.
