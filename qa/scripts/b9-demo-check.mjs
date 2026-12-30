// B9 demo service check on disposable containers. Usage: node qa/scripts/b9-demo-check.mjs [--backend <image>]
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { docker, dockerRun, hex, lastJson, until } from './lib/b7-containers.mjs';
import { createB9 } from './lib/b9-env.mjs';

const at = process.argv.indexOf('--backend');
const env = createB9(at > 0 ? process.argv[at + 1] : 'space-hub-backend:b9');
const { live, demo } = env.sides;
// --load <guests> and --rounds <resets> make the concurrent part harder than the CI default.
const number = (name, fallback) => { const at = process.argv.indexOf(`--${name}`); return at > 0 ? Number(process.argv[at + 1]) : fallback; };
const LOAD = number('load', 6), ROUNDS = number('rounds', 4);
let passed = 0, ipTail = 0;
const check = async (name, work) => { await work(); passed++; console.log(`PASS ${name}`); };
const freshIp = () => `198.51.100.${++ipTail}`;
const see = (response, status, code) => { assert.equal(response.status, status, `${status} expected, got ${response.status} ${response.code ?? ''}`); if (code) assert.equal(response.code, code); return response; };

async function visitor(side, ip = freshIp()) {
  const client = env.client(side, ip);
  see(await client.request('auth/session'), 200);
  return client;
}
async function guest(role) {
  const client = await visitor(demo);
  client.me = see(await client.request('demo/enter', 'POST', { role }), 200).body;
  return client;
}
const tomorrow = new Date(Date.now() + 9 * 3_600_000 + 86_400_000).toISOString().slice(0, 10);
const slot = (from, until) => ({ startAt: `${tomorrow}T${from}:00+09:00`, endAt: `${tomorrow}T${until}:00+09:00` });
const reserve = (client, space, value) => client.request(`spaces/${space}/reservations`, 'POST', value, { 'Idempotency-Key': randomUUID() });

async function main() {
  env.network();
  await Promise.all([env.startDatabase(live), env.startDatabase(demo)]);
  await check('migrations run on both databases', async () => {
    assert.equal(env.job('dist/scripts/prod-migrate.js', { DATABASE_URL: live.ownerUrl }).status, 0);
    prepareDemo();
  });
  await env.startApi(live);
  await env.startApi(demo);

  await check('live: no guest entry, no demo marker in the session answer', async () => {
    const client = await visitor(live);
    see(await client.request('demo/enter', 'POST', { role: 'OPERATOR' }), 404);
    assert.equal('demo' in (await client.request('auth/session')).body, false);
    assert.equal(env.sql(live, 'SELECT count(*) FROM app.users'), '0');
  });

  const member = await guest('MEMBER'), operator = await guest('OPERATOR');
  await check('demo: member and operator enter without an account; the reset time is announced', async () => {
    assert.deepEqual([member.me.access, member.me.user.role, member.me.mfa.required], ['MEMBER', 'MEMBER', false]);
    assert.deepEqual([operator.me.user.role, operator.me.mfa.verified, operator.me.mfa.freshnessPolicy], ['SUPER_ADMIN', true, 'DEMO_SESSION']);
    assert.equal(operator.me.mfa.freshUntil, operator.me.session.absoluteExpiresAt);
    assert.match(member.me.user.name, /^게스트 \d{4}$/);
    const anonymous = (await (await visitor(demo)).request('auth/session')).body;
    assert.equal(anonymous.access, 'ANONYMOUS');
    assert.ok(Date.parse(anonymous.demo.nextResetAt) > Date.now());
  });

  const ids = {};
  await check('operator: creates, edits and deletes places, also long after entering', async () => {
    env.sql(demo, `UPDATE app.sessions SET "mfaVerifiedAt"="mfaVerifiedAt" - interval '20 minutes' WHERE "mfaVerifiedAt" IS NOT NULL`);
    const building = see(await operator.request('admin/buildings', 'POST', { name: `B9-${hex(3)}` }), 201).body;
    ids.building = building.id ?? building.building?.id;
    const floor = see(await operator.request(`admin/buildings/${ids.building}/floors`, 'POST', { name: '1F', sortOrder: 1 }), 201).body;
    ids.floor = floor.id ?? floor.floor?.id;
    const policy = see(await operator.request(`admin/buildings/${ids.building}/operating-policy`), 200);
    const windows = Array.from({ length: 7 }, (_, weekday) => ({ weekday, start: '00:00', end: '24:00' }));
    see(await operator.request(`admin/buildings/${ids.building}/operating-policy`, 'PUT', { expectedVersion: policy.body.version ?? 0, mode: 'WEEKLY', windows }), 200);
    const space = see(await operator.request(`admin/buildings/${ids.building}/floors/${ids.floor}/spaces`, 'POST', { name: 'Room', type: 'MEETING_ROOM', capacity: 6, guide: null, amenityIds: [] }), 201).body;
    ids.space = space.id ?? space.space?.id;
    const spare = see(await operator.request('admin/buildings', 'POST', { name: `B9-${hex(3)}` }), 201).body;
    const path = `admin/buildings/${spare.id ?? spare.building?.id}`;
    const preview = see(await operator.request(`${path}/deletion-preview`), 200);
    see(await operator.request(path, 'DELETE', { confirmationToken: preview.body.confirmationToken }), 204);
  });

  await check('member: books, is refused an overlap, cancels; operator sees and cancels guest bookings', async () => {
    const first = see(await reserve(member, ids.space, { title: 'demo', ...slot('10:00', '11:00') }), 201);
    see(await reserve(await guest('MEMBER'), ids.space, { title: 'demo', ...slot('10:30', '11:30') }), 409, 'SPACE_TIME_CONFLICT');
    see(await member.request('admin/reservations'), 403);
    see(await member.request('me/reservations'), 200);
    const listed = see(await operator.request(`admin/reservations?buildingId=${ids.building}&from=${tomorrow}&to=${tomorrow}`), 200);
    assert.ok(JSON.stringify(listed.body).includes(first.body.reservationId));
    see(await member.request(`reservations/${first.body.reservationId}/cancel`, 'POST', { version: 1 }), 200);
  });

  await check('closed features answer DEMO_DISABLED for guests and visitors', async () => {
    const outside = await visitor(demo);
    for (const [path, body] of [['auth/login', { email: 'a@example.invalid', password: 'x' }], ['auth/signup', {}], ['auth/google/start', {}], ['auth/password-reset-requests', {}]]) {
      see(await outside.request(path, 'POST', body), 403, 'DEMO_DISABLED');
    }
    see(await member.request('auth/password/change', 'POST', {}), 403, 'DEMO_DISABLED');
    see(await operator.request('admin/slack/status'), 403, 'DEMO_DISABLED');
    see(await operator.request('admin/notification-settings', 'PUT', {}), 403, 'DEMO_DISABLED');
    see(await operator.request(`admin/buildings/${ids.building}/floors/${ids.floor}/spaces/${ids.space}/photos`, 'POST', {}), 403, 'DEMO_DISABLED');
  });

  await check('an operator cannot suspend or change another guest', async () => {
    for (const [action, body] of [['suspend', { expectedVersion: 1, reason: 'demo' }], ['role', { expectedVersion: 1, role: 'MEMBER', reason: 'demo' }]]) {
      see(await operator.request(`admin/members/${member.me.user.id}/${action}`, 'POST', body), 403, 'DEMO_DISABLED');
    }
    see(await member.request('auth/account/profile'), 200);
  });

  await check('switching the role ends the previous session', async () => {
    const client = await guest('MEMBER');
    const before = { cookies: { ...client.session.cookies }, csrf: client.session.csrf };
    const next = see(await client.request('demo/enter', 'POST', { role: 'OPERATOR' }), 200).body;
    assert.equal(next.user.role, 'SUPER_ADMIN');
    see(await env.client(demo, freshIp(), before).request('auth/account/profile'), 401);
    see(await client.request('admin/buildings'), 200);
    see(await client.request('auth/logout', 'POST'), 204);
    see(await client.request('demo/enter', 'POST', { role: 'MEMBER' }, { 'X-CSRF-Token': 'A'.repeat(43) }), 403, 'CSRF_INVALID');
    see(await client.request('auth/session'), 200);
    see(await client.request('demo/enter', 'POST', { role: 'MEMBER' }), 200);
  });

  await check('entry checks origin, CSRF and input', async () => {
    const client = await visitor(demo);
    see(await client.request('demo/enter', 'POST', { role: 'MEMBER' }, { Origin: 'https://evil.example' }), 403, 'ORIGIN_FORBIDDEN');
    see(await client.request('demo/enter', 'POST', { role: 'MEMBER' }, { 'X-CSRF-Token': 'A'.repeat(43) }), 403, 'CSRF_INVALID');
    see(await client.request('demo/enter', 'POST', { role: 'SUPER_ADMIN' }), 400, 'VALIDATION_FAILED');
  });

  await check('a demo session is worthless on the live service', async () => {
    const stolen = { cookies: { ...operator.session.cookies }, csrf: operator.session.csrf };
    see(await env.client(live, freshIp(), stolen).request('auth/account/profile'), 401);
  });

  await check('visitors see the sample: places, photos, applicants, member actions', async () => {
    const buildings = see(await member.request('buildings'), 200).body.items;
    assert.ok(['한빛 본관', '누리 별관'].every(name => buildings.some(item => item.name === name)));
    const photos = `buildings/${SAMPLE.building}/floors/${SAMPLE.floor}/spaces/${SAMPLE.space}/photos`;
    const list = see(await member.request(photos), 200).body.photos;
    assert.equal(list.length, 2);
    for (const photo of list) for (let time = 0; time < 2; time++) {
      const image = await member.raw(photo.contentUrl.replace('/api/', ''));
      assert.deepEqual([image.status, image.headers['content-type'], image.raw.length], [200, 'image/webp', photo.byteSize]);
      assert.equal(image.raw.subarray(8, 12).toString(), 'WEBP');
    }
    const applicants = see(await operator.request('admin/membership-applications?status=PENDING&limit=20'), 200).body.items;
    assert.equal(applicants.length, 2);
    see(await operator.request(`admin/membership-applications/${applicants[0].id}/approve`, 'POST', { expectedVersion: applicants[0].version }), 200);
    see(await operator.request(`admin/members/${SAMPLE.member}`), 200);
    see(await operator.request(`admin/members/${SAMPLE.member}/suspend`, 'POST', { expectedVersion: 1, reason: 'demo' }), 200);
    see(await operator.request(`admin/members/${SAMPLE.admin}/suspend`, 'POST', { expectedVersion: 1, reason: 'demo' }), 403, 'DEMO_DISABLED');
  });

  await resetChecks(member, operator);

  if (LOAD <= 6) await check('entry is limited to 30 per address in 15 minutes', async () => {
    const left = 900_000 - Date.now() % 900_000;
    if (left < 60_000) await new Promise(resolve => setTimeout(resolve, left + 1000));
    const ip = freshIp();
    for (let index = 0; index < 30; index++) see(await (await visitor(demo, ip)).request('demo/enter', 'POST', { role: 'MEMBER' }), 200);
    see(await (await visitor(demo, ip)).request('demo/enter', 'POST', { role: 'MEMBER' }), 429, 'AUTH_RATE_LIMITED');
    expectReset(reset());
    see(await (await visitor(demo, ip)).request('demo/enter', 'POST', { role: 'MEMBER' }), 429, 'AUTH_RATE_LIMITED');
    await guest('MEMBER');
  });

  await check('logs hold no secret, address or guest e-mail', async () => {
    const text = env.logs(demo) + env.logs(live);
    assert.equal(env.run.leaks(text), false);
    assert.equal(/198\.51\.100\.|example\.invalid/.test(text), false);
  });
}

const SAMPLE = {
  building: '40000000-0000-4000-8000-000000000001', floor: '40000000-0000-4000-8000-000000000011', space: '40000000-0000-4000-8000-000000000101',
  member: '20000000-0000-4000-8000-000000000003', admin: '20000000-0000-4000-8000-000000000001'
};
const demoJob = { DATABASE_URL: demo.ownerUrl, APP_PROFILE: 'demo' };
const reset = () => env.job('dist/scripts/demo-reset.js', demoJob);
const expectJob = (result, status, code) => { assert.deepEqual([result.status, lastJson(result.stdout).code], [status, code], env.run.scrub(result.stdout.slice(-400))); return lastJson(result.stdout); };
const expectReset = result => expectJob(result, 0, 'RESET');

// Everything a visitor can change, without the moving dates.
const state = () => env.sql(demo, `SELECT md5(string_agg(line,'|' ORDER BY line)) || ' ' || count(*) FROM (
  SELECT 'u'||id||email||name||status||role||"statusVersion" AS line FROM app.users
  UNION ALL SELECT 'm'||id||status||version FROM app.membership_reviews
  UNION ALL SELECT 'b'||id||name||status||version FROM app.buildings UNION ALL SELECT 'f'||id||name||status||version FROM app.floors
  UNION ALL SELECT 's'||id||name||status||version||"photoSet"||"amenitySet" FROM app.spaces UNION ALL SELECT 'p'||id||"byteSize" FROM app.space_photos
  UNION ALL SELECT 'r'||id||title||status||version FROM app.reservations UNION ALL SELECT 'o'||COALESCE("reservationId","blockId") FROM app.space_occupancies
  UNION ALL SELECT 'w'||"policyId"||weekday||"startMinute" FROM app.operating_windows UNION ALL SELECT 'x'||id FROM app.sessions) AS all_rows`);

async function resetChecks(member, operator) {
  await check('reset restores the sample exactly, twice, and ends every guest session', async () => {
    const changed = state();
    expectReset(reset());
    const sample = state();
    assert.notEqual(changed, sample);
    assert.equal(env.sql(demo, "SELECT count(*) FROM app.users WHERE email LIKE '%@guest.example.invalid'"), '0');
    see(await member.request('auth/account/profile'), 401);
    see(await operator.request('admin/buildings'), 401);
    see(await member.request('auth/session'), 200);
    see(await member.request('demo/enter', 'POST', { role: 'MEMBER' }), 200);
    see(await member.request('buildings'), 200);
    expectReset(reset());
    assert.equal(state(), sample);
  });

  await check('reset refuses missing or foreign settings, real addresses and unknown tables without changing anything', async () => {
    await guest('MEMBER');
    const before = state();
    expectJob(env.job('dist/scripts/demo-reset.js', { DATABASE_URL: demo.ownerUrl }), 3, 'PROFILE_MISMATCH');
    expectJob(env.job('dist/scripts/demo-migrate.js', { DATABASE_URL: demo.ownerUrl }), 3, 'PROFILE_MISMATCH');
    expectJob(env.job('dist/scripts/demo-reset.js', { DATABASE_URL: live.ownerUrl, APP_PROFILE: 'demo' }), 2, 'DATABASE_URL_INVALID');
    expectJob(env.job('dist/scripts/prod-migrate.js', demoJob), 3, 'PROFILE_MISMATCH');

    env.sql(demo, `UPDATE app.users SET email='someone@company.example' WHERE id='${SAMPLE.member}'`);
    const real = state();
    expectJob(reset(), 3, 'NOT_DEMO_DATA');
    expectJob(env.job('dist/scripts/demo-migrate.js', demoJob), 3, 'NOT_DEMO_DATA');
    assert.equal(state(), real);
    env.sql(demo, `UPDATE app.users SET email='member2@sample.example.invalid' WHERE id='${SAMPLE.member}'`);

    env.sql(demo, 'CREATE TABLE app.something_new(id int)');
    expectJob(reset(), 3, 'UNKNOWN_TABLES');
    env.sql(demo, 'ALTER TABLE app.something_new SET SCHEMA public');
    assert.equal(state(), before);
  });

  await check('a failure half way keeps the previous state', async () => {
    const before = state();
    env.sql(demo, `ALTER TABLE app.space_blocks ADD CONSTRAINT qa_fail CHECK (reason='never') NOT VALID`);
    expectJob(reset(), 1, 'JOB_FAILED');
    assert.equal(state(), before);
    env.sql(demo, 'ALTER TABLE app.space_blocks DROP CONSTRAINT qa_fail');
    expectReset(reset());
  });

  await check('deployment and hourly reset exclude each other; a killed Job frees the lock', async () => {
    const hold = seconds => docker(['exec', '-d', demo.pg, 'psql', '-U', 'space_hub_owner', '-d', 'space_hub', '-c', `SET application_name='qa_hold'`, '-c', 'SELECT pg_advisory_lock(7309170922)', '-c', `SELECT pg_sleep(${seconds})`]);
    const held = () => until('LOCK', () => env.sql(demo, "SELECT count(*) FROM pg_locks WHERE locktype='advisory' AND granted") !== '0', 20, 200);
    hold(9);
    await held();
    expectJob(reset(), 0, 'SKIPPED_BUSY');
    const waited = Date.now();
    expectJob(env.job('dist/scripts/demo-migrate.js', demoJob), 0, 'NO_CHANGE');
    assert.ok(Date.now() - waited > 2000);
    hold(120);
    await held();
    env.sql(demo, "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name='qa_hold'");
    expectReset(reset());
  });

  await check('a deployment that loses its lock connection fails clearly, and its retry succeeds', async () => {
    const running = env.jobAsync('dist/scripts/demo-migrate.js', demoJob);
    const holder = "SELECT pid FROM pg_locks WHERE locktype='advisory' AND granted AND objid=(7309170922 & 4294967295)::bigint::oid";
    await until('MIGRATE_LOCK', () => env.sql(demo, holder) !== '', 100, 50);
    env.sql(demo, `SELECT pg_terminate_backend(pid) FROM (${holder}) AS owner`);
    expectJob(await running, 1, 'DEMO_LOCK_LOST');
    expectJob(env.job('dist/scripts/demo-migrate.js', demoJob), 0, 'NO_CHANGE');
    assert.equal(env.sql(demo, 'SELECT count(*) FROM app._prisma_migrations WHERE finished_at IS NULL'), '0');
  });

  await check('guests keep working while resets run; the service recovers and ends in the sample state', async () => {
    let stop = false;
    const seen = new Map();
    const work = Array.from({ length: LOAD }, async (_, index) => {
      const client = env.client(demo, `192.0.2.${index + 1}`);
      while (!stop) {
        // Enters only when the reset has ended the visit, as a person would.
        const inside = (await client.request('auth/session')).body?.user;
        const steps = [
          ...(inside ? [] : [() => client.request('demo/enter', 'POST', { role: index % 2 ? 'OPERATOR' : 'MEMBER' })]), () => client.request('buildings'),
          () => reserve(client, SAMPLE.space, { title: 'load', ...slot(`${String(17 + index % 3).padStart(2, '0')}:00`, `${String(17 + index % 3).padStart(2, '0')}:30`) }),
          ...(index % 2 ? [() => client.request('admin/buildings', 'POST', { name: `LOAD-${hex(4)}` })] : [])
        ];
        for (const step of steps) { const { status } = await step(); seen.set(status, (seen.get(status) ?? 0) + 1); }
        await new Promise(resolve => setTimeout(resolve, LOAD > 6 ? 20 : 400));
      }
    });
    const attempts = [];
    try {
      for (let round = 0; round < ROUNDS; round++) attempts.push(expectReset(await env.jobAsync('dist/scripts/demo-reset.js', demoJob)).attempts);
    } finally {
      stop = true;
      await Promise.all(work);
    }
    console.log('  answers during resets', JSON.stringify(Object.fromEntries(seen)), 'lock attempts', attempts.join(','));
    assert.equal(seen.has(500), false);
    expectReset(reset());
    const sample = state();
    expectReset(reset());
    assert.equal(state(), sample);
    // The heavy mode uses up the entry limit, which the default mode checks on its own.
    if (LOAD <= 6) await guest('OPERATOR');
  });
}

function prepareDemo() {
  const result = env.job('dist/scripts/demo-migrate.js', { DATABASE_URL: demo.ownerUrl, APP_PROFILE: 'demo' });
  assert.equal(result.status, 0, env.run.scrub(result.stdout.slice(-300) + result.stderr.slice(-300)));
  return lastJson(result.stdout);
}

try {
  await main();
  console.log(`RESULT ${passed} checks passed`);
} catch (error) {
  console.error('FAILED:', env.run.scrub(error?.stack ?? String(error)));
  // Synthetic data only: the database's own message shows which rule a sample row broke.
  try { console.error(env.run.scrub(docker(['exec', demo.pg, 'true']) + dockerRun(['logs', '--tail', '40', demo.pg]).stderr.split('\n').filter(line => /ERROR|DETAIL|CONTEXT/.test(line)).slice(-6).join('\n').slice(0, 1500))); } catch { /* no database */ }
  process.exitCode = 1;
} finally {
  env.run.cleanup();
  console.log('leftovers:', env.run.leftovers());
}
