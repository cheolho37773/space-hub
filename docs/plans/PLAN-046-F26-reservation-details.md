# PLAN-046 — F26 예약 상세·비공개 열람

## 1. 상태·근거

v1.0 / 2026-12-06 / root / **구현·자동 검증 완료 / 사용자 수용·push 승인 대기**. 사용자 “다음 단계 진행해줘”에 따라 계획을 작성한다. F25·UI12는 사용자 “F25 예약 생성·UI12 칸 안내의 수동 확인하였습니다.”로 수용 완료했다. 현재 dev 기준은 `2f4d84a`이며 미커밋 캐시 정리 지침3개와 수용 기록 변경을 보존한다.

기준: [순차 체크리스트](../11-implementation-checklist.md) F26/BOOK-08/AC-P10~11·S01~03, [개인정보 기준](../09-privacy-and-security.md), D-56~57·Q-11·Q-18. [계획 Workflow](../../workflows/plan-feature.md) → 승인 후 구현/QA Workflow를 따른다. 현재 소스·테스트·DB·환경 변경이나 외부 전송은 하지 않았다. 기존 사용자 지시 변경 문서는 이번 계획 작성과 구분한다.

## 2. 목표·범위

시간표의 예약을 선택해 권한에 맞는 상세를 팝업으로 확인한다. 직접 URL에서도 같은 권한을 서버가 검사한다. 비공개 관계자가 아닌 일반회원·운영자는 상세를 받지 않으며 기존 시간 점유 안내만 이용한다.

현재 Reservation에는 제목/설명/visibility/예약자, 본인 MEMBER 참석자와 version이 있다. 모든 기존 예약은 PRIVATE이며 시간표 DTO에는 예약 ID가 없다. 예약 상세 API/화면은 없다. 새로운 DB 모델·의존성 설치는 계획하지 않는다.

포함: 상세 API·권한별 DTO, 시간표 상세 진입용 최소 참조, 상세 팝업·직접 링크 화면, 서버 공개 정책·클라이언트 무효화·개인정보 회귀 검증, README/계약/수용 상태 갱신.

제외: 추가 참석자 검색·직접 입력(F27~28), 변경/취소(F29~30), 내 일정·관리자 검색, 비공개 예외 열람·사유 입력/권한 부여, Slack/외부 캘린더, 기존 예약의 일괄 공개 전환.

## 3. 공개 정책 — A 승인

D-57의 운영자 자동 열람 금지·초기 예외 권한 없음은 유지한다. Q-11 일반 회의실 공개 범위는 다음 **A를 적용**한다. 2026-12-06 계획 제시 직후 사용자 “승인합니다”를 A 공개 정책 포함 PLAN-046 v1.0 전체 승인 근거로 기록한다. B는 비교를 위한 미선택 대안이다.

| 대상 | A 권장안 | B 대안 |
| --- | --- | --- |
| 새 일반 회의실 예약 | 승인 회원은 제목·예약자 이름만, 예약자/회원 참석자는 전체 상세 | 예약자/회원 참석자만 전체 상세 |
| 상담실 예약 | 예약자/회원 참석자만 전체 상세, 그 외 시간만 | A와 동일 |
| 기존 PRIVATE 예약 | 공간 유형과 무관하게 관계자만 전체 상세 | A와 동일 |
| 설명·참석자 명단 | 관계자만. 요약 공개에 포함하지 않음 | 관계자만 |
| 운영자 | 일반회원과 같은 상세 기준. 본인이 관계자면 해당 권한으로 열람 | A와 동일 |

전체 상세는 공간/건물/층·시작/종료·상태·제목·설명·예약자 이름·회원 참석자 이름이다. 이메일/연락처/인증정보는 제외한다. 표시할 수 없는 회원은 이름 대신 안전한 일반 문구를 제공한다. 과거 nullable 제목/설명은 원문을 지어내지 않고 ‘제목 없음’ 등 빈 상태로 처리한다.

A 선택 시 새 회의실 예약 폼에 제목·예약자 공개 안내를 표시한다. 공개 안내를 본 새 클라이언트만 생성 요청에 `publicSummary: true`를 보내고 서버가 현재 공간 유형이 MEETING_ROOM인 경우에만 PUBLIC으로 저장한다. 생략/false·기존 클라이언트는 PRIVATE, 상담실은 항상 PRIVATE다. 이 필드를 멱등 fingerprint에도 포함해 같은 키의 공개 의도 변경은409로 처리한다. 캐시된 공간 유형이 바뀌어도 안내보다 더 공개되지 않게 한다. 사용자 입력의 organizer/status/임의 visibility는 계속 거절한다. 기존 데이터 visibility는 수정하지 않는다. B 선택 시 생성 계약/공개 저장 변경은 제외한다.

이 계획 승인에 A 정책이 포함되는 경우 그 승인 발언을 Q-11 확정 근거로 남긴다. B 또는 다른 선택이면 영향 설계를 수정해 확정한 버전으로 승인받는다. Q-19 보존 기간 등 무관한 미정 정책을 이번에 확정하지 않는다.

## 4. 서버·API·DB 설계

- `GET /api/reservations/:reservationId`: 승인된 활성 회원/유효한 세션만. 기존 일반회원 gate·현재 상태/제한 계정 검사를 재사용한다. 운영자 역할을 상세 권한으로 승격하지 않는다.
- 최소 예약/공간 식별·공개범위와 본인 예약/참석 관계부터 확인한 뒤 허용한 필드만 select/직렬화한다. 부모 건물/층/공간이 비활성이거나 비공개 무권한/삭제/없는 ID는 같은404 `RESERVATION_NOT_FOUND`. UUID 형식 오류400·세션401·제한 계정403은 기존 규약을 따른다.
- FULL DTO: access=FULL, 예약 id/version/status, 공간 최소 정보, 실제 startAt/endAt, nullable title/description, organizer의 표시 이름, participants의 표시 이름 목록.
- SUMMARY DTO(A만): access=SUMMARY, id/version/status·공간/시간·제목·예약자 이름만. description/participants/email 키 자체를 포함하지 않는다. NONE용 개인정보 payload는 만들지 않는다.
- CONFIRMED/CANCELLED를 읽기 상태로 지원하며 지나간 예약도 별도 DONE으로 바꾸지 않는다. 취소 조작은 구현하지 않는다. 시작/종료는 절대시각으로 반환하고 화면에서 Asia/Seoul로 날짜·자정 넘김을 정확히 표시한다.
- actor/세션 → 건물/층/공간 → 예약/현재 참석 관계의 잠금 순서를 기존 쓰기·삭제 규약과 대조한다. 관계/상태의 동시 변경과 잠금 대기 후 인증을 다시 확인하며 무권한 응답에 원문을 붙이지 않는다. 새 참석자 수정 기능도 이 읽기 계약과 같은 예약 잠금 규약을 따라야 한다.
- 모든 응답 no-store. 로그는 route template·정형 code 중심이며 제목·명단·본문/쿠키·토큰을 남기지 않는다. 직접 URL/오류/캐시/링크 미리보기 HTML에는 비공개 원문을 노출하지 않는다.

### 시간표 연결

기존 F24 계약은 기본 호출에서 유지한다. 새 시간표 화면의 opt-in query `detailLinks=1`에서만 RESERVED 구간에 detailAccess(FULL/SUMMARY/NONE)를 추가하고, FULL/SUMMARY인 항목에만 reservationId를 제공한다. 해당 flag는 cursor scope에도 포함한다. BLOCKED와 NONE에는 예약 식별자를 넣지 않는다. 제목/명단/설명은 시간표 DTO에 추가하지 않는다.

원본 예약마다 참조를 붙이고 날짜 clipping/sort 후에도 대응을 보존한다. 시간 문자열을 대조해 ID를 추정하지 않는다. 프론트 parser는 기존/opt-in DTO를 명시적으로 처리하고 F25 팝업 현황 조회는 기존 DTO를 유지한다. 역할별 계약 `docs/contracts/F26-reservation-details-api.md`는 승인 후 이 구조를 고정한다.

현재 DB 컬럼·제약/SELECT 권한 안에서 처리하며 migration은 예상하지 않는다. 실제 확인에서 권한/스키마 변경이 필요하면 먼저 보고한다. 기존 예약·차단 점유 제약·삭제 cascade/확인 digest는 유지한다.

## 5. 화면·상태·보안

- 읽기 가능한 예약 카드는 버튼으로 클릭/Enter → 공통 native dialog, NONE은 비공개 점유 안내를 유지한다. 모바일 시간 목록에서도 같은 진입을 제공한다. UI12 빈칸 안내와 기존 예약 생성 팝업은 유지한다.
- 제목, 공간·건물·층, 날짜/시간, 상태, 예약자와 허용된 설명/명단을 표시한다. SUMMARY에는 제한 안내를 보여주며 민감 필드를 내려받아 숨기는 방법을 사용하지 않는다. 편집/취소·추가 참석자 버튼을 미리 만들지 않는다.
- 직접 링크 `/reservations/:id`는 동일 콘텐츠/클라이언트로 읽는다. 상세 페이지의 일반 HTML/문서 제목/미리보기는 정적이고, 실제 정보는 인증 후 서버 판정으로 읽는다. 읽기 거절은 개인 정보 없는 오류 상태로 처리한다.
- 로딩/네트워크 오류/재시도/빈 설명·legacy 제목/권한 변경·대상 삭제를 구분한다. 계정/세션·대상 변경 때 요청 취소와 늦은 응답 폐기, 데이터/참조 무효화를 수행한다. 상세는 메모리에만 보관하며 localStorage·공유 캐시에 넣지 않는다.
- 창 복귀 시 상세만 최신 권한으로 재검증하고 현재 모달/화면 위치는 보존한다. 권한이 사라지면 원문을 제거한다. 자동 polling은 추가하지 않는다.
- 기존 브랜드 토큰·44px 입력/버튼·다크/모바일·초점 가두기/Esc/포커스 복귀를 재사용한다. UI12 hover 말풍선은 예약 상세 진입 때 닫는다.

## 6. 역할·파일·실행 순서

예상 변경 약30~40개(계약/문서·영향 fixture·검사 포함). 인증/권한·생성 공개 범위·시간표 계약에 걸치므로 병렬로 분할하지 않는다. root 조율 아래 **backend → frontend → qa** 직렬 인계하며 관련 역할3명만 필요할 때 호출한다. 기존 UI12 root 폴더 예외를 F26에 자동 연장하지 않는다.

| 소유자 | 예정 파일/책임 | 권장 모델 |
| --- | --- | --- |
| root | 계획·공유 계약·README/체크리스트/결정·사용량·GitHub | 부모 설정 |
| backend | reservations 상세 policy/service·controller, timetable policy/service, 생성 policy/service(A만), app/error/log 경계, 기존 fixture·backend tests | gpt-6.1-sol/high |
| frontend | 상세 client/content/dialog/page, App route, TimetablePage/Grid/parser, ReservationDialog/client(A만), scoped styles·신규/영향 tests | gpt-6.1-sol/medium |
| qa | 새 실제 API/독립 브라우저 시나리오·합성 자료·reports/F26·아티팩트 | gpt-6.1-sol/high |

실제 agent ID/지원 모델은 승인 후 배정 때 기록한다. 현재 위임0. 각 소유자만 자기 폴더에 쓰고 공통 계약은 root 단독 작성한다. 기존 정상 결과를 묶어 인계하며 큰 로그/문서 전체를 반복 전달하지 않는다.

순서: 정책·계획 승인 → 최신 dev 기반 issue/branch → 계약 고정 → backend/실제 API 준비 → frontend 통합 → 독립 QA → 결과·README/수용 안내·캐시 정리 → 범위를 제시하고 별도 push 승인 → PR·필수 조건 확인·dev 병합. 다른 기능/공개 배포/main 반영을 자동 수행하지 않는다.

기존 pnpm typecheck/build·역할별 Node test 및 F25 fixture/CDP 도구를 재사용한다. 정확한 workdir·실제 설치 버전/DDL/인증 조합·DTO/선택자/Boolean 대기·실제 hit를 먼저 대조한다. 새 F26 스크립트는 아직 없으며 승인 후 담당자가 작성·구문 확인한다. 설치/서비스 재기동/외부 자격정보 변경은 현재 계획하지 않는다. backend 준비가 실제로 필요하면 소유자와 실행 환경을 확인해 조율한다.

## 7. QA·완료·복구

- 새 공개/비공개·공간유형/역할/관계 조합을 단위 표로 검사한다. 본인·등록된 참석자·무관 회원·관계없는 SUPER_ADMIN·미승인/정지/제한·만료 세션을 구분한다. 기존 PRIVATE 보존, 잘못된 PUBLIC 상담실 차단도 확인한다.
- 실제 공용 Docker DB 하나의 owned 합성 예약/참석 관계로 FULL/SUMMARY/NONE·필드 제외·없는/남의 UUID·직접 URL·가입/권한/부모/삭제 변경·no-store/로그 경계를 확인한다. 중간 DDL가 필요하지 않도록 기존 constraint·정지 후 authVersion·세션 시간 필드를 먼저 읽는다.
- 브라우저는 예약 카드→상세/직접 링크·재시도·닫기/키보드·긴 글/빈 값·자정·모바일/다크, 실제 계정 변경·늦은 응답 폐기를 검사한다. F25 전체 저장/충돌/삭제 묶음은 반복하지 않고 공개 요청 변경(A)·목록 참조·기존 생성 진입의 영향 범위만 검증한다.
- 새로운 이름/진단 code로 기존 실패 회차를 초기화하지 않는다. 범위별 최초 포함3회, 자동 retry0, 성공 즉시 종료. `qa/reports/F26/runs.md`에 명령/버전/AC/결과/근거·추가 승인 기록을 모으고 초과는 명시 승인 후에만 진행한다.
- 소유 자료만 정리하고 다른 사용자 예약/회원·프로세스를 보존한다. 별도 DB/스키마/볼륨·reset 없음. 실제 API와 합성 브라우저·사용자 수용은 구분한다.
- 완료는 권한별 허용 필드·거절/무효화·정보 비노출 검증과 사용자 수용 근거로 판단한다. 미설정·미실행을 PASS로 표시하지 않는다. 장애 시 상세 진입을 차단하고 기존 예약/DB를 보존한 채 해당 변경만 복구/전진 수정한다. 기존 데이터를 공개로 바꿔 문제를 해결하지 않는다.

사용량은 F26 시작/역할 등록/종료의 실제 자료만 기록한다. 작업 소유 Chrome/SSR/tmp 캐시는 결과 보존·소유 프로세스 정상 종료 후 정리하며 공유 도구/의존성·DB·비밀·사용량/필요 QA 증거는 유지한다. IntelliJ 실행·사용자 수동 확인은 **완료 답변에서 직접 안내**하고 전용 문서를 만들지 않는다. 계획에는 인계 시점/준비 조건만 기록한다.

## 8. 검토 요청 당시 범위

**A 권장 정책을 포함한 PLAN-046 v1.0 전체 구현**을 승인 요청한다. B 등 다른 정책을 선택하면 해당 범위를 조정해 승인된 버전으로 구현한다. 상세 계획 승인 전 구현/QA/DB/설치/외부 전송은 시작하지 않는다.

## 9. 승인·실행 기록

- 2026-12-06 사용자 “승인합니다”: A 공개 정책을 포함한 PLAN-046 v1.0 전체 구현 승인. 별도 push 승인은 미수령.
- 이슈 [#90](https://github.com/cheolho37773/space-hub/issues/90), 브랜치 `feat/90-reservation-details`, 원격 dev 기준 `2f4d84a0ca9355c371f86293407b2176d1fc757f`. 기존 경로·미커밋 변경 보존.
- F26 사용량 start 성공, baseline available. 역할별 실제 배정은 인계 때 기록한다.
- backend 실제 담당 `/root/f26_backend`: gpt-6.1-sol/high. backend/** 단독 소유, usage register 성공(초기 배정~등록 구간은 집계 제외 가능). 기존 F25 생략/false fingerprint를 보존하고 true 공개 의도만 구분해 기존 재시도 호환을 유지한다.
- DB 읽기 확인: 예약/참석자 SELECT·INSERT만 보유하므로 행 FOR SHARE 대신 transaction advisory lock과 현재 ACL 재조회/인증 재확인을 사용한다. 2026-12-06 root 내부 구현 조율이며 정책/API/권한 확대 없음. 향후 변경 writer는 같은 키를 사용해야 한다.
- backend 완료 인계: 수정15파일, 정책/서비스·영향 검사14/14 최초 통과, build/typecheck 1회 실패(타입 추론)→2회 통과. 실제 통합 QA는 미실행. [검증 근거](../../backend/docs/f26-verification.md).
- frontend 실제 담당 `/root/f26_frontend`: gpt-6.1-sol/medium, frontend/** 단독 소유로 직렬 인계, usage register 성공.
- frontend 내부 표시 조율: PC 기존 시간축1px/분을 유지하므로30분 예약 카드 높이는30px이다. 카드를44px로 늘려 실제 종료 시각을 넘겨 보이게 하지 않는다. 전체 열 너비·키보드 접근을 제공하고 모바일/폼/상세 조작은44px를 유지한다. 시간축 재설계 없음.
- frontend 완료 인계: 단위/SSR20/20·typecheck 최초 통과, build2회 통과(최종 identity/query gating 반영). 전용 SSR 캐시 정리, QA용 dist 유지. [검증 근거](../../frontend/docs/f26-verification.md).
- qa 실제 담당 `/root/f26_qa`: gpt-6.1-sol/high, qa/** 단독 소유, usage register 성공. 실제 API/브라우저 첫 독립 검증 진행. backend/프론트엔드 소유자가 각 fixture/preview를 준비하며 QA는 타 폴더 캐시 생성 없이 소비한다.

## 10. 통합 결과

- 실제 API2회·브라우저3회 누적 내 남은 항목 PASS. 앞선 성공 범위를 재사용했다. 제품 결함/추가 제품 수정 없음. [단일 QA 근거](../../qa/reports/F26/runs.md).
- root는 라이트1440 FULL/SUMMARY 및 라이트/다크390 총4개 기존 합성 PNG를 직접 확인해 레이아웃·줄바꿈·헤더/닫기·모바일 표시 PASS로 판단했다. 추가 브라우저 실행 없음.
- 실제 API는 공용 PostgreSQL/실제 AppModule, 브라우저는 실제 빌드·합성 API 응답이다. 프로덕션 로그 캡처는 미실행이며 소스/개발 검사로만 경계를 확인했다. 사용자 수동 수용은 아직 미수령.
- DB migration/권한/환경/의존성 변경 없음. 초기 상담실/PRIVATE 보호와 새 회의실 공개 의도를 유지했다.
- 최신 대화에 제공된 AGENTS의 최종 push 별도 승인 규칙을 저장소 지침/Workflow에도 일치시켰다. 이전 캐시 정리 지침·F25/UI12 수용 문서 변경을 보존해 전송 범위에 명시한다.
- root 문서 갱신용 Python heredoc1회는 UTF-8 소스 오류로 편집 전에 실패했다. 실제 파일 미변경 확인 후 apply_patch로 최소 문서 갱신에 성공했다. 앱 검사나 QA 회차를 추가하지 않았다.
- 최종 정리: backend fixture 정상 exit0/cleanupComplete:true, 기존 사용자·세션·시설 안전 집계 보존. 이번 신규 manifest 캐시만 삭제했다. frontend preview 종료와 소유 PID/5174 listener 제거, SSR 캐시 제거 상태를 확인했다. QA Chrome/profile도 정리 완료. 공유 DB/환경·의존성·dist·증거/사용량 기록은 유지했다.
- [역할별 실제 사용량](../usage/F26-token-usage.md)은 종료 snapshot1회로 기록했다. 부모/자식 포함 관계 미검증으로 전체 합계/구독 소모율을 주장하지 않는다. 종료 이후 정리·문서·Git은 계측 범위 밖이다.

## 11. 최종 전송 검토 범위 — 승인 후 실행

대상 `origin` = `https://github.com/cheolho37773/space-hub.git`, 브랜치 `feat/90-reservation-details`, 기준 `2f4d84a0ca9355c371f86293407b2176d1fc757f`. 아래 53개 변경 파일을 커밋·push하고 PR 생성·dev 병합하는 범위를 2026-12-06 사용자 “네 진행해주세요.”로 승인받았다. 승인 직전 제시한 diff와 실제 변경의 일치를 SHA256 `e105fac7ba7e2e324e1185f5bc026b6c543a3fc51b3103e84f9c463a3f6363df`로 확인했으며, 이후 이 문서의 승인/전송 상태 기록만 갱신한다. PR의 base는 dev이며 필수 조건을 확인해 병합한다. main/배포/삭제/force push는 제외한다.

| 범위 | 파일 수 | 내용 |
| --- | ---: | --- |
| backend |15|상세 ACL/API, 공개 의도·멱등 호환, 시간표 참조, fixture·검사·검증 기록|
| frontend |11|공통 상세/직접 경로, 시간표 카드·strict parser·생성 안내, 스타일·검사·검증 기록|
| qa |8|API/브라우저 도구·각 실패/성공 JSON·단일 회차 기록|
| root/docs/workflows |19|F26 계획/계약/정책/README/체크리스트/교훈/사용량, 기존 F25·UI12 수용 기록과 캐시 정리 지침, 최신 제공 push 승인 규칙 일치|

변경 Markdown22개의 로컬 링크·코드 fence와 diff 공백 검사를 통과했다. 실제 환경 파일·세션 manifest·캐시·dist·화면 캡처는 Git 제외를 확인했으며 추적 검증 문서에서 원본 thread UUID도 제거했다. 사용자 수동 확인은 완료 답변으로 직접 안내하고 새 수동 확인 문서는 만들지 않았다. 로컬 검토용 `.cache/reviews/F26-before-push.patch`는 전송하지 않으며 승인/반영 후 정리할 검토 자료다.
