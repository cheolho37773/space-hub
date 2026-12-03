# F23 검증 누적 기록

PLAN-040 v1.0, root 단일 담당. 범위별 최초 실행 포함 최대3회, 자동 재시도 없음. 

## 정적 검사 1회차 — 실행 시작

backend typecheck/build, frontend typecheck/build 각 최초 실행. 신규 단위 범위는 별도 첫 실행으로 기록한다.

## 완료한 검사

- backend typecheck1/build1 PASS.
- frontend typecheck1/build1 PASS. Node24.22.3 대 요구24.22.2 경고, 기존 번들 크기 경고는 별도이며 검사 종료0.
- backend F23 정책·계층·커서 단위1회차: 4개 PASS.
- frontend 필터/응답 parser 단위1회차: 2개 PASS.
- frontend 새 transport 범위1회차: 1개 PASS. 읽기 검토에서 authResponse의 auth prefix가 자원 URL에 붙지 않도록 기존 wrapper 패턴 적용 후 이 신규 범위를 처음 검증했다.
- Docker 준비 조회1회차 FAIL(소켓 접근 제한), 권한 적용 준비 조회2회차 PASS: 기존 공용 DB healthy/15432. 실제 API QA는 아직 실행하지 않음.
- 기존 웹43122의 cwd=frontend 확인. 사용자 backend/web을 종료하지 않고 API QA는 OS 자동 할당 포트를 사용한다. DB는 기존 하나만 사용한다.

- 실제 DB/API1회차 PASS, 5시나리오·소유 합성 데이터 정리 PASS (`api-1.json`).
- frontend 수정 반영 typecheck2/build2 PASS.
- 브라우저1회차 FAIL: 준비 단계 `Target.createTarget` 7초 응답 없음, UI/API 시나리오 시작 전. 기존 helper가 stderr를 버리므로 실제 원인은 미확정. 2회차는 stderr/종료 관측을 추가하고 이 범위에만20초 준비 제한을 적용한다. 한도나 제품 판정을 완화하지 않으며 실행 자체는 같은 누적 브라우저 범위다.

- 브라우저2회차 FAIL: 시작 준비 통과, 검색·URL·복귀/뒤로가기·오류/빈 결과·0건 이어보기·이전 응답 취소 시나리오 통과 후 Enter 검색 대기 실패. CDP keyDown에서 기존 성공 도구의 text/unmodifiedText=CR 인자가 빠진 사실을 대조했다. 상세 fixture의 GET space 응답 누락도 코드 경로에서 확인했다. 제품 소스를 수정하지 않고 두 QA 준비를 보완한다. 3회차는 통과한 중간 흐름을 browser-2.json으로 재사용하고 상세 실제 로딩·키보드·모바일/다크·API 차단을 확인한다. Chrome1의 시간 초과 원인은 확정하지 않는다.

- 브라우저3회차 FAIL: 최초 화면 준비 대기, 결과 요청0·대역 라우팅 오류0. 실행 직후 `lsof -nP -iTCP:43122 -sTCP:LISTEN` 결과 리스너가 없었다. 실패 시점의 서버 응답은 관측하지 못했으므로 직접 원인 확정은 보류한다. 기본3회 한도 도달로 수정·재검증 루프 중단. 추가1회(누적4) 승인 요청: 웹 준비 확인 뒤 상세 실제 로딩·Enter·모바일/다크, 통과 흐름 재사용, 예상5분·DB/환경 변경 없음. 사용자 답변 대기.

## 추가 승인

2026-12-03 사용자 “승인 합니다.”: 웹 준비 후 상세·키보드·모바일/다크 추가1회(누적4) 승인. 기존 통과는 browser-2.json 재사용. 실행 전43121/43122 리스너 없음. 준비 기록의 첫 편집은 cwd 오류로 적용되지 않아 루트에서 수정했으며, 웹 기동은 기본 권한 EPERM으로 실패해 권한 경로를 사용한다. 브라우저4는 아직 시작하지 않았다.

- 브라우저4회차 FAIL: 웹200·기본 검색 PASS, 상세 준비 조건에서 `CDP command failed: Runtime.evaluate`. API 대역 오류0, Chrome 정상종료0, 웹 로그에 재시작 증거 없음. 제품 결함으로 확정하지 않음.
- 추가 승인: 사용자 선택 “추가 1회 승인(누적 5회)”. 상세·Enter·모바일/다크, 약5분·제품/DB/환경 변경 없음. 읽기 검토에서 상세 준비 predicate가 Boolean 대신 React DOM 노드를 반환함을 발견했다. returnByValue 직렬화 실패 가능성이 있어 참·거짓으로 한정하고, 실제 CDP 오류 본문/페이지 전환 경계를 기록하도록 최소 보완한다.

## 최종 통합 판정

- 브라우저5회차 PASS (browser-5.json): 웹 준비200, 기본 검색/URL, 상세 공간·사진·운영 정책, CR을 포함한 Enter,390px 가로 넘침 없음. API 전송0·DB 쓰기0. 복귀/뒤로가기·통신 오류/빈 결과·0건 이어보기·이전 응답 취소는 browser-2.json 통과 재사용.
- light1440/390 다크 CSS 캡처를 직접 검토했다. 다크 캡처는 dataset만 바꿔 applyTheme의 inline 배경색이 라이트로 남는 도구 한계가 있다. 이를 제품 결함이나 실제 다크 버튼 전환 검증 성공으로 표시하지 않는다. 실제 테마 버튼 전환·사용자 수용은 IntelliJ 확인에 남긴다. 추가 자동 실행 없음.
- 상세 predicate DOM 반환을 Boolean으로 바꾼 뒤5회차 통과. 4회차의 원본 CDP 본문은 없어 정확한 직렬화 오류로 단정하지 않는다. 이후 protocolMessage를 보존한다.
- backend typecheck/build 각1, frontend 각2, 단위7, 실제 공용 DB/API1·소유 정리 PASS. 최종 정적 검사 이후 제품 소스 변경 없음. 사용자 서버 종료·별도 DB 생성 없음.
- F23 사용자 수용은 대기이며 전체 완료 체크는 보류한다.
