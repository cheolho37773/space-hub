# F20 공간 관리·부모 삭제 frontend 인계

기준은 사용자 승인 [PLAN-024 v1.0](../../docs/plans/PLAN-024-F20-space-management-and-cascade-delete.md)·[확정 계약](../../docs/contracts/F20-spaces-and-deletion-api.md)·[backend 동결 인계](../../backend/docs/f20-spaces-and-deletion.md)다. 승인된 [DEV02](dev02-api-port.md) 프록시 변경도 같은 타입/선택/build 실행에 묶었다. frontend/** 단일 소유자를 유지했으며 backend/common/QA·Git·실제 비밀·사용자 프로세스·별도 계측은 변경하지 않았다. 독립 QA/사용자 수용 전이다.

## 변경 파일과 실제 화면

신규 `src/features/buildings/spaces.ts`, `SpacePages.tsx`, `deletion.ts`, `DeletionDialog.tsx`, `tests/f20-spaces-deletion.test.ts`를 작성했다. 기존 `BuildingPages.tsx`에 관리6/일반3탭의 ‘공간’과 관리 운영 상태의 건물 삭제를 연결하고 `FloorPages.tsx`에는 층 행 삭제를 연결했다. `styles.css`는 공간/삭제 scoped 스타일·기존 의미 토큰/두 모드와6/3탭만 확장했다. 기존 F18/F19 SSR의 변경된 탭 수/끝 인덱스 기대만 정정했으며 해당 전체 묶음은 실행하지 않았다. DEV02 관련 파일은 별도 인계에 기록했다.

공간 탭에서 층 목록을 먼저 읽고 사용자가 층을 선택한 뒤 해당 공간 목록을 조회한다. 층 목록 새로고침/페이지 추가와 공간 목록 필터/새로고침/페이지를 분리한다. 일반은 운영 중 공간의 안전 메타데이터·정원·설비·안내만 제공한다. 상담실 예약 개인정보/사진/가짜 예약·사용 수/직접 공간 삭제·이동을 제공하지 않는다.

관리 폼은 등록 또는 수정 하나만 열며 name/type/capacity/guide/amenityIds만 입력한다. 이름100/안내1000/상태 사유500은 Unicode 코드포인트 기준이고 이름은 공백 정리 기준이다. 정원1~1000 정수, 두 유형, 읽기 전용 공통 설비4개의 다중 선택을 지원한다. 설비 집합만 바뀌어도 기존 version으로 PATCH하고 no-op/원자성은 서버 판정을 유지한다. 상태 전이는 필수 사유→내용 확인→최종 확정 두 단계다.

## DTO·요청·수명주기

일반 Space는 정확8필드 `{id,buildingId,floorId,name,type,capacity,guide,amenities}`이며 중첩 설비는 `{id,code,name}`다. 관리만 status/version/createdAt/updatedAt을 추가한다. 일반에 관리/내부 필드가 섞이면 decoder가 거절한다. 공통 `/api/amenities`는 정확한 초기4 code/name과 UUID/순서를 검사하며 UI에서 원본을 편집하지 않는다. 일반 공간 목록은 공통 설비 원본 API를 추가 조회하지 않는다.

층/건물 path와 모든 공간의 parent ID를 함께 검사한다. signed cursor는 해독/재작성하지 않고 actor/부모/일반관리/status가 바뀌면 폐기한다. POST201·PATCH/상태200을 구분하며 body는 계약 필드만 보낸다. 조회 GET body0/idle 연장용 호출0·native fetch는 plain receiver로 호출한다. 부모 버전/route/API/auth 정책은 변경하지 않는다.

관리 읽기는 기존 MFA 완료이면 fresh 만료에도 유지하고 공간 쓰기만 ACTIVE 부모·fresh MFA를 요구한다. 비활성 부모는 관리 읽기만 제공한다. 409/유실/5xx는 추가 쓰기를 막아 명시 목록 재조회를 요구하며 POST/PATCH 자동 재전송0이다. 부모 상태 충돌은 parentChanged를 유지해 공간 재조회만으로 쓰기를 풀지 않고 건물 목록 재선택을 요구한다.

선택 층/폼을 현재 AuthState 참조에 묶고 session 통지·부모/층/탭 해제 시 abort/generation과 컴포넌트 key로 목록/상세/폼/cursor를 폐기한다. 후기 응답과 쓰기 후속 조회는 같은 generation에서만 적용한다. 성공 쓰기는 첫 페이지부터 다시 읽으며 이름/안내/사유는 React 평문이다. 사용자 정보/입력/토큰을 저장소·로그·브라우저 URL에 쓰지 않는다.

## 삭제 확인·엄격 preview

건물과 층은 **ACTIVE/INACTIVE 모두 삭제 가능**하며 공간 수정의 부모 활성 guard를 재사용하지 않았다. 시작/preview는 기존 운영자 MFA 완료로 가능하고 최종 DELETE만 fresh MFA를 재검사한다. 관련 데이터가 있어도 경고 후 삭제할 수 있다.

preview 최상위4필드와 target4/impact8필드를 엄격 검사한다. target의 종류/id/name/양의 version, 정확한 부모 범위와7개 안전한 비음수 count·boolean을 검증한다. 대상 자신을 포함한 합에서1을 뺀 관련 수와 hasRelatedData가 일치해야 한다. 건물 buildings=1, 층 buildings=0/floors=1/건물 이력0을 검사한다. 생성 이력만 있어도 관련 데이터 있음으로 표시하며 누락/불명확 응답을0건으로 위장하지 않는다.

native `<dialog>`의 showModal을 사용해 배경을 inert로 만들고 취소에 최초 초점을 둔다. Tab은 브라우저 모달 범위로 제한되고 Escape/바깥 클릭/취소는 preview를 폐기하며 DELETE0이다. 닫을 때 원래 trigger가 연결돼 있으면 초점을 복귀한다. 최종 삭제 요청 중에는 중복 확인/닫기를 막고 실패 시 취소로 초점을 돌린다. 제목/설명 aria 연결과 긴 대상/모바일·두 모드 경고 토큰을 적용했다.

화면에는 실제 preview 대상 이름·관련 유무·현재7개 count·한국 표준시 확인 기한을 표시한다. id/version/token 원문은 DOM에 출력하지 않는다. token은 controller 메모리에만 있고 취소/이탈/계정 전환·확정 시작/성공/실패 때 폐기한다. 최종 요청은 exact DELETE `{confirmationToken}`1회,204는 JSON을 읽지 않는다.409 stale는 token을 버리고 새 preview/새 사용자 확인이 필요하다. 기한 만료도 최종 버튼을 차단해 재조회를 요구한다. 응답 유실은 불확실 상태로 자동 DELETE/preview 재실행을 막고 ‘목록 다시 확인’으로만 확인한다.

삭제 성공 시 건물은 부모 목록 search로 선택/자식 폼/cursor/preview 전체를 버리고, 층은 해당 층 목록 첫 페이지를 다시 읽으며 폼/삭제 선택을 버린다. 예약/사진·파일/외부 알림/백업을 현재 삭제 완료 범위로 주장하지 않는다. 독립 회원/공통 설비 원본은 보존 안내한다. 실제 cascade/같은 건수 교체 digest·동시성·원자성은 서버·독립 QA 검증이다.

## 실제 개발 검사·회차

cwd `/Users/jason/sourceCode/space-hub/frontend`, 실제 package scripts/파일과 완전 AuthState fixture·target4/impact8·관련 flag·201/204·native modal/fresh·inactive 삭제 예외·두 테마/직계 CSS·DEV02 override를 첫 실행 전에 대조했다. 코드 작성과 검증을 분리했다.

| 범위 | 실제 명령 | 회차·결과 |
| --- | --- | --- |
| F20+DEV02 타입 | `pnpm typecheck` | 최초1 PASS |
| 새 기능+프록시 선택 | `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 tests/f20-spaces-deletion.test.ts tests/proxy.test.ts` | 최초1,12건 PASS(F20 10+proxy2),실패0 |
| 공동 번들 | `pnpm build` | 최초1 PASS,134 modules |
| 소유 QA 웹 | `pnpm dev:qa > .cache/f20/vite.log 2>&1` | 최초1 ready72ms |

동일 실행을 두 계획에 중복 집계하지 않는다. 성공 후 검사 재실행0·자동 retry0이다. 새 선택은 안전 DTO/Unicode·공통 설비/부모 관계·exact 생성/PATCH/전이·fresh/inactive 읽기와 쓰기 분리·일반 필터/cursor·409/유실/부모 충돌·preview 정확성과 관련 flag·취소0/DELETE1/204 JSON0·만료/stale·세대 후기 폐기·폼/평문/token 비노출/6·3탭·DEV02 allowlist를 확인했다. SSR은 직렬 단일 runner와 `.cache/f20/ssr`를 사용했다. 기존 auth/Google/F19/UI02/CSRF 전체 suite는 반복하지 않았다.

build exit0이나 기존과 같은500kB 기준의 chunk 권고 경고가 있다(JS532.67kB/gzip142.55kB). 이번 범위 외 code splitting/설정 변경·재빌드를 추가하지 않았으며 성능 인증을 주장하지 않는다. 최종 CSS index-B5-YlfRs.css/JS index-DuuqAOt3.js다.

## 실제 DOM·독립 QA 준비

- 경로 기존 `/buildings`, `/admin/buildings`. 관리 tablist ‘건물 상세 영역’6개, 일반 ‘건물 안내 영역’3개 중 ‘공간’. 기존 Left/Right/Home/End·현재/tabpanel 연결을 유지했다.
- 층 선택은 `select[name=spaceFloorId]`/‘공간을 조회할 층’. ‘층 선택 목록 새로고침’/‘층 선택 목록 더 보기’는 층 cursor를 사용한다. 첫 값은 ‘층 선택’이며 선택 전 공간 GET0이다.
- 관리 `select[name=spaceStatus]`: ALL/ACTIVE/INACTIVE. ‘공간 목록 새로고침’/‘공간 더 보기’. `ul[aria-label="공간 목록"]` 버튼의 aria-pressed가 선택을 표시하고 GET 상세 후 `section[aria-label="선택한 공간 상세"]`에 기본정보/설비/안내를 구분한다.
- ‘공간 등록’→`form[aria-label="공간 등록"]`, ‘공간 정보 수정’→`form[aria-label="공간 수정"]`. spaceName/type/capacity/guide와 checkbox name=amenityIds. ‘공간 등록 확정’/‘공간 정보 저장’/‘공간 입력 취소’. 유형 값 MEETING_ROOM/CONSULTATION_ROOM, 설비 code/name은 계약4개, 선택 체크박스 label을 사용한다.
- ‘공간 운영 중지 준비’/‘공간 재활성화 준비’→form ‘공간 상태 변경’, textarea[name=spaceReason]→‘공간 운영 중지 내용 확인’/‘공간 재활성화 내용 확인’→해당 ‘확정’. cancel은 ‘공간 상태 변경 취소’다.
- 건물은 관리 ‘운영 상태’ 탭의 ‘건물 삭제’, 층은 층 탭의 `button[aria-label$="층 삭제"]`. 수정이 비활성화돼도 삭제 시작은 별개로 허용된다.
- `dialog.deletion-dialog[open]`(native modal). 제목 ‘건물 삭제 확인’/‘층 삭제 확인’, `.deletion-target` 실제 이름/관련 유무, `.deletion-impact`7행. dialog 안 ‘취소’ 최초 focus, ‘최종 삭제’가 유일한 DELETE trigger다. 오류/만료 시 ‘영향 다시 조회’, 불확실 시 ‘목록 다시 확인’. selector는 dialog로 scope해 배경 폼의 취소와 구분한다.
- preview는 token 포함 controller 메모리만 사용한다. 캡처/로그/저장소에 token/실계정·OTP·쿠키/예약 정보를 남기지 않는다. 같은 건수의 child 변경도 stale로 처리하는 서버 응답을 UI가 임의 성공으로 바꾸지 않는다.

QA 합성 DTO는 기존 strict AuthState/Building/Floor에 공간 일반8/관리12필드와4설비, preview target4/impact8/token/expiresAt을 더한다. hasRelatedData는 생성 이력 포함 정확 계산이어야 한다. 실제 fixture 서명은 backend 문서를 따르며 frontend는 real credential을 열람하지 않았다.

소유 웹 `http://127.0.0.1:5174`: **PID62994/exec82135**, cwd frontend/node Vite --mode qa, `.cache/f20/vite.log`, ready72ms. 빈 포트/명령·cwd를 확인하고 known loopback 권한 맥락으로 최초 시작했다. 별도 HTTP 준비 재검사0, QA target3001은 유지한다. backend ordinary API는 소유자 PID49455(wrapper49453)/exec4212 인계를 따르며 frontend가 기동/종료하지 않는다. 사용자3000/3100/5173/9229는 조작하지 않았다.

현재 제품 source는 위 최초 PASS 상태로 동결한다. [독립 QA 원본](../../qa/reports/F20/runs.md)의 실제 관계/경합/cascade·native dialog focus/escape/바깥 취소·late/계정 전환·1440/360/Light·Dark 시각과 사용자 실제 수용은 후속이다. QA 사용 종료 뒤 frontend owner가 본인 웹만 정리한다. backend dev migration 완료/3100 read-only 준비 검증을 실제 사용자 IntelliJ 전체 기동·수용 완료로 확대하지 않는다.

## 독립 UI3 상한 중단·읽기 설계·서비스 정리

QA UI1은 첫 층 select의 native 키 준비에서 선택값 대기 실패(Space GET/쓰기0)로 중단했다. source의 층 선택은 일치 항목 찾기→setSelection 외 추가 조건이 없으며 정확한 native 키 실패 원인은 미확정이다. QA가 표준 value/change 합성 준비임을 명시한 UI2에서 공간 workflow는 PASS하고 PNG4장을 보존했다. 이는 native select 키보드 검증 PASS를 뜻하지 않는다.

UI2는 삭제 modal/취소 최초 초점/aria/정확7건수/token 비노출을 확인했으나 Tab loop의 null-unsafe 평가로 중단했다. 안전 진단을 보완한 UI3에서 Tab1은 취소→최종 삭제 focus PASS/auth GET1 유지였고, Tab2 직후 window blur0→1/focus1→3·auth GET1→2·active BODY·auth-bootstrap true·dialog/account false·관리 route 유지가 관측됐다. 이는 기존 window focus→SessionController.refresh의 auth 숨김→Shell 보호 본문 해제와 정합한다. browser chrome의 구체적 초점 위치는 관측하지 않았으므로 추정으로 남긴다.

같은 UI 범위는 최초 실패 포함3회가 소진돼 중단했다. 추가 제품 수정/타입/build/브라우저4차는 **사용자 추가 승인 전 미실행**이다. 인증 확인 때 이전 dialog를 폐기하는 정책은 유지하며 이를 끄거나 AuthProvider를 수정하는 방안은 제안하지 않는다.

읽기 설계의 최소 보완 후보는 frontend **2파일**(`DeletionDialog.tsx`·이 문서)다. dialog 전용 onKeyDown에서 modifier Ctrl/Alt/Meta 없는 Tab만 처리하고, 매 key마다 현재 enabled/visible/tabIndex≥0 후보를 조회한다. 마지막→첫, Shift+Tab 첫→마지막에 preventDefault/focus로 명시 순환하고 중간 이동은 기존 native 처리를 유지한다. 한 후보는 자기 자신으로 순환, 현재 active가 후보에 없으면 방향에 맞는 처음/마지막으로 복귀한다. 후보0일 때 default 이탈을 막고 dialog 자체로 초점을 유지하는 동작은 실제 브라우저에서 확인해야 한다. disabled/hidden/inert·동적 버튼 변경을 고정 목록으로 가정하지 않는다. 취소 최초 초점·오류 뒤 취소 복귀·Escape/onCancel/backdrop·auth 변화의 폐기·native showModal은 그대로다. 공유 focus trap/새 deps/다른 컴포넌트 변경은 필요하지 않다.

승인 요청 예정 검증은 타입2차1회·build2차1회, QA의 미도달 dialog/errors/late만 추가4차1회다. 기존 공간 workflow/PNG4·선택12건·전체 auth/테마/프록시를 반복하지 않는다. Tab/Shift+Tab 경계에서 focus/blur/auth GET 변화가 없는지, 취소/Escape/backdrop DELETE0·최종1/204·stale/유실/late와 실제 모달초점·대표 추가 PNG2장을 한정 확인한다. 아직 실행/승인 결과로 표시하지 않는다.

모든 QA Chrome/profile/대역 요청 사용 종료 후 본인 소유 PID62994의 cwd/frontend·node Vite --mode qa·5174 listener를 확인해 SIGTERM1회로 정상 종료했다. exec82135 exit143·5174 listener 없음이며 사용자3000/3100/5173/9229와 backend API는 조작하지 않았다. 추가 검사/build/HTTP/서비스 재시작0이다. F20 독립 UI는 현재 FAIL/추가 승인 대기이며 전체 완료가 아니다.

## PLAN-024 v1.1 승인 초점 보완·UI4차 준비

2026-11-26 추가 ‘승인 합니다.’의 v1.1 범위로 **수동 편집은 DeletionDialog.tsx와 이 문서2파일만** 수행했다. dialog의 onKeyDown에 국소 Tab 경계 처리를 추가했다. 매 키마다 현재 enabled/visible/tabIndex≥0·hidden/inert 밖 후보를 다시 계산하고 Ctrl/Alt/Meta를 사용한 단축키는 가로채지 않는다. 마지막→첫, Shift+Tab 첫→마지막, 단일 후보→자기, 현재 active가 후보에 없으면 방향별 처음/마지막으로 복귀한다. 후보0이면 기본 이탈을 막고 dialog 자체에 focus한다. 중간 Tab은 native 동작을 유지한다.

기존 Escape/onCancel/backdrop·취소 최초 초점·실패 후 취소 복귀·auth 변화 시 폐기·showModal·API/토큰/CSRF·다른 컴포넌트/스타일/공유 helper/의존성은 변경하지 않았다. DOM/선택자/문구·preview/확정 단계도 그대로다. native 경계에서 문서 초점이탈과 auth refresh가 발생하지 않는 실제 결과는 QA4에서 확인해야 하며 source만으로 PASS라고 주장하지 않는다.

실제 cwd frontend에서 `pnpm typecheck` **누적2차1회 PASS**, `pnpm build` **누적2차1회 PASS**했다. 기존 선택12건·API/DB/health·전체 suite는 반복하지 않았다. build는134 modules/JS533.33kB(gzip142.85kB), 기존500kB 권고 경고만 남으며 최종 JS index-DHRGUYA9.js/CSS index-B5-YlfRs.css다. 성공 뒤 추가 실행0이다.

source 동결 후5174 read-only listener 조회가 출력0/exit1(빈 포트)인 판정을 먼저 회수하고 별도 호출로 QA Vite를 시작했다. 새 소유 **PID82195/exec85052**, cwd frontend/node Vite --mode qa, `.cache/f20/vite-focus-v11.log`, ready68ms다. 별도 HTTP 준비/health0·사용자3000/3100/5173/9229 조회·조작0, 종료된 backend3001은 재기동하지 않았다. QA는 모든 API 대역으로 실행한다.

기존 UI1~3 실패 원본/공간 workflow PASS/PNG4는 보존하고, 승인된 미도달 dialog/errors/late만 **추가 UI4차 단1회**와 새 PNG2장으로 인계한다. 현재 결과는 준비 완료이며 독립 UI4 PASS나 전체 완료가 아니다.5차는 별도 사용자 승인 전 진행하지 않는다. QA 사용 종료 뒤 frontend owner가 본인 웹만 정리한다.

## UI4 기능 PASS·사진 한계·서비스 종료

[QA 누적 원본](../../qa/reports/F20/runs.md)의 승인된 remaining UI4 단1회 **기능 PASS**(2026-11-26T02:04:32.486Z)를 인계받았다. Tab4/Shift+Tab 경계에서 focus1/blur0·session GET1 유지로 초점 보완 효과를 확인했다. Escape/취소/backdrop DELETE0·Enter 최종 DELETE1/204·비활성 부모·409/유실·late 경계도 통과했다. 기존 공간 workflow/PNG4·API/선택 묶음은 반복하지 않았다.

추가 desktop 사진은 정상이나360 Dark dialog 사진은 QA harness가 문서 원점 clip을 사용하고 스크롤을 반영하지 않아 상단만 잘렸다. 이를 제품 CSS 결함으로 확정하지 않으며 **모바일 dialog 전체 사진/시각 확인은 미완료**다. 원본 실패/사진은 보존했고 추가5차/재촬영은 실행하지 않았다. 추가 사진 검증은 별도 사용자 승인 전 대기하며 제품 source 재수정은 필요 근거가 없다. UI4 기능 PASS를 전체 시각·사용자 수용 완료로 확대하지 않는다.

모든 QA Chrome/profile/대역 요청 사용 종료 뒤 소유 PID82195의 cwd/frontend·node Vite --mode qa·5174 listener를 먼저 읽기 확인하고 별도 호출로 SIGTERM1회 정상 종료했다. exec85052 exit143·5174 listener 없음이다. 사용자포트/backend 조작0·추가 코드/type/build/HTTP/서비스 재기동0이다. 승인된4차1회는 소진됐으며 다음 실행은 별도 승인 대상이다. 사용자 IntelliJ 수용도 계속 대기다.

## v1.2 모바일 사진5차 PASS·최종 서비스 정리

사용자 v1.2 추가 승인으로 사진 setup만 누적5차 단1회 실행한 QA 결과를 인계받았다(exit0,2026-11-26T02:18:41.237Z). [모바일 Dark 전체 dialog 사진](../../qa/artifacts/F20/delete-dialog-viewport-5-360-dark.png)을 QA가 직접 시각 검토해 PASS했다.360×1000 viewport/scrollY733에서 modal rect는(18,151.6875)~(342,848.3125)이며 전체7count·2button·경고/취소 focus/token 비노출을 확인했다. 문서 원점 clip을 생략하고 captureBeyondViewport:false로 viewport 사진1장만 추가했으며 기존 실패/사진은 보존했다. 기능/쓰기·타입/build/API/HTTP/DB/health는 반복하지 않았다.

사진용 웹은5174 빈 listener 판정 회수 뒤 별도 호출로 동결 source 그대로 준비했다(PID87769/exec7380/cwdfrontend/node Vite --mode qa, `.cache/f20/vite-photo-v12.log`,ready56ms). QA Chrome/profile/대역 요청 종료 뒤 소유 명령/cwd/listener를 먼저 확인하고 별도 SIGTERM1회로 정상 종료했다. exec7380 exit143·5174 listener 없음이다. 사용자포트·다른 프로젝트·backend3001 정리 상태는 변경하지 않았다.

독립 기능4차 PASS와 미완료 사진5차 PASS를 구분해 재사용한다. 추가 사진/제품 수정/검사는0이다. **F20 실제 기능과 DEV023100 전체 기동의 사용자 IntelliJ 수용은 대기**이며, 모의 브라우저/사진 통과를 실계정·실제 전체 수용이나 push 완료로 표시하지 않는다.
