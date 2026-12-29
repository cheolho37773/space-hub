import { Controller, Get, HttpCode, Inject, Injectable, Req } from '@nestjs/common';
import type { Request } from 'express';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthError } from '../auth/auth-security.js';
import { BuildingService } from '../buildings/building.service.js';

const REASONS = ['TOKEN_INVALID', 'SCOPE_MISSING', 'UNREACHABLE', 'RATE_LIMITED', 'CHANNEL_NOT_FOUND', 'NOT_IN_CHANNEL', 'ARCHIVED', 'USER_NOT_FOUND', 'OTHER'];
const WAITING = ['PENDING', 'PROCESSING', 'RETRY_WAIT'];

export function summaryNoQuery(request: { query?: unknown }): void {
  if (request.query && typeof request.query === 'object' && Object.keys(request.query).length) throw new AuthError('VALIDATION_FAILED', 400);
}
// Failures in count-descending, then reason-ascending order; unknown stored codes are reported as OTHER.
export function failureList(rows: { reasonCode: string | null; count: number }[]): { reason: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const reason = row.reasonCode && REASONS.includes(row.reasonCode) ? row.reasonCode : 'OTHER';
    counts.set(reason, (counts.get(reason) ?? 0) + row.count);
  }
  return [...counts].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));
}

@Injectable()
export class DeliverySummaryService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(BuildingService) private readonly gate: BuildingService
  ) { }

  async summary(request: Request) {
    await this.gate.initial(request, true, false);
    summaryNoQuery(request);
    return this.gate.safe(async () => {
      const [{ since }] = await this.db.$queryRaw<{ since: Date }[]>`SELECT clock_timestamp() - interval '24 hours' AS since`;
      const states = await this.db.notificationDelivery.groupBy({ by: ['state'], where: { createdAt: { gte: since } }, _count: { _all: true } });
      const count = (names: string[]) => states.filter(row => names.includes(row.state)).reduce((sum, row) => sum + row._count._all, 0);
      const failed = await this.db.notificationDelivery.groupBy({
        by: ['reasonCode'], where: { createdAt: { gte: since }, state: 'FAILED' }, _count: { _all: true }
      });
      const last = await this.db.notificationDelivery.aggregate({ where: { sentAt: { gte: since } }, _max: { sentAt: true } });
      return {
        since: since.toISOString(), sent: count(['SENT']), waiting: count(WAITING), failed: count(['FAILED']), skipped: count(['SKIPPED']),
        failures: failureList(failed.map(row => ({ reasonCode: row.reasonCode, count: row._count._all }))),
        lastSentAt: last._max.sentAt?.toISOString() ?? null
      };
    });
  }
}

@Controller('admin/slack')
export class DeliverySummaryController {
  constructor(@Inject(DeliverySummaryService) private readonly service: DeliverySummaryService) { }
  @Get('delivery-summary')
  @HttpCode(200)
  summary(@Req() request: Request) {
    return this.service.summary(request);
  }
}
