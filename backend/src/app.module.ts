import { Module, type DynamicModule } from '@nestjs/common';
import { APP_CONFIG, type RuntimeConfig } from './common/config/runtime.js';
import { PrismaService } from './common/prisma/prisma.service.js';
import { MembersService } from './modules/members/members.service.js';
import { PasswordCredentialsService } from './modules/auth/password-credentials.service.js';
import { HealthController } from './modules/health/health.controller.js';

import { AUTH_CONFIG, type AuthConfig } from './modules/auth/auth-security.js';
import { AuthService } from './modules/auth/auth.service.js';
import { AuthController } from './modules/auth/auth.controller.js';
import { SignupService } from './modules/auth/signup.service.js';
import { SessionGuard, ActiveMemberGuard, AdminMfaGuard } from './modules/auth/auth.guards.js';
import { loadAuthSettings } from '../scripts/auth-settings.mjs';

@Module({})
export class AppModule {
  static register(config: RuntimeConfig, authConfig: AuthConfig = loadAuthSettings(config.target) as AuthConfig): DynamicModule {
    return { module: AppModule, controllers: [HealthController, AuthController], providers: [{ provide: AUTH_CONFIG, useValue: authConfig }, AuthService, SignupService, SessionGuard, ActiveMemberGuard, AdminMfaGuard, { provide: APP_CONFIG, useValue: config }, PrismaService, MembersService, PasswordCredentialsService], exports: [AuthService, SignupService, SessionGuard, ActiveMemberGuard, AdminMfaGuard, PrismaService, MembersService, PasswordCredentialsService] };
  }
}
