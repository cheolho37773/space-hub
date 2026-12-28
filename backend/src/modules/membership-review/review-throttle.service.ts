import { Inject, Injectable } from '@nestjs/common';
import { RATE_LIMITS } from '../auth/rate-limits.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthError, tokenHash } from '../auth/auth-security.js';
import { AuthService } from '../auth/auth.service.js';

@Injectable()
export class ReviewThrottleService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(AuthService) private readonly auth: AuthService
  ) {}

  async reserve(userId: string, ip: string, resubmit: boolean): Promise<void> {
    const window = 900000;
    const bucket = Math.floor(Date.now() / window);
    const expiresAt = new Date((bucket + 1) * window);
    const purposes = resubmit
      ? [
        { domain: 'membership-resubmit-member', value: userId, limit: RATE_LIMITS.membershipResubmit.member },
        { domain: 'membership-resubmit-ip', value: ip, limit: RATE_LIMITS.membershipResubmit.ip }
      ]
      : [{ domain: 'membership-review-actor', value: userId, limit: 100 }];
    const keys = purposes.map(item => ({
      key: tokenHash(this.auth.security.hmac(item.domain, `${bucket}:${item.value}`)),
      limit: item.limit
    })).sort((a, b) => a.key.localeCompare(b.key));

    let blocked: boolean;
    try {
      blocked = await this.db.$transaction(async tx => {
        let exceeded = false;
        for (const item of keys) {
          const row = await tx.$queryRaw<{ count: number }[]>`
            INSERT INTO app.auth_throttles(key,count,"expiresAt")
            VALUES(${item.key},1,${expiresAt})
            ON CONFLICT(key) DO UPDATE SET count=LEAST(app.auth_throttles.count+1,${item.limit + 1})
            RETURNING count
          `;
          if (row[0]!.count > item.limit) exceeded = true;
        }
        await tx.$executeRaw`
          DELETE FROM app.auth_throttles WHERE key IN (
            SELECT key FROM app.auth_throttles WHERE "expiresAt"<${new Date()}
            ORDER BY key LIMIT 100
          )
        `;
        return exceeded;
      });
    } catch {
      throw new AuthError('SERVICE_NOT_READY', 503);
    }

    if (blocked) {
      throw new AuthError(
        'AUTH_RATE_LIMITED',
        429,
        Math.max(1, Math.ceil((expiresAt.getTime() - Date.now()) / 1000))
      );
    }
  }
}
