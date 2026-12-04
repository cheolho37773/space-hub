# F25 frontend 검증·인계

승인 PLAN-044 v1.0, feat/86-f25-single-reservation 기준. frontend 소유 범위만 변경하며 DB/API 쓰기 검사는 실행하지 않았다.

## 실행 기록

- 준비 오류 F25-FE-CWD-01: frontend 절대 workdir에서 파일 경로에 frontend/를 중복해 Python 편집/테스트파일 생성이 실패했다. 잘못된 편집 후 뒤에 배치한 typecheck1은 실행되어 PASS했으나 최종 변경 전 결과다. 파일 경로를 workdir 상대 경로로 수정하고 파일 실제 존재를 확인한 후 후속 검사를 분리했다. 예방: 편집과 검사를 의존 배치하지 않고 편집 성공/실제 파일 확인 뒤 검사한다.
- `pnpm typecheck` 1회 PASS(최종 변경 전), 2회 PASS(새 테스트·재시도 경계 포함). 로그 f25-typecheck-1.log / f25-typecheck-2.log.
- `pnpm build` 1회 PASS. 로그 f25-build-1.log. 엔진 지정24.22.2/실제24.22.3 경고, 기존 번들 크기 경고 있음.
- 신규/영향 단위1회: `node --disable-warning=ExperimentalWarning --test tests/f25-reservation.test.ts tests/f20-spaces-deletion.test.ts tests/f21-photos.test.ts tests/f22-operating.test.ts tests/ui03-resources.test.ts`: 42개 중41 PASS, F20 삭제 summary dt 개수1개 FAIL(18 실제/14 기존 기대). 로그 f25-tests-1.log. 원인 F25 계약의 신규 삭제 영향4종은 fixture와 parser에 반영했으나 SSR 기대 개수 누락. 새 계약18개로 기대 수정 후 실패 F20만 재검증한다. F25 6개·F21/F22/UI03은 PASS하여 반복하지 않는다.
- 네이티브 date min이 지난 날짜 replay를 막는 경계는 uncertain+동일본문인 경우만 form noValidate를 적용한다. 새 입력은 기존 클라이언트/서버 정책 검사 유지.

## 브라우저 인계

- 데스크톱 `.timetable-reserve-slot`, aria-label `공간명 YYYY-MM-DD HH:mm 예약`; 키보드 Tab+Enter로 연다.
- 모바일 `.timetable-mobile-reserve`의 `HH:mm 이 시간 예약`.
- `dialog.reservation-dialog`, form `aria-label="단건 예약 생성"`, label 예약 제목/예약 날짜/시작 시간/종료 시간/예약 설명, button 예약하기/예약 닫기.
- 초안 닫기: 초안 버리고 닫기/계속 작성. 처리 중 변경·닫기 차단. 정상 닫기는 호출 버튼 복귀, 충돌/성공 재조회로 버튼이 없으면 안정된 시간표 heading fallback.
- 409 팝업·입력 유지 + 현황/시간표 재조회. 네트워크 유실은 같은 본문/키로 명시 재시도, 날짜 경계 이후에도 결과 확인 가능. 계정 또는 CSRF 세션 토큰 변경 시 초안/키 폐기.
- 현황은 기존 F24 API를 선택 층에서 pagination하며 공간 찾기, 날짜 변경 시 abort/폐기. 다음날은 구분 표시. 실패는 빈 목록으로 표시하지 않는다.
- 성공 안내는 공간·실제 한국 시작/종료 날짜시간 및 본인 중복 warning. 필터/날짜와 내부 scroll memory 유지, 현재 조건에 공간이 없어져도 안내 보존.
- 독립 QA에서 실제 브라우저/모바일/다크/접근성/자정 경계 검증 필요. 프론트 개발 검사에 실제 DB/API 검증이나 사용자 수용 PASS를 포함하지 않는다.

## IntelliJ 수동 확인

기존 경로/feat/86-f25-single-reservation. 사용자43122 프론트 프로세스는 건드리지 않았다. backend/package.json start:dev(43121) → frontend/package.json dev(43122), 각 폴더 Run 작업 디렉터리를 유지한다. 공용 DB migration/계정·환경 준비 결과는 backend 인계를 따른다. 승인 회원으로 http://127.0.0.1:43122/timetable 에서 조회 후 미래 빈칸→제목→예약하기→확정·점유 확인. 실제 예약 변경/취소는 후속 기능이며 사용자 생성 자료는 자동 삭제하지 않는다. 종료는 본인 IntelliJ Run의 Stop. 자세한 통합 안내는 ../../docs/f25-intellij-check.md.

루트 README는 root 소유이며 새 예약 생성 기능/화면·실행상태 반영 필요를 전달한다.

## 최종 결과

- `pnpm typecheck` 3회 PASS: 2회 후 추가된 native replay noValidate 경계를 포함한 최종3회, 해당 범위3회 한도 소진. 로그 f25-typecheck-3.log.
- `pnpm build` 2회 PASS: 최종 native replay 경계 포함. 로그 f25-build-2.log.
- 실패 영향 범위만 `node --disable-warning=ExperimentalWarning --test tests/f20-spaces-deletion.test.ts` 2회차 11/11 PASS. 로그 f25-f20-tests-2.log. F25/F21/F22/UI03 최초 PASS 결과는 재사용했다.
- `git diff --check -- frontend` whitespace 검사 PASS. 신규 패키지·설치·환경변수·기동/중지·DB변경 없음.

변경 12파일: src/app/styles.css, src/features/buildings/{ReservationDialog.tsx,reservation.ts,TimetableGrid.tsx,TimetablePage.tsx,deletion.ts}, tests/{f25-reservation,f20-spaces-deletion,f21-photos,f22-operating,ui03-resources}.test.ts, docs/f25-verification.md. 빌드/검사 로그는 frontend/docs 안의 비추적 .log로 보관했다.

## 후속 CSS 보완과 추가 검증 승인

- 독립 브라우저 QA에서 예약 칸의 `.sr-only` 문구가 화면에 노출됨을 확인했다. `.timetable-table .sr-only` 범위에만 1px/absolute/clip-path/overflow hidden 시각 숨김을 추가했다. `pnpm build` 누적3회차 PASS, f25-build-3.log. 타입 검사 추가 실행 없음.
- PLAN-044 §14 v1.1 사용자 “CSS 보완·최종 추가 검증 승인”에 따라 `.reservation-time-fields select`만 기존 공통 선택필드와 같은 폭/최소폭/여백/테두리/색상/폰트로 보완했다. `min-height: 44px`은 기존 `.timetable-mobile select`의 최소 높이와 동일하며 모바일 조작 영역을 확보한다.
- 승인 범위는 CSS 보완과 build 추가1회(누적4회차)다. 타입 검사·소스 정책·서버·환경·사용자 IntelliJ/Vite 프로세스 변경 없음. 결과는 아래 기록한다.
- `pnpm build` 승인된 누적4회차 PASS(exit0), 로그 f25-build-4.log. 기존 번들 크기/Node patch 버전 경고 외 실패 없음. 성공 후 즉시 종료하며 추가 빌드·타입 검사 없음. 독립 QA 최종 browser4는 QA 담당에게 인계한다.
