# UI07 실제 사용량

OPS35 · 2026-12-02T08:55:59.122Z → 2026-12-02T09:09:31.806Z. root 스레드 01a22eb0-eb2f-7e21-9587-5b4e3a05a931. 등록 모델 메타데이터 gpt-6.1-sol / medium.

| 역할 | 입력 | 캐시 입력 | 출력 | 추론 출력 | total 차이 | 상태 |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| root 직접 구현·검증 | 1,910,419 | 1,872,512 | 8,908 | 539 | 1,919,327 | provisional |
| backend 서브 | 0 | 0 | 0 | 0 | 0 | 미호출 |
| frontend 서브 | 0 | 0 | 0 | 0 | 0 | 미호출 |
| qa 서브 | 0 | 0 | 0 | 0 | 0 | 미호출 |

근거는 비추적 .cache/usage/OPS35/report.json·finish.json의 delta다. root 직접 작업은 역할별 임의 분배하지 않았다. 캐시 입력과 추론 출력은 부분집합이며 중복 합산하지 않는다. 런타임 누적 차이는 과금량·구독 사용률과 다르다. completion_unverified·context_normalization_not_excluded 제한이 있으며 전체 합계는 parent_child_inclusion_unverified로 확인 불가다. 종료 이후 문서·최종 응답은 제외한다.

단일 담당·기존 도구/사용자 Vite 재사용으로 신규 에이전트/설치/DB 검증 반복0. 기능 브라우저1회 통과 후 CSS 배치만2·3차로 확인했다. 최초 생성자 타입 불일치와 CSS 치환 위치 오류는 최소 수정하고 회차를 보존했다. 사용량 문서 생성 시 report의 delta.counters 경로를 잘못 참조해 실패한 뒤 실제 스키마를 읽고 문서만 수정했다. [QA 기록](../../qa/reports/UI07/runs.md).
