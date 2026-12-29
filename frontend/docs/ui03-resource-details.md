# UI03 리소스 상세·상태 frontend 인계

기준은 사용자 승인 [PLAN-026 v1.0](../../docs/plans/PLAN-026-UI03-resource-details-and-state-policy.md), [확정 API](../../docs/contracts/UI03-resources-api.md), [backend 최종 인계](../../backend/docs/ui03-resource-state.md)다. 기존 F20/DEV02/UI02 변경을 보존하고 frontend/** 단일 담당으로 구현했다. backend/common/QA·설치/env/Git·사용자 앱·별도 사용량 수집은 변경하지 않았다. 개발 모의 검사와 독립 QA/사용자 수용을 구분한다.

## 실제 변경

- `BuildingPages.tsx`, `buildings.ts`: 관리4탭·기본 정보 세부 카드, 상태 전파/상위 단독 활성화 설명, 별도 일괄 활성화, 공통 조회의 부모 메타데이터 반영. 부모 id는 유지하면서 version 변경 시 작업 폼·삭제/활성화 선택을 폐기한다.
- `FloorPages.tsx`, `floors.ts`: ManagedFloor.status·층 단건/직접 상태 변경, 한 행 바로 아래 단일 accordion, 상세 내 이름/순서/상태/한국 표준시·수정/중지/활성화/삭제/일괄 작업. 일반 DTO는 그대로다.
- `SpacePages.tsx`, `spaces.ts`: 일반/관리의 공통 refresh를 기존 SpacesController 한 generation에 통합했다. 부모/층 목록·선택 단건·공간 첫 페이지를 원자적으로 화면에 반영하고 페이지 밖 유효 선택을 유지한다. 두 ACTIVE 부모일 때만 공간 변경을 허용한다.
- 신규 `activation.ts`, `ActivationForm.tsx`: 별도 전체 하위 preview/confirm·사유/정확4건수·0건/no-op·stale/불확실성·token 폐기. 새 framework나 공유 focus manager는 없다.
- `deletion.ts`, `DeletionDialog.tsx`: SPACE target/부모 관계 path/impact만 확장했다. F20에서 검증된 native dialog·Tab 경계·취소/focus/auth 폐기 handler는 재작성하지 않았다.
- `styles.css`:4탭·기본 구획/층 accordion/inline 활성화 scoped 스타일. 기존 의미 토큰/Light·Dark/모바일 기준을 사용한다.
- 신규 `tests/ui03-resources.test.ts`. 기존 F18/F19/F20 테스트는 바뀐 tab 수·Floor 관리 status/공개 projection·닫힌 row 동작의 기대/fixture만 정합시켰고 전체 suite는 반복하지 않았다.

## 화면·상태 정책

관리 상세는 ‘기본 정보/층/공간/변경 이력’4탭이다. 기본 정보 안에서 건물 정보·주소/위치 안내·운영 관리·삭제를 별도 카드로 구분한다. 일반 상세는 기존 ‘건물 안내/층/공간’3탭이다. 기존 APG Left/Right/Home/End·roving tabindex·고유 tab/panel 연결을 유지한다.

관리 층은 row header 전체가 native button이고 그 안에 수정/삭제 버튼을 중첩하지 않는다. 선택한 행 바로 아래 상세 하나만 열며 다른 층/접힘/부모/계정 변경 시 작업 폼과 확인 token을 버린다. 상세는 단건 응답을 사용하고 목록보다 새 version/이름/상태가 오면 해당 header 행도 같은 값으로 맞춘다. 일반 층은 기존 안전한 이름 목록이다.

건물 중지는 운영 중인 모든 하위 층/공간을, 층 중지는 운영 중인 하위 공간을 함께 중지한다고 확인 단계에서 설명한다. 건물/층 직접 활성화는 해당 상위만 활성화하며 하위 상태를 자동 복원하지 않는다고 안내한다. 중지는 데이터 보존이며 예약 자동 취소/삭제로 위장하지 않는다. 비활성 상위에서 일반 변경은 막지만 관리 읽기와 삭제는 가능하다. 공간 변경은 ACTIVE 건물+ACTIVE 층이 필요하다.

‘전체 하위 활성화’는 직접 활성화와 별도 버튼/inline 폼이다. ACTIVE 건물 또는 ACTIVE 층의 전체 하위만 대상으로 하며 개별 중지했던 대상도 포함된다고 사유 입력 전부터 경고한다. 임의 subset/체크박스/자동 복원은 없다. 사유→영향 조회→정확4건수→확정/취소 순서이며 변경 예정0은0건/no-op 안내와 실제 서버200 판정을 유지한다.

## 공통 refresh의 실제 책임

‘층·공간 새로고침’ 버튼은 일반/관리 각각 하나다. 한 controller generation/원본 abort signal에서 현재 부모 GET·층 첫 페이지 GET·선택 층 단건 GET·필요한 공통 설비 GET을 읽고, 유효한 선택에 대해 공간 첫 페이지를 읽는다. 공통 authResponse는 요청마다 timeout과 AbortSignal.any로 합성하므로 transport에서 signal 객체 참조는 서로 달라도 같은 generation 취소를 전파한다.

새로고침 시작 때 공간 상세·폼·cursor를 버리고 쓰기를 막는다. 모든 필수 조회/decoder가 성공한 뒤 부모/층/공간 snapshot을 한 번에 반영한다. 관리 부모 메타데이터도 기존 BuildingsController 선택/목록 행에 반영하되 id key를 유지해 현재 공간 탭과 유효한 층 선택을 잃지 않는다. 선택 층이 첫 페이지 밖이어도 단건 응답을 select option으로 복원한다. status 필터는 유지하고 공간/층 cursor는 새 첫 페이지 값으로 바꾼다.

선택 층404(일반 비공개 포함)는 선택/공간/cursor를 비우며, 부모404는 부모 선택도 비운다. 일부 실패는 ‘전체 새로고침이 완료되지 않았습니다’로 표시하고 새 선택/쓰기 허용을 추정하지 않는다. late actor/부모 응답은 callback까지 폐기한다. 층/공간 더 보기는 별도이며 busy 중 중복 refresh/쓰기를 막는다. API 읽기는 idle·절대기한/버전을 늘리지 않는다.

## DTO·확인 token

ManagedFloor에 status ACTIVE/INACTIVE가 필수이며 일반 Floor는 기존4필드다. 새 단건은 `{floor}`이고 직접 상태 body는 expectedVersion/reason, 응답200이다. 등록/수정과 stale/no-op 규칙을 보존한다. 상세의 expectedVersion은 현재 단건 값을 사용해 목록이 오래됐다고 최신 단건의 수정을 잘못 막지 않는다.

일괄 preview는 POST `{reason}`→정확 `{target,impact,reason,confirmationToken,expiresAt}`다. target4필드·현재 id/kind·양의 version, impact의 floorsToActivate/spacesToActivate/floorsAlreadyActive/spacesAlreadyActive 정확4개 안전 정수와 층 target의 층 count0을 검사한다. 응답 사유는 입력의 서버 정규화(trim)와 일치해야 한다. confirm은 `{confirmationToken,reason}`만 보내고 `{affected:{floors,spaces}}`를 preview의 변경 예정 수와 대조한다. preview/confirm 모두 fresh MFA·기존 CSRF·현재 actor/활성 부모를 요구한다. POST 자동 재시도0이다.

일괄 token·사유는 controller/폼 메모리만 사용한다. 취소/부모·층·계정 변경/성공/실패 시 token을 버린다.409 stale는 새 preview/새 확인, 만료는 재조회, confirm 응답 유실은 불확실 상태·명시 대상 조회만 허용한다. 실패/unknown 응답을 부분 성공으로 표시하지 않는다. 내부 operationId/시스템 이력/source/migrationKey·token 원문은 표시하지 않는다.

SPACE 삭제는 기존 dialog에 종류/관계만 추가했다. path는 건물/층/공간을 함께 포함하고 impact8에서 buildings0/floors0/spaces1/buildingEvents0/floorEvents0·관련 flag를 검증한다. ACTIVE/INACTIVE 부모/공간 모두 삭제할 수 있다. 부모/형제/회원/공통 설비 원본은 삭제 범위로 표시하지 않는다. 기존 token 메모리·5분 snapshot·취소/Escape/backdrop DELETE0·최종1·204 JSON0·auth 변화 폐기 정책은 유지한다. 미래 예약/파일/Slack/백업 완료를 주장하지 않는다.

## 실제 개발 검증·누적 회차

cwd `/Users/jason/sourceCode/space-hub/frontend`. 실제 package scripts/파일·완전 AuthState/관리 Floor status·일괄 target/4count·SPACE impact/204·nullable 선택·한국 표준시/모바일 직접 자식/문구를 대조하고 편집과 실행을 분리했다. 실패는 기존 공유 최대3회 내에서 실패 항목만 수정·확인했다.

| 범위 | 실제 명령 | 회차·결과 |
| --- | --- | --- |
| 타입 | `pnpm typecheck` | 1 PASS,최신 층 header 보완 뒤2 PASS |
| 신규 선택 | `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 tests/ui03-resources.test.ts` | 최초1:11건 중9 PASS/2 FAIL |
| 실패2건만 | 실패 2건 선택(아래 실제 명령) | 해당2건2차 PASS,기존9건 반복0 |
| 층 최신 header 영향1건 | `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 --test-name-pattern='층 상세/양방향' tests/ui03-resources.test.ts` | 해당1건2차 PASS,다른10건 반복0 |
| 번들 | `pnpm build` | 1 PASS,최신 층 header 보완 뒤2 PASS |
| 소유 QA 웹 | `pnpm dev:qa > .cache/ui03/vite.log 2>&1` | 최초1 ready57ms |
| SPA 준비 | `GET http://127.0.0.1:5174/admin/buildings` | 최초1 HTTP200/root·Vite 마커 true,API요청0 |

실패2건 재검증의 실제 명령은 다음과 같다.

```sh
node --disable-warning=ExperimentalWarning --test --test-concurrency=1 --test-name-pattern='단일 refresh|일괄은 reason만' tests/ui03-resources.test.ts
```

최초 선택 실패①는 authResponse의 요청별 timeout 합성 signal 객체에 참조 동일성을 잘못 기대한 테스트였다. 실제 공통 취소의 의미를 유지해 모든 요청이 dispose 시 abort되는지로 수정했다.②는 테스트 사유 한 글자 오타가 server 대역의 preview.reason과 달라 strict binding이 정상 거절한 대역 문제다. 두 항목은 제품 코드/바인딩을 약화하지 않고2차에 통과했다. build1까지 제품 수정은 없었다.

최종 정적 대조에서 층 단건이 목록보다 최신이면 열린 상세와 row header가 달라질 위험을 확인했다. FloorsController.select 성공 때 같은 목록 행도 단건으로 갱신하는 최소 제품 보완을 하고, 최신 이름/version의 header 대역 회귀1건/type/build2만 수행했다. 첫 build1/선택1 FAIL은 이력으로 보존한다. 이후 제품 source 추가 수정/검사 반복0이다.

선택 검사는 관리/일반 Floor decode·단건/전이 exact version/reason·bulk 자동 호출0, 단일 refresh/필터/페이지 밖 선택·404/부분 실패/actor 후기 callback 폐기, inactive 층 공간 쓰기 차단, 일괄4count/사유/전체 범위·0건·fresh/상위 차단·stale/유실, SPACE path/impact/204/token 폐기,4탭/기본 구획/accordion header 중첩 버튼0/평문/초기 폼0을 확인했다. SSR은 직렬 단일 runner/cache `.cache/ui03/ssr`다. 기존 F20/DEV02/UI02/전체 인증·DB/Google/CSRF suite는 재실행하지 않았다.

최종 build는136 modules, JS550.55kB(gzip146.44kB), CSS70.15kB다. 기존500kB chunk 권고 경고는 남으며 scope 밖 code splitting/설정 변경은 하지 않았다. 최종 JS index-DEkTaqo7.js/CSS index-3H-ikUXO.css다. 성능/전체 접근성 인증을 주장하지 않는다.

## 실제 DOM·QA 인계

- 기존 `/admin/buildings`: `tablist[aria-label="건물 상세 영역"]`4개 ‘기본 정보/층/공간/변경 이력’. 일반 `/buildings`는 ‘건물 안내/층/공간’3개다.
- 기본 `.resource-basic-card` 제목 ‘건물 정보’, ‘주소·위치 안내’, ‘운영 관리’, ‘건물 삭제’. 상태 버튼은 ‘운영 중지 준비’/‘재활성화 준비’. 기존 사유 reason·내용 확인/확정과 삭제 경로를 유지한다. 일괄은 별도 ‘전체 하위 활성화’다.
- 관리 층 `ul[aria-label="층 목록"] > .floor-accordion-item`, header `button.floor-accordion-trigger[aria-expanded]`·aria-controls. 열린 `.floor-accordion-detail[role=region]`는 header 다음이며 이름/순서/상태/시각·작업 버튼을 포함한다. 한 개만 펼친다. 행 header에는 중첩 버튼0이다.
- 상세 안 ‘층 정보 수정’, ‘층 운영 중지 준비’/‘층 활성화 준비’, ‘전체 하위 활성화’, ‘층 삭제’. 수정 floorName/sortOrder는 기존 폼. 상태 form aria-label ‘층 상태 변경’, textarea[name=floorReason]→‘층 운영 중지 내용 확인’/‘층 활성화 내용 확인’→해당 ‘확정’. ‘층 상태 변경 취소’로 폐기한다.
- 일괄 `form[aria-label="전체 하위 활성화"]`, textarea[name=activationReason]·500 코드포인트. ‘하위 활성화 영향 조회’→4건수→‘전체 하위 활성화 확정’, ‘하위 활성화 취소’. 유실은 ‘대상 목록 다시 확인’. token은 DOM에 없다. 건물/층 form은 해당 활성 대상에서만 별도로 시작한다.
- 공간의 `select[name=spaceFloorId]`, 관리 `select[name=spaceStatus]`는 유지했다. 새로고침은 **‘층·공간 새로고침’1개**이며 이전 ‘층 선택 목록 새로고침’/‘공간 목록 새로고침’은 제거했다. ‘층 더 보기’/‘공간 더 보기’는 별도다. 선택 전 공간 GET0, 페이지 밖 선택 option 유지,404 후 placeholder/공간 clear를 확인한다.
- 공간 상세의 ‘공간 삭제’→기존 `dialog.deletion-dialog[open]` 제목 ‘공간 삭제 확인’. 단건 공간 metadata/설비·일반 안전 DTO는 유지했다. dialog의 기존 최초 취소 focus·Tab/ShiftTab·Escape/backdrop·204 동작을 재사용하며 다른 focus manager를 추가하지 않았다.

QA 대역은 기존 strict AuthState·Building에 관리 Floor.status 필수/일반 projection 유지, 새 Floor 단건 경로, 공통 refresh의 부모/층/선택층/공간 조회, bulk POST와 정확4count/reason/token/affected, SPACE preview/DELETE를 포함해야 한다. 만료/0건/동일 건수 교체/stale·partial read/actor late는 안전한 합성 자료만 사용한다. source에 있는 token/개인정보를 캡처/로그/저장소로 보내지 않는다. 실제 PG/원자성·추가 actor/동시성은 backend/독립 QA 소유다.

## 서비스·남은 범위

소유 웹 `http://127.0.0.1:5174`: **PID49465/exec46886**, cwd frontend/node Vite --mode qa, `.cache/ui03/vite.log`. 빈5174 조회/판정 뒤 별도 호출로 known loopback 권한 맥락에서 준비했다. SPA 준비 요청1회만 수행했고 최신 층 header 보완 뒤 서버 재시작/HTTP 반복은 하지 않았다. dev3100/웹5173·QA3001/5174 설정과 사용자 앱은 변경하지 않았다. API는 backend 소유 최종 PID39133/exec23458 ready200 인계를 사용하며 frontend가 기동/종료하지 않는다.

제품 source는 최종 type/층 영향/build2 PASS 상태로 동결했다. [독립 QA 원본](../../qa/reports/UI03/runs.md)의 최종 screen4/bulk1/dialog1/capture1 PASS와 대표 PNG4 직접 시각 검토 완료를 인계받았다. QA 브라우저·프로필·대역 요청 사용 종료 뒤 PID49465의 Vite --mode qa 명령, frontend cwd, 127.0.0.1:5174 listener 일치를 읽기 확인했다. 다음 별도 호출에서 해당 PID만 SIGTERM으로 종료했으며 exec46886 exit143, 5174 listener 없음(lsof 출력0/exit1)을 확인했다. 사용자5173과 다른 프로세스·설정은 조작하지 않았다. 이 마감에서 코드·타입·테스트·빌드·HTTP 추가 실행0이다. 사용자 IntelliJ 수용 전 전체 완료로 표시하지 않는다.

## v1.2 상세 구성·문구 조정

2026-11-26 PLAN-026 v1.2 사용자 “승인 합니다.” 인계에 따라 표시만 변경했다. 변경 파일은 `BuildingPages.tsx`, `FloorPages.tsx`, `ActivationForm.tsx`, `styles.css`, 기존 `tests/ui03-resources.test.ts` 및 이 문서다. API/controller·권한·fresh/disabled·토큰·삭제 dialog 동작은 변경하지 않았다.

관리 기본 정보는 `.resource-basic-card` 두 개(건물 정보/운영 관리)다. 기존 건물 정보의 주소는 한 번만 표시하고 위치 안내를 같은 정보 영역의 `dl.building-fields > div > dt/dd`로 옮겼다. 위치 안내는 평문 줄바꿈과 빈 값 안내를 유지한다. 운영 관리의 `.resource-operation-actions`는 상태 준비→전체 층 활성화→건물 삭제 순서이며 flex-wrap/gap12/min-height44/nowrap을 적용했다. 삭제 위험 색상·기존 disabled/dialog는 유지하고 상태/활성화 폼은 작업행 아래에 둔다.

건물 진입·form aria-label/제목은 ‘전체 층 활성화’, 층은 ‘전체 공간 활성화’다. 사유는 `${label} 사유`, 버튼은 `${label} 영향 조회`/`${label} 확정`/`${label} 취소`다. 건물 안내는 모든 층과 소속 공간 및 개별 중지 대상 포함을 명시한다. 4건수/확정/취소/자동 쓰기 재시도0은 기존 동작이다.

| 실제 명령(cwd frontend) | 누적·결과 |
| --- | --- |
| `pnpm typecheck` | 3차 PASS |
| `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 --test-name-pattern='UI03 4탭/기본구획' tests/ui03-resources.test.ts` | 해당 기본구획 2차 1건 PASS, 나머지10건 반복0 |
| `pnpm build` | 3차 PASS,136 modules/JS550.49kB/CSS70.25kB,기존500kB chunk 권고 경고 유지 |

최종 source는 위 결과로 동결했다. QA 시각 확인은 후속이며 기존 성공 기능/API/전체 suite는 반복하지 않았다. 서비스 준비 전 5174 조회에서 타 프로젝트 mini-emr의 PID89001(Vite --port5174 --strictPort, cwd `/Users/jason/sourceCode/rea/rea_study/mini-emr/web`, ::1 listener)을 확인했다. frontend 소유가 아니므로 기동/종료/HTTP 요청0으로 멈추고 root에 포트 조율을 요청했다. 사용자 프로세스·설정은 변경하지 않았다. QA 대체 준비 조건과 사용자 수용은 대기다.

root 조율에 따라 영구 설정/env 변경 없이 이번 서비스만 `pnpm dev:qa --port 5175 --strictPort > .cache/ui03/vite-v12.log 2>&1`로 준비했다. 사전5175 listener 없음(exit1)을 회수·판정한 다음 별도 호출로 시작했다. `http://127.0.0.1:5175/`, PID93234/exec3529, cwd frontend/Vite --mode qa --port5175 --strictPort, ready76ms다. 준비 GET `/admin/buildings` 1회 HTTP200/root·Vite 마커 true, API 요청0이다. 기존5174 타 프로젝트 및 사용자5173/3100/9229는 불간섭이며 QA 사용 종료 뒤 frontend owner가 PID93234만 정리한다. QA 대표 표시/문구 검증 최대3PNG와 사용자 수용은 대기다.

v1.2 QA 사용 종료/root 마감 요청에 따라 PID93234의 frontend cwd/Viteqa5175 명령/listener 일치를 별도 조회로 확인한 뒤 다음 호출에서 해당 PID만 SIGTERM 종료했다. exec3529 exit143, 5175 listener 없음(lsof 출력0/exit1)을 확인했다. 타 프로젝트5174·사용자5173/3100·다른 프로세스/설정은 조작하지 않았고 추가 코드·검사·빌드·HTTP 실행0이다. 사용자 수용 대기는 유지한다.

## v1.3 건물 정보 행 간격 보완

2026-11-26 PLAN-026 v1.3 사용자 “승인 합니다.”의 root 인계에 따라 frontend_ui03_gap(GPT-6.1 Sol medium)이 `BuildingPages.tsx`와 이 문서만 수정했다. 기존 staged/미커밋 변경은 보존했다. `BuildingInformation`에 선택 `children`을 받아 관리 기본 정보의 건물명·주소·시간대·위치 안내·등록 시각·최근 수정 6개 행을 하나의 `dl.building-fields`의 직접 자식으로 연결한다. 두 목록 사이에 중복되던 margin/grid gap을 제거하는 구성 변경이며 CSS 변경은 없다. 일반 안내의 3개 행, 빈 값 안내·평문 줄바꿈·Asia/Seoul 시각·수정 버튼/폼 동작은 유지한다. 실제 브라우저 DOM·간격은 후속 독립 QA가 확인한다.

| 실제 명령(cwd frontend) | 누적·결과 |
| --- | --- |
| `pnpm typecheck` | 승인 추가1회, UI03 누적4차 PASS(exit0) |
| `pnpm build` | 승인 추가1회, UI03 누적4차 PASS(exit0), 136 modules/JS551.56kB/CSS71.07kB, 기존500kB chunk 권고 경고 유지 |

위 결과로 제품 소스를 동결했다. 새 표시 복제 테스트·기존 SSR 전체/controller/API/auth 검사는 실행하지 않았다. 이 두 명령은 추가 반복하지 않으며 실패 회차 초기화도 없다. QA는 기존 시각 scope 누적3차에서 1440 Light/360 Dark 최대2PNG의 관리 기본 정보만 확인한다. IntelliJ 사용자 수용은 대기다.

QA 웹은 사전5175 listener 없음(exit1)을 회수·판정한 다음 별도 호출로 `pnpm dev:qa --port 5175 --strictPort`를 실행했다. 준비1회차는 sandbox의 listen EPERM 127.0.0.1:5175로 exit1, listener0이었다(`.cache/ui03/vite-v13.log`). root 확인 후 같은 명령을 권한 경로로 실행한 준비2회차는 ready58ms, PID57862/exec91639, frontend cwd/127.0.0.1:5175 listener다(`.cache/ui03/vite-v13-authorized.log`). 준비 GET의 sandbox 경로도 connect EPERM으로 요청 미전송이었으며 권한 경로 GET `/admin/buildings` 1회는 HTTP200/root·Vite 마커 true였다. API 요청0, 영구 설정/env 변경0이다. 사용자5173/3100/9229·타 프로젝트5174는 조작하지 않았다. QA 종료 후 frontend owner가 이 서비스만 소유권 재확인 후 종료한다.

v1.3 독립 시각 QA 누적3차는 단1회 PASS이며 1440 Light/360 Dark 신규 PNG2 직접 검토·Chrome/profile 정리·5175 사용 종료를 root와 QA에서 인계받았다. 상세 실행·실제 DOM/간격 근거는 [QA 원본](../../qa/reports/UI03/runs.md)에 유지한다. root 마감 요청 후 PID57862의 Vite --mode qa --port5175 --strictPort 명령·frontend cwd·127.0.0.1:5175 listener 일치를 별도 조회로 확인한 다음 다음 호출에서 이 PID만 SIGTERM 종료했다. exec91639 exit143, 5175 listener 없음(lsof 출력0/exit1)을 확인했다. 제품 소스·typecheck/build·HTTP 추가 실행0이며 사용자 포트·타 프로젝트·DB/API/env/Git 조작0이다. v1.3 구현·한정 자동/시각 검증 완료, IntelliJ 사용자 수용 대기를 유지한다.

## v1.4 공개 위치 안내 행 통합

2026-11-27 PLAN-026 v1.4 사용자 “승인 합니다.”의 root 인계에 따라 frontend_ui03_gap(GPT-6.1 Sol medium)이 `BuildingPages.tsx`의 공개 기본 정보 호출부와 이 문서만 수정했다. 별도 위치 안내 section을 제거하고 기존 선택 children으로 `div > dt/dd` 행을 추가해 건물명→주소→시간대→위치 안내 4행을 한 `dl.building-fields`의 직접 자식으로 연결했다. 기존 빈 값 문구와 `building-plain-text` 줄바꿈을 보존했다. 공통 컴포넌트·관리6행(위치 안내·등록 시각·최근 수정)·CSS·한국 표준시·탭/폼·안전 DTO·권한은 변경하지 않았으며 관리6행 호출부를 소스 대조했다. 실제 브라우저 DOM/간격·모바일은 후속 독립 QA가 확인한다.

| 실제 명령(cwd frontend) | 누적·결과 |
| --- | --- |
| `pnpm typecheck` | 승인 추가1회, UI03 누적5차 PASS(exit0) |
| `pnpm build` | 승인 추가1회, UI03 누적5차 PASS(exit0), 136 modules/JS551.50kB/CSS71.07kB, 기존500kB chunk 권고 경고 유지 |

위 결과로 제품 소스를 동결했다. 기존 SSR/controller/전체 suite·새 표시 복제 테스트는 실행하지 않았으며 추가 type/build 반복은 없다. 기존 staged/다른 기능 변경은 보존했고 설치·Git·env·API/DB 작업은 없다. QA는 기존 시각 scope 추가1회(누적4차)로 공개 상세 1440 Light/360 Dark 최대2PNG만 확인한다. IntelliJ 사용자 수용은 대기다.

사전5175 listener 없음(exit1)을 회수·판정한 뒤 별도 호출에서 기존 성공 권한 경로로 `pnpm dev:qa --port 5175 --strictPort > .cache/ui03/vite-v14.log 2>&1`를 준비했다. 이번 준비1회 ready57ms, PID79957/exec41964, frontend cwd/Vite --mode qa --port5175 --strictPort/127.0.0.1:5175 listener를 확인했다. 권한 경로 준비 GET `/buildings` 실제1회 HTTP200/root·Vite 마커 true, API 요청0이다. 알려진 sandbox listen/connect EPERM을 반복하지 않았다. 사용자5173/3100/9229·타5174는 조작하지 않았으며 QA 사용 종료 뒤 owner가 소유권 재확인 후 이 서버만 종료한다.

v1.4 독립 공개 시각 QA 누적4차는 승인된 단1회 PASS다. QA는 단일 dl의 4행/동일 행 간격·평문·빈 값·360px overflow0과 신규1440 Light/360 Dark PNG2 직접 검토를 보고했고 Chrome/profile 정리·5175 사용 종료를 root와 함께 인계했다. 상세 DOM/실행 근거는 [QA 원본](../../qa/reports/UI03/runs.md)에 유지한다. root 마감 요청 후 PID79957의 frontend cwd/Viteqa5175 명령/listener 일치를 별도 조회로 회수·판정한 다음 다음 호출에서 이 PID만 SIGTERM 종료했다. exec41964 exit143, 5175 listener 없음(lsof 출력0/exit1)을 확인했다. 추가 소스·typecheck/build·HTTP 실행0이며 사용자 포트·타5174·API/DB/env/Git 조작0이다. v1.4 구현·한정 자동/시각 검증 완료, IntelliJ 사용자 수용 대기를 유지한다.
