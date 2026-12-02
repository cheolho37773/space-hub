# PLAN-032 — F22 운영 시간·휴무

버전 **v1.0** · 작성일 **2026-12-02** · 작성자 orchestrator · 상태 **구현·자동 검증 완료 / 사용자 수용·push 승인 대기**

정책 선택: 사용자가 “매일 24시간, 휴무는 개별 등록”을 선택했다. 기본 운영 정책 선택이며 아래 상세 구현계획 승인과는 구분한다. 2026-12-02 사용자가 이 v1.0 계획 제시 직후 “진행해줘.”라고 답해 전체 범위 구현을 승인했다. 최종 push는 별도 승인 대상이다.

## 1. 목표·기준·범위

기준 커밋 `fc3c0b8`(dev), [체크리스트 F22](../11-implementation-checklist.md#f22-운영-시간휴무), SPACE-05, Q-03, D-72, [계획 Workflow](../../workflows/plan-feature.md), [팀 가이드](../agent-teams-guide.md). 기존 F20/F21은 구현·검증 기록과 남은 실제 IntelliJ 수용을 구분하며 이번에 자동 완료 처리하지 않는다.

건물의 주간 운영 시간·날짜별 휴무와 공간의 예외를 관리하고, 회원 조회 및 이후 F23~F25가 재사용할 단일 서버 판정 함수를 제공한다. 기존 건물과 신규 건물의 기본은 매일24시간, 공간은 건물 정책 상속이다. 특정 휴무일은 운영자가 직접 등록한다.

포함: 운영정책 저장·조회·편집, 날짜별 적용 결과, 시간 경계/권한/동시성, 종속 데이터 삭제 경고와 cascade 연동, 공용 dev DB의 추가형 migration, IntelliJ 인계.

제외: F23 검색·F24 시간표·F25 예약 생성의 실제 구현, F32 점검 구간/예약 차단, 공휴일 API·자동 캘린더, 반복 예약, 예약30분·최대2시간·30일 사전 규칙 편집, Slack·외부 전송·배포. 기존 예약은 아직 없어 변경 영향/자동 취소 기능도 추가하지 않는다.

## 2. 확정 정책·승인 요청할 세부 제안

| 항목 | 상태 | 처리 |
| --- | --- | --- |
| 기본 운영 | 사용자 확정 | 매일24시간; 휴무는 날짜별 개별 등록. 공휴일 자동 연동 없음 |
| 시간대 | 기존 확정 D-72 | Asia/Seoul 고정. 서버 UTC와 한국 날짜를 혼동하지 않음 |
| 건물 기본/공간 예외 | 이번 설계 제안 | 공간은 상속 또는 자체 주간표. 공간 유효 시간은 건물 시간과 교집합이며 건물 휴무를 공간 설정으로 열지 못함 |
| 날짜별 예외 | 이번 설계 제안 | 각 대상의 특정 한국 날짜를 종일 휴무로 등록/해제. 공휴일도 직접 등록. 날짜별 특별 영업시간·자정 넘는 단일 구간은 제외 |
| 시간 입력 | 이번 설계 제안 | 요일별 휴무 또는 최대4개 구간, HH:mm 1분 단위. 24:00은 종료에만 허용. 겹침/역전/중복 거절. 예약 단위30분 규칙과 별개 |
| 우선순위 | 이번 설계 제안 | 건물/층/공간 비활성→건물 날짜휴무→공간 날짜휴무→건물 주간표∩공간 주간표(상속은 제한 없음). 미인증/권한없음은 정책보다 먼저 거절 |
| 날짜/요청 상한 | 이번 설계 제안 | 날짜 YYYY-MM-DD 엄격 검증; 하루 조회와 최대31일 조회; 범위별 휴무 조회도31일. 휴무 개별 등록은 오늘부터366일 이내, 과거 기록 조회/명시 해제 가능 |

주간표가 자정을 넘으면 두 요일로 나눠 입력한다. 구간은 [시작,종료)이며 종료 시각과 같은 다음 구간 시작은 겹침이 아니다. 당일24시간은00:00~24:00이다. 인접 구간은 정규화해 하나로 합친다. 특정 구간 전체가 유효 시간 안에 포함되는지 판단하며 빈 구간/잘못된 날짜를 열림으로 취급하지 않는다. 일자를 넘는 예약 판단은 매 한국 날짜의 구간을 나눠 모두 검사한다.

## 3. 백엔드·DB·공유 계약 설계

### 저장·일관성

`OperatingPolicy`는 건물 또는 공간 중 정확히 하나를 대상으로 FK·unique·CHECK를 둔다. mode=WEEKLY/INHERIT(건물은WEEKLY), version·updatedAt을 가진다. 주간 구간은 `OperatingWindow(policyId,weekday,startMinute,endMinute)`로 저장하며 요일0~6·0≤start<end≤1440·일요일 등 요일 매핑을 계약에 고정한다. 정책행 잠금 후 구간 전체를 교체해 중복/겹침 검사를 우회하지 못하게 한다.

`OperatingClosure(policyId,date)`는 한국 날짜 DATE·복합unique·최소 생성 메타데이터만 저장한다. 자유문구/개인정보는 수집하지 않고 회원 화면은 “휴무”만 표시한다. `OperatingPolicyEvent`는 정책FK·actorFK·action·version·최소 변경필드·시각을 기록하며 원문 회원/인증정보를 담지 않는다. 대상 삭제는 policy→windows/closures/events까지cascade, actor 삭제 제한은 기존 관례를 따른다.

기존 건물은24시간7개 구간과 정책행을 추가형 migration으로 채우고 기존 공간은 명시 정책행 없이 상속한다. 신규 건물 생성 시 같은 기본값을 트랜잭션 내 생성한다. 공간은 첫 수정 때 정책을 생성한다. 기존 건물/층/공간/사진·회원 데이터와 비밀은 수정하지 않는다.

잠금 순서는 기존 actor→building→floor→space를 유지하고 그 뒤 policy행을 잠근다. version 일치 검사, 변경 시 policy버전과 대상 resource버전을 함께 증가시켜 기존 삭제 준비 토큰을 무효화한다. 병렬 최초생성은 상위행 잠금+unique로 직렬화한다. 정책 변경·휴무 등록/해제·최소 이력을 하나의 트랜잭션으로 처리한다. 삭제 manifest에 정책/구간/휴무/이력 수와 결정적 snapshot을 포함해 경고 DTO·frontend 삭제 문구도 갱신한다. 다른 건물과 독립 사진 저장소 원본은 건드리지 않는다.

### API 제안 (최종 계약 원본은 승인 후 docs/contracts/F22-operating-hours-api.md)

대상 경로는 `buildings/:buildingId` 또는 `buildings/:buildingId/floors/:floorId/spaces/:spaceId`다. 관리 경로 앞에는 `/api/admin/`, 회원 경로 앞에는 `/api/`를 붙인다. 기존 IDs/부모관계 검사와 오류 형식을 재사용한다.

| 메서드·suffix | 요청/응답 핵심 |
| --- | --- |
| GET operating-policy | 관리용 policy/version/mode/windows와 상속 여부. 회원용은 공개 주간표·timeZone만 반환, actor/이력 제외 |
| PUT operating-policy (관리만) | expectedVersion(상속 최초는0), mode, windows의 정확한 DTO. 성공시 새 version. 초과/알 수 없는 필드400 |
| GET closures?from=&to= | 최대31일·날짜 목록. 범위 없는 전체 이력 반환 없음 |
| PUT closures/:date (관리만) | expectedVersion. 동일 휴무 등록은 현재 version 확인 후 no-op; 새 휴무만version 증가 |
| DELETE closures/:date (관리만) | expectedVersion. 없는 휴무는version 확인 후 no-op |
| GET operating-availability?from=&to= | 최대31개 날짜의 유효 구간과 고정 사유 CLOSED/OUTSIDE_HOURS/NOT_OPERATING, 정책버전. 예약 충돌 미판정임을 명시 |

회원은 기존 ACTIVE 승인회원만, 비활성 건물/층/공간의 공개정책은 기존404 비노출 경계 유지. 운영자는 기존 SUPER_ADMIN·매요청 권한/세션·MFA freshness·쓰기 Origin/CSRF를 재사용한다. expectedVersion 충돌409 `OPERATING_POLICY_CONFLICT`, 입력400, 기존404/403/401·일반503 계약 유지. 변경 후 서버 반환을 기준으로 화면 갱신하며 네트워크 실패 쓰기를 자동재시도하지 않는다.

공통 판정은 순수 minute/date 교집합 함수와 트랜잭션 내 snapshot 로더로 나눈다. F23~F25는 이를 호출하도록 인계하되 이번에는 예약/검색의 가짜 완료 응답을 만들지 않는다. 브라우저 계산은 안내용이며 서버 결과를 대체하지 않는다.

## 4. UI·보안

건물 기본 정보 내부에 “운영 시간·휴무” 구역을 추가해 기존4탭 구조를 유지한다. 요일별24시간/휴무/시간 구간과 날짜별 휴무 등록·해제를 제공한다. 공간의 펼친 상세에 “건물 설정 상속/공간별 설정”을 두고 상위 제한과 실제 적용 시간을 함께 보여준다. 일반 회원 상세에는 읽기 전용 운영 시간·선택 날짜 휴무를 표시한다.

로딩/상속/종일 휴무/오류/저장중/버전충돌·세션/MFA 만료를 구분한다. 취소는 저장0, 성공 뒤 재조회, 충돌은 사용자 초안을 보존하고 최신 정책 다시 확인 안내. 대상전환/로그아웃은 요청취소·늦은 응답무시·초안폐기를 기존 transport 패턴과 일치시킨다. fetch는 native 수신자 오류를 피하도록 기존 수정 패턴을 재사용한다. 키보드 label·에러연결·모바일/라이트·다크를 검증한다.

새 외부 서비스·환경변수·비밀·메일·Slack 없음. 서버로그/QA에는 합성 리소스와 안전 오류만 사용한다. 실제 회사 건물의 시간을 테스트 목적으로 바꾸지 않는다.

## 5. 역할·파일·Tool·순서

예상 변경 **약35~45개**. 일정 정책·DB·API에 걸친 변경이라 한 조율 세션에서 **backend→frontend→QA 직렬 인계**, 병렬 설계/구현 없음. 기존 팀만 필요할 때 재사용한다. 현재 계획 작성은 root 단독이며 서브에이전트 호출/구현은 하지 않았다.

| 담당 | 파일 범위·산출물 |
| --- | --- |
| root orchestrator | 이 계획·F22 합의계약·02/05/07/08 결정/수용기준·체크리스트·IntelliJ/사용량 문서, Git |
| backend (Sol high 권장) | backend/**만. operating-policy/service/controller·판정/날짜 경계, app.module 등록, Prisma schema와추가 migration, resource-manifest/deletion정책·DTO, building생성, 역할tests/scripts/docs |
| frontend (Sol medium 권장) | frontend/**만. 운영정책 transport/폼/읽기전용구역·BuildingPages/SpacePages·삭제영향타입/경고·테스트/문서 |
| QA (Sol high 권장) | qa/**만. F22 독립 API/보안/동시성·브라우저 시나리오/합성 fixture/증거/qa/reports/F22/runs.md |

한 파일은 한 담당자만 작성한다. backend source/계약·migration 검사 뒤 frontend를 시작하고 통합버전에서 QA한다. 파일 수·역할은 실제 승인 후 인계에 명시하며 추천 모델 미지원시 실제 대체 모델을 보고한다. 설치·잠금파일 변경은 계획하지 않는다.

기존 Tool: rg/Git읽기, backend/scripts/backend.mjs build/test, frontend의 typecheck/build와 선택 node:test, tools/usage/cli.mjs(F22 start→역할register→finish1회). 출력은 각역할 폴더 내부. 실제 CLI/테스트 이름은 소스작성 후 확인하고 없는 명령을 실행됐다고 쓰지 않는다. 승인 후 기존 dev fetch·이슈생성·dev기준 F22브랜치를 원래 경로에 만든다. 새로운 clone/worktree 없음. 사용량은 docs/usage/F22-token-usage.md에 실제값 또는확인불가를 기록하며 합산/추정 금지.

### 공용 DB migration 경계

현재 db.mjs는dev create에서shadow를 사용하고 일반 loader도shadow를 요구하므로 **db:prepare·db:migrate:create·migrate dev/reset을 실행하지 않는다**. 승인 후 backend 소유의 제한된 `scripts/f22-db.mjs`를 마련해 기존 private migration URL만 엄격검증하고 소유 Docker/이력/F02표식·권한을 읽기로 확인한다. BOOT01의 shadow없는 URL검증 원칙을 재사용하되 bootstrap상태검사를 migration에 오용하지 않는다. 명령은 status/generate/deploy dev만허용, 기존test경로·공통loader는변경하지 않는다.

migration SQL은 Prisma Migrate 파일로 작성/리뷰하고 dev에서 기존 설치 Prisma migrate deploy로 적용한다. 생성은shadow없는 generate, 실행결과는 안전요약·exit상태·migration이력으로판정. 새DB/컨테이너/schema없음, 사용자비밀재발급없음. 승인 전 실제DB/설정/마이그레이션작업0. DB변경 직전 소유자 확인·기존앱 사용자Stop gate가 필요하며 실행중이면 임의종료하지 않는다.

## 6. 검증·QA·완료

| 범위 | 판정 |
| --- | --- |
| 순수정책 | 24시간·요일/휴무우선·공간상속/교집합·00:00/24:00·종료경계·역전/겹침/날짜/최대31일·KST자정/월말/윤일 |
| backend 선택검사 | 권한/Origin/CSRF/MFA·부모관계·version경합/최초정책생성·동시휴무/편집·쓰기실패rollback·DTO공개범위 |
| migration/실DB | 공용dev만, 추가migration 및7일24시간기본·FK/CHECK/unique·삭제cascade/manifest변경·기존합성대상보존. 전역DELETE/TRUNCATE/seed/reset없음 |
| frontend | 상속/편집/취소·닫힘·휴무/해제·conflict/error·late응답취소·public/admin·삭제 경고의 새 항목 |
| 독립API/UI | 실제dev합성대상으로정책저장/재조회·권한/경계, 브라우저는같은대상 또는합성API임을명시. 라이트/다크·1440/360·키보드/대상전환 |

단위→backend build→frontend typecheck/build·선택검사→독립API→브라우저 순서. 같은검증범위는 최초실패포함최대3회(auto retry0),통과즉시종료. 실패는 근거수집→소유자최소수정→필요항목만재검증. 4회차부터별도사용자승인. 기존F21/UI03 등 회차를새이름으로초기화하거나재실행하지않는다.

실DB 검증은 기능전용 합성 건물/층/공간만사용하고 원래데이터와분리한다. DB직접검사는 가능하면rollback 트랜잭션, 실제API검증은 최소합성리소스를 만들고 본인fixture ID만기존제품삭제경로로정리한다. 사용자계정/MFA/기존사진은수정하지않고, 검증계정/권한 준비가안되면멈추고필요준비를보고한다. 기존test fixture를dev로일괄치환하지않는다. QA용새script는해당역할경로에구현해입출력/대상고정·안전경계를검증한다.

수용기준: 관리변경이서버에저장되고회원공개정책/날짜판정과일치, 비활성/휴무우선·경합/삭제원자성·회귀경계가증명되어야한다. 설치/실제OAuth/Slack/배포없음. 미실행/대역/실제수용은분리한다. 오류발생시 검증된교훈만root가lessons/workflow에추가한다.

## 7. IntelliJ·위험·복구

원래프로젝트 `/Users/jason/IdeaProjects/toy_project/space-hub`, 승인후F22작업브랜치. backend `package.json/start:dev` cwdbackend → frontend `package.json/dev` cwdfrontend. API43121·웹43122·DB15432·debug9229 유지. 환경파일은기존loader/비추적파일을유지하며내용복사/키재발급없음. 구현전기존의존성과현재DB/migration준비는owner가값노출없이재확인한다.

사용자확인: 웹43122에서운영자로그인/MFA→테스트건물기본정보운영시간에서24시간확인→휴무1일등록→공간상속결과확인→공간시간을좁혀교집합확인→새로고침/일반회원조회→테스트휴무해제. 현재기능미구현이므로이조작을완료했다고보고하지않는다. 검증소유서버는owner가자기PID만종료하며사용자Run은사용자가Stop/Run한다.

위험:잘못된우선순위·한국날짜경계·동시정책수정·삭제경고누락·공용DB영향. 유효시간순수함수·명시version/잠금·manifest확장·추가형migration/합성fixture로줄인다. migration실패는SQL트랜잭션과이력을확인하고자동reset/resolve하지않는다. 적용후되돌림은정책데이터를지우는down대신기존앱과추가표를보존하며최소전진수정을설계한다. 중요한설계변경은재승인대상이다.

## 8. 승인 요청·실행 이력

**PLAN-032 v1.0 전체 범위**: 위세부제안, 추가형DB모델/migration·제한된공용DB도구·API·UI·검증·문서. 상세승인전코드/테스트/설정/이슈/DB/서버변경을시작하지않는다. 최종push는구현완료후별도승인,승인push후PR/dev병합은기존운영규칙을따른다.

초안 제시 시 완료 범위는 읽기 조사·사용자 기본 정책 확인·계획 작성이었다. 아래 사용자 승인 이후 세부 제안에 따라 구현을 진행한다. 승인 전 실행은 없었다.

승인 기록: PLAN-032 v1.0 전체(추가형 DB/migration·제한 공용 DB 도구·API·UI·검증·문서), 사용자 “진행해줘.”(2026-12-02). backend→frontend→QA 직렬 인계.

실행 배정: [이슈 #54](https://github.com/cheolho37773/space-hub/issues/54), `feat/54-operating-hours`, 기준 `origin/dev fc3c0b8703a1789796dc09034cfb23ad32698a63`, 원래 프로젝트 경로. backend=/root/backend, frontend=/root/frontend, QA=/root/qa; root는 공통 계약·문서·통합 담당.

## 실행 방식 변경·중간 검증 인계

2026-12-02 사용자가 토큰 소진을 지적했고, 역할 경계 예외 질문에 **“허용 — 단일 담당으로 마무리”**를 선택했다. 이번 F22의 남은 작업에 한해 root가 backend/frontend/qa 폴더를 직접 수정·검증한다. 서브에이전트는 종료 상태로 유지하며 같은 파일 동시 수정은 없다. 기존 변경·회차·QA 한도와 합의 계약은 유지한다. 이 예외는 후속 기능의 폴더 경계를 바꾸지 않는다.

backend 완료 인계: migration deploy 최초1회 PASS, verify 최초1회 PASS(기존36표 안전 집계·정확 SQLSTATE11개·resource version·cascade·rollback), 실제 generate1회 PASS(준비1 Docker gate 실패 후 승격), build1 타입 실패→build2 PASS, 정책/서비스/영향 선택검사12/12 PASS, 도구2/2 PASS. 기존 리소스가0건이라 기존 건물 backfill의 실적은0건이라는 한계를 유지한다. baseline 파일은 재실행하지 않는다. API fixture/서버/HTTP는 아직0이다.

frontend checkpoint: UI/transport/삭제 영향과 회귀 작성, typecheck/build/test0, 서버0. QA는 API 도구 초안과 기록 준비만 했고 실행0. root는 이 미실행 범위부터 이어가며 통과한 backend 검사를 반복하지 않는다.

## 10. 브라우저 검증 추가 1회 요청 — 승인 대기

root 단일 담당 전환 뒤 frontend typecheck/build 최초1회 PASS. 선택검사 최초묶음은11/12 PASS, 회원 대역의 role만 바꾸고 assurance/MFA를 운영자 상태로 둔 오류를 수정한 해당1건 재검증은2차 PASS다. 제품 인증 parser는 완화하지 않았다.

실제 API1은 기본정책/상속 조회 PASS 뒤, 도구 대기 중 합성 운영자 proof가5분을 넘어 만료되어 실패했다. 제품 제한을 유지하고 준비·QA·정리를 한 명령에 묶은 API2는80요청 PASS, 기본 조회는API1 근거 재사용, 남은 권한/경계/교집합/휴무/동시수정/삭제경합을 확인했다. 두 fixture의 제품 삭제·계정/세션/MFA 정리도 완료됐다.

브라우저 최초3회는 모두 keyboard-edit-cancel 단계에서 멈췄다. pointer 편집/취소·쓰기0은 도달했지만 키보드로 편집을 연 뒤 편집 DOM이 사라져 취소 버튼 대기가 만료됐다. 1회는 관측 부족,2회는 안전 DOM 진단으로 keyboard 분기임을 확인,3회는 기존 F20 rawKeyDown 방식으로 맞췄으나 동일했다. UI 캡처0·미도달 단계는 NOT_RUN이며 PASS로 표시하지 않는다.

원인은 아직 미확정이다. 로그인 상태 refresh/창 focus와 키 입력·DOM 교체의 순서가 후보이며 현재 증거만으로 제품 결함이나 러너 오류로 단정하지 않는다. 기존 AuthProvider는 focus/visibility에서 세션을 재확인하고 F22 controller는 auth 변경 시 초안을 폐기한다. 다음에는 기존 F20의 focus/세션 준비 경계를 재사용하고 key/click/submit/focus·세션 요청의 안전한 이벤트 순서를 관측한다. 실제 계정/DB/제품 인증 설정은 변경하지 않는다.

요청 범위: **러너의 준비 경계·진단 최소 보완과 동일 F22 브라우저 묶음 추가1회(누적4회차)**. 통과한 pointer 취소 등의 근거는 재사용하고, 키보드 편집 유지·휴무 상속·충돌 초안·회원 조회·대상 전환 및1440/360 라이트/다크4장 미도달 범위를 검증한다. source를 고치는 가설을 근거 없이 덧붙이지 않으며 제품 수정이 필요해지면 관측 결과를 먼저 제시한다. 예상 실행5~10분, 설치/DB쓰기/env/Git전송 없음. 추가1회도 실패하면 멈추고 결과를 보고한다. AGENTS.md의 QA 기본3회/초과 명시 승인 규칙에 따라 현재 루프는 중단했다.

§10 승인: 사용자가 추가1회 질문에 “추가 1회 승인”을 선택했다(2026-12-02). 허용 범위는 준비·진단 최소보완과 브라우저4회차1회이며 추가한도는1회다.

## 최종 결과

backend/DB/API·frontend 검사와 승인된 브라우저4차를 완료했다. API2는80요청 PASS·fixture정리/잔여0, browser4는키보드·상속/휴무·충돌·회원조회·대상취소·대표4PNG PASS다. 제품 인증/정책은 완화하지 않았다. 초기 실패/추가승인/한계·정확 실행 근거는 [QA 원본](../../qa/reports/F22/runs.md)을 따른다. [IntelliJ 확인](../f22-intellij-check.md)과 [역할별 실제 사용량](../usage/F22-token-usage.md)을 제공한다. 사용량 수치는 구독 소모율과 같지 않으며 운영상 반복 호출/러너 재작업이 많았던 문제와 후속 개선을 기록했다. 최종 push 미승인/미실행·원격PR 없음. 자동구현 범위는 F22까지이며 다음기능을 시작하지 않는다.

## 사용자 실행 후 DEV03 설정 복원 (2026-12-02)

사용자가 조회 시 요청 과다를 보고했다. 공개 필드만 읽어 현재 `.env.app.dev`에 DEV_DISABLE_RESOURCE_RATE_LIMIT이 없음을 확인했고 기본 read100/15분 제한이 적용되는 상태였다. 누가/언제 빠뜨렸는지는 확인하지 못했다. 이전 승인 PLAN027의 true 설정 복원 범위로 처리했으며 사용자가 “백엔드를 중지했습니다”라고 답한 뒤43121 LISTEN 없음을 회수하고 수정했다.

실제 파일은 regular/no-symlink·0600·소유자와 inode/mtime/크기를 확인하고 해당 한 줄만 추가했다. 나머지 바이트·소유자·inode·권한 보존을 메모리 비교로 검증했다. 실제 loader+runtime guard에서 targetdev/port43121/resourceRateLimitDisabled=true를 확인했다. DB 카운터 삭제·로그인/MFA 제한 변경·앱 대리 종료/기동·전체 테스트 재실행은 없다. 사용자가 backend start:dev를 다시 실행해야 적용되며 실제 조회 회복은 사용자 확인 전이다. 비추적 환경파일은 전송하지 않는다.

## 2026-12-02 일괄 GitHub 반영 승인

사용자 “그 전에 이전 작업들을 모두 푸쉬, PR, 머지 해줘.”로 F22·UI05·UI06·UI07·층별 예외 완료 범위의 push/PR/dev 병합을 명시 승인했다. 대상 origin=cheolho37773/space-hub, feat/58-floor-operating-exceptions → dev. 기존 커밋54d5d96/ce6330f/d3ad3ac/aab76c9 및 층별 예외 완료 변경을 포함한다. 미승인 PLAN-037과 사용자 로컬 도구/비밀/캐시/스크린샷은 제외한다. 실제 원격 결과는 로컬 비추적 .cache/delivery/operating-hours-2026-12-02.json 완료 기록과 GitHub PR 상태로 확인한다.
