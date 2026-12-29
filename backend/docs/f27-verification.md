# F27 backend verification · PLAN-047 v1.0

**Current status: implementation and automatic QA complete; user manual acceptance pending.**

Root confirmed browser4 PASS (actual search200/create201 plus independent mocked UI groups), API1 all8 groups PASS, and final owned cleanup PASS. Authoritative independent runtime evidence: [QA F27 ledger](../../qa/reports/F27/runs.md). Historical blocked/pending entries below record the execution sequence and are superseded by the final result.

2026-12-22 · `feat/92-member-participants` · base `41f139e` · backend role only.

## Implementation and boundaries

- Added `POST /api/reservation-participants/search`: active member gate, explicit Origin/CSRF, dedicated user/IP60-per-existing15-minute-window limiter, literal name/department match, offset0–1000/page20, minimal DTO and no-store. Offset+20 must remain≤1000.
- Creation accepts normalized sorted lowercase `memberParticipantIds`; rejects duplicates/self/invalid IDs, validates active members and total capacity, and inserts all participants atomically with the existing reservation/history/outbox/request records. Successful idempotent replay precedes current participant status checks. Empty selection preserves existing fingerprints.
- Lock order: member-administration advisory `(193674,9)` → actor User/MFA/session → sorted additional users → existing building/floor/space. No schema/grant changes. Existing migration grants SELECT/UPDATE on users; actual actor row locks were not yet independently verified by a successful fixture startup.
- Kept global JSON32kb; only exact UUID reservation-create POST (optional trailing slash) uses64kb through the existing Nest parser API. No new express runtime dependency. Strict JSON and error redaction retained.
- No migration/reset/drop/truncate/seed, dependency install, package/lock/env changes, external sends, branch/Git mutations or other-role writes.

## Executed developer checks

Runtime Node24.22.3; existing cached pnpm10.34.9 wrapper (declared Node24.22.2 mismatch warning only).

| Scope | Exact command / attempt | Result |
| --- | --- | --- |
| Typecheck | `node backend/.cache/corepack/v1/pnpm/10.34.9/bin/pnpm.cjs --dir backend typecheck` ·1 | PASS |
| Build | same wrapper `--dir backend build` ·1 | FAIL TS2345: new standalone HTTP test used generic INestApplication instead of NestExpressApplication |
| Build | same command ·2 | PASS after specifying existing NestFactory generic; production logic unchanged |
| Focused F27 | from backend: `node --test dist/tests/f27.test.js` ·1 | Four policy cases PASS; HTTP boundary blocked by sandbox `listen EPERM` |
| Focused F27 | same command with runtime permission ·2 | PASS5/5; temporary port0 app closed in finally |
| Fixture scripts | `node --check backend/scripts/f22-qa-fixture.mjs`, `f27-qa-fixture.mjs`, `f27-qa-server.mjs` | PASS; changed server diagnostic syntax checked separately |
| Whitespace | `git diff --check -- backend` | PASS |

Policy coverage: ID normalization/maximum999/duplicate/shape rejection, legacy fingerprints and order-independent selected sets, search input/wildcards, capacity including organizer. HTTP parser coverage:999 IDs accepted on create, unrelated/invalid-UUID routes retain32kb, strict JSON rejects primitive. Tests are not independent actual-DB/API acceptance. Independent API/concurrency/security/browser QA remains pending.

## Fixture startup and permission blocker

- Root confirmed existing `space-hub-local-postgres-1` healthy on127.0.0.1:15432/space_hub_dev. Another project's database was preserved. Initial project API/web ports were unoccupied; root later owns frontend preview43122.
- Actual startup1: `node backend/scripts/f27-qa-server.mjs` with runtime permission; command session52538 exited1 after `F27_QA_SERVER_START_FAILED`. Cause **unknown** because the original wrapper hid the exception. Do not invent a confirmed diagnosis.
- Startup1 created29 synthetic users/10 sessions and0 buildings/floors/spaces, then completed owned cleanup. Evidence: `backend/.cache/F22/f22-fedf2fa9-7a79-4c99-be18-99ce0ef75524/manifest.json`: `ready=false`, `cleanupComplete=true`, `closedAt=2026-12-22T06:24:36.152Z`, roles cleared. Cleanup compares safe aggregate counts against before-counts and passed equality. IDs remain as evidence of removed fixture-owned records.
- Later permission requests for the exact server command were interrupted before any execution/session output (332.7s and374.3s pending approvals). These are **not startup2**, and do not consume the actual startup attempt budget. Earlier read-only local-db permission interruption also did not launch a fixture.
- No active backend-owned command session remains. Final read-only manifest inspection still shows the same startup1 evidence, with no later fixture manifest; no listener43121. No automatic retry is pending. Next actual launch, once runtime permission is granted, is startup2 of maximum3.

Safe diagnostic now in `scripts/f27-qa-server.mjs`: error name/known-format code, numeric assertion actual/expected, source-only stack frames; exception messages/credentials are omitted. Diagnostic code has syntax validation only and has not yet run. Root must coordinate the remaining bounded startup analysis and independent QA before completion.

## Prepared fixture lifecycle and QA handoff

- `scripts/f27-qa-fixture.mjs` reuses existing gated F22/F26 fixture, shared DB only, random per-fixture auth secret, unique namespace names/departments and23 additional synthetic search members. `scripts/f22-qa-fixture.mjs` adds an optional search allowlist, exact actual inserted throttle-key tracking and owned-only cleanup; existing real limiter remains intact. These changes are syntax-checked, not successfully runtime-verified yet.
- Server launch command above uses port0. Successful readiness will return manifestPath only; read manifest locally for baseUrl/owned IDs/roles, never copy cookies/CSRF to public logs. No ready baseUrl exists yet.
- Stdin `close` or SIGINT/SIGTERM closes the fixture/app and removes only owned data. Preserve cleanup evidence. No separate QA DB or test guard bypass.
- Fault arming stdin JSON: `{"command":"fault","spaceId":"<owned targets.secondary.spaceId>","stage":"participant"}`. Existing owned-space validation applies; helper now intercepts createMany as well as create. `outbox` is also supported by the existing helper. Server confirms `F27_QA_FAULT_ARMED`. Do not arm until ready, and consume exactly once in coordinated QA.
- QA state/race mutations must remain constrained to owned synthetic IDs and use the agreed advisory/user lock order. Run429 checks last to avoid consuming search budget before functional checks. Do not change unrelated users, sessions or throttles.

## Completion and caches

No backend-owned service remains. Focused HTTP test app closed normally. No task browser/profile/cache was created. Preserve `dist` for pending QA, existing dependencies/fixed tools and shared caches, and the closed fixture manifest as necessary failure evidence; no broad cache deletion. Backend source is stable but actual fixture/API QA is blocked. Root README and common workflow/lesson records remain orchestrator-owned. Final user-facing IntelliJ/manual instructions belong in the root answer; no feature-specific manual guide was generated.

## Runtime continuation · startup2 and receiver correction

After the user explicitly allowed actual QA runtime, a delegated tool approval again remained pending and was interrupted without execution. The primary session then executed actual startup2 (`node backend/scripts/f27-qa-server.mjs`, session89440): first synthetic building POST returned503 instead of201. This is an actual failed startup, not another permission-only event.

Startup2 cleanup evidence: `backend/.cache/F22/f22-efa48b7e-a611-434d-9e14-b81c3a91fbed/manifest.json`, closed2026-12-22T07:22:28.903Z, cleanupComplete=true, roles cleared,29users/10sessions/0resources. Safe aggregate before/after equality passed. Both startup1 and2 left no fixture service running.

Source review found a fixture instrumentation defect: the throttle tracker bound the original `$queryRaw` to the root Prisma client. Installed Prisma interactive clients inherit raw methods and rely on their dynamic receiver's transaction promise factory. Root binding bypassed that context. The tracker now uses a regular function and `Reflect.apply(original, this, args)` in `scripts/f27-raw-query-tracker.mjs`; the actual bound-key capture and real limiter remain unchanged.

`node --test backend/tests/f27-query-context.test.mjs` verifies this using the installed Prisma `_createItxClient` without connecting to any database: raw receiver is exactly the interactive client, root calls retain root receiver, exact key recorded, unrelated SQL ignored. Initial `.call` version PASS; following the review's explicit Reflect.apply choice, targeted retest PASS1/1. Changed helper/fixture syntax and `git diff --check -- backend` PASS. No successful product build/policy/parser checks were repeated. Production app source was not changed by this correction.

The receiver defect is proven. A final actor raw FOR UPDATE after a building-event foreign key has acquired user KEY SHARE can then wait on another connection and be masked as503; this explains the observed shape, but previous SQLSTATE/lock waits were not recorded and are not claimed as observed evidence. Fixture transaction diagnostics now emit only allowlisted class/Prisma code/nested SQLSTATE before common error translation; no messages, SQL or values.

The primary session was handed the exact command for **startup3, the final existing-budget attempt**. At this update startup3 result/readiness was not yet received. Do not interpret preparation or source proof as successful actual API QA, and do not start a fourth attempt without additional approval if startup3 fails.

## Startup3 · full preparation succeeded, stdin EOF closed before READY

Primary executed actual startup3 with plain pipes (no PTY), session3045, exit0. Output was only `F27_QA_SERVER_CLOSED` with cleanupComplete=true; READY was not delivered and no usable API session remained.

Read-only evidence: `backend/.cache/F22/f22-98975732-3a05-4bdd-8214-60a8f2336814/manifest.json`, closed2026-12-22T07:32:32.708Z, ready=false, cleanupComplete=true, roles cleared. Owned preparation counts29users/10sessions/6buildings/7floors/8spaces show the corrected fixture completed all real resource setup calls before cleanup. Its safe aggregate before/after comparison passed. This verifies the receiver correction removed the earlier first-building503 in this run; independent F27 search/create/concurrency acceptance is still pending.

Lifecycle source confirms plain-pipe stdin EOF calls close(), setting closeRequested=true while fixture creation is pending. When successful creation returns, the server sees closeRequested and closes normally instead of emitting READY. Keep this EOF cleanup protection; use the existing interactive transport for a long-lived QA fixture.

All3 actual startup attempts are consumed. Root requested explicit approval for exactly one additional startup; at this record no response has been received. No restart is authorized by elapsed time, normal exit0 or successful preparation.

Once that additional attempt is explicitly approved, the exact exec parameters are cmd `node backend/scripts/f27-qa-server.mjs`, workdir `/Users/jason/IdeaProjects/toy_project/space-hub`, sandbox_permissions `require_escalated`, `tty:true`, `yield_time_ms:1000`, max_output_tokens2000. Keep the PTY session alive, poll with empty write_stdin, and send `close\n` only after coordinated QA. Do not spawn duplicate servers. Record actual readiness/cleanup from the additional attempt separately.

No source changes, DB writes or runtime retries were made for this evidence update. Closed startup manifests remain necessary failure/preparation evidence and are preserved. Root released synthetic browser QA separately; it does not prove actual API acceptance.

## Approved additional startup4 · READY

Root received explicit user approval for one additional startup after the original3-attempt budget. Primary executed the same exact server command with `tty:true`; PTY session11122 delivered READY. This is the approved fourth actual startup, not a reset of the earlier attempts.

Read-only metadata confirms `backend/.cache/F22/f22-0acb1057-9e8b-42d1-8a3b-c16abfc5f2b1/manifest.json`: ready=true, syntheticOnly=true, cleanupOwnedOnly=true, baseUrl `http://127.0.0.1:64734`; current owned preparation29users/9sessions/6buildings/7floors/8spaces. Cookies and CSRF values are not copied here. The additional session seen in closed prior manifests is generated during cleanup.

Root retains PTY lifecycle control; keep session11122 alive until coordinated QA completes, then send `close\n` and verify CLOSED/cleanupComplete plus final manifest/aggregate equality. No duplicate startup is authorized or needed. Backend production source is frozen. Root will arm one owned secondary-space participant fault immediately before the API scenario; at readiness handoff it is unarmed. Actual API acceptance, browser results and final cleanup remain separate pending records.

## Fixture session maintenance after the long QA pause

At continuation approximately4.5hours after startup4, the same API PTY11122/baseUrl remained alive. A read-only inspection using `scripts/f27-refresh-fixture-sessions.mjs inspect <manifest>` established that the intended ACTIVE normal admin/member/attendee/outsider sessions had idleValid=false but absoluteValid=true, revoked=false and versionValid=true; the admin's existing MFA factor/proof relation remained valid. No new startup occurred.

Root reviewed and executed the same helper once in refresh mode. The helper verifies manifest synthetic/owned flags, exact namespace email, manifest-owned user/session IDs and each normal role's cookie hash. It changes only existing valid normal sessions' lastSeenAt/idleExpiresAt, capping idle by the unchanged original8-hour absolute expiration, and refreshes only the admin's already-valid MFA proof time. Revoked/expired-absolute/version-mismatched sessions and invalid MFA cannot be revived. Intentionally expired/recovery/noMfa/pending/suspended role fixtures remain untouched. All updates are in one transaction; the script does not create accounts, sessions, proofs or data fixtures.

Read-only inspect PASS; primary refresh committed successfully with `F27_SESSION_REFRESHED`, four intended roles, absoluteUnchanged=true and invalidRolesUntouched=true. The output's idleValid=false values describe the pre-update snapshot, not a failed refresh. This is scoped synthetic fixture maintenance, not a relaxation of product session policy, an extension of absolute lifetime, a new QA attempt or a startup-budget reset. No production source, migration, dependency or environment change was made. The maintenance helper has syntax validation; successful product tests were not repeated.

Root started browser attempt3 after maintenance (session12327), with frontend preview98988 and API11122 retained. Backend writes are frozen pending QA result; no further session mutation or restart is queued. Final owned cleanup remains coordinated by root via the existing API PTY.


## Final QA and owned cleanup

Root reported final independent browser4 PASS with actual search200 and create201, plus mocked UI behavior groups distinguished from actual API evidence. API1 passed all8 groups, including participant createMany fault rollback, sorted-set idempotency, stored attendance/F26 ACL, mutual selection, state/capacity locking and real user/IP429 boundaries. Independent scenario details and attempt/extra-approval provenance remain in the [QA ledger](../../qa/reports/F27/runs.md); these are not additional backend reruns.

Root closed the existing API PTY11122 normally: exit0, `F27_QA_SERVER_CLOSED`, cleanupComplete=true. Final manifest `backend/.cache/F22/f22-0acb1057-9e8b-42d1-8a3b-c16abfc5f2b1/manifest.json` reports ready=false, cleanupComplete=true, roles cleared, closed2026-12-22T12:30:26.383Z. The fixture's original safe aggregate before/after equality passed, including removal of the actual browser reservation and exactly captured fixture-secret rate keys. No backend-owned process remains. This final record uses root's completed runtime evidence; no extra DB query/build/test or app-source edit was made for documentation.

Final backend scope: participant search policy/service/controller and module registration; create normalization/status/capacity validation and atomic attendee storage; legacy-compatible fingerprints and agreed advisory/user/resource locking; public error allowlist/no-store and narrowly scoped JSON allowance; focused policy/parser tests; safe F27 fixture/server/lifecycle/fault support; raw-query receiver-preserving key tracker and no-DB actual-Prisma context proof; bounded synthetic session inspect/refresh tool and this verification record. No migration, grants, dependencies, lockfiles, environment or product policy were changed.

The new tracker helper preserves dynamic transaction receiver via normal function and Reflect.apply; its installed-Prisma context test demonstrates that instrumentation cannot rebind transaction raw queries to the root client. Session maintenance was limited to four intended normal synthetic sessions inside their original absolute lifetime and did not create proofs or modify invalid fixture roles. These fixture implementation lessons do not alter application authorization/session rules.

Necessary failed/preparation/closed fixture manifests and usage/QA evidence remain preserved. Existing dist, fixed execution tools and dependencies remain available; no disposable task temp directory or live backend service needs cleanup. README/common documentation remains root-owned. Automatic QA is complete; user acceptance/manual IntelliJ confirmation remains pending and belongs in the root's final instructions.
