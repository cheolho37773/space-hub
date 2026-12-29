import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthError, tokenHash } from '../auth/auth-security.js';
import { AuthService } from '../auth/auth.service.js';

@Injectable()
export class MemberAdminThrottleService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(AuthService) private readonly auth: AuthService
  ) {}

  async reserve(actorId: string, search: boolean): Promise<void> {
    return this.reservePurpose(actorId, search ? 'member-admin-search' : 'member-admin-status', search ? 60 : 100);
  }

  async reserveRole(actorId: string): Promise<void> {
    return this.reservePurpose(actorId, 'member-admin-role', 100);
  }

  private async reservePurpose(actorId: string, domain: string, limit: number): Promise<void> {
    const bucket = Math.floor(Date.now() / 900000);
    const expiresAt = new Date((bucket + 1) * 900000);
    const key = tokenHash(this.auth.security.hmac(domain, `${bucket}:${actorId}`));
    let count: number;
    try {
      count = await this.db.$transaction(async tx => {
        const rows = await tx.$queryRaw<{ count: number }[]>`
          INSERT INTO app.auth_throttles(key,count,"expiresAt")
          VALUES(${key},1,${expiresAt})
          ON CONFLICT(key) DO UPDATE SET count=LEAST(app.auth_throttles.count+1,${limit + 1})
          RETURNING count
        `;
        await tx.$executeRaw`
          DELETE FROM app.auth_throttles WHERE key IN (
            SELECT key FROM app.auth_throttles WHERE "expiresAt"<${new Date()}
            ORDER BY key LIMIT 100
          )
        `;
        return rows[0]!.count;
      });
    } catch {
      throw new AuthError('SERVICE_NOT_READY', 503);
    }
    if (count > limit) {
      throw new AuthError('AUTH_RATE_LIMITED', 429, Math.max(1, Math.ceil((expiresAt.getTime() - Date.now()) / 1000)));
    }
  }
}
