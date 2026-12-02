# PLAN-036 — F22 층별 운영 시간·휴무 예외

v1.1 · 2026-12-02 · 구현 완료 / push 승인 대기. 사용자 지적: “공간별 예외는 있는데 층별 예외가 없습니다.”

## 목표와 정책 제안

기존 F22 계약과 DB는 BUILDING/SPACE만 지원한다. UI07 탭 통합의 범위에는 층 정책 추가가 없었다. 이번 계획은 같은 관리 탭에 건물 기본 설정/층별 예외/공간별 예외를 제공하며 서버·DB까지 층 단위를 확장하는 별도 변경이다. 아래 정책은 승인 전 제안이며 사용자 확정으로 표시하지 않는다.

- 기본 상속은 건물 → 층 → 공간이다. 층/공간은 처음에는 INHERIT이며 상위 표를 복제하지 않는다.
- 층 자체 주간표는 건물 표와 교집합, 공간 자체 표는 건물·층의 실제 적용 표와 교집합으로 제한한다. 하위 예외로 상위 제한을 확대하지 않는다.
- 건물 휴무는 전체 층·공간, 층 휴무는 해당 층 모든 공간, 공간 휴무는 해당 공간에 적용한다. 어느 상위에서든 휴무면 하위에서 열 수 없다. 해제는 해당 출처의 관리 대상에서만 한다.
- 기존 층은 건물 설정을 따르도록 해 기존 데이터의 실제 운영 결과를 보존한다. 기존 공간의 INHERIT는 층의 실제 적용 표를 따르고 WEEKLY 표는 보존한다. 다른 층에 영향이 없어야 한다.
- Asia/Seoul·기존 날짜/구간·수동 휴무·최소 이력·버전·인증/CSRF 기준은 유지한다. 공휴일 자동 연동·실제 예약 생성·새 인증 정책은 제외한다.

## API·DB·구현 설계

공통 계약을 먼저 개정하고 backend → frontend → QA 순서로 직렬 처리한다.

- 대상 경로 `buildings/:buildingId/floors/:floorId`에도 기존 operating-policy/closures/operating-availability GET·PUT·DELETE 구성을 제공한다. 기존 부모관계 및 ACTIVE 공개 기준·관리자/MFA·Origin/CSRF를 재사용한다.
- scope에 FLOOR 추가. 공간 정책 DTO에는 층의 mode/windows/version을 나타내는 floorPolicy를 추가하고 buildingPolicy를 보존한다. 층 응답은 건물 제약과 자기 표를 구분한다. availability에는 필요한 층 버전을 포함한다. 변경 계약과 클라이언트의 엄격한 파서를 함께 갱신한다.
- OperatingPolicy에 nullable unique floorId FK/Cascade를 추가하고 대상 FK 셋 중 정확히 하나만 존재하도록 DB 제약을 확장한다. Floor에 기존 Building/Space와 같은 operatingRevision을 추가한다. 종속 운영 표/휴무/이력은 기존 정책 관계를 재사용한다.
- 기존 SQL 대상 제약·트리거·resource version·삭제 manifest/count·층/건물 cascade를 점검해 층 정책을 포함한다. 신규 층 정책은 lazy INHERIT/version0이며 기존 building/space 행을 재작성하지 않는다.
- 건물→층→공간의 일관된 잠금 순서로 정책 읽기/변경/삭제 충돌을 방지한다. 상위 버전은 상위 정책 변경으로 판단하고 모든 공간에 복제 변경하지 않는다. availability는 같은 일관된 snapshot에서 세 단계 정책을 읽는다.
- 기본 정보 탭의 `운영 시간·휴무 관리` 버튼을 제거한다. 건물 운영 설정 진입은 상단 전용 탭으로 통일한다. 공간 상세의 해당 공간 바로가기는 유지한다.
- UI의 단일 관리 탭에 층별 예외를 추가한다. 층/공간 선택의 페이지네이션과 직접 진입을 유지한다. 공간에는 “층 설정 따름”과 건물/층 제한을 구분해 표시한다. 월별 휴무 목록은 건물/층/공간 출처를 구분하고 직접 등록한 휴무만 해제한다. 대상 변경 시 이전 요청/초안을 폐기한다.

## 담당·작업 순서·도구

예상 20~30개 파일(기존 backend 운영정책/저장/서비스/컨트롤러/삭제·Prisma schema/신규 migration·관련 테스트, frontend 운영 모델/편집기/통합 탭/테스트, qa 시나리오/보고, 공통 계약/기획/확인/사용량 문서). DB·계약 전반 변경이라 병렬 분할하지 않는다. 토큰 절약을 위해 root 단일 조율·직접 구현을 제안하며 이번 작업의 backend/frontend/qa 폴더 수정 예외를 함께 요청한다. 서브에이전트 미호출.

승인 후 UI07 변경만 로컬 커밋으로 보존하고 이슈·의존 작업 브랜치를 원래 프로젝트 경로에서 생성한다. dev+F22/UI05/UI06/UI07 의존성을 명시하고 무관한 사용자 도구 파일을 제외한다. 새 worktree/복제/설치/환경 변경은 없다. push는 별도 승인이다.

1. 계약·영향 SQL/테스트 명령 확인, 승인/사용량 경계 기록.
2. backend schema·migration·정책 계산·API·삭제 처리·단위 검증.
3. 공용 DB 상태/대상 확인 후 기존 Prisma config의 generate 및 migrate deploy/status 경로로만 적용. shadow/별도 DB/schema 생성 금지. 기존 합성 fixture 도구의 층 확장을 재사용하고 해당 실행 소유 데이터만 정리한다.
4. frontend 파서·계산·상속/출처·관리 탭 연결, 타입/빌드·선별 검증.
5. 실제 DB/API 최소 통합 검증과 격리 브라우저 검증, 문서/사용량·수동 확인 안내.

## 검증·완료 기준

`qa/reports/F22-FLOOR/runs.md`에 범위별 최초 실패 포함 최대3회, retry0·통과 후 종료·4회부터 별도 승인을 기록한다. 기존 통과한 UI07 기능 전체나 무관한 기능은 반복하지 않는다.

- 기본 상속·층 WEEKLY·공간 WEEKLY 3중 교집합·층 휴무의 해당 층 전파·다른 층 격리·상위 휴무 재개방 불가·소유 휴무만 해제·자정/윤일/24:00.
- DTO/부모관계·일반회원 비활성404·MFA/Origin/CSRF·버전 충돌/no-op·동시 상위 수정/휴무·층/건물 삭제 cascade와 기존 resource version 정합.
- 공용 PostgreSQL 한 개에 적용 전후 migration 상태·기존 정책 보존·합성 fixture 정리 잔여0을 확인한다. 전체 초기화/사용자 데이터 덮어쓰기 금지.
- frontend/backend 실제 package.json의 타입/빌드와 관련 단위 테스트 각1회부터 시작한다. 실제 API 검증은 fixture 준비→검증→정리를 기존 wrapper로 묶어 proof 대기 만료를 방지한다.
- 브라우저는 기존 도구/확인된 Vite를 재사용하고 실제 API는 전송 전 대역 처리한다. 기본정보 관리 버튼 부재·관리 대상3종 선택·층 상속/출처·다른 층 전환·회원 읽기 전용·1440/360 대표 화면을 확인한다. 실제 서버 검증과 대역 화면 검증은 분리 보고한다.

## 실행·위험·복구·승인 요청

기존 경로·IntelliJ backend/start:dev API43121, frontend/dev 웹43122, Docker 공용DB15432를 유지한다. migration 전 사용자가 실행 중인 backend 중지가 필요하면 그 시점에 요청하고 사용자 프로세스를 임의 종료하지 않는다. 적용 후 backend 재실행·웹 새로고침으로 건물 관리→운영 시간·휴무→층별 예외에서 확인하는 안내를 제공한다.

주요 위험은 상속 계산 누락·층간 영향·기존 SQL 제약/삭제 집계 누락이다. 기존 층 INHERIT로 기본 동작을 보존하고 DB/API 계약을 먼저 정합화한다. 실패 시 임의 reset/과거 migration 수정/신규 층 정책 삭제 없이 중지하고 원인을 보고한다. 적용 후 복구는 데이터 보존을 확인한 전진 migration을 우선하며 파괴적 복구는 별도 승인이다. 비밀·개인정보 신규 수집/로그/외부 전송·비용 없음. 실제 계정 정보는 읽거나 기록하지 않는다.

**승인 요청: PLAN-036 v1.1 전체** — 3단계 상속/상위 제한·휴무 우선 정책, API·DB migration, root 역할 예외, UI07 로컬 보존과 의존 분기, 정해진 검증. 현재는 계획 문서만 작성했으며 구현·DB 변경·Git 전송은 시작하지 않았다.

## 변경 기록

v1.1: 사용자 “추가로 기본정보탭에 운영 시간 휴무 관리 버튼도 없애주세요.”를 반영해 해당 버튼 제거와 확인 기준을 추가했다. 층 예외 상세 계획은 아직 승인 대기이며 소스 변경은 시작하지 않았다.

승인 기록: 사용자 “네”(2026-12-02), v1.1 전체·root backend/frontend/qa 예외 승인. UI07 aab76c9 로컬 보존, 이슈 #58, feat/58-floor-operating-exceptions. DB 변경은 사용자 backend 중지 확인 후 적용한다. push 미승인.

## 구현·검증 완료 기록

건물/층/공간 관리 대상3종을 제공하고 기본 정보 관리 버튼을 제거했다. 층 주간표·휴무·하위 공간 상속·3중 교집합·출처별 목록·자기 휴무만 해제를 서버와 화면에 연결했다. Floor 운영 revision·대상 FK XOR·정책 불변성·삭제 manifest/cascade도 확장했다. 기존 층은 lazy INHERIT로 보존하며 계정/env/설치 변경은 없다.

사용자 backend 중지 확인 후 migration 20261202020000_f22_floor_operating을 공용 DB에 적용했다. 기존 데이터/정책/층 버전 보존 PASS, 전체19개 적용/pending0. backend 단위15건·frontend15건 PASS, 실제 API43+독립 동시성4건 PASS, SQLSTATE6개 및 version/cascade/rollback PASS, 새 브라우저1회 PASS. 모든 합성 데이터 정리 완료. 이미지2개 직접 확인. [QA 회차 원본](../../qa/reports/F22-FLOOR/runs.md).

생성물/실제 DB 전용 검증 스크립트/보고서/기획 갱신을 포함해 파일 수는 예상보다 늘었으나 동일 승인 범위이며 DB·API 전반 변경을 단일 담당으로 직렬 처리했다. 기존 UI07 aab76c9와 앞선 미전송 커밋을 보존했고 이번 변경은 로컬 작업 트리에 있다. 사용자 도구 파일 제외. push/PR/병합은 실행하지 않았다.

검증용으로 직접 띄운 frontend와 API fixture는 종료했다. 사용자는 기존 IntelliJ backend/start:dev와 frontend/dev를 실행하면 된다. [수동 확인](../f22-floor-intellij-check.md), [실제 사용량](../usage/F22-floor-token-usage.md). 자동검증과 실제 사용자 수용은 구분하며 수용은 대기다.

## 2026-12-02 일괄 GitHub 반영 승인

사용자 “그 전에 이전 작업들을 모두 푸쉬, PR, 머지 해줘.”로 F22·UI05·UI06·UI07·층별 예외 완료 범위의 push/PR/dev 병합을 명시 승인했다. 대상 origin=cheolho37773/space-hub, feat/58-floor-operating-exceptions → dev. 기존 커밋54d5d96/ce6330f/d3ad3ac/aab76c9 및 층별 예외 완료 변경을 포함한다. 미승인 PLAN-037과 사용자 로컬 도구/비밀/캐시/스크린샷은 제외한다. 실제 원격 결과는 로컬 비추적 .cache/delivery/operating-hours-2026-12-02.json 완료 기록과 GitHub PR 상태로 확인한다.
