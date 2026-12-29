# F06 frontend 구현·개발자 검증 인계

2026-11-18 KST · PLAN-007 v1.0 승인 범위 · frontend 단일 작성자 `/root/frontend_f06` · GPT-6.1 Sol / medium.

## 구현

- `src/features/auth/session.ts`: 계약 응답·고정 오류, 정확한 returnTo 허용 목록(`/`, `/status`), same-origin/no-store/12초 timeout/abort, 세대 번호를 통한 이전 응답 폐기, 자격 자동 재전송 금지, 실패 로그아웃의 개인 표시 숨김·명시적 재시도.
- `src/features/auth/AuthProvider.tsx`: 메모리 상태, 앱 시작·포커스/visibility·만료·비밀 없는 BroadcastChannel 변경 신호의 readonly session 조회. 자동 heartbeat/주기 polling/자동 me 호출 없음. 같은 만료 시각의 타이머는 한 번만 확인하여 시계 차이로 반복 조회하지 않음.
- `src/features/auth/AuthPages.tsx`: `/login`, `/account-status`, 본인 이름/이메일·로그아웃 메뉴, PENDING/REJECTED SELF_ONLY 안내, SUPER_ADMIN의 비밀번호 인증·MFA 후속 안내. 가입/복구/Google/MFA/예약 가짜 링크 없음.
- `src/app/App.tsx`, `styles.css`: 기존 공개 홈/서비스 상태와 토큰·공통 Button/Input/Feedback 유지, 반응형 로그인/계정 표시 및 경로 제목·본문 포커스 연결.
- `tests/auth.test.ts`, `tests/auth-ui.test.ts`: 합성 transport·race·오류·접근성/자동완성 검증. `docs/local-development.md`: 실행과 사용자 IntelliJ 확인 절차.

## 실행 증거

자동 재시도는 모두 0이다. 작업 디렉터리는 `frontend/`이며 실패는 없었다.

| 범위 | 명령 | 회차·결과 |
| --- | --- | --- |
| 최초 인증 코드 타입 | `pnpm typecheck` | 1회차 PASS, exit0 |
| 인증 합성 단위 | `node --disable-warning=ExperimentalWarning --test tests/auth.test.ts` | 1회차 PASS 7/7, exit0 |
| 로그인 SSR·기존 공통 UI 영향 | `node --disable-warning=ExperimentalWarning --test tests/auth-ui.test.ts tests/ui.test.ts` | 1회차 PASS 2/2, exit0 |
| 프로덕션 번들 | `pnpm build` | 1회차 PASS, exit0, Vite8.3.8·101 modules |
| 최종 타입(새 auth-ui 테스트 추가 포함) | `pnpm typecheck` | 2회차 PASS, exit0; 기존 성공을 이유 없이 반복한 것이 아니라 추가 테스트 파일 확인 |
| 변경 whitespace | `git diff --check -- frontend` | PASS, 출력 없음 |

단위 검증은 late session·interrupted login 응답 폐기, 중복 login 억제, 401 후 개인 상태 정리/readonly CSRF 재준비, POST 자격 재전송 없음, 실패 logout 숨김/자동 재시도 없음/명시 재시도, SELF_ONLY/503 구분, 고정 오류·returnTo, username/current-password·레이블을 확인했다. F03 전체 및 기존 health/proxy 전체 묶음은 반복하지 않았다. 비밀 파일은 읽지 않았고 영속 브라우저 저장소·콘솔 로깅 코드는 추가하지 않았다.

## QA 웹 인계

- 명령: `pnpm dev:qa` (추가 설치/설정 변경 없음).
- 주소: `http://127.0.0.1:5174` → 기존 `/api` 프록시 `http://127.0.0.1:3001`.
- 준비: Vite `qa ready in 58 ms`, lsof `node PID31126`, listen `127.0.0.1:5174` 확인.
- 소유 실행 세션: exec `59293`. 로그: 비추적 `frontend/.cache/f06/web-test.log`.
- 시작/종료 책임: frontend. 독립 QA 완료 후 오케스트레이터 요청에 따라 소유 PID31126만 SIGTERM으로 종료했다. exec59293 exit143 및 lsof5174 listen 없음(exit1)을 확인했다. 사용자 웹5173/API3000 및 backend 프로세스는 변경/종료하지 않았다. 종료 전 PID/포트는 lsof로 대조했으며 추가 ps 조회는 sandbox가 거절하여 종료 확인 근거로 사용하지 않았다.

## 독립 QA 결과·남은 사용자 확인

[QA 실행·회차 원본](../../qa/reports/F06/runs.md)에 따라 실행한 모든 제품 시나리오가 PASS이며 미해결 제품 결함은 없다. 실제 Chrome 로그인·새로고침·로그아웃, 360/1440px 가로넘침/시각 검사, 레이블·자동완성·Tab/Enter, 다른 탭 로그아웃 동기화, 만료 시 개인정보 제거, readonly 타이머(me heartbeat 없음), 영속 저장소0/콘솔 비밀 비노출을 확인했다. 네트워크 실패 로그아웃의 개인정보 숨김·자동 POST 재전송0·명시적 재시도, 503 고정 안내, 외부 returnTo 거절도 PASS다.

Chrome timer/지연응답 묶음 최초 실행에서 timer PASS·지연응답 FAIL 후 지연응답 영향만 누적2회차 PASS였다. 제품 수정은 없었고 최초 실패 상세 원인은 미확정이다. QA는 고정 CDP 단계/요청취소 boolean을 기록하도록 하네스를 보강했다. 성공한 timer와 다른 묶음은 반복하지 않았다. 상세 원인·회차는 원본 `F06-QA-LATE-01`을 따른다.

사용자의 IntelliJ 실제 dev 계정 로그인·새로고침·로그아웃(AC08)은 수동 확인 대기이며 dev 적용은 backend 소유 작업이다. 실제 DB outage·공개 HTTPS·실제 MFA는 별도 미실행/범위 밖으로 구분한다. 이번 종료 처리에서 성공한 검사는 반복하지 않았고 사용량은 수집하지 않았다. Git stage/commit/push는 하지 않았다.
