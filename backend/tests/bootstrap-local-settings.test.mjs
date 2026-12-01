import assert from 'node:assert/strict';
import { test } from 'node:test';
import { databaseUrl, validateTargetEnv } from '../scripts/settings.mjs';
import { IMAGE } from '../scripts/local-db.mjs';
import {
  LocalBootstrapError,
  readLocalBootstrapInput,
  validateLocalMigrationSettings,
  loadLocalMigrationSettings,
  validateLocalDockerSnapshot,
  assertLocalBootstrapReady
} from '../scripts/bootstrap-local-settings.mjs';
import { runBootstrapCli } from '../scripts/bootstrap-admin.mjs';
import { BootstrapError } from '../dist/src/modules/bootstrap/bootstrap.js';

const SECRET = 'SYNTHETIC_SECRET_MUST_NOT_BE_LOGGED';
const password = 'synthetic-password-for-settings-only';
const migration = {
  MIGRATION_DATABASE_URL: databaseUrl('dev', 'space_hub_migrator', password)
};
const now = Date.parse('2030-01-01T00:00:00.000Z');
const bootstrapInput = {
  BOOTSTRAP_TARGET: 'dev',
  BOOTSTRAP_EMAIL: 'initial-admin.dev@space-hub.invalid',
  BOOTSTRAP_NAME: 'Space Hub dev initial operator',
  BOOTSTRAP_PASSWORD: Buffer.alloc(32, 7).toString('base64url'),
  BOOTSTRAP_CREATED_AT: new Date(now).toISOString(),
  BOOTSTRAP_EXPIRES_AT: new Date(now + 3600000).toISOString()
};
const file = {
  isFile: () => true,
  isSymbolicLink: () => false,
  mode: 0o600,
  size: 512
};

function isSafeError(phase, code) {
  return error => error instanceof LocalBootstrapError
    && error.phase === phase
    && error.code === code
    && !error.message.includes(SECRET);
}

function snapshot() {
  return {
    project: 'space-hub-local',
    containers: [{
      state: 'running',
      health: 'healthy',
      image: IMAGE,
      ports: { '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: '15432' }] },
      volumes: ['space-hub-local_postgres-data'],
      networks: ['space-hub-local_default']
    }]
  };
}

function fixture(overrides = {}) {
  const state = {
    identity: { db: 'space_hub_dev', role: 'space_hub_migrator', session_role: 'space_hub_migrator', version: '180007', port: 5432 },
    schema: {
      owner: 'space_hub_migrator',
      rolsuper: false,
      rolcreatedb: false,
      rolcreaterole: false,
      rolreplication: false,
      rolbypassrls: false,
      rolinherit: false,
      rolcanlogin: true,
      usable: true,
      can_create: true
    },
    tables: { count: 6, owned: true, usable: true },
    runtime: { cannot_create: true, cannot_read_history: true },
    history: { f05_count: 1, failed_count: 0 },
    probe: { rowCount: 1, rows: [{ marker: 'F02-dev' }] },
    bootstrap: { rowCount: 1, rows: [{ initialized: false, linked: false }] },
    members: { count: 0 },
    adminIdentity: { db: 'space_hub_dev', version: '180007', port: 5432 },
    legacyPresent: false,
    legacyProbe: { rowCount: 1, rows: [{ value: 'space-hub-local' }] },
    failSql: null,
    ...overrides
  };
  const queries = [];
  const calls = { bootstrap: 0, connect: 0, end: 0, adminConnect: 0, adminEnd: 0 };
  const result = row => ({ rowCount: 1, rows: [row] });
  const client = {
    connect: async () => { calls.connect++; },
    end: async () => { calls.end++; },
    query: async sql => {
      queries.push({ connection: 'migrator', sql });
      if (state.failSql && sql.includes(state.failSql)) throw new Error(SECRET);
      if (sql === 'BEGIN READ ONLY' || sql === 'ROLLBACK') return { rows: [] };
      if (sql.includes('session_user')) return result(state.identity);
      if (sql.includes('FROM pg_namespace n JOIN pg_roles')) return result(state.schema);
      if (sql.includes('FROM pg_class c')) return result(state.tables);
      if (sql.includes('cannot_read_history')) return result(state.runtime);
      if (sql.includes('FROM app._prisma_migrations')) return result(state.history);
      if (sql.includes('FROM app.foundation_probe')) return state.probe;
      if (sql.includes('FROM app.bootstrap_state')) return state.bootstrap;
      if (sql.includes('FROM app.users')) return result(state.members);
      throw new Error('Unexpected fake migrator query');
    }
  };
  const admin = {
    connect: async () => { calls.adminConnect++; },
    end: async () => { calls.adminEnd++; },
    query: async sql => {
      queries.push({ connection: 'administrator', sql });
      if (sql === 'BEGIN READ ONLY' || sql === 'ROLLBACK') return { rows: [] };
      if (sql.includes('current_database()')) return result(state.adminIdentity);
      if (sql.includes('to_regclass')) return result({ present: state.legacyPresent });
      if (sql.includes('FROM public.f01_probe')) return state.legacyProbe;
      throw new Error('Unexpected fake administrator query');
    }
  };
  const ready = () => assertLocalBootstrapReady(client, {
    readSnapshot: () => snapshot(),
    createAdministrator: () => admin
  });
  return { client, admin, calls, queries, ready, state };
}

test('bootstrap dev accepts no shadow or a validated optional shadow; shared migration protection stays strict', () => {
  assert.equal(validateLocalMigrationSettings(migration, {}).MIGRATION_DATABASE_URL, migration.MIGRATION_DATABASE_URL);
  const withShadow = {
    ...migration,
    SHADOW_DATABASE_URL: databaseUrl('dev', 'space_hub_migrator', password, true)
  };
  assert.equal(validateLocalMigrationSettings(withShadow, {}).SHADOW_DATABASE_URL, withShadow.SHADOW_DATABASE_URL);
  assert.throws(() => validateTargetEnv('migrate', 'dev', migration, {}), /Missing setting: SHADOW_DATABASE_URL/);
  assert.equal(loadLocalMigrationSettings({ readEnv: () => migration, inherited: {} }).MIGRATION_DATABASE_URL, migration.MIGRATION_DATABASE_URL);
});

test('bootstrap migration settings reject other targets/roles/schema, unknown keys and inherited conflicts', () => {
  const bad = [
    {},
    { MIGRATION_DATABASE_URL: '' },
    { MIGRATION_DATABASE_URL: migration.MIGRATION_DATABASE_URL.replace('127.0.0.1', 'localhost') },
    { MIGRATION_DATABASE_URL: migration.MIGRATION_DATABASE_URL.replace('15432', '15433') },
    { MIGRATION_DATABASE_URL: migration.MIGRATION_DATABASE_URL.replace('space_hub_dev', 'space_hub_test') },
    { MIGRATION_DATABASE_URL: migration.MIGRATION_DATABASE_URL.replace('space_hub_migrator', 'space_hub_app') },
    { MIGRATION_DATABASE_URL: migration.MIGRATION_DATABASE_URL.replace('schema=app', 'schema=public') },
    { MIGRATION_DATABASE_URL: migration.MIGRATION_DATABASE_URL.replace(password, 'REPLACE_SECRET') },
    { ...migration, SHADOW_DATABASE_URL: '' },
    { ...migration, SHADOW_DATABASE_URL: migration.MIGRATION_DATABASE_URL },
    { ...migration, EXTRA: SECRET }
  ];
  for (const values of bad) {
    assert.throws(() => validateLocalMigrationSettings(values, {}), isSafeError('migration-environment', 'BOOTSTRAP_MIGRATION_ENV_INVALID'));
  }
  for (const inherited of [{ MIGRATION_DATABASE_URL: SECRET }, { SHADOW_DATABASE_URL: SECRET }]) {
    assert.throws(() => validateLocalMigrationSettings(migration, inherited), isSafeError('migration-environment', 'BOOTSTRAP_MIGRATION_ENV_INVALID'));
  }
  assert.equal(validateLocalMigrationSettings(migration, migration).MIGRATION_DATABASE_URL, migration.MIGRATION_DATABASE_URL);
});

test('bootstrap input keeps private-file, exact input, inherited and expiration safeguards without creating files', () => {
  const options = { stat: () => file, readEnv: () => bootstrapInput, inherited: {}, now };
  assert.equal(readLocalBootstrapInput(options).expiresAt, now + 3600000);
  for (const stat of [
    () => ({ ...file, mode: 0o644 }),
    () => ({ ...file, isSymbolicLink: () => true }),
    () => ({ ...file, isFile: () => false })
  ]) {
    assert.throws(() => readLocalBootstrapInput({ ...options, stat }), isSafeError('input', 'BOOTSTRAP_INPUT_FILE_INVALID'));
  }
  assert.throws(() => readLocalBootstrapInput({ ...options, stat: () => ({ ...file, size: 4097 }) }), isSafeError('input', 'BOOTSTRAP_INPUT_INVALID'));
  assert.throws(() => readLocalBootstrapInput({ ...options, stat: () => { throw Object.assign(new Error(SECRET), { code: 'ENOENT' }); } }), isSafeError('input', 'BOOTSTRAP_INPUT_MISSING'));
  assert.throws(() => readLocalBootstrapInput({ ...options, now: now + 3600000 }), isSafeError('input', 'BOOTSTRAP_INPUT_EXPIRED'));
  assert.throws(() => readLocalBootstrapInput({ ...options, inherited: { BOOTSTRAP_PASSWORD: bootstrapInput.BOOTSTRAP_PASSWORD } }), isSafeError('input', 'BOOTSTRAP_INPUT_INVALID'));
  assert.throws(() => readLocalBootstrapInput({ ...options, readEnv: () => ({ ...bootstrapInput, BOOTSTRAP_TARGET: 'test' }) }), isSafeError('input', 'BOOTSTRAP_INPUT_INVALID'));
});

test('migration file errors preserve safe missing/private-file phases', () => {
  for (const [code, expected] of [['ENOENT', 'BOOTSTRAP_MIGRATION_ENV_MISSING'], ['EACCES', 'BOOTSTRAP_MIGRATION_ENV_FILE_INVALID']]) {
    assert.throws(() => loadLocalMigrationSettings({ readEnv: () => { throw Object.assign(new Error(SECRET), { code }); } }), isSafeError('migration-environment', expected));
  }
});

test('Docker readiness rejects unknown ownership, duplicate containers, non-loopback bindings and stale resources', () => {
  validateLocalDockerSnapshot(snapshot());
  const changes = [
    value => { value.project = 'unrelated-project'; },
    value => { value.containers.push(value.containers[0]); },
    value => { value.containers[0].health = 'unhealthy'; },
    value => { value.containers[0].state = 'exited'; },
    value => { value.containers[0].image = 'postgres:latest'; },
    value => { value.containers[0].ports['5432/tcp'][0].HostIp = '0.0.0.0'; },
    value => { value.containers[0].ports['5432/tcp'][0].HostPort = '15433'; },
    value => { value.containers[0].volumes = []; },
    value => { value.containers[0].networks = []; }
  ];
  for (const change of changes) {
    const value = snapshot();
    change(value);
    assert.throws(() => validateLocalDockerSnapshot(value), isSafeError('docker-ownership', 'BOOTSTRAP_DOCKER_OWNERSHIP_FAILED'));
  }
});

test('F01 absence uses strict schema/history/F02 gates and both connections enforce read-only rollback', async () => {
  const f = fixture();
  assert.deepEqual(await f.ready(), { ready: true });
  assert.equal(f.queries.some(query => /^(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|TRUNCATE|GRANT|REVOKE|LOCK)\b/.test(query.sql)), false);
  assert.equal(f.queries.some(query => query.sql.includes('FROM public.f01_probe')), false);
  for (const connection of ['migrator', 'administrator']) {
    const queries = f.queries.filter(query => query.connection === connection);
    assert.equal(queries[0].sql, 'BEGIN READ ONLY');
    assert.equal(queries.at(-1).sql, 'ROLLBACK');
  }
  assert.equal(f.calls.adminConnect, 1);
  assert.equal(f.calls.adminEnd, 1);
});

test('present F01 marker must match, and missing/mismatched F02 never triggers seed or fallback', async () => {
  await fixture({ legacyPresent: true }).ready();
  await assert.rejects(fixture({ legacyPresent: true, legacyProbe: { rowCount: 1, rows: [{ value: 'wrong-project' }] } }).ready(), isSafeError('legacy-marker', 'BOOTSTRAP_F01_MARKER_INVALID'));
  for (const probe of [{ rowCount: 0, rows: [] }, { rowCount: 1, rows: [{ marker: 'F02-test' }] }]) {
    const f = fixture({ probe });
    await assert.rejects(f.ready(), isSafeError('foundation-marker', 'BOOTSTRAP_F02_MARKER_INVALID'));
    assert.equal(f.calls.adminConnect, 0);
    assert.equal(f.queries.at(-1).sql, 'ROLLBACK');
  }
});

test('wrong connected DB/role/version/port and assumed session roles are rejected before schema checks', async () => {
  for (const mutation of [
    { db: 'space_hub_test' },
    { role: 'space_hub_app' },
    { session_role: 'superuser' },
    { version: '170000' },
    { port: 15432 }
  ]) {
    const f = fixture();
    Object.assign(f.state.identity, mutation);
    await assert.rejects(f.ready(), isSafeError('database-identity', 'BOOTSTRAP_DATABASE_IDENTITY_INVALID'));
    assert.equal(f.calls.adminConnect, 0);
  }
});

test('schema ownership/table availability and least privilege are required before F01 fallback', async () => {
  const changes = [
    state => { state.schema.owner = 'other-role'; },
    state => { state.schema.rolsuper = true; },
    state => { state.schema.rolcreatedb = true; },
    state => { state.schema.rolcreaterole = true; },
    state => { state.schema.rolreplication = true; },
    state => { state.schema.rolbypassrls = true; },
    state => { state.schema.rolinherit = true; },
    state => { state.schema.rolcanlogin = false; },
    state => { state.schema.usable = false; },
    state => { state.tables.count = 5; },
    state => { state.tables.owned = false; },
    state => { state.tables.usable = false; },
    state => { state.runtime.cannot_create = false; },
    state => { state.runtime.cannot_read_history = false; }
  ];
  for (const change of changes) {
    const f = fixture();
    change(f.state);
    await assert.rejects(f.ready(), isSafeError('schema-permissions', 'BOOTSTRAP_SCHEMA_OR_PERMISSIONS_INVALID'));
    assert.equal(f.calls.adminConnect, 0);
  }
});

test('failed or absent F05 migration cannot use the missing-F01 compatibility path', async () => {
  for (const history of [{ f05_count: 0, failed_count: 0 }, { f05_count: 1, failed_count: 1 }]) {
    const f = fixture({ history });
    await assert.rejects(f.ready(), isSafeError('migration-history', 'BOOTSTRAP_MIGRATION_HISTORY_INVALID'));
    assert.equal(f.calls.adminConnect, 0);
  }
});

test('bootstrap singleton, completed states and existing members stay one-time-only', async () => {
  for (const bootstrap of [
    { rowCount: 1, rows: [{ initialized: true, linked: false }] },
    { rowCount: 1, rows: [{ initialized: false, linked: true }] }
  ]) {
    await assert.rejects(fixture({ bootstrap }).ready(), isSafeError('bootstrap-state', 'BOOTSTRAP_COMPLETE'));
  }
  await assert.rejects(fixture({ bootstrap: { rowCount: 0, rows: [] } }).ready(), isSafeError('bootstrap-state', 'BOOTSTRAP_STATE_INVALID'));
  await assert.rejects(fixture({ members: { count: 1 } }).ready(), isSafeError('bootstrap-state', 'EXISTING_MEMBERS'));
});

test('database exceptions and unknown Docker failures are replaced with bounded phase errors', async () => {
  await assert.rejects(fixture({ failSql: 'FROM pg_class c' }).ready(), isSafeError('schema-permissions', 'BOOTSTRAP_SCHEMA_OR_PERMISSIONS_INVALID'));
  const f = fixture();
  await assert.rejects(assertLocalBootstrapReady(f.client, {
    readSnapshot: () => { throw new Error(SECRET); },
    createAdministrator: () => f.admin
  }), isSafeError('docker-ownership', 'BOOTSTRAP_DOCKER_OWNERSHIP_FAILED'));
  assert.equal(f.queries.length, 0);
});

function cliDependencies(f, extra = {}) {
  const output = [];
  const errors = [];
  const options = [];
  const dependencies = {
    readLocalBootstrapInput: () => ({ expiresAt: now + 3600000 }),
    loadLocalMigrationSettings: () => migration,
    createLocalBootstrapClient: (_values, option) => {
      options.push(option);
      return f.client;
    },
    assertLocalBootstrapReady: f.ready,
    bootstrapAdmin: async () => { f.calls.bootstrap++; },
    output: value => output.push(value),
    error: value => errors.push(value),
    ...extra
  };
  return { dependencies, output, errors, options };
}

test('CLI check dev closes read-only clients and never calls bootstrap or legacy test-target functions', async () => {
  const f = fixture();
  const cli = cliDependencies(f, {
    readBootstrapInput: () => { throw new Error('test path must remain unused'); },
    createTargetClient: () => { throw new Error('test path must remain unused'); },
    assertDatabaseIdentity: () => { throw new Error('test path must remain unused'); }
  });
  assert.equal(await runBootstrapCli(['check', 'dev'], cli.dependencies), 0);
  assert.deepEqual(cli.options, [{ readOnly: true }]);
  assert.equal(f.calls.bootstrap, 0);
  assert.equal(f.calls.end, 1);
  assert.deepEqual(cli.output, [{ event: 'BOOTSTRAP_CHECK_PASSED', phase: 'ready', ready: true, values: 'hidden' }]);
  assert.equal(cli.errors.length, 0);
});

test('CLI connection/expired-input errors contain only bounded codes and never call account writes', async () => {
  for (const [phase, code, extra] of [
    ['database-connection', 'BOOTSTRAP_DATABASE_CONNECTION_FAILED', { connectFailure: true }],
    ['input', 'BOOTSTRAP_INPUT_EXPIRED', { inputFailure: true }],
    ['input', 'BOOTSTRAP_INPUT_OR_ENVIRONMENT', { rawFailure: true }]
  ]) {
    const f = fixture();
    if (extra.connectFailure) f.client.connect = async () => { throw new Error(SECRET); };
    const cli = cliDependencies(f);
    if (extra.inputFailure) cli.dependencies.readLocalBootstrapInput = () => { throw new LocalBootstrapError('input', code); };
    if (extra.rawFailure) cli.dependencies.readLocalBootstrapInput = () => { throw new Error(SECRET); };
    assert.equal(await runBootstrapCli(['check', 'dev'], cli.dependencies), 1);
    assert.equal(cli.errors[0].phase, phase);
    assert.equal(cli.errors[0].code, code);
    assert.equal(cli.errors[0].state, 'preserved');
    assert.equal(JSON.stringify(cli.errors).includes(SECRET), false);
    assert.equal(f.calls.bootstrap, 0);
  }
});

test('CLI domain errors keep their codes and test run keeps the original shared path (all mocked)', async () => {
  const f = fixture();
  const cli = cliDependencies(f, {
    bootstrapAdmin: async () => { throw new BootstrapError('BOOTSTRAP_COMPLETE'); }
  });
  assert.equal(await runBootstrapCli(['run', 'dev'], cli.dependencies), 1);
  assert.equal(cli.errors[0].code, 'BOOTSTRAP_COMPLETE');
  const calls = [];
  const originalPath = cliDependencies(f, {
    readBootstrapInput: target => { calls.push(['input', target]); return {}; },
    createTargetClient: (kind, target) => { calls.push([kind, target]); return f.client; },
    assertDatabaseIdentity: async (_client, target) => { calls.push(['identity', target]); },
    bootstrapAdmin: async () => { calls.push(['bootstrap']); },
    readLocalBootstrapInput: () => { throw new Error('dev path must remain unused'); }
  });
  assert.equal(await runBootstrapCli(['run', 'test'], originalPath.dependencies), 0);
  assert.deepEqual(calls, [['input', 'test'], ['migrate', 'test'], ['identity', 'test'], ['bootstrap']]);
  const unsupported = cliDependencies(f);
  assert.equal(await runBootstrapCli(['check', 'test'], unsupported.dependencies), 1);
  assert.equal(unsupported.errors[0].phase, 'arguments');
});
