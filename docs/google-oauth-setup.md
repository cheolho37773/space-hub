# Google 로그인 로컬 설정 안내

작성일2026-11-23 · 관련 [PLAN-017 v1.0](plans/PLAN-017-F12-google-signin.md) **구현·독립 QA·test/dev 적용·실제 Google/IntelliJ 사용자 수용 완료**. 사용자가 “전체 수동 확인 완료”를 보고했다. 아래는 재설정/신규 환경 준비용 안내로 유지하며 기존 key/파일을 다시 생성하지 않는다. 실제 client secret은 채팅에 보내지 않는다.

## 1. 준비할 것

- Google Cloud 프로젝트와 그 프로젝트의 OAuth 클라이언트를 만들 권한.
- 로컬 실제 확인에 사용할 Google 계정. Google 로그인 비밀번호/MFA를 Codex에 알려줄 필요가 없다.
- 신규 가입 확인은 기존 직접 로그인 운영자와 **다른 연락 이메일**의 Google 계정으로 진행한다. 같은 이메일 계정은 자동 연결 금지/충돌 안내 확인에만 사용하며 연결은 F15 후속이다.
- space-hub 직접 로그인 운영자 계정은 기존 것을 유지한다. Google 가입 회원을 승인할 때 사용한다.

Google은 웹 클라이언트의 정확한 redirect 등록을 요구한다. loopback HTTP는 로컬 예외로 허용된다. 이 프로젝트는 `localhost` 대신 기존 origin인 `127.0.0.1`로 통일한다. [Google 공식 웹 서버 안내](https://developers.google.com/identity/protocols/oauth2/web-server)

## 2. Google Cloud에서 사용자 직접 준비

1. [Google Cloud Console](https://console.cloud.google.com/)에서 개발용 프로젝트를 선택하거나 새로 만든다. 운영 프로젝트와 키를 공유하지 않는 것을 권장한다.
2. Google Auth Platform의 Branding/Audience/Data Access를 설정한다. 콘솔 명칭은 계정/화면에 따라 다를 수 있다. 앱 이름은 space-hub, 지원/개발자 연락처는 본인이 관리하는 주소를 사용한다.
3. 회사 Workspace 내부 계정만 허용하도록 별도 결정한 상태가 아니므로 로컬 검증은 External/Testing을 기본 안내안으로 한다. 실제 확인 계정을 테스트 사용자에 추가한다. Workspace 관리 정책에 막히면 회사 관리자에게 확인하며 보안 설정을 임의 해제하지 않는다.
4. 필요한 범위는 `openid`, `email`이다. 이름은 앱에서 입력한다. Calendar/Drive/주소록/offline 권한은 추가하지 않는다.
5. Clients에서 **Web application** 유형 OAuth 클라이언트를 만든다. Desktop/service account/API key는 이 흐름의 대체물이 아니다.
6. 승인된 redirect URI에 아래 한 줄을 정확히 등록한다. 끝 슬래시/호스트/포트/경로가 다르면 다른 URI다.

```text
http://127.0.0.1:5173/api/auth/google/callback
```

7. Client ID와 Client Secret을 본인만 접근하는 안전한 곳에 보관한다. 채팅/문서/스크린샷/Git에 붙이지 않는다. 발급 화면에서만 제공될 수 있으므로 콘솔의 보관 안내를 따른다.

이번 설계는 서버 code 흐름과 정적 버튼을 사용하므로 브라우저 Google SDK의 별도 JavaScript origin 설정을 앱 필수 항목으로 요구하지 않는다. 웹은5173, 백엔드는3000이지만 **callback은 프록시가 있는 웹5173 주소**다. Google API의 다른 기능 활성화나 유료 서비스를 이 작업에서 요구하지 않는다.

## 3. 현재 로컬에 입력할 값

backend 소유 도구가 `node scripts/google-prepare.mjs dev`와 `... test`를 최초1회 실행해 비추적 설정 파일과 독립 난수 key를 준비했다. 실제 Client ID/Secret은 미입력이며 root/QA가 원문을 읽거나 수집하지 않는다. 기존 파일을 덮어쓰거나 준비 명령을 다시 실행할 필요가 없다.

| 변수 | 본인이 준비할 값 |
| --- | --- |
| GOOGLE_OAUTH_ENABLED | 설정 검증 후 true. 기본 false |
| GOOGLE_CLIENT_ID | 위 웹 클라이언트 ID |
| GOOGLE_CLIENT_SECRET | 위 웹 클라이언트 secret |
| GOOGLE_REDIRECT_URI | 위 등록 URI와 정확히 동일 |
| GOOGLE_FLOW_ENCRYPTION_KEY | 로컬 prepare가 이미 생성한 앱 전용 난수 key. 수정·공유·삭제하지 않으며 Google에서 발급받는 값이 아님 |

입력 파일은 backend의 비추적 `.env.google.dev`이며 Git/Docker 제외·0600 권한·실행 로더를 연결했다. 사용자는 ID/Secret 입력과 enabled=false 유지를 보고했다. GOOGLE_REDIRECT_URI/생성 key는 유지한다. **이제 GOOGLE_OAUTH_ENABLED만 true로 바꾸고 IntelliJ에서 직접 재시작할 수 있다.** frontend 환경 변수나 `.env.example`에 실제값을 복사하지 않는다. test는 합성 전용이며 dev secret을 넘기지 않는다. [backend 실제 인계](../backend/docs/f12-google-signin.md)·[환경·비밀 관리](12-environment-and-secrets.md)

## 4. 구현 후 실제 확인 순서

1. frontend/독립 QA·dev migration/보존 완료 안내를 확인했으므로 설정의 enabled를 true로 바꾸고 IntelliJ backend `start:dev`, frontend `dev`를 실행한다.
2. `http://127.0.0.1:5173/login`에서 Google로 계속하기를 누르고 본인이 직접 Google 인증/동의를 진행한다.
3. 신규 계정이면 이름·연락 이메일·선택 부서를 입력하고 PENDING/승인 대기를 확인한다. Google 인증만으로 예약/관리 권한이 생기면 안 된다.
4. 별도 브라우저의 기존 직접 로그인 운영자로 승인한 뒤 Google 회원이 로그아웃/Google 재로그인해 ACTIVE로 들어오는지 확인한다.
5. 동의 취소/실패/새로 시작하기도 확인한다. 기존 직접 계정과 이메일이 같아도 자동 로그인·연결되면 안 된다. 연결은 F15 후속이다.

오류가 나면 비밀/콜백 전체 URL 대신 고정 오류 이름과 화면 단계만 알려준다. `redirect_uri_mismatch`는 먼저 등록 URI·앱 변수의 정확한 일치를 확인한다. 조직 차단·클라이언트 설정 오류·키 누락은 가짜 성공/대체 인증으로 넘기지 않는다.

## 5. 실제 연동 미준비의 의미

클라이언트/동의 설정이 없어도 내부 흐름과 합성 검증은 준비할 수 있으나 이를 실제 Google 통과로 표시하지 않는다. 이번 F12는 실제 연동/IntelliJ 전체 확인을 사용자 보고로 받아 완료했다. 다른 환경의 실제 인증 성공까지 보장하는 것은 아니다. 공개 도메인/HTTPS·개인정보 고지·Google 심사/운영 전환은 별도 배포 단계다.
