import 'reflect-metadata';
import { loadPhotoSettings } from '../scripts/photo-settings.mjs';
import type { PhotoConfig } from './modules/buildings/photo-storage.service.js';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { readRuntimeConfig } from './common/config/runtime.js';
import { configureHttp } from './common/http/configure.js';

async function bootstrap(): Promise<void> {
  const config = readRuntimeConfig(process.env);
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(config, undefined, undefined, undefined, loadPhotoSettings(config.target) as PhotoConfig), {
    bodyParser: false,
    logger: false,
    forceCloseConnections: true
  });
  configureHttp(app);
  app.enableShutdownHooks(['SIGINT', 'SIGTERM']);
  await app.listen(config.port, config.host);
  console.log(JSON.stringify({
    event: 'API_STARTED',
    host: config.host,
    port: config.port,
    target: config.target
  }));
}
bootstrap().catch(() => {
  console.error(JSON.stringify({ event: 'START_FAILED', code: 'CONFIG_OR_START_FAILURE' }));
  process.exitCode = 1;
});
