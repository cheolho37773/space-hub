import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthService, type Actor } from '../auth/auth.service.js';
import { AuthError, tokenHash } from '../auth/auth-security.js';
import { requireFreshMfa, validMfa } from '../auth/auth.guards.js';
import { rejectionReason, reviewObject, reviewUuid, reviewVersion } from '../membership-review/review-policy.js';
import { MemberAdminThrottleService } from './member-admin-throttle.service.js';
import { literalMemberPattern, memberCursor, memberHistoryPage, memberPage, memberSearch } from './member-admin-policy.js';

const MEMBER_SELECT = {
  id: true,
  email: true,
  name: true,
  department: true,
  status: true,
  role: true,
  createdAt: true,
  statusVersion: true
} as const;

type Tx = Prisma.TransactionClient;
type MemberRow = Prisma.UserGetPayload<{ select: typeof MEMBER_SELECT }>;

function summary(row: MemberRow) {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    department: row.department,
    status: row.status,
    role: row.role,
    createdAt: row.createdAt.toISOString(),
    statusVersion: row.statusVersion
  };
}

@Injectable()
export class MemberAdministrationService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(MemberAdminThrottleService) private readonly throttle: MemberAdminThrottleService
  ) {}

  private async safe<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof AuthError) throw error;
      if ((error as { code?: string })?.code === 'P2002') {
        throw new AuthError('MEMBER_STATUS_CONFLICT', 409);
      }
      throw new AuthError('SERVICE_NOT_READY', 503);
    }
  }

  private admin(actor: Actor): void {
    if (actor.mfaRecoveryUntil) throw new AuthError('MFA_RECOVERY_RESTRICTED', 403);
    if (actor.status !== 'ACTIVE' || actor.role !== 'SUPER_ADMIN') throw new AuthError('FORBIDDEN', 403);
    if (!validMfa(actor)) throw new AuthError('MFA_REQUIRED', 403);
  }

  private async actor(tx: Tx, request: Request): Promise<Actor> {
    const token = this.auth.security.sessionToken(request);
    if (!token) throw new AuthError('SESSION_REQUIRED', 401);
    const actor = await this.auth.actorInTransaction(tx, tokenHash(token));
    this.admin(actor);
    return actor;
  }

  private async member(tx: Tx, id: string): Promise<MemberRow> {
    const row = await tx.user.findUnique({ where: { id }, select: MEMBER_SELECT });
    if (!row) throw new AuthError('MEMBER_NOT_FOUND', 404);
    return row;
  }

  private async originKnown(tx: Tx, row: MemberRow): Promise<boolean> {
    if (row.status !== 'SUSPENDED') return true;
    const latest = await tx.memberStatusEvent.findFirst({
      where: { userId: row.id },
      orderBy: { nextVersion: 'desc' },
      select: { action: true, nextVersion: true, previousStatus: true, nextStatus: true }
    });
    return latest?.action === 'SUSPENDED'
      && latest.nextVersion === row.statusVersion
      && latest.previousStatus === 'ACTIVE'
      && latest.nextStatus === 'SUSPENDED';
  }

  private async detailDto(tx: Tx, row: MemberRow, actorId: string) {
    const originKnown = await this.originKnown(tx, row);
    let restrictionCode: string | null = null;
    let allowedActions: ('SUSPEND' | 'REACTIVATE')[] = [];
    if (row.status === 'ACTIVE') {
      if (row.id === actorId) {
        restrictionCode = 'SELF_SUSPENSION_FORBIDDEN';
      } else if (row.role === 'SUPER_ADMIN'
        && await tx.user.count({ where: { status: 'ACTIVE', role: 'SUPER_ADMIN' } }) <= 1) {
        restrictionCode = 'LAST_ADMIN_PROTECTED';
      } else {
        allowedActions = ['SUSPEND'];
      }
    } else if (row.status === 'SUSPENDED') {
      if (originKnown) allowedActions = ['REACTIVATE'];
      else restrictionCode = 'STATUS_ORIGIN_UNKNOWN';
    } else {
      restrictionCode = 'MEMBER_STATE_INVALID';
    }
    return {
      ...summary(row),
      allowedActions,
      restrictionCode,
      suspensionOrigin: row.status !== 'SUSPENDED' ? 'NOT_SUSPENDED' : originKnown ? 'F09' : 'UNKNOWN'
    };
  }

  async search(request: Request, value: unknown) {
    const input = memberSearch(value);
    const initialActor = await this.auth.authenticate(request, false);
    this.admin(initialActor);
    this.auth.security.origin(request);
    this.auth.security.csrf(request, initialActor.tokenHash);
    const scope = this.auth.security.hmac(
      'member-search-cursor',
      JSON.stringify([initialActor.id, input.q, input.status, input.role])
    );
    const page = memberPage(input.limit, input.cursor, scope);
    const pattern = literalMemberPattern(input.q);

    return this.safe(async () => {
      await this.throttle.reserve(initialActor.id, true);
      return this.db.$transaction(async tx => {
        await this.actor(tx, request);
        const rows = await tx.$queryRaw<MemberRow[]>`
          SELECT u.id,u.email,u.name,u.department,u.status,u.role,u."createdAt",u."statusVersion"
          FROM app.users u
          WHERE (${input.status}='ALL' OR u.status::text=${input.status})
            AND (${input.role}='ALL' OR u.role::text=${input.role})
            AND (u.name ILIKE ${pattern} ESCAPE '\\' OR u.email ILIKE ${pattern} ESCAPE '\\'
              OR u.department ILIKE ${pattern} ESCAPE '\\')
            AND (${page.boundary?.at ?? null}::timestamptz IS NULL
              OR (u."createdAt",u.id)<(${page.boundary?.at ?? null}::timestamptz,${page.boundary?.id ?? null}::uuid))
          ORDER BY u."createdAt" DESC,u.id DESC LIMIT ${page.limit + 1}
        `;
        const items = rows.slice(0, page.limit);
        return {
          items: items.map(summary),
          nextCursor: rows.length > page.limit ? memberCursor(items.at(-1)!, scope) : null
        };
      });
    });
  }

  async detail(request: Request, idValue: unknown) {
    const id = reviewUuid(idValue);
    return this.safe(() => this.db.$transaction(async tx => {
      const actor = await this.actor(tx, request);
      return { member: await this.detailDto(tx, await this.member(tx, id), actor.id) };
    }));
  }

  async history(request: Request, idValue: unknown, query: unknown) {
    const id = reviewUuid(idValue);
    return this.safe(() => this.db.$transaction(async tx => {
      const actor = await this.actor(tx, request);
      const row = await this.member(tx, id);
      const scope = this.auth.security.hmac('member-history-cursor', actor.id + ':' + id);
      const page = memberHistoryPage(query, scope);
      const rows = await tx.memberStatusEvent.findMany({
        where: {
          userId: id,
          ...(page.boundary ? {
            OR: [
              { createdAt: { lt: page.boundary.at } },
              { createdAt: page.boundary.at, id: { lt: page.boundary.id } }
            ]
          } : {})
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: page.limit + 1,
        select: {
          id: true,
          action: true,
          previousStatus: true,
          nextStatus: true,
          previousVersion: true,
          nextVersion: true,
          reason: true,
          createdAt: true,
          actor: { select: { id: true, name: true } }
        }
      });
      const items = rows.slice(0, page.limit);
      return {
        items: items.map(item => ({ ...item, createdAt: item.createdAt.toISOString() })),
        nextCursor: rows.length > page.limit ? memberCursor(items.at(-1)!, scope) : null,
        originKnown: await this.originKnown(tx, row)
      };
    }));
  }

  private async lockForChange(tx: Tx, ids: string[]): Promise<void> {
    // F09 (and future F10) must acquire this transaction lock before any User lock.
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(193674,9)`;
    const sorted = [...new Set(ids)].sort();
    for (const id of sorted) {
      await tx.$queryRaw`SELECT id FROM app.users WHERE id=${id}::uuid FOR UPDATE`;
    }
    for (const id of sorted) {
      await this.auth.lockMfaRows(tx, id);
    }
    for (const id of sorted) {
      await tx.$queryRaw`SELECT id FROM app.sessions WHERE "userId"=${id}::uuid ORDER BY id FOR UPDATE`;
    }
  }

  async changeStatus(request: Request, response: Response, idValue: unknown, value: unknown, reactivate: boolean) {
    const id = reviewUuid(idValue);
    const data = reviewObject(value, ['expectedVersion', 'reason']);
    const expectedVersion = reviewVersion(data.expectedVersion);
    const reason = rejectionReason(data.reason);
    const initialActor = await this.auth.authenticate(request, false);
    this.admin(initialActor);
    this.auth.security.origin(request);
    this.auth.security.csrf(request, initialActor.tokenHash);

    return this.safe(async () => {
      await this.throttle.reserve(initialActor.id, false);
      return this.db.$transaction(async tx => {
        await this.lockForChange(tx, [initialActor.id, id]);
        const actor = await this.actor(tx, request);
        requireFreshMfa(actor);
        const row = await this.member(tx, id);
        if (row.statusVersion !== expectedVersion) throw new AuthError('MEMBER_STATUS_CONFLICT', 409);
        if (!reactivate && id === actor.id) throw new AuthError('SELF_SUSPENSION_FORBIDDEN', 409);
        const previousStatus = reactivate ? 'SUSPENDED' : 'ACTIVE';
        const nextStatus = reactivate ? 'ACTIVE' : 'SUSPENDED';
        if (row.status !== previousStatus) throw new AuthError('MEMBER_STATE_INVALID', 409);
        if (reactivate && !await this.originKnown(tx, row)) throw new AuthError('STATUS_ORIGIN_UNKNOWN', 409);
        if (!reactivate && row.role === 'SUPER_ADMIN'
          && await tx.user.count({ where: { status: 'ACTIVE', role: 'SUPER_ADMIN' } }) <= 1) {
          throw new AuthError('LAST_ADMIN_PROTECTED', 409);
        }

        const changed = await tx.user.updateMany({
          where: { id, status: previousStatus, statusVersion: expectedVersion },
          data: { status: nextStatus }
        });
        if (changed.count !== 1) throw new AuthError('MEMBER_STATUS_CONFLICT', 409);
        const updated = await this.member(tx, id);
        if (updated.statusVersion !== expectedVersion + 1) throw new AuthError('SERVICE_NOT_READY', 503);
        const suppliedRequestId = response.locals.requestId;
        await tx.memberStatusEvent.create({
          data: {
            userId: id,
            actorId: actor.id,
            action: reactivate ? 'REACTIVATED' : 'SUSPENDED',
            previousStatus,
            nextStatus,
            previousVersion: expectedVersion,
            nextVersion: updated.statusVersion,
            reason,
            requestId: typeof suppliedRequestId === 'string' ? reviewUuid(suppliedRequestId) : randomUUID()
          },
          select: { id: true }
        });
        await tx.session.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() }
        });
        return { member: await this.detailDto(tx, updated, actor.id) };
      }, { timeout: 10000 });
    });
  }
}
