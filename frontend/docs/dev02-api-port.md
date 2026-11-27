# DEV02 개발 API3100 frontend 인계

기준: 사용자 ‘승인(3100)’의 [PLAN-025 v1.0](../../docs/plans/PLAN-025-DEV02-development-api-port.md)·[backend 최종 인계](../../backend/docs/dev02-api-port.md). 승인된 F20 frontend와 함께 구현/검사/build해 같은 실행을 중복하지 않았다.

`config/proxy.ts`에서 development/production(현재 로컬 preview) target만 `http://127.0.0.1:3100`으로 변경했다. qa는 API3001/웹5174, 일반 브라우저는5173·상대 `/api`를 유지한다. Origin/Google redirect·쿠키/인증·debug/DB를 변경하지 않았다. 옛3000/다른 host·credentials/path가 있는 proxy는 계속 거절하며 QA에3100을 잘못 넣어도 거절한다. `.env.example`의 공개 예시와 현재 `docs/local-development.md`만 갱신했고 과거 실행 기록의3000은 보존했다.

frontend의 비추적 `.env*`에는 옛3000 API_PROXY_TARGET 수정 대상0개였다. 실제 비밀/기타 값을 출력하거나 덮어쓰지 않았다. 다른 프로젝트3000에 요청/조회/조작하지 않았고 사용자3100/5173/9229 프로세스를 기동/종료하지 않았다.

실제 공동 검사(cwd frontend): `pnpm typecheck` 최초1 PASS, `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 tests/f20-spaces-deletion.test.ts tests/proxy.test.ts` 최초1 PASS(12건 중proxy2), `pnpm build` 최초1 PASS. 각 실행은 [F20 인계](f20-spaces-and-deletion.md)의 같은 실행이며 별도 회차로 중복 집계하지 않는다. proxy 검사는 정상3100/옛3000 거절·잘못된주소·QA3001/production preview 경계를 확인했다. 실제 개발 API로 임의 요청을 추가하지 않았다.

backend 소유자는 read-only harness로3100 bind/health1 PASS 후 종료했고 일반 start:dev의 DB 정리/lifecycle는 실행하지 않았다고 인계했다. 따라서 실제 IntelliJ 전체 기동은 사용자 확인 대기다. 사용자는 backend 기존 start:dev와 frontend dev를 재실행하고, 오래된 API_PORT=3000 수동 override를3100으로 바꾸거나 제거한다. 웹5173의 상대 `/api`를 사용하므로 다른 프로젝트3000/Google 설정은 변경하지 않는다. 에이전트는 사용자 프로세스를 대신 재시작하지 않았다.

QA5174는 기존3001 target으로 본인 Vite PID62994/exec82135/cwdfrontend, `.cache/f20/vite.log`로 준비했다. 최초 ready72ms/HTTP 중복0, 상세 DOM과 종료 책임은 F20 인계를 참조한다. 실제 프록시 추가 검증은 QA 소유이며 성공한 F20 개발 묶음을 반복하지 않는다.
