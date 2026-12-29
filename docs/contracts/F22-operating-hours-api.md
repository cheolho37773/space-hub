# F22 운영 시간·휴무 API 계약

v1.0 · 2026-12-02 · PLAN-032 v1.0 사용자 승인 범위. 구현 중 DTO의 표현상 세부는 backend와 확인하며 제품정책/보안/범위 변경은 재승인한다.

## 기본·권한

Asia/Seoul 고정. 초기 건물은 매일00:00~24:00, 공간은 INHERIT. 공휴일 자동 연동 없음. 운영시간은 예약 가능성 중 운영정책만 판정하며 예약/점검 충돌을 확인했다고 표시하지 않는다.

prefix는 회원 `/api`, 운영자 `/api/admin`. 대상 경로는 건물 `buildings/:buildingId`, 공간 `buildings/:buildingId/floors/:floorId/spaces/:spaceId`. UUID/부모관계·기존 회원상태·세션 검증을 재사용한다. 회원은 ACTIVE 승인 상태, 비활성 상위/대상은404. 운영자는 SUPER_ADMIN와 기존 MFA 정책(조회/쓰기 기존경계), 쓰기 Origin/CSRF·세션/권한을 잠금 대기 뒤에도 재검사한다. 새로운 인증 예외 없음.

## 주간표

요일은 0=일요일, 1=월요일, …6=토요일이다. windows는 `{weekday,start,end}` 배열이며 start/end는 엄격한 HH:mm 형식이다. 24:00은 end에만 허용하고 00:00≤start<end≤24:00을 만족해야 한다. 정규화 전 입력 상한은 요일당 4개, 전체 28개다. 해당 요일에 항목이 없으면 휴무다. 정렬 후 인접 구간은 합치고 중복·겹침·역전·자정을 넘는 단일 구간은 거절한다. 날짜는 YYYY-MM-DD 형식의 실재 일자로 검증하고 한국 시간으로 판정한다.

`mode=WEEKLY|INHERIT`이며 건물은 WEEKLY만 허용한다. 공간 INHERIT는 windows=[]만 허용한다. 공간 자체 표는 건물 표와 교집합으로 제한한다. 건물/공간의 날짜별 휴무는 주간표보다 우선하며 공간 예외로 건물 휴무를 열 수 없다. 구간은 반열림 [start,end)이고 앞 구간 종료와 다음 구간 시작이 같아도 된다. 여러 일자에 걸친 요청은 각 날짜의 구간을 모두 만족해야 한다. 실제 예약 경로는 이번 범위에 포함하지 않는다.

## endpoint·DTO

`T`는 위 대상 경로다. JSON의 미정의 필드·잘못된 타입·숫자 문자열·빈 날짜·과도한 조회 범위는 400이다. GET body는 허용하지 않는다.

### GET T/operating-policy

query는 없다. 200 응답 공통형:

```json
{
  "scope":"SPACE",
  "targetId":"<uuid>",
  "timeZone":"Asia/Seoul",
  "version":0,
  "mode":"INHERIT",
  "windows":[],
  "buildingPolicy":{"version":1,"windows":[{"weekday":0,"start":"00:00","end":"24:00"}]}
}
```

위 windows는 표현 예시로 일요일만 기재했다. 초기 건물 응답에는 7일이 전부 있다. scope=BUILDING이면 targetId는 건물이며 buildingPolicy는 자신의 표와 버전이다. 저장되지 않은 공간의 INHERIT는 version=0, 저장 후는 양수다. 회원도 이 공개 정책형만 반환하며 actor·이력·비밀은 포함하지 않는다. UI는 건물 표의 제약과 상속/자체 표를 구분한다.

### PUT T/operating-policy (운영자만)

body=`{expectedVersion,mode,windows}`. expectedVersion은 정수≥0이며 0은 저장되지 않은 공간에만 허용한다. 200으로 현재 공통 정책형을 반환한다. 기존 버전과 다르면 409다. 전체 주간표를 교체하며 정책 버전·대상 resource 버전·최소 이력을 같은 트랜잭션으로 갱신한다. 같은 표를 다시 저장하면 정확한 version 확인 뒤 no-op이 가능하며, 응답 버전을 기준으로 삼는다.

### GET T/closures?from=YYYY-MM-DD&to=YYYY-MM-DD

양 끝을 포함해 1~31일이며 from/to 둘 다 필수다. 200=`{version,from,to,dates:["YYYY-MM-DD"]}`. dates는 정렬하며 중복이 없다. 해당 대상의 직접 휴무만 반환하며 공간의 건물 휴무 상속은 availability에서 확인한다. 전체 이력을 무제한으로 반환하지 않는다.

### PUT T/closures/:date (운영자만)

body=`{expectedVersion}`. 오늘부터 366일 뒤까지 양 끝을 포함해 신규 등록하며 한국 날짜로 고정한다. 200=`{version,date,closed:true}`. 동일 등록은 version 검증 후 no-op이다. 실제 변경 시 policy/resource 버전과 이력을 원자적으로 갱신한다. 저장되지 않은 공간은 INHERIT 정책을 만들고 휴무를 추가하되 상위 정책을 복제하지 않는다.

### DELETE T/closures/:date (운영자만)

body=`{expectedVersion}`. 과거를 포함한 실재 일자를 허용한다. 200=`{version,date,closed:false}`. 없는 휴무는 version 검증 뒤 no-op이며 저장되지 않은 공간이면 version=0을 유지할 수 있다. 네트워크 오류 시 쓰기를 자동으로 재전송하지 않는다.

### GET T/operating-availability?from=YYYY-MM-DD&to=YYYY-MM-DD

양 끝을 포함해 1~31일이다. 200:

```json
{
 "timeZone":"Asia/Seoul",
 "buildingVersion":1,
 "policyVersion":0,
 "days":[{"date":"2026-12-02","intervals":[{"start":"00:00","end":"24:00"}],"reason":null}]
}
```

intervals는 주간표 교집합과 두 대상의 휴무를 적용한 당일 결과이며 날짜순이다. 종일 휴무는 []/CLOSED, 주간표 교집합이 없으면 []/OUTSIDE_HOURS, 운영자 조회에서 비활성이면 []/NOT_OPERATING이다. 회원은 해당 비활성 대상 조회 시 404다. 열린 intervals가 있으면 reason=null이다. 임의 시각의 별도 status는 없으며 순수 서버 구간 판정 함수를 후속 예약 구현에 제공한다. 건물 대상은 buildingVersion=policyVersion이다.

## 동시성·삭제·오류

잠금 순서는 actor→building→floor→space→policy다. 첫 공간 정책 생성도 상위 행 잠금과 unique로 보호한다. 읽기는 일관된 snapshot을 사용하고 쓰기 성공 후 서버 응답으로 재조회한다. 휴무/표 변경은 공유 policy version으로 경합을 검사한다.

삭제 preview의 snapshot에는 policy/windows/closures/events를 포함하며 기존 영향 DTO에 `operatingPolicies,operatingWindows,operatingClosures,operatingPolicyEvents` 정수 count를 추가한다. 기존 count·hasRelatedData 계산·확인 토큰 범위/기한은 유지한다. 변경과 삭제가 경합하면 최신 영향을 다시 확인하며 FK cascade는 같은 대상에만 적용한다.

새 409는 `OPERATING_POLICY_CONFLICT`다. 기존 AuthError의 400 VALIDATION_FAILED·401/403·대상404·503 SERVICE_NOT_READY와 오류 JSON 형식을 재사용한다. 공통 필터의 허용 코드에 새 코드가 포함되는지 실제 HTTP로 검증한다. 로그·오류·응답에 SQL·env·키·회원/세션 원문을 포함하지 않는다.

## 검증·사용자수용

정상24h·요일/closure 우선순위·KST 자정/윤일·경계·동시 편집/최초 생성·부모관계/권한/MFA/Origin/CSRF·일관된 snapshot·삭제 경고/rollback을 검증한다. 공용 dev 한 개에 합성 fixture만 사용하며 별도 DB나 전역 초기화는 없다. 실행 원본은 qa/reports/F22/runs.md다. 실제 로그인·IntelliJ·UI 수용과 모의 검증은 구분한다.

## v1.1 층별 예외 확장 — PLAN-036 v1.1 승인

추가 대상 경로는 `buildings/:buildingId/floors/:floorId`이며 같은 조회/쓰기 endpoint와 권한·검증을 적용한다. scope=FLOOR, targetId=floorId. 미저장 층도 INHERIT/version0/windows=[]이다. 층 자체 표는 건물과 교집합, 공간 표는 건물·층의 실제 표와 교집합이다. 공간 INHERIT는 층의 실제 표를 따른다. 상위 휴무는 하위에서 해제할 수 없다.

SPACE policy DTO에 필수 `floorPolicy:{version,mode,windows}`를 추가한다. FLOOR DTO는 기존 buildingPolicy와 자기 mode/windows/version을 반환한다. BUILDING DTO는 변경하지 않는다. FLOOR/SPACE availability에는 필수 floorVersion을 추가한다(미저장 층=0). policyVersion은 조회 대상 자신의 버전이다. closures는 여전히 해당 대상 직접 등록 날짜만 반환한다. 월별 목록의 출처를 보여주기 위해 하위 UI는 상위 closures를 각각 읽고 모든 버전을 대조한다.

건물→층→공간 resource 잠금과 정책 잠금 아래 snapshot/쓰기/version 검증을 수행한다. 층 정책 변경은 Floor operatingRevision/resource version을 원자적으로 갱신하고 하위 정책을 복제하지 않는다. 층/건물 삭제 preview와 cascade에는 층 정책·표·휴무·이력도 포함한다.
