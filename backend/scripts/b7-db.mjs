import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runF22Database } from './f22-db.mjs';
import { B5_MIGRATION } from './b5-db.mjs';
import { B6_MIGRATION } from './b6-db.mjs';
export const B7_MIGRATION = '20261228030000_b7_production_readiness';

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await runF22Database(process.argv.slice(2), { pendingMigrations: [B5_MIGRATION, B6_MIGRATION, B7_MIGRATION], eventPrefix: 'B7' });
  } catch (error) {
    const code = /^(B7_DB_|F22_)[A-Z0-9_]+$/.test(error.message ?? '') ? error.message : 'B7_DB_FAILED';
    console.error(JSON.stringify({ event: 'B7_DB_REJECTED', code, values: 'hidden', state: 'preserved' }));
    process.exitCode = 1;
  }
}
