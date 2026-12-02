# F22 운영 시간·휴무 QA 원본

기준: [PLAN-032 v1.0](../../../docs/plans/PLAN-032-F22-operating-hours-and-closures.md), [F22 API 계약](../../../docs/contracts/F22-operating-hours-api.md), [AC-O01~08](../../../docs/07-delivery-and-acceptance.md#f22-운영-시간휴무-수용-기준), [QA 지침](../../AGENTS.md), [QA Workflow](../../../workflows/qa-feature.md). 이슈 [#54](https://github.com/cheolho37773/space-hub/issues/54), 배정 브랜치 `feat/54-operating-hours`, 기준 dev `fc3c0b8703a1789796dc09034cfb23ad32698a63`. 원래 프로젝트 `/Users/jason/IdeaProjects/toy_project/space-hub`만 사용하며 backend→frontend→QA 실제 실행은 직렬이다. QA 담당 `/root/qa`의 쓰기 범위는 `qa/**`다.

## 현재 판정·승인 경계

**구현 및 자동 검증 완료 / 사용자 IntelliJ 수용·push 별도 대기.** backend 개발 검사·실제 DB/SQL 경계·독립 API2·승인된 브라우저4차 PASS. 초기 실패와 회차는 아래 보존한다. root 단일 담당 예외 승인 후 직접 검증했으며 독립 역할 에이전트가 수행했다고 표시하지 않는다.

- 사용자 기본 정책은 매일24시간·휴무 개별 등록이다. PLAN-032 v1.0 제시 뒤 사용자 **“진행해줘.”**(2026-12-02) 응답으로 추가형 DB/migration·제한 공용 DB 도구·API·UI·검증·문서를 승인했다. 최종 push·외부 전송/배포·QA 초과 실행의 승인이 아니다.
- Asia/Seoul 고정, 기본 건물7일00:00~24:00·공간INHERIT, 건물/공간 휴무 우선·교집합·반열림 경계를 검증한다. 실제 예약/검색/시간표·점검·공휴일 연동은 제외하며 운영정책 결과를 예약 충돌 검사 완료로 표시하지 않는다.
- DB는 기존 공용 `127.0.0.1:15432 / space_hub_dev` 하나다. root가 소유 PostgreSQL18.7·볼륨/네트워크 정상 gate를 확인했다는 인계를 받았으며 QA가 재조회하지 않았다. 별도 shadow/test DB·스키마/컨테이너·전역 초기화·기존 testdriver의 dev 치환은 금지한다.
- backend의 기능 전용 난수 합성 회원/운영자/세션/MFA·메모리 합성 키·합성 건물/층/공간 fixture 준비가 예정돼 있다. 이는 현재 생성/정리 완료 증거가 아니다. 실제 사용자·비밀·계정/MFA·기존 건물/사진은 읽거나 변경하지 않는다. fixture 소유 ID와 정리 경계가 확인되기 전 실제 검증을 실행하지 않는다.

## 회차·실행 원본

각 동일 검증 범위는 최초 실패/환경 실패 포함 최대3회·자동retry0이다. owner의 실제 명령·대상·시각·결과·누적 회차를 인계받고 통과한 범위는 반복하지 않는다. 역할/명령/채팅/테스트 이름으로 상한을 초기화하지 않으며, 기존 F21/UI03 범위를 새 이름으로 재실행하지 않는다. 아래 범위는 준비용 분류이며 같은 결함이나 겹친 검증을 별도 예산으로 나누지 않는다.

| 검증 범위 | 현재 누적 실행 | 상태·후속 증거 |
| --- | ---: | --- |
| backend F22 DB도구 구문·순수대역 검사 | 각 최초1회 회수 | `node --check scripts/f22-db.mjs` exit0, `node --test --test-concurrency=1 tests/f22-db.test.mjs` exit0·2/2 PASS·runner81.457584ms·실DB0·자동retry0 |
| backend generate 준비/실행 | 준비2회·Prisma 실행1회 | 준비1은 Docker gate 실패·Prisma 진입0, 단독 승격2에서 실제 generate1회 PASS·DB쓰기0 |
| backend build | 1 | FAIL exit1·2026-12-02T01:09:06Z 시작·chunk b486a9, 최소 수정 중·build2 예정(미실행) |
| backend 순수 정책·서비스 실제 검사 | 0 (root 인계 기준) | NOT_RUN, DB도구 대역2/2 PASS와 구분 |
| 추가형 migration status 준비 | 회수1건 + 앞선 준비요청 실행불명 | status exit1·F22_DB_STATUS PENDING, 적용17·F22만pending·DB쓰기0(root 인계). 아래 준비 이력 참조 |
| migration deploy·실 DB 보존/제약·동시성/rollback | 0 (root 인계 기준) | NOT_RUN, status PENDING을 deploy/기능 PASS로 확대하지 않음 |
| frontend transport/상태·삭제 영향·typecheck/build | 미인계 | NOT_VERIFIED, backend 확정 인계 뒤 frontend 검증 대기 |
| 독립 API/권한/경계·삭제 연동 | 0 | NOT_RUN, fixture/서비스·owner 결과·root 신호 전 실행 금지 |
| 독립 브라우저/전환·대표시각/키보드 | 0 | NOT_RUN, 통합 source/DTO/서비스·fixture·root 신호 전 실행 금지 |

명령은 실제 구현/실행 도구가 인계된 뒤 확정한다. 예정 명령을 실행 증거로 쓰지 않는다. 실패 시 정확 단계·안전 오류·원인·owner 최소 수정·영향 범위 재검증을 연결한다. 통과하면 즉시 종료하며4회차 전 사용자 추가 승인이 필요하다.

### 2026-12-02 준비 요청·회수된 실제 결과

다음은 root/backend 인계 증거이며 QA가 명령을 실행하거나 중단된 요청을 재시도하지 않았다. 준비 요청의 도구 대기시간은 실제 프로세스 실행시간/검사 duration으로 해석하지 않는다. 개별 인계된 시각 외 정확 UTC 시작/종료시각은 미수집으로 유지한다.

| 순서·종류 | 요청/회수 | 상태·실행 여부·판정 |
| --- | --- | --- |
| 초기 Docker 권한 도구 배치 | 요청 뒤 약412초 후 사용자 중단 | 도구 배치의 실제 실행 여부 불명. cell/session·최종 실행 결과가 회수되지 않은 준비 이력이며 PASS나 실행0으로 판정하지 않음 |
| backend f22-db status 승격 승인 도구 배치 | 요청 뒤 약243초 후 `aborted user` | cell/session 미회수·실제 실행 불명. 실제 status 실행/미실행·성공/실패 횟수를 임의 확정하지 않음 |
| 후속 root 읽기 gate | 기존 Docker healthy·PostgreSQL18.7·15432·소유 volume/network 회수 완료 | 현재 준비 gate의 실제 회수 결과. 앞선 불명 요청의 성공/미실행을 소급 증명하지 않음 |
| 회수된 F22 status | `node scripts/f22-db.mjs status dev`, session86548 | exit1·event `F22_DB_STATUS`·상태 PENDING·applied17·F22만pending. 적용 전 의도된 정상 준비 상태이며 제품 결함 FAIL이나 migration PASS로 표시하지 않음. DB쓰기0은 root 인계 |
| backend 첫 구문 검사 | `node --check scripts/f22-db.mjs` | 최초1회 exit0 PASS |
| backend 첫 순수 대역 검사 | `node --test --test-concurrency=1 tests/f22-db.test.mjs` | 최초1회 exit0·2/2 PASS·runner81.457584ms·실DB0·자동retry0 |
| generate 준비1 | `use_default` 경로, 정확 명령/시각 미인계 | Docker gate `F22_DB_DOCKER_OWNERSHIP_INVALID`로 실패·Prisma 진입 전. 실제 generate 성공 회차로 세지 않지만 환경 준비 실패 이력은 보존 |
| generate 단독 승격2 | cell `g2:102`, session16047 | exit0·`F22_DB_SUCCESS`·operation generate·previousApplied17·shadowConnected false. 실제 Prisma generate는 최초1회 PASS, DB쓰기0. 정확 명령/시각은 미인계 |
| backend build1 | 시작2026-12-02T01:09:06Z·chunk b486a9, 정확 명령/종료시각 미인계 | exit1 FAIL. TS6 unknown narrowing의 const never 함수 처리·분기 mode 참조·Request 대역 타입·day union 타입 문제. owner 원인 기반 최소 수정 중, build2는 예정이며 PASS로 표시하지 않음 |

실행불명 준비 요청의 회차를0으로 지우거나 실제 검사와 이중 집계하지 않는다. 추가 증거가 회수되면 원래 요청과 연결해 누적을 보정하며 역할/도구 변경으로 상한을 초기화하지 않는다. DB도구 대역2/2 PASS는 재실행0이다. 실제 generate와 build1 결과는 위와 같고 정책/서비스 실제 검사·DB deploy·독립 API·브라우저는 미실행이라는 root 인계를 받았다. QA 실행 금지 gate를 유지한다.

## 수용 기준별 검증 계획

| AC | 검증할 경계 | owner 증거와 구분할 독립 확인 |
| --- | --- | --- |
| AC-O01 | 기존/신규 건물24시간7구간·공간INHERIT version0·불필요한 복제 없음 | migration/생성 원자성 증거 재사용; 합성 대상 관리/회원 응답과 첫 공간 저장 결과 대조 |
| AC-O02 | 건물휴무/공간휴무 우선·상속/자체표 교집합·해제 복원 | 건물휴무를 공간표로 열 수 없음, 직접 closures와 상속 availability 차이, CLOSED/OUTSIDE_HOURS/null 구분 |
| AC-O03 | 엄격 HH:mm/실재 날짜·KST 자정/월말/윤일·반열림 | 24:00은end만·역전/중복/겹침400·인접병합·정규화전 요일4/전체28상한·1~31일양끝·등록오늘~366일양끝·과거조회/해제·숫자문자열/unknown필드/GETbody거절 |
| AC-O04 | 실제 승인상태/세션·SUPER_ADMIN/MFA·Origin/CSRF·부모관계 | 익명/정지/권한·잘못된부모·회원비활성404/운영자NOT_OPERATING·잠금뒤세션/기한 재검사, 응답/로그 최소 공개 |
| AC-O05 | policy version0 최초생성·주간표/휴무 동시변경·원자성 | 한쪽만성공/409 OPERATING_POLICY_CONFLICT의 실제 HTTP envelope·동일요청no-op도version검증·부분정책/구간/이력없음·일관snapshot |
| AC-O06 | manifest count4종·경고·정책변경과삭제경합 | 최신영향/기존count/hasRelatedData·stale토큰거절·확인기한·같은대상cascade·다른합성/기존대상 보존·실패rollback |
| AC-O07 | 로딩/상속/휴무/error/conflict·취소·대상/계정전환 | 취소쓰기0·명시저장만·성공뒤서버기준·conflict초안유지/최신조회·늦은응답비노출/요청취소·로그아웃초안폐기·자동쓰기재시도0 |
| AC-O08 | 단일공용DB·합성fixture소유/정리·사용자수용분리 | 실제Auth gate/모의입력/실DB/합성API UI를구분·소유ID/정리/잔여안전확인·IntelliJ/실제사용자수용미검증유지 |

브라우저 계획은 건물 기존4탭 유지·건물 기본정보/공간 펼친 상세의 운영정책 구역·관리/회원 읽기전용·상속/자체표/상위제약·label/오류연결·실제 키보드·1440/360 Light/Dark 대표 화면을 포함한다. 캡처와 브라우저 실행은 별도 신호 뒤 필요한 최소 범위로 한정하며 현재0이다. API 대역이면 합성 API임을 명시하고 실제 서버 저장/인증 PASS로 확대하지 않는다.

## 실행 전 필수 인계·안전성

1. backend가 최종 DTO·필터의 새409허용·잠금 순서(actor→building→floor→space→policy)·migration/실DB·순수/보안 검사 결과·실행 범위/회차를 인계한다. frontend가 같은 source/DTO의 transport·UI/삭제경고·typecheck/build 결과를 인계한다. owner가 통과한 동일 검증을 독립성만을 이유로 반복하지 않는다.
2. 실 DB fixture는 자기 난수 소유ID·생성/정리 순서·실제사용자 불간섭·잔여/보존 확인 방법을 명시한다. 실제 AuthService/guard·MFA/CSRF 경계의 어느 부분이 실제 구현이고 어느 부분이 메모리/대역인지, actor 반환/권한 판단 우회 여부를 설명해야 한다. 비밀/계정/세션 원문 대신 안전한 역할/상태/boolean·합성 리소스 소유 ID만 전달한다.
3. 정리는 manifest에 있는 자기 fixture만 대상으로 하며 제품 삭제경로/승인된 owner 도구와 참조 순서를 확인한다. 접두사/날짜/범위 추정의 일괄삭제·전역rate/session 초기화·기존사진/키 정리는 하지 않는다. 공용IP rate budget·cleanup worker가 다른 작업/사용자에 미치는 영향도 owner/root가 조율한다.
4. migration 쓰기와 fixture/실API쓰기는 backend 소유·root 직렬 gate를 따른다. `db:prepare`, migrate dev/create/reset·shadow·새DB를 실행하지 않는다. QA가 다른역할 cache/보고서를 생성하는 도구는 owner와 먼저 조율한다. 부적절한 dev 일괄치환이나 가짜 Auth/DB 성공을 대체 경로로 사용하지 않는다.
5. 서비스 기동 전 비점유·소유PID/cwd/포트·로그/세션·종료책임과 최종 source 정합을 인계받는다. 기존 API43121/웹43122/DB15432 계약을 기본으로 하되 인계되지 않은 listener나 새로운 endpoint를 가정하지 않는다. 사용자의 기존 Run은 임의 종료하지 않는다. 양owner 검증/서비스 gate와 root의 통합 실행 신호가 모두 갖춰져야 QA 실검증을 시작한다.
6. 실행 중 고정 단계·요청 종류/status/허용 오류코드·DOM준비boolean/count를 남기고 원문body/SQL/env/파일명/이메일/키/OTP/쿠키/토큰은 저장하지 않는다. native fetch 수신자·DTO/MIME·정확 선택자·요소표시/활성·최종응답 준비를 첫 실행 전에 읽기로 대조한다. 실제 취소event와 늦은응답 비노출을 구분한다.

## 미완료·사용자 인계

현재 회수된 PASS는 DB도구의 구문/순수 대역 검사와 실제 Prisma generate다. backend build1은 실패해 owner가 원인 기반 최소 수정 중이며 기능 구현 검증·migration 적용/보존·실fixture 정리·브라우저/서비스 종료는 미완료다. 최초 준비에서 정책/계약의 즉시 차단 충돌은 발견하지 못했으며 fixture의 실제Auth/정리 경계와 구체 실행 도구는 owner 인계 시 확인한다. 계약 표현 세부와 실제 구현이 달라지면 root/backend에 요청하고 정책/보안/범위를 QA가 임의 변경하지 않는다.

최종 root 보고에는 기존 IntelliJ backend `start:dev`→frontend `dev`·API43121/웹43122·테스트건물에서24시간확인→휴무등록→공간상속/교집합확인→회원조회→휴무해제의 기대값·종료책임을 실제 구현과 대조해 포함한다. 사용자 실제 로그인/MFA·IntelliJ·화면 수용과 자동/대역 검증을 구분하며 F20/F21의 남은 수용을 자동완료하지 않는다. 최종 push는 root의 별도 승인 절차다.

QA는 별도 사용량 원문/비밀을 수집하거나 미확인 수치를 추정하지 않는다. 기능/역할 메타데이터는 root가 관리한다.

## Root 단일 담당 전환 이후 실제 결과

사용자 “허용 — 단일 담당으로 마무리” 선택으로 이번F22의 남은 backend/frontend/qa 수정·검증을root가 직접 처리한다. 기존 역할은 종료 상태, 기존 회차 유지. 앞의 예정/미인계 상태는 아래 인계 결과로 갱신한다.

- backend build2·정책/서비스12·deploy1·verify1 PASS. verify는 기존36표 안전집계·정확SQLSTATE11·resource version·cascade를 확인 후rollback, 기존건물0건으로backfill실적0이라는한계 유지. source 인계는 backend/docs/f22-operating-hours.md.
- frontend typecheck1/build1 PASS. 선택묶음1은11/12 PASS, 회원 인증 대역의 assurance/MFA 불일치1건 FAIL; 그 항목만 정상MEMBER/PASSWORD_ONLY/NONE MFA로 정합 후2차1/1 PASS. 성공범위 재실행0.
- API1: qa/reports/F22/api-1.json. 기본7일24시간·공간lazy상속 PASS 후 합성admin proof 만료로 MFA_FRESH_REQUIRED, 요청12건. 실제제품보호 유지.
- API2: qa/reports/F22/api-2.json. 준비·실행·정리를묶은backend/scripts/f22-api-check.mjs 2,80요청PASS; 기본조회는API1근거REUSED. 권한/MFA/Origin/CSRF·입력·교집합·휴무·동시최초생성·정책/휴무경합·삭제stale/race PASS. 실제사용자로그인/MFA수용을뜻하지않는다. 양fixture cleanupComplete=true.
- UI1/2/3: qa/reports/F22/browser-{1,2,3}.json 모두FAIL, 실제API전송0·DB쓰기0·캡처0.2/3의실패는keyboard-edit-cancel에서editors0,focus true,읽기상태버튼노출·오류알림0으로관측. pointer 편집취소쓰기0에는도달했고이후시나리오는미도달.3차rawKeyDown정합도동일실패.원인미확정,추가실행금지.

추가1회 제안과원인후보·안전한관측계획은 PLAN032§10에기록했다. 승인전수정/브라우저재실행은없다. F22전체완료는아직아니다.

## 최종 판정

사용자 “추가 1회 승인” 선택으로 PLAN032§10의 UI4차를 허용받았다. `node scripts/f22-browser.mjs 4` 최초4차1회 PASS, 추가한도 소진 후 재실행0. 창 bringToFront·focus 후 세션 준비·기존 F20 Enter 문자 인자와 안전 이벤트 관측을 함께 보완했다. 키보드 구간의 세션 GET 증가0, keydown→수정click→keyup 순서를 관측했고 편집 유지/취소쓰기0을 확인했다. 개별 보완 중 하나만 이전 실패 원인이라고 확정하지 않는다.

브라우저4차: 키보드 Enter·휴무 상속·공간 설정·409 초안 보존/명시 재조회·회원 읽기전용·대상 전환취소3건 PASS. 모든 API는 전송 전 합성 대역으로 처리, 실제 API 전송0/DB쓰기0. 실제 API2의80요청 PASS와 구분한다. 1440/360·라이트/다크 대표4PNG를 root가 직접 열어 확인했고 가로 넘침 없음·입력 label 연결을 관측했다. 원본은 browser-4.json과 qa/artifacts/F22/*.png(비추적)이다.

실제API fixture1/2 cleanupComplete=true. 마지막 fixture residual 조회는 users/sessions/factors/credentials/buildings/floors/spaces/policies/windows/closures/events 모두0·clean=true·exit0이었다. 검증용 Vite PID98328은 본인frontend cwd 확인 후 SIGTERM, session6847 exit143. 이전 준비 서버도 각각 종료했고 본인 Chrome 프로필은 러너 종료시 정리했다. 최종 포트해제는root 완료기록과 함께 확인한다.

미검증: 사용자의 실제 IntelliJ Run/Debug·로그인/MFA·회사 실제 리소스 수용. 기존 건물0건이므로 기존 데이터 행에 대한 backfill 실적0, 신규 건물 기본정책은 실제 API로 확인했다. F20/F21 등 기존 수용 미완료는 이번에 마감하지 않는다. 최종push는 별도 승인 전 실행하지 않았다.
