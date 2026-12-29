# F27 독립 QA 실행 원본

현재 상태: 자동 QA 완료(API1 PASS, 브라우저4 PASS·기존 실행2의 두 PASS 재사용), 합성 fixture/소유 Chrome 정리 완료. 사용자 수동 수용은 대기다. 아래 실행 대기·미실행 문구는 해당 시점의 이력이며 최종 상태는 마지막 결과를 따른다.

- 승인: PLAN-047 v1.0, 사용자 2026-12-22 “진행해주세요.”. 대상 `feat/92-member-participants`, 이슈 #92.
- 담당 `/root/qa_f27`; 쓰기 `qa/**`만, 공용 DB/합성 fixture는 backend 소유. 실제 thread ID는 root에 전달했다.
- 자동 retry 0. API/browser 범위별 최초 포함 최대3회. 통과 검사는 반복하지 않는다.
- 2026-12-22 root가 QA 스크립트 작성·구문 검사만 해제했다. 실제 실행/DB/API/Chrome은 아직 미승인(runtime release 대기).

## 인계받은 선행 검사

| 범위 | 누적 결과 |
| --- | --- |
| Backend typecheck | 1회 PASS |
| Backend build | 1회 신규 테스트 generic 오류 FAIL → 2회 PASS |
| Backend policy | 최초4개 PASS; HTTP 포함 묶음은 sandbox listen EPERM 후 권한 실행2회 PASS, 기존 정책은 누적2회 |
| Frontend typecheck/build | 각각1회 PASS |
| Frontend F25/F27 선택 테스트 | 1회9/10 PASS(복합 AbortSignal 객체 동일성 가정 오류) → 2회 취소 전파 관측으로10/10 PASS |
| Backend 실제 QA fixture 준비 | 시작1회 building 준비 실패·소유 데이터 정리 완료. 2회는 권한 대기로 아직 미실행 |

통과한 선행 검사를 다시 실행하지 않는다. API/browser PASS와 fixture 준비 PASS를 혼동하지 않는다.

## 독립 검증 설계

- 실제 API/PostgreSQL: namespace 제한 이름·부서 검색, literal wildcard,20개 페이지·정렬·최소 DTO, 인증/Origin/CSRF/입력, 부적합 참석자/정원·부분 쓰기0, participant createMany fault rollback와 같은 키 재시도, 정렬 집합/빈 배열 멱등, 선택회원 FULL·무관 SUMMARY/비공개404, 상담실, 상호 선택/공간 경쟁, 관측한 잠금 대기 중 정지/정원 변경, 마지막 전용 rate429.
- 공간 `secondary.spaceId`는 root/backend가 participant fault를 먼저 arm한 뒤 해당 시나리오에서만 사용한다.
- 직접 SQL은 manifest의 소유 사용자·공간·세션과 API가 반환한 이번 예약 ID만 사용한다. 공유 throttle 임의 삭제는 하지 않는다. backend가 캡처한 실제 fixture throttle 키를 종료 시 정리한다.
- 브라우저: 기존 Chrome CDP helper, 실제 빌드 UI·합성 응답으로 debounce/페이지 중복 제거/키보드 선택·제거/고정예약자/정원/오류·빈결과/오래된응답/닫기 초기화·저장소 비노출,1440 light/390 dark 스크롤·스크린샷.
- manifest 인자 제공 시 브라우저 마지막 시나리오만 실제 검색/예약 생성 API로 전달한다. 세션/목록/현황 화면 데이터는 합성이므로 전체 종단간 인증 검증으로 과장하지 않는다. rate429 전에 브라우저를 실행해야 한다.
- API 오류503 주입은 전용 fixture 결함 주입이며 실제 영속 transaction rollback을 검사한다. 실제 외부 서비스/Slack 전송은 없다.

## 실행 기록

스크립트 작성 후 `node --check qa/scripts/f27-api.mjs`, `node --check qa/scripts/f27-browser.mjs` 구문 검사 PASS. 제품/브라우저/DB 실행0. 실제 API·브라우저 결과 파일은 아직 없다.

## 결과·정리

실행 대기. QA 소유 프로세스·임시 캐시는 아직 생성하지 않았다. 실행 후 기존 CDP close가 소유 Chrome과 프로필을 제거하며 필요한 JSON·스크린샷은 보존한다. 서비스 종료·fixture 전체 정리는 backend에 인계한다.

## 실행 전 root 검토 반영

- 실제 API 전달 시 표시용 공간 ID를 manifest의 소유 공간 ID로 초기화했다. 반환 DTO를 바꾸지 않는다. 건물/층·인증/현황은 여전히 합성 응답이다.
- 정지/복구 검증은 세션 없는 `search-00` 합성 참석자로 분리했다. 상태 변경에 따른 authVersion 증가가 뒤의 attendee 세션을 무효화하지 않게 했다. 실제 멱등 재생·현재 상태409 검사는 유지한다.
- 기존 설치 TypeScript printer로 QA 스크립트의 분리된 문장·블록을2칸 들여쓰기로 정리했다. 새 의존성·formatter 설정은 없다. 정리 단계의 구문 검사는 모두 PASS였고 최종 두 스크립트도 PASS다. 제품 QA 실행 회차는 여전히0이다.

## 브라우저1 — FAIL (준비 DTO)

root가 실제 명령을 실행, 종료1. `browser-1.json`에서 stage prepare·관측0·검색0·interception 오류0·프로필 정리를 확인했다. 이전 child 권한 대기 중 취소한 호출은 미시작이며 이 실행과 중복 집계하지 않는다.

원인: F25에서 재사용한 시간표 대역의 RESERVED interval에 F26의 `detailLinks=1`일 때 필요한 `detailAccess`가 없었다. 현재 TimetablePage는 detailLinks=1을 항상 요청하며 `parseTimetable`이 없는 값을 거절하므로 공간 DOM 준비 조건에 도달하지 못했다. 제품 결함이 아닌 QA 대역 계약 누락이다.

최소 수정: 요청의 detailLinks=1인 경우에만 `detailAccess:NONE`을 제공한다. dialog 내 기본 현황 요청의 strict DTO는 유지한다. 다음 실행을 위해 준비 단계명을 구분하고 실패 시 소유 합성 페이지의 pathname·선택자 개수·상태/alert 및 스크린샷을 보존한다. 브라우저2는 root가 manifest를 제공해 실행하며 아직 미실행이다.

## 브라우저2 — FAIL (스크롤·테마 준비 관측)

`browser-2.json`: 키보드 진입/고정예약자/안내/debounce 및 키보드 선택/페이지중복제거/정원/제거초점 두 그룹 PASS. layout 단계에서 FAIL; 오류/오래된응답/실 API 전달은 미도달이다.

원인: dialog의 scrollHeight를 검사했으나 실제 `.space-detail-dialog__body`가 overflow:auto를 소유하며 dialog는 overflow:hidden이다. 실패 스크린샷에서 내부 스크롤은 보이나 실행2의 숫자 geometry는 수집하지 않아 소급해 확정하지 않는다. prefers-color-scheme 대역도 data-theme 기반 앱 테마를 바꾸지 않았다.

수정: 실행3은 두 PASS 그룹을 browser-2.json에서 재사용하고 필요한 상태만 준비한다. 남은 layout에서 실제 본문 스크롤 높이와 scrollTop 이동·picker 가로폭·dialog 폭을 각각 수집/검사한다. 라이트 촬영 후 dialog를 닫고 실제 theme-switch 버튼으로 다크 전환, data-theme=dark 확인 뒤 모바일 dialog를 새로 열어 촬영한다. 제품 CSS 수정은 하지 않았다. 실행3이 실패하면 추가 승인 전 중단한다.

## 교체 담당자 실행3 사전 검토

`/root/qa_f27`의 모델 사용량 제한 후 `/root/qa_f27_resume`가 QA 단독 쓰기를 인계받았다. 부모 설정 상속이며 별도 모델 지정을 하지 않았다. 담당자 교체로 누적 회차를 초기화하지 않는다. root가 실제 runtime을 실행하고 QA는 스크립트·결과·기록을 담당한다.

실행3 흐름에서 모바일 새 dialog의 검색어만 입력한 상태는 `dirty=false`임을 실제 ReservationDialog와 대조했다. 이 경우 닫기가 즉시 완료되므로 discard helper가 실제 확인 버튼이 있을 때만 누르도록 최소 수정했다. 기존 실제 확인 절차와 검증 기준은 유지한다. 두 스크립트 `node --check` PASS. 브라우저3/API1은 아직 실행하지 않았다. backend fixture 시작4 READY와 사용자 추가1회 승인 기록은 root 계획서에서 확인했으며 추가 fixture 시작은 허용되지 않는다.

장시간 중단 경계: root의 clock 확인은12:13 UTC로 fixture 시작07:40 UTC 이후 약4.5시간이 경과했다. PTY11122는 살아 있으나 일반 합성 세션의 유휴30분 만료 가능성이 있어 마지막 브라우저3을 보류했다. backend 소유자가 기존 소유 일반 세션·proof의 제한적 유지와 유효성 확인을 담당한다. 의도적 expired/recovery 자료와 절대8시간 정책을 보존하며 fixture 재시작이나 새로운 QA 회차로 계산하지 않는다. 준비 확인 전 QA runtime은 실행하지 않는다.

## 브라우저3 — FAIL (모바일 예약 진입 준비)

root 실행의 `browser-3.json`: 기존 두 그룹 REUSED_PASS, 새로운 PASS0, 실제 API 전달0. `failure-3.png`는390px 다크 시간표이며 dialog가 없다. 따라서 테마 전환은 성공했고 모바일 dialog 진입 전 실패했다.

확인 원인: `open()`이 데스크톱 `.timetable-reserve-slot`만 선택했다. 제품 CSS는760px 이하에서 `.timetable-desktop`을 숨기며 모바일은 별도 공간 선택과 `10:00 이 시간 예약` 버튼을 제공한다. 숨겨진 데스크톱 버튼의 getClientRects 대기가 timeout된 QA 준비 오류다. 기본3회 소진 후 수정·실행을 중단하고 읽기 전용으로 진단했다.

## 브라우저4 추가1회 승인·준비

2026-12-22 사용자 “브라우저 QA 추가 1회 허용”을 root가 전달했다. 남은 layout/오류/오래된 응답/실제 전달 범위에 한해 실행4를 허용하며 기존 두 PASS는 재사용한다. 모든 `open()`에서 실제 반응형 상태를 확인하고 모바일 공간 선택값·카드 제목을 기다린 뒤 정확한 시간 버튼을 실제 포인터 hit 검사로 클릭하도록 최소 수정했다. 실행4 허용 guard와 substep 진단을 추가했으며 구문 검사 PASS. 제품 소스는 변경하지 않았다. 실행4가 실패하면 추가 승인 전 중단한다.

root 전달: 기존 일반 합성 세션4역할은12:16 UTC에 backend 소유자가 제한적으로 유지했다. invalid-role fixture는 그대로 두었으므로 향후 API의 pending/suspended/recovery broad401/403 검사는 장시간 경과 후 세션 만료에 따른 거절일 수도 있다. 이를 각 상태나 MFA 경계의 독립 증명으로 확대하지 않는다. API0이며 browser4 이후 rate429를 마지막에 실행하도록 직렬 조율한다.

## 브라우저4 — PASS, 통과 후 종료

`browser-4.json`과 root 종료0 확인. 두 키보드/검색·선택 그룹은 실행2의 PASS 증거를 재사용하고, 실행4는 layout·빈 결과/오류/rate 대역/재시도·오래된 응답/닫기 초기화/메모리·실제 API 전달4그룹 PASS다. 자동 retry0, interception 오류0. 기본3회와 명시 추가1회를 누적4회로 유지하며 더 실행하지 않는다.

모바일 실제 측정: 다크, picker 폭/scrollWidth328/328, dialog366px, 본문 clientHeight737/scrollHeight2412, scrollTop476→0. 스크린샷은 `qa/artifacts/F27/participants-light-1440.png`(99,270bytes)와 `participants-dark-390.png`(63,025bytes)에 보존했다. root가 시각 검토한다.

실제 검색200·생성201은 빌드 UI에서 실제 fixture API로 전달했다. 인증/목록/건물/현황은 합성 대역이므로 전체 인증부터 시작하는 순수 E2E로 표시하지 않는다. 생성 예약 `5dd4fd3c-5858-420f-8ab6-50ed3649da0f`는 이번 fixture primary 소유이며 backend 최종 정리 대상에 포함한다. 소유 Chrome 종료·프로필 제거는 helper 정리 경로를 사용했다. 필요한 JSON·PNG는 증거로 보존한다.

## API1 — PASS, 통과 후 종료

root가 secondary 공간의 participant fault를 arm한 뒤 실행했다. `api-1.json`·root session61510 종료0: 실제 API/PostgreSQL8그룹 모두 PASS, cleanup=true, autoRetries0. namespace/페이지/최소DTO·wildcard, 입력/인증/Origin/CSRF, 부적합 참석자/정원·부분쓰기0, 실제 transaction fault rollback·같은 키 재시도, 정규화 집합/빈 배열 멱등·F26 FULL/SUMMARY/404·상담실, 상호 선택/공간 경쟁, 실제 잠금 대기 중 상태/정원 변화, 마지막 사용자/IP429를 관측했다. 통과한 API는 재실행하지 않는다.

인증 한계: 장시간 경과 후 invalid-role 합성 세션은 의도적으로 유지하지 않았으므로 해당 broad401/403 결과만으로 pending/suspended/recovery별 독립 거절 원인이나 MFA 경계를 확정하지 않는다. 실제 신규 참석자 상태 거절과 잠금 중 상태 변화 검사는 세션 없는 합성 search-00으로 별도 수행했다.

## 최종 누적·정리 상태

| 범위 | 누적 판정 |
| --- | --- |
| 실제 fixture 시작 | 기본3회 후 사용자 “추가 시작 1회 허용”의4회차 READY. 추가 시작 없음 |
| 브라우저 | 기본1~3 FAIL(QA 준비 결함), 명시 추가1회의4 PASS. 기존2 PASS 그룹 재사용, 남은4그룹 PASS |
| 독립 API | 최초1 PASS·소유 생성 예약 정리 true. 후속 실행 없음 |

`qa/artifacts/F27` 아래 Chrome 임시 프로필 디렉터리가 없는 것을 실제 확인했다. JSON 실행 증거·합성 PNG는 보존했고 QA가 새로 시작한 잔여 프로세스는 없다. API 정리는 자신이 반환받은 예약만 대상으로 했으며 브라우저 예약과 전체 합성 fixture 정리는 backend 정상 close 결과를 기다린다. 제품 소스·환경·의존성·DB 이력 변경은 QA가 수행하지 않았다. 실제 replacement 모델 ID는 도구로 확인하지 못했으며 부모 설정 상속만 기록한다.

최종 정리 완료(root 전달): PTY11122에 정상 close 후 종료0 `F27_QA_SERVER_CLOSED cleanupComplete=true`. Manifest ready=false·cleanupComplete=true·roles cleared=true, closedAt `2026-12-22T12:30:26.383Z`. 브라우저 생성 예약을 포함한 전체 소유 fixture 정리가 완료됐으며 DB/볼륨은 보존했다. 소유 Chrome profile0 확인.

시각 검토(root): 최종 두 PNG 모두 확인했다. 모바일 다크는 dialog366px에 안내/검색이 들어가고 가로 넘침 없이 실제 본문 스크롤이 가능해 PASS. 데스크톱 라이트도 정상 배치이나 목록 스크롤 위치 때문에 공개 README에는 모바일 합성 화면만 사용한다. 공개 이미지 복사·README 반영은 root 담당이다. QA 추가 실행·수정은 종료한다.
