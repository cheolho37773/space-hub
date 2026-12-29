# UI05 창 복귀 화면 유지 검증

PLAN-033 v1.0 제시 후 사용자 “진행해줘.”로 승인(2026-12-02). root 단일 담당·이번 frontend/qa 직접 수정 예외 포함. 이슈 #55, fix/55-preserve-screen-on-focus, F22 로컬54d5d96 위 의존 분기. backend/DB/env 변경·설치·Git 전송·사용자 프로세스 시작/종료는0이다.

| 범위 | 실제 명령·결과 | 회차 |
| --- | --- | --- |
| 타입 | frontend cwd pnpm typecheck, exit0 | 최초1회 PASS |
| 단위/인증 회귀 | node --disable-warning=ExperimentalWarning --test --test-concurrency=1 tests/ui05-focus.test.ts tests/auth.test.ts, exit0·13/13 | 최초1회 PASS |
| 빌드 | frontend cwd pnpm build, exit0. 기존 Node patch/bundle크기 경고와 오류 구분 | 최초1회 PASS |
| 브라우저 | qa cwd node scripts/ui05-focus.mjs 1, exit0 | 최초1회 PASS |

단위 검증은 동일 auth/view 객체와 구독알림0·요청병합1·immutable snapshot·idle deadline 단독 갱신/재예약 알림·절대만료 초과 차단·권한/계정/CSRF/만료 변경·익명/오류 fail-closed·logout/강제 refresh/dispose와 후기 응답 경합을 포함한다. 실제 F22 controller의 초안이 동일 인증 확인 뒤 유지되고 명시 refresh에는 폐기됨을 확인했다.

브라우저는 기존 F22 성공 러너를 함수로 묶어 helper/합성 fixture/전송 전 차단을 재사용했다. F22 기존 전체 묶음은 실행하지 않았다. 격리 Chrome의 실제 Target.activateTarget으로 다른 탭 숨김→복귀를 수행했다. 같은 인증에서 URL·선택 공간·공간 탭·09:00 초안·스크롤·DOM 노드가 같고 쓰기0이었다. 계정을 MEMBER로 바꾸면 기존 관리자 DOM/초안이 제거되고,503 인증 확인 실패에도 이전 내용이 제거됐다. 원본 browser-1.json, API 전송0·DB쓰기0·캡처0·자동retry0. 임시 Chrome/profile은 runner에서 종료/정리했다. 기존 사용자 Vite PID26962의 frontend cwd를 읽기로 확인해 재사용했으며 사용자 API/Vite는 시작/종료하지 않았다.

실제 계정 로그인·서버 권한 변경·DB 세션/시간 정책·사용자 IntelliJ 수용은 미검증이며 합성 API 결과와 구분한다. 성공 범위 반복0, 추가승인 요청0이다.
