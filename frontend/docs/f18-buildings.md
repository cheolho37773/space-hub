# F18 건물 안내·관리 frontend 인계

기준: [PLAN-020 v1.0](../../docs/plans/PLAN-020-F18-buildings.md), [API 계약](../../docs/contracts/F18-buildings-api.md), [backend 최종 인계](../../backend/docs/f18-buildings.md). 사용자 승인 후 기존 frontend 담당/thread로 직렬 구현했다. frontend/**만 수정했으며 실제 .env·사용자 프로세스·staged font AD·Git·개별 사용량 기록은 변경하지 않았다.

## 변경 파일·표시와 보호

- 신규 `src/features/buildings/buildings.ts`, `BuildingPages.tsx`, `tests/f18-buildings.test.ts`, `f18-buildings-ui.test.ts`.
- `src/app/App.tsx`: `/buildings`, `/admin/buildings`·제목·일반 건물 안내 탐색. 공개/관리 페이지 key를 분리해 컨트롤러 재사용을 방지한다.
- `src/features/auth/AuthPages.tsx`: 기존 운영 관리 메뉴에 건물 관리만 연결한다.
- `src/app/styles.css`: F18 scoped 카드·목록/상세 기준선·정보 행·4개 탭·모바일 스택. 공통 application-fields를 사용하지 않고 각 building-fields 행에 label/value grid를 적용한다.

일반 화면은 ACTIVE 본인 세션만 허용하며 운영 중 건물의 이름·주소·위치 안내·한국 표준시만 제공한다. 관리 필터는 전체/운영 중/운영 중지이며 내부 version/id/nameKey는 표시하지 않는다. 등록·수정 폼은 시작 버튼 뒤에만 열리고 이름·주소·위치 안내만 입력한다. 상태 전이는 필수 사유→내용 확인→확정의 두 단계다. 예약 영향은 미제공 안내이며 가짜 건수나 예약 작업을 제공하지 않는다.

관리 읽기/이력은 기존 MFA 완료이면 가능하고, 쓰기만 isFresh를 사용한다. RECENT 기한이 지나도 읽기를 막지 않으며 계정 보안 링크로 재인증을 안내한다. DEV_SESSION/GOOGLE_TOTP는 기존 canManage/isFresh를 재사용한다. 임시 비밀번호·복구 전용 세션은 기존 Shell 우선 경로와 컨트롤러 양쪽에서 차단한다.

이름100/주소300/위치 안내1000/상태 사유500/검색100은 `[...text]` 코드포인트 기준이다. HTML maxlength로 UTF-16 상한을 강제하지 않는다. 이름은 서버와 같은 trim/공백 collapse 기준으로 세고, 원문 제어문자는 먼저 거절한다. 안내·사유의 탭/CR/LF를 허용한다. 이름·주소·안내·사유는 React 평문 출력만 사용한다.

POST/PATCH는 자동 재시도0, GET에는 body가 없다. 생성201/수정·전이200을 구분한다. 쓰기 성공 뒤 확인된 항목을 유지하며 상세/목록을 읽고,409에는 상세/목록만 재조회한다. 응답 유실·5xx 쓰기는 uncertain으로 추가 쓰기를 막아 명시 재조회를 요구한다. 모든 요청은 abort/generation을 사용하며 auth 상태 통지 시 이전 목록·선택·이력을 폐기한다. native transport는 추출한 plain function으로 호출한다. 클라이언트 저장소·로그·브라우저 URL에 입력/사유/계정 캐시를 남기지 않는다. 건물 검색은 계약상 GET query로만 API에 전송한다.

## 최종 DTO·독립 QA 선택자

일반 `{id,name,address,locationGuide,timeZone}` 외 관리 필드는 decoder가 거절한다. 관리에는 status/version/createdAt/updatedAt이 추가된다. 상세 관리 reservationImpact.state는 NOT_IMPLEMENTED만 수용한다. 목록·이력은 `{items,nextCursor}`이며 history actor는 `{id,name}`(이메일 없음)이다. PATCH body는 name/address/locationGuide/expectedVersion, 전이는 expectedVersion/reason만 전송한다. 선택 부서 같은 다른 기능 필드는 추가하지 않았다. 선택 주소/안내 공백은 null로 보낸다.

- 경로 `/buildings`, `/admin/buildings`. bootstrap 전에는 기존 ‘로그인 상태 확인 중’만 표시한다.
- 검색 `input[name=q]`, 관리 `select[name=status]` ALL/ACTIVE/INACTIVE, ‘건물 검색’/‘목록 새로 확인’.
- 목록 `section[aria-label="건물 목록"]`, 선택 버튼 `.building-list-row[aria-pressed]`. 상세 `section[aria-label="선택한 건물 상세"]`.
- ‘새 건물 등록’→`form[aria-label="건물 등록"]`, name/address/locationGuide 필드, ‘건물 등록 확정’/‘입력 취소’. 수정은 ‘기본 정보 수정’→‘건물 정보 저장’.
- `tablist[aria-label="건물 상세 영역"]`: ‘기본 정보’/‘위치 안내’/‘운영 상태’/‘변경 이력’. 고유 useId tab/panel, aria-controls/selected/labelledby, roving tabindex, Left/Right/Home/End 자동 활성화. 기본 선택은 기본 정보. 회원/건물 version 변경 시 상세 key로 선택·폼 상태 초기화한다.
- 이력은 **첫 탭 선택 즉시 GET**, 이후 같은 선택/version의 재진입은 캐시 유지, ‘변경 이력 새로고침’만 다시 GET한다. 선택/등록/수정 직후 자동 이력 GET0이다. 실패는 alert·미조회와 구분하며 새로고침으로 회복한다. ‘변경 이력 더 보기’는 nextCursor가 있을 때만 표시한다.
- 운영 상태→‘운영 중지 준비’/‘재활성화 준비’→textarea[name=reason]→‘운영 중지 내용 확인’/‘재활성화 내용 확인’→해당 ‘확정’. ‘상태 변경 취소’로 폐기한다.
- 관리 상세 DTO의 예약 영향 고정값, 이력 CREATED/UPDATED/DEACTIVATED/REACTIVATED·actor UUID/name·nullable reason을 포함한 합성 자료가 필요하다. changedFields는 name/address/locationGuide/status만 사용자 명칭으로 표시하고 nameKey 등 내부값은 숨긴다.

## 실제 개발 검증·누적 회차

cwd는 `/Users/jason/sourceCode/space-hub/frontend`다. 실제 package scripts와 두 파일 존재를 확인한 뒤 실행했다. 기존 F11/F15/F16 통과 묶음을 반복하지 않았다.

| 범위 | 실제 명령 | 누적 결과 |
| --- | --- | --- |
| 타입 | `pnpm typecheck` | 최초1 PASS |
| F18 선택 | `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 tests/f18-buildings.test.ts tests/f18-buildings-ui.test.ts` | 최초1, 10건 PASS |
| 시각 표시 영향 UI | `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 tests/f18-buildings-ui.test.ts` | 누적2 PASS,1건·controller9건 반복0 |
| 번들 | `pnpm build` | 최초1 PASS→시각 표시 명시 후 최종2 PASS,125 modules |
| QA 웹 시작 | `pnpm dev:qa > .cache/f18/vite.log 2>&1` | 최초1 ready72ms |
| SPA 준비 | `GET http://127.0.0.1:5174/buildings` | 최초1 HTTP200/root·Vite 마커 true |

선택 검사는 public DTO/제한 세션·코드포인트 경계·만료 MFA 읽기와 쓰기 분리·정확한 생성201/PATCH/전이 body·stale no-op409 읽기 재조회·쓰기503 불확실성·공개 필터 제한/검색 literal·계정 전환 abort/후기 폐기·이력 오류/빈 상태/명시 새로고침·APG 초기 렌더/폼 미노출/평문과 내부 필드 은닉을 확인했다. SSR은 단일 runner·직렬 `.cache/f18/ssr`를 사용했다.

준비 중 가독성 보조 편집에서 cwd/frontend와 frontend/ 상대경로를 중복 지정해 파일을 찾지 못했다. 기능 파일은 앞서 작성 완료되어 타입1은 통과했다. 보조 편집은 올바른 절대경로로 분리 실행했고 guard의 단문 return에 블록/줄바꿈만 추가했다. 이후 선택10건/최종 build1 PASS이며 타입은 반복하지 않았다. 선택자/폼/API 기능 변경을 끼워 넣지 않았다. 이어 최종 계약 시각 대조에서 브라우저 기본 시간대 의존을 발견해 time formatter 한 곳에 Asia/Seoul을 명시했다. UI SSR을 TZ=UTC로 렌더해 한국 표준시 출력 회귀를 추가하고 영향 UI만2차·최종 build2차 PASS했다. 타입 결과/기존 controller9건은 재사용했고 추가 실행하지 않았다. 최종 dist JS는 index-Dqc063DF.js다. 실행 ps는 기본 sandbox에서 거절돼 허용된 소유 PID 조회만 escalated로 확인했다. loopback 서버 시작은 알려진 권한 맥락을 처음부터 적용해 EPERM 재시도는 없었다.

## 서비스·남은 범위

frontend 소유 QA 웹: `http://127.0.0.1:5174`, PID **74767**, exec **62648**, cwd frontend, node Vite `--mode qa`. 로그 `.cache/f18/vite.log`, proxy `http://127.0.0.1:3001`. API는 backend 소유 PID69033(wrapper69031)/session61892의 최종 build2 인계를 사용한다. 사용자5173/3000/9229는 관리하지 않았다. QA 종료 통보 후 frontend owner가 본인 소유 웹만 정상 종료한다.

독립 QA는 아직 실행 전이다. 실제 DB 정책/동시성·권한 경계, 브라우저 native 조작/APG·1440/360 실제 geometry/시각·후기 응답 경계는 QA 소유다. 개발 선택 검사는 모의 응답/SSR이며 실제 DB나 사용자 수용 PASS를 의미하지 않는다. 사용자 IntelliJ 확인 및 backend dev 적용도 후속이다. QA 원본은 해당 담당자가 [F18 실행 기록](../../qa/reports/F18/runs.md)에 작성한다. 현재 frontend 제품 source는 동결하며 결함 근거가 있을 때만 승인 범위 내 최소 수정한다.


## 독립 QA 1차와 최소 시각 보완

QA에서 API3범위는 각 최초 PASS/baseline 복구를 인계했다. UI1은 목록/상세 기준선·정보 행·모바일 스택·4탭/첫 이력 GET/cache/refresh·평문·PATCH·두 단계 운영 중지까지 통과한 뒤 새 건물 등록 이름의 CDP insert 직후 일치 boolean 실패로 중단했다. 생성 POST 전이며 제품 원인은 미확정이다. 원문 입력값을 복사하지 않고 autofocus/마운트/controlled 입력을 읽기 대조했다. autofocus는 mount1회 첫 name input만 대상으로 하고 필드값은 onChange 외 초기화 경로가 없으며, 생성폼에 version key 재마운트는 없다. 후속 관측은 QA가 boolean·type·focus·ready와 제한된 값 일치 대기로 준비한다. 제품 JSX/controller 패치는 하지 않았다.

별도로 QA의 최초 PNG 직접 검토에서 긴 이름 옆 상태 badge가1440/360에서 글자 단위 줄바꿈되는 시각 결함을 확인했다. F18 목록 flex 행과 상세 heading의 badge가 축소 가능하고 nowrap이 없는 것이 정적 원인이다. `.building-list-row > .badge`, `.building-detail-heading > .badge`에 flex 0 0 auto/nowrap/상단 margin0, 상세 이름 wrapper에 min-width0만 scoped 적용했다. 공통 badge·문구·동작은 변경하지 않았다. 긴 제목은 기존 overflow-wrap으로 남은 폭에서 줄바꿈하고 모바일 heading wrap은 유지한다.

CSS 보완 후 type/test/build/HTTP/서버 재시작0이다. 소유5174는 그대로 유지해 다음 QA 로드에서 반영한다. badge 시각 영향과 미완료 생성/errors/late만 UI2차 예정이며 기존 통과 흐름/API/PNG를 반복하지 않는다. UI1 FAIL과 시각 결함을 별개 근거로 보존하고 독립 QA 전체 PASS로 표시하지 않는다.


## 독립 QA 최종 결과·소유 서비스 종료

[QA 원본](../../qa/reports/F18/runs.md), [첫 UI](../../qa/reports/F18/browser-all-1.json), [남은 범위2차](../../qa/reports/F18/browser-remaining-2.json): 첫 UI에서 통과한 4탭/이력/PATCH/두 단계 전이·정보 행/카드 기준선은 재사용했고,2차는 미완료 생성/errors/late와 scoped badge CSS만 확인해 PASS 후 종료했다. API3범위도 각 최초 PASS이며 반복하지 않았다.

badge 보완은1440/360 각3개 상태 표시의 nowrap·flex-shrink0으로 확인됐고 QA가 [1440 수정 이미지](../../qa/artifacts/F18/building-badge-2-1440.png)·[360 수정 이미지](../../qa/artifacts/F18/building-badge-2-360.png)를 직접 검토했다. 최초 [1440](../../qa/artifacts/F18/building-1-1440.png)·[360](../../qa/artifacts/F18/building-1-360.png) 이미지와 시각 FAIL은 보존한다. CSS 수정 뒤 type/test/build/HTTP·기존 전체 기능/geometry는 반복하지 않았다.

최초 이름 insert 직후 boolean 실패는 원인 미확정으로 유지한다.2차의 즉시/두 프레임 뒤 일치와 node/focus/event가 모두 정상이었으므로 controlled 입력의 반영 지연이나 제품 결함으로 확정하지 않는다. 생성 POST는2차에서 확인했으며, 전체 브라우저는 API 대역 기반이므로 실제 DB 검증과 구분한다.

QA의 모든 Chrome/profile/API 대역 요청 사용 종료를 확인한 뒤 본인 소유 PID74767의 cwd/frontend·node Vite --mode qa·5174 listener를 재확인하고 SIGTERM1회로 종료했다. exec62648 exit143,5174 listener 없음이다. 사용자5173 및 다른 사용자 프로세스는 변경하지 않았다. 서비스 재시작·추가 제품 수정/타입/test/build/HTTP0이다.

현재 개발 검사와 독립 QA의 위 범위는 PASS다. backend dev 적용 및 사용자 IntelliJ 수용은 후속이므로 **F18 전체 완료로 표시하지 않는다.**
