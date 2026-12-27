# 06. 기술 아키텍처

## 1. 확정 스택과 권장 도구

| 영역 | 확정 | 권장·구현 시 결정 |
| --- | --- | --- |
| Frontend | React + TypeScript | Vite, 라우터, 서버 상태 라이브러리 |
| Backend | Node.js + NestJS | REST API, OpenAPI 문서 |
| ORM·Migration | Prisma + Prisma Migrate | 호환 버전 고정, PostgreSQL 전용 SQL을 동일 이력에서 관리 |
| DB | PostgreSQL | DB 버전·호스팅·백업 방식 결정 |
| 인증 | 초기: 직접 로그인 + Google OAuth. Kakao/Naver는 고도화 | 서버 세션과 HttpOnly 쿠키 권장 |
| 저장소 | TypeScript 모노레포, frontend/backend/qa 역할 분리 | 각 역할별 독립 패키지·잠금·설정, 공통 버전 조율 |
| 서비스 구조 | 모듈형 모놀리식 | 초기 API·알림 작업을 한 코드베이스에서 운영 |
| 알림 | Slack | Slack App + Bot API 권장 |
| 로컬 실행 | Docker PostgreSQL + IntelliJ에서 API·웹 직접 실행 | Compose 구성·IDE 실행 설정·포트 구체화 |
| 개발계 배포 | 프론트엔드·백엔드·PostgreSQL 모두 Docker | 이미지·서버·TLS·볼륨·백업 구체화 |

Flyway는 사용하지 않는다. 마이크로서비스·메시지 브로커·Redis를 초기 필수 구성 요소로 추가하지 않는다. 패키지 버전과 최종 라이브러리는 구현 시점에 공식 호환성을 확인한다.

## 2. 확정 저장소 기본 구조

폴더 구조·역할별 쓰기 경계·동일 파일 동시 수정 금지의 기준은 [CLAUDE.md](../CLAUDE.md)와 `.claude/agents/` 정의다(2026-12-27 이전 기준은 [Codex 시기 지침 보관본](archive/codex-AGENTS-2026-12.md)). 루트 `AGENTS.md`는 현재 Codex 검수자 지침이다. 최상위 역할 폴더를 분리하며 소스·실행 설정은 상세 계획 승인 후 생성한다. 현재 F01 로컬 DB와 F02 백엔드 기반을 완료했다. [CLAUDE.md](../CLAUDE.md) · [체크리스트](11-implementation-checklist.md)

```text
space-hub/
├─ CLAUDE.md                     # Claude 상시 지침 (AGENTS.md는 Codex 검수자 지침)
├─ AGENTS.md
├─ frontend/                     # frontend 역할 전용 쓰기 영역
│  ├─ AGENTS.md
│  ├─ src/
│  │  ├─ app/
│  │  ├─ features/
│  │  ├─ shared/ui/
│  │  └─ generated/
│  ├─ public/
│  ├─ tests/
│  ├─ docs/
│  ├─ package.json
│  └─ Dockerfile
├─ backend/                      # backend 역할 전용 쓰기 영역
│  ├─ AGENTS.md
│  ├─ src/
│  │  ├─ modules/
│  │  └─ common/
│  ├─ prisma/
│  │  ├─ schema.prisma
│  │  ├─ migrations/
│  │  └─ seed/
│  ├─ contracts/
│  ├─ infra/docker/
│  │  ├─ local/
│  │  └─ dev/
│  ├─ scripts/
│  ├─ tests/
│  ├─ docs/
│  ├─ package.json
│  └─ Dockerfile
├─ qa/                           # qa 역할 전용 쓰기 영역
│  ├─ AGENTS.md
│  ├─ tests/                     # integration/, e2e/, security/
│  ├─ fixtures/
│  ├─ config/
│  ├─ scripts/
│  ├─ reports/                   # <작업-ID>/runs.md
│  ├─ artifacts/
│  └─ package.json
├─ ci/                           # orchestrator 공통 CI 연결
├─ workflows/                    # orchestrator 업무 매뉴얼
├─ tools/                        # orchestrator 공통 도구 목록·도구
└─ docs/                         # orchestrator 공통 문서
   ├─ plans/
   └─ contracts/
```

TypeScript 모노레포·모듈형 모놀리식은 유지한다. 역할별 독립 패키지·잠금 파일·도구 설정을 기본으로 하며 기존 pnpm workspaces 권장안은 역할 밖 쓰기를 유발하는 공유 설치를 전제로 채택하지 않는다. 버전 일치는 오케스트레이터가 조율한다.

- 프론트엔드 공통 UI·디자인 토큰은 `frontend/src/shared/ui/`에 둔다.
- Prisma·마이그레이션·시드·DB 클라이언트 생성물은 `backend/` 내부에서 관리한다.
- 로컬 DB·개발계 전체 Docker 구성은 `backend/infra/docker/`에 두고 앱별 Dockerfile은 해당 앱 폴더 소유자가 작성한다.
- 합의 API 계약은 `docs/contracts/`, 서버 생성 스키마는 `backend/contracts/`, 소비자 생성 클라이언트는 `frontend/src/generated/`에서 관리한다. 역할 간 공용 쓰기 패키지는 두지 않는다.
- QA는 `qa/` 내부의 설정·독립 테스트·산출물·보고서만 수정한다. 서비스 실행·테스트 데이터 준비가 다른 폴더를 변경한다면 담당 소유자에게 요청한다.
- 다른 폴더는 읽어 참고할 수 있지만 생성·수정·삭제·이동하지 않는다. 공통 문서·루트·CI 변경은 오케스트레이터, 제품 변경은 해당 소유자가 반영한다.
- 이 구조는 협업상 쓰기 제한이며 OS 접근 격리까지 자동 보장하지 않는다. 기술적 격리는 별도 승인·구성 대상이다.
- `workflows/`는 재사용 업무 절차, `tools/`는 공통 도구 목록·인터페이스 영역이며 오케스트레이터가 관리한다. 역할별 기존 CLI·스크립트를 재사용하고 모든 도구를 공통 폴더로 옮기지 않는다. 실제 실행 코드는 계획 승인 후 추가한다.

## 3. 모듈 책임과 경계

| 모듈 | 책임 | 경계 |
| --- | --- | --- |
| Auth | 인증·세션·OAuth 연결·복구 | 회원 승인 판단을 우회하지 않음 |
| Members | 가입 심사·회원 상태·역할 | 공간 예약 로직 소유하지 않음 |
| Spaces | 건물·층·공간·차단 | 차단 시 Reservations와 일관된 점유 처리 |
| Reservations | 예약·참석자·점유·변경 이력 | 예약 확정의 트랜잭션 경계 소유 |
| Policies | 예약 규칙 검증 | 초기 고정 정책, 고도화에서 저장·편집 추가 |
| Notifications | Outbox·예정 작업·수신자·재시도 | 예약 성공을 Slack 성공에 종속하지 않음 |
| Integrations/Slack | 연결·메시지 전송·응답 변환 | 외부 API를 도메인 서비스에 직접 확산하지 않음 |
| Audit | 업무 처리 이력 | 비밀번호·토큰·과도한 개인정보 기록 금지 |

모듈은 다른 모듈의 임의 테이블 갱신 대신 공개 애플리케이션 서비스를 호출한다. 예약과 Outbox처럼 원자성이 필요한 작업은 명시적 트랜잭션을 공유한다. 핵심 정책은 React 코드가 아니라 서버에서 최종 강제한다.

## 4. 시스템 흐름

```mermaid
flowchart LR
    Browser[React 웹] --> API[NestJS API]
    API --> DB[(PostgreSQL)]
    API --> OAuth[Google OAuth]
    DB --> Jobs[알림 작업 처리기]
    Jobs --> Slack[Slack API]
    Jobs --> DB
```

작업 처리기는 초기에는 같은 NestJS 앱에서 실행할 수 있다. 복수 인스턴스에서도 DB 잠금·작업 임대로 중복 처리를 제어한다. 이후 동일 저장소에서 별도 프로세스로 분리할 수 있다.

## 5. 인증·보안 설계

- 직접 비밀번호는 Argon2id 등 적절한 해시로 저장하는 것을 권장한다.
- 브라우저 인증은 서버 세션 + Secure·HttpOnly 쿠키를 권장한다. SameSite·CSRF·CORS 정책을 함께 설계한다.
- 로그인·가입·복구·회원 검색 요청은 적절한 호출 제한을 적용한다.
- OAuth 콜백은 제공자별 state·nonce·PKCE 등 지원되는 검증을 적용한다.
- 제공자 subject로 신원을 구분하며 이메일 일치로 자동 계정 병합하지 않는다.
- 세션 검증 시 현재 회원 상태·권한을 확인하거나 즉시 철회 가능한 구조를 사용한다.
- 가입 대기 세션과 활성 회원 접근 권한을 분리한다.
- 비밀번호 재설정 토큰은 짧은 만료·단일 사용·해시 저장을 적용한다.
- API에서 예약자·참석자·관리 범위·공개 정책을 검사한다. UI 버튼 숨김만으로 제어하지 않는다.
- 사진 업로드는 파일 형식·크기·접근 경로를 검증한다.
- Slack·OAuth 비밀은 서버 환경 변수 또는 비밀 저장소에서 관리한다.

개인정보·보안 상세 설계와 초기 출시 기준 제안은 [09 문서](09-privacy-and-security.md)를 함께 적용한다. 특히 다음을 추가한다.

- 건물 관리 권한과 비공개 상세 열람 권한 분리, 운영자 추가 인증·중요 작업 재인증.
- 민감 API의 필드 허용 목록·공유 캐시 금지, 계정 전환 시 클라이언트 캐시 제거.
- DB·백업·파일 암호화, 비밀 키 분리·회전, 앱 실행/마이그레이션 DB 계정 분리.
- 허용 origin·CSRF·보안 응답 헤더, 출력 인코딩·파일 메타데이터 제거.
- 접속기록 위변조 방지와 최소 원문 기록, 보존 만료 작업·개인정보 요청 처리.
- Outbox·백업 복원·Slack 복제본까지 정정·삭제의 영향 범위 추적.
- 운영 데이터의 개발 환경 복제 금지, 의존성·비밀 검사, 사고 대응 절차.

보존·파기 작업은 기존 DB 작업 처리 인프라를 활용할 수 있다. 별도 마이크로서비스를 필수로 만들지 않는다.

## 6. API 초안

경로와 메서드는 구현 계약 작성 시 확정한다. 일반 조회와 운영 API 모두 인증·역할·대상 범위를 검사한다.

| 영역 | 예시 API |
| --- | --- |
| 인증 | `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` |
| OAuth | `GET /auth/oauth/:provider`, `GET /auth/oauth/:provider/callback` |
| 복구 | `POST /auth/password-reset/request`, `POST /auth/password-reset/confirm` |
| 심사 | `GET /admin/membership-applications`, `POST /admin/membership-applications/:id/approve`, `POST /admin/membership-applications/:id/reject` |
| 건물·공간 조회 | `GET /buildings`, `GET /buildings/:id/spaces`, `GET /spaces/:id` |
| 가용 현황 | `GET /availability?buildingId=...&date=...` |
| 예약 | `POST /reservations`, `GET /reservations/:id`, `PATCH /reservations/:id`, `POST /reservations/:id/cancel` |
| 내 일정 | `GET /me/reservations?relation=organizer` 또는 `relation=participant` |
| 참석자 검색 | `GET /members/search?q=...` |
| 건물 운영 | `POST /admin/buildings`, `PATCH /admin/buildings/:id`, 층·공간 CRUD에 준하는 경로 |
| 차단 | `POST /admin/spaces/:id/blocks`, `POST /admin/blocks/:id/release` |
| Slack 연결 | 회원 연결 시작·콜백·해제, 운영자 워크스페이스 설치·상태 조회 |
| 알림 설정 | `GET /admin/notification-rules`, `PUT /admin/notification-rules/:id` |
| 발송 이력 | `GET /admin/notification-deliveries`, `POST /admin/notification-deliveries/:id/retry` |

### 오류 계약

업무 코드와 사용자 메시지를 분리한다. 권장 오류 코드는 `MEMBERSHIP_PENDING`, `MEMBERSHIP_SUSPENDED`, `SPACE_UNAVAILABLE`, `RESERVATION_CONFLICT`, `POLICY_VIOLATION`, `CAPACITY_EXCEEDED`, `STALE_VERSION`, `FORBIDDEN`이다.

예약 충돌·버전 불일치는 HTTP 409를 권장한다. 검증 실패는 필드별 원인을 반환한다. 비공개 예약 때문에 충돌하더라도 해당 예약의 제목·참석자·설명을 오류에 넣지 않는다.

### 계약 및 타입

- OpenAPI 기반 계약을 유지하고 프런트엔드 타입·클라이언트 생성 활용을 검토한다.
- Prisma 모델 전체를 브라우저 응답 타입으로 노출하지 않는다.
- 공유 타입과 별개로 서버 런타임 입력 검증을 수행한다.
- 재시도 가능한 예약 생성 요청은 요청 키를 이용한 멱등 처리와 중복 생성 방지를 권장한다.

## 7. DB와 마이그레이션

- 스키마와 모든 DB 변경은 Prisma Migrate 이력에 포함한다.
- 범위 제약·배제 제약·확장 등 스키마 언어 밖의 기능은 마이그레이션 SQL에서 관리한다.
- 개발·테스트·배포 DB에서 같은 마이그레이션을 재현한다.
- 운영 DB에 개발용 스키마 강제 동기화나 초기화 명령을 사용하지 않는다.
- 초기 전체 운영자 생성은 인증 정보를 하드코딩하지 않는 별도 절차로 제공한다.
- 예약 정책은 초기 서버 상수/정책 객체로 관리하고 관리자 편집 API는 제공하지 않는다.
- 향후 정책 변경은 기존 예약 유지·신규 예약 적용을 기본안으로 설계한다. 기존 예약 수정 시 적용 기준은 고도화 단계에서 확정한다.

## 8. 배포·운영 방향

환경은 로컬·테스트·개발계·운영계를 구분한다. **로컬 DB는 Docker, 사용자 로컬 확인은 IntelliJ에서 API·웹 직접 실행, 개발계는 API·웹·DB 모두 Docker 배포**로 확정했다. 운영계 구조·호스팅·도메인은 미정이다. 상세는 [10 로컬 개발·개발계 배포](10-local-development-and-deployment.md)를 따른다.

- 로컬 DB 전용 구성과 개발계 전체 Docker 구성을 분리한다. Compose 사용을 권장하되 최종 도구·파일 경로는 상세 계획에서 승인받는다.
- 개발계 프론트엔드는 정적 빌드를 제공하는 컨테이너, API는 NestJS 컨테이너, DB는 영속 볼륨을 사용하는 PostgreSQL 컨테이너로 구성한다.
- IntelliJ Run/Debug에서 재사용할 패키지 스크립트·작업 경로·환경 변수·실행/종료·확인 URL을 문서화한다. 로컬 확인에 앱 전체 컨테이너 실행을 필수로 요구하지 않는다.
- 로컬 API는 호스트에서 Docker DB 공개 포트로 연결하고, 개발계 API는 내부 DB 서비스 이름으로 연결한다. 브라우저 API 주소에 컨테이너 내부 주소를 사용하지 않는다.
- 가능하면 같은 사이트 경로의 API 프록시로 쿠키·CORS 운영 단순화.
- TLS, 환경별 OAuth 콜백 URL, Slack 설치 URL 분리.
- 마이그레이션을 통제된 배포 단계에서 적용.
- DB 영속 볼륨과 별도 백업·복구 검증, 사진 저장소 별도 관리. 개발계는 관리형 DB를 전제로 설계하지 않는다.
- 요청 ID 기반 로그, 예약 충돌·알림 지연·발송 실패·인증 오류 관측.
- 비밀 정보와 민감한 참석자 데이터를 로그에서 제외.
- DB 장애·외부 제공자 장애를 구분해 사용자에게 안내.

성능 목표와 동시 사용자 수는 사용자 규모 확인 후 정한다. 부하 검증은 시간표 조회와 같은 공간 동시 예약 요청을 우선한다.
