# UI08 층 상세 클릭 수동 확인

프로젝트 `/Users/jason/IdeaProjects/toy_project/space-hub`, 브랜치 `fix/60-member-floor-details`, dev 기준4be1fc6. 이번 변경은 frontend만이며 backend/API/DB/migration/환경/계정 설정은 바꾸지 않았다. push는 별도 승인 대기다.

IntelliJ 기존 npm 구성에서 Docker 공용 DB15432를 유지하고 backend/package.json의 `start:dev`(작업 디렉터리 backend, API43121), frontend/package.json의 `dev`(작업 디렉터리 frontend, 웹43122)를 실행한다. 이미 실행 중이면 웹만 새로고침한다. 검증용으로 직접 띄운 frontend는 종료했다.

1. 기존 승인 회원 또는 관리자 계정으로 로그인한다. 관리자도 **건물 안내** 메뉴에서 확인한다.
2. http://127.0.0.1:43122/buildings → 건물 선택 → **층** 탭 → **6층 등 층 항목**을 클릭한다.
3. 항목 아래에 **층 이름·소속 건물·표시 순서**가 펼쳐지고 다시 클릭하면 접혀야 한다.
4. Tab으로 층 버튼에 포커스한 뒤 Enter/Space로도 열고 접을 수 있는지 확인한다. 조회 중 버튼은 잠시 비활성 상태이므로 완료 후 버튼에 다시 포커스한다.
5. 일반 건물 안내에는 층 수정/삭제/상태 변경 버튼과 관리용 상태/시각/버전이 없어야 한다. 별도 **건물 관리**의 기존 층 상세·편집은 유지한다.

실패/404는 안내 오류로 보이고 빈 상세를 성공으로 표시하지 않아야 한다. 실제 사용자 수용은 자동 검증과 별도다. 종료는 본인 IntelliJ Run의 Stop을 사용한다. [QA 기록](../qa/reports/UI08/runs.md).
