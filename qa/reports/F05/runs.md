# F05 회원·권한·최초 운영자 독립 QA

- 승인: PLAN-006 v1.0, 2026-11-17 KST 사용자 “PLAN-006 v1.0 F05 승인합니다.”
- 담당·단독 작성자: `/root/qa_f05`. 역할별 모델 배정은 오케스트레이터 생성 기록을 원본으로 한다. 쓰기는 `qa/**`만 수행했다.
- 대상: 승인된 F05 작업 트리와 backend의 최종 3회차 성공 빌드. Git commit/push 없음.
- 자동 재시도0, 설치·새 서버·캐시/coverage 생성0. 개발 검증은 인계 결과를 재사용했다. 실제 HTTP 로그인/세션/Guard·OAuth·MFA는 검증 범위 밖이다.
- test DB는 PostgreSQL15433/`space_hub_test`, migrator·app 역할을 구분했다. Docker/loopback 접근은 알려진 sandbox 제약을 고려해 처음부터 권한 요청 후 실행했다. 거절/재실행 없이 모든 QA 프로세스가 최초 실행에 성공했다.

## 재사용한 개발 검증·누적 회차

backend 담당자 `/root/backend_f05`의 인계다. 아래 명령의 cwd는 `/Users/jason/sourceCode/space-hub/backend`다. 정확 실행시각은 소유자가 별도 수집하지 않아 **미기록**이며 임의 추정하지 않았다. 실행일은 2026-11-17 KST다.

| 범위·AC | 누적 회차 | 실제 명령 | 결과·근거 |
| --- | --- | --- | --- |
| 타입·AC06 | 1/3 | `pnpm typecheck` | PASS. QA 재실행 없음 |
| 빌드·AC06 | 1→2→3/3 | `pnpm build` | 1 PASS → 만료 재검사 보강 후 2 FAIL(TS2362/2345, 문자 치환으로 BootstrapError 인자 2곳 훼손) → 두 리터럴 정확 복원 후 3 PASS. 성공 종료, 추가 빌드 실행 금지 |
| 초기 단위·AC01/02/03/05 | 1/3 | `pnpm test:f05` | 7/7 PASS: 이메일/주입·5상태×2역할·Argon2id·회원 트랜잭션/select·자격 no-reset·bootstrap rollback·환경 입력 |
| bootstrap 관련·AC03 | 2/3 | `node scripts/backend.mjs test '--test-name-pattern=F05 bootstrap' dist/tests/f05.test.js tests/f05-settings.test.mjs` | 만료 재검사 보강 후 관련 3/3 PASS. 기존 rollback·환경 입력은 누적2, 신규 준비 후/잠금 대기 만료 경계는 최초1. 다른5개 단위는 재실행하지 않음 |
| migration 생성·AC04 | 1→2/3 | `pnpm db:migrate:create -- f05_members` | 1 sandbox Docker 소켓 접근 실패 → 권한을 받은 2 PASS. 환경 실패도 회차 포함 |
| 생성 클라이언트·AC06 | 1/3 | `pnpm db:generate` | backend 소유자 PASS |
| test 적용·AC04 | 1/3 | `pnpm db:migrate -- test` | PASS |
| test 비밀 준비·AC07 | 1/3 | `pnpm bootstrap:prepare -- test` | PASS, 0600/Git 제외. 값 인계·출력 없음 |
| QA driver 구문 | 1/3 | `node --check scripts/f05-qa-driver.mjs` | backend 소유자 PASS |

## 독립 실제 DB 실행

아래 cwd는 저장소 루트다. 공통 환경 접두사는 `env -u NODE_V8_COVERAGE -u NODE_COMPILE_CACHE -u NODE_OPTIONS NODE_DISABLE_COMPILE_CACHE=1`이다. 모든 driver는 사전 읽기 검토한 test 전용·stdout JSON 도구를 사용했고 출력 redirection만 `qa/reports/F05/`에 수행했다. 표의 UTC는 **증거 파일 최종 갱신 시각**이며 별도 프로세스 시작시각은 수집하지 않았다.

| 범위·AC | 회차 | 명령 | 증거 갱신 UTC·결과 |
| --- | --- | --- | --- |
| 최초 상태·표식·AC03/04 | 1/3 | `node backend/scripts/f05-qa-driver.mjs snapshot test` | 08:27:23Z, exit0 [snapshot](snapshot.json). 회원/자격/이력0, singleton1, 미초기화, F01/F02 보존 |
| DB 원자성·기존 회원 거절·AC03 | 1/3 | `node backend/scripts/f05-qa-driver.mjs rollback test` | 08:27:39Z, exit0 [rollback](rollback.json). 전체 생성 후 rollback·이력 CHECK 실패 rollback·기존 회원 거절, 모두 영속 변경0 |
| 앱/Prisma/DB 경계·AC01/02/04 | 1/3 | `node backend/scripts/f05-qa-driver.mjs members test` | 08:27:43Z, exit0 [members](members.json). 아래 경계 전부 통과, 합성 쓰기 rollback |
| 최초 초기화 동시성·AC03 | 1/3 | `node backend/scripts/f05-qa-driver.mjs race test` | 08:27:58Z, exit0 [race](race.json). 동시2건 중 CREATED1·BOOTSTRAP_COMPLETE1, 회원/자격/이력 각각1, 완료 표식 유지 |
| 저장 자격·영속 차단·AC02/03 | 1/3 | `node backend/scripts/f05-qa-driver.mjs postconditions test` | 08:28:01Z, exit0 [postconditions](postconditions.json). 단일 ACTIVE/SUPER_ADMIN·고정 사유/null actor·정답/오답 비밀번호·반복 거절·관리자 정지/역할변경 후 거절. 상태 변경 rollback |

날짜는 모두 2026-11-17 UTC다. `race`는 최초 한 번만 수행했고 계정·완료 표식을 지우지 않았다. 성공 후 `rollback/race`를 다시 실행하지 않았다. F06에서 사용할 test 초기 운영자를 그대로 남겼다.

`members` 세부 결과: app의 BootstrapState SELECT/UPDATE·migration 메타데이터·public F01 표식 SELECT 거절, 이력 payload SELECT/UPDATE/DELETE 거절. DB 기본 PENDING/MEMBER·정규화 중복 UNIQUE·대소문자 canonical CHECK 통과. 실제 Prisma 서비스에서 회원과 생성 이력 원자적 생성·credential round trip·공개 select 비밀 제외·중복 오류 고정 문자열화를 확인했다. 이력 id SELECT는 Prisma RETURNING에 필요한 좁은 권한으로 허용된다.

## 독립 보안 경계·코드 검토

명령: 공통 환경 접두사 뒤 `node --test qa/tests/security/f05-boundaries.test.mjs > qa/reports/F05/boundaries.tap`.

- 최초1회 exit0, **4/4 PASS**, skip0/retry0. 증거 갱신 2026-11-17T08:29:25Z: [실행 결과](boundaries.tap), [검사 코드](../../tests/security/f05-boundaries.test.mjs).
- 기존 개발 단위와 별도의 추가 입력: credential/constructor/JSON `__proto__` 주입·CRLF/NUL 이메일·제어문자 부서가 저장소 접근 전 거절됨. local-part64/65자 경계 확인.
- 비정규 base64 trailing-bit alias·padding/개행 PHC·UTF-8 1024byte 초과·객체 비밀번호를 false로 거절. 알고리즘/비용 allowlist·KDF 전 길이/형식 검사·timingSafeEqual은 코드 검토와 개발 검사로 연결했다.
- QA 소유 합성 파일만 이용해 0600 로더 성공·0644와 symlink 거절. 테스트 후 fixture 디렉터리 잔존0.
- CLI 6개 잘못된 명령/대상/추가 경로 조합에서 exit1·stdout 비어 있음·stderr 고정 JSON만 확인. 입력 sentinel·PHC 미반사. 실제 test 비밀 파일은 값 없이 mode0600 stat와 `git check-ignore backend/.env.bootstrap.test`로 확인했다.

추가 보안 입력은 이미 성공한 단위 묶음의 재실행이 아니며 관련 기본 단위 결과를 재사용한다. 같은 결함 수정/검증 반복은 없었다. 보수적으로 회원 입력/해시 보안 범주 전체를 합쳐도 개발1+독립 추가1=2회다.

코드 검토 결과: 초기 상태/역할 고정, 회원·이력 트랜잭션, credential create-only, 공개 필드 allowlist, 초기화 행 잠금+users 잠금, 마지막 잠금 후 만료 재검사, 단일 완료 행/FK·영속 차단이 승인 설계와 맞았다. 신규 HTTP endpoint/reset 옵션·추가 OAuth 연동은 없다. 초기 비밀과 migration 자격은 런타임 앱 loader에 포함되지 않는다. `.dockerignore`는 실제 env 변형을 제외하며 bootstrap example은 placeholder만 포함한다.

## 파일 경계·판정·남은 작업

- [backend 전후 SHA-256 비교](write-boundary.json): 변경대상 소스/설정/문서28개 변경0. [기준 manifest](backend-manifest-before.json). 비밀 파일 본문·node_modules·기존 로그·사용량 원본은 수집하지 않았다.
- QA 생성물: 본 보고서, 위 JSON/TAP 증거, 보안 검사 코드. backend 소스/설정/비밀·루트 파일 쓰기0. 새 서비스/설치0, Git stage/commit/push0.
- **독립 QA 통과**, 차단 결함·추가 승인 필요 없음. F05-AC01/02/03/05/06의 해당 범위와 AC04의 test 측·AC07의 test 비밀/인계 문서 검증 통과.
- dev 후속은 아래 backend 소유자의 실제 실행 인계로 확인했다. test 결과를 dev 완료 근거로 대신하지 않았다.
- F06 로그인/세션·실제 HTTP 권한·이메일 검증·MFA/복구·보존/파기·OAuth/Slack은 이번 기능 완료로 간주하지 않는다. 로컬 사용량은 오케스트레이터가 단독 수집·분석하며 QA는 별도 수집하지 않았다.

QA에서 신규 결함이나 실패 재시도는 없었다. 개발 build 문자 치환 실패의 검증된 원인·복원 근거는 오케스트레이터가 공통 개선 기록에 반영한다. 통과한 검사를 반복하지 않았고 측정하지 않은 토큰 절감 수치를 주장하지 않는다.

## dev 후속 실제 실행 인계

작성자 `/root/backend_f05`가 QA PASS 이후 수행했다. cwd는 `backend`이고 각 명령 **최초1회 PASS**다. 개별 명령 시작/종료시각은 별도 미수집이다. 후속 최소 stdout 결과의 최종 검증시각은 `2026-11-17T08:31:10.593Z`다. QA는 성공한 명령을 재실행하지 않았다.

| 범위·AC | 회차 | 명령 | 결과 |
| --- | --- | --- | --- |
| dev 적용·AC04 | 1/3 | `pnpm db:migrate -- dev` | PASS, F01 보존 |
| dev 비밀 준비·AC07 | 1/3 | `pnpm bootstrap:prepare -- dev` | PASS, 0600·값 비출력 |
| dev 최초 초기화·AC03/04 | 1/3 | `pnpm bootstrap:admin -- dev` | PASS, `INITIAL_ADMIN_CREATED`, 최초 한 번만 실행 |
| dev/test 최종 읽기 검증·AC02/04/07 | 1/3 | `node --input-type=module`의 소유자 읽기 전용 heredoc | `F05_DEV_VERIFIED`, 아래 boolean 전부 true |

소유자의 최종 결과: dev/test 이메일·비밀번호 서로 다름, 두 비밀 파일0600/Git 제외/비추적, Docker 이미지 env 제외 규칙, dev F01/F02 표식 보존, dev 회원/자격/이력1/1/1 및 ACTIVE/SUPER_ADMIN·완료 표식, 저장 자격 실제 검증, app의 BootstrapState/migration 메타데이터 접근 거절. 비밀·PHC·계정 값은 출력/인계하지 않았다. 사용자 프로세스 조작·reset·삭제·반복 bootstrap은 없다.

**F05의 실제 dev/test 기반·독립 QA 검증 통과.** AC07의 전체 기능 사용량 집계·공통 문서/체크리스트 최종 반영은 오케스트레이터의 마무리 범위다. Git commit/push는 수행하지 않았으며 원격 전송은 별도 사용자 승인이 필요하다.
