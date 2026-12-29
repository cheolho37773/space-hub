# PLAN-016 — F11 비밀번호 분실 초기화·본인 변경

버전 **v1.0** · 2026-11-23 KST · 작성자 orchestrator · 상태 **COMPLETED — 구현·자동 QA·test/dev migration·사용자 IntelliJ 수용 완료**

## 최신 판정 — 2026-11-23

**F11 최종 완료.** 사용자 **“인텔리제이로 수동 확인도 완료하였습니다.”**를 수신해 AC11과 안내한 필터/재발급 준비 키보드 보완을 사용자 보고로 수용했다. 직전의 이력 글자 크기 확인과 F11 전체 수동 확인을 구분한 뒤 받은 답변이다. native 키보드 자동 검사를 실행했다고 확대하지 않는다. 아래 대기/미완료 표현은 당시 진행 이력이며 현재 상태는 이 완료 기록을 따른다.

구현·독립 자동 QA·test/dev migration/기존 자료·권한 보존과 사용자 수용을 모두 마쳤다. 마지막 브라우저 경계는9회차 PASS/10차 미실행, 필터 시각 범위는 최초1회 PASS다. 이력 글자 크기 수정도 사용자 확인을 받았다. [QA 원본](../../qa/reports/F11/runs.md)의 실제/대역·취소 후 늦은 응답 주입 거절 한계와 회차를 유지한다. AC01~11 완료 / Git commit·push 미실행 / push 별도 승인 필요다. UI01/OPS04는 별도 대기로 유지한다. Google OAuth/F12·이메일/H10·공개 배포·오프라인 복구는 이번 완료에 포함하지 않는다.

사용량 종료 분석: OPS04 활성 경계 충돌로 F11 역할별 독립 토큰 수치는 집계 불가다. 가짜 종료·수치를 만들지 않았다. backend 최초 PASS와 frontend 기존12건 PASS를 재사용했고 실패한 신규3파일만 재검증했다. QA의 실패 구간 관측 부족·독립 viewport 준비 누락·미지원 email selection API 단언이 주요 재작업이었다. 단계별 안전 진단·독립 선행조건·요소 API 지원 확인을 개선 기록/QA Workflow에 반영했고9차 성공 즉시 종료했다. 필터도 첫1회 성공 후 종료, 이력 CSS 수용에는 새 검사/서비스를 추가하지 않았다. 비용·절감률은 산출하지 않았다.

추가 UI 수용 피드백: 초기화 요청 이력 summary13px보다 항목 h3의 브라우저 기본 크기가 커 제목 위계가 역전됐다. F11 history 영역에만 summary14px/기존 두께, 항목 제목13px/600, 작성자·시각·사유12px를 적용하는 CSS 최소 수정으로 처리한다. 다른 이력 화면/JSX/동작/API는 변경하지 않는다. 저영향 스타일 수정이므로 신규 테스트·타입/build·서비스·기존 QA 묶음은 실행하지 않고 선택자 특이성과 변경 범위를 읽기 검토한다. 실제 브라우저 수용은 사용자 재확인으로 구분하며 F11 전체 완료는 대기다.

이력 글자위계 수정 완료: frontend가 위 CSS를 적용했고 root/담당자가 F11 한정 선택자와 기존 plain-reason보다 높은 우선순위를 읽기 확인했다. 브라우저 실측/수용은 아직 확인하지 않았으며 추가 실행0이다. 사용자가 현재 화면을 새로고침해 확인할 수 있다.

이력 UI 사용자 수용 기록: 2026-11-23 위 글자위계 수정 안내에 대해 사용자 **“확인하였습니다.”**를 수신했다. 해당 이력 글자 크기 수정의 수동 확인 완료로 반영한다. 이 답변을 F11 전체 시나리오·필터/native 키보드 또는 UI01 최종 수용으로 확대하지 않는다. 추가 코드/검증/서비스/Git 작업은 없다.

수동 확인 피드백 처리 완료: 사용자가 요청 상태 선택 상자의 기본 브라우저 표시와 새로고침 버튼 세로 배치 이미지를 제시했다. 승인된 F11 UI 수용 범위의 스타일 누락이었다. `ResetPages.tsx`의 toolbar에서 CSS가 없는 `review-toolbar`를 기존 심사 화면이 사용하는 `review-actions`로1곳 교체했다. 추가 CSS/API/권한/상태/문구 변경은 없다. F11-UI-FILTER 시각 범위 첫1회(2026-11-23T03:32:15.786Z) PASS:1440/360 모두 select44px/테두리1px/반경8px·버튼 하단차0/가로 넘침0과 초기 조회/새로고침의 합성POST2건을 확인했다. root/QA가 비밀 없는 [데스크톱](../../qa/artifacts/F11/filter-1440.png)·[모바일](../../qa/artifacts/F11/filter-360.png) PNG를 직접 확인했다. native 키보드는 여전히 수동 확인 대기다. 기존 마지막 지연 경계9회차 PASS/10차 미실행과 별도이며 제품 전체검사·DB/build를 반복하지 않았다. F11 전체 완료는 사용자 수용 대기다.

제품 구현과 승인된 독립 자동 QA, test/dev 추가 migration·기존 데이터/권한 보존 확인을 마쳤다. 실제 HTTP 최초1회7개 경계와 기존 브라우저 앞3개 PASS를 재사용했고, 마지막 경계는 승인된 추가 한도 안의9회차에 PASS하여10회차는 실행하지 않았다. 세부 회차·승인·실패 원인/판정 원본은 [QA 기록](../../qa/reports/F11/runs.md)이다. 기존 실패 이력은 아래에 유지한다.

9회차는 합성 API/실제 제품 UI에서 재발급 지연→로그아웃204/익명 준비→실제 Network 취소→다른 회원 로그인→취소 후 늦은 응답 주입 거절·이전 원문 DOM/input·storage0을 확인했다. 취소된 응답이 실제 렌더 단계까지 도달한 실험이라고 확대하지 않으며 generation 경계는 개발 단위 근거와 구분한다. native 필터와 재발급 준비 키보드는 아직 사용자 수동 확인 항목이다. key 중복 두 곳은 승인 범위에서 고유화했고 변경 모듈을 실제 브라우저에서 확인했다.

dev15432는 `node scripts/f11-migration-check.mjs dev` 최초1회(2026-11-23T03:18:33.354Z) PASS다. 소유 DB identity·기존 baseline/사용자 양 version·상태/역할·credential/MFA/session/이력·bootstrap·권한/CHECK 보존, 신규 metadata false/null·가짜 reset0·runtime 최소권한을 확인했다. dev 합성 probe/실계정 비밀번호 변경은 하지 않았다. 사용자3000/9229와 소유3001 listener가 없는 상태를 확인했으며 IntelliJ에서 백엔드를 직접 재시작할 수 있다. 소유 QA5174도 종료했다. [backend 인계](../../backend/docs/f11-password-reset.md), [frontend 인계](../../frontend/docs/f11-passwords.md)를 따른다.

AC01~08·합의된 AC09 자동 경계·AC10은 PASS, AC11과 명시한 키보드 수동 보완은 대기다. **F11 전체 완료 체크는 아직 하지 않는다.** 사용자 가상 회원의 분실 요청→다른 운영자 승인/직접 전달→임시 로그인/최초 변경→새 로그인과 본인 변경을 IntelliJ에서 확인한 뒤 마감한다. UI01도 사용자 확인 대기이며 F11 결과로 완료하지 않는다. 구현 완료/자동 검증 완료/사용자 수용 대기, Git commit·push 미실행이다.

사용량 분석: OPS04 활성 경계와 충돌해 F11 역할별 독립 토큰 수치는 집계 불가다. backend는 최초 PASS를 재사용했고 frontend는 실패3파일만 재검증하여 기존12건 반복을 피했다. 주요 재작업은 QA의 불충분한 실패 구간 관측, 독립 분기의 viewport 누락, 미지원 email selection API 단언에서 발생했다. key·포인터/viewport를 함께 바꾼 결과를 단일 원인으로 확정하지 않는다. 진단 단계 분리·독립 준비·API 지원 확인을 [개선 기록](../lessons-learned.md#f11-qa-setup-02-독립-시나리오의-화면-준비와-진단-api-지원-여부)과 [QA Workflow](../../workflows/qa-feature.md)에 반영했다. 승인된8~10 중9차 성공 즉시 종료했고 성공한 다른 범위는 반복하지 않았다. 수치·청구 비용·절감률은 만들지 않았다.

상세 승인 기록: 2026-11-23 09:45 KST경 사용자 **“PLAN-016 v1.0 F11 승인합니다.”**를 확인했다. 아래 API/DB·제한 세션·본인 변경/운영자 승인·test/dev 추가migration·제한QA·사용자 확인·문서 범위를 승인받았다. 이메일 H10/오프라인 복구/배포·Git push·QA 초과는 제외한다. 아래 미승인 표현은 작성 경위이며 현재 상태는 이 기록을 따른다.

시작 시 작업 트리의 사용자 staged 문서와 기존 미커밋 공통 문서를 확인해 보존했다. UI01/OPS04는 start만 있고 finish가 없어 활성 상태다. 동시 활성 금지를 우회하지 않고 F11 독립 사용량 집계 불가로 기록하며 OPS04 혼입 한계를 유지한다. 구현은 기존 backend→frontend→QA 담당자를 순차 재사용한다. 공개 계약은 [F11 계약](../contracts/F11-password-reset-api.md)으로 고정한다.

실행 환경 확인: 사용자 개발3000 listener가 있어 인증 스키마 변경의 자동reload 영향을 설명했고, 사용자가 **“백엔드를 중지했습니다”**라고 확인한 뒤 기존 서비스 통합 편집을 진행한다. test검증/독립QA 후 devmigration 순서는 유지한다. 사용자는 별도로 **“UI01은 아직 확인이 필요합니다”**라고 답했으므로 UI01/OPS04를 완료/종료하지 않으며 F11은 계속 진행한다.

backend 1차 인계: Prisma client generate·build·선택7건·기존 영향3건·test migration 보존/권한·실HTTP 최소 흐름이 각각 최초1회 PASS다. 실제HTTP는 같은202/floor·승인 원문/GET미노출·단일auth epoch/옛세션 철회·임시30분/제한 모드·현재값 오류와세션 유지·변경/전체logout/정상로그인·직접 변경/회원·MFA 보존을 확인했고, 합성 fixture cleanup/기존 baseline 보존도 PASS다. API3001은backend 소유로 유지하며 dev15432에는 아직 배포하지 않았다. 제품 backend 코드는 동결해 frontend에 인계했고 QA는 추가경합/응답 유실/재발급·직접capability 경계에 집중한다. 현재 판정은 F11 전체 완료가 아니다.

frontend 인계: 타입 첫1회 PASS 후 최소 구문 수정에 따른 최종2회차 PASS, 신규 실패3파일만2회차10/10 PASS, build 최초1회 PASS다. 기존 영향12건의 첫 PASS를 재사용했다. Node strip-only 미지원 구문과 SSR 속성 순서 가정의 원인·예방은 [개선 기록](../lessons-learned.md#f11-runner-01-typescript-타입-검사와-실제-node-실행-구문의-차이)에 반영했다. [frontend 실행 기록](../../frontend/docs/f11-passwords.md)을 기준으로 소유 QA 웹5174를 준비했고 독립 QA에 인계했다. 개발 DB 적용·사용자 수동 확인은 아직 남아 있다.

독립 QA 판정: [누적 원본](../../qa/reports/F11/runs.md)의 실제 HTTP 7개 경계와 fixture cleanup/기존 baseline 보존은 최초1회 PASS다. 합성 API를 사용하는 브라우저 앞3개 checkpoint와 360/1440 빈 폼은 PASS다. 마지막 지연 재발급→로그아웃→다른 계정 전환은 ISSUED 필터 선택 준비에서 총3회 실패해 미도달이며 추가 수정·실행을 중단했다. Enter 보완/기존 rawKeyDown 방식으로 해결하지 못했고 실제 option/index·change 관측이 부족하므로 키보드 또는 제품 원인을 확정하지 않는다. AC01~08 PASS, AC09 부분 완료, AC10 test PASS/dev 보류, AC11 사용자 확인 대기다. root도 비밀 없는 PNG2를 직접 확인했다. 개발 DB15432 적용과 IntelliJ 재시작 안내는 독립 QA 완료 후 진행한다.

추가 승인 범위는 마지막 브라우저 checkpoint만1회(누적4회차, 약3~5분)다. 2026-11-23 사용자 **“마지막 브라우저 검증 1회(누적 4회차, 약 3~5분)를 승인 합니다.”**를 확인했다. 실제 option/index·초기 검색 완료·focus/change/검색 발생을 안전한 메타데이터로 관측하고 준비 선택 동작을 확인한 뒤 같은 지연 응답/로그아웃·취소/다른 계정 경계만 검증한다. 기존 HTTP/브라우저 PASS3은 반복하지 않으며 제품 변경·DB 변경·설치·원문 캡처는 포함하지 않는다. frontend 소유5174만 준비하며 전체 API 대역인 이번 검증에 backend3001은 재시작하지 않는다. 5회차는 승인되지 않았다.

4회차 결과: 초기 PENDING 조회/빈 목록 완료·실제 option 순서/ISSUED index·select focus는 정상이나 native 입력 후 change 이벤트0·ISSUED 검색0으로 실패했다. 지연 응답/로그아웃/다른 계정 본 검증에는 미도달했다. 선택 이벤트 미발생까지 관측했을 뿐 OS/자동화/제품 원인은 확정하지 않는다. 승인된 추가1회를 소진해 수정·실행을 중단했고 소유 QA5174도 종료했다. HTTP·기존 브라우저 PASS3·PNG는 반복하지 않았으며 backend/DB 실행0이다. dev15432는 미적용 상태다.

### 승인된 대안: 마지막 경계5회차1회

목표는 필터 입력 자동화와 지연 응답/계정 전환 검증의 의존성을 분리하는 것이다. 제품 소스·API 계약·필터 DOM 값을 변경하지 않는다. 합성 PENDING 요청을 정상 승인 UI로 처리해 ISSUED 상세를 만든 후 일회 원문을 닫고, 그 상세에서 재발급 응답을 지연시켜 로그아웃204/익명 상태·실제 요청 취소·다른 합성 계정 로그인·늦은 원문 미노출/영속 저장0을 검증한다. 승인 흐름은 사전조건 준비이며 기존 성공 checkpoint 전체를 재실행하지 않는다. 운영자 원문 화면 캡처·clipboard·실 API/DB 쓰기는 없다. 필터 native 키보드 동작은 미검증으로 유지하고 IntelliJ 수동 확인 항목으로 별도 안내한다.

허용 범위는 QA 마지막 checkpoint의 준비 fixture/스크립트 최소 수정과 브라우저1회(누적5회차, 약3~5분), 소유5174 준비/정리·증거 기록뿐이다. 통과한 HTTP/앞3개/PNG·타입/build 재실행과 제품 변경은 제외한다. 2026-11-23 위 대안과 누적5회차1회 승인 요청에 대한 사용자 **“승인 합니다.”**를 확인했다. 실패하면 다시 중단하고 자동6회차를 실행하지 않는다. backend/DB는 이번 브라우저 실행에 사용하지 않는다.

5회차 결과(2026-11-23T02:03:27Z): PENDING 요청 승인→ISSUED 상세→초기 원문 미표시/닫기 준비는 PASS, 필터 호출0이다. 이어진 재발급 사유 입력 helper에서 실패해 실제 재발급 지연/로그아웃·계정 전환에는 미도달했다. 기존 catch가 예외 종류/구간을 고정 BROWSER_OR_FIXTURE로 합쳐 저장했기 때문에 timeout·DOM 평가·CDP 입력 실패 중 어느 것인지 사후 복원할 수 없다. 확인된 문제는 QA 오류 분류와 폼 준비 관측 부족이다. 제품 코드는 읽기 대조에서 원인을 확정하지 못했으며 결함이 없다고 보장한 것도 아니다. 추가 수정·6회차 실행을 하지 않았고 소유5174는 종료했다. dev migration·F11 전체 완료·IntelliJ 재시작 안내는 계속 보류한다.

다음 검증의 선행 설계: helper를 요소 존재/표시·활성/label 개수/포커스·선택/CDP 입력으로 구분하고 단계별 boolean·허용된 고정 오류 분류만 기록한다. 예외 원문/DOM dump·입력값·비밀은 기록하지 않는다. 이 진단 보강과 재검증은 아직 구현하지 않았으며, 같은 마지막 경계의 다음 실행은 누적6회차로 별도 사용자 승인이 필요하다. 근거 없는 입력 가설만 바꾼 재실행을 먼저 요청하지 않는다. [개선 기록](../lessons-learned.md#f11-qa-diag-01-입력-helper의-실패-분류와-관측-누락)을 반영했다.

6회차 승인 기록: 2026-11-23 사용자 **“PLAN-016-F11-password-reset.md 의 진단 보강·마지막 검증 1회 범위를 승인합니다.”**를 확인했다. 직전 안내와 위 선행 설계의 진단 보강·동일 마지막 경계 누적6회차1회만 허용한다. PENDING 승인으로 상세를 준비하는 방식과 기존 지연응답/로그아웃·계정 전환 단언을 유지한다. 소유5174 준비/정리·원본 기록을 포함하며 기존 PASS3/HTTP/PNG·타입/build·실 API/DB 반복이나 제품 코드는 변경하지 않는다. 실패하면 추가 수정·7회차 없이 중단하고 새 진단 근거로 원인을 분석한다. 통과 시에만 최초 승인 범위의 dev migration·사용자 확인 단계로 이어간다.

6회차 결과(2026-11-23T03:02:22Z): 진단 보강을 구현하고 승인된1회를 실행했다. 정상 승인/ISSUED 상세/원문 닫기 준비는 PASS이며 재발급 준비 뒤 `fill-element-presence-reason`의 WAIT_TIMEOUT으로 실패했다. 사유 textarea와 decision form이 없어 표시·활성/label/포커스·선택/CDP 입력 단계에는 미도달했다. 승인용 동일 입력 helper는 전 단계를 통과했다. 따라서 이번 실패를 입력값·label·CDP 입력 문제로 볼 근거는 없다. 버튼 helper는 focus/Enter 전송까지만 확인해 실제 click 수신과 상세 유지/폼 출현을 구분하지 못한다. 제품의 onClick→setAction(REISSUE)→form 경로를 정적으로 대조했으나 수정할 제품 원인은 확정하지 못했다. 실제 지연응답/로그아웃·계정 전환은 계속 미검증이다.

6회차 후 추가 수정·실행은 중단했다. 후속 검증 설계가 필요하다면 버튼의 실제 click 수신·focus·선택 상세 유지·작업 form 출현을 값 없는 boolean으로 구분하는 것이 최소 범위다. 입력 방법 변경이나 제품 수정을 해결책으로 확정하지 않는다. 새 보강/7회차는 승인되지 않았다. 기존 HTTP/브라우저 앞3개 PASS는 유지하고 dev migration·IntelliJ 재시작·F11 전체 완료는 계속 보류한다.

### 정적 결함 발견·승인된 최소 수정/7회차 계획

frontend 소유자의 추가 정적 대조에서 `ResetPages.tsx`의 형제 ResetDecision과 TemporaryPassword가 동일한 `${id}/${version}` key를 사용하는 결함을 확인했다. 두 컴포넌트는 승인 성공 후 동시에 존재할 수 있다. 형제 key 중복은 수정 대상이지만, 이번 재발급 폼 미출현과의 인과는 아직 검증되지 않았다. 앞선 제품 결함 미확정 기록은 이 발견 전 판단이다. 소유5174는 종료했으며 사용자 프로세스와 dev DB는 변경하지 않았다.

제안 범위:

- frontend 소유자가 해당 key 두 곳만 각각 `decision/${id}/${version}`, `temporary/${id}/${version}`으로 분리한다. API/DB·권한·입력 정책·화면 구성·문구는 변경하지 않는다.
- QA 소유자는 마지막 경계의 재발급 준비 버튼을 실제 CDP 포인터 클릭으로 활성화하고, 대상 focus/실제 click 수신/선택 상세 유지/사유 form 출현을 비밀 없는 boolean으로 구분한다. 키 입력 재시도나 fallback loop는 없다. 해당 키보드 동작은 사용자 수동 확인으로 남기며 포인터 검증을 키보드 통과로 표시하지 않는다.
- 기존 PENDING 승인/원문 닫기 사전조건 후 동일 재발급 지연→로그아웃204/익명 ready→실제 취소→다른 합성 계정/늦은 원문·storage0 단언을 **누적7회차1회** 검증한다. 통과한 HTTP/앞3개/PNG는 반복하지 않는다. 키 문자열만 바꾸므로 별도 타입/build 반복 대신 기존 Vite의 실제 변경 모듈 로딩과 이번 브라우저 결과를 사용한다.
- 소유5174 준비/정리·증거 기록만 포함하며 backend/실 DB/설치·Git 작업은 없다. 실패 시 수정·8회차 없이 중단한다. 예상3~5분이며 이번 실패 원인 해결을 미리 보장하지 않는다.

2026-11-23 위 최소 수정/7회차1회 요청에 대한 사용자 **“수정·검증 1회를 승인합니다.”**를 확인했다. 해당 key 두 곳 고유화·마지막 경계의 포인터/준비 관측과 누적7회차1회·소유5174 준비/정리만 승인 범위다. 8회차나 다른 제품 수정은 승인되지 않았다. 다음 실행과 관계없이 현재 진단 보강은 완료됐고, F11 전체 완료·dev migration은 검증 결과 전까지 대기 상태다.

7회차 결과(2026-11-23T03:08:42Z): frontend가 key 두 곳만 분리했다. 실제 포인터 click1회/trusted click·선택 상세·재발급 form과 사유 입력 전 단계가 PASS했고, 재발급 요청의 응답 지연/networkId 확보까지 도달했다. 이후 로그아웃 버튼 대기 WAIT_TIMEOUT으로 실패해 실제204/취소/다른 계정/늦은 응답에는 미도달했다. key와 입력 방식을 함께 바꿨으므로 이전 폼 문제 해결을 key 수정만의 효과로 확정하지 않는다. 소유5174는 종료했고 추가 수정·8회차는 중단했다.

정적 대조에서 독립 lastOnly 분기는 앞 checkpoint가 설정하던1440 viewport를 설정하지 않으며 Chrome 실행에도 window-size가 없는 준비 누락을 확인했다. 제품은768px 이하에서 닫힌 사이드바를 숨기고 로그아웃 버튼이 그 안에 있다. 다만 실제7회차 width/버튼 enabled/rect는 기록하지 않아 이번 실패가 숨김 때문이라고 확정하지 않는다. 제품 로그아웃의 disabled는 session.busy이며 재발급 화면 view.busy와는 별개다.

### 승인된 QA 준비 보완·남은 경계 추가 한도

제안 범위는 제품 코드 변경 없이 QA 독립 분기 시작에1440×960 viewport를 명시하고 실제 적용값을 확인하는 것이다. 로그아웃의 존재/고유성·활성·표시/rect·메뉴 열림 상태·session busy를 비밀 없는 boolean으로 구분한다. 필요한 버튼은 실제 포인터 click 수신과 결과 상태를 확인하며 키보드 통과로 표시하지 않는다. 정상 승인→원문 닫기→재발급 지연→로그아웃204/익명 ready→실제 취소→다른 합성 계정/늦은 원문·storage0 단언은 유지한다.

같은 마지막 경계에 **추가 최대3회(누적8~10회차)**를 허용하며 최초 성공 즉시 종료한다. 2026-11-23 위 보완/추가 한도 요청에 대한 사용자 **“네 승인합니다.”**를 확인했다. 실패 시 구체적인 진단 근거로 QA 준비/관측 오류만 최소 수정하고 잔여 한도 안에서 재검증한다. 제품 결함이 드러나면 제품 수정은 이 요청에 포함하지 않고 멈춘다. 기존 HTTP/앞3개/PNG·타입/build·실 API/DB·의존성 설치·Git 작업은 반복하지 않는다. 소유5174 준비/정리·회차 기록만 포함하며 전체 예상5~10분이다. 최대 한도 뒤 자동11회차는 없다. 성공 후에는 최초 PLAN-016 승인 범위의 dev migration/수동 확인으로 이어간다.

사용량 중간 분석: F11 독립 수치는 OPS04 활성 충돌로 집계 불가다. backend는 최초 검증 성공 결과를 재사용했고 frontend는 실패3파일만 재검증해 기존12건 반복을 피했다. 반면 브라우저 선택 준비의 충분한 관측 없이 입력 방식 가설을 바꾼 2·3회차는 모두 실패했다. 다음 승인 시 같은 가설을 반복하지 않고 사전조건 관측을 먼저 확보한다. 원인 미확정 사항을 제품 결함이나 확정 Workflow 규칙으로 기록하지 않는다. 기능 종료 분석은 남은 QA·사용자 확인 이후 마무리한다.

사용자 **“F11.비밀번호 찾기·재설정 승인합니다.”**를 2026-11-23에 확인했다. 당시 문서는 v0.4 요구사항 초안으로 상세 API/DB/제한 세션 설계 전이며 구현 승인 요청 버전이 아니었다. 이 승인은 F11 추진/요구사항 승인으로 기록하고, 아래 구체화된 v1.0의 구현 승인은 아직 받지 않았다. 조사·설계 검토·문서 외 코드/설정/설치·Docker/DB 변경은 시작하지 않았다. 사용자가 staged한 기존 문서는 staging을 변경하지 않고 작업 트리에서 보완했다.

확정 요구: D-62의 운영자 승인별 임시 비밀번호 생성/운영자 직접 전달과 현재/새/확인의 본인 변경, D-63의 이메일 전달 H10 분리. 2026-11-23 사용자가 **“일반 회원·SUPER_ADMIN 모두 포함, 본인 승인 금지 (권장)”**를 선택했다. 다른 운영자가 없을 때의 오프라인 복구는 별도 단계다.

기준은 [계획 Workflow](../../workflows/plan-feature.md), [프로젝트 승인 규칙](../archive/codex-AGENTS-2026-12.md#구현-전-상세-계획사용자-승인-필수), [F11 체크리스트](../11-implementation-checklist.md#f11-비밀번호-찾기재설정), AUTH-07/AC-A09·기존 F06/F17/DEV01 계약이다. 계약/상태 설계는 아래 내용으로 확정해 승인 요청한다.

## 1. 목표·범위·유지 기준

- 분실: 사용자 요청 → 다른 ACTIVE SUPER_ADMIN의 신원 확인/승인 → 승인자에게 새 난수 임시 비밀번호 일회 표시 → 운영자가 직접 전달 → 제한 로그인/최초 변경 → 새 로그인.
- 본인 변경: 현재 비밀번호 → 새 비밀번호 → 새 비밀번호 확인 → 검증/commit → 모든 세션 종료 → 새 로그인.
- 직접 credential이 있는 ACTIVE/PENDING/REJECTED 회원/운영자를 대상으로 한다. 가입 상태·역할·MFA 기기/복구 코드는 바꾸지 않는다. SUSPENDED/WITHDRAWN·직접 credential 없음은 초기화 대상에서 제외한다. 정지 해제 후 별도 요청할 수 있다.
- 일반 세션 절대8h/유휴30m, RECENT5분/DEV_SESSION 예외, 기존 password15~128 code point/1024byte·공백/유니코드/붙여넣기·흔한 값 차단/Argon2id를 유지한다.
- 메일/Slack/Google 기능, 계정 상태 변경·역할 변경·MFA 초기화, 자기 초기화 승인, 모든 운영자 잠김의 오프라인 CLI, 공개 배포·Git commit/push는 제외한다. H10은 추후 이메일 임시값 전달이며 자동 승인 여부도 후속 결정이다.

## 2. 정책·상태 전이

| 항목 | 이번 버전의 설계 |
| --- | --- |
| 요청 | 이메일만 입력, 등록/미등록/대상 제외/중복/계정별 한도에 동일202 접수 안내. 알 수 없는 이메일 원문은 저장하지 않음 |
| 대상/처리자 | ACTIVE/PENDING/REJECTED 직접 계정, 처리자는 정상 자격의 ACTIVE SUPER_ADMIN+MFA. 본인 요청 조회는 가능하나 본인 승인/반려/재발급은 금지 |
| 승인/반려 | 사유1~500 Unicode code point. 승인/재발급은 identityConfirmed=true 필수, 실제 신원 확인은 운영자가 서비스 밖에서 수행 |
| 임시값 | 매 승인/재발급마다 randomBytes(24)의 base64url,192bit/32자. 새 salt의 Argon2id hash만 저장 |
| 임시 수명 | 승인/재발급 후30분. 임시 로그인 absolute=min(8h,임시 만료), idle=min(30m,absolute). 미변경 시 임시값으로 재로그인은 가능하지만 제한 상태만 발급 |
| 최초 변경 | 임시값을 현재 비밀번호로 입력하고 새 값/확인을 제출. 새 값은 현재값과 달라야 함. 임시 상태 해제·새hash·모든 세션 철회를 같은tx에서 처리 |
| 정상 본인 변경 | 로그인한 본인만, 다른 userId 지정 불가. 정상 SUPER_ADMIN은 현재 비밀번호와 기존 fresh MFA도 필요. 원래 RECOVERY_ONLY는 비밀번호 변경 불가 |
| 제한 세션 예외 | 최초 변경만 MFA 선행 없이 허용하는 단일 capability. 임시 세션은 MFA endpoint 자체를 사용할 수 없고 변경 후 새 로그인에서 기존 MFA를 다시 거침 |
| 요청 생명주기 | PENDING→ISSUED 또는 REJECTED/CANCELLED, 임시 변경 완료 시COMPLETED. ISSUED의 기한 경과는 EXPIRED DTO로 파생. 추가 배치 없이 판정 |
| 변경된 대상 | 요청 후 authVersion/자격·상태·역할/MFA가 바뀌면409. 다음 요청/관리 확인 때 User 잠금 아래 stale PENDING을 CANCELLED로 닫아 새 요청을 막지 않음 |
| 재발급 | 해당 요청이 현재 임시 자격의 발급 원인이고 아직 정상 변경 전일 때만 별도 명시 재발급. 만료 후도 신원 재확인/사유/fresh/최신version 필요. 새 값 발급·기존 제한 세션 철회 |

공개 요청은 기존 Origin/CSRF·이메일 정규화를 재사용한다. 미등록에도 같은 IP/정규화 이메일 HMAC 카운터를 적용한다. 제안 한도는 이메일3회/IP30회·15분, 회원별 미처리 요청1건이다. 계정별 초과는202로 동일 안내, IP 초과는 계정과 무관한429다. 재설정/현재 비밀번호 제출은 IP30회·계정10회/15분을 별도 제한하고 자동 계정 정지/잠금은 하지 않는다. 기존 단일 인스턴스 throttle을 사용하며 분산 배포의 공유 제한은 별도 배포 설계다. 응답 형태/빠른 반환 분기를 대조하되 인터넷 전체의 정확한 응답 시간 동일성을 보장했다고 주장하지 않는다.

## 3. 인증 capability·MFA 순서

AuthState에 access=`PASSWORD_CHANGE_ONLY`와 `passwordChangeRequired:boolean`, `passwordChangeExpiresAt:ISO|null`을 추가한다. 정상/익명은false/null이며 구버전 응답의 누락도 엄격한 정상 기본값으로 정규화한다. 알 수 없는access·잘못된 flag/시각 조합은 거절한다.

| 상태 | 허용 | 거절·이동 |
| --- | --- | --- |
| 정상 세션 | 기존 권한+본인 비밀번호 변경 | 기존 상태/역할/MFA 조건 유지 |
| 유효 임시 자격 로그인 | session/me의 제한DTO, logout, password/change | 보호된 일반/관리·본인 가입심사조회/재신청·모든 MFA start/verify/reauth/recover/security 차단 |
| 임시 만료/옛세대 | 없음 | login은 일반 INVALID_CREDENTIALS, 만료 세션은401. 운영자 재발급/요청 안내 |
| 임시값 변경 완료 | 익명/LOGIN 안내 | 이전 임시·일반 세션 전부 철회, 자동 정상 로그인 없음 |
| 새 정상 SUPER_ADMIN 로그인 | 기존F17 경로 | factorNONE은 INITIAL 등록, ACTIVE는 기존verify, RECOVERY_REQUIRED는 기존복구. 새 비밀번호가 MFA 증명을 대신하지 않음 |
| 원래 RECOVERY_ONLY | 기존F17 제한 복구 | password/change·초기화 승인·일반 기능 금지 |

AuthService에 기본 APPLICATION capability 검사와 명시적 SESSION_READ/PASSWORD_CHANGE/LOGOUT 예외를 두고 authenticate와 actorInTransaction에 함께 적용한다. Guard뿐 아니라 직접 인증/tx 검사를 쓰는 MFA·심사·회원/역할 서비스도 확인한다. validMfa/fresh 판정은 제한 세션을 관리 권한으로 인정하지 않는다. 임시 로그인은 MFA proof/recoveryUntil을null로 발급하며 기기/복구 코드를 삭제하지 않는다.

Shell은 PASSWORD_CHANGE_ONLY를 MFA 이동보다 먼저 처리해 강제 변경 화면으로 보낸다. MfaProvider는 제한 모드에서 보안 요약/등록을 자동 호출하지 않는다. 상태 복원 중에는 보호 화면을 먼저 표시하지 않는다. 계정 전환/만료/철회/페이지 이탈 때 입력·일회 비밀번호 원문을 폐기한다. 일반 공개 페이지/헬스는 기존처럼 익명에게도 열리지만 이 경로가 보호 API capability를 부여하지 않는다.

## 4. API·오류·원문 표시 계약

아래가 승인 요청 계약이다. 승인 후 root가 `docs/contracts/F11-password-reset-api.md`로 복사해 고정하고 양쪽 역할에 동일 필드를 인계한다. /api prefix·기존 Cookie/CSRF/Origin·오류 envelope를 재사용한다.

| 메서드/경로 | 요청 | 응답/권한 |
| --- | --- | --- |
| POST /api/auth/password-reset-requests | {email} | 202 {accepted:true}; 익명 또는 세션 CSRF, 회원 존재/제외 사유 비공개 |
| POST /api/admin/password-reset-requests/search | {status,limit?,cursor?} | {items,nextCursor}; 정상 운영자MFA, PII 검색조건은URL에 넣지 않음 |
| GET /api/admin/password-reset-requests/:id | 없음 | {request}; 대상 최소정보/상태/version/allowedActions/restrictionCode, 원문/hash 없음 |
| GET /api/admin/password-reset-requests/:id/history | limit/cursor | {items,nextCursor}; 감사기록, 원문/hash 없음 |
| POST .../:id/approve | {expectedVersion,reason,identityConfirmed:true,operationId:UUID} | commit후 {request,temporaryPassword}; 정상fresh운영자·자기대상금지 |
| POST .../:id/reject | {expectedVersion,reason,operationId:UUID} | {request}; 정상fresh운영자·자기대상금지 |
| POST .../:id/reissue | approve와동일 | commit후 {request,temporaryPassword}; 최신 현재임시자격에만 허용 |
| POST /api/auth/password/change | {currentPassword,newPassword,newPasswordConfirmation} | 200 {changed:true,nextAction:'LOGIN'}+Cookie삭제; 본인 현재값 검증·정상운영자fresh/임시최초변경예외 |

request DTO는 요청id/status/version/createdAt/decidedAt/issuedAt/expiresAt, 대상id/name/email/status/role, 처리자 최소정보·사유·allowedActions/restrictionCode다. 페이지 기본20/최대50, 서버서명 cursor와 동일필터 결합을 재사용한다. 감사이력은 행위/처리자/시각/사유만 반환한다.

오류는 기존400 VALIDATION_FAILED와 PASSWORD_POLICY_FAILED/PASSWORD_CONFIRMATION_MISMATCH,401 INVALID_CREDENTIALS/SESSION_*,403 PASSWORD_CHANGE_REQUIRED/FORBIDDEN/기존MFA오류,404 RESET_REQUEST_NOT_FOUND,409 RESET_REQUEST_CONFLICT/RESET_ALREADY_PROCESSED/SELF_RESET_FORBIDDEN/RESET_TARGET_UNAVAILABLE,429/503이다. 현재 비밀번호 오류의401은 세션 자체 만료와 구분해 표시하고 불필요한 자동 재로그인을 유발하지 않게 한다. 모든 민감 요청의 자동 retry는 끈다.

임시 원문은 **승인/재발급 commit에 성공한 그 응답에서만** 승인한 운영자에게 반환한다. no-store/no-cache·원문 body/오류/요청 로그 제외·localStorage/sessionStorage 미저장·닫기/이탈/계정 전환 때 메모리 폐기를 적용한다. 사용자 클릭의 표시/복사만 제공하고 OS 클립보드를 자동 읽지 않는다. 일회 원문은 `.env` 설정값이 아니라 런타임 사용자 비밀이므로 hash만 DB에 둔다.

응답 유실 후 같은 operationId를 재전송하면 새 임시값이나 원문을 돌려주지 않고409와 비밀 없는 현재상태만 제공한다. operationId는 actor+id의 UNIQUE 감사키로 기록한다. UI는 GET 상태 확인 후 사람이 별도 재발급을 선택하게 한다. 이미 정상 비밀번호로 바뀐 계정은 과거 요청에서 재발급할 수 없다. QR/OTP/임시 비밀번호/실계정 자료를 캡처·트레이스·채팅에 넣지 않는다.

## 5. DB·동시성·마이그레이션

- PasswordCredential에 mustChangePassword(default false), temporaryExpiresAt(nullable), resetRequestId(nullable)를 추가하고 세 필드의 조합CHECK를 둔다. 기존 credential는false/null로 보존한다.
- 새 PasswordResetRequest: id/userId/version/status(PENDING/ISSUED/REJECTED/COMPLETED/CANCELLED), 시각·처리자·사유, credentialAuthVersionSnapshot·issuedAt/expiresAt. PENDING user별 partial UNIQUE로 중복을 막는다.
- 새 append-only PasswordResetEvent: action/actor/user/request/version/operationId/요청추적id·고정메타/시각. 원문·hash를 복사하지 않는다. 기존 MemberSecurityEvent enum/체크는 바꾸지 않는다.
- 기존 credential hash 변경 trigger가 authVersion을 올리므로 이중 증가/별도 credentialVersion을 추가하지 않는다. hash 교체와 세션 철회·요청 상태/이력은 한tx다.
- 승인/재발급은 기존 member-administration advisory lock → 정렬 actor/subject User → MFA → 정렬 Session → request lock. 본인 변경은 User→MFA→Session→request. Argon 검증/새hash 준비 뒤tx에서 읽었던hash/authVersion을 다시 비교한다. credential를 먼저잠근뒤User를 기다리는 역순은 금지한다.
- Guard 이후 권한/현재 비밀번호/MFA·대상 상태 변경과 동시 승인·승인/본인 변경 경합을 실제 PostgreSQL로 확인한다. 실패/경합/응답 유실에도 일부 상태만 바뀌거나 원문이 재조회되지 않아야 한다.
- 식별자 관계/인덱스/최소app role권한은 Prisma Migrate로 추가하고 기존 회원/자격·세션·MFA·심사 이력 보존을 대조한다. dev/test만 대상,Flyway 없음.
- 먼저 소유 test DB15433에 새migration/검증 → QA → dev15432에 같은migration/보존 확인. 기존 사용자 비밀번호를 migration/seed로 초기화하지 않는다. 새합성 fixture만 사용한다.
- 보존 기간 Q-19는 운영 전 별도 결정이다. 로컬 신규 합성 이력은 최소필드로만 보관하고 임의 운영 파기기간을 확정하지 않는다. 요청/임시 만료는 접근 불가 시각이며 개인정보 보존 결정과 다르다.

## 6. UI·역할·순서

UI: /forgot-password 접수, /account/password 본인 변경, /password-change-required 제한 변경, /admin/password-reset-requests 목록/상세/승인·반려·재발급/일회 표시. /login에 찾기링크, 계정 메뉴에 변경링크·운영자 메뉴에 요청관리 추가. 현재/새/확인 label·autocomplete=current-password/new-password·비밀번호 관리자/붙여넣기를 보존하고 필드 값은 오류에도 서버/로그로 되돌려 표시하지 않는다. UI01 제목·카드 상단/정보 파트 구분을 재사용한다.

예상45~60파일, backend약23~30/frontend약12~18/qa약4~6/docs약5~7이며 typedfixture 영향에 따라 목록을 확정한다. 인증 공통 변경이므로 여러역할 병렬구현으로 나누지 않고 root 단일 조율 아래 아래순서로 실행한다. QA는 고정 계약으로 독립 시나리오 준비를 병행할 수 있지만 실행/통합 판정은 최종 인계 뒤다.

| 단계 | 산출물/담당 | 완료 조건 |
| --- | --- | --- |
| 1 | root 계약·파일/상태표·승인기록 | 본v1.0의 사용자 명시 승인 |
| 2 | backend/Sol high 기존담당 | migration test·정책/서비스·capability·선택단위/실DB·인계 |
| 3 | frontend/Sol medium 기존담당 | decoder/제한라우팅·본인/관리화면·type/영향test/build |
| 4 | QA/Sol high 기존담당 | 독립API/실DB경합·Chrome/원문노출·일회성/실패·회차원본 |
| 5 | backend/devmigration + root통합 | 동일migration·보존/실행문서·사용자IntelliJ 확인·사용량분석 |

예정실제담당은 /root/backend_f08_resume, /root/frontend_f08_resume, /root/qa_f08를 재사용한다. 모델은 기존 배정 기준이고 독립식별/런타임변경이 있으면 보고한다. backend/**·frontend/**·qa/**는각소유자만,docs/루트/Workflow는root만쓰기. 같은파일/DB/포트 동시작업과 사용자수정덮어쓰기를 금지한다. 정상 사용자3000/5173/9229를 임의중지하지 않는다. QA API3001/웹5174는소유자가준비하고알려진sandbox권한실패를반복하지 않는다.

## 7. Tool·검증·완료 기준

기존 CLI/프레임워크를 재사용하며 새의존성 설치는 예정하지 않는다. 현재 확인한 db.mjs/backend.mjs는 아래 동작이다. 신규f11파일은 구현 단계에서 생성할 예정이고 아직 실행하지 않았다.

| Tool/명령 | 목적/경계 |
| --- | --- |
| backend node scripts/db.mjs create dev f11_password_reset | 검증된전용shadow를사용한create-only migration. dev원본 reset없음 |
| backend node scripts/db.mjs generate dev | Prisma client생성,backend내부쓰기 |
| backend node scripts/db.mjs deploy test / deploy dev | 소유DB/포트/버전확인후추가migration만,test우선 |
| backend pnpm build | tsc·새generated/tests와서비스타입. test runner내부build없음확인,별도중복typecheck생략가능 |
| backend node scripts/backend.mjs test dist/tests/f11-policy.test.js dist/tests/f11-service.test.js | 신규선택검사예정. 기존session/MFA/심사/회원·역할의영향case는실제이름확인해필요한것만추가 |
| backend 신규scripts/f11-qa-driver.mjs | test합성fixture/검증환경·개발preservation준비. 실제인자/명령은작성후고정 |
| frontend pnpm typecheck / 선택f11정책·UI tests / pnpm build | SSR직렬실행·일회표시/제한라우팅·decoder와기존영향범위 |
| qa 신규scripts/f11-http.mjs / f11-browser.mjs | 지정test서비스·합성계정실API와경합,격리Chrome·비밀미아티팩트 |

| AC | 필수 검증·기대 |
| --- | --- |
| F11-AC01 | 미등록/대상제외/중복·이메일한도 동일202,Origin/CSRF·IP제한·DB오류를기존계약과구분 |
| F11-AC02 | 타SUPER_ADMIN만정상MFA/fresh로승인·반려·재발급,본인/역할상실/정지·제한세션거절 |
| F11-AC03 | 승인마다다른192bit난수/새salt·hash만저장,commit후승인자에게만일회원문,GET/로그/캐시/오류/재시도재조회0 |
| F11-AC04 | 승인/동시승인·권한/상태/자격경합에서일관된한번commit·기존세션철회·일관성제약보존 |
| F11-AC05 | 응답유실/idempotent재전송이새비번을만들지않음,명시재발급은옛임시값/세션무효화·정상변경후과거재발급거절 |
| F11-AC06 | 임시로그인PASSWORD_CHANGE_ONLY,일반/관리/본인심사/MFA endpoint차단·현재/새/확인변경만허용,기한30분경계·재로그인반복으로연장불가 |
| F11-AC07 | 현재값오류/새값불일치/동일현재값/정책오류거절·모든세션철회·다른userId주입불가·상태/role/MFA보존 |
| F11-AC08 | 임시최초변경후새정상로그인에서기존SUPER_ADMIN MFA INITIAL/VERIFY/RECOVERY필요·RECOVERY_ONLY로비번변경우회불가·DEV01유지 |
| F11-AC09 | 제한라우팅/MFA우선순위·계정전환/지연/만료/409/오류·접근성/360·1440배치·원문닫기/이탈시폐기 |
| F11-AC10 | test/dev Prisma추가migration과기존데이터/권한보존·새fixture만변경 |
| F11-AC11 | 사용자IntelliJ의합성분실요청→타운영자승인/전달→임시로그인→현재/새/확인변경→재로그인및직접변경확인 |

범위별최초실패포함최대3회·자동retry0·성공즉시종료. 개발/QA/root는동일범위회차를공유하고4회차이상은결과/원인/추가횟수·대상을제시해사용자승인후실행한다. 실제명령/대상/시각/회차/추가승인은qa/reports/F11/runs.md 원본에기록,계획은판정/링크만유지한다.

실DB는test합성namespace/명시ID만사용·준비/정리는backend소유자. 실제dev운영자의비번/기기·일반회원자료를테스트하지않는다. QA원문은프로세스메모리에서만다루고응답/암호/hash/cookie/clipboard를tool로그·스크린샷·트레이스에넣지않는다. 모의UI/실API/실PostgreSQL경합과실MFA암호학재검증범위를구분한다. 기존F17/DEV01전체를재실행하지않고관련경계증거를재사용한다. 미실행·환경실패를PASS로표시하지않는다.

## 8. 위험·복구·계측·승인

위험은제한capability누락·임시원문누출·승인/자격변경경합·MFA순서변경이다. 기본deny/직접tx재검사·원문일회반환·상태표/실DB경합을수용기준으로막는다. 응답을잃어도원문재조회는없으며재발급은별도사용자동작이다. 오프라인복구·보존정책·공개배포는완료범위밖이다.

복구는소유자의해당코드변경되돌림/검증된호환migration을우선한다. 원문임시값을복구하려하지않고현재세션을철회한뒤새승인흐름으로복구한다. irreversible down/drop/reset/실사용자비번일괄변경은승인범위가아니며데이터삭제복구는필요시별도계획을받는다. staged문서/사용자변경은보존하고자동gitstage/commit/push를하지않는다.

F11계측은기존로컬CLI만사용하며원본읽기전용·본문/비밀/외부전송0이다. 현재UI01/OPS04활성이면도구의동시활성금지를우회하지않고F11독립집계불가/혼입한계를기록한다. 정상마감가능한상태일때만F11 start/register/finish1회와분석을수행한다. 집계불가여도실제반복/불필요검증원인·예방을역할별실행근거로정리하고청구금액/총합을꾸미지않는다.

**승인 범위: PLAN-016 v1.0 F11 — 위 API/DB·임시 제한 세션·본인 변경/운영자 승인·test/dev 추가 migration·제한 QA·사용자 확인·문서.** 사용자 명시적 승인은 문서 상단에 기록했다. H10 메일·오프라인 복구·배포·Git push·QA 초과는 별도다.
