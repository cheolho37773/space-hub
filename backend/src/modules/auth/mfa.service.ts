import { randomBytes, randomUUID } from 'node:crypto';
import { clientIp } from '../../common/http/client-ip.js';
import { Inject, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import QRCode from 'qrcode';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import type { Prisma, MfaFactor } from '../../generated/prisma/client.js';
import { AuthError, tokenHash } from './auth-security.js';
import { AuthService, type Actor } from './auth.service.js';
import { validMfa } from './mfa-freshness.js';
import { MFA_CONFIG, MfaCrypto, type MfaConfig } from './mfa-crypto.js';
import { verifyPassword } from './password.service.js';
type Tx = Prisma.TransactionClient;
function input(body: unknown, keys: string[]): Record<string, string> {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== keys.length
    || Object.keys(body).some(key => !keys.includes(key))
    || keys.some(key => typeof (body as Record<string, unknown>)[key] !== 'string')) throw new AuthError('VALIDATION_FAILED', 400);
  const data = body as Record<string, string>;
  if (keys.includes('password')
    && (!data.password || Buffer.byteLength(data.password, 'utf8') > 1024 || data.password.includes('\0'))) throw new AuthError('VALIDATION_FAILED', 400);
  if (keys.includes('code') && !/^\d{6}$/.test(data.code!)) throw new AuthError('VALIDATION_FAILED', 400);
  if (keys.includes('enrollmentId')
    && !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(data.enrollmentId!)) throw new AuthError('VALIDATION_FAILED', 400);
  if (keys.includes('recoveryCode') && !/^(?:[A-F0-9]{5}-){7}[A-F0-9]{5}$/i.test(data.recoveryCode!)) throw new AuthError('VALIDATION_FAILED', 400);
  if (keys.includes('grant') && !/^[A-Za-z0-9_-]{43}$/.test(data.grant!)) throw new AuthError('VALIDATION_FAILED', 400);
  return data;
}
function admin(actor: Actor): void {
  if (actor.status !== 'ACTIVE' || actor.role !== 'SUPER_ADMIN') throw new AuthError('FORBIDDEN', 403);
}
@Injectable()
export class MfaService {
  readonly crypto: MfaCrypto;
  constructor(@Inject(PrismaService) private readonly db: PrismaService, @Inject(AuthService) private readonly auth: AuthService, @Inject(MFA_CONFIG) config: MfaConfig) {
    this.crypto = new MfaCrypto(config);
  }
  private event(tx: Tx, userId: string, kind: string, requestId: string, failed = false) {
    return tx.mfaSecurityEvent.create({
data: {
        userId,
        kind,
        reasonCode: failed ? 'AUTHENTICATION_FAILED' : 'LOCAL_MFA_OPERATION',
        actorType: 'MEMBER',
        requestId
      }, select: { id: true }
});
  }
  private async password(tx: Tx, actor: Actor, password: string): Promise<void> {
    const credential = await tx.passwordCredential.findUnique({ where: { userId: actor.id }, select: { passwordHash: true } });
    if (!credential || !await verifyPassword(password, credential.passwordHash)) throw new AuthError('MFA_INVALID', 401);
  }
  private factor(tx: Tx, actor: Actor) {
    return tx.mfaFactor.findUnique({ where: { userId: actor.id } });
  }
  private async codes(tx: Tx, actor: Actor, factorVersion: string): Promise<string[]> {
    const generation = randomUUID(), codes = this.crypto.recoveryCodes(), now = new Date();
    await tx.mfaRecoveryCode.updateMany({ where: { userId: actor.id, revokedAt: null }, data: { revokedAt: now } });
    await tx.mfaFactor.update({ where: { userId: actor.id }, data: { recoveryGeneration: generation } });
    await tx.mfaRecoveryCode.createMany({
data: codes.map(code => ({
        id: randomUUID(),
        userId: actor.id,
        factorVersion,
        recoveryGeneration: generation,
        codeHash: this.crypto.hash(actor.id, generation, code)
      }))
});
    return codes;
  }
  private async rotate(tx: Tx, actor: Actor, response: Response, options: {
    global?: boolean;
    verifiedVersion?: string;
    recoveryUntil?: Date
  } = {}) {
    const now = new Date();
    if (!actor.familyId) throw new AuthError('SESSION_INVALID', 401);
    if (actor.absoluteExpiresAt <= now || actor.idleExpiresAt <= now
      || (actor.mfaRecoveryUntil && actor.mfaRecoveryUntil <= now)) throw new AuthError('SESSION_INVALID', 401);
    let version = actor.authVersion;
    if (options.global) {
      const rows = await tx.$queryRaw<{ authVersion: number }[]>`UPDATE app.users SET "authVersion"="authVersion"+1 WHERE id=${actor.id}::uuid RETURNING "authVersion"`;
      version = rows[0]!.authVersion;
      await tx.session.updateMany({ where: { userId: actor.id, revokedAt: null }, data: { revokedAt: now } });
    } else await tx.session.updateMany({ where: { tokenHash: actor.tokenHash, revokedAt: null }, data: { revokedAt: now } });
    const token = randomBytes(32).toString('base64url'), hash = tokenHash(token), recoveryUntil = options.recoveryUntil ? new Date(Math.min(options.recoveryUntil.getTime(), actor.absoluteExpiresAt.getTime())) : null;
    await tx.session.create({
data: {
        userId: actor.id,
        tokenHash: hash,
        authVersion: version,
        authenticationMethod: actor.authenticationMethod ?? 'PASSWORD',
        familyId: actor.familyId,
        lastSeenAt: now,
        idleExpiresAt: new Date(Math.min(now.getTime() + 1800000, actor.absoluteExpiresAt.getTime(), recoveryUntil?.getTime() ?? Infinity)),
        absoluteExpiresAt: actor.absoluteExpiresAt,
        mfaVerifiedAt: options.verifiedVersion ? now : null,
        mfaFactorVersion: options.verifiedVersion ?? null,
        mfaRecoveryUntil: recoveryUntil
      }
});
    const current = await this.auth.actorInTransaction(tx, hash);
    // Cookie emission must happen after COMMIT; carry this closure back to mutate.
    return { auth: this.auth.stateFor(current), setCookie: () => this.auth.security.setSession(response, token, actor.absoluteExpiresAt) };
  }
  private async mutate<T>(request: Request, response: Response, kind: string, work: (tx: Tx, actor: Actor) => Promise<{
    value: T;
    setCookie?: () => void;
    kind?: string
  }>, reserve = true): Promise<T> {
    const actor = await this.auth.authenticate(request, false);
    admin(actor);
    this.auth.security.origin(request);
    this.auth.security.csrf(request, actor.tokenHash);
    const requestId = typeof response.locals.requestId === 'string' && /^[0-9a-f-]{36}$/.test(response.locals.requestId)
      ? response.locals.requestId
      : randomUUID();
    try {
      const key = reserve ? await this.auth.reserveMfa(actor.id, clientIp(request)) : null;
      const result = await this.db.$transaction(async tx => {
        const current = await this.auth.actorInTransaction(tx, actor.tokenHash);
        admin(current);
        const result = await work(tx, current);
        await this.event(tx, current.id, result.kind ?? kind, requestId);
        if (key) await tx.authThrottle.updateMany({ where: { key }, data: { count: 0 } });
        return result;
      }, { timeout: 10000 });
      result.setCookie?.();
      return result.value;
    } catch (error) {
      try {
        await this.event(this.db as unknown as Tx, actor.id, 'MFA_FAILED', requestId, true);
      } catch {
        throw new AuthError('SERVICE_NOT_READY', 503);
      }
      if (error instanceof AuthError) throw error;
      throw new AuthError('SERVICE_NOT_READY', 503);
    }
  }
  async status(request: Request) {
    const actor = await this.auth.authenticate(request, false);
    admin(actor);
    return {
      factorState: actor.factorState ?? 'NONE',
      enrollmentRequired: !actor.factorState || actor.factorState === 'RECOVERY_REQUIRED',
      recoveryExpiresAt: actor.mfaRecoveryUntil?.toISOString() ?? null
    };
  }
  async start(request: Request, response: Response, body: unknown) {
    const data = input(body, ['password']);
    return this.mutate(
      request,
      response,
      'ENROLLMENT_STARTED',
      async (tx, actor) => {
        await this.password(tx, actor, data.password!);
        const factor = await this.factor(tx, actor);
        let purpose = 'INITIAL';
        if (factor?.state === 'RECOVERY_REQUIRED') {
          if (!actor.mfaRecoveryUntil) throw new AuthError('MFA_RECOVERY_RESTRICTED', 403);
          purpose = 'RECOVERY';
        } else if (factor) {
          this.auth.requireFreshMfa(actor);
          purpose = 'REPLACE';
        } else if (actor.mfaRecoveryUntil) throw new AuthError('MFA_STATE_CONFLICT', 409);
        const id = randomUUID(), secret = this.crypto.seed(), expiresAt = new Date(Math.min(Date.now() + 300000, actor.absoluteExpiresAt.getTime(), actor.mfaRecoveryUntil?.getTime() ?? Infinity)), sealed = this.crypto.encrypt(secret, actor.id, `enrollment:${purpose}:${id}`), otpauthUri = this.crypto.uri(secret, actor.email);
        const qrDataUrl = await QRCode.toDataURL(otpauthUri, {
          errorCorrectionLevel: 'M',
          margin: 2,
          width: 256
        });
        await tx.mfaEnrollment.upsert({
          where: { userId: actor.id },
          create: {
            id,
            userId: actor.id,
            sessionHash: actor.tokenHash,
            authVersion: actor.authVersion,
            purpose,
            ...sealed,
            expiresAt
          },
          update: {
            id,
            sessionHash: actor.tokenHash,
            authVersion: actor.authVersion,
            purpose,
            ...sealed,
            expiresAt,
            consumedAt: null,
            cancelledAt: null
          }
        });
        return {
value: {
            enrollmentId: id,
            expiresAt: expiresAt.toISOString(),
            secret,
            otpauthUri,
            qrDataUrl
          }
};
      }
    );
  }
  async confirm(request: Request, response: Response, body: unknown) {
    const data = input(body, ['enrollmentId', 'code']);
    return this.mutate(
      request,
      response,
      'FACTOR_ENROLLED',
      async (tx, actor) => {
        const pending = await tx.mfaEnrollment.findUnique({ where: { userId: actor.id } }), now = new Date();
        if (!pending || pending.id !== data.enrollmentId || pending.sessionHash !== actor.tokenHash
          || pending.authVersion !== actor.authVersion
          || pending.expiresAt <= now
          || pending.consumedAt
          || pending.cancelledAt) throw new AuthError('MFA_ENROLLMENT_EXPIRED', 409);
        const old = await this.factor(tx, actor);
        if (pending.purpose === 'INITIAL' && old
          || pending.purpose === 'RECOVERY' && (!actor.mfaRecoveryUntil || old?.state !== 'RECOVERY_REQUIRED')) throw new AuthError('MFA_STATE_CONFLICT', 409);
        if (pending.purpose === 'REPLACE') {
          this.auth.requireFreshMfa(actor);
          if (old?.state !== 'ACTIVE') throw new AuthError('MFA_STATE_CONFLICT', 409);
        }
        const seed = this.crypto.decrypt(pending, actor.id, `enrollment:${pending.purpose}:${pending.id}`), step = this.crypto.step(seed, data.code!);
        if (step === null) throw new AuthError('MFA_INVALID', 401);
        const consumed = await tx.mfaEnrollment.updateMany({
where: {
            id: pending.id,
            consumedAt: null,
            cancelledAt: null,
            expiresAt: { gt: now }
          }, data: { consumedAt: now }
});
        if (consumed.count !== 1) throw new AuthError('MFA_ENROLLMENT_EXPIRED', 409);
        const factorVersion = randomUUID(), sealed = this.crypto.encrypt(seed, actor.id, `factor:${factorVersion}`), factorData = {
          state: 'ACTIVE',
          factorVersion,
          recoveryGeneration: randomUUID(),
          ...sealed,
          enabledAt: now,
          lastAcceptedStep: step
        };
        await tx.mfaFactor.upsert({
          where: { userId: actor.id },
          create: { userId: actor.id, ...factorData },
          update: factorData
        });
        const recoveryCodes = await this.codes(tx, actor, factorVersion), rotated = await this.rotate(tx, actor, response, { global: true, verifiedVersion: factorVersion });
        return {
          value: { auth: rotated.auth, recoveryCodes },
          setCookie: rotated.setCookie,
          kind: old ? 'FACTOR_REPLACED' : 'FACTOR_ENROLLED'
        };
      }
    );
  }
  async cancel(request: Request, response: Response, body: unknown) {
    const data = input(body, ['enrollmentId']);
    await this.mutate(
      request,
      response,
      'ENROLLMENT_CANCELLED',
      async (tx, actor) => {
        const row = await tx.mfaEnrollment.findUnique({ where: { userId: actor.id } });
        if (!row || row.id !== data.enrollmentId || row.sessionHash !== actor.tokenHash
          || row.authVersion !== actor.authVersion
          || row.consumedAt) throw new AuthError('MFA_ENROLLMENT_EXPIRED', 409);
        await tx.mfaEnrollment.update({ where: { id: row.id }, data: { cancelledAt: new Date() } });
        return { value: undefined };
      },
      false
    );
  }
  private async consumeTotp(tx: Tx, actor: Actor, code: string): Promise<MfaFactor> {
    if (actor.mfaRecoveryUntil) throw new AuthError('MFA_RECOVERY_RESTRICTED', 403);
    const factor = await this.factor(tx, actor);
    if (!factor || factor.state !== 'ACTIVE') throw new AuthError('MFA_REQUIRED', 403);
    const seed = this.crypto.decrypt(factor, actor.id, `factor:${factor.factorVersion}`), step = this.crypto.step(seed, code, factor.lastAcceptedStep);
    if (step === null) throw new AuthError('MFA_INVALID', 401);
    const result = await tx.mfaFactor.updateMany({
where: {
        userId: actor.id,
        factorVersion: factor.factorVersion,
        state: 'ACTIVE',
        lastAcceptedStep: { lt: step }
      }, data: { lastAcceptedStep: step }
});
    if (result.count !== 1) throw new AuthError('MFA_INVALID', 401);
    return factor;
  }
  async verify(request: Request, response: Response, body: unknown, reauth = false) {
    const data = input(body, reauth ? ['password', 'code'] : ['code']);
    return this.mutate(
      request,
      response,
      reauth ? 'REAUTHENTICATED' : 'TOTP_VERIFIED',
      async (tx, actor) => {
        if (!reauth && validMfa(actor)) throw new AuthError('MFA_STATE_CONFLICT', 409);
        if (reauth) await this.password(tx, actor, data.password!);
        const factor = await this.consumeTotp(tx, actor, data.code!), rotated = await this.rotate(tx, actor, response, { verifiedVersion: factor.factorVersion });
        return { value: { auth: rotated.auth }, setCookie: rotated.setCookie };
      }
    );
  }
  async security(request: Request) {
    try {
      return await this.db.$transaction(async tx => {
        const token = this.auth.security.sessionToken(request);
        if (!token) throw new AuthError('SESSION_REQUIRED', 401);
        const actor = await this.auth.actorInTransaction(tx, tokenHash(token));
        admin(actor);
        if (!validMfa(actor)) throw new AuthError('MFA_REQUIRED', 403);
        const factor = await this.factor(tx, actor);
        const count = await tx.mfaRecoveryCode.count({
where: {
            userId: actor.id,
            factorVersion: factor!.factorVersion,
            recoveryGeneration: factor!.recoveryGeneration,
            usedAt: null,
            revokedAt: null
          }
});
        return {
          factorState: 'ACTIVE',
          recoveryCodesRemaining: count,
          freshUntil: this.auth.stateFor(actor).mfa.freshUntil,
          freshnessPolicy: this.auth.freshnessPolicy
        };
      });
    } catch (error) {
      if (error instanceof AuthError) throw error;
      throw new AuthError('SERVICE_NOT_READY', 503);
    }
  }
  async rotateCodes(request: Request, response: Response, body: unknown) {
    if (body !== undefined && body !== null
      && (typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length)) throw new AuthError('VALIDATION_FAILED', 400);
    return this.mutate(
      request,
      response,
      'RECOVERY_CODES_ROTATED',
      async (tx, actor) => {
        this.auth.requireFreshMfa(actor);
        return { value: { recoveryCodes: await this.codes(tx, actor, actor.factorVersion!) } };
      }
    );
  }
  async recover(request: Request, response: Response, body: unknown, offline = false) {
    const data = input(body, offline ? ['password', 'grant'] : ['password', 'recoveryCode']);
    return this.mutate(
      request,
      response,
      offline ? 'OFFLINE_USED' : 'RECOVERY_STARTED',
      async (tx, actor) => {
        await this.password(tx, actor, data.password!);
        const factor = await this.factor(tx, actor);
        if (!factor) throw new AuthError('MFA_INVALID', 401);
        const now = new Date();
        if (offline) {
          const grantHash = this.crypto.hash(actor.id, factor.factorVersion, data.grant!, 'offline-grant'), row = await tx.offlineMfaRecoveryRequest.findFirst({
where: {
              userId: actor.id,
              target: this.crypto.config.target,
              factorVersion: factor.factorVersion,
              grantHash,
              approvedAuthVersion: actor.authVersion,
              approvedAt: { not: null },
              usedAt: null,
              expiresAt: { gt: now }
            }
});
          if (!row || factor.state !== 'RECOVERY_REQUIRED') throw new AuthError('MFA_INVALID', 401);
          const used = await tx.offlineMfaRecoveryRequest.updateMany({
where: {
              id: row.id,
              usedAt: null,
              expiresAt: { gt: now }
            }, data: { usedAt: now }
});
          if (used.count !== 1) throw new AuthError('MFA_INVALID', 401);
        } else {
          const codeHash = this.crypto.hash(actor.id, factor.recoveryGeneration, data.recoveryCode!.toUpperCase()), used = await tx.mfaRecoveryCode.updateMany({
where: {
              userId: actor.id,
              factorVersion: factor.factorVersion,
              recoveryGeneration: factor.recoveryGeneration,
              codeHash,
              usedAt: null,
              revokedAt: null
            }, data: { usedAt: now }
});
          if (used.count !== 1) throw new AuthError('MFA_INVALID', 401);
        }
        await tx.mfaFactor.update({ where: { userId: actor.id }, data: { state: 'RECOVERY_REQUIRED' } });
        await tx.mfaEnrollment.updateMany({ where: { userId: actor.id, consumedAt: null }, data: { cancelledAt: now } });
        const recoveryUntil = new Date(now.getTime() + 600000), rotated = await this.rotate(tx, actor, response, { global: true, recoveryUntil });
        return { value: { auth: rotated.auth, recoveryExpiresAt: new Date(Math.min(recoveryUntil.getTime(), actor.absoluteExpiresAt.getTime())).toISOString() }, setCookie: rotated.setCookie };
      }
    );
  }
}
