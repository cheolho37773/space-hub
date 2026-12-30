import type pg from 'pg';
import { buildDemoSample, type SampleStep } from '../modules/demo/demo-sample.js';
import { SAMPLE_PHOTO_IDS, samplePhoto } from '../modules/demo/demo-photos.js';
import { connectOwner, inTransaction, JobExit, type JobContext, type JobEnv, type JobResult } from './job-runtime.js';
import { runMigrate } from './migrate-job.js';

// Shared by both demo Jobs so a deployment and the hourly reset never overlap. Different from the lock Prisma uses.
const DEMO_LOCK = 7_309_170_922;
const MIGRATE_WAIT = 90_000;
const LOCK_WAIT = 40_000;
const RETRYABLE = new Set(['40P01', '55P03', '40001']);

// Every table is either kept or cleared; an unlisted table stops the reset. Cleared tables are ordered child first.
export const KEPT_TABLES = ['_prisma_migrations', 'amenities', 'auth_browser_contexts', 'auth_throttles', 'bootstrap_state', 'foundation_probe',
  'notification_event_rules', 'notification_settings', 'slack_workspace_state'] as const;
export const CLEARED_TABLES = [
  'space_occupancies', 'notification_deliveries', 'outbox_events', 'reservation_requests', 'reservation_changes', 'reservation_participants', 'reservations',
  'space_blocks', 'space_photos', 'photo_storage_objects', 'space_amenities', 'operating_windows', 'operating_closures', 'operating_policy_events', 'operating_policies',
  'space_events', 'spaces', 'floor_events', 'floors', 'building_events', 'building_slack_channels', 'buildings',
  'slack_member_links', 'slack_link_challenges', 'member_notification_prefs', 'notification_setting_events',
  'login_method_flows', 'login_method_operations', 'login_method_events', 'google_auth_flows', 'google_signup_proofs', 'account_events',
  'mfa_enrollments', 'mfa_recovery_codes', 'offline_mfa_recovery_requests', 'mfa_security_events', 'mfa_factors',
  'member_security_events', 'member_status_events', 'member_role_events', 'membership_review_events', 'membership_reviews',
  'password_reset_events', 'password_credentials', 'password_reset_requests', 'provider_identities', 'sessions', 'users'
] as const;

async function requireKnownTables(client: pg.Client): Promise<void> {
  const found = (await client.query<{ name: string }>("SELECT tablename AS name FROM pg_catalog.pg_tables WHERE schemaname='app'")).rows.map(row => row.name).sort();
  const known = [...KEPT_TABLES, ...CLEARED_TABLES].sort();
  if (found.length !== known.length || found.some((name, index) => name !== known[index])) throw new JobExit(3, 'UNKNOWN_TABLES');
}

// The last safety net: a database with any real-looking address is never cleared.
async function requireSyntheticMembers(client: pg.Client): Promise<void> {
  const other = await client.query("SELECT 1 FROM app.users WHERE email !~ '@([a-z0-9-]+[.])*example[.]invalid$' LIMIT 1");
  if (other.rowCount) throw new JobExit(3, 'NOT_DEMO_DATA');
}

async function insert(client: pg.Client, step: SampleStep): Promise<void> {
  if ('update' in step) {
    await client.query(step.update, step.values);
    return;
  }
  for (const row of step.rows) {
    const columns = Object.keys(row);
    await client.query(`INSERT INTO app.${step.table}(${columns.map(name => `"${name}"`).join(',')}) VALUES(${columns.map((_, index) => `$${index + 1}`).join(',')})`, Object.values(row));
  }
}

async function resetOnce(client: pg.Client, sizes: number[], now: Date): Promise<number> {
  return inTransaction(client, async () => {
    // Guests may be in the middle of a request that holds some rows and needs others. Waiting while holding table locks would
    // deadlock with them, so each attempt waits far less than the server's one-second deadlock check and then lets everything go.
    // EXCLUSIVE also keeps out row locks (SELECT ... FOR UPDATE); plain reads keep seeing the previous state until the commit.
    await client.query("SET LOCAL lock_timeout='200ms'");
    await client.query("SET LOCAL statement_timeout='20s'");
    await client.query(`LOCK TABLE ${[...CLEARED_TABLES].reverse().map(name => `app.${name}`).join(',')} IN EXCLUSIVE MODE`);
    await requireSyntheticMembers(client);
    let removed = 0;
    for (const table of CLEARED_TABLES) removed += (await client.query(`DELETE FROM app.${table}`)).rowCount ?? 0;
    for (const step of buildDemoSample(now, sizes)) await insert(client, step);
    return removed;
  });
}

export async function resetDemo(client: pg.Client, now = () => new Date()): Promise<JobResult> {
  await requireKnownTables(client);
  await requireSyntheticMembers(client);
  const sizes: number[] = [];
  for (const id of SAMPLE_PHOTO_IDS) sizes.push((await samplePhoto(id))!.length);
  const until = Date.now() + LOCK_WAIT;
  for (let attempt = 1; ; attempt++) {
    try {
      return { code: 'RESET', removed: await resetOnce(client, sizes, now()), attempts: attempt };
    } catch (error) {
      if (error instanceof JobExit) throw error;
      const state = String((error as { code?: unknown })?.code ?? '');
      if (Date.now() >= until || !RETRYABLE.has(state)) {
        // The five-character SQLSTATE names the kind of failure and carries no data.
        console.log(JSON.stringify({ step: 'demo-reset', state: 'failed', attempts: attempt, sqlState: /^[0-9A-Z]{5}$/.test(state) ? state : 'NONE' }));
        throw error;
      }
      await new Promise(resolve => setTimeout(resolve, 50 + Math.random() * 200));
    }
  }
}

async function tryLock(client: pg.Client): Promise<boolean> {
  return (await client.query<{ locked: boolean }>('SELECT pg_try_advisory_lock($1) AS locked', [DEMO_LOCK])).rows[0]!.locked;
}

// Hourly. A running deployment resets on its own, so there is nothing to wait for.
export async function runDemoReset(env: JobEnv, context: JobContext): Promise<JobResult> {
  const client = await connectOwner(env, context, 'demo');
  if (!await tryLock(client)) return { code: 'SKIPPED_BUSY' };
  return resetDemo(client);
}

// Deployment: migrations, then the sample data of this version. The lock ends with the connection.
export async function runDemoMigrate(env: JobEnv, context: JobContext, wait = MIGRATE_WAIT): Promise<JobResult> {
  const client = await connectOwner(env, context, 'demo');
  const until = Date.now() + wait;
  while (!await tryLock(client)) {
    if (Date.now() >= until) throw new JobExit(1, 'DEMO_LOCK_BUSY');
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  const migrated = await runMigrate(env, context, { profile: 'demo' });
  // Losing the lock connection cannot stop Prisma safely: a killed migration stays recorded as failed and blocks every later one.
  // The migration is allowed to finish, the Job then fails here and its retry finds nothing to migrate and resets.
  // An hourly reset that slipped in meanwhile is harmless: it is one transaction and refuses tables it does not know.
  await client.query('SELECT 1').catch(() => { throw new JobExit(1, 'DEMO_LOCK_LOST'); });
  const reset = await resetDemo(client);
  return { ...reset, code: migrated.code, applied: migrated.applied! };
}
