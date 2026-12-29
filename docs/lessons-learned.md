# 자기 개선·재발 방지 기록

이 문서는 오케스트레이터가 관리하는 공통 개선 기록이다. 실제 오류·실행 증거·사용자 승인 참조가 있을 때만 항목을 추가한다. 아래 실제 기록과 재사용 양식을 구분한다.

절차: [자기 개선 Workflow](../workflows/self-improvement.md). QA 실행 원본은 `qa/reports/`, QA 외 증거는 해당 역할 폴더에 두며 아래에서 참조한다.

## 실제 기록

### F00-PORT-01: 접속 권한 오류를 빈 포트로 오판

- 상태: 조사 문구 정정 완료. F01 실행 전 사용 가능 여부는 권한 승인된 bind 검사로 별도 확인.
- 기대·실제: 접속 검사 실패를 기존 계획에서 미리스닝으로 표현했지만, 사용자는 5432·55432가 사용 중이라고 확인했다. 대체 포트의 샌드박스 connect 검사도 반환값 1(EPERM)이므로 가용성 근거가 아니었다.
- 수정: 오케스트레이터가 [PLAN-001 v1.1](plans/PLAN-001-F01-local-postgresql.md)에 원래 판단 철회·사용자 정정·대체 포트 15432·15433을 기록했다. 이후 backend 담당이 권한 승인된 bind 검사로 후보 사용 가능을 확인했다.
- 예방: errno를 구분하고 권한 오류는 미판정으로 보고한다. 접속 거절도 다른 주소 바인딩까지 확인한 결과가 아니므로 가용성 확정에 사용하지 않는다. 실제 실행 직전 대상 주소/포트를 다시 확인한다.
- 회차: 문서·읽기 조사 정정이며 DB 검증 회차와 별개다. 실제 DB QA 회차는 해당 보고서에 누적한다.
- Workflow 반영: [기능 계획](../workflows/plan-feature.md)의 환경 조사 오류 처리에 반영.

### F01-QA-PATH-01: 존재하지 않는 문서 경로로 비밀 검사 실패

- 상태: QA 검사 수정 후 2회차 통과. 제품 코드 변경 없음.
- 기대·실제: 비밀 저장 검사에서 일반 파일 목록을 검사하려 했으나, 초기 명령이 존재하지 않는 루트 README.md를 rg 입력에 포함해 종료 코드 2로 검사를 끝내지 못했다.
- 원인·수정: 문서 경로가 있을 것으로 가정한 QA 명령 문제다. QA가 실제 존재하는 입력 경로만 선택하도록 [검사 도구](../qa/scripts/f01-secret-storage-check.mjs)를 수정하고, ignore 대상 로그도 열거하되 실제 dotenv·의존성·Git 내부는 검사 파일 목록에서 제외했다.
- 검증: 첫 실패 포함 2/3회 사용, 2회차에 일반 파일 39개에서 실제 비밀번호 일치 0건·환경 파일 0600·서로 다른 비밀번호·예시 자리표시자를 확인했다. 값은 출력·복제하지 않았다. 원본·회차: [F01 QA 기록](../qa/reports/F01/runs.md).
- 예방·Workflow: 검사 명령 실행 전 실제 파일 목록/존재 여부와 검색 도구 종료 코드를 확인한다. 파일 누락·접근 실패를 비밀 0건으로 해석하지 않는다. [QA Workflow](../workflows/qa-feature.md)에 반영.

### F01-COMPOSE-IDE-01: IDE가 image·ports 치환식을 해석하지 못하는 진단

- 상태: 표기 수정·Compose 구성 검증 완료, IntelliJ UI 확인은 미수행.
- 증거: 사용자 보고 위치는 두 파일의 필수 변수 치환식이 포함된 image·ports였다. 이전 Compose 런타임 검증은 통과했으므로 IDE 진단과 실제 Compose 구성 오류를 구분했다.
- 수정: backend 담당이 이미 승인·고정된 비밀이 아닌 이미지 digest·호스트 포트를 Compose에 명시했다. 비밀번호는 환경 주입을 유지한다. 진단을 숨기는 suppression은 추가하지 않았다.
- 검증: 합성 환경으로 두 파일의 quiet 구성·메모리 내 JSON 계약 검사 1회차 통과. 실제 DB 재시작·데이터 변경은 없다. [계획 수정 기록](plans/PLAN-001-F01-local-postgresql.md) 참조.
- 예방: IDE 진단만으로 런타임 오류를 단정하지 않고 실제 Compose 파서로 검사한다. 고정 계약의 비밀이 아닌 값을 명시할 때에는 기존 환경 검증 도구와 값이 같은지도 확인한다. IDE UI 미확인을 경고 해소 확인으로 표현하지 않는다.

### F02-INSTALL-01: 샌드박스 DNS 제한으로 의존성 설치 실패

- 상태: 같은 설치 범위 2회차에 성공. 제품 코드 변경 없음.
- 기대·실제: 첫 pnpm 설치 프로세스는 시작됐지만 registry DNS ENOTFOUND로 완료되지 못했다. 이를 패키지 부재나 설치 성공으로 처리하지 않았다.
- 조치·검증: 실행 도구의 권한 절차로 재실행해 2회차 exit 0, 고정 버전 345개 패키지 설치를 확인했다. 자동 설치 스크립트는 실행하지 않았고 필요한 Prisma 엔진만 별도로 처리했다.
- 예방: 권한/네트워크 실패의 원인을 구분하고 동일 명령을 무작정 반복하지 않는다. 설치에 실제 시작된 환경 실패도 해당 준비 범위 회차로 남기며 DB/HTTP QA와 구분한다. [F02 QA 기록](../qa/reports/F02/runs.md) 참조.

### F02-TYPE-01: 검증 전 환경 값의 optional 타입 사용

- 상태: 타입 검사 2회차 통과. 해당 수정 후 빌드 성공과 실제 DB 검사 통과를 확인했다.
- 기대·실제: tests/database.test.ts에서 선택 환경의 URL을 직접 사용해 TS2345가 발생했다. 환경 사전 검증을 타입으로 보장하지 못한 테스트 코드였다.
- 수정: backend 담당이 readRuntimeConfig를 통과한 databaseUrl을 사용하도록 변경했다. 타입 단언으로 검사를 끄지 않고 런타임 검증과 확정된 반환 타입을 재사용했다.
- 예방: 환경 값은 검증 후 반환된 설정 객체를 소비한다. 실패 재검증은 관련 범위로 제한하고 실제 DB 통과 범위를 불필요하게 다시 실행하지 않는다. 실제 명령·회차는 [F02 QA 기록](../qa/reports/F02/runs.md)에 통합한다.

### F02-HTTP-01: Nest 12의 parser 오류·미등록 라우트 표현 차이

- 상태: parser cause 처리·미등록 로그 정규화 수정 후 HTTP fixture 3회차와 승인된 독립 QA 공유 4회차 통과. 빌드 4회차도 사용자 추가 승인 범위에서 통과했다.
- 원인: 설치된 Nest 12 Express adapter는 parser 오류를 HttpException으로 감싸고 원래 오류를 cause에 둔다. 최상위 type만 검사해 첫 HTTP 검증에서 INVALID_JSON 대신 VALIDATION_FAILED가 반환됐다. type 또는 cause.type의 고정 식별자만 검사하도록 수정했고 원본 메시지/body는 출력하지 않았다.
- 후속: 2회차는 JSON/크기/비밀/요청 ID/헤더 검사를 통과했으나 마지막 미등록 로그에서 고정 fallback `*path`가 발견됐다. 요구한 UNMATCHED로 정규화하는 소스 변경을 준비했고 테스트를 완화하지 않았다.
- 회차/승인: 두 문제는 같은 HTTP 묶음의 실행 기록을 공유하며 개별 문제마다 새 3회 예산을 만들지 않았다. 기본 빌드 3회 후 실행을 멈추고 사용자 원문 “추가 빌드 1회·HTTP 1회 승인 합니다.”를 받은 뒤 build4 → HTTP fixture3 → QA4만 수행했다. 통과한 DB/config 범위는 재실행하지 않았다.
- 예방: 설치된 프레임워크의 실제 오류 래핑·fallback을 확인하고, parser 실패와 404 로그까지 실행 계약으로 검사한다. 오류의 고정 type/cause.type만 분류하며 원문 body/message는 노출하지 않는다. [F02 계획](plans/PLAN-002-F02-backend-foundation.md)·[QA 기록](../qa/reports/F02/runs.md)·QA Workflow에 반영했다.

### F02-TARGET-01: 파일 선택과 런타임 대상의 불일치 방지

- 상태: 읽기 검토에서 발견 후 수정, 설정 회귀 검사 2회차 통과.
- 원인·수정: app 설정 자체가 유효한지만 확인하면 dev 파일에 test 설정 전체를 잘못 복사한 경우를 거절하지 못했다. 선택한 명시적 target과 검증된 runtimeConfig.target의 일치도 확인하도록 backend 담당이 수정했다.
- 검증: 유효한 test 설정을 dev 대상으로 전달하는 합성 회귀 케이스를 추가해 거절을 확인했다. 기존 사용자 파일을 잘못된 값으로 바꿔 시험하지 않았다. 설정 1/2회차 기록은 같은 범위에 누적한다.
- 예방: 환경이 유효한가와 선택한 대상이 맞는가를 별도로 검사한다. 관련 [구현 Workflow](../workflows/implement-feature.md)에 반영했다.

### F03-UI-01. 렌더링된 HTML의 속성 순서에 의존한 검사

첫 프론트엔드 테스트에서 입력 요소의 HTML 속성 순서가 예상과 달라 9개 중 1개가 실패했다. 각 속성 값을 따로 확인하도록 테스트를 수정했고, 2회차에서 9개가 통과했다. 렌더링 구현에서 순서를 보장하지 않는 속성은 개별 값으로 판정한다. [F03 구현 기록](plans/PLAN-003-F03-frontend-foundation.md#7-구현-및-검증-기록)

F11에서도 같은 속성 순서 가정이 재발했다. input을 name으로 찾고 type을 별도로 판정한 뒤 실패 범위만 2회차에 통과했다. 새 SSR 검사의 첫 실행 전 기존 예방 기준을 대조한다. [F11 frontend 실행 근거](../frontend/docs/f11-passwords.md)

### F11-RUNNER-01. TypeScript 타입 검사와 실제 Node 실행 구문의 차이

F11 frontend 타입 검사는 통과했지만 Node strip-only runner는 새 controller의 constructor parameter-property를 지원하지 않아 두 테스트 파일을 실행하지 못했다. 기존 코드처럼 필드를 선언하고 생성자에서 대입하도록 최소 수정해 실패한 신규 3파일만 2회차에 10/10 통과했다. 이미 통과한 기존 영향 12건은 반복하지 않았다. [실행·수정 근거](../frontend/docs/f11-passwords.md)

예방: Node가 TypeScript를 직접 실행하는 파일은 첫 검사 전에 실제 runner가 지원하는 구문과 기존 controller 작성 방식을 대조한다. 타입 검사 성공만으로 런타임 구문 호환성을 가정하지 않으며, 이를 이유로 새 변환기·의존성을 추가하지 않는다.

### F11-QA-DIAG-01. 입력 helper의 실패 분류와 관측 누락

F11 브라우저 마지막 경계는 필터 준비에서4회 실패한 뒤 승인받은5회차에 정상 승인 UI로 상세를 준비했다. 이후 사유 입력 helper에서 실패했지만 요소 대기·focus/select·CDP 입력을 같은 단계명으로 기록하고 예외를 고정 분류로 합쳐 실제 실패 구간을 복원할 수 없었다. 확인된 사실은 진단 증거 부족이며 제품 원인은 미확정이다. [회차·관측 원본](../qa/reports/F11/runs.md)

예방: 첫 실행 전에 여러 동작이 있는 helper의 단계명을 나누고 존재/표시/활성/label/포커스 등 비밀 없는 boolean과 허용된 오류 분류를 남길 수 있는지 확인한다. 예외 원문·DOM dump·입력값을 저장하지 않으면서도 timeout/DOM 평가/CDP 오류는 구분한다. 실패 위치를 모른 채 입력 방식 가설만 바꾸는 재실행은 피한다. 진단 보강도 승인 범위에서 소유자가 수정하고 다음 실행은 동일 누적 회차를 유지한다. 실제 토큰 수치는 F11 독립 계측 불가로 산출하지 않았으며 반복된 준비 실패를 정성적 낭비 근거로 남긴다.

6회차에서 이 보강을 적용해 재발급 준비 뒤 사유 textarea/작업 form 미출현에 따른 존재대기 WAIT_TIMEOUT으로 좁혔다. label·포커스·CDP 입력에는 미도달했으므로 해당 입력 단계의 실패 가설과 구분할 수 있었다. 실제 버튼 활성화와 제품 상태 중 근본 원인은 미확정이다. 키 입력 전송 성공을 화면 작업 전환 성공으로 간주하지 말고 의도한 결과 form/상태를 함께 관측한다. 추가 보강·재실행은 승인 한도와 같은 누적 회차를 따른다.

### F12-AUTH-LIFECYCLE-01. 인증 의도 도입 시 기존 세션 종료 경로 검증

F12 browser context/generation 도입 뒤 기존 PASSWORD 재로그인이 SIGNED_IN 단계에서409로 거절됐다. 서버가 검증한 기존 actor에만 해당 context를 허용하고, 정렬된 User/MFA 잠금 뒤 이전 Session을 재검사한 복구를 build4·독립 relogin2에서 확인했다. 익명/Google의 기본 거절은 유지했다.

이후 F11 비밀번호 변경·F08 재신청 성공이 session cookie만 지워, 다음 익명 GET에서 남은 SIGNED_IN binding으로 새 로그인이 막히는 회귀를 실제 QA에서 확인했다. 두 명시적 성공 응답에서 binding cookie만 지워 이전 DB context를 닫힌 채 유지하고 새 bootstrap을 쓰도록 복구했다. build5와 password-change2/states2가 PASS다. token 없는 일반 GET에서 무조건 의도를 다시 여는 방식으로 응답 유실 보호를 약화하지 않았다. [실제 회차·근거](../qa/reports/F12/runs.md)

예방: 공통 인증 원리를 바꾸기 전에 session cookie 제거·세션 철회·refreshAfterAccountChange 호출 지점을 찾아 다음 로그인까지의 수명주기 표를 만든다. 정상 재로그인, 비밀번호 변경, 재신청, context 만료/복원, 로그아웃, 중간 철회·응답 유실의 구분을 먼저 검증한다. 생성자/기본값 선택 검사만으로 기존 인증 동작 보존을 대신하지 않는다. 첫 빌드 전 관련 대역과 잠금 순서를 대조하고, 실패한 범위만 재검증하며 이미 통과한 crypto/UI는 반복하지 않는다.

### F11-QA-SETUP-02. 독립 시나리오의 화면 준비와 진단 API 지원 여부

F11 마지막 경계만 실행하는 분기는 앞 시나리오가 설정한1440 viewport를 상속하지 않는데도 크기를 명시하지 않았다. 7회차 로그아웃 대기 실패 뒤 이를 확인했고, 8회차에1440×960 명시/실제 적용·버튼 표시/활성·포인터 click을 관측해 로그아웃204/익명 UI·실제 요청 취소까지 통과했다. 이전 실제 크기는 미수집이므로 viewport를 이전 실패의 단독 원인으로 확정하지 않는다. key 중복 수정과 재발급 포인터 전환도 함께 반영됐으므로 각각의 효과를 분리했다고 주장하지 않는다. [회차·분리 근거](../qa/reports/F11/runs.md)

8회차에는 새 입력 진단이 type=email에도 selectionStart/End 숫자 범위를 강제해 실패했다. 지원 여부를 구분하고 포커스/CDP 입력 후 값일치는 유지한 최소 보완 뒤 9회차에 마지막 경계가 통과했다. 이메일 입력 자체의 제품 오류가 아니었다. 최초 성공 즉시 종료해 승인된10회차는 실행하지 않았다.

예방: 독립 실행 분기는 화면 크기·인증·fixture 상태를 스스로 준비하고 전체 묶음의 부작용을 전제로 하지 않는다. DOM 진단은 요소 타입이 지원하는 API만 단언한다. 실제 포인터·키보드·API 대역·실 DB 근거를 구분하고, 취소 후 늦은 응답 주입이 거절된 것을 실제 늦은 DTO 렌더 검사로 확대하지 않는다. 이미 통과한 범위를 재실행하지 않고 미완료 경계에 한정해 승인 횟수를 사용한다.

문서 마감 도구 기록: 긴 한국어 문자열을 포함한 Python stdin 편집은 소스 인코딩 파싱 단계에서 실패해 쓰기 전에 중단됐다. 직접 패치와 기존 문장 재사용/ASCII 제어 문자열로 바꿔 문서 편집을 완료했다. 호스트 인코딩 원인은 확정하지 않으며 편집 실패를 제품 QA 회차나 제품 결함으로 집계하지 않는다. 같은 편집을 반복 실행하거나 이를 이유로 제품 검사를 추가하지 않았다.

### F03-QA-KEY-01. macOS 브라우저 키 입력의 플랫폼 코드 혼용

브라우저 layout 1회차에서 Enter 재확인만 시간 초과됐다. QA 도구가 Windows 가상 키 값13을 macOS `nativeVirtualKeyCode`에도 넣고 있었다. 플랫폼 코드 필드를 제거하고 표준 key/code 및 Windows 가상 키 필드를 유지하자 layout 2회차에서 실제 키 이벤트·클릭·API 재조회가 확인됐다. 제품 코드는 변경하지 않았다. 브라우저 키보드 검증은 플랫폼 코드를 혼용하지 않고 실제 키 이벤트와 동작 결과를 함께 확인한다. [QA 원인·실행 증거](../qa/reports/F03/runs.md#f03-qa-key-01--키보드-활성화-도구-원인-분석)

### OPS01-QA-TIME-01/02. 메타데이터 시각의 원문 투영과 불완전 집계

독립 QA에서 Date.parse가 날짜 뒤 임의 텍스트를 허용해 보고에 원문이 섞일 수 있었고, 잘못된 시각 이벤트를 버린 뒤 완전 집계로 표시하는 문제를 재현했다. 허용 RFC3339 형식 확인·UTC ISO 재생성과 불완전 집계 처리를 적용해 2회차에 통과했다. 메타데이터도 신뢰하지 않으며 파싱 가능성과 안전한 출력 형식을 구분한다. [독립 실행 증거](../qa/reports/OPS01/runs.md)

### OPS01-QA-OWNERSHIP-01/02. 여러 기능에 걸친 소유권 검사와 기록의 직렬화

개별 기능의 기존 기록 검사만으로는 동시 start나 다른 활성 기능의 root/child 중복 배정을 막지 못했다. 프로젝트 공통 잠금 안에서 활성 등록 전체를 검사하고 기록하도록 수정했다. 2회차에서 동시 시작·교차 기능 중복 배정 차단과 기존 증거/잠금 정리를 확인했다. 소유권의 범위와 배타 구간을 동일하게 맞춘다. [독립 실행 증거](../qa/reports/OPS01/runs.md)

### F05-BUILD-01. 타입 선언 수정이 생성자 호출까지 치환된 경우

만료 오류 코드를 추가하는 일괄 치환이 BootstrapError 생성자 호출 두 곳에도 타입 union 문자열을 넣어 빌드2회차가 실패했다. 호출 리터럴을 정확히 복원한 빌드3회차와 관련 단위 검증이 통과했다. 같은 문자열이어도 선언/실행 코드의 문맥을 구분하고 변경 구간을 검토한 뒤 빌드한다. 성공한 전체 검사 반복 대신 영향 범위만 검증한다. [F05 실행 원본](../qa/reports/F05/runs.md)

### F06-CWD-01. 편집 실패 후 변경 없는 검증 실행

backend cwd에서 다시 `backend/` 접두 경로를 사용해 편집이 시작 전에 실패했으나 뒤의 빌드·설정 검증이 변경 없는 코드에서 실행됐다. 두 실행도 누적 회차로 계산했다. 편집을 절대경로 apply_patch로 전환하고 성공 확인 후 검증을 분리했다. 잠금 순서 변경은 사용자 추가 빌드1회 승인 후 누적4회 통과, 설정 보강은 누적3회 통과했다. 이후 편집 실패가 후속 검증으로 이어지지 않도록 한다. [개발 검증 근거](../backend/docs/f06-verification.md)

### F06-QA-LATE-01. 취소된 브라우저 요청과 응답 주입 구분

Chrome 지연응답 추가 시험1회차는 예외를 일괄 숨겨 실패 원인을 상세 확정할 근거가 부족했다. 2회차는 고정 단계·오류 종류를 남기고 응답 주입 거절 시 해당 요청의 `Network.loadingFailed canceled=true`를 확인한 경우에만 정상 취소로 인정했다. 이전 개인정보가 복원되지 않음을 확인해 통과했으며 제품 수정은 없었다. 최초 원인은 미확정으로 남기고, 비밀을 숨기면서도 취소·주입 실패를 구분하는 진단을 재사용한다. [QA 원본](../qa/reports/F06/runs.md)

### F07-MIGRATION-01. 이동 후 남은 빈 migration 디렉터리

F07 test deploy1회차 실패 뒤 파일 이동 전의 자체 생성 빈 디렉터리와 pending 상태를 확인했다. 빈 항목0을 확인해 그 디렉터리만 제거하고2회차 deploy·기존 데이터/권한·CHECK 경계 검증이 통과했다. 최초 원문 오류코드는 수집하지 못했으므로 특정 Prisma 오류코드를 추정하지 않는다. migration 파일 이동/이름 변경 후 이전 경로와 각 디렉터리의 migration.sql 존재를 확인하고 실행한다. [backend 실행 근거](../backend/docs/f07-verification.md)

### F07-QA-PASTE-01. 붙여넣기 자동화와 사용자 클립보드

Chrome 가입 통합1회차는 붙여넣기 단계에서 가입 POST 전에 실패했다. 2회차는 합성 비밀번호를 clipboard.writeText로 쓰고 CDP paste 편집명령으로 실제 paste 이벤트/값을 확인해 통과했다. 원래 사용자 클립보드는 읽지 않아 복원할 수 없으며 root가 사용자에게 변경 사실을 알렸다. 이후 클립보드 접근/권한 코드를 제거하고 나머지 오류·경합 시험은 Input.insertText로 실행해 통과했다. 격리 Chrome 프로필도 OS 클립보드를 격리하지 않는다는 점을 놓쳤다. 앞으로 클립보드를 읽거나 덮어쓰지 않고 자동 모의 입력과 실제 붙여넣기를 구분하며 실제 동작은 사용자 수동 AC로 보완한다. 성공한 가입 시험은 반복하지 않았다. 상세 회차/수정 경계는 QA의 `qa/reports/F07/runs.md`에 기록한다.

### F17-FIXTURE-01. 합성 INSERT 컬럼·값 수 불일치

첫 HTTP smoke는 HTTP 요청 전에 합성 User INSERT의6개 컬럼/5개 값 불일치로 실패했다. updatedAt의 now() 한 값을 추가한2회차가 통과했고 제품 API는 수정하지 않았다. fixture SQL의 컬럼·값을 실행 전에 대조하고 고정 실패 단계/숫자 status/허용 SQLSTATE만 남겨 준비 실패와 제품 실패를 구분한다. [backend 원본](../backend/docs/f17-verification.md)

### F17-CRYPTO-01. 느슨한 Base64 디코딩과 변조 검증

Node Base64url 디코더가 비문자 suffix를 무시할 수 있어 ciphertext/nonce/tag의 canonical 형식을 먼저 검사하도록 보완했다. GCM 영향 검사2회차에서 suffix 변조 차단을 확인했다. 암호 검증에 앞서 표현 형식도 검증하며 정상 복호화만으로 입력의 canonical 여부를 가정하지 않는다. [backend 원본](../backend/docs/f17-verification.md)

### F17-FRESH-01. 최초 MFA 검증으로 재인증을 우회하지 않기

이미 MFA인 세션에 OTP만으로 verify를 허용하면 비밀번호+OTP reauth 없이 중요 작업의 freshness를 갱신할 수 있는 경로가 있었다. verify를 PASSWORD_ONLY 최초 승격에 한정하고 기존 MFA는409로 거절하도록 보완했다. 단위1회·실제 HTTP 영향 검증(누적3회)에서 verify 차단과 같은 미소비 OTP+비밀번호 reauth 성공·절대기한 보존을 확인했다. 동일 보안 상태를 갱신하는 다른 엔드포인트가 더 약한 증명을 받지 않는지 함께 검토한다. [backend 원본](../backend/docs/f17-verification.md)

### F17-QA-READY-01. 입력란 존재와 입력 가능 상태 구분

Chrome 기기 교체/복구1회차는 초기 등록 후 입력 단계에서 실패했다. readonly 상태 조회 중 비활성 입력란을 기다리지 않은 하네스 문제를 가설로 기록했고, 해당 폼의 enabled 조건을 기다리도록 보완한2회차가 통과했다. 최초 원인을 확정 사실로 확대하지 않으며 성공한 최초 등록 묶음은 반복하지 않았다. UI 자동화는 요소 존재뿐 아니라 표시/활성·해당 폼의 준비 조건까지 확인한다. 상세 누적 회차는 QA의 `qa/reports/F17/runs.md`에 남긴다.

### F08-TYPE-01. UUID 기본값과 외부 검증 문자열의 타입 경계

F08 첫 빌드에서 `randomUUID()` 기본값을 가진 공통 함수 매개변수가 UUID template-literal 타입으로 추론되어, 검증된 HTTP requestId 문자열 전달에 TS2345가 발생했다. backend 소유자가 `requestId: string = randomUUID()`로 의도한 경계를 명시했고 같은 빌드 2회차가 통과했다. 정책·검증 기준은 변경하지 않았다. [백엔드 실행 근거](../backend/docs/f08-membership-review.md)의 회차를 재사용하며 같은 빌드를 추가 집계하지 않는다. 생성값을 기본값으로 받고 외부 검증값도 받는 공통 함수는 첫 빌드 전에 매개변수의 의도한 타입을 확인한다.

### F08-QA-FETCH-01. 브라우저 기본 함수의 수신자와 테스트 진단 단계

브라우저 native `fetch`를 객체 프로퍼티 메서드처럼 호출하면 `Illegal invocation`이 발생했고 일반 함수 호출은 정상임을 [API 없는 최소 진단](../qa/reports/F08/native-fetch-diagnosis.json)으로 확인했다. Mock arrow transport는 수신자 제약을 검증하지 못했다. Chrome 종단3회 실패 후 중단하고 사용자 **“F08 최소 수정 및 추가 검증 1회 승인합니다.”** 승인 뒤 지역 함수 호출로 최소 수정했다. 수신자 회귀1회·타입 누적3회차·빌드 누적2회차와 Chrome 누적4회차가 통과했다. 초기 단계 라벨이 동작마다 갱신되지 않아 실패 지점이 잘못 보고된 점도 [QA 원본](../qa/reports/F08/runs.md)에서 정정한다. 기본 브라우저 함수를 주입받을 때 호출 수신자가 보존되는지 확인하고 일반 function 대역으로 수신자 경계를 검증한다. 자동화 진단은 입력 helper의 마지막 라벨 대신 기다리는 화면/동작별 단계를 기록한다.

### F08-QA-COOKIE-01. 테스트 쿠키 경로·로그아웃 완료 경계

독립 Chrome 경계1회차의 마지막 조건은 다른 계정 로그인200 뒤401로 중단됐다. QA의 CDP 쿠키 주입에는 실제 서버의 `/api` 경로가 빠져 있었다. QA 주입 경로를 실제와 맞추고 메타데이터로 경로/중복을 확인한2회차는 요청 취소까지 통과했으나, 로그아웃 HTTP 완료 전 cookie0을 검사해 다시 중단됐다. 제품은 개인정보를 먼저 숨긴 뒤 서버 로그아웃/익명 상태 동기화를 기다리므로 화면의 사용자 표시 제거는 완료 신호가 아니다.

각 실행 한도 소진 후 중단·사용자 추가 승인을 받고, 마지막 조건3회차에서 logout204·익명 session200/활성 폼 준비→cookie0→다른 계정 로그인/본인 이력→cookie1→취소된 요청의 늦은 응답 차단을 확인했다. 기존 통과 세 조건과 REAL/HTTP/빌드는 반복하지 않았다. 실제 쿠키값·개인정보 수집 없이 허용 메타데이터만 검사했다. [QA 원본](../qa/reports/F08/runs.md)을 실행·회차 근거로 유지한다.

예방: 테스트가 인증 쿠키를 직접 주입할 때 실제 이름/경로/도메인/보안 속성을 대조하고, UI가 즉시 숨겨지는 동작과 HTTP·상태 동기화 완료를 별도 조건으로 기다린다. 새 독립 명령을 늘리기보다 기존 첫 실행의 준비 조건 안에 이 점검을 포함한다.

### F09-QA-NAV-01. 보호 페이지의 정상 리다이렉트를 탐색 완료로 처리하기

F09 Chrome REAL1·2회차는 정지/재활성화 API와 이력 렌더가 정상인데 보호 페이지 탐색에서 timeout됐다. QA `navigate('/account-status')`가 그 URL에 머무는 것을 요구했지만, 무효 세션은 계약대로 `/login`으로 이동했다. helper 진입 시 진단 단계도 갱신하지 않아 실제 실패가 이전 사유 표시 대기처럼 보고됐다. 로그·코드 대조로 원인을 확인했고 제품 코드는 수정하지 않았다.

탐색 helper에 기대 리다이렉트를 명시하고 단계명을 갱신했으며, 무효 쿠키의 GET `/auth/session`은 F06 계약에 맞게200 익명 상태/개인 정보0·로그인 화면·cookie0으로 검사했다. REAL3회차에서 실제 사유 텍스트·가시성 기준을 유지한 채 정상 흐름이 통과했고 독립 HTTP/edges 각1회 성공 검사는 반복하지 않았다. [F09 QA 원본](../qa/reports/F09/runs.md)을 회차 근거로 유지한다.

예방: 탐색 대상 URL과 인증/권한에 따른 최종 URL을 구분하고, 요청·helper 진입마다 대기 단계명을 갱신한다. 상태 API의 성공적인 익명 응답과 보호 API의401을 계약표에서 대조한 후 실행한다. 사유/쿠키 원문을 진단에 복사하지 않는다.

### F10-TYPE-MOCK-01. 검증 객체의 union 반환형과 조회 대역의 ID 구분

F10 backend 첫 build는 검증된 role을 담은 반환 객체 속성이 string으로 넓어져 TS2322로 실패했다. `memberRoleInput`의 반환형을 MEMBER/SUPER_ADMIN union으로 명시해 build2회차가 통과했다. 첫 transaction unit은 자기 ID 조회에도 대상 row를 반환하는 대역 오류로 실패했다. 요청 ID별 actor/subject를 구분하도록 대역 한 곳만 고치고 테스트 컴파일을 반영한 build3회차·실패 unit만2회차에 통과했다. 제품 정책/검증 기준은 바꾸지 않았고 성공한 다른3개 unit/F09 영향/이관 검사는 반복하지 않았다. [실행 순서·회차 근거](../backend/docs/f10-role-administration.md)를 재사용한다.

예방: 경계 validator는 객체 속성의 리터럴 union도 명시해 widening을 확인하고, 조회 대역은 actor/subject ID와 실제 조회 시점의 snapshot 의미를 보존한다. 새 의미 없는 테스트를 추가하기보다 기존 선택 테스트 fixture/타입을 첫 빌드 전에 대조한다.

## 기록 양식

### 문제 ID: 작업별 고유 식별자

| 항목 | 기록할 내용 |
| --- | --- |
| 기능·계획·계약 | 실제 ID·승인 버전·범위 |
| 상태 | 분석 중 / 수정 중 / 해결·검증 완료 / 추가 승인 대기 / 환경 차단 |
| 기대·실제 | 재현 가능한 차이, 비밀 제외 |
| 원인 | 확인한 사실·근거와 미확인 가설 구분 |
| 수정 소유자·파일 | 역할 폴더 경계 준수, 실제 변경만 |
| 누적 회차 | 최초 실패 포함 최대 3회, QA 원본 기록 참조·중복 집계 금지 |
| 추가 승인 | 실제 사용자 답변·범위·추가 횟수·남은 한도. 승인 전에는 없음 |
| 최종 결과 | 실제 검증·회귀 확인 또는 미해결 사유 |
| Workflow 반영 | 문서·변경 단계·검증된 예방책, 미확인 해결책은 반영하지 않음 |

| 회차·시각 | 실행·대상 버전 | 원인/수정 근거 | 결과 | 증거 링크·추가 승인 |
| --- | --- | --- | --- | --- |
| 실제 실행 시 작성 | 명령·범위 | 가설과 사실 구분 | 통과/실패/차단 | 역할 폴더 기록 또는 실제 승인 참조 |

## F18-LOCK-DEADLINE-01: 리소스 잠금 대기 뒤 인증 기한 재확인

F18 정적 QA는 actor 검증 후 Building 잠금에 대기하면 세션/MFA 기한이 지나도 저장할 수 있는 코드 경로를 발견했다. 기존 User 잠금은 계정 상태 변경을 직렬화하지만 시각 경과를 막지 않는다. 실제 구버전 공격 재현을 수행한 것은 아니다.

owner는 Building 잠금 직후와 Event 저장 후 commit 직전에 이미 선점한 User/MFA/Session의 actor·만료·freshness를 다시 확인했다. 역순의 새로운 잠금을 추가하지 않았으며 UNIQUE 대기 생성도 만료 시 원자 rollback하도록 했다. build2 PASS, 실제 PG 대기 후 IDLE 수정/ABSOLUTE no-op401·RECENT 전이/UNIQUE 생성403과 건물/이력 불변을 확인했다.

신규 시간 검사 최초 실행은 합성 대기2.5초가 기존 DB statement/query timeout2초를 넘어503으로 실패했다. 제품 코드나 DB 제한을 바꾸지 않고 합성 기한1초로 맞춘 같은 범위2차에 통과했다. 예방: 첫 실행 전에 요청/DB/transaction timeout과 시험 기한의 관계를 대조한다. 새 리소스·UNIQUE 잠금 뒤에는 현재 시각의 인증 검사가 필요한지 함께 검토하고, 실제 PG wait와 단순 진입 gate를 구분한다. 기존 통과 suite는 반복하지 않는다.

표시 검토에서는 브라우저 기본 시간대 의존 한 곳을 Asia/Seoul로 명시하고 UTC SSR 영향만 확인했다. 긴 건물명 옆 상태 배지는 flex 축소/nowrap 부재로 세로 줄바꿈돼 건물 전용 CSS만 보완하고 배지 영향2차에 통과했다. 공통 스타일의 부모 구조뿐 아니라 긴 텍스트 옆 배지 수축과 명시 시간대도 첫 검증 전에 대조한다.

첫 UI 생성 입력 검증은 요청 전 boolean assertion으로 중단됐지만, 2차의 즉시/두 프레임 관측은 모두 정상이었다. 이를 controlled 입력 지연이 원인이었다고 확정하지 않는다. 제품 입력 코드 변경 없이 준비/관측을 보완했고, 통과한 탭/수정/전이·API를 반복하지 않고 미완료 범위만2차에 확인했다. 관측 강화와 원인 확정을 구분하고 최초 실패/PNG를 보존한다.

근거: [backend 실제 회차·보완](../backend/docs/f18-buildings.md), [frontend 인계](../frontend/docs/f18-buildings.md), [독립 QA 원본](../qa/reports/F18/runs.md), [F18 계획](plans/PLAN-020-F18-buildings.md). 역할별 정량 사용량이 없어 토큰 절감률을 추정하지 않는다.

## F16-DL-GRID-01: 공통 스타일을 재사용할 때 직접 자식 구조 확인

F16의 개발 검사와 독립 UI 자동 동작은 최초 통과했으나 PNG 직접 검토에서 기본정보가82px 열에 몰리는 시각 결함을 발견했다. 기존 dl.application-fields grid는 직접 자식 배치를 전제로 하지만 새 화면은 div 안에 dt/dd를 묶어 공통 grid가 정보 행 자체를 좁은 열에 배치했다.

계정 화면 전용 CSS로 바깥 목록을 한 열, 각 행을 데스크톱 label/value 두 열·모바일 한 열로 수정했다. JSX/문구/공통 스타일/로직은 유지했다. 레이아웃 영향만 누적2차에 통과했고 기존 자동/API/type/build는 반복하지 않았다. 최초 실패 PNG와 수정 후 PNG를 별도로 보존했다.

예방: 공통 CSS를 재사용할 때 클래스 이름뿐 아니라 직접 자식 구조·고정 열 폭·모바일 override를 첫 화면 검토에서 대조한다. SSR/동작 성공을 시각 성공으로 대신하지 않는다. 저영향 스타일 결함은 scoped 최소 수정과 영향 레이아웃만 확인한다. 근거: [F16 QA 원본](../qa/reports/F16/runs.md), [frontend 인계](../frontend/docs/f16-account.md).

## F15-VERIFY-PREP-01: 같은 스키마 오류 반복과 증명 정리 누락 예방

F15에서 신규 Prisma 모델의 닫는 괄호 누락으로 generate가 실패했고, 수정 전 validate 진단도 같은 P1012를 반복했다. 실제 수정 후 generate는 통과했으며 진단을 포함한3회 상한을 보존했다. 수정 없는 같은 오류 재실행은 다음 작업에서 생략하고 최초 출력의 위치를 직접 확인한다.

백엔드 첫 빌드 후 callback 오류 분류와 만료 Google 증명 내용 정리가 추가돼 build가 총3회 필요했다. 독립 QA는 실제 정리 후 암호화 내용이 없어지고 선행 비밀번호 증명/작업은 남는 것을 최초1회에 관측했다. 다음 인증 기능은 첫 빌드 전에 증명별 사용 기한·저장 내용 정리 기한·기존 scheduler 연결을 함께 검토한다. 기존 성공 검사를 반복하지 않고 영향 범위만 검증하는 원칙은 유지한다.

근거: [backend 실행 기록](../backend/docs/f15-login-methods.md), [독립 QA 원본](../qa/reports/F15/runs.md). 사용량 정량 집계가 막혀 토큰 절감 수치나 과소모 비율은 산출하지 않았다.

## UI01-ENV-01: 알려진 loopback 권한 실패와 읽기 전용 대안

UI01 B에서 타입·영향 UI·build는 통과했으나, QA 웹 시작은 sandbox `listen EPERM`, 기존 웹에 대한 준비 GET은 `connect EPERM`으로 각각 실패했다. 앱/DB 장애로 해석하지 않고 승인된 준비 각1회를 소진한 것으로 기록했으며 반복하지 않았다. 과거 loopback 제한을 준비 명령의 권한 맥락에 반영하지 못해 불필요한 준비 실패가 발생했다.

현재 프로젝트 frontend cwd의 기존5173 listener를 읽기 전용으로 확인하고, 허용 origin 고정·모든 API 합성 처리·미등록/외부/쓰기 요청 전송 전 차단을 갖춘 별도 Chrome 프로필로 미사용 승인 검증1회를 수행해 통과했다. 실제 API45건은 전부 대역이며 서버/DB 통합 성공을 뜻하지 않는다. 사용자 서버의 시작/종료/설정 변경은 없었다. 근거는 [QA 원본](../qa/reports/UI01/runs.md)과 [frontend 인계](../frontend/docs/ui01-verification.md)다.

예방: 준비 전 알려진 환경 제한과 이전에 성공한 도구 권한 맥락을 확인한다. 필요한 권한은 플랫폼 절차를 따르며 자동 확대하지 않는다. 환경 실패의 회차를 그대로 보존한다. 기존 서비스를 대안으로 쓸 때는 현재 프로젝트 여부·사용자 상태 불간섭·격리 프로필·실 API/외부 요청의 전송 전 차단을 확인하고 별도 준비 검사를 반복하지 않는다. 이 대안은 제품 테스트 목적과 기존 승인 안에 한정하며 테스트 대상·보안 범위를 넓히는 허가가 아니다.

## DEV01-TEST-01: HTTP 테스트 대역의 타입을 첫 빌드 전에 확인

DEV01 첫 backend build는 신규 테스트의 불완전한 Request/Response 대역 단언으로 TS2352가 발생해 실패했다. unknown 이중 캐스트로 숨기지 않고 비연결 Node HTTP 객체를 이용한 대역으로 맞춘 뒤 build2가 통과했다. 정책/설정/영향 검사와 독립 HTTP·Chrome은 각각 최초 실행에 통과했다. [backend 인계](../backend/docs/dev01-mfa-freshness.md)·[QA 원본](../qa/reports/DEV01/runs.md)을 근거로 유지한다.

예방: HTTP 대역이 실제 함수의 입력·반환 타입을 만족하는지 첫 빌드 전에 대조한다. 최소 동작만 필요한 경우 기존 비연결 표준 객체/검증된 대역을 재사용하고 타입 오류를 강제 캐스트로 우회하지 않는다. 타입 오류 수정 후 필요한 build만 재실행하며 runner 내부 build 여부를 확인해 중복을 피한다.

DEV01 독립 역할별 사용량은 UI01/OPS04 활성 충돌로 집계 불가다. 정량 비교나 절약 토큰 수를 만들지 않고, 추가 build1회와 선택 검증/기존 증거 재사용 등 실제 실행 근거만 회고했다. 미완료 기능 계측을 강제 종료하거나 새 기능의 bootstrap 비용을0으로 보정하지 않는다.

## UI02-QA-PREP-01: 기존 상태 계약과 촬영 대상의 보존

UI02 메뉴 기능은 최초 통과했으나 촬영 helper의 blur가 팝업을 닫아 열린 상태 증거를 남기지 못했다. 초점을 유지하고 촬영 직전 expanded를 확인하는 촬영만 누적2차에 보완했으며 기능 전체는 반복하지 않았다. 인증 검증은 기존 logout의401도 불확실 상태·명시 재시도로 처리하는 계약과 QA의 익명 전환 기대가 달라 최초 실패했다. 기존 controller에 맞춰 실패/미도달 항목만2차에 확인했다. 제품 정책이나 코드를 바꾸지 않았다.

다크 로그인의 Google 버튼 미노출 판정은 동일 원본 PNG를 재확인해 시각 판독 오류로 정정했다. 파일 덮어쓰기·추가 촬영 없이 해소했고 폰트 원인 가설은 철회했다. 대역 기대값·촬영 준비를 실제 상태와 대조하고, 불명확한 이미지 판독은 원본부터 확인한다. [QA 원본](../qa/reports/UI02/runs.md)과 [frontend 인계](../frontend/docs/ui02-account-navigation.md)를 근거로 [QA Workflow](../workflows/qa-feature.md)에 반영했다. 정량 사용량은 OPS04 경계 충돌로 집계하지 않으며 절감률을 추정하지 않는다.

## CSRF01-COOKIE-01: 상태 조회의 쿠키 부작용과 응답 본문 폐기를 함께 검증

익명 상태 조회마다 CSRF 토큰을 재발급하면 나중 응답의 쿠키만 적용되고 본문이 버려지는 순서에서 화면이 기억한 헤더와 쿠키가 달라질 수 있다. 유효한 기존 쿠키를 서명/형식/15분 기한 검사 후 재사용하도록 최소 수정했고, 실제 HTTP/Chrome에서 Set-Cookie0·만료 불변·본문 abort 뒤 일치 POST 허용을 확인했다. 헤더/쿠키 일치·Origin·서명·세션 바인딩 검사는 유지했다.

무쿠키 및 invalid 쿠키의 동시 신규 발급은 재사용만으로 해결되지 않아 실제 HTTP에서 불일치403이 남았다. 이 결과를 해결 PASS로 바꾸지 않았으며 사용자 실제 요청 순서는 미확정으로 남겼다. 회차는 합성 재현1·개발 회귀2·독립 QA3으로 공유했고 추가 실행을 멈췄다. [QA 원본](../qa/reports/CSRF01/runs.md)·[backend 인계](../backend/docs/csrf01-post-logout-login.md)를 근거로 [QA Workflow](../workflows/qa-feature.md)에 반영한다.

## F19-FIXTURE-01: 제한 계정 대역은 전체 상태 조합을 유지

F19 frontend 선택9건 중 제한 계정1건이 요청 전에 strict parseAuth에서 실패했다. access만 바꾸고 F11 flag/expiry·SELF_ONLY 회원 상태·RECOVERY/MFA assurance/fresh를 맞추지 않은 테스트 대역이 원인이었다. 제품 코드는 변경하지 않고 상태 조합을 기존 계약에 맞춘 해당1건만2차에 통과시켰으며 성공8건/타입은 반복하지 않았다. [frontend 인계](../frontend/docs/f19-floors.md)·[QA 원본](../qa/reports/F19/runs.md)을 근거로 기존 대역 타입 검토에 상태 조합 대조를 추가한다.

그 밖의 backend 생성/build/선택/test·dev migration/HTTP와 독립 API3그룹·UI는 모두 최초 통과했다. 전체 auth/Google/CSRF01/UI02 검사를 반복하지 않았고 두 모드/두 폭의 대표 PNG4장만 생성했다. 정량 사용량은 OPS04 경계 충돌로 집계하지 못하므로 토큰 과소모 비율·절감률을 추정하지 않는다.

## F20-PORT-GATE-01: 포트 소유 확인과 변경 실행을 분리

F20 dev 적용 직전 listener 조회 결과를 판단하기 전에 같은 도구 블록에서 migration을 연속 실행했다. 적용은 기존 데이터 보존 PASS·dev 삭제0이었지만 실행 절차 오류는 별도로 기록했다. root의 후속 cwd 조회에서3000 listener는 별도 프로젝트로 확인돼, 포트 번호만으로 space-hub 실행 중이라고 분류했던 초기 판단도 정정했다. 사용자 프로세스를 종료하거나 다른 프로젝트에 요청하지 않았다.

예방은 대상 PID/cwd·명령/포트를 먼저 회수해 판정한 **다음 도구 호출**에서 의존하는 변경을 실행하는 것이다. 조회 exit code만 보지 말고 출력도 확인한다. 역할/대상이 확인되지 않으면 종료·설정 변경을 하지 않는다. 결과 PASS로 절차 위반을 지우지 않으며 이미 적용한 migration을 재실행하지 않는다. [backend 근거](../backend/docs/f20-spaces-and-deletion.md)와 [F20 계획](plans/PLAN-024-F20-space-management-and-cascade-delete.md)에 실제 경위를 보존했다. 사용자가 다른 프로젝트를 유지하도록 선택해 DEV02의 별도 계획/승인을 받은 뒤 space-hub만3100으로 변경한다.

## F20-UI-FOCUS-01: 삭제창 키보드 경계와 인증 재조회

F20 UI2는 dialog Tab 중 평가가 중단됐으나 단계/초점 관측이 부족했다. UI3에 키별 진단을 더해 Tab2 뒤 blur/focus·인증 GET 증가·bootstrap/dialog 소실을 관측했다. 읽기 대조에서 실제 auth 변화 시 폐기 정책은 유지해야 하므로, 승인받은 v1.1에서 dialog 내부의 현재 활성/보이는 탭 대상만 경계 순환하도록 최소 수정했다. 타입/build2와 승인된 UI4에서 Tab/ShiftTab·blur0/인증 GET 불변·Escape/취소0/확정 DELETE1·오류/late가 통과했다.

native showModal 존재만으로 경계 이동을 완료 판정하지 않고 실제 키별 초점·문서 focus·인증 조회와 함께 확인한다. 원인 미확정이었던 UI1 select 준비와 UI2의 부족한 관측은 그대로 보존한다. [QA 원본](../qa/reports/F20/runs.md)·[frontend 인계](../frontend/docs/f20-spaces-and-deletion.md)가 근거다.

UI4의 모바일 사진은 별도 촬영 준비 실패다. modal clip은 문서 원점0을 썼지만 현재 scroll/rect는 저장하지 않았고 사진이 잘렸다. 과거 좌표값을 추정해 확정하지 않는다. 당시 현재 viewport 촬영으로 보완하는 v1.2는 승인 대기였고 해결 검증 전이었다. 기능 PASS와 모바일 사진 미완료를 구분하고 이전 사진을 보존한다.

후속: v1.2 사용자 승인 후 사진5차에서 clip 생략/captureBeyondViewport=false의 현재 viewport 촬영1장이 PASS했다. 그때의 scrollY733·rect상하151.6875/848.3125를 실제 관측하고7건수/2버튼 전체를 직접 확인했다. 이 값으로 과거4차의 미측정 좌표를 단정하지 않는다. 기존 기능/사진은 반복하지 않고 대표6+실패1을 보존했다. 촬영 전에 대상 rect/현재 scroll/좌표계를 확인하는 예방책을 QA Workflow에 유지한다.

## UI03-CONTRACT-01: 입력 필수값과 공개 오류 변환을 실행 전에 대조

UI03 상태 HTTP1은 테스트 driver의 필수 `guide:null` 누락으로400을 받았다. 입력만 수정한2회차에 통과했다. 관계/SPACE 삭제 HTTP1에서는 서비스가 올바른409를 반환했지만 새 `ACTIVATION_PREVIEW_STALE`가 공통 ErrorFilter allowlist에 없어 응답 코드가 `HTTP_ERROR`로 바뀌었다. 새 두 오류 코드를 최소 등록하고 build2·해당 HTTP2가 통과했다. [backend 인계](../backend/docs/ui03-resource-state.md)가 근거다.

첫 실행 전 새 DTO의 필수/nullable 필드를 합성 입력과 대조하고, 계약의 새 오류를 서비스 생성부터 공통 필터의 최종 응답까지 확인한다. 공통 오류 변환만 수정했을 때 통과한 상태 suite 전체를 반복하지 않고 실패 범위만 검증했다. 독립 QA와 사용자 수용까지 완료됐다는 의미는 아니다.

## UI03-QA-READY-01: 비동기 선택은 응답 완료 뒤 검증

UI03 화면3차는 층 선택 change 직후 `value`가 즉시 일치할 것으로 기대해 실패했다. 실제 controller가 조회 중 선택 데이터를 비우므로 잠시 placeholder로 돌아갈 수 있었다. v1.1 사용자 승인 후4차에서 즉시 값 불일치, 해당 층 단건/공간 응답200, busy 해제 뒤 최종 값 일치를 순서대로 관측했고 미도달 refresh·partial/404·late 검증이 PASS했다. [QA 원본](../qa/reports/UI03/runs.md)이 근거다. 기대를 삭제하거나 제품 코드를 바꾸지 않았다.

후속 준비는 선택 전 option과 change1회를 확인하고, 조회 완료·현재 대상 ID·최종 값을 묶어 기다린다. 목록/상세 존재만으로 다른 대상의 조회 완료를 추정하지 않는다. 키보드 동작은 준비 시 실제 enabled·focus를 별도로 관측한다. 명시 focus 후 Enter 성공을 조회 중 초점 유지 성공으로 확대하지 않으며, 최초 generic assertion의 정확 원인은 미확정으로 남긴다. 기존 helper의 동기 가정을 첫 실행 전에 대조해 준비 오류의 재작업을 줄인다.

## UI03-DL-SPACING-01: 연속 정보 행의 목록 경계와 여백 확인

같은 카드의 연속 정보 행을 서로 다른 dl로 나눠 공통 하단 margin20px와 부모 gap16px가 중복 적용됐다. 관리6행을 하나의 dl 직접 자식으로 합친 v1.3에서 실제1440/360의 행 사이 추가 gap0·동일 padding/구분선을 확인했다. 연속 정보는 목록 경계와 부모/자식 margin·gap을 함께 대조하고 전역 CSS를 줄여 다른 화면에 영향을 주지 않는다. [시각3차 근거](../qa/reports/UI03/runs.md)

## DOC-GITHUB-PATCH-01: 문서 패치의 문맥은 실제 원문과 대조

2026-12-22 재발: F27 계획/수용 문서 갱신에서 부분 줄과 미확인 제목을 독립 파일 추가에 결합한 패치2건이 문맥 검사에서 거절됐다. Git 상태로 미반영을 확인하고 실제 원문을 읽은 뒤 파일별 정확한 교체로 수정했다. 검증 근거는 [PLAN-047](plans/PLAN-047-F27-member-participants.md)의 문서 검사 기록이다. 기존 예방 절차는 이미 명시돼 있어 완화하거나 새 규칙으로 중복 작성하지 않는다.

2026-12-01 GitHub 태스크 지침 작성 중 실제 문장의 일부만 전체 줄로 가정하거나 확인하지 않은 제목을 패치 문맥으로 사용해 `apply_patch verification failed`가 발생했다. 패치 시도는 총 3회(문맥 불일치, 루트 지침·새 Workflow·목차 반영 성공, 추가 문서 보강의 문맥 불일치)였으며 추가 보강 루프는 중단했다. 원인 확인은 `git diff`로 수행했고, 반영된 요청 범위는 `git diff --check` 및 새 Workflow·목차의 로컬 링크 13개·표·코드 블록 검사로 확인했다. 부가 문서까지 갱신했다고 보고하지 않는다. 예방: 패치 전 실제 전체 줄을 확인하고 독립 파일 보강을 불필요하게 하나의 패치에 결합하지 않는다. 적용 절차: [자기 개선 Workflow](../workflows/self-improvement.md#3-담당자의-최소-수정). 변경 결과: [공통 지침](archive/codex-AGENTS-2026-12.md#github-이슈작업-브랜치prdev-병합), [GitHub 태스크 Workflow](../workflows/github-task.md).

## LOCALDB-ENV-01: 로컬 실행 기록과 현재 자원 존재를 구분

2026-12-01 공용 DB 기동에서 `node backend/scripts/local-db.mjs status` 첫 실행은 `backend/.env` 부재(ENOENT)로 중단됐다. 비밀 없는 Docker 프로젝트 label 제한 조회로 개발/QA 컨테이너와 볼륨 모두 0개임을 확인했다. 기존 성공 기록만으로 현재 DB가 있다고 간주하지 않고, 사용자 기동 요청 범위에서 기존 도구의 `init-env`(0600) → `check` → `up dev` → `status`로 공용 개발 DB 하나를 새로 준비해 running/healthy를 확인했다. 별도 test DB·업무 스키마는 생성하지 않았다. 최초 status 실패와 이후 준비/기동 성공을 구분하며 SQL 연결 판정은 [backend 실행 안내](../backend/docs/local-database.md)의 실제 결과를 따른다. 예방: 현재 환경파일 존재·Docker 자원을 먼저 확인하고 미준비 환경이면 준비 절차로 진행한다. 자격정보 원문을 진단 로그에 출력하지 않는다.

## LOCALDB-MIGRATE-01: 공용 DB에는 shadow 없는 deploy 경로 사용

2026-12-01 기존 이력 적용에서 과거 `db.mjs prepare`의 shadow DB 생성과 F01 표식 전제를 사전 발견해 실행하지 않았다. 기존 Prisma config에 migration URL만 내부 주입하는 정식 CLI 경로로 단일 dev의 16개 이력을 deploy·status 각각 1회에 통과했고, DB 이력·파일 체크섬 일치와 shadow/test 미생성을 확인했다. 환경 복원은 고정 잠금파일 설치만 수행했다. 사전 SQL 조회는 최초 `docker exec`의 stdin 연결 누락으로 SQL 실행·출력이 없었고 `-i`를 연결한 2회차에 실제 조회를 확인했다. 종료코드만으로 SQL 성공을 판정하지 않는다. 예방: 입력 파이프가 있는 Docker SQL 명령은 stdin 전달과 예상 결과 형식을 먼저 확인하고, 과거 준비 wrapper가 추가 DB를 만드는지 검사한다. [실행 근거](../backend/docs/local-database.md#기존-마이그레이션-적용-결과-2026-12-01) · [공용 DB 정책](archive/codex-AGENTS-2026-12.md#로컬-db-공용-사용--2026-12-01-사용자-변경)

## F21-DB-PREFLIGHT-01: DB 준비 상태와 절대 작업 경로를 실행 전에 확인

F21 test 보존 검사는 중지된 소유 DB에 연결해1/2회 ECONNREFUSED로 실패했다. DB를 기존 볼륨 그대로 준비한 뒤에도3회차 launcher가 backend 스크립트를 저장소 root에서 찾아 MODULE_NOT_FOUND로 실패했다. migration은 이3회에 실행되지 않았다. 명시 승인된4차에서 healthy/소유·절대 backend cwd를 확인하고 보존/마이그레이션/사진 제약·권한/전후 비교가 통과했다. [계획의 실패/추가 승인·결과](plans/PLAN-029-F21-space-photos.md#10-db-검증-추가1회-요청--승인-대기)가 근거다.

DB를 쓰는 검증 전에 소유 컨테이너의 healthy/정확 포트와 실제 workdir/스크립트 경로를 회수·판정하고 다음 호출에서 실행한다. 이전 셸의 cd나 기본 cwd를 가정하지 않으며 원인 확인 없이 같은 연결 실패를 반복하지 않는다. 환경 실패도 실행 회차로 보존하고 실제 미실행 단계는 성공으로 표시하지 않는다.

## F21-ASYNC-LIFETIME-01: 응답·DB 만료와 실제 작업 종료를 구분

F21 읽기 검토에서 생성 전 FS 지연 뒤 journal이 먼저 삭제되는 경계와 HTTP timeout 때 실제 Promise보다 먼저 슬롯/입력 버퍼를 반환하는 누락을 확인했다. 보완 build4·이미지 영향2차가 통과했고, journal5에서 실제 DB 5초 만료·늦은 open/write·생성 직후 프로세스 종료/재시작 회수와 보호 파일 보존을 검증했다. [계획 §11~12](plans/PLAN-029-F21-space-photos.md#11-v11--지연-io시간-초과-보완안과-추가-검증-요청)·[backend 증거 인계](../backend/docs/f21-space-photos.md)를 따른다.

자원·버퍼는 응답 종료가 아니라 실제 비동기 작업 정착에 맞춰 반환한다. callback 자체 finally와 종료 직후 crash를 회수하는 제한된 정리 경계를 함께 설계한다. 장애 테스트에서는 DB 내부 잠금 해제, callback 종료, 외부 Promise 실패 관측을 별개로 확인한다. journal4는 설치 Prisma가 callback 종료를 기다리는데 테스트가 release 전에 외부 실패를 기다려 순환 대기했다. 설치 구현 대조 후 worker의 같은 journal 잠금/정리→release→P2028 관측으로 테스트만 수정한5차가 통과했다. timeout 값을 근거 없이 늘리거나 제품 제한을 완화하지 않았다.

## F21-RECEIVER-FIXTURE-01: 새 회귀도 기존 content MIME 계약을 유지

후속 검증(2026-12-01): 사용자 §14 “진행해주세요.” 승인 후 새 테스트의 MIME 한 줄만 WebP로 바꾼 receiver5가 1/1 PASS했고 명시 업로드까지 도달했다. 독립 합성 브라우저6도 1회 PASS·대표4PNG 확인으로 이어졌다. 타입3/build2는 반복하지 않았다. [§14 승인·결과](plans/PLAN-029-F21-space-photos.md#14-재개-결과테스트-mime-수정-및-receiver-추가-1회-승인-요청). 원래 UI3 timeout을 별도 재현해 원인을 확정한 것은 아니다.

2026-12-01 §13 재개에서 fetch bare 호출 수정 후 타입3/build2는 PASS했지만 신규 receiver UI4는 URL 기대1/실제0으로 FAIL했다. 신규 대역만 content MIME을 image/png로 작성했고 실제 load와 기존 대역은 image/webp를 요구했다. 수신자 검사·목록/단건/내용 호출 이후 실패했으며 upload는 미도달이다. 제품 MIME 검증을 완화하거나 전체 수신자 회귀 PASS로 표시하지 않는다. 수정/재실행은 중단했고 [PLAN-029 §14](plans/PLAN-029-F21-space-photos.md#14-재개-결과테스트-mime-수정-및-receiver-추가-1회-승인-요청)에 테스트 헤더 한 줄 정정·receiver 추가1회 승인안을 기록했다. [frontend 인계](../frontend/docs/f21-space-photos.md)·[QA 기록](../qa/reports/F21/runs.md). 예방: 새 회귀 fixture의 MIME·응답 DTO·상태를 기존 성공 대역과 소비자 검사 양쪽에 대조한다. 실패 이후 미실행 구간을 통과로 확대하지 않는다.

## F21-USAGE-LOCK-01: 사용량 등록은 공유 잠금 때문에 직렬 실행

§14 계측은 새 구간 ID F21-S14를 기존 CLI에 전달해 INVALID_FEATURE로 거절됐다. core.featureId가 F/OPS+2~6자리 숫자만 허용함을 읽어 확인하고 수집을 중단했다. 종료된 F21 양식을 덮거나 임의의 다른 기능 ID로 우회하지 않았으며 이번 구간 수치는 확인 불가로 기록한다. 승인 문서 갱신에서도 문장의 일부를 전체 줄로 가정한 패치1회가 문맥 불일치로 실패했고, 실제 독립 제목을 기준으로 한 2회차 패치에서 승인 기록을 반영했다. 제품/QA 실행은 이 문서 오류로 재실행하지 않았다. 입력 형식·실제 전체 문맥을 먼저 확인하는 기존 절차를 재사용한다.

동일 재개 구간의 finish가 만든 analysis.md를 확인하지 않고 배타 생성해 FileExistsError가 발생했다. 기존 분석 대기 양식이 보존됐음을 읽어 확인한 뒤 해당 양식만 갱신했다. finish 재실행·기존 파일 삭제는 하지 않았다. 생성물 존재를 먼저 확인하는 절차를 사용량 Workflow에 반영했다.

2026-12-01 backend/QA 사용량 등록을 동시에 요청해 backend1회가 LOCAL_USAGE_UNAVAILABLE로 실패하고 QA는 성공했다. service.mjs의 등록 경로가 동일 프로젝트 배타 잠금을 사용하고 backend 등록파일이 없음을 확인했다. 완료된 QA 등록 뒤 backend만 직렬2회차에 성공했다. 도구·원본·잠금파일 수정은 없었다. 재사용 예방: 조회와 달리 start/register/finish는 같은 프로젝트에서 직렬 실행한다([사용량 Workflow](../workflows/record-usage.md)).

## BOOT01-SHARED-CONFIG-01: bootstrap의 shadow·과거 표식 전제를 국소 분리

2026-12-01 사용자 bootstrap run1은 일반 입력/환경 오류로 거절됐다. 실제 입력은 유효했고 migration 환경에 shadow URL이 없었으며, 이후에는 없는 F01 테이블 직접 조회도 차단이었다. Node patch 버전 경고와 이 원인을 구분했다. 승인된 [PLAN-030](plans/PLAN-030-BOOT01-shared-db-bootstrap.md)으로 dev bootstrap 전용 helper·읽기 check·안전 phase/code만 보완하고, 공통 migration/QA 설정과 계정 transaction은 유지했다. 대역15/15와 실제 check가 같은 누적2회차 묶음에 PASS했으며 계정 생성·입력 재발급/표식 추가·별도 DB는 실행하지 않았다. [검증 기록](../qa/reports/BOOT01/runs.md).

예방: 공용 DB로 운영 경로를 옮길 때 shadow나 과거 기술 표식이 모든 CLI에 여전히 필수인지 실제 입력/스키마와 대조한다. 여러 소비자가 있는 공유 보호를 일괄 완화하지 않고 특정 CLI의 강화된 대상 검증으로 분리한다. 진단은 읽기 전용 사전 check와 안전한 단계/코드로 제공하며 Node 경고·입력·환경·DB 상태를 하나의 원인으로 단정하지 않는다.

## 기록 규칙

- 토큰·저장 비용을 줄이기 위해 관련 구간·요약·근거 위치만 남긴다.
- 같은 원인에서 나온 후속 오류를 새 문제로 분리해 회차를 초기화하지 않는다.
- 단순히 명령이 종료됐다는 이유로 해결 완료로 기록하지 않는다.
- 비밀번호·토큰·원문 상담 내용·불필요한 참석자 개인정보를 복제하지 않는다.
- 오래된 교훈을 현재 사실로 가정하지 않고 적용 환경·관련 Workflow 변경과 함께 확인한다.
- 사용자 방향·승인·보안·소유권·수용 기준을 완화하는 변경은 학습으로 자동 채택하지 않는다.

## F22-FIXTURE-LIFETIME-01 — 합성 proof 준비와 실제 검증의 대기 분리

F22 API1은 검증 준비 뒤 도구 승인 대기 중5분 proof가 만료됐다. 제품 MFA 정책을 바꾸지 않고 준비·QA·정리를 한 승인 명령으로 묶은 API2에서80요청과정리를확인했다. [QA 원본](../qa/reports/F22/runs.md). 브라우저는 초기관측부족으로3회실패했고, 추가승인뒤 기존 helper의 Enter 인자·focus/인증 준비와 이벤트관측을 함께 보완해4차PASS했다. 단일변경만 원인으로확정하지않는다. 기존 성공 helper의 함수뿐 아니라 호출 인자·준비조건까지 첫실행전에대조한다.

## UI07-CSS-01 — 같은 속성의 일괄 치환은 선택자까지 한정

건물 탭을4열에서5열로 바꾸는 첫 문자열 치환이 앞선 회원 탭의 같은 속성을 변경했다. 최종 diff에서 발견해 회원 탭을 원복하고 `.building-detail-tabs` 선택자를 포함해 수정했다. 배치3차에서 데스크톱5탭 한 줄·모바일 넘침0을 확인했다. 생성자 층 인수도 기존 Floor/null 계약에 맞춰 null+refresh(ID)로 수정하고 타입2차부터 통과했다. [검증 근거](../qa/reports/UI07/runs.md).

## F22-FLOOR-PREP-01 — 스크립트 작성 경로와 실행 cwd 재확인

backend cwd에서 backend/scripts 경로로 쓰려다 파일 생성 실패 후 MODULE_NOT_FOUND가 발생했다. 원래 저장소의 절대 경로로 파일을 작성한 뒤 backend cwd의 scripts 경로로 실행해 보존 기준 기록2차를 통과했다. DB 연결/변경 전 준비 실패였으며 별도 DB를 만들지 않았다. 기존 implement-feature의 F06 cwd/편집 성공 확인 규칙을 재사용한다. 이번 증거는 [F22-FLOOR QA 기록](../qa/reports/F22-FLOOR/runs.md)이며 동일 오류에 새 재시도 예산을 만들지 않았다.

## UI08-READY-01 — 공개 페이지 SSR과 비동기 조회 후 키보드 준비

공개 건물 상세 SSR도 하위 OperatingHours가 useAuth를 사용하므로 AuthProvider가 필요하다. 준비 누락을 보완한 해당 SSR만2차 통과했다. 브라우저2차는 층 조회 중 버튼 disabled 뒤 blur되어 Space가 BODY로 전달된 것을 이벤트로 확인했다. 활성 버튼/실제 포커스를 확인한 뒤 native Space 접기만3차 검증해 통과했다. 클릭·Enter·캡처는2차 증거를 재사용했다. [원본](../qa/reports/UI08/runs.md).

## DOC01-RENDER-01 — Markdown 렌더 응답은 의미 구조로 확인

GitHub Markdown API가 반환한 Mermaid HTML을 language-mermaid class로만 판정해1차 검사에서 실패했다. 실제 응답은 data-type=mermaid 컨테이너와 pre lang=mermaid를 제공했다. 같은 응답의 의미 구조를 확인해2차 PASS했으며 API/앱 검사는 반복하지 않았다. [근거](plans/PLAN-039-DOC01-portfolio-readme.md#작성검증-결과).

## F23-QA-01 — 대역·입력·준비 조건의 실제 호출 계약 확인

[F23 검증 원본](../qa/reports/F23/runs.md): 기존 Enter helper는 CR text/unmodifiedText까지 사용한다. 사진 UI는 목록과 공간 상세를 함께 읽으므로 둘 다 대역에 연결한다. CDP returnByValue 대기 predicate는 DOM 대신 Boolean을 반환한다. 최초 Chrome 준비 지연과4회차의 정확한 원인은 원본 부족으로 미확정이다. 실제 applyTheme는 dataset과 inline 배경색을 함께 바꾸므로 dataset만 바꾼 캡처는 실제 테마 전환 성공과 구분한다. 웹 응답 준비·실제 테마 버튼·오류 본문을 사전에 대조한다.

## UI10-USAGE-01 — 계측 ID 형식은 제품·QA ID와 구분

UI10 start는 CLI의 F/OPS 형식 검증에서 INVALID_FEATURE로 거부되어 기록이 생성되지 않았다. 도구를 변경하지 않고 OPS41에 매핑해 start가 성공했다. 제품 UI10·QA 누적 회차는 그대로 유지했다. 실행 전 기존 [CLI 지원 형식](../tools/usage/README.md)을 확인하고 매핑을 명시한다. [계획](plans/PLAN-041-UI10-space-detail-dialog.md).

## UI11-DESIGN-01 — 새 화면은 공통 페이지 구조까지 대조

공간 찾기에 공통 page가 빠지고 page-heading의 h1/p가 flex 직접 자식이어서 기존 화면과 폭·여백·설명 위치가 달랐다. 공통 컨테이너/제목 묶음/필드를 적용한 뒤 [UI11 QA](../qa/reports/UI11/runs.md)에서1440/1920의 좌표·폭·제목/라벨/카드 기준과 모바일·실제 다크를 확인했다. 새 화면은 색상뿐 아니라 컨테이너·DOM 묶음·컴포넌트를 기준 화면과 같은 viewport에서 대조한다.

## F24-VIEW-01 — 의미가 같은 조회 키와 실제 스크롤 경계

[F24 QA](../qa/reports/F24/runs.md): 날짜 전환 준비를 열 개수만으로 판단하면 이전 날짜 DOM을 통과시킨다. 응답 날짜/시각을 확인한다. 스크롤 목표는 scrollHeight-clientHeight 안에서 잡고 실제 값을 기록한다. raw URL 파라미터 순서는 같은 필터라도 달라질 수 있어 복원 키를 정규화한다. 요청으로 자식을 제거하기 전에 부모가 현재 DOM 위치를 직접 저장하고 표시 결과의 키를 응답 완료 시 갱신하는 보완 뒤 목표/실제726px과 Today가 통과했다. 이벤트 전달 순서 하나만을 이전 실패의 확정 원인으로 단정하지 않는다.

## F25-QA-PREP-01 — 지연 제약과 대기 요청의 실패 경로 정리

독립 DB 경쟁1회차에서 부모 상태 변경은 UPDATE 이후가 아니라 DEFERRABLE 제약의 COMMIT에서 실패했다. 이미 전송된 POST를 예외 경로에서 기다리지 않아 rollback으로 잠금이 풀린 뒤 예약이 생성됐고, 2회차 baseline0 검사 실패로 이어졌다. exact 합성 제목/시각·owned actor/session을 대조해 해당 예약1·요청1을 정리했다. pending 요청을 finally에서도 모두 정착시키고 원래 ACTIVE였던 소유 하위 자원을 순서에 맞게 변경/복구한 뒤3회차 실제 잠금 대기5항목이 PASS했다. [1회차](../qa/reports/F25/races-1.json), [2회차](../qa/reports/F25/races-2.json), [3회차](../qa/reports/F25/races-3.json).

UPDATE 성공을 트랜잭션 성공으로 가정하지 않는다. 실패 지점·전송된 요청 수·정착 결과·소유 자료 정리를 함께 기록한다. 초기에 실API 미도달로 보고한 부분은 이후 증거로 정정했다. 세션 만료 준비에서는 idle<=absolute CHECK를 놓쳐3회차 남은 항목이 중단됐으므로 실제 시간 필드/제약을 먼저 대조한다. 추가 검증은 승인된 횟수 안에서만 수행하며 이 교훈으로 상한을 늘리지 않는다.

이번 backend/frontend의 중복 cwd 편집 준비 실패와 기존 삭제 DTO/SSR 개수·정지회원 오류 기대값 누락은 각 [backend](../backend/docs/f25-verification.md)·[frontend](../frontend/docs/f25-verification.md) 기록을 보존한다. 절대 workdir와 실제 파일 확인 후 검사를 실행하고 현재 계약의 parser·fixture·SSR 기대값/인증 gate를 한 번에 대조한다.

## F25-VIEW-01 — 실제 클릭 대상·시간 경계·공통 필드 스타일

[F25 QA](../qa/reports/F25/runs.md): Enter의 CR text 누락, DOM을 반환한 대기 predicate, sticky 헤더에 가려진 slot 좌표 때문에 브라우저1~3회가 중단됐다. native 입력은 검증된 Enter helper를 재사용하고, 대기는 Boolean, 클릭은 center 스크롤 뒤 elementFromPoint의 실제 button을 확인한다. 모바일도 컨테이너가 아닌 실제 버튼을 지정한다. 승인된4회차 남은 흐름이 통과했다.

화면에는 정의 없는 sr-only 문구와 기본21px 수준의 시간 select가 노출됐다. 역할 담당자가 시간표 범위의 보조문구 숨김과 예약 select의 기존 토큰/min-height44px만 보완했다. 최종 라이트/모바일 실측44px·색상/radius 일치와 PNG 직접 검토로 확인했다. 다른 화면의 클래스가 새 DOM에도 적용될 것이라고 가정하지 않는다.

응답 유실 뒤 자정이 지나면 native date min도 재시도를 막을 수 있다. 동일 본문/키의 불명확 결과 확인에서만 noValidate와 로컬 정책 검사 예외를 적용하고 새 요청은 서버 정책을 그대로 검사한다. 브라우저4에서 실제 min/선택일/underflow=true/noValidate=true와 동일 key/body를 확인했다. Date.now뿐 아니라 화면이 쓰는 Date 생성자도 대조했으며 시스템 시각은 변경하지 않았다.

## UI12-EVENT-01 — hover와 키보드 포커스 위치는 다를 수 있다

마우스가 시간표에 있어도 키보드 포커스는 툴바/본문에 있을 수 있어 grid.onKeyDown만으로는 Esc를 받지 못했다. window keydown의등록/해제로말풍선만닫고preventDefault/stopPropagation을사용하지않아기존예약팝업동작을유지했다. [browser3](../qa/reports/UI12/browser-3.json)에서표밖focus·Esc와데스크톱/모바일예약진입을확인했다. 키보드 auto-scroll이끝난실제focus anchor를측정하고일반scroll은말풍선을닫도록구분했다.

브라우저1회차는오른쪽셀좌표가scrollbar에겹쳤다. 셀경계뿐아니라viewport와실제scrollbar폭을제외한hit를확인한뒤2회차경계검증이통과했다. build2는루트Corepack이pnpm --dir보다먼저버전을결정해불일치로거절됐다. 실제frontend workdir로실행해설정/설치변경없이통과했다. [단일 기록](../qa/reports/UI12/runs.md).

## OPS-EFFICIENCY-01 — 운영 효율 분석 통합

2026-11-17 F03 실행에서 반복 문서 조회, 작은 준비 작업별 역할 재생성/인계, 잦은 상태 조회, QA 결과와 상태 문서 불일치, 브라우저 도구 준비 중복을 확인했다. 관련 절만 읽기, 필요한 역할만 묶어 위임, 기존 결과/서비스를 대조해 재개, 통과 범위 재사용·실패 범위만 검증, QA 원본 단일화가 당시 개선안이었다. 사용자의 개선안 반영 요청에 따라 팀 가이드 8.1과 계획/구현/QA Workflow에 적용했다.

후속 F05는 타입 선언 일괄 치환과 알려진 Docker 권한 준비, F06은 cwd/상대 경로 불일치 후 변경 없는 검증 반복, F07은 합성 데이터/호출 예산·비동기 준비, F15는 OPS04 계측 충돌·기존 계약 기대값 누락을 원인으로 기록했다. 실제 회차/범위와 한계는 각 기능 QA·계획 기록을 따른다. 캐시 입력 비율·대기 시간만으로 비용/절감률을 단정하지 않았으며 미확인 정량 자료를 생성하지 않았다.

현행 실행 기준은 [팀 가이드 8.1](agent-teams-guide.md#81-효율-운영-규칙), 사용량은 [로컬 메타데이터 정책](13-local-usage-metadata-policy.md)을 따른다. 과거 분석의 모델 하향·역할 경계 예외·검증 러너 교체·자동 새 채팅 등 미승인 구조 제안은 실행 권한으로 사용하지 않는다. 원본 근거는 [F03 QA](../qa/reports/F03/runs.md)·[F03 계획](plans/PLAN-003-F03-frontend-foundation.md) 및 F05/F06/F07/F15 기록에 남겼다.

2026-12-05 문서 정리로 중복 효율 분석 문서를 삭제하고 이 요약으로 통합했다. 승인·소유권·QA 한도·보안 기준은 완화하지 않는다.

## F26-TYPE-01 — 권한별 Prisma select는 반환 타입을 분리한다

backend build1은 never-return 화살표의 nullable narrowing과 조건부 select의 payload 추론에서 실패했다. 명시적인 never-return 함수 선언과 FULL 전용 별도 select로 수정한 build2가 통과했다. [backend 근거](../backend/docs/f26-verification.md). 권한 분기를 타입 단언으로 덮지 않고 SUMMARY가 민감 필드를 조회하지 않는 경계도 검사한다.

frontend 최종 편집은 frontend cwd에 frontend/ 접두를 다시 붙여 첫 명령이 변경 전에 실패했다. 절대 root를 정한 두 번째 편집과 최종 build가 통과했다. [frontend 근거](../frontend/docs/f26-verification.md). F06의 기존 cwd·의존 명령 분리 규칙을 재사용하며 새 실행 예산으로 초기화하지 않는다.

## F26-QA-READY-01 — 준비 상태는 실제 인증·URL·탐색 경계로 판정한다

실제 API1의 정지 계정 기대403은 기존 인증401 SESSION_INVALID와 달랐다. 상태 변경의 authVersion trigger와 authenticate 경로를 대조한 뒤 실패/미도달 항목만 API2로 통과했다. 브라우저1은 시간표 URL의 search=1 누락, 브라우저2는 직접 링크 클릭 직후 기존 dialog의 공통 content를 준비 완료로 오인했다. 실제 applied guard 및 목적지 pathname/정적 title을 대기한 브라우저3에서 남은 항목만 통과했다. [원본 회차](../qa/reports/F26/runs.md). 기존 인증/탐색 교훈을 재사용하고 성공 범위·회차를 초기화하지 않는다.

QA 소스 포맷 준비의 내부 API 가정은2회 실패 후 지원되는 printer로3회차에 끝났다. 새 실행 도구를 만들지 말고 검증된 공개 도구·기존 스타일로 작성한다. 통과한 실행을 관측 라벨 수정만을 위해 반복하지 않는다.

## F27-ABORT-TEST-01: 복합 AbortSignal은 객체 동일성 대신 취소 전파로 검사

Frontend F27 선택 검사1회차10개 중9PASS/1FAIL: authResponse가 호출자와 timeout signal을 합성하는데 테스트는 객체 동일성을 가정했다. 호출자 취소가 실제 전달 signal에 전파되는지 검사하도록 테스트만 수정해2회차10개 PASS했다. [Frontend 근거](../frontend/docs/f27-verification.md)·[QA 기록](../qa/reports/F27/runs.md). 예방은 기존 전송 계층의 합성 동작을 먼저 확인하고 실제 취소 전파를 관측하는 것이다. [구현 Workflow](../workflows/implement-feature.md)에 반영했다. 독립 API/브라우저 실행은 아직 승인 대기다.

## F27-QA-FIXTURE-01: Prisma 계측 receiver와 대화형 fixture 수명을 보존

첫 실제 fixture 준비2회는 기존 건물 POST503으로 실패했다. 추가한 raw query 계측이 원 메서드를 root client에 bind해 interactive tx receiver를 잃는 사실을 설치된 Prisma `_createItxClient` 기반 연결 없는 검사로 증명했다. 정상 함수와 `Reflect.apply`로 동적 receiver를 유지한 뒤3회차 전체 자원 준비가 성공했다. 구체 SQL 잠금 대기의 원문 오류는 보존하지 않았으므로 잠금 timeout의 정확한 경로는 추론과 구분한다. [backend 실행 근거](../backend/docs/f27-verification.md).

3회차는 주 세션의 plain-pipe stdin EOF로 READY 전에 정상 정리됐다. 추가1회 명시 승인 후 tty:true에서 READY를 유지해 API1/브라우저4를 완료했고 close·exit0으로 소유 자료를 정리했다. 예방: stdin end를 정리 신호로 쓰는 fixture는 시작 전에 PTY·세션 소유자·close 전달을 확인한다. 실패·권한 대기·실제 실행은 별도 기록하고 회차를 초기화하지 않는다. [QA 원본](../qa/reports/F27/runs.md), [QA Workflow](../workflows/qa-feature.md).

## F27-QA-BROWSER-01: 현재 계약·반응형 진입·실제 스크롤·테마를 먼저 대조

브라우저1은 F26 opt-in detailAccess 누락,2는 dialog 대신 내부 body가 스크롤을 소유하는 조건과 명시적 테마 전환 누락,3은 모바일에서 숨겨진 desktop 버튼을 기다려 실패했다. 앱 소스 결함으로 오인해 CSS를 바꾸지 않았다. 현재 DTO·내부 body·실제 theme-switch·모바일 공간/예약 버튼으로 QA 도구를 최소 수정했다. 추가1회 승인 뒤4에서 남은 범위 PASS,2의 통과2그룹은 재사용했다. [회차·증거](../qa/reports/F27/runs.md). 신규 harness를 실행하기 전에 해당 제품 코드와 계약·responsive selector를 대조하는 예방 절차를 QA Workflow에 반영했다.
