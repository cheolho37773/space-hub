# UI08 검증 기록

PLAN-037 v1.0 · 2026-12-02 · issue60/fix/60-member-floor-details · origin/dev 4be1fc6 이후 작업 트리. 사용자 “층 상세 클릭 수정 진행해줘.”로 root frontend/qa 직접수정 예외 승인. 단일 담당 root, 서브/설치/DB/API 변경0. 자동 재시도0·최대3회·성공 범위 종료.

| 범위 | 회차 | 명령 | 결과·수정 근거 |
| --- | --- | --- | --- |
| 타입 | 1 | frontend: pnpm typecheck | PASS |
| 층 단위/SSR | 1 | node --disable-warning=ExperimentalWarning --test tests/f19-floors.test.ts | 10 PASS/1 FAIL. 공개 상세 GET·접기·404·인증 전환 지연 폐기·관리정보 비노출은 통과. 기존 public Building SSR만 AuthProvider 누락으로 실패 |
| 실패 SSR만 | 2 | 같은 파일 --test-name-pattern='관리5탭' | 1 PASS. 현재 public 상세 하위에 OperatingHours/useAuth가 있으므로 실제 AuthProvider를 감싸 준비. 관리자5탭 기대값은 기존 UI07 결과에 맞춤 |
| 관리자 최소 회귀 | 1 | node --disable-warning=ExperimentalWarning --test --test-name-pattern='UI03 층 상세\|UI07 5탭' tests/ui03-resources.test.ts | 2 PASS: 관리자 상세/양방향 전이·FloorItem·관리 구획 |
| 최종 타입 | 2 | pnpm typecheck | PASS: SSR 준비 수정 후 최종 TS 확인 |
| 빌드 | 1 | pnpm build | PASS, 기존 Node patch/번들500kB 경고 유지 |
| 브라우저 | 1 | node qa/scripts/ui08-floor-details.mjs 1 | FAIL: 층 진입 전 건물 목록 대기 timeout. 시작 전 Vite PID50965/cwd 원래 프로젝트 확인, 실패 후 LISTEN0/HTTP 연결 실패 확인. 실패 시점의 정확한 종료 시각은 관측하지 못함 |
| 브라우저 | 2 | node qa/scripts/ui08-floor-details.mjs 2 | 클릭 열기/접기·Enter 열기·공개 필드/관리버튼0 통과, 캡처1. Space 접기만 FAIL: 이벤트 진단에서 조회 중 비활성화 뒤 blur, Space가 BODY에 전달됨 |
| 브라우저 영향만 | 3 | node qa/scripts/ui08-floor-details.mjs 3 | PASS. 활성 버튼 확인/포커스 후 native Space 접기. 클릭/Enter/캡처는2차 원본 재사용, 전체 반복0 |

[브라우저1](browser-1.json), [브라우저2](browser-2.json), [브라우저3](browser-3.json). 2차 캡처 qa/artifacts/UI08/member-floor-details.png를 직접 열어 확인했다. 일반 경로의 읽기 전용 상세가 보이고 관리 버튼은 없다.

기존 Vite가 종료된 뒤 포트가 비었음을 확인하고 root가 frontend에서 pnpm dev --host 127.0.0.1 --port 43122 --strictPort를 직접 실행했다. root 소유 PID86282만 종료했다(세션95782 종료143은 의도한 SIGTERM). 사용자 프로세스 임의 종료0. 브라우저는 격리 Chrome과 기존 API 대역, 실제 API 전달0·쓰기0·DB 연결0이다. 단위 검사는 실제 회원 GET 경로와 body0·관리 API 미사용을 확인했다. 실제 서버 인증/DB 통합 검사는 이번 frontend 수정에 반복하지 않았다.

첫 SSR 실패와 브라우저 실패2개를 보존했고 회차는 재설정하지 않았다. 미해결 항목 없이 정해진3회 안에서 종료했다. 실제 사용자 수용 및 push/PR/병합은 대기다.
