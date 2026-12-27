import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runF22Database } from './f22-db.mjs';
import { openF22Database } from './f22-fixture-support.mjs';
export const F32_MIGRATION = '20261227030000_f32_blocks_admin_reservations';

export async function preflightF32() {
  const client = await openF22Database({ requireApplied: false, readOnly: true, pendingMigrations: [F32_MIGRATION] });
  try {
    await client.query('BEGIN READ ONLY');
    const applied = (await client.query(`SELECT count(*)::int AS count FROM app._prisma_migrations WHERE migration_name=$1 AND finished_at IS NOT NULL AND rolled_back_at IS NULL`, [F32_MIGRATION])).rows[0].count;
    if (applied) {
      console.log(JSON.stringify({ event: 'F32_DB_PREFLIGHT', skipped: 'ALREADY_APPLIED', readOnly: true, values: 'hidden' }));
      return;
    }
    const blocks = (await client.query(`SELECT count(*)::int AS count FROM app.space_blocks`)).rows[0].count;
    const cancelled = (await client.query(`SELECT count(*)::int AS count FROM app.reservations WHERE status='CANCELLED'`)).rows[0].count;
    console.log(JSON.stringify({ event: 'F32_DB_PREFLIGHT', spaceBlocks: blocks, cancelledReservations: cancelled, readOnly: true, values: 'hidden' }));
  } finally {
    await client.query('ROLLBACK').catch(() => {});
    await client.end();
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    if (args.length === 2 && args[0] === 'preflight' && args[1] === 'dev') await preflightF32();
    else {
      if (args[0] === 'deploy') await preflightF32();
      process.exitCode = await runF22Database(args, { pendingMigrations: [F32_MIGRATION], eventPrefix: 'F32' });
    }
  } catch (error) {
    const code = /^(F32_DB_|F22_)[A-Z0-9_]+$/.test(error.message ?? '') ? error.message : 'F32_DB_FAILED';
    console.error(JSON.stringify({ event: 'F32_DB_REJECTED', code, values: 'hidden', state: 'preserved' }));
    process.exitCode = 1;
  }
}
