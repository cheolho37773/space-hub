import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { BACKEND, toolEnvironment, loadTargetEnv } from './settings.mjs';
import { createTargetClient, assertDatabaseIdentity } from './bootstrap-settings.mjs';
import { hashPassword } from '../dist/src/modules/auth/password.service.js';
import { AuthService } from '../dist/src/modules/auth/auth.service.js';
import { tokenHash } from '../dist/src/modules/auth/auth-security.js';
import { PrismaService } from '../dist/src/common/prisma/prisma.service.js';
import { readRuntimeConfig } from '../dist/src/common/config/runtime.js';

let client, app, prisma;
let step = 'arguments';
const owned = [];
const legacy = [];
async function snapshot() {
  const result = {};
  const tables = (await client.query("SELECT tablename FROM pg_tables WHERE schemaname='app' AND tablename NOT IN ('_prisma_migrations','account_events') ORDER BY tablename")).rows.map(row => row.tablename);
  for (const table of tables) {
    if (!/^[a-z_]+$/.test(table)) throw new Error();
    const projection = table === 'users' ? `to_jsonb(t)-'profileVersion'` : table === 'sessions' ? `to_jsonb(t)-'familyId'` : 'to_jsonb(t)';
    const column = table === 'users' ? 'id' : ['auth_browser_contexts', 'google_auth_flows', 'google_signup_proofs', 'login_method_flows', 'auth_throttles', 'foundation_probe', 'bootstrap_state'].includes(table) ? null : 'userId';
    result[table] = (await client.query(`SELECT ${projection} AS value FROM app.${table} t ${column ? `WHERE NOT("${column}"=ANY($1::uuid[]))` : ''} ORDER BY (${projection})::text`, column ? [owned] : [])).rows;
  }
  result.grants = (await client.query("SELECT table_name,privilege_type FROM information_schema.role_table_grants WHERE grantee='space_hub_app' AND table_name<>'account_events' ORDER BY table_name,privilege_type")).rows;
  result.checks = (await client.query("SELECT conrelid::regclass::text AS table_name,conname,pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE contype='c' AND connamespace='app'::regnamespace AND conrelid<>'app._prisma_migrations'::regclass ORDER BY table_name,conname")).rows.filter(row => !row.table_name.endsWith('.account_events') && row.conname !== 'users_profile_version_positive');
  return JSON.stringify(result);
}
async function cleanup() {
  if (!client || !owned.length) return;
  await client.query('BEGIN');
  try {
    await client.query('DELETE FROM app.sessions WHERE "userId"=ANY($1::uuid[])', [owned]);
    await client.query('DELETE FROM app.password_credentials WHERE "userId"=ANY($1::uuid[])', [owned]);
    await client.query('DELETE FROM app.users WHERE id=ANY($1::uuid[])', [owned]);
    await client.query('COMMIT');
  } catch {
    await client.query('ROLLBACK');
    throw new Error('Owned migration cleanup failed; values hidden');
  }
}
async function denied(sql, values, codes) {
  await app.query('SAVEPOINT f16');
  let blocked = false;
  try {
    await app.query(sql, values);
  } catch (error) {
    blocked = codes.includes(error.code);
  }
  await app.query('ROLLBACK TO SAVEPOINT f16');
  assert.equal(blocked, true);
}
try {
  const args = process.argv.slice(2);
  if (args.length !== 1 || !['test', 'dev'].includes(args[0])) throw new Error();
  const target = args[0];
  step = 'identity';
  client = createTargetClient('migrate', target);
  await client.connect();
  await assertDatabaseIdentity(client, target);
  if ((await client.query("SELECT to_regclass('app.account_events') IS NOT NULL AS ready")).rows[0].ready) throw new Error();
  const before = await snapshot();
  if (target === 'test') {
    step = 'legacy-owned-sessions';
    const id = randomUUID();
    const password = await hashPassword('Synthetic F16 migration password ' + randomBytes(16).toString('base64url'));
    await client.query('INSERT INTO app.users(id,email,name,status,role,"updatedAt") VALUES($1,$2,$3,\'ACTIVE\',\'MEMBER\',now())', [id, 'f16.' + randomUUID() + '@space-hub.invalid', 'F16 synthetic legacy']);
    owned.push(id);
    await client.query('INSERT INTO app.password_credentials("userId","passwordHash") VALUES($1,$2)', [id, password]);
    const now = new Date();
    for (let index = 0; index < 2; index++) {
      const session = { id: randomUUID(), token: randomBytes(32).toString('base64url') };
      legacy.push(session);
      await client.query('INSERT INTO app.sessions(id,"userId","tokenHash","authVersion","createdAt","lastSeenAt","idleExpiresAt","absoluteExpiresAt") VALUES($1,$2,$3,1,$4,$4,$5,$6)', [session.id, id, tokenHash(session.token), now, new Date(now.getTime() + 1800000), new Date(now.getTime() + 28800000)]);
    }
  }
  step = 'deploy';
  const tool = spawnSync(process.execPath, ['scripts/db.mjs', 'deploy', target], { cwd: BACKEND, env: toolEnvironment(), encoding: 'utf8', timeout: 120000 });
  if (tool.status !== 0 || tool.error) {
    console.log(JSON.stringify({
      event: 'F16_MIGRATION_TOOL_FAILED',
      code: ((tool.stdout ?? '') + (tool.stderr ?? '')).match(/\bP\d{4}\b/)?.[0] ?? 'HIDDEN'
    }));
    throw new Error();
  }
  step = 'preservation';
  await assertDatabaseIdentity(client, target);
  assert.equal(await snapshot(), before);
  assert.equal((await client.query('SELECT count(*)::int AS n FROM app.users WHERE "profileVersion"<>1')).rows[0].n, 0);
  assert.equal((await client.query('SELECT count(*)::int AS n FROM app.sessions WHERE "familyId"<>id')).rows[0].n, 0);
  assert.equal((await client.query('SELECT count(*)::int AS n FROM app.account_events')).rows[0].n, 0);
  app = createTargetClient('app', target);
  await app.connect();
  const flags = (await app.query(`SELECT
    has_table_privilege(current_user,'app.account_events','SELECT') AND has_table_privilege(current_user,'app.account_events','INSERT') AS event_read_append,
    NOT has_table_privilege(current_user,'app.account_events','UPDATE') AND NOT has_table_privilege(current_user,'app.account_events','DELETE') AS event_mutation_denied,
    NOT has_table_privilege(current_user,'app.provider_identities','UPDATE') AND NOT has_table_privilege(current_user,'app.bootstrap_state','SELECT') AND NOT has_schema_privilege(current_user,'app','CREATE') AS legacy_security_preserved`)).rows[0];
  assert.ok(Object.values(flags).every(value => value === true));
  let probe = 'NOT_RUN_DEV';
  if (target === 'test') {
    step = 'owned-constraints-rollback';
    assert.equal((await client.query('SELECT count(DISTINCT "familyId")::int AS n FROM app.sessions WHERE "userId"=$1', [owned[0]])).rows[0].n, 2);
    await app.query('BEGIN');
    await app.query('UPDATE app.users SET name=$1 WHERE id=$2', ['F16 synthetic changed', owned[0]]);
    const version = async () => (await app.query('SELECT "profileVersion","authVersion","statusVersion" FROM app.users WHERE id=$1', [owned[0]])).rows[0];
    assert.deepEqual(await version(), { profileVersion: 2, authVersion: 1, statusVersion: 1 });
    await app.query('UPDATE app.users SET name=name WHERE id=$1', [owned[0]]);
    assert.deepEqual(await version(), { profileVersion: 2, authVersion: 1, statusVersion: 1 });
    await denied('UPDATE app.users SET "profileVersion"=3 WHERE id=$1', [owned[0]], ['P0001']);
    await denied('UPDATE app.sessions SET "familyId"=$1 WHERE id=$2', [randomUUID(), legacy[0].id], ['P0001']);
    const event = randomUUID();
    await app.query('INSERT INTO app.account_events(id,"userId",operation,fields) VALUES($1,$2,\'PROFILE_UPDATED\',ARRAY[\'name\'])', [event, owned[0]]);
    await denied('UPDATE app.account_events SET fields=ARRAY[\'department\'] WHERE id=$1', [event], ['42501']);
    await denied('DELETE FROM app.account_events WHERE id=$1', [event], ['42501']);
    await denied('INSERT INTO app.account_events(id,"userId",operation,fields) VALUES($1,$2,\'PROFILE_UPDATED\',ARRAY[\'raw synthetic value\'])', [randomUUID(), owned[0]], ['23514']);
    await app.query('ROLLBACK');
    step = 'legacy-session-actual-actor';
    const config = readRuntimeConfig(loadTargetEnv('app', 'test'));
    prisma = new PrismaService(config);
    const auth = new AuthService(prisma, {
      target: 'test',
      secret: randomBytes(32).toString('base64url'),
      origin: 'http://127.0.0.1:5174',
      secure: false
    }, config);
    for (const session of legacy) {
      const actor = await prisma.$transaction(tx => auth.actorInTransaction(tx, tokenHash(session.token), 'SESSION_READ'));
      assert.equal(actor.familyId, session.id);
    }
    probe = 'PASS_TEST_OWNED_ROLLBACK_AND_LEGACY_AUTH';
  }
  await cleanup();
  assert.equal(await snapshot(), before);
  console.log(JSON.stringify({
    event: 'F16_MIGRATION_VERIFIED',
    target,
    timestamp: new Date().toISOString(),
    existingDataVersionsCredentialsIdentityMfaSessionsReviewsGrantsChecksPreserved: true,
    f01f02BootstrapPreserved: true,
    profileDefaultOne: true,
    existingFamiliesEqualOwnRowIdsWithoutMerge: true,
    syntheticAccountEvents: 0,
    runtimeFlags: flags,
    probe,
    values: 'hidden'
  }));
} catch {
  if (app) await app.query('ROLLBACK').catch(() => { });
  console.log(JSON.stringify({ event: 'F16_MIGRATION_FAILED', step, values: 'hidden' }));
  try {
    await cleanup();
  } catch {
    console.error('F16 owned cleanup failed; values hidden');
  }
  process.exitCode = 1;
} finally {
  if (prisma) await prisma.$disconnect().catch(() => { });
  if (app) await app.end().catch(() => { });
  if (client) await client.end().catch(() => { });
}
