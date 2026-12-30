import pg from 'pg';
import { PROFILES, profileOf } from '../../scripts/prod-settings.mjs';

// Exit codes shared by the production Jobs: 0 success, 1 other failure, 2 input error, 3 refused by policy.
export type JobExitCode = 0 | 1 | 2 | 3;
export type JobResult = { code: string; [key: string]: string | number | boolean };
export type JobEnv = Readonly<Record<string, string | undefined>>;

export class JobExit extends Error {
  constructor(readonly exitCode: JobExitCode, readonly code: string) {
    super(code);
    this.name = 'JobExit';
  }
}

export type JobProfile = 'live' | 'demo';
export const OWNER_DATABASE = Object.freeze({ port: '5432', user: 'space_hub_owner', database: 'space_hub' });

// The owner URL must match the platform values exactly; nothing from it is ever printed.
// Each Job belongs to one profile: a live Job refuses the demo database and the other way round.
export function ownerDatabaseConfig(env: JobEnv, profile: JobProfile = 'live'): pg.ClientConfig {
  if (profileOf(env) !== profile) throw new JobExit(3, 'PROFILE_MISMATCH');
  let url: URL;
  let user: string;
  let password: string;
  try {
    url = new URL(env.DATABASE_URL ?? '');
    user = decodeURIComponent(url.username);
    password = decodeURIComponent(url.password);
  } catch {
    throw new JobExit(2, 'DATABASE_URL_INVALID');
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hostname !== PROFILES[profile].databaseHost || url.port !== OWNER_DATABASE.port
    || user !== OWNER_DATABASE.user || url.pathname !== `/${OWNER_DATABASE.database}`
    || url.hash || url.searchParams.size !== 1 || url.searchParams.get('schema') !== 'app'
    || !password || /REPLACE_|CHANGE_ME|[\r\n\0]/i.test(password)) throw new JobExit(2, 'DATABASE_URL_INVALID');
  return {
    host: url.hostname,
    port: Number(url.port),
    user: OWNER_DATABASE.user,
    password,
    database: OWNER_DATABASE.database,
    connectionTimeoutMillis: 5000,
    statement_timeout: 15000,
    query_timeout: 20000,
    application_name: 'space-hub-job'
  };
}

export type JobContext = { client?: pg.Client; child?: { kill(signal?: NodeJS.Signals): unknown }; terminated: boolean };

export async function connectOwner(env: JobEnv, context: JobContext, profile: JobProfile = 'live'): Promise<pg.Client> {
  const client = new pg.Client(ownerDatabaseConfig(env, profile));
  client.on('error', () => { /* a dropped connection surfaces on the pending query */ });
  context.client = client;
  try {
    await client.connect();
  } catch {
    throw new JobExit(1, 'DATABASE_UNAVAILABLE');
  }
  return client;
}

export async function inTransaction<T>(client: pg.Client, work: () => Promise<T>): Promise<T> {
  await client.query('BEGIN');
  try {
    const result = await work();
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => { });
    throw error;
  }
}

const CONNECTION_CODES = new Set(['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'ECONNRESET', 'EAI_AGAIN', '57P01', '57P02', '57P03', '08006', '08001', '08003']);

export function describeFailure(error: unknown): { exitCode: JobExitCode; code: string } {
  if (error instanceof JobExit) return { exitCode: error.exitCode, code: error.code };
  const code = (error as { code?: unknown })?.code;
  if (typeof code === 'string' && CONNECTION_CODES.has(code)) return { exitCode: 1, code: 'DATABASE_UNAVAILABLE' };
  return { exitCode: 1, code: 'JOB_FAILED' };
}

export type Reporter = (line: string) => void;

// Runs one Job: prints a single JSON line with codes only and returns the process exit code.
export async function runJob(
  event: string,
  work: (context: JobContext) => Promise<JobResult>,
  options: { report?: Reporter; signals?: boolean } = {}
): Promise<JobExitCode> {
  const report = options.report ?? (line => console.log(line));
  const context: JobContext = { terminated: false };
  const onTerminate = () => {
    context.terminated = true;
    report(JSON.stringify({ event, code: 'TERMINATED', exit: 1 }));
    context.child?.kill('SIGTERM');
    void context.client?.end().catch(() => { });
    process.exit(1);
  };
  if (options.signals !== false) process.once('SIGTERM', onTerminate);
  try {
    const result = await work(context);
    report(JSON.stringify({ event, ...result, exit: 0 }));
    return 0;
  } catch (error) {
    const failure = describeFailure(error);
    report(JSON.stringify({ event, code: failure.code, exit: failure.exitCode }));
    return failure.exitCode;
  } finally {
    process.removeListener('SIGTERM', onTerminate);
    await context.client?.end().catch(() => { });
  }
}
