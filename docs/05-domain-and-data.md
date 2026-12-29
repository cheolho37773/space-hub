# 05. 도메인 및 데이터 설계

이 문서는 논리 설계안이며 실제 Prisma 스키마가 아니다. 테이블·필드 이름과 타입은 구현 단계에서 확정한다. 단일 회사 운영이므로 다중 회사 테넌트·과금 구조는 추가하지 않는다. 개인정보 수명주기와 열람 정책은 [09 문서](09-privacy-and-security.md)를 함께 적용한다.

## 1. 핵심 관계

```mermaid
erDiagram
    User ||--o{ AuthIdentity : authenticates
    User ||--o{ MembershipReview : reviewed
    Building ||--o{ Floor : contains
    Floor ||--o{ Space : contains
    Space ||--o{ Reservation : booked
    Space ||--o{ SpaceBlock : blocked
    User ||--o{ Reservation : organizes
    Reservation ||--o{ ReservationParticipant : includes
    User o|--o{ ReservationParticipant : linked
    User ||--o{ SlackUserLink : connects
    SlackWorkspace ||--o{ SlackUserLink : contains
    Building o|--o{ NotificationRule : scopes
    OutboxEvent ||--o{ NotificationDelivery : produces
```

## 2. 계정·권한

| 엔티티 | 주요 필드·책임 |
| --- | --- |
| User | ID, 이름, 이메일(직접 로그인 아이디·연락용), 부서, 회원 상태·초기 기본 역할, 생성·수정 시각. 별도 로그인 아이디 없음 |
| PasswordCredential | 회원 ID, 비밀번호 hash/변경 시각. F11은 mustChangePassword·temporaryExpiresAt·resetRequestId를 추가하고 일관성CHECK를 적용. 임시/정상 원문 저장 금지 |
| PasswordResetRequest | F11 대상·요청/처리 상태·버전·시각·운영자/사유·authVersion snapshot·발급/만료. PENDING은회원별1건, EXPIRED는ISSUED와기한으로파생 |
| PasswordResetEvent | F11 append-only 처리/변경 이력과actor+operationId 중복 방지키. 임시 비밀번호/hash를복사하지 않음 |
| AuthIdentity | 회원 ID, 제공자, 제공자 subject. `(provider, subject)` 유일. 초기 OAuth 제공자는 Google만 허용하고 Kakao·Naver는 고도화 시 확장 |
| AuthBrowserContext | 승인된 F12에서 익명 bootstrap·로그인/취소/완료의 같은 브라우저 의도를 generation/phase로 직렬화하는 단기 레코드. PII 미저장 |
| GoogleAuthFlow / GoogleSignupProof | F12 state/binding hash·일회 단계·만료와 암호화한 nonce/PKCE 또는 최소 검증 claim. 제공자 token 원문은 저장하지 않음. 추가 정보 대기와 최종 소비 구분 |
| Session | 회원 ID, 세션 식별자 해시, 만료·철회 시각, 보안상 필요한 최소 메타데이터 |
| MembershipReview | 회원 ID, 신청 차수, 처리 결과·처리자·처리 시각·반려 사유 |
| RoleAssignment / MemberRoleEvent | F10은 기존 User.role의 SUPER_ADMIN/MEMBER와 지정·회수 이력을 구체화. 건물 관리자/담당 관계는 D-56에 따라 고도화 H09, 초기 범위 테이블은 생성하지 않음 |
| PasswordResetToken | 토큰 해시, 회원 ID, 만료·사용 시각. 발급·소비 횟수 제한 |
| PrivacyRequest | 본인 확인 결과 참조, 요청 유형·대상·담당자·처리 결과. 불필요한 신분증 원본 저장 금지 |
| RetentionPolicy / PurgeRun | 데이터별 기준·기간·예외, 정리 실행 결과. 원문 개인정보를 파기 이력에 복제하지 않음 |
| SensitiveAccessEvent | 비공개 상세 열람·예외 열람의 행위자·대상·사유·시각·결과 |

MFA 방식 확정 시 자격 정보·복구 코드 모델을 추가한다. 고지·동의 이력은 확인된 처리 근거에 필요한 항목만 모델링한다. 보존 정책에 따라 세션·토큰·비활성 회원·예약 FK를 익명화/삭제할 수 있도록 데이터 구조를 검증한다.

F12는 [PLAN-017](plans/PLAN-017-F12-google-signin.md)·[공통 계약](contracts/F12-google-auth-api.md)의 ProviderIdentity·단기 context/flow/proof·Session.authenticationMethod와 GOOGLE_SIGNUP 출처를 구현하고 test/dev migration·기존 row/권한 보존을 확인했다. 실제 Google/IntelliJ 수용도 사용자 보고로 완료했다. 이메일 자동 병합·기존 계정 자동 연결/승인·Google 인증의 로컬 MFA 대체는 허용하지 않으며 실제 적용 근거는 계획/QA 원본과 구분한다.

### 회원 상태

F11 자격/접근 상태는 회원 상태와 별개다. `PASSWORD_CHANGE_ONLY`는 임시 credential의 같은 authVersion에 결합한 제한 세션이며 회원 status/role·MFA를 변경하지 않는다. 새hash/임시메타·요청/이력·기존세션철회를같은tx에서처리하고,기존credential hash변경trigger의authVersion증가를중복수행하지 않는다. [승인된F11계획](plans/PLAN-016-F11-password-reset.md)·[API/capability계약](contracts/F11-password-reset-api.md)을따르며현재구현/검증진행은완료기록과구분한다.

| 상태 | 의미 | 예약 접근 |
| --- | --- | --- |
| PENDING | 승인 대기 | 불가 |
| ACTIVE | 승인 완료·이용 가능 | 가능 |
| REJECTED | 반려 | 불가 |
| SUSPENDED | 이용 정지 | 불가 |
| WITHDRAWN | 탈퇴 처리 시 사용 | 불가 |

전이 권장안: 신청 → `PENDING`, 승인 → `ACTIVE`, 반려 → `REJECTED`, 재신청 → `PENDING`, 정지 → `SUSPENDED`, 재활성화 → `ACTIVE`.

탈퇴 UI·보존 기간은 초기 범위 추가 확인이 필요하다. 상태 정의가 모든 관리 기능 구현 확정을 의미하지 않는다. 승인·반려는 같은 신청 버전을 기준으로 처리해 중복 심사를 막는다.

## 3. 공간·운영

| 엔티티 | 주요 필드·책임 |
| --- | --- |
| Building | ID, 이름, 주소·위치 안내, 시간대, 운영 상태 |
| Floor | ID, 건물 ID, 표시명, 정렬 순서 |
| Space | ID, 층 ID, 공간명, 유형, 수용 인원, 안내, 공개 정책, 운영 상태 |
| Amenity / SpaceAmenity | 설비 목록과 공간별 연결 |
| SpacePhoto | 공간 ID, 저장소 키, 순서, 업로드 정보 |
| OperatingPolicy / OperatingWindow | F22 설계: 건물 또는 공간 정책·버전, 요일별 반열림 시간 구간. 공간은 상속 또는 건물과 교집합 |
| OperatingClosure / OperatingPolicyEvent | F22 설계: 대상별 한국 날짜의 종일 휴무 및 최소 변경 이력. 자유문구/개인정보 미수집 |
| SpaceBlock | 공간 ID, 시작·종료, 사유, 상태, 처리자 |

F22는 [PLAN-032](plans/PLAN-032-F22-operating-hours-and-closures.md)와 [계약](contracts/F22-operating-hours-api.md)에 따라 구현한다. 기본 매일24시간·휴무 개별 등록, Asia/Seoul 기준이며 건물 휴무를 공간 예외로 열 수 없다. 신규 종속 데이터는 대상 삭제 경고·확인 snapshot과 cascade에 포함한다. 이 설계 기록은 실제 migration/QA 완료를 뜻하지 않는다.

건물별 차단은 대상 공간별 차단 레코드로 전개하는 방식을 권장한다. 이를 통해 예약과 차단의 충돌을 공간 단위로 검사한다. 전개 중 일부만 저장되는 상태를 방지해야 한다.

### 운영 중지 전파 — D-80~81

건물 운영 중지는 소속 층·공간 모두에, 층 운영 중지는 소속 공간 모두에 적용한다. 일반 회원은 중지 대상과 그 하위 대상을 조회할 수 없다. 상위만 이용 불가로 처리하고 하위 상태를 유지하는 제안은 사용자 정책으로 대체됐다. 층의 status·상태 전이 이력·버전과 전파의 원자성/잠금·기존 데이터 정합화 방식은 새 상세 계획에서 설계하며 현재 schema가 이미 변경됐다고 표시하지 않는다. 재활성화(D-82)는 상위만 변경하고 하위 상태는 유지한다. 하위 개별 활성화와 별도 일괄 활성화를 제공하며, 일괄 명령의 대상·버전·원자성·확인/이력은 UI03 상세 계획에서 설계한다. 이전 상태 자동 복원은 채택하지 않는다. 중지는 데이터 보존 동작이며 물리 cascade 삭제 정책과 별도로 구현한다.

### 건물·층 삭제의 후속 관계 정책 — D-76~78

사용자 확정 방향은 **건물·층 삭제 허용 + 관련 모든 데이터 cascade 삭제**다. 회의실·상담실 연결 단계(F20)의 상세 계획에 반영한다. 연결된 공간이 있거나 사용 이력이 있다는 이유로 삭제를 차단하는 안은 적용하지 않는다.

건물 삭제의 연쇄 대상은 소속 층 전체→각 층의 공간 전체→하위 종속 데이터 전체다. 층 삭제는 해당 층→소속 공간 전체→하위 종속 데이터 전체다. 이후 도입되는 예약·참석자 연결·사진/설비 연결·운영/차단·알림 관계 및 건물/층/공간 종속 변경 이력도 누락 없이 관계표로 추적한다. 연결 회원·공용 설비 정의 등 독립 원본은 종속 연결 데이터와 구분해, 다른 건물·층의 데이터까지 삭제하지 않도록 관계 방향을 설계한다. 아직 존재하지 않는 테이블에 CASCADE가 이미 적용됐다고 표시하지 않는다.

관련 데이터가 있는 경우 삭제 영향 조회 결과를 바탕으로 경고와 최종 확인을 제공한다(D-78). 사전 표시와 실제 삭제 사이에 종속 관계가 달라졌을 때의 재확인, 정확한 범위/건수 산출·다른 대상 보호·행 삭제 원자성·취소 시 변경0을 후속 설계/검증에 포함한다. 미구현/조회 실패를 관련 데이터0으로 표시하지 않는다.

DB FK cascade만으로 처리되지 않는 사진 파일·외부 Slack 메시지·일반 감사/보안 로그·백업 등은 삭제 작업의 전체 범위와 처리 방식을 후속 구현계획에 명시한다. F19 당시 FK Restrict·삭제 미제공은 과거 범위다. 승인된 F20 PLAN-024 v1.2에서 현재 건물/층/공간·종속 이력/설비 연결의 parent cascade와 삭제 preview/확정을 구현·검증했다. 이력 직접 임의 UPDATE/DELETE는 허용하지 않고 회원/공통 설비 원본은 보존한다. 미래 종속 테이블/DB 외부 데이터는 해당 기능 계획에서 관계 manifest·경고 DTO·삭제 범위를 확장한다.

## 4. 예약·참석자

| 엔티티 | 주요 필드·책임 |
| --- | --- |
| Reservation | ID, 공간 ID, 예약자 ID, 제목, 설명, 시작·종료, 공개 범위, 상태, 버전, 생성·수정·취소 시각 |
| ReservationParticipant | ID, 예약 ID, 종류, 연결 회원 ID 또는 직접 입력 이름·이메일·소속 |
| ReservationChange | 예약 ID, 버전, 변경자, 변경 유형, 주요 변경 내용, 사유, 처리 시각 |

### 예약 상태

- `CONFIRMED`: 유효한 확정 예약. 미래·진행 중·종료 여부는 현재 시각으로 계산한다.
- `CANCELLED`: 취소 예약. 공간 점유에서 제외한다.

초기에는 예약 승인 대기·참석 수락 대기·체크인 상태를 추가하지 않는다. 시간 경과에 따라 예약 상태를 완료로 바꾸는 작업은 필요하지 않다.

### 참석자 구조

| 종류 | 데이터 규칙 |
| --- | --- |
| MEMBER | 회원 ID 필수, 같은 예약 내 동일 회원 ID 유일 |
| MANUAL | 이름 필수, 이메일·소속 선택, 회원 ID 없음 |

회원 참석자는 계정 ID 연결을 기준으로 내 일정·알림·권한에 사용한다. 직접 입력 이메일은 회원 ID를 대신하지 않는다. 직접 입력 데이터를 회사 공용 회원 주소록에 자동 등록하지 않는다.

예약자는 MEMBER 참석자로 기본 포함한다. 이름·부서 변경 및 탈퇴 후 이력 표시 정책에 따라 최소한의 표시명 스냅샷을 보유할 수 있다. 스냅샷도 개인정보 보존 대상이다.

## 5. 시간 및 예약 충돌

### 시간 표현

- 저장은 PostgreSQL `timestamptz` 기반 절대 시각을 권장한다.
- 입력·표시는 건물 시간대 기준, 초기 모든 건물은 D-72에 따라 `Asia/Seoul`로 고정한다. 건물별 선택/변경·다국가 지원은 고도화다.
- 날짜 필터는 건물 시간대의 일 시작·끝을 절대 시각으로 변환한다.
- 예약 구간은 `[startAt, endAt)`으로 취급한다.
- 기본 불변식: `startAt < endAt`, 단위 정렬, 최대 120분, 예약 가능 범위·운영 시간 준수.

### 충돌 조건

같은 공간에서 다음 조건이 성립하면 겹친다.

```text
existing.startAt < requested.endAt
AND existing.endAt > requested.startAt
```

예약 종료와 다음 예약 시작이 같으면 겹치지 않는다. 취소 예약과 해제된 차단은 점유에서 제외한다.

### DB 무결성 권장 구현안

1. 예약과 차단이 공유하는 `SpaceOccupancy`를 두고 공간 ID·시간 구간·활성 여부를 관리한다.
2. PostgreSQL 범위 타입과 배제 제약으로 같은 공간의 활성 점유 구간 중복을 금지한다.
3. 예약/차단과 점유 레코드를 같은 트랜잭션에서 생성·변경·해제한다.
4. 예약과 차단 중 정확히 하나의 소유 대상을 갖도록 CHECK·고유 제약을 설계한다.
5. 배제 제약·필요한 확장은 Prisma Migrate의 SQL 마이그레이션으로 관리한다.

이 설계는 예약 테이블에만 제약을 두어 차단과의 경쟁 조건이 남는 문제를 피하기 위한 권장안이다. 최종 SQL과 확장 사용 가능 여부는 개발 DB에서 검증한다. 대안으로 모든 예약·차단 쓰기를 동일 공간 행 잠금 아래 처리할 수 있으나, 구현 시 하나의 일관된 방식을 선택한다.

공간 비활성화·운영 정책 변경과 예약 확정도 경쟁할 수 있으므로 공간의 운영 상태를 잠금 또는 동등한 동시성 제어 아래 다시 확인한다.

### 예약 변경

버전 검증 → 권한·운영 상태·정책 확인 → 점유 구간·예약·참석자 갱신 → 변경 이력·Outbox 저장을 하나의 트랜잭션으로 처리한다. 충돌이나 버전 불일치 시 전체 롤백한다.

## 6. Slack·알림

| 엔티티 | 주요 필드·책임 |
| --- | --- |
| SlackWorkspace | 워크스페이스 ID, 연결 상태, 암호화한 자격 정보 참조 |
| SlackUserLink | 서비스 회원 ID, 워크스페이스 ID, Slack 사용자 ID, 연결 상태 |
| NotificationRule | 이벤트, 적용 건물(선택), DM·공용·운영자 사용 여부, 채널 ID |
| NotificationPreference | 회원별 개인 DM·리마인더 설정 |
| OutboxEvent | 이벤트 ID, 종류, 예약 ID·버전 등 업무 식별자, 생성·전개 상태 |
| NotificationDelivery | 이벤트 ID, 경로·수신 대상, 예정 시각, 상태, 시도 횟수, 다음 시도·잠금 만료 시각 |

업무 이벤트와 전송 작업은 별도로 관리한다. 원본 이벤트에 과도한 개인정보를 복제하지 않고, 제외·취소 안내에 필요한 최소 수신자 정보만 보존한다.

## 7. 인덱스·일관성

- 이메일 로그인 정규화 값 및 OAuth 제공자·subject 고유 제약.
- 예약의 `(spaceId, startAt)` 및 `(organizerId, startAt)` 검색 인덱스.
- 회원 참석자 기준 예약 검색 인덱스.
- 활성 점유 구간의 공간·범위 검색/배제 인덱스.
- 알림의 상태·다음 실행 시각, 처리 잠금 만료 인덱스.
- 이벤트·수신자·전달 목적의 중복 작업 고유 키.
- FK와 입력 CHECK 제약으로 유효하지 않은 참석자·시간 구간 차단.

날짜·공간 범위 검색은 페이지네이션·기간 상한을 적용한다. 모든 목록을 무제한 조회하지 않는다.

## 8. 공개 범위·보존

| 정보 | 권장 공개 범위 |
| --- | --- |
| 건물·공간·시간·예약 여부 | 승인 회원 |
| 일반 예약 제목·예약자 | 회사 공개 정책에 따름 |
| 상담실 비공개 상세·참석자 | 예약자·필요 범위의 연결된 회원 참석자. 운영자는 별도 상세 열람 권한이 있을 때만 |
| 직접 입력 이메일 | 필요한 경우 예약자. 운영자는 별도 업무상 열람 권한이 있을 때만 |
| 인증 비밀·토큰 | 서버 내부 전용 |
| 감사 이력 | 권한 있는 운영자, 비밀·불필요한 상담 내용 제외 |

보존 기간, 탈퇴 시 익명화, 예약 이력 삭제 정책은 미정이다. 예약 설명·직접 입력 이메일·감사 로그를 무기한 보관한다고 가정하지 않는다. 공간 비활성화와 회원 상태 변경이 FK 삭제를 통해 예약 이력을 훼손하지 않도록 한다.

변경 이력·표시명 스냅샷·Outbox·관측 도구·Slack·백업도 개인정보 사본으로 관리한다. 비공개 필드 원문을 변경 이력에 기본 저장하지 않는다. 삭제 시 소프트 삭제만으로 완료 처리하지 않으며, 필요한 공간 점유·비식별 통계와 불필요한 식별 정보를 분리한다. 백업 복원 후 재삭제 절차를 갖춘다.

DB·백업·저장소 저장 암호화를 적용하고, 직접 입력 연락처·비공개 상세·외부 토큰은 추가 필드 암호화를 검토한다. 암호화 대상·키 버전·검색 제약·키 회전은 09 문서 기준으로 구현 설계에서 검증한다.

## F22 층별 예외 확장 — PLAN-036 v1.1

사용자 승인(2026-12-02)으로 OperatingPolicy의 대상에 Floor를 추가했다. 대상 FK(buildingId/floorId/spaceId)는 정확히 하나만 존재한다. 미저장 층은 INHERIT/version0이며 기존 운영 결과를 보존한다. 건물→층→공간 상속, 모든 자체 표의 교집합, 상위 휴무 우선을 적용한다. 층 정책 변경은 Floor 운영 revision/resource version과 최소 이력을 원자적으로 갱신하고 하위 정책을 복제하지 않는다. 층/건물 삭제의 경고 snapshot·cascade에는 층 정책/표/휴무/이력을 포함한다. [계약](contracts/F22-operating-hours-api.md), [검증](../qa/reports/F22-FLOOR/runs.md).

## F24 조회 기반 구현 — 2026-12-04

최소 Reservation/SpaceBlock 테이블을 도입했다. 공간 FK는 CASCADE, 예약자/처리자 User는 RESTRICT이며 시간 순서·상태·version CHECK와 시간 조회 인덱스를 둔다. 제목·설명·참석자는 아직 모델에 없고 runtime은 읽기만 허용한다. 상단 ERD/예약 전체 설계와 SpaceOccupancy·배제 제약은 이후 F25/F32 범위를 포함한 목표 구조다. F24에서 동시 확정·예약 생성·점유 쓰기 무결성이 완성됐다는 뜻이 아니다. [F24 계약](contracts/F24-daily-timetable-api.md), [계획](plans/PLAN-043-F24-daily-space-timetable.md).

## F25 생성 기반 구현 — 2026-12-04

F24의 최소 예약/차단에 제목·설명·공개범위와 ReservationParticipant(본인 MEMBER), ReservationChange(CREATED), OutboxEvent(발송 전 PENDING), SpaceOccupancy, ReservationRequest를 추가했다. 기존 데이터는 제목을 지어내 채우지 않아 legacy nullable로 보존하며 신규 API는 제목을 필수 검사한다.

공유 SpaceOccupancy의 반열림 tstzrange 배제 제약과 원본 예약/차단 동기화 trigger가 두 종류 사이의 겹침도 차단한다. btree_gist는 사용자 승인 후 기존 DB 관리자로 app에 설치했으며 migrator/app에 CREATE·superuser 권한을 부여하지 않았다. runtime은 예약 생성에 필요한 INSERT만, 점유 직접 쓰기·원본 예약 변경/취소·차단 생성은 허용하지 않는다.

예약·점유·본인 참석자·최소 이력·Outbox와 세션 범위 요청 결과는 같은 transaction에서 저장된다. 세션+요청키 유일성과 fingerprint로 중복을 막고, 부모 예약 삭제 후 요청결과 FK는 NULL로 남아 동일키 재시도410이 된다. 원문 제목/설명은 이력·Outbox에 복제하지 않는다. 예약 종속 자료는 cascade하되 세션/회원 원본을 부모 공간 삭제로 지우지 않는다. 삭제 preview/manifest/counts에 새 종속4종을 포함한다.

실제 공용 DB/API 개발 검증2회차 PASS·owned 자료 정리 완료. 프론트/독립 DB 경쟁·브라우저 검증도 통과했으며 사용자 수용은 별도 대기다. [F25 계약](contracts/F25-single-reservation-api.md), [계획](plans/PLAN-044-F25-single-reservation.md), [개발 검증](../backend/docs/f25-verification.md).
