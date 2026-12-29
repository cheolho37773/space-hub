# UI07 검증 기록

담당: root 단일 담당 (사용자 승인 예외). 대상: feat/57-central-operating-tab, UI06 d3ad3ac 이후 작업 트리, 2026-12-02. 자동 재시도 0.

| 범위 | 회차 | 명령 | 결과·근거 |
| --- | --- | --- | --- |
| 타입 | 1 | frontend: pnpm typecheck | FAIL: SpacesController 생성자의 세 번째 인수는 Floor 또는 null이며 ID 문자열이 아님 |
| 타입 | 2 | 같은 명령 | PASS: 생성자 null, 기존 refresh(floorId) 사용 |
| 타입 | 3 | 같은 명령 | PASS: 페이지 밖 대상 테스트 추가 후 최종 TS 확인 |
| 선별 SSR | 1 | node --disable-warning=ExperimentalWarning --test --test-name-pattern='UI07 5탭' tests/ui03-resources.test.ts | 1 PASS: 5탭·키보드 순환·초기 중복 관리 폼 0 |
| 대상 조회·취소 | 1 | 같은 파일, 패턴 UI07 페이지/단일 refresh/selected floor404/parent404 | 4 PASS: 페이지 밖 비활성 공간 단건 조회·cursor 더보기·부모 최신 버전·실패/404·인증 전환·dispose 취소 |
| 빌드 | 1 | frontend: pnpm build | PASS |
| 빌드 | 2 | 같은 명령 | PASS: 선택 상자 CSS 및 테스트 변경 후 |
| 빌드 | 3 | 같은 명령 | PASS: 최종 탭 CSS 위치 수정 후 |
| UI07 기능 | 1 | node qa/scripts/ui07-operating.mjs 1 | PASS: 건물/공간 바로가기·정확한 공간 선택·대상 전환 시 초안 폐기·동일 인증 focus 초안 유지·Home 키·회원 읽기 전용 |
| UI07 배치 | 2 | node qa/scripts/ui07-operating.mjs 2 | PASS: CSS 보완 후 선택 상자 44px·라이트1440/다크360·넘침0. 기능 전체 반복 안 함 |
| UI07 배치 | 3 | node qa/scripts/ui07-operating.mjs 3 | PASS: 최종 diff에서 건물 대신 회원 탭에 적용됐던 CSS 치환을 원복/정확히 수정. 데스크톱5탭 한 줄을 추가 확인, 선택 상자44px·넘침0 |

실행 시각·캡처·관측 원본: [1차](browser-1.json), [2차](browser-2.json), [3차](browser-3.json). 공용 스크린샷 경로는 최신 3차 이미지다. 이미지는 직접 열어 확인했다. Node24.22.3/요구24.22.2 경고와 번들500kB 경고는 기존 상태이며 실패가 아니다.

브라우저는 기존 frontend Vite PID76988/cwd 원래 프로젝트를 재사용했다. 사용자 프로세스 시작·종료 0. 격리 Chrome, 모든 API를 요청 전 합성 대역으로 처리했다. 실제 API 전달0·DB쓰기0·설치0. 실제 서버 저장과 사용자 수용은 이번 UI 재배치 검증에 포함하지 않는다. 기존 F22 API/DB·UI05·UI06 전체 검증은 반복하지 않았다.
