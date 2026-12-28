import { randomUUID } from 'node:crypto';
import { Inject, Injectable, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AUTH_CONFIG, type AuthConfig } from '../auth/auth-security.js';
import { SlackApiError } from '../slack/slack-client.js';
import { SLACK_CONFIG, type SlackConfig } from '../slack/slack-config.js';
import { NOTIFICATION_EVENTS, type NotificationEvent } from '../slack/slack-policy.js';
import { DEFAULT_NOTIFICATION_WORKER, NOTIFICATION_WORKER, type NotificationWorkerConfig } from './notification-config.js';
import { SlackWorkspaceService } from '../slack/slack-workspace.service.js';
import { buildMessage } from './notification-message.js';
import {
  LEASE_SECONDS, STALE_HOURS, planDeliveries, raisesFailureNotice, retryOutcome, rosterAtEvent, skipReason, workspaceGate,
  type OutboxKind, type RuleSet
} from './notification-policy.js';

export { DEFAULT_NOTIFICATION_WORKER, NOTIFICATION_WORKER, type NotificationWorkerConfig };

const TICK_MS = 5000;
const EXPAND_LIMIT = 50;
// One delivery per claim: the 60 s lease then only has to cover that single send.
const CLAIM_LIMIT = 1;
const ROUNDS_PER_TICK = 30;
const CHANNEL_GAP_MS = 1000;
const EVENT_SET = new Set<string>(NOTIFICATION_EVENTS);

type Outcome =
  | { state: 'LOST' }
  | { state: 'SENT' }
  | { state: 'SKIPPED'; reason: string }
  | { state: 'RETRY_WAIT'; reason: string; delaySeconds: number }
  | { state: 'FAILED'; reason: string };
type DeliveryRow = Prisma.NotificationDeliveryGetPayload<{ include: { outbox: true } }>;
type Prepared = { outcome: Outcome } | { text: string; channelId: string | null; slackUserId: string | null };
type Claimed = { id: string; leaseUntil: Date };
type Rules = Partial<Record<NotificationEvent, RuleSet>>;
type EventRow = {
  id: string; kind: string; version: number; reservationId: string | null; reviewId: string | null;
  addedMemberIds: string[]; removedMemberIds: string[]; notifyChanged: boolean; batchId: string | null; stale: boolean; now: Date;
};
const sleep = (ms: number) => new Promise<void>(done => setTimeout(done, ms));

@Injectable()
export class NotificationDeliveryService implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  private stopping = false;
  private work: Promise<unknown> = Promise.resolve();
  private failures = 0;
  private readonly lastPost = new Map<string, number>();

  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(SlackWorkspaceService) private readonly workspace: SlackWorkspaceService,
    @Inject(SLACK_CONFIG) private readonly config: SlackConfig,
    @Inject(AUTH_CONFIG) private readonly auth: AuthConfig,
    @Inject(NOTIFICATION_WORKER) private readonly scope: NotificationWorkerConfig
  ) { }

  onApplicationBootstrap(): void {
    if (!this.scope.timer) return;
    this.timer = setInterval(() => { if (!this.running) this.work = this.runOnce(); }, TICK_MS);
    this.timer.unref();
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    await this.work;
  }

  private eventScope(column: Prisma.Sql): Prisma.Sql {
    return this.scope.eventIds ? Prisma.sql`AND ${column} = ANY(${[...this.scope.eventIds]}::uuid[])` : Prisma.empty;
  }

  // One pass: expand pending events, then send due deliveries. Safe to call from several processes at once.
  async runOnce(): Promise<{ expanded: number; processed: number }> {
    if (this.running) return { expanded: 0, processed: 0 };
    this.running = true;
    let expanded = 0, processed = 0;
    try {
      for (let round = 0; round < ROUNDS_PER_TICK && !this.stopping; round++) {
        const state = await this.workspace.state();
        const gate = workspaceGate(this.config.enabled, state.disconnected, state.status);
        const events = await this.expandBatch(gate.action === 'SKIP');
        await this.recoverExhausted();
        const claimed = await this.claim();
        for (const item of claimed) {
          if (this.stopping) break;
          await this.deliver(item);
        }
        expanded += events;
        processed += claimed.length;
        if (events < EXPAND_LIMIT && claimed.length < CLAIM_LIMIT) break;
      }
      this.failures = 0;
    } catch {
      this.failures++;
      if (this.failures === 1) console.error(JSON.stringify({ event: 'NOTIFICATION_WORKER_FAILED', code: 'NOTIFICATION_WORKER_UNAVAILABLE' }));
    } finally {
      this.running = false;
    }
    return { expanded, processed };
  }

  // ---- expansion -------------------------------------------------------------------------------------------------

  private async expandBatch(discard: boolean): Promise<number> {
    let count = 0;
    while (count < EXPAND_LIMIT && !this.stopping) {
      const found = await this.db.$transaction(async tx => {
        const rows = await tx.$queryRaw<EventRow[]>(Prisma.sql`
          SELECT id,kind,version,"reservationId","reviewId","addedMemberIds"::text[] AS "addedMemberIds",
            "removedMemberIds"::text[] AS "removedMemberIds","notifyChanged","batchId",clock_timestamp() AS now,
            ("createdAt" < clock_timestamp() - make_interval(hours => ${STALE_HOURS}::int)) AS stale
          FROM app.outbox_events WHERE state='PENDING' ${this.eventScope(Prisma.sql`id`)}
          ORDER BY "createdAt",id LIMIT 1 FOR UPDATE SKIP LOCKED
        `);
        const row = rows[0];
        if (!row) return false;
        const rows2 = !discard && !row.stale ? await this.plan(tx, row) : [];
        if (rows2.length) {
          // Due time comes from the database clock that claim() compares with; the client default would follow the host clock.
          await tx.notificationDelivery.createMany({ data: rows2.map(item => ({ id: randomUUID(), eventId: row.id, nextAttemptAt: row.now, ...item })), skipDuplicates: true });
        }
        await tx.outboxEvent.updateMany({ where: { id: row.id, state: 'PENDING' }, data: { state: rows2.length ? 'EXPANDED' : 'SKIPPED' } });
        return true;
      }, { timeout: 10000 });
      if (!found) break;
      count++;
    }
    return count;
  }

  private async rules(tx: Prisma.TransactionClient | PrismaService): Promise<Rules> {
    const rules: Rules = {};
    for (const row of await tx.notificationEventRule.findMany()) {
      if (EVENT_SET.has(row.event)) rules[row.event as NotificationEvent] = { dm: row.dm, publicChannel: row.publicChannel, adminChannel: row.adminChannel };
    }
    return rules;
  }

  private async plan(tx: Prisma.TransactionClient, row: EventRow) {
    const settings = await tx.notificationSettings.findUnique({ where: { id: 1 } });
    const base = {
      eventId: row.id, kind: row.kind as OutboxKind, notifyChanged: row.notifyChanged, addedMemberIds: row.addedMemberIds,
      removedMemberIds: row.removedMemberIds, batchId: row.batchId, cancelSource: null as string | null,
      organizerId: null as string | null, memberIds: [] as string[], reviewUserId: null as string | null,
      rules: await this.rules(tx), publicChannelId: settings?.defaultPublicChannelId ?? null, adminChannelId: settings?.adminChannelId ?? null
    };
    if (row.reservationId) {
      const reservation = await tx.reservation.findUnique({ where: { id: row.reservationId }, select: {
        organizerId: true, cancelSource: true,
        space: { select: { floor: { select: { buildingId: true } } } },
        participants: { where: { kind: 'MEMBER' }, select: { memberId: true } }
      } });
      if (!reservation) return [];
      const building = await tx.buildingSlackChannel.findUnique({ where: { buildingId: reservation.space.floor.buildingId } });
      base.organizerId = reservation.organizerId;
      base.cancelSource = reservation.cancelSource;
      const current = reservation.participants.map(item => item.memberId).filter((id): id is string => id !== null);
      const later = await tx.outboxEvent.findMany({
        where: { reservationId: row.reservationId, kind: 'RESERVATION_UPDATED', version: { gt: row.version } },
        select: { version: true, addedMemberIds: true, removedMemberIds: true }
      });
      base.memberIds = rosterAtEvent(current, later);
      base.publicChannelId = building?.channelId ?? base.publicChannelId;
    } else if (row.reviewId) {
      base.reviewUserId = (await tx.membershipReview.findUnique({ where: { id: row.reviewId }, select: { userId: true } }))?.userId ?? null;
    }
    return planDeliveries(base);
  }

  // ---- claiming --------------------------------------------------------------------------------------------------

  // A delivery whose last allowed attempt was interrupted cannot be retried; close it as failed.
  private async recoverExhausted(): Promise<void> {
    const rows = await this.db.$queryRaw<{ id: string; event: string }[]>(Prisma.sql`
      UPDATE app.notification_deliveries SET state='FAILED',"reasonCode"='OTHER',"leaseUntil"=NULL
      WHERE state='PROCESSING' AND "leaseUntil"<clock_timestamp() AND attempts>=5 ${this.eventScope(Prisma.sql`"eventId"`)}
      RETURNING id,event
    `);
    for (const row of rows) if (raisesFailureNotice(row.event as NotificationEvent)) await this.noticeFor(this.db, row.id);
  }

  private async claim(): Promise<Claimed[]> {
    return this.db.$queryRaw<Claimed[]>(Prisma.sql`
      WITH due AS (
        SELECT id FROM app.notification_deliveries
        WHERE ((state IN ('PENDING','RETRY_WAIT') AND "nextAttemptAt"<=clock_timestamp())
          OR (state='PROCESSING' AND "leaseUntil"<clock_timestamp() AND attempts<5)) ${this.eventScope(Prisma.sql`"eventId"`)}
        ORDER BY "nextAttemptAt",id LIMIT ${CLAIM_LIMIT}::int FOR UPDATE SKIP LOCKED
      )
      UPDATE app.notification_deliveries t SET state='PROCESSING',attempts=t.attempts+1,
        "leaseUntil"=clock_timestamp()+make_interval(secs => ${LEASE_SECONDS}::int)
      FROM due WHERE t.id=due.id RETURNING t.id,t."leaseUntil"
    `);
  }

  // ---- sending ---------------------------------------------------------------------------------------------------

  private async deliver(item: Claimed): Promise<void> {
    let outcome: Outcome;
    let attempts = 1;
    try {
      const delivery = await this.db.notificationDelivery.findUnique({ where: { id: item.id }, include: { outbox: true } });
      if (!delivery) return;
      attempts = delivery.attempts;
      outcome = await this.decide(delivery, item);
    } catch (error) {
      if (!(error instanceof SlackApiError)) {
        // Leave the lease to expire; the delivery is picked up again.
        console.error(JSON.stringify({ event: 'NOTIFICATION_DELIVERY_ERROR', code: 'NOTIFICATION_INTERNAL_ERROR' }));
        return;
      }
      if (error.kind === 'TOKEN_INVALID') await this.workspace.noteTokenInvalid().catch(() => undefined);
      const next = retryOutcome(error.kind, attempts, error.retryAfter);
      outcome = next.state === 'RETRY_WAIT' ? { state: 'RETRY_WAIT', reason: next.reason, delaySeconds: next.delaySeconds } : { state: 'FAILED', reason: next.reason };
    }
    if (outcome.state === 'LOST') return;
    await this.settle(item, outcome);
  }

  // Reads every current fact and applies the skip rules; used again right before posting.
  private async prepare(delivery: DeliveryRow): Promise<Prepared> {
    const event = delivery.event as NotificationEvent;
    const route = delivery.route as 'DM' | 'PUBLIC' | 'ADMIN';
    const [clock] = await this.db.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
    const nowMs = clock.now.getTime();
    const outbox = delivery.outbox;
    const rules = await this.rules(this.db);
    const settings = await this.db.notificationSettings.findUnique({ where: { id: 1 } });

    const reservation = outbox.reservationId && event !== 'DELIVERY_FAILED' ? await this.db.reservation.findUnique({ where: { id: outbox.reservationId }, select: {
      id: true, status: true, title: true, visibility: true, startAt: true, endAt: true, cancelReason: true, organizerId: true,
      space: { select: { name: true, type: true, floor: { select: { name: true, buildingId: true, building: { select: { name: true } } } } } },
      participants: { where: { kind: 'MEMBER' }, select: { memberId: true } }
    } }) : null;
    if (outbox.reservationId && event !== 'DELIVERY_FAILED' && !reservation) return { outcome: { state: 'SKIPPED', reason: 'RESERVATION_CLOSED' } };

    let currentChannelId: string | null = null;
    if (route === 'ADMIN') currentChannelId = settings?.adminChannelId ?? null;
    if (route === 'PUBLIC') {
      const building = reservation ? await this.db.buildingSlackChannel.findUnique({ where: { buildingId: reservation.space.floor.buildingId } }) : null;
      currentChannelId = building?.channelId ?? settings?.defaultPublicChannelId ?? null;
    }

    let recipient: { active: boolean; linked: boolean; sameWorkspace: boolean; dmEnabled: boolean; slackUserId: string | null } | null = null;
    if (route === 'DM' && delivery.recipientUserId) {
      const user = await this.db.user.findUnique({ where: { id: delivery.recipientUserId }, select: {
        status: true, slackLink: { select: { slackUserId: true, slackTeamId: true } }, notificationPref: { select: { dmEnabled: true } }
      } });
      if (user) {
        recipient = {
          active: user.status === 'ACTIVE', linked: user.slackLink !== null,
          sameWorkspace: user.slackLink?.slackTeamId === this.config.teamId, dmEnabled: user.notificationPref?.dmEnabled ?? true,
          slackUserId: user.slackLink?.slackUserId ?? null
        };
      }
    }
    const isParticipant = !!reservation && !!delivery.recipientUserId
      && (reservation.organizerId === delivery.recipientUserId || reservation.participants.some(item => item.memberId === delivery.recipientUserId));
    const superseded = event === 'RESERVATION_CHANGED' && !!outbox.reservationId
      && await this.db.outboxEvent.count({ where: { reservationId: outbox.reservationId, kind: 'RESERVATION_UPDATED', notifyChanged: true, version: { gt: outbox.version } } }) > 0;

    const reason = skipReason({
      event, route, stale: nowMs - outbox.createdAt.getTime() > STALE_HOURS * 3600 * 1000, rule: rules[event],
      currentChannelId, plannedChannelId: delivery.channelId, recipient,
      reservation: reservation ? { status: reservation.status, endsAtMs: reservation.endAt.getTime() } : null,
      nowMs, recipientIsParticipant: isParticipant, superseded
    });
    if (reason) return { outcome: { state: 'SKIPPED', reason } };

    const summary = event === 'BLOCK_IMPACT' && route !== 'DM' && outbox.batchId && reservation
      ? { count: await this.db.outboxEvent.count({ where: { batchId: outbox.batchId, kind: 'RESERVATION_CANCELLED' } }), building: reservation.space.floor.building.name }
      : null;
    const text = buildMessage({
      event, route, label: this.config.envLabel === 'PROD' ? null : this.config.envLabel, origin: this.auth.origin,
      reservation: reservation ? {
        id: reservation.id, title: reservation.title, visibility: reservation.visibility, spaceType: reservation.space.type,
        cancelReason: reservation.cancelReason, startAt: reservation.startAt, endAt: reservation.endAt,
        building: reservation.space.floor.building.name, floor: reservation.space.floor.name, space: reservation.space.name
      } : null,
      blockSummary: summary
    });

    return { text, channelId: currentChannelId, slackUserId: recipient?.slackUserId ?? null };
  }

  private async decide(delivery: DeliveryRow, item: Claimed): Promise<Outcome> {
    const route = delivery.route as 'DM' | 'PUBLIC' | 'ADMIN';
    const early = await this.recheck();
    if (early) return early;
    const first = await this.prepare(delivery);
    if ('outcome' in first) return first.outcome;

    // The Slack calls are made outside any database transaction.
    let target = first.channelId;
    if (route === 'DM') {
      if (!first.slackUserId) return { state: 'SKIPPED', reason: 'NOT_LINKED' };
      const stop = await this.recheck();
      if (stop) return stop;
      target = await this.workspace.client.openDm(first.slackUserId);
    }
    if (!target) return { state: 'SKIPPED', reason: 'CHANNEL_CHANGED' };
    await this.pace(target);
    // Slack calls and the pacing wait take time: reservation, member, link, settings and rules are read again.
    const last = await this.prepare(delivery);
    if ('outcome' in last) return last.outcome;
    if (route === 'DM' ? last.slackUserId !== first.slackUserId : last.channelId !== first.channelId) {
      return { state: 'SKIPPED', reason: route === 'DM' ? 'NOT_LINKED' : 'CHANNEL_CHANGED' };
    }
    const stop = await this.recheck();
    if (stop) return stop;
    if (!await this.renew(item)) return { state: 'LOST' };
    await this.workspace.client.postMessage(target, last.text);
    return { state: 'SENT' };
  }

  // Fresh workspace state (disconnect, token or enable changes) before every Slack call.
  private async recheck(): Promise<Outcome | null> {
    const state = await this.workspace.state();
    const gate = workspaceGate(this.config.enabled, state.disconnected, state.status);
    if (gate.action === 'SKIP') return { state: 'SKIPPED', reason: gate.reason };
    if (gate.action === 'FAIL') return { state: 'FAILED', reason: gate.reason };
    return null;
  }

  // Extends the lease only while it is still ours; false means another worker may own the delivery now.
  private async renew(item: Claimed): Promise<boolean> {
    const rows = await this.db.$queryRaw<{ leaseUntil: Date }[]>(Prisma.sql`
      UPDATE app.notification_deliveries SET "leaseUntil"=clock_timestamp()+make_interval(secs => ${LEASE_SECONDS}::int)
      WHERE id=${item.id}::uuid AND state='PROCESSING' AND "leaseUntil"=${item.leaseUntil}::timestamptz AND "leaseUntil">clock_timestamp()
      RETURNING "leaseUntil"
    `);
    if (!rows[0]) return false;
    item.leaseUntil = rows[0].leaseUntil;
    return true;
  }

  // At most one message per second to the same Slack conversation.
  private async pace(target: string): Promise<void> {
    const wait = (this.lastPost.get(target) ?? 0) + CHANNEL_GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    this.lastPost.set(target, Date.now());
    if (this.lastPost.size > 2000) for (const [key, at] of this.lastPost) if (Date.now() - at > 60000) this.lastPost.delete(key);
  }

  // ---- recording -------------------------------------------------------------------------------------------------

  // The result is written only while this worker still holds the lease it claimed.
  private async settle(item: Claimed, planned: Exclude<Outcome, { state: 'LOST' }>): Promise<void> {
    await this.db.$transaction(async tx => {
      const outcome = planned;
      const delay = outcome.state === 'RETRY_WAIT' ? outcome.delaySeconds : 0;
      const rows = await tx.$queryRaw<{ id: string; event: string }[]>(Prisma.sql`
        UPDATE app.notification_deliveries SET state=${outcome.state},"leaseUntil"=NULL,
          "reasonCode"=${outcome.state === 'SENT' ? null : outcome.reason},
          "sentAt"=CASE WHEN ${outcome.state}='SENT' THEN clock_timestamp() ELSE "sentAt" END,
          "nextAttemptAt"=CASE WHEN ${outcome.state}='RETRY_WAIT' THEN clock_timestamp()+make_interval(secs => ${delay}::float8) ELSE "nextAttemptAt" END
        WHERE id=${item.id}::uuid AND state='PROCESSING' AND "leaseUntil"=${item.leaseUntil}::timestamptz
        RETURNING id,event
      `);
      const row = rows[0];
      if (row && outcome.state === 'FAILED' && raisesFailureNotice(row.event as NotificationEvent)) await this.noticeFor(tx, row.id);
    }, { timeout: 10000 });
  }

  // One notice per ten minutes at most, only when the failure rule is on and the admin channel is set.
  private async noticeFor(tx: Prisma.TransactionClient | PrismaService, deliveryId: string): Promise<void> {
    await tx.$executeRaw`
      INSERT INTO app.notification_deliveries(id,"eventId",event,route,"channelId","dedupeKey")
      SELECT gen_random_uuid(),d."eventId",'DELIVERY_FAILED','ADMIN',s."adminChannelId",
        'df:'||floor(extract(epoch FROM clock_timestamp())/600)::bigint::text
      FROM app.notification_deliveries d, app.notification_settings s, app.notification_event_rules r
      WHERE d.id=${deliveryId}::uuid AND s.id=1 AND s."adminChannelId" IS NOT NULL
        AND r.event='DELIVERY_FAILED' AND r."adminChannel"
      ON CONFLICT ("dedupeKey") DO NOTHING
    `;
  }
}
