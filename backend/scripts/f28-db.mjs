import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runF22Database } from './f22-db.mjs';
import { openF22Database } from './f22-fixture-support.mjs';
export const F28_MIGRATION = '20261227010000_f28_guest_participants';

export async function preflightF28() {
  const client = await openF22Database({ requireApplied: false, readOnly: true, pendingMigrations: [F28_MIGRATION] });
  try {
    await client.query('BEGIN READ ONLY');
    const applied = (await client.query(`SELECT count(*)::int AS count FROM app._prisma_migrations WHERE migration_name=$1 AND finished_at IS NOT NULL AND rolled_back_at IS NULL`, [F28_MIGRATION])).rows[0].count;
    if (applied) {
      console.log(JSON.stringify({ event: 'F28_DB_PREFLIGHT', skipped: 'ALREADY_APPLIED', readOnly: true, values: 'hidden' }));
      return;
    }
    const rows = (await client.query(`SELECT count(*)::int AS count FROM app.reservation_participants WHERE kind<>'MEMBER' OR "memberId" IS NULL`)).rows[0].count;
    console.log(JSON.stringify({ event: 'F28_DB_PREFLIGHT', nonMemberRows: rows, readOnly: true, values: 'hidden' }));
    if (rows) throw new Error('F28_DB_EXISTING_NON_MEMBER_ROWS');
  } finally {
    await client.query('ROLLBACK').catch(() => {});
    await client.end();
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    if (args.length === 2 && args[0] === 'preflight' && args[1] === 'dev') await preflightF28();
    else {
      if (args[0] === 'deploy') await preflightF28();
      process.exitCode = await runF22Database(args, { pendingMigrations: [F28_MIGRATION], eventPrefix: 'F28' });
    }
  } catch (error) {
    const code = /^(F28_DB_|F22_)[A-Z0-9_]+$/.test(error.message ?? '') ? error.message : 'F28_DB_FAILED';
    console.error(JSON.stringify({ event: 'F28_DB_REJECTED', code, values: 'hidden', state: 'preserved' }));
    process.exitCode = 1;
  }
}
