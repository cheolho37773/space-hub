import { Inject, Injectable, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service.js';

export const RETENTION_CLEANUP_ENABLED = Symbol('RETENTION_CLEANUP_ENABLED');
export const RETENTION_BATCH = 500;
const INTERVAL = 3_600_000;
const FIRST_RUN_DELAY = 60_000;

export type RetentionCounts = { sessions: number; throttles: number; slackChallenges: number };

// Hourly removal of temporary records that expired more than 24 hours ago, 500 rows per kind per run.
// Browser contexts, Google flows and login-method flows are already removed by their own services.
// Sessions that a reservation request still points to are kept, so no required record is lost to ON DELETE CASCADE.
@Injectable()
export class RetentionCleanupService implements OnModuleInit, OnApplicationShutdown {
  private timer?: ReturnType<typeof setInterval>;
  private first?: ReturnType<typeof setTimeout>;
  private running?: Promise<RetentionCounts | undefined>;
  private stopping = false;

  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(RETENTION_CLEANUP_ENABLED) private readonly enabled: boolean
  ) { }

  async runOnce(): Promise<RetentionCounts> {
    const sessions = await this.db.$executeRaw`
      DELETE FROM app.sessions WHERE id IN (
        SELECT s.id FROM app.sessions s
        WHERE s."absoluteExpiresAt" <= clock_timestamp() - interval '24 hours'
          AND NOT EXISTS (SELECT 1 FROM app.reservation_requests r WHERE r."sessionId"=s.id)
        ORDER BY s."absoluteExpiresAt",s.id LIMIT ${RETENTION_BATCH} FOR UPDATE OF s SKIP LOCKED)`;
    const throttles = await this.db.$executeRaw`
      DELETE FROM app.auth_throttles WHERE key IN (
        SELECT key FROM app.auth_throttles WHERE "expiresAt" <= clock_timestamp() - interval '24 hours'
        ORDER BY "expiresAt",key LIMIT ${RETENTION_BATCH} FOR UPDATE SKIP LOCKED)`;
    const slackChallenges = await this.db.$executeRaw`
      DELETE FROM app.slack_link_challenges WHERE id IN (
        SELECT id FROM app.slack_link_challenges WHERE "expiresAt" <= clock_timestamp() - interval '24 hours'
        ORDER BY "expiresAt",id LIMIT ${RETENTION_BATCH} FOR UPDATE SKIP LOCKED)`;
    return { sessions, throttles, slackChallenges };
  }

  private async tick(): Promise<RetentionCounts | undefined> {
    if (this.running || this.stopping) return undefined;
    this.running = this.runOnce().then(counts => {
      console.log(JSON.stringify({ event: 'RETENTION_CLEANUP', ...counts }));
      return counts;
    }, () => {
      console.error(JSON.stringify({ event: 'RETENTION_CLEANUP_FAILED', code: 'RETENTION_FAILED' }));
      return undefined;
    }).finally(() => { this.running = undefined; });
    return this.running;
  }

  onModuleInit(): void {
    if (!this.enabled) return;
    this.first = setTimeout(() => { void this.tick(); }, FIRST_RUN_DELAY);
    this.first.unref();
    this.timer = setInterval(() => { void this.tick(); }, INTERVAL);
    this.timer.unref();
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopping = true;
    if (this.first) clearTimeout(this.first);
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }
}
