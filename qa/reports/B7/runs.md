# B7-d QA runs

## Run 1/3 (2026-12-28) — images, CI gate, container platform check

Target: branch `feat/125-b7d-images-ci`, base commit `cbe2aa4`, uncommitted working tree (Dockerfiles, `.dockerignore`, `ci.yml`, `migrate-job.ts`). Images `space-hub-backend:b7`, `space-hub-frontend:b7` (arm64, Docker Desktop). Disposable PostgreSQL 18.7, Garage v2.6.0, backend, frontend, HTTPS NGINX stand-in for the ingress, fake `slack.com`. Shared DB 15432 not touched. Synthetic data only, random credentials, nothing external called.

Evidence (originals, not committed): `.cache/runs/B7/` — `workflow-gate.log`, `image-check-2.log`, `platform-16.log`, `platform-evidence-final.json`, `platform-containers.log`, `regress-storage.log`, `regress-jobs.log`; screenshots `qa/artifacts/B7/` (git-ignored).

| Scope | Command | Result |
| --- | --- | --- |
| deploy gate (ci.yml) | `node --test qa/scripts/b7-workflow-gate.test.mjs` | PASS 23/23 (4 real-file checks, event table of 9 events, 19 weakened variants all rejected) |
| image check | `node qa/scripts/b7-image-check.mjs --backend space-hub-backend:b7 --frontend space-hub-frontend:b7` | PASS 10 checks in 12 s; negative run with a wrong frontend image FAILED as expected |
| platform check | `node qa/scripts/b7-platform-check.mjs --backend ... --frontend ...` | 52 PASS, 1 FAIL (defect D1, below), 281 Set-Cookie headers all Secure/HttpOnly/SameSite=Lax |
| regression (host process, real PostgreSQL/Garage) | `backend/scripts/b7-storage-check.mjs`, `b7-jobs-check.mjs` | PASS 11 / PASS 16 |

### Defect

**D1 (P1) frozen credential objects break every S3 call, so photos never work in production.** `backend/scripts/prod-settings.mjs:157-158` builds `photo.s3.writer` / `reader` with `Object.freeze(...)`; `backend/src/modules/buildings/photo-s3-storage.service.ts:49-50` passes them straight to `new S3Client({ credentials })`. The AWS SDK writes `$source` onto the credentials object and throws `TypeError: Cannot set properties of undefined (setting 'CREDENTIALS_CODE')`. Seen as `PHOTO_CLEANUP_UNAVAILABLE` x5 at start, then `PHOTO_STORAGE_UNAVAILABLE` (503) on every upload; ready stays 200, so nothing in the logs says why. Repro: start the image with the production env and a reachable Garage, upload a photo; or run `new S3PhotoObjectStore(Object.freeze({... writer: Object.freeze({...}) ...})).list(...)` inside the image (the platform check does this first: T-S7 line 1). Expected: copy the objects (`{ ...config.writer }`) or do not freeze them. B7-b storage-check and the unit tests pass because they hand in unfrozen objects. The rest of the platform run used a QA-only preload (`/qa/s3-shim.mjs`, copies the credentials) so T-S7 could be checked further; the shim switches itself off when D1 is absent.

Observation (not a defect): once cleanup fails 5 times in a row (also when the cause is a database outage, not S3), uploads answer 503 until the next 60 s probe succeeds (`photo-s3-storage.service.ts:251-282`). Fine for the design; worth knowing for the cluster DB-restart test.

### T-S evidence (this repository) 

| T-S | Evidence | Result |
| --- | --- | --- |
| 1 | Job as uid 10001, read-only root, `/tmp` only, `--internal` network (no route out): empty DB -> `MIGRATED` (28 migrations), rerun `NO_CHANGE`, `btree_gist` present, readiness row `F02-PROD`, non-owner URL exit 2, failed migration row -> exit 1 with `prismaCode P3009` + migration name, no connection details | PASS |
| 2 | app account: CREATE/ALTER/`_prisma_migrations`/`bootstrap_state` UPDATE denied; only `building_name`, `building_name_key`, `building_trim` executable; over HTTPS sign-up, approval, reservation 201, overlap 409 `SPACE_TIME_CONFLICT`, adjacent 201 | PASS |
| 3 | role `space_hub_read` absent, login refused ("role does not exist" from the container; the cluster test must record tunnel-open vs auth-denied separately) | PASS |
| 4 | HTTPS via NGINX: temporary login only reaches password change (403 `PASSWORD_CHANGE_REQUIRED`), wrong Origin 403, missing/forged CSRF 403, MFA enrolment, every cookie Secure+HttpOnly+SameSite=Lax; Google start builds the URL from `APP_ORIGIN` (`accounts.google.com`, redirect `https://space-hub.jsnspace.com/api/auth/google/callback`), forged callback state answered 303 | PASS (Google round trip not verified) |
| 5 | DB container stopped: live 200 (NGINX and direct), ready 503, backend container not restarted (same `StartedAt`, RestartCount 0); started: ready 200 | PASS |
| 6 | static: hosts in `dist/src` are only `accounts.google.com`, `oauth2.googleapis.com`, `www.googleapis.com`, `slack.com`, own origin, S3 service name; the whole run ran with the product on an internet-less network | PASS (NetworkPolicy itself is cluster-only) |
| 7 | upload via admin API and via the screen; member read `image/webp` `no-store` `nosniff`; ciphertext size/hash recorded, 3 plaintext samples absent from 13 Garage files; backend replaced (old removed): same photo and same sessions; quota 1 MiB -> 503 `PHOTO_STORAGE_UNAVAILABLE`, resumes after lifting; Garage stopped -> upload 503, live/ready 200, recovers without restarting the backend; v1-key and v2-key backends read each other's photos (4 photos). Rollback after PUT, lost response, late completion, >5 failures then delete recovery: host-level `b7-storage-check.mjs` PASS 11 | PASS with D1 shim; D1 open |
| 8 | bootstrap: invalid 2, expired 2, created 0, rerun 3 `BOOTSTRAP_ALREADY_DONE`; sign-up and Google sign-up and Google start 503 before the first administrator; pending member present + lapsed password -> reissue 0, old password dead, audit rows; reissue after password change before MFA 0; after MFA enrolment exit 3 `MFA_ALREADY_ENROLLED`, sessions untouched; MFA recovery Job: bad input 2, unknown/non-admin 3, success 0 (grant never printed), grant works once, reuse 401, expired 401 | PASS |
| 9 | behind NGINX (stand-in sets `X-Real-IP` from the client address, appends XFF): 30 members x 150 reads from one IP never limited; one member stops at request 601; the IP ceiling answers 429 at request 6016; other IP unaffected; forged `X-Real-IP`/XFF through NGINX still limited; port-forward style: no header 400 (health exempt), bad value 400, `X-Real-IP` = office IP shares its bucket, XFF ignored | PASS |

Extras: operating-mode Google sign-up 503 before the operator (T-S8 rows); migration failure P3009 report; SIGTERM exit 0; rolling update with old and new backend both serving: 12 membership notifications -> 12 `SENT`, every `attempts=1`, 12 posts at the fake `slack.com` (fake Slack reached through the unchanged `https://slack.com/api` via a network alias and a test CA); no secret/e-mail/name/password in any container log or Job output.

Browser (headless Chrome, 1440x900, light, HTTPS, host-resolver + SPKI pin): temporary-password login -> forced password change -> re-login -> MFA enrolment (secret read from the screen, TOTP) -> recovery-code acknowledgement -> building, floor, space registered -> photo uploaded -> operating hours saved -> second browser: member signs up -> operator approves on the review screen -> member logs in, searches, books 10:00-10:30, sees it in "my reservations". CSP violations 0, uncaught exceptions 0, console errors 0, failed requests 0. DB confirms building, photo object, ACTIVE member, reservation (1,1,1,1).

### Cluster-only (not provable here)

Real Job/Secret deletion after the first administrator; real Google round trip (token exchange, JWKS); real Slack workspace; NetworkPolicy (egress to Google 443 allowed, API server/nodes/other tenants/private ranges denied, frontend/migration denied); Cloudflare in front (header trust, 100 requests/10 s shared limit); real Garage cluster and bucket quota/keys; ArgoCD sync order and migration Job `activeDeadlineSeconds`; real `X-Real-IP` from the ingress controller (the harness stand-in derives it from the client address); port-forward test: send `X-Real-IP: <ip>` by hand (`curl -H 'X-Real-IP: 203.0.113.5' http://127.0.0.1:<port>/api/...`), without it every non-health `/api` call is 400.

### Not verified / limits

- `b7-image-check.mjs` was run on arm64 only; CI (ubuntu amd64, `docker build` of both images, 5-minute budget) not run. Timing here was 12 s.
- Google callback/finish/sign-up with a fake provider (token and JWKS addresses are fixed in code; only start and the forged-callback answer were checked).
- Photo upload through the real NGINX ingress body limit (`client_max_body_size` 10m stand-in only).
- Dark mode, 390 px, other browsers: out of scope (B8).
- The 5-failure/30-minute delete-recovery path was verified by the host-level storage check, not by waiting in containers.

### Cleanup

All `space-hub-b7-img-*` / `space-hub-b7-plat-*` containers (with anonymous volumes) and networks removed by name; leftover check `none`; temporary work dir under `.cache/` removed. Untouched: `space-hub-local-*`, `jblog-*`, volume `space-hub-b7-trial`, shared DB. Temporary credentials existed only inside the disposable containers (one disposable Garage secret was echoed once into the QA session while debugging D1; the instance is destroyed).

## Run 2/3 (2026-12-28) — after the D1 fix (run by the PM)

`photo-s3-storage.service.ts` now hands copies of the credentials to the SDK. New unit test `B7b object store works with the frozen credentials of the production settings` fails before the fix with the same `TypeError` and passes after it. Backend image rebuilt, no shim active.

| Scope | Result |
| --- | --- |
| backend unit | PASS 247/247 |
| deploy gate | PASS |
| image check | PASS 10/10 |
| platform check | PASS 53/53, leftovers `none` |

D1 closed. The browser flow was not repeated: it passed in run 1 and only the credential handling changed.
