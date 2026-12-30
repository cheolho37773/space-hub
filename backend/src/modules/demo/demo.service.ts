import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import { clientIp } from '../../common/http/client-ip.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { AuthError, tokenHash } from '../auth/auth-security.js';
import { AuthService, UNUSABLE_PASSWORD_HASH, type Actor } from '../auth/auth.service.js';
import { MFA_CONFIG, MfaCrypto, type MfaConfig } from '../auth/mfa-crypto.js';
import { DEMO_ENTER_LIMITS, GUEST_DOMAIN, guestRole, type GuestRole } from './demo-policy.js';

type Tx = Prisma.TransactionClient;

// Guest entry (B9). Registered in the demo profile only; the live service has no such route.
@Injectable()
export class DemoService {
  private readonly crypto: MfaCrypto;

  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(MFA_CONFIG) mfa: MfaConfig
  ) {
    this.crypto = new MfaCrypto(mfa);
  }

  async enter(request: Request, response: Response, body: unknown) {
    const { security, browser } = this.auth;
    security.origin(request);
    const previous = security.sessionToken(request);
    const previousHash = previous ? tokenHash(previous) : undefined;
    const old = previousHash ? await this.safe(() => this.currentActor(previousHash)) : null;
    security.csrf(request, old?.tokenHash);
    const role = guestRole(body);

    const context = await this.safe(() => browser.snapshot(request, old !== null));
    await this.safe(async () => {
      await browser.rate('demo-enter-ip', clientIp(request), DEMO_ENTER_LIMITS.ip);
      await browser.rate('demo-enter-total', 'all', DEMO_ENTER_LIMITS.total);
    });

    const issued = await this.safe(() => this.db.$transaction(async tx => {
      const locked = await browser.lock(tx, context.bindingHash, context.generation, old !== null);
      const guest = await this.createGuest(tx, role);
      const session = await this.auth.issueSession(tx, guest.id, 'PASSWORD', previousHash, undefined, old ?? undefined);
      await browser.advance(tx, locked, 'SIGNED_IN');
      if (!guest.factorVersion) return session;

      const verifiedAt = new Date();
      await tx.session.updateMany({
        where: { tokenHash: session.actor.tokenHash },
        data: { mfaVerifiedAt: verifiedAt, mfaFactorVersion: guest.factorVersion }
      });
      return { token: session.token, actor: await this.auth.actorInTransaction(tx, session.actor.tokenHash) };
    }));

    security.setSession(response, issued.token, issued.actor.absoluteExpiresAt);
    return this.auth.stateFor(issued.actor);
  }

  private async currentActor(hash: string): Promise<Actor | null> {
    try {
      return await this.db.$transaction(tx => this.auth.actorInTransaction(tx, hash, 'SESSION_READ'));
    } catch (error) {
      if (error instanceof AuthError && error.code === 'SESSION_INVALID') return null;
      throw error;
    }
  }

  private async createGuest(tx: Tx, role: GuestRole): Promise<{ id: string; factorVersion?: string }> {
    const user = await tx.user.create({
      data: {
        email: `guest-${randomBytes(12).toString('hex')}@${GUEST_DOMAIN}`,
        name: `게스트 ${randomInt(1000, 10_000)}`,
        status: 'ACTIVE',
        role: role === 'OPERATOR' ? 'SUPER_ADMIN' : 'MEMBER'
      },
      select: { id: true }
    });
    await tx.passwordCredential.create({ data: { userId: user.id, passwordHash: UNUSABLE_PASSWORD_HASH }, select: { userId: true } });
    if (role !== 'OPERATOR') return user;

    // The seed is random and never shown: the factor only satisfies the unchanged administrator guards.
    const factorVersion = randomUUID(), now = new Date();
    await tx.mfaFactor.create({
      data: {
        userId: user.id, state: 'ACTIVE', factorVersion, recoveryGeneration: randomUUID(),
        ...this.crypto.encrypt(this.crypto.seed(), user.id, `factor:${factorVersion}`),
        enabledAt: now, lastAcceptedStep: Math.floor(now.getTime() / 30_000)
      },
      select: { userId: true }
    });
    return { id: user.id, factorVersion };
  }

  private async safe<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof AuthError) throw error;
      throw new AuthError('SERVICE_NOT_READY', 503);
    }
  }
}
