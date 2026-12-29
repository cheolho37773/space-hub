# F25 역할별 실제 토큰 사용량

측정: 2026-12-04T03:34:43.047Z → 2026-12-04T07:25:48.633Z. 각 역할 등록 이후 종료 snapshot까지의 누적 이벤트 차이다. 초기 배정/등록 전 사용량과 종료 뒤 최종 문서·Git·답변은 미포함이다. 중단/사용자 승인 대기 뒤에도 같은 기능 기록을 이어갔다.

| 역할·실제 에이전트 | 기록 모델·추론 | 입력 | 캐시 입력 | 출력 | 추론 출력 | total 차이 | 상태 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| 오케스트레이션 `/root` | gpt-6.1-sol / medium | 33,255,574 | 32,902,016 | 70,399 | 40,061 | 33,325,973 | provisional |
| backend `/root/f25_backend` | gpt-6.1-sol / high | 6,514,052 | 6,342,912 | 25,565 | 4,978 | 6,539,617 | measured |
| frontend `/root/f25_frontend` | gpt-6.1-sol / medium | 2,585,184 | 2,551,680 | 17,607 | 1,265 | 2,602,791 | measured |
| qa `/root/f25_qa` | gpt-6.1-sol / high | 10,544,186 | 10,281,856 | 37,154 | 8,169 | 10,581,340 | measured |

root·backend·frontend·qa를 실제 호출하고 각각 측정했다. 과금량·구독 소모율이 아니며 캐시/추론 부분집합을 다시 합산하지 않는다. 부모·자식 포함 관계 미검증으로 전체 합계는 제공하지 않는다. root는 completion_unverified로 잠정, 전체는 context_normalization_not_excluded 한계가 있다. 자식은 등록 전 사용량 제외/미확인 경고를 보존한다. 근거는 비추적 `.cache/usage/F25/report.json`·`finish.json`의 메타데이터이며 원본 대화/인증정보는 공통 문서에 복제하지 않았다.

이번 비용 증가 원인은 준비 계약 대조 누락과 재검증이다. backend/frontend의 cwd 중복 경로, 삭제 fixture/SSR 개수와 정지회원401 기대 누락, 독립 DB의 지연 제약·pending 정착·idle/absolute·authVersion 전제 누락, 브라우저 Enter/Boolean/좌표 준비 오류가 있었다. 제품 시각 보완은 sr-only·시간 select44px였다. 실패와 추가 승인·성공 범위 재사용은 [단일 QA 기록](../../qa/reports/F25/runs.md), 검증된 교훈은 [개선 기록](../lessons-learned.md#f25-qa-prep-01--지연-제약과-대기-요청의-실패-경로-정리)에 남겼다. 다음 기능은 실제 DDL/auth·DTO/SSR·공통 스타일·기존 검증된 입력/클릭 helper를 실행 전에 한 번 대조하고 성공 범위를 반복하지 않는다.
