# F19 독립 QA 누적 원본

## 최종 사용자 수용 · F19 완료

2026-11-25 사용자 **“F19 수동 확인 완료”** 응답을 root가 인계했다. **F19-07 사용자 보고 PASS · F19 전체 완료**로 최종 판정한다. 실제 IntelliJ 수용은 사용자 보고 근거이며 QA agent가 직접 관측하거나 자동화한 검사가 아니다. 아래의 이전 대기 이력·실행 회차·실제 PG/API와 CDP 대역 UI의 구분 및 후기 응답 관측 한계는 보존한다. 이번 갱신은 문서 기록만 수행했으며 새 검사/서비스/스크린샷/DB/Git/계측0이다. 다른 기능의 구현이나 상태 변경은 포함하지 않는다.

2026-11-25 사용자 승인 PLAN-023 v1.0과 root 최종 실행 인계 기준이다. 기존 QA 담당/Sol high·qa/** 단일 작성자. 같은 범위 최초 실패 포함3회/자동retry0/성공 종료,4차 이상은 사용자 추가 승인 전 중단한다. 실 test15433 소유 합성 fixture와 실제 Nest/PG·합성 서명 OIDC, CDP API 대역 UI, 사용자 IntelliJ 수용을 구분한다. 실Google/실계정/사용자 프로세스/실env 원문/Git/별도 계측0이다.

## 재사용한 개발 증거

[backend 인계](../../../backend/docs/f19-floors.md): generate1/build1/선택3건1/test migration1/실HTTP1/dev migration1 모두 최초 PASS. 정상 등록/수정·no-op/stale·이름/정렬/관계/DTO/페이지·보존/권한과 실제 parent INACTIVE wait409·floor RECENT wait403/원자성은 반복하지 않는다. dev 최초1 PASS는 2026-11-25T06:42:04.581Z, 기존 데이터/grants/CHECK/trigger/F01F02 보존·신규Floor/Event0·probe NOT_RUN_DEV다.

[frontend 인계](../../../frontend/docs/f19-floors.md): type1/build1 PASS. 신규선택9건 첫8PASS/strict제한 AuthState fixture1FAIL→해당1건만2PASS, 제품변경0·통과8건 반복0. 이 제한 fixture 범위 누적2를 보존한다. build503.79kB 권고 경고는 실패가 아니며 code splitting·재빌드를 추가하지 않는다. 소유API3001 PID71642(wrapper71640)/exec44822, 웹5174 PID76683/exec84313 준비 인계. 시작/종료는 각 owner가 담당한다.

## 독립 범위·실행 계획

- `node qa/scripts/f19-api.mjs 1 races`: 같은 건물 정규화 동명 동시 생성/같은 층 동시 버전 수정/두 층 같은 새이름 변경 각1승자·실패 행/감사 rollback·부모 버전 보존.
- `node qa/scripts/f19-api.mjs 1 actors`: initial 완료 gate 뒤 actor 상태/role/철회/F11 변경의 최종 거절·층/감사 불변, 유효한 제한 세션 요청과 Google 운영자/Recovery 경계. gate는 실PG wait 증거가 아니다.
- `node qa/scripts/f19-api.mjs 1 isolation-time`: 타 actor/조회 종류 cursor·Origin/CSRF, 실제 Floor blocker 관측 뒤 1초 IDLE 만료401/층·감사 불변. 개발의 parent/FRESH wait와 중복하지 않는다.
- `node qa/scripts/f19-browser.mjs 1`: 기존 건물 화면의 층 탭만 workflow·오류/409/503·parentChanged·건물/계정 late,1440/360 Light/Dark 최대4PNG. API 전송 전 전체 대역, 실POST/DB0. 실제 선택자/strict AuthState·201/200/204·UUID·viewport·입력준비를 대조한 후 실행한다.

실제 fixture는 `createFloorFixture`/in-process 임의 API를 사용한다. 그룹별1개 직렬·난수 HMAC 예산 격리·기존쓰기20/DB2초 정책 유지, 전역 counter 삭제0. 소유 부모명은 name()prefix/100자 이내, 층은 own 부모 아래만 생성한다. FloorEvent→Floor→BuildingEvent→Building→actor 정리와 baseline 비교를 fixture.close로 회수한다. 원문은 메모리만 유지하고 boolean assertion·고정 stage/status/code만 결과에 기록한다. 준비 중 잘못 추정한 계획 경로 조회1건은 실제 파일명으로 보정했고 제품 실행 회차가 아니다.

## 실제 결과

| 독립 범위 | 실제 회차·시각 | 결과·증거 |
| --- | --- | --- |
| races | 최초1 · 2026-11-25T07:01:45.677Z | PASS/exit0, [결과](api-races-1.json), 동명 생성/같은 층 버전/두 층 동명 수정의 실제 동시 요청 각1승자·실패 행/감사 rollback·부모 version 보존, 쓰기9/20 |
| actors | 최초1 · 2026-11-25T07:02:19.479Z | PASS/exit0, [결과](api-actors-1.json), initial gate 뒤 STATUS/ROLE/REVOKED/F11 변경 최종401/층·감사 불변, 제한 세션의 유효 요청403·Google+MFA 운영자 층 생성/Recovery 제한, 쓰기9/20 |
| isolation-time | 최초1 · 2026-11-25T07:02:55.657Z | PASS/exit0, [결과](api-isolation-time-1.json), 다른 actor/일반-관리 cursor400·Origin/CSRF403, 실제 Floor PG blocker 관측 후 1초 IDLE 만료401/행·감사 불변, 계수 쓰기4/20(직접 Origin/CSRF 거절 요청2건 별도) |

세 그룹은 위 실제 명령을 각각 한 번만 실행했고 자동retry0·성공 종료다. 그룹별 fixture1개 직렬 사용·close/baseline PASS, raw log guard/7필드 허용 스키마 PASS다. realTestDatabase=true는 test15433 소유 합성자료 검증이며 remoteGoogle=false다. Google 서명 transport는 owner의 메모리 합성이고 실제 Google 통신이 아니다. initial hook은 실제 인증/CSRF/fresh/quota 완료 이후 진입 신호이며 PG 잠금 순서 관측으로 확대하지 않는다. IDLE 그룹만 실제 pg_blocking_pids waiter를 관측했다. 개발 parent INACTIVE/FRESH 잠금 검사는 재사용했다.

### 브라우저 최초1회 · 자동/시각 PASS

`node qa/scripts/f19-browser.mjs 1` · 2026-11-25T07:06:26.056Z · exit0 **PASS**, [결과](browser-all-1.json). workflow/errors/late 세 checkpoint 모두 최초1회 PASS·자동retry0·성공 종료다. 개발 제한 AuthState fixture 실패→해당항목2PASS는 별도 이력 그대로 유지하며 담당자/명령으로 그 회차를 초기화하지 않는다.

- 관리5탭 중 실제 native ArrowRight로 층 진입/초점·로딩과 빈 상태 구분, 첫 GET1·이탈 dispose/재진입 새 GET1·명시 refresh1을 확인했다. opaque cursor 더 보기와 서버 순서 보존, 평문 `<img…>` 표시/이미지 실행0을 확인했다.
- 한 번에 수정/등록 폼1·초기 focus·숫자 입력의 selection API 미지원 분기·native 입력 이벤트/값 반영 완료를 확인한 뒤 exact PATCH200/등록201 각1회와 성공 재조회를 관측했다. 빈 이름은 native validation으로 POST0, 취소로 폼을 폐기했다. 소속/version/상태 등 서버 소유 필드 입력0이다.
- 합성 빈 목록/503 오류,409 충돌·503 불확실 처리 뒤 write block과 명시 재조회·자동 재전송0을 확인했다. BUILDING_STATE_CONFLICT 뒤 층 GET 성공만으로 parentChanged가 풀리지 않고 건물 재선택을 요구했다. 비활성 부모/만료 RECENT 읽기 유지·쓰기 차단, 일반2탭의 수정/관리 순서 표시0을 실제 DOM에서 확인했다.
- 다른 건물 선택의 GET 취소와 로그아웃/계정 전환의 POST 취소를 각각 실제 Network.loadingFailed canceled로 관측했다. logout204·후속 익명 session/UI 준비 완료를 기다린 뒤 다른 합성 계정 로그인/이전 층 폼 폐기를 확인했다. 두 유효 후기 DTO의 fulfill은 **실제 취소 뒤 CDP에서 모두 거절**됐다. 따라서 브라우저 취소와 이전 editor 부재는 관측했지만, 후기 DTO가 DOM에 도달한 뒤 generation만으로 차단되는 실험이라고 주장하지 않는다. 세대보호 단위 근거는 개발 PASS를 재사용한다.
- 격리 Chrome/profile·모든 요청을 finally 정리했다. 같은 origin 정적 GET/HEAD만 전송하고 `/api/` 전부 합성·미등록 fail closed·외부/비API write는 전송 전 차단했다. fixtureFault0/realApiWrites0·원격Google0·실DB 연결0이다. storage는 허용된 `space-hub.theme` 선호 enum 외0/sessionStorage0이며 층/인증 원문을 저장하지 않았다. synthetic POST hold 중 대역 메모리 변경은 실제 서버 commit/rollback 증거가 아니다.

대표 PNG4장을 직접 `view_image`로 확인했다. 1440 두 모드에서 카드/5탭·목록/수정폼 배치가 구분되고,360에서는 카드가 자연 stack되며 긴 층 이름과 버튼/폼이 겹치지 않는다. 실제 DOM에서도 viewport/행/목록 overflow0·텍스트 평문·보이는 컨트롤을 확인했다. 모드 변경은 촬영 준비이며 UI02 테마 정책/동기화/초기 paint를 다시 검증하지 않았다. 캡처는 합성 건물/주소/층만 사용했고 이메일을 가렸으며 비밀번호/OTP/QR/복구코드/실개인정보0이다.

- [1440 Light 목록](../../artifacts/F19/floors-1-1440-light.png)
- [1440 Dark 수정폼](../../artifacts/F19/floors-1-1440-dark.png)
- [360 Light 수정폼](../../artifacts/F19/floors-1-360-light.png)
- [360 Dark 목록](../../artifacts/F19/floors-1-360-dark.png)

## AC 통합 판정

| AC | 최신 판정·근거 |
| --- | --- |
| F19-01 | PASS · backend test/dev 최초 migration·보존/권한/FK/UNIQUE/check 증거 재사용. QA dev 실행0/실계정 변경0 |
| F19-02 | PASS · backend 정상/no-op/stale/정렬/페이지·관계 재사용 + QA 동명/버전 경합·다른 actor/조회 종류 cursor 추가 |
| F19-03 | PASS · backend 기본 DTO/관계·비활성/fresh 재사용 + QA 최종 actor/Google 운영자/Recovery/F11·Origin/CSRF·UI readonly 추가 |
| F19-04 | PASS · backend 실제 parent INACTIVE/FRESH wait 재사용 + QA 실제 동시1승자·최종 actor·Floor IDLE PG wait 후401/행·감사 불변 |
| F19-05 | PASS · 최초 브라우저 workflow/errors/late + 개발 decoder/generation 단위 재사용. 실제 취소 후 CDP 거절의 관측 한계 유지 |
| F19-06 | PASS · 실제 native 층 탭/폼 focus와1440/360 Light/Dark DOM/PNG4 직접 검토. 전체 접근성/성능 인증은 아님 |
| F19-07 | PASS · 2026-11-25 사용자 “F19 수동 확인 완료” 보고. IntelliJ 실제 수용은 사용자 보고 근거이며 agent 직접 관측 아님 |

**최신 판정: 승인된 개발·독립 API/브라우저 자동/시각 필수 범위 PASS와 사용자 보고 F19-07 PASS를 통합해 F19 전체 완료로 판정한다. 제품 결함0·필수 미완료0이다.** API 세 그룹/브라우저는 각 최초1회 성공 종료했고 남은 기본 회차를 채우지 않는다. 기존 auth/서명/Google/MFA·F16/F18 정상·UI02/CSRF01 suite는 반복하지 않았다. UI01/OPS04·CSRF01 별도 상태는 변경하지 않는다.

## 변경·정리 인계

QA 작성 파일은 `qa/scripts/f19-api.mjs`, `qa/scripts/f19-browser.mjs`, `qa/fixtures/f19-preview.mjs`, 본 원본과 결과 JSON4개/PNG4개다. 제품/타 역할 파일·패키지/설정/DBschema·실env·Git·사용량 원본은 수정하지 않았다. 모든 fixture/hold/임의 API는 close/baseline PASS, 모든 Chrome/profile/대역 요청은 종료했다. ordinary3001/QA5174 사용 종료를 각 owner와 root에 통보했다.

backend owner는 API PID71642/부모71640의 cwd/명령을 재확인한 뒤 wrapper SIGTERM으로 정상 종료·2026-11-25T07:06:53Z listener3001 없음을 보고했다. wrapper exit1/output0은 의도한 자식 종료 반영이며 제품 검사 실패가 아니다. frontend owner는 PID76683의 cwd/frontend·Viteqa·listener를 확인한 뒤 SIGTERM1회 정상 종료·exec84313 exit143·5174 listener 없음을 보고했다. 두 종료 관측은 owner 인계 근거이며 QA가 직접 서버를 관리하지 않았다. 사용자3000/5173/9229·타 프로세스 불간섭, 이후 추가 제품/HTTP/build/migration 검사0이다.
