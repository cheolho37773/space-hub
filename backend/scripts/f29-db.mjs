import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runF22Database } from './f22-db.mjs';
import { openF22Database } from './f22-fixture-support.mjs';
export const F29_MIGRATION = '20261227020000_f29_reservation_edit_cancel';

export async function preflightF29() {
  const client = await openF22Database({ requireApplied: false, readOnly: true, pendingMigrations: [F29_MIGRATION] });
  try {
    await client.query('BEGIN READ ONLY');
    const applied = (await client.query(`SELECT count(*)::int AS count FROM app._prisma_migrations WHERE migration_name=$1 AND finished_at IS NOT NULL AND rolled_back_at IS NULL`, [F29_MIGRATION])).rows[0].count;
    if (applied) {
      console.log(JSON.stringify({ event: 'F29_DB_PREFLIGHT', skipped: 'ALREADY_APPLIED', readOnly: true, values: 'hidden' }));
      return;
    }
    const rows = (await client.query(`SELECT count(*)::int AS count FROM app.reservations WHERE status<>'CONFIRMED'`)).rows[0].count;
    console.log(JSON.stringify({ event: 'F29_DB_PREFLIGHT', checkViolations: rows, readOnly: true, values: 'hidden' }));
    if (rows) throw new Error('F29_DB_CHECK_VIOLATIONS');
  } finally {
    await client.query('ROLLBACK').catch(() => {});
    await client.end();
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    if (args.length === 2 && args[0] === 'preflight' && args[1] === 'dev') await preflightF29();
    else {
      if (args[0] === 'deploy') await preflightF29();
      process.exitCode = await runF22Database(args, { pendingMigrations: [F29_MIGRATION], eventPrefix: 'F29' });
    }
  } catch (error) {
    const code = /^(F29_DB_|F22_)[A-Z0-9_]+$/.test(error.message ?? '') ? error.message : 'F29_DB_FAILED';
    console.error(JSON.stringify({ event: 'F29_DB_REJECTED', code, values: 'hidden', state: 'preserved' }));
    process.exitCode = 1;
  }
}
