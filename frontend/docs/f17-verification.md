# F17 frontend 구현·개발자 검증 인계

2026-11-18 KST · 승인 PLAN-009 v1.0 F17 · 담당 `/root/frontend_f06` · GPT-6.1 Sol / medium · 쓰기 `frontend/**` 단일 작성자. [승인 계획](../../docs/plans/PLAN-009-F17-admin-mfa-recovery.md), [MFA 계약](../../docs/contracts/F17-mfa-api.md), frontend 지침을 확인했다.

## 구현·변경 파일

- `src/features/auth/session.ts`: 필수 mfa 메타데이터·PASSWORD_TOTP/RECOVERY_ONLY와 기존 AuthState 호환 변경, 정책대상/assurance 일관성 검증. 운영자에서 mfa 누락·비정상 값을 인증 완료로 추정하지 않는다. `acceptAuth`가 기존 요청/세대를 취소하고 서버가 회전한 auth/CSRF를 메모리에 교체한다.
- `src/features/auth/AuthProvider.tsx`: 기존 abort·readonly bootstrap/포커스/만료 유지. BroadcastChannel을 지속되는 단일 객체에서 발송하여 자기 탭이 별도 channel 객체의 신호를 받아 세션을 다시 읽는 echo를 제거했다. 다른 탭의 변경 신호는 계속 readonly session을 읽고 개인 상태를 정리한다. 민감 값은 신호에 포함하지 않는다.
- `src/features/auth/mfa.ts`: 메모리 MFA controller·상태/보안요약 readonly 조회, 등록/확정/취소·verify·password+OTP reauth·기기교체·코드재발급·복구/승인grant. 계정 상태 변경/페이지 이탈 때 요청취소·세대검사·키/코드정리. 코드10개는 생성 응답에서만 받고 재조회하지 않는다. QR은 제한된 로컬PNG data URL만 허용하며 외부 QR 서비스를 호출하지 않는다.
- `src/features/auth/MfaPages.tsx`: `/security/mfa`, `/security/recovery-codes`, `/security/mfa/recover`. QR/수동키·6자리 OTP·등록기한·확정·취소, 최근5분 재인증·기기교체·별도 코드재발급, 코드10개 일회 보관/명시 완료, 복구전용10분/오프라인 신원확인·소유자승인 경계. 운영자 MFA 상시 해제 옵션은 없다. verified=true에서는 OTP 단독verify 대신 비밀번호+새TOTP reauth만 제공한다.
- `src/app/App.tsx`, `src/features/auth/AuthPages.tsx`, `styles.css`: 운영자 비밀번호 로그인 후 required&&!verified MFA 진입, 보안 메뉴/본인상태 안내, 기존 Input/Button/Feedback/반응형 토큰 재사용. 일반 회원·F07 경로는 유지한다.
- `tests/mfa.test.ts`, `tests/mfa-ui.test.ts`, 기존 `auth.test.ts`/`signup.test.ts` 합성 AuthState의 mfa 필드: 정책/회전/민감상태/이전응답/복구/오류·OTP 접근성·일반 회원 영향 검증. `docs/local-development.md`: 본인 인증 앱·복구코드 보관/사용자 수동 확인 절차.

모든 인증 POST는 자동 재시도0. password/OTP/코드/grant는 제출 시 입력에서 지우고 페이지 이탈·계정변경 때 민감 상태를 정리한다. seed/QR/코드/grant/자격을 URL/history state/local/sessionStorage/console/파일/자동 다운로드/스크린샷/외부로 보내지 않는다. UI의 클립보드 읽기/쓰기·자동복사는0이며 새 의존성/비밀 설정도0이다.

복구세션의 backend `idleExpiresAt`은 recoveryUntil/absolute 기한으로 cap되므로 기존 AuthProvider의 min(absolute,idle) readonly 타이머가 복구기한도 확인한다. pending 등록5분은 화면 타이머로 키를 정리하며 자동 POST/heartbeat는 없다. 권한·최근5분·기한은 서버가 최종 판정한다.

## 실제 명령·누적 회차

cwd `frontend/`. 테스트 작성·편집 성공 확인 후 최종 타입 검사를 한 번 수행했다. 자동 retry0, 실패0. 기존 F06/F07 전체 성공 묶음은 반복하지 않고 AuthState/parser/세대 변경의 직접 영향만 선택했다.

| 범위 | 실제 명령 | 회차·결과 |
| --- | --- | --- |
| F17 최종 타입 | `pnpm typecheck` | #1 PASS exit0 |
| MFA 합성/SSR·로그인/가입 경로 영향 | `node --disable-warning=ExperimentalWarning --test tests/mfa.test.ts tests/mfa-ui.test.ts tests/auth-ui.test.ts tests/signup-ui.test.ts` | #1 PASS 10/10 exit0 |
| AuthState/transport/late/401/SELF_ONLY 영향 | `node --disable-warning=ExperimentalWarning --test --test-name-pattern='authentication transport\|late session\|login failure\|SELF_ONLY' tests/auth.test.ts` | #1 PASS 4/4 exit0 |
| 가입 AuthState/계정변경/CSRF 영향 | `node --disable-warning=ExperimentalWarning --test --test-name-pattern='submits exact\|account state changes\|CSRF failure\|authenticated users' tests/signup.test.ts` | #1 PASS 4/4 exit0 |
| F17 production bundle | `pnpm build` | #1 PASS exit0, Vite8.3.8·105 modules |
| 변경 공백 | `git diff --check -- frontend` | PASS 출력 없음 |

선택검사 합계18 PASS. 합성: required=true 유지/미검증challenge·누락mfa fail-safe, PNG data URL·외부QR거절, 등록/확정 후 회전auth/CSRF·원문코드10개·키정리, 계정변경/페이지이탈 취소·late키폐기, 중복POST 억제·CSRF readonly 준비/자격재전송0, recovery/offline은RECOVERY_ONLY·자동등록없음, 보안상태readonly/me없음·재발급후factor증명유지/계정변경코드정리, 고정오류/실패비승격, 선행0/숫자키보드/one-time-code·익명보안경로비노출 및 일반로그인/가입영향을 확인했다. 실제 앱/개인기기/DB 검증과 구분한다.

조회 중 shell glob의 미존재 경로로 검색이 시작되지 않은 1건은 디렉터리 rg로 대체했다. 앱/검증실행 실패가 아니며 해당 검색 실패를 안전성 근거로 사용하지 않았다.

## QA 웹·미검증 인계

- 주소 `http://127.0.0.1:5174` → 기존 동일출처 `/api` 프록시 `http://127.0.0.1:3001`.
- 시작 전5174 listener 없음 확인. 첫 시작요청은 **aborted before dispatch**로 프로세스가 시작되지 않았고 listener/로그 부재를 확인한 뒤 다시 요청했다. QA 테스트 회차로 집계하지 않는다.
- 실제 시작 `pnpm dev:qa` → Vite qa ready59ms, lsof node **PID45361**, listen `127.0.0.1:5174` 확인.
- 소유 exec세션 **4471**, 로그 비추적 `frontend/.cache/f17/web-test.log`. 시작/종료 책임 frontend. 독립 QA 완료 후 오케스트레이터 요청에 따라 lsof PID45361/5174 일치를 확인하고 해당 PID만 SIGTERM(exit0)으로 종료했다. exec4471 최종exit143, lsof5174 listener 없음(exit1)을 확인했다.
- backend 최종 서비스는 root 인계의 API3001 **PID42828/exec19371**, 로그 `backend/.cache/f17/api-test.log`, backend 소유다. frontend가 시작/종료하지 않았다. 실제 MFA/가입/로그인 호출0으로 인계 예산을 소비하지 않았다.
- 사용자3000/5173/9229·devDB·실제dev운영자 MFA/오프라인초기화·OS클립보드는 조작하지 않았다. Git stage/commit/push·별도 usage수집0.

## 독립 QA 결과·남은 사용자 확인

오케스트레이터 최종 인계에 따라 독립 QA의 실행 시나리오는 모두 최종 PASS이며 미해결 제품 결함은0이다. 상세 실제/모의 범위와 누적 회차 원본은 [F17 독립 QA](../../qa/reports/F17/runs.md)에 기록한다. 원본은 QA 소유자가 작성 중인 시점의 최종 인계를 받아 반영했으며 합성 개발 검사와 실제 Chrome/DB 검증을 구분한다.

replacement-recovery 묶음은 최초 입력 대기 관련 가설의 실패 후 누적2회차 PASS다. 최초 원인을 확정한 것으로 기록하지 않으며 제품 수정은0이다. 이번 종료·문서 갱신에서 이미 통과한 검사는 반복하지 않았다.

사용자 IntelliJ 확인(AC10)은 본인 인증 앱 등록 → 실제 TOTP 확인 → 새 복구 코드10개를 안전한 장소에 직접 보관 → logout/재로그인에서 새 인증 번호 요구 확인 순서로 대기다. 실제 seed/OTP/복구 코드를 에이전트에게 보내지 않는다. 실제 dev 복구/오프라인 초기화는 사용자에게 요구하지 않으며 에이전트도 실행하지 않았다. dev migration/키 준비는 backend 소유 후속 작업이다.

사용자3000/5173/9229·devDB·OS클립보드를 조작하지 않았고 제품 코드 변경·추가 검사·Git stage/commit/push·별도 usage수집 없이 소유 QA 웹 종료와 이 기록만 갱신했다.
