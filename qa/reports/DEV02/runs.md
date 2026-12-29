# DEV02 독립 QA 원본

PLAN-025 v1.0 사용자 ‘승인(3100)’과 root 최종 인계 기준. 기존 QA/Sol high·qa/**만, 새 서버/health/실env/사용자 프로세스/다른 프로젝트3000 접근/Git/계측0이다.

[backend 인계](../../../backend/docs/dev02-api-port.md)의 F20 이후 누적build2/config4건 최초1PASS·read-only 실제 dev runtimeConfig/Prisma/AppModule3100 bind와 health1PASS/owner 정상종료를 재사용한다. 합성 Auth/MFA/Google 및 startup lifecycle override가 있으므로 일반 startdev 전체 성공이 아니다. 실제 .env의 API_PORT 한 필드3100/나머지bytes·0600 보존은 owner 근거이며 QA가 비밀 파일을 다시 읽지 않는다.

[frontend 인계](../../../frontend/docs/dev02-api-port.md)의 type1/선택proxy2(F20과공동12)/build1 PASS를 재사용한다. 동일 실행은 [F20 원본](../F20/runs.md)에 한 번 집계한다.

추가 독립 확인은 실제 설정 연결의 읽기 전용 대조다. frontend/config/proxy.ts는 dev/production3100·qa3001/strictPort/loopback allowlist를 유지하며, vite.config.ts의 loadEnv(API_PROXY_TARGET)→resolveLocalServer→server/preview 연결과 envPrefix[]를 확인했다. backend 설정 TARGETS→runtimeConfig 엄격 API_HOST/PORT 검증은 frontend와 일치한다. 실제 3100 재기동/health·사용자5173 요청은 하지 않았다. 이 대조는 코드 읽기 근거이며 실IntelliJ 프록시 연결 성공으로 확대하지 않는다.

backend/scripts/backend.mjs의 start/debug/watch→loadTargetEnv('app',target), settings.mjs의 TARGETS.dev.apiPort3100/test3001→runtimeConfig 포트 검증·상속값 충돌 거절까지 실제 코드로 연결을 확인했다. 새 설정 unit 실행이나 비추적 env 읽기는 하지 않았다. F20 UI의 native dialog Tab 실패/3회 상한 중단은 [F20 원본](../F20/runs.md)에만 집계하며 DEV02 설정 검사 실패로 바꾸거나 같은 실행을 중복 집계하지 않는다.

현재 판정: 구현/개발 선택·추가 정적 연결 확인 PASS, 사용자 IntelliJ backend3100+frontend5173의 실제 상대 /api 연결 수용 대기. 기존 F20 gate 절차 오류는 해당 원본 이력대로 분리하며 재실행하지 않는다.
