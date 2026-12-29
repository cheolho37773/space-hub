import { existsSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { randomBytes, randomUUID } from 'node:crypto';
import { JobExit, ownerDatabaseConfig, runJob, describeFailure } from '../dist/src/jobs/job-runtime.js';
import { backendRoot, migrationEnvironment, runMigrate } from '../dist/src/jobs/migrate-job.js';
import { reissueWithinTransaction, runBootstrap } from '../dist/src/jobs/bootstrap-job.js';
import { recoveryInput, recoverWithinTransaction } from '../dist/src/jobs/mfa-recovery-job.js';
import { MfaCrypto } from '../dist/src/modules/auth/mfa-crypto.js';
import { RetentionCleanupService, RETENTION_BATCH } from '../dist/src/modules/maintenance/retention-cleanup.service.js';
import { PrismaService } from '../dist/src/common/prisma/prisma.service.js';

const key = () => randomBytes(32).toString('base64url');
const url = (user = 'space_hub_owner', extra = '') => `postgresql://${user}:SYNTHETIC-pw-1@space-hub-postgres:5432/space_hub?schema=app${extra}`;
const rejects = (work, exitCode, code) => assert.rejects(Promise.resolve().then(work), error => error instanceof JobExit && error.exitCode === exitCode && (!code || error.code === code));

test('B7c owner URL must match the platform values exactly', () => {
  assert.equal(ownerDatabaseConfig({ DATABASE_URL: url() }).user, 'space_hub_owner');
  assert.equal(ownerDatabaseConfig({ DATABASE_URL: url().replace('postgresql:', 'postgres:') }).database, 'space_hub');
  for (const bad of [url('space_hub_app'), url().replace('space-hub-postgres', '127.0.0.1'), url().replace(':5432', ':5433'),
    url().replace('/space_hub', '/other'), url('space_hub_owner', '&x=1'), url().replace('schema=app', 'schema=public'), url().replace('SYNTHETIC-pw-1', 'bad%zz'), url('bad%zz'), '', 'not a url']) {
    assert.throws(() => ownerDatabaseConfig({ DATABASE_URL: bad }), error => error instanceof JobExit && error.exitCode === 2);
  }
});

test('B7c runJob: exit codes, JSON-only output, connection failures', async () => {
  const lines = [];
  const options = { report: line => lines.push(line), signals: false };
  assert.equal(await runJob('T', async () => ({ code: 'OK', n: 1 }), options), 0);
  assert.equal(await runJob('T', async () => { throw new JobExit(3, 'REFUSED'); }, options), 3);
  assert.equal(await runJob('T', async () => { throw new JobExit(2, 'BAD'); }, options), 2);
  assert.equal(await runJob('T', async () => { throw Object.assign(new Error('secret-host'), { code: 'ECONNREFUSED' }); }, options), 1);
  assert.equal(await runJob('T', async () => { throw new Error('SECRET-VALUE'); }, options), 1);
  assert.deepEqual(describeFailure(Object.assign(new Error('x'), { code: '57P01' })), { exitCode: 1, code: 'DATABASE_UNAVAILABLE' });
  assert.equal(lines.some(line => /secret|SECRET/.test(line)), false);
  assert.ok(lines.every(line => JSON.parse(line).event === 'T'));
});

test('B7c migrate: environment is /tmp-only, URL is checked first, only migrate deploy runs', async () => {
  const env = { PATH: '/bin', DATABASE_URL: url(), AWS_SECRET: 'must-not-pass', MIGRATION_DATABASE_URL: 'x' };
  const child = migrationEnvironment(env);
  assert.equal(child.NODE_ENV, 'production');
  assert.equal(child.HOME, '/tmp');
  assert.equal(child.MIGRATION_DATABASE_URL, undefined);
  assert.equal(child.AWS_SECRET, undefined);
  assert.ok(Object.entries(child).filter(([name]) => name.includes('DIR') || name.includes('HOME') || name.startsWith('XDG')).every(([, value]) => value.startsWith('/tmp')));
  const spawned = [];
  const fake = (output, status, errors = '') => (command, args, options) => {
    spawned.push({ args, options });
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    setImmediate(() => { child.stdout.emit('data', Buffer.from(output)); if (errors) child.stderr.emit('data', Buffer.from(errors)); child.emit('close', status); });
    return child;
  };
  const quiet = console.log;
  const lines = [];
  console.log = line => { lines.push(String(line)); };
  try {
    const done = await runMigrate(env, {}, { spawn: fake('Applying migration `20261228030000_b7_production_readiness`\n', 0), root: '/tmp', cli: '/x/prisma' });
    assert.deepEqual([done.code, done.applied], ['MIGRATED', 1]);
    assert.equal((await runMigrate(env, {}, { spawn: fake('No pending migrations to apply.\n', 0), root: '/tmp', cli: '/x/prisma' })).code, 'NO_CHANGE');
    await rejects(() => runMigrate(env, {}, { spawn: fake('Error: postgresql://x:y@h/db\n', 1), root: '/tmp', cli: '/x/prisma' }), 1, 'MIGRATE_FAILED');
    // The administrator needs the Prisma error number and migration name, never the message or connection details.
    await rejects(() => runMigrate(env, {}, { spawn: fake('', 1, 'Error: \u001b[31mP3009\u001b[39m\nThe `20261228030000_b7_production_readiness` migration failed postgresql://owner:hidden-pw@h/db'), root: '/tmp', cli: '/x/prisma' }), 1, 'MIGRATE_FAILED');
    assert.deepEqual(JSON.parse(lines.at(-1)), { step: 'migrate-deploy', state: 'failed', prismaCode: 'P3009', migrations: ['20261228030000_b7_production_readiness'] });
    assert.ok(!lines.join('').includes('hidden-pw'));
    const before = spawned.length;
    await rejects(() => runMigrate({ DATABASE_URL: url('space_hub_app') }, {}, { spawn: fake('', 0), root: '/tmp', cli: '/x/prisma' }), 2);
    assert.equal(spawned.length, before);
  } finally { console.log = quiet; }
  assert.ok(spawned.every(call => call.args.slice(-2).join(' ') === 'migrate deploy'));
});

test('B7c bootstrap input errors exit 2 before any database access', async () => {
  const future = new Date(Date.now() + 1_800_000).toISOString();
  const good = { DATABASE_URL: url('space_hub_app'), BOOTSTRAP_EMAIL: 'owner@example.com', BOOTSTRAP_NAME: 'Owner', BOOTSTRAP_PASSWORD: key(), BOOTSTRAP_EXPIRES_AT: future };
  // The (invalid) URL is only reached after input validation, so every failure below proves the order.
  for (const [patch, code] of [
    [{ BOOTSTRAP_PASSWORD: 'short' }, 'INPUT_INVALID'],
    [{ BOOTSTRAP_EXPIRES_AT: new Date(Date.now() - 1000).toISOString() }, 'BOOTSTRAP_EXPIRED'],
    [{ BOOTSTRAP_EXPIRES_AT: new Date(Date.now() + 7_200_000).toISOString() }, 'INPUT_INVALID'],
    [{ BOOTSTRAP_EXPIRES_AT: 'tomorrow' }, 'INPUT_INVALID'],
    [{ BOOTSTRAP_EMAIL: 'not-an-email' }, 'INPUT_INVALID'],
    [{ BOOTSTRAP_REISSUE: 'yes' }, 'INPUT_INVALID']
  ]) await rejects(() => runBootstrap({ ...good, ...patch }, {}), 2, code);
  await rejects(() => runBootstrap(good, {}), 2, 'DATABASE_URL_INVALID');
});

function script(rules) {
  const log = [];
  return {
    log,
    query: async (sql, params = []) => {
      const text = sql.replace(/\s+/g, ' ');
      log.push(text);
      for (const [pattern, rows] of rules) if (text.includes(pattern)) return { rows: typeof rows === 'function' ? rows(params) : rows, rowCount: (typeof rows === 'function' ? rows(params) : rows).length };
      return { rows: [], rowCount: 0 };
    }
  };
}
const ADMIN = 'aaaaaaaa-0000-4000-8000-000000000001';
const reissueRules = (over = {}) => [
  ['FROM app.bootstrap_state', over.state ?? [{ initialUserId: ADMIN }]],
  ['SELECT id,status,role FROM app.users', over.user ?? [{ id: ADMIN, status: 'ACTIVE', role: 'SUPER_ADMIN' }]],
  ["role='SUPER_ADMIN' AND status='ACTIVE'", over.admins ?? [{ id: ADMIN }]],
  ['FROM app.mfa_factors', over.factor ?? []],
  ['FROM app.mfa_security_events', over.events ?? []],
  ['FROM app.password_credentials', over.credential ?? [{ one: 1 }]]
];

test('B7c reissue: allowed only for the sole admin who has never enrolled MFA', async () => {
  const expires = Date.now() + 600_000;
  const ok = script(reissueRules());
  await reissueWithinTransaction(ok, 'hash', expires);
  assert.ok(ok.log.some(sql => sql.startsWith('UPDATE app.password_credentials SET') && sql.includes('"bootstrapTemporary"=true')));
  assert.ok(ok.log.some(sql => sql.startsWith('UPDATE app.sessions SET "revokedAt"')));
  assert.ok(ok.log.some(sql => sql.startsWith('INSERT INTO app.member_security_events')));
  for (const over of [{ state: [{ initialUserId: null }] }, { state: [] }, { user: [{ id: ADMIN, status: 'SUSPENDED', role: 'SUPER_ADMIN' }] },
    { admins: [{ id: ADMIN }, { id: randomUUID() }] }, { admins: [{ id: randomUUID() }] }, { factor: [{ one: 1 }] }, { events: [{ one: 1 }] }, { credential: [] }]) {
    const denied = script(reissueRules(over));
    await rejects(() => reissueWithinTransaction(denied, 'hash', expires), 3);
    assert.equal(denied.log.some(sql => sql.startsWith('UPDATE app.password_credentials')), false);
  }
  await rejects(() => reissueWithinTransaction(script(reissueRules()), 'hash', Date.now() - 1), 2);
});

test('B7c MFA recovery input and single-transaction effects', async () => {
  const env = { OFFLINE_MFA_USER_ID: ADMIN, OFFLINE_MFA_GRANT: key(), MFA_KEY_ID: 'prod-v1', MFA_ENCRYPTION_KEY: key(), MFA_RECOVERY_SECRET: key() };
  const input = recoveryInput(env);
  assert.equal(input.mfa.target, 'prod');
  for (const patch of [{ OFFLINE_MFA_USER_ID: 'x' }, { OFFLINE_MFA_GRANT: 'x' }, { MFA_KEY_ID: 'dev-v1' }, { MFA_RECOVERY_SECRET: env.MFA_ENCRYPTION_KEY }, { OFFLINE_MFA_GRANT: env.MFA_ENCRYPTION_KEY }, { MFA_ENCRYPTION_KEY: undefined }]) {
    assert.throws(() => recoveryInput({ ...env, ...patch }), error => error instanceof JobExit && error.exitCode === 2);
  }
  const crypto = new MfaCrypto(input.mfa);
  const rules = over => [
    ['SELECT id,status,role,"authVersion" FROM app.users', over.user ?? [{ id: ADMIN, status: 'ACTIVE', role: 'SUPER_ADMIN', authVersion: 4 }]],
    ['FROM app.mfa_factors', over.factor ?? [{ factorVersion: randomUUID() }]]
  ];
  const ok = script(rules({}));
  const done = await recoverWithinTransaction(ok, ADMIN, input.grant, crypto);
  assert.ok(done.requestId && done.expiresAt > new Date());
  const insert = ok.log.find(sql => sql.startsWith('INSERT INTO app.offline_mfa_recovery_requests'));
  assert.ok(insert.includes("'prod'"));
  assert.ok(ok.log.some(sql => sql.startsWith('UPDATE app.sessions SET "revokedAt"')));
  assert.equal(ok.log.filter(sql => sql.startsWith('INSERT INTO app.mfa_security_events')).length, 2);
  await rejects(() => recoverWithinTransaction(script(rules({ user: [] })), ADMIN, input.grant, crypto), 3, 'TARGET_NOT_ELIGIBLE');
  await rejects(() => recoverWithinTransaction(script(rules({ user: [{ id: ADMIN, status: 'ACTIVE', role: 'MEMBER', authVersion: 1 }] })), ADMIN, input.grant, crypto), 3);
  await rejects(() => recoverWithinTransaction(script(rules({ factor: [] })), ADMIN, input.grant, crypto), 3, 'MFA_NOT_ENROLLED');
});

test('B7c retention cleanup: batches of 500, keeps referenced sessions, off by default', async () => {
  const statements = [];
  const db = { $executeRaw: async (strings, ...values) => { statements.push({ sql: strings.join('?'), values }); return 2; } };
  const service = new RetentionCleanupService(db, true);
  const lines = [];
  const original = console.log;
  console.log = line => lines.push(line);
  try {
    assert.deepEqual(await service.runOnce(), { sessions: 2, throttles: 2, slackChallenges: 2 });
  } finally { console.log = original; }
  assert.equal(statements.length, 3);
  assert.ok(statements.every(item => item.values.includes(RETENTION_BATCH) && item.sql.includes("interval '24 hours'") && item.sql.includes('SKIP LOCKED')));
  assert.ok(statements[0].sql.includes('reservation_requests'));
  assert.ok(statements[1].sql.includes('app.auth_throttles') && statements[2].sql.includes('app.slack_link_challenges'));
  const off = new RetentionCleanupService(db, false);
  off.onModuleInit();
  assert.equal(off.timer, undefined);
  const on = new RetentionCleanupService(db, true);
  on.onModuleInit();
  assert.ok(on.timer && on.first);
  await on.onApplicationShutdown();
});

test('B7c readiness: prod looks at F02-PROD, dev and test keep F02', async () => {
  const asked = [];
  const make = (target, marker, found) => Object.assign(Object.create(PrismaService.prototype), {
    config: { target, marker },
    foundationProbe: { findUnique: async ({ where }) => { asked.push(where.id); return found; } }
  });
  assert.equal(await make('prod', 'F02-prod', { marker: 'F02-prod' }).isReady(), true);
  assert.equal(await make('prod', 'F02-prod', { marker: 'F02-dev' }).isReady(), false);
  assert.equal(await make('dev', 'F02-dev', { marker: 'F02-dev' }).isReady(), true);
  assert.equal(await make('test', 'F02-test', null).isReady(), false);
  assert.deepEqual(asked, ['F02-PROD', 'F02-PROD', 'F02', 'F02']);
});

test('B7c migration job root holds the files prisma migrate deploy needs', () => {
  for (const file of ['package.json', 'prisma.config.ts', 'prisma/schema.prisma', 'prisma/migrations/20261228030000_b7_production_readiness/migration.sql']) {
    assert.ok(existsSync(join(backendRoot(), file)), file);
  }
});
