# PLAN-026 — UI03 건물·층·공간 화면과 운영 상태 전파

버전 **v1.0** · 작성일 **2026-11-26 KST** · 작성자 orchestrator · 상태 **IN_PROGRESS**

승인 기록: 직전 PLAN-026 v1.0 UI03 전체 승인 요청에 2026-11-26 사용자 **“승인 합니다.”**를 수신했다. 이 버전의 전체 범위로 backend→frontend→QA 직렬 수행한다. F20/DEV02 및 사용자 staged/미커밋 변경을 보존하며 Git stage/commit/push는 하지 않는다. 아래 승인 전 표현은 작성 당시 이력이다.

## 1. 목표·근거·현재 상태

사용자의 화면 개선7항목과 후속 운영 정책을 하나의 변경으로 설계한다. F20/DEV02 구현·자동/시각 QA는 완료됐고 사용자가 화면 확인 후 개선 의견을 제시했다. 기존 전체 수동 수용의 누락 항목을 이 새 기능 완료로 임의 마감하지 않는다. 현재는 문서 작성·코드 조회·기존 backend 담당자의 **읽기 전용 설계 검토만** 수행했으며 소스/테스트·DB/설정·서비스 변경/실행은 하지 않았다.

확정 요구는 [D-80~82](../08-decisions-and-open-questions.md)의 하위 실제 중지·일반 미노출·상위만 활성화/하위 개별·별도 일괄이다. [화면 기획](../03-screen-and-ux.md), [요구사항](../02-functional-requirements.md), [데이터](../05-domain-and-data.md), [기존 F20 계약](../contracts/F20-spaces-and-deletion-api.md)을 기준으로 한다. [계획](../../workflows/plan-feature.md) → 승인 → [구현](../../workflows/implement-feature.md)·[QA](../../workflows/qa-feature.md)·[자기 개선](../../workflows/self-improvement.md)을 적용한다.

현재 관리 상세는6탭, 층 행에 수정/삭제 버튼, 공간 패널에 층/공간 새로고침이 각각 있다. Floor.status/단건 조회·층 상태 전이·직접 Space 삭제·일괄 활성화는 없다. 기존 건물 중지는 하위 이용만 차단하고 실제 하위 상태는 유지하므로 새 정책을 위해 backend/DB도 변경해야 한다.

## 2. 포함 범위와 정책

| 항목 | 확정/승인 요청안 |
| --- | --- |
| 관리 건물 탭 | 사용자 요구: 기본 정보/층/공간/변경 이력4개. 위치 안내와 운영 상태를 기본 정보로 통합 |
| 기본 정보 구성 | 승인 요청안: 건물 정보·위치 안내·운영 관리·삭제를 분리된 카드/섹션으로 표시. 기존 수정/상태 사유/삭제 경고 유지 |
| 층 상세 | 사용자 요구: 층 헤더는 선택만, 바로 아래 펼친 상세에 수정·중지/활성화·삭제. 한 번에1개만 열고 다른 층 선택 시 이전 폼/preview 폐기 |
| 단일 새로고침 | 사용자 요구: 일반/관리 공간 탭의 공통 버튼1개로 층·선택한 공간 목록 갱신. 유효한 층 선택은 유지 |
| 공간 삭제 | 사용자 요구: 관리 공간 상세에 삭제. 승인 요청안은 기존 영향 조회·경고/취소·최종 확인·종속 데이터 cascade를 SPACE에도 동일 적용 |
| 중지 전파 | D-80 확정: 건물 중지→하위 층/공간 모두 INACTIVE, 층 중지→하위 공간 모두 INACTIVE. 이미 중지인 하위는 no-op |
| 일반 회원 조회 | D-81 확정: 중지 건물/층/공간 및 해당 하위는 목록/상세/API에서 미노출 |
| 기본 활성화 | D-82 확정: 건물/층의 활성화는 해당 대상만 ACTIVE. 하위 상태를 자동으로 바꾸거나 과거 상태를 복원하지 않음 |
| 일괄 활성화 | D-82의 별도 기능. **승인 요청안은 전체 하위 범위**: ACTIVE 건물의 모든 층·공간, ACTIVE 층의 모든 공간. 기존 개별 중지 대상도 포함. 별도 사유/영향 확인 뒤 명시 실행 |
| 상태 사유 | 기존 건물/공간 정책 유지, 층/일괄도 필수1~500자 제안. 생성 ACTIVE, 같은 목표 상태의 직접 명령은409 |

일괄의 임의 subset/체크박스 선택·부분 성공·자동 스케줄은 이번에 제공하지 않는다. 일부만 활성화하려면 개별 동작을 사용한다. 상위가 INACTIVE인 동안 하위 개별/일괄 활성화는 막고 상위를 먼저 활성화한다. 건물·층·공간 **삭제**는 기존 정책대로 상위 상태와 관계없이 관리 권한·경고/확정으로 가능하다.

운영 중지는 데이터 보존이며 기존 예약을 자동 삭제/취소하지 않는다. 새 예약 차단은 F25에 연결한다. 사진/운영시간/예약·Slack·보존 자동화, 새 역할·회원 정보·이메일 변경·문의 창구·실계정 정리는 제외한다. UI02 테마/상단 계정·DEV02 API3100/웹5173/QA3001·5174/DB·debug 포트는 변경하지 않는다.

## 3. DB·기존 데이터·이력

- Floor.status ACTIVE/INACTIVE·CHECK와 상태 인덱스를 추가한다. protect_floor에 상태의 실제 변경을 포함해 version+1·updatedAt을 갱신한다. 이름/정렬 수정·소속 불변·unique는 유지한다.
- FloorEvent.action을VARCHAR16/상태 전이·사유500자로 확장한다. 실제 변경된 층/공간마다 version+1/Event1, 이미 같은 상태는0이다. 상위 자체가 변경될 때만 그 상위 버전을 증가시킨다. 건물 일괄 활성화는 건물 version을 변경하지 않는다.
- 전파/일괄 이력은 실제 요청 운영자를 actor로 기록하고 동일 operationId/원인으로 묶는다. 이름/안내/설비·회원 개인정보 snapshot을 복제하지 않는다. 공통 사유와 원인 추적은 필요한 최소 메타데이터로 남긴다.
- **기존 데이터 정합화가 필요**하다. 현재 허용돼 있던 INACTIVE 건물 아래의 ACTIVE 공간을 새 정책에 맞춰 INACTIVE로 바꾼다. 새 Floor.status는 부모에서 초기 파생한다. 실제 대상 건수는 아직 조회하지 않았으며0이라고 가정하지 않는다.
- Floor의 새 속성 초기화는 기존 이름/정렬/ID/version/시각을 보존하고 INITIALIZED 시스템 이력에 초기 상태/근거를 남긴다. 실제 바뀌는 legacy Space만 version+1·시스템 상태 이력1을 추가한다. 사용자 CREATED 이력 재작성·가짜 운영자/로그인 계정 생성은 하지 않는다.
- Floor/SpaceEvent에 국소적인 source(USER 기본/SYSTEM_MIGRATION)·migrationKey와 nullable actor를 도입한다. USER는 actor필수, SYSTEM_MIGRATION은 actorNULL·고정 migration 근거 필수다. 기존 이력 값은 보존한다. runtime INSERT를 허용 컬럼 목록으로 제한해 source/migrationKey의 시스템 값을 위조하지 못하게 하고 Prisma 쓰기가 DB default를 사용함을 실제 SQL/권한으로 확인한다. 다른 auth/MFA 감사 모델은 개편하지 않는다.
- 기존 데이터 정합화 후 deferrable 상태 불변식을 적용한다: Floor.ACTIVE는 Building.ACTIVE를, Space.ACTIVE는 두 부모 ACTIVE를 요구한다. 서비스는 전파·이력을 원자 처리하고 DB는 불일치 commit을 거절한다. 중간 상태는 transaction 밖에 노출하지 않는다.

추가 Prisma migration만 사용한다. test에서 legacy 활성/중지 조합·권한·시스템 이력·보존을 먼저 확인한 뒤 dev에 적용한다. dev에서는 승인된 상태 정합화만 수행하고 실제 건물/층/공간 삭제·실계정 편집·새 seed는 없다. 기존 migration 수정/reset/db push 금지다. 정합화 전후의 허용 diff/건수·원자성을 명시하고 관련 없는 이름/관계/버전·회원/인증 데이터는 보존한다.

## 4. 서버·API 설계

승인 후 root가 `docs/contracts/UI03-resources-api.md`로 정확한 DTO/오류를 고정한다. 기존 F18/F19/F20 경로/JSON은 필요한 확장만 한다. 데이터·권한·Origin/CSRF·fresh/RECENT/DEV_SESSION·복구/F11 제한은 서버가 검증한다.

### 층 상세·상태·공통 조회

일반/관리 `GET /api[/admin]/buildings/:buildingId/floors/:floorId`를 추가한다. 일반은 기존 안전 Floor DTO, 관리는 status/version/times를 포함한 ManagedFloor다. 일반 목록/단건은 ACTIVE 건물+ACTIVE 층만 반환한다. Space 일반 목록/단건도 Building/Floor/Space가 모두 ACTIVE인 경우만 반환하고 비활성/없는 대상은 같은404다.

관리 `POST .../floors/:floorId/deactivate`와 `/reactivate`는 `{expectedVersion,reason}`→`{floor}`다. 건물 상태 응답 `{building}`과 기존 공간 응답은 유지한다. 직접 중지/활성화에서 stale 검사를 먼저 하고 같은 목표 상태 명령은409다. 새 FLOOR_STATE_CONFLICT·기존 건물/공간/버전/권한 오류를 정확히 계약에 명시한다.

User→MFA→정렬 Session→Building→정렬 Floor→정렬 Space 잠금 순서를 사용한다. 건물 중지는 해당 층/공간 전부, 층 중지는 해당 공간 전부를 같은 transaction에서 중지한다. 부모/UNIQUE 대기 뒤와 commit 전 현재 actor/기한을 재검사한다. 자식 생성·수정·활성화와 전파/삭제/일괄이 같은 부모 잠금 규약을 따라야 한다.

### 별도 하위 일괄 활성화

관리 건물/층 경로의 `POST .../:id/descendants/activation-preview`와 `POST .../:id/descendants/activate`를 제안한다(층은 buildingId/floorId 관계 포함). preview `{reason}`는 전체 하위의 변경 예정/이미 ACTIVE 건수를 반환하고, confirm `{confirmationToken,reason}`는 `{affected:{floors,spaces}}`를 반환한다. 두 단계는 fresh MFA·Origin/CSRF와 기존 공유 요청 예산을 따른다.

대상 범위는 ALL_DESCENDANTS로 고정한다. 건물은 모든 하위 Floor+Space, 층은 모든 하위 Space다. 현재 부모는ACTIVE여야 한다. 이미 ACTIVE는 바꾸지 않고 대상0은0건/no-op 안내한다. 미리보기에는 **개별 중지했던 대상도 일괄 해제된다**고 명시한다. 삭제와 HMAC purpose/action scope를 분리해 actor/세션·부모·정확한 하위 ID/status/version/이력·정규화 사유·5분 만료를 토큰에 묶는다. 같은 건수 교체도 검출하고 잠금 후 snapshot을 다시 검사한다. stale/만료는409 재확인, 변조/타 action은400이다. 토큰은 메모리만 사용하고 자동 재전송·부분 성공은 없다.

### 직접 공간 삭제

관리 Space의 `GET .../spaces/:spaceId/deletion-preview`, `DELETE .../spaces/:spaceId`를 추가한다. 기존 DeletionDialog/서버 정책의 kind에SPACE를 추가하며 target4/impact8 구조는 유지한다. SPACE는buildings0/floors0/spaces1, 해당 SpaceEvent/SpaceAmenity만 대상이다. 부모 건물/층·다른 공간·회원/공통 설비는 보존한다. runtime Space DELETE만 허용하고 Event 직접 임의 삭제는 계속 금지한다.

fresh/Origin/CSRF·5분 정확 snapshot/부모 관계·경고/취소/최종 DELETE204·재사용404·원자성은 기존 방식이다. Floor.status/새 시스템 이력도 모든 부모 삭제 manifest/impact에 포함하며 기존 확인 이후 상태/관계가 바뀌면409를 보장한다. 아직 없는 사진·예약·알림은 삭제 완료로 위장하지 않고 후속 기능의 관계 확장 기준을 유지한다.

## 5. 화면·새로고침·오류

- 기본 정보는 건물 정보/주소·위치 안내/운영 관리/삭제 영역으로 분리해 긴 한 덩어리가 되지 않게 한다. 관리 탭은4개로 정리하고 현재 경로/키보드·일반 화면의 기존 구성을 유지한다.
- 관리 층은 전체 헤더를 native button으로 선택하며, 해당 행 바로 아래에 한 개의 상세 영역을 펼친다. 상세에서 이름/순서/상태/시각·수정·운영 중지/활성화·삭제를 제공한다. header 안에 다른 버튼을 중첩하지 않는다. 다른 층 선택/접힘/부모·계정 변경 때 이전 폼/확인 토큰을 폐기한다.
- 일반/관리 공간 패널은 공통 새로고침 버튼1개를 사용한다. 한 generation에서 현재 부모 정보·층 목록·선택 층 단건을 읽고, 유효한 선택에 대해서 공간 첫 페이지를 갱신한다. 페이지 밖의 유효한 선택도 단건 조회로 복원한다. 없거나 일반에게 비공개가 된 층은 선택/공간을 비운다. status filter는 유지하고 cursor는 갱신한다.
- 층/공간의 ‘더 보기’는 별도 유지한다. 중복 클릭/쓰기 진행 중 새로고침은 막고 일부 조회만 실패하면 전체 성공으로 표시하지 않는다. 늦은 응답은 부모/actor/generation별로 폐기한다. 조회 실패/404/중지·stale를 구분하며 이름/안내는 평문으로 표시한다.
- 공간 상세의 관리 동작에 삭제를 추가한다. 기존 native dialog의 Tab 경계·취소/Escape/바깥닫힘 DELETE0·최종 DELETE1을 재사용하고 코드 재작성/새 라이브러리는 피한다.
- 건물 기본 정보와 활성 층 상세에 각각 ‘하위 일괄 활성화’를 별도 제공한다. 기존 상태 변경과 같은 **사유 입력→영향 확인→확정/취소**의 inline 흐름을 재사용해 별도 modal/focus manager를 늘리지 않는다. 일반 상위 활성화 버튼과 자동 연결하지 않는다.
- 성공 후 관련 목록/상세·폼/preview를 폐기·갱신한다.409는 명시 재조회/재확인, 응답 유실은 불확실 상태와 명시 조회로 처리한다. DELETE/상태/bulk 쓰기를 자동 재전송하지 않는다. stale 부모의 활성 여부로 잘못된 버튼을 열지 않으며 서버 검사를 대체하지 않는다.

Light/Dark·360/1440·44px/focus와 기존 가독성 규칙을 유지한다. 문의 창구/이메일 변경/개인정보·외부 전송/새 비밀·새 패키지·브라우저 저장 항목은 추가하지 않는다. API3100/웹5173·QA3001/5174·debug9229·DB 포트는 그대로다.

## 6. 역할·도구·실행 순서

예상 수동 변경 backend10~14/frontend6~9/QA4~5/공통 문서4~5개(Prisma 생성물 별도)다. 단순 화면 변경을 넘는 상태/권한·DB/API 작업이므로 **backend→frontend→독립 QA 직렬**로 조율하고 기존 담당자를 재사용한다. 같은 파일은 활성 작성자1명만 수정한다.

| 역할 | 모델·경계 |
| --- | --- |
| root | 현재 세션 설정, docs/계약·계획·승인·수동 안내·판정/개선. 역할 코드를 대신 수정하지 않음 |
| backend_f08_resume | GPT-6.1 Sol high, backend/**만: migration/상태·bulk/공간 삭제/조회·선택검사/소유 fixture/API·인계 |
| frontend_f08_resume | GPT-6.1 Sol medium, frontend/**만:4탭/층 상세/단일 refresh/상태·일괄·공간 삭제 UI·선택검사/소유 웹·인계 |
| qa_f08 | GPT-6.1 Sol high, qa/**만: 추가 관계/동시성·UI/시각·실행기/회차 원본 |

이 계획 전 backend 읽기 검토는 source 설계에 한정했고 실제 DB 건수는 조회하지 않았다. 승인 후 사용자 backend3100이 실행 중이면 PID/cwd로 **대상 프로젝트부터** 확인하고, source watch/Prisma 변경 전에 사용자 중지를 요청한다. 대상·gate 판단을 회수한 **다음 도구 호출**에서만 의존 변경을 실행한다. 다른 프로젝트3000·사용자 프로세스는 종료/기동/설정 변경하지 않는다.

기존 healthy test DB/도구를 재사용한다. 실제 package scripts·파일/인자를 확인한 `pnpm build`·해당 새 선택 테스트·test→dev 보존 migration/기능 driver, frontend `pnpm typecheck`·해당 선택 파일·`pnpm build`를 기준으로 한다. strict AuthState/nullable 시스템 actor·column INSERT/Prisma default·legacy 정책/타입·2초DB/1초기한 fixture를 첫 실행 전에 대조한다. 이전 전체 auth/Google/F20/DEV02/CSRF01 suite는 반복하지 않는다.

test 삭제/상태 변경은 소유 합성 데이터만 사용한다. dev는 승인된 상태 정합화/migration과 보존 확인만 수행하고 실제 건물/층/공간 삭제·새 seed·실계정 편집은 하지 않는다. 사용자 중지 후 test PASS를 회수해 적용하고 재실행 시점을 안내한다. API3001/웹5174는 각 소유자가 준비·종료하며 QA는 서비스 관리/폴더 밖 간접 쓰기를 우회하지 않는다.

OPS04 경계 충돌로 독립 정량 사용량은 집계하지 않는다. `.cache/usage/UI03/analysis.md`에 역할·실제 실패/재작업·검증된 개선만 남기고 raw 로그·비밀·중복 collector/강제 종료·토큰/절감률 추정은 하지 않는다. Git stage/commit/push는 별도 요청/승인 전 수행하지 않는다.

## 7. 검증·완료 기준

| AC | 시나리오 |
| --- | --- |
| UI03-01 | test/dev migration의 허용 상태 정합화·시스템 초기화 이력·기존 이름/관계/계정·권한 보존. runtime SYSTEM 출처 위조/임의 event 변경 거부 |
| UI03-02 | 건물→층/공간·층→공간 실제 중지, 변경 행만+1/Event1·이미 중지0·원자 rollback·상위만 활성화/하위 유지·일반 비노출 |
| UI03-03 | 별도 전체 하위 활성화 preview/사유·already-active0·정확 snapshot/같은건수 교체/다른 action·actor·만료·실PG 대기 뒤 현재 기한/역할·1승자/정합성 |
| UI03-04 | SPACE preview/cascade·다른 대상/회원/설비 보존·inactive 부모 삭제·현재 상태/시스템 이력 변경 후 stale·권한/Origin/CSRF/복구/F11 |
| UI03-05 |4탭·층 header/상세의 동작 위치·한 번에1상세/폼·관리/일반 단일 refresh·유효 선택/페이지 밖 선택·삭제/중지/부분 실패·late/계정 전환 폐기 |
| UI03-06 | 상위/개별/별도 일괄 상태 UI·정확한 확인/취소0·자동쓰기 재전송0·공간 삭제 native dialog Tab/ShiftTab/Escape/취소/DELETE1 |
| UI03-07 |1440/360 Light/Dark 대표 PNG 최대4장, floor 상세/통합 basic/공간 삭제 포함. 현재 scroll/rect와 capture 좌표 사전 검증·비밀 마스킹 |
| UI03-08 | IntelliJ 실제 화면과 상태 전파/상위 단독·일괄·테스트 공간 삭제 사용자 확인 |

검증 scope는 실행 전에 **API 상태/일괄**, **API 관계·경합/공간 삭제**, **UI 화면·refresh**, **UI 상태/일괄**, **UI SPACE dialog**, **대표 시각 캡처**로 독립 정의한다. 개발 통과 결과를 QA가 재사용하고 미검증 경계만 추가한다. 사진은 기능과 분리된 사전 정의 scope로 관리하되 이미 실패한 문제를 새 scope로 옮겨 상한을 초기화하지 않는다. native select setup·실제 키보드 검증을 구분해 주장하고 각 단계/키·focus/인증 조회를 관측한다.

원본은 QA 단일 작성자의 `qa/reports/UI03/runs.md`다. 동일 scope 최초 실패 포함3회·자동retry0·성공 후 종료한다. 담당자/명령/문서/문제명으로 회차를 초기화하지 않고 실패한 범위만 재검증한다.4차 이상은 원인/기존 결과·다음 조치·횟수/범위/예상 시간을 제시해 별도 승인받는다. mock·실PG/API·브라우저·사용자 보고를 구분하고 실패 PNG를 보존한다. 실제 토큰/OTP/쿠키·개인정보는 증거에 넣지 않는다.

## 8. 위험·복구·승인 요청

중요 위험은 legacy 상태의 뜻밖의 자동 공개, migration actor 위조, 부분 상태 전파, 일괄 기능의 개별 중지 해제, stale 부모/선택 혼입이다. 초기 상태 정합화와 출처 분리·DB 불변식·정확한 preview·원자성·한 generation 새로고침을 검증한다. 일괄의 전체 범위와 기존 개별 중지 포함을 사용자에게 명시한다. 취소는 변경0, 직접 활성화는 상위만이다.

migration 실패는 적용 상태/비밀 없는 로그를 확인해 중단한다. DB reset/강제 rollback·기존 migration 수정·데이터 삭제로 해결하지 않는다. 상태 정합화는 기존 하위 상태를 바꾸므로 허용 diff·이력·검증을 먼저 확인하며 파괴적 복구가 필요하면 별도 계획/승인을 받는다. 소스도 이번 소유 변경에 한정해 복구하고 기존 staged/다른 사용자 변경을 덮어쓰지 않는다.

**승인 범위: PLAN-026 v1.0 UI03 전체 범위.** 화면7항목과 확정 중지/활성화 정책, 별도 전체 하위 일괄 활성화 안·공간 삭제·상태 정합화 migration/한도 내 QA를 포함한다. 실제 승인 발언은 위 기록과 같다. 공개 배포·Git commit/push·사용자/다른 프로젝트 프로세스 조작·실제 dev 리소스 삭제·다음 F21·QA 초과 실행은 포함하지 않는다.

## 9. 실행 인계

승인 후 read-only 확인에서3100 PID73500의 cwd가space-hub/backend로 확인돼 source watch 변경을 보류했다. 사용자 **“백엔드 중지했습니다.”**를 수신한 뒤 실제listener를 다시 회수/판정한 다음 별도 호출에서 구현을 시작하도록 backend에 인계했다. gate 대기 중 계약/설계 대조만 수행했고 코드/Prisma/DB·검증 회차는0이었다. 사용자 프로세스를 에이전트가 종료한 것은 아니다.

### Backend 인계·frontend 착수

2026-11-26 backend의 [최종 인계](../../backend/docs/ui03-resource-state.md)를 회수했다. generate1·선택 정책1(2 tests)·test migration1·dev migration1 PASS, build1/2 PASS다. 상태/일괄 HTTP는 테스트 입력의 guide 누락을 수정한2회차 PASS, 관계/SPACE 삭제 HTTP는 신규 오류 코드 allowlist 누락을 최소 수정한2회차 PASS다. 통과 범위는 반복하지 않았다.

dev 적용은3100/9229 listener없음을 별도 회수/판정한 다음 호출에서 수행했다. 기존 Floor2개의 초기화 이력 추가·legacy Space 상태 변경0이며, 관련 없는 데이터·인증·권한 보존을 확인했다. dev 합성 seed/삭제/probe는 하지 않았다. source/dist는build2로 동결하고 기존 frontend 담당자에게 직렬 인계했다. 독립 QA와 사용자 수용은 아직 대기 중이다.

### Frontend 인계·독립 QA 착수

[frontend 최종 인계](../../frontend/docs/ui03-resource-details.md)를 회수했다. type1/2·build1/2 PASS다. 신규 선택11건의 최초9 PASS/2 FAIL은 signal 참조 비교와 사유 오타라는 테스트 문제를 수정해 실패2건만2회차 PASS했다. 최신 층 단건과 목록 header를 일치시키는 최소 보완 후 관련1건만2회차 PASS했다. 전체 suite는 반복하지 않았다. 최종 소스를 동결하고 기존 QA 담당자에게 추가 경계만 인계했다. API 두 scope는 개발 실행을 포함한 누적2회이므로 기본 한도 내 독립 추가 검증은 각3회차까지다.

[IntelliJ 수동 안내](../ui03-intellij-check.md)를 실제 버튼명과 대조했다. 사용자 앱은 에이전트가 기동하지 않으며, 사용자 확인과 독립 QA 판정은 분리한다.

### 독립 API 검증

QA 추가 상태/일괄 검증은 공유 누적3회차 PASS(04:03:45.643Z), 관계·경합/SPACE 검증도 공유3회차 PASS(04:04:23.827Z)다. 각각 동시1승자·대기 후 권한/기한·전파 rollback, 동일 건수 교체 stale·상태/이력 snapshot·수정/삭제 경합을 추가 확인했고 합성 fixture cleanup/baseline도 PASS했다. 통과한 두 scope는 종료했다. 시스템 출처 위조 검사는 backend migration의 실제 권한 증거를 재사용했으며 QA가 시스템 이력을 새로 변조하지 않았다. 브라우저·사용자 수용은 진행 중이다. 실행 원본은 [QA 기록](../../qa/reports/UI03/runs.md)에 통합한다.

## 10. v1.1 추가 검증 제안 — 승인 대기

**승인 갱신:** 2026-11-26 직전 v1.1 추가 검증 요청에 사용자 **“승인 합니다.”**를 수신했다. 상태는 `APPROVED / IN_PROGRESS`다. 아래 승인 대기 표현은 제안 당시 이력으로 유지한다. 승인 범위는 QA 선택 준비의 최소 보완·미도달 화면 scope 추가1회(누적4회차)이며, 기존 승인된 SPACE dialog/대표 캡처 최초 검증을 이어간다. 제품 코드·추가 build/설치·DB/Git 작업은 포함하지 않는다.

기존 v1.0 구현 승인은 유지하며, 이 절은 **화면 scope 기본3회 초과에 대한 추가 승인 요청안**이다. 아직 승인받지 않았으므로 관련 helper 수정·4회차를 수행하지 않는다. 독립 bulk UI는 기존 승인으로 진행한다.

| 화면 실행 | 결과·확인한 사실 | 제한 |
| --- | --- | --- |
| 1 | boolean assertion 실패. 다른 행 선택 뒤 아무 region 존재만 기다린 준비 누락 발견 | 정확한 최초 실패 assertion은 진단 부족으로 미확정 |
| 2 | 기대 행·바로 아래 상세·내부 동작·이전 폼 폐기·single expanded PASS, native 접기 대기 timeout | Enter 직전 실제 초점 미관측 |
| 3 | enabled header 명시 focus 후 trusted Enter/click·접기 PASS. 층 선택의 즉시 value 일치 assertion 실패 | 비동기 선택 완료 전 placeholder 상태를 검사했으며 refresh·late 검증 미도달 |

최소 보완안은 `qa/scripts/ui03-browser.mjs`의 선택 준비에서 **즉시 value 일치는 진단만 기록하고, busy 완료·기대 단건/공간 응답 후 실제 value를 단언**하는 것이다. 소유 QA만 수정한다. 제품 코드·API·DB·기대 계약은 바꾸지 않는다. 단순 대기 시간 증가나 실패 무시로 통과시키지 않는다.

요청 범위: **화면 scope 추가1회(누적4회차)**로 미도달 공통 refresh·선택 유지/페이지 밖 선택·부분 실패·late actor 경계를 확인한다. 이미 PASS한 구조/접기·API/개발 검사는 반복하지 않는다. 같은 보완된 준비를 사용하는 **SPACE dialog 최초1회와 대표 캡처 최초1회(최대4장)**는 v1.0의 기존 승인 범위로 이어서 수행한다. 실패한 동일 helper의 수정을 초과 승인 없이 별도 scope로 우회하지 않는다.

예상 실행은 준비 후 약5~10분이며 환경/결함에 따라 달라질 수 있다. 새 설치·build/type 재실행·제품 수정·dev 데이터 변경·실제 외부 요청·Git 작업은 없다.4차 실패 시 해당 루프를 다시 중단하고 새 횟수를 별도 요청한다. 초기 실패와 키보드 명시 focus 준비의 한계를 그대로 보존한다.

승인 근거: [AGENTS.md](../../AGENTS.md)의 **“4회차 이상은 사용자 명시적 승인 후에만”** 규칙. 사용자 승인을 받기 전 이 절은 `AWAITING_ADDITIONAL_APPROVAL`이며 승인 발언을 임의로 만들지 않는다.

독립 bulk UI 최초1회는04:15:10.324Z PASS했다. 상위/층 단독 활성화·별도 일괄 경고/4건수·취소 confirm0/확정1·0건/stale·응답 유실의 명시 조회·자동 재전송0·탭 변경 취소를 확인하고 종료했다. API·층 구조/명시 focus 후 Enter와 bulk PASS는 재사용하며, screen 추가 실행·의존 dialog/capture·사용자 수용은 여전히 대기다. 모든 Chrome/profile/요청은 정리했고, 소유 QA API/웹은 후속 검증 대기 상태로 유지한다.

### v1.1 실행 결과

사용자 승인 후 화면4차는04:48:09.510Z PASS했다. pending 즉시 값 불일치→기대 층 단건/공간 Network200·busy 해제→최종 선택 값 일치를 관측했다. 페이지 밖 선택·부모 메타데이터 갱신 뒤 탭 유지·partial 오류·층/부모404 정리·계정 변경의 실제 요청 취소를 확인했다. 기존 구조/접기·API/bulk 검사는 반복하지 않았다.

이어 원래 승인된 SPACE dialog1·대표 capture1도 PASS했다.1440 Light 기본 정보·1440 Dark 층 accordion·360 Light 공간·360 Dark SPACE dialog4장을 QA와 root가 같은 원본으로 직접 확인했다. 모바일 dialog의 현재 scrollY1592·rect(18,190.4375)~(342,909.5625)를 관측했고7건수/두 버튼이 화면 안에 보였다. 재촬영·제품 코드/추가 build/설치/DB/Git 변경은 없다. [QA 원본](../../qa/reports/UI03/runs.md)에 실제 명령/기한·관측 한계를 유지한다.

자동·독립 QA는 완료했으며 **UI03-08 IntelliJ 사용자 수용만 대기**다. 전체 상태는 그 전까지 IN_PROGRESS로 유지한다. GitHub push 승인은 없고 stage/commit/push하지 않았다. QA 종료 후 각 owner에게본인3001/5174만 종료하도록 요청했다. 정량 사용량은 OPS04 경계 미완료로 집계 불가이며, 재작업 원인과 검증된 대기 개선을 로컬 사용량 기록·공통 교훈/Workflow에 반영했다.

서비스 정리 회수: backend owner가 PID/cwd 확인 후 소유3001만 정상 종료해exec23458 exit0·04:52:01Z listener없음을 확인했다. frontend owner도 소유5174만 별도 SIGTERM으로 종료해exec46886 exit143·listener없음을 확인했다. QA 원본에 종료 인계를 반영했고 사용자 프로세스는 조작하지 않았다. 최종 상태는 **구현·자동 QA 완료 / 사용자 수용 대기 / GitHub push 미실행**이다.

## 11. v1.2 상세 구성·버튼 문구 조정 — 승인 대기

**승인 갱신:** 2026-11-26 직전 PLAN-026 v1.2 승인 요청에 사용자 **“승인 합니다.”**를 수신했다. v1.2 전체 화면 조정과 한정 검증을 `APPROVED / IN_PROGRESS`로 전환한다. 아래 미승인 표현은 제안 당시 이력이다. frontend→QA 직렬로 진행하고 기존 회차·소유권·제외 범위를 유지한다.

작성일2026-11-26 · 상태 `AWAITING_APPROVAL`. 사용자의 최신3개 화면 요청을 반영한 후속 구현안이다. 기존 v1.0/v1.1 승인과 검증 이력은 보존하며 **이 절은 아직 구현 승인을 받지 않았다.** [계획 Workflow](../../workflows/plan-feature.md)와 승인 후 [구현](../../workflows/implement-feature.md)·[QA](../../workflows/qa-feature.md)를 따른다.

### 목표·설계

| 사용자 요구 | 적용 방식·완료 기준 |
| --- | --- |
| 주소·위치 안내를 건물 정보 안으로 | 기본 정보의 별도 주소·위치 안내 카드를 없애고 건물 정보의 필드로 배치한다. 주소 중복 노출을 제거하고 위치 안내는 줄바꿈/평문을 유지한다. 등록/수정 폼과 빈 값 안내를 보존한다. 일반 건물 안내 화면까지 무관하게 재구성하지 않는다. |
| 건물 삭제를 운영 관리 안으로, 버튼 가로 정렬 | 독립 삭제 카드를 제거하고 운영 관리 안의 작업 행에 중지/재활성화·전체 층 활성화·건물 삭제를 함께 배치한다. 데스크톱은 동일 행·간격·높이로 정렬하며 좁은 화면은 자연스럽게 줄바꿈해 겹침/수평 스크롤을 방지한다. 삭제의 위험 색상·기존 영향 확인 dialog·권한/busy 조건은 유지한다. 상태/활성화 폼은 버튼 행 아래에 표시한다. |
| 대상별 활성화 문구 | 건물의 진입 버튼은 **전체 층 활성화**, 층 상세에서는 **전체 공간 활성화**로 바꾼다. 공통 ActivationForm의 제목·접근성 이름·영향 조회/확정·취소 문구도 대상별로 일관되게 표시한다. 기존 target.kind를 사용하고 별도 API/상태를 추가하지 않는다. |

건물의 ‘전체 층 활성화’는 기존 승인된 **모든 층과 소속 공간의 활성화** 동작을 유지한다. 안내에는 ‘모든 층과 소속 공간을 활성화하며 개별 중지 대상도 포함’이라고 명시해 버튼 이름과 실제 영향 범위를 설명한다. 층의 ‘전체 공간 활성화’는 해당 층의 모든 공간이다. 사유·정확4건수·영향 조회·명시 확정/취소·0건·stale/유실·자동 재전송0을 유지한다. 미정 사항은 없으며 사용자 요청에서 범위를 확대하지 않는다.

DB/백엔드/API 계약·인증/MFA·예약/삭제 정책·개인정보·외부 전송·비밀/env·포트/Docker/IntelliJ 실행 설정은 변경 대상이 아니다. 새 설치·프레임워크·빌드 설정·전역 포맷·다음 기능·Git 작업은 제외한다. 실제 삭제/활성화 요청은 이 배치 검증에 필요하지 않다.

### 담당·순서·도구

예상 frontend5~7개·QA2~3개·공통 문서3~4개다. 작은 UI 조정이므로 구현은 기존 frontend 담당자1명으로 제한하고, 기존 QA가 시각/표시 변경만 직렬 확인한다. backend는 실행하지 않는다. 같은 파일 동시 수정은 금지한다.

- root: 이 계획·화면 기획/수동 안내·체크리스트/결과 및 로컬 사용량 분석. 문서는 root만 수정한다.
- `frontend_f08_resume` · 실제 GPT-6.1 Sol medium · `frontend/**`만: `BuildingPages.tsx`, `FloorPages.tsx`, `ActivationForm.tsx`, `styles.css`, 기존 관련 표시 기대/인계 문서 최소 수정. 무관한 controller·핸들러 재작성은 하지 않는다.
- `qa_f08` · 실제 GPT-6.1 Sol high · `qa/**`만: 기존 UI03 대역/브라우저 도구의 대상별 문구와 촬영 경로를 최소 조정하고 누적 원본을 갱신한다. 사용자 프로세스·다른 폴더에 쓰지 않는다.

승인→frontend 국소 수정/개발 검사→source 동결·실제 DOM 인계→QA 배치/문구/시각 확인→root 문서·수용 안내 순서다. QA 웹5174가 필요하면 frontend owner가 listener 소유를 별도 조회/판정한 다음 호출에서 준비하고 사용 후 종료한다. API3001/DB 기동은 필요하지 않으며 브라우저는 합성 응답 대역을 사용한다. 사용자5173/3100은 조작하지 않는다.

### 검증·완료 기준·회차

실제 package scripts에 있는 `pnpm typecheck`·`pnpm build`를 frontend에서 각1회 수행한다. 기존 UI03 누적2회 PASS를 이어 **각3회차**로 기록하며 실패하면 추가 실행 전 승인을 받는다. 신규 표시만 복제하는 테스트를 늘리지 않고 기존 `tests/ui03-resources.test.ts`의 기본 구획 기대를 변경된 구성에 맞춰 조정한 뒤 해당 SSR 항목만 실행한다. 기존 항목의 회차를 이어 기록하고 전체11건/API/상태·삭제 suite는 반복하지 않는다.

QA는 기존 대표 시각 scope의 다음 회차(누적2회차)에서 데스크톱/모바일의 합성 기본 정보와 층 상세를 **최대3PNG**로 확인한다. 건물 정보 안의 주소·위치 안내/빈 값·평문, 운영 관리 안의 버튼 순서/가로 정렬·위험 버튼 구분, 두 대상의 진입/폼·확정 문구와 기존 경고/4건수, Light/Dark·360/1440·44px/focus·줄바꿈을 확인한다. 화면4차/refresh·native dialog·bulk 쓰기 성공을 다시 실행하지 않는다. label로 요소를 찾는 대역도 실제 최종 DOM과 실행 전에 대조한다.

실행 원본은 기존 `qa/reports/UI03/runs.md`, 개발 명령/회차는 frontend 인계에 기록해 QA가 통합한다. 자동 retry0·통과 후 종료·동일 문제/범위 누적 상한3 및 초과 승인 규칙을 유지한다. 기존 실패를 새 이름으로 초기화하지 않는다. 전체 UI03는 새 배치의 IntelliJ 사용자 수용 후 마감한다.

### 위험·복구·사용량·승인 요청

위험은 파괴적 동작 버튼의 오클릭, 모바일 과밀, ‘전체 층’ 문구를 층만 바꾸는 것으로 오인하는 것이다. 위험 색상/확인 dialog·44px·줄바꿈과 명시 범위 안내로 대응한다. 결함 시 소유자가 이번 JSX/CSS/문구 변경만 최소 수정하며 기존 staged/다른 변경을 되돌리지 않는다. DB 복구나 서비스 배포는 해당 없다.

OPS04 경계 미완료로 정량 사용량을 임의 집계하지 않고 기존 Git 제외 `.cache/usage/UI03/analysis.md`에 역할별 재작업과 개선만 이어 기록한다. 새 collector/외부 전송/추정 절감률은 없다. 기존 데이터·이력·권한 검증 결과를 재사용해 토큰 낭비를 줄인다.

**승인 요청: PLAN-026 v1.2 전체 화면 조정·위에 한정한 검증.** 승인 전에는 문서 작성/조회만 수행하며 frontend/QA 소스·설정·테스트 수정·서버 실행은 시작하지 않는다. 승인 발언은 아직 없다.

### v1.2 실행 인계

frontend 국소 수정 후 type누적3·기존 기본구획 SSR2·build누적3이 모두 PASS했다. 소스를 동결하며 이전 기능 suite를 반복하지 않았다. 소유 QA 웹 준비 직전5174가 다른 프로젝트 `mini-emr`(PID89001, 별도 cwd)의 Vite임을 확인해 해당 프로세스에 요청/종료/변경하지 않았다.

이번 QA 웹만 CLI 인자로 loopback5175를 사용한다. 영구 Vite/env/개발포트 설정은 바꾸지 않으며, owner가5175의 실제 listener를 별도 조회/판정한 다음 호출에서 준비한다. QA의 합성 브라우저 원점도 이번 실행의5175로 일치시킨다. 이는 승인된 동일 화면 검증 서비스의 일시적 충돌 회피이며 제품/API/외부 전송 범위 변경이나 미승인 검증 재실행이 아니다. 시작/준비 전 실패로 검증 회차를 소비하지 않았으며, 준비1회·시각scope누적2/최대3PNG는 그대로다.

### v1.2 결과

frontend type3·기본 구획 SSR2·build3 PASS 후 소스를 동결했다. 소유 임시5175(PID93234/exec3529)를 준비해 독립 QA에 인계했다. QA는 `UI03_WEB_ORIGIN=http://127.0.0.1:5175 node qa/scripts/ui03-browser.mjs 2 capture v12`를1회 실행해05:24:27.128Z PASS했다. 건물 정보/운영 관리2카드, 주소/위치 안내1회·빈 값/평문, 작업 행 순서·gap12/높이44px 이상·1440 한 줄/360 두 줄, 두 대상 폼의 새 문구/경고/4건수를 확인했다. preview 표시만 합성 응답으로 확인했으며 confirm/DELETE0이다. 기존 DB/API/refresh/dialog/bulk 쓰기·개발 검사 반복은 없다.

QA와 root는 신규3PNG 원본을 직접 확인했다. 데스크톱 기본 정보는 정상이며 모바일 건물/층 폼의 변경 요소도 식별 가능하다. 다만 두 모바일 full-document crop에는 ‘본문 바로가기’가 이전 설명/시각 영역에 겹치는 촬영 한계가 있다. 변경된 버튼/폼/4건수가 가려진 것은 아니므로 요청 범위의 시각 근거로 수용하되 화면 전체 무결점이나 겹침 원인의 확정으로 확대하지 않는다. 원본을 보존하고 추가 촬영/실행·테스트 도우미 수정 없이 최대3장 안에서 종료했다.

실행 원본은 [QA 기록](../../qa/reports/UI03/runs.md), 최신 실제 DOM/파일·명령은 [frontend 인계](../../frontend/docs/ui03-resource-details.md)다. 결과는 **v1.2 구현·한정 자동/시각 검증 완료 / IntelliJ 사용자 수용 대기 / push 미실행**이다. 소유 임시 QA5175만 종료 요청했으며 사용자 앱과 타 프로젝트5174는 조작하지 않았다.

종료 회수: frontend owner가 PID93234의 명령/cwd/listener를 별도 확인한 다음 호출에서 SIGTERM으로 종료했다. exec3529 exit143·5175 listener 해제를 확인하고 역할 인계에 기록했다. 추가 코드/검사/build/HTTP는 없다.

## 12. v1.3 건물 정보 행 사이 간격 보완 — 승인 대기

**승인 갱신:** 2026-11-26 직전 v1.3 요청에 사용자 **“승인 합니다.”**를 수신했다. 간격 보완·type/build 각추가1회(각누적4)·시각3회차 범위로 `APPROVED / IN_PROGRESS`다. 중단된 turn에서 실행된 v1.3 소스/검증 기록은 없음을 현재 파일로 확인했다. 이전 서브에이전트가 런타임 목록에 없어 동일 추천 모델의 새 역할 담당자를 배정하며 실제 이름은 실행 인계에 기록한다. 아래 미승인 문구는 제안 당시 이력이다.

2026-11-26 · `AWAITING_APPROVAL`. 사용자가 시간대/위치 안내 사이의 과도한 간격을 지적했다. 실제 코드는 건물명/주소/시간대와 위치 안내/등록·수정 시각을 서로 다른 `dl.building-fields`로 나눠 렌더링한다. 첫 목록의 하단 margin20px와 부모 grid gap16px가 목록 사이에 추가돼 다른 행보다 떨어져 보인다. 이 원인은 소스 조회로 확인했으며 코드/서버 변경은 아직 없다.

### 최소 수정·담당

관리 기본 정보의6개 행을 **하나의 정보 목록**으로 연결해 시간대 다음에 위치 안내가 다른 행과 같은 간격/구분선으로 이어지게 한다. 기존 BuildingInformation의 공통 행을 재사용하되 필요한 선택 자식 행 등을 받아 한 dl로 구성하는 최소 JSX 변경을 우선한다. 공통 CSS의 margin/gap을 전역 변경해 다른 화면을 좁히지 않는다. 등록/수정 시각·빈 값·평문 줄바꿈·일반 안내 화면과 수정 폼/버튼·동작을 보존한다.

기존 frontend_f08_resume GPT-6.1 Sol medium이 frontend/**의 BuildingPages.tsx와 필요한 기존 표시 기대/인계만 수정한다(예상2~3파일). source 동결 후 기존 qa_f08 Sol high가 qa/**에서 이 간격만 시각 확인한다(예상1~2파일). root는 계획·결과·수동 안내/정성 사용량을 관리한다. 다른 파일 동시 수정 금지, 사용자 staged/기존 변경 보존이다. backend/API/DB/env/포트 설정/설치·다음 기능·Git 작업은 없다.

### 한정 검증·추가 승인 요청

기존 UI03 type/build는 각각누적3 PASS이므로 **추가 typecheck1회·build1회(각누적4회차)**를 요청한다. 실제 명령은 frontend cwd의 `pnpm typecheck`, `pnpm build`다. 새 표시 복제 테스트/기존 전체 SSR·API/auth/controller suite는 실행하지 않는다.4회차 실패 시 같은 수정·재검증 루프를 멈추고 별도 승인을 받는다.

QA는 UI03 시각 scope **누적3회차1회**에서 합성 기본 정보의 시간대→위치 안내 간격/구분선이 나머지 행과 동일한지, 주소/시각·버튼/빈 값·평문·모바일 줄바꿈을 신규 최대2PNG(1440 Light/360 Dark)로 확인한다. 기존 상태/삭제/refresh·UI04 동작은 반복하지 않는다. 현재 viewport/대상 rect를 사전 확인하고 full-document crop의 fixed요소 혼입을 피한다. 기존 이미지/실패 이력을 보존한다. 결과 원본은 `qa/reports/UI03/runs.md`이며 자동retry0·통과 종료·시각4차도 별도 승인이다.

QA 웹은 owner가 임시 loopback5175를 사전 조회·판정 후 별도 호출에서 준비/종료하고, 사용자5173/3100·타5174는 조작하지 않는다. 실제API/DB가 필요 없는 합성 대역을 사용한다. 위험은 공통 정보/모바일 간격에 영향이 번지는 것이므로 관리 화면 구성만 국소 수정하고, 실패 시 소유자 변경만 최소 보완한다. OPS04 경계 미완료로 정량 집계 없이 기존 Git 제외 `.cache/usage/UI03/analysis.md`에 실제 재작업/개선만 이어 기록한다.

**승인 요청: PLAN-026 v1.3 간격 보완 + type/build 각추가1회(누적4) + 위 시각3회차.** [AGENTS.md](../../AGENTS.md)의 구현 전 승인 및 **“4회차 이상은 사용자 명시적 승인 후에만”** 규칙에 따른 요청이다. 승인 전에는 소스/테스트/설정 수정·서버 실행을 하지 않는다. 사용자 승인은 아직 없다. 최종 수용은 IntelliJ에서 해당 행의 간격 확인 후 기록한다.

### v1.3 실행 배정

현재 런타임에 이전 역할 세션이 없어 frontend 실제 작성자를 `/root/frontend_ui03_gap`(GPT-6.1 Sol medium)으로 배정했다. 쓰기는 frontend/**만이며 source 동결 뒤 QA를 별도 배정한다. 기존 회차를 승계하고 backend·다른 기능·사용자 프로세스를 수정하지 않는다.

frontend는 BuildingInformation에 선택 자식 행을 받도록 해 관리6행을 한 dl의 직접 자식으로 연결했다. CSS/일반3행/기존 폼 동작은 유지했다. 승인된 type/build 각추가1회(누적4)가 PASS해 source를 동결하고 `/root/qa_ui03_gap`(GPT-6.1 Sol high)에 시각 누적3회차만 인계했다.

서비스 준비1은 sandbox listen EPERM으로 exit1/listener0이었고, 알려진 권한 경로의 준비2는 ready58ms·PID57862/exec91639·frontend cwd/127.0.0.1:5175 listener를 확인했다. sandbox 준비 GET도 connect EPERM으로 미전송이었으며 권한 경로의 실제 GET1회가200/root·Vite true/API0이었다. 실패 준비와 성공을 분리해 기록하고 제품 검사·서버 재빌드는 반복하지 않았다. 타 프로젝트/사용자 프로세스·설정은 조작하지 않았다.

### v1.3 검증 결과

독립 시각 누적3회차는2026-11-26T08:06:48.357Z PASS했다. 한 dl의 직접6행/순서·각 행 padding12px/구분선1px와 행 사이 추가 gap0을 확인했다. 시간대→위치 안내도 다른 행과 같은 간격이며 주소/Asia·Seoul 시각·평문2줄·모바일 빈 값/줄바꿈·수정 버튼44px·overflow0을 확인했다. 실제 API/DB/쓰기나 이전 기능 검사는 수행하지 않았다.

QA와 root는1440 Light/360 Dark 원본2장을 직접 확인했다. 현재 viewport/clip 생략 촬영으로 정보 카드 전체가 보이며 skip-link 겹침 없이 행이 이어진다. 재촬영 없이 성공 종료했고 Chrome/profile을 정리했다. owner에게 임시5175만 종료하도록 인계했다. 상세 실행/한계는 [QA 원본](../../qa/reports/UI03/runs.md)에 보존한다. 판정은 **v1.3 간격 수정·승인된 type/build4·시각3 PASS / IntelliJ 사용자 확인 대기 / Git push 미실행**이다.

owner는 PID57862의 명령/cwd/listener를 별도 판정한 다음 호출에서 해당 PID만 SIGTERM 종료했다. exec91639 exit143·5175 listener 해제를 회수했고 추가 코드/검사/HTTP 없이 인계에 반영했다. 원인/예방은 공통 개선 기록과 QA Workflow에 짧게 기록했으며 정량 토큰을 추정하지 않았다.

## 13. v1.4 일반 건물 안내의 위치 안내 행 통합 — 승인 대기

**승인 갱신:** 2026-11-27 직전 PLAN-026 v1.4 요청에 사용자 **“승인 합니다.”**를 수신했다. 공개 위치 안내 행 통합과 type/build 각추가1회(각누적5)·시각 추가1회(누적4)를 `APPROVED / IN_PROGRESS`로 진행한다. 기존 frontend_ui03_gap(Sol medium)→qa_ui03_gap(Sol high)를 재사용하고 아래 미승인 표현은 제안 당시 이력으로 보존한다.

2026-11-27 · `AWAITING_APPROVAL`. 사용자가 건물 안내→건물 상세의 위치 안내도 같은 방식으로 수정하도록 요청했다. 공개 상세는 공통 BuildingInformation 뒤에 별도 제목/문단 section을 렌더링하므로 관리 화면의 v1.3 수정과 다른 구성으로 남아 있다. 현재 조회/문서 작성만 했으며 코드는 수정하지 않았다.

### 최소 설계·소유권

공개 상세의 별도 위치 안내 section을 제거하고, v1.3에서 추가한 BuildingInformation의 선택 자식 행을 사용해 **건물명→주소→시간대→위치 안내4행을 한 dl**에 연결한다. 위치 안내도 다른 항목과 같은 라벨/값·간격·구분선을 사용한다. 빈 값 안내·평문/줄바꿈·모바일 반응형을 보존한다. 관리6행·한국 표준시 고정·탭/층/공간 동작·일반 안전 DTO/권한은 그대로다. 전역CSS/백엔드/API/DB/env/설정·설치·Git 작업은 없다.

frontend_ui03_gap(GPT-6.1 Sol medium)이 frontend/**의 BuildingPages.tsx와 인계 문서만 국소 수정한다(예상2파일). source 동결 후 qa_ui03_gap(Sol high)이 qa/**에서 표시만 검증한다(예상2파일). root는 공통 문서/승인/사용량 정성 기록을 담당한다. 기존 staged/다른 기능 변경과 같은 파일 단일 작성자 원칙을 유지한다. 기존 역할이 없으면 동일 추천 모델의 새 담당자를 기록한다.

### 한정 검증·추가 승인

구현 후 frontend cwd의 **`pnpm typecheck`·`pnpm build` 각추가1회(각누적5회차)**를 요청한다. 기존 누적4 PASS를 재사용하고 기존 SSR/controller/전체suite·신규 표시 복제 테스트는 실행하지 않는다. 실패하면 추가 수정·재검증 루프를 멈추고 새 승인을 받는다.

QA는 기존 UI03 시각 scope의 **추가1회(누적4회차)**만 공개 `/buildings`의4행/순서·동일 간격/구분선·빈 값/평문/모바일 overflow0으로 확인한다. 신규 최대2PNG(1440 Light/360 Dark)를 현재 viewport/대상 rect 확인 후 촬영하고 기존 상태·삭제·예약·관리 화면 전체 기능은 반복하지 않는다. 실API/DB 요청 없이 합성 대역을 재사용한다. 원본/실패/회차는 `qa/reports/UI03/runs.md`에 유지하며 자동retry0·성공 종료다.4차 실패 시5차 승인 전 중단한다.

임시 QA 웹이 필요하면 frontend owner가 loopback5175 소유/미사용을 별도 조회·판정한 다음 호출에서 준비하고 사용 후 종료한다. 이전 listen/connect EPERM이 확인됐으므로 기존 성공한 권한 경로를 사용해 같은 준비 실패를 반복하지 않는다. 타5174·사용자5173/3100/9229는 조작하지 않고 영구 설정을 바꾸지 않는다.

위험은 공개 상세에서 정보 중복/누락 또는 공통 구성의 관리 화면 영향이다. 공개 호출부만 최소 변경하고4행/기존 관리6행 구조를 소스 대조한다. 실패 시 해당 소유 변경만 최소 보완하며 사용자/다른 변경을 되돌리지 않는다. OPS04 경계 미완료로 정량 수치 없이 `.cache/usage/UI03/analysis.md`에 실제 추가 작업/개선만 이어 기록한다. 실제 사용자 수용은 IntelliJ에서 공개 상세의 위치 안내가 시간대 바로 다음에 연결되는지 확인한 뒤 판정한다.

**승인 요청: PLAN-026 v1.4 공개 위치 안내 행 통합 + type/build 각추가1회(누적5) + 시각 추가1회(누적4).** [AGENTS.md](../../AGENTS.md)의 구현 전 승인과 **“4회차 이상은 사용자 명시적 승인 후에만”** 규칙에 따라 코드/실행 전에 승인을 요청한다. 승인 발언은 아직 없다.

### v1.4 구현 인계

frontend_ui03_gap이 공개 기본 정보 호출부만 기존 BuildingInformation children으로 위치 안내 행을 연결했다. 공통 컴포넌트/관리6행/CSS·안전 DTO/권한·다른 동작은 보존했다. 승인된 type/build 각추가1회(각누적5) PASS 후 source를 동결했고 qa_ui03_gap에 기존 시각 scope 누적4회차만 인계했다. 신규 표시 복제 테스트/SSR·기능 suite는 실행하지 않았다.

owner는5175 listener없음을 별도 회수/판정 후 성공한 권한 경로로 임시 QA 웹을 준비했다. PID79957/exec41964·ready57ms·권한 GET `/buildings` 실제1회200/root·Vite/API0이며 이전 sandbox EPERM을 반복하지 않았다. 다른 포트/사용자 프로세스·설정/DB는 조작하지 않았다. [frontend 인계](../../frontend/docs/ui03-resource-details.md)에 실제 명령/DOM/범위를 기록했다.

### v1.4 결과

2026-11-27T03:27:35.415Z 공개 시각 추가1회(누적4)가 PASS했다. 단일 dl의 직접4행·순서·각 행 padding12px/구분선1px/추가 gap0·별도 위치 section0을 확인했다. 데스크톱 평문2줄·모바일 빈 값/세로 배치·overflow0·skip-link 겹침0이며 두 viewport에서 카드 전체가 표시됐다. QA와 root가 신규 원본2장을 직접 확인했고 추가 촬영/기존 기능·API/DB/쓰기 재실행은 없다. Chrome/profile을 정리하고 owner에게 소유5175 종료를 요청했다.

판정은 **v1.4 공개 위치 안내 행 통합·승인된 type/build5·시각4 PASS / IntelliJ 사용자 확인 대기 / push 미실행**이다. 기존 UI03 전체 수용과 UI04 등 별도 기능의 대기 상태는 임의 마감하지 않는다. 원본/명령·관측 한계는 [QA 기록](../../qa/reports/UI03/runs.md)에 보존한다.

종료 회수: owner가 PID79957의 명령/cwd/listener를 별도 판정한 다음 호출에서 해당 PID만 SIGTERM 종료했다. exec41964 exit143·5175 listener 해제를 회수했고 인계 문서에 기록했다. 추가 소스/검사/HTTP 없이 사용자·타 프로젝트 프로세스를 보존했다.

### v1.4 사용자 확인 완료

2026-11-27 공개 건물 안내의 위치 안내 통합 완료 보고에 사용자 **“확인 하였습니다.”**를 수신했다. 최신 요청 범위인 v1.4 공개4행/위치 안내 표시의 사용자 수용을 완료로 반영한다. v1.4는 **구현·한정 QA·사용자 확인 완료 / push 미실행**이다. 역할별 인계/QA의 사용자 대기 표현은 당시 기록이며 이 절이 해당 후속 변경의 최신 판정이다. 기존 UI03 전체 시나리오나 UI04/F20의 미확인 범위까지 수용한 것으로 확대하지 않는다. 추가 코드/테스트/서버 실행 없이 문서만 갱신했다.
