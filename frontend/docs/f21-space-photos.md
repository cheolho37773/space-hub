# F21 frontend 구현·검증 인계

기준: [PLAN-029 v1.1](../../docs/plans/PLAN-029-F21-space-photos.md), [사진 API 계약](../../docs/contracts/F21-space-photos-api.md). 담당 `frontend_f21`, 배정 GPT-6.1 Sol medium. backend→frontend→QA 직렬 인계이며 `frontend/**`만 변경했다. Git stage/commit/push, backend/env/DB 조작, 별도 사용량 수집은 하지 않았다.

## 구현 결과

기존 연결형 공간 상세 안에 첫 사진 대표 표시, 작은 순서 목록·선택 미리보기, 사진 없음·목록 오류·개별 내용 오류 구분을 추가했다. 기존 공간 작업 버튼·수정폼·단일 펼침 구조와 탭 수를 유지한다. 새 패키지는 없다.

접을 수 있는 사진 관리는 단일 JPEG/PNG/WebP 파일 선택·로컬 미리보기·명시 업로드/취소, 위아래 순서 변경·명시 저장/취소, 사진별 삭제 준비·확정/취소로 구성했다. 파일 선택만으로 쓰지 않는다. 최대 5장·5,000,000바이트를 클라이언트에서 먼저 검사하며 실제 이미지 검증은 backend가 맡는다. 업로드/정렬은 ACTIVE 부모·공간과 fresh 인증을 요구하고 삭제는 중지 자원도 허용한다.

기존 `authResponse`의 credentials same-origin/no-store/redirect error와 CSRF·인증 갱신 흐름을 재사용한다. multipart Content-Type은 직접 지정하지 않는다. exact6 DTO·position 연속/유일성·동일 부모의 정확한 상대 content 경로를 검사하고, content도 인증 fetch 후 blob URL로만 표시한다. 계정/부모/층/공간 전환·해제에서 요청 abort, 후기 응답 폐기, 이미지와 선택 파일 URL revoke, 확인·선택 상태 폐기를 적용한다. 토큰·사진을 영구 클라이언트 저장소에 기록하지 않는다.

사진 mutation 성공 후 사진 목록과 공간 단건을 함께 다시 조회하여 최신 공간 version을 부모 목록·상세에 반영한다. version 불일치·응답 유실 등 쓰기 실패는 추가 쓰기를 차단하고 명시 재조회를 요구한다. 자동 재전송은 없다. deletion-preview의 exact impact는 9필드이며 사진 건수와 접근 차단/물리 파일 정리 지연 안내를 추가했다. activation impact4는 변경하지 않았다.

## 변경 파일

- 신규 `src/features/buildings/photos.ts`: 엄격 DTO·파일 검사, 요청/쓰기/오류·blob 수명 controller.
- 신규 `src/features/buildings/SpacePhotos.tsx`: 상세 사진·관리 UI.
- `src/features/buildings/SpacePages.tsx`, `spaces.ts`: 상세 삽입·단건 최신 공간 반영.
- `src/features/buildings/deletion.ts`, `DeletionDialog.tsx`: impact9·사진 수·정리 안내.
- `src/app/styles.css`: 기존 테마 토큰, 44px·wrap·모바일 사진 스타일.
- 신규 `tests/f21-photos.test.ts`: 파일/URL/actor·쓰기 상태 경계 5검사.
- `tests/f20-spaces-deletion.test.ts`, `ui03-resources.test.ts`: 새 impact9 fixture·사진 summary 기대값.
- 이 문서. 총 11개 추적 대상 파일이다. dist·Vite cache·fingerprint는 비추적 생성물이다.

## 실제 검증·누적 회차

모든 명령 cwd는 `/Users/jason/sourceCode/space-hub/frontend`, 자동 retry0이다. backend의 기존 PASS scope는 반복하지 않았다. QA 단일 원본 `qa/reports/F21/runs.md`로 통합하며 동일 실행은 중복 집계하지 않는다.

| 범위 | 실제 명령 | UTC 시각 | 누적 결과 |
| --- | --- | --- | --- |
| 타입 | `pnpm typecheck` | 1차 정확 시작/종료 미수집, 06:18:31Z 이전 완료 | 1차 PASS. 직전 편집 실패로 예정 소수정 전 버전 검사임을 구분 |
| 최종 타입 | `pnpm typecheck` | 2026-11-30 06:19:04~06:19:05Z | 2차 PASS |
| 프로덕션 build | `pnpm build` | 2026-11-30 06:19:04Z | 1차 PASS. Vite 기존 단일 bundle >500kB 경고; 오류 아님 |
| UI 파일상태/권한전환 | `node --disable-warning=ExperimentalWarning --test tests/f21-photos.test.ts` | 2026-11-30 06:19:04Z | 1차 PASS 5/5 |
| 삭제 impact 변경 영향 | `node --disable-warning=ExperimentalWarning --test --test-name-pattern='F20 preview\|F20 폼/평문\|UI03 SPACE' tests/f20-spaces-deletion.test.ts tests/ui03-resources.test.ts` | 2026-11-30 06:19:57~06:19:58Z | 1차 PASS 3/3. 기존 전체 suite 반복 아님 |
| 공백·패치 | `git diff --check -- frontend` (저장소 cwd) | 정확 시각 미수집, 06:19:58Z 이후 | PASS |
| 대표 시각 | 미실행 | — | 0회, QA 담당 |
| native file picker | 미실행 | — | 0회. Node File/FormData 검사는 실제 OS 대화상자가 아님 |

UI 상태 검사 근거는 exact6/외부·쿼리·다른 부모 URL 거절, 중복·비연속 사진, 타입·용량, impact9·구형8 거절, 선택·취소 쓰기0, multipart CSRF와 Content-Type 미설정, 명시 upload/order/delete·단건4회 최신조회, stale/응답유실 쓰기1 이후 추가쓰기0·명시 reload, content 오류와 비어있지 않은 사진 목록 구분, inactive 삭제/fresh만료 차단, actor 전환 blob revoke·후기응답 폐기다. 모의 transport/합성 File과 Node blob 검증이며 실 HTTP·native decode·브라우저 관측과 구분한다.

마지막 테스트 파일의 `4/8→4/9`, summary dt `7→8` 및 사진 안내 assertion 갱신은 타입/빌드 이후 영향 검증 전에 반영했다. 제품 소스는 타입2/build1/UI-state1의 검사본과 같다. 해당 세 숫자/문자열 기대값만 바뀌어 제품 빌드와 타입 검사를 반복하지 않았다.

## 오류·개선 기록

기존 `F06-CWD-01` 재발: frontend cwd에서 `frontend/tests/...` 상대 경로를 쓴 Python 편집이 FileNotFoundError로 실패했고 같은 호출의 뒤 typecheck가 실행됐다. 편집 실패1, 의도한 소수정 미반영·소스 손상0이며 타입1은 실제 실행으로 집계했다. 원인은 작업 cwd와 경로 prefix의 중복 및 편집/검증을 같은 호출에 둔 것이다. 저장소 절대 cwd를 명시한 별도 편집2에서 성공을 회수·rg 확인한 다음 별도 type2를 실행하여 PASS했다. root에 즉시 전달했다. 편집 성공 회수 전 검증을 실행하지 않는 기존 Workflow 예방책을 그대로 적용한다. 새 QA 예산을 만들지 않았다.

## 독립 QA용 소유 웹

`lsof -nP -iTCP:5175 -sTCP:LISTEN`에서 LISTEN 없음(exit1)을 회수한 뒤 별도 호출에서 승인된 loopback 권한 경로로 실행했다.

- 명령: `pnpm dev:qa --host 127.0.0.1 --port 5175 --strictPort`
- URL: `http://127.0.0.1:5175/`
- 실제 node PID `81894`, cwd `/Users/jason/sourceCode/space-hub/frontend` 확인.
- exec session `36680`, frontend 소유. QA 종료 후 해당 소유 서비스만 정리한다. 사용자 5173/3100/9229·다른 5174 조작0.
- backend 소유 test API3001은 Origin5174만 허용한다. 5175의 UI 쓰기 검증은 route 대역으로 구분하고 별도 기존 실 API 증거를 재사용한다. Origin/CSRF guard 완화·가짜 헤더·실API 성공 위장은 금지한다.

source 최종 fingerprint는 Git 제외 `.cache/F21/source-freeze.json`에 기록한다. 테스트 합성 자격 정보 fixture는 읽거나 출력하지 않았다.

## 남은 검증·한계

QA는 개발자 PASS 범위를 반복하지 않고 실제 브라우저의 상세 통합/일반 사용자, max5, 공간·부모·계정 전환 중 URL/파일/확인 폐기, Light/Dark·360/1440·focus/44px·오류/정렬·삭제 상태를 추가 확인한다. 대표 합성 스크린샷은 최대4장이다. 브라우저 setInputFiles는 실제 OS file-picker 대화상자 검증과 구분한다. 현재 frontend는 브라우저 캡처0이다. 실 이미지 decode·업로드·암호화·journal·DB/권한의 backend 기존 결과와 합성 UI를 구분한다. F21-09 IntelliJ 실제 사용자 수용과 물리 정리 확인은 아직 미완료다.
