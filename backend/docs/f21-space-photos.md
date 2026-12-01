# F21 backend 구현·검증 인계

기준: [PLAN-029 v1.0](../../docs/plans/PLAN-029-F21-space-photos.md), [고정 API 계약](../../docs/contracts/F21-space-photos-api.md). 작성자 `backend_f21_plan_review` / GPT-6.1 Sol high. v1.0 build3 동결 뒤 승인된 v1.1 보완을 완료했고, **2026-11-30 build4·이미지 영향2차·추가 승인 journal5 PASS로 제품 소스/dist를 재동결**했다. journal4의 실패와 §12 승인·해소는 아래에 모두 보존한다. frontend·독립 QA·사용자 IntelliJ 수용은 다음 단계다. Git stage/commit/push는 수행하지 않았다.

## 구현 결과

운영자 MFA/fresh/Origin/CSRF와 ACTIVE 부모 gate를 multipart 파싱 전에 검사한다. 파일1개/5,000,000바이트·전체6,000,000바이트·20MP·parts2·필드64바이트·요청30초·처리5초·슬롯2를 설정했다. JPEG/PNG/WebP를 실제 decode하고 방향을 정규화해 최대2048·확대 없이 WebP quality80으로 재인코딩한다. 원본 이름·EXIF·저장 키/암호 정보는 DTO/로그에 넣지 않는다.

사진의 정확 DTO·목록/내용/등록/순서/삭제와 기존 공간 version·`UPDATED ['photos']` 이력을 연결했다. private `photoSet`과 실제 관계를 지연 제약으로 맞추고 순서 UNIQUE도 지연 검사한다. no-op은 version/이력0이다. 새 migration만 추가했으며 기존 migration/reset/db push는 사용하지 않았다.

AES-256-GCM 파일은0700 root/0600 파일로 환경별 분리한다. 키·target·객체 UUID를 AAD로 묶고 전체 태그 검증 후에만 평문 buffer를 반환한다. 임시 파일을 배타 생성하고, 확정 경로는 덮어쓰기 가능한 rename 대신 배타 hard-link publication→임시 링크 제거로 발행한다. 중간 실패의 동일 inode 링크쌍도 소유 객체 안에서만 처리한다.

STAGED→ATTACHED/DELETE_PENDING/DELETE_FAILED journal은 부모 삭제에 cascade되지 않는다. 사진 삭제 trigger가 정리를 예약한다. worker는 같은 journal row lock·SKIP LOCKED를 사용하고 객체별 최초 포함5회 후 중단한다. 삭제 preview impact는9필드로 확장했고 안정적인 사진 manifest가 삭제/activation의 정확 snapshot을 stale로 만든다. journal 운영 상태는 snapshot에 포함하지 않는다.

## 검증·누적 회차

상세 원본은 Git 제외 [verification.json](../.cache/F21/verification.json), build4 소스/dist29파일·영향 테스트3파일 fingerprint는 [source-freeze.json](../.cache/F21/source-freeze.json)이다. 새 실행의 실제 시작/종료 ISO시각·cwd·명령·결과가 기록되어 있다. 초기 설치/첫 build 등 과거 정확 시각은 미수집 한계로 남겼으며 추정하지 않았다. QA가 같은 누적 회차를 `qa/reports/F21/runs.md`에 통합한다.

| 범위 | 명령·결과 |
| --- | --- |
| 설치 | backend 전용 `pnpm add --save-exact sharp@0.35.5 ... --fetch-retries 0`: sandbox DNS 실패1→네트워크 권한 재실행2 PASS |
| 생성/빌드 | `node scripts/db.mjs generate test` PASS. `pnpm build`1·2·3 PASS.2는 stage503 정규화,3은 batch DB실패 중단 보완을 반영 |
| 설정/이미지·암호화 | `node scripts/backend.mjs test tests/f21-image.test.mjs`1회차5/5 PASS. 실제 sharp 변환·EXIF/방향·형식/용량/픽셀·GCM/AAD·설정/disabled DI |
| test DB/권한/보존 |1·2차 연결 거절,3차 잘못된 cwd로 script 미시작. 사용자 추가1회 승인 후 **누적4차 PASS**: capture→deploy→DB6검사(합성rollback)→기존34테이블/role·ACL·허용외 routine/trigger/constraint 보존 |
| API 접근/업로드·동시성 | `node scripts/f21-verify.mjs api`1차 fixture setup 실패/종료 timeout,2차3/3 PASS. 인증전 stage0·WebP/헤더·순서/no-op/이력·동시5장/stale·중지/삭제·9필드impact·parts/파일/청크한도/새 오류 |
| journal/파일/부모 삭제 | `... journal`1차: 기존3개 PASS, IO세션 오류 기대값1개 FAIL. `... journal-session`2차: 해당1개 PASS. 기존 `actorInTransaction`의401/SESSION_INVALID에 기대값만 맞췄고 제품 인증은 변경하지 않음 |
| 영향 worker 보완 | `... journal-worker`누적3차4/4 PASS. 변경 영향 기존3개+새 batch DB불가 유한중단만 검사. 이미 통과한 IO세션/API/image/DB를 반복하지 않음 |
| dev 보존 | 사진 설정/root prepare→capture→deploy→check **1차 PASS**, 기존34테이블/권한·허용외 trigger 보존. dev 합성 업무행·사진 업로드/삭제·probe0 |

journal 항목별 실제 실행 수는 파일/정리·CLI2, writer lease2, 부모/manifest/태그2, IO 현재세션2, 새 DB outage1이다. 새 검사 이름으로 기존 실패 회차를 초기화하지 않았다. 추가 같은 검증은 이 기록과 누적 한도를 먼저 확인한다.

API1은 필수 `guide`가 빠진 fixture 입력과 setup finally 밖 예외가 정적 검토에서 확인됐다. 최초 상세 오류는 미수집이다. 정확 실패 구간·합성 namespace·actor 소유 연결로 확인한6합성계정/3부모를 기록 후 정리했고 원래14개 업무/인증 테이블 해시 보존을 확인했다([복구 기록](../.cache/F21/api1-recovery.json)). 당시 context/rate HMAC IDs는 기록되지 않아 추정 삭제하지 않았다. 그 잔여 transient 해시를 정리 완료로 숨기거나 기존 자료로 바꿔 설명하지 않는다. 후속 fixture는 소유 IDs·안전 stage/status/code를 즉시 기록한다.

최종 `git diff --check -- .`는 신규 Prisma 생성 주석4줄의 trailing whitespace를 보고했다. 수동 제품 코드의 실패는 아니며 생성물 재현성을 위해 임의 편집하지 않았다. 전역 formatter/무관한 정리는 하지 않았다.

## 실행 중인 후속 UI/QA fixture

- API: `http://127.0.0.1:3001`, PID **76826**, exec session **95849**. 명령은 backend cwd의 `node scripts/f21-ui-fixture.mjs serve test`다. 시작 도구 내부에서 `/api/health/ready`를1회 확인했다.
- 실제 PostgreSQL test15433·실제 파일/암호화·합성 관리자/회원·gallery2장과 empty 공간을 사용한다. 전 기능 완료/실제 dev 자료 검증과 구분한다.
- 비공개 합성 자격정보/fixture IDs: `backend/.cache/F21/ui-fixture-9ea3ddd3-d2c3-4274-bca6-4efa3fcdb562.json`.
- 합성 입력 이미지 디렉터리: `backend/.cache/F21/ui-images-9ea3ddd3-d2c3-4274-bca6-4efa3fcdb562`.
- 위 JSON은 `cat`/모델 출력하지 않는다. 후속 테스트 코드가 로컬로 읽어 필요한 입력만 사용하고 비밀번호/TOTP seed·코드·쿠키를 로그/스크린샷에 넣지 않는다. 실제 서비스 키는 이 파일에 없다.
- **정확 허용 browser Origin은 `http://127.0.0.1:5174`다.** 일반 읽기/로그인에 필요한 기존 규약도 유지한다.5175에서3001로 직접 보내는 쓰기는 Origin guard가 거절한다.5175 화면의 브라우저 대역 검증과 실제 API 검증을 구분한다. 제품 Origin guard 완화·브라우저 헤더 우회를 구현하지 않았다. 기존 proxy가 동일 Origin을 어떻게 전달하는지는 frontend 소유자가 실제 설정을 판정한다.
- fixture가 만든 namespace/IDs만 사용한다. 서비스 종료는 backend 소유자에게 요청한다. 소유 PID에 SIGTERM을 보내면 자체 handler가 fixture 부모/계정/사진·journal과 소유 비공개 자격정보·합성 입력 파일을 정리하고 기존 baseline을 비교한다. 다른 프로세스/사용자 포트는 종료하지 않는다.

현재 test root의 암호화2파일은 위 실행 중인 gallery 소유다. dev root는0파일이다. 역할 전용 env/root는 Git/Docker 제외를 확인했고0600/0700이다. 기존 소유 test/dev DB는 종료 상태에서 기존 `up --no-recreate`로 시작해 각 healthy·정확15433/15432·원래 볼륨을 별도 조회 후 판정했다. 사용자3100/9229·5173과 타 프로젝트3000/5174 프로세스는 조작하지 않았다.

## 설정·정리·복구 명령

아래는 `backend` cwd다. 기존 설정을 덮거나 실제 키를 출력하지 않는다.

```sh
node scripts/photo-prepare.mjs test
node scripts/photo-prepare.mjs dev
node scripts/photo-cleanup.mjs status test
node scripts/photo-cleanup.mjs run test
node scripts/photo-cleanup.mjs retry-failed test --confirm
```

실제 main/start/watch/debug는 별도 사진 설정을 필수 로딩한다. 합성 AppModule의 optional 기본값만 filesystem/worker 없는 disabled이며 사진 경로는503이다. 실제 main에 disabled fallback은 없다. test/dev 키를 서로 및 다른 auth/MFA/Google 키와 분리했다.

객체별 파일 정리는 즉시/10초/60초/5분/30분의 최초 포함5회 뒤 DELETE_FAILED로 남는다. CLI `retry-failed --confirm`은 운영자가 그 실패 작업의 새로운 유한 처리 묶음을 명시적으로 시작하는 절차다. 무한 자동 재시도가 아니다.

별도로 DB transaction/정리 기반 전체 불가가 **연속5회**이면 해당 프로세스의 자동 worker를 멈추고 terminal 안전 로그를1회 남긴다. 이 수치는 객체별5회와 별개다. DB 복구 후 `status`로 상태를 확인하고 새 CLI 프로세스의 `run`/명시 `retry-failed`로 수동 정리를 수행할 수 있다. 자동 worker 및 해당 프로세스에서 차단된 사진 기능 재개는 사용자가 API 프로세스를 다시 시작해야 한다. 앱이 실패 상태를 성공으로 자동 초기화하지 않는다.

향후 개발계 Docker는 비공개 root와 환경 전용 영속 볼륨을 연결하고 키를 이미지/프론트엔드에 넣지 않는다. 이번에 전체 배포/볼륨 생성/공개 바인딩은 하지 않았다. 복원 시 DB·암호화 파일·해당 keyId의 키가 함께 필요하며 키 분실을 새 키 생성으로 숨기지 않는다. 보존·백업/복원 후 재삭제 기간은 기존 미정 정책을 유지한다.

## 미검증·독립 QA 인계

frontend/브라우저 DOM·blob 수명·파일 선택/취소·Light/Dark/360/1440, 독립 QA와 사용자 IntelliJ 수용은 미완료다. Node/HTTP 실제 검사와 브라우저 대역/스크린샷을 혼동하지 않는다. 실제 normal main의 추가 live start는 반복하지 않았고 엄격 설정 로딩 경로의 build/설정 검증과 explicit-config fixture 실행으로 구분한다.

v1.1에서 metadata 포함5초·29초 수신 후30초 종료의 슬롯/입력 소유권은 제어 시계·지연 Promise 대역으로 검사했고, 파일 I/O가 실제 Prisma5초 transaction 만료를 넘는 경계·늦은 생성 후 crash/restart 회수는 실FS/DB 검사로 확인했다. 실제29초 네트워크 수신·native 연산의 즉시 강제 종료를 검증한 것으로 주장하지 않는다. 실제 dev 사진·외부 저장소·전체 배포·실백업/키 교체는 수행하지 않았다.


## 2026-11-30 승인 v1.1 보완·journal4 실패 이력

이 절은 journal4 직후 기록이다. 아래 §12의 추가 승인 journal5로 해소했으며 실패 회차를 삭제하지 않는다.

[PLAN-029 §11](../../docs/plans/PLAN-029-F21-space-photos.md#11-v11--지연-io시간-초과-보완안과-추가-검증-요청) 사용자 승인에 따라 실제 callback finally의 cipher/파일 수명, HTTP와 서비스 작업의 슬롯/입력 소유권 분리, metadata 포함5초 기한, 최대10항목의 점진 orphan scan을 추가했다. 새 의존성·schema/migration·dev DB 변경은 없다. native/FS 강제 종료를 보장하지 않는다.

- `node scripts/f21-verify.mjs v11-build`: **누적4차 PASS**.
- `node scripts/f21-verify.mjs v11-image`: **영향2차 2/2 PASS**. 제어된 Date/timer와 지연 Promise 대역으로 metadata 기한,29초 수신 후30초 HTTP 종료 시 실제 작업 슬롯2·입력/출력 buffer 유지, 실제 서비스 Promise 정착 뒤 반환·attach0을 검사했다. 실제29초 네트워크 수신이나 native 강제 종료를 검증한 것으로 표시하지 않는다.
- `node scripts/f21-verify.mjs v11-journal`: **누적4차 FAIL**, 첫 child 이벤트의15초 제한에 도달했다. 승인 추가1회를 소진했으므로 관련 수정·재실행을 중단했다. 실제 시각·명령·원문 없는 오류는 기존 verification에 이어 기록했다.

journal4는 첫 `open-clean`용 합성 journal/child까지만 실행됐고, `open-crash`, `write-delay`, 제한 orphan 순회·연결 파일/다른 root 보존 부분은 미실행이다. 최초 대기 이벤트명은 artifact에 기록되지 않아 실제 최초 누락 이벤트를 확정하지 않는다.

읽기 분석에서 설치 Prisma7.10.1의 `node_modules/@prisma/client/runtime/client.mjs` `_transactionWithCallback`은 callback을 await한 뒤 commit/rollback하는 것을 확인했다. child의 `DB_TX_FAILED`는 바깥 `$transaction.catch`에서만 발생하는데, 부모는 이 이벤트를 기다린 다음에만 callback을 release하도록 작성했다. 따라서 그 fixture의 이벤트 순서는 순환 대기 가정을 포함한다. 이는 제품의 late I/O 복구 성공 증거가 아니며 journal 실패를 통과로 바꾸지 않는다.

최소 추가안은 **제품 소스/추가 build 변경 없이** 테스트·child에서 안전 이벤트명/시각을 즉시 기록하고, OPEN/WRITE_WAITING→실제 DB5초 만료/동일 journal lock 해제·worker 정리 관측→release→expired tx probe P2028과 늦은 FS 결과를 확인하는 순서로 고치는 것이다. 이어서 아직 실행하지 못한 crash/restart/orphan/보호 파일 경계를 같은1회 논리 검사로 진행할 수 있다. 예상25~40초이며 같은 journal **추가5차 명시 승인 전에는 수정·실행하지 않는다**. 무근거 timeout 연장이나 기존 PASS 전체 반복은 제안하지 않는다.

정리: 기존 API PID75831은 fresh PID/cwd 회수 후 별도 SIGTERM으로 자체 종료했다.3001은 비점유다. 실패 fixture artifact `fixture-d00d0e6f-a14c-4adc-9b2b-7dfdd8982e88.json`은 `created→closed-preserved`를 기록했다. 실패 실행의 기록된 단일 소유ID만 읽어 journal0·사진0·tmp/enc 부재를 확인했다. 다른 프로세스/IntelliJ/dev DB는 조작하지 않았다. 새3001 fixture를 아직 재기동하지 않았고 frontend 안정화 인계도 대기다. 위 v1.0의 실행 중 서비스 안내는 당시 이력이다.


## 2026-11-30 §12 추가 승인 journal5 PASS·최종 인계

사용자의 [PLAN-029 §12 승인](../../docs/plans/PLAN-029-F21-space-photos.md#12-journal-5회차--진단대기-순서-수정-승인-요청) 후 테스트/child의 순서·진단만 수정했다. 제품 소스/빌드/설정/이미지 scope/기존 PASS 묶음과 dev DB는 변경·반복하지 않았다.

절대 backend cwd·test DB healthy15433·소유 포트 부재를 먼저 회수하고 별도 호출에서 journal 누적5차1회를 실행했다. 실제 실행은19.6초이며 **1/1 논리 시나리오 PASS**했다. 처음 journal4에서 수행하지 못한 하위 범위를 모두 포함한다.

- 세 모드(`open-clean`, `open-crash`, `write-delay`)에서 child가 같은 journal row를 잡은 상태의55P03 NOWAIT를 먼저 확인했다. 실제 production transaction5초가 지난 뒤 worker가 그 journal을 획득/정리한 것을 확인하고 child를 release했다. release 뒤 expired transaction probe의 P2028을 세 번 확인했다. 조기 outer Promise.catch 발생을 전제로 삼지 않았다.
- 늦은 실제 open 뒤 callback finally가 미연결 파일을 제거했다. 늦게 생성한 직후 child를 exit74로 종료해 finally가 실행되지 않은 파일은 새 worker의 orphan scan으로 회수했다.
- 실제 write가 지연된 동안 cipher buffer가 보존되고 실제 작업 정착 뒤 정리되는 것을 확인했다.
- 12개 무참조 후보를 주기당 최대10항목의 점진 순회로 회수했다. 연결된 사진·STAGED journal 파일·잘못된 mode/알 수 없는 이름·symlink 및 다른 root의 소유 sentinel은 보존했다.
- 전체 fixture는 `OWN_FIXTURE_CLOSED_PRESERVED`로 정리됐다. 안전한 이벤트36개의 이름/시각·정상 P2028/55P03·boolean 결과는 Git 제외 `journal5-events-*.jsonl`과 기존 verification에 남겼다. 원문 파일/키·계정 값은 기록하지 않았다.

현재 build4·이미지2·journal5가 승인 범위의 최종 결과다. source-freeze.json은 제품 소스/dist29개와 영향 테스트3개를 다시 fingerprint했다. 추가 build5·journal6 또는 같은 검증 전체 반복을 허가한 것은 아니다. 독립 QA는 이 실행 증거와 항목별 누적을 이어 사용한다.

후속 fixture는 새 PID76826 / exec95849로3001에서 실행 중이며 위 현재 서비스 절의 새 비공개 JSON/이미지 디렉터리를 사용한다. `/api/health/ready`는 준비 도구 내부에서1회 확인했다. test15433의 소유 합성 계정/공간/암호화 사진2개만 준비했고 dev 사진·업무 행은 조작하지 않았다. Origin5174를 유지하므로5175에서 직접 보내는 쓰기를 제품 검증 PASS로 표시하지 않는다. 종료는 소유 PID/cwd를 다시 회수한 뒤 SIGTERM 자체 정리 절차로 수행한다.
