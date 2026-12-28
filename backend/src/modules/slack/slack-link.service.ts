import { randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { envPrefix } from './slack-config.js';
import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthService, type Actor } from '../auth/auth.service.js';
import { AuthError } from '../auth/auth-security.js';
import { SlackApiError, type SlackUserInfo } from './slack-client.js';
import {
  LINK_MAX_FAILURES, LINK_START_COOLDOWN_MS, LINK_TTL_MS, MANDATORY_EVENTS, SlackError, linkConfirmInput, linkStartInput,
  noBody, prefsInput, sendFailure
} from './slack-policy.js';
import { SlackWorkspaceService } from './slack-workspace.service.js';

const safeEqual = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

@Injectable()
export class SlackLinkService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(SlackWorkspaceService) private readonly workspace: SlackWorkspaceService
  ) { }

  private async member(request: Request, write: boolean): Promise<Actor> {
    const actor = await this.auth.authenticate(request, false);
    if (actor.mfaRecoveryUntil) throw new AuthError('MFA_RECOVERY_RESTRICTED', 403);
    if (write) {
      this.auth.security.origin(request);
      this.auth.security.csrf(request, actor.tokenHash);
    }
    try {
      await this.auth.browser.rate(write ? 'slack-member-write' : 'slack-member-read', actor.id, write ? 40 : 200);
    } catch (error) {
      if (error instanceof AuthError) throw error;
      throw new AuthError('SERVICE_NOT_READY', 503);
    }
    return actor;
  }

  private async safe<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof AuthError) throw error;
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new SlackError('SLACK_USER_TAKEN', 409);
      throw new AuthError('SERVICE_NOT_READY', 503);
    }
  }

  private async view(actor: Actor) {
    const state = await this.workspace.state();
    const link = await this.db.slackMemberLink.findUnique({ where: { userId: actor.id } });
    const challenge = await this.db.slackLinkChallenge.findUnique({ where: { userId: actor.id } });
    const pref = await this.db.memberNotificationPref.findUnique({ where: { userId: actor.id } });
    const pending = challenge && challenge.failedAttempts < LINK_MAX_FAILURES && challenge.expiresAt.getTime() > Date.now()
      ? { expiresAt: challenge.expiresAt.toISOString(), remainingAttempts: Math.max(0, LINK_MAX_FAILURES - challenge.failedAttempts) }
      : null;
    return {
      available: this.workspace.available(state),
      eligible: actor.status === 'ACTIVE',
      link: link ? { slackUserIdSuffix: link.slackUserId.slice(-4), linkedAt: link.linkedAt.toISOString() } : null,
      pending,
      dmEnabled: pref?.dmEnabled ?? true,
      mandatoryEvents: [...MANDATORY_EVENTS]
    };
  }

  private codeHash(userId: string, challengeId: string, code: string): string {
    return this.auth.security.hmac('slack-link-code', `${userId}:${challengeId}:${code}`);
  }

  async get(request: Request) {
    const actor = await this.member(request, false);
    return this.safe(() => this.view(actor));
  }

  // Disconnect must stop in-flight link flows: availability is re-read right before each Slack call.
  private async stillReady(): Promise<void> {
    if (!this.workspace.available(await this.workspace.state())) throw new SlackError('SLACK_NOT_READY', 409);
  }

  // An invalid row is kept (not deleted) so the 60 second start limit still counts from its createdAt.
  private async invalidate(where: { id?: string; userId?: string }): Promise<void> {
    await this.db.slackLinkChallenge.updateMany({ where, data: { failedAttempts: LINK_MAX_FAILURES } });
  }

  private eligible(user: SlackUserInfo | null): SlackUserInfo {
    if (!user) throw new SlackError('SLACK_USER_NOT_FOUND', 404);
    if (user.deleted || user.bot || user.guest || user.teamId !== this.workspace.config.teamId) throw new SlackError('SLACK_USER_NOT_ELIGIBLE', 400);
    return user;
  }

  async start(request: Request, body: unknown) {
    const actor = await this.member(request, true);
    const input = linkStartInput(body);
    return this.safe(async () => {
      if (actor.status !== 'ACTIVE') throw new SlackError('MEMBER_NOT_APPROVED', 403);
      const state = await this.workspace.state();
      if (!this.workspace.available(state)) throw new SlackError('SLACK_NOT_READY', 409);
      if (await this.db.slackMemberLink.findUnique({ where: { userId: actor.id } })) throw new SlackError('SLACK_ALREADY_LINKED', 409);
      const previous = await this.db.slackLinkChallenge.findUnique({ where: { userId: actor.id } });
      if (previous) this.cooldown(previous.createdAt);
      let user: SlackUserInfo;
      try {
        await this.stillReady();
        user = this.eligible(input.slackUserId
          ? await this.workspace.client.userInfo(input.slackUserId)
          : await this.workspace.client.lookupByEmail(actor.email));
      } catch (error) {
        if (error instanceof SlackApiError) {
          if (error.kind === 'TOKEN_INVALID') await this.workspace.noteTokenInvalid();
          sendFailure(error);
        }
        throw error;
      }
      const taken = await this.db.slackMemberLink.findUnique({ where: { slackUserId: user.id } });
      if (taken) throw new SlackError('SLACK_USER_TAKEN', 409);
      const code = String(randomInt(0, 1000000)).padStart(6, '0');
      const id = randomUUID();
      const expiresAt = new Date(Date.now() + LINK_TTL_MS);
      await this.db.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM app.users WHERE id=${actor.id}::uuid FOR UPDATE`;
        const existing = await tx.slackLinkChallenge.findUnique({ where: { userId: actor.id } });
        if (existing) this.cooldown(existing.createdAt);
        await tx.slackLinkChallenge.deleteMany({ where: { userId: actor.id } });
        await tx.slackLinkChallenge.create({
          data: { id, userId: actor.id, slackUserId: user.id, codeHash: this.codeHash(actor.id, id, code), expiresAt }
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 5000 });
      try {
        await this.stillReady();
        const dm = await this.workspace.client.openDm(user.id);
        await this.stillReady();
        await this.workspace.client.postMessage(dm, `${envPrefix(this.workspace.config.envLabel)}Slack 연결 확인 코드: ${code} (10분 안에 입력하세요)`);
      } catch (error) {
        await this.invalidate({ id });
        if (error instanceof SlackApiError && error.kind === 'TOKEN_INVALID') await this.workspace.noteTokenInvalid();
        sendFailure(error);
      }
      return { expiresAt: expiresAt.toISOString(), remainingAttempts: LINK_MAX_FAILURES };
    });
  }

  private cooldown(createdAt: Date): void {
    const wait = LINK_START_COOLDOWN_MS - (Date.now() - createdAt.getTime());
    if (wait > 0) {
      const retryAfter = Math.max(1, Math.ceil(wait / 1000));
      throw new SlackError('SLACK_LINK_RATE_LIMITED', 429, { retryAfter }, retryAfter);
    }
  }

  async confirm(request: Request, body: unknown) {
    const actor = await this.member(request, true);
    const code = linkConfirmInput(body);
    return this.safe(async () => {
      const outcome = await this.db.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM app.users WHERE id=${actor.id}::uuid FOR UPDATE`;
        const user = await tx.user.findUnique({ where: { id: actor.id }, select: { status: true } });
        if (user?.status !== 'ACTIVE') return { kind: 'NOT_APPROVED' as const };
        const challenge = await tx.slackLinkChallenge.findUnique({ where: { userId: actor.id } });
        if (!challenge || challenge.failedAttempts >= LINK_MAX_FAILURES) return { kind: 'NOT_PENDING' as const };
        if (challenge.expiresAt.getTime() <= Date.now()) {
          await tx.slackLinkChallenge.delete({ where: { userId: actor.id } });
          return { kind: 'EXPIRED' as const };
        }
        if (!safeEqual(challenge.codeHash, this.codeHash(actor.id, challenge.id, code))) {
          const failed = challenge.failedAttempts + 1;
          await tx.slackLinkChallenge.update({ where: { userId: actor.id }, data: { failedAttempts: failed } });
          return { kind: 'INVALID' as const, remainingAttempts: Math.max(0, LINK_MAX_FAILURES - failed) };
        }
        await tx.slackLinkChallenge.delete({ where: { userId: actor.id } });
        if (await tx.slackMemberLink.findUnique({ where: { userId: actor.id } })) return { kind: 'ALREADY_LINKED' as const };
        if (await tx.slackMemberLink.findUnique({ where: { slackUserId: challenge.slackUserId } })) return { kind: 'TAKEN' as const };
        await tx.slackMemberLink.create({ data: { userId: actor.id, slackUserId: challenge.slackUserId, slackTeamId: this.workspace.config.teamId } });
        return { kind: 'OK' as const };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 5000 });
      if (outcome.kind === 'NOT_APPROVED') throw new SlackError('MEMBER_NOT_APPROVED', 403);
      if (outcome.kind === 'NOT_PENDING') throw new SlackError('SLACK_LINK_NOT_PENDING', 409);
      if (outcome.kind === 'EXPIRED') throw new SlackError('SLACK_LINK_CODE_EXPIRED', 410);
      if (outcome.kind === 'INVALID') throw new SlackError('SLACK_LINK_CODE_INVALID', 400, { remainingAttempts: outcome.remainingAttempts });
      if (outcome.kind === 'ALREADY_LINKED') throw new SlackError('SLACK_ALREADY_LINKED', 409);
      if (outcome.kind === 'TAKEN') throw new SlackError('SLACK_USER_TAKEN', 409);
      return this.view(actor);
    });
  }

  async unlink(request: Request) {
    const actor = await this.member(request, true);
    noBody(request);
    return this.safe(async () => {
      await this.db.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM app.users WHERE id=${actor.id}::uuid FOR UPDATE`;
        await tx.slackMemberLink.deleteMany({ where: { userId: actor.id } });
        await tx.slackLinkChallenge.updateMany({ where: { userId: actor.id }, data: { failedAttempts: LINK_MAX_FAILURES } });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 5000 });
      return this.view(actor);
    });
  }

  async prefs(request: Request, body: unknown) {
    const actor = await this.member(request, true);
    const dmEnabled = prefsInput(body);
    return this.safe(async () => {
      await this.db.memberNotificationPref.upsert({
        where: { userId: actor.id }, create: { userId: actor.id, dmEnabled }, update: { dmEnabled, updatedAt: new Date() }
      });
      return this.view(actor);
    });
  }
}
