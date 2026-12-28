import 'reflect-metadata';
import { loadPhotoSettings } from '../scripts/photo-settings.mjs';
import type { PhotoConfig } from './modules/buildings/photo-storage.service.js';
import { loadAuthSettings } from '../scripts/auth-settings.mjs';
import { loadMfaSettings } from '../scripts/mfa-settings.mjs';
import { loadGoogleSettings } from '../scripts/google-settings.mjs';
import { loadSlackSettings } from '../scripts/slack-settings.mjs';
import type { AuthConfig } from './modules/auth/auth-security.js';
import type { MfaConfig } from './modules/auth/mfa-crypto.js';
import type { GoogleConfig } from './modules/auth/google-provider.js';
import type { SlackConfig } from './modules/slack/slack-config.js';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { readRuntimeConfig } from './common/config/runtime.js';
import { configureHttp } from './common/http/configure.js';

async function bootstrap(): Promise<void> {
  const config = readRuntimeConfig(process.env);
  const production = config.target === 'prod';
  // Off unless explicitly enabled (retention for sessions is still undecided, Q-19).
  const flag = process.env.RETENTION_CLEANUP_ENABLED;
  if (flag !== undefined && flag !== 'true' && flag !== 'false') throw Object.assign(new Error('Invalid retention setting'), { variables: ['RETENTION_CLEANUP_ENABLED'] });
  const retention = flag === 'true';
  // Prod reads only environment variables.
  const module = production
    ? AppModule.register(config, loadAuthSettings('prod') as AuthConfig, loadMfaSettings('prod') as MfaConfig, loadGoogleSettings('prod') as GoogleConfig, loadPhotoSettings('prod') as PhotoConfig, loadSlackSettings('prod') as SlackConfig, undefined, retention)
    : AppModule.register(config, undefined, undefined, undefined, loadPhotoSettings(config.target) as PhotoConfig, undefined, undefined, retention);
  const app = await NestFactory.create<NestExpressApplication>(module, {
    bodyParser: false,
    logger: false,
    forceCloseConnections: true
  });
  configureHttp(app, undefined, { production });
  app.enableShutdownHooks(['SIGINT', 'SIGTERM']);
  await app.listen(config.port, config.host);
  console.log(JSON.stringify({
    event: 'API_STARTED',
    host: config.host,
    port: config.port,
    target: config.target
  }));
}
bootstrap().catch((error: unknown) => {
  // Only variable names (never values or URLs) may be logged for configuration failures.
  const variables = (error as { variables?: unknown })?.variables;
  const names = Array.isArray(variables) ? variables.filter(name => typeof name === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(name)) : undefined;
  console.error(JSON.stringify({ event: 'START_FAILED', code: 'CONFIG_OR_START_FAILURE', ...(names?.length ? { variables: names } : {}) }));
  process.exitCode = 1;
});
