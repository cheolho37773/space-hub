# UI12 시간표 칸 안내 검증

PLAN-045 v1.0 사용자 “승인 합니다.”, root 단일 담당 frontend/qa 예외 승인. 기준 feat/86-f25-single-reservation / F25 9ed20df + UI12 working diff. UI12는 새 사용자 요청이며 F25 실패 루프 재개가 아니다. F25 기존 API/DB·예약 묶음은 재실행하지 않는다.

실행 전: 기존 UI 동작/DTO, 운영/점유 구간·freeSlots 정책, F25 실제 Enter/Boolean/center hit helper를 읽기 대조했다. 문구는 날짜·30분 시간·예약가능 여부이며 ‘한국 시간’은 말풍선에 없다. backend/DB/환경·기존 프로세스 변경0.

## 누적 회차

UI12 단위0/3·typecheck0/3·build0/3·브라우저0/3. 성공 즉시 종료, 자동 retry0. F25 기존 회차는 별도 원본에 그대로 보존한다.

- 단위1회: UI12 판정·날짜경계·부분겹침·자정·viewport 위치6개 PASS. typecheck1회 PASS, build1회 PASS. 기존 Node patch 엔진 차이/번들 크기 경고만 유지, 설치0. 브라우저1회 전 CDP helper·빈칸hit/예약카드회피·Boolean·실API전송 차단과 사용자 Vite cwd/43122를 확인했다.

- browser1 FAIL: hover-statuses의 오른쪽 끝 빈칸 좌표가 scrollbar에 겹쳐 HOVER_NOT_EMPTY_CELL. 오류후 캡처는23시 끝 칸 위치, 예약 POST/실API/DB쓰기0. 다음회차는 scrollbar 폭을 제외한 좌표와 세부 stage를 기록한다. 코드 검토에서 undefined 강조 token을 accent-soft로 교체하고, 클릭 직전 fresh time 검사 및 키보드 auto-scroll 후 anchor 측정을 보강한다. helper 단위는 변경0으로 재사용, type/build2 및 browser2만 수행한다.

- typecheck2 PASS. 키보드 auto-scroll시pendingfocus를유지하고 실제focus element좌표를재측정하도록보완했다. 중복onScroll닫기는window capture로일원화했다. build2는루트에서pnpm --dir 호출해Corepack11.9.0/프로젝트10.34.9불일치로Vite미시작FAIL, 설정/설치변경0. 정확frontend workdir의기존pnpm으로build3 PASS. build범위기본3회상한도달·성공종료. 브라우저2는보완된UI/스크롤바안전좌표·키보드오프스크린·fresh클릭검사로실행한다.

- browser2 부분PASS: hover가용/운영외·부분예약·차단/날짜23:30·viewport clamp·API추가0, 이탈·scroll닫힘·focus aria-describedby·오프스크린keyboard, 날짜변경·지난시간, fresh클릭차단 PASS. 다크 색상/PNG까지 확인한 후 표밖focus의Esc에서WAIT_TIMEOUT. source는Esc가grid영역onKeyDown에만있어hover중focus가표밖이면못받는제품결함. 1차좌표준비오류와구분한다. 남은기본browser3회차는글로벌Esc와기존예약진입/모바일만확인하며이전PASS재사용. 단위helper변경0, source수정후type3/build추가1(누적4)제안으로build초과승인대기.

- §7 사용자 “승인 합니다.”: global Esc 최소 수정과 build추가1(누적4) 승인. type3/browser3은기본한도내남은각1회, browser2의기존PASS/라이트·다크캡처는재사용하고전역Esc/예약진입·모바일만확인한다. 코드등록/해제·preventDefault/stopPropagation 미사용을읽기확인했다.

## 최종 결과

- typecheck3 PASS, 승인된build4 PASS. helper 변경0으로 단위6개1회PASS 재사용. 기존 엔진 patch·번들 크기 경고 유지, 설치/환경변경0.
- browser3 PASS: browser2의상태/날짜/viewport/focus/scroll/fresh-click 검증재사용, 표밖focus에서전역Esc닫힘·기존Enter예약팝업·390모바일예약진입PASS. 실제POST/API전송/DB쓰기0, 자동retry0.
- 라이트/다크1440 PNG는browser2의스타일검증근거를재사용하고root가직접검토했다. 마지막수정은keydown등록/해제뿐이며시각스타일은변경하지않았다.
- 사용자Vite/기존backend·DB프로세스는변경하지않고소유Chrome프로세스만종료했다. F25 API/DB검증묶음재실행0.

원본: [browser1](browser-1.json), [browser2](browser-2.json), [browser3](browser-3.json). 전체 PASS는2/3회차합집합이며1회차준비오류와2회차Esc제품결함을숨기지않는다. 기본/추가승인회차를초기화하지않고종료했다.

[수동 확인 안내](../../../docs/ui12-intellij-check.md). 사용자 수용·원격 전송은 별도 대기다.
