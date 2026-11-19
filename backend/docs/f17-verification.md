# F17 backend 개발 검증 인계

작성자 `/root/backend_f06` · GPT-6.1 Sol/high · 승인 PLAN-009 v1.0 F17 · 2026-11-18 KST. backend/** 단독 작성자이며 root가 사용량을 별도 관리한다. 원본 독립 판정/누적 회차는 QA가 작성하는 `qa/reports/F17/runs.md`다.

## 설계·변경

TOTP/GCM·키 설정/prepare·MFA 모델5개/Session 확장·새 migration·AuthState/Guard·MFA10개 API·offline Tool·선택 단위/HTTP·합성 fixture/driver·문서를 구현했다. 기존 migration/F05 표식/계정/비밀을 수정하지 않았다. auth 회원/세션은 User 우선 잠금을 유지하고 MFA row를 Session보다 먼저 잠근다. factorVersion과 recoveryGeneration은 별도다. Cookie는 commit 후 발급하며 절대8시간은 회전으로 늘리지 않는다.

root 검토 반영: Admin/Fresh 기본은 보호활동 touch=true, GET security만 ReadonlyAdminMfaGuard touch=false로 분리했다. status도 readonly다. 이미 valid MFA인 세션은 verify로 freshness를 갱신하지 못하고409 MFA_STATE_CONFLICT를 받는다. password+새 OTP reauth로만 갱신한다. root가 승인 의도를 명확히 한 최소 보완이며 계약에 반영한다.

## 실제 명령·범위·누적 회차

cwd는 backend이며 자동retry0. 편집 성공 확인 뒤 검증을 별도 호출했다. F06/F07 전체 성공 검사는 다시 실행하지 않았다. build는 tsc 타입 검사를 포함하므로 별도 typecheck를 반복하지 않았다.

| 범위 | 누적 회차 | 실제 명령/결과 |
| --- | --- | --- |
| 승인 패키지 준비 | 1/3 | 공식 registry `pnpm view` 정확버전/engines/integrity/dependencies 확인→`pnpm add --save-exact --ignore-scripts otplib@13.5.0 qrcode@1.5.4` 및 `pnpm add --save-dev --save-exact --ignore-scripts @types/qrcode@1.5.2` PASS. +33/+1 패키지·새 설치 scripts0 |
| Prisma client 생성 | 1/3 | `node scripts/db.mjs generate dev` PASS. DB 변경 없음 |
| F17 통합 build | 1/3 | `node scripts/backend.mjs build` PASS. MFA/Guard/AuthState/controller/model/test 전체 타입 포함 |
| F17 선택 단위·HTTP·설정 | 1/3 | `node scripts/backend.mjs test dist/tests/f17.test.js tests/f17-settings.test.mjs` **PASS5/5**: RFC6238 SHA1 공개6벡터/선행0·±1step·재사용·GCM/AAD/target/tag/key/nonce·recovery HMAC세대·AuthState/Guard5분/미래·readonly·HTTP고정오류/no-store·키 설정 |
| test MFA 키 준비 | 1/3 | `node scripts/mfa-prepare.mjs test` PASS, 신규0600·값 비출력 |
| test migration·보존·최소권한 | 1/3 | `node scripts/f17-migration-check.mjs test` **PASS 2026-11-18T08:13:26.538Z**. 기존 F05/F06/F07 데이터/세션/grants/F01/F02 전후 동일. bootstrap/metadata/DDL 차단, offline SELECT/usedAt만 UPDATE·다른 모든 열/생성삭제 거절, audit append/id만 읽기 PASS |
| 실제 HTTP 통합 smoke | 1/3 | `node scripts/f17-qa-driver.mjs smoke test` FAIL initial fixture.create. HTTP 로그0. 합성User INSERT6개 컬럼에VALUES5개로 updatedAt now() 누락한 fixture 결함 |
| 실제 HTTP 통합 smoke | 2/3 | 동일 명령, fixture의 now()만 추가한 뒤 **PASS**. 제품 API 수정0. 등록/보안Guard·코드세대·등록취소 기존기기 유지·코드복구/제한/재등록·재로그인 추가인증·세션절대기한·offline prepare/approve/grant·동일OTP2동시 정확1성공·기존baseline/cleanup |
| F17 통합 build | 2/3 | GCM의 canonical base64url 검사 보완 후 build PASS. Node decoder가 비문자 suffix를 무시하는 모호성을 막음 |
| GCM 변경 영향 | 2/3 | `node scripts/backend.mjs test --test-name-pattern='GCM binds' dist/tests/f17.test.js` PASS1/1. nonce/tag/ciphertext 비문자 suffix 변조 추가. 나머지 성공 단위 묶음은 반복하지 않음 |
| F17 통합 build | **3/3** | verify 초기승격 한정 보완 후 build PASS. 기본 추가 한도 소진. 후속 새 build가 필요하면 root에 먼저 보고 |
| verify/reauth 영향 단위 | 신규1회 | `node scripts/backend.mjs test --test-name-pattern='verify cannot refresh' dist/tests/f17.test.js` PASS1/1. fresh/stale 기존 proof 차단·실패예약/감사·Cookie 미발급 모의 |
| 실제 HTTP 영향 regression | 보수 통합 **3/3** | `node scripts/f17-qa-driver.mjs reauth test` **PASS**. 새 합성 등록 후 기존MFA verify409→같은 미소비 새OTP+password reauth200·MFA/security·원래절대기한 보존·cleanup. 기존 전체 smoke는 반복하지 않음 |
| 추가 test helper/CLI 정리 syntax | 각1회 | `node --check scripts/f17-qa-fixture.mjs`, `node --check scripts/offline-mfa.mjs` PASS. own-user fault/만료 helper 추가, offline 키 검증을 DB 연결보다 먼저 해 실패 시 connection 유출 방지. 직접 mjs 수정으로 추가 build 없음 |
| 최종 문서/비밀/로그/공백 읽기 | 각1회 | local link 누락0·code fence 균형, test MFA키0600/Git제외/비추적/Docker제외·purpose/auth분리·실제로그비밀부재/fixed schema PASS. `git diff --check -- backend` PASS. 기존 tracked Prisma 주석 공백만 내용 불변 정리했고 Git stage/추적정책 변경0 |

실제 HTTP 범위는 실패한 최초 fixture 실행도 포함해 보수적으로3회로 기록했다. root/QA는 같은 성공 시나리오를 이유 없이 반복하지 않고 추가 경계/독립 시나리오를 검증한다. 같은 미해결 문제를 새 이름으로 분리하지 않는다.

첫 fixture 실패는 transaction rollback/close로 정리됐고 HTTP나 기존 계정/표식 변경이 없었다. source의 INSERT 컬럼/VALUES 개수 불일치를 확인해 now()를 한 곳에 추가했고2회에 통과했다. 실패를 상세 확정할 수 있도록 driver에 고정 단계/숫자 status/허용5자 SQLSTATE만 추가했다. credential/seed/OTP/코드/grant/DB 원문 예외는 출력하지 않았다. 예방: fixture SQL의 컬럼/VALUES 수를 실행 전 대조하고 실패 단계·허용 오류종류를 비밀과 분리해 기록한다.

모의와 실제: 암호/AAD·시간 경계·Guard/실패감사 예약은 단위/모의 증거, test DB/HTTP는 정상 등록·회전·복구·offline 승인·권한·단일OTP 소비/기존 보존의 실제 증거다. 실제 DB outage·감사저장 fault·개인 인증 앱·공개 TLS/KMS/운영 키 회전은 실행하지 않았다. 추가 fault/만료 helper는 syntax만 확인했으며 해당 실제 동작은 독립 QA의 첫 시나리오로 검증한다.

## 서비스·예산·소유권

최종 QA API **127.0.0.1:3001, PID42828, exec세션19371 → QA 종료 뒤 2026-11-18T08:44:49.365Z 정리 완료**, cwd `/Users/jason/sourceCode/space-hub/backend`, 명령 `node scripts/backend.mjs start test`, 로그 `backend/.cache/f17/api-test.log`. 최초 PID39174/exec72642→canonical 검사 build2 반영 PID41820/exec3220→최종 build3 반영 PID42828로 소유 확인한 QA 프로세스만 재시작했다. 기존 로그는 append 보존했다. 최종 실제 영향 regression으로 준비를 확인했다. 시작/종료는 backend가 수행했고 사용자3000/5173/9229는 조작하지 않았다.

최종 regression 후 MFA IP19/100·남은81, resetAt **2026-11-18T08:30:00.000Z / KST17:30**. mfa-account는 소유 합성 회원을 정리했으며 신규 QA 소유 회원은 자신의 예산을 `budget(user)`로 조회한다. 성공 시 계정만 초기화하고 IP는 유지된다. login/signup과 목적이 다르며 전체 카운터를 삭제하지 않았다.

합성계정·factor/enrollment/code/offline request/security event/session/credential/member event와 자체0600 요청파일을 소유 ID로 cleanup했다. 실제 F05 초기 운영자/표식/비밀과 다른 기존 계정·세션은 baseline 그대로다. 실제 dev prepare/approve/reset/기기등록0, Git stage/commit/push0, 별도 사용량 수집0.

## 후속

이후 frontend/독립 자동 QA PASS·미해결 제품 결함0을 root에게 인계받았고 아래 dev 후속을 완료했다. 본인 인증 앱으로 실제 최초 운영자 등록/로그인 재검증/복구 코드 보관은 사용자가 IntelliJ에서 직접 한다. 실제 dev 운영자 MFA 초기화는 이 승인 범위가 아니며 에이전트가 수행하지 않는다. 자세한 CLI/fixture/수동 확인은 [실행 안내](f17-mfa.md)를 따른다.

공식 패키지/API 참고: [otplib releases](https://github.com/yeojz/otplib/releases), [node-qrcode](https://github.com/soldair/node-qrcode), [RFC6238](https://www.rfc-editor.org/rfc/rfc6238.html). 실제 설치 버전/배포 integrity는 backend package.json/pnpm-lock.yaml을 기준으로 한다.

## QA 요청: 추가 offline 공격 경계 최초 검증

QA는 offline helper의 `.env` 요청파일 간접쓰기가 backend 소유 범위임을 확인해 직접 실행하지 않고 backend에 요청했다. root도 같은 test 합성 소유 범위로 실행을 지시했다. 기존 smoke/reauth 성공 묶음과 build3은 반복하지 않았고 **추가 offline 공격 경계**만 최초1회·자동retry0으로 실행했다. 새로운 실패를 이름만 바꿔 분리한 범위가 아니다.

명령 `node scripts/f17-offline-security-check.mjs test`(cwd backend), **PASS 2026-11-18T08:33:53.904Z**. 자기 합성 운영자4명과 자체 요청파일만 사용했다. QA가 다른 fixture를 중지한 상태에서 실행하고 완료 신호 뒤 QA가 재개하도록 직렬 조율했다.

실제 결과: 미승인 grant401, 다른 회원의 승인 grant401, 중복 approve 거절, `expireOffline` helper 첫 실제 실행 뒤 만료 request 승인 거절, 승인 후 만료 grant 소비401, 준비 후 role MEMBER→SUPER_ADMIN 복원에 따른 authVersion 변경으로 승인 거절, 같은 승인 grant2동시200/401 정확1성공, 사용 grant 재시도401. 기존 runtime 승인 열 권한 검증은 최초 test migration의 실제 결과를 재사용했다.

실행 종료 전 기존 baseline 보존을 확인하고 소유 user/factor/enrollment/code/security event/offline request/session/credential/member event 및 자체0600 요청파일을 모두 정리했다. seed/OTP/코드/grant/키/원문 DB 오류 출력0. 결과10개 boolean 전부 true. 제품 코드/빌드/기존 성공검사 재실행0, 실제 dev 초기화/등록0이다.

새 창 예산은 MFA IP15/100·남은85, resetAt **2026-11-18T08:45:00.000Z / KST17:45**. 카운터를 삭제하지 않았고 QA에 명령/시각/회차/결과/cleanup/예산을 한 번에 전달했다. API PID42828/세션19371은 유지한다. 다른 fault/만료 helper의 실제 검증 상태는 독립 QA 원본을 따른다.

## 최종 독립 QA 성공 뒤 dev 준비·API 종료

root가 독립 자동 QA 최종 PASS/미해결 제품 결함0·모든 범위 종료를 전달한 뒤 승인된 dev 후속만 수행했다. 성공한 build3/실제HTTP 보수3·기존 묶음은 재실행하지 않았다.

| 범위 | 회차 | 실제 명령/결과·시점 |
| --- | --- | --- |
| dev migration·읽기 보존·권한 | 최초1/3 | `node scripts/f17-migration-check.mjs dev` **PASS 2026-11-18T08:44:16.119Z** |
| dev MFA 키 준비 | 최초1/3 | `node scripts/mfa-prepare.mjs dev` PASS 신규 파일 생성·값 비출력 |
| 키/환경/용도/제외 읽기 확인 | 최초1/3 | 안전 Node wrapper **PASS 2026-11-18T08:44:34.990Z**,7개 boolean 전부 true |
| 소유 QA API 종료 | 최초1회 | lsof로 PID42828 cwd/3001 listener 재확인→`kill -TERM 42828`→listener 부재 **PASS 2026-11-18T08:44:49.365Z** |

dev migration 결과: existingDataAndGrantsPreserved/f01f02Preserved 모두 true, runtime bootstrap/metadata/DDL 거절·offline SELECT/usedAt UPDATE만 허용·생성삭제/다른 모든 승인 열 UPDATE 거절·audit append/id SELECT 제한 모두 true. 기존 user/credential/event/bootstrap/session과 legacy grants를 전후 비교했다. **dev rollback 합성 probe·실제 F05 운영자 등록/초기화/복구/offline prepare/approve는 실행하지 않았다.**

키 확인 결과: targetsAndKeyIdsDistinct, allFourMfaKeysDistinct, mfaSeparatedFromAuthDbBootstrap, regular0600, gitIgnored, gitUntracked, dockerExcluded 모두 true. dev/test 각 encryption/recovery 키4개가 서로 다르고 auth/DB/bootstrap secret과도 메모리 비교로 분리됨을 확인했다. 값은 stdout/문서/파일에 복사하지 않았다. runtime의 migration/bootstrap 비밀 열람을 추가한 것이 아니며 이 검사는 backend 소유 설정 준비의 일회성 검증이다.

QA는 마지막 test MFA count101 포화·08:45Z/KST17:45 만료를 인계했고 카운터를 삭제하지 않았다. dev는 별도target/domain이며 추가 로그인/번호 검사를 실행하지 않았다. 사용자3000/9229 프로세스 조작0, 공개 배포/Git stage/commit/push0이다.

사용자 IntelliJ 확인 대기: 직접 dev를 실행/필요 시 재시작→본인 인증 앱 등록·실제TOTP→복구 코드10개 본인 보관→로그아웃/재로그인 추가 인증. 등록에 쓴 동일 번호를 다시 사용하지 않고 다음 새 번호 표시를 기다린다. 실제 dev 복구/오프라인 초기화를 확인용으로 실행할 필요는 없다. 구체 절차는 실행 안내에 반영했다.
