# F01 QA 실행 기록

## 기준·승인·담당

- 계획: [PLAN-001 F01](../../../docs/plans/PLAN-001-F01-local-postgresql.md), 승인 발언 `PLAN-001 v1.0 F01 승인 합니다.` (2026-11-16, 오케스트레이터 인계).
- 직전 사용자 포트 정정 유지: 개발 `127.0.0.1:15432`, QA `127.0.0.1:15433`; 컨테이너 내부 `5432`.
- 담당: `/root/qa_f01`, QA 역할, GPT-6.1 Sol / high. 이 보고서 단독 작성자. 쓰기 범위 `qa/**`.
- 대상 버전: 아래 파일 해시·고정 이미지와 2026-11-16 16:46 KST backend 준비 인계 대상.
- 기본 최대 최초 포함 3회. backend·오케스트레이터 대행 실행도 같은 누적 범위에 합산한다. 자동 재시도 없음. 통과 범위 재실행 없음.
- 서비스 시작·중지·재생성·환경 생성은 backend 담당. QA는 인계된 새 합성 DB의 F01 표식 검증만 수행한다. 기존 자원 삭제·볼륨 삭제·업무 스키마 생성 금지.

## 수용 기준·현재 판정

| AC | 검증 범위 | 현재 상태 | 누적 실행 |
| --- | --- | --- | --- |
| F01-AC01 | 명시 환경/quiet 검사, 누락·빈값·자리표시자·잘못된 포트/식별자·동일 암호·상속 충돌 거절 | 통과: 합성 53검사 + backend 실제 quiet 검사 | offline 1/3, check 1/3 |
| F01-AC02 | 18.7 이미지/digest/ARM64, 독립 프로젝트, localhost 전용 바인딩 | 통과: 개발/QA verify 및 lifecycle 관찰 | 각 환경 초기 verify 1/3 |
| F01-AC03 | 개발/QA 실제 TCP SQL 정상 인증·DB/사용자/버전·SELECT | 통과: 두 DB/사용자·180007 일치 | 각 환경 초기 verify 1/3 |
| F01-AC04 | 개발/QA 틀린 암호의 실제 인증 오류·실패 종료 | 통과: 실제 password authentication failed·비정상 종료 | 각 환경 초기 verify 1/3 |
| F01-AC05 | 호스트 15432/15433 실제 접근 | 통과: 초기 verify, 계획된 lifecycle의 정상 연결 | 초기 verify 각 1/3, lifecycle 1/3 |
| F01-AC06 | 각 합성 표식 쓰기→볼륨 유지 재생성→읽기 | 통과: 각 컨테이너 ID 변경·동일 named volume·기존 표식 유지 | 계획된 lifecycle 1/3 |
| F01-AC07 | QA 중지/재생성 중 개발 접근/표식, 네트워크·볼륨 격리 | 통과: QA exited/새 ID 중 개발 ID·표식·접근 유지 | 계획된 lifecycle 1/3 |
| F01-AC08 | 비밀 저장/권한·예시/문서/로그 누출 방지·Git 제외 | 통과: 0600, 39파일 암호 일치 0, 자리표시자만. Git 추적 검사는 미수행 | storage 2/3 (1회 harness 오류), offline 1/3 |
| F01-AC09 | 명시 대상만 처리, 알 수 없는 대상·원격 엔진·불명 자원 거절 | 대상별 실제 lifecycle/unknown CLI 통과, 원격·불명 자원 거절은 코드/합성 검토 한정 | lifecycle 1/3, offline 1/3 |

pg_isready 결과만으로 인증/SQL 통과를 판정하지 않는다. 컨테이너의 TCP psql과 호스트 공개 포트 접근을 구분한다. 호스트 애플리케이션 SQL·IntelliJ DB 연결은 이번 검증에 포함하지 않는다.

## 사전 정적 검토 (DB QA 회차 아님)

2026-11-16: 루트/QA 지침·QA Workflow·승인 계획을 읽었다. 당시 backend에는 역할 지침만 있었으므로 없는 실행 도구를 실행하지 않았다. backend 담당으로부터 실제 실행 누적 회차를 인계받은 뒤 시작한다.

루트 `.gitignore`는 `.env`, `.env.*`를 제외하고 `.env.example`, `.env.*.example`을 예외 허용한다. 일반 로그·의존성·캐시·빌드 산출물도 제외한다. 이는 패턴 정적 확인이며 실제 비밀 파일 권한·Git 추적 여부·Docker 이미지 누출은 아직 검증하지 않았다. 계획의 Git 미초기화 전제에 따라 추적 검증 미수행을 구분한다.

독립 검토 경계: dotenv 특수문자와 선택 변수 주입, 상속된 Compose/DOCKER 대상 오염, 로컬 context/실제 Engine, 기존 볼륨/프로젝트 소유권, PostgreSQL 18 저장 경로, trust 인증 우회, 실제 호스트 포트, 재생성 표식 보존과 QA 중지 시 개발 유지. 합성 fixture는 `qa/` 안에만 둔다. 비밀 값은 오류·명령 인자·보고서에 기록하지 않는다.

## 실행 인계

2026-11-16 16:46 KST backend 준비 완료 인계: 기존 F01 자원 없음, 이번에 새 개발/QA 합성 DB만 생성. Engine 29.9.2 ARM64, Compose 5.6.1, desktop-linux Unix socket. `init-env`, `check`, 각 `up` 첫 실행 통과. backend SQL/verify/표식 쓰기 실행 0회 상태에서 QA가 인계받았다. 이미지 `docker.io/library/postgres:18.7@sha256:2ea8630df176ad090ec92136dee850397c5af8781e4bcf2e4162593691c61bbc`.

2026-11-16 후속 정적 검토: backend 도구의 `.env` 권한이 정확히 0600인지 검사하는 변경과, 프로젝트 label이 있는 예상 외 볼륨/네트워크를 거절하는 변경을 확인했다. 수정 후 스크립트 SHA-256 `7a234957e7814956063765f4cd19c4c33e66a79aa459f669550ca8596a76fc66`. 순수 검증 함수는 바뀌지 않아 통과한 offline 묶음을 반복하지 않았다. 실제 `stat -f '%Lp %N' backend/.env` 결과 `600 backend/.env`를 확인했으며 비밀 내용은 읽거나 출력하지 않았다.

영속성·격리는 [QA 좁은 관찰 도구](../../scripts/f01-lifecycle-observe.mjs)의 baseline → after-dev-recreate → test-stopped → after-test-recreate 네 단계로 하나의 계획된 AC06/07 시나리오를 수행한다. backend 담당이 사이사이 수명주기 명령을 수행한다. 관찰 도구는 기존 표식 읽기·호스트 정상 TCP·컨테이너 ID/볼륨/네트워크/소유권만 검사하며 표식 생성과 틀린 암호 검증을 반복하지 않는다. 비밀은 환경 파일에서 일시적으로 읽어 자식 환경에만 전달하며 보고서/관찰 JSON에 저장하지 않는다.

## 실제 실행 기록

### Offline safeguards 1회차 — 통과

- 시각: 2026-11-16T07:34:59Z 기록 (명령 직후).
- 명령: 저장소 루트에서 `node qa/scripts/f01-offline-check.mjs`.
- 범위: AC01 설정 검증, AC08 선택 변수 전달/값 없는 오류, AC09 잘못된 대상·상속 override 거절. 실제 Docker/DB 접근 없음; `backend/.env` 읽기 없음.
- 대상 `backend/scripts/local-db.mjs` SHA-256: `689fb511252827341fa9073e03fb2ed3ec83b40daa491ed701e42e181c7d3248`.
- Compose SHA-256: dev `279d76ac3ab9f8e541a96124164abe7d1d57c2c217c3fa5c888168cadf3972d0`, test `c0bd7f398b30febf73a3fb63f4fdab05eb9feddf735a51560cb7e4d567e5e5f7`.
- QA suite SHA-256: `a596044cd1b6f29f3d4b55f5d8ae676ad598d607f1fee6d7f09992741984f65d`.
- 종료 0. 결과 `{"scope":"F01-offline-safeguards","cases":53,"result":"passed","databaseAccess":false,"realEnvironmentRead":false}`.
- 검증: Node dotenv의 `$`, `#`, 공백, 역슬래시, 따옴표, `=`, 셸 기호 보존; 모든 필수 설정의 누락/빈값/자리표시자; 승인 포트/이미지·식별자·동일 비밀번호/DB/사용자·상속 충돌 거절; child 환경의 불필요 값 배제; 각 Compose의 상대 환경 비밀 미주입과 PG18/SCRAM/localhost 설정; CLI unknown target의 설정 읽기 이전 실패.
- 누적: 이 offline 묶음 1/3, 통과로 종료. 이 실행 시점 DB QA 0회였으며 실제 검증은 아래 별도 기록으로 이어졌다.

### 준비·실제 SQL 초기 검증 — 각 환경 1회차 통과

작업 디렉터리는 저장소 루트다. Docker 접근 명령은 도구의 별도 권한 승인 경계를 따랐다. QA 실행은 backend 인계 07:46 UTC 이후 baseline 07:46:49 UTC 이전에 완료했다. 개별 명령 시작 초 단위 시각은 저장하지 않았으므로 이 구간으로 기록한다.

| 실행자 | 명령 | 결과·회차 |
| --- | --- | --- |
| backend | `node backend/scripts/local-db.mjs init-env` | 새 환경 생성·0600, 값 출력 없음; 인계 증거 |
| backend | `node backend/scripts/local-db.mjs check` | 두 quiet Compose/소유권/포트 통과, check 1/3; 인계 증거 |
| backend | `node backend/scripts/local-db.mjs up dev`, `node backend/scripts/local-db.mjs up test` | 각 첫 실행 exit 0·healthy, 자동 재시도 없음; 준비 작업 |
| QA | `node backend/scripts/local-db.mjs verify dev` | exit 0, dev 초기 verify 1/3 통과 |
| QA | `node backend/scripts/local-db.mjs verify test` | exit 0, test 초기 verify 1/3 통과 |

각 verify는 승인 이미지/digest·ARM64·127.0.0.1 전용 포트 바인딩, 실제 TCP SQL의 기대 DB/사용자/서버 버전 180007, 무작위 틀린 암호의 실제 인증 거절과 실패 종료, 호스트 15432/15433 TCP 연결, 다른 사용자 테이블 부재 확인 후 F01 합성 표식 쓰기/읽기를 검증했다. 두 명령 모두 결과가 `sql=TCP authenticated`, `wrongPassword=rejected`, `postgres=18.7`, `arm64=true`, `marker=written/read`였다. 이후 틀린 암호·이미지 묶음은 반복하지 않았다.

### 계획된 AC06/07 lifecycle — 1회차 통과

다음은 하나의 계획된 시나리오 내부 단계이며 실패 후 재시도가 아니다. 각 관찰 명령 exit 0. [선택 메타데이터·정확한 UTC 시각](lifecycle-observations.json)에 전체 컨테이너 ID와 표식 결과를 기록했다. 도구 SHA-256 `b72e1c0eaaaef8f09f48d7e75c7b689d2aa21091b344fc61253e744dcde1a222`.

| UTC 시각 | 실행자·명령 | 실제 결과 |
| --- | --- | --- |
| 07:46:49.395 | QA `node qa/scripts/f01-lifecycle-observe.mjs baseline` | 두 DB 정상 표식/호스트 접근, dev ID `10cd58b1a195`, test ID `47e88e481c5f` |
| 07:47:34 | backend `node backend/scripts/local-db.mjs recreate dev` | exit 0, healthy |
| 07:48:02.008 | QA `node qa/scripts/f01-lifecycle-observe.mjs after-dev-recreate` | dev 새 ID `fb32fb3cb6f3`, 기존 표식/볼륨 유지; QA ID/표식/접근 유지 |
| 07:48:21 | backend `node backend/scripts/local-db.mjs stop test` | exit 0, QA만 중지 |
| 07:49:18.905 | QA `node qa/scripts/f01-lifecycle-observe.mjs test-stopped` | QA exited, 개발 ID/표식/15432 접근 유지; 중지한 QA에는 SQL 미실행 |
| 07:49:47 | backend `node backend/scripts/local-db.mjs recreate test` | exit 0, healthy |
| 07:50:06.699 | QA `node qa/scripts/f01-lifecycle-observe.mjs after-test-recreate` | QA 새 ID `d17907601743`, 기존 표식/볼륨·15433 접근 유지; 개발 ID/표식/접근 유지 |

각 단계에서 개발 볼륨 `space-hub-local_postgres-data`와 QA 볼륨 `space-hub-qa_postgres-data`, 개발 네트워크 `space-hub-local_default`와 QA 네트워크 `space-hub-qa_default`를 확인했다. 마운트 목적지는 각 `/var/lib/postgresql`. 소유자/feature/project/service label도 기대와 일치했다. SQL은 기존 표식을 SELECT만 했으며 재생성 뒤 표식을 다시 만들지 않았다. 최종 두 서비스 running.

### AC08 실제 비밀 저장·비노출 검사 — 2회차 통과

- 1회차, 07:48 UTC 부근: inline `node --input-type=module`에서 실제 환경을 일시적으로 읽어 0600·서로 다른 24자 이상 암호를 확인한 뒤, `rg --files AGENTS.md README.md frontend backend qa docs workflows tools`의 종료 코드 2로 실패했다. 루트 `README.md`가 없는 QA 도구 입력 경로 가정이 원인이다. 실제 비밀은 출력되지 않았고 누출 검사 완료로 간주하지 않았다.
- 원인에 필요한 최소 수정: [저장 검사 도구](../../scripts/f01-secret-storage-check.mjs)에서 존재하는 후보 경로만 rg 입력으로 사용한다. 무시된 일반 로그도 열거하고 실제 dotenv·의존성·Git 내부는 제외한다. 비밀은 메모리에서만 비교한다.
- 2회차, 07:49 UTC 부근: `node qa/scripts/f01-secret-storage-check.mjs`, exit 0. 39개 일반 파일(예시/소스/문서/보고서/설정 포함), 실제 암호 일치 0개, `.log` 0개, 예시 값 모두 자리표시자, 실제 파일 exact 0600, 서로 다른 비밀번호. Git 미초기화이며 추적 검사는 하지 않았다. F01 이미지 빌드는 없으며 Compose는 실제 환경 파일을 이미지에 복사하지 않는다.
- 누적 AC08 storage 2/3으로 통과 종료. 실제 출력 원문/비밀/환경 전체를 보고서에 저장하지 않았다. 향후 예방: 파일 열거 전에 실제 존재 경로를 확인한다. 루트 문서 생성으로 테스트를 맞추지 않는다.
- 최종 코드 정적 검토: 서로 다른 실제 암호 비교의 `assert.notEqual(...secrets)`는 향후 실패할 때 값이 assertion 출력에 포함될 수 있어 boolean `assert.ok(secrets[0] !== secrets[1], 'Passwords must differ; values hidden')`로 바꿨다. 검증 조건은 동일하며 통과한 검사를 다시 실행하지 않았다. 최종 도구 SHA-256 `4e244c33ccf43f2040dab3e10c2f273bbc806a48b8b55d2a054ea4de71961fd7`.

## 결함·중단·추가 승인

QA 도구 경로 오류 1건은 위 2회차로 해결했다. 제품 실행 결함/환경 차단 없음, 4회차 이상 추가 승인 없음. backend·root·QA 공유 누적 상한 초과 없음. 통과한 묶음은 종료했다.

미검증: 원격 엔진/불명 Docker 자원에 대한 거절은 실제 원격/타 자원을 만들어 실행하지 않고 코드·합성 환경 검증으로 확인했다. Git 추적·호스트 애플리케이션 SQL·IntelliJ·API/웹·Prisma·앱 최소권한 계정·OAuth/Slack은 이번 결과에 포함하지 않는다. F02 착수 없음.
