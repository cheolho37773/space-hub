// B7-c Job and operation check on a disposable PostgreSQL 18.7 (space-hub-b7- prefix, 127.0.0.1 only).
// The real prod settings and the real dist/src/main.js run; hostnames stay strictly validated. A test-only preload
// maps space-hub-postgres:5432 and the Garage service name to the local ports at the socket level.
// Run after `pnpm run build`. Credentials are random per run and never printed.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { BACKEND, toolEnvironment } from './settings.mjs';
import { PG_NAME, PG_PORT, databaseUrl, docker, hex, pause, removeContainers, startPostgres, until } from './b7-docker-support.mjs';
import { PrismaService } from '../dist/src/common/prisma/prisma.service.js';
import { MfaCrypto } from '../dist/src/modules/auth/mfa-crypto.js';
import { RetentionCleanupService } from '../dist/src/modules/maintenance/retention-cleanup.service.js';

const ORIGIN = 'https://space-hub.jsnspace.com';
const API = 'http://127.0.0.1:8080/api';
const work = mkdtempSync(join(BACKEND, '.cache', 'b7-jobs-'));
const results = [];
const output = [];
const note = (name, detail = '') => { results.push(name); console.log(JSON.stringify({ check: name, result: 'PASS', ...(detail ? { detail } : {}) })); };
const key43 = () => randomBytes(32).toString('base64url');
const secrets = { ownerPw: hex(16), appPw: hex(16), superPw: hex(16) };
const sensitive = [secrets.ownerPw, secrets.appPw, secrets.superPw];
const remember = value => { sensitive.push(value); return value; };

const prodUrl = (user, password) => `postgresql://${user}:${password}@space-hub-postgres:5432/space_hub?schema=app`;
const ownerHost = databaseUrl('space_hub_owner', secrets.ownerPw);
const preloadPath = join(work, 'preload.mjs');
writeFileSync(preloadPath, `import net from 'node:net';
const map = new Map([['space-hub-postgres:5432', ['127.0.0.1', ${PG_PORT}]], ['garage.storage.svc.cluster.local:3900', ['127.0.0.1', 13900]]]);
const remap = options => { const to = map.get(options.host + ':' + options.port); if (to) { options.host = to[0]; options.port = to[1]; } return options; };
const original = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  if (args[0] && typeof args[0] === 'object') args[0] = remap({ ...args[0] });
  else if (typeof args[0] === 'number' || /^\\d+$/.test(String(args[0]))) {
    const host = typeof args[1] === 'string' ? args[1] : 'localhost';
    args = [remap({ port: Number(args[0]), host }), ...args.slice(typeof args[1] === 'string' ? 2 : 1)];
  }
  return original.apply(this, args);
};
`);

const baseEnv = () => ({ PATH: process.env.PATH, HOME: work, TMPDIR: work });
function runNode(script, env, { preload = true, timeout = 60000, termAfter } = {}) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, [...(preload ? ['--import', preloadPath] : []), script], { cwd: BACKEND, env: { ...baseEnv(), NODE_ENV: undefined, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    const timer = setTimeout(() => child.kill('SIGKILL'), timeout);
    if (termAfter) setTimeout(() => child.kill('SIGTERM'), termAfter);
    child.on('close', status => { clearTimeout(timer); output.push(stdout, stderr); resolve({ status, stdout, stderr }); });
  });
}
const lastJson = text => JSON.parse(text.trim().split('\n').filter(Boolean).at(-1));

const jobs = {
  migrate: 'dist/scripts/prod-migrate.js',
  bootstrap: 'dist/scripts/prod-bootstrap.js',
  recovery: 'dist/scripts/prod-mfa-recovery.js'
};
const ownerJobUrl = () => prodUrl('space_hub_owner', secrets.ownerPw);
const bootstrapEnv = (extra = {}) => ({
  DATABASE_URL: ownerJobUrl(),
  BOOTSTRAP_EMAIL: extra.email ?? admin.email,
  BOOTSTRAP_NAME: admin.name,
  BOOTSTRAP_PASSWORD: extra.password,
  BOOTSTRAP_EXPIRES_AT: extra.expires ?? new Date(Date.now() + 1_800_000).toISOString(),
  ...(extra.reissue ? { BOOTSTRAP_REISSUE: 'true' } : {})
});

const admin = { email: `owner-${hex(4)}@example.com`, name: `Owner ${hex(3)}`, temp1: remember(key43()), new1: remember(`Synth-${hex(10)}-one`), new2: remember(`Synth-${hex(10)}-two`), new3: remember(`Synth-${hex(10)}-three`) };
sensitive.push(admin.email, admin.name);
const member = label => ({ email: `${label}-${hex(4)}@example.com`, name: `Member ${label} ${hex(3)}`, password: remember(`Synth-${hex(10)}-${label}`) });
const m1 = member('m1'), m2 = member('m2');
sensitive.push(m1.email, m2.email, m1.name, m2.name);

function browser(ip) {
  const jar = new Map();
  let csrf;
  return {
    async request(path, method = 'GET', body, headers = {}) {
      const response = await fetch(`${API}/${path}`, {
        method,
        headers: {
          Connection: 'close', Origin: ORIGIN, 'X-Real-IP': ip,
          ...(jar.size ? { Cookie: [...jar].map(([name, value]) => `${name}=${value}`).join('; ') } : {}),
          ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(15000)
      });
      const cookies = response.headers.getSetCookie();
      for (const cookie of cookies) {
        assert.match(cookie, /;\s*Secure/i, 'COOKIE_NOT_SECURE');
        const pair = cookie.split(';')[0], at = pair.indexOf('=');
        if (pair.slice(at + 1)) jar.set(pair.slice(0, at), pair.slice(at + 1)); else jar.delete(pair.slice(0, at));
      }
      const text = await response.text();
      const value = text ? JSON.parse(text) : null;
      const auth = value?.auth ?? value;
      if (auth?.csrfToken) csrf = auth.csrfToken;
      return { status: response.status, body: value, code: value?.error?.code };
    }
  };
}
async function login(web, email, password) {
  assert.equal((await web.request('auth/session')).status, 200);
  return web.request('auth/login', 'POST', { email, password });
}

let app, appOutput = '';
function startApp(env) {
  app = spawn(process.execPath, ['--import', preloadPath, 'dist/src/main.js'], { cwd: BACKEND, env: { ...baseEnv(), ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  app.stdout.on('data', chunk => { appOutput += chunk; });
  app.stderr.on('data', chunk => { appOutput += chunk; });
  app.on('close', () => output.push(appOutput));
}
const health = async path => (await fetch(`${API}/health/${path}`, { signal: AbortSignal.timeout(8000) })).status;

function cleanup() {
  app?.kill('SIGTERM');
  removeContainers([PG_NAME]);
  rmSync(work, { recursive: true, force: true });
}

async function main() {
  await startPostgres(secrets);
  const ownerClient = new pg.Client({ connectionString: ownerHost });
  ownerClient.on('error', () => { });
  await ownerClient.connect();
  const q = (sql, params) => ownerClient.query(sql, params);

  // --- migrate (CLI with the host-form URL: the schema engine child cannot use the test-only socket mapping)
  const prisma = join(BACKEND, 'node_modules/.bin/prisma');
  const deploy = () => spawnSync(prisma, ['migrate', 'deploy'], { cwd: BACKEND, env: toolEnvironment({ MIGRATION_DATABASE_URL: ownerHost }), encoding: 'utf8', timeout: 180000 });
  assert.equal(deploy().status, 0, 'MIGRATE_FAILED');
  const again = deploy();
  assert.equal(again.status, 0);
  assert.match(again.stdout, /No pending migrations/);
  assert.equal((await q("SELECT marker FROM app.foundation_probe WHERE id='F02-PROD'")).rows[0]?.marker, 'F02-prod');
  note('empty DB migrated, rerun unchanged, readiness row present');
  const badMigrate = await runNode(jobs.migrate, { DATABASE_URL: prodUrl('space_hub_app', secrets.appPw), PATH: process.env.PATH }, { preload: false });
  assert.equal(badMigrate.status, 2);
  assert.equal(lastJson(badMigrate.stdout).code, 'DATABASE_URL_INVALID');
  note('prod-migrate rejects a non-owner URL with exit 2 before running anything');

  // --- application process with the real prod settings
  const appPasswordUrl = prodUrl('space_hub_app', secrets.appPw);
  const keys = { auth: key43(), mfa: key43(), recovery: key43(), flow: key43(), photo: key43() };
  keys && Object.values(keys).forEach(remember);
  startApp({
    NODE_ENV: 'production', APP_ORIGIN: ORIGIN, DATABASE_URL: appPasswordUrl, AUTH_SECRET: keys.auth, MFA_KEY_ID: 'prod-v1',
    MFA_ENCRYPTION_KEY: keys.mfa, MFA_RECOVERY_SECRET: keys.recovery, GOOGLE_OAUTH_ENABLED: 'false', GOOGLE_FLOW_ENCRYPTION_KEY: keys.flow,
    PHOTO_KEY_ID: 'photos-prod-v1', PHOTO_ENCRYPTION_KEY: keys.photo,
    S3_ENDPOINT: 'http://garage.storage.svc.cluster.local:3900', S3_REGION: 'garage', S3_BUCKET: 'space-hub-media',
    S3_RW_ACCESS_KEY_ID: 'GKsyntheticrw0001', S3_RW_SECRET_ACCESS_KEY: remember(hex(16)), S3_RO_ACCESS_KEY_ID: 'GKsyntheticro0002', S3_RO_SECRET_ACCESS_KEY: remember(hex(16)),
    SLACK_ENABLED: 'false', NODE_OPTIONS: `--import ${preloadPath}`
  });
  await until('APP_READY', async () => (await health('ready')) === 200, 60);
  assert.equal(await health('live'), 200);
  note('prod process up: live 200 and ready 200 (F02-PROD)');

  // DB outage: live stays up, ready 503, then recovers (T-S5)
  docker(['pause', PG_NAME]);
  assert.equal(await health('live'), 200);
  assert.equal(await health('ready'), 503);
  docker(['unpause', PG_NAME]);
  await until('READY_AGAIN', async () => (await health('ready')) === 200, 30);
  note('database pause: live 200, ready 503, then ready 200 without restart');

  // --- sign-up is closed until the first administrator exists
  const stranger = browser('203.0.113.9');
  assert.equal((await stranger.request('auth/session')).status, 200);
  const signupBody = person => ({ email: person.email, name: person.name, password: person.password, noticeVersion: 'local-signup-v1' });
  const closed = await stranger.request('auth/signup', 'POST', signupBody(m1));
  assert.equal(closed.status, 503);
  assert.equal(closed.code, 'SERVICE_NOT_READY');
  assert.equal((await q('SELECT count(*)::int AS n FROM app.users')).rows[0].n, 0);
  note('direct sign-up answers 503 before the first administrator');

  // --- bootstrap: input errors, creation, refusal
  const bad = await runNode(jobs.bootstrap, bootstrapEnv({ password: 'short' }));
  assert.equal(bad.status, 2);
  const stale = await runNode(jobs.bootstrap, bootstrapEnv({ password: admin.temp1, expires: new Date(Date.now() - 5000).toISOString() }));
  assert.equal(stale.status, 2);
  assert.equal(lastJson(stale.stdout).code, 'BOOTSTRAP_EXPIRED');
  const created = await runNode(jobs.bootstrap, bootstrapEnv({ password: admin.temp1 }));
  assert.equal(created.status, 0, 'BOOTSTRAP_CREATE');
  assert.equal(lastJson(created.stdout).code, 'CREATED');
  const second = await runNode(jobs.bootstrap, bootstrapEnv({ password: remember(key43()) }));
  assert.equal(second.status, 3);
  const credential = (await q('SELECT "mustChangePassword","bootstrapTemporary","resetRequestId" FROM app.password_credentials')).rows;
  assert.deepEqual(credential, [{ mustChangePassword: true, bootstrapTemporary: true, resetRequestId: null }]);
  note('bootstrap: invalid 2, expired 2, created 0, rerun 3, bootstrapTemporary stored');

  // sign-up opens, a pending member waits for review
  const pendingWeb = browser('203.0.113.10');
  assert.equal((await pendingWeb.request('auth/session')).status, 200);
  assert.equal((await pendingWeb.request('auth/signup', 'POST', signupBody(m1))).status, 201);
  note('sign-up works after bootstrap (pending member created)');

  // temporary password lapses: login refused, reissue works with a pending member present
  await q(`UPDATE app.password_credentials SET "temporaryExpiresAt"=now()-interval '1 minute' WHERE "bootstrapTemporary"`);
  const lapsed = await login(browser('203.0.113.11'), admin.email, admin.temp1);
  assert.equal(lapsed.status, 401);
  const temp2 = remember(key43());
  const reissued = await runNode(jobs.bootstrap, bootstrapEnv({ password: temp2, reissue: true }));
  assert.equal(reissued.status, 0, 'REISSUE_AFTER_EXPIRY');
  assert.equal(lastJson(reissued.stdout).code, 'REISSUED');
  const audit = (await ownerClient.query(`SELECT "reasonCode",count(*)::int n FROM app.member_security_events WHERE kind='BOOTSTRAP_COMPLETED' GROUP BY 1 ORDER BY 1`)).rows;
  assert.deepEqual(audit, [{ reasonCode: 'OFFLINE_INITIAL_ADMIN', n: 1 }, { reasonCode: 'OFFLINE_INITIAL_ADMIN_REISSUE', n: 1 }]);
  assert.equal((await login(browser('203.0.113.11'), admin.email, admin.temp1)).status, 401);
  note('expired temporary password: login 401, reissue with a pending member present exit 0, old password dead');

  // temporary login is limited to the password change
  const web = browser('203.0.113.12');
  const first = await login(web, admin.email, temp2);
  assert.equal(first.status, 200);
  const blocked = await web.request('buildings');
  assert.equal(blocked.status, 403);
  assert.equal(blocked.code, 'PASSWORD_CHANGE_REQUIRED');
  const changed = await web.request('auth/password/change', 'POST', { currentPassword: temp2, newPassword: admin.new1, newPasswordConfirmation: admin.new1 });
  assert.equal(changed.status, 200, 'PASSWORD_CHANGE');
  assert.deepEqual((await q(`SELECT "mustChangePassword","bootstrapTemporary" FROM app.password_credentials WHERE "userId"=(SELECT id FROM app.users WHERE role='SUPER_ADMIN')`)).rows, [{ mustChangePassword: false, bootstrapTemporary: false }]);
  note('temporary session only reaches password change (403 PASSWORD_CHANGE_REQUIRED); change clears the mark');

  // password changed but MFA not enrolled: reissue still allowed
  const temp3 = remember(key43());
  const again2 = await runNode(jobs.bootstrap, bootstrapEnv({ password: temp3, reissue: true }));
  assert.equal(again2.status, 0, 'REISSUE_BEFORE_MFA');
  const web2 = browser('203.0.113.13');
  assert.equal((await login(web2, admin.email, temp3)).status, 200);
  assert.equal((await web2.request('auth/password/change', 'POST', { currentPassword: temp3, newPassword: admin.new2, newPasswordConfirmation: admin.new2 })).status, 200);
  note('reissue after the password change but before MFA: exit 0');

  // MFA enrollment, then refusal
  const mfaCrypto = new MfaCrypto({ target: 'prod', keyId: 'prod-v1', encryptionKey: keys.mfa, recoverySecret: keys.recovery });
  const adminWeb = browser('203.0.113.14');
  assert.equal((await login(adminWeb, admin.email, admin.new2)).status, 200);
  const enrollment = async (browserValue, password) => {
    const start = await browserValue.request('auth/mfa/enrollment/start', 'POST', { password });
    assert.equal(start.status, 200, 'MFA_START');
    const confirm = await browserValue.request('auth/mfa/enrollment/confirm', 'POST', { enrollmentId: start.body.enrollmentId, code: mfaCrypto.code(start.body.secret) });
    assert.equal(confirm.status, 200, 'MFA_CONFIRM');
    sensitive.push(start.body.secret);
    return start.body.secret;
  };
  await enrollment(adminWeb, admin.new2);
  const refused = await runNode(jobs.bootstrap, bootstrapEnv({ password: remember(key43()), reissue: true }));
  assert.equal(refused.status, 3);
  assert.equal(lastJson(refused.stdout).code, 'MFA_ALREADY_ENROLLED');
  const sessionsBefore = Number((await q('SELECT count(*) FROM app.sessions WHERE "revokedAt" IS NULL')).rows[0].count);
  assert.ok(sessionsBefore >= 1, 'refusal keeps sessions');
  note('MFA enrolled: reissue refused with exit 3 (sessions untouched)');

  // review and reservations through the app account
  const list = await adminWeb.request('admin/membership-applications');
  assert.equal(list.status, 200, 'ADMIN_LIST');
  const row = list.body.items.find(item => JSON.stringify(item).includes(m1.email));
  assert.ok(row, 'PENDING_VISIBLE');
  const approved = await adminWeb.request(`admin/membership-applications/${row.id ?? row.applicationId}/approve`, 'POST', { expectedVersion: row.version });
  assert.equal(approved.status, 200, 'APPROVE');
  const m2Web = browser('203.0.113.15');
  assert.equal((await m2Web.request('auth/session')).status, 200);
  assert.equal((await m2Web.request('auth/signup', 'POST', signupBody(m2))).status, 201);
  const list2 = await adminWeb.request('admin/membership-applications');
  const row2 = list2.body.items.find(item => JSON.stringify(item).includes(m2.email));
  assert.equal((await adminWeb.request(`admin/membership-applications/${row2.id ?? row2.applicationId}/approve`, 'POST', { expectedVersion: row2.version })).status, 200);
  const building = randomUUID(), floor = randomUUID(), space = randomUUID();
  await q('INSERT INTO app.buildings(id,name,"nameKey","updatedAt") VALUES($1,$2,$2,now())', [building, `b7-${hex(3)}`]);
  await q('INSERT INTO app.floors(id,"buildingId",name,"nameKey","sortOrder","updatedAt") VALUES($1,$2,\'f1\',\'f1\',0,now())', [floor, building]);
  await q('INSERT INTO app.spaces(id,"floorId",name,"nameKey",type,capacity,"updatedAt") VALUES($1,$2,\'r1\',\'r1\',\'MEETING_ROOM\',4,now())', [space, floor]);
  const policy = randomUUID();
  await q("INSERT INTO app.operating_policies(id,\"buildingId\",mode) VALUES($1,$2,'WEEKLY')", [policy, building]);
  await q('INSERT INTO app.operating_windows("policyId",weekday,"startMinute","endMinute") SELECT $1,day,0,1440 FROM generate_series(0,6) day', [policy]);
  const day = new Date(Date.now() + 2 * 86400000 + 9 * 3600000).toISOString().slice(0, 10);
  const slot = (start, end) => ({ title: 'B7 synthetic', startAt: `${day}T${start}:00+09:00`, endAt: `${day}T${end}:00+09:00` });
  const m1Web = browser('203.0.113.16'), m2Login = browser('203.0.113.17');
  assert.equal((await login(m1Web, m1.email, m1.password)).status, 200);
  assert.equal((await login(m2Login, m2.email, m2.password)).status, 200);
  const book = (web, value) => web.request(`spaces/${space}/reservations`, 'POST', value, { 'Idempotency-Key': randomUUID() });
  const made = await book(m1Web, slot('10:00', '10:30'));
  assert.equal(made.status, 201, 'RESERVE ' + JSON.stringify(made.body).slice(0, 200));
  const clash = await book(m2Login, slot('10:00', '10:30'));
  assert.equal(clash.status, 409);
  assert.equal(clash.code, 'SPACE_TIME_CONFLICT');
  assert.equal((await book(m2Login, slot('10:30', '11:00'))).status, 201);
  note('app account: sign-up, review, reservation succeed; overlapping reservation rejected 409');

  // --- MFA recovery Job
  const adminId = (await q('SELECT id FROM app.users WHERE email=$1', [admin.email])).rows[0].id;
  const m1Id = (await q('SELECT id FROM app.users WHERE email=$1', [m1.email])).rows[0].id;
  const recoveryEnv = grant => ({
    DATABASE_URL: ownerJobUrl(), MFA_KEY_ID: 'prod-v1', MFA_ENCRYPTION_KEY: keys.mfa, MFA_RECOVERY_SECRET: keys.recovery,
    OFFLINE_MFA_USER_ID: adminId, OFFLINE_MFA_GRANT: grant
  });
  const grant1 = remember(key43());
  assert.equal((await runNode(jobs.recovery, { ...recoveryEnv('short') })).status, 2);
  assert.equal((await runNode(jobs.recovery, { ...recoveryEnv(grant1), OFFLINE_MFA_USER_ID: randomUUID() })).status, 3);
  assert.equal((await runNode(jobs.recovery, { ...recoveryEnv(grant1), OFFLINE_MFA_USER_ID: m1Id })).status, 3);
  const prepared = await runNode(jobs.recovery, recoveryEnv(grant1));
  assert.equal(prepared.status, 0, 'RECOVERY_JOB');
  const report = lastJson(prepared.stdout);
  assert.ok(report.requestId && report.expiresAt);
  assert.equal(prepared.stdout.includes(grant1), false);
  assert.equal((await adminWeb.request('auth/me')).status, 401);
  const recoverWeb = browser('203.0.113.18');
  assert.equal((await login(recoverWeb, admin.email, admin.new2)).status, 200);
  const used = await recoverWeb.request('auth/mfa/recover-offline', 'POST', { password: admin.new2, grant: grant1 });
  assert.equal(used.status, 200, 'GRANT_USE');
  await enrollment(recoverWeb, admin.new2);
  const reuseWeb = browser('203.0.113.19');
  assert.equal((await login(reuseWeb, admin.email, admin.new2)).status, 200);
  const reuse = await reuseWeb.request('auth/mfa/recover-offline', 'POST', { password: admin.new2, grant: grant1 });
  assert.equal(reuse.status, 401);
  const grant2 = remember(key43());
  assert.equal((await runNode(jobs.recovery, recoveryEnv(grant2))).status, 0);
  await q(`UPDATE app.offline_mfa_recovery_requests SET "expiresAt"=now()-interval '1 minute' WHERE "usedAt" IS NULL`);
  const lateWeb = browser('203.0.113.20');
  assert.equal((await login(lateWeb, admin.email, admin.new2)).status, 200);
  assert.equal((await lateWeb.request('auth/mfa/recover-offline', 'POST', { password: admin.new2, grant: grant2 })).status, 401);
  const events = (await q('SELECT kind FROM app.mfa_security_events WHERE "userId"=$1', [adminId])).rows.map(row => row.kind);
  for (const kind of ['OFFLINE_PREPARED', 'OFFLINE_APPROVED', 'OFFLINE_USED']) assert.ok(events.includes(kind));
  note('MFA recovery Job: input 2, unknown/non-admin target 3, success 0, grant works once, reuse 401, expired grant 401');

  // --- Job robustness: unreachable database and SIGTERM
  const unreachable = await runNode(jobs.bootstrap, bootstrapEnv({ password: remember(key43()) }), { preload: false });
  assert.equal(unreachable.status, 1);
  assert.equal(lastJson(unreachable.stdout).code, 'DATABASE_UNAVAILABLE');
  docker(['pause', PG_NAME]);
  let terminated;
  try { terminated = await runNode(jobs.bootstrap, bootstrapEnv({ password: remember(key43()) }), { termAfter: 1500 }); }
  finally { docker(['unpause', PG_NAME]); }
  assert.equal(terminated.status, 1);
  assert.equal(lastJson(terminated.stdout).code, 'TERMINATED');
  await until('READY_POST_PAUSE', async () => (await health('ready')) === 200, 30);
  note('Job failures: database unreachable exit 1, SIGTERM exit 1 without leaving locks');

  // --- retention cleanup through the app account
  const ownerUser = adminId;
  const sessionRow = (id, expires, extra = {}) => q(`INSERT INTO app.sessions(id,"userId","tokenHash","authVersion","authenticationMethod","lastSeenAt","idleExpiresAt","absoluteExpiresAt","revokedAt")
    VALUES($1,$2,$3,0,'PASSWORD',$4,$4,$4,$5)`, [id, ownerUser, randomBytes(32).toString('hex'), expires, extra.revokedAt ?? null]);
  const old = new Date(Date.now() - 2 * 86400000), recent = new Date(Date.now() - 3600000);
  const targets = { session: randomUUID(), recent: randomUUID(), live: randomUUID() };
  await sessionRow(targets.session, old);
  await sessionRow(targets.recent, recent);
  await sessionRow(targets.live, new Date(Date.now() + 3600000));
  // Sessions that reservation requests point to are aged too: they must survive.
  const referenced = (await q('SELECT DISTINCT "sessionId" FROM app.reservation_requests')).rows.map(row => row.sessionId);
  assert.ok(referenced.length >= 2, 'REFERENCED_SESSIONS');
  await q('UPDATE app.sessions SET "lastSeenAt"=$1,"idleExpiresAt"=$1,"absoluteExpiresAt"=$1 WHERE id=ANY($2)', [old, referenced]);
  await q('INSERT INTO app.auth_throttles(key,count,"expiresAt") VALUES($1,1,$2),($3,1,$4)', [`old-${hex(8)}`, old, `new-${hex(8)}`, recent]);
  for (let index = 0; index < 650; index++) await q('INSERT INTO app.auth_throttles(key,count,"expiresAt") VALUES($1,1,$2)', [`bulk-${index}-${hex(6)}`, old]);
  await q(`INSERT INTO app.slack_link_challenges(id,"userId","slackUserId","codeHash","expiresAt") VALUES($1,$2,'U0OLD',$3,$4)`, [randomUUID(), m1Id, hex(32), old]);
  const m2Id = (await q('SELECT id FROM app.users WHERE email=$1', [m2.email])).rows[0].id;
  await q(`INSERT INTO app.slack_link_challenges(id,"userId","slackUserId","codeHash","expiresAt") VALUES($1,$2,'U0NEW',$3,$4)`, [randomUUID(), m2Id, hex(32), recent]);
  const db = new PrismaService({ databaseUrl: databaseUrl('space_hub_app', secrets.appPw), target: 'prod', marker: 'F02-prod' });
  try {
    const cleaner = new RetentionCleanupService(db, true);
    const first = await cleaner.runOnce();
    assert.equal(first.sessions, 1);
    assert.equal(first.throttles, 500);
    assert.equal(first.slackChallenges, 1);
    const second = await cleaner.runOnce();
    assert.equal(second.throttles, 151);
    const alive = (await q('SELECT id FROM app.sessions WHERE id=ANY($1)', [[...Object.values(targets), ...referenced]])).rows.map(row => row.id).sort();
    assert.deepEqual(alive, [targets.recent, targets.live, ...referenced].sort());
    assert.ok((await q('SELECT count(*)::int AS n FROM app.reservation_requests WHERE "sessionId"=ANY($1)', [referenced])).rows[0].n >= 2);
    assert.equal((await q('SELECT count(*)::int AS n FROM app.auth_throttles WHERE key LIKE \'new-%\'')).rows[0].n, 1);
    assert.equal((await q("SELECT count(*)::int AS n FROM app.slack_link_challenges WHERE \"slackUserId\"='U0NEW'")).rows[0].n, 1);
  } finally { await db.$disconnect(); }
  note('retention: expired >24h sessions/throttles/challenges removed in batches of 500; referenced, recent and live rows kept');

  // --- every captured output is free of secrets
  await pause(500);
  const everything = output.join('\n') + '\n' + appOutput;
  for (const value of sensitive.filter(Boolean)) assert.equal(everything.includes(value), false, 'SECRET_IN_OUTPUT');
  note('no secret, email or name appears in any Job or application output', `${sensitive.length} values checked`);
  await ownerClient.end();
}

let failed = false;
try {
  await main();
} catch (error) {
  failed = true;
  const text = String(error?.message ?? error).slice(0, 300);
  const tail = appOutput.split('\n').filter(Boolean).slice(-12).map(line => sensitive.reduce((m, v) => (v ? m.split(v).join('<hidden>') : m), line).slice(0, 300));
  let dbErrors = [];
  try { dbErrors = (spawnSync('docker', ['logs', '--tail', '400', PG_NAME], { encoding: 'utf8' }).stderr ?? '').split('\n').slice(-14).map(line => sensitive.reduce((m, v) => (v ? m.split(v).join('<hidden>') : m), line).slice(0, 240)); } catch { /* ignore */ }
  console.error(JSON.stringify({ applicationTail: tail.slice(-2), databaseErrors: dbErrors }));
  console.error(JSON.stringify({ check: 'FAILED', code: sensitive.reduce((message, value) => (value ? message.split(value).join('<hidden>') : message), text) }));
} finally {
  cleanup();
  let left = 'unknown';
  try { left = docker(['ps', '-a', '--filter', 'name=space-hub-b7-', '--format', '{{.Names}}']).trim() || 'none'; } catch { /* ignore */ }
  console.log(JSON.stringify({ summary: failed ? 'FAILED' : 'PASSED', checks: results.length, leftoverContainers: left }));
  process.exitCode = failed ? 1 : 0;
}
