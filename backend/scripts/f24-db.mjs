import { runF22Database } from './f22-db.mjs';
export const F24_MIGRATION = '20261204010000_f24_timetable';
try {
  process.exitCode = await runF22Database(process.argv.slice(2), { pendingMigrations: [F24_MIGRATION], eventPrefix: 'F24' });
} catch (error) {
  const code = /^F22_DB_[A-Z0-9_]+$/.test(error.message ?? '') ? error.message.replace('F22_DB_', 'F24_DB_') : 'F24_DB_FAILED';
  console.error(JSON.stringify({ event: 'F24_DB_REJECTED', code, values: 'hidden', state: 'preserved' }));
  process.exitCode = 1;
}
