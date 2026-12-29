# F25 backend 검증·인계

기준 PLAN-044 v1.0 / feat/86-f25-single-reservation / base 737b12f.
담당 gpt-6.1-sol high / CODEX_THREAD_ID 01a23f1f-6542-7e53-8e3e-358109c2d4fa.

## 회차 (QA의 단일 runs.md에서 같은 실행을 재집계하지 않음)

| 범위 | 회차 | 명령·결과 |
| --- | --- | --- |
| migration 사전검사 | 1 | `node backend/scripts/f25-db.mjs preflight dev` sandbox Docker gate 실패, DB 변경 없음 |
| migration 사전검사 | 2 | 같은 명령 escalation 후 실행: 기존 충돌0 / btree_gist available=true installed=false / migrator database CREATE=false. 확장 설치 승인 전 중단 |
| Prisma 생성 | 1 | 기존 설치 Prisma7.10.1 `generate`, 비연결 placeholder URL, PASS. DB 연결·변경 없음 |
| typecheck | 1 | `pnpm typecheck` unknown narrowing 오류. never arrow helper를 function 선언으로 바꾸는 최소 수정 필요 |
| typecheck | 2 | 잘못 지정한 backend cwd로 편집 실패 후 원래 검사 실행, 같은 실패. 경로 검증 누락 실수이며 회차 유지 |
| typecheck | 3 | 실제 cwd와 helper 수정·파일 존재를 별도 호출로 확인 후 `pnpm typecheck` PASS. 반복 종료 |
| build | 1 | `pnpm build` PASS |
| build | 2 | F20 테스트 기대값 변경 반영 `pnpm build` PASS |
| F20 단위 | 2 | `node scripts/backend.mjs test dist/tests/f20.test.js` 4/4 PASS, 종료 |
| migration deploy / 사전검사 | 3 | 사용자 확장설치·backend Stop 승인 후 root가 확장설치 완료. `node backend/scripts/f25-db.mjs deploy dev` escalation, conflicts0/installed=true/can_create=false, 이전20개 유지·F25 1개 적용 PASS |
| F25/F24/F22/F20 단위 | 1 | `node scripts/backend.mjs test dist/tests/f25-policy.test.js dist/tests/f24-policy.test.js dist/tests/f22-policy.test.js dist/tests/f20.test.js` 18/19 PASS. F20 고정 impact key 개수15가 새4종 추가 후19와 다름; F25/F24/F22는 PASS |

현재 Node24.22.3 / package engine24.22.2 차이 경고, pnpm10.34.9. 의존성 설치/잠금 변경 없음.

## 도구·경계

- `scripts/f25-db.mjs preflight dev`: Docker 소유·기존 migration checksum 검증 후 READ ONLY로 확장·충돌 검사. 기존 데이터 충돌 또는 확장 권한 불가면 중단.
- `scripts/f25-db.mjs deploy dev`: 같은 사전검사 포함, 43121 포트 idle 확인 후 기존 Prisma migrate deploy. 별도 shadow/test DB 없음. 사용자 Stop·확장 처리 승인 전 실행 금지.
- `scripts/f25-qa-fixture.mjs`의 `createReservationFixture({port:0})`: F22/F24 기존 owned-only synthetic fixture를 재사용. 반환 manifestPath의 baseUrl/roles/owned/targets를 QA가 읽는다. `close()`는 자체 자원·세션만 정리. 생성경로는 소유 space ID에만 허용.
- 원본 예약·차단 trigger는 app 소유 SECURITY DEFINER / search_path=pg_catalog / 모든 테이블 schema 한정 / PUBLIC·runtime EXECUTE 거절. runtime 점유 INSERT/UPDATE/DELETE·원본 예약 UPDATE/DELETE·차단 INSERT는 부여하지 않는다.
- 예약 gate는 기존 actor→MFA rows→session 잠금 뒤 session+key 확인, building→floor→space SHARE→정책 SHARE. 기존 삭제·운영변경 순서와 동일. 운영자 전용 fresh MFA write gate 대신 일반회원 gate에 Origin/CSRF를 명시 적용.
- 제목/설명·참석자 사본은 예약본체·참석자FK에만. 이력/Outbox는 ID·버전·상태만. 시간표 DTO는 변경 없음.
- 삭제 manifest는 참석자/점유/이력/Outbox 행과 version을 포함. 요청결과는 session cascade, 예약FK SET NULL이므로 삭제 impact에서 제외.

## IntelliJ·수동 인계

기존 경로와 브랜치에서 DB migration 적용 확인 뒤 backend/package.json의 `start:dev`, 작업 디렉터리 backend, API43121. frontend/package.json `dev`, frontend 디렉터리,43122. Docker DB→backend→frontend 순서. 비추적 backend 환경파일 유지, 새 외부 키 없음. `/timetable`에서 미래 빈30분 선택→제목입력→예약 확정·카드 반영을 frontend 통합 뒤 확인. 사용자가 만든 예약은 자동 정리하지 않음(F30 취소 미구현). 종료는 각 IntelliJ Run Stop; 공용 DB 임의 중지 없음.

실제 DB migration 적용 완료. 실제 DB/API 검증은 아래2회차 PASS. 단위/실DB/사용자수용을 구분한다.

`node backend/scripts/f25-api-check.mjs`는 실행 준비·syntax 검사 및 아래 실제2회차 PASS. 생성/관련5종/일반회원/CSRF/멱등·동시2건/점유trigger/취소·해제/삭제stale·410·cascade·회원보존/권한을 검증하고 fixture.close로 자체 합성자료만 정리한다.
강제실패는 `fixture.failNextReservationWrite(ownedSpaceId, 'participant'|'outbox')`: 소유공간만 허용하는 in-process Prisma transaction proxy로 실제 runtime 예약·점유 INSERT 뒤 후속 create를 throw하여 실제 tx rollback을 검사한다. DB 권한·trigger·운영 source 변경 없이 주입한다. 별도 migrator SQL rollback 검사는 fixture 소유공간·회원FK로 한정하며 runtime 권한의 증거와 구분한다.

새 Prisma5종 모델은 상위 ignore 때문에 status에서 숨겨진다. root가 커밋할 때 `backend/src/generated/prisma/models/{ReservationParticipant,ReservationChange,OutboxEvent,SpaceOccupancy,ReservationRequest}.ts`를 force-add해야 한다. 기존 schema·generated index·Reservation/SpaceBlock 생성물은 tracked 변경으로 나타난다. root README 갱신 대상(예약 생성/DB 설계)이므로 root에 인계한다.

`git diff --check -- backend` 1회차 Prisma generate 추가 주석 공백을 검출. 생성 browser.ts/client.ts의 주석 줄끝 공백만 정리 후2회차 PASS. 토큰/동작 변경 없음.

## 실제 API/공용 DB 검증

root의 역할경계 재확인에 따라 backend 소유자가 fixture/checker를 실행하고 QA는 이 증거를 재사용한다.

| 회차 | 명령·결과 | 원인·후속 |
| --- | --- | --- |
| 1 | `node backend/scripts/f25-api-check.mjs` escalation, FAIL. 일반회원 생성/5종저장/replay/mismatch/충돌/인접/다른공간 경고 통과 후 auth status 예상403·실제401 | 기존 AuthService는 SUSPENDED를 SESSION_INVALID401로 처리. checker가3역할 모두403으로 가정한 기대값 오류. suspended만 기존 code401로 보완. 최신 owned manifest `cleanupComplete=true`, `ready=false`, 서비스종료 완료 |
| 2 | 같은 명령 escalation, PASS(HTTP 기대27개 + DB/linkage/동시성/trigger/권한/삭제·rollback assertions) | 제품코드 변경0. `F25_API_CHECK_PASS` 뒤 `F25_API_CLEANUP_COMPLETE` 출력, exit0. owned manifest cleanupComplete=true/ready=false 확인. 성공 범위 반복 종료 |

검증된 실제 범위: 일반회원 즉시생성+5종저장, PRIVATE·본인참석자, replay200/본문다름409, 인접허용·겹침409, 다른공간동시간 warning, 기존 인증/미승인·정지·만료·recovery gate, 비활성공간404, strict입력·시간정렬·키/CSRF/Origin, 서로다른 actor 동시예약1건만201, 동일키동시1건+동일ID, 차단→예약충돌·해제후성공, 취소점유제거·활성복귀충돌원본rollback, SQL FK/Outbox CHECK 강제실패0건, runtime API 참석자/Outbox 후속실패tx rollback, 최소권한, 삭제preview새4종·stale409·cascade·재시도410·회원원본보존. 서로다른actor 실제동시2요청은 Promise.all, 요청키동시2요청도 Promise.all. 사용자실제자료는 보존하고 기존 fixture의 전후 users/sessions/credentials/factors/throttles/buildings/floors/spaces counts 동일 검사를 통과했다.

미검증·독립 QA 후보: 정책변경·부모삭제·세션만료/정지 잠금경쟁의 실제 대기후재검사, 예약 대 차단의 동시 INSERT(차단 선삽입/해제 경로는 위 검증됨), 시간표/오류/로그 privacy 점검, cross-midnight/+30일 실DB 경계(순수정책 PASS), frontend 통합 브라우저.

## 독립 QA용 소유 fixture 서버

root 요청으로 `scripts/f25-qa-server.mjs`를 작성. `node --check` PASS, 기동1회차 `node backend/scripts/f25-qa-server.mjs` escalation/TTY, READY. API묶음 재실행 없음. 기존 공용 DB owned 합성자료·동적포트만 사용.

- manifest: `backend/.cache/F22/f22-ac142ed2-615d-4169-97e2-adf995270830/manifest.json` (비추적, cookie/CSRF 원문을 보고서에 복사하지 않음).
- owner exec session: `25804`; QA는 manifest 읽고 `qa/**`에 증거 기록. 역할별 쓰기경계 유지.
- QA 종료 뒤 backend owner가 stdin `close\n` 또는 SIGINT 전달. script는 `fixture.close()`를 기다리고 CLOSED/cleanupComplete 출력, DB기존counts 보존·manifest ready=false/cleanupComplete=true를 확인한다.
- 현재 READY/기동중이며 정리는 QA 완료 후 별도 기록한다. 제품서버43121/다른프로세스·DB·volume은 변경하지 않았다.

### 독립 QA 서버 정리 완료

root가 독립race QA 종료·원복을 통보한 뒤 owner가 session25804에 stdin `close\n` 전달. `F25_QA_SERVER_CLOSED`/cleanupComplete=true 출력 후 프로세스 exit0 확인. 동일 manifest는 ready=false/cleanupComplete=true/roles빈객체이며 closedAt=2026-12-04T06:10:28.570Z. fixture.close의 owned 건물 API cascade 삭제·소유세션/MFA/credential/회원만 삭제·기존8종 counts 전후동일 assert가 모두 통과했다. `lsof -nP -iTCP:64771 -sTCP:LISTEN` 결과없음(exit1)으로 전용리스너 종료 확인. 기존 API/제품검사 재실행0, 별도DB/서비스변경0.

독립 race 상세 증거·회차는 QA 원본을 따른다. 이 owner 단계는 기동·유지·정리만 수행했으며 테스트 중 fixture에 별도추가쓰기하지 않았다. README·IntelliJ 기존설정 변화 없음(프로젝트 제품기능 전체 README는 root 인계 유지).
