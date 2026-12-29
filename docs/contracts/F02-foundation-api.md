# F02 기반 API 계약

계약 버전: **v1.0** · 기준: 승인된 [PLAN-002 v1.0](../plans/PLAN-002-F02-backend-foundation.md) · 작성일: 2026-11-17 KST

## 경로·응답

API prefix는 `/api`다. 아래 JSON은 HTTP 본문 자체이며 클라이언트 라이브러리 wrapper를 포함하지 않는다.

| 메서드·경로 | HTTP | 본문 | 의미 |
| --- | --- | --- | --- |
| GET /api/health/live | 200 | `{"status":"ok"}` | DB와 무관한 프로세스 생존 |
| GET /api/health/ready | 200 | `{"status":"ready"}` | 앱 계정으로 app.foundation_probe를 실제 조회할 수 있음 |
| GET /api/health/ready | 503 | 아래 공통 오류, SERVICE_NOT_READY | 연결/권한/미적용 schema 등. 5초 이내 응답 |
| 미등록 경로 | 404 | 아래 공통 오류, NOT_FOUND | 원문 경로를 오류 본문에 복제하지 않음 |

상태 확인은 인증 없이 loopback 개발 서버에 제공한다. 업무·로그인·예약·테스트 echo API를 이 단계에 추가하지 않는다. health에 DB 주소/계정·버전·SQL·원본 오류를 노출하지 않는다.

## 요청 ID·오류

서버가 매 요청 UUID를 생성한다. 클라이언트 X-Request-ID를 그대로 신뢰하지 않는다. 모든 응답의 `X-Request-ID` 헤더, 오류의 `requestId`, 해당 로그의 요청 ID가 일치해야 한다. 정상 health 본문에는 requestId를 추가하지 않는다.

```json
{
  "error": {
    "code": "SERVICE_NOT_READY",
    "message": "Service is not ready."
  },
  "requestId": "서버가 생성한 UUID"
}
```

message는 안전한 고정 안내다. 위 영문은 형식 예시이며 안정적인 판정은 HTTP·code·필드 구조로 한다. 검증 실패의 `error.details`는 필요할 때만 `[{"field":"안전한 DTO 필드명","code":"검증 코드"}]` 형태로 제공한다. input value·target·stack·원본 URL/query/body·Authorization/Cookie·DB 오류/URL은 포함하지 않는다.

| HTTP | error.code | 용도 |
| --- | --- | --- |
| 400 | VALIDATION_FAILED | DTO·알 수 없는 필드·형식 오류 |
| 400 | INVALID_JSON | JSON 파싱 실패 |
| 404 | NOT_FOUND | 미등록 API 경로 |
| 413 | PAYLOAD_TOO_LARGE | 32KiB JSON body 한도 초과 |
| 500 | INTERNAL_ERROR | 예상하지 못한 내부 오류 |
| 503 | SERVICE_NOT_READY | readiness 실패 |

## 보안·소비자 검증

- Helmet·x-powered-by 제거·trust proxy 비활성, F02 CORS 허용/자격 증명 헤더 없음. CORS는 인증/접근 권한 대체가 아니다.
- ValidationPipe의 whitelist·forbidNonWhitelisted·명시적 변환과 오류 처리는 테스트 전용 controller로 검증한다. 해당 경로는 제품 앱에 등록하지 않는다.
- 로그는 시각·서버 요청 ID·메서드·일치한 라우트 템플릿(미등록은 고정값)·상태·소요 시간·안전한 오류 코드만 허용한다.
- backend와 QA는 이 경로·status/error/requestId 필드를 그대로 사용한다. 프론트엔드 소비는 F03 계약에서 이어받는다.
- 실제 실행·검증 결과는 [F02 계획](../plans/PLAN-002-F02-backend-foundation.md)에 연결하며 계약 작성만으로 통과를 표시하지 않는다.
