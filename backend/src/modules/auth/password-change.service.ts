import { Inject, Injectable } from '@nestjs/common';
import { clientIp } from '../../common/http/client-ip.js';
import type { Request, Response } from 'express';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthService } from './auth.service.js';
import { AuthError, tokenHash } from './auth-security.js';
import { hashPassword, verifyPassword } from './password.service.js';
import { passwordChangeInput } from './password-reset-policy.js';
import { PasswordResetService, passwordTraceId } from './password-reset.service.js';
import { PasswordResetThrottleService } from './password-reset-throttle.service.js';

@Injectable()
export class PasswordChangeService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(PasswordResetService) private readonly resets: PasswordResetService,
    @Inject(PasswordResetThrottleService) private readonly throttle: PasswordResetThrottleService
  ) {}

  async change(request: Request, response: Response, value: unknown): Promise<{ changed: true; nextAction: 'LOGIN' }> {
    const input = passwordChangeInput(value);
    const initial = await this.auth.authenticate(request, false, 'PASSWORD_CHANGE');
    this.auth.security.origin(request);
    this.auth.security.csrf(request, initial.tokenHash);
    try {
      await this.throttle.reserve(initial.id, clientIp(request), 'change');
      const credential = await this.db.passwordCredential.findUnique({ where: { userId: initial.id } });
      if (!credential || !await verifyPassword(input.currentPassword, credential.passwordHash)) {
        throw new AuthError('INVALID_CREDENTIALS', 401);
      }
      const passwordHash = await hashPassword(input.newPassword);
      await this.db.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM app.users WHERE id=${initial.id}::uuid FOR UPDATE`;
        await this.auth.lockMfaRows(tx, initial.id);
        await tx.$queryRaw`SELECT id FROM app.sessions WHERE "userId"=${initial.id}::uuid ORDER BY id FOR UPDATE`;
        await this.resets.lockRequests(tx, initial.id);
        const actor = await this.auth.actorInTransaction(tx, tokenHash(this.auth.security.sessionToken(request)!), 'PASSWORD_CHANGE');
        if (actor.id !== initial.id || actor.authVersion !== initial.authVersion) throw new AuthError('SESSION_INVALID', 401);
        if (!actor.mustChangePassword && actor.role === 'SUPER_ADMIN') this.auth.requireFreshMfa(actor);
        const current = await tx.passwordCredential.findUnique({ where: { userId: actor.id } });
        if (!current || current.passwordHash !== credential.passwordHash
          || current.mustChangePassword !== credential.mustChangePassword
          || current.resetRequestId !== credential.resetRequestId) {
          throw new AuthError('INVALID_CREDENTIALS', 401);
        }
        const changed = await tx.passwordCredential.updateMany({
          where: { userId: actor.id, passwordHash: credential.passwordHash },
          data: {
            passwordHash, changedAt: new Date(), mustChangePassword: false,
            temporaryExpiresAt: null, resetRequestId: null, bootstrapTemporary: false
          }
        });
        if (changed.count !== 1) throw new AuthError('INVALID_CREDENTIALS', 401);
        await this.resets.finishPasswordChange(tx, actor.id, credential.resetRequestId, passwordTraceId(response));
        await tx.session.updateMany({ where: { userId: actor.id, revokedAt: null }, data: { revokedAt: new Date() } });
      }, { timeout: 10000 });
    } catch (error) {
      if (error instanceof AuthError) throw error;
      throw new AuthError('SERVICE_NOT_READY', 503);
    }
    this.auth.security.clearSession(response);
    this.auth.browser.clearBinding(response);
    return { changed: true, nextAction: 'LOGIN' };
  }
}
