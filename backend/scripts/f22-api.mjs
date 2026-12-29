import { readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { BACKEND } from './settings.mjs';
import { createOperatingFixture } from './f22-qa-fixture.mjs';
import { openF22Database } from './f22-fixture-support.mjs';

try {
  const [command, target, path] = process.argv.slice(2);
  if (target !== 'dev') throw new Error();
  if (command === 'start' && process.argv.length === 4) {
    let fixture;
    let preparing;
    let stopping = false;
    const close = async () => {
      if (stopping) return;
      stopping = true;
      try {
        fixture ??= await preparing;
        await fixture.close();
        console.log(JSON.stringify({ event: 'F22_API_STOPPED', cleanupComplete: true, values: 'hidden' }));
      } catch {
        console.error(JSON.stringify({ event: 'F22_API_CLEANUP_FAILED', manifestPath: fixture?.manifestPath ?? null, values: 'hidden' }));
        process.exitCode = 1;
      }
    };
    process.once('SIGTERM', () => { void close(); });
    process.once('SIGINT', () => { void close(); });
    preparing = createOperatingFixture();
    fixture = await preparing;
    if (!stopping) {
      console.log(JSON.stringify({ event: 'F22_API_READY', manifestPath: fixture.manifestPath, baseUrl: fixture.baseUrl,
        pid: process.pid, cwd: process.cwd(), syntheticOnly: true, realAuthGate: true, cleanupOwnedOnly: true, resourceRateOptIn: true, values: 'hidden' }));
    }
  } else if (command === 'residual' && process.argv.length === 5) {
    const full = resolve(path);
    if (!full.startsWith(resolve(BACKEND, '.cache/F22') + sep) || !full.endsWith(sep + 'manifest.json')) throw new Error();
    // Inspect the existing file mode without printing credentials or regenerating it.
    const { lstatSync } = await import('node:fs');
    const stat = lstatSync(full);
    if (!stat.isFile() || stat.isSymbolicLink() || (stat.mode & 0o777) !== 0o600) throw new Error();
    const manifest = JSON.parse(readFileSync(full, 'utf8'));
    if (manifest.version !== 1 || !/^f22-[0-9a-f-]{36}$/.test(manifest.namespace)) throw new Error();
    const client = await openF22Database({ readOnly: true });
    try {
      const remaining = (await client.query(`SELECT
        (SELECT count(*)::int FROM app.users WHERE id=ANY($1::uuid[])) AS users,
        (SELECT count(*)::int FROM app.sessions WHERE "userId"=ANY($1::uuid[])) AS sessions,
        (SELECT count(*)::int FROM app.mfa_factors WHERE "userId"=ANY($1::uuid[])) AS factors,
        (SELECT count(*)::int FROM app.password_credentials WHERE "userId"=ANY($1::uuid[])) AS credentials,
        (SELECT count(*)::int FROM app.buildings WHERE id=ANY($2::uuid[])) AS buildings,
        (SELECT count(*)::int FROM app.floors WHERE id=ANY($3::uuid[])) AS floors,
        (SELECT count(*)::int FROM app.spaces WHERE id=ANY($4::uuid[])) AS spaces,
        (SELECT count(*)::int FROM app.operating_policies WHERE "buildingId"=ANY($2::uuid[]) OR "spaceId"=ANY($4::uuid[])) AS policies,
        (SELECT count(*)::int FROM app.operating_windows WHERE "policyId" IN (SELECT id FROM app.operating_policies WHERE "buildingId"=ANY($2::uuid[]) OR "spaceId"=ANY($4::uuid[]))) AS windows,
        (SELECT count(*)::int FROM app.operating_closures WHERE "policyId" IN (SELECT id FROM app.operating_policies WHERE "buildingId"=ANY($2::uuid[]) OR "spaceId"=ANY($4::uuid[]))) AS closures,
        (SELECT count(*)::int FROM app.operating_policy_events WHERE "actorUserId"=ANY($1::uuid[])) AS events`,
      [manifest.owned.userIds, manifest.owned.buildingIds, manifest.owned.floorIds, manifest.owned.spaceIds])).rows[0];
      console.log(JSON.stringify({ event: 'F22_FIXTURE_RESIDUAL', remaining, clean: Object.values(remaining).every(value => value === 0), values: 'hidden' }));
      if (Object.values(remaining).some(value => value !== 0)) process.exitCode = 1;
    } finally { await client.end(); }
  } else throw new Error();
} catch {
  console.error(JSON.stringify({ event: 'F22_API_REJECTED', values: 'hidden', state: 'preserved' }));
  process.exitCode = 1;
}
