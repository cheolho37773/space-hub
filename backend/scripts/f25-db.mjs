import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runF22Database } from './f22-db.mjs';
import { openF22Database } from './f22-fixture-support.mjs';
export const F25_MIGRATION = '20261204020000_f25_single_reservation';

export async function preflightF25() {
  const client = await openF22Database({ requireApplied: false, readOnly: true, pendingMigrations: [F25_MIGRATION] });
  try {
    await client.query('BEGIN READ ONLY');
    const extension = (await client.query(`SELECT EXISTS(SELECT 1 FROM pg_extension WHERE extname='btree_gist') AS installed,
      EXISTS(SELECT 1 FROM pg_available_extensions WHERE name='btree_gist') AS available,
      has_database_privilege(current_user,current_database(),'CREATE') AS can_create`)).rows[0];
    const conflicts = (await client.query(`WITH active AS (
      SELECT 'r:'||id AS source,"spaceId","startAt","endAt" FROM app.reservations WHERE status='CONFIRMED'
      UNION ALL SELECT 'b:'||id,"spaceId","startAt","endAt" FROM app.space_blocks WHERE status='ACTIVE'
    ) SELECT count(*)::int AS count FROM active a JOIN active b ON a.source<b.source AND a."spaceId"=b."spaceId"
      AND tstzrange(a."startAt",a."endAt",'[)') && tstzrange(b."startAt",b."endAt",'[)')`)).rows[0].count;
    console.log(JSON.stringify({ event: 'F25_DB_PREFLIGHT', extension, conflicts, readOnly: true, values: 'hidden' }));
    if (conflicts) throw new Error('F25_DB_EXISTING_CONFLICTS');
    if (!extension.available || !extension.installed && !extension.can_create) throw new Error('F25_DB_EXTENSION_PERMISSION_REQUIRED');
  } finally {
    await client.query('ROLLBACK').catch(() => {});
    await client.end();
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    if (args.length === 2 && args[0] === 'preflight' && args[1] === 'dev') await preflightF25();
    else {
      if (args[0] === 'deploy') await preflightF25();
      process.exitCode = await runF22Database(args, { pendingMigrations: [F25_MIGRATION], eventPrefix: 'F25' });
    }
  } catch (error) {
    const code = /^(F25_DB_|F22_)[A-Z0-9_]+$/.test(error.message ?? '') ? error.message : 'F25_DB_FAILED';
    console.error(JSON.stringify({ event: 'F25_DB_REJECTED', code, values: 'hidden', state: 'preserved' }));
    process.exitCode = 1;
  }
}
