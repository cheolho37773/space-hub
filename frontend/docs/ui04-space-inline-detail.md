# UI04 공간 행 내부 상세 인계

2026-11-26 PLAN-028 v1.0 사용자 “승인 합니다.” 전체 승인 인계를 기준으로 구현했다. 기존 frontend 담당/thread·GPT-6.1 Sol medium·frontend/** 소유 범위를 유지했다. [계획](../../docs/plans/PLAN-028-UI04-space-inline-detail.md), [독립 QA 원본](../../qa/reports/UI04/runs.md)을 기준으로 사용자 수용은 별도로 판정한다.

## 변경·보호

- `src/features/buildings/SpacePages.tsx`: 공통 SpaceScope의 관리/일반 목록 각 li 안에 header와 선택 상세를 배치했다. 기존 목록 뒤 상세는 제거했다. 같은 행 재클릭은 접힘, 다른 행은 단건 조회 후 전환한다. SpaceInformation·관리 수정/상태/삭제 버튼·수정/상태 폼·기존 DeletionDialog는 해당 region 안이다. 등록 폼은 기존 목록 뒤 흐름을 유지한다. 행 전환/접힘 시 폼을 폐기하고 선택 id/version·auth 변경 시 로컬 작업 상태를 초기화한다.
- `src/features/buildings/spaces.ts`: `deselect()`는 선택 단건 요청을 abort/generation 폐기하고 selected/busy만 해제한다. items/floor/status/cursor·기존 실패 메시지/blocked는 유지한다. 읽기 허용 상태에서만 수행하며 조회 외 busy 작업은 취소하지 않는다. select 성공 시 같은 목록 행도 최신 단건으로 교체해 header와 상세를 맞춘다. 기존 strict DTO/404·actor/권한·쓰기 보호는 유지했다.
- `src/app/styles.css`: 기존 광범위 `.space-list .button`을 header 전용 `.space-accordion-trigger`로 좁혀 내부 작업 버튼에 목록 header 스타일이 번지지 않게 했다. header 44px/가로폭·긴 텍스트 줄바꿈/펼침 표시/선택 테마와 region 간격을 적용했다. 다른 건물·층 구성은 변경하지 않았다.
- `tests/f20-spaces-deletion.test.ts`: 새 controller 선택 해제 경계 1건만 추가했다. 표시 복제 테스트는 추가하지 않았고 기존 SSR 검사는 이 SpaceScope를 직접 렌더하지 않아 기대 변경/실행이 불필요했다.

API/DB·MFA/auth/CSRF·삭제 modal trap·proxy/env·사용자 프로세스·설치/Git 변경0이다. 이전 UI03/F20/DEV02/DEV03/staged 작업은 유지한다.

## 실제 검사·회차

cwd `/Users/jason/sourceCode/space-hub/frontend`. 실제 package scripts와 파일을 확인했다. UI04 새 변경 범위이며 기존 UI03 실패 회차를 초기화한 것이 아니다.

| 명령 | 회차·결과 |
| --- | --- |
| `pnpm typecheck` | 1 FAIL: 생성 폼의 잔존 edit key 삼항이 `!form.space`에서 never.id/version 참조. 등록 key를 create로 고정하고 생성 submit을 분리한 최소 수정 후 2 PASS |
| `node --disable-warning=ExperimentalWarning --test --test-concurrency=1 --test-name-pattern='UI04 선택 해제' tests/f20-spaces-deletion.test.ts` | 1회/1건 PASS |
| `pnpm build` | 1 PASS,136 modules/JS551.48kB(gzip146.69)/CSS70.67kB. 기존500kB chunk 권고 경고 유지 |

선택 검사는 최신 단건→header 갱신, 접힘 후 목록/층/필터 참조 유지, 진행 중 단건 abort와 늦은 응답 폐기, 계정 변경 후 이전 단건/목록 폐기를 확인했다. 이전 전체 F20/UI03/auth/API/bulk/dialog/DB suite는 반복하지 않았다. source는 위 결과로 동결했다.

## 실제 DOM·QA 준비

관리 `/admin/buildings`, 일반 `/buildings`의 공간 탭에서 층을 선택하고 목록·단건 완료/busy false를 기다린다. 기존 strict Building/Floor/Space DTO·대역 경로는 동일하다. header는 조회 중 disabled이므로 native Enter/Space 검사 직전에 다시 enabled/focus/activeElement를 확인한다.

- `ul.space-list[aria-label="공간 목록"] > li.space-accordion-item`.
- 각 li의 첫 `button.space-accordion-trigger`는 `aria-expanded`, `aria-controls="<useId>-detail-<spaceId>"`, `id="<useId>-header-<spaceId>"`다. 이름/유형·정원/장식 +/-를 표시하고 중첩 작업 버튼은 없다.
- 선택 행은 header 바로 다음 `section.space-detail-card[role="region"]` 하나다. controls와 id가 같고 aria-labelledby는 header id다. 다음 li보다 앞에 상세/폼이 있다. 닫힌 행에는 region이 없다.
- 관리 버튼 ‘공간 정보 수정’, ‘공간 운영 중지 준비’/‘공간 재활성화 준비’, ‘공간 삭제’는 region 내부다. 일반에는 관리 작업이 없다. 수정 form은 region 안, 등록 form은 목록 뒤다. 기존 필드명/작업 문구/확인 흐름은 유지했다.
- 같은 행 재선택·다른 행 선택 때 기존 editor/state/deletion을 폐기한다. 층/부모/계정 변경·새로고침의 기존 선택 폐기 정책은 유지한다.

서비스는 빈5175 listener 조회(exit1) 회수·판정 다음 별도 호출로 `pnpm dev:qa --port 5175 --strictPort > .cache/ui04/vite.log 2>&1`를 실행했다. `http://127.0.0.1:5175/`, **PID30633/exec13416**, cwd frontend/Vite --mode qa --port5175 --strictPort, ready69ms다. SPA 준비 GET `/admin/buildings` 1회 HTTP200/root·Vite 마커 true, API 요청0. 타 프로젝트5174·사용자5173/3100/9229는 접촉/조작하지 않았다. 설정/env를 바꾸지 않은 임시 CLI 포트다. QA 사용 종료 뒤 frontend owner가 이 서버만 정리한다.

독립 QA는 새 상호작용/시각 scope 1회·최대2PNG를 합성 API 대역으로 확인한다. 실DB/API 쓰기·실계정·삭제 확정·상태 쓰기·통합 refresh 전체 재검증은 하지 않는다. 실제 브라우저/모바일/native 키보드와 IntelliJ 사용자 수용은 아직 미검증이며 PASS로 표시하지 않는다.

## 독립 QA·서비스 마감

[독립 QA 원본](../../qa/reports/UI04/runs.md)의 UI04 최초1회 PASS·대표 PNG2 직접 시각 검토 완료를 인계받았다. 모든 격리 Chrome/profile/대역 요청 정리와 웹 사용 종료를 확인했다. 실제 API/DB/쓰기0이며 이전 scope 전체를 반복하지 않았다. IntelliJ 사용자 수용은 별도로 대기한다.

PID30633의 현재 Viteqa5175 명령/frontend cwd/127.0.0.1:5175 listener 일치를 별도 읽기 조회로 확인한 뒤 다음 호출에서 해당 PID만 SIGTERM으로 정상 종료했다. exec13416 exit143·5175 listener 없음(lsof 출력0/exit1)을 확인했다. 사용자 프로세스·타 프로젝트5174·API/DB·설정/Git 조작0, 추가 코드·타입·빌드·HTTP·검사 실행0이다.

## v1.1 연결형 카드 디자인

2026-11-26 PLAN-028 v1.1 사용자 “승인 합니다.” 승인 인계로 국소 표시만 조정했다. 사용자가 제시한 층 참고 이미지를 실제 확인하고 기존 층 CSS의 border1/radius10·header padding14/gap12·본문 padding18(모바일14)/구분선/surface 값을 대조했다.

변경은 `SpacePages.tsx`, `styles.css`, 기존 `f20-spaces-deletion.test.ts`의 평문 기대1곳 및 이 문서다. li.space-accordion-item에 단일 외곽 테두리·10px 모서리/overflow hidden을 두고 header와 본문 사이 margin8/중복 border/radius를 제거했다. header 왼쪽 `.space-accordion-summary`는 이름/유형·정원, 오른쪽 `.space-accordion-status`는 관리 DTO에만 있는 상태이며 마지막 +/-는 그대로다. 일반 화면에 상태를 추가하지 않았다. 선택/hover header는 accent-soft, 본문은 surface/border-top으로 연결한다.

본문 SpaceInformation은 큰 중복 이름 제목을 제거하고 `dl.building-fields` 안 유형/정원/관리 운영 상태/설비/이용 안내의 dt/dd 행으로 구성한다. 기존112px label·모바일 행 반응형/구분선·평문 안내/빈 값은 유지한다. 관리의 수정·상태·삭제 버튼은 같은 `.review-actions` 하단 행에서 flex-wrap하며 기존 disabled/handler/dialog/폼은 유지한다. 새 CSS는 accordion header/본문을 좁게 지정해 등록/수정 `.space-form` 스타일에 확산하지 않는다. controller/API/인증/DB/env/층 UI/새 패키지 변경0이다.

| 실제 명령(cwd frontend) | UI04 누적 결과 |
| --- | --- |
| `pnpm typecheck` | 3차 PASS |
| `pnpm build` | 2차 PASS,136 modules/JS551.60kB(gzip146.70)/CSS71.07kB,기존500kB chunk 권고 유지 |

순수 표시 복제 테스트 신설0/기존 controller 선택검사·전체 suite 재실행0이다. 중복 이름 제목이 없어져 기존 SpaceInformation SSR의 escape 기대를 name의 img 문자열에서 기존 guide의 script 문자열로 최소 교체했으며 이 SSR은 이번에 실행하지 않았다. 이전 선택 취소1PASS 근거를 재사용한다. 최종 source는 위 타입/빌드 결과로 동결했다.

임시5175 listener 없음(exit1)을 별도 회수·판정한 다음 `pnpm dev:qa --port 5175 --strictPort > .cache/ui04/vite-v11.log 2>&1`로 준비했다. `http://127.0.0.1:5175/`, **PID44219/exec40822**, cwd frontend/Viteqa CLI5175, ready75ms다. 준비 SPA GET `/admin/buildings` 1회 HTTP200/root·Vite 마커 true, API 요청0. 타 프로젝트5174·사용자5173/3100은 접촉/조작하지 않았다. 기존 설정/env 변경 없이 이번 QA 후 본인 서버만 종료한다.

QA는 기존 UI04 누적2차로 관리1440 Light/일반360 Dark의 새 대표 PNG 최대2장과 연결형 카드·상태/일반 비노출·정보행·하단 작업행/44px·긴 문구 줄바꿈을 확인한다. 기존 상호작용/nativekeys/쓰기·API/DB를 반복하지 않는다. 해당 시각 결과와 IntelliJ 사용자 수용은 현재 대기이며 미실행을 PASS로 표시하지 않는다.

v1.1 [독립 QA 원본](../../qa/reports/UI04/runs.md)의 시각 누적2차 PASS·신규 PNG2 직접 검토 완료를 인계받았다. 연결 테두리/gap0·정보행/평문·가로 작업행과 모바일 줄바꿈·일반 상태/관리 동작 비노출·overflow0을 확인했으며 기존 기능 검사는 반복하지 않았다. 격리 Chrome/profile/요청 정리 및 웹 사용 종료 후 PID44219의 현재 명령/frontend cwd/5175 listener 일치를 별도 읽기 조회로 판정했다. 다음 호출에서 해당 PID만 SIGTERM 종료했고 exec40822 exit143·5175 listener 없음(lsof 출력0/exit1)을 확인했다. 타 프로젝트5174·사용자5173/3100·API/DB/Git는 접촉하지 않았으며 추가 소스·타입·빌드·HTTP·검사 실행0이다. IntelliJ 사용자 수용은 별도 대기다.
