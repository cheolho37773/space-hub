import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND } from './settings.mjs';
import { openF22Database } from './f22-fixture-support.mjs';
const mode = process.argv[2];
assert.ok(['before', 'after'].includes(mode));
const path = join(BACKEND, '.cache/F22-FLOOR/migration-before.json');
const client = await openF22Database({ requireApplied: mode === 'after', readOnly: true });
try {
  const snapshot = {};
  for (const table of ['operating_policies', 'operating_windows', 'operating_closures', 'operating_policy_events']) {
    // Hash operating metadata inside PostgreSQL; never emit raw rows.
    snapshot[table] = (await client.query(`SELECT count(*)::int AS count,
      md5(coalesce(string_agg(value,'' ORDER BY value),'')) AS signature FROM
      (SELECT md5((to_jsonb(t)-'floorId')::text) AS value FROM app.${table} t) q`)).rows[0];
  }
  snapshot.floors = (await client.query(`SELECT count(*)::int AS count,
    md5(coalesce(string_agg(id::text||':'||version::text||':'||status,'' ORDER BY id),'')) AS signature FROM app.floors`)).rows[0];
  for (const table of ['users', 'sessions', 'password_credentials', 'mfa_factors', 'auth_throttles', 'buildings', 'spaces']) {
    snapshot[table] = (await client.query(`SELECT count(*)::int AS count FROM app.${table}`)).rows[0];
  }
  if (mode === 'before') {
    mkdirSync(join(BACKEND, '.cache/F22-FLOOR'), { recursive: true, mode: 0o700 });
    writeFileSync(path, JSON.stringify(snapshot), { flag: 'wx', mode: 0o600 });
  } else {
    assert.deepEqual(snapshot, JSON.parse(readFileSync(path, 'utf8')));
    const result = await client.query('SELECT count(*)::int AS count FROM app.operating_policies WHERE "floorId" IS NOT NULL');
    assert.equal(result.rows[0].count, 0);
  }
  console.log(JSON.stringify({ event: 'F22_FLOOR_DB_PRESERVATION', mode, result: 'PASS', values: 'hidden' }));
} finally { await client.end(); }
