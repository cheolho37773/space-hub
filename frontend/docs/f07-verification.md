# F07 frontend 구현·개발자 검증 인계

2026-11-18 KST · 승인 PLAN-008 v1.0 F07 · 담당 `/root/frontend_f06` · GPT-6.1 Sol / medium · 쓰기 `frontend/**` 단일 작성자. [승인 계획](../../docs/plans/PLAN-008-F07-direct-signup-pending.md), [가입 계약](../../docs/contracts/F07-signup-api.md), [backend 인계](../../backend/docs/f07-verification.md)를 확인했다.

## 구현·변경 파일

- `src/features/auth/signup.ts`: 신규 정책의 code-point15~128·NUL/surrogate/확인입력 검사, 선택 부서 생략, 고정 오류, signup transport/controller. 요청은 정확히 email/password/name/department?/noticeVersion만 전송한다. 확인 비밀번호는 UI만 사용하고 password 원문은 변환하지 않는다. signup 상태에는 개인정보/자격을 저장하지 않는다.
- `src/features/auth/SignupPages.tsx`: `/signup` 폼·로컬 검증용 수집 항목/목적·선택 부서·운영자 승인과 이메일 소유 인증 구분·안내 버전, `/signup-complete`의 일시 메모리 성공 표시. 직접 접근/새로고침은 생성 완료를 보증하지 않는다. 법적 동의 체크박스·최종 기간/회사 문의처를 만들지 않았다. 로그인 회원은 폼 없이 현재 계정 확인 링크만 제공한다.
- `src/features/auth/session.ts`: 기존 동일 출처/no-store/timeout/abort·고정 오류를 `authResponse`로 최소 추출해 기존 authRequest와 신규 signup이 재사용한다. F06 session/login/logout 계약과 상태 흐름은 유지한다. signup controller는 session 변경을 구독해 진행 중 요청을 취소하고 세대 번호로 늦은 성공을 폐기한다.
- `src/app/App.tsx`, `styles.css`, `src/features/auth/AuthPages.tsx`: 경로·제목·기존 토큰/공통 Input/Button/Feedback 재사용, 로그인 화면의 회원가입 링크. username/name/organization/new-password, 레이블/오류 연결, 입력 비밀번호 제출 시 정리·페이지 이탈 시 controller 취소. 자격/개인정보를 URL/history state/영속 저장소/로그에 넣지 않는다.
- `tests/signup.test.ts`, `tests/signup-ui.test.ts`, `tests/auth-ui.test.ts`: 가입 합성 검증과 지원된 signup 링크에 맞춘 기존 로그인 SSR 기대 변경. 미구현 register/reset/예약/Google 금지는 유지한다.
- `docs/local-development.md`: 선택 검사·IntelliJ 합성정보 가입→로그인→승인 대기→logout 확인 절차.

신규 의존성/환경변수/실제 credential 접근/메일·외부 전송 없음. 이미 승인된 F06 성공 묶음 전체는 반복하지 않았다. 공개 홈/health 상태와 기존 PENDING 본인 상태 화면은 유지한다. CSRF/401 오류에서는 readonly session만 재준비하고 POST 자격 자동 재전송은 하지 않는다. 네트워크 응답 유실은 접수 성공으로 숨기지 않으며 409/불확실 결과에서 로그인 확인을 안내한다.

## 실제 명령·회차·결과

cwd `frontend/`. 자동 retry0, 실패0. 편집 성공·코드/경로 확인 뒤 검증을 별도로 실행했다.

| 범위 | 실제 명령 | 회차·결과 |
| --- | --- | --- |
| F07 최종 타입 | `pnpm typecheck` | #1 PASS exit0. 테스트 작성 완료 후 한 번 실행 |
| F07 합성/SSR·로그인/공통UI 영향 | `node --disable-warning=ExperimentalWarning --test tests/signup.test.ts tests/signup-ui.test.ts tests/auth-ui.test.ts tests/ui.test.ts` | #1 PASS 10/10 exit0 |
| 공통 authResponse 추출 영향 | `node --disable-warning=ExperimentalWarning --test --test-name-pattern='authentication transport' tests/auth.test.ts` | #1 PASS 1/1 exit0. F06 전체 미실행 |
| F07 production bundle | `pnpm build` | #1 PASS exit0, Vite8.3.8·103 modules |
| 변경 공백 | `git diff --check -- frontend` | PASS 출력 없음 |

합성 검사: Unicode14/15/128/129·공백 보존·NUL/surrogate·확인입력·선택부서, 정확한 payload/notice/201·자동로그인 없음, 계정 상태 변경 시 취소/늦은201 폐기, 중복 제출/이탈 취소, CSRF readonly 재준비/POST1회, 네트워크·409/429/503/비밀번호정책 고정오류, 인증회원 제출0·기존계정 유지, 선택부서·레이블/자동안성·로컬 고지·직접완료경로 비보증·신규가입 링크를 확인했다. 응답 코드 처리는 서버 원문 메시지를 반사하지 않는다.

## QA 웹·남은 검증 인계

- 주소 `http://127.0.0.1:5174` → 동일 출처 `/api` 프록시 `http://127.0.0.1:3001`.
- 시작 전5174 listener 없음 확인. `pnpm dev:qa` → Vite qa `ready in 57 ms`, lsof node **PID64528**, listen `127.0.0.1:5174` 확인.
- 소유 exec세션 **26472**, 로그 비추적 `frontend/.cache/f07/web-test.log`.
- 시작/종료 책임 frontend. 독립 QA 완료 후 오케스트레이터 요청으로 lsof의 PID64528/5174 일치를 확인하고 해당 PID만 SIGTERM으로 종료했다. exec26472 exit143 및 lsof5174 listener 부재(exit1)를 확인했다. 사용자5173/API3000/9229·backend 프로세스는 변경/종료하지 않았다.
- 실제 signup/login API 요청을 보내지 않아 backend 인계 당시 signup-IP1/10·남은9, login-IP1/100·남은99 예산을 소비하지 않았다. 창 경계는 backend 인계의 resetAt03:45Z/KST12:45이며 현재값은 QA가 fixture budget으로 확인한다. 카운터 삭제0.

## 독립 QA 결과·남은 사용자 확인

[QA 실행·회차 원본](../../qa/reports/F07/runs.md)에 따라 실행한 제품 시나리오는 PASS이며 미해결 제품 결함은0이다. 실제 PostgreSQL 가입/정규화이메일 경쟁·고지이벤트/해시/세션미발급·가입/로그인 한도분리, Origin/CSRF/no-store/고정오류·로그 안전성, Chrome 가입→완료→별도로그인→PENDING→logout, 중복/429/503/CSRF/네트워크/계정변경/늦은응답·360/1440·실제Tab/Enter·스토리지/URL/콘솔 비노출을 검증했다. 실제 DB outage·transaction 실패503는 실제 주입 대신 개발 모의 근거로 구분한다.

Chrome 실제가입 통합은 최초 제출 전 FAIL 후 동일 통합 영향만 누적2회차 PASS였고 최초 상세원인은 미확정이다. 성공한 레이아웃은 반복하지 않았고 제품수정은0이다. 이후 오류/race 묶음은 각각1회차 PASS다. 실행 당시 붙여넣기 자동화가 합성값으로 OS클립보드를 변경한 부작용은 QA 원본에 보존됐으며, root가 사용자에게 고지하고 재사용 코드에서 clipboard 접근을 제거했다. 이 frontend 종료 작업은 클립보드에 접근하지 않았다. 이후 Input.insertText는 모의 텍스트 삽입이며 실제 OS붙여넣기 PASS로 보고하지 않는다.

사용자 IntelliJ dev 합성정보 회원가입·실제 붙여넣기·별도로그인·승인대기·logout(AC08)은 수동 확인 대기다. dev CHECK 적용은 backend 소유 후속 작업이다. 합성 SSR 결과와 실제 Chrome/DB 증거를 구분하며 전체 F07 완료는 사용자 확인·root 마무리 후 판단한다. 성공검사 반복·Git stage/commit/push·사용량 수집은 하지 않았다.
