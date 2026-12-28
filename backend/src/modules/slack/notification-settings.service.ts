import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthError } from '../auth/auth-security.js';
import { BuildingService } from '../buildings/building.service.js';
import { SlackApiError, type SlackChannelInfo } from './slack-client.js';
import { NOTIFICATION_EVENTS, RULE_LOCKS, settingsInput, SlackError, type Rule, type SettingsInput } from './slack-policy.js';
import { SlackWorkspaceService } from './slack-workspace.service.js';

type Tx = Prisma.TransactionClient;
type ChannelView = { id: string; name: string; extShared: boolean } | null;
const channel = (id: string | null, name: string | null, extShared: boolean): ChannelView => id ? { id, name: name ?? '', extShared } : null;

@Injectable()
export class NotificationSettingsService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(BuildingService) private readonly gate: BuildingService,
    @Inject(SlackWorkspaceService) private readonly workspace: SlackWorkspaceService
  ) { }

  private async view(tx: Tx | PrismaService) {
    const settings = await tx.notificationSettings.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
    const rows = await tx.notificationEventRule.findMany();
    const rules: Rule[] = NOTIFICATION_EVENTS.map(event => {
      const row = rows.find(item => item.event === event);
      return { event, dm: row?.dm ?? false, publicChannel: row?.publicChannel ?? false, adminChannel: row?.adminChannel ?? false };
    });
    const buildings = await tx.building.findMany({
      where: { status: 'ACTIVE' }, orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: { id: true, name: true, slackChannel: { select: { channelId: true, channelName: true, extShared: true } } }
    });
    return {
      version: settings.version,
      defaultPublicChannel: channel(settings.defaultPublicChannelId, settings.defaultPublicChannelName, settings.defaultPublicChannelExtShared),
      adminChannel: channel(settings.adminChannelId, settings.adminChannelName, settings.adminChannelExtShared),
      rules,
      locks: RULE_LOCKS.map(lock => ({ ...lock })),
      buildingChannels: buildings.map(building => ({
        buildingId: building.id, buildingName: building.name,
        channel: building.slackChannel ? channel(building.slackChannel.channelId, building.slackChannel.channelName, building.slackChannel.extShared) : null
      })),
      updatedAt: settings.updatedAt.toISOString()
    };
  }

  async get(request: Request) {
    await this.gate.initial(request, true, false);
    return this.gate.safe(() => this.view(this.db));
  }

  private async activeBuildings(tx: Tx | PrismaService, ids: string[]): Promise<void> {
    if (!ids.length) return;
    const found = await tx.building.count({ where: { id: { in: ids }, status: 'ACTIVE' } });
    if (found !== new Set(ids).size) throw new AuthError('NOTIFICATION_SETTINGS_INVALID', 400);
  }

  // Only channel ids that differ from the stored ones are checked again; unchanged slots keep their stored name.
  private changedIds(input: SettingsInput, current: { defaultPublicChannelId: string | null; adminChannelId: string | null }, stored: Map<string, string>): string[] {
    const ids: (string | null)[] = [];
    if (input.defaultPublicChannelId !== current.defaultPublicChannelId) ids.push(input.defaultPublicChannelId);
    if (input.adminChannelId !== current.adminChannelId) ids.push(input.adminChannelId);
    for (const row of input.buildingChannels) if (row.channelId !== (stored.get(row.buildingId) ?? null)) ids.push(row.channelId);
    return [...new Set(ids.filter((id): id is string => id !== null))];
  }

  private async verifyChannels(input: SettingsInput, ids: string[]): Promise<Map<string, SlackChannelInfo>> {
    const infos = new Map<string, SlackChannelInfo>();
    if (!ids.length) return infos;
    await this.workspace.requireReady();
    for (const id of ids) {
      let info: SlackChannelInfo;
      try {
        info = await this.workspace.client.conversationInfo(id);
      } catch (error) {
        if (error instanceof SlackApiError && error.kind === 'CHANNEL_NOT_FOUND') throw new SlackError('SLACK_CHANNEL_INVALID', 400, { channelId: id, problem: 'NOT_FOUND' });
        throw await this.workspace.lookupFailure(error);
      }
      if (info.archived) throw new SlackError('SLACK_CHANNEL_INVALID', 400, { channelId: id, problem: 'ARCHIVED' });
      if (!info.isMember) throw new SlackError('SLACK_CHANNEL_INVALID', 400, { channelId: id, problem: 'NOT_MEMBER' });
      if (info.extShared && !input.allowExternalChannelIds.includes(id)) throw new SlackError('SLACK_CHANNEL_EXTERNAL_CONFIRM_REQUIRED', 400, { channelId: id });
      infos.set(id, info);
    }
    return infos;
  }

  async update(request: Request, body: unknown) {
    const initial = await this.gate.initial(request, true, true);
    const input = settingsInput(body);
    return this.gate.safe(async () => {
      const current = await this.db.notificationSettings.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
      if (current.version !== input.version) throw new AuthError('NOTIFICATION_SETTINGS_VERSION_CONFLICT', 409);
      await this.activeBuildings(this.db, input.buildingChannels.map(row => row.buildingId));
      const storedRows = await this.db.buildingSlackChannel.findMany({ where: { buildingId: { in: input.buildingChannels.map(row => row.buildingId) } } });
      const stored = new Map(storedRows.map(row => [row.buildingId, row.channelId]));
      const infos = await this.verifyChannels(input, this.changedIds(input, current, stored));
      return this.db.$transaction(async tx => {
        await tx.$executeRaw`SET LOCAL lock_timeout='1500ms'`;
        const actor = await this.gate.actor(tx, request, initial, true, true);
        const locked = (await tx.$queryRaw<{ version: number }[]>`SELECT version FROM app.notification_settings WHERE id=1 FOR UPDATE`)[0];
        if (!locked || locked.version !== input.version) throw new AuthError('NOTIFICATION_SETTINGS_VERSION_CONFLICT', 409);
        await this.activeBuildings(tx, input.buildingChannels.map(row => row.buildingId));
        const before = await this.view(tx);
        const row = await tx.notificationSettings.findUniqueOrThrow({ where: { id: 1 } });
        const named = (id: string | null, keep: { id: string | null; name: string | null; extShared: boolean }) => {
          if (id === keep.id) return keep;
          const info = id ? infos.get(id) : undefined;
          return { id, name: info?.name ?? null, extShared: info?.extShared ?? false };
        };
        const pub = named(input.defaultPublicChannelId, { id: row.defaultPublicChannelId, name: row.defaultPublicChannelName, extShared: row.defaultPublicChannelExtShared });
        const admin = named(input.adminChannelId, { id: row.adminChannelId, name: row.adminChannelName, extShared: row.adminChannelExtShared });
        const keptBuildings = new Map((await tx.buildingSlackChannel.findMany({ where: { buildingId: { in: input.buildingChannels.map(item => item.buildingId) } } })).map(item => [item.buildingId, item.channelId]));
        await tx.notificationSettings.update({
          where: { id: 1 },
          data: {
            defaultPublicChannelId: pub.id, defaultPublicChannelName: pub.name, defaultPublicChannelExtShared: pub.extShared,
            adminChannelId: admin.id, adminChannelName: admin.name, adminChannelExtShared: admin.extShared,
            version: { increment: 1 }, updatedBy: actor.id, updatedAt: new Date()
          }
        });
        for (const rule of input.rules) {
          await tx.notificationEventRule.update({
            where: { event: rule.event }, data: { dm: rule.dm, publicChannel: rule.publicChannel, adminChannel: rule.adminChannel }
          });
        }
        for (const row of input.buildingChannels) {
          if (row.channelId === null) {
            await tx.buildingSlackChannel.deleteMany({ where: { buildingId: row.buildingId } });
            continue;
          }
          if (keptBuildings.get(row.buildingId) === row.channelId) continue;
          const info = infos.get(row.channelId);
          if (!info) throw new AuthError('NOTIFICATION_SETTINGS_VERSION_CONFLICT', 409);
          await tx.buildingSlackChannel.upsert({
            where: { buildingId: row.buildingId },
            create: { buildingId: row.buildingId, channelId: info.id, channelName: info.name, extShared: info.extShared },
            update: { channelId: info.id, channelName: info.name, extShared: info.extShared, updatedAt: new Date() }
          });
        }
        const after = await this.view(tx);
        await tx.notificationSettingEvent.create({
          data: {
            id: randomUUID(), actorUserId: actor.id, kind: 'SETTINGS_UPDATED',
            before: this.snapshot(before) as Prisma.InputJsonValue, after: this.snapshot(after) as Prisma.InputJsonValue
          }
        });
        return after;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 10000 });
    });
  }

  private snapshot(view: Awaited<ReturnType<NotificationSettingsService['view']>>) {
    return {
      version: view.version,
      defaultPublicChannel: view.defaultPublicChannel,
      adminChannel: view.adminChannel,
      rules: view.rules,
      buildingChannels: view.buildingChannels.filter(row => row.channel).map(row => ({ buildingId: row.buildingId, channel: row.channel }))
    };
  }
}
