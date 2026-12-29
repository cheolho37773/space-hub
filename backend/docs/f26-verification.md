# F26 backend verification — PLAN-046 v1.0

2026-12-06 / issue #90 / `feat/90-reservation-details` / backend role. Approved A public-summary policy; only `backend/**` modified. No migrations, grant changes, installs, environment writes, Git mutations, alternate DB, or user-process termination.

## Implemented boundary

- `GET /api/reservations/:reservationId`: real active-member gate, same ACL for MEMBER/SUPER_ADMIN, PRIVATE/consultation relationship-only, PUBLIC meeting SUMMARY. Ancestor inactivity, unknown/private ID map to `RESERVATION_NOT_FOUND`. Allowlisted FULL/SUMMARY DTOs omit member IDs/emails; SUMMARY never selects description or participant display fields. Nullable title/description and CONFIRMED/CANCELLED preserved.
- All `/api/reservations` successes/errors use existing no-store middleware; structured request logging remains route-template/code-only.
- F24 default shape/cursor scope preserved. `detailLinks=1` opts into per-reservation reference ACL; NONE/BLOCKED omit IDs. Clipping/sorting preserve individual references, occupancy unions only calculate availability. Cursor scope includes an opt-in marker; false/absent uses prior F24 scope.
- Optional boolean `publicSummary` becomes PUBLIC only for current MEETING_ROOM. Omitted/false stays PRIVATE and retains exact stored F25 fingerprint compatibility; true appends a fingerprint discriminator. Unknown visibility/organizer/status inputs still fail strict validation. No old data rewritten.

## Locks and permission constraint

Detail uses ReadCommitted, 5s transaction / 1.5s lock timeout: existing actor/user-MFA-session locks → building SHARE → floor SHARE → space SHARE → `SELECT pg_advisory_xact_lock(hashtextextended(reservationId,0))::text`. The UUID is canonical lowercase. Current app grants have SELECT/INSERT on reservations/participants, without UPDATE, so row `FOR SHARE` on these tables is unavailable without unauthorized privilege changes. Root approved the advisory alternative. After locks, ACL is read before selecting allowed fields; final current relationship and actor/session rechecks precede delivery. Parent SHARE locks prevent parent edits/deletion during detail reads.

Existing reservation writers were audited: F25 create inserts new rows; resource cascade deletion takes ancestor locks. There is currently no participant/status update endpoint. Future F27/F29 participant/status writers MUST use the identical advisory key/order after actor and ancestor locks; direct privileged SQL is outside that cooperative protocol. Final related display fields are read under that protocol. Timetable uses existing RepeatableRead snapshot ACL plus ancestor/space SHARE locks, without thousands of advisory locks; references are snapshot hints, and detail always authorizes afresh.

## Exact executions and QA handoff counts

| Scope | Attempt | Command (repository cwd) | Result |
| --- | --- | --- | --- |
| backend build/typecheck | 1 | `node backend/scripts/backend.mjs build` | FAIL: TS18047 never-return arrow narrowing and conditional Prisma select inference. No runtime executed. |
| backend build/typecheck | 2 | `node backend/scripts/backend.mjs build` | PASS exit0 after function declaration narrowing + separately typed FULL select. Full TypeScript build includes checking. Do not repeat passed scope without a new justified change. |
| F26 policy/service + impacted F24/F25 policy | 1 | `node backend/scripts/backend.mjs test dist/tests/f26-policy.test.js tests/f26-service.test.mjs dist/tests/f24-policy.test.js dist/tests/f25-policy.test.js` | PASS 14/14, exit0; no DB writes/listener. |
| fixture syntax | 1 | `node --check backend/scripts/f22-qa-fixture.mjs`; `node --check backend/scripts/f26-qa-fixture.mjs`; `node --check backend/scripts/f26-qa-server.mjs` | PASS exit0 each. |
| runtime fixture preparation | 1 | `node backend/scripts/f26-qa-server.mjs` (elevated Docker/loopback) | PASS, `F26_QA_SERVER_READY`; ephemeral owned API retained for QA. Permission wait did not execute a separate failed attempt. |
| whitespace | 1 | `git diff --check -- backend` | PASS exit0. |

Build problem ID `F26-BACKEND-TYPE-01`: explicit never-return function declarations permit control-flow narrowing; separate FULL-only relation select avoids conditional Prisma payload inference. Fixed and verified on second attempt. Central QA ledger must reference these executions, not recount them. No full F25 expensive integration suite run. Actual API integration/browser scope has not been executed by backend and remains QA-owned.

## Runtime and fixture readiness

Observed Node `v24.22.3` (package engine requests 24.22.2); installed TypeScript/Nest/Prisma reused. Build artifacts exist for actual application. Shared DB read-only status: initial sandbox invocation could not access Docker; elevated read-only invocation succeeded, `space-hub-local` running/healthy, PostgreSQL18.7 at `127.0.0.1:15432`, existing volume retained. This infrastructure preparation probe is not an application QA execution. No pre-existing API listeners observed on 3000/3001. After frontend handoff, backend started an owned ephemeral-port fixture for independent QA; no user service was stopped.

Reuse `createReservationDetailFixture({port:0})` from `backend/scripts/f26-qa-fixture.mjs`, or `node backend/scripts/f26-qa-server.mjs`. Wrapper uses existing F22/F25 actual AppModule/Prisma/auth/owned cleanup, no substitute DB. It adds attendee/outsider roles and detail GET routing restricted to this fixture's owned spaces; unknown UUID/invalid values reach the real controller for negative tests. Existing manifest includes `owned.userIds` and roles/session cookies, synthetic-only. It also supports existing create/timetable endpoints. Backend started the actual fixture after frontend completion; manifest credentials remain only in the nontracked fixture directory and path/baseUrl were handed directly to root/QA. QA owns independent integration executions. Fixture database helper performs Docker ownership/health/applied-migration gate before writes. Call fixture.close(), or send `close` to server stdin, after QA, so only owned records/processes are removed. Do not copy manifest session values to tracked reports.

IntelliJ backend run remains `backend/package.json` → `start:dev` (or `start:debug`) with working directory `backend`; shared DB first, then backend, then existing frontend run. Root/frontend supply verified final URL/UI instructions. No dedicated manual-check Markdown added.

## Cache/process ownership

Only normal `backend/dist` build output generated; preserved as required runtime/QA input, not disposable task cache. After independent API/browser QA passed, root instructed cleanup. The owned fixture server exited normally and its exact newly-created fixture manifest/cache directory was removed; no other fixture directories were touched. No browser/profile cache created. No shared pnpm/Docker caches, dependencies, secrets, DB/volume or pre-existing artifacts removed. Root README is orchestrator-owned; backend changes require F26 feature/API status update there.

Usage role: `/root/f26_backend`; runtime thread identifier registered only in the local usage registry.

## Final fixture shutdown and cache cleanup

After independent QA completion, backend sent `close` to owned exec session91338. Observed final `F26_QA_SERVER_CLOSED` with `cleanupComplete:true`, `syntheticOnly:true`, then process exit0. Fixture manifest confirmed `ready:false`, `cleanupComplete:true`, and cleared retired roles. The fixture close routine completed its owned-only transaction cleanup and before/after safe-count equality assertion for users, sessions, password credentials, MFA factors, auth throttles, buildings, floors and spaces. This assertion passed as part of normal close; no test/rebuild was rerun. QA's separately owned reservation rows had already been cleaned by QA.

After recording that safe summary, removed only this task's exact newly-created F22 fixture directory, including the retired synthetic session manifest. Old F22 directories, shared caches, `backend/dist`, dependencies, environment files, shared PostgreSQL service/data/volume and user processes were preserved. No owned fixture process remains.
