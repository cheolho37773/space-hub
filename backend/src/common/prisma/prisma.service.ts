import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/prisma/client.js';
import { APP_CONFIG, type RuntimeConfig } from '../config/runtime.js';

@Injectable()
export class PrismaService extends PrismaClient implements OnApplicationShutdown {
  constructor(@Inject(APP_CONFIG) readonly config: RuntimeConfig) {
    super({ adapter: new PrismaPg({
      connectionString: config.databaseUrl,
      max: 5,
      connectionTimeoutMillis: 2000,
      statement_timeout: 2000,
      query_timeout: 2000,
      idleTimeoutMillis: 10000,
    }, { schema: 'app' }), log: [] });
  }
  async isReady(): Promise<boolean> {
    try {
      const row = await this.foundationProbe.findUnique({ where: { id: this.config.target === 'prod' ? 'F02-PROD' : 'F02' }, select: { marker: true } });
      return row?.marker === this.config.marker;
    } catch { return false; }
  }
  async onApplicationShutdown(): Promise<void> { await this.$disconnect(); }
}
