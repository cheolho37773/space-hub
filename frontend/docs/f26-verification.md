# F26 frontend verification — 2026-12-06

PLAN-046 v1.0 A 승인 / issue #90 / `feat/90-reservation-details` / 담당 `/root/f26_frontend`. 쓰기 범위 frontend/**. 기준 계약 `docs/contracts/F26-reservation-details-api.md` v1.0.

## 구현·인계

- FULL/SUMMARY exact DTO parser, no-store cookie GET, 잘못된 필드/회원 원본/응답 대상 불일치 거절. 취소 또는 교체된 요청은 AbortSignal을 무시하는 transport의 늦은 성공·실패까지 폐기한다.
- 공통 `ReservationDetailContent`/Reader를 native dialog와 `/reservations/:reservationId`에서 사용한다. 문서 제목은 정적 ‘예약 상세 · space-hub’; SSR 초기 보호 화면에 원문 없음. 편집/취소/참석자 편집 없음.
- 시간표만 detailLinks=1 사용, 기존 생성 dialog의 점유 조회는 기본 DTO 유지. FULL/SUMMARY 카드만 button, NONE/BLOCKED는 점유 note. 카드 진입 때 UI12 hint dismiss. 모바일 상세 button은44px; 데스크톱은 기존1px/분의 정확한 구간 높이를 보존하므로30분 카드는30px이다(root 조율). 가로 카드 전체와 키보드 Enter/Space로 진입한다. 타임라인 scale 재설계 없음.
- 계정/세션/대상 scope가 달라지면 이전 내용·참조를 렌더하지 않고 abort한다. focus/visible 복귀 때 상세만 다시 요청하며 dialog/body/시간표를 재생성하거나 스크롤을 초기화하지 않는다. 재검증 실패는 원문 제거,401/403/404는 해당 시간표 참조도 제거한다. polling/localStorage 없음. 기존 시간표의 현재시각 timer는 유지.
- 새 MEETING_ROOM 생성 폼만 제목/예약자 공개 안내와 publicSummary:true; 상담실/이전 클라이언트는 PRIVATE 유지 계약. 공개 의도 변경은 새 요청 키. 기존 저장 데이터를 변경하지 않는다.

## 실행·회차

작업 디렉터리 `/Users/jason/IdeaProjects/toy_project/space-hub/frontend`. Node24.22.3 / pnpm10.34.9 / Vite8.3.8. package 요구 Node24.22.2와 patch 차이 경고 발생; 설치/잠금 변경 없음.

| 범위 | 실행 | 결과 | 누적 |
| --- | --- | --- | --- |
| 계약·request lifetime·SSR·영향 단위 | `node --disable-warning=ExperimentalWarning --test tests/f26-reservation-detail.test.ts tests/f25-reservation.test.ts tests/f24-timetable.test.ts tests/ui12-slot-hint.test.ts` |20/20 PASS, 실패/skip0 |1회 |
| TypeScript | `pnpm typecheck` |PASS |1회 |
| production build | `pnpm build` |PASS,153 modules |2회 모두 PASS; 첫 성공 후 identity/query 참조 gating·데스크톱 geometry 최종 수정으로 artifact 갱신 필요 |
| diff 공백 | `git diff --check -- frontend` |PASS |1회 |

빌드 JS655.34kB/gzip173.46kB의 기존 번들500kB 경고는 남음. 코드 분할·의존성 변경은 범위 밖. 단위/SSR은 transport 대역이며 실제 권한/API·focus/키보드/스크롤·mobile/dark 브라우저 통합은 독립 QA에 인계한다. 전체 기존 test suite나 브라우저를 중복 실행하지 않았다.

실행 도구 오류 F26-FE-CWD-01: 최초 최종 편집 스크립트가 frontend cwd에서 frontend/ 접두 경로를 사용해 FileNotFoundError로 변경 전에 실패했다(1회). 이어진 build는 당시 소스로 성공했다. 절대 frontend root 경로로 고친 동일 편집2회차가 성공했고 최종 build2회차도 성공했다. 예방: 편집 root와 명령 workdir를 함께 대조하고 의존 명령을 실패 뒤 계속 배치하지 않는다. 제품 테스트 실패는0이며 같은 실행을 QA 실패로 중복 집계하지 않는다.

## 독립 QA 준비·선택자

앱 API/DB/fixture/환경을 생성·기동·재시작하지 않았다. 실제 API는 backend/root 준비가 필요하다. 생성된 `frontend/dist`는 최종 artifact이며 QA preview에 보존한다. Preview의 작업 폴더·캐시 쓰기는 frontend 소유자가 담당한다. Root/QA는 다른 역할 폴더에 쓰는 실행을 직접 시작하지 않고 소유자에게 요청한다. 5174 포트가 비었음을 확인한 뒤 frontend 소유자가 기존 `pnpm preview:qa`로 정적 preview를 시작했다(`http://127.0.0.1:5174/`). 첫 sandbox 실행은 listen EPERM으로 실패했고 같은 명령의 승인된 escalation 재실행으로 기동했다. QA의 fetch interception 검증용이며 API target/환경 수정 없음. 작업 소유 preview 프로세스는 root 완료 신호까지 유지 후 정상 종료한다. proxy 설정은 `frontend/config/proxy.ts` 참조. IntelliJ/수동 확인 전용 문서를 만들지 않았다.

- 데스크톱 카드: `button.timetable-event[aria-haspopup="dialog"]`, 접근성 이름 `<space name> 예약됨 HH:MM~HH:MM 예약 상세 보기`.
- 모바일 공간 선택: `#timetable-mobile-space`; 예약 상세: `button.timetable-mobile-detail` 이름 `예약됨 · HH:MM~HH:MM · 상세 보기`.
- 비공개/차단: `.timetable-event[role="note"]`, 버튼 없음. 제목/이름/명단은 시간표 DTO/카드에 없음.
- 상세 dialog: `dialog.reservation-detail-dialog`, 이름 `예약 상세`; 닫기 button `상세 닫기`, retry `상세 다시 조회`, 직접 링크 `예약 상세 페이지 열기`.
- 공통 내용: `.reservation-detail-content` / `<h3>` 제목, `dl` 공간·위치·시작·종료·예약자. FULL만 설명/참석자 section. SUMMARY는 제한 안내 note. nullable 제목/설명과 참석자0은 빈 상태 문구. CONFIRMED/취소·자정 다음날 날짜 표시 지원.
- 생성: `dialog.reservation-dialog`, form 이름 `단건 예약 생성`; MEETING_ROOM note에 ‘일반 회의실 예약의 제목과 예약자 이름은 승인된 모든 회원에게 공개됩니다.’. API 실제 body의 publicSummary를 함께 검사한다.

## 캐시·보존

소유 SSR cache는 `frontend/.cache/f26/ssr`; 테스트 Vite server는 finally에서 정상 종료했다. 완료 시 이 작업 전용 cache만 제거했다. 사용자/다른 태스크 프로세스·공유 캐시·node_modules·환경·DB는 건드리지 않았다. `dist`는 QA preview에 필요해 보존. 검증 기록/테스트 소스도 보존한다. README 영향(상세·직접 경로·공개 안내)은 root에 전달했으며 역할 경계상 root가 갱신한다.

최종 종료 기록: 독립 QA PASS 및 root의4개 screenshot 시각 검토 PASS 후 frontend 소유 preview 세션에 Ctrl-C를 보내 정상 중단했다. 소유 listener PID23560과5174 LISTEN이 모두 사라진 것을 확인했다. 기존 `.cache/f26`는 제거 상태이며 preview 실행에서 추가된 F26 전용 Vite 임시 파일은 없다. 공유 캐시·사용자 프로세스·dist·node_modules는 보존했다. 추가 test/build/format 실행 없음.
