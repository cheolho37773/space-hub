# F22 화면 구현·검증

[계획](../../docs/plans/PLAN-032-F22-operating-hours-and-closures.md)·[계약](../../docs/contracts/F22-operating-hours-api.md)·[QA 원본](../../qa/reports/F22/runs.md).

건물 기본정보의 운영 시간·휴무, 공간 펼친 상세의 상속/자체표·날짜 결과, 일반회원 읽기전용을 연결했다. 저장 후3조회 버전 정합과 상위리소스 재조회, 초안/409·쓰기불명 차단·명시 재확인·대상취소/native fetch 수신자를 처리한다. 삭제 영향 count12개/총13필드도 반영했다.

최초 pnpm typecheck/build PASS. 선택검사묶음11/12 PASS 후 회원 인증 대역의 assurance/MFA만 정상회원 조합으로 수정해 해당1건2차 PASS. 성공한 항목 재실행0. 명령:

```sh
node --disable-warning=ExperimentalWarning --test --test-concurrency=1 '--test-name-pattern=^(F22 |F20 preview|F20 폼|F21 exact6|UI03 SPACE|UI03 4탭)' tests/f22-operating.test.ts tests/f20-spaces-deletion.test.ts tests/f21-photos.test.ts tests/ui03-resources.test.ts
node --disable-warning=ExperimentalWarning --test '--test-name-pattern=^F22 일반회원' tests/f22-operating.test.ts
pnpm typecheck
pnpm build
```

실행 순서는 typecheck→선택묶음→실패항목 최소수정/선택재검증→build다. Node patch engine 경고·기존500kB bundle 경고와 오류를 구분했다. typecheck 뒤의 변경은 테스트 대역뿐이며 제품소스는 동일하다. 브라우저는 UI1~3 실패를 보존하고 추가승인4차 PASS·4PNG 직접 확인. 합성 API 화면 검증이며 실제저장/인증은 API 기록과 구분한다. [IntelliJ 수동 확인](../../docs/f22-intellij-check.md)은 사용자 수용 전이다.
