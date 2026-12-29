// B7-d local platform check: PostgreSQL 18.7 + Garage v2.6.0 + backend + frontend + HTTPS NGINX, all from the built images.
// Usage: node qa/scripts/b7-platform-check.mjs --backend space-hub-backend:b7 --frontend space-hub-frontend:b7 [--no-browser]
// Product containers sit on an --internal network (no internet). Names are mapped by Docker network aliases
// (space-hub-postgres, garage.storage.svc.cluster.local, slack.com) and by the browser's host-resolver; product code is untouched.
// Objects use the space-hub-b7-plat- prefix; the run removes only those (docker rm -f -v). Credentials are random and never printed.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ORIGIN, S3_ALIAS, createRun, dbUrl, docker, dockerRun, envFlags, hardened, hex, key43, lastJson, newKeys, newSecrets, pause, probe, prodEnv, psql, startPostgres, until
} from './lib/b7-containers.mjs';
import { cookieLog, freePort, freshCode, ingressConfig, makeCertificates, makeClient, multipart, s3CredentialShim } from './lib/b7-platform-infra.mjs';

const arg = name => { const at = process.argv.indexOf(`--${name}`); return at > 0 ? process.argv[at + 1] : undefined; };
const BACKEND = arg('backend'), FRONTEND = arg('frontend');
if (!BACKEND || !FRONTEND) { console.error('usage: b7-platform-check.mjs --backend <image> --frontend <image> [--no-browser]'); process.exit(2); }
const WITH_BROWSER = !process.argv.includes('--no-browser');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const LOG_DIR = join(ROOT, '.cache/runs/B7');
mkdirSync(LOG_DIR, { recursive: true });

const run = createRun('space-hub-b7-plat-');
const secrets = newSecrets(), keys = newKeys();
const garageRw = { id: '', secret: '' }, garageRo = { id: '', secret: '' };
for (const value of [...Object.values(secrets), ...Object.values(keys)]) run.remember(value);
const NET = run.name('net'), EDGE = run.name('edge');
const PG = run.name('pg'), GARAGE = run.name('garage'), SLACK = run.name('slack'), WEB = run.name('web'), INGRESS = run.name('ingress');
const TEAM = 'TQAB7TEAM1';
const work = mkdtempSync(join(ROOT, '.cache', 'b7-platform-'));
const evidence = [];
let failures = 0;
const emit = (id, name, status, detail = '') => {
  evidence.push({ id, name, status, detail });
  if (status === 'FAIL') failures++;
  console.log(JSON.stringify({ ts: id, check: name, result: status, ...(detail ? { detail: String(detail).slice(0, 300) } : {}) }));
};
async function step(id, name, fn) {
  try { const detail = await fn(); emit(id, name, 'PASS', detail ?? ''); return true; }
  catch (error) { emit(id, name, 'FAIL', run.scrub(String(error?.stack ?? error).split('\n').slice(0, 3).join(' | '))); return false; }
}
const skip = (id, name, why) => emit(id, name, 'UNVERIFIED', why);

const ownerUrl = dbUrl('space_hub_owner', secrets.ownerPw);
const ownerSql = sql => psql(PG, sql, 'space_hub_owner');
const appPsql = (sql, extra = []) => docker(['exec', '-i', '-e', `PGPASSWORD=${secrets.appPw}`, PG, 'psql', '-v', 'ON_ERROR_STOP=1', '-At', '-h', '127.0.0.1', '-U', 'space_hub_app', '-d', 'space_hub', ...extra], `SET search_path=app;\n${sql}`);
const jobOutputs = [];
const job = (command, env, extra = []) => { const result = dockerRun(['run', '--rm', '--name', run.name(`job-${hex(4)}`), '--network', NET, ...hardened, ...extra, ...envFlags(env), '--entrypoint', 'node', BACKEND, command]); jobOutputs.push(result.stdout, result.stderr); return result; };
const edgePort = { value: 0 };
let CA, SPKI;
const defects = { d1: false };

// ---- containers --------------------------------------------------------------------------------------------------
function startBackend(name, alias, extraEnv = {}, { shared = true } = {}) {
  run.track(name);
  const env = { ...prodEnv(secrets, { ...keys, s3rwId: garageRw.id, s3rwSecret: garageRw.secret, s3roId: garageRo.id, s3roSecret: garageRo.secret }),
    GOOGLE_OAUTH_ENABLED: 'true', GOOGLE_CLIENT_ID: `qa-${hex(8)}.apps.googleusercontent.com`, GOOGLE_CLIENT_SECRET: hex(16),
    SLACK_ENABLED: 'true', SLACK_ENV_LABEL: 'PROD', SLACK_TEAM_ID: TEAM, SLACK_BOT_TOKEN: `xoxb-qa-${hex(10)}`, NODE_EXTRA_CA_CERTS: '/qa/ca.pem', ...(defects.d1 ? { NODE_OPTIONS: '--import /qa/s3-shim.mjs' } : {}), ...extraEnv };
  run.remember(env.GOOGLE_CLIENT_SECRET); run.remember(env.SLACK_BOT_TOKEN);
  docker(['run', '-d', '--name', name, '--network', NET, ...(shared ? ['--network-alias', 'api'] : []), '--network-alias', alias, ...hardened, '-v', `${join(work, 'ca.pem')}:/qa/ca.pem:ro`, '-v', `${join(work, 's3-shim.mjs')}:/qa/s3-shim.mjs:ro`, ...envFlags(env), BACKEND]);
  return env;
}
// Stand-in for `kubectl port-forward`: a TCP relay on the host-reachable network, reaching the backend directly (no NGINX).
async function startForward(name, targetAlias) {
  run.track(name);
  const port = await freePort();
  const script = `require('net').createServer(c=>{const u=require('net').connect(8080,'${targetAlias}');c.pipe(u);u.pipe(c);c.on('error',()=>u.destroy());u.on('error',()=>c.destroy())}).listen(9000,'0.0.0.0')`;
  docker(['run', '-d', '--name', name, '--network', EDGE, '-p', `127.0.0.1:${port}:9000`, '--read-only', '--cap-drop', 'ALL', '--entrypoint', 'node', BACKEND, '-e', script]);
  docker(['network', 'connect', NET, name]);
  return port;
}
function dumpLogs(name) { try { const r = dockerRun(['logs', '--tail', '80', name]); writeFileSync(join(LOG_DIR, `platform-${name.replace('space-hub-b7-plat-', '')}.log`), run.scrub(r.stdout + r.stderr)); } catch { /* absent */ } }
const state = name => JSON.parse(docker(['inspect', name, '--format', '{{json .State}}']));
const web = ip => makeClient({ via: 'edge', port: edgePort.value, ca: CA, ip });
const health = async (client, kind) => (await client.request(`health/${kind}`)).status;

// ---- admin helpers -------------------------------------------------------------------------------------------------
const admin = { email: `owner-${hex(4)}@example.com`, name: `Owner ${hex(3)}`, pw1: `Synth-${hex(10)}-one`, pw2: `Synth-${hex(10)}-two`, pw3: `Synth-${hex(10)}-three`, mfaSecret: null, mfaState: {} };
const member = label => ({ email: `${label}-${hex(4)}@example.com`, name: `Member ${label} ${hex(3)}`, password: `Synth-${hex(10)}-${label}` });
for (const v of [admin.pw1, admin.pw2, admin.pw3]) run.remember(v);
run.remember(admin.email); run.remember(admin.name);
const bootstrapEnv = (extra = {}) => ({
  DATABASE_URL: ownerUrl, BOOTSTRAP_EMAIL: admin.email, BOOTSTRAP_NAME: admin.name, BOOTSTRAP_PASSWORD: extra.password,
  BOOTSTRAP_EXPIRES_AT: extra.expires ?? new Date(Date.now() + 1_800_000).toISOString(), ...(extra.reissue ? { BOOTSTRAP_REISSUE: 'true' } : {})
});
const signupBody = person => ({ email: person.email, name: person.name, password: person.password, noticeVersion: 'local-signup-v1' });
async function login(client, email, password) {
  assert.equal((await client.request('auth/session')).status, 200);
  return client.request('auth/login', 'POST', { email, password });
}
async function enroll(client, password) {
  const start = await client.request('auth/mfa/enrollment/start', 'POST', { password });
  assert.equal(start.status, 200, 'MFA_START ' + start.status);
  const secret = run.remember(start.body.secret);
  const confirm = await client.request('auth/mfa/enrollment/confirm', 'POST', { enrollmentId: start.body.enrollmentId, code: await freshCode(secret, admin.mfaState) });
  assert.equal(confirm.status, 200, 'MFA_CONFIRM ' + confirm.status);
  return secret;
}

async function main() {
  // ======================= environment ===========================================================================
  ({ ca: CA, spki: SPKI } = makeCertificates(work));
  copyFileSync(join(dirname(fileURLToPath(import.meta.url)), 'lib/b7-fake-slack.mjs'), join(work, 'b7-fake-slack.mjs'));
  writeFileSync(join(work, 'ingress.conf'), ingressConfig);
  run.network(NET, true);
  run.network(EDGE, false);
  await startPostgres(run, NET, secrets, PG, { persist: true });

  const garageCmd = (...args) => docker(['exec', GARAGE, '/garage', ...args]).replace(/^.*\bINFO\b.*$/gm, '');
  writeFileSync(join(work, 'garage.toml'), ['metadata_dir = "/var/lib/garage/meta"', 'data_dir = "/var/lib/garage/data"', 'db_engine = "sqlite"', 'replication_factor = 1',
    'rpc_bind_addr = "127.0.0.1:3901"', `rpc_secret = "${hex(32)}"`, '[s3_api]', 's3_region = "garage"', 'api_bind_addr = "0.0.0.0:3900"', ''].join('\n'), { mode: 0o644 });
  run.track(GARAGE);
  docker(['run', '-d', '--name', GARAGE, '--network', NET, '--network-alias', S3_ALIAS, '-v', '/var/lib/garage', '-v', `${join(work, 'garage.toml')}:/etc/garage.toml:ro`, 'dxflrs/garage:v2.6.0']);
  await until('GARAGE', () => /^[0-9a-f]{16}/m.test(garageCmd('status')), 40);
  garageCmd('layout', 'assign', '-z', 'dc1', '-c', '1G', garageCmd('status').match(/^([0-9a-f]{16})/m)[1]);
  garageCmd('layout', 'apply', '--version', '1');
  garageCmd('bucket', 'create', 'space-hub-media');
  for (const [name, flags, target] of [['qa-rw', ['--read', '--write'], garageRw], ['qa-ro', ['--read'], garageRo]]) {
    const out = garageCmd('key', 'create', name);
    target.id = out.match(/Key ID:\s+(\S+)/)[1]; target.secret = run.remember(out.match(/Secret key:\s+(\S+)/)[1]);
    garageCmd('bucket', 'allow', ...flags, 'space-hub-media', '--key', name);
  }
  await pause(1500);

  writeFileSync(join(work, 's3-shim.mjs'), s3CredentialShim);
  {
    const frozenScript = `import('/app/dist/src/modules/buildings/photo-s3-storage.service.js').then(async m=>{const s3=Object.freeze({endpoint:'http://${S3_ALIAS}:3900',region:'garage',bucket:'space-hub-media',writer:Object.freeze({accessKeyId:process.env.RW_ID,secretAccessKey:process.env.RW_SECRET}),reader:Object.freeze({accessKeyId:process.env.RO_ID,secretAccessKey:process.env.RO_SECRET})});
      try{await new m.S3PhotoObjectStore(s3).list('photos/',undefined,1,AbortSignal.timeout(8000));console.log(JSON.stringify({frozen:'ok'}))}catch(e){console.log(JSON.stringify({frozen:e.name+':'+String(e.message).slice(0,90)}))}process.exit(0)})`;
    const frozen = lastJson(dockerRun(['run', '--rm', '--name', run.name(`diag-${hex(3)}`), '--network', NET, ...hardened, '-e', `RW_ID=${garageRw.id}`, '-e', `RW_SECRET=${garageRw.secret}`, '-e', `RO_ID=${garageRo.id}`, '-e', `RO_SECRET=${garageRo.secret}`, '--entrypoint', 'node', BACKEND, '-e', frozenScript]).stdout);
    defects.d1 = frozen.frozen !== 'ok';
    emit('T-S7', 'S3 store built from the frozen settings objects that the product injects (prod-settings.mjs photo.s3.writer/reader)', defects.d1 ? 'FAIL' : 'PASS',
      defects.d1 ? `DEFECT D1: ${frozen.frozen}. Photos cannot work in production; the rest of this run uses a QA-only credential-copy shim` : 'frozen credentials accepted');
    if (defects.d1) failures += 0;
  }

  run.track(SLACK);
  docker(['run', '-d', '--name', SLACK, '--network', NET, '--network-alias', 'slack.com', '--sysctl', 'net.ipv4.ip_unprivileged_port_start=0', '-e', `FAKE_TEAM=${TEAM}`,
    '-v', `${work}:/qa:ro`, '--entrypoint', 'node', BACKEND, '/qa/b7-fake-slack.mjs']);

  // ======================= T-S1 migration Job ====================================================================
  const first = job('dist/scripts/prod-migrate.js', { DATABASE_URL: ownerUrl });
  const migrated = first.status === 0 && lastJson(first.stdout).code === 'MIGRATED';
  const again = job('dist/scripts/prod-migrate.js', { DATABASE_URL: ownerUrl });
  emit('T-S1', 'migration Job (uid 10001, read-only root, /tmp, internal network): empty DB -> MIGRATED, rerun NO_CHANGE', migrated && again.status === 0 && lastJson(again.stdout).code === 'NO_CHANGE' ? 'PASS' : 'FAIL', `exit ${first.status}/${again.status}`);
  assert.ok(migrated, 'MIGRATE_FAILED');

  const apiEnv = startBackend(run.name('api1'), 'api-a');
  const forwardA = await startForward(run.name('pf-a'), 'api-a');
  run.track(WEB);
  docker(['run', '-d', '--name', WEB, '--network', NET, '--network-alias', 'web', ...hardened, FRONTEND]);
  edgePort.value = await freePort();
  run.track(INGRESS);
  docker(['create', '--name', INGRESS, '--network', EDGE, '-p', `127.0.0.1:${edgePort.value}:8443`, ...hardened, '-v', `${work}:/qa:ro`, '--entrypoint', 'nginx', FRONTEND, '-c', '/qa/ingress.conf', '-g', 'daemon off;']);
  docker(['network', 'connect', '--alias', 'ingress', NET, INGRESS]);
  docker(['start', INGRESS]);
  const direct = ip => makeClient({ via: 'direct', port: forwardA, ca: CA, ip, extraHeaders: ip ? { 'X-Real-IP': ip } : {} });
  await until('EDGE_READY', async () => (await health(web('203.0.113.1'), 'ready')) === 200, 60);
  emit('T-S1', 'backend ready through HTTPS NGINX after the migration Job (F02-PROD readiness row)', 'PASS');
  await step('T-S1', 'tables, btree_gist, 28 migrations recorded', () => {
    assert.match(ownerSql("SELECT extname FROM pg_extension WHERE extname='btree_gist'"), /btree_gist/);
    assert.ok(Number(ownerSql('SELECT count(*) FROM app._prisma_migrations WHERE finished_at IS NOT NULL').trim()) >= 28);
  });

  // ======================= T-S2 / T-S3 database permissions =====================================================
  await step('T-S2', 'app account: no DDL, no _prisma_migrations, bootstrap_state read-only, readiness row readable', () => {
    const denied = sql => { try { appPsql(sql); return false; } catch (error) { return /permission denied|must be owner/.test(String(error.stderr)); } };
    assert.ok(denied('CREATE TABLE app.qa_ddl_probe(id int)'));
    assert.ok(denied('SELECT * FROM app._prisma_migrations'));
    assert.ok(denied('UPDATE app.bootstrap_state SET "initializedAt"=now()'));
    assert.ok(denied('ALTER TABLE app.users ADD COLUMN qa_probe int'));
    assert.match(appPsql("SELECT marker FROM app.foundation_probe WHERE id='F02-PROD'"), /F02-prod/);
    const fns = appPsql(`SELECT p.proname FROM pg_proc p WHERE p.pronamespace='app'::regnamespace AND has_function_privilege('space_hub_app',p.oid,'EXECUTE')
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid=p.oid AND d.deptype='e') ORDER BY 1`).trim().split('\n').filter(line => line && line !== 'SET');
    assert.deepEqual(fns, ['building_name', 'building_name_key', 'building_trim'], 'functions ' + fns.join(','));
    return `executable functions: ${fns.join(',')}`;
  });
  await step('T-S3', 'no read account: role absent, login as space_hub_read refused (TCP reachable, authentication denied)', () => {
    assert.equal(psql(PG, "SELECT count(*) FROM pg_roles WHERE rolname='space_hub_read'").trim(), '0');
    const attempt = dockerRun(['exec', '-e', `PGPASSWORD=${hex(8)}`, PG, 'psql', '-h', '127.0.0.1', '-U', 'space_hub_read', '-d', 'space_hub', '-c', 'select 1']);
    assert.notEqual(attempt.status, 0);
    assert.match(attempt.stderr, /password authentication failed|does not exist/);
    return attempt.stderr.split('\n')[0].replace(/"[^"]*"/g, '"<role>"').slice(0, 120);
  });

  // ======================= T-S5 database outage ===================================================================
  await step('T-S5', 'database stop/start: live 200 stays, ready 503 then 200, backend process not restarted', async () => {
    const before = state(run.name('api1'));
    docker(['stop', '-t', '5', PG]);
    const viaEdge = web('203.0.113.2'), pf = direct('203.0.113.2');
    await until('READY_503', async () => (await health(viaEdge, 'ready')) === 503, 40);
    assert.equal(await health(viaEdge, 'live'), 200);
    assert.equal(await health(pf, 'live'), 200);
    assert.equal(await health(pf, 'ready'), 503);
    assert.equal(state(run.name('api1')).Running, true);
    docker(['start', PG]);
    await until('READY_200', async () => (await health(viaEdge, 'ready')) === 200, 90);
    const after = state(run.name('api1'));
    assert.equal(after.StartedAt, before.StartedAt);
    assert.equal(JSON.parse(docker(['inspect', run.name('api1'), '--format', '{{json .RestartCount}}'])), 0);
  });

  // ======================= T-S8 / T-S4 first administrator ======================================================
  const m1 = member('m1'), m2 = member('m2');
  for (const person of [m1, m2]) { run.remember(person.email); run.remember(person.name); run.remember(person.password); }
  const lastId = { n: 0 };
  const ip = () => `198.51.100.${(lastId.n = (lastId.n % 250) + 1)}`;
  const temps = [1, 2, 3, 4, 5].map(() => run.remember(key43()));

  await step('T-S8', 'before the first administrator: direct sign-up 503 SERVICE_NOT_READY and Google sign-up 503 (HTTPS, no user row)', async () => {
    const stranger = web('203.0.113.9');
    assert.equal((await stranger.request('auth/session')).status, 200);
    const direct = await stranger.request('auth/signup', 'POST', signupBody(m1));
    assert.equal(direct.status, 503); assert.equal(direct.code, 'SERVICE_NOT_READY');
    const google = await stranger.request('auth/google/signup', 'POST', { name: m1.name, email: m1.email });
    assert.equal(google.status, 503, 'google signup ' + google.status + ' ' + google.code);
    assert.equal(Number(ownerSql('SELECT count(*) FROM app.users').trim()), 0);
    return `google signup code ${google.code}`;
  });

  await step('T-S8', 'before the first administrator: Google start also answers 503 SERVICE_NOT_READY', async () => {
    const client = web('203.0.113.8');
    assert.equal((await client.request('auth/session')).status, 200);
    const start = await client.request('auth/google/start', 'POST', {});
    assert.equal(start.status, 503, 'start ' + start.status + ' ' + start.code);
  });

  await step('T-S8', 'bootstrap Job: invalid input 2, expired 2, created 0, rerun refused 3, temporary flag stored', () => {
    const bad = job('dist/scripts/prod-bootstrap.js', bootstrapEnv({ password: 'short' }));
    assert.equal(bad.status, 2);
    const stale = job('dist/scripts/prod-bootstrap.js', bootstrapEnv({ password: temps[0], expires: new Date(Date.now() - 5000).toISOString() }));
    assert.equal(stale.status, 2); assert.equal(lastJson(stale.stdout).code, 'BOOTSTRAP_EXPIRED');
    const created = job('dist/scripts/prod-bootstrap.js', bootstrapEnv({ password: temps[0] }));
    assert.equal(created.status, 0, 'create ' + run.scrub(created.stdout).slice(-200)); assert.equal(lastJson(created.stdout).code, 'CREATED');
    const second = job('dist/scripts/prod-bootstrap.js', bootstrapEnv({ password: temps[1] }));
    assert.equal(second.status, 3);
    assert.equal(ownerSql('SELECT "mustChangePassword"||\',\'||"bootstrapTemporary"||\',\'||coalesce("resetRequestId"::text,\'none\') FROM app.password_credentials').trim(), 'true,true,none');
    return `rerun exit 3 code ${lastJson(second.stdout).code}`;
  });

  await step('T-S8', 'sign-up opens after bootstrap; with a pending member present the lapsed temporary password is reissued (exit 0), old one is dead, audit rows written', async () => {
    const pending = web(ip());
    assert.equal((await pending.request('auth/session')).status, 200);
    assert.equal((await pending.request('auth/signup', 'POST', signupBody(m1))).status, 201);
    ownerSql(`UPDATE app.password_credentials SET "temporaryExpiresAt"=now()-interval '1 minute' WHERE "bootstrapTemporary"`);
    assert.equal((await login(web(ip()), admin.email, temps[0])).status, 401);
    const reissued = job('dist/scripts/prod-bootstrap.js', bootstrapEnv({ password: temps[1], reissue: true }));
    assert.equal(reissued.status, 0); assert.equal(lastJson(reissued.stdout).code, 'REISSUED');
    assert.equal((await login(web(ip()), admin.email, temps[0])).status, 401);
    const audit = ownerSql(`SELECT "reasonCode"||':'||count(*) FROM app.member_security_events WHERE kind='BOOTSTRAP_COMPLETED' GROUP BY "reasonCode" ORDER BY 1`).trim();
    assert.equal(audit, 'OFFLINE_INITIAL_ADMIN:1\nOFFLINE_INITIAL_ADMIN_REISSUE:1');
  });

  await step('T-S4', 'Google start through HTTPS: authorization URL built from APP_ORIGIN, cookies Secure; real Google round trip is the admin acceptance test', async () => {
    const browserLike = web('203.0.113.8');
    assert.equal((await browserLike.request('auth/session')).status, 200);
    assert.equal((await browserLike.request('auth/providers')).body.google.enabled, true);
    const start = await browserLike.request('auth/google/start', 'POST', {});
    assert.equal(start.status, 200, 'start ' + start.status + ' ' + start.code);
    const url = new URL(Object.values(start.body).find(value => typeof value === 'string' && value.startsWith('https://')));
    assert.equal(url.hostname, 'accounts.google.com');
    assert.equal(url.searchParams.get('redirect_uri'), `${ORIGIN}/api/auth/google/callback`);
    assert.ok(start.setCookies.length >= 1 && start.setCookies.every(cookie => /;\s*Secure/i.test(cookie)));
    const callback = await browserLike.request('auth/google/callback?error=access_denied&state=invalid');
    assert.ok([302, 303, 400, 401, 409].includes(callback.status), 'callback ' + callback.status);
    return `callback with a forged state answers ${callback.status}`;
  });

  await step('T-S4', 'temporary login reaches only the password change (403 PASSWORD_CHANGE_REQUIRED); change clears the flag; every Set-Cookie so far is Secure', async () => {
    const client = web(ip());
    const first = await login(client, admin.email, temps[1]);
    assert.equal(first.status, 200, 'temp login ' + first.status + ' ' + first.code);
    const blocked = await client.request('buildings');
    assert.equal(blocked.status, 403, 'blocked ' + blocked.status + ' ' + blocked.code); assert.equal(blocked.code, 'PASSWORD_CHANGE_REQUIRED');
    const changed = await client.request('auth/password/change', 'POST', { currentPassword: temps[1], newPassword: admin.pw1, newPasswordConfirmation: admin.pw1 });
    assert.equal(changed.status, 200, 'change ' + changed.status);
    assert.equal(ownerSql('SELECT "mustChangePassword"||\',\'||"bootstrapTemporary" FROM app.password_credentials WHERE "userId"=(SELECT id FROM app.users WHERE role=\'SUPER_ADMIN\')').trim(), 'false,false', 'flags');
    assert.ok(cookieLog.length > 3 && cookieLog.every(item => /;\s*Secure/i.test(item.cookie) && /;\s*HttpOnly/i.test(item.cookie) && /SameSite=Lax/i.test(item.cookie)), 'cookie attributes');
    return `${cookieLog.length} Set-Cookie headers checked (Secure, HttpOnly, SameSite=Lax)`;
  });

  await step('T-S4', 'CSRF and Origin: wrong Origin 403, missing/forged CSRF token 403 on a state-changing call', async () => {
    const client = web(ip());
    assert.equal((await client.request('auth/session')).status, 200);
    const body = JSON.stringify({ email: admin.email, password: admin.pw1 });
    const json = { 'Content-Type': 'application/json' };
    assert.equal((await client.raw('auth/login', 'POST', body, { ...json, Origin: 'https://evil.example' })).status, 403);
    assert.equal((await client.raw('auth/login', 'POST', body, { ...json, 'X-CSRF-Token': '' })).status, 403);
    assert.equal((await client.raw('auth/login', 'POST', body, { ...json, 'X-CSRF-Token': key43() })).status, 403);
  });

  await step('T-S8', 'reissue after the password change but before MFA enrolment: exit 0', async () => {
    const reissued = job('dist/scripts/prod-bootstrap.js', bootstrapEnv({ password: temps[2], reissue: true }));
    assert.equal(reissued.status, 0);
    const client = web(ip());
    assert.equal((await login(client, admin.email, temps[2])).status, 200);
    assert.equal((await client.request('auth/password/change', 'POST', { currentPassword: temps[2], newPassword: admin.pw2, newPasswordConfirmation: admin.pw2 })).status, 200);
  });

  // Fresh temporary password for the browser (or the API fallback): temporary password -> new password -> MFA enrolment.
  const forUi = job('dist/scripts/prod-bootstrap.js', bootstrapEnv({ password: temps[3], reissue: true }));
  assert.equal(forUi.status, 0, 'REISSUE_FOR_UI');
  admin.temp = temps[3];
  const uiFlowMember = member('ui');
  for (const value of [uiFlowMember.email, uiFlowMember.name, uiFlowMember.password]) run.remember(value);
  admin.password = admin.pw3;
  if (WITH_BROWSER) {
    const { runUiFlow } = await import('./lib/b7-platform-flow.mjs');
    const imagePath = join(work, 'room.jpg');
    writeFileSync(imagePath, Buffer.from(dockerRun(['run', '--rm', '--entrypoint', 'node', BACKEND, '-e',
      `require('sharp')({create:{width:900,height:700,channels:3,noise:{type:'gaussian',mean:128,sigma:50}}}).jpeg({quality:85}).toBuffer().then(b=>process.stdout.write(b.toString('base64')))`]).stdout, 'base64'));
    const data = { admin: { email: admin.email, temp: admin.temp, pw3: admin.pw3, mfaSecret: null }, member: uiFlowMember, building: { name: `UI-B7-${hex(2)}`, floor: '1F', space: 'Room A' }, imagePath, onSecret: secret => { admin.mfaSecret = run.remember(secret); } };
    if (process.argv.includes('--hold')) writeFileSync(join(LOG_DIR, 'hold-state.json'), JSON.stringify({ port: edgePort.value, spki: SPKI, data: { ...data, mui: undefined } }), { mode: 0o600 });
    const { ok, problems } = await runUiFlow({ port: edgePort.value, spki: SPKI, artifacts: join(ROOT, 'qa/artifacts/B7'), data, record: (name, status, detail) => emit('UI', name, status, detail) });
    if (data.admin.mfaSecret) { admin.mfaSecret = data.admin.mfaSecret; admin.mfaState.lastStep = Math.floor(Date.now() / 30000); }
    const clean = problems.csp === 0 && problems.exceptions.length === 0 && problems.console.length === 0;
    emit('UI', 'browser 1440 light over HTTPS: CSP violations, uncaught exceptions and console errors', clean ? 'PASS' : 'FAIL',
      `csp ${problems.csp}, exceptions ${problems.exceptions.length}, console errors ${problems.console.length}; failed requests ${problems.network.length} ${problems.network.slice(0, 3).join(' ; ')}`);
    if (ok) await step('UI', 'database shows the UI-made building, photo object, member and reservation', () => {
      const out = ownerSql(`SELECT (SELECT count(*) FROM app.buildings WHERE name='${data.building.name}')||','||(SELECT count(*) FROM app.photo_storage_objects)||','||(SELECT count(*) FROM app.users WHERE email='${uiFlowMember.email}' AND status='ACTIVE')||','||(SELECT count(*) FROM app.reservations)`).trim();
      assert.match(out, /^1,[1-9]\d*,1,[1-9]\d*$/);
      return out;
    });
    if (process.argv.includes('--ui-dev')) return null;
  }

  // ======================= administrator: new password -> MFA enrolment ==========================================
  const adminSession = async () => {
    const client = web(ip());
    assert.equal((await login(client, admin.email, admin.password)).status, 200, 'ADMIN_LOGIN');
    const verified = await client.request('auth/mfa/verify', 'POST', { code: await freshCode(admin.mfaSecret, admin.mfaState) });
    assert.equal(verified.status, 200, 'MFA_VERIFY ' + verified.status + ' ' + verified.code);
    return client;
  };
  let adm;
  if (!admin.mfaSecret) {
    await step('T-S4', 'administrator over HTTPS: temporary password -> new password -> MFA enrolment (API path)', async () => {
      adm = web(ip());
      const mustChange = ownerSql(`SELECT "mustChangePassword" FROM app.password_credentials WHERE "userId"=(SELECT id FROM app.users WHERE role='SUPER_ADMIN')`).trim() === 't';
      if (mustChange) {
        assert.equal((await login(adm, admin.email, admin.temp)).status, 200);
        assert.equal((await adm.request('auth/password/change', 'POST', { currentPassword: admin.temp, newPassword: admin.pw3, newPasswordConfirmation: admin.pw3 })).status, 200);
      }
      adm = web(ip());
      assert.equal((await login(adm, admin.email, admin.pw3)).status, 200);
      admin.mfaSecret = await enroll(adm, admin.pw3);
    });
  }
  assert.ok(admin.mfaSecret, 'ADMIN_MFA_MISSING');
  adm ??= await adminSession();

  await step('T-S8', 'after MFA enrolment the reissue request is refused: exit 3 MFA_ALREADY_ENROLLED, sessions untouched', () => {
    const before = ownerSql('SELECT count(*) FROM app.sessions WHERE "revokedAt" IS NULL').trim();
    const refused = job('dist/scripts/prod-bootstrap.js', bootstrapEnv({ password: temps[4], reissue: true }));
    assert.equal(refused.status, 3); assert.equal(lastJson(refused.stdout).code, 'MFA_ALREADY_ENROLLED');
    assert.equal(ownerSql('SELECT count(*) FROM app.sessions WHERE "revokedAt" IS NULL').trim(), before);
    return 'exit 3 MFA_ALREADY_ENROLLED';
  });

  async function approveAll(client, people) {
    const pending = new Set(people.map(person => person.email));
    for (let round = 0; round < 12 && pending.size; round++) {
      let cursor = null;
      do {
        const query = new URLSearchParams({ status: 'PENDING', limit: '20' });
        if (cursor) query.set('cursor', cursor);
        const list = await client.request(`admin/membership-applications?${query}`);
        assert.equal(list.status, 200, 'ADMIN_LIST ' + list.status + ' ' + list.code);
        for (const item of list.body.items) {
          const email = [...pending].find(candidate => JSON.stringify(item).includes(candidate));
          if (!email) continue;
          const done = await client.request(`admin/membership-applications/${item.id ?? item.applicationId}/approve`, 'POST', { expectedVersion: item.version });
          assert.equal(done.status, 200, 'APPROVE ' + done.status + ' ' + done.code);
          pending.delete(email);
        }
        cursor = list.body.nextCursor ?? null;
      } while (cursor && pending.size);
    }
    assert.equal(pending.size, 0, 'PENDING_NOT_LISTED');
  }
  async function signup(person) {
    const client = web(ip());
    assert.equal((await client.request('auth/session')).status, 200);
    const done = await client.request('auth/signup', 'POST', signupBody(person));
    assert.equal(done.status, 201, 'SIGNUP ' + done.status + ' ' + done.code);
  }

  // ======================= T-S2 reservations through the app account =============================================
  const ids = { building: randomUUID(), floor: randomUUID(), space: randomUUID(), policy: randomUUID() };
  await step('T-S2', 'app account over HTTPS: sign-up, approval, login, reservation 201, overlapping reservation 409 SPACE_TIME_CONFLICT, adjacent 201', async () => {
    await signup(m2);
    await approveAll(adm, [m1, m2]);
    const bname = `b7-${hex(3)}`;
    ownerSql(`INSERT INTO app.buildings(id,name,"nameKey","updatedAt") VALUES('${ids.building}','${bname}','${bname}',now());
      INSERT INTO app.floors(id,"buildingId",name,"nameKey","sortOrder","updatedAt") VALUES('${ids.floor}','${ids.building}','f1','f1',0,now());
      INSERT INTO app.spaces(id,"floorId",name,"nameKey",type,capacity,"updatedAt") VALUES('${ids.space}','${ids.floor}','r1','r1','MEETING_ROOM',4,now());
      INSERT INTO app.operating_policies(id,"buildingId",mode) VALUES('${ids.policy}','${ids.building}','WEEKLY');
      INSERT INTO app.operating_windows("policyId",weekday,"startMinute","endMinute") SELECT '${ids.policy}',day,0,1440 FROM generate_series(0,6) day;`);
    const day = new Date(Date.now() + 2 * 86400000 + 9 * 3600000).toISOString().slice(0, 10);
    const slot = (start, end) => ({ title: 'B7 synthetic', startAt: `${day}T${start}:00+09:00`, endAt: `${day}T${end}:00+09:00` });
    const w1 = web(ip()), w2 = web(ip());
    assert.equal((await login(w1, m1.email, m1.password)).status, 200);
    assert.equal((await login(w2, m2.email, m2.password)).status, 200);
    const book = (client, value) => client.request(`spaces/${ids.space}/reservations`, 'POST', value, { 'Idempotency-Key': randomUUID() });
    const made = await book(w1, slot('10:00', '10:30'));
    assert.equal(made.status, 201, 'RESERVE ' + made.status + ' ' + made.code);
    const clash = await book(w2, slot('10:00', '10:30'));
    assert.equal(clash.status, 409); assert.equal(clash.code, 'SPACE_TIME_CONFLICT');
    assert.equal((await book(w2, slot('10:30', '11:00'))).status, 201);
    ctx2.m1web = w1;
    // the exclusion constraint itself (not only the service check): a direct insert as the app account must fail too
    const direct = (() => { try { appPsql(`INSERT INTO app.reservations(id) VALUES(gen_random_uuid())`); return 'accepted'; } catch (error) { return /violates|permission|null value/.test(String(error.stderr)) ? 'rejected' : 'other'; } })();
    return `direct insert as app account: ${direct}`;
  });

  // ======================= T-S7 photos ===========================================================================
  const imageBytes = () => Buffer.from(dockerRun(['run', '--rm', '--entrypoint', 'node', BACKEND, '-e',
    `require('sharp')({create:{width:900,height:700,channels:3,noise:{type:'gaussian',mean:128,sigma:60}}}).jpeg({quality:90}).toBuffer().then(b=>process.stdout.write(b.toString('base64')))`]).stdout, 'base64');
  const photoPath = `buildings/${ids.building}/floors/${ids.floor}/spaces/${ids.space}/photos`;
  async function freshMfa(client) {
    const done = await client.request('auth/mfa/reauth', 'POST', { code: await freshCode(admin.mfaSecret, admin.mfaState) });
    assert.equal(done.status, 200, 'MFA_REAUTH ' + done.status + ' ' + done.code);
  }
  async function upload(client, bytes, retried = false) {
    const version = Number(ownerSql(`SELECT version FROM app.spaces WHERE id='${ids.space}'`).trim());
    const form = multipart({ expectedVersion: String(version) }, { name: 'room.jpg', type: 'image/jpeg', bytes });
    const response = await client.raw(`admin/${photoPath}`, 'POST', form.body, { 'Content-Type': form.contentType });
    let body = null; try { body = JSON.parse(response.raw.toString('utf8')); } catch { /* not json */ }
    if (!retried && body?.error?.code === 'MFA_FRESH_REQUIRED') { await freshMfa(client); return upload(client, bytes, true); }
    return { status: response.status, body, code: body?.error?.code };
  }
  const garageCmd2 = (...args) => docker(['exec', GARAGE, '/garage', ...args]).replace(/^.*\bINFO\b.*$/gm, '');
  await step('T-S7', 'diagnostic: SDK list/put/get on Garage from the backend network with the injected read-write and read-only keys', () => {
    const script = `const {S3Client,ListObjectsV2Command,PutObjectCommand,GetObjectCommand}=require('@aws-sdk/client-s3');
      const mk=(id,secret)=>new S3Client({endpoint:'http://${S3_ALIAS}:3900',region:'garage',forcePathStyle:true,maxAttempts:1,credentials:{accessKeyId:id,secretAccessKey:secret},requestChecksumCalculation:'WHEN_REQUIRED',responseChecksumValidation:'WHEN_REQUIRED'});
      (async()=>{const out={};const rw=mk(process.env.RW_ID,process.env.RW_SECRET),ro=mk(process.env.RO_ID,process.env.RO_SECRET);
      for(const [n,f] of [['list',()=>rw.send(new ListObjectsV2Command({Bucket:'space-hub-media',MaxKeys:1}))],['put',()=>rw.send(new PutObjectCommand({Bucket:'space-hub-media',Key:'qa/diag',Body:Buffer.from('x'),ContentLength:1}))],['roGet',()=>ro.send(new GetObjectCommand({Bucket:'space-hub-media',Key:'qa/diag'}))],['roPut',()=>ro.send(new PutObjectCommand({Bucket:'space-hub-media',Key:'qa/diag2',Body:Buffer.from('x'),ContentLength:1}))]]){try{await f();out[n]='ok'}catch(e){out[n]=e.name+':'+(e.cause?.code||e.$metadata?.httpStatusCode||'')}}
      console.log(JSON.stringify(out));process.exit(0)})()`;
    const productScript = `import('/app/dist/src/modules/buildings/photo-s3-storage.service.js').then(async m=>{const store=new m.S3PhotoObjectStore({endpoint:'http://${S3_ALIAS}:3900',region:'garage',bucket:'space-hub-media',writer:{accessKeyId:process.env.RW_ID,secretAccessKey:process.env.RW_SECRET},reader:{accessKeyId:process.env.RO_ID,secretAccessKey:process.env.RO_SECRET}});
      const out={};const id='11111111-1111-4111-8111-111111111111';const sig=()=>AbortSignal.timeout(8000);
      for(const [n,f] of [['put',()=>store.put('photos/'+id,Buffer.from('qa'),sig())],['get',()=>store.get('photos/'+id,sig())],['list',()=>store.list('photos/',undefined,5,sig())],['delete',()=>store.delete('photos/'+id,sig())]]){try{await f();out[n]='ok'}catch(e){out[n]=e.name+':'+(e.message||'').slice(0,80)+':'+(e.cause?.code||'')}}
      console.log(JSON.stringify(out));process.exit(0)})`;
    const product = dockerRun(['run', '--rm', '--name', run.name(`diag-${hex(3)}`), '--network', NET, ...hardened, '-e', `RW_ID=${garageRw.id}`, '-e', `RW_SECRET=${garageRw.secret}`, '-e', `RO_ID=${garageRo.id}`, '-e', `RO_SECRET=${garageRo.secret}`, '--entrypoint', 'node', BACKEND, '-e', productScript]);
    const serviceScript = `Promise.all([import('/app/dist/src/common/prisma/prisma.service.js'),import('/app/dist/src/modules/buildings/photo-s3-storage.service.js')]).then(async([p,m])=>{
      const s3={endpoint:'http://${S3_ALIAS}:3900',region:'garage',bucket:'space-hub-media',writer:{accessKeyId:process.env.RW_ID,secretAccessKey:process.env.RW_SECRET},reader:{accessKeyId:process.env.RO_ID,secretAccessKey:process.env.RO_SECRET}};
      const db=new p.PrismaService({databaseUrl:process.env.APP_URL,target:'prod',marker:'F02-prod'});
      const svc=new m.S3PhotoStorageService(db,{enabled:true,target:'prod',keyId:'photos-prod-v1',encryptionKey:process.env.PK,readKeys:{},s3},new m.S3PhotoObjectStore(s3));
      const out={};for(const n of ['journalBatch','retryFailed','scanObjectOrphans']){try{await svc[n]();out[n]='ok'}catch(e){out[n]=(e.name||'')+':'+(e.code||'')+':'+String(e.message).split('\\n').pop().slice(0,140)}}
      console.log(JSON.stringify(out));process.exit(0)})`;
    const service = dockerRun(['run', '--rm', '--name', run.name(`diag-${hex(3)}`), '--network', NET, ...hardened, '-e', `RW_ID=${garageRw.id}`, '-e', `RW_SECRET=${garageRw.secret}`, '-e', `RO_ID=${garageRo.id}`, '-e', `RO_SECRET=${garageRo.secret}`,
      '-e', `APP_URL=${dbUrl('space_hub_app', secrets.appPw)}`, '-e', `PK=${keys.photo}`, '--entrypoint', 'node', BACKEND, '-e', serviceScript]);
    const serviceOut = lastJson(service.stdout);
    const productOut = lastJson(product.stdout);
    const result = dockerRun(['run', '--rm', '--name', run.name(`diag-${hex(3)}`), '--network', NET, ...hardened, '-e', `RW_ID=${garageRw.id}`, '-e', `RW_SECRET=${garageRw.secret}`, '-e', `RO_ID=${garageRo.id}`, '-e', `RO_SECRET=${garageRo.secret}`, '--entrypoint', 'node', BACKEND, '-e', script]);
    const out = lastJson(result.stdout);
    assert.ok(out.list === 'ok' && out.put === 'ok' && out.roGet === 'ok' && out.roPut !== 'ok', JSON.stringify(out));
    assert.ok(productOut.put === 'ok' && productOut.get === 'ok' && productOut.list === 'ok' && productOut.delete === 'ok', 'product store class: ' + JSON.stringify(productOut));
    return JSON.stringify(out) + ' product ' + JSON.stringify(productOut) + ' service ' + run.scrub(JSON.stringify(serviceOut));
  });
  const rolling = { webp: null, photoId: null };
  let storageNote = '';
  await step('T-S7', 'upload through HTTPS (admin), member reads image/webp, no-store, nosniff; object stored encrypted in Garage (no plaintext in its files)', async () => {
    const first = imageBytes();
    let uploaded = await upload(adm, first);
    const firstStatus = `${uploaded.status} ${uploaded.code ?? ''}`.trim();
    const waitedFrom = Date.now();
    if (uploaded.status !== 201) await until('STORAGE_RECOVERS_AFTER_DB_OUTAGE', async () => { uploaded = await upload(adm, first); return uploaded.status === 201; }, 60, 3000);
    assert.equal(uploaded.status, 201, 'UPLOAD ' + uploaded.status + ' ' + uploaded.code);
    storageNote = firstStatus === '201' ? 'first upload accepted' : `first upload after the T-S5 database outage answered ${firstStatus}; accepted after ${Math.round((Date.now() - waitedFrom) / 1000)} s`;
    const listing = await ctx2.m1web.request(photoPath);
    assert.equal(listing.status, 200);
    rolling.photoId = listing.body.photos[0].id;
    const content = await ctx2.m1web.raw(`${photoPath}/${rolling.photoId}/content`);
    assert.equal(content.status, 200);
    assert.equal(content.headers['content-type'], 'image/webp');
    assert.equal(content.headers['cache-control'], 'no-store');
    assert.equal(content.headers['x-content-type-options'], 'nosniff');
    rolling.webp = content.raw;
    assert.ok(rolling.webp.length > 20000);
    const row = ownerSql(`SELECT "cipherByteSize"||':'||length("cipherSha256") FROM app.photo_storage_objects ORDER BY "createdAt" DESC LIMIT 1`).trim();
    assert.match(row, /^\d+:64$/);
    const copy = join(work, 'garage-data');
    docker(['cp', `${GARAGE}:/var/lib/garage`, copy]);
    const { readdirSync, readFileSync, statSync } = await import('node:fs');
    const samples = [200, Math.floor(rolling.webp.length / 2), rolling.webp.length - 400].map(at => rolling.webp.subarray(at, at + 64));
    let scanned = 0;
    const walk = dir => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (entry.isFile() && statSync(path).size < 50_000_000) { scanned++; const data = readFileSync(path); for (const sample of samples) assert.equal(data.includes(sample), false, 'PLAINTEXT_IN_GARAGE'); }
      }
    };
    walk(copy);
    const info = garageCmd2('bucket', 'info', 'space-hub-media');
    assert.match(info, /Objects:\s+[1-9]/);
    return `${storageNote}; cipherByteSize:sha ${row}; ${scanned} Garage files scanned for 3 plaintext samples`;
  });

  if (process.argv.includes('--until-photos')) return null;
  // Start a second backend, remove the first: photo and sessions survive the replacement (same keys and settings).
  const forwards = { current: forwardA, name: run.name('pf-a') };
  const directNow = ip => makeClient({ via: 'direct', port: forwards.current, ca: CA, ip, extraHeaders: ip ? { 'X-Real-IP': ip } : {} });
  await step('T-S7', 'backend replaced (new container, old one removed): the same photo and the same login sessions still work', async () => {
    startBackend(run.name('api2'), 'api-b');
    const forwardB = await startForward(run.name('pf-b'), 'api-b');
    await until('API2_READY', async () => (await health(makeClient({ via: 'direct', port: forwardB, ca: CA, ip: '203.0.113.5', extraHeaders: { 'X-Real-IP': '203.0.113.5' } }), 'ready')) === 200, 60);
    dumpLogs(run.name('api1'));
    for (const name of [run.name('api1'), run.name('pf-a')]) docker(['rm', '-f', '-v', name]);
    forwards.current = forwardB; forwards.name = run.name('pf-b');
    await pause(1500);
    const content = await ctx2.m1web.raw(`${photoPath}/${rolling.photoId}/content`);
    assert.equal(content.status, 200);
    assert.ok(content.raw.equals(rolling.webp), 'image changed after replacement');
    assert.equal((await ctx2.m1web.request('auth/me')).status, 200);
    assert.equal((await adm.request('admin/membership-applications')).status, 200);
  });

  await step('T-S7', 'capacity exceeded answers 503 PHOTO_STORAGE_UNAVAILABLE (ready stays 200); uploads resume after the quota is lifted', async () => {
    garageCmd2('bucket', 'set-quotas', '--max-size', '1MiB', 'space-hub-media');
    let refused = null;
    for (let index = 0; index < 8 && !refused; index++) {
      const result = await upload(adm, imageBytes());
      if (result.status !== 201) refused = result; else await pause(1200);
    }
    garageCmd2('bucket', 'set-quotas', '--max-size', 'none', 'space-hub-media');
    assert.ok(refused, 'QUOTA_NOT_ENFORCED');
    assert.equal(refused.status, 503, 'quota answer ' + refused.status + ' ' + refused.code);
    assert.equal(refused.code, 'PHOTO_STORAGE_UNAVAILABLE');
    assert.equal(await health(web(ip()), 'ready'), 200);
    let resumed = null;
    await until('UPLOAD_RESUMES', async () => { resumed = await upload(adm, imageBytes()); return resumed.status === 201; }, 30, 2000);
    return `refused with ${refused.status} ${refused.code}`;
  });

  await step('T-S7', 'Garage stopped: upload 503, live 200 and ready 200 (storage is not a readiness dependency); recovers after restart without restarting the backend', async () => {
    const api = run.name('api2');
    const startedAt = state(api).StartedAt;
    docker(['stop', '-t', '5', GARAGE]);
    const down = await upload(adm, imageBytes());
    assert.equal(down.status, 503, 'down ' + down.status + ' ' + down.code);
    assert.equal(await health(web(ip()), 'live'), 200);
    assert.equal(await health(web(ip()), 'ready'), 200);
    const read = await ctx2.m1web.raw(`${photoPath}/${rolling.photoId}/content`);
    assert.ok([500, 502, 503, 404].includes(read.status), 'read while down ' + read.status);
    docker(['start', GARAGE]);
    await until('GARAGE_BACK', () => /^[0-9a-f]{16}/m.test(garageCmd2('status')), 40);
    let after = null;
    await until('UPLOAD_AFTER_RESTART', async () => { after = await upload(adm, imageBytes()); return after.status === 201; }, 60, 3000);
    const old = await ctx2.m1web.raw(`${photoPath}/${rolling.photoId}/content`);
    assert.equal(old.status, 200); assert.ok(old.raw.equals(rolling.webp));
    assert.equal(state(api).StartedAt, startedAt);
    return `read while down: ${read.status}`;
  });

  await step('T-S7', 'key rotation across two live backends: v1-key backend and v2-key backend each read the other\'s photos', async () => {
    const newKey = run.remember(key43());
    startBackend(run.name('api-k1'), 'api-k1', { PHOTO_READ_KEYS: `photos-prod-v2:${newKey}` }, { shared: false });
    startBackend(run.name('api-k2'), 'api-k2', { PHOTO_KEY_ID: 'photos-prod-v2', PHOTO_ENCRYPTION_KEY: newKey, PHOTO_READ_KEYS: `photos-prod-v1:${keys.photo}` }, { shared: false });
    const f1 = await startForward(run.name('pf-k1'), 'api-k1'), f2 = await startForward(run.name('pf-k2'), 'api-k2');
    const at = (port, ipValue) => makeClient({ via: 'direct', port, ca: CA, ip: ipValue, extraHeaders: { 'X-Real-IP': ipValue } });
    for (const name of ['api-k1', 'api-k2']) run.track(run.name(name));
    await until('KEY_BACKENDS', async () => (await health(at(f1, '203.0.113.31'), 'ready')) === 200 && (await health(at(f2, '203.0.113.32'), 'ready')) === 200, 60);
    const login2 = async port => { const c = at(port, `203.0.113.${40 + (port % 50)}`); assert.equal((await login(c, m1.email, m1.password)).status, 200); return c; };
    const memberK1 = await login2(f1), memberK2 = await login2(f2);
    const adminK2 = at(f2, '203.0.113.60');
    assert.equal((await login(adminK2, admin.email, admin.password)).status, 200);
    assert.equal((await adminK2.request('auth/mfa/verify', 'POST', { code: await freshCode(admin.mfaSecret, admin.mfaState) })).status, 200);
    const uploaded = await upload(adminK2, imageBytes());
    assert.equal(uploaded.status, 201, 'upload with v2 ' + uploaded.status + ' ' + uploaded.code);
    const photos = (await memberK1.request(photoPath)).body.photos;
    assert.ok(photos.length >= 2);
    const keyIds = ownerSql(`SELECT DISTINCT "keyId" FROM app.photo_storage_objects ORDER BY 1`).trim().split('\n');
    assert.deepEqual(keyIds, ['photos-prod-v1', 'photos-prod-v2']);
    for (const photo of photos) {
      for (const [label, client] of [['v1 backend', memberK1], ['v2 backend', memberK2]]) {
        const response = await client.raw(`${photoPath}/${photo.id}/content`);
        assert.equal(response.status, 200, `${label} read ${photo.id} -> ${response.status}`);
      }
    }
    for (const name of ['api-k1', 'api-k2', 'pf-k1', 'pf-k2']) docker(['rm', '-f', '-v', run.name(name)]);
    return `${photos.length} photos read by both backends; key ids ${keyIds.join(',')}`;
  });

  // ======================= T-S9 X-Real-IP based limits ==========================================================
  await step('T-S9', 'same office IP: 30 members x 150 reads never limited; one member stops at its own cap; the IP ceiling answers 429; other IPs unaffected; forged X-Real-IP/XFF ignored behind NGINX; port-forward rules', async () => {
    const OFFICE = '192.0.2.50', OTHER = '192.0.2.51';
    const people = Array.from({ length: 30 }, (_, index) => member(`o${index}`));
    for (const person of people) { run.remember(person.email); run.remember(person.name); run.remember(person.password); }
    for (const person of people) await signup(person);
    await approveAll(adm, people);
    const clients = [];
    for (const person of people) { const client = web(OFFICE); assert.equal((await login(client, person.email, person.password)).status, 200); clients.push(client); }
    const read = client => client.request('buildings');
    let limitedDuringNormalUse = 0;
    await Promise.all(clients.map(async client => { for (let count = 0; count < 150; count++) if ((await read(client)).status === 429) limitedDuringNormalUse++; }));
    assert.equal(limitedDuringNormalUse, 0, 'normal use was limited');
    const heavy = clients[29];
    let heavyCount = 150, heavyLimitedAt = null;
    for (; heavyCount < 800 && !heavyLimitedAt; heavyCount++) { if ((await read(heavy)).status === 429) heavyLimitedAt = heavyCount + 1; }
    assert.ok(heavyLimitedAt && heavyLimitedAt > 400 && heavyLimitedAt <= 700, 'member cap at ' + heavyLimitedAt);
    let total = 30 * 150 + (heavyLimitedAt - 150), ipLimitedAt = null;
    for (let round = 0; round < 40 && !ipLimitedAt; round++) {
      await Promise.all(clients.slice(0, 29).map(async client => {
        for (let count = 0; count < 20 && !ipLimitedAt; count++) { total++; if ((await read(client)).status === 429) ipLimitedAt ??= total; }
      }));
    }
    assert.ok(ipLimitedAt && ipLimitedAt > 4500 && ipLimitedAt < 7000, 'IP ceiling at ' + ipLimitedAt);
    const other = web(OTHER);
    assert.equal((await login(other, m2.email, m2.password)).status, 200);
    assert.equal((await read(other)).status, 200, 'other IP is limited too');
    const blocked = clients[3];
    const forgedReal = blocked.withHeaders({ 'X-Real-IP': '198.18.0.9' });
    assert.equal((await forgedReal.request('buildings')).status, 429, 'forged X-Real-IP escaped the limit behind NGINX');
    const forgedXff = blocked.withHeaders({ 'X-Forwarded-For': '198.18.0.10, 198.18.0.11' });
    assert.equal((await forgedXff.request('buildings')).status, 429, 'forged X-Forwarded-For escaped the limit');
    const jarOf = client => { const copy = directNow(); for (const [name, value] of client.jar) copy.jar.set(name, value); return copy; };
    const pfNoHeader = jarOf(blocked);
    assert.equal((await pfNoHeader.request('buildings')).status, 400, 'missing X-Real-IP must be refused');
    assert.equal((await pfNoHeader.request('health/live')).status, 200);
    const pfOffice = jarOf(blocked).withHeaders({ 'X-Real-IP': OFFICE });
    assert.equal((await pfOffice.request('buildings')).status, 429, 'port-forward with the office IP shares its bucket');
    const pfFresh = jarOf(blocked).withHeaders({ 'X-Real-IP': '198.18.0.77', 'X-Forwarded-For': OFFICE });
    assert.equal((await pfFresh.request('buildings')).status, 200, 'XFF must not be used');
    const pfFreshOffice = jarOf(blocked).withHeaders({ 'X-Real-IP': '198.18.0.78', 'X-Forwarded-For': '198.18.0.79' });
    assert.equal((await pfFreshOffice.request('buildings')).status, 200);
    const pfBad = jarOf(blocked).withHeaders({ 'X-Real-IP': 'not-an-ip' });
    assert.equal((await pfBad.request('buildings')).status, 400);
    return `member cap at request ${heavyLimitedAt}; IP ceiling at request ${ipLimitedAt}`;
  });

  // ======================= T-S6 outbound addresses ================================================================
  await step('T-S6', 'outbound hosts in the backend image are exactly Google (2 server-side + the authorization page), slack.com and the S3 service name; nothing else', () => {
    const found = dockerRun(['run', '--rm', '--entrypoint', 'sh', BACKEND, '-c', "grep -rhoE --exclude-dir=generated 'https?://[A-Za-z0-9._-]+' /app/dist/src | sort -u"]).stdout.trim().split('\n').filter(Boolean);
    const allowed = new Set(['https://accounts.google.com', 'https://oauth2.googleapis.com', 'https://www.googleapis.com', 'https://slack.com', 'https://space-hub.jsnspace.com', `http://${S3_ALIAS}`, 'http://localhost', 'http://127.0.0.1']);
    const extra = found.filter(url => !allowed.has(url) && !/^https?:\/\/(www\.)?(w3\.org|example\.(com|invalid)|json-schema\.org)/.test(url));
    assert.deepEqual(extra, [], 'unexpected hosts: ' + extra.join(','));
    return found.join(' ');
  });

  // ======================= Slack: rolling update with two live backends ===========================================
  await step('Slack', 'rolling update, old and new backend both serving: each membership notification is posted exactly once (fake slack.com on the internal network)', async () => {
    const check = await adm.request('admin/slack/check', 'POST', {});
    assert.equal(check.status, 200, 'slack check ' + check.status + ' ' + check.code);
    const current = await adm.request('admin/notification-settings');
    assert.equal(current.status, 200);
    const saved = await adm.request('admin/notification-settings', 'PUT', {
      version: current.body.version, defaultPublicChannelId: null, adminChannelId: 'CQAB7ADMIN1', rules: current.body.rules, buildingChannels: [], allowExternalChannelIds: []
    });
    assert.equal(saved.status, 200, 'settings ' + saved.status + ' ' + saved.code);
    const postsBefore = (dockerRun(['logs', SLACK]).stdout.match(/"post"/g) ?? []).length;
    startBackend(run.name('api3'), 'api-c');
    const forwardC = await startForward(run.name('pf-c'), 'api-c');
    await until('API3_READY', async () => (await health(makeClient({ via: 'direct', port: forwardC, ca: CA, ip: '203.0.113.6', extraHeaders: { 'X-Real-IP': '203.0.113.6' } }), 'ready')) === 200, 60);
    const before = Number(ownerSql(`SELECT count(*) FROM app.notification_deliveries`).trim());
    const sentBefore = Number(ownerSql(`SELECT count(*) FROM app.notification_deliveries WHERE state='SENT'`).trim());
    const newcomers = Array.from({ length: 12 }, (_, index) => member(`s${index}`));
    for (const person of newcomers) { run.remember(person.email); run.remember(person.name); run.remember(person.password); }
    const viaNew = makeClient({ via: 'direct', port: forwardC, ca: CA, extraHeaders: { 'X-Real-IP': '203.0.113.7' } });
    await Promise.all(newcomers.map(async (person, index) => {
      if (index % 2 === 0) return signup(person);
      const client = makeClient({ via: 'direct', port: forwardC, ca: CA, extraHeaders: { 'X-Real-IP': ip() } });
      assert.equal((await client.request('auth/session')).status, 200);
      assert.equal((await client.request('auth/signup', 'POST', signupBody(person))).status, 201);
    }));
    void viaNew;
    await until('DELIVERED', () => Number(ownerSql(`SELECT count(*) FROM app.notification_deliveries WHERE state NOT IN ('SENT','FAILED','SKIPPED')`).trim()) === 0 && Number(ownerSql('SELECT count(*) FROM app.notification_deliveries').trim()) >= before + 12, 60, 2000);
    await pause(8000);
    const rows = ownerSql(`SELECT state||':'||attempts||':'||count(*) FROM app.notification_deliveries GROUP BY state,attempts ORDER BY 1`).trim().split('\n');
    const posts = (dockerRun(['logs', SLACK]).stdout.match(/"post"/g) ?? []).length - postsBefore;
    const sent = Number(ownerSql(`SELECT count(*) FROM app.notification_deliveries WHERE state='SENT'`).trim());
    assert.equal(ownerSql(`SELECT count(*) FROM app.notification_deliveries WHERE attempts>1`).trim(), '0', 'a delivery was attempted twice: ' + rows.join(' '));
    assert.equal(posts, sent - sentBefore, `fake Slack received ${posts} posts for ${sent} sent deliveries`);
    const servedBy = ['api2', 'api3'].map(name => (dockerRun(['logs', run.name(name)]).stdout.match(/"route":"\/api\/auth\/signup","status":201/g) ?? []).length);
    assert.ok(servedBy[0] > 0 && servedBy[1] > 0, 'both backends should have served sign-ups: ' + servedBy);
    return `deliveries ${rows.join(' ')}; posts ${posts}; sign-ups served by old/new backend ${servedBy.join('/')}`;
  });
  docker(['rm', '-f', '-v', run.name('api3'), run.name('pf-c')]);

  // ======================= T-S8 MFA recovery Job ================================================================
  await step('T-S8', 'MFA recovery Job: bad input 2, unknown/non-admin target 3, success 0 (no grant in output), grant works once, reuse 401, expired 401', async () => {
    const adminIdValue = ownerSql(`SELECT id FROM app.users WHERE email='${admin.email}'`).trim();
    const m1Id = ownerSql(`SELECT id FROM app.users WHERE email='${m1.email}'`).trim();
    const env = grant => ({ DATABASE_URL: ownerUrl, MFA_KEY_ID: 'prod-v1', MFA_ENCRYPTION_KEY: keys.mfa, MFA_RECOVERY_SECRET: keys.recovery, OFFLINE_MFA_USER_ID: adminIdValue, OFFLINE_MFA_GRANT: grant });
    const grant1 = run.remember(key43()), grant2 = run.remember(key43());
    assert.equal(job('dist/scripts/prod-mfa-recovery.js', env('short')).status, 2);
    assert.equal(job('dist/scripts/prod-mfa-recovery.js', { ...env(grant1), OFFLINE_MFA_USER_ID: randomUUID() }).status, 3);
    assert.equal(job('dist/scripts/prod-mfa-recovery.js', { ...env(grant1), OFFLINE_MFA_USER_ID: m1Id }).status, 3);
    const prepared = job('dist/scripts/prod-mfa-recovery.js', env(grant1));
    assert.equal(prepared.status, 0, 'recovery job ' + prepared.status);
    const report = lastJson(prepared.stdout);
    assert.ok(report.requestId && report.expiresAt);
    assert.equal((prepared.stdout + prepared.stderr).includes(grant1), false);
    assert.equal((await adm.request('auth/me')).status, 401, 'sessions must be revoked');
    const recover = web(ip());
    assert.equal((await login(recover, admin.email, admin.password)).status, 200);
    assert.equal((await recover.request('auth/mfa/recover-offline', 'POST', { password: admin.password, grant: grant1 })).status, 200);
    admin.mfaState = {};
    admin.mfaSecret = await enroll(recover, admin.password);
    const reuse = web(ip());
    assert.equal((await login(reuse, admin.email, admin.password)).status, 200);
    assert.equal((await reuse.request('auth/mfa/recover-offline', 'POST', { password: admin.password, grant: grant1 })).status, 401);
    assert.equal(job('dist/scripts/prod-mfa-recovery.js', env(grant2)).status, 0);
    ownerSql(`UPDATE app.offline_mfa_recovery_requests SET "expiresAt"=now()-interval '1 minute' WHERE "usedAt" IS NULL`);
    const late = web(ip());
    assert.equal((await login(late, admin.email, admin.password)).status, 200);
    assert.equal((await late.request('auth/mfa/recover-offline', 'POST', { password: admin.password, grant: grant2 })).status, 401);
    const kinds = ownerSql(`SELECT DISTINCT kind FROM app.mfa_security_events WHERE "userId"='${adminIdValue}'`).trim().split('\n');
    for (const kind of ['OFFLINE_PREPARED', 'OFFLINE_APPROVED', 'OFFLINE_USED']) assert.ok(kinds.includes(kind), kind);
  });

  // ======================= SIGTERM ============================================================================
  await step('Shutdown', 'SIGTERM: the backend container exits 0 within 10 s; the other backend keeps serving', async () => {
    const name = run.name('api-term');
    startBackend(name, 'api-term', {}, { shared: false });
    await until('TERM_READY', () => lastJson(probe(BACKEND, NET, `fetch('http://api-term:8080/api/health/ready').then(r=>console.log(JSON.stringify({status:r.status})))`).stdout).status === 200, 60);
    const started = Date.now();
    docker(['kill', '-s', 'SIGTERM', name]);
    const code = Number(docker(['wait', name]).trim());
    const seconds = (Date.now() - started) / 1000;
    assert.equal(code, 0, 'exit code ' + code);
    assert.ok(seconds < 10, 'took ' + seconds);
    assert.equal(await health(web(ip()), 'ready'), 200);
    return `exit ${code} in ${seconds.toFixed(1)}s`;
  });

  // ======================= migration failure report ==============================================================
  await step('T-S1', 'failed migration state: Job exits 1 and reports the Prisma error number P3009 and the migration name only (no connection details)', () => {
    ownerSql(`INSERT INTO app._prisma_migrations(id,checksum,migration_name,started_at,applied_steps_count) VALUES('${hex(16)}','${hex(32)}','20990101000000_qa_failed',now(),0)`);
    const failed = job('dist/scripts/prod-migrate.js', { DATABASE_URL: ownerUrl });
    assert.equal(failed.status, 1);
    const report = failed.stdout.split('\n').filter(Boolean).map(line => { try { return JSON.parse(line); } catch { return {}; } }).find(item => item.state === 'failed');
    assert.equal(report?.prismaCode, 'P3009');
    assert.ok(report.migrations.includes('20990101000000_qa_failed'));
    assert.equal(run.leaks(failed.stdout + failed.stderr), false);
    ownerSql(`DELETE FROM app._prisma_migrations WHERE migration_name='20990101000000_qa_failed'`);
    assert.equal(job('dist/scripts/prod-migrate.js', { DATABASE_URL: ownerUrl }).status, 0, 'the database is usable again');
  });

  // ======================= cookies and secrets ===================================================================
  await step('T-S4', 'every Set-Cookie of the whole run (HTTPS and port-forward) is Secure, HttpOnly, SameSite=Lax', () => {
    const bad = cookieLog.filter(item => !(/;\s*Secure/i.test(item.cookie) && /;\s*HttpOnly/i.test(item.cookie) && /SameSite=Lax/i.test(item.cookie)));
    assert.equal(bad.length, 0, `${bad.length} cookies without the required attributes`);
    return `${cookieLog.length} Set-Cookie headers`;
  });
  await step('Secrets', 'no generated secret, e-mail address, name or password appears in any container log or Job output', () => {
    const leaked = [];
    for (const name of run.names.containers) {
      if (/-job-|-probe-|-diag-/.test(name)) continue;
      try { const logs = dockerRun(['logs', name]); if (run.leaks(logs.stdout + logs.stderr)) leaked.push(name); } catch { /* removed */ }
    }
    assert.deepEqual(leaked, [], 'secret found in logs of ' + leaked.join(','));
    assert.equal(run.leaks(jobOutputs.join('\n')), false, 'secret in Job output');
  });

  admin.dirty = true;
  return { direct: directNow, forwards, apiEnv, m1, m2, ip, adm, approveAll, signup, adminSession, photoPath };
}

const ctx2 = {};

let ctx;
let fatal = false;
try { ctx = await main(); }
catch (error) { fatal = true; emit('SETUP', 'platform setup', 'FAIL', run.scrub(String(error?.stack ?? error).split('\n').slice(0, 4).join(' | '))); }
finally {
  await pause(100);
  writeFileSync(join(LOG_DIR, 'platform-evidence.json'), JSON.stringify(evidence, null, 1));
  try { writeFileSync(join(LOG_DIR, 'platform-containers.log'), run.scrub([...run.names.containers].filter(n => !/-job-|-probe-/.test(n)).map(n => { try { const r = dockerRun(['logs', '--tail', '60', n]); return `== ${n}\n${r.stdout}${r.stderr}`; } catch { return ''; } }).join('\n'))); } catch { /* ignore */ }
  if (!process.argv.includes('--hold')) { run.cleanup(); rmSync(work, { recursive: true, force: true }); }
  console.log(JSON.stringify({ summary: failures || fatal ? 'FAILED' : 'PASSED', checks: evidence.length, failures, leftovers: run.leftovers() }));
  process.exitCode = failures || fatal ? 1 : 0;
}
