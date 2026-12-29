# UI09 검증 기록

2026-12-02 · PLAN-038 v1.0 · issue61/feat/61-public-operating-tab · dev4be1fc6+UI08 64a36fc 이후 작업 트리. 사용자 “네”로 root frontend/qa 직접 수정 예외 승인. root 단일 담당·서브 미호출. retry0·동일 범위 최대3회·성공 후 종료.

| 범위 | 회차 | 실제 명령 | 결과 |
| --- | --- | --- | --- |
| 최초 타입 | 1 | frontend: pnpm typecheck | PASS |
| 공개/관리 모드 SSR | 1 | node --disable-warning=ExperimentalWarning --test tests/ui09-operating-tab.test.ts | 1 PASS: 기본 public 모드·조회 문구·관리 문구 비노출·명시 admin 유지 |
| 공개 탭 SSR | 1 | node --disable-warning=ExperimentalWarning --test --test-name-pattern='관리5탭' tests/f19-floors.test.ts | 1 PASS: 일반4탭/관리5탭·기본 탭 운영 카드0·키보드 순환 |
| 회원 GET·취소 영향 | 1 | node --disable-warning=ExperimentalWarning --test --test-name-pattern='일반 GET\|계정/부모 해제' tests/f20-spaces-deletion.test.ts | 2 PASS: 일반 API/GET body0·관리 필터/설비 원본 요청0·signed cursor·계정/부모 해제 후기응답 폐기 |
| 최종 타입 | 2 | pnpm typecheck | PASS: 신규 SSR 테스트 추가 후 최종 TS 확인 |
| 빌드 | 1 | pnpm build | PASS, 기존 Node patch/번들500kB 경고 유지 |
| 브라우저 | 1 | node qa/scripts/ui09-operating-tab.mjs 1 | PASS: 공개4탭·3대상·정확한 공간 바로가기·중복 카드0·일반 관리버튼0·회원 관리자API/쓰기0·동일 인증 focus 선택 보존·Home키·관리자 기존 편집 버튼 유지 |

[브라우저 원본](browser-1.json). 라이트1440/다크360 대표2장 직접 열어 확인, 넘침0·입력 라벨 정상. 기존 사용자 Vite PID3423/cwd 원래 frontend 및 HTTP200 준비를 확인하고 재사용했다. 사용자 프로세스 시작/종료0. 격리 Chrome, 모든 API를 전송 전 합성 대역으로 처리했고 실제 API 전달0·DB쓰기0이다.

변경된 것은 모드 전달/탭/진입점이며 controller의 기존 서버 에러·비활성/404 처리와 페이지네이션 로직은 변경하지 않았다. 일반 GET/cursor/취소 영향만 선별 확인했다. 실제 DB/API 통합과 F22/이전 UI 브라우저 전체를 반복하지 않았다. 실제 IntelliJ 사용자 수용과 push/PR/병합은 대기다.
