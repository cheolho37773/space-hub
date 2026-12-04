# space-hub

**회의실·상담실의 중복 사용과 갈등을 줄이기 위해 시작한 사내 공간 예약 서비스입니다.**

React · TypeScript · NestJS · PostgreSQL · Prisma

> 구현 코드와 실행 파일은 [`dev` 브랜치](https://github.com/cheolho37773/space-hub/tree/dev)에서 확인할 수 있습니다.

> **개발 중** · 인증·회원 승인, 건물·층·공간 관리, 사진, 운영 시간·휴무를 구현했습니다. 공간 탐색·필터까지 구현했으며, 예약 생성·Slack 알림은 다음 단계입니다.

[주요 기능](#주요-기능) · [설계와 문제 해결](#설계와-문제-해결) · [로컬 실행](#로컬-실행) · [로드맵](#로드맵) · [상세 문서](https://github.com/cheolho37773/space-hub/blob/dev/docs/README.md)

![건물 안내에서 운영 시간과 휴무를 조회하는 space-hub 화면](docs/assets/readme/building-guide.png)

*합성 데이터로 검증한 실제 구현 화면입니다. 건물·층·공간을 선택해 적용 운영 시간과 휴무를 확인합니다.*

## 만들게 된 계기

회사에 회의실 예약 시스템이 없어 직원들이 회의실과 상담실을 중복으로 사용하고, 이용 순서를 두고 갈등이 생기는 문제가 있었습니다. 공간 사용 정보를 공유하고 이용 기준을 일관되게 적용할 수 있는 서비스를 만들고자 **space-hub**를 시작했습니다.

| 현장에서 겪은 문제 | 해결 방향 |
| --- | --- |
| 같은 시간에 공간을 사용하려는 직원 간 충돌 | 시간표와 예약 확정 시점의 중복 방지 구현 예정 |
| 여러 건물의 공간과 운영 시간을 파악하기 어려움 | 건물·층·공간 안내와 운영 시간·휴무 조회 구현 |
| 이용 권한과 시설 운영 기준을 일관되게 관리하기 어려움 | 가입 승인·역할 기반 관리·상위 운영 정책 적용 구현 |

한 회사의 여러 건물에 있는 회의실·상담실을 대상으로 하며, 승인된 회원이 모든 건물의 공간을 이용하는 구조입니다.

## 주요 기능

현재 구현하고 검증한 기능입니다. 상세 진행 상태는 [기능 체크리스트](https://github.com/cheolho37773/space-hub/blob/dev/docs/11-implementation-checklist.md)에서 관리합니다.

| 영역 | 구현 내용 |
| --- | --- |
| 인증·회원 승인 | 이메일·비밀번호 및 Google 로그인, 가입 승인·반려, 계정·세션 관리 |
| 운영자 보호 | 회원/운영자 권한 구분, 운영자 MFA, 중요 변경 시 서버 권한·인증 재검증 |
| 공간 관리 | 건물·층·회의실/상담실 등록·수정·운영 중지, 수용 인원·설비 관리, 삭제 영향 확인 |
| 공간 사진 | 업로드·미리보기·순서 변경·삭제, 이미지 내용 검증·메타데이터 제거·암호화 저장 |
| 공간 탐색 | 건물·층·유형·인원·설비·날짜/시간 필터, 조건 유지·초기화, 운영 정책 기준 검색 |
| 운영 정책 | 건물→층→공간 상속, 시간 교집합·상위 휴무 우선, 출처별 휴무 조회 |
| 사용성 | 공간 찾기 상세 팝업·키보드 닫기·포커스 복귀, 일반회원 읽기 전용 안내, 관리자 전용 관리 화면, 반응형·다크 모드, 창 복귀 시 같은 인증의 선택 상태 유지 |

<details>
<summary>관리 화면: 층별 운영 시간과 휴무</summary>

![관리자가 층별 운영 시간과 건물·층 휴무 출처를 확인하는 화면](docs/assets/readme/operating-policy.png)

합성 데이터 화면입니다. 등록한 대상의 휴무와 상위에서 상속된 휴무를 구분하고, 해당 대상에서 직접 등록한 휴무만 해제할 수 있습니다.

</details>

## 기술 스택과 구조

| 영역 | 사용 기술·구성 |
| --- | --- |
| Frontend | React, TypeScript, Vite |
| Backend | Node.js, NestJS, REST API, 도메인 모듈을 나눈 모듈형 모놀리식 |
| 데이터 | PostgreSQL, Prisma, Prisma Migrate와 PostgreSQL 전용 SQL |
| 로컬 환경 | Docker PostgreSQL 한 개, IntelliJ 또는 CLI에서 API·웹 실행 |
| 검증 | 단위·서비스 검사, 실제 PostgreSQL/API 검사, 격리 브라우저 검사, 사용자 수동 수용 |

현재 로컬 개발 구조입니다. 웹은 상대 경로 `/api`로 API를 호출합니다.

```mermaid
flowchart LR
    Browser["브라우저"] --> Web["React · Vite"]
    Web -->|개발 프록시 /api| API["NestJS API"]
    API -->|Prisma · SQL| DB[(PostgreSQL)]
    API --> Photos["비공개 암호화 사진 저장소"]
```

```text
space-hub/
├── frontend/    # 웹 UI와 프론트엔드 검사
├── backend/     # API, Prisma schema/migrations, DB·서버 도구
├── qa/          # 독립 시나리오와 검증 기록
├── docs/        # 기획, 계약, 결정, 사용·수용 안내
├── workflows/   # 구현·검증·GitHub 작업 절차
└── tools/       # 공통 도구
```

## 설계와 문제 해결

### 1. 로그인과 이용 승인·관리 권한을 분리

**문제:** 소셜 로그인에 성공해도 회사 공간을 이용할 자격이나 운영 권한까지 갖는 것은 아닙니다.

**선택:** 로그인 세션, 회원 승인 상태, 역할, 운영자 MFA를 구분했습니다. 관리 API는 서버에서 권한과 인증 상태를 검증하며, 중요한 쓰기는 잠금을 획득한 뒤에도 다시 확인합니다.

**검증:** 승인·정지 상태, 관리자 접근, MFA 만료, Origin/CSRF 경계를 검사했습니다.

[인증·세션 구현](https://github.com/cheolho37773/space-hub/blob/dev/backend/src/modules/auth/) · [MFA 검증 기록](https://github.com/cheolho37773/space-hub/blob/dev/backend/docs/f17-verification.md) · [보안 설계](https://github.com/cheolho37773/space-hub/blob/dev/docs/09-privacy-and-security.md)

### 2. 상위 정책을 지키는 건물→층→공간 운영 시간

**문제:** 층이나 공간의 예외 설정이 건물의 제한을 다시 열거나, 동시에 편집한 결과가 덮어써질 수 있습니다.

**선택:** 기본 상속과 자체 운영 시간을 구분하고, 실제 운영 시간은 상위 정책과의 교집합으로 계산합니다. 상위 휴무는 하위에서 해제할 수 없게 했습니다. 정책 버전·리소스 버전·트랜잭션 잠금을 함께 사용해 변경 충돌을 판정합니다.

**검증:** 3단계 교집합, 같은 층으로의 휴무 전파와 다른 층 격리, 버전 충돌·동시 수정·삭제 연쇄 처리를 실제 DB/API에서 확인했습니다.

[정책 서비스](https://github.com/cheolho37773/space-hub/blob/dev/backend/src/modules/buildings/operating.service.ts) · [API 계약](https://github.com/cheolho37773/space-hub/blob/dev/docs/contracts/F22-operating-hours-api.md) · [검증 기록](https://github.com/cheolho37773/space-hub/blob/dev/qa/reports/F22-FLOOR/runs.md)

### 3. DB와 사진 파일의 수명주기를 함께 관리

**문제:** DB 변경과 파일 입출력은 하나의 DB 트랜잭션으로 묶이지 않습니다. 업로드·삭제 도중 실패하면 파일과 DB 상태가 어긋날 수 있습니다.

**선택:** 이미지의 형식·내용·크기를 검증하고 메타데이터를 제거한 뒤 암호화합니다. 파일 정리 상태를 DB에 기록하고, 실패한 정리는 제한된 재시도와 오류 상태로 추적합니다.

**검증:** 파일 처리 실패·삭제·부모 삭제·복구 경계를 자동 검사했고, 현재 dev 환경의 업로드·조회·순서·삭제는 사용자 수동 확인으로 마감했습니다.

[스토리지 구현](https://github.com/cheolho37773/space-hub/blob/dev/backend/src/modules/buildings/photo-storage.service.ts) · [사진 계약](https://github.com/cheolho37773/space-hub/blob/dev/docs/contracts/F21-space-photos-api.md) · [자동 검증](https://github.com/cheolho37773/space-hub/blob/dev/qa/reports/F21/runs.md) · [실제 dev 수용 기록](https://github.com/cheolho37773/space-hub/blob/dev/docs/manual-acceptance-F20-F22.md)

<details>
<summary>사용성 개선: 다른 창에서 돌아와도 현재 화면 유지</summary>

창 복귀 시 세션 재검증이 화면과 편집 초안까지 초기화하던 문제를 개선했습니다. 같은 인증 상태의 백그라운드 재검증은 현재 선택을 보존하고, 실제 계정·권한 변경은 기존 무효화 흐름을 따릅니다.

[설계·변경 기록](https://github.com/cheolho37773/space-hub/blob/dev/docs/plans/PLAN-033-UI05-preserve-screen-on-focus.md) · [브라우저 검증](https://github.com/cheolho37773/space-hub/blob/dev/qa/reports/UI05/runs.md)

</details>

## 검증과 개발 기록

검증 종류와 확인 범위를 구분해 기록합니다.

| 방법 | 확인하는 내용 | 대표 근거 |
| --- | --- | --- |
| 단위·서비스 검사 | 입력·정책 계산·상태 전이·실패 처리 | [운영 정책 검사](https://github.com/cheolho37773/space-hub/blob/dev/backend/tests/f22-policy.test.ts) |
| 실제 DB·API | 제약·권한·트랜잭션·동시성·cascade | [층별 예외 QA](https://github.com/cheolho37773/space-hub/blob/dev/qa/reports/F22-FLOOR/runs.md) |
| 브라우저 대역 | 실제 UI 조작·탐색·상태 보존·반응형 | [건물 안내 탭 QA](https://github.com/cheolho37773/space-hub/blob/dev/qa/reports/UI09/runs.md) |
| 사용자 수동 확인 | IntelliJ dev 환경에서 실제 기능·사진 연동 | [F20~F22 수용 기록](https://github.com/cheolho37773/space-hub/blob/dev/docs/manual-acceptance-F20-F22.md) |

개발은 **기능 계획 → 구현·검증 → 이슈별 커밋·PR → `dev` 병합** 순서로 진행합니다. 설계 변경과 실패 원인·수정·재검증은 [계획](https://github.com/cheolho37773/space-hub/blob/dev/docs/plans/)과 [개선 기록](https://github.com/cheolho37773/space-hub/blob/dev/docs/lessons-learned.md)에 남깁니다.

## 로컬 실행

먼저 `dev` 브랜치로 전환한 뒤 아래 안내를 따르세요.

필요 도구는 **Node.js 24.22.2, pnpm 10.34.9, Docker**입니다. 패키지별 잠금 파일을 사용합니다.

처음 실행할 때는 [공용 로컬 DB 준비](https://github.com/cheolho37773/space-hub/blob/dev/backend/docs/local-database.md), [환경·비밀 설정](https://github.com/cheolho37773/space-hub/blob/dev/docs/12-environment-and-secrets.md), [최초 운영자 준비](https://github.com/cheolho37773/space-hub/blob/dev/backend/docs/f05-members-bootstrap.md)를 먼저 확인하세요. 인증·Google·MFA·사진 설정과 Prisma Client/마이그레이션 준비가 필요하며 실제 `.env` 값과 자격정보는 저장소에 포함하지 않습니다.

의존성 준비는 각 역할 폴더에서 수행합니다. 백엔드는 [전용 설치 진입점](https://github.com/cheolho37773/space-hub/blob/dev/backend/docs/backend-development.md)을 사용합니다.

```sh
# 저장소 루트: backend 의존성 준비
node backend/scripts/backend.mjs install
node backend/scripts/backend.mjs engines

# frontend 의존성 준비
cd frontend
pnpm install --frozen-lockfile
cd ..
```

필수 설정과 DB 준비를 마친 환경에서는 다음 순서로 실행합니다.

```sh
# 저장소 루트: 공용 PostgreSQL 기동
node backend/scripts/local-db.mjs up dev
```

```sh
# 터미널 1 — 저장소 루트에서
cd backend
pnpm start:dev
```

```sh
# 터미널 2 — 저장소 루트에서
cd frontend
pnpm dev
```

| 대상 | 로컬 주소 |
| --- | --- |
| 웹 | http://127.0.0.1:43122 |
| API 준비 상태 | http://127.0.0.1:43121/api/health/ready |
| PostgreSQL | 127.0.0.1:15432 |

IntelliJ에서도 backend/frontend의 `package.json`에 있는 같은 스크립트를 Run 구성으로 사용합니다. [공간 찾기 실행·수동 확인](https://github.com/cheolho37773/space-hub/blob/dev/docs/f23-intellij-check.md) · [상세 팝업 확인](https://github.com/cheolho37773/space-hub/blob/dev/docs/ui10-intellij-check.md)과 [기능 통합 확인 절차](https://github.com/cheolho37773/space-hub/blob/dev/docs/manual-acceptance-F20-F22.md)를 참고하세요.

## 로드맵

| 단계 | 상태 |
| --- | --- |
| 인증·회원 승인·공간 관리·사진·운영 시간/휴무 | 구현·검증, F20~F22 사용자 수용 완료 |
| 건물별 공간 탐색·필터 | F23 구현·자동 검증·사용자 수용 완료(2026-12-04) |
| 일간 시간표·예약 생성·충돌 방지·참석자·변경/취소 | 예정 |
| 점검 차단·Slack 알림·리마인더 | 예정 |
| 개발계 전체 Docker 배포·초기 출시 통합 검증 | 예정 |

예약 정책의 초기 기획은 **30분 단위·최대2시간·30일 전 예약·단건 즉시 확정**입니다. 예약 기능 구현 시 서버와 DB에서 검증할 예정입니다. [전체 구현 체크리스트](https://github.com/cheolho37773/space-hub/blob/dev/docs/11-implementation-checklist.md)

## 더 알아보기

- [서비스 기획](https://github.com/cheolho37773/space-hub/blob/dev/docs/01-product-plan.md) · [기술 아키텍처](https://github.com/cheolho37773/space-hub/blob/dev/docs/06-technical-architecture.md)
- [API 계약 목록](https://github.com/cheolho37773/space-hub/blob/dev/docs/contracts/) · [Prisma 데이터 모델](https://github.com/cheolho37773/space-hub/blob/dev/backend/prisma/schema.prisma)
- [제품·기술 결정 기록](https://github.com/cheolho37773/space-hub/blob/dev/docs/08-decisions-and-open-questions.md)
- [상세 문서 목차](https://github.com/cheolho37773/space-hub/blob/dev/docs/README.md)
