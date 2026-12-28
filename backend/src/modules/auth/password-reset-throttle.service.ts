import { Inject, Injectable } from '@nestjs/common';
import { RATE_LIMITS } from './rate-limits.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthService } from './auth.service.js';
import { AuthError, tokenHash } from './auth-security.js';

@Injectable()
export class PasswordResetThrottleService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(AuthService) private readonly auth: AuthService
  ) {}

  async reserve(identity: string, ip: string, purpose: 'request' | 'action' | 'change'): Promise<boolean> {
    const bucket = Math.floor(Date.now() / 900000);
    const expiresAt = new Date((bucket + 1) * 900000);
    const entries = [
      { name: 'identity', value: identity, limit: purpose === 'request' ? RATE_LIMITS.passwordReset.requestIdentity : RATE_LIMITS.passwordReset.actionIdentity, soft: purpose === 'request' },
      { name: 'ip', value: ip, limit: RATE_LIMITS.passwordReset.ip, soft: false }
    ].map(item => ({
      ...item,
      key: tokenHash(this.auth.security.hmac('password-reset-' + purpose + '-' + item.name, `${bucket}:${item.value}`))
    })).sort((a, b) => a.key.localeCompare(b.key));
    let result: { soft: boolean; hard: boolean };
    try {
      result = await this.db.$transaction(async tx => {
        let soft = false;
        let hard = false;
        for (const entry of entries) {
          const rows = await tx.$queryRaw<{ count: number }[]>`
            INSERT INTO app.auth_throttles(key,count,"expiresAt") VALUES(${entry.key},1,${expiresAt})
            ON CONFLICT(key) DO UPDATE SET count=LEAST(app.auth_throttles.count+1,${entry.limit + 1}) RETURNING count
          `;
          if (rows[0]!.count > entry.limit) {
            if (entry.soft) soft = true;
            else hard = true;
          }
        }
        await tx.$executeRaw`DELETE FROM app.auth_throttles WHERE key IN (
          SELECT key FROM app.auth_throttles WHERE "expiresAt"<${new Date()} ORDER BY key LIMIT 100
        )`;
        return { soft, hard };
      });
    } catch {
      throw new AuthError('SERVICE_NOT_READY', 503);
    }
    if (result.hard) {
      throw new AuthError('AUTH_RATE_LIMITED', 429, Math.max(1, Math.ceil((expiresAt.getTime() - Date.now()) / 1000)));
    }
    return !result.soft;
  }
}
