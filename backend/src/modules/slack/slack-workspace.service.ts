import { Inject, Injectable, Optional } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { NOTIFICATION_WORKER, type NotificationWorkerConfig } from '../notifications/notification-config.js';
import type { Request } from 'express';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthError } from '../auth/auth-security.js';
import { BuildingService } from '../buildings/building.service.js';
import { SlackApiError, type SlackClient } from './slack-client.js';
import { SLACK_CLIENT, SLACK_CONFIG, envPrefix, type SlackConfig } from './slack-config.js';
import { channelIdInput, isUuid, noBody, sendFailure, SlackError, testMessageInput, TEST_MESSAGE_COOLDOWN_MS } from './slack-policy.js';

export const REQUIRED_SCOPES = ['chat:write', 'im:write', 'users:read', 'users:read.email', 'channels:read', 'groups:read'];
type StateRow = {
  status: string; teamName: string | null; missingScopes: string[]; disconnected: boolean; checkedAt: Date | null; version: number;
};

@Injectable()
export class SlackWorkspaceService {
  private readonly testSent = new Map<string, number>();

  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(BuildingService) private readonly gate: BuildingService,
    @Inject(SLACK_CONFIG) readonly config: SlackConfig,
    @Inject(SLACK_CLIENT) readonly client: SlackClient,
    @Optional() @Inject(NOTIFICATION_WORKER) private readonly scope?: NotificationWorkerConfig
  ) { }

  async state(): Promise<StateRow> {
    const row = await this.db.slackWorkspaceState.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
    return row;
  }

  view(row: StateRow) {
    const enabled = this.config.enabled;
    return {
      enabled,
      status: enabled ? row.status : 'NOT_CONFIGURED',
      envLabel: this.config.envLabel,
      teamName: enabled ? row.teamName : null,
      missingScopes: enabled ? row.missingScopes : [],
      disconnected: row.disconnected,
      checkedAt: row.checkedAt?.toISOString() ?? null
    };
  }

  available(row: StateRow): boolean {
    return this.config.enabled && !row.disconnected && row.status === 'CONNECTED';
  }

  // Throws the fixed public code when Slack cannot be used for an outgoing call.
  async requireReady(): Promise<StateRow> {
    const row = await this.state();
    if (row.disconnected) throw new SlackError('SLACK_DISCONNECTED', 409);
    if (!this.available(row)) throw new SlackError('SLACK_NOT_READY', 409);
    return row;
  }

  // A rejected token found while using Slack is recorded so the screen shows it without waiting for a manual check.
  async noteTokenInvalid(): Promise<void> {
    await this.db.slackWorkspaceState.updateMany({
      where: { id: 1, disconnected: false },
      data: { status: 'TOKEN_INVALID', teamName: null, missingScopes: [], checkedAt: new Date(), version: { increment: 1 } }
    });
  }

  async status(request: Request) {
    await this.gate.initial(request, true, false);
    return this.gate.safe(async () => this.view(await this.state()));
  }

  private async runCheck() {
    const checkedAt = new Date();
    let data: { status: string; teamId: string | null; teamName: string | null; botUserId: string | null; missingScopes: string[] };
    if (!this.config.enabled) {
      data = { status: 'NOT_CONFIGURED', teamId: null, teamName: null, botUserId: null, missingScopes: [] };
    } else {
      try {
        const info = await this.client.authTest();
        if (info.teamId !== this.config.teamId) {
          data = { status: 'WRONG_WORKSPACE', teamId: null, teamName: null, botUserId: null, missingScopes: [] };
        } else {
          const missing = REQUIRED_SCOPES.filter(scope => !info.scopes.includes(scope));
          data = {
            status: missing.length ? 'SCOPE_MISSING' : 'CONNECTED', teamId: info.teamId, teamName: info.teamName || null,
            botUserId: info.botUserId || null, missingScopes: missing
          };
        }
      } catch (error) {
        if (!(error instanceof SlackApiError)) throw error;
        if (error.kind === 'RATE_LIMITED') sendFailure(error);
        const status = error.kind === 'TOKEN_INVALID' ? 'TOKEN_INVALID' : error.kind === 'SCOPE_MISSING' ? 'SCOPE_MISSING' : 'UNREACHABLE';
        data = { status, teamId: null, teamName: null, botUserId: null, missingScopes: [] };
      }
    }
    await this.db.slackWorkspaceState.upsert({
      where: { id: 1 }, create: { id: 1, ...data, checkedAt },
      update: { ...data, checkedAt, version: { increment: 1 } }
    });
    return this.view(await this.state());
  }

  async check(request: Request) {
    await this.gate.initial(request, true, true);
    noBody(request);
    return this.gate.safe(async () => {
      if ((await this.state()).disconnected) throw new SlackError('SLACK_DISCONNECTED', 409);
      return this.runCheck();
    });
  }

  // Queued notifications are dropped (never sent later) when Slack is disconnected or reconnected.
  // Only this worker's event ids are touched when a QA scope is set.
  private async discardQueued(tx: Prisma.TransactionClient): Promise<void> {
    const ids = this.scope?.eventIds ? [...this.scope.eventIds] : null;
    const outbox = ids ? Prisma.sql`AND id = ANY(${ids}::uuid[])` : Prisma.empty;
    const deliveries = ids ? Prisma.sql`AND "eventId" = ANY(${ids}::uuid[])` : Prisma.empty;
    await tx.$executeRaw(Prisma.sql`UPDATE app.outbox_events SET state='SKIPPED' WHERE state='PENDING' ${outbox}`);
    // In-flight (PROCESSING) rows are closed too: their lease then fails to renew, so nothing is posted and no retry returns.
    await tx.$executeRaw(Prisma.sql`
      UPDATE app.notification_deliveries SET state='SKIPPED',"reasonCode"='SLACK_DISCONNECTED',"leaseUntil"=NULL
      WHERE state IN ('PENDING','RETRY_WAIT','PROCESSING') ${deliveries}
    `);
  }

  async disconnect(request: Request) {
    await this.gate.initial(request, true, true);
    noBody(request);
    return this.gate.safe(async () => {
      await this.db.$transaction(async tx => {
        await tx.slackWorkspaceState.upsert({ where: { id: 1 }, create: { id: 1, disconnected: true }, update: { disconnected: true, version: { increment: 1 } } });
        await this.discardQueued(tx);
      }, { timeout: 10000 });
      return this.view(await this.state());
    });
  }

  async reconnect(request: Request) {
    await this.gate.initial(request, true, true);
    noBody(request);
    return this.gate.safe(async () => {
      await this.db.$transaction(async tx => {
        // Same lock order as disconnect: state row, then outbox, then deliveries. Only a real disconnected state clears the queue.
        await tx.slackWorkspaceState.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
        const locked = (await tx.$queryRaw<{ disconnected: boolean }[]>`SELECT disconnected FROM app.slack_workspace_state WHERE id=1 FOR UPDATE`)[0];
        if (locked?.disconnected) await this.discardQueued(tx);
        await tx.slackWorkspaceState.upsert({ where: { id: 1 }, create: { id: 1 }, update: { disconnected: false, version: { increment: 1 } } });
      }, { timeout: 10000 });
      return this.runCheck();
    });
  }

  async lookup(request: Request, body: unknown) {
    await this.gate.initial(request, true, true);
    const channelId = channelIdInput(body);
    return this.gate.safe(async () => {
      await this.requireReady();
      try {
        const info = await this.client.conversationInfo(channelId);
        return { id: info.id, name: info.name, archived: info.archived, isMember: info.isMember, extShared: info.extShared };
      } catch (error) {
        throw await this.lookupFailure(error);
      }
    });
  }

  // conversations.info failures as public errors; shared with the settings save.
  async lookupFailure(error: unknown): Promise<unknown> {
    if (!(error instanceof SlackApiError)) return error;
    if (error.kind === 'CHANNEL_NOT_FOUND') return new SlackError('SLACK_CHANNEL_NOT_FOUND', 404);
    if (error.kind === 'TOKEN_INVALID') {
      await this.noteTokenInvalid();
      return new SlackError('SLACK_NOT_READY', 409);
    }
    if (error.kind === 'RATE_LIMITED') return new SlackError('SLACK_RATE_LIMITED', 429, { retryAfter: error.retryAfter ?? 30 }, error.retryAfter ?? 30);
    if (error.kind === 'SCOPE_MISSING') return new SlackError('SLACK_NOT_READY', 409);
    return new AuthError('SERVICE_NOT_READY', 503);
  }

  async testMessage(request: Request, body: unknown) {
    const actor = await this.gate.initial(request, true, true);
    const input = testMessageInput(body);
    return this.gate.safe(async () => {
      await this.requireReady();
      let channelId: string | null = null;
      if (input.target === 'BUILDING') {
        if (!isUuid(input.buildingId) || !await this.db.building.findUnique({ where: { id: input.buildingId }, select: { id: true } })) throw new AuthError('BUILDING_NOT_FOUND', 404);
        channelId = (await this.db.buildingSlackChannel.findUnique({ where: { buildingId: input.buildingId } }))?.channelId ?? null;
      }
      if (input.target === 'ADMIN') channelId = (await this.db.notificationSettings.findUnique({ where: { id: 1 } }))?.adminChannelId ?? null;
      if (input.target === 'DEFAULT_PUBLIC' || (input.target === 'BUILDING' && !channelId)) {
        channelId = (await this.db.notificationSettings.findUnique({ where: { id: 1 } }))?.defaultPublicChannelId ?? null;
      }
      if (!channelId) throw new SlackError('SLACK_CHANNEL_NOT_SET', 409);
      const now = Date.now();
      const last = this.testSent.get(actor.id);
      if (last !== undefined && now - last < TEST_MESSAGE_COOLDOWN_MS) {
        const retryAfter = Math.max(1, Math.ceil((TEST_MESSAGE_COOLDOWN_MS - (now - last)) / 1000));
        throw new SlackError('SLACK_TEST_RATE_LIMITED', 429, { retryAfter }, retryAfter);
      }
      this.testSent.set(actor.id, now);
      if (this.testSent.size > 1000) for (const [key, at] of this.testSent) if (now - at >= TEST_MESSAGE_COOLDOWN_MS) this.testSent.delete(key);
      try {
        await this.client.postMessage(channelId, `${envPrefix(this.config.envLabel)}연결 확인용 테스트 메시지입니다.`);
      } catch (error) {
        if (error instanceof SlackApiError && error.kind === 'TOKEN_INVALID') await this.noteTokenInvalid();
        sendFailure(error);
      }
      return { sentAt: new Date().toISOString() };
    });
  }
}
