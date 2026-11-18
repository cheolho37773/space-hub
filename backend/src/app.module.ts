import { Module, type DynamicModule } from '@nestjs/common';
import { APP_CONFIG, type RuntimeConfig } from './common/config/runtime.js';
import { PrismaService } from './common/prisma/prisma.service.js';
import { MembersService } from './modules/members/members.service.js';
import { PasswordCredentialsService } from './modules/auth/password-credentials.service.js';
import { HealthController } from './modules/health/health.controller.js';

@Module({})
export class AppModule {
  static register(config: RuntimeConfig): DynamicModule {
    return { module: AppModule, controllers: [HealthController], providers: [{ provide: APP_CONFIG, useValue: config }, PrismaService, MembersService, PasswordCredentialsService], exports: [PrismaService, MembersService, PasswordCredentialsService] };
  }
}
