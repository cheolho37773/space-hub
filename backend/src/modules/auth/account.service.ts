import { Inject, Injectable } from '@nestjs/common';
import { clientIp } from '../../common/http/client-ip.js';
import { RATE_LIMITS } from './rate-limits.js';
import type { Request, Response } from 'express';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthService, type Actor } from './auth.service.js';
import { AuthError, tokenHash } from './auth-security.js';
import { accountProfileInput } from './account-policy.js';
import { reviewObject, reviewUuid } from '../membership-review/review-policy.js';
import { resetPage, resetCursor } from './password-reset-policy.js';

type Tx = Prisma.TransactionClient;
type AccountActor = Actor & { familyId: string };
type SessionItem = {
  id: string;
  current: boolean;
  issuedAt: Date;
  lastSeenAt: Date;
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
  authenticationMethod: 'PASSWORD' | 'GOOGLE';
};
const PROFILE_SELECT = { email: true, name: true, department: true, profileVersion: true } as const;

@Injectable()
export class AccountService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(AuthService) private readonly auth: AuthService
  ) { }

  private async safe<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof AuthError) throw error;
      throw new AuthError('SERVICE_NOT_READY', 503);
    }
  }

  private member(actor: Actor, write: boolean): void {
    if (actor.status !== 'ACTIVE') throw new AuthError('FORBIDDEN', 403);
    if (actor.mfaRecoveryUntil) throw new AuthError('MFA_RECOVERY_RESTRICTED', 403);
    if (write && actor.role === 'SUPER_ADMIN') this.auth.requireFreshMfa(actor);
  }

  private async initial(request: Request, write: boolean): Promise<Actor> {
    const actor = await this.auth.authenticate(request, false);
    this.member(actor, write);
    if (write) {
      this.auth.security.origin(request);
      this.auth.security.csrf(request, actor.tokenHash);
    }
    const purpose = write ? 'account-write' : 'account-read';
    const limits = write ? RATE_LIMITS.accountWrite : RATE_LIMITS.accountRead;
    await this.safe(async () => {
      await this.auth.browser.rate(purpose + '-user', actor.id, limits.user);
      await this.auth.browser.rate(purpose + '-ip', clientIp(request), limits.ip);
    });
    return actor;
  }

  private async actor(
    tx: Tx,
    request: Request,
    initial: Actor,
    write: boolean
  ): Promise<AccountActor> {
    await tx.$queryRaw`SELECT id FROM app.users WHERE id=${initial.id}::uuid FOR UPDATE`;
    await this.auth.lockMfaRows(tx, initial.id);
    await tx.$queryRaw`SELECT id FROM app.sessions WHERE "userId"=${initial.id}::uuid ORDER BY id FOR UPDATE`;
    const token = this.auth.security.sessionToken(request);
    if (!token) throw new AuthError('SESSION_REQUIRED', 401);
    const actor = await this.auth.actorInTransaction(tx, tokenHash(token));
    if (actor.id !== initial.id || actor.authVersion !== initial.authVersion || actor.tokenHash !== initial.tokenHash || !actor.familyId) {
      throw new AuthError('SESSION_INVALID', 401);
    }
    this.member(actor, write);
    return { ...actor, familyId: actor.familyId };
  }

  private clearCurrent(response: Response): void {
    this.auth.security.clearSession(response);
    this.auth.browser.clearBinding(response);
    const options = {
      path: '/api',
      httpOnly: true,
      sameSite: 'lax' as const,
      secure: this.auth.security.config.secure
    };
    for (const prefix of ['sh_method_', 'sh_method_error_']) {
      response.clearCookie(prefix + this.auth.security.config.target, options);
    }
  }

  async profile(request: Request) {
    const initial = await this.initial(request, false);
    return this.safe(() => this.db.$transaction(async tx => {
      const actor = await this.actor(tx, request, initial, false);
      const profile = await tx.user.findUniqueOrThrow({ where: { id: actor.id }, select: PROFILE_SELECT });
      return { profile };
    }));
  }

  async updateProfile(request: Request, value: unknown) {
    const input = accountProfileInput(value);
    const initial = await this.initial(request, true);
    return this.safe(() => this.db.$transaction(async tx => {
      const actor = await this.actor(tx, request, initial, true);
      const current = await tx.user.findUniqueOrThrow({ where: { id: actor.id }, select: PROFILE_SELECT });
      if (current.profileVersion !== input.expectedVersion) throw new AuthError('ACCOUNT_PROFILE_CONFLICT', 409);
      const fields: string[] = [];
      if (current.name !== input.name) fields.push('name');
      if (current.department !== input.department) fields.push('department');
      if (!fields.length) return { profile: current };
      const profile = await tx.user.update({
        where: { id: actor.id },
        data: { name: input.name, department: input.department },
        select: PROFILE_SELECT
      });
      if (profile.profileVersion !== current.profileVersion + 1) throw new AuthError('SERVICE_NOT_READY', 503);
      await tx.accountEvent.create({ data: { userId: actor.id, operation: 'PROFILE_UPDATED', fields }, select: { id: true } });
      return { profile };
    }));
  }

  async sessions(request: Request, query: unknown) {
    const initial = await this.initial(request, false);
    const page = resetPage(query, 'account-sessions:' + initial.id, this.auth.security);
    return this.safe(() => this.db.$transaction(async tx => {
      const actor = await this.actor(tx, request, initial, false);
      const now = new Date();
      const boundary = page.boundary
        ? Prisma.sql`WHERE ("issuedAt",id)<(${page.boundary.at},${page.boundary.id}::uuid)`
        : Prisma.empty;
      const rows = await tx.$queryRaw<SessionItem[]>(Prisma.sql`
        WITH live AS (
          SELECT DISTINCT ON ("familyId") "familyId" AS id,
            ("familyId"=${actor.familyId}::uuid) AS current,"createdAt" AS "issuedAt","lastSeenAt","idleExpiresAt","absoluteExpiresAt","authenticationMethod"
          FROM app.sessions AS s WHERE "userId"=${actor.id}::uuid AND "authVersion"=${actor.authVersion}
            AND "revokedAt" IS NULL AND "absoluteExpiresAt">${now} AND "idleExpiresAt">${now}
            AND ("mfaRecoveryUntil" IS NULL OR "mfaRecoveryUntil">${now})
          ORDER BY "familyId","createdAt" DESC,s.id DESC
        ) SELECT * FROM live ${boundary} ORDER BY "issuedAt" DESC,id DESC LIMIT ${page.limit + 1}::int
      `);
      const items = rows.slice(0, page.limit);
      return {
        items: items.map(row => ({
          ...row,
          issuedAt: row.issuedAt.toISOString(),
          lastSeenAt: row.lastSeenAt.toISOString(),
          idleExpiresAt: row.idleExpiresAt.toISOString(),
          absoluteExpiresAt: row.absoluteExpiresAt.toISOString()
        })),
        nextCursor: rows.length > page.limit
          ? resetCursor({ id: items.at(-1)!.id, createdAt: items.at(-1)!.issuedAt }, page.scope, this.auth.security)
          : null
      };
    }));
  }

  private async families(tx: Tx, actor: AccountActor, now: Date): Promise<string[]> {
    const rows = await tx.session.findMany({
      where: {
        userId: actor.id,
        authVersion: actor.authVersion,
        revokedAt: null,
        absoluteExpiresAt: { gt: now },
        idleExpiresAt: { gt: now },
        OR: [{ mfaRecoveryUntil: null }, { mfaRecoveryUntil: { gt: now } }]
      },
      select: { familyId: true }
    });
    return [...new Set(rows.map(row => row.familyId))];
  }

  async revoke(
    request: Request,
    response: Response,
    value: unknown,
    mode: 'ONE' | 'OTHERS' | 'ALL'
  ) {
    const family = mode === 'ONE' ? reviewUuid(value) : null;
    if (mode !== 'ONE') reviewObject(value, [], []);
    const initial = await this.initial(request, true);
    const result = await this.safe(() => this.db.$transaction(async tx => {
      const actor = await this.actor(tx, request, initial, true);
      const now = new Date();
      const live = await this.families(tx, actor, now);
      const selected = mode === 'ALL' ? live : mode === 'OTHERS' ? live.filter(id => id !== actor.familyId) : live.filter(id => id === family);
      if (!selected.length) return { revokedCount: 0, current: false };
      const where: Prisma.SessionWhereInput = {
        userId: actor.id,
        revokedAt: null,
        ...(mode === 'ALL' ? {} : { familyId: { in: selected } })
      };
      await tx.session.updateMany({ where, data: { revokedAt: now } });
      const operation = mode === 'ALL' ? 'ALL_SESSIONS_REVOKED' : mode === 'OTHERS' ? 'OTHER_SESSIONS_REVOKED' : 'SESSION_REVOKED';
      await tx.accountEvent.create({ data: { userId: actor.id, operation, revokedCount: selected.length }, select: { id: true } });
      return { revokedCount: selected.length, current: selected.includes(actor.familyId) };
    }));
    if (result.current) this.clearCurrent(response);
    return { revokedCount: result.revokedCount };
  }
}
