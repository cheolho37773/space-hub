# PLAN-023 — F19 건물별 층 관리

버전 **v1.0** · 작성일 **2026-11-25 KST** · 작성자 orchestrator · 상태 **COMPLETED**

승인 기록: 2026-11-25 사용자 **“PLAN-023 v1.0 F19를 승인합니다.”**로 이 버전의 전체 범위를 승인받았다. backend→frontend→QA 직렬로 수행한다. 착수 시 plan 파일은 이미 staged 상태였으며 이를 포함한 사용자 Git 상태를 보존하고 추가 stage/commit/push는 하지 않는다. 아래 승인 전 표현은 작성 당시 이력이다.

## 1. 목표·현재 상태

최종 수용: 2026-11-25 사용자 **“F19 수동 확인 완료”**를 수신해 F19-07과 전체 F19를 완료로 기록했다. 아래 대기 표현은 당시 이력이며 QA 원본에도 사용자 보고 근거로 반영했다. 새 검증/DB 작업·Git push는 수행하지 않았다.

사용자의 “다음 단계를 진행해줘.”에 따라 [순차 체크리스트 F19](../11-implementation-checklist.md#f19-층-관리)를 계획한다. 선행 F18과 UI02 v1.3은 사용자 확인까지 완료했다. 이번에는 문서·관련 코드 조회와 계획 작성만 수행했으며 구현 승인은 아직 받지 않았다.

목표는 운영자가 건물 상세에서 층을 등록·수정하고 정렬 순서를 관리하며, ACTIVE 회원이 운영 중인 건물의 층을 조회하는 것이다. [SPACE-02](../02-functional-requirements.md)·[Floor 도메인](../05-domain-and-data.md)·기존 [F18 계약](../contracts/F18-buildings-api.md)을 따른다. [계획](../../workflows/plan-feature.md), 승인 후 [구현](../../workflows/implement-feature.md)·[QA](../../workflows/qa-feature.md)·[자기 개선](../../workflows/self-improvement.md) Workflow를 적용한다.

현재 DB에는 Building/BuildingEvent만 있고 Floor는 없다. 기존 `BuildingService`의 인증·권한·잠금·현재 기한 재검사와 `BuildingPages.tsx`의 기본정보/위치/상태/이력 탭을 재사용한다. CSRF01의 무쿠키 동시 발급 잔여, UI01/OPS04 별도 대기는 이번 기능으로 해결·완료 처리하지 않는다.

## 2. 확정 정책과 승인 요청안

| 항목 | 구분 | 적용 내용 |
| --- | --- | --- |
| 조직·이용 | 기존 확정 | 한 회사, 승인된 ACTIVE 회원이 모든 운영 중 건물 이용. 전체 운영자/일반 회원만 유지 |
| 층 정보 | 기존 확정 | 건물별 자유 표시명·정렬 순서. B1·1층·별관 지원 |
| 필드 제한 | 승인 요청안 | 표시명 필수1~100 Unicode 코드포인트. 앞뒤/연속 공백 정리. 정렬 순서는0~9999 정수, 기본0, 작은 값 우선 |
| 같은 순서 | 승인 요청안 | 중복 순서 허용, 동일 값은 createdAt/id 오름차순으로 안정 정렬. 드래그 일괄 재정렬 대신 각 층의 숫자 수정 |
| 이름 중복 | 승인 요청안 | 같은 건물에서 공백 정리·영문 대소문자 무시한 이름 중복 차단. 다른 건물의 동일 이름 허용, B1/지하1층 등 별칭 자동 병합 없음 |
| 관계·삭제 | 승인 요청안 | 등록 후 소속 건물 변경 금지. DELETE·물리 삭제·층 자체 활성/비활성은 이번에 제공하지 않음. 잘못된 이름은 수정하고 미래 공간 참조는 FK Restrict로 보존 |
| 비활성 건물 | 승인 요청안 | 운영자는 층을 조회할 수 있지만 신규 등록/수정은 차단. 건물 재활성 후 변경 가능. 일반 회원에게 건물/층을 노출하지 않음 |
| 관리자 인증 | 기존 확정 | 관리 조회는 기존 MFA 완료, 변경은 fresh MFA·Origin/CSRF. RECENT/DEV_SESSION·Google+MFA·복구 제한 그대로 |

위 승인 요청안은 사용자 결정으로 선확정하지 않는다. 별도 정책 질문 없이 이 문서의 승인 여부로 검토할 수 있다. F20 회의실·상담실/예약/사진/운영 시간·공간 연결·대량 이동·일괄 정렬·삭제·개별 층 운영 상태는 제외한다.

## 3. DB·서버 설계

- `Floor`: UUID id, buildingId FK Restrict, name(100), nameKey(100), sortOrder, version(1부터), createdAt/updatedAt. `(buildingId,nameKey)` UNIQUE, `(buildingId,sortOrder,createdAt,id)` 목록 인덱스. DB에서도 순서 범위·양의 version을 제한한다.
- `FloorEvent`: UUID id, floorId/actorUserId FK Restrict, CREATED/UPDATED, previousVersion/nextVersion, changedFields, createdAt. 원문 이름/정렬 전후 snapshot·이메일·IP/UA·토큰은 복사하지 않는다. 기존 방식으로 append-only를 적용하며 운영 이력 조회 UI/API는 F34에 연결한다.
- Prisma + Prisma Migrate의 **추가 마이그레이션만** 사용한다. 기존 건물·회원·세션·MFA·감사 데이터와 권한/trigger를 보존한다. 환경별 실제 migration/role 처리·테스트 명령은 backend 소유자가 기존 도구를 확인해 확정한다. reset/db push/기존 migration 수정·새 seed/최초 운영자 변경은 금지한다.
- 작은 기능이므로 별도 인증 추상화나 광범위 리팩터링 없이 BuildingService에 층 전용 메서드와 필요한 최소 policy/controller를 추가한다. 동일한 권한/오류/트랜잭션 처리 경계를 재사용한다.
- 쓰기는 기존 User→MFA→정렬 Session→Building→Floor 잠금 순서, transaction 안의 현재 actor/authVersion/역할/세션/MFA 재검사를 유지한다. 건물 상태 잠금 뒤 ACTIVE 확인, 층의 buildingId까지 묶어 찾는다. UNIQUE 대기와 최종 쓰기 경계 뒤 기한을 재확인한다.
- PATCH는 expectedVersion을 먼저 검사한다. stale409, 동일 값 no-op200/버전·이력0, 실제 수정만 version+1/이력1. 건물 자체 version은 층 변경으로 증가시키지 않는다. 부모 상태 변경과 층 쓰기는 Building 잠금으로 직렬화한다.

## 4. API 계약안

승인 후 root가 `docs/contracts/F19-floors-api.md`를 확정하고 backend→frontend가 같은 필드/오류를 사용한다. 서버 DB 모델 전체를 응답하지 않는다.

| 경로 | 요청 | 성공 응답 |
| --- | --- | --- |
| GET /api/buildings/:buildingId/floors | limit?,cursor? | 200 `{items:[{id,buildingId,name,sortOrder}],nextCursor}` |
| GET /api/admin/buildings/:buildingId/floors | limit?,cursor? | 200 `{items:[{id,buildingId,name,sortOrder,version,createdAt,updatedAt}],nextCursor}` |
| POST /api/admin/buildings/:buildingId/floors | `{name,sortOrder}` | 201 `{floor:ManagedFloor}` |
| PATCH /api/admin/buildings/:buildingId/floors/:floorId | `{name,sortOrder,expectedVersion}` | 200 `{floor:ManagedFloor}` |

ManagedFloor는 위 관리 목록 항목과 같은 필드다. 소속 건물은 path로만 지정하고 body의 buildingId/id/version은 허용하지 않는다. query/body의 알 수 없는 키·잘못된 UUID·범위·문자열은400. 권한 검사 후 존재 여부를 조회한다. 일반 조회에서 비활성/없는 건물은 동일404 BUILDING_NOT_FOUND, 타 건물/없는 층은 동일404 FLOOR_NOT_FOUND다. 충돌은409 FLOOR_NAME_CONFLICT/FLOOR_VERSION_CONFLICT, 비활성 건물 쓰기는409 BUILDING_STATE_CONFLICT, 나머지401/403/429/503은 기존 envelope다.

목록 기본20/최대50, 정렬은 sortOrder/createdAt/id 오름차순이다. 서명 cursor는 건물·actor/일반/관리 조회 범위·정렬키에 묶고 다른 건물에서 재사용하지 못한다. 실시간 목록이므로 동시 정렬 변경 시 이전 페이지 snapshot을 보장하지 않으며 변경 후 첫 페이지부터 명시 새로고침한다. 조회/쓰기의 기존 인증 및 건물 요청 예산을 재사용해 endpoint별 추가 예산으로 제한을 우회하지 않는다.

일반 회원의 관리 API 접근·pending/rejected/정지·MFA 미완료·RECOVERY_ONLY 접근을 기존 서비스 규칙대로 차단한다. 층에 회원별 건물 권한이나 새로운 역할을 추가하지 않는다.

## 5. 화면·실패 대응

- 기존 `/buildings`, `/admin/buildings`의 선택한 건물 상세에 **층** 탭을 추가한다. 새 사이드 메뉴·별도 관리 페이지는 만들지 않는다. 기존 탭 키보드 이동과 현재 UI02 상단/두 모드 디자인을 유지한다.
- 일반 화면은 층 이름·정렬된 목록을 조회한다. 관리 화면은 목록과 층 등록 버튼, 각 행의 수정 진입을 제공하고 한 번에 등록 또는 수정 폼 하나만 표시한다. 표시명·정렬 순서를 별도 label로 구분한다.
- 탭 첫 선택에 조회하며 버튼은 새로고침 용도다. 빈 상태·로딩·권한/네트워크 오류·다음 페이지를 구분한다. 아직 공간이 없다고 예약/공간 수0을 위장 표시하지 않는다.
- 비활성 건물의 관리 목록은 읽기만 허용하고 등록/수정 불가 사유를 안내한다. stale409는 최신 목록 재조회 후 다시 확인하도록 하며 자동 덮어쓰기/쓰기 재전송은 하지 않는다. 응답 유실은 결과 불확실 상태로 처리하고 명시 조회로 확인한다.
- 건물/계정/권한/탭 변경 때 abort/generation으로 이전 응답·폼·관리 캐시를 분리한다. parent buildingId와 선택 floorId를 함께 검사해 다른 건물의 항목을 수정하지 않는다. 개발 중 가독성·2칸 들여쓰기·scope CSS와 기존 컴포넌트를 재사용한다.

## 6. 역할·작업 순서·도구

예상 backend7~9파일(Prisma/추가 migration/서버3~4/선택 test/문서), frontend4~5파일(층 UI/controller·기존 건물 탭 연결·선택 test/문서), QA3~4파일·공통 문서3~4파일이다. 실제 범위를 확인해 필요한 파일만 추가한다. 20개 안팎이지만 API/DB→UI 의존성이 있으므로 병렬 팀을 늘리지 않고 **backend→frontend→독립 QA 직렬 인계**한다. 역할 간 계약 인계만 필요하다.

| 단계 | 실제 담당·추천 모델 | 쓰기·결과 |
| --- | --- | --- |
| 1 | root · 현재 주 세션 모델 | 승인·공통 계약·판정·수동 안내·체크리스트 |
| 2 | 기존 backend_f08_resume · GPT-6.1 Sol high | backend/**만: migration·서비스·선택 테스트·QA API/fixture 준비·인계 |
| 3 | 기존 frontend_f08_resume · GPT-6.1 Sol medium | frontend/**만: 건물 상세 층 UI·연결·선택 테스트·QA 웹/인계 |
| 4 | 기존 qa_f08 · GPT-6.1 Sol high | qa/**만: 추가 API/관계·브라우저 경계·증거/회차 원본 |

같은 파일은 활성 작성자1명만 수정한다. frontend는 backend의 확정 DTO와 실제 명령/서비스 인계 후 구현한다. root는 역할 코드/테스트를 대신 수정하지 않으며 담당자는 폴더 밖 간접 쓰기도 하지 않는다. 기존 UI02/CSRF01 등 미커밋 변경을 보존한다.

실행 도구는 기존 역할 package.json/Prisma 도구·Node/Chrome를 사용한다. backend `pnpm build`, 새 선택 테스트 `node --test dist/tests/<실제F19파일>.js`, 기존 DB 도구의 test 대상 migrate/deploy·단일 기능 QA driver, frontend `pnpm typecheck`·해당 test 파일만의 Node 선택 실행·`pnpm build`를 기준으로 한다. 존재하지 않는 명령/서비스를 가정하지 않고 담당자가 실행 전 실제 인자·테스트 DB·쓰기 경로를 확인한다. 새 의존성·루트 workspace/잠금·러너 교체는 없다.

QA 서비스는 기존 전용 API3001/웹5174·test DB를 역할 소유자가 준비/정리한다. 실제 포트 충돌·cwd/PID·권한 맥락을 확인하고 사용자3000/5173/9229를 종료하지 않는다. test DB 준비/합성 fixture는 backend 소유이며 dev 적용은 테스트 통과 후 기존 데이터 보존 검사와 함께 수행한다. dev migration 전에 사용자 backend가 실행 중이면 중지 요청을 받은 뒤 진행하고 재시작 시점을 안내한다. Docker 시작이 필요하면 기존 승인된 test DB 구성/볼륨만 사용하며 사전 가동 상태를 확인해 불필요한 재시작을 피한다.

OPS04 시작 경계 미종료로 독립 정량 집계 불가는 유지한다. 원본 로그 스캔/강제 종료/중복 collector 없이 `.cache/usage/F19/analysis.md`에 역할·실제 재작업·검증된 개선만 남기고 토큰/절감률을 추정하지 않는다.

## 7. 검증·수용 기준

| AC | 한정 검증 |
| --- | --- |
| F19-01 | migration/test·dev 보존 적용: 기존 데이터·권한/trigger·세션 변경 없음, Floor/FloorEvent 추가와 FK/UNIQUE/check 정상 |
| F19-02 | 등록/수정·B1/별관·순서/같은값 tie·건물별 이름 중복·동일값 no-op·stale409·다음 페이지/cursor 범위 |
| F19-03 | 일반/관리 DTO·권한·Origin/CSRF·MFA/fresh/복구 제한·타 건물 관계·비활성 건물 조회/쓰기 경계 |
| F19-04 | 같은층 동시 수정/중복명1승자·부모 비활성 경합·대기 뒤 세션/MFA 기한 재검사, 실패 시 행/이력 rollback |
| F19-05 | 건물 상세 층 탭 최초 자동조회·등록/수정·빈값/오류/409·응답 유실/지연·건물/계정 전환의 이전 상태 차단 |
| F19-06 | Light/Dark·1440/360의 목록/폼/탭 정렬·긴 표시명·키보드/focus. 대표 PNG 최대4장, 나머지는 실제 DOM 검사 |
| F19-07 | IntelliJ 사용자 실제 등록/정렬 수정·일반 조회 확인 후 완료 |

개발 단위/실제 PG·API 검사 결과를 QA가 재사용한다. QA는 통합·관계/시간·UI 실패 경계 중 개발에서 확인하지 않은 부분을 추가하고 전체 auth/Google/MFA/UI02/CSRF01 suite를 반복하지 않는다. mock·실PG·실브라우저·사용자 수용을 구분한다. 최초 build 전에 스키마/DTO/대역 타입과 DB transaction timeout에 맞춘 잠금 대기 fixture를 대조한다.

원본은 `qa/reports/F19/runs.md`, QA 한 명이 개발/독립 검증 회차를 함께 기록한다. 동일 검증 최초 실패 포함3회·자동retry0·성공 후 종료, 실패 원인 최소 수정 뒤 필요한 부분만 다음 회차로 실행한다. 4차 이상은 원인/기존결과/다음조치/범위/횟수/예상시간을 제시해 별도 사용자 승인을 받는다. 담당자·명령·테스트명으로 회차를 초기화하지 않는다. 마스킹한 합성 fixture만 사용하고 실제 사용자 비밀번호/토큰·쿠키·OTP·이메일을 증거에 복제하지 않는다.

## 8. 위험·복구·승인 요청

주요 위험은 타 건물 floorId 혼용·권한 확인 전 존재 노출·상태/동시 수정 경합·기한 만료 후 쓰기·이전 건물 UI 응답 혼입이다. 부모/자식 관계 조건·트랜잭션 잠금·현재 actor/기한 재검사·generation을 검증한다. 기존 도구/서비스/통과 증거를 재사용해 반복 준비·전체 테스트 재실행을 줄인다.

추가 migration은 test에서 먼저 검증하고 dev 적용 직전 기존 schema/role/건물·회원 데이터 보존 상태를 비교한다. 실패 시 기능 실행을 중단하고 로그/적용 상태를 확인한다. DB reset·강제 rollback·기존 migration 재작성은 하지 않으며, 데이터 파괴가 필요한 복구는 별도 계획/승인을 요청한다. 소스 복구도 이번 소유 변경에 한정하고 다른 미커밋 작업을 덮어쓰지 않는다.

**승인 범위는 PLAN-023 v1.0 F19 전체 범위**다. 위 승인 후 소스/테스트·설정 작성, 테스트 환경 준비·마이그레이션·검증을 수행한다. 공개 배포·외부 비용/전송·실계정 변경·Git commit/push·다음 F20·QA 초과 실행은 포함하지 않는다.

## 9. 실행 인계

후속 정책 기록(D-76): F19 구현 후 사용자가 향후 회의실·상담실 연결 단계에 층 삭제를 허용하고 관련 모든 데이터를 cascade 삭제하도록 요청했다. 현재 v1.0의 삭제 제외는 당시 구현 범위로 보존한다. F20 상세 계획에 이 정책과 실제 관계/범위·migration·검증을 포함하며, 이 문서 수정만으로 현재 코드/DB 삭제 권한을 변경하거나 데이터를 삭제하지 않는다.

착수 확인: 기존 QA PostgreSQL은 healthy/15433으로 재시작하지 않는다. 사용자 backend3000/debug9229 실행을 확인해 개발 DB 적용은 보류했고, 2026-11-25 사용자 **“IntelliJ 백엔드를 중지했습니다”**를 수신했다. test 검증 통과 후 적용 직전 포트를 다시 확인하고 dev 추가 migration·기존 데이터/권한/trigger 보존 검사를 수행하도록 backend에 인계했다. 이 중지 확인은 에이전트의 사용자 프로세스 종료나 조작을 허용한 것이 아니다. 프론트엔드/QA 구현은 backend API 확정 인계 후 직렬로 시작한다.

backend 완료: [실제 인계](../../backend/docs/f19-floors.md)에 따라 Prisma 생성1/build1/선택3건1/test migration1/실제 HTTP1/dev migration1이 모두 최초 PASS했다. 현재 기존 데이터·권한/제약/trigger·F01/F02 보존, 부모 상태 및 층 잠금의 실제 waiter/기한 후 실패·원자성/정렬·관계·버전·최소 DTO를 확인했다. 실패/통과 반복·전체 auth suite 재실행은 없다. 실제dev 적용은 2026-11-25T06:42:04.581Z이며 사용자 백엔드 재실행 가능을 안내했다. build1 source/dist 동결, 소유 QA API3001/PID71642(wrapper71640)/exec44822 ready200으로 frontend에 계약과 함께 인계했다. frontend 구현·독립 QA·사용자 수용은 아직 진행 전/진행 중으로 구분하며 전체 완료가 아니다.

frontend 완료: [실제 인계](../../frontend/docs/f19-floors.md)에 따라 타입1·build1 PASS, 선택9건 중8건은 최초 PASS·제한 계정 대역1건은 상태 조합을 고친 해당 항목만2차 PASS했다. 제품 코드 결함으로 판단하거나 통과8건/타입을 반복하지 않았다. 관리5탭/일반2탭의 층 화면·단일 폼·오류/관계/캐시 보호를 구현하고 source를 동결했다. 빌드는 기본500kB chunk 권고를 약3.79kB 넘는 경고가 있지만 exit0이며 이번 범위에서 번들 설계 변경·재빌드를 추가하지 않았다. 소유 웹5174/PID76683/exec84313 ready70ms를 backend API와 함께 독립 QA로 인계했다. [수동 확인 안내](../f19-intellij-check.md)를 작성했고 실제 브라우저/추가 경계·사용자 수용은 아직 대기다.

독립 QA 결과: [회차 원본](../../qa/reports/F19/runs.md)의 API3그룹·브라우저1묶음이 각각 최초 PASS했다. 동명/같은층·다른층 변경 경합의1승자, 최종 actor/제한/IDLE 실제 잠금·커서/Origin/CSRF를 추가 확인하고 소유 fixture/baseline을 정리했다. UI는 층 탭 자동조회·단일 폼·409/503/부모 상태 변경·건물/계정 전환 취소·일반/비활성 읽기 전용과1440/360×Light/Dark PNG4장 직접 검토를 통과했다. 취소 뒤 late 응답은 CDP가 거절했으므로 실제 DOM 도달을 증명했다고 확대하지 않는다. 실PG/API와 대역 브라우저 검증은 구분한다. backend 소유API3001은 정상 종료/listener없음을 확인했다. **구현·필수 독립 검증 완료, F19-07 IntelliJ 사용자 수용 대기**이며 전체 완료 체크는 보류한다. Git stage/commit/push는 수행하지 않았다.

정리·개선: frontend 소유 웹5174/PID76683도 SIGTERM 정상 종료·exec84313 exit143/listener없음을 확인했다. 사용자3000/5173/9229는 조작하지 않았다. [제한 계정 대역 개선 기록](../lessons-learned.md#f19-fixture-01-제한-계정-대역은-전체-상태-조합을-유지)을 구현 Workflow에 반영했고 비추적 `.cache/usage/F19/analysis.md`에 역할별 실제 검사·불필요한 재실행 방지와 정량 집계 불가를 기록했다. 실제 토큰 수치·절감률은 만들지 않았다.
