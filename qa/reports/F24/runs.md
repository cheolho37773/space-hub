# F24 누적 검증 기록

PLAN-043 v1.1 사용자 승인·root 단일 담당 예외. 범위별 최초 포함 최대3회, 자동 재시도 없음. 아직 QA 실행 없음.

## DB 준비

F24 status1: 소유 DB 신원/이력 확인 PASS, 적용19·pending은 F24 한 개. pending 상태의 종료1은 정의된 업무 결과다. 사용자 “백엔드를 중지했습니다” 확인 수신. deploy wrapper가43121 미사용과 소유 DB를 다시 검사한 뒤 적용한다.

- DB deploy1 PASS:19→20 적용, 기존 데이터 변경/새 DB/shadow 연결 없음. generate1 PASS, pending0 확인. 신규 runtime 테이블 권한 SELECT 전용.
- backend 최초 typecheck/build 시작. 신규 정책 단위4개 및 영향받는 삭제 경계만 검사한다.

- backend typecheck1/build1 PASS, 이후 새 공개 오류 코드·삭제 계약 검사 보완 build2 PASS. 정책 단위1회차4개 PASS, 영향받는 F20 impact 검사1회차1개 PASS.
- frontend typecheck1·후속 신규 코드/검사 반영 typecheck2 PASS, build1 PASS. 프론트 단위/삭제 영향 묶음1회차39개 중37 PASS·2 FAIL. 기존 unknown-field 테스트가 새로 허용한 reservations를 사용했고 summary count가12로 고정돼 있었다. 미허용 개인정보 유사 필드로 검증 의도를 유지하고 count14/예약·이용 제한 라벨을 명시 검사한다. 실패2개만2회차 재검증한다.

- 프론트 실패 범위2회차: preview PASS, summary 이후 기존 탭4/3 기대값이 현행5/4와 달라 FAIL. 실제 BuildingPages의 운영 탭 포함 구조와 대조해 기대값/라벨을 보완했다. 남은 SSR 한 항목만3회차 실행한다. 제품 탭은 수정하지 않았다.
- 실제 DB/API1회차4시나리오 PASS, 소유 데이터 정리 PASS. 실제 조회/자정·취소·해제/정보 제외·runtime 읽기전용·접근·페이지·상한 초과 전체 실패·삭제 stale/cascade/다른 대상 보존을 확인했다.

- 프론트 남은 SSR3회차 PASS. 기존 5/4탭·새14건수·예약/차단 라벨을 확인했다. 실패 범위 루프 종료.
- 브라우저1회차 FAIL: 세로축/공간 열·카드 높이30/60·현재선·헤더 고정 PASS 후 다음날→오늘 검사의 준비 대기 경합. ready가 열3개만 검사해 이전 날짜의 DOM을 통과시켰고 실패 캡처에는 이후 오늘/현재선이 정상 표시됐다. QA 준비 조건에 응답 날짜를 추가하며 제품 소스는 변경하지 않는다. geometry는1회차 근거 재사용, 남은 흐름만2회차 확인.
- Prisma 공식 생성물의 새 주석에 trailing whitespace가 있다. 생성물을 수작업 포맷하지 않고 그대로 보존하며 작성 코드/문서와 분리해 공백 검증한다.

- 브라우저2회차 PASS: 날짜 응답을 확인한 준비 조건으로 next/today, 키보드·기존 공간 팝업, 오류/빈 결과/휴무와 점유/페이지, 실제 다크·390 대체 목록/넘침을 확인했다. 기하/비례/고정 헤더는1회차 PASS 증거 재사용. API 전달0·DB 쓰기0. 라이트/다크 캡처 직접 검토 후 성공 범위 재실행 없음.
- README 캡처는 합성 API임을 명시하고 검토한 PNG를 동일 바이트로 복사했다. 사용자 첨부 화면/실제 업무 데이터를 공개 자산으로 쓰지 않았다. 사용자 수용은 대기.

- 2회차 통과 후 최종 검토에서 동일 조회의 grid unmount가 scroll ref를 초기화하는 경로를 발견했다. 부모의 query별 scroll memory로 보존하고 실제 인증 변경은 폐기, 명시 Today는 현재 시각으로 이동하도록 보완했다. 제품 코드가 바뀌어 frontend typecheck3/build2와 브라우저3회차의 스크롤 두 항목만 추가 검증한다. 기존 API·삭제·시간 계산/기하·모바일 통과는 반복하지 않는다.

- frontend scroll 보완 typecheck3/build2 PASS. 브라우저3회차 FAIL: 고정 목표900이1440px body/84px header와72vh viewport의 최대 스크롤보다 커서 브라우저가 clamp했다. 코드의 최초 대기(scrollTop===900)에서 중단, 재조회 보존 동작은 미도달이다. 기본 한도 도달로 수정/재실행 중단. 실제 scrollHeight-clientHeight 안의 목표로 두 항목만 추가1회(누적4) 승인 요청, 약3분·DB/환경 변경 없음.

## 추가 승인

2026-12-04 사용자 선택 “추가 1회 승인”: 누적4회차, 실제 최대 스크롤 안의 목표로 동일 조회 위치 유지·명시 Today 현재 시각 이동 두 항목만 검증. 다른 통과 범위는 재사용한다. DB/환경 변경 없음.

## 마지막 스크롤 보완 제안 — 승인 대기

브라우저4회차는 범위 안 목표까지 이동한 뒤 재조회 위치 비교에서 FAIL. 캡처는 오늘의 초기 위치로 돌아온 상태다. 현재 scroll 이벤트 기반 저장은 이벤트 전달 전에 조회로 grid가 제거되면 최신 위치를 놓칠 수 있다. 정확한 이벤트 순서는 원본에 없어 단정하지 않는다.

최소 보완안: 부모가 scroll DOM ref와 표시 중 결과의 조회 key를 소유한다. search가 busy/unmount를 하기 **직전** DOM의 실제 top/left를 결과 key와 함께 저장한다. 응답을 받을 때만 표시 key를 갱신해 새 필터/계정에 이전 위치를 적용하지 않는다. 명시 Today는 capture 대신 초기화한다. QA는 목표/실제 수치를 기록하고 같은 조회 보존·Today 두 항목만 확인한다.

요청 범위: 위 최소 소스 보완, frontend typecheck 추가1회(누적4), build1회(누적3), 브라우저 추가1회(누적5). 약3~5분, DB/환경 변경 없음. 기존 API/삭제/기하/모바일 검사는 재사용한다. 사용자 승인 전에는 이 수정·검증 루프를 실행하지 않는다.

- 사용자 “최소 보완·추가 검증 승인”: 요청 직전 위치 capture 및 표시 결과의 의미 기반 key, typecheck 추가1(누적4)·build1(누적3)·브라우저1(누적5) 승인. URL 파라미터 순서 차이도 같은 조건으로 정규화하고 QA는 응답 asOf를 기다려 DOM 재생성 자체를 요구하지 않는다. 목표/실제 값을 기록한다.

## 최종 판정

최종 브라우저5회차 PASS: 목표/실제726px 동일, 명시 Today 현재 시각 이동 PASS. same 조건의 raw query 순서 차이도 정규화하고 요청 직전 DOM capture를 적용했다. 날짜/오류/휴무/페이지/모바일/다크는2회차, 기하·카드 비례·고정 헤더는1회차 PASS 근거를 재사용한다. 마지막 변경은 frontend typecheck4/build3 PASS다. 승인된 추가 한도 안에서 종료했으며 더 반복하지 않는다.

backend typecheck1/build2, 정책4개/삭제 영향1개 PASS. 프론트 고유39개는1회차37·실패 범위2회차1·잔여SSR3회차1의 합집합으로 PASS다. 실제 DB/API1회차4시나리오·소유 정리 PASS. generator 주석 공백은 작성 코드 검사와 분리하며 schema·추적 생성물과 새 두 모델의 의존성을 함께 전달한다.

QA가 직접 시작한 frontend만 Ctrl-C로 종료했다. 사용자 backend 중지 확인 후 migration을 적용했고 별도 DB/schema/볼륨을 만들지 않았다. 현재 실행 인계는 backend/frontend 기존 Run으로 재시작하는 것이며 사용자 수용은 대기다.
