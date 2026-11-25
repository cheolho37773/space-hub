# UI02 상단 계정 메뉴·테마 인계

기준은 사용자 승인 [PLAN-021 v1.2](../../docs/plans/PLAN-021-UI02-account-navigation.md)다. 기존 frontend 담당 GPT-6.1 Sol medium/thread·frontend/** 소유 범위를 유지했다. backend/DB/API/의존성/실제 .env/Git/staged font·사용자 프로세스·별도 사용량 수집은 변경하지 않았다. 개발·독립 QA 결과와 사용자 수용을 분리하며 AC12 확인 전 전체 완료로 표시하지 않는다.

## 변경 파일·고정 동작

- `src/features/navigation/AccountControls.tsx`: 기존 계정 링크 조건을 옮긴 상단 disclosure, 사용자 요약·직접 로그아웃. 일반 anchor 탐색이고 menu/menubar role을 추가하지 않는다.
- `src/features/auth/AuthPages.tsx`: AuthNavigation에서 계정 링크/사용자 요약/로그아웃을 제거하고 운영 관리·익명 로그인만 유지한다.
- `src/app/App.tsx`: Shell 상단에 ThemeSwitch·AccountControls를 연결하고 모바일 전체 메뉴와 동시 열림을 방지한다. 기존 보호 bootstrap/비밀번호 최초 변경/MFA redirect 순서는 그대로다. bootstrap fallback에도 테마 버튼만 제공한다.
- `src/app/theme.ts`, `ThemeSwitch.tsx`, `public/theme-init.js`, `index.html`: 테마 enum/적용/저장·상단 전환·앱 이전 외부 초기화.
- `src/app/styles.css`: 기존 고정 색상을 의미별 토큰으로 정리하고 두 테마·상단 정렬/disclosure/모바일 스타일을 추가한다. 기존 본문 구조/업무 컴포넌트는 수정하지 않는다.
- `src/shared/ui/Icon.tsx`: 기존 아이콘 방식에 sun/moon 두 개만 추가한다.
- `tests/ui02-theme.test.ts`, `ui02-navigation.test.ts`: 정책/초기화/대표 대비·예외·상태별 링크/SSR 보호 검사를 추가한다.

### 계정 상태 매트릭스

| 상태 | 기존 조건을 보존한 계정 항목 |
| --- | --- |
| 일반 직접/양수단 ACTIVE | 내 계정·내 계정 상태·로그인 수단 관리·비밀번호 변경 |
| Google 전용 ACTIVE | 내 계정·내 계정 상태·로그인 수단 관리(직접 비밀번호 변경 없음) |
| 운영자 | 위 보유 수단 조건+계정 보안, MFA 미완료도 기존 보안 진입 유지 |
| pending/rejected | 내 계정·내 계정 상태·보유 비밀번호 변경. 실제 페이지 제한/redirect는 기존 그대로 |
| PASSWORD_CHANGE_ONLY | 내 계정 상태·비밀번호 최초 변경만 |
| RECOVERY_ONLY | 로그인 수단 관리 숨김. 기존 내 계정/상태·보유 비밀번호·MFA 조건 유지 |
| 익명 | 상단 사용자/로그아웃/팝업 없음, 기존 사이드 로그인 링크 유지 |
| ready 전/busy/logoutUncertain | auth.user 값보다 우선해 사용자 요약/계정 링크/로그아웃 숨김. 기존 AuthNotice/명시 확인 유지 |

로그아웃은 상단 버튼 하나가 기존 `controller.logout()`만 호출한다. 새 API/refresh 호출이나 별도 인증 상태를 만들지 않는다. controller가 동기적으로 busy/개인정보 숨김을 통지하며 중복 호출을 차단한다. AuthNotice의 기존 불확실 상태 재확인 동작은 유지했다.

팝업은 `{현재 AuthState 참조, 현재 경로}`가 일치할 때만 열려 새 계정/다른 경로의 첫 렌더에 이전 펼침을 노출하지 않는다. 모든 직접 URL 진입은 닫힘이다. 링크 선택·route/auth 변화·불확실 상태·바깥 pointerdown·바깥 focus 이동·Escape로 닫힌다. Escape만 trigger로 초점을 돌리고 바깥 클릭/포커스는 대상 초점을 유지한다. 메뉴 펼침은 메모리만 사용한다. 모바일 전체 메뉴를 열면 팝업을 닫고, 계정 trigger를 열면 전체 메뉴를 닫는다.

경로 강조는 `/account`에 end를 적용해 비밀번호 페이지와 중복하지 않는다. 로그인 수단 완료는 로그인 수단 관리에 대응한다. 계정 보안은 MFA/복구/복구코드의 세 경로에 대응한다. 설치된 Router NavLink가 비중첩 recovery-codes의 aria-current를 제거하므로 이 항목만 Router Link+명시 aria-current를 사용하고 나머지는 NavLink다. 실제 href는 기존 보안 경로이며 새 권한/route를 추가하지 않는다.

## 테마 정책·색상 coverage

`space-hub.theme`의 `light`/`dark`만 localStorage에 저장한다. 저장값 없음·손상·getter/getItem 차단은 라이트이며 OS 다크와 무관하다. 사용자/이메일/토큰/팝업 상태는 저장하지 않는다. 저장 실패에도 현재 페이지 전환을 적용하고 인증 상태에 영향을 주지 않는다. 계정 교체/로그아웃에도 브라우저 공통 선호를 지우지 않는다. storage 이벤트는 이 키 또는 clear만 수용하며 다른 storage area는 무시하고 잘못된 값/삭제는 라이트로 돌아간다.

head의 blocking same-origin `/theme-init.js`가 앱 module 전에 html data-theme·inline 배경/color-scheme·theme-color를 적용한다. 초기화는 저장값을 읽기만 하고 새 값을 쓰지 않는다. 런타임은 같은 enum/기본색 정책을 사용한다. light `#F7F8FA`, dark `#12151D`이며 초기화/런타임 동등성을 VM 검사로 확인했다. 생산 dist에도 동일한 초기화 파일과 앱보다 앞선 참조가 존재한다. 실제 브라우저 첫 paint는 독립 QA가 관측하며 모든 기기의 flash 100% 제거를 주장하지 않는다.

CSS의 canvas/surface/ink/muted/line, accent와 실제 작업 버튼 action/on-action, control/input border, hover/selected/raised/neutral surface, success/warning/error, focus/selection/shadow를 의미별로 정의했다. 라이트는 UI01 보라/주황/neutral를 유지하고 유사한 세부 tint는 같은 역할 토큰으로 정리했다. 다크는 본문에 밝은 neutral/보라를 쓰고 밝은 보라 작업 버튼 위에는 어두운 글자를 사용한다.

홈/로그인/가입·완료/계정 상태·재신청/비밀번호/초기화/회원 심사·관리/건물/로그인 수단/내 계정·개인정보/MFA·복구/서비스 상태의 기존 CSS 색상 구간을 모두 토큰으로 연결했다. Google 공식 버튼의 흰 바탕·글자·로고/hover 색과 `.mfa-qr` 흰 바탕만 고정색 예외로 남겼다. 브랜드 마크의 보라/흰색도 양쪽 테마에 동일한 의미 토큰으로 유지한다. 전체 invert·이미지 필터·QR/OTP/복구코드 렌더 동작 변경0이다. textarea 배경/placeholder·native color-scheme·checkbox accent도 적용한다. 대표 본문/보조/선택/작업/상태/placeholder 조합은 두 테마 모두4.5 이상, 입력 테두리/카드 바탕은3 이상을 계산했다. 이는 대표 조합 검사이며 전면 WCAG 인증이 아니다.

## 실제 개발 검증

cwd `/Users/jason/sourceCode/space-hub/frontend`. 실제 package scripts·파일을 확인하고 편집 완료와 실행을 분리했다. 첫 검증 전에 권한 fixture/SSR·enum·초기화/저장 오류·단일 logout·직계 flex/고정색 예외·대표 대비/문구/가독성을 대조했다. 기존 인증/DB/전체 기능 suite는 반복하지 않았다.

| 범위 | 실제 명령/대상 | 회차·결과 |
| --- | --- | --- |
| 타입 | `pnpm typecheck` | 최초1 PASS |
| UI02 선택 | `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 tests/ui02-theme.test.ts tests/ui02-navigation.test.ts` | 최초1,6건 PASS |
| 번들 | `pnpm build` | 최초1 PASS,128 modules |
| 소유 QA 웹 시작 | `pnpm dev:qa > .cache/ui02/vite.log 2>&1` | 최초1 ready71ms |
| SPA 준비 | `GET http://127.0.0.1:5174/login` | 최초1 HTTP200,root/theme-init/Vite 마커 true |

선택 검사는 OS 다크 비의존/손상·차단된 저장소/초기화와 런타임 적용 일치/같은 enum key만 저장/생산 참조 순서 정책, 두 테마 대표 대비/고정색 예외, 상태별 링크/보안 별칭 aria-current 1개/닫힌 직접 진입/부트스트랩 정보 미노출을 확인했다. SSR은 단일 runner·직렬 `.cache/ui02/ssr`를 사용했다. 첫 개발 인계 때 실제 키보드·outside/초점·storage 이벤트/다른 탭·로그아웃/모바일/첫 paint/시각은 독립 QA 후속으로 분리했다. 최종 결과는 아래와 같다.

## 실제 DOM·QA 준비 인계

- 상단 `.workspace-bar`, `.workspace-actions`, `.top-account-actions`. 사용자 요약 `.top-account-copy`, 아바타 `.account-avatar`. 긴 문자열은 시각 말줄임하되 trigger의 접근 가능한 이름에는 현재 이름/이메일을 유지한다. 합성 이메일만 사용하고 캡처에서 마스킹한다.
- `button.account-trigger[aria-label^="나의 계정"]`·aria-expanded/aria-controls. popup id는 useId 기반으로 aria-controls를 읽어 찾는다. `.account-popover[hidden]`에는 하위 nav/링크를 렌더하지 않는다.
- 열린 `nav[aria-label="나의 계정 메뉴"]`의 `.account-link`, 현재 링크 `[aria-current=page]`/`.account-link--active`. Enter/Space로 trigger, Tab/Shift+Tab으로 실제 링크, Escape 복귀. 앱 전용 menu key 모델은 없다.
- 로그아웃은 `button.top-logout`, 항상 직접 표시되며 popup 안에는 없다. 로그인 상태/ready 확인 후만 존재한다. 기존 `.navigation-logout`, `.sidebar-account`, 계정 사이드 링크는 렌더하지 않는다.
- `button.theme-switch`의 이름은 ‘현재 라이트 모드 · 다크 모드로 전환’ 또는 반대다. bootstrap fallback에도 하나만 제공한다. html[data-theme], html.style.colorScheme, meta[name=theme-color]로 동작을 확인한다.
- 모바일 전체 메뉴는 기존 `button.menu-toggle[aria-controls=workspace-navigation]`. 계정과 동시 열림0, Escape의 trigger 초점은 각각 독립이다.
- 상단은 desktop 같은 행/우측 정렬, 모바일 auto 높이·필요한 행을 쌓는다. logout/theme/avatar는 shrink0/nowrap, 사용자 사본만 축소한다. popup은 상단 action 그룹 오른쪽 기준이며 width/max-height 제한을 둔다.

QA는 기존 strict AuthState의 PASSWORD/GOOGLE/양수단·운영자/MFA·SELF_ONLY·PASSWORD_CHANGE_ONLY·RECOVERY_ONLY·익명/불확실 합성 DTO를 재사용한다. 새 DTO/API는 없다. 모든 `/api` 요청을 전송 전에 대역 처리해야 하며 실제 backend·DB·Google 준비는 필요 없다. 정상/불확실 logout도 기존 endpoint의 합성 응답만 사용한다. 기본 상한은 동일 scope 최초 포함3회·자동 retry0이며 개발 PASS 범위를 반복하지 않고 독립 UI/경계·대표 시각에 집중한다.

소유 웹 `http://127.0.0.1:5174`: **PID36723/exec66169**, cwd frontend, node Vite `--mode qa`, 로그 `.cache/ui02/vite.log`. 포트가 비어 있음을 확인하고 알려진 loopback 권한 맥락으로 처음부터 시작했다. proxy 설정은 기존 QA3001이지만 QA는 모든 API를 대역하므로 backend를 기동하지 않는다. 사용자5173/3000/9229를 조작하지 않았다. QA 종료 통보 뒤 frontend owner가 본인 서버만 정리한다.

현재 제품 source는 위 최초 PASS 상태로 동결한다. [독립 QA 원본](../../qa/reports/UI02/runs.md)은 QA가 작성하며 실제 화면/키보드·첫 paint/대역 logout 결과는 아래 QA 인계를 반영하며 사용자 IntelliJ 수용(AC12)은 대기다. 실제 개인정보/OTP/QR/복구코드를 캡처하지 않았고 개발자가 브라우저 사진을 중복 촬영하지 않았다.

최초 문서 정적 검사1회 시점: 로컬 링크2개 중 계획 링크는 존재하고 QA 원본은 담당자 작성 대기라 아직 존재하지 않는다. 코드 블록 짝·표 구조를 확인했으며 이 예정 링크를 현재 존재하는 PASS 근거로 인용하지 않는다.


## 독립 QA 최종 인계·서비스 종료

[QA 누적 원본](../../qa/reports/UI02/runs.md) 기준 popup/인증 상태·로그아웃/theme/전체 색상 coverage의 필수 독립 범위는 PASS로 인계받았다. native 키보드·모바일 계정 팝업/긴 사용자 정보·상호 닫힘, 실제 peer-tab storage 동기화·초기 paint 관측, 구현20경로×2모드의 computed style/대표 대비·최대8장 시각 검토를 포함한다. API는 모두 합성 대역이며 backend/실DB/실Google 검증으로 확대하지 않는다. QA 준비/촬영·401 기대 정정의 최초 실패와 부분 후속 회차는 QA 원본에서 보존한다.

Google 버튼의 최초 dark 이미지 판독은 QA가 같은 원본을 다시 직접 확인해 로고/검은 문구가 정상임을 정정했다. 파일 덮어쓰기/추가 촬영0이며 폰트 준비 가설을 철회했고 coverage2는 실행하지 않았다. frontend도 해당 기존 PNG에서 정상 표시를 확인했다. 이 과정에서 제품 수정·타입/test/build 추가 실행0이다.

모든 QA Chrome/profile·peer 탭·대역 요청 사용 종료를 확인한 뒤 frontend 소유 PID36723의 cwd/frontend·node Vite --mode qa·5174 listener를 재확인해 SIGTERM1회로 종료했다. exec66169 exit143,5174 listener 없음이다. 사용자5173/3000/9229 및 다른 프로세스는 조작하지 않았다. 새 서버/HTTP/빌드/테스트 실행0이다. QA 원본 링크는 최종 인계 시점에 존재하며 해당 소유자가 상세 기록을 마무리한다.

**AC12 사용자 IntelliJ 수용은 대기다.** 상단 메뉴·로그아웃·모바일 및 두 모드/새로고침/로그인 전후 선호를 사용자가 확인하기 전 UI02 전체 완료로 표시하지 않는다.

## 사용자 추천안 수용 후 상단 후속 보완

사용자 ‘추천한 내용으로 수정해주세요.’를 반영한 PLAN-021 §1 후속 설계에 따라 `AccountControls.tsx`, `ThemeSwitch.tsx`, `styles.css`, `tests/ui02-navigation.test.ts`와 이 문서만 보완했다. auth 조건/route/handler/CSRF·테마 저장 정책·초기화·타 화면 색상은 변경하지 않았다. 기존 CSRF01 backend 작업·사용자 프로세스/Git/usage도 변경하지 않았다.

계정 trigger는 아바타·한 줄 이름·화살표만 표시한다. 이름의 원문을 변경하지 않고 CSS ellipsis로 제한한다. 이메일은 trigger의 접근 가능한 이름에는 유지하지만 시각 자식에서는 제거했다. **팝업이 열린 때에만** `.account-popover-summary`가 전체 이름 strong·이메일 small을 표시하며 긴 문자열은 카드 안에서 자연스럽게 줄바꿈한다. 기존 링크/닫기/초점·계정 변경 동작은 동일하다.

ThemeSwitch는44px icon-only 버튼이며 현재/전환 모드의 동일한 aria-label과 title을 제공한다. 상단 세 컨트롤은44px 높이·9px 곡률을 공유한다. 계정 평상시 테두리는 투명하고 hover/open 배경과 기존 focus로 식별하며 직접 로그아웃은 단일 버튼을 유지하되 line 토큰 테두리로 부드럽게 했다. 모바일은 icon 버튼과 사용자/로그아웃 그룹이 가능한 같은 행에 놓이고 긴 문자열은 계정 이름 영역만 축소된다.

| 후속 범위 | 실제 명령 | 누적 회차·결과 |
| --- | --- | --- |
| 타입 | `pnpm typecheck` | 2차 PASS |
| 계정 메뉴 영향 | `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 tests/ui02-navigation.test.ts` | 2차1건 PASS |
| 번들 | `pnpm build` | 2차 PASS,128 modules |

닫힌 메뉴에 요약/시각 이메일이 없는 점과 아이콘 버튼의 title/aria-label·svg/문자 미노출을 기존 상태/SSR 기대에 추가했다. 기존 theme 정책5건/전체 routes·기능 suite는 반복하지 않았다. 열린 요약·실제44px/1440·360 긴 이름·메일/두 테마 시각은 QA popup 누적3차 한정 후속이며 개발자가 브라우저를 촬영하지 않았다.

후속 소유 QA 웹은 `http://127.0.0.1:5174`, **PID95732/exec70346**, cwd frontend/node Vite --mode qa, `.cache/ui02/vite-refinement.log`, ready66ms다. 빈 포트 확인 뒤 기존 권한 맥락으로 시작했고 준비 HTTP 재검사는 하지 않았다. backend/DB 기동0·API는 모두 QA 대역이며 사용자5173/3000/9229는 조작하지 않았다. source는 위2차 PASS 상태로 동결하고 QA 사용 종료 후 frontend owner가 본인 웹만 정리한다. UI02 전체 수용은 여전히 AC12 사용자 확인 대기다.

후속 QA 마감: [QA 원본](../../qa/reports/UI02/runs.md)의 header-only popup 누적3차 단1회 PASS(exit0,2026-11-25T03:31:19.248Z)를 인계받았다.1440/360 두 모드의44px/9px 곡률·닫힘/열림 전체 요약·아이콘/title/접근 이름·focus/Escape/outside·overflow0을 확인했고 QA가 `qa/artifacts/UI02/header-r3/`의 새 PNG4장을 직접 검토했다. 기존 이미지/인증·전체 화면/테마 정책·CSRF 검사 근거는 재사용해 반복하지 않았다.

QA Chrome/profile·모든 대역 요청 사용 종료 뒤 소유 PID95732의 cwd/frontend·Vite --mode qa·5174 listener를 확인하고 SIGTERM1회로 정상 종료했다. exec70346 exit143·5174 listener 없음이며 사용자5173/3000/9229는 조작하지 않았다. 추가 제품 수정/검사/build/HTTP0, AC12 사용자 수용 대기를 유지한다.

## v1.3 승인 변경 — 로그아웃을 팝업에 통합

사용자 ‘승인 합니다.’로 승인된 PLAN-021 v1.3에 따라 `AccountControls.tsx`, scoped `styles.css`, 기존 `ui02-navigation.test.ts`와 이 문서만 수정했다. 앞선 v1.2의 ‘항상 직접 노출 로그아웃’은 **이번 요청으로 대체**한다. ThemeSwitch/테마 저장·초기화/CSRF/backend/API/AuthState/route·인증 조건은 변경하지 않았다.

외부 `.top-logout`을 제거했다. 로그아웃은 열린 팝업의 `nav[aria-label="나의 계정 메뉴"]`에서 기존 링크 다음, `.account-logout-section`의 구분선 아래 마지막 `button.account-menu-logout[type=button]` 하나만 표시한다. AccountLinks가 열린 경우에만 렌더되므로 닫힌 메뉴에는 로그아웃 DOM/Tab 대상0이다. 버튼은 링크와 같은44px 조작 영역/좌우 padding·테마 토큰 및 logout 아이콘을 사용한다. 클릭은 기존 닫기 콜백(setExpanded(null))→onLogout()를 각 한 번 호출한다. Shell의 실제 controller.logout·busy/불확실 처리·서버 요청은 그대로다.

외부 버튼 제거로 남는320px 그룹 예약을240px로 줄이고 외부 logout 선택자/단일 자식 gap만 정리했다. 모바일은 테마44px+계정 그룹의 가용 폭을 사용하며 기존 trigger 이름 말줄임·open 요약의 전체 이름/이메일 줄바꿈·팝업 최대 폭은 유지했다.

| v1.3 범위 | 실제 명령 | 누적 결과 |
| --- | --- | --- |
| 타입 | `pnpm typecheck` | 3차 한정1회 PASS |
| 계정 메뉴 선택 | `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 tests/ui02-navigation.test.ts` | 3차 한정1회,1건 PASS |

실제 package 명령·파일/props/렌더 구조를 확인하고 편집과 검증을 분리했다. 닫힌 SSR의 로그아웃 기대를0개로 변경하고 열린 링크 콘텐츠의 마지막 button/구분선 위치·단일 개수를 검사했다. 상태별 숨김/현재 경로 강조·아이콘 테마 조건도 보존됐다. build/전체 test/다른 route/초기화 검사는 추가 실행하지 않았고 기존 build2·선행 근거를 재사용한다. 따라서 생산 dist는 이번 JSX 수정으로 다시 생성하지 않았으며 실제 최신 모듈 확인은 Vite 기반 한정 QA가 담당한다.

source 동결 후 소유5174를 준비했다. **PID20270/exec42678**, cwd frontend/node Vite --mode qa, `.cache/ui02/vite-v13.log`, ready67ms다. 빈 포트/명령·cwd를 확인하고 기존 권한 맥락으로 시작했으며 별도 HTTP 준비 재검사0이다. 사용자5173/3000/9229·실계정/DB·Git/계측/타 역할 파일 변경0이다.

QA는 기존 popup/header 누적3차 뒤 승인된 **추가4차 단1회**로 열린 메뉴 마지막 로그아웃·상단 중복0·닫힌 Tab 제외·키보드 활성/POST1회·성공 상태만 검증한다. source 동결/DOM·회차·서비스를 인계했고 실제 대역 브라우저 결과/사용자 확인은 아직 대기다. 종료 통보 뒤 frontend owner가 소유 웹만 정리한다. 추가5차를 자동 실행하지 않는다.

v1.3 최종 QA·서비스 마감: [QA 누적 원본](../../qa/reports/UI02/runs.md)의 승인된 popup 누적4차 단1회 PASS(exit0,2026-11-25T05:01:49.065Z)를 인계받았다.1440 Light/360 Dark의 메뉴 마지막 logout·상단 중복0·닫힌 DOM/Tab 제외·44px·native Tab/Escape/Enter/Space trusted click·각 합성 POST1/204/익명 ready를 확인했고 QA가 새 PNG2장을 직접 검토했다. 실제 backend/DB/실계정 검증은 아니며 기존 통과 범위/타입/build/HTTP를 반복하지 않았다.

모든 Chrome/profile/대역 요청 사용 종료 뒤 소유 PID20270의 cwd/frontend·node Vite --mode qa·5174 listener를 재확인하고 SIGTERM1회로 정상 종료했다. exec42678 exit143·5174 listener 없음이다. 사용자5173/3000/9229는 조작하지 않았고 추가 검사/build/HTTP/서비스 재시작0이다. **v1.3 사용자 IntelliJ 수용은 대기**이며 전체 완료·push로 표시하지 않는다.
