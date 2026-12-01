import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { AppModule } from '../dist/src/app.module.js';
import { GoogleAuthService } from '../dist/src/modules/auth/google.service.js';
import { PhotoStorageService } from '../dist/src/modules/buildings/photo-storage.service.js';
import { readRuntimeConfig } from '../dist/src/common/config/runtime.js';
import { configureHttp } from '../dist/src/common/http/configure.js';
import { loadTargetEnv } from '../dist/scripts/settings.mjs';

let app;
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  try {
    if (app) await app.close();
    console.log(JSON.stringify({ event: 'DEV02_READONLY_STOPPED', pid: process.pid, values: 'hidden' }));
  } catch {
    console.log(JSON.stringify({ event: 'DEV02_READONLY_STOP_FAILED', values: 'hidden' }));
    process.exitCode = 1;
  }
}

try {
  const config = readRuntimeConfig(loadTargetEnv('app', 'dev'));
  if (config.target !== 'dev' || config.host !== '127.0.0.1' || config.port !== 43121) throw new Error();
  const module = await Test.createTestingModule({
    imports: [AppModule.register(config,
      { target: 'dev', secret: 'A'.repeat(43), origin: 'http://127.0.0.1:43122', secure: false },
      {
        target: 'dev',
        keyId: 'local-dev-v1',
        encryptionKey: 'A'.repeat(43),
        recoverySecret: 'E'.repeat(43)
      },
      {
        target: 'dev',
        enabled: false,
        clientId: '',
        clientSecret: '',
        redirectUri: 'http://127.0.0.1:43122/api/auth/google/callback',
        encryptionKey: ''
      }
    )]
  })
    // The product's Google lifecycle performs DB cleanup even when OAuth is
    // disabled. Only this harness replaces it; product startup is unchanged.
    .overrideProvider(GoogleAuthService).useValue({})
    .overrideProvider(PhotoStorageService).useValue({}).compile();
  app = module.createNestApplication({ bodyParser: false, logger: false, forceCloseConnections: true });
  app.use((request, response, next) => {
    if (request.method === 'GET' && ['/api/health/live', '/api/health/ready'].includes(request.url)) next();
    else response.status(404).end();
  });
  configureHttp(app, () => { });
  await app.listen(config.port, config.host);
  process.once('SIGTERM', () => {
    void close();
  });
  process.once('SIGINT', () => {
    void close();
  });
  console.log(JSON.stringify({
    event: 'DEV02_READONLY_BOUND',
    target: config.target,
    host: config.host,
    port: app.getHttpServer().address().port,
    pid: process.pid,
    cwd: process.cwd(),
    lifecycleCleanupOverridden: true,
    photoLifecycleOverridden: true,
    otherRequestsBlocked: true,
    actualAuthKeysLoaded: false,
    values: 'hidden'
  }));
} catch {
  console.log(JSON.stringify({ event: 'DEV02_READONLY_START_FAILED', values: 'hidden' }));
  process.exitCode = 1;
  await close();
}
