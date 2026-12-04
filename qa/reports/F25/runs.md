# F25 QA 실행 원본

- 대상: PLAN-044 v1.0, `feat/86-f25-single-reservation`, base `737b12f` + 작업 중 미커밋 변경.
- QA thread: `01a23f97-5204-7cd0-b61f-cae44a6dfadb`. 실제 모델 ID는 런타임에서 조회되지 않아 부모 상속으로 기록한다.
- 경로: `/Users/jason/IdeaProjects/toy_project/space-hub`. QA 쓰기는 `qa/**`, 사용자 frontend43122 유지, 실제 DB는 공용15432 하나. 소유 fixture의 동적 API만 사용. 새 DB·설치·reset·전체 seed·사용자 자료 변경 없음.
- 기본 QA 범위당 최초 포함3회·자동 재시도0. 아래 동일 실행은 개발/독립 QA 사이 중복 집계하지 않는다.

## 개발자 검사 인계 — 재실행하지 않음

원본: [backend 검증](../../../backend/docs/f25-verification.md), [frontend 검증](../../../frontend/docs/f25-verification.md).

| 범위 | 누적 회차·결과 |
| --- | --- |
| DB 사전검사/deploy | 1 Docker gate 실패, 2 확장 미설치 확인 후 중단, 3 사용자 §11 승인 후 이전20+F25=21 migration 적용 PASS |
| backend Prisma 생성 | 1 PASS |
| backend typecheck | 1/2 narrowing 실패, 3 최소 수정 후 PASS·반복 종료 |
| backend build | 1/2 PASS |
| backend F25/F24/F22 정책 | 1 PASS; 동시 실행된 F20만 impact 개수 기대 실패 |
| backend F20 영향 | 2 실패 범위4/4 PASS |
| backend 실제 API/DB | 1 suspended 기대403/실제401인 checker 오류, 2 기대 수정 후27 HTTP assertion+DB관계/동시성/원자성/권한/삭제 PASS·소유 정리 완료 |
| frontend typecheck | 1 최종 변경 전 PASS, 2/3 최종 PASS·반복 종료 |
| frontend build | 1/2 PASS, QA 시각결함 sr-only 보완 후3 PASS, §14 v1.1 시간 select CSS 보완 후 승인된4 PASS |
| frontend F25/F21/F22/UI03 | 1 PASS |
| frontend F20 영향 | 1 summary14 기대/실제18 실패, 2 실패 범위11/11 PASS |

API2 PASS의 세부 생성5종·PRIVATE/본인참석자·멱등/replay/mismatch·예약대예약/같은키 동시성·인접/차단/해제/취소복귀·SQL/API 강제 후속실패 rollback·런타임 최소권한·삭제 stale/cascade/410/회원보존은 원본을 재사용했다.

## 독립 실제 DB 경쟁 — 같은 범위 누적5회

명령: `node qa/scripts/f25-races.mjs <회차> <backend owner manifest>`.

| 회차 | 실제 결과·원인·조치 |
| --- | --- |
| 1 | FAIL. building INACTIVE만 준비했으나 F18 deferred parent CHECK가 COMMIT에서23514. 이미 전송한 POST가 rollback 뒤201로 정착해 합성 예약1건 생성. 최초 보고의 'API 미도달'은 정정한다. |
| 2 | FAIL. 1차 미회수 pending이 만든 예약/점유/요청결과로 zero baseline assertion 실패. API 추가전송0. |
| 준비 정리 | 읽기에서 합성 제목/설명 exact·owned actor/session·createdAt05:49:05.819Z/request05:49:05.823Z 일치 확인. `f25-preparation-cleanup.mjs`로 해당 예약1+요청결과1만 정리. primary0 및 전체 ACTIVE 부모/자식 확인. [증거](preparation-cleanup.json). |
| 3 | 부분 PASS. 실제 pg_blocking_pids 대기 증거 후 building/floor/space 비활성404, 휴무변경400, actor정지401 및 저장6종0. 뒤 expiry 준비가 session_time_bounds(idle<=absolute)23514로 실패·해당 API 미전송. pending5개404/404/404/400/401 정착, 시간 원복. 기본 상한 도달. |
| 추가 승인 §12 | 사용자 '추가 1회 승인': 남은 차단 동시쓰기·자연 세션만료만 누적4회1회, 기존 PASS5개 재실행0. |
| 4 | FAIL. 차단 INSERT와 실제 잠금대기 후 API401. 앞선 정지→ACTIVE 복원은 authVersion을 증가시키므로 기존 member 세션은 영구불일치. 상태 ACTIVE·시간 원복을 세션 복구로 간주한 준비 오류. expiry 미도달. pending1개401 정착·소유 차단1건 남음. |
| 읽기 진단 | member active/unrevoked/idle·absolute미래 true이나 versionMatches false. admin 모든 유효성 true. 차단은 primary owned space·owned actor·createdAt05:57:27.101Z 확인. member 버전은 임의 복구하지 않음. |
| 추가 승인 §13 | 사용자 '추가 1회 승인': 기존 admin 유효성 직전 확인, 식별 차단 정리 후 남은2항목만 누적5회1회. |
| 5 | PASS. admin active/versionMatches/unrevoked/idle·absolute30초 이상 미래 확인→정확 소유 차단1건 삭제→예약 대 미커밋 차단 실제 대기409/예약0/활성차단1→이번 소유차단 정리→idle·absolute 동일900ms 기한 후 building 대기중 자연만료401/6종저장0→두시간 원복 일치. pending2개409/401 모두 정착. 성공 범위 반복 종료. |

원본: [1](races-1.json), [2](races-2.json), [3](races-3.json), [4](races-4.json), [5](races-5.json), [직전 admin 전제·정리](admin-preparation.json). 차단은 privileged owned SQL source INSERT이며 차단 API가 구현됐다는 의미가 아니다. backend owner 전체 fixture 정리 완료: cleanupComplete=true/ready=false/roles0, session25804 exit0, 소유 동적 포트64771 종료. users/sessions/credentials/factors/throttles/buildings/floors/spaces 기존8종 건수 전후 보존 assert PASS. 원본은 backend 검증 인계를 따른다.

## 브라우저 — §14 v1.1 승인된 누적4회 PASS

명령: `node qa/scripts/f25-browser.mjs <회차>`. 기존 CDP helper/격리 Chrome 및 사용자 frontend43122 읽기를 재사용한다. 모든 `/api`를 전송 전 인터셉트하여 합성 DTO만 주입, 타 origin 차단. 실제 API 전달0·DB 쓰기0. 프로세스는 본인이 만든 Chrome만 종료했다.

| 회차 | 결과·범위·원인 |
| --- | --- |
| 1 | FAIL. 예약slot은 focus됐으나 Enter에 CR text/unmodifiedText를 누락해 native 활성화 안 됨. POST0. failure-1 PNG 직접검토. |
| 시각 결함 | sr-only CSS 누락으로 빈칸마다 접근성 문구가 보임. frontend owner가 `.timetable-table .sr-only`만 scoped 보완하고 최종 build3 PASS. |
| 2 | 부분 PASS. 실제 Enter 진입·공백 title aria 오류/POST0·Tab/ShiftTab trap·Esc 초안확인/계속/버리기·호출버튼 focus복귀. date/23:30→다음날00:30/다음날 현황까지 화면 도달. 날짜 대기 predicate가 마지막 DOM node를 반환해 CDP Object reference chain is too long. boolean 규약 위반인 QA 도구 오류. |
| 3 | 부분 PASS. 2회차 키보드·초안 성공은 재사용. date/time 변경·다음날 현황·sr-only width<=1px·라이트1440 PNG PASS. 뒤 10:00 빈칸 pointer가 nearest scroll 후 sticky 헤더 아래에 놓여 기존 상세 팝업을 클릭: 상세 API5종 대역 미등록으로 차단, 예약 POST0, conflict 이후 미도달. failure-3에서 상세 팝업 확인. 기본 상한 도달·재실행 중지. |
| §14 v1.1 승인 | 사용자 “CSS 보완·최종 추가 검증 승인”. 앞선 브라우저1회 질문과 v1.1을 합쳐 추가총1회(누적4)만 승인. 시간 select CSS+frontend build4+남은 browser4를 포함. 소유자 CSS/build4 PASS 인계 후 실행. |
| 4 | PASS. 기존 keyboard/초안2회차 및 date3회차를 재사용. center scroll+elementFromPoint target hit·mobile 실제button·모든 대기Boolean·상세 안전대역을 보완한 마지막1회에서 아래 남은 흐름과 CSS 영향만 확인. 통과 즉시 종료. |

원본: [1](browser-1.json), [2](browser-2.json), [3](browser-3.json), [최종4](browser-4.json). 최종 PNG 두 장은 직접 열어 라이트1440/다크390의 정렬·색상·팝업 경계·개인정보 없음과 합성 표시를 검토했다. `qa/artifacts/F25/reservation-light-1440.png`, `reservation-dark-390.png`에 비추적으로 보관한다.

최종4회차 증거:

- select2개 라이트 높이44px로 date44px와 동일. 배경 RGB255/255/255, 글자 RGB17/20/26, radius8px가 date와 일치. 모바일도44px, 다크 배경 RGB27/32/44. 루트/팝업 가로 넘침0.
- 409 입력 유지 및 현황2+시간표1=3회 조회. 처리 중 fieldset/닫기 차단·Escape 유지. 201 성공 후 같은 URL/필터 및 내부 scroll 목표798px=실제798px, 확정·동일 회원 겹침 warning 표시.
- 현황503은 빈 시간으로 처리하지 않고 제출 차단, 명시 새로고침 후 회복.
- 합성 응답 유실 뒤 Date 생성자와 Date.now를 함께 한국 다음날00:01로 고정. 재렌더된 form.noValidate=true, input min=2026-12-06/value=2026-12-05/rangeUnderflow=true 상태에서 동일 key·동일 body 요청이 실제 인터셉트됨. 원래 Date는 응답 주입 전에 원복했고200 replay 결과로 성공 안내했다. 자동 재시도0.
- AuthProvider의 실제 BroadcastChannel `space-hub-auth`/`changed` 규약으로 다른 합성 user ID와 CSRF 상태를 수신. 이전 초안 폐기 및 새 팝업 제목 빈값 확인, 새 요청 key가 이전과 다름을 확인.
- 모바일390의 실제 예약 버튼으로 진입, 실제 테마 버튼으로 다크 적용, 모든 팝업 경계가 viewport 안이며 두 시간 컨트롤44px.
- 대역 POST5개, errors0, 실제 API 전송0, DB 쓰기0, 자동 재시도0. 본인 Chrome 종료. 사용자 frontend 프로세스는 유지.

## 독립 읽기 검토·기존 QA 도구 호환

- `reservation.service.ts`: 요청 정규화·서버 결정 organizer/status/visibility, actor/session→building→floor→space SHARE→운영 snapshot→최신 actor/현재시간 검사, 저장5종+요청결과 단일 tx와 저장 후 검사 확인. FK/제약 에러 원문은 외부 응답에 사용하지 않는다.
- `operating.service.ts` loader는 건물/층/공간 정책, windows와 요청 양일 closures를 읽고 정책 SHARE 잠금한다. 기존 런타임 정책 권한은 개발자 실제 API 생성 및 이번 휴무 경쟁400으로 확인된다. 순수 시간/+30일/양일운영 단위 PASS는 재사용한다.
- `timetable.service.ts`는 예약 조회를 spaceId/startAt/endAt만 select하며 DTO에는 시간/종류만 포함. 타인 예약 제목·설명·ID·예약자·참석자 select/전송 없음.
- `error.filter.ts` F25 오류는 고정 code/message만, `configure.ts` 로그 sink는 timestamp/requestId/method/정형route/status/duration/errorCode만. title/description/body/query/cookie를 기록하지 않음. `/api/spaces` no-store 확인. 실제 오류 no-store/입력 원문 비노출은 race5 HTTP assertions에도 포함됐다. 운영 로그 스트림 실수집은 하지 않았으며 읽기 검토로 구분한다.
- F21 브라우저 삭제 fixture에 현행 운영4종+F25종속4종을 추가했다. F22 API/F22층 API/F24 API의 삭제 preview 신규4종 비음수 정수 검사를 함께 보강했다. 기존 PASS 실행은 재실행하지 않고4스크립트 `node --check` PASS.

## IntelliJ·수동 확인·README

구동 변경은 QA가 수행하지 않았다. 기존 경로/현재 기능 브랜치에서 공용 Docker DB 준비 및 migration21개 적용 상태는 backend 기록을 따른다. backend/package.json `start:dev`(workdir backend,43121) → frontend/package.json `dev`(workdir frontend,43122) 순서. 현재 사용자 frontend 유지, backend 사용자 Stop 상태이며 owner 합성 서비스와 구분한다. 승인 회원 로그인→`/timetable`→미래 빈30분→제목입력→예약하기→확정/점유·동시충돌 확인. 본인 IntelliJ Run Stop으로 종료하고 공용 DB를 임의 종료하지 않는다. [통합 실제 실행·수동 안내](../../../docs/f25-intellij-check.md). 환경/계정/MFA 준비와 사용자 수용 완료를 QA 대역 PASS로 대신하지 않는다. 취소/변경은 후속 기능이다.

README는 새 기능/화면 반영 필요를 root에 전달했고 root가 소유한다. QA는 수정하지 않았다. 사용자 수용은 대기다.

## 보류 시점 시각 검토

라이트1440 PNG에서 title/date는 공통 약44px 컨트롤이지만 두 시간 select는 native 약21px·기본 테두리로 보인다. styles.css의 `.field input`은44px이며 기존 `.space-section select`/`.operating-policy-panel select`는44px·토큰을 사용하나 reservation select는 해당 범위에 들어가지 않는다. CSS 누락 결함으로 root에 전달했다. 이 시점의 약21px는 PNG 관측값이며 computed geometry를 수집한 수치는 아니다. 이후 §14 v1.1 승인·소유자 CSS/build4 완료 뒤 누적4회에서 최종44px와 공통 토큰 일치를 실제 computed style/rect로 확인했다.

## 최종 판정·회차 종료

개발자 기본 API/정책·회귀 PASS를 재사용하고 독립 DB 경쟁은3회차5항목+승인5회차2항목, 브라우저는2/3회차 기존 PASS와 승인4회차 남은 흐름의 합집합으로 PASS다. 실패 준비 원인·첫 API 전송 정정·정확 소유 정리·모든 추가 승인은 위 단일 기록에 보존했다. QA 코드 외 제품 소스/환경/기동을 수정하지 않았다. QA4개 기존 스크립트 구문 확인과 최종 `git diff --check -- qa` PASS. 실제 사용자 수용은 대기이며 이 판정과 분리한다.

검증된 예방안(root 공통 개선 기록/Workflow 반영용): deferred CHECK는 UPDATE 직후 성공해도 COMMIT 실패할 수 있으므로 경쟁 요청을 예외 경로까지 정착시켜 결과·소유 쓰기를 회수한다. 부모 비활성 준비는 소유 자식 불변조건을 지키고 원래 ACTIVE 목록만 복원한다. 정지 복원은 authVersion으로 기존 세션을 무효화하므로 후속 경쟁에 같은 세션을 재사용하지 않는다. 짧은 세션은 idle<=absolute·lastSeen<=idle를 지키며 두 시간 필드를 함께 원복하고 만료를 마지막에 둔다. CDP 대기는 Boolean, Enter는 CR, sticky 스크롤 뒤 클릭은 center/hit, 모바일은 실제 button을 사용한다. 자정 검증은 Date.now만이 아니라 Date 생성자·native min/rangeUnderflow와 noValidate를 관측한다.
