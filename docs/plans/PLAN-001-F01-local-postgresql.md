# PLAN-001 — F01 로컬 PostgreSQL Docker 실행

작성일: 2026-11-16 KST · 버전: **v1.1** · 상태: **COMPLETED**

작성자: 오케스트레이터(현재 채팅). F00의 조사·실행 기준 및 F01 상세 구현계획·결과다. **사용자 F01 승인 후 구현·QA를 완료했으며, F02 이후는 착수하지 않았다.**

## 1. 요청·승인 범위

| 항목 | 내용 |
| --- | --- |
| 사용자 요청 | 현재 채팅이 오케스트레이터를 맡고 F00을 진행하여 F01의 결정 항목·상세 계획 작성 |
| 적용 Workflow | [한 기능 계획](../../workflows/plan-feature.md) |
| 관련 결정 | D-18·19·23~26·28~35 |
| 승인 요청 | 아래 제안 설정으로 F01의 파일 구성·로컬 이미지 다운로드·DB 컨테이너 실행·합성 SQL 검증·보고 수행 |
| 사용자 승인 | 현재 채팅의 사용자 답변 **“PLAN-001 v1.0 F01 승인 합니다.”**. 승인 기록일 2026-11-16 KST |
| 적용 해석 | 명시한 v1.0 F01 범위를 승인. 직전 사용자 지시인 5432·55432 사용 중을 우선하여 v1.1의 대체 호스트 포트 15432·15433 적용. 기능·데이터·설치·외부 작업 범위는 확대하지 않음 |
| 현재 실행 범위 | 승인된 F01 설정·보조 도구·로컬 이미지 다운로드·DB 실행·합성 검증·문서. 도구 권한 승인은 별도 적용 |
| 구현 후 정지 지점 | F01 결과 보고. F02나 다른 기능은 자동 시작하지 않음 |

## 2. F00에서 확인한 현재 상태

아래는 이 계획 작성 시점의 관측이다. 실제 .env 내용·환경 변수 값·사용자 비밀은 수집하지 않았다.

| 항목 | 확인 결과 | 확인하지 않은 부분 |
| --- | --- | --- |
| 호스트 | macOS / ARM64 | Docker의 실제 실행 엔진·원격 context 여부 |
| Docker | CLI 경로 존재, 설치 앱 표시 버전 4.97.0 | **Docker 명령 미실행**. 데몬 기동·Engine/Compose 버전·이미지·컨테이너·볼륨 미확인 |
| IntelliJ IDEA | 설치 앱 표시 버전 2026.2.4 | 라이선스·Node.js/DB 기능 지원·실행 설정 미확인 |
| Node.js | v24.22.2 | NestJS·Prisma·React 패키지 미설치/호환 검증 미수행 |
| pnpm / npm | 10.34.9 / 11.19.1 | 프로젝트 패키지·잠금 파일 없음 |
| 로컬 포트 | 사용자 확인: 5432·55432 사용 중. 대체 후보는 15432·15433 | 후보 TCP 확인은 EPERM으로 사용 여부 판정 불가. 승인 후 실행 환경에서 재확인 |
| 역할 폴더 | frontend/backend/qa에 AGENTS.md만 존재 | 앱·QA 코드·Docker 구성 없음 |
| Git | 저장소 루트에 .git·.gitignore 없음 | Git 초기화·추적 검사는 수행하지 않음 |
| 기존 계획 | docs/plans에 이전 계획 없음 | 이 문서가 첫 승인 요청 계획 |

### 승인 후 선행 환경 확인

backend 구현 담당의 권한 승인된 읽기 전용 사전 확인 결과: Engine/CLI **29.9.2**, 실행 엔진 **linux/arm64**, Compose **5.6.1**, context **desktop-linux / 로컬 Unix 소켓**. 호스트 bind 검사로 15432·15433 사용 가능을 확인했다. Node.js 24.22.2의 표준 parseEnv 사용 가능도 확인했다. 초기 샌드박스 소켓 접근 거절은 Docker 실행 실패나 포트 비사용으로 해석하지 않았다.

계획의 Compose v2 표기는 레거시 docker-compose 대신 현대 docker compose 플러그인을 사용한다는 의도였다. 설치된 v5의 필요한 CLI 옵션 지원을 확인해 사용하며 설치·다운그레이드는 하지 않는다. 이는 기능·데이터 범위 변경 없이 실제 도구 버전을 반영한 기록이다.

### 확정 사항 — 다시 질문하지 않음

- PostgreSQL·Prisma Migrate 사용, Flyway 제외.
- 로컬 DB는 Docker, 앱은 향후 IntelliJ에서 직접 실행.
- 개발계는 웹·API·DB 모두 Docker지만 이번에는 배포하지 않음.
- frontend/backend/qa 최상위 분리·폴더 밖 쓰기 금지·공통 문서/루트는 오케스트레이터 관리.
- 비밀은 비추적 .env, QA·자기 개선은 최초 포함 총 3회, 초과 시 사용자 추가 승인.

## 3. 승인받을 실행 기준 제안

아래는 승인된 F01 실행 기준이다. 이미지 존재·ARM64 지원·도구·포트 가용성은 실행 전 검증하며, 변경이 필요하면 해당 작업을 중단하고 보고한다.

| 항목 | 권장안 | 근거·적용 |
| --- | --- | --- |
| PostgreSQL | **18.7 공식 이미지 후보**, 실제 ARM64 지원·digest는 승인 후 확인 | 확인한 PostgreSQL 공식 지원표의 18 계열 현재 패치. 이미지 존재를 현재 검증한 것은 아님 |
| 이미지 고정 | postgres:18.7을 확인한 뒤 해석된 공식 digest로 고정 | latest 사용·암묵적 major 교체 금지. 태그 부재/아키텍처 불일치 시 보고하고 대체안 확인 |
| 구성 도구 | 현대 Docker Compose 플러그인(docker compose), 실제 설치 5.6.1 | 필요한 옵션 지원 확인. 설치/업그레이드·다운그레이드는 이번 범위 밖 |
| 개발 DB 프로젝트 | space-hub-local | 사용자 수동 확인용 환경 |
| QA DB 프로젝트 | space-hub-qa | 별도 파일·프로젝트·네트워크·볼륨으로 분리. profile만으로 구분하지 않음 |
| 공개 주소·포트 | 개발 127.0.0.1:15432 / QA 127.0.0.1:15433 제안 | 기존 사용 중인 5432·55432 제외. 충돌 시 임의 종료/포트 변경 대신 보고 |
| DB 이름 | space_hub_dev / space_hub_test | 환경별 구분 |
| 초기 계정 | space_hub_dev_admin / space_hub_test_admin | 공식 이미지 초기화용 로컬 관리자. **앱 실행 계정이 아님** |
| 비밀번호 | 환경별 다른 무작위 값, 로컬 backend/.env에만 저장 | 출력·커밋·문서 복사 금지. 사용자에게 채팅으로 입력 요청하지 않음 |
| 데이터 볼륨 | 각 프로젝트 범위의 named volume | 전역 고정 name/external 공유 금지 |
| PostgreSQL 18 저장 경로 | 볼륨 /var/lib/postgresql, PGDATA /var/lib/postgresql/18/docker | 17 이하의 /var/lib/postgresql/data 관례를 복사하지 않음 |
| 인증 | 최초 빈 볼륨에서 host 접속 SCRAM 적용 | POSTGRES_INITDB_ARGS의 --auth-host=scram-sha-256, HOST_AUTH_METHOD도 같은 방식 명시 |
| 재시작 | 초기에는 명시적 실행·중지, 자동 재시작 비활성 | QA 컨테이너의 예기치 않은 재시작·혼선을 줄임 |
| 보조 실행 도구 | 기존 Node.js 24의 표준 라이브러리만 사용하는 local-db.mjs | npm/pnpm 패키지 설치·앱 스캐폴딩 없이 .env 검증·Compose 실행·진단을 일관되게 제공 |

PostgreSQL 18.7 지원 상태는 [공식 버전 정책](https://www.postgresql.org/support/versioning/)을 참고했다. 이미지 경로·초기화 계정·변수 동작은 [공식 PostgreSQL 이미지](https://hub.docker.com/_/postgres)를 기준으로 한다. 실제 이미지 tag/digest·엔진 지원은 승인 후 대상 환경에서 검증한다.

### F02 이후로 미루는 결정

- 기존 Node.js 24.22.2·pnpm 10.34.9 재사용을 제안하되 앱의 packageManager·NestJS/Prisma 버전 확정은 F02 계획에서 한다.
- IntelliJ Node.js/JavaScript·DB 플러그인 지원·Run/Debug는 F02/F03에서 확인한다. F01은 IDE DB 기능을 필수 조건으로 삼지 않는다.
- 운영 시간·가입 정보·MFA·상담실 공개·Slack·캘린더·개발계 도메인 등은 F01 합성 DB 준비를 막지 않으므로 다시 질문하지 않는다.
- 실제 개인정보 수집 전의 처리 근거·보존·안내 결정은 계속 필요하지만 이번에는 합성 검증 데이터만 사용한다.

## 4. 포함·제외 범위

### 포함

1. 개발 DB·QA DB 각각의 로컬 Compose 구성.
2. 비추적 환경 파일·자리표시자 예시·비밀 누출 방지와 Git 제외 규칙.
3. 환경 검증·지정된 로컬 Compose 실행/중지·준비 상태·안전한 진단을 제공할 최소 보조 도구.
4. 실제 이미지/Engine/Compose 확인, localhost 포트·DB 준비·SQL 인증·쓰기/읽기·볼륨 보존·개발/QA 격리 검증.
5. 문서·회차·실패·추가 승인 기록과 사용자 인계.

### 제외

- NestJS·React·Prisma 설치/스키마/마이그레이션·업무 테이블·OAuth·Slack.
- 개발계/운영계 배포·DB 외 앱 컨테이너·Kubernetes 등 추가 환경.
- 런타임 최소권한 앱 계정·마이그레이션 계정·Prisma shadow DB·btree_gist 확장·성능 파라미터 튜닝. 해당 단계 계획에서 별도 설계.
- Docker Desktop·Node.js·패키지 관리자 설치·업그레이드·GUI 실행.
- Git 초기화·원격 저장소·커밋·푸시. .gitignore만 추가하고 Git 추적 검증 미실행을 명시.
- 기존/타 프로젝트 DB·컨테이너·볼륨 재사용·삭제·초기화, docker prune, down -v.

F01 초기 계정은 POSTGRES_USER로 생성되는 superuser이므로 향후 앱 계정으로 그대로 넘기지 않는다. F02는 DB 실행과 마이그레이션 권한을 분리하는 설계부터 진행한다. 이번 변경에는 HTTP API·프론트엔드 화면·업무 도메인 스키마 변경이 없다.

## 5. 데이터·환경·Compose 설계

### 프로젝트 격리

개발은 compose.yaml과 space-hub-local, QA는 compose.test.yaml과 space-hub-qa를 사용한다. 두 파일은 각각 독립 실행하며 override로 합쳐 사용하지 않는다. 서비스 이름은 각 프로젝트의 postgres로 통일할 수 있지만 named volume·기본 네트워크·관리 명령의 프로젝트를 분리한다.

- 고정 container_name을 두지 않고 Compose의 프로젝트 격리를 사용한다.
- 같은 프로젝트/볼륨이 이미 존재하면 신규 환경으로 간주해 덮어쓰지 않는다. 소유·이전 검증 기록이 불명확하면 중단하고 보고한다.
- 원격 Docker context/DOCKER_HOST가 적용되면 로컬 작업으로 진행하지 않는다.
- healthcheck는 pg_isready를 사용하되 준비 상태만 판정한다. 인증·업무 SQL 검증은 별도로 수행한다.
- 시작 대기는 유한 timeout을 적용한다. 준비 실패에 대해 up/recreate를 무한 반복하지 않는다.

Compose 프로젝트 격리·선택 우선순위는 [공식 프로젝트 이름 안내](https://docs.docker.com/compose/how-tos/project-name/)를 기준으로 한다.

호스트 공개 포트만 개발 15432·QA 15433으로 제안한다. 컨테이너 내부 PostgreSQL 포트는 각각 기본 5432를 유지하며 기존 호스트 5432 사용과 충돌하지 않는다. 외부 전체 인터페이스에는 공개하지 않는다.

### 환경 변수 계약

backend/.env.example에는 다음 **변수 이름·설명·자리표시자만** 둔다. 실제 값은 backend/.env에 mode 0600으로 생성/보관하고 기존 파일이 있으면 덮어쓰지 않는다.

| 변수 | 의미 | 비밀 여부 |
| --- | --- | --- |
| POSTGRES_IMAGE | 확인한 18.7 이미지·digest 참조 | 비밀 아님 |
| POSTGRES_DEV_PORT / POSTGRES_TEST_PORT | 호스트 공개 포트 | 비밀 아님 |
| POSTGRES_DEV_DB / POSTGRES_TEST_DB | DB 이름 | 비밀 아님 |
| POSTGRES_DEV_USER / POSTGRES_TEST_USER | 초기 로컬 관리자 이름 | 최소 공개 설정 |
| POSTGRES_DEV_PASSWORD / POSTGRES_TEST_PASSWORD | 서로 다른 무작위 비밀번호 | 비밀 |

- 각 컨테이너에는 자신의 POSTGRES_DB·POSTGRES_USER·POSTGRES_PASSWORD와 필요한 초기화 설정만 선택 주입한다. backend/.env 전체를 env_file로 넘기지 않는다.
- local-db.mjs는 실제 환경 파일을 명시하고 Node 표준 .env 파서를 사용한다. source/eval·정규식으로 직접 만든 비밀 파서는 사용하지 않는다. 지원 여부를 실제 설치 Node에서 먼저 확인한다.
- 부모 셸의 계약 변수 값이 파일과 충돌하면 **변수 이름만 안내하고 중단**한다. 충돌이 없으면 명시한 파일에서 검증한 계약 변수만 child process에 전달한다. Compose 프로젝트/파일/프로필을 바꾸는 상속 변수도 거절하거나 명시 인자로 고정해 암묵적 대상 변경을 막는다. 이 정책을 구현 문서와 합성 검증에 동일하게 적용한다.
- 필수 누락·빈 값·예시 자리표시자·동일 개발/QA 비밀번호·잘못된 포트/식별자를 거절한다. 비밀은 오류/로그/프로세스 인자에 원문으로 넣지 않는다.
- 비밀번호의 특수문자 파싱은 합성 fixture로 확인한다. DATABASE_URL은 F02에서 URI 인코딩을 적용해 구성하며 이번에는 업무 앱 URL을 만들지 않는다.
- config --quiet 등 비밀값을 출력하지 않는 검증을 사용한다. 전체 config·config --environment·inspect의 환경 목록을 보고서에 저장하지 않는다.

Compose의 .env 치환·셸 환경 우선순위는 [공식 치환 안내](https://docs.docker.com/compose/how-tos/environment-variables/variable-interpolation/)를 따른다. 변수 전달과 치환을 혼동하지 않는다.

### 데이터 변경과 초기화

- 최초 빈 named volume만 초기화하며, 기존 데이터의 인증/비밀번호가 환경 변수 수정으로 변경된다고 가정하지 않는다.
- 이번에 새로 만든 합성 검증 DB 안에만 F01 전용 표식 테이블/행을 만든다. 업무 스키마는 만들지 않는다.
- 일반 stop/down은 볼륨을 보존한다. recreate는 해당 프로젝트 컨테이너만 다시 만들고 볼륨은 유지한다.
- 볼륨 삭제·DB 초기화·비밀번호 강제 변경·major upgrade는 별도 허용 범위 확인 없이는 실행하지 않는다.
- 실제 데이터가 발견되면 합성 데이터로 가정하지 말고 해당 변경을 중단한다.

## 6. 파일·담당자·산출물

### 승인 후 생성/수정할 파일

| 파일 | 담당 | 역할 |
| --- | --- | --- |
| .gitignore | 오케스트레이터 | 역할별 실제 .env·캐시/비밀 산출물 제외, 예시 파일 허용 |
| backend/.env.example | backend | 변수 계약·자리표시자 |
| backend/.env | backend, 비추적 | 로컬 설정·무작위 비밀. 기존 파일 덮어쓰기 금지 |
| backend/infra/docker/local/compose.yaml | backend | 개발 DB 단독 구성 |
| backend/infra/docker/local/compose.test.yaml | backend | QA DB 단독 구성 |
| backend/scripts/local-db.mjs | backend | 안전한 설정/실행·상태·검증 진입점 |
| backend/docs/local-database.md | backend | 사용 방법·장애/정리·데이터 유지·실제 버전 인계 |
| qa/reports/F01/runs.md | qa | 실행·격리·인증·영속성·누적 회차 기록 |
| qa/scripts/f01-offline-check.mjs | qa | 패키지 설치 없는 합성 설정·오류 처리 검증 |
| qa/scripts/f01-lifecycle-observe.mjs | qa | 재생성 전후 기존 표식·컨테이너·볼륨의 읽기 관찰 |
| qa/scripts/f01-secret-storage-check.mjs | qa | 비밀 원문을 출력하지 않는 실제 저장 권한·일반 파일 누출 검사 |
| qa/reports/F01/lifecycle-observations.json | qa | 비밀 없는 수명주기 관찰 증거 |

공통 계획/체크리스트 상태는 오케스트레이터가 갱신한다. 대상은 20개 미만으로, 상시 협업 팀을 만들지 않고 **backend 단독 구현 → 필요한 QA 확인 → 결과 회수**로 진행한다. frontend 변경은 없다. QA는 backend 스크립트를 읽을 수 있지만 수정하지 않으며, 실행이 backend 파일을 바꾸는 준비 작업은 backend가 수행한다.

### 실제 계획 검토 배정

| 역할 | 이번 계획 작성 시 실제 배정 | 결과 |
| --- | --- | --- |
| 오케스트레이터 | 현재 주 세션, 별도 모델 변경 없음 | 기획·로컬 읽기 확인·계획 문서 작성 |
| backend 계획 검토 | **GPT-6.1 Sol / high**, 서브에이전트 1명 | 공식 자료의 볼륨·인증·프로젝트·환경 함정 검토. 파일 쓰기·Docker 명령 없음 |
| frontend | 미호출 | F01에 화면 구현 없음 |
| qa | 미호출 | 계획의 AC는 오케스트레이터가 정리, 실제 QA는 승인 후 필요 시 호출 |

승인 후 backend는 Sol/high, QA 확인도 인증·격리·영속성 판정이므로 Sol/high를 기본으로 한다. 실제 생성 시 가용성을 확인하고 대체되면 보고한다. 이번 단계에 별도 QA 프레임워크 설치는 없다.

실제 구현 배정: `/root/backend_f01_impl` **gpt-6.1-sol / high**, 독립 QA 배정: `/root/qa_f01` **gpt-6.1-sol / high**. frontend는 미호출이다. backend의 설정·도구와 qa의 검증 스크립트는 각 소유자만 작성한다.

## 7. 구현 순서·Tool 계약

다음은 구현·검증 순서다. backend 명령의 작업 디렉터리는 저장소의 backend/다. 실제 제공 명령은 [DB 사용 안내](../../backend/docs/local-database.md), 실행 결과·회차는 [QA 기록](../../qa/reports/F01/runs.md)을 따른다. 아래 순서 자체가 모든 단계의 실행 완료를 뜻하지 않는다.

| 순서 | 작업·Tool | 결과·실패 처리 |
| --- | --- | --- |
| 1 | backend의 Docker CLI/Engine/Compose·context·포트 확인 | 로컬 엔진·Compose v2·필요 기능·보안 지원 확인. 미기동/부족하면 사용자 조치 대기, 자동 설치/GUI 실행 없음 |
| 2 | 오케스트레이터 .gitignore, backend 설정/도구/안내 작성 | 소유권·비밀 제외·명시적 변수 검증 |
| 3 | node scripts/local-db.mjs init-env | 새 환경 파일 생성, 실제 비밀 출력 없음 |
| 4 | node scripts/local-db.mjs check | 변수·명시 파일·quiet 구성·대상 충돌 검증 |
| 5 | node scripts/local-db.mjs up dev | 공식 18.7 이미지 다운로드·ARM64/digest 확인 후 고정, 개발 DB 시작·유한 준비 대기 |
| 6 | node scripts/local-db.mjs up test | 분리된 QA 프로젝트 시작. dev 네트워크/볼륨에 영향 없음 |
| 7 | node scripts/local-db.mjs status | 선택한 상태 필드·포트·이미지/버전만 출력, 환경 원문 없음 |
| 8 | node scripts/local-db.mjs verify dev 및 verify test | TCP SQL 정상/오류 인증·합성 읽기/쓰기·호스트 포트 검증, 내부 자동 실패 재시도 없음 |
| 9 | backend 대상별 stop/recreate, QA의 f01-lifecycle-observe.mjs 단계별 관찰 | 기존 표식을 읽어 볼륨 보존·환경 격리 확인. 이미 통과한 오류 인증 묶음을 불필요하게 반복하지 않음 |
| 10 | qa가 결과·회차 기록, 오케스트레이터 회수 | 최초 포함 최대 3회, 완료·실패·외부 준비 대기 구분 |

Node 도구는 파일 경로를 자신의 위치 기준으로 해석하고 child process 인자를 배열로 전달해 셸 보간을 피한다. 네트워크·준비 대기는 timeout·종료 상태를 갖추고, 실제 비밀/환경 전체를 표시하는 debug 모드를 두지 않는다.

## 8. QA·수용 기준

### 기존 기준과 연결

AC-E03의 컨테이너 재생성·데이터 유지·테스트 격리를 주 검증 대상으로 한다. AC-E01~02의 IntelliJ API/웹 실행, AC-E04~05의 개발계 이미지 배포는 F01 완료로 간주하지 않는다.

| ID | 시나리오 | 기대 결과·증거 |
| --- | --- | --- |
| F01-AC01 | 명시 환경 파일·구성 quiet 검사 | 누락·빈값·자리표시자·잘못된 포트/동일 비밀번호 거절, 값 노출 없음 |
| F01-AC02 | 이미지·아키텍처·프로젝트·공개 포트 확인 | 승인한 18.7/digest·ARM64·독립 프로젝트·127.0.0.1에만 바인딩 |
| F01-AC03 | 개발/QA 준비·정상 TCP psql | 각 DB/사용자·서버 버전·SELECT 결과가 예상과 일치. pg_isready만으로 통과하지 않음 |
| F01-AC04 | 의도적 잘못된 비밀번호로 TCP psql | 실제 인증 오류·실패 종료. 정상 암호 성공과 함께 검사해 trust 우회를 감지 |
| F01-AC05 | 호스트 15432/15433 포트 접근 | 해당 공개 포트 접근 가능. 내부 SQL 검사와 구분해 보고 |
| F01-AC06 | F01 합성 표식 쓰기→볼륨 유지 recreate→읽기 | 개발·QA 각 표식 유지, 볼륨 교체/삭제 없음 |
| F01-AC07 | QA 중지/재생성 중 개발 접근·표식 확인 | 개발 서비스·개발 데이터 유지, 서로 다른 프로젝트/네트워크/볼륨 확인 |
| F01-AC08 | 비밀·출력·설정 검사 | 원문은 환경 파일만, 예시/문서/일반 로그·이미지에 없음. Git 추적 검사는 저장소 초기화 전이라 미수행으로 구분 |
| F01-AC09 | 중지/재시작·잘못된 대상 요청 | 지정한 프로젝트만 처리, 알 수 없는 대상·원격 엔진·기존 불명 자원에 대한 파괴 동작 거절 |

SQL은 컨테이너의 psql을 사용해 명시 TCP 접속·오류 시 실패 종료·비대화형 암호 주입을 적용한다. 호스트 psql·IntelliJ DB 접속 기능은 아직 준비를 확인하지 않았으므로 필수 전제로 삼지 않는다. 호스트 애플리케이션에서 실제 SQL 인증까지 검증했다는 표현은 하지 않는다.

### 회차 운영

- 승인 전 현재 **DB QA 실행 0회**다. 계획 검토·문서 검사는 DB 동작 검증을 대체하지 않는다.
- 최초 통합 검증을 1회차로 기록하고, 실패 시 수정/환경 변경 근거가 있는 관련 범위만 재검증한다.
- 동일 항목이 다른 묶음 실행에 포함되어도 회차를 누적한다. recreate 검증 자체는 계획된 한 시나리오이며 실패 후 재시도와 구분한다.
- 3회에도 미해결이면 해당 루프 중지 → 결과·원인·후속 조치·추가 횟수·예상 비용/시간 제시 → 사용자 명시적 승인 순서다.
- Docker 권한 거절로 실행되지 않은 시도는 사유를 구분한다. 실제 실행 후의 준비/인증 실패는 회차에 포함한다.
- Docker daemon 미기동·플랫폼 권한 부족·이미지 접근 차단은 환경 준비 대기로 보고하고 성공을 만들지 않는다.

## 9. 위험·중단·복구

| 위험 | 예방·대응 |
| --- | --- |
| 다른 Docker 자원/원격 context 영향 | 로컬 대상 확인·별도 프로젝트·기존 자원 충돌 시 중단 |
| 비밀번호를 바꿨는데 기존 볼륨 인증이 유지됨 | 최초 초기화 동작을 설명, 환경 변경만으로 해결했다고 보지 않음. 볼륨 삭제 대신 별도 변경 계획 |
| 잘못된 볼륨 경로·데이터 손실 | PostgreSQL 18 전용 마운트·실제 persistence 검사, major 변경/볼륨 삭제 금지 |
| localhost 포트 공개의 보안 차이 | Engine 실제 버전 확인. Engine 28 미만 등 지원/보안 조건 미충족이면 바로 진행하지 않고 사용자 조치 확인 |
| 외부 이미지 다운로드·디스크 사용 | 승인 후 공식 PostgreSQL 이미지 하나와 두 DB 환경만 생성, 불필요한 이미지/캐시 정리 금지 |
| 설정·로그의 비밀 노출 | 변수 선택 전달·quiet 검증·선택 필드 상태 조회·명령에 비밀번호 원문 금지 |
| 초기 superuser를 앱에 재사용 | F01 합성 검증용으로 제한하고 F02에서 별도 최소권한 계정 설계 |
| 검증 실패 반복·시간/토큰 증가 | 근거 있는 수정·동일 범위 최대 3회·초과 사용자 승인 |

실패 시 이번에 만든 프로젝트의 컨테이너만 중지할 수 있다. 볼륨은 보존하며 자동 파기/전체 Docker 정리는 하지 않는다. 계획의 이미지·범위·보안·데이터 처리에 중요한 변경이 필요하면 수정 계획과 재승인을 받는다.

## 10. 사용자 검토·승인 요청

다음 권장안을 하나의 범위로 검토 요청한다.

1. **PostgreSQL 18.7 후보 + 실제 ARM64/digest 확인**, Compose v2 사용.
2. **개발 127.0.0.1:15432 / QA 127.0.0.1:15433 제안**, 별도 파일·프로젝트·볼륨. 실제 사용 가능 여부는 승인 후 재확인.
3. 위 파일 목록의 생성과 로컬 고정 비밀 준비, 이미지 다운로드·컨테이너 실행·F01 합성 SQL 표식/인증/영속성/격리 검증.
4. 소유권 준수·QA 총 3회 상한·기존 자원 비파괴·F02 자동 착수 금지.

사용자 입력이 필요한 실제 비밀번호는 없다. 기존 도구 설치/업그레이드가 필요하면 별도 준비 요청으로 보고한다. 승인된 파일·실행 범위를 초과하지 않는다.

**F01 명시적 승인 범위의 구현·QA를 완료했다.** 승인 발언과 포트 정정 적용 해석은 1절에 기록했다. F02 자동 구현·추가 설치·QA 초과 실행은 수행하지 않았다.

## 11. 변경·검토 기록

| 버전 | 기록 | 승인 |
| --- | --- | --- |
| v1.0 / 2026-11-16 | F00 로컬 읽기 조사, backend 공식 자료 검토, 개발/QA 별도 프로젝트·정상/오류 인증·18 볼륨 경로 반영 | 미승인 |
| v1.1 / 2026-11-16 | 사용자 확인으로 5432·55432 사용 중 반영, 개발 15432·QA 15433 제안. 기존 미리스닝 판단 철회: 접속 실패만으로 비사용을 확정할 수 없음. 후보도 EPERM으로 미판정 | 미승인 |
| 실행 승인 기록 / 2026-11-16 | 사용자 원문 “PLAN-001 v1.0 F01 승인 합니다.”에 따라 F01 착수. 직전 포트 충돌 정정을 유지하여 15432·15433 적용. backend 구현 담당 Sol/high 배정 | F01 승인, F02 제외 |
| 완료 기록 / 2026-11-16 | PostgreSQL 18.7/ARM64 digest 고정, 개발·QA 실제 인증·포트·영속성·격리 검증 완료. backend·QA 모두 Sol/high. 실제 회차·제한은 아래 결과와 QA 기록 참조 | 승인 범위 완료 |

### 최종 통합 결과

- 개발 DB `127.0.0.1:15432 / space_hub_dev`, QA DB `127.0.0.1:15433 / space_hub_test`. 마지막 backend 준비 상태 healthy, QA 최종 관찰에서 두 서비스 running·호스트 접근·기존 표식 확인.
- 실제 이미지 `docker.io/library/postgres:18.7@sha256:2ea8630df176ad090ec92136dee850397c5af8781e4bcf2e4162593691c61bbc`, ARM64, 서버 버전 180007. 각 환경 초기 verify 1회차에 정상·오류 인증·합성 표식 쓰기/읽기 통과.
- 계획된 수명주기 시나리오 1회차 통과: 각 컨테이너 ID 변경·기존 볼륨/표식 유지, QA 중지·재생성 중 개발 ID/데이터/접근 유지. 재생성 뒤 표식을 새로 만들지 않았다.
- 설정 합성 검증 53개 케이스 1회차, 실제 quiet 검사 1회차 통과. 비밀 저장 검사만 QA 입력 경로 오류 후 2회차 통과: 0600·서로 다른 암호·검사한 일반 파일 39개에 실제 암호 일치 0. 최초 포함 3회 상한을 넘지 않았다.
- 비밀은 backend/.env에 보관하며 일반 출력·문서에 복사하지 않았다. 기존 자원 삭제·볼륨 파기·의존성 설치·업무 스키마·F02 구현 없음.
- 원격 엔진/불명 자원 거절은 코드·합성 검사 범위다. 실제 원격 자원을 만들지 않았다. Git 미초기화로 추적 검사 미수행, 호스트 앱 SQL·IntelliJ·API/웹·Prisma·앱 최소권한 계정은 후속 단계에서 검증한다.
- 사용법: [로컬 DB 안내](../../backend/docs/local-database.md). 실행 원본: [QA 결과·회차](../../qa/reports/F01/runs.md), [수명주기 관찰](../../qa/reports/F01/lifecycle-observations.json). 재발 방지: [개선 기록](../lessons-learned.md).

### 후속 수정: F01-COMPOSE-IDE-01 (2026-11-17)

- 사용자 요청: 두 Compose 파일의 image `Single image reference expected`, ports `Ports mapping expected` 진단 수정.
- 수정: backend 담당 Sol/high가 image의 필수 변수 치환식을 승인된 18.7 digest 참조로, ports의 치환식을 개발 `127.0.0.1:15432:5432`·QA `127.0.0.1:15433:5432`로 명시했다. 기존 도구가 이미 이 이미지·포트만 허용하므로 실행 계약은 같다. 비밀은 계속 .env에서 주입한다.
- 검증: 합성 환경을 사용하는 Node 검증에서 두 파일 각각 `docker compose … config --quiet`와 `config --format json`을 실행하고, 출력 JSON을 메모리에서만 검사했다. 이미지·ARM64·호스트 주소/포트·DB 계정/비밀번호 선택 주입·프로젝트 격리가 첫 묶음 1/3회차에 통과했다. 기존 DB 검증은 반복하지 않았다.
- 제한: 실제 .env 열람·DB/컨테이너 변경 없음. IntelliJ UI에서 진단이 사라졌는지는 직접 확인하지 못했다. IDE의 치환식 정적 해석 문제에 대응한 표기 수정이며 Compose 런타임 오류를 재현했다는 뜻은 아니다.
- 기록: [사용 안내](../../backend/docs/local-database.md), [이번 수정의 역할별 토큰 기록](../usage/F01-token-usage.md). 오케스트레이션·backend 실측 수치는 미제공, frontend·qa는 이번 수정 미호출이다.
- GitHub 상태: 이번 수정은 push 미실행. push 전 사용자 별도 명시적 승인이 필요하다.

## 12. 참고

- [실행 환경 기획](../10-local-development-and-deployment.md), [.env·비밀 관리](../12-environment-and-secrets.md)
- [순차 체크리스트](../11-implementation-checklist.md), [결정 기록](../08-decisions-and-open-questions.md)
- [PostgreSQL 공식 버전 정책](https://www.postgresql.org/support/versioning/)
- [공식 PostgreSQL 이미지·환경/볼륨](https://hub.docker.com/_/postgres)
- [pg_isready](https://www.postgresql.org/docs/18/app-pg-isready.html), [psql](https://www.postgresql.org/docs/18/app-psql.html)
- [Compose 프로젝트](https://docs.docker.com/compose/how-tos/project-name/), [환경 치환](https://docs.docker.com/compose/how-tos/environment-variables/variable-interpolation/)
- [Compose 변수 전달](https://docs.docker.com/compose/how-tos/environment-variables/set-environment-variables/), [down 동작](https://docs.docker.com/reference/cli/docker/compose/down/)
