import { randomUUID } from 'node:crypto';
import { clientIp } from '../../common/http/client-ip.js';
import { Inject, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthService, type Actor } from '../auth/auth.service.js';
import { AuthError, tokenHash } from '../auth/auth-security.js';
import { validMfa } from '../auth/mfa-freshness.js';
import { createPendingReview } from '../members/pending-member.js';
import { enqueueMembershipEvent } from '../notifications/outbox-writer.js';
import { ReviewThrottleService } from './review-throttle.service.js';
import {
  rejectionReason,
  resubmissionInput,
  reviewCursor,
  reviewObject,
  reviewPage,
  reviewUuid,
  reviewVersion
} from './review-policy.js';

const REVIEW_SELECT = {
  id: true,
  userId: true,
  round: true,
  version: true,
  status: true,
  snapshotName: true,
  snapshotDepartment: true,
  source: true,
  submittedAt: true,
  importedAt: true,
  sortAt: true,
  reviewedAt: true,
  rejectionReason: true,
  legacyDecisionUnknown: true
} as const;

const ADMIN_SELECT = {
  ...REVIEW_SELECT,
  applicant: {
    select: {
      id: true,
      email: true,
      status: true,
      role: true,
      membershipReviews: { orderBy: { round: 'desc' }, take: 1, select: { id: true } }
    }
  },
  reviewer: { select: { id: true, name: true } }
} as const;

type Tx = Prisma.TransactionClient;
type ReviewRow = Prisma.MembershipReviewGetPayload<{ select: typeof REVIEW_SELECT }>;
type AdminRow = Prisma.MembershipReviewGetPayload<{ select: typeof ADMIN_SELECT }>;

function application(row: ReviewRow) {
  return {
    id: row.id,
    round: row.round,
    version: row.version,
    status: row.status,
    source: row.source,
    snapshot: { name: row.snapshotName, department: row.snapshotDepartment },
    submittedAt: row.submittedAt?.toISOString() ?? null,
    importedAt: row.importedAt?.toISOString() ?? null,
    sortAt: row.sortAt.toISOString(),
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    rejectionReason: row.rejectionReason,
    legacyDecisionUnknown: row.legacyDecisionUnknown
  };
}

function adminApplication(row: AdminRow, actorId: string) {
  return {
    ...application(row),
    applicant: {
      id: row.applicant.id,
      email: row.applicant.email,
      memberStatus: row.applicant.status
    },
    reviewer: row.reviewer ? { id: row.reviewer.id, name: row.reviewer.name } : null,
    canReview: row.status === 'PENDING'
      && row.applicant.status === 'PENDING'
      && row.applicant.role === 'MEMBER'
      && row.applicant.id !== actorId
      && row.applicant.membershipReviews[0]?.id === row.id
  };
}

function pageWhere(page: ReturnType<typeof reviewPage>): Prisma.MembershipReviewWhereInput {
  return page.boundary ? {
    OR: [
      { sortAt: { lt: page.boundary.at } },
      { sortAt: page.boundary.at, id: { lt: page.boundary.id } }
    ]
  } : {};
}

function requestId(response: Response): string {
  const value = response.locals.requestId;
  return typeof value === 'string' && /^[0-9a-f-]{36}$/.test(value) ? value : randomUUID();
}

@Injectable()
export class MembershipReviewService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(ReviewThrottleService) private readonly throttle: ReviewThrottleService
  ) {}

  private async safe<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof AuthError) throw error;
      if ((error as { code?: string })?.code === 'P2002') {
        throw new AuthError('APPLICATION_CONFLICT', 409);
      }
      throw new AuthError('SERVICE_NOT_READY', 503);
    }
  }

  private async actor(tx: Tx, request: Request): Promise<Actor> {
    const token = this.auth.security.sessionToken(request);
    if (!token) throw new AuthError('SESSION_REQUIRED', 401);
    return this.auth.actorInTransaction(tx, tokenHash(token));
  }

  private admin(actor: Actor): void {
    if (actor.mfaRecoveryUntil) throw new AuthError('MFA_RECOVERY_RESTRICTED', 403);
    if (actor.status !== 'ACTIVE' || actor.role !== 'SUPER_ADMIN') {
      throw new AuthError('FORBIDDEN', 403);
    }
    if (!validMfa(actor)) throw new AuthError('MFA_REQUIRED', 403);
  }

  async list(request: Request, query: unknown) {
    const page = reviewPage(query, 'admin-status', true);
    return this.safe(() => this.db.$transaction(async tx => {
      const actor = await this.actor(tx, request);
      this.admin(actor);
      const rows = await tx.membershipReview.findMany({
        where: { status: page.status, ...pageWhere(page) },
        orderBy: [{ sortAt: 'desc' }, { id: 'desc' }],
        take: page.limit + 1,
        select: { ...ADMIN_SELECT, rejectionReason: false }
      });
      const items = rows.slice(0, page.limit);
      return {
        items: items.map(row => adminApplication({ ...row, rejectionReason: null }, actor.id)),
        nextCursor: rows.length > page.limit ? reviewCursor(items.at(-1)!, page.scope) : null
      };
    }));
  }

  async detail(request: Request, idValue: unknown) {
    const id = reviewUuid(idValue);
    return this.safe(() => this.db.$transaction(async tx => {
      const actor = await this.actor(tx, request);
      this.admin(actor);
      const row = await tx.membershipReview.findUnique({ where: { id }, select: ADMIN_SELECT });
      if (!row) throw new AuthError('APPLICATION_NOT_FOUND', 404);
      return { application: adminApplication(row, actor.id) };
    }));
  }

  async history(request: Request, query: unknown, idValue?: unknown) {
    const id = idValue === undefined ? null : reviewUuid(idValue);
    return this.safe(() => this.db.$transaction(async tx => {
      const actor = await this.actor(tx, request);
      if (id) this.admin(actor);
      const anchor = id ? await tx.membershipReview.findUnique({
        where: { id },
        select: { userId: true }
      }) : null;
      if (id && !anchor) throw new AuthError('APPLICATION_NOT_FOUND', 404);
      const userId = anchor?.userId ?? actor.id;
      const page = reviewPage(query, (id ? 'admin-history:' : 'self-history:') + userId);
      if (id) {
        const rows = await tx.membershipReview.findMany({
          where: { userId, ...pageWhere(page) },
          orderBy: [{ sortAt: 'desc' }, { id: 'desc' }],
          take: page.limit + 1,
          select: ADMIN_SELECT
        });
        const items = rows.slice(0, page.limit);
        return {
          items: items.map(row => adminApplication(row, actor.id)),
          nextCursor: rows.length > page.limit ? reviewCursor(items.at(-1)!, page.scope) : null
        };
      }
      const rows = await tx.membershipReview.findMany({
        where: { userId: actor.id, ...pageWhere(page) },
        orderBy: [{ sortAt: 'desc' }, { id: 'desc' }],
        take: page.limit + 1,
        select: REVIEW_SELECT
      });
      const items = rows.slice(0, page.limit);
      if (!items.length && ['PENDING', 'REJECTED'].includes(actor.status)) {
        const exists = await tx.membershipReview.count({ where: { userId: actor.id } });
        if (!exists) throw new AuthError('SERVICE_NOT_READY', 503);
      }
      return {
        items: items.map(application),
        nextCursor: rows.length > page.limit ? reviewCursor(items.at(-1)!, page.scope) : null
      };
    }));
  }

  async current(request: Request) {
    return this.safe(() => this.db.$transaction(async tx => {
      const actor = await this.actor(tx, request);
      const row = await tx.membershipReview.findFirst({
        where: { userId: actor.id },
        orderBy: { round: 'desc' },
        select: REVIEW_SELECT
      });
      if (['PENDING', 'REJECTED'].includes(actor.status) && (!row || row.status !== actor.status)) {
        throw new AuthError('SERVICE_NOT_READY', 503);
      }
      return {
        memberStatus: actor.status,
        current: row ? application(row) : null,
        canResubmit: actor.role === 'MEMBER' && actor.status === 'REJECTED' && row?.status === 'REJECTED'
      };
    }));
  }

  private async lockUsersAndSessions(tx: Tx, ids: string[]): Promise<void> {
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

  async decide(request: Request, response: Response, idValue: unknown, body: unknown, reject: boolean) {
    const id = reviewUuid(idValue);
    const data = reviewObject(body, reject ? ['expectedVersion', 'reason'] : ['expectedVersion']);
    const expectedVersion = reviewVersion(data.expectedVersion);
    const reason = reject ? rejectionReason(data.reason) : null;
    const initialActor = await this.auth.authenticate(request, false);
    this.admin(initialActor);
    this.auth.security.origin(request);
    this.auth.security.csrf(request, initialActor.tokenHash);

    return this.safe(async () => {
      const anchor = await this.db.membershipReview.findUnique({ where: { id }, select: { userId: true } });
      if (!anchor) throw new AuthError('APPLICATION_NOT_FOUND', 404);
      if (anchor.userId === initialActor.id) throw new AuthError('APPLICATION_CONFLICT', 409);
      await this.throttle.reserve(initialActor.id, clientIp(request), false);

      return this.db.$transaction(async tx => {
        await this.lockUsersAndSessions(tx, [initialActor.id, anchor.userId]);
        await tx.$queryRaw`SELECT id FROM app.membership_reviews WHERE id=${id}::uuid FOR UPDATE`;
        const actor = await this.actor(tx, request);
        this.admin(actor);
        this.auth.requireFreshMfa(actor);

        const row = await tx.membershipReview.findUnique({ where: { id }, select: ADMIN_SELECT });
        if (!row) throw new AuthError('APPLICATION_NOT_FOUND', 404);
        if (row.version !== expectedVersion || row.status !== 'PENDING' || row.applicant.membershipReviews[0]?.id !== id) {
          throw new AuthError('APPLICATION_CONFLICT', 409);
        }
        if (row.applicant.role !== 'MEMBER' || row.applicant.status !== 'PENDING') {
          throw new AuthError('APPLICATION_STATE_INVALID', 409);
        }
        const now = new Date();
        const changed = await tx.membershipReview.updateMany({
          where: { id, version: expectedVersion, status: 'PENDING' },
          data: {
            status: reject ? 'REJECTED' : 'APPROVED',
            version: 2,
            reviewerId: actor.id,
            reviewedAt: now,
            rejectionReason: reason
          }
        });
        if (changed.count !== 1) throw new AuthError('APPLICATION_CONFLICT', 409);
        const memberStatus = reject ? 'REJECTED' : 'ACTIVE';
        await tx.user.update({ where: { id: anchor.userId }, data: { status: memberStatus } });
        await tx.membershipReviewEvent.create({
          data: {
            userId: anchor.userId,
            reviewId: id,
            round: row.round,
            kind: reject ? 'REJECTED' : 'APPROVED',
            previousStatus: 'PENDING',
            nextStatus: memberStatus,
            actorId: actor.id,
            requestId: requestId(response)
          },
          select: { id: true }
        });
        await enqueueMembershipEvent(tx, id, 'MEMBERSHIP_DECIDED', 2);
        await tx.session.updateMany({
          where: { userId: anchor.userId, revokedAt: null },
          data: { revokedAt: now }
        });
        const updated = await tx.membershipReview.findUniqueOrThrow({ where: { id }, select: ADMIN_SELECT });
        return { application: adminApplication(updated, actor.id), memberStatus };
      }, { timeout: 10000 });
    });
  }

  async resubmit(request: Request, response: Response, body: unknown) {
    const initialActor = await this.auth.authenticate(request, false);
    const data = resubmissionInput(body, initialActor.email);
    this.auth.security.origin(request);
    this.auth.security.csrf(request, initialActor.tokenHash);
    const result = await this.safe(async () => {
      const anchor = await this.db.membershipReview.findUnique({
        where: { id: data.applicationId },
        select: { userId: true }
      });
      if (!anchor || anchor.userId !== initialActor.id) throw new AuthError('APPLICATION_NOT_FOUND', 404);
      if (initialActor.role !== 'MEMBER' || initialActor.status !== 'REJECTED') {
        throw new AuthError('APPLICATION_STATE_INVALID', 409);
      }
      await this.throttle.reserve(initialActor.id, clientIp(request), true);

      return this.db.$transaction(async tx => {
        await this.lockUsersAndSessions(tx, [initialActor.id]);
        await tx.$queryRaw`SELECT id FROM app.membership_reviews WHERE id=${data.applicationId}::uuid FOR UPDATE`;
        const latest = await tx.membershipReview.findFirst({
          where: { userId: initialActor.id },
          orderBy: { round: 'desc' },
          select: { id: true, version: true, status: true, round: true }
        });
        if (!latest || latest.id !== data.applicationId || latest.version !== data.expectedVersion || latest.status !== 'REJECTED') {
          throw new AuthError('APPLICATION_CONFLICT', 409);
        }
        const actor = await this.actor(tx, request);
        if (actor.role !== 'MEMBER' || actor.status !== 'REJECTED' || actor.mfaRecoveryUntil) {
          throw new AuthError('APPLICATION_STATE_INVALID', 409);
        }
        const user = await tx.user.update({
          where: { id: actor.id },
          data: { name: data.name, department: data.department, status: 'PENDING' },
          select: { id: true, name: true, department: true }
        });
        const next = await createPendingReview(tx, user, latest.round + 1, requestId(response));
        await tx.session.updateMany({
          where: { userId: actor.id, revokedAt: null },
          data: { revokedAt: new Date() }
        });
        return {
          status: 'PENDING',
          applicationId: next.id,
          round: next.round,
          version: next.version,
          nextAction: 'LOGIN'
        };
      }, { timeout: 10000 });
    });
    this.auth.security.clearSession(response);
    this.auth.browser.clearBinding(response);
    return result;
  }
}
