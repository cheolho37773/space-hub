import { lstatSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import pg from 'pg';
import { BACKEND, readPrivateEnv, validateUrl, targetOf } from './settings.mjs';
import { IMAGE, validateSettings } from './local-db.mjs';
import { validateBootstrapSettings } from './bootstrap-settings.mjs';

const TARGET = targetOf('dev');
const MIGRATION_KEYS = ['MIGRATION_DATABASE_URL', 'SHADOW_DATABASE_URL'];
const REQUIRED_TABLES = [
  'users',
  'password_credentials',
  'member_security_events',
  'bootstrap_state',
  'foundation_probe',
  '_prisma_migrations'
];

export class LocalBootstrapError extends Error {
  constructor(phase, code) {
    super(code);
    this.name = 'LocalBootstrapError';
    this.phase = phase;
    this.code = code;
  }
}

function reject(phase, code) {
  throw new LocalBootstrapError(phase, code);
}

async function step(phase, code, action) {
  try {
    return await action();
  } catch (error) {
    if (error instanceof LocalBootstrapError) throw error;
    reject(phase, code);
  }
}

export function readLocalBootstrapInput({
  stat = lstatSync,
  readEnv = readPrivateEnv,
  inherited = process.env,
  now = Date.now()
} = {}) {
  const path = join(BACKEND, '.env.bootstrap.dev');
  let values;
  try {
    const file = stat(path);
    if (!file.isFile() || file.isSymbolicLink() || (file.mode & 0o777) !== 0o600) {
      reject('input', 'BOOTSTRAP_INPUT_FILE_INVALID');
    }
    if (file.size > 4096) reject('input', 'BOOTSTRAP_INPUT_INVALID');
    values = readEnv(path);
  } catch (error) {
    if (error instanceof LocalBootstrapError) throw error;
    reject('input', error.code === 'ENOENT' ? 'BOOTSTRAP_INPUT_MISSING' : 'BOOTSTRAP_INPUT_FILE_INVALID');
  }

  try {
    return validateBootstrapSettings(values, 'dev', inherited, now);
  } catch {
    const created = Date.parse(values.BOOTSTRAP_CREATED_AT);
    const expires = Date.parse(values.BOOTSTRAP_EXPIRES_AT);
    if (Number.isFinite(created) && Number.isFinite(expires) && expires <= now) {
      try {
        validateBootstrapSettings(values, 'dev', inherited, created);
      } catch {
        reject('input', 'BOOTSTRAP_INPUT_INVALID');
      }
      reject('input', 'BOOTSTRAP_INPUT_EXPIRED');
    }
    reject('input', 'BOOTSTRAP_INPUT_INVALID');
  }
}

export function validateLocalMigrationSettings(values, inherited = process.env) {
  try {
    if (!values || Object.keys(values).some(key => !MIGRATION_KEYS.includes(key))) throw new Error();
    for (const key of MIGRATION_KEYS) {
      if (inherited[key] !== undefined && inherited[key] !== values[key]) throw new Error();
    }
    validateUrl(values.MIGRATION_DATABASE_URL, 'dev', 'space_hub_migrator');
    if (values.SHADOW_DATABASE_URL !== undefined) {
      validateUrl(values.SHADOW_DATABASE_URL, 'dev', 'space_hub_migrator', true);
    }
    return Object.freeze({ ...values });
  } catch {
    reject('migration-environment', 'BOOTSTRAP_MIGRATION_ENV_INVALID');
  }
}

export function loadLocalMigrationSettings({ readEnv = readPrivateEnv, inherited = process.env } = {}) {
  let values;
  try {
    values = readEnv(join(BACKEND, '.env.migrate.dev'));
  } catch (error) {
    reject('migration-environment', error.code === 'ENOENT'
      ? 'BOOTSTRAP_MIGRATION_ENV_MISSING'
      : 'BOOTSTRAP_MIGRATION_ENV_FILE_INVALID');
  }
  return validateLocalMigrationSettings(values, inherited);
}

export function createLocalBootstrapClient(values, { readOnly = false } = {}) {
  const settings = validateLocalMigrationSettings(values);
  return new pg.Client({
    connectionString: settings.MIGRATION_DATABASE_URL,
    connectionTimeoutMillis: 2000,
    statement_timeout: 10000,
    query_timeout: 12000,
    ...(readOnly ? { options: '-c default_transaction_read_only=on' } : {})
  });
}

function localDockerSnapshot() {
  const env = Object.fromEntries(
    ['PATH', 'HOME', 'USER', 'LANG', 'LC_ALL', 'DOCKER_CONFIG']
      .filter(key => process.env[key] !== undefined)
      .map(key => [key, process.env[key]])
  );
  const status = spawnSync(process.execPath, [join(BACKEND, 'scripts/local-db.mjs'), 'status', 'dev'], {
    cwd: BACKEND,
    env,
    encoding: 'utf8',
    timeout: 30000,
    maxBuffer: 2 * 1024 * 1024
  });
  if (status.error || status.status !== 0) reject('docker-ownership', 'BOOTSTRAP_DOCKER_OWNERSHIP_FAILED');
  return JSON.parse(status.stdout.trim());
}

export function validateLocalDockerSnapshot(snapshot) {
  const container = snapshot?.containers?.[0];
  if (snapshot?.project !== TARGET.project || !Array.isArray(snapshot.containers) || snapshot.containers.length !== 1
    || !container || container.state !== 'running' || container.health !== 'healthy' || container.image !== IMAGE
    || container.ports?.['5432/tcp']?.length !== 1
    || container.ports['5432/tcp'][0].HostIp !== '127.0.0.1'
    || container.ports['5432/tcp'][0].HostPort !== TARGET.dbPort
    || !Array.isArray(container.volumes) || !container.volumes.includes(`${TARGET.project}_postgres-data`)
    || !Array.isArray(container.networks) || !container.networks.includes(`${TARGET.project}_default`)) {
    reject('docker-ownership', 'BOOTSTRAP_DOCKER_OWNERSHIP_FAILED');
  }
}

function localAdministrator() {
  const values = validateSettings(readPrivateEnv(join(BACKEND, '.env')), process.env);
  if (values.POSTGRES_DEV_DB !== TARGET.db || values.POSTGRES_DEV_PORT !== TARGET.dbPort) {
    reject('legacy-marker', 'BOOTSTRAP_F01_IDENTITY_INVALID');
  }
  return new pg.Client({
    host: '127.0.0.1',
    port: Number(TARGET.dbPort),
    database: TARGET.db,
    user: values.POSTGRES_DEV_USER,
    password: values.POSTGRES_DEV_PASSWORD,
    options: '-c default_transaction_read_only=on',
    connectionTimeoutMillis: 2000,
    statement_timeout: 5000,
    query_timeout: 7000
  });
}

async function checkLegacyMarker(createAdministrator) {
  const admin = createAdministrator();
  try {
    await admin.connect();
    await admin.query('BEGIN READ ONLY');
    const identity = (await admin.query("SELECT current_database() AS db, current_setting('server_version_num') AS version, inet_server_port() AS port")).rows[0];
    if (identity?.db !== TARGET.db || identity.version !== '180007' || identity.port !== 5432) {
      reject('legacy-marker', 'BOOTSTRAP_F01_IDENTITY_INVALID');
    }
    const presence = (await admin.query("SELECT to_regclass('public.f01_probe') IS NOT NULL AS present")).rows[0];
    if (presence?.present === true) {
      const marker = await admin.query("SELECT value FROM public.f01_probe WHERE id='F01'");
      if (marker.rowCount !== 1 || marker.rows[0].value !== TARGET.project) {
        reject('legacy-marker', 'BOOTSTRAP_F01_MARKER_INVALID');
      }
    } else if (presence?.present !== false) {
      reject('legacy-marker', 'BOOTSTRAP_F01_IDENTITY_INVALID');
    }
  } finally {
    await admin.query('ROLLBACK').catch(() => {});
    await admin.end().catch(() => {});
  }
}

export async function assertLocalBootstrapReady(client, {
  readSnapshot = localDockerSnapshot,
  createAdministrator = localAdministrator
} = {}) {
  await step('docker-ownership', 'BOOTSTRAP_DOCKER_OWNERSHIP_FAILED', async () => {
    validateLocalDockerSnapshot(await readSnapshot());
  });

  let ready = false;
  try {
    await step('database-identity', 'BOOTSTRAP_DATABASE_IDENTITY_INVALID', async () => {
      await client.query('BEGIN READ ONLY');
      const row = (await client.query("SELECT current_database() AS db, current_user AS role, session_user AS session_role, current_setting('server_version_num') AS version, inet_server_port() AS port")).rows[0];
      if (row?.db !== TARGET.db || row.role !== 'space_hub_migrator' || row.session_role !== row.role
        || row.version !== '180007' || row.port !== 5432) {
        reject('database-identity', 'BOOTSTRAP_DATABASE_IDENTITY_INVALID');
      }
    });

    await step('schema-permissions', 'BOOTSTRAP_SCHEMA_OR_PERMISSIONS_INVALID', async () => {
      const role = (await client.query(`SELECT pg_get_userbyid(n.nspowner) AS owner,
        r.rolsuper, r.rolcreatedb, r.rolcreaterole, r.rolreplication, r.rolbypassrls, r.rolinherit, r.rolcanlogin,
        has_schema_privilege(current_user, n.oid, 'USAGE') AS usable,
        has_schema_privilege(current_user, n.oid, 'CREATE') AS can_create
        FROM pg_namespace n JOIN pg_roles r ON r.rolname=current_user WHERE n.nspname='app'`)).rows[0];
      if (role?.owner !== 'space_hub_migrator' || role.rolcanlogin !== true
        || role.rolsuper !== false || role.rolcreatedb !== false || role.rolcreaterole !== false
        || role.rolreplication !== false || role.rolbypassrls !== false || role.rolinherit !== false
        || role.usable !== true || role.can_create !== true) {
        reject('schema-permissions', 'BOOTSTRAP_SCHEMA_OR_PERMISSIONS_INVALID');
      }
      const tables = (await client.query(`SELECT count(*)::int AS count,
        bool_and(pg_get_userbyid(c.relowner)=current_user) AS owned,
        bool_and(has_table_privilege(current_user,c.oid,'SELECT')
          AND has_table_privilege(current_user,c.oid,'INSERT')
          AND has_table_privilege(current_user,c.oid,'UPDATE')) AS usable
        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='app' AND c.relkind IN ('r','p') AND c.relname=ANY($1::text[])`, [REQUIRED_TABLES])).rows[0];
      if (tables?.count !== REQUIRED_TABLES.length || tables.owned !== true || tables.usable !== true) {
        reject('schema-permissions', 'BOOTSTRAP_SCHEMA_OR_PERMISSIONS_INVALID');
      }
      const runtime = (await client.query(`SELECT
        NOT has_schema_privilege('space_hub_app','app','CREATE') AS cannot_create,
        NOT has_table_privilege('space_hub_app','app._prisma_migrations','SELECT') AS cannot_read_history`)).rows[0];
      if (runtime?.cannot_create !== true || runtime.cannot_read_history !== true) {
        reject('schema-permissions', 'BOOTSTRAP_SCHEMA_OR_PERMISSIONS_INVALID');
      }
    });

    await step('migration-history', 'BOOTSTRAP_MIGRATION_HISTORY_INVALID', async () => {
      const history = (await client.query(`SELECT
        count(*) FILTER (WHERE migration_name=$1 AND finished_at IS NOT NULL AND rolled_back_at IS NULL)::int AS f05_count,
        count(*) FILTER (WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL OR COALESCE(logs,'')<>'')::int AS failed_count
        FROM app._prisma_migrations`, ['20261117081537_f05_members'])).rows[0];
      if (history?.f05_count !== 1 || history.failed_count !== 0) {
        reject('migration-history', 'BOOTSTRAP_MIGRATION_HISTORY_INVALID');
      }
    });

    await step('foundation-marker', 'BOOTSTRAP_F02_MARKER_INVALID', async () => {
      const probe = await client.query("SELECT marker FROM app.foundation_probe WHERE id='F02'");
      if (probe.rowCount !== 1 || probe.rows[0].marker !== 'F02-dev') {
        reject('foundation-marker', 'BOOTSTRAP_F02_MARKER_INVALID');
      }
    });

    // A missing historical F01 table is accepted only after all stronger gates above.
    await step('legacy-marker', 'BOOTSTRAP_F01_IDENTITY_INVALID', () => checkLegacyMarker(createAdministrator));

    await step('bootstrap-state', 'BOOTSTRAP_STATE_INVALID', async () => {
      const state = await client.query('SELECT "initializedAt" IS NOT NULL AS initialized, "initialUserId" IS NOT NULL AS linked FROM app.bootstrap_state WHERE id=$1', ['INITIAL_ADMIN']);
      if (state.rowCount !== 1 || typeof state.rows[0]?.initialized !== 'boolean' || typeof state.rows[0]?.linked !== 'boolean') {
        reject('bootstrap-state', 'BOOTSTRAP_STATE_INVALID');
      }
      if (state.rows[0].initialized || state.rows[0].linked) reject('bootstrap-state', 'BOOTSTRAP_COMPLETE');
      const members = (await client.query('SELECT count(*)::int AS count FROM app.users')).rows[0];
      if (!members || !Number.isInteger(members.count) || members.count < 0) reject('bootstrap-state', 'BOOTSTRAP_STATE_INVALID');
      if (members.count !== 0) reject('bootstrap-state', 'EXISTING_MEMBERS');
    });
    ready = true;
    return { ready: true };
  } finally {
    try {
      await client.query('ROLLBACK');
    } catch {
      if (ready) reject('database-connection', 'BOOTSTRAP_DATABASE_CONNECTION_FAILED');
    }
  }
}
