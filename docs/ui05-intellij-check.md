# UI05 창 복귀 시 현재 화면 확인

기존 프로젝트 `/Users/jason/IdeaProjects/toy_project/space-hub`, 브랜치 `fix/55-preserve-screen-on-focus`. F22는 로컬54d5d96으로 보존되어 있고 UI05는 그 위 로컬 변경이다. push 미실행.

backend는 기존 `backend/package.json`의 `start:dev` 실행을 유지한다(API43121/공용DB15432). frontend는 `frontend/package.json`의 `dev`, working directory는 기존 프로젝트의 frontend다. 실행 중인 Vite는 변경을 자동 반영한다. 필요하면 본인 frontend Run만 Stop/Run하고 웹43122를 한 번 새로 연다. env/DB/비밀 변경이나 bootstrap 재실행은 필요 없다.

1. http://127.0.0.1:43122 에서 로그인/MFA 후 건물·공간을 선택하고 공간 탭을 연다.
2. 일반 편집 초안을 입력하고 아래로 스크롤한다. 실제 업무 데이터를 저장할 필요는 없다.
3. 다른 앱 또는 브라우저 탭으로 이동했다 돌아온다. 선택·탭·스크롤·초안이 유지되는지 확인한다.
4. 본인이 로그아웃하거나 실제 권한/인증 상태가 바뀌면 이전 관리자 화면/초안이 사라져야 한다.

같은 유효 인증의 창 복귀만 보존한다. F5/브라우저 종료·서비스 내 다른 메뉴 이동 후 영구 복원은 포함하지 않는다. 인증 확인이 실패하면 기존 안전 차단을 유지한다. 비밀번호·OTP·복구 코드 등을 새로 보존/저장하는 기능은 추가하지 않았다. 확인 범위와 안전한 오류코드만 전달하고 인증정보는 공유하지 않는다.

자동 결과는 [UI05 QA](../qa/reports/UI05/runs.md). 사용자 IntelliJ 확인은 이 안내와 별개다. 사용자가 시작한 Run의 종료도 사용자가 수행한다.
