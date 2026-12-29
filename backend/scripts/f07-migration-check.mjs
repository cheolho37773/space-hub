import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { BACKEND, toolEnvironment } from './settings.mjs';
import { createTargetClient, assertDatabaseIdentity } from './bootstrap-settings.mjs';
const args = process.argv.slice(2).filter(arg => arg !== '--');
let client, step = 'target';
async function snapshot() {
  const result = {};
  for (const [key, table, order] of [
    ['users', 'users', 'id'],
    ['credentials', 'password_credentials', 'userId'],
    ['events', 'member_security_events', 'id'],
    ['bootstrap', 'bootstrap_state', 'id']
  ]) result[key] = (await client.query(`SELECT to_jsonb(t) AS value FROM app.${table} t ORDER BY "${order}"`)).rows;
  result.privileges = (await client.query("SELECT table_name,privilege_type FROM information_schema.role_table_grants WHERE grantee='space_hub_app' ORDER BY table_name,privilege_type")).rows;
  return JSON.stringify(result);
}
try {
  if (args.length !== 1 || !['test', 'dev'].includes(args[0])) throw new Error();
  const target = args[0];
  step = 'identity';
  client = createTargetClient('migrate', target);
  await client.connect();
  await assertDatabaseIdentity(client, target);
  const before = await snapshot();
  step = 'migration';
  const migration = spawnSync(
    process.execPath,
    ['scripts/db.mjs', 'deploy', target],
    {
      cwd: BACKEND,
      env: toolEnvironment(),
      encoding: 'utf8',
      timeout: 120000
    }
  );
  if (migration.status !== 0 || migration.error) {
    const code = ((migration.stdout ?? '') + (migration.stderr ?? '')).match(/\bP\d{4}\b/)?.[0];
    console.log(JSON.stringify({
      event: 'F07_MIGRATION_TOOL_FAILED',
      code: code ?? 'HIDDEN',
      values: 'hidden'
    }));
    throw new Error();
  }
  step = 'preservation';
  await assertDatabaseIdentity(client, target);
  assert.equal(await snapshot(), before);
  step = 'constraint';
  const constraint = (await client.query("SELECT convalidated,pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid='app.member_security_events'::regclass AND conname='member_security_event_reason'")).rows[0];
  assert.equal(constraint.convalidated, true);
  for (const literal of [
    'SIGNUP_PENDING_APPROVAL',
    'DIRECT_SIGNUP_LOCAL_V1',
    'OFFLINE_INITIAL_ADMIN',
    'MEMBER_CREATED',
    'BOOTSTRAP_COMPLETED',
    'PENDING',
    'ACTIVE'
  ]) assert.ok(constraint.definition.includes(literal));
  const cases = [
    ['MEMBER_CREATED', 'PENDING', 'SIGNUP_PENDING_APPROVAL', true],
    ['MEMBER_CREATED', 'PENDING', 'DIRECT_SIGNUP_LOCAL_V1', true],
    ['MEMBER_CREATED', 'ACTIVE', 'DIRECT_SIGNUP_LOCAL_V1', false],
    ['MEMBER_CREATED', 'PENDING', 'ARBITRARY_REASON', false],
    ['BOOTSTRAP_COMPLETED', 'ACTIVE', 'OFFLINE_INITIAL_ADMIN', true],
    ['BOOTSTRAP_COMPLETED', 'PENDING', 'OFFLINE_INITIAL_ADMIN', false],
    ['BOOTSTRAP_COMPLETED', 'ACTIVE', 'DIRECT_SIGNUP_LOCAL_V1', false]
  ];
  if (target === 'test') {
    await client.query('BEGIN');
    const id = randomUUID();
    await client.query('INSERT INTO app.users(id,email,name,"updatedAt") VALUES($1,$2,$3,now())', [id, `f07.constraint.${randomUUID()}@space-hub.invalid`, 'F07 uncommitted constraint probe']);
    for (const [kind, status, reason, expected] of cases) {
      await client.query('SAVEPOINT constraint_probe');
      let accepted = false;
      try {
        await client.query('INSERT INTO app.member_security_events(id,"userId",kind,"nextStatus","reasonCode") VALUES($1,$2,$3,$4,$5)', [randomUUID(), id, kind, status, reason]);
        accepted = true;
      } catch (error) {
        if (error.code !== '23514') throw error;
      }
      await client.query('ROLLBACK TO SAVEPOINT constraint_probe');
      assert.equal(accepted, expected);
    }
    await client.query('ROLLBACK');
  }
  assert.equal(await snapshot(), before);
  console.log(JSON.stringify({
    event: 'F07_MIGRATION_VERIFIED',
    target,
    timestamp: new Date().toISOString(),
    migration: true,
    existingDataPreserved: true,
    appPrivilegesPreserved: true,
    f01f02Preserved: true,
    constraintValidated: true,
    constraintCases: target === 'test' ? cases.length : 0,
    ...(target === 'test' ? { rollbackProbeClean: true } : { rollbackProbe: 'NOT_RUN_DEV' }),
    values: 'hidden'
  }));
} catch {
  if (client) await client.query('ROLLBACK').catch(() => { });
  console.log(JSON.stringify({
    event: 'F07_MIGRATION_FAILED',
    step,
    values: 'hidden'
  }));
  process.exitCode = 1;
}
finally {
  if (client) await client.end().catch(() => { });
}
