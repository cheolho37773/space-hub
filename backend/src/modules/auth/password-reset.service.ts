import { randomBytes, randomUUID } from 'node:crypto';
import { clientIp } from '../../common/http/client-ip.js';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { Inject, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthService } from './auth.service.js';
import { AuthError, tokenHash } from './auth-security.js';
import { hashPassword } from './password.service.js';
import { PasswordResetThrottleService } from './password-reset-throttle.service.js';
import { MemberAdministrationService } from '../member-administration/member-admin.service.js';
import { lockMemberAdministration } from '../member-administration/member-admin-lock.js';
import { resetAction, resetCursor, resetEmail, resetPage, type ResetAction } from './password-reset-policy.js';
import { reviewUuid } from '../membership-review/review-policy.js';

const REQUEST_SELECT = {
  id: true,
  userId: true,
  version: true,
  status: true,
  credentialAuthVersionSnapshot: true,
  createdAt: true,
  decidedAt: true,
  issuedAt: true,
  expiresAt: true,
  reason: true,
  subject: {
    select: {
      id: true, name: true, email: true, status: true, role: true, authVersion: true,
      credential: { select: { mustChangePassword: true, temporaryExpiresAt: true, resetRequestId: true } }
    }
  },
  reviewer: { select: { id: true, name: true } }
} as const;

type Tx = Prisma.TransactionClient;
type ResetRow = Prisma.PasswordResetRequestGetPayload<{ select: typeof REQUEST_SELECT }>;
type Target = ResetRow['subject'];

export function passwordTraceId(response: Response): string {
  const value = response.locals.requestId;
  return typeof value === 'string' && /^[0-9a-f-]{36}$/.test(value) ? value : randomUUID();
}

function eligible(target: Target): boolean {
  return Boolean(target.credential) && ['ACTIVE', 'PENDING', 'REJECTED'].includes(target.status)
    && ['MEMBER', 'SUPER_ADMIN'].includes(target.role);
}

function currentTemporary(row: ResetRow): boolean {
  return row.subject.credential?.mustChangePassword === true && row.subject.credential.resetRequestId === row.id;
}

function status(row: ResetRow): string {
  return row.status === 'ISSUED' && row.expiresAt && row.expiresAt.getTime() <= Date.now() ? 'EXPIRED' : row.status;
}

function requestDto(row: ResetRow, actorId: string, list = false) {
  const allowedActions: ResetAction[] = [];
  let restrictionCode: string | null = null;
  if (row.userId === actorId) restrictionCode = 'SELF_RESET_FORBIDDEN';
  else if (!eligible(row.subject)) restrictionCode = 'RESET_TARGET_UNAVAILABLE';
  else if (row.credentialAuthVersionSnapshot !== row.subject.authVersion) restrictionCode = 'RESET_REQUEST_CONFLICT';
  else if (row.status === 'PENDING') allowedActions.push('APPROVE', 'REJECT');
  else if (row.status === 'ISSUED' && currentTemporary(row)) allowedActions.push('REISSUE');
  else restrictionCode = 'RESET_REQUEST_CONFLICT';
  return {
    id: row.id,
    status: status(row),
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
    issuedAt: row.issuedAt?.toISOString() ?? null,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    target: {
      id: row.subject.id, name: row.subject.name, email: row.subject.email,
      status: row.subject.status, role: row.subject.role
    },
    reviewer: row.reviewer,
    reason: list ? null : row.reason,
    allowedActions,
    restrictionCode
  };
}

@Injectable()
export class PasswordResetService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(MemberAdministrationService) private readonly members: MemberAdministrationService,
    @Inject(PasswordResetThrottleService) private readonly throttle: PasswordResetThrottleService
  ) {}

  private async safe<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof AuthError) throw error;
      if ((error as { code?: string })?.code === 'P2002') throw new AuthError('RESET_REQUEST_CONFLICT', 409);
      throw new AuthError('SERVICE_NOT_READY', 503);
    }
  }

  private async actor(tx: Tx, request: Request) {
    const token = this.auth.security.sessionToken(request);
    if (!token) throw new AuthError('SESSION_REQUIRED', 401);
    const actor = await this.auth.actorInTransaction(tx, tokenHash(token));
    this.members.admin(actor);
    return actor;
  }

  async lockRequests(tx: Tx, userId: string): Promise<void> {
    await tx.$queryRaw`SELECT id FROM app.password_reset_requests
      WHERE "userId"=${userId}::uuid AND status IN ('PENDING','ISSUED') ORDER BY id FOR UPDATE`;
  }

  private async row(tx: Tx, id: string): Promise<ResetRow> {
    const row = await tx.passwordResetRequest.findUnique({ where: { id }, select: REQUEST_SELECT });
    if (!row) throw new AuthError('RESET_REQUEST_NOT_FOUND', 404);
    return row;
  }

  async event(
    tx: Tx,
    userId: string,
    request: { id: string; version: number } | null,
    action: string,
    traceId: string,
    actorId: string | null = null,
    operationId: string | null = null,
    reason: string | null = null
  ): Promise<void> {
    await tx.passwordResetEvent.create({
      data: {
        userId, resetRequestId: request?.id ?? null, requestVersion: request?.version ?? null,
        action, actorId, operationId, reason, requestTraceId: traceId
      },
      select: { id: true }
    });
  }

  private async closeRequest(tx: Tx, row: ResetRow, next: 'CANCELLED' | 'COMPLETED', traceId: string, actorId: string | null) {
    const version = row.version + 1;
    await tx.passwordResetRequest.update({ where: { id: row.id }, data: { status: next, version }, select: { id: true } });
    await this.event(tx, row.userId, { id: row.id, version }, next, traceId, actorId);
  }

  private async settleStale(tx: Tx, userId: string, traceId: string): Promise<void> {
    const rows = await tx.passwordResetRequest.findMany({
      where: { userId, status: { in: ['PENDING', 'ISSUED'] } },
      orderBy: { id: 'asc' },
      select: REQUEST_SELECT
    });
    for (const row of rows) {
      if (row.status === 'PENDING' && (!eligible(row.subject) || row.subject.authVersion !== row.credentialAuthVersionSnapshot)
        || row.status === 'ISSUED' && !currentTemporary(row)) {
        await this.closeRequest(tx, row, 'CANCELLED', traceId, null);
      }
    }
  }

  async finishPasswordChange(tx: Tx, userId: string, currentRequestId: string | null, traceId: string): Promise<void> {
    const rows = await tx.passwordResetRequest.findMany({
      where: { userId, status: { in: ['PENDING', 'ISSUED'] } }, orderBy: { id: 'asc' }, select: REQUEST_SELECT
    });
    for (const row of rows) {
      await this.closeRequest(tx, row, row.status === 'ISSUED' && row.id === currentRequestId ? 'COMPLETED' : 'CANCELLED', traceId, userId);
    }
    await this.event(tx, userId, null, 'PASSWORD_CHANGED', traceId, userId);
  }

  async submit(request: Request, response: Response, value: unknown): Promise<{ accepted: true }> {
    const email = resetEmail(value);
    await this.auth.publicCsrf(request);
    const started = performance.now();
    const result = await this.safe<{ accepted: true }>(async () => {
      const withinBudget = await this.throttle.reserve(email, clientIp(request), 'request');
      if (!withinBudget) return { accepted: true };
      await this.db.$transaction(async tx => {
        const target = await tx.user.findUnique({ where: { email }, select: { id: true } });
        if (!target) return;
        await tx.$queryRaw`SELECT id FROM app.users WHERE id=${target.id}::uuid FOR UPDATE`;
        await this.lockRequests(tx, target.id);
        await this.settleStale(tx, target.id, passwordTraceId(response));
        const user = await tx.user.findUnique({
          where: { id: target.id },
          select: { id: true, status: true, role: true, authVersion: true, credential: { select: { userId: true } } }
        });
        if (!user?.credential || !['ACTIVE', 'PENDING', 'REJECTED'].includes(user.status)) return;
        if (await tx.passwordResetRequest.count({ where: { userId: user.id, status: 'PENDING' } })) return;
        const created = await tx.passwordResetRequest.create({
          data: { userId: user.id, status: 'PENDING', credentialAuthVersionSnapshot: user.authVersion },
          select: { id: true, version: true }
        });
        await this.event(tx, user.id, created, 'REQUESTED', passwordTraceId(response));
      });
      return { accepted: true };
    });
    const remaining = 150 - (performance.now() - started);
    if (remaining > 0) await delay(Math.ceil(remaining));
    return result;
  }

  async search(request: Request, value: unknown) {
    const initial = await this.auth.authenticate(request, false);
    this.members.admin(initial);
    this.auth.security.origin(request);
    this.auth.security.csrf(request, initial.tokenHash);
    const page = resetPage(value, initial.id, this.auth.security, true);
    return this.safe(() => this.db.$transaction(async tx => {
      const actor = await this.actor(tx, request);
      const where: Prisma.PasswordResetRequestWhereInput = page.status === 'EXPIRED'
        ? { status: 'ISSUED', expiresAt: { lte: new Date() } }
        : page.status === 'ISSUED' ? { status: 'ISSUED', expiresAt: { gt: new Date() } } : { status: page.status };
      const rows = await tx.passwordResetRequest.findMany({
        where: {
          ...where,
          ...(page.boundary ? { OR: [
            { createdAt: { lt: page.boundary.at } },
            { createdAt: page.boundary.at, id: { lt: page.boundary.id } }
          ] } : {})
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: page.limit + 1, select: REQUEST_SELECT
      });
      const items = rows.slice(0, page.limit);
      return {
        items: items.map(row => requestDto(row, actor.id, true)),
        nextCursor: rows.length > page.limit ? resetCursor(items.at(-1)!, page.scope, this.auth.security) : null
      };
    }));
  }

  async detail(request: Request, idValue: unknown, response: Response) {
    const id = reviewUuid(idValue);
    const initial = await this.auth.authenticate(request, false);
    this.members.admin(initial);
    return this.safe(async () => {
      const anchor = await this.db.passwordResetRequest.findUnique({ where: { id }, select: { userId: true } });
      if (!anchor) throw new AuthError('RESET_REQUEST_NOT_FOUND', 404);
      return this.db.$transaction(async tx => {
        await lockMemberAdministration(tx, this.auth, [initial.id, anchor.userId]);
        await this.lockRequests(tx, anchor.userId);
        const actor = await this.actor(tx, request);
        await this.settleStale(tx, anchor.userId, passwordTraceId(response));
        return { request: requestDto(await this.row(tx, id), actor.id) };
      });
    });
  }

  async history(request: Request, idValue: unknown, query: unknown) {
    const id = reviewUuid(idValue);
    return this.safe(() => this.db.$transaction(async tx => {
      const actor = await this.actor(tx, request);
      await this.row(tx, id);
      const page = resetPage(query, actor.id + ':' + id, this.auth.security);
      const rows = await tx.passwordResetEvent.findMany({
        where: {
          resetRequestId: id,
          ...(page.boundary ? { OR: [
            { createdAt: { lt: page.boundary.at } },
            { createdAt: page.boundary.at, id: { lt: page.boundary.id } }
          ] } : {})
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: page.limit + 1,
        select: { id: true, action: true, createdAt: true, reason: true, actor: { select: { id: true, name: true } } }
      });
      const items = rows.slice(0, page.limit);
      return {
        items: items.map(row => ({ ...row, createdAt: row.createdAt.toISOString() })),
        nextCursor: rows.length > page.limit ? resetCursor(items.at(-1)!, page.scope, this.auth.security) : null
      };
    }));
  }

  async decide(request: Request, response: Response, idValue: unknown, value: unknown, action: ResetAction) {
    const id = reviewUuid(idValue);
    const data = resetAction(value, action);
    const initial = await this.auth.authenticate(request, false);
    this.members.admin(initial);
    this.auth.security.origin(request);
    this.auth.security.csrf(request, initial.tokenHash);
    return this.safe(async () => {
      const anchor = await this.db.passwordResetRequest.findUnique({ where: { id }, select: { userId: true } });
      if (!anchor) throw new AuthError('RESET_REQUEST_NOT_FOUND', 404);
      if (anchor.userId === initial.id) throw new AuthError('SELF_RESET_FORBIDDEN', 409);
      await this.throttle.reserve(initial.id, clientIp(request), 'action');
      const temporaryPassword = action === 'REJECT' ? undefined : randomBytes(24).toString('base64url');
      const passwordHash = temporaryPassword === undefined ? undefined : await hashPassword(temporaryPassword);
      const result = await this.db.$transaction(async tx => {
        await lockMemberAdministration(tx, this.auth, [initial.id, anchor.userId]);
        await this.lockRequests(tx, anchor.userId);
        await tx.$queryRaw`SELECT id FROM app.password_reset_requests WHERE id=${id}::uuid FOR UPDATE`;
        const actor = await this.actor(tx, request);
        this.auth.requireFreshMfa(actor);
        const row = await this.row(tx, id);
        if (await tx.passwordResetEvent.findUnique({ where: { actorId_operationId: { actorId: actor.id, operationId: data.operationId } }, select: { id: true } })) {
          throw new AuthError('RESET_ALREADY_PROCESSED', 409, undefined, { status: status(row), version: row.version });
        }
        if (row.userId === actor.id) throw new AuthError('SELF_RESET_FORBIDDEN', 409);
        if (row.version !== data.expectedVersion || row.credentialAuthVersionSnapshot !== row.subject.authVersion) {
          throw new AuthError('RESET_REQUEST_CONFLICT', 409);
        }
        if (!eligible(row.subject)) throw new AuthError('RESET_TARGET_UNAVAILABLE', 409);
        if (action === 'REISSUE' ? row.status !== 'ISSUED' || !currentTemporary(row) : row.status !== 'PENDING') {
          throw new AuthError('RESET_REQUEST_CONFLICT', 409);
        }
        if (action !== 'REJECT') {
          const previous = await tx.passwordResetRequest.findMany({
            where: { userId: row.userId, status: 'ISSUED', id: { not: id } }, select: REQUEST_SELECT
          });
          for (const older of previous) await this.closeRequest(tx, older, 'CANCELLED', passwordTraceId(response), actor.id);
        }
        const now = new Date();
        const expiresAt = action === 'REJECT' ? null : new Date(now.getTime() + 1800000);
        await tx.passwordResetRequest.update({
          where: { id },
          data: {
            version: row.version + 1, status: action === 'REJECT' ? 'REJECTED' : 'ISSUED',
            decidedAt: now, reviewerId: actor.id, reason: data.reason,
            issuedAt: action === 'REJECT' ? null : now, expiresAt,
            credentialAuthVersionSnapshot: row.subject.authVersion + (action === 'REJECT' ? 0 : 1)
          },
          select: { id: true }
        });
        if (passwordHash !== undefined) {
          await tx.passwordCredential.update({
            where: { userId: row.userId },
            data: { passwordHash, changedAt: now, mustChangePassword: true, temporaryExpiresAt: expiresAt, resetRequestId: id, bootstrapTemporary: false },
            select: { userId: true }
          });
          await tx.session.updateMany({ where: { userId: row.userId, revokedAt: null }, data: { revokedAt: now } });
        }
        await this.event(tx, row.userId, { id, version: row.version + 1 }, action === 'APPROVE' ? 'APPROVED' : action === 'REJECT' ? 'REJECTED' : 'REISSUED', passwordTraceId(response), actor.id, data.operationId, data.reason);
        return { request: requestDto(await this.row(tx, id), actor.id) };
      }, { timeout: 10000 });
      return temporaryPassword === undefined ? result : { ...result, temporaryPassword };
    });
  }
}
