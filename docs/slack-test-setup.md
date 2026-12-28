# Slack 테스트 워크스페이스·앱 준비 (B5)

실제 회사 Slack이 아닌 **테스트 전용 워크스페이스**에서 확인한다. 토큰은 채팅·문서·커밋에 붙이지 않는다.

## 1. 테스트 워크스페이스 만들기

1. https://slack.com/get-started 에서 개인 이메일로 새 워크스페이스를 만든다(무료). 이름 예: `space-hub-test`.
2. 채널 두 개를 만든다: `#space-hub-public-test`(공용), `#space-hub-admin-test`(운영자).
3. 본인 계정의 Slack 프로필 이메일을 확인한다. 서비스 로그인 이메일과 같으면 연결이 쉽다. 다르면 연결할 때 Slack 회원 ID를 입력한다.

## 2. Slack 앱 만들기

1. https://api.slack.com/apps → **Create New App** → **From scratch** → 앱 이름 `space-hub (test)`, 워크스페이스는 위 테스트 워크스페이스.
2. **OAuth & Permissions** → **Bot Token Scopes**에 다음 6개를 추가한다.
   `chat:write`, `im:write`, `users:read`, `users:read.email`, `channels:read`, `groups:read`
3. **App Home** → **Messages Tab**을 켜 둔다(확인 코드 DM 수신용).
4. 같은 화면 위쪽 **Install to Workspace** → 허용. **Bot User OAuth Token**(`xoxb-`로 시작)이 생긴다. 아직 복사하지 않아도 된다.
5. 각 채널에서 `/invite @space-hub (test)`로 앱을 초대한다.

## 3. 워크스페이스 ID 확인

브라우저에서 Slack을 열면 주소가 `https://app.slack.com/client/T0XXXXXXX/...` 형태다. `T`로 시작하는 부분이 워크스페이스 ID다.
채널 ID는 채널 이름 클릭 → 맨 아래 `C`로 시작하는 값이다.

## 4. 서비스에 넣기

`backend` 폴더에서 `pnpm run slack:prepare -- dev`를 실행하면 `backend/.env.slack.dev` 빈 틀이 생긴다. 그 파일을 편집기로 열어 직접 넣는다.

```
SLACK_ENABLED=true
SLACK_BOT_TOKEN=(xoxb- 토큰)
SLACK_TEAM_ID=(T로 시작하는 ID)
SLACK_ENV_LABEL=TEST
```

backend를 다시 시작한 뒤 운영 메뉴 **Slack 알림 설정**에서 [다시 확인]을 누른다. "연결됨"이 보이면 끝이다.

토큰이 유출됐다고 의심되면 앱 설정 **OAuth & Permissions**에서 토큰을 폐기(Revoke)하고 다시 설치한다.
