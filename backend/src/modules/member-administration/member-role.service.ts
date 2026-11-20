import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthService } from '../auth/auth.service.js';
import { AuthError } from '../auth/auth-security.js';
import { requireFreshMfa } from '../auth/auth.guards.js';
import { reviewUuid } from '../membership-review/review-policy.js';
import { MemberAdministrationService } from './member-admin.service.js';
import { MemberAdminThrottleService } from './member-admin-throttle.service.js';
import { lockMemberAdministration } from './member-admin-lock.js';
import { memberCursor, memberHistoryPage } from './member-admin-policy.js';
import { memberRoleInput, roleAvailability } from './member-role-policy.js';

@Injectable()
export class MemberRoleService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(MemberAdministrationService) private readonly members: MemberAdministrationService,
    @Inject(MemberAdminThrottleService) private readonly throttle: MemberAdminThrottleService
  ) {}

  private async safe<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof AuthError) throw error;
      if ((error as { code?: string })?.code === 'P2002') throw new AuthError('MEMBER_ROLE_CONFLICT', 409);
      throw new AuthError('SERVICE_NOT_READY', 503);
    }
  }

  async history(request: Request, idValue: unknown, query: unknown) {
    const id = reviewUuid(idValue);
    return this.safe(() => this.db.$transaction(async tx => {
      const actor = await this.members.actor(tx, request);
      await this.members.member(tx, id);
      const scope = this.auth.security.hmac('member-role-history-cursor', actor.id + ':' + id);
      const page = memberHistoryPage(query, scope);
      const rows = await tx.memberRoleEvent.findMany({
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
          previousRole: true,
          nextRole: true,
          memberStatusAtChange: true,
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
        nextCursor: rows.length > page.limit ? memberCursor(items.at(-1)!, scope) : null
      };
    }));
  }

  async change(request: Request, response: Response, idValue: unknown, value: unknown) {
    const id = reviewUuid(idValue);
    const data = memberRoleInput(value);
    const initialActor = await this.auth.authenticate(request, false);
    this.members.admin(initialActor);
    this.auth.security.origin(request);
    this.auth.security.csrf(request, initialActor.tokenHash);

    return this.safe(async () => {
      await this.throttle.reserveRole(initialActor.id);
      return this.db.$transaction(async tx => {
        await lockMemberAdministration(tx, this.auth, [initialActor.id, id]);
        const actor = await this.members.actor(tx, request);
        requireFreshMfa(actor);
        const row = await this.members.member(tx, id);
        if (row.statusVersion !== data.expectedVersion) throw new AuthError('MEMBER_ROLE_CONFLICT', 409);
        if (row.id === actor.id) throw new AuthError('SELF_ROLE_CHANGE_FORBIDDEN', 409);
        if (row.status !== 'ACTIVE') throw new AuthError('MEMBER_STATE_INVALID', 409);
        if (row.role === data.role) throw new AuthError('MEMBER_ROLE_CONFLICT', 409);
        const availability = await roleAvailability(tx, row, actor.id);
        if (availability.roleRestrictionCode) throw new AuthError(availability.roleRestrictionCode, 409);

        const changed = await tx.user.updateMany({
          where: { id, status: 'ACTIVE', role: row.role, statusVersion: data.expectedVersion },
          data: { role: data.role }
        });
        if (changed.count !== 1) throw new AuthError('MEMBER_ROLE_CONFLICT', 409);
        const updated = await this.members.member(tx, id);
        if (updated.statusVersion !== data.expectedVersion + 1) throw new AuthError('SERVICE_NOT_READY', 503);
        const suppliedRequestId = response.locals.requestId;
        await tx.memberRoleEvent.create({
          data: {
            userId: id,
            actorId: actor.id,
            action: data.role === 'SUPER_ADMIN' ? 'GRANTED' : 'REVOKED',
            previousRole: row.role,
            nextRole: data.role,
            memberStatusAtChange: 'ACTIVE',
            previousVersion: data.expectedVersion,
            nextVersion: updated.statusVersion,
            reason: data.reason,
            requestId: typeof suppliedRequestId === 'string' ? reviewUuid(suppliedRequestId) : randomUUID()
          },
          select: { id: true }
        });
        await tx.session.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() }
        });
        return { member: await this.members.detailDto(tx, updated, actor.id) };
      }, { timeout: 10000 });
    });
  }
}
