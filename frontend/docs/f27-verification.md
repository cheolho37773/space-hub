# F27 frontend 개발 검증

최종 상태: 자동 QA 통과, 사용자 수동 수용 대기. 독립 QA 원본은 [F27 실행 기록](../../qa/reports/F27/runs.md)을 따른다. browser4 및 재사용2개 검증 그룹, API1의8개 그룹 통과를 root에서 인계받았다. 개발 담당 검증과 독립 QA 회차는 구분한다.

2026-12-22 · PLAN-047 v1.0 · `feat/92-member-participants` · 단일 frontend 소유자.

변경: 회원 검색 POST와 엄격한 최소 DTO 파싱, 회원 선택/제거·고정 예약자·정원 표시와 오류, 상세 열람 권한 안내, debounce/abort/응답 세대 검사, 기존 예약 생성과 정규화된 참석자 집합별 요청 키. 개인정보는 dialog 메모리에만 유지한다. 직접 입력은 F28 범위다.

## 실행 증거

- 실제 cwd: `/Users/jason/IdeaProjects/toy_project/space-hub/frontend` (개발 도구). 기존 Node24.22.3, pnpm10.34.9 wrapper. 의존성/환경/잠금파일 변경 없음.
- `pnpm typecheck`: 변경 후 1회 PASS. 변경 전 실수로 실행된 baseline PASS는 구현 검증과 구분.
- `node --disable-warning=ExperimentalWarning --test tests/f27-participants.test.ts tests/f25-reservation.test.ts`: 1회차10개 중9개 통과. 신규 테스트가 `authResponse`의 timeout 합성 AbortSignal에 원본과 동일 객체를 기대해 실패했다. 코드 결함이 아니라 테스트 가정 오류로 확인. 원본 controller abort가 전달된 signal에 전파되는지 검사하도록 최소 수정. 2회차10/10 PASS, 종료.
- 검사 범위: 최소 DTO/미정의 필드/잘못된 ID/중복/nullable 부서/페이지 경계, POST 본문·CSRF·no-store·abort 전파, 잘못된 입력 로컬 거절, 생략/빈 배열 키 호환, ID 소문자·정렬 집합별 유실 응답 재전송, 안전한 오류 문구. F25 기존6개 포함.
- `pnpm build`: 1회 PASS. 기존 chunk500kB 초과 경고 있음. 최초 테스트 실패 뒤에는 build가 실행되지 않았으므로 build 실패로 집계하지 않음.
- `git diff --check -- frontend`: PASS.
- 독립 실제 API/DB 및 브라우저 390/1440·light/dark·키보드 검증은 QA 담당 인계. 여기서 완료를 주장하지 않는다.

## 도구 경로 오류와 예방

F27-FE-CWD-01: 최초 쓰기 batch에 frontend cwd와 root 기준 `frontend/...` 상대경로를 함께 사용하여 파일 생성/수정 모두 ENOENT. 다른 파일 변경 없음. 실제 cwd와 상대경로를 대조해 root cwd에서 같은 승인 대상 쓰기를 실행하여 2회차 성공. 쓰기 전 도구 cwd와 파일 상대 기준을 함께 확인한다. 이 문제는 제품 QA 회차와 별도 도구 실행 오류다.

## 서비스·캐시 인계

- production preview (현재 종료됨) `pnpm preview`, loopback `http://127.0.0.1:43122/`, exec session35546. 사전 포트 조회에서 listener 없음. 권한 승인 후 시작하여 Vite URL 확인. root 인계 후 runtime QA 권한 승인 대기로 일시 중단. 소유 세션35546에 Ctrl-C를 보내 정상 종료(종료 코드130)했으며 lsof에서43122 listener 없음 확인.
- dist는 QA에 필요한 빌드 결과로 보존. `.vite`는12월4일 기존 캐시로 작업 소유 범위를 확인할 수 없어 보존. `.vite-temp`는 이번 실행 시각의 빈 디렉터리임을 확인하고 소유 서비스 종료 후 rmdir로 제거했다. 의존성/DB/비밀은 정리 대상 아님.
- root README 갱신은 orchestrator 담당. 수동 확인 전용 문서는 생성하지 않음.

권한 승인 후 기존 dist로 preview를 재개했고, 최종 자동 QA 통과 후 소유 PTY98988에 Ctrl-C를 보내 종료했다(pnpm 종료 코드1, 세션 닫힘). lsof에서43122 listener 없음 확인. 최종 실행이 생성한 빈 `.vite-temp`는 서비스 종료 후 rmdir로 제거했다. 남은 소유 프로세스 없음. 기존 `.vite`·dist·의존성과 증거는 보존했다. 서비스 재개·종료 과정에서 소스/환경 변경·재빌드·재테스트 없음.
