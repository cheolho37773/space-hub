import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service.js';

@Controller('health')
export class HealthController {
  constructor(@Inject(PrismaService) private readonly database: PrismaService) {}
  @Get('live')
  live(): { status: 'ok' } { return { status: 'ok' }; }
  @Get('ready')
  async ready(): Promise<{ status: 'ready' }> {
    if (!await this.database.isReady()) throw new ServiceUnavailableException();
    return { status: 'ready' };
  }
}
