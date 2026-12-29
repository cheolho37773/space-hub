import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { BACKEND, targetOf, readPrivateEnv, loadTargetEnv, toolEnvironment, databaseUrl } from './settings.mjs';
import { validateSettings, IMAGE } from './local-db.mjs';

const { Client } = pg;
const mainArgs = process.argv.slice(2).filter(a => a !== '--');
const [command, target, migrationName] = mainArgs;
function run(file, args, env, timeout = 60000) {
  const result = spawnSync(file, args, {
    cwd: BACKEND,
    env,
    encoding: 'utf8',
    timeout,
    maxBuffer: 2 * 1024 * 1024
  });
  if (result.error || result.status !== 0) {
    const diagnostic = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
    const code = diagnostic.match(/\bP\d{4}\b/)?.[0];
    const hint = /non-interactive|interactive environment/i.test(diagnostic) ? '; interactive terminal required' : '';
    throw new Error(`DB ${command} tool failed (${result.error?.code ?? result.status})${code ? `; ${code}` : ''}${hint}; raw output hidden`);
  }
  return result.stdout;
}
function ownedContainer(target) {
  const t = targetOf(target);
  const output = run(process.execPath, [join(BACKEND, 'scripts/local-db.mjs'), 'status', target], toolEnvironment());
  const snapshot = JSON.parse(output.trim());
  if (snapshot.project !== t.project || snapshot.containers.length !== 1) throw new Error('Expected one owned F01 DB container');
  const c = snapshot.containers[0];
  if (c.state !== 'running' || c.health !== 'healthy' || c.image !== IMAGE
    || c.ports?.['5432/tcp']?.length !== 1
    || c.ports['5432/tcp'][0].HostIp !== '127.0.0.1'
    || c.ports['5432/tcp'][0].HostPort !== t.dbPort
    || !c.volumes.includes(`${t.project}_postgres-data`)
    || !c.networks.includes(`${t.project}_default`)) throw new Error('F01 DB identity or loopback binding changed');
}
function adminClient(target) {
  const t = targetOf(target);
  const settings = validateSettings(readPrivateEnv(join(BACKEND, '.env')), process.env);
  const prefix = target === 'dev' ? 'DEV' : 'TEST';
  if (settings[`POSTGRES_${prefix}_DB`] !== t.db || settings[`POSTGRES_${prefix}_PORT`] !== t.dbPort) throw new Error('F01 DB target differs from approved F02 target');
  return new Client({
    host: '127.0.0.1',
    port: Number(t.dbPort),
    database: t.db,
    user: settings[`POSTGRES_${prefix}_USER`],
    password: settings[`POSTGRES_${prefix}_PASSWORD`],
    connectionTimeoutMillis: 2000,
    statement_timeout: 5000,
    query_timeout: 5000
  });
}
async function identity(client, target) {
  const t = targetOf(target);
  const r = await client.query("SELECT current_database() AS db, current_setting('server_version_num') AS version");
  if (r.rows[0].db !== t.db || r.rows[0].version !== '180007') throw new Error('Unexpected PostgreSQL DB or version');
  const probe = await client.query("SELECT value FROM public.f01_probe WHERE id='F01'");
  if (probe.rows.length !== 1 || probe.rows[0].value !== t.project) throw new Error('Existing F01 marker mismatch');
}
async function formatted(client, template, ...values) {
  const placeholders = values.map((_, i) => `$${i + 2}::text`).join(',');
  const generated = await client.query(`SELECT format($1::text,${placeholders}) AS sql`, [template, ...values]);
  await client.query(generated.rows[0].sql);
}
async function prepare(target) {
  const t = targetOf(target);
  ownedContainer(target);
  for (const kind of ['app', 'migrate']) if (existsSync(join(BACKEND, `.env.${kind}.${target}`))) throw new Error('Target environment file already exists; preserved without provisioning changes');
  const administrator = adminClient(target);
  await administrator.connect();
  try {
    await identity(administrator, target);
    const role = await administrator.query("SELECT rolname FROM pg_roles WHERE rolname IN ('space_hub_app','space_hub_migrator')");
    const unexpectedRole = await administrator.query("SELECT rolname FROM pg_roles WHERE left(rolname,3)<>'pg_' AND rolname<>current_user");
    const schema = await administrator.query("SELECT nspname FROM pg_namespace WHERE nspname='app'");
    const tables = await administrator.query("SELECT table_name FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog','information_schema') AND NOT(table_schema='public' AND table_name='f01_probe')");
    const shadow = await administrator.query("SELECT datname FROM pg_database WHERE datname='space_hub_shadow'");
    if (role.rowCount || unexpectedRole.rowCount || schema.rowCount || tables.rowCount
      || (target === 'dev' && shadow.rowCount)) throw new Error('Existing roles/schema/tables/shadow are not a new F02 target; no changes made');
    const appPassword = randomBytes(32).toString('base64url');
    const migrationPassword = randomBytes(32).toString('base64url');
    const app = {
      DATABASE_URL: databaseUrl(target, 'space_hub_app', appPassword),
      API_HOST: '127.0.0.1',
      API_PORT: t.apiPort,
      NODE_ENV: t.nodeEnv
    };
    const migrate = { MIGRATION_DATABASE_URL: databaseUrl(target, 'space_hub_migrator', migrationPassword), ...(target === 'dev' ? { SHADOW_DATABASE_URL: databaseUrl(target, 'space_hub_migrator', migrationPassword, true) } : {}) };
    const acl = await administrator.query("SELECT 'schema' AS kind,nspname AS name,nspacl::text AS acl FROM pg_namespace WHERE nspname='public' UNION ALL SELECT 'database',datname,datacl::text FROM pg_database WHERE datname=current_database()");
    mkdirSync(join(BACKEND, '.cache/f02'), { recursive: true, mode: 0o700 });
    writeFileSync(
      join(BACKEND, `.cache/f02/acl-before-${target}.json`),
      JSON.stringify(acl.rows),
      { flag: 'wx', mode: 0o600 }
    );
    for (const [kind, values] of [['app', app], ['migrate', migrate]]) writeFileSync(
      join(BACKEND, `.env.${kind}.${target}`),
      Object.entries(values).map(([k, v]) => `${k}=${v}`).join('\n') + '\n',
      { flag: 'wx', mode: 0o600 }
    );
    await administrator.query('BEGIN');
    for (const [roleName, password] of [['space_hub_app', appPassword], ['space_hub_migrator', migrationPassword]]) await formatted(
      administrator,
      'CREATE ROLE %I LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT',
      roleName,
      password
    );
    await administrator.query(readFileSync(join(BACKEND, 'infra/db/bootstrap.sql'), 'utf8'));
    await formatted(administrator, 'REVOKE CREATE, TEMPORARY ON DATABASE %I FROM PUBLIC', t.db);
    await formatted(administrator, 'GRANT CONNECT ON DATABASE %I TO space_hub_app, space_hub_migrator', t.db);
    await formatted(administrator, 'ALTER ROLE space_hub_app IN DATABASE %I SET search_path = pg_catalog, app', t.db);
    await administrator.query('COMMIT');
    if (target === 'dev') {
      await administrator.query('CREATE DATABASE space_hub_shadow OWNER space_hub_migrator');
      await administrator.query('REVOKE ALL ON DATABASE space_hub_shadow FROM PUBLIC');
    }
    console.log(`${target}: F02 roles/schema/private environment prepared; existing F01 marker preserved; passwords hidden`);
  } catch (error) {
    await administrator.query('ROLLBACK').catch(() => { });
    throw error;
  } finally {
    await administrator.end();

  }
}
async function main() {
  if ((mainArgs.length !== 2 && !(command === 'create' && mainArgs.length === 3))
    || !['prepare', 'create', 'deploy', 'status', 'generate'].includes(command)) throw new Error('Usage: db.mjs prepare|create|deploy|status|generate dev|test');
  targetOf(target);
  if (command === 'prepare') return prepare(target);
  if (command === 'create' && target !== 'dev') throw new Error('Migration authoring is development-only');
  if (command === 'create' && migrationName !== undefined && !/^[a-z][a-z0-9_]{0,63}$/.test(migrationName)) throw new Error('Invalid migration name');
  const values = loadTargetEnv('migrate', target);
  const args = command === 'create'
    ? ['migrate', 'dev', '--create-only', '--name', migrationName ?? 'foundation']
    : command === 'generate' ? ['generate'] : ['migrate', command === 'deploy' ? 'deploy' : 'status'];
  if (command !== 'generate') ownedContainer(target);
  const output = run(join(BACKEND, 'node_modules/.bin/prisma'), args, toolEnvironment(values), 120000);
  // CLI output is intentionally not printed: it may describe connection URLs.
  if (command === 'deploy') {
    const admin = adminClient(target);
    await admin.connect();
    try {
      await identity(admin, target);

    } finally {
      await admin.end();

    }
  }
  console.log(`${target}: Prisma 7 ${command} succeeded; connection output hidden${command === 'deploy' ? '; F01 marker preserved' : ''}`);
}
main().catch(error => {
  console.error(error.code
    ? `DB operation failed (${/^[A-Z0-9_]{1,30}$/.test(error.code) ? error.code : 'DRIVER_ERROR'}); values hidden; partial state preserved`
    : error.message);
  process.exitCode = 1;

});
