import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { BACKEND } from '../scripts/settings.mjs';
import { assertF22Database, f22Command, F22_MIGRATION } from '../scripts/f22-db.mjs';

test('F22 DB tool permits only status/generate/deploy dev with no bootstrap/account/target options', () => {
  for (const command of ['status','generate','deploy']) assert.equal(f22Command([command,'dev']), command);
  for (const args of [[], ['prepare','dev'], ['create','dev'], ['deploy','test'], ['reset','dev'], ['deploy','dev','--force']]) assert.throws(() => f22Command(args), /F22_DB_ARGUMENTS_INVALID/);
});

test('F22 DB preflight needs owned role/schema/PG/F02/history, not empty users or a historical F01 marker', async () => {
  const history = readdirSync(join(BACKEND,'prisma/migrations'),{withFileTypes:true})
    .filter(entry => entry.isDirectory() && entry.name !== F22_MIGRATION).map(entry => ({
      migration_name: entry.name,
      checksum: createHash('sha256').update(readFileSync(join(BACKEND,'prisma/migrations',entry.name,'migration.sql'))).digest('hex'),
      finished_at: new Date(), rolled_back_at: null, logs: null
    })).sort((a,b) => a.migration_name.localeCompare(b.migration_name));
  const queries = [];
  const identity = { db:'space_hub_dev', role:'space_hub_migrator', session_role:'space_hub_migrator', version:'180007', port:5432, owner:'space_hub_migrator', rolsuper:false, rolcreatedb:false, rolcreaterole:false, rolreplication:false, rolbypassrls:false, rolinherit:false };
  const client = { query: async sql => {
    queries.push(sql);
    if (sql.includes('FROM pg_roles')) return {rows:[identity]};
    if (sql.includes('FROM app.foundation_probe')) return {rowCount:1,rows:[{marker:'F02-dev'}]};
    if (sql.includes('FROM app._prisma_migrations')) return {rows:history};
    return {rows:[]};
  } };
  assert.deepEqual((await assertF22Database(client)).pending, [F22_MIGRATION]);
  assert.equal(queries[0], 'BEGIN READ ONLY');
  assert.equal(queries.at(-1), 'ROLLBACK');
  assert.equal(queries.some(sql => /app.users|f01_probe|bootstrap_state/.test(sql)), false);
  identity.rolcreatedb = true;
  await assert.rejects(assertF22Database(client), /F22_DB_IDENTITY_INVALID/);
});
