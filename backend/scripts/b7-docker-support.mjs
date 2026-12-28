// Shared by the B7 disposable-container checks. Containers use the space-hub-b7- prefix and bind 127.0.0.1 only.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

export const PG_NAME = 'space-hub-b7-pg';
export const PG_PORT = 25432;
export const hex = bytes => randomBytes(bytes).toString('hex');
export const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

export function docker(args, input) {
  return execFileSync('docker', args, { encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'], timeout: 120000 });
}

export async function until(label, check, tries = 60) {
  for (let index = 0; index < tries; index++) {
    try { if (await check()) return; } catch { /* retry */ }
    await pause(1000);
  }
  throw new Error(`TIMEOUT_${label}`);
}

export function removeContainers(names) {
  for (const name of names) {
    try { docker(['rm', '-f', '-v', name]); } catch { /* absent */ }
  }
}

// Roles and privileges of the platform chart (schema=app, appDefaultGrants=false, readRole=false).
export const chartInitSql = secrets => `
  CREATE ROLE space_hub_owner LOGIN PASSWORD '${secrets.ownerPw}' CONNECTION LIMIT 5;
  ALTER ROLE space_hub_owner SET lock_timeout = '10s';
  ALTER ROLE space_hub_owner SET statement_timeout = '5min';
  CREATE ROLE space_hub_app LOGIN PASSWORD '${secrets.appPw}' CONNECTION LIMIT 20;
  ALTER DATABASE space_hub OWNER TO space_hub_owner;
  REVOKE ALL ON DATABASE space_hub FROM PUBLIC;
  GRANT CONNECT ON DATABASE space_hub TO space_hub_owner, space_hub_app;
  ALTER SCHEMA public OWNER TO space_hub_owner;
  REVOKE CREATE ON SCHEMA public FROM PUBLIC;
  GRANT USAGE ON SCHEMA public TO space_hub_app;
  CREATE SCHEMA "app" AUTHORIZATION space_hub_owner;
  REVOKE ALL ON SCHEMA "app" FROM PUBLIC;
  GRANT USAGE ON SCHEMA "app" TO space_hub_app;
  ALTER DEFAULT PRIVILEGES FOR ROLE space_hub_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
`;

export async function startPostgres(secrets) {
  docker(['run', '-d', '--name', PG_NAME, '-p', `127.0.0.1:${PG_PORT}:5432`, '--tmpfs', '/var/lib/postgresql',
    '-e', 'POSTGRES_DB=space_hub', '-e', `POSTGRES_PASSWORD=${secrets.superPw}`, 'postgres:18.7']);
  await until('PG', () => docker(['exec', PG_NAME, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres', '-d', 'space_hub']).includes('accepting'), 90);
  await pause(2000);
  docker(['exec', '-i', PG_NAME, 'psql', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'space_hub'], chartInitSql(secrets));
}

export const databaseUrl = (user, password, host = '127.0.0.1', port = PG_PORT) =>
  `postgresql://${user}:${password}@${host}:${port}/space_hub?schema=app`;
