import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTargetClient, assertDatabaseIdentity } from './bootstrap-settings.mjs';
import { BACKEND, targetOf } from './settings.mjs';
const [command, target] = process.argv.slice(2);
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
let client;
let stage = 'arguments';
async function metadata() {
  const queries = {
    roles: `SELECT rolname AS id,rolsuper,rolinherit,rolcreaterole,rolcreatedb,rolcanlogin,rolreplication,rolbypassrls,rolconnlimit,rolvaliduntil FROM pg_roles WHERE rolname IN ('space_hub_app','space_hub_migrator') ORDER BY rolname`,
    schemas: `SELECT nspname AS id,nspacl::text,pg_get_userbyid(nspowner) AS owner FROM pg_namespace WHERE nspname='app'`,
    tables: `SELECT c.relname AS id,c.relacl::text,pg_get_userbyid(c.relowner) AS owner FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='app' AND c.relkind='r' AND c.relname<>'_prisma_migrations' ORDER BY c.relname`,
    columns: `SELECT c.relname||'.'||a.attname AS id,a.attacl::text FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='app' AND c.relkind='r' AND c.relname<>'_prisma_migrations' AND a.attnum>0 AND NOT a.attisdropped ORDER BY c.relname,a.attname`,
    routines: `SELECT p.proname||'('||pg_get_function_identity_arguments(p.oid)||')' AS id,p.prosrc,p.proacl::text,p.prosecdef,pg_get_userbyid(p.proowner) AS owner FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='app' ORDER BY id`,
    triggers: `SELECT c.relname||'.'||t.tgname AS id,pg_get_triggerdef(t.oid) AS definition FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='app' AND NOT t.tgisinternal ORDER BY id`,
    constraints: `SELECT c.relname||'.'||x.conname AS id,pg_get_constraintdef(x.oid) AS definition FROM pg_constraint x JOIN pg_class c ON c.oid=x.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='app' AND c.relname<>'_prisma_migrations' ORDER BY id`
  };
  const result = {};
  for (const [kind, query] of Object.entries(queries)) {
    const rows = (await client.query(query)).rows;
    result[kind] = Object.fromEntries(rows.map(row => [row.id, hash(row)]));
    if (kind === 'routines') result.protectSpaceSource = rows.find(row => row.id === 'protect_space()')?.prosrc;
  }
  return result;
}
try {
  targetOf(target);
  if (!['capture', 'check'].includes(command)) throw new Error();
  const directory = join(BACKEND, '.cache/F21');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const path = join(directory, `preservation-${target}.json`);
  client = createTargetClient('migrate', target);
  stage = 'connect';
  await client.connect();
  stage = 'identity';
  await assertDatabaseIdentity(client, target);
  const before = command === 'check' ? JSON.parse(readFileSync(path, 'utf8')) : null;
  stage = 'tables';
  const tables = before ? Object.keys(before.rows)
    : (await client.query("SELECT tablename AS name FROM pg_tables WHERE schemaname='app' AND tablename<>'_prisma_migrations' ORDER BY tablename")).rows.map(row => row.name);
  const rows = {};
  for (const table of tables) {
    stage = table;
    if (!/^[a-z0-9_]+$/.test(table)) throw new Error();
    rows[table] = (await client.query(`SELECT count(*)::text AS count, md5(COALESCE(jsonb_agg(to_jsonb(t)-'photoSet' ORDER BY (to_jsonb(t)-'photoSet')::text)::text,'[]')) AS digest FROM app.${table} t`)).rows[0];
  }
  stage = 'metadata';
  const observed = await metadata();
  if (command === 'capture') {
    if (existsSync(path)) throw new Error();
    writeFileSync(path, JSON.stringify({ rows, metadata: observed }), { flag: 'wx', mode: 0o600 });
  } else {
    if (JSON.stringify(rows) !== JSON.stringify(before.rows)) throw new Error();
    for (const [kind, objects] of Object.entries(before.metadata)) {
      if (kind === 'protectSpaceSource') continue;
      for (const [id, digest] of Object.entries(objects)) {
        if (kind === 'routines' && id === 'protect_space()' || kind === 'constraints' && id === 'space_events.space_events_shape') continue;
        if (observed[kind][id] !== digest) throw new Error();
      }
    }
    const migration = readFileSync(join(BACKEND, 'prisma/migrations/20261127010000_f21_space_photos/migration.sql'), 'utf8');
    const expected = migration.match(/CREATE OR REPLACE FUNCTION app\.protect_space\(\)[\s\S]*?AS \$\$([\s\S]*?)\$\$;/)?.[1];
    if (!expected || observed.protectSpaceSource !== expected) throw new Error();
  }
  console.log(JSON.stringify({ event: 'F21_PRESERVATION', target, command, tables: tables.length, digest: hash({ rows, observed }), passed: true, metadata: 'roles-acl-routines-triggers-constraints' }));
} catch (error) {
  console.error(JSON.stringify({ event: 'F21_PRESERVATION_FAILED', target, command, stage, code: /^[A-Z0-9_]{1,30}$/.test(error.code ?? '') ? error.code : 'CHECK_FAILED', values: 'hidden' }));
  process.exitCode = 1;
} finally {
  await client?.end();
}
