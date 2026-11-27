# UI04 독립 QA 누적 원본

## v1.1 연결형 카드 후속 승인·누적2차

2026-11-26 사용자 **‘승인 합니다.’**는 PLAN-028 v1.1 §7 연결형 카드 디자인 전체 승인이다. frontend type UI04누적3 PASS/build2 PASS를 재사용하며 기존 선택1건/상호작용/native Enter·Space/삭제/상태쓰기/API/DB/전체SSR 재실행0이다. 기존 SSR escape 기대1곳은 큰 이름 제목 제거에 따라 guide 평문으로 교체됐으나 owner가 이번에 실행하지 않았음을 그대로 기록한다.

실제 명령: `UI04_WEB_ORIGIN=http://127.0.0.1:5175 node qa/scripts/ui04-browser.mjs 2 visual-v11`. 같은 UI04 scope의 다음 누적2/기본3회이며 자동retry0/첫성공 종료/4차전 별도승인이다. 임시5175 PID44219/exec40822 인계 기준, 타5174/사용자5173·3100 접촉0이다. v1.0 원본2PNG와 결과는 보존한다.

공개된 사용자 층 참고 PNG를 직접 읽어 단일 외곽/연결 구분선/정보행/하단 작업행을 대조했다. 공개참고 경로는 `/var/folders/yf/8k2_glkj24x3jsswgngznmbc0000gn/T/clipboard-2026-11-26-163800-7D6CCB4B.png`이며 OS clipboard API를 읽거나 변경하지 않았다. 새 대역은 같은 합성2행에 짧은 HTML형태 안내를 평문으로 제공한다. 관리 모바일 작업행 wrap는 측정만 하고 PNG는 관리1440Light·일반360Dark 최대2장으로 제한한다. header/단건 busy완료와 focus·외곽border/radius/bodygap·dt/dd·관리상태/일반비노출·44px·overflow를 고정 facts로 기록하고 실제 기능쓰기는 하지 않는다.

### v1.1 최신 결과

**2026-11-26T07:48:43.452Z · 누적2차 exit0/PASS · 성공 종료**. [browser-2.json](browser-2.json)의 계산 스타일·geometry와 새2PNG의 실제 view_image 검토를 합쳐 v1.1 변경 범위를 PASS로 판정한다. v1.0 AC01~04 동작 근거는 재사용하고 AC05는 아래 새 디자인 증거로 보완한다. **AC06 IntelliJ 사용자 수용은 대기**, 전체 UI04 완료 아님이다. 누적3차/재촬영/자동retry0이다.

- 외곽 li border1px/radius10px/overflow hidden, header 중복border0·본문 border-top1px/좌우border0/radius0/margin-top0, header-bottom→본문-top 차이 **0px**를 관리1440·360/일반360에서 관측했다. 강조 header와 surface 본문 배경이 구분되고 이름/유형·정원 summary 오른쪽에 관리 상태/표시가 겹치지 않는다.
- 정보 행은 관리 유형/정원/운영상태/설비/이용안내5개·일반4개로 정확히 유지되고 각 행 구분선1px, 큰 중복 h4 이름0이다. `<b>평문</b>` 형태 안내는 textContent 그대로이며 b요소0이다. 일반 status/header 관리 상태·관리 button0이다.
- 관리 버튼 수정→운영중지→삭제가 같은 review-actions 행, 데스크톱 같은 top/각 높이44px 이상/위험 class 유지·flex-wrap이고 360px 측정에서는 줄바꿈됐다. header 높이는 관리1440=73px/관리360=94px/일반360=73px이며 명시 focus 후 activeElement 일치다. 새 keyboard/focus-visible 상호작용 suite는 반복하지 않았고 기존 focus-visible 안쪽 offset CSS를 읽기 대조했다.
- 두 PNG에서 단일 외곽·연속 본문·정보행/구분선·하단 작업행과 뒤의 다음 공간이 식별된다. 참고 층 원본의 연결형 카드 원칙과 일치하며 대상 겹침/가로 overflow/잘림 관측0이다. 이미지 상단은 의도된 현재 스크롤 위치여서 페이지 전체를 담은 사진이 아니며 모든 화면 폭/문구 길이의 무결점 인증은 아니다.

| 새 원본 | viewport / scroll | list rect(left,top → right,bottom) |
| --- | --- | --- |
| [v1.1 관리 Light](../../artifacts/UI04/v11-admin-connected-1440-light-2.png) | 1440×1200 / 0,133 | 744.1875,601.8125 → 1383,1127 |
| [v1.1 일반 Dark](../../artifacts/UI04/v11-public-connected-360-dark-2.png) | 360×1200 / 0,329 | 41,664.140625 → 319,1141.328125 |

현재 viewport/clip생략/captureBeyondViewport:false·blur0, 대상 list 전체 viewport내/뒤행노출/가로overflow0/비밀guard 통과 후 저장했다. 이전2PNG를 덮지 않아 UI04 총4PNG가 보존된다. 실제API0/전API GET대역·합성actor/실PG·Google0, 미등록/외부/비API쓰기 차단 구조는 유지됐다. Chrome/profile 정리완료를 회수했고 frontend에 소유5175 사용종료·정상종료를 요청했다.

낭비 예방: 기존 runner의 visual-v11 최소분기로 동작PASS를 반복하지 않고 실제 새 dl/summary DOM과 계산 스타일만 대조했다. 짧은 평문 합성정보·촬영 전 rect/scroll 확인으로 전체 문서 crop/추가 사진 없이 대표2장을 마쳤다. 실제API 권한/삭제/상태 쓰기·전체 refresh·네이티브키 동작은 이전 근거 이상으로 확대하지 않는다.

v1.1 문서 로컬 링크·블록 검사1회 PASS(제품검사 재실행 아님). 최종 owner 인계: PID44219 현재 명령/cwd/frontend·5175 listener 일치 별도확인 뒤 다음 호출 SIGTERM, exec40822 exit143·5175 listener 없음. frontend 문서 종료 기록을 인용하며 QA의 추가 서비스 명령0·타 프로젝트/사용자포트 접촉0이다. **최종 상태는 누적2차 PASS/AC06 사용자 수용 대기·소유 서비스 정리 완료**다.

2026-11-26 사용자 **‘승인 합니다.’**에 따른 PLAN-028 v1.0 전체 승인 및 root 최종 source/서비스 인계. Sol high/qa/** 단일 작성, 새 상호작용·시각 한묶음 최초 포함 최대3회/자동retry0/성공 종료·4차 이상 별도 사용자 승인이다. [계획](../../../docs/plans/PLAN-028-UI04-space-inline-detail.md), [frontend 실제 인계](../../../frontend/docs/ui04-space-inline-detail.md)를 기준으로 한다.

개발 type1 FAIL(등록 분기 edit key의 never 참조)→등록 key/submit 분리 후2 PASS, 선택해제1건 최초1 PASS, build1 PASS를 재사용한다. 최신 단건→header 갱신/접힘 목록·층·필터 보존/abort·late 세대/계정전환 검사는 개발 근거이며 전체 재실행하지 않는다.

QA 명령: `UI04_WEB_ORIGIN=http://127.0.0.1:5175 node qa/scripts/ui04-browser.mjs 1`. 실제 frontend 소유 임시5175 PID30633/exec13416/cwdfrontend 인계 기준. 타 프로젝트5174/사용자5173·3100 접근0·설정/env/DB/backend기동0. 기존 CDP lifecycle/helper와 strict UI03 fixture를 재사용하고 합성 공간2개/짧은 안내로 좁혔다. 모든 API는 요청 전 대역, 외부/비API쓰기 차단, 실제 요청은 GET만 허용한다.

단건 완료·header enabled 뒤 명시 focus/current activeElement를 확인해 native Enter/Space를 보낸다. native select 키보드는 주장하지 않으며 층 선택은 표준 value/change 대역 setup이다. 관리/일반 행 내부 단일 region·순서·접근성 연결, 관리 수정/상태 폼 폐기·등록 위치, 일반 관리 작업0을 확인한다. 삭제 확정/상태쓰기/전체 refresh/auth/APG/기존 API·DB 회귀는 실행하지 않는다. 1440 Light/360 Dark 신규 최대2PNG는 현재 viewport/clip생략/captureBeyondViewport:false·실측 scroll/rect/overflow·비밀 DOM guard 후 촬영하며 이전 증거를 덮지 않는다.

## 회차·최신 판정

v1.0 당시 판정: **UI04-01~05 PASS · UI04-06 IntelliJ 사용자 수용 대기**. 최초1회 성공으로 종료했다. 이후 사용자 새 디자인 요청으로 v1.1 시각2차를 수행한 최신 결과는 위 절이며, 이 당시 기록은 보존한다. 이전 UI03/F20/DEV02/UI02/CSRF01/DEV03 상태는 바꾸지 않는다.

| 실제 실행 시각(UTC) | 명령 | 회차·결과 |
| --- | --- | --- |
| 2026-11-26T07:09:46.341Z | `UI04_WEB_ORIGIN=http://127.0.0.1:5175 node qa/scripts/ui04-browser.mjs 1` | 새 한묶음 최초1/최대3 · exit0/PASS · 성공 종료 |

준비 코드 [ui04-browser.mjs](../../scripts/ui04-browser.mjs), 실행 증거 [browser-1.json](browser-1.json). 알려진 Chrome/loopback sandbox 제약은 기존 성공한 require_escalated 권한 경로로 실행해 동일 환경 실패를 반복하지 않았다. API 요청은 GET만 합성 응답으로 전송 전 처리했고 미등록 API/외부/비API쓰기를 차단하는 fail-closed 구조를 유지했다. 실행 중 미등록/외부 차단 요청0·fixtureFault0·실 API 전송0·실 쓰기0이다.

| AC | 판정 | 추가 관측·재사용 근거 |
| --- | --- | --- |
| UI04-01 | PASS | 관리/일반 모두 li 첫 header 다음 region1개, controls/id·labelledby 연결, 다음 li보다 앞·목록 밖 별도 상세0 |
| UI04-02 | PASS | 관리 첫행 수정폼→다른행 전환 시 폐기, 상태폼→같은행 native Space 접힘 시 폐기·items2/선택층/status ALL 보존. 단건 abort·late 폐기/최신 header/계정세대는 개발 선택1건 PASS 재사용 |
| UI04-03 | PASS | native Enter·Space 직전 disabled false/현재 activeElement 일치/document focus/표시를 관측, expanded/고유연결·중첩 button0. 명시 focus를 준비했으며 조회 중 자동 초점 유지 자체를 검증한 것은 아님 |
| UI04-04 | PASS | 관리 수정/상태폼 및 수정·상태·삭제 진입 button 모두 해당 region 안, 등록폼은 목록 밖 뒤. 일반 region 관리 button0/생성폼0. 삭제 modal/최종삭제/상태쓰기·권한 API 자체 재검증0 |
| UI04-05 | PASS | 1440 Light 관리·360 Dark 일반 PNG2 실제 view_image 확인. 이름/정원/펼침표시·상세정보·다음 행 식별, 관리 내부 작업 식별. 대상 list 전체 viewport 내부/가로 overflow0·대상 겹침/잘림 관측0 |
| UI04-06 | 대기 | 사용자 IntelliJ에서 펼침·접힘/다른 행 전환/내부 작업 위치 수용 필요. agent의 합성 UI 검사를 사용자 수용으로 대체하지 않음 |

## 대표 이미지·실측

- [관리 1440 Light](../../artifacts/UI04/admin-inline-1440-light-1.png): viewport1440×1200, scroll(0,277), list rect(744.1875,457.8125)→(1383,1127.09375). header높이73.5px, 열린 첫행 정보·수정/운영중지/삭제와 다음 상담실 행이 모두 보인다.
- [일반 360 Dark](../../artifacts/UI04/public-inline-360-dark-1.png): viewport360×1200, scroll(0,398), list rect(41,595.140625)→(319,1141.421875). 첫행 긴 이름·정원1000명/유형·안내/다음행이 보이고 관리 작업은 없다.

두 원본은 clip을 생략하고 captureBeyondViewport:false로 현재 viewport를 저장했다. 촬영 blur/focus 강제해제0, 실제 이메일/비밀 DOM0·합성이메일 표시 마스킹·합성자료만 사용했다. 대표2조건 한정이며 모든 길이/화면폭·전체 접근성·전체 화면 무결점을 인증하지 않는다. 실제 strict DTO decoder를 거친 제품 UI 동작이지만 실제 backend/PG/실사용자 권한·Google 통합 PASS로 확대하지 않는다.

## 정리·미검증·예방

격리 Chrome 종료/profile 삭제 완료(browserAndProfileClosed:true). fixture는 QA 메모리 합성자료뿐으로 DB cleanup 해당 없음. frontend 소유5175 PID30633/exec13416 사용 종료를 owner와 root에 통보하고 정상 종료 인계를 요청했다. QA가 타 프로젝트5174/사용자5173·3100/9229를 조회·요청·조작하지 않았다. 제품 수정 요청/신규 패키지/타폴더 쓰기/Git/collector0이다.

최종 owner 인계 회수: PID30633의 현재 명령/cwd/frontend·5175 listener를 확인한 뒤 별도 SIGTERM으로 종료, exec13416 exit143·5175 listener 없음. [frontend 인계](../../../frontend/docs/ui04-space-inline-detail.md)에 최종 QA/종료 상태가 기록됐다. 이는 owner의 종료 관측을 인용한 것이며 QA의 추가 서비스 명령/재검사가 아니다.

새 화면 배치 검증에 필요한 비동기 목록·단건 완료/버튼 활성·명시 focus를 분리해 첫 실행 준비 오류를 피했다. 이전 full-document crop 문제를 반복하지 않도록 짧은 합성 상세와 viewport 안 list rect를 촬영 전에 확인해 재촬영0으로 마쳤다. 개발의 abort·latest header 검증과 기존 삭제/상태/refresh 통과는 그대로 재사용했다. 네이티브 select 키보드·실 backend/DB·삭제 확정/상태쓰기/전체 refresh·사용자 IntelliJ 수용은 이번 실행이 검증한 범위가 아니다.

원본 로컬 링크·블록·AC 구조 문서검사1회 PASS. 제품 검사 재실행은 아니다.
