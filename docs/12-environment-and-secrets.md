# 12. .env 및 비밀 설정 관리

DEV02 포트 변경(PLAN-025 승인 범위): backend 비추적 `.env.app.dev`는 `API_PORT=3100` 한 필드만 수정하며 나머지 비밀/값·0600 권한을 보존한다. frontend의 기존 `API_PROXY_TARGET`이 있으면 개발 기준3100에 맞춘다. 전체 환경 재생성·키 교체·실제 값 출력은 하지 않는다. QA3001과 브라우저 Origin5173/Google redirect는 유지하며, inherited/IntelliJ override의 옛3000은 제거하거나3100으로 맞춘다.

작성일: 2026-11-16 · 상태: 비밀 설정 외부화 규칙

**노출되면 안 되는 고정 설정·인증정보는 하드코딩하지 않고 비추적 `.env`에서 읽는다.** 현재는 가이드 작성이며 실제 환경 파일·Git/Docker 제외 설정은 상세 구현계획 승인 후 소유자가 구성한다. 실제 키를 이 문서·프롬프트에 복사하지 않는다.

## 1. 외부화 대상

| 항목 | 관리 방식 |
| --- | --- |
| DB 비밀번호·인증정보 포함 DATABASE_URL | backend 전용 `.env`, 프론트엔드 전달 금지 |
| 세션 서명·서버 암호화 키 | 실제 사용하는 변수만 backend `.env`에서 주입 |
| Google client secret(초기), Kakao·Naver secret(고도화 도입 시) | backend `.env`, 번들·콜백 로그 노출 금지 |
| Slack Bot token·signing secret·Webhook URL | 고정 연동 비밀은 backend `.env`, 설정 API 원문 반환 금지 |
| 메일·파일 저장소·외부 API 서비스 키 | 실제 도입한 서비스만 backend `.env`에 추가 |
| 이미지 저장소·배포 자격 정보 | 서버/배포 환경의 비추적 `.env` 또는 승인된 비밀 저장소에서 주입 |
| QA 계정·테스트 연결 정보 | qa 전용 `.env`, 합성 계정·테스트 DB만 사용 |

공개 포트·API 주소도 환경별 설정으로 분리할 수 있지만 비밀과 구분한다. 사용하지 않는 키·권한은 수집하지 않는다.

## 2. .env에 모으지 않을 데이터

- 예약자·참석자 개인정보·예약 내용·감사 이력은 기존 DB·권한·보존 정책을 적용한다. `.env`를 개인정보 저장소로 사용하지 않는다.
- 런타임 세션·복구 토큰·사용자별 OAuth/Slack 연결 토큰은 기존 인증/연동 설계에 따라 해시 또는 암호화한다. 사용자별 토큰을 매번 `.env`에 쓰지 않는다. 서버의 고정 암호화 키는 `.env`/승인된 키 관리에서 받는다.
- 인증서·PEM·서비스 계정 파일 등은 비추적·접근 제한된 파일/비밀 저장소에 두고 `.env`에는 경로·참조를 설정할 수 있다. 원문을 예시·저장소에 넣지 않는다.

## 3. 역할별 파일 위치·로딩

F21 사진 설정은 `backend/.env.photos.dev`/`.env.photos.test`의 `PHOTO_TARGET`, `PHOTO_ROOT`, `PHOTO_KEY_ID`, `PHOTO_ENCRYPTION_KEY`로 분리한다. 준비 도구는 기존 설정/키를 덮지 않으며0600·환경별 키 분리·비공개 root0700을 검증한다. 실제 main/start/watch/debug는 사진 설정을 필수 로딩하고, 합성 DI fixture의 disabled 기본값을 실제 시작 경로의 fallback으로 사용하지 않는다. 암호화 파일·DB 참조·해당 keyId 키를 함께 복원해야 하며 키 분실을 자동 재생성으로 숨기지 않는다. 사진 원문/원본명·키를 채팅/로그/정적 public/이미지에 넣지 않는다. [PLAN-029](plans/PLAN-029-F21-space-photos.md)·[backend 인계](../backend/docs/f21-space-photos.md)를 따른다. 현재 UI/독립 QA 진행 상태는 계획의 최신 기록을 확인한다.

DEV01의 `DEV_MFA_SESSION_FRESHNESS`는 비밀이 아닌 서버 정책 설정이지만, 다른 서버 설정과 함께 비추적 `backend/.env.app.dev`에서 관리한다. 정확한true를 검증된 loopback dev에서만 허용하고 미지정/false는 기본5분이다. test true/오타/상속 충돌은 시작 거절한다. frontend 환경 변수로 옮기지 않는다. 변경 후 IntelliJ backend를 다시 시작해야 하며 false/키 삭제 후 재시작으로 해제한다. [DEV01 계획](plans/PLAN-015-DEV01-development-mfa-session.md)·[실행 안내](../backend/docs/dev01-mfa-freshness.md)를 따른다.

DEV03의 `DEV_DISABLE_RESOURCE_RATE_LIMIT`도 서버 전용 비추적 `backend/.env.app.dev`에서 관리한다. 정확한 true는 검증된 dev/development·127.0.0.1:3100·dev DB 조합에서만 건물·층·공간 공통 요청 제한을 해제한다. 미지정/false는 기존 제한이며 test true/오타/빈 값/상속 충돌은 시작 거절한다. 인증·MFA·Origin/CSRF와 별도 로그인/비밀번호/회원 제한은 유지한다. 사용자 승인으로 실제 dev 파일의 해당 옵션만 true로 적용했고 다른 값·0600/비추적을 보존했다. IntelliJ backend 재시작 후 적용되며, false/키 삭제 후 재시작하면 복구된다. 기존 카운터는 삭제하지 않는다. [PLAN-027](plans/PLAN-027-DEV03-local-resource-rate-limit.md)·[실행 안내](../backend/docs/dev03-resource-rate-limit.md)를 따른다.

| 위치 | 용도 |
| --- | --- |
| `backend/.env` | 로컬 API·DB·연동 설정. 필요한 변수만 프로세스별 전달 |
| `backend/.env.mfa.dev` / `.env.mfa.test` | F17의 target별 암호화/복구 hash 키. 0600·비추적·서로 다른 키, 기존 값 덮어쓰기 금지 |
| `backend/infra/docker/dev/.env` 등 서버 환경 파일 | 개발계 Docker 실행, 서버에서 별도 생성하며 비추적 |
| `frontend/.env` | 브라우저에 공개되어도 되는 설정만 |
| `qa/.env` | QA 전용 테스트 설정, 운영 비밀 금지 |
| 각 역할의 `.env.example` | 변수명·설명·자리표시자만 포함해 공유 |

`.env.local`, `.env.test`, `.env.development` 등 변형 파일도 실제 값이 있으면 동일하게 비추적 관리한다. 파일명만으로 실제 로딩을 보장하지 않는다. 프레임워크·Prisma CLI·Docker·IntelliJ별 파일 경로·작업 디렉터리·우선순위를 명시하고 검증한다.

IntelliJ 공유 실행 설정에는 값 대신 비추적 파일 경로·변수 이름만 둔다. 특정 플러그인·자동 로딩을 전제하지 않는다. backend의 환경 파일 전체를 frontend/qa에 복사하지 않는다. 각 소유자가 자기 폴더 안에서 관리하고 변수 계약 변경은 오케스트레이터가 조율한다.

## 4. 프론트엔드 공개 경계

**`.env`에 썼다고 브라우저에서 비밀이 되는 것은 아니다.** 클라이언트에 주입한 값은 번들·네트워크·개발자 도구에서 확인할 수 있다. DB URL·OAuth secret·Slack token·메일/저장소 비밀·서버 키는 frontend `.env`에 넣지 않는다.

Vite를 채택하면 `VITE_*` 값은 클라이언트 코드에 공개될 수 있으므로 공개 주소·비민감 플래그만 둔다. prefix를 바꿔도 공개 경계는 같다. 비밀이 필요한 호출은 backend에서 처리한다. [Vite 공식 안내](https://vite.dev/guide/env-and-mode)

## 5. Git·이미지·로그 노출 방지

- 소스·테스트·시드·설정·Dockerfile·Compose·문서·Workflow·프롬프트·보고서에 실제 비밀을 넣지 않는다.
- 실제 `.env`·변형 파일은 Git 제외, `.env.example`은 자리표시자만 허용한다. 예시 파일도 내용 검토가 필요하다.
- Docker 빌드 컨텍스트에서 환경 파일·개인키를 제외하고 이미지에 복사하지 않는다.
- Dockerfile의 `ARG`·`ENV`로 비밀을 빌드에 굽지 않는다. 실행 시 필요한 변수만 주입하고 빌드에 비밀이 필요하면 승인된 secret mount 등을 사용한다. [Docker build secrets](https://docs.docker.com/build/building/secrets/)
- 환경 변수도 서버/Docker 권한을 가진 사람이 볼 수 있다. `.env`만으로 접근 통제·암호화·키 분리가 끝난 것으로 보지 않는다.
- 환경 전체 출력·URL 전체 로깅·비밀 포함 명령 인자를 피한다. 콘솔·CI·스크린샷·에러 응답에 원문을 남기지 않는다.
- 환경 파일을 정적 파일·서비스 응답·다운로드로 제공하지 않는다. CI artifact·캐시에도 포함하지 않는다.

아래는 구현 시 적용·검증할 Git 제외 규칙 예시다. 아직 실제 설정이 완료되었다는 뜻은 아니다.

```gitignore
.env
.env.*
!.env.example
!.env.*.example
```

이미 추적한 비밀은 제외 규칙만으로 제거되지 않는다. 실제 추적 상태·이미지 컨텍스트를 따로 확인한다.

## 6. 예시 변수와 시작 검증

아래는 backend 후보 변수이며 실제 사용하는 인증/연동만 필수화한다. 초기 OAuth 설정은 Google만 준비하며 Kakao·Naver 키를 요구하거나 시작 필수값으로 검사하지 않는다. 해당 변수·비밀 관리는 고도화 구현계획에서 추가한다. 최종 목록은 상세 계획에서 결정한다.

```dotenv
DATABASE_URL=__SET_LOCALLY__
SESSION_SECRET=__SET_LOCALLY_IF_USED__
GOOGLE_CLIENT_ID=__SET_LOCALLY__
GOOGLE_CLIENT_SECRET=__SET_LOCALLY__
SLACK_BOT_TOKEN=__SET_LOCALLY_IF_USED__
```

필수 변수의 누락·자리표시자·잘못된 형식은 시작 시 검증하고 값이 아닌 변수명·안내만 출력한다. 미설정 연동은 가짜 성공으로 처리하지 않는다. 로컬 API의 호스트 DB 주소와 개발계 내부 DB 서비스 이름을 구분한다. Docker 치환용 파일과 컨테이너 변수 전달도 별도로 확인한다.

F12는 backend의 비추적 `.env.google.dev`/`.env.google.test`와 GOOGLE_OAUTH_ENABLED·GOOGLE_CLIENT_ID·GOOGLE_CLIENT_SECRET·GOOGLE_REDIRECT_URI·GOOGLE_FLOW_ENCRYPTION_KEY 로더를 구현했다. disabled 기본 상태는 직접 로그인을 막지 않으며 enabled=true일 때 Google 필수값·정확한 callback·전용 key를 검증한다. prepare가 생성한0600 파일/key는 사용자 입력 후 덮어쓰거나 재생성하지 않는다. 실제 client secret과 키는 frontend에 전달하지 않는다. dev migration/보존 완료 후 사용자가 enabled만 true로 바꿔 실제 연동을 확인하는 단계이며 [설정 안내](google-oauth-setup.md)·[PLAN-017](plans/PLAN-017-F12-google-signin.md)을 따른다.

F17 승인된 MFA 변수는 `MFA_TARGET`, `MFA_KEY_ID`, `MFA_ENCRYPTION_KEY`, `MFA_RECOVERY_SECRET`이다. 실제 키는 backend 소유 준비 도구로 생성/검증하며 값을 채팅·문서·실행 인자에 복사하지 않는다. 암호화 키가 맞지 않는 기존 seed를 자동 초기화하거나 새 키로 덮어쓰지 않는다. QR/사용자별 TOTP seed는 고정 환경 설정이 아니므로 DB에 암호화하고 복구 코드는 hash로 저장한다. 상세 구현 상태는 [PLAN-009](plans/PLAN-009-F17-admin-mfa-recovery.md)을 따른다. 오프라인 일회용 grant 요청 파일도 비추적0600 `.env`로 한정하고 실제 dev 초기화는 별도 승인/사용자 직접 실행을 따른다.

B5·B6 Slack 변수는 backend의 비추적 `.env.slack.dev`/`.env.slack.test`에 둔다: `SLACK_ENABLED`(기본 false), `SLACK_BOT_TOKEN`, `SLACK_TEAM_ID`, `SLACK_ENV_LABEL`(TEST·DEV), `SLACK_API_BASE`(기본 Slack, 테스트용 loopback만 허용). `pnpm run slack:prepare -- dev`가 0600 빈 틀을 만들며 기존 파일은 덮어쓰지 않는다. Slack에서 들어오는 요청이 없어 서명 비밀은 쓰지 않는다. [준비 안내](slack-test-setup.md)를 따른다.

## 7. 교체·사고 대응·완료 확인

유출 의심 시 파일 삭제·마스킹만 하지 말고 자격 정보를 철회·교체하고 커밋·로그·이미지·배포의 영향 범위를 확인한다. 키 교체는 암호화 데이터·세션·연결에 미치는 영향을 검토하고 복구 계획을 갖춘다. 기존 사고 대응·사용자 승인·도구 권한과 자기 개선/QA 상한을 따른다.

- [ ] 코드·예시·문서·프롬프트·추적 파일에 실제 비밀이 없다.
- [ ] 실제 환경 파일은 비추적이고 접근 권한·환경 분리가 적용됐다.
- [ ] 웹 번들·정적 파일·이미지·빌드 기록·로그에 비밀이 없다.
- [ ] 변수 누락/자리표시자 오류가 값 노출 없이 처리된다.
- [ ] IntelliJ·Prisma·Docker·테스트의 실제 환경 로딩을 확인했다.
- [ ] 사용자별 런타임 토큰·개인정보를 `.env`로 옮기지 않았다.
- [ ] 철회·교체·복구·노출 시 보고 절차가 준비됐다.
