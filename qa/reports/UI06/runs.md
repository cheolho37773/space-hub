# UI06 운영 시간·휴무 화면 간소화

PLAN-034 v1.0에 사용자 “승인 합니다.”(2026-12-02), root 단일 담당·이번 frontend/qa 직접 수정 예외 포함. 이슈56/feat/56-compact-operating-hours, 기준dev fc3c0b8+F22 54d5d96+UI05 ce6330f. 실제 DB/API/계정/env 변경0·설치0·서브호출0·Git전송0.

## 구현·검증

매일24시간 요약·같은시간 요일 묶음·기본접힘 상세·제목옆수정·날짜→결과→작업 순서·월별휴무/출처/권한/개별해제·안내접힘·반응형을 구현했다. 공간 자체 시간은 건물과 교집합으로 안내한다. 날짜만 바꾸고 조회하지 않은 상태의 휴무 쓰기는 막는다. 리스트 개별해제도 해당날짜 최신조회/공유version 확인 후 기존DELETE를 사용한다.

| 범위 | 명령/결과 | 누적 |
| --- | --- | --- |
| 최초 타입 | frontend pnpm typecheck PASS | 1 |
| 선택 묶음 | node --disable-warning=ExperimentalWarning --test --test-concurrency=1 '--test-name-pattern=^(UI06 ∣F22 native∣F22 400∣F22 actor∣F22 주간입력)' tests/ui06-operating.test.ts tests/f22-operating.test.ts | 1:7/8 PASS·기존 표시 기대값1건 FAIL |
| 영향 재검증 | 같은runner '--test-name-pattern=^(F22 주간입력∣UI06 compact)' | 2:2/2 PASS·나머지 성공범위 재실행0 |
| 빌드 | frontend pnpm build exit0, 기존 engine/bundle경고 구분 | 1 PASS |
| 브라우저 | qa node scripts/ui06-operating.mjs 1 | 1 FAIL·목록 복구 뒤 최종값 대기 이전 ASSERTION |
| 브라우저 영향만 | qa node scripts/ui06-operating.mjs 2 | 2 PASS·미통과 목록 복구만 실행, 앞선 화면/흐름/2PNG 재사용 |

표의 ∣는읽기용구분자이며실제명령에는정규식OR문자 |를사용했다. 최초실패는 교집합 안내가접힌custom상세로이동했는데상속요약SSR에문구가있다는기존기대를유지한것이다. 상속 요약은간단하고custom상세는교집합안내가있다는새기준으로정합했다. API권한/정책검사를완화하지않았다. 타입은일자미조회쓰기안전가드와최종검사변경후최종확인결과도아래연결한다.

최초브라우저는요약·상단수정·날짜순서·일자미조회쓰기차단·공간휴무1건해제/건물휴무보존·회원읽기·키보드details·focus초안유지와대표2PNG에 도달했다. 목록503오류를빈결과로표시하지않음도확인했으나명시재확인직후selected-date용ready조건으로목록의최종결과를너무일찍판정했다. 테스트대기를예정휴무빈결과/로딩종료/오류없음의실제조건으로바꾸고그부분만2차PASS했다. 원본browser-1.json 실패는보존, browser-2.json에REUSED근거표시. 제품소스변경이나추가인증/DB준비는없다.

대표2장: qa/artifacts/UI06/compact-building-light-1440.png, compact-space-dark-360.png. root가직접열어확인, noOverflow/inputlabel연결 PASS. 기존F22 4장·UI05 전체시나리오는재실행0. 브라우저의API는모두전송전에합성대역으로차단했고실제API/DB쓰기0,첫시나리오합성DELETE1·두번째0이다. 월별조회는기존31일상한안,수정결과/휴무목록의버전과출처를대조한다.

기존사용자Vite PID76988의원래frontend cwd를확인해사용했다. 사용자의서버를시작/종료하지않았고본인Chrome/profile은runner가정리했다. 자동retry0·추가승인0, 성공범위는반복하지않는다. 실제사용자IntelliJ수용은별도대기다.

최종 타입2차도PASS(exit0). 최초 타입 확인 이후 날짜 미조회 쓰기 안전 가드와 표시 기대값 정합을 추가했으므로 최종 소스에서 타입만 재확인했다. 빌드/성공한 검사 전체는 반복하지 않았다.
