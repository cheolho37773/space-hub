# PLAN-027 — DEV03 로컬 건물·층·공간 요청 제한 해제

버전 **v1.0** · 작성일 **2026-11-26** · 작성자 orchestrator · 상태 **COMPLETED**

승인 기록: 2026-11-26 직전 상세 계획 요청에 사용자 **“PLAN-027 v1.0 승인합니다.”**를 수신했다. v1.0 전체 범위로 backend→QA 직렬 진행한다. 아래 승인 전 표현은 제안 당시 이력이다. [계획 Workflow](../../workflows/plan-feature.md)와 승인 후 [구현](../../workflows/implement-feature.md)·[QA](../../workflows/qa-feature.md)를 따른다.

## 1. 목표·확인한 원인·범위

사용자는 로컬 `GET /api/admin/buildings?limit=20&status=ALL`의 AUTH_RATE_LIMITED를 보고 테스트 중 제한 해제를 요청했다. 현재 `BuildingService.initial()`은 인증/권한과 쓰기 Origin/CSRF 검사 뒤 `building-read`100회·`building-write`20회를 각각 사용자/IP에15분 고정 구간으로 적용한다. 건물·층·공간 API가 이 공통 진입을 사용하므로 목록·단건·새로고침 등이 합산된다. `limit=20`은 페이지 크기이며 호출 제한값이 아니다.

**제안 범위:** 로컬 dev의 건물·층·공간 API 조회·등록/수정·상태 변경·삭제·일괄 활성화에서 이 공통 요청 제한만 끌 수 있게 하고, 사용자 로컬 dev 설정에 적용한다. 로그인/가입·Google·비밀번호/MFA·회원 심사/관리 등 다른 제한은 이번 변경 대상에서 제외한다. 인증/권한·MFA·CSRF·입력/상태/버전·영향 확인·동시성은 유지한다.

프론트엔드·DB 모델/데이터·마이그레이션·영구 포트·배포·Docker·새 의존성·예약 기능·UI03 추가 수정·Git 작업은 없다. 기존 UI03 사용자 수용 대기 상태도 자동 마감하지 않는다.

## 2. 설정·서버 상세 설계

1. 서버 정책 옵션 **`DEV_DISABLE_RESOURCE_RATE_LIMIT`**을 비추적 `backend/.env.app.dev`에 추가한다. 미지정/정확한 `false`는 기존 제한 유지, 정확한 `true`만 해제다. 오타/빈 문자열/기타 값은 시작을 거절한다.
2. `scripts/settings.mjs`의 기존 runtime/허용키/상속 충돌 검증 경로에 통합하고 `RuntimeConfig`에 불변 boolean을 전달한다. true는 검증된 **dev/development·API_HOST127.0.0.1·API3100·기존 dev DB URL** 조합에서만 허용한다. test true·production/외부 bind·충돌하는 IntelliJ/상속 설정은 시작 거절한다. test는 미지정/false로 기존 제한을 검증한다.
3. `BuildingService.initial()`은 인증/현재 권한·쓰기의 Origin/CSRF 검사를 먼저 수행한다. 옵션이 유효한 dev true일 때만 `building-read/write` 사용자/IP 카운터 예약 두 호출을 건너뛴다. 기존 AuthBrowserContextService.rate 자체나 다른 호출자의 동작을 바꾸지 않는다.
4. 기존 APP_CONFIG DI를 재사용한다. 직접 생성하는 기존 테스트/fixture에서 설정을 생략하면 제한 유지로 처리해 검증 기반이 묵시적으로 완화되지 않게 한다. 수동 RuntimeConfig 주입의 true도 dev/loopback 경계를 검사해 잘못된 조합은 거부한다. 정확한 내부 함수 분리는 backend 소유자가 기존 구조에 맞춰 최소 구현한다.
5. 현재 DB에 남은 카운터는 삭제/초기화하지 않는다. true에서는 해당 자원 카운터를 읽거나 갱신하지 않으므로 기존 차단 중에도 자원 API를 사용할 수 있다. false/키 삭제 후 재시작하면 기존 정책을 다시 적용한다.

API 경로·DTO·오류 형식은 그대로다. 제한 유지 상태의429/Retry-After와 실패 시 응답은 변경하지 않는다. 옵션은 비밀은 아니지만 서버 전용 `.env`에서 관리하고 frontend/VITE 변수나 브라우저에 노출하지 않는다. [환경·비밀 관리](../12-environment-and-secrets.md)의 파일 권한/비추적 원칙을 따른다.

## 3. 역할·순서·수정 범위

예상 backend6~9개, QA2~3개, 공통 문서4~5개다. 작은 backend 변경은 기존 담당자1명, 개발/테스트 경계의 독립 검증만 QA1명이 직렬 수행한다. frontend 역할은 실행하지 않는다.

| 담당 | 실제 모델·소유권 | 작업 |
| --- | --- | --- |
| root | 현재 주 세션, docs/공통 기록만 | 계획·승인·환경/IntelliJ 안내·수용/사용량 분석 |
| backend_f08_resume | GPT-6.1 Sol high, backend/**만 | settings/runtime/BuildingService·국소 테스트·예시/실제 dev 옵션·인계 문서 |
| qa_f08 | GPT-6.1 Sol high, qa/**만 | 설정 격리/제한 유지·해제/인증 우회 없음의 추가 경계, 원본 기록 |

승인 후 owner는3100/9229 listener와 PID/cwd를 **조회·회수·판정**한다. 사용자 space-hub backend watch가 실행 중이면 중지를 요청하고, 사용자 중지 확인과 실제 포트 판정을 받은 다음 별도 호출에서 소스/설정을 수정한다. 사용자 프로세스나 다른 프로젝트를 종료하지 않는다. frontend5173은 중지할 필요 없다.

backend가 소스·선택 검사·빌드·설정 검증을 마친 뒤 최종 source를 동결해 QA에 인계한다. QA는 기존 runner/fixture를 재사용하고 다른 폴더에 쓰지 않는다. 같은 파일 동시 수정 금지, 설치/원격 연결/일반 API 서버 기동은 필요하지 않다. synthetic Prisma/auth 대역과 설정 validator로 경계를 검증하며 실제 dev 자료를 수정하는 probe는 하지 않는다.

실제 dev `.env.app.dev`는 기존 비밀/값·개행·0600/비추적 상태를 보존해 해당 옵션만 true로 추가/갱신한다. 전체 env prepare/재생성·키 교체·내용 출력은 금지한다. `.env.app.example`에는 이름/기본 false·적용 환경 설명만 추가한다. 테스트/마이그레이션 환경에는 true를 넣지 않는다.

## 4. 실행 도구·검증·완료 기준

기존 backend `pnpm build`1회 후 새 DEV03 선택 테스트만 `node --test dist/tests/dev03-resource-rate.test.js` 형태로 실행한다. 파일 이름은 owner 인계에서 확정하며 생성 전 실행 가능하다고 주장하지 않는다. 전체 backend/auth/UI03 suite·빌드 내 테스트 자동 반복은 하지 않는다. 기존 config 테스트 중 새 옵션과 연결된 항목만 필요한 경우 선택한다.

| AC | 필요한 근거 |
| --- | --- |
| DEV03-01 | 미지정/false 기본 제한 유지, true valid dev만 허용, test true/외부 bind/production/오타/상속 충돌 거절·오류에 비밀 없음 |
| DEV03-02 | 정상 dev true의 자원 read/write에서 카운터 호출0, false/생략은 기존 purpose/사용자·IP한도100/20 및429 유지. dev 반복 호출이 기존100회 한도를 넘어도 카운터로 막히지 않음 |
| DEV03-03 | 인증/일반·운영자 권한/MFA·Origin/CSRF 거절은 옵션 true여도 동일하고 카운터 skip 이전에 적용. 다른 인증/회원 제한을 수정하지 않았다는 변경 대조 |
| DEV03-04 | 실제 dev env는 옵션만 true·비추적/0600/기존 값 보존, 예시/IntelliJ 재시작·복구 안내 정합, test 설정 비완화 |
| DEV03-05 | 사용자 IntelliJ backend 재시작 후 해당 건물 목록/화면을 다시 확인하고 자원 API 제한 해제를 수용 |

개발 담당자는 실제 settings 로딩/DI 경계와 완전한 합성 actor를 첫 실행 전에 대조한다. 독립 QA는 통과한 개발 검사 전체를 반복하지 않고 잘못된 true 주입·false 제한·권한 차단 등 추가 경계만 검증한다. in-process HTTP가 필요하면 소유자가 다른 폴더 쓰기 없이 가능한 기존 도구를 먼저 확인하며, 일반 서버/실 DB 변경이 필요한 경우 이 계획에서 자동 추론하지 않는다.

원본은 `qa/reports/DEV03/runs.md`다. 동일 범위 최초 실패 포함3회·자동retry0·통과 후 종료·4차 이상 별도 사용자 승인을 따른다. 기존 UI03 실패나 회차를 새 명칭으로 초기화하는 작업이 아니라 새 dev 정책의 독립 검증이다. source 변경은 backend, 추가 테스트/증거는 QA만 작성한다. 실제 DB 카운터 삭제나 제한 완화로 테스트를 통과시키지 않는다.

## 5. 위험·복구·문서·사용량

개발 예외가 test/외부 배포로 전파되는 것이 핵심 위험이다. 기본 false·검증된 환경만 true·잘못된 설정의 시작 거절·추가 주입 검사를 적용한다. 로컬 해제도 인증/권한을 생략하는 것은 아니다. 실제 배포 환경이 아직 지원되지 않는 기존 runtime을 이번 변경에서 임의 확장하지 않는다.

복구는 `DEV_DISABLE_RESOURCE_RATE_LIMIT=false` 또는 키 제거 후 IntelliJ backend 재시작이다. DB reset/데이터 정리·전체 소스 롤백은 하지 않는다. 구현 결함은 해당 소유 변경만 최소 수정하며 기존 staged/사용자 변경을 보존한다.

root는 docs12·실행 안내·체크리스트/목차에 결과를 반영한다. OPS04 경계 미완료로 독립 정량 토큰은 집계하지 않으며 Git 제외 `.cache/usage/DEV03/analysis.md`에 역할별 실제 재작업과 검증된 개선만 기록한다. raw 로그/본문·비밀 수집·외부 전송·새 collector/추정 절감률은 없다.

## 6. 승인 요청

**PLAN-027 v1.0 DEV03 전체 범위**를 요청한다. 건물·층·공간 자원 API의 로컬 dev 제한만 옵션으로 해제하고 실제 dev 설정에 적용한다. 로그인·비밀번호·MFA 등 별도 제한은 유지한다. 승인 전에는 문서 작성/조회만 수행하며 코드/테스트/env 수정·설치·DB/서버 실행을 하지 않는다. Git stage/commit/push와 다음 기능은 포함하지 않는다.

## 7. 실행 인계

승인 후3100/9229의PID16136과space-hub/backend cwd를 별도 조회해 사용자 backend임을 확인했다. 사용자 **“백엔드를 중지했습니다”** 답변 뒤 재조회에서 두 listener가 없음을 회수/판정하고, 그 다음 역할 인계로 backend 구현을 시작했다. 에이전트가 사용자 프로세스를 종료한 것은 아니다. 기존 backend 담당자 Sol high를 재사용하며 QA는 source 동결 후에만 착수한다.

backend는 `pnpm build`최초1·`node --test dist/tests/dev03-resource-rate.test.js`최초1(5 tests) PASS 후 source/dist를 동결했다. 실제 AuthService/기한·MFA·Origin/CSRF/카운터 코드를 사용하고 SQL만 메모리 대역으로 처리했다. 실제 DB/서버 기동은 없다. dev true read101/write21의 자원 counter0·기본100/20·별도 인증 제한 유지·실제 dev 옵션만 true/바이트·0600 보존을 확인했다. 상세는 [backend 인계](../../backend/docs/dev03-resource-rate-limit.md), 독립 원본은 [QA 기록](../../qa/reports/DEV03/runs.md)에 통합한다. QA는 추가 경계만 진행하고 사용자에게 IntelliJ backend 재시작·해당 목록 수용을 요청했다.

사용자 수용: IntelliJ backend 재실행 후 건물 관리 목록에서 AUTH_RATE_LIMITED 없이 정상 조회되는지 묻는 질문에 사용자 **“정상 조회 확인 완료”**를 수신했다. DEV03-05는 사용자 보고 PASS다. 독립 추가 경계 QA는 별도 회수 중이며 UI03/F20/DEV02 수용 상태까지 확대하지 않는다.

### 최종 판정

2026-11-26T06:53:59.111Z `node qa/scripts/dev03-boundaries.mjs 1` 최초1회 PASS다. 실제 settings/DI/AuthService/AuthSecurity를 메모리 SQL 대역으로 실행해 test false 상속 충돌·nonboolean/boxed Boolean 주입 거부·생성 후 mutable 설정 변경의 정책 불변·추가 actor/IP 분리·합성 Google factor/절대기한 거절을 확인했다. 기존 개발5건·한도 소진 검사는 반복하지 않았고 정상 fixture4개를 모두 정리했다. 실제 DB/서버/브라우저·비밀/env 읽기·외부 요청은 없었다.

DEV03-01~04 개발/독립 근거와 DEV03-05 사용자 보고를 모두 회수해 **DEV03 완료**로 판정한다. backend 인계의 사용자 수용 대기 표현은 작성 당시 이력이며 최신 판정은 이 절과 [QA 원본](../../qa/reports/DEV03/runs.md)을 따른다. 실제 proxy/Google/실서비스 카운터를 QA가 직접 관측한 것으로 확대하지 않는다. 사용자 IntelliJ 실행은 사용자 소유이며 에이전트가 정리할 서비스는 시작하지 않았다.

역할별 정성 사용량 분석은 Git 제외 `.cache/usage/DEV03/analysis.md`에 기록했다. 최초 build/개발검사/추가경계 모두1회 통과, 기존 fixture·검증 근거를 재사용해 서버/DB/브라우저 준비와 전체 suite 중복을 피했다. OPS04 경계 미완료로 독립 정량 집계는 불가하며 수치/절감률을 추정하지 않았다. 최종 상태는 **구현·QA·사용자 수용 완료 / Git stage·commit·push 미실행**이다. 다음 기능은 자동 실행하지 않는다.
