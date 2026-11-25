# F19 건물별 층 frontend 인계

기준: 사용자 승인 [PLAN-023 v1.0](../../docs/plans/PLAN-023-F19-floor-management.md), [확정 API](../../docs/contracts/F19-floors-api.md), [backend 동결 인계](../../backend/docs/f19-floors.md). 기존 frontend 담당/thread·Sol medium·frontend/** 소유 범위를 유지했다. backend/common/QA·실제 .env·사용자 프로세스·기존 staged 변경/Git·개별 사용량 기록은 변경하지 않았다. 개발/모의 검사와 독립 QA·사용자 수용은 구분한다.

## 변경 파일·화면

- 신규 `src/features/buildings/floors.ts`: 일반/관리 decoder, 부모별 요청·조회/쓰기 가드·generation/abort·충돌/불확실성 표시.
- 신규 `src/features/buildings/FloorPages.tsx`: 층 목록/단일 등록·수정 폼, 코드포인트 검증·이름/순서 label·읽기 전용 안내.
- `src/features/buildings/BuildingPages.tsx`: 기존 관리 상세5탭(기본 정보/위치 안내/층/운영 상태/변경 이력), 일반 상세2탭(건물 안내/층) 연결. 기존 헤더·정보/위치 내용과 UI02 상단은 보존했다.
- `src/app/styles.css`: 관리5열 탭과 기존 모바일2열, 일반2열·층 전용 목록/폼/상태 안내만 추가. 기존 의미 토큰을 사용하며 Light/Dark 고정색 추가0이다. 직접 자식은 floor-list-item의 정보 div와 축소되지 않는 수정 버튼이며 공통 application-fields를 재사용하지 않는다.
- 신규 `tests/f19-floors.test.ts`. 기존 `tests/f18-buildings-ui.test.ts`는 추가된5탭/키보드 끝 인덱스 기대만 정정했고 기존 전체 묶음은 실행하지 않았다. 별도 문서가 이 파일이다.

일반은 서버 정렬 순서의 이름 목록만 조회하고 관리 순서/수정 버튼을 표시하지 않는다. 관리 폼은 등록 또는 선택 층 수정 하나만 열며 이름·표시 순서만 입력한다. 이름은1~100 Unicode 코드포인트(공백 정리 기준), 순서는0~9999 정수·기본0이다. HTML maxlength로 UTF-16 상한을 강제하지 않는다. 자유 표시명/B1·별관을 허용하고 같은 순서도 허용한다. 소속 건물·id/version·층 상태·이동/삭제·공간/예약 수는 입력/표시하지 않는다. 이력 UI/API는 추가하지 않았다.

층 탭 **진입 시 자동 조회**, 새로고침은 첫 페이지를 읽으며 더 보기는 서버 cursor를 그대로 보낸다. 탭을 떠나면 컴포넌트/controller를 해제해 요청/폼/캐시를 폐기하므로 재진입 시 최신 첫 페이지를 다시 읽는다. 건물 선택/id/version 변경과 계정/권한 변경도 이전 응답을 버린다. 처음 상세를 열 때 층 탭 외에는 층 GET0이다. 관리/일반 tablist는 기존 APG Left/Right/Home/End·roving tabindex·고유 tab/panel 연결을 유지한다.

## DTO·동작과 보호

일반 Floor는 `{id,buildingId,name,sortOrder}`, 관리만 version/createdAt/updatedAt을 추가한다. 일반 decoder는 관리/내부 필드가 섞이면 거절한다. 모든 항목과 쓰기 결과의 buildingId를 현재 부모와 비교하고 PATCH 대상은 현재 목록의 id/version과 일치해야 한다. public API는 `/api/buildings/:buildingId/floors`, admin은 `/api/admin/buildings/:buildingId/floors`이며 GET body0이다.

POST exact `{name,sortOrder}`→201 `{floor}`, PATCH exact `{name,sortOrder,expectedVersion}`→200 `{floor}`를 구분한다. current version으로 같은 값을 PATCH해 서버의 no-op/version 유지 판정을 보존하며 Building.version은 갱신하지 않는다. cursor는 해독/재생성하지 않고 parent·actor·일반/관리 scope를 바꾸면 폐기한다. 서버의 sortOrder/createdAt/id 순서를 유지하며 클라이언트가 숨겨진 createdAt을 추정 정렬하지 않는다. live pagination의 중복 id만 합치며 snapshot을 보장하지 않는다.

관리 읽기는 기존 MFA 완료면 fresh 만료와 무관하게 허용한다. 쓰기만 기존 canReadBuildings/isFresh·ACTIVE 부모와 현재 session ready/busy/logoutUncertain를 검사하며 일반/SELF_ONLY/F11/RECOVERY/MFA 미완료는 쓰기/관리 읽기를 차단한다. DEV_SESSION/GOOGLE_TOTP를 재사용하고 새 재인증/API를 만들지 않는다. 비활성 부모는 관리 읽기와 안내만 제공한다.

409(동명/버전)·응답 유실/5xx·쓰기 결과 파싱 실패는 자동 재전송0, needsReload로 변경을 차단하고 명시 새로고침 뒤 현재 목록으로 다시 결정한다. BUILDING_STATE_CONFLICT는 parentChanged를 별도 유지해 층 목록만 다시 읽어 변경 버튼을 재활성화하지 않고 건물 목록 재확인/다시 선택을 요구한다. 성공 쓰기는 확인된 메시지와 함께 첫 페이지부터 읽는다. 성공 뒤 읽기 실패를 새 쓰기 성공 여부로 추측하지 않으며 POST/PATCH를 다시 보내지 않는다.

controller는 plain native transport 호출·same-origin/no-store/기존 CSRF를 재사용한다. 탭/건물 해제·session 통지는 generation을 증가시키고 GET/POST를 abort한다. 후기 응답/후속 조회·폼 완료 처리는 같은 generation만 수용한다. 폼 선택도 현재 AuthState 참조에 묶어 계정이 바뀐 첫 렌더에 이전 입력을 표시하지 않는다. 실제 서버의 원자성/권한·기한은 backend 책임이며 클라이언트가 확정하지 않는다. 이름은 React 평문이고 저장소/로그/브라우저 URL에 쓰지 않는다.

## 실제 검증·누적 회차

cwd `/Users/jason/sourceCode/space-hub/frontend`. 실제 package scripts/테스트 파일·DTO/리터럴 fixture·strip-only 구문·201/200·시간 표시/폼 초기화·tab count·CSS 직접 자식/두 테마를 첫 실행 전에 대조했다. 새로 표시하는 시각은 없으며 기존 건물 시각의 Asia/Seoul formatter를 유지했다.

| 범위 | 실제 명령 | 회차·결과 |
| --- | --- | --- |
| 타입 | `pnpm typecheck` | 최초1 PASS |
| 신규 선택 | `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 tests/f19-floors.test.ts` | 최초1:9건 중8 PASS/제한 세션 fixture1 FAIL |
| 실패 항목만 | `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 --test-name-pattern='비활성 부모와 만료 RECENT' tests/f19-floors.test.ts` | 해당1건2차 PASS,통과8건 반복0 |
| 번들 | `pnpm build` | 최초1 PASS,130 modules |
| 소유 QA 웹 | `pnpm dev:qa > .cache/f19/vite.log 2>&1` | 최초1 ready70ms |

실패 원인은 제한 세션 대역에서 access만 바꾸고 F11 flag/expiry·SELF_ONLY user.status·RECOVERY/MFA assurance/fresh 조합을 일치시키지 않아 기존 strict parseAuth가 요청 전에 거절한 것이다. 제품 코드는 수정하지 않고 기존 정책대로 명시 AuthState[] 대역을 최소 정정했다. 해당 항목만2차로 성공 후 종료했고 타입/나머지8건은 재사용했다. 새 원인으로 회차를 초기화하지 않는다. 이후 최종 build1 PASS다.

선택 검사는 일반/관리·부모 decoder/순서/Unicode 경계, 일반 GET/cursor/순서 보존, 비활성 부모·fresh 읽기/쓰기 분리·제한 세션 요청0, exact 생성/PATCH/CSRF와 no-op/부모 version 보존,409/503/부모 상태 충돌과 명시 재조회, 잘못된 write200/201·타 부모·이전 version 차단, GET/POST abort/후기 폐기, 평문·서버 소유 필드 미입력·공용5/2탭 초기 렌더를 확인했다. SSR은 단일 직렬 runner/cache `.cache/f19/ssr`를 사용했다. 기존 auth/Google/CSRF/UI02·F18 전체 suite는 반복하지 않았다.

build는 exit0이나 JS minified503.79kB로 Vite 기본500kB chunk 권고 경고1개가 있다. 기능/타입 실패는 아니며 이번 범위를 넘어 code splitting·설정 변경/재빌드를 추가하지 않았다. 성능/전체 접근성 인증을 주장하지 않는다.

## 실제 DOM·QA 인계

- 경로는 기존 `/buildings`, `/admin/buildings` 그대로다. 목록에서 건물을 선택한 뒤 tab 이름 ‘층’으로 진입한다.
- 관리 `tablist[aria-label="건물 상세 영역"]`5개, 일반 `tablist[aria-label="건물 안내 영역"]`2개. useId controls/labelledby·기본 정보/건물 안내가 최초 선택이며 층 컨텐츠는 선택 시만 마운트한다.
- `.floor-section`, `ul[aria-label="층 목록"]`/`.floor-list-item`. 관리 행에 ‘표시 순서’와 `button[aria-label$="층 수정"]`; 일반에는 이름만 있다.
- ‘층 목록 새로고침’은 form을 닫고 첫 페이지 GET, ‘층 더 보기’는 nextCursor 때만 노출한다. ‘층 목록을 불러오고 있습니다…’/‘등록된 층이 없습니다.’/요청 오류·불확실성 문구를 구분한다.
- ‘층 등록’→`form[aria-label="층 등록"]`, 행 수정→`form[aria-label="층 수정"]`. 입력 name=floorName(층 이름), name=sortOrder(표시 순서)·기본0/min0/max9999/step1. ‘층 등록 확정’/‘층 정보 저장’/‘층 입력 취소’. 한 번에 폼 하나이며 등록/수정 floor/version key를 분리한다.
- 비활성 건물은 읽기 안내와 disabled 등록/수정. RECENT 만료는 읽기를 유지하고 기존 계정 보안 인증을 안내한다. 409/불확실 뒤 명시 조회를 요구하며 변경을 막는다. 내부 id/version/nameKey나 사용 수/F20/F34는 표시하지 않는다.
- 필요한 대역은 기존 strict AuthState/Building DTO와 위 Floor/ManagedFloor·items/nextCursor·201/200 floor,409/404/503 오류다. parent마다 floor.buildingId가 일치해야 하고 서명 cursor는 opaque 문자열로 취급한다. backend 실제 fixture 서명·실HTTP는 backend/QA 소유이며 frontend는 비밀을 읽거나 복제하지 않았다.

소유 웹 `http://127.0.0.1:5174`: **PID76683/exec84313**, cwd frontend/node Vite --mode qa, 로그 `.cache/f19/vite.log`, ready70ms. 빈 포트/명령·cwd를 확인하고 known loopback 권한 맥락으로 최초 준비했다. HTTP 준비 중복0이며 사용자5173/3000/9229는 조작하지 않았다. 기존 QA proxy는 backend 소유 API3001 PID71642(wrapper71640)/exec44822 인계를 따른다. frontend가 backend를 시작/종료하지 않는다.

제품 source는 위 검사 상태로 동결했다. [QA 누적 원본](../../qa/reports/F19/runs.md)은 QA가 작성하며 실제 PG 추가 관계/동시성·브라우저 native/지연계정·1440/360/Light·Dark 시각·사용자 수용은 아직 대기다. 독립 QA 완료 통보 뒤 본인 소유 웹만 정리한다. backend dev migration은 완료되어 사용자가 IntelliJ backend를 재실행할 수 있다는 소유자 인계를 받았으나 frontend가 기동/사용자 수용 완료를 주장하지 않는다.

## 독립 UI QA·소유 서비스 마감

[QA 원본](../../qa/reports/F19/runs.md)의 UI 최초1회 PASS(exit0,2026-11-25T07:06:26.056Z)를 인계받았다. workflow/errors/late, 첫 층 GET/재진입·등록201/PATCH200·빈값/409/503/parentChanged·일반 조회/만료 인증 읽기 전용·실제 취소/다른 계정 editor 폐기를 확인했고 QA가 PNG4장을 직접 시각 검토해 PASS했다. 브라우저는 API 전체 대역이며 실제 API 전송0이다. 기존 개발 통과 범위·검사/build/HTTP는 추가 실행하지 않았다.

모든 QA Chrome/profile/대역 요청 사용 종료 뒤 본인 소유 PID76683의 cwd/frontend·node Vite --mode qa·5174 listener를 재확인하고 SIGTERM1회로 정상 종료했다. exec84313 exit143·5174 listener 없음이다. 사용자5173/3000/9229 및 backend API는 조작하지 않았다. 추가 제품 수정·검사/build/HTTP/서비스 재시작0이다.

**사용자 IntelliJ 수용은 대기**이며 F19 전체 완료로 표시하지 않는다. 실제 등록/순서 수정·일반 조회의 사용자 확인과 backend API 정리는 각 사용자/root·backend 소유 후속이다.
