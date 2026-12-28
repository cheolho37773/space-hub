import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runF22Database } from './f22-db.mjs';
export const B5_MIGRATION = '20261228010000_b5_slack_settings';

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await runF22Database(process.argv.slice(2), { pendingMigrations: [B5_MIGRATION], eventPrefix: 'B5' });
  } catch (error) {
    const code = /^(B5_DB_|F22_)[A-Z0-9_]+$/.test(error.message ?? '') ? error.message : 'B5_DB_FAILED';
    console.error(JSON.stringify({ event: 'B5_DB_REJECTED', code, values: 'hidden', state: 'preserved' }));
    process.exitCode = 1;
  }
}
