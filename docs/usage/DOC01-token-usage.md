# DOC01 README 작업 사용량

OPS39 · 2026-12-03T02:25:20.334Z → 2026-12-03T02:32:36.577Z. root 01a22eb0-eb2f-7e21-9587-5b4e3a05a931, 등록 메타데이터 gpt-6.1-sol / medium.

| 역할 | 입력 | 캐시 입력 | 출력 | 추론 출력 | total 차이 | 상태 |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| root 기획·문서·검증 | 3,065,897 | 3,054,848 | 11,241 | 5,194 | 3,077,138 | provisional |
| backend 서브 | 0 | 0 | 0 | 0 | 0 | 미호출 |
| frontend 서브 | 0 | 0 | 0 | 0 | 0 | 미호출 |
| qa 서브 | 0 | 0 | 0 | 0 | 0 | 미호출 |

근거: 비추적 .cache/usage/OPS39/report.json·finish.json의 delta. 캐시/추론은 부분집합이며 중복 합산하지 않는다. 런타임 누적 차이는 과금량·구독 사용률과 다르다. completion_unverified·context_normalization_not_excluded가 남아 전체 합계는 parent_child_inclusion_unverified로 확인 불가다. 종료 이후 렌더 검사 보완·최종 문서/사용량 기록·GitHub 반영·응답은 미포함이다. 기획 선행 조사도 시작 경계 전이어서 전체 작업의 완전한 계측값으로 표시하지 않는다.

기존 합성 UI 이미지2개를 직접 확인해 복사했고 새 앱/DB/브라우저/설치 검사는 하지 않았다. GitHub Markdown API 응답1회를 재사용해 마크업 기대값 오류만 수정·판정했다. 다음에는 렌더 결과를 먼저 대조하고 의미 구조로 확인해 불필요한 요청 반복을 줄인다. [계획·검증 기록](../plans/PLAN-039-DOC01-portfolio-readme.md).
