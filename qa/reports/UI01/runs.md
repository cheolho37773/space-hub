# UI01 QA 누적 원본

기준: [PLAN-014 v1.0](../../../docs/plans/PLAN-014-UI01-scheddo-ui.md), [QA Workflow](../../../workflows/qa-feature.md). 승인된 **A 단계 Shell·홈·로그인·회원 관리 대표 화면만** 준비한다. 사용자 대표 디자인 확인/진행 명시 전 B 단계와 전체 UI 완료 판정은 금지한다. 담당 `/root/qa_f08`, 기존 명시 배정 GPT-6.1 Sol high 재사용, 쓰기는 `qa/**`만.

## 현재 상태

**A1~A4 보존·B/C 누적5회차PASS·사용자 피드백의 카드 정렬6회차도 추가 승인1회PASS.** 가입심사/MFA의두열outer카드상단차이를수정했고1440의초기/선택·접힘/펼침4상태에서실측차0px,360자연stack/overflow0을확인했다. 기존타입5/새B영향5건/build첫PASS·전체B흐름은재사용했다. 수정본PNG2개직접검토완료·실POST/DB0이다. **AC08 사용자IntelliJ 수정본최종확인과root완료/OPS04분석은대기이며 UI01 전체완료를아직판정하지않는다.**

- `qa/fixtures/ui01-preview.mjs`: F06/F17 AuthState와 F09/F10 MemberDetail 형식의 합성 자료. backend fixture import/DB/실계정/비밀0. 첫 실제 실행의 준비 조건에서 기존 pure `parseAuth` decoder로 익명·MFA 운영자 합성 상태가 유효함을 확인했다. frontend decoder import는 파일/로그를 쓰지 않는다.
- `qa/scripts/ui01-browser.mjs`: 기존 `qa/scripts/lib/cdp.mjs` 재사용, 모든 `/api/*`를 CDP 대역으로 처리했다. 최종 메뉴/대표 화면 선택자는 frontend 인계 뒤 실제 source와 대조했다. backend API/실DB 호출0·unexpected API0·관측 외부 요청0이다.
- 화면의 회원 목록/상세는 **디자인 검토용 합성 API 응답**이다. 실제 인증/권한·DB 연결·관리 업무 통합 PASS로 취급하지 않는다. 실제 상태 전이/운영자 변경/F17 비밀 화면 검증은 이번 A 범위에 없다.

## 개발 인계·누적 실행

[frontend 인계](../../../frontend/docs/ui01-verification.md)와 최종 source/선택자를 읽어 재사용했다. 소유QA웹은 `pnpm dev:qa`, PID32070/session4555/cwd frontend, `.cache/ui01/vite-a.log`, ready67ms/GET login200. QA가 서버를 시작/재시작하거나 frontend/다른 폴더에 출력하지 않았다. 사용자3000/5173/9229 조작0.

| 범위 | 실제 명령·인계 | 누적 결과 |
| --- | --- | --- |
| frontend 타입 | `pnpm typecheck` (`frontend/` cwd) | A1회 PASS·QA 재실행0 |
| 영향 UI4건 | `node --disable-warning=ExperimentalWarning --test tests/ui01-ui.test.ts tests/auth-ui.test.ts tests/member-admin-ui.test.ts tests/ui.test.ts` | A1회4/4 PASS·exit0·QA 재실행0 |
| build | 미실행 | 최종 B 이후 예정·A에서 성공으로 표시하지 않음 |
| QA 사전 구문 | `node --check qa/scripts/ui01-browser.mjs` | 최초1회 PASS·브라우저 시나리오를 실행한 것이 아님 |
| A 독립 브라우저 | `node qa/scripts/ui01-browser.mjs 1` (root cwd/알려진 권한 경로) | **1/3 PASS**, 종료2026-11-20T03:03:24.524Z. [실제 결과](a-1.json) |
| A2 frontend 타입 | `pnpm typecheck` (`frontend/` cwd) | 누적2회차PASS·QA 재실행0 |
| A2 변경 영향 SSR만 | `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 tests/member-admin-ui.test.ts tests/role-admin-ui.test.ts` | 관련 UI 누적2회차2/2PASS·직렬cache경고0·기존 홈/로그인 검사 반복0 |
| A2 회원 상세 독립 브라우저 | `node qa/scripts/ui01-browser.mjs 2` (root cwd/권한 경로) | **누적2/3 PASS**, 종료2026-11-20T03:30:41.694Z. [실제 결과](a-2.json). 홈/로그인/DB 반복0 |
| A3 frontend 타입 | `pnpm typecheck` (`frontend/` cwd) | 누적3회차PASS·QA 재실행0 |
| A3 하위 탭 영향 SSR만 | `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 tests/ui01-history-tabs.test.ts` | 관련 UI 누적3회차1/1PASS·QA 재실행0 |
| A3 하위 이력 독립 브라우저 | `node qa/scripts/ui01-browser.mjs 3` (root cwd/권한 경로) | **누적3/3 PASS**, 종료2026-11-20T04:51:54.213Z·exit0·retry0. [실제 결과](a-3.json). 다른 페이지/작업 폼/DB 반복0 |
| A4 frontend 타입 | `pnpm typecheck` (`frontend/` cwd) | 추가 승인 누적4회차1PASS·QA 재실행0 |
| A4 관련 영향 묶음 | `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 tests/ui01-history-tabs.test.ts tests/role-admin-ui.test.ts` | 추가 승인 누적4회차1회3/3PASS·QA 재실행0 |
| A4 권한 이력 자동 조회 | `node qa/scripts/ui01-browser.mjs 4` (root cwd/권한 경로) | 추가 승인 **누적4회차1회PASS**, 종료2026-11-20T05:10:58.046Z·exit0·retry0. [실제 결과](a-4.json) |

frontend 동시 Vite SSR optimizer cache 공유로 `ENOTEMPTY` rename 진단1건이 있었지만 기능 assertion4건/exit는 PASS였다는 소유자 인계를 그대로 기록한다. 무경고 실행으로 바꾸거나 재검사해 지우지 않았다. frontend cwd 중복 편집 준비 오류도 source 변경/검사 실행 전 종료됐으며 새 검사 회차로 중복 계산하지 않았다. QA는 단독 준비된 Vite로 시각 검증만1회 실행했다.

## A 대표 검증·캡처 결과

1440/768/360px에서 변경된 네 대표 상태(홈/로그인/회원목록/선택상세)를 확인했다. 모든 pageWidth가 viewport와 같아 가로 넘침0, 입력/textarea/select label1개·모바일 입력16px 이상·활성 제어44px CSS 높이를 확인했다. 전체 가입/역할/DB 검사와 B 단계 미변경 화면은 반복하지 않았다.

- 실제 키보드: 본문 바로가기 Enter→main focus, 로그인 email→password→submit Tab, 회원행 Enter 선택.768/360에서 기본 숨김 메뉴·aria-controls/id/expanded 일치→Enter 펼침→Escape 닫힘/토글 focus 복귀. Space/메뉴 링크 닫힘은 이번 독립 실행에서 별도로 반복하지 않았고 source/개발 UI 근거와 구분한다.
- 대표 대비 계산: 일반 보조 텍스트 최저5.98:1(기준4.5), 큰 제목17.35:1 이상(기준3), 입력 경계3.16:1(기준3). 이는 [결과](a-1.json)의 대표 요소 computed style 샘플이며 전체 UI/모든 상태의 WCAG 인증으로 확대하지 않는다.
- 로그인 폼은 비어 있고 제출하지 않았다. Google/비밀번호 찾기·동작하는 예약 버튼을 추가한 것처럼 보이지 않음을 확인했다. 회원 목록/상세는 읽기만 했고 정지/권한 POST·실제 인증/권한 변화0. localStorage/sessionStorage0.
- 임시 Chrome 프로필 종료 삭제 완료. 로그인 계정 이메일 숨김·빈 password·QR/키/코드 없음 확인 후 PNG6개를 저장하고 **각 PNG를 `view_image`로 실제 직접 확인**했다. 보라/주황/중립색·카드/탐색/목록/상세 위계, 겹침/가로잘림 없음. 상태의 의미 색(이용 가능 녹색 등)은 보존돼 테마 배경의 잔재와 구분했다.

완성된 최소 캡처 세트(모두 디자인 검토용 합성 API 자료):

| 파일 (`qa/artifacts/UI01/`) | 내용·데이터 출처 |
| --- | --- |
| [a-home-1440.png](../../artifacts/UI01/a-home-1440.png) | 1440×960·익명 홈/Shell. 본문 바로가기 이후 main의 키보드 focus outline이 보임 |
| [a-login-1440.png](../../artifacts/UI01/a-login-1440.png) | 1440×960·빈 로그인 폼·Shell, submit의 키보드 focus 상태 |
| [a-members-list-1440.png](../../artifacts/UI01/a-members-list-1440.png) | 1440×1050·합성 MFA 운영자/합성 목록, 로그인 계정 이메일 숨김 |
| [a-members-detail-1440.png](../../artifacts/UI01/a-members-detail-1440.png) | 1440×2089·합성 선택/상세/두 관리 폼·이력. 실제 조회/변경 아님 |
| [a-login-360.png](../../artifacts/UI01/a-login-360.png) | 360×960·빈 로그인 폼 모바일, submit 키보드 focus 상태 |
| [a-members-menu-360.png](../../artifacts/UI01/a-members-menu-360.png) | 360×2600·펼친 메뉴/합성 목록/상세 상단. 하단은2600px 제한으로 잘라 촬영, 로그인 이메일 숨김 |

회원 행의 `.invalid` 이메일/이름/부서는 모두 QA 합성 자료다. **로그인 사용자 이메일만 캡처 시 visibility로 숨겼다**(공간/주요 레이아웃 보존). 이 가림은 QA capture만의 표시 조치이며 제품 source에 쓰지 않았다. 원본 PNG는 Git 제외 artifacts에 두며 사용자 공유 가능한 대표 세트·절대 경로를 root에게 인계했다. 제목/입력/메뉴의 보라색 focus outline은 키보드 검증 당시 상태로, 별도 장식 테두리를 추가한 것이 아니다.

## A 단계 AC 판정

| AC | 현재 판정 |
| --- | --- |
| AC01 | **사용자 보고 PASS**. A4 이후 ‘확인하였습니다. 다른 화면 확장 진행해주세요.’라는 명시 디자인 확인/확장 지시를 root가 인계. 과거 거절/수정/캡처 근거 보존 |
| AC02 | A 대표의 시각 일관성 직접 확인. B 나머지 화면의 전체 일관성은 미검증 |
| AC03 | A 1440/768/360 overflow·대표 label/키보드/메뉴·대비 PASS. 전체 화면/모든 상태 접근성 인증 아님 |
| AC04 | A 로그인 표시·필드/키보드만 합성 상태로 확인. 실제 로그인/가입/MFA/복구 검증 PASS로 취급하지 않음 |
| AC05 | A 합성 회원 목록/상세·필수 사유 폼 표시/키보드 선택 확인. 실제 권한/심사/상태·역할 통합 전이는 실행0 |
| AC06 | 모든 API는 대역. 전체 오류/늦은 응답/계정전환 검증은 이번 대표 세트에 포함하지 않음 |
| AC07 | A 타입/영향UI 인계 PASS·source API/DB/설정 변경없음. build는 B 이후 대기 |
| AC08 | 전체 UI IntelliJ 최종 사용자 확인은 B/C 이후 대기 |

## A 회원 상세 수정 — 누적2회차 PASS·사용자 재검토 대기

사용자 디자인 피드백을 root가 [계획](../../../docs/plans/PLAN-014-UI01-scheddo-ui.md)에 반영했다. 기존 A1 기능/시각 통과 증거·PNG는 그대로 보존하며 A1 상세를 사용자 승인 디자인으로 표시하지 않는다. 이번은 **A 반복**이고 B 화면 확장이 아니다. OPS04 사용량 작업을 QA가 재시작/재등록하지 않는다.

frontend의 변경 대상은 compact 상단 요약과 기본정보/이용상태/운영자권한/변경이력 단일 선택 영역이다. 초기에는 전체 사유 폼을 나열하지 않고 명시 작업 시작 후 폼/확인을 표시한다. QA는 frontend 최종 source·type/SSR2회차 PASS·QA5174PID41490/session14148/HTTP200 인계 뒤 변경 영향만 누적2회차로 확인했다. build·backend/DB 검사는 실행하지 않았다.

- **초기 폼0·단일 패널**: 네 탭 중 selected/tabindex0이 각각1개, 해당tabpanel1개만 표시·다른3패널은 hidden/내용 element0. 요약은 모든 선택에서 유지. 초기 기본 정보에 사유 폼이 없고 상세 workspace 높이는1440px에서457.28px,768에서486.27px,360에서505.45px였다.
- **APG 실제 키보드**: Left/Right wrap·Home/End 자동활성화와 포커스 동시 이동, Tab으로 선택된 panel에 진입.1440/768/360 전체 pageWidth가 viewport와 같아 가로 넘침0·label1개·모바일 입력16px·활성 제어44px CSS 높이 유지.
- **명시 작업/취소**: 이용 상태와 권한 모두 시작 전textarea0, 시작 후 해당 사유 하나만 mount·required/label/빈 값 확인 버튼 disabled. 합성 사유 입력→내용 확인(1단계)→최종 확정 버튼/입력 disabled를 확인하고 **확정 제출 없이 작업 취소**했다. 취소·탭 이동 후 폼/입력 폐기·다음 시작의 빈 상태를 확인했다. 상태/권한 변경 POST 시도0.
- **회원 전환 초기화**: 작성 중 다른 회원 선택 후 기본 정보가 자동 selected이고 폼0, 원래 회원 재선택 후도 작업이 남지 않았다. actor/member/version 조합 key와 기존 controller abort/계정 세대는 source로 확인했으며 실제 계정/DB version 변경 통합을 실행한 것은 아니다.
- **명시 이력**: 이력 탭 기본 종류는 상태. 권한 종류만 선택하면role-history GET0, 추가 조회 버튼 행동에만 GET1·합성 빈 이력 표시(해상도별1회). 기본 정보로 갔다가 돌아오면 종류가 상태로 초기화됐다. 상태 history는 기존 상세 선택의 GET 결과를 사용해 계약을 바꾸지 않았다.
- **안내 보존**: 합성 미상 정지 회원은 네 탭 모두에서 protection/persistent 미상 안내가 보이고 작업 버튼/폼없음. 합성 fresh 만료 AuthState도 네 탭에서 재인증 안내가 보이며 시작/폼없음. 이 테스트는 대역 상태 표시이며 실제 MFA/권한 검증 PASS가 아니다. 기존 전역 error/message가 탭 밖이라는 source 위치도 대조했다.
- **직접 시각 검토**: 새PNG6개를 각각 `view_image`로 확인했다. 기본정보/상태/권한/이력의 선택선·배경·제목/카드 구분이 명확하고 초기 전체 폼 나열이 제거됐다. A1 전체 상세 PNG2089px와 달리 A2 기본정보 전체 페이지는 회원 목록 높이 수준으로 줄었다. 모바일은2×2 탭/정보 그리드·작업 폼의 줄바꿈/필수 문구/취소가 잘리지 않음을 확인했다. 신규 표시 파손0, 디자인 승인 판단은 사용자에게 남긴다.

대역은 기존 QA 합성 AuthState/회원 DTO만 사용했다. backend/실DB·실회원·상태/역할 POST·비밀/HAR/클립보드0·로그인 계정 이메일 숨김 유지. unexpected API0·mutationAttempts0·관측 외부요청0·local/sessionStorage0·임시 Chrome profile 종료 삭제. fixture/query 읽기 POST는 CDP 대역이며 실서비스 상태변경과 구분한다. 성공 누적2회차를 종료했고 수정 결과는 **사용자 디자인 재확인 대기**로 인계한다.

### A2 새 대표 PNG (A1 원본 보존)

모두 CDP 합성 자료이며 실제 회원/권한/DB 통합 이미지가 아니다. desktop은 전체 페이지, mobile은 변경된 **회원 상세영역만 live screenshot clip으로 발췌**했다. image 후처리로 제품을 바꾸지 않았고 캡처 시에만 키보드 focus를 중립 상태로 두었다. 계정 이메일은 이전과 같이 숨겼다.

| 파일 | 내용 |
| --- | --- |
| [a2-members-basic-1440.png](../../artifacts/UI01/a2-members-basic-1440.png) | 요약+기본 정보·초기 폼 없음 |
| [a2-members-status-1440.png](../../artifacts/UI01/a2-members-status-1440.png) | 이용 상태·영향 요약·명시 정지 시작 |
| [a2-members-role-1440.png](../../artifacts/UI01/a2-members-role-1440.png) | 현재 역할·회사전체/예외미포함·지정 시작 |
| [a2-members-history-1440.png](../../artifacts/UI01/a2-members-history-1440.png) | 상태/권한 이력 종류·명시 조회 후 합성 빈 이력 |
| [a2-members-basic-360.png](../../artifacts/UI01/a2-members-basic-360.png) | 모바일 상세 발췌·2×2 탭/기본 정보 |
| [a2-members-status-work-360.png](../../artifacts/UI01/a2-members-status-work-360.png) | 모바일 상세 발췌·명시 시작 후 빈 필수사유/취소 |

이 반복은 수정된 회원 상세 관련 범위에만 해당한다. 기존 홈/로그인·기존 모바일 메뉴/대비 성공 검사·상태/권한 실전이를 다시 실행하지 않았다. A2의 대비/모든 장애/계정 변경 통합을 새로 전수 검사했다고 주장하지 않는다. UI01 전체 AC01 사용자 승인과 B 확장·최종 build·나머지 화면 QA/IntelliJ 확인은 계속 대기다.

### A2 최종 인계·종료

root도 새PNG6개를 실제 직접 검토하고 계획/체크리스트를 수정 디자인의 사용자 재검토 대기로 갱신했다. frontend는 소유PID41490/cwd/node Vite 확인 후SIGTERM1회·session14148 exit143·5174 listener 없음을 확인해 종료했다. QA 원본의 A2 관련 링크/fence/후행 공백 문서 검사2회차 PASS, 제품/브라우저 검사 재실행0. **사용자 거절→A2 구조 수정·누적2회차 PASS·실상태 POST0·합성 API 한계·A1 원본 보존·사용자 재확인 전 B 금지** 상태를 유지한다.

## A3 하위 이력 탭 — 누적3회차 PASS·사용자 재검토 대기

사용자의 ‘이용 상태 이력/권한 변경 이력도 탭으로 구성’ 요청을 같은 A 상세 범위로 한정한다. frontend 최종 인계는 PID61802/session41816/5174 HTTP200, 타입 `pnpm typecheck` 누적3회차PASS와 영향 SSR `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 tests/ui01-history-tabs.test.ts` 누적3회차1/1PASS다. QA는 이를 재실행하지 않는다. build/B/실POST/DB0을 유지한다.

실행 전 실제 하위 탭의 이름/id/controls/selected/roving/tabindex/hidden panel, Left/Right/Home/End·상위 간섭 방지, 정확한 명시 조회 버튼과 DTO decoder를 정적으로 대조했다. 기존 순수 합성 대역만 사용하며, ACTIVE version3에 대응하는 합성 정지→재활성화 상태 이력2건과 빈 역할 이력을 표시한다. source 인계의 ‘합성 상태 이력1건’ 설명보다 QA는2건을 사용하되 DTO/제품 로직을 바꾸지 않는다. 구문 사전검사 PASS는 브라우저 실행이 아니다.

`node qa/scripts/ui01-browser.mjs 3`을 최종 ready 인계 후 한 번 실행해1440/360 두 하위 이력 시나리오가 PASS했다. 이전 홈/로그인/다른 작업 폼과 A1/A2 PNG는 반복·덮어쓰기0이다. 기본3/3 한도를 소진해 같은 범위4회차를 임의로 실행하지 않는다. 성공하더라도 사용자 디자인 재확인과 B 진행 허가는 별개다.

- **접근 가능한 하위 탭**: 두 tab만 존재하고 selected/tabindex0 각각1개, 고유 controls↔labelledby, 선택 panel 표시/비선택 panel hidden·내용0. ArrowRight/Left 순환·Home/End 자동활성화와 focus 이동, Tab으로 선택 panel 진입을 실제 키 이벤트로 확인했다. 모든 하위 전환 동안 상위 ‘변경 이력’ 선택이 유지됐다.
- **명시 조회 보존**: 최초 상태 이력2건 표시, 키/탭 전환만으로 role-history GET0. 정확한 ‘권한 변경 이력 조회’ 버튼에만 GET1·빈 안내 표시(해상도별1회), 다시 상태/권한 전환 후 추가GET0·상태 목록2건 보존. 상태 목록은 상세 선택의 기존 GET 응답이며 변경을 실행한 기록이 아니다.
- **반응형·한계**: 두 상태 각각1440/360의 pageWidth가 viewport와 같아 가로 넘침0, 대표 label/모바일 입력/제어 높이 검사 PASS. 이 결과는 합성 API 표시·브라우저 동작이며 실제 인증/권한·API/DB 통합 PASS가 아니다. unexpected API0·mutationAttempts0·관측 외부요청0·local/sessionStorage0·backend import/DB0. Chrome 종료/임시 프로필 삭제 완료.
- **직접 PNG 검토**: 세 장을 각각 `view_image`로 확인했다. 상위 주황 선택 카드와 하위 보라 밑줄이 구분되고 두 이력명이 한 줄에 들어간다.1440 상태 카드2건/권한 빈 안내,360 상세의 상태·처리자·사유 줄바꿈/여백에 잘림·겹침이 없다. 로그인 계정 이메일 숨김·비밀 없음 유지. 디자인 최종 판단은 사용자 재검토 대기다.

| 새 PNG (모두 합성 API, A1/A2 보존) | 내용 |
| --- | --- |
| [a3-members-history-status-1440.png](../../artifacts/UI01/a3-members-history-status-1440.png) | 1440×1333 전체 페이지·하위 상태 선택/합성 이력2건 |
| [a3-members-history-role-1440.png](../../artifacts/UI01/a3-members-history-role-1440.png) | 1440×1050 전체 페이지·명시 조회 후 빈 역할 이력 |
| [a3-members-history-status-360.png](../../artifacts/UI01/a3-members-history-status-360.png) | 360×940 상세영역 live clip·하위 상태 탭/합성 이력2건 |

변경 파일은 QA 기존 실행기/본 원본/회차JSON 및 새PNG뿐이다. 제품 source/설치/backend/dev/실회원/실상태POST/사용량/Git 조작0. A3 성공 후 반복0. frontend는 소유PID61802/cwd/node Vite 명령을 확인해SIGTERM1회·session41816 exit143·5174 listener 없음으로 종료했다([소유자 인계](../../../frontend/docs/ui01-verification.md)). 사용자3000/5173/9229 조작0. AC01 사용자 디자인 확인과 B 이후 전체 화면 QA/build/최종 IntelliJ는 계속 대기이며 A3 성공으로 전체 UI 완료를 판정하지 않는다. 변경된 원본의 로컬 링크/fence/후행 공백 문서 검사 누적3회차 PASS이며 제품 검사 반복0이다.

## A4 권한 이력 탭 자동 조회 — 추가1회 승인·누적4회차 PASS

사용자가 권한 변경 이력 탭 **진입 즉시 조회/표시**, 기존 조회 버튼은 **새로고침**으로 요청했다. 이 발언은 A3의 명시 조회 제품 동작을 대체하지만, 소진된 타입/영향 UI/Chrome/동일 문서 검사4회차 실행 승인은 아니다. root는 frontend에 최소 제품 수정만 배정했고 QA는 최종 source 인계를 기다려 정적 시나리오만 준비한다. B/실POST/API 실통합/DB는 계속 제외한다.

예정 후속은 기존 CDP 순수 합성 API를 재사용하는 **자동 조회 영향 단독 Chrome 누적4회차1회**다. 명령은 승인 후 기존 실행기에4회차 한정 분기를 추가해 `node qa/scripts/ui01-browser.mjs 4`로 실행할 예정이며, 현재 실행기는1~3만 허용한다. 실행기 수정/구문 실행/브라우저/캡처를 시작한 것으로 간주하지 않는다. frontend A4 최종 정적 인계와 실제 source를 대조했다: status→role 새 진입마다GET, 같은kind 재선택은no-op, 실패 후 상태 탭 왕복은 사용자의 새 진입으로 재조회, 자동effect 재시도0. 고정 버튼은 ‘권한 변경 이력 새로고침’이다. 기존 controller/generation/transport 변경0, 서비스/검사 시작0이다.

1. 한 Chrome 세션/합성 회원에서 권한 이력 탭 진입의 GET1, 지연 응답 중 로딩/중복 행동 차단, 응답 뒤 합성 기록 표시만 확인한다. 기존 APG/회원 상세 전체/모든 해상도 검사는 재사용하고 반복하지 않는다.
2. 조회 완료 뒤 상태→권한 재진입의 요청 수는 최종 구현 정책과 대조한다. 새로고침은 추가GET1이며 자동 effect/재렌더/동일 탭 재선택 때문에 이중 요청하지 않아야 한다.
3. 합성503에 오류 표시/실패를 빈 결과로 오인0·무한 자동 재시도0을 확인하고 명시 새로고침으로만 정해진 다음 응답을 받는다. 합성 빈 결과와 합성 데이터 결과를 구분한다. 이 요청 순서는 한 승인 시나리오 내부의 의도된 경계이며 실패한 검증 재실행이 아니다.
4. 회원전환/generation 코드가 그대로면 A2의 회원 전환 동적 결과와 기존 source 근거를 재사용한다. 현재 요청 중 회원행 disabled를 DOM 변조로 우회하지 않고 별도 회원전환 검사는 반복하지 않는다.
5. 로드된 합성 권한 이력 새PNG1장만 생성하고 모바일은 표시 차이로 필요할 때만1장을 추가한다.1440·360 전체 순회/이전 캡처 재생성은 하지 않는다. 기존 A1/A2/A3 이미지 보존, 로그인 계정 이메일·비밀 촬영0, mutation/DB/외부/영속저장0을 유지한다. 최종 선택자/DTO·한정 응답 큐·실행/정리 단계를 정적으로 대조한 뒤 승인된1회만 실행한다. 목표는 실행 수분과 간단한 결과 정리다.

정확한 최소 응답 순서는1440 단일 세션에서 **자동 진입GET1 지연→503→자동 반복0/실패 안내**, **새로고침GET2 지연→합성 권한 데이터→같은 탭 재선택/End에서추가0·PNG1장**, **상태→권한 재진입GET3 지연→기존 데이터/최신 조회 안내→빈 결과**다. 각 지연 중 disabled/로딩/중복0을 확인하고 재렌더 때문에 요청이 늘지 않아야 한다. 실패는 빈 결과로 오인하지 않고 데이터/빈 결과는 각각 실제 decoder를 통과하는 합성 DTO로 제공한다. 이3요청은 하나의 승인된 경계 시나리오 내부의 의도된 사용자 동작이며 검증 재실행3회가 아니다. 새PNG 예정 이름은 `a4-members-history-role-loaded-1440.png`. 실행3~5분과 간단 결과 정리를 예상하며 동작 실패 시 승인된1회 소진 후 즉시 중단한다.

### A4 추가 승인·최종 ready

사용자 **‘추가 검증 각 1회 승인합니다’** 발언을 root가 명시 인계했다(2026-11-20). 허용 범위는 frontend 타입/관련 영향 묶음 각1회·회원 상세 Chrome 누적4회차1회와 준비 웹/HTTP1회·문서검사1회다. 자동 retry0이며 실패 후 승인 범위를 더 실행하지 않는다.

frontend 최종 ready는 PID69302/session52970/cwd frontend, 로그 `.cache/ui01/vite-a4.log`, ready67ms·승인된 준비HTTP1회200이다. QA가 준비HTTP를 중복 실행하지 않는다. 개발 타입 `pnpm typecheck` 누적4회차1PASS, 관련 영향 묶음 `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 tests/ui01-history-tabs.test.ts tests/role-admin-ui.test.ts` 누적4회차1회3/3PASS를 인계받았다. 이후 source 변경0·build0이다.

추가 정적 인계에서 `loadRoleHistory(more=false,preserveMessage=false)` 읽기 표시 옵션이 사용자 조회의 이전 오류를 지우고 내부 changeRole 갱신만 성공 안내를 보존함을 확인했다. generation/abort/DTO/권한/cache 흐름은 그대로다. QA는 승인된4회차 분기/지연 응답 큐만 기존 실행기에 추가했고 별도 구문 검사0이다. 하위 탭/새로고침/로딩·실패 고정 라벨과 역할 이력 필수DTO를 실제 source로 대조했다. 제품 source/backend/DB/실POST/B는 수정·실행하지 않았다.

### A4 실제 결과·한계

최종 ready 인계 후 `node qa/scripts/ui01-browser.mjs 4`를 한 번 실행했고2026-11-20T05:10:58.046Z에exit0/PASS로 종료했다. 한 Chrome 세션·1440px에서 아래3요청만 의도된 사용자 행동으로 발생했다. 실패한 검증을 재실행한 것이 아니며 자동 retry0이다.

- 탭 첫 진입 GET1을 CDP에서 보류해 최초 로딩/관련 버튼 disabled·추가 활성화 중복0을 확인했다. 합성503을 반환한 뒤 실패 안내를 표시하고 빈 결과로 오인0·자동 추가 요청0이었다.
- ‘권한 변경 이력 새로고침’에 GET2만 발생했다. 지연 로딩 뒤 유효한 합성 권한 회수1건을 표시했고 이전 오류/alert가 해소됐다. 선택된 권한 탭 재선택·End에도 추가 요청0이었다.
- 상태→권한 재진입에 GET3만 발생했다. 기존 합성 기록1건을 유지하며 최신 조회 안내를 표시했고, 합성 빈 응답 뒤 기존 행0·빈 안내로 갱신됐다. 각 지연 단계 중복 요청0이었다.

mutationAttempts0·unexpected API0·backend/DB0·관측 외부요청0·local/sessionStorage0. 합성503/응답 지연/합성 권한 기록은 **CDP 대역**이며 실제 API 장애·운영자 권한/DB 통합 PASS가 아니다. 회원전환/generation·APG·상위 상세/다른 폼·모바일/전체 해상도는 관련 코드와 기존 증거를 재사용해 반복0이다. 역할 변경 내부 성공 안내 보존은 frontend 모의 회귀 결과이며 이번 Chrome에서 실제 역할 변경을 수행하지 않았다.

새 [a4-members-history-role-loaded-1440.png](../../artifacts/UI01/a4-members-history-role-loaded-1440.png) 한 장을 `view_image`로 직접 확인했다. 상위/하위 탭 구분, 고정 새로고침 버튼과 권한 회수·처리자·평문 합성 사유에 겹침/잘림이 없다. 로그인 계정 이메일 숨김·비밀/QR/키/복구코드 없음 유지. A1/A2/A3 PNG는 보존했고 모바일 재촬영은 불필요해 실행하지 않았다. 추가 PNG/구문검사/통과 범위 반복0이다.

Chrome 종료·임시 프로필 삭제 완료 후 frontend는 소유PID69302/cwd/node Vite 확인→SIGTERM1회·session52970 exit143·5174 listener 없음으로 정상 종료했다([인계](../../../frontend/docs/ui01-verification.md)). root에 결과·새PNG 경로·합성 한계를 인계했고 root도 새PNG를 직접 확인했다는 소유자 인계를 받았다. 사용자 디자인 재확인과 B 진행 허가는 여전히 대기다. 승인된 QA 문서검사1회(누적4차)의 로컬 링크/fence/후행 공백 PASS·exit0을 확인했고 반복0이다. 준비HTTP1회는 frontend200 인계만 재사용했으며 QA 중복0이다.

## B/C 최종 QA 정적 준비 — 실행 승인 대기

사용자의 A 확인/확장 지시는 B 구현 gate를 통과하지만 소모한 검증4회차를 초기화하지 않는다. root는 최종 추가 검증 승인을 한 번 요청할 예정이며, 현재 QA는 문서 수정/원본 읽기/정적 source·API 대조만 수행했다. frontend 최종 B ready와 사용자 추가 실행 승인 **둘 다** 확인하기 전 서버/HTTP/Chrome/문서검사를 실행하지 않는다. 새 검증 도구 설치/제품 source/실DB/backend 준비0이다.

### 범위·기존 증거 재사용

기존 `ui01-browser.mjs`와 순수 `ui01-preview.mjs`/CDP를 재사용할 계획이다. 로그인/Shell/회원관리 A1~A4·상위/하위 APG·모바일 메뉴·기존 암호화/동시성/DB 보안 전체는 반복하지 않는다. 새 B 동작은 최초 관측 범위로 표시하되 UI01 관련 Chrome 전체 누적은 다음5회차로 연결하고 별도3회 예산으로 초기화하지 않는다. 정확한 승인/최종 명령은 frontend 인계 후 확정한다.

| 새 B 영역 | 준비한 독립 확인 | 합성 경계/민감정보 보호 |
| --- | --- | --- |
| 가입·완료 | 익명 상태 ready 후 필수 필드/레이블·비밀번호 확인 불일치 guard, 합성 가입POST1·중복 제출0, 완료 라우트의 운영자 승인/자동 로그인 없음 안내 | F07 body는 email/password/name/선택department/noticeVersion, 확인 비밀번호 미전송.201 PENDING/LOGIN. 입력 비밀번호는 메모리만·캡처 전 빈 값, 폼 원문 로그0 |
| 계정 상태 | SELF_ONLY/PENDING의 신청 차수·제한 표시, REJECTED의 사유 평문·이름/부서 재신청2단계·필수값 guard, 합성 재신청POST1 뒤 익명화/다시 로그인 안내 | F08 self/history DTO는 본인만, 재신청은 applicationId/expectedVersion/name/선택department. 이름/부서 외 이메일/비밀번호 수정0. 반환 PENDING/LOGIN·refreshAfterAccountChange 경계 대조 |
| 운영자 MFA | PASSWORD_ONLY/NONE 등록 시작→pending 표시→확정→코드 보관 확인, ACTIVE 미검증의 번호 확인·RECOVERY_ONLY의 관리 불가/새 기기 등록 안내. 복구 방식 선택의 필드/입력 초기화도 변경된 UI에서 확인 | F17 status/security·MFA POST wrapper auth와AuthState 직접응답 구분. 합성 password/OTP/seed/QR/복구 코드/grant는 브라우저/실행 메모리만, URL/로그/파일/캡처0. pending/원문코드 화면은 촬영하지 않음 |
| 가입 심사 | 합성 목록→상세/차수·사유, 승인/반려 준비·필수 사유·확정, 합성 정상결과와503 또는409의 최신 조회/성공 오인0/자동POST 재시도0. fresh 만료/추가인증 필요 안내 표시 | F08 정확경로/body/CSRF bool만 기록, 이름·이메일·사유 원문/실id 로그0. 승인expectedVersion만·반려reason추가, 실제 회원/DB 변경0 |
| 지연·계정 경계 | 합성 상세GET 보류→UI 로그아웃→POST logout204/익명session 준비→다른 합성 계정 로그인→이전 상세/사유0·새 본인 표시. 실제 Network cancel와 latefulfill accepted/rejected를 구분 | F08/F09 helper 단계/redirect 교훈 재사용. 취소 후CDP가주입거절하면 강제late수신 성공으로 주장하지 않음. 실제 쿠키를 주입하지 않는 순수API대역이며 쿠키서버통합PASS아님 |
| 서비스 상태 | live200/ready200의 API 연결됨+DB 준비완료, 추가 수동확인에서live200/ready503의 API 연결됨+DB 준비안됨·실패문구. 지연 중 확인상태/중복요청 제한 | F02 ready503 공통 SERVICE_NOT_READY·안전한합성UUID requestId. 실DB 준비상태나 실제 네트워크 장애를 검증한 것이 아님 |

위 표는 최종 B 표시 구조를 인계받기 전의 준비안이다. 실제 변경 없는 동작은 기존 근거로 축소하고, source/API 차이가 있으면 실행 전에 바로잡는다. controller의 native transport plaincall·authready/폼 활성조건·고정 단계 라벨·허용 redirect·DTO 필수필드를 먼저 정적으로 대조한다. 불필요한 별도smoke/구문실행/서버확인을 더하지 않는다.

### 반응형·캡처 최소안

B 대상 페이지는 상태가 준비된 시점에1440/768/360의 넘침/레이블/포커스/입력·제어 높이/대표 대비를 확인한다. 화면 해상도 변경을 이유로 가입/MFA/심사 POST 전체 흐름을 반복하지 않는다. A 화면/APG 재검사는0이다. 변경된 B 종류별 대표 screenshot은 **빈 가입360·반려/재신청1440·비밀 없는 인증 완료360·심사 상세1440·서비스 상태768** 정도 최대5장을 우선 계획한다. 레이아웃이 겹치는 캡처는 최종 인계 뒤 더 줄인다.

캡처 직전 로그인 사용자 이메일·password/code/recoveryCode/grant 입력·mfa-secret/mfa-qr/recovery-code-list의 존재/값을 확인해 위험 화면은 생략한다. enrollment/복구 코드 원문 표시 단계는 boolean/개수/폐기 여부만 검사하고 PNG/HAR/DOM 원문 저장을 하지 않는다. 새 합성 비밀도 fixture source/보고서에 하드코딩하지 않고 승인 후 실행 메모리에서만 생성·사용한다. 모든 POST는 CDP에서 가로채고 실제 backend/DB/Google 호출0·외부0·영속저장0으로 제한한다.

승인 요청용 명령은 기존 driver의 B/C 한정 분기 `node qa/scripts/ui01-browser.mjs 5` **1회**와 소유자 웹 준비HTTP1회·QA 문서검사1회다. 최종 B 인계에 맞춰 분기5/순수 합성대역/시나리오 작성을 완료했고 실행은 하지 않았다. 정확한 산출물과 정적 검토 결과는 아래 최종 코드 준비 절을 따른다. 새 프레임워크/설치/서버 관리/backendbuild/dev/실Google 검증은 포함하지 않는다.

### B 반영 소스의 사전 선택자 대조 (실행0)

frontend가 B 화면/CSS 반영 완료 후 정적 마무리 중이라는 인계를 받고 실제 source를 읽었다. 개발자 SSR의 label/OTP 속성/HTML escape/익명 guard 검사를 QA에서 새로 작성하지 않는다. 해당 근거는 최종 인계로 재사용하고 다음 실제 브라우저 행동/레이아웃만 추가한다.

- `/signup`: `.signup-page`·`.signup-layout`·`details.privacy-details`와 `section[aria-label="가입 신청 정보"] form`. input name=email/name/department/password/confirmation과 ‘가입 신청’ 그대로다. privacy summary는 native Enter로 열고 닫는 동작만 추가한다. `/signup-complete`는 `.completion-page`/`.completion-panel`이며 flow의 completed 메모리를 성공 직후 확인한다.
- `/account-status`: `.account-summary-card[aria-label="본인 계정 정보"]`, `.self-application[aria-label="본인 가입 신청"]`. REJECTED 초기에 폼없음→정확한 ‘정보 수정 후 재신청’→`.application-resubmit-form`→‘재신청 취소’로 mount/입력폐기를 확인하고 다시 열어 기존2단계 ‘재신청 내용 확인/재신청 확정’을 사용한다. 차수 이력은 `details.application-history`의 summary Enter로 펼친다.
- `/security/mfa`: `.security-page`/`.security-workspace`; NONE에서 ‘인증 앱 등록 시작’, pending에서는 `.security-enrollment`/`.mfa-secret`/`.mfa-qr`/‘새 기기 등록 확정’이다. verified는 `[aria-label="현재 인증과 재인증"]`와 `[aria-label="인증 기기와 복구 코드 관리"]`. ‘인증 기기 교체’와 ‘복구 코드 재발급’은 `.security-operation h3 button`이고 aria-controls/expanded로 열림을 기다린다. ‘설정 닫기’ 뒤 해당 하위 입력/지역값이 폐기되는지 확인한다. PRIMARY 재인증 폼과 같은 name=password를 혼동하지 않도록 해당 operation form 범위를 사용한다.
- `/security/mfa/recover`: `name=password`와 mode별 `recoveryCode`/`grant`를 실제 활성 폼 안에서 선택한다. 모드 변경 시 이전 입력초기화는 source guard와 브라우저 값 boolean으로 확인하고 내용 출력0. `/security/recovery-codes`의 `.recovery-code-list`10개는 화면에 필요한 메모리 자료이며 촬영/원문 저장 없이 보관 확인 행동 후 목록폐기만 기록한다.
- `/admin/membership-applications`: `.membership-page`, `select#review-status`, `.membership-list-row`, `[aria-label="선택한 신청 상세"]`, `.application-decision`와 `.application-confirmation`. ‘승인 준비/반려 준비’는 confirmation 중 숨겨지고 ‘취소’ 뒤 돌아오는 구조다. 이름으로 찾는 버튼은 exact match를 쓰고 사유는 `.application-confirmation textarea[name=reason]`에만 입력한다. 실제 POST success/error/지연·다른 계정 결과는 boolean/고정code만 기록한다.
- `/status`: `.diagnostic-page`, `.diagnostic-summary`, `.diagnostic-service-card`2개, ‘다시 확인’. `/api/health/live`→`ready`의 구분/실패 패널과 요청 ID 표시는 합성 응답으로 확인한다.

frontend 최종 코드/검사 계획 인계를 받았고 위 선택자를 최종 source와 대조했다. 이 기록은 정적 준비값이며 실행 PASS가 아니다. 최초 PLAN-014/B 승인 범위로 새 driver/fixture 코드작성을 완료했으며 검사·서비스실행0이다.

### B/C 최종 추가 승인 요청용 확정안

frontend B 최종 정적 인계는 위8개 route와 scoped CSS/ProcessSteps·재신청/보안 작업 disclosure만 변경, controller/API/DTO/transport 변경0이다. 신규 `ui01-workflows.test.ts`와 기존 영향3파일을 읽어 SSR의 단계표시/닫힌 보안입력/초기health 보호·기존label/escape/익명guard를 재사용하기로 했다. 새 브라우저에 동일 SSR assertion을 복제하지 않는다.

| 실행 담당·범위 | 승인 후 명령/작업 | 요청 횟수·누적 |
| --- | --- | --- |
| frontend 통합 타입 | cwd frontend: `pnpm typecheck` | 추가1회·누적5차 |
| frontend 새 B 영향UI | cwd frontend: `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 tests/signup-ui.test.ts tests/mfa-ui.test.ts tests/membership-ui.test.ts tests/ui01-workflows.test.ts` | 새 B 묶음 최초1회·5건, A/APG 묶음0 |
| frontend 최종 번들 | cwd frontend: `pnpm build` | UI01 미사용 최초1회 |
| frontend QA 웹 준비 | cwd frontend: `pnpm dev:qa`,5174 준비HTTP | 서버준비/HTTP1회·소유자 담당·QA 중복0 |
| QA 새 B 독립 Chrome | root cwd: `node qa/scripts/ui01-browser.mjs 5` | 새 B 최초1묶음·driver/UI01 누적5차1회 |
| 최종 문서 | 각 소유자 최종 인계/QA 원본 로컬링크·fence 검사 | 추가1회·QA 누적5차, 현재 미실행 |

**QA 명령은 위 driver 한 개뿐**이며 새 프레임워크/별도smoke/구문검사/실API/DB 명령을 추가하지 않는다. 최초4회 A와 추가 승인1회를 소모한 사실을 유지한다. 새 B scope 최초라는 표현으로 기존 소진 범위를 초기화하거나 세 회 예산을 새로 만들지 않는다. 이번에는 승인될 각1회만 실행하고 실패 시 수정/추가 실행을 멈춘다.

단일 Chrome 세션의 실행 순서는 다음5개 checkpoint로 확정한다. 모든 /api 응답은 CDP 합성, POST/CSRF/body는 정합 boolean과 고정 단계/횟수만 결과에 남긴다.

1. **가입→완료/본인 상태·재신청**: 빈 가입 화면의privacy summary Enter 개폐→실제 활성 폼에서 합성입력/불일치guard→가입POST1/중복0→완료 안내. 합성 로그인→PENDING 표시, 별도REJECTED 상태의 사유·이력disclosure·재신청 시작/취소/다시열기·이름/부서2단계→합성 재신청POST1→익명화/로그인 안내를 확인한다. A 로그인의 디자인/키보드 자체는 반복하지 않는다.
2. **MFA 변경 UI**: NONE 등록폼→합성 enrollment/start/confirm→원문코드10개 count/보관확인 후폐기, ACTIVE 미검증의 코드guard/합성verify, verified 보안작업 펼침/닫기/입력폐기, 복구코드/grant 모드 입력초기화와 RECOVERY_ONLY 제한표시를 확인한다. 실제 암호/TOTP/복구 원자소비는 기존F17 근거를 재사용한다. 인증정보는 실행 메모리만·입력값/원문seed/QR/codes 출력/캡처0이다.
3. **심사 정상/오류**: 합성fresh 운영자 목록→상세·차수disclosure→반려 준비/필수사유/취소·확정에 합성503→실패안내·최신GET·POST 자동재시도0. 사용자가 다시준비한 승인POST 정상200으로 결과표시/목록갱신을 확인한다. 요청별 body키/expectedVersion/reason·CSRF는 bool로 대조한다. 별도 실제409/동시성/서버권한 전수는 반복하지 않고 기존F08 근거와 구분한다.
4. **늦은 상세/계정 변경**: 다른 합성 상세GET 보류→로그아웃POST204와익명session/UI ready→다른합성계정login/본인표시. 이전detail 실제Network cancel을 확인하고 유효lateDTO 주입accepted/rejected를 분리해 기록한다. 이전상세/사유없음·영속저장0만 주장하고 CDP주입거절을실late수신PASS로바꾸지않는다.
5. **서비스 상태**: live/ready200의 API/DB2표시→수동재확인에서live200/ready503의API연결/DB미준비·실패안내, 지연중표시/중복0을 확인한다. 실제DB/네트워크장애PASS아님을 명시한다.

1440/768/360 검사는 B 상태별 준비 후 viewport만 바꾸어 넘침/가림·대표포커스/입력/대비를 확인한다. 해상도 변경마다 POST흐름을 재실행하지 않는다. 최소 신규PNG는 최대5개: `b-signup-360.png`, `b-account-rejected-1440.png`, `b-security-verified-360.png`, `b-membership-detail-1440.png`, `b-status-ready-768.png`. 비밀원문 표시 화면은 촬영0이며 verified에서도 비밀번호/OTP는빈상태,로그인계정이메일가림을확인한다. A1~A4 PNG는 덮어쓰지 않는다. 모든 새PNG는QA 직접 `view_image`검토후root에경로를한번에인계한다.

예상은 **frontend검사/번들1~3분 + QA 한Chrome묶음·최대5PNG직접검토·원본정리5~10분**(권한/사용자대기제외)이다. 기존 PLAN-014는 QA 시나리오 작성을 승인했고 사용자가 B 확장을 지시했으므로 driver5/새합성응답은 별도 실행 승인 요청 전에 실제 코드 준비까지 완료했다. 코드 작성 승인을 검증 실행 승인으로 혼동하지 않는다. 현재 서버/HTTP/type/UI/build/Chrome/구문·문서검사 실행0을 유지한다. 최종 추가 승인 발언과 ready를 확인한 뒤에만 실행한다.

### B/C 실행 코드 준비 완료·정적 검토 (실행0)

- 기존 [ui01-browser.mjs](../../scripts/ui01-browser.mjs): 명시 인자5만 새 B 실행기로 분기하며 A1~A4 시나리오는 실행하지 않는다. 공통 CDP/뷰포트/레이아웃/대비/캡처/종료를 재사용한다. 예정 결과는 `b-5.json`(driver 누적5·새B최초1묶음), 새PNG5개 이외의 이름은 캡처 guard로 거절한다. 현재 결과JSON/PNG는 생성하지 않았다.
- 신규 [ui01-b-scenarios.mjs](../../scripts/ui01-b-scenarios.mjs): 가입·본인 재신청, MFA 변경 UI, 심사 오류/정상·늦은 상세 계정경계, health2표시의4개 checkpoint로 한 세션을 구성했다. A/APG/SSR/실서버 암호·복구 원자성·DB 회귀를 추가하지 않았다. 합성 POST의 정확 키/값·CSRF는 process 내bool만 검사하고 결과에는 고정 단계/요청종류/개수/정합boolean만 남긴다.
- 신규 [ui01-b-preview.mjs](../../fixtures/ui01-b-preview.mjs): 기존 순수 fixture를 기반으로 본인/심사 회원을 분리하고 계약에 맞는 AuthState/신청/상태/MFA 응답만 만든다. backend import/DB/파일 쓰기0. password/OTP/seed/복구코드는 함수 실행 메모리에서만 생성하며 보고서/fixture source에 원문을 저장하지 않는다. enrollment PNG는 UI decoder용1px 대역으로 실제QR/TOTP 연동을 주장하지 않는다.

정적 읽기로 native 입력/버튼 활성 조건, body 필수키/조건필드,201/204/200·MFA auth wrapper,현재 `.account-summary-card`와장식문자‘↻’가있는health버튼, logout204+익명ready·실Networkcancel/latefulfill 분리, 사용자이메일 가림/모든비밀번호·코드입력/QR·키·코드목록 캡처금지를 대조했다. 외부/다른origin API는 실패로 처리하고 모든상태POST는5174의CDP대역에서만 응답한다. 정적 차단사항은 발견하지 않았으며 구문/런타임 PASS를 주장하지 않는다. root도 실제 파일/분기 연결을 읽기 검토했다.

**준비 완료 파일은 위3개와 본 원본이다. 실행할 명령은 `node qa/scripts/ui01-browser.mjs 5` 한 개, 실행횟수는 승인된1회뿐이다.**

### 최종 실행 추가 승인·선행 인계 대기

사용자 **‘UI01 최종 검증 각 1회 승인합니다’** 발언을 root가 명시 확인·인계했다(2026-11-20). 승인 범위는 frontend 통합타입 누적5차1회→새B영향5건 최초1묶음→build최초1회→소유5174준비/HTTP1회, QA 새B최초1묶음/driver누적5차1회 및 최종문서검사1회다. 현재 QA 실행0이다. frontend 타입/영향/build PASS와 최종ready **전체 인계 전 브라우저 실행 금지**를 유지한다.

실패·환경오류도 승인된1회 소비로 기록하고, 자동retry/6회차/별도진단실행은 추가 승인 없이 하지 않는다. 실제 실행 뒤 비밀 없는PNG최대5개를 직접 확인하고 결과/AC한계를root에 전달한다. 서비스 종료는frontend소유자에게 요청하고 사용자3000/5173/9229를 조작하지 않는다. 문서검사1회는 실제최종기록뒤에만 실행한다. UI01전체완료/IntelliJ·OPS04는root가 조율한다.

### 최종 선행 결과·준비 환경 중단

frontend 인계: 통합 타입 누적5차1회PASS, 새B 영향 최초1회5/5PASS, build최초1회PASS·이후 source 변경0. 다만 소유자 `pnpm dev:qa`의 실제 준비1회가 sandbox의 `listen EPERM 127.0.0.1:5174`로 실패했다. 준비 환경 실패도1회 소비이며 준비HTTP0·listener없음이다. 소유자가 재시도를 중단했고 QA Chrome/HTTP/문서검사 실행0을 유지한다. 원인은 서비스 준비 환경 권한 오류이며 제품 검증 실패로 단정하지 않는다. root의 다음 지시 전 추가 서비스/브라우저 실행을 하지 않는다.

기존5173을 재시작/변경 없이 사용하는 대안도 root 요청으로 정적 검토했다. 신규 QA Chrome/profile/remote pipe는 사용자context와 분리돼 있으나 현재 Fetch는5174/api만 가로채므로 단순호스트치환만으로 전송 차단을 보장하지 않는다. 필요한 최소대응은 명시loopback origin allowlist 공유와 모든요청Request단계의 fail-closed 대역(동일origin API합성·정적GET/HEAD만통과·다른origin/기타write전송전차단)이며 아직 코드수정/실행하지 않았다. frontend가 root의 대안 준비HTTP1회로5173/login에 접근했지만 sandbox connect EPERM으로 응답/HTML마커를 받지 못해 중단했다. 기존node36137/cwd현재frontend라는 읽기근거만 있고 사용자프로세스/설정 조작0이다. HTTP 대안1회소비와 Chrome미시작0을 구분하고 다음root판정을 기다린다.

root는 위 최소 fail-closed QA수정과 **미사용인 승인Chrome1회**를 기존5173에 실행하도록 허용했다. `UI01_WEB_ORIGIN`은정확한127.0.0.1:5173/5174만허용하고driver/B에서공유한다. B의모든요청을Request단계에서가로채동일origin `/api`는전부대역/미등록fail,동일origin정적GET/HEAD만continue,다른origin·비APIwrite는전송전failRequest한다. 초기페이지에서현재B가입마크업을assert하며별도준비HTTP/서비스시작은추가하지않는다. 신규격리Chrome/profile/remote pipe로사용자context/프로세스/설정에접근하지않는다. 정적읽기로차단분기·고정origin·캡처guard를확인했고구문/문서검사는실행0이다.

최종 실행명령은 `UI01_WEB_ORIGIN=http://127.0.0.1:5173 node qa/scripts/ui01-browser.mjs 5`로확정한다. 알려진sandbox EPERM을default로반복하지않고권한도구경로를사용하며, 실제브라우저프로세스가시작되면승인된1회로소비한다. 실패시retry/6차/별도진단실행0을유지한다. 타입/영향/buildPASS는재사용하고웹소유자재시작·새HTTP는0이다.

## B/C 실제 최종 결과 — 승인된1회 PASS

실제 명령 `UI01_WEB_ORIGIN=http://127.0.0.1:5173 node qa/scripts/ui01-browser.mjs 5`를 알려진권한도구경로에서1회 실행했다. 종료2026-11-20T06:01:05.207Z·exit0·retry0, [b-5.json](b-5.json)에4checkpoint 모두PASS다. driver전체누적5차/새B최초묶음1회로구분하며 승인추가1회를소모했다. 5174서비스시작1회EPERM·5173대안준비HTTP1회EPERM은별도준비실패로남기고브라우저성공으로지우지않는다. 추가준비HTTP/서비스시작0,최초B가입마크업assert가실제5173의현재B앱과일치했다.

- **가입·본인 상태·재신청**: 개인정보disclosure Enter, 비밀번호확인 불일치guard/POST0→정상가입 대역POST1·요청필드/CSRF bool정합·busy중복0·완료안내/자동로그인0. 합성login후PENDING·REJECTED표시,사유/차수disclosure,명시재신청폼·취소/원래값재설정·2단계확정/이름·부서만전송·POST1후익명화/로그인준비를확인했다.
- **MFA 변경 UI**: NONE등록시작/확정 각대역POST1,10개복구코드는개수만확인하고보관확인뒤DOM폐기. verified보안작업개폐/입력폐기·재개빈값,ACTIVE미검증5자리guard/POST0→6자리verify대역POST1,복구code/grant모드전환입력초기화·RECOVERY_ONLY관리메뉴0을확인했다. seed/QR/OTP/code원문출력·촬영0이며실TOTP/복구소비통합을검증한것이아니다.
- **심사·늦은상세계정경계**: 목록선택/차수disclosure,반려필수사유/취소/재개빈값,반려대역POST1의합성503뒤최신상세GET/실패안내·자동POST재시도0. 사용자가새로준비한승인대역POST1이정상결과/목록갱신을표시했다. 다음상세GET보류→logout204와익명session/UIready→다른합성계정login/본인상태에서이전상세0·실제Network cancel을관측했다. 유효lateDTO fulfill은 **실제cancel뒤CDP거절**이었다. 강제late수신/렌더성공을주장하지않고주입거절과UI이전상세없음을구분한다.
- **서비스 상태**: live/ready200→수동재확인의live200/ready503을각1회순서로주입했다. API연결됨과DB준비완료/준비안됨두표시,지연중확인상태·추가요청0을확인했다. 실제backend/DB상태확인이아니라진단UI대역검증이다.

가입/완료/본인대기·반려/MFA등록전·pending·코드/verified·recover/심사/서비스의준비된각상태에서1440/768/360 pageWidth=viewport·가림/입력label/모바일16px/제어높이검사PASS다. 해상도마다POST흐름을반복하지않았다. 대표computed대비는일반텍스트최저5.62:1(기준4.5),큰제목17.35:1,입력경계3.16:1이다. 전체WCAG인증/모든가능한오류화면검사를주장하지않는다. 기존A디자인/APG/회원상세·DB암호/동시성/실권한검사는반복0이다.

Request단계대역이API45회를모두처리했고forwardedAPI0·관측외부요청0·차단이필요한예상밖요청0·영속저장0이었다. 차단분기는전송전에설치했고실행내내유지했으나의도적외부전송probe를추가하지않았다. 모든쓰기응답은메모리대역으로실회원/실DB변경0·실Google/실운영자/MFA0이다. 새Chrome/profile/remote pipe만사용했고종료/임시profile삭제완료다. 사용자의기존5173PID36137·설정·context/3000/9229에변경0,별도소유QA5174listener없음으로종료할서버도없다.

### B 새PNG 직접 검토

모두합성/비밀없는상태의live전체페이지캡처(max2600px)이며5장을각각 `view_image`로직접확인했다. 로그인사용자이메일은표시노드만visibility로가렸고심사신청자의.invalid이메일/이름/부서는합성이다. 가입password빈값·verified비밀번호/OTP빈값,QR/키/복구코드목록없음을guard로확인한뒤저장했다. pending등록/원문코드화면은촬영0이다. A1~A4파일덮어쓰기0이다.

| 파일 | 시각 검토 |
| --- | --- |
| [b-signup-360.png](../../artifacts/UI01/b-signup-360.png) | 모바일절차/안내·접힌개인정보·분리된가입폼,빈비밀번호·잘림없음 |
| [b-account-rejected-1440.png](../../artifacts/UI01/b-account-rejected-1440.png) | 회원요약/반려안내·사유/명시재신청·접힌차수구분 |
| [b-security-verified-360.png](../../artifacts/UI01/b-security-verified-360.png) | 인증완료/빈재인증폼·접힌보안작업의구분·원문코드없음 |
| [b-membership-detail-1440.png](../../artifacts/UI01/b-membership-detail-1440.png) | 필터/선택목록·현재차수/심사행동·펼친이력의위계 |
| [b-status-ready-768.png](../../artifacts/UI01/b-status-ready-768.png) | 결과요약·API/DB두카드·수동확인/시각표시,겹침없음 |

### UI01 통합 AC 판정·남은 한계

| AC | 최종 QA 판단 |
| --- | --- |
| AC01 | PASS·사용자의A확인/확장명시발언근거,거절/수정이력보존 |
| AC02 | PASS·A기존증거+B5PNG직접확인으로대상시각일관성판정 |
| AC03 | PASS·A실키보드/메뉴/APG기존근거+Bdisclosure/입력/1440·768·360대표대비·overflow.전체접근성인증아님 |
| AC04 | PASS·B합성가입/상태/재신청/MFA표시/입력guard/원문폐기·비밀아티팩트0.실인증서버통합은미실행 |
| AC05 | PASS·A회원관리근거재사용+B심사실브라우저대역흐름.미변경fresh/실409/서버권한·동시성은기존F08/F09/F10근거이며이번재실행아님 |
| AC06 | PASS·B합성503/지연·실requestcancel/계정변경이전상세0·A4빈결과근거.취소후latefulfillCDP거절한계명시 |
| AC07 | PASS·frontendtype누적5/B영향첫5건/build첫PASS재사용,제품API/DB설정변경0·미구현기능추가0 |
| AC08 | **대기**·사용자IntelliJ의최종실서비스주요화면/API·DB두표시확인은root가요청/회수.대역PNG로대체하지않음 |

제품결함발견0·자동retry0·추가검증승인1회소진/성공종료,6차전별도사용자승인필요다. root에결과/PNG경로/합성한계를전달했고frontend에요청종료·사용자5173그대로유지/소유종료대상없음을인계했다. 최종문서검사는승인된1회(누적5차)의로컬링크/fence/후행공백PASS·exit0을확인했고반복0이다. UI01전체완료/OPS04finish·분석/Gitpush는QA가실행하지않는다.

## 두 화면 카드 정렬 수정 — 누적6회차 준비·추가 실행 승인 대기

사용자 최종수동확인 이미지에서 가입심사 좌목록 outer카드와 우제목/empty카드, MFA좌재인증과우보안관리 제목/작업카드의상단이엇갈린다는피드백을root가인계했다. frontend는제품3파일의wrapper/scopedCSS만최소수정했고이벤트/타입/props/API변경0이다. 이는5회차에서수치로재지않았던제품정렬결함/수정으로기록하며,기존기능흐름PASS를무효화하거나수정본geometryPASS로재사용하지않는다.

기존 [driver](../../scripts/ui01-browser.mjs)의명시인자6과 [기존B대역](../../scripts/ui01-b-scenarios.mjs)의 `layoutOnly` 분기를실제로작성하고정적읽기로검토했다. 새워크플로우/fixture/SSR를복제하지않았다. 실행명령은 **`UI01_WEB_ORIGIN=http://127.0.0.1:5173 node qa/scripts/ui01-browser.mjs 6`** 한개다. 현재실행0이며이름/새분기로동일범위누적5소진을초기화하지않고6차추가1회승인을기다린다. root는표시wrapper/CSS만의변경이므로타입/SSR/build반복없이정렬Chrome1회+문서1회만승인요청하기로했다.

- 심사 `.membership-review-layout > .membership-list`와 `> .application-detail` 둘다outer `.auth-card`, 우제목은카드내 `.membership-list-heading`, 내용은 `.application-detail-content`임을최종frontend인계/source로대조했다. empty와selected각각측정한다.
- MFA `.security-verified-layout > .security-primary`와 `> .security-tools` 둘다outer `.auth-card`, 우제목/설명은내부 `.workflow-card-heading`임을대조했다. verified collapsed와‘인증기기교체’expanded각각측정하며비밀번호입력/제출은하지않는다.
- 1440에서실제2열·카드외곽 `getBoundingClientRect().top` 차이<=1px,360에서는1열/오른카드가왼카드아래자연stack·overflow0을확인하도록구현했다. 같은top을모바일에강제하지않는다.768은현재CSS의max1000단일열분기와직전5차동적overflow근거를재사용해추가실행에서생략한다.
- 신규PNG는 `layout6-membership-empty-1440.png`, `layout6-security-verified-1440.png` 두장만허용한다. 원문seed/QR/codes없음·모든password/OTP입력빈값/로그인이메일가림guard와기존이미지보존을유지한다. 예정결과는 `b-6.json`이다.
- 기존fail-closed5173/격리profile·모든API대역을그대로재사용하며,layoutOnly에서는GET/HEAD외의요청을전송전에차단해합성POST도0이다. UI행동은목록선택GET와보안작업개폐뿐이다. 기존B전체흐름/A/APG/실권한/DB/암호검사·서비스시작/준비HTTP/사용자프로세스관리0을유지한다.

현재구문·브라우저·문서검사실행0이며정적검토에서차단사항을발견하지않았다. 코드작성은기존승인범위지만실행은추가승인후단1회만허용된다. 예상Chrome실행/PNG2직접검토/원본정리는약3~5분이다. 실패하면추가승인없이7차·별도진단실행을하지않는다. 사용자최종확인은수정geometry확인뒤root가계속조율한다.

### 정렬6차 추가 승인

사용자 **‘정렬 검증 1회 승인합니다’** 발언을root가명시확인·인계했다(2026-11-20). 승인범위는준비한정렬Chrome누적6차1회와최종문서검사각1회다. 대상은현재5173의수정최종source이며,실제명령은 `UI01_WEB_ORIGIN=http://127.0.0.1:5173 node qa/scripts/ui01-browser.mjs 6` 이다. 기존성공권한경로를사용하고서비스/HTTP/type/SSR/build/전체B검사0을유지한다. 실패도1회소비/자동retry0·7차/별도진단실행금지,최종결과는 `b-6.json`에남긴다.

### 정렬6차 실제 결과·수정 결함 해소

승인된위명령을1회실행해2026-11-20T06:44:45.904Z exit0·retry0·[b-6.json](b-6.json) 두checkpointPASS로종료했다. 기존누적5차를초기화하지않고6차추가1회를소모했다. frontend의wrapper/CSS최소수정에대해실제브라우저geometry로정렬결함해소를확인했으며,기존타입/SSR/build/전체B/A/APG·서버보안검사는반복하지않았다.

| 화면/상태 | 1440 좌카드top | 1440 우카드top | 차이 | 360 결과 |
| --- | --- | --- | --- | --- |
| 심사 empty | 393.984375px | 393.984375px | 0px | 1열·카드간22px·overflow0 |
| 심사 selected | 393.984375px | 393.984375px | 0px | 1열·카드간22px·overflow0 |
| MFA collapsed | 271.28125px | 271.28125px | 0px | 1열·카드간20px·overflow0 |
| MFA expanded | 271.28125px | 271.28125px | 0px | 1열·카드간20px·overflow0 |

top은실제outer.auth-card의document좌표(getBoundingClientRect.top+scrollY)이며차이는viewport좌표와동일하다.1440은실제2열/right heading inside card와<=1px기준을충족했다.360은같은top을요구하지않고자연stack을확인했다.768은이번재실행0이며현재max1000단일열CSS와직전5차근거를재사용한다.

대표수정본 [심사초기1440](../../artifacts/UI01/layout6-membership-empty-1440.png)·[MFAverified1440](../../artifacts/UI01/layout6-security-verified-1440.png) 두장을각각 `view_image`로직접확인했다. 심사양쪽내부header의카드상단/분리선과MFA두outer카드의윗단이정렬됐고제목/설명은오른카드안에있다. 로그인계정이메일가림·모든password/OTP빈값·QR/키/원문복구코드없음을캡처guard로확인했고A~B5기존PNG는보존했다.

합성API7회·forwardedAPI0·POST0·외부요청0·영속저장0,쓰기차단/격리Chrome/profile유지·종료삭제완료다. 실제backend/DB/MFA/개인계정/사용자5173프로세스·설정변경0이며서비스/HTTP준비추가0이다. 이검증은카드geometry의실브라우저관측과합성자료표시이며실권한/서버통합PASS가아니다. root/frontend에좌표/PNG/한계를전달했고성공즉시종료했다.

AC02/03의해당정렬수정은PASS로보완하며나머지AC01~07근거는재사용한다. 사용자발견정렬결함은수정후독립확인완료,AC08수정본사용자최종확인과root완료/OPS04분석은대기다. 추가승인6차1회소진·7차전새승인필요,최종문서검사승인1회(누적6차)의로컬링크/fence/후행공백PASS·exit0을확인했고반복0이다.

## 소유권·후속

frontend5174 시작/종료는 frontend 소유자 책임이다. B 준비는시작실패라소유종료대상없고기존사용자5173프로세스는보존했다. QA는backend서비스/fixture·실DB·사용자3000/5173/9229의프로세스/설정·설치·제품source·사용량수집·Gitcommit/push를변경하지않았다. **AC01 사용자디자인확인/확장지시·B개발/C독립QA는완료,UI01전체완료/IntelliJ·usagefinish는root후속대기다.** 성공범위를반복하지않는다.

A1 당시 소유자 인계: frontend는 PID32070/cwd/node Vite 명령 확인 후SIGTERM1회·session4555 exit143·5174 listener 없음을 확인해 종료했다. QA 원본/fixture/script/결과의 로컬 링크·fence·후행 공백 문서검사1회 PASS. source/제품 검사 반복0이며 이미지6개 직접 검토 뒤 전달 완료했다. 현재 최종 서비스 종료는 위 A4 인계다.
