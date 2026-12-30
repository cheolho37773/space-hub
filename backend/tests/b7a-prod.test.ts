import { GoogleAuthService } from '../src/modules/auth/google.service.js';
import assert from 'node:assert/strict';
import { request as httpRequest, IncomingMessage } from 'node:http';
import { Socket } from 'node:net';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request } from 'express';
import { AppModule } from '../src/app.module.js';
import { readRuntimeConfig } from '../src/common/config/runtime.js';
import { PrismaService } from '../src/common/prisma/prisma.service.js';
import { configureHttp } from '../src/common/http/configure.js';
import { clientIp, normalizeIp } from '../src/common/http/client-ip.js';
import { AuthBrowserContextService } from '../src/modules/auth/auth-browser-context.js';
import { AuthSecurity, tokenHash, type AuthConfig } from '../src/modules/auth/auth-security.js';
import { RATE_LIMITS } from '../src/modules/auth/rate-limits.js';
import { envPrefix } from '../src/modules/slack/slack-config.js';
import { ProdSettingsError, prodSettings } from '../scripts/prod-settings.mjs';
import { loadAuthSettings, validateAuthSettings } from '../scripts/auth-settings.mjs';
import { loadMfaSettings } from '../scripts/mfa-settings.mjs';
import { loadGoogleSettings } from '../scripts/google-settings.mjs';
import { loadSlackSettings, validateSlackSettings } from '../scripts/slack-settings.mjs';
import { loadPhotoSettings } from '../scripts/photo-settings.mjs';
import { targetOf, validateTargetEnv, databaseUrl } from '../scripts/settings.mjs';

const key = (c: string) => Buffer.alloc(32, c.charCodeAt(0)).toString('base64url');
const DB = 'postgresql://space_hub_app:SYNTHETIC-password-value-1234@space-hub-postgres:5432/space_hub?schema=app';
const prodEnv = (extra: Record<string, string | undefined> = {}): NodeJS.ProcessEnv => ({
  NODE_ENV: 'production',
  APP_ORIGIN: 'https://space-hub.jsnspace.com',
  DATABASE_URL: DB,
  AUTH_SECRET: key('A'),
  MFA_KEY_ID: 'prod-v1',
  MFA_ENCRYPTION_KEY: key('B'),
  MFA_RECOVERY_SECRET: key('C'),
  GOOGLE_OAUTH_ENABLED: 'false',
  GOOGLE_FLOW_ENCRYPTION_KEY: key('D'),
  PHOTO_KEY_ID: 'photos-prod-v1',
  PHOTO_ENCRYPTION_KEY: key('E'),
  S3_ENDPOINT: 'http://garage.storage.svc.cluster.local:3900',
  S3_REGION: 'garage',
  S3_BUCKET: 'space-hub-media',
  S3_RW_ACCESS_KEY_ID: 'GKsynthetic0000rw',
  S3_RW_SECRET_ACCESS_KEY: 'synthetic-rw-secret-value-0001',
  S3_RO_ACCESS_KEY_ID: 'GKsynthetic0000ro',
  S3_RO_SECRET_ACCESS_KEY: 'synthetic-ro-secret-value-0002',
  SLACK_ENABLED: 'false',
  SLACK_ENV_LABEL: 'PROD',
  ...extra
});
const failing = (env: NodeJS.ProcessEnv) => {
  try {
    prodSettings(env);
  } catch (error) {
    assert.ok(error instanceof ProdSettingsError);
    return error;
  }
  throw new Error('expected rejection');
};

test('B7a prod settings: valid environment builds every config from env only', () => {
  const all = prodSettings(prodEnv({ PORT: '8080' }));
  assert.deepEqual([all.runtime.target, all.runtime.host, all.runtime.port], ['prod', '0.0.0.0', 8080]);
  assert.equal(readRuntimeConfig(prodEnv()).target, 'prod');
  assert.deepEqual([all.auth.origin, all.auth.secure], ['https://space-hub.jsnspace.com', true]);
  assert.equal(all.google.redirectUri, 'https://space-hub.jsnspace.com/api/auth/google/callback');
  assert.equal(all.slack.envLabel, 'PROD');
  assert.ok(all.photo.enabled);
  assert.deepEqual([all.photo.enabled, all.photo.target, all.photo.keyId, all.photo.s3.bucket], [true, 'prod', 'photos-prod-v1', 'space-hub-media']);
  assert.equal(prodSettings(prodEnv({ DATABASE_URL: DB.replace('postgresql:', 'postgres:') })).runtime.target, 'prod');
  // Individual loaders take the prod path without opening any .env*/.private file.
  const env = prodEnv();
  for (const load of [loadAuthSettings, loadMfaSettings, loadGoogleSettings, loadSlackSettings, loadPhotoSettings]) {
    assert.ok(load('prod', env));
  }
  prodSettings(prodEnv({
    PHOTO_READ_KEYS: `photos-prod-v0:${key('F')}`,
    GOOGLE_OAUTH_ENABLED: 'true',
    GOOGLE_CLIENT_ID: 'x123.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'synthetic-client-secret',
    SLACK_ENABLED: 'true',
    SLACK_TEAM_ID: 'T0123456',
    SLACK_BOT_TOKEN: 'xoxb-1234567890-abcdef'
  }));
});

test('B7a prod settings: each rejection names only the variable, never a value', () => {
  const cases: [Record<string, string | undefined>, string][] = [
    [{ NODE_ENV: 'development' }, 'NODE_ENV'],
    [{ APP_ORIGIN: 'https://space-hub.jsnspace.com/' }, 'APP_ORIGIN'],
    [{ APP_ORIGIN: 'http://space-hub.jsnspace.com' }, 'APP_ORIGIN'],
    [{ APP_ORIGIN: undefined }, 'APP_ORIGIN'],
    [{ DATABASE_URL: DB.replace('space-hub-postgres', '127.0.0.1') }, 'DATABASE_URL'],
    [{ DATABASE_URL: DB.replace('5432', '5433') }, 'DATABASE_URL'],
    [{ DATABASE_URL: DB.replace('/space_hub?', '/space_hub_dev?') }, 'DATABASE_URL'],
    [{ DATABASE_URL: DB.replace('space_hub_app', 'space_hub_migrator') }, 'DATABASE_URL'],
    [{ DATABASE_URL: DB.replace('schema=app', 'schema=public') }, 'DATABASE_URL'],
    [{ DATABASE_URL: DB + '&sslmode=disable' }, 'DATABASE_URL'],
    [{ DATABASE_URL: 'mysql://x' }, 'DATABASE_URL'],
    [{ PORT: '3000' }, 'PORT'],
    [{ DEV_MFA_SESSION_FRESHNESS: 'false' }, 'DEV_MFA_SESSION_FRESHNESS'],
    [{ DEV_DISABLE_RESOURCE_RATE_LIMIT: '' }, 'DEV_DISABLE_RESOURCE_RATE_LIMIT'],
    [{ AUTH_SECRET: 'short' }, 'AUTH_SECRET'],
    [{ MFA_KEY_ID: 'local-dev-v1' }, 'MFA_KEY_ID'],
    [{ MFA_ENCRYPTION_KEY: undefined }, 'MFA_ENCRYPTION_KEY'],
    [{ MFA_RECOVERY_SECRET: key('B') }, 'MFA_RECOVERY_SECRET'],
    [{ GOOGLE_OAUTH_ENABLED: 'yes' }, 'GOOGLE_OAUTH_ENABLED'],
    [{ GOOGLE_OAUTH_ENABLED: 'true' }, 'GOOGLE_CLIENT_ID'],
    [{ GOOGLE_REDIRECT_URI: 'http://127.0.0.1:43122/api/auth/google/callback' }, 'GOOGLE_REDIRECT_URI'],
    [{ PHOTO_KEY_ID: 'photos-dev-v1' }, 'PHOTO_KEY_ID'],
    [{ PHOTO_ENCRYPTION_KEY: key('A') }, 'PHOTO_ENCRYPTION_KEY'],
    [{ PHOTO_READ_KEYS: 'bad' }, 'PHOTO_READ_KEYS'],
    [{ PHOTO_READ_KEYS: `photos-prod-v1:${key('F')}` }, 'PHOTO_READ_KEYS'],
    [{ PHOTO_READ_KEYS: `photos-prod-v0:${key('E')}` }, 'PHOTO_READ_KEYS'],
    [{ PHOTO_READ_KEYS: `photos-prod-v0:${key('F')},photos-prod-v0:${key('G')}` }, 'PHOTO_READ_KEYS'],
    [{ PHOTO_READ_KEYS: `photos-prod-v0:${key('F')},photos-prod-v2:${key('F')}` }, 'PHOTO_READ_KEYS'],
    [{ S3_ENDPOINT: 'http://127.0.0.1:3900' }, 'S3_ENDPOINT'],
    [{ S3_BUCKET: 'other' }, 'S3_BUCKET'],
    [{ S3_RO_ACCESS_KEY_ID: undefined }, 'S3_RO_ACCESS_KEY_ID'],
    [{ S3_RO_SECRET_ACCESS_KEY: 'synthetic-rw-secret-value-0001' }, 'S3_RO_SECRET_ACCESS_KEY'],
    [{ SLACK_ENV_LABEL: 'DEV' }, 'SLACK_ENV_LABEL'],
    [{ SLACK_ENABLED: 'true' }, 'SLACK_BOT_TOKEN'],
    [{ SLACK_API_BASE: 'http://127.0.0.1:9' }, 'SLACK_API_BASE']
  ];
  for (const [extra, name] of cases) {
    const error = failing(prodEnv(extra));
    assert.ok(error.variables.includes(name), `${name} reported`);
    const secrets = [DB, key('A'), key('B'), key('C'), key('D'), key('E'), 'SYNTHETIC-password-value-1234', ...Object.values(extra)].filter(Boolean) as string[];
    assert.equal(secrets.some(value => error.message.includes(value)), false);
    assert.match(error.message, /values hidden/);
  }
  assert.deepEqual([...failing(prodEnv({ AUTH_SECRET: key('E') })).variables].sort(), ['AUTH_SECRET', 'PHOTO_ENCRYPTION_KEY']);
});

test('B7a dev/test tools and settings keep refusing prod; dev/test behaviour unchanged', () => {
  assert.throws(() => targetOf('prod'), /Explicit dev or test target/);
  assert.throws(() => validateAuthSettings({ AUTH_TARGET: 'prod', AUTH_SECRET: key('A') }, 'prod'));
  assert.throws(() => validateTargetEnv('app', 'prod', {}));
  assert.throws(() => databaseUrl('prod', 'space_hub_app', 'x'.repeat(30)));
  assert.throws(() => validateSlackSettings({ SLACK_ENV_LABEL: 'PROD' }, 'dev'), /SLACK_ENV_LABEL/);
  const dev = readRuntimeConfig({ NODE_ENV: 'development', API_HOST: '127.0.0.1', API_PORT: '43121', DATABASE_URL: databaseUrl('dev', 'space_hub_app', 'x'.repeat(30)) });
  assert.equal(dev.target, 'dev');
  assert.throws(() => new AuthSecurity({ target: 'dev', secret: key('A'), origin: 'https://space-hub.jsnspace.com', secure: true }));
  assert.throws(() => new AuthSecurity({ target: 'prod', secret: key('A'), origin: 'http://127.0.0.1:43122', secure: false }));
  assert.throws(() => new AuthSecurity({ target: 'prod', secret: key('A'), origin: 'https://space-hub.jsnspace.com', secure: false }));
});

test('B7a slack PROD label drops the environment prefix; other labels keep it', () => {
  assert.equal(envPrefix('PROD'), '');
  assert.equal(envPrefix('DEV'), '[space-hub DEV] ');
  assert.equal(envPrefix('TEST'), '[space-hub TEST] ');
  assert.equal(envPrefix(null), '[space-hub DEV] ');
});

test('B7a clientIp: dev/test use the socket and ignore X-Real-IP; normalization', () => {
  const socket = new Socket();
  const request = new IncomingMessage(socket) as Request;
  request.headers = { 'x-real-ip': '203.0.113.9', 'x-forwarded-for': '198.51.100.1' };
  Object.defineProperty(request, 'ip', { value: '127.0.0.1' });
  assert.equal(clientIp(request), '127.0.0.1');
  socket.destroy();
  assert.equal(normalizeIp('203.0.113.9'), '203.0.113.9');
  assert.equal(normalizeIp('2001:DB8:0:0:0:0:0:1'), '2001:db8::1');
  assert.equal(normalizeIp('::ffff:203.0.113.9'), '203.0.113.9');
  for (const bad of ['', 'abc', '1.2.3', '1.2.3.4, 5.6.7.8', '01.2.3.4', 'fe80::1%eth0', '1.2.3.4:80', '[::1]', ' 1.2.3.4']) {
    assert.equal(normalizeIp(bad), null, bad);
  }
});

type Seen = { keys: string[]; cookiesRate: number };
async function startProd() {
  const seen: Seen = { keys: [], cookiesRate: 0 };
  const settings = prodSettings(prodEnv());
  const db: Record<string | symbol, unknown> = new Proxy({}, {
    get(_target, name) {
      if (typeof name === 'symbol' || name === 'then' || name === 'constructor') return undefined;
      if (name === 'config') return settings.runtime;
      if (name === '$transaction') return async (work: (tx: unknown) => unknown) => work(db);
      if (name === '$queryRaw') return async (strings: TemplateStringsArray, ...values: unknown[]) => {
        if (strings.join('').includes('INSERT INTO app.auth_throttles')) {
          seen.keys.push(String(values[0]));
          return [{ count: 1 }];
        }
        return [];
      };
      if (name.startsWith('$')) return async () => 0;
      return new Proxy({}, { get: () => async () => null });
    }
  });
  const module = await Test.createTestingModule({
    imports: [AppModule.register(
      settings.runtime as never, settings.auth as AuthConfig, settings.mfa as never, settings.google as never,
      settings.photo as never, settings.slack as never, { timer: false } as never
    )]
  }).overrideProvider(PrismaService).useValue(db).compile();
  const app = module.createNestApplication<NestExpressApplication>({ logger: false, bodyParser: false });
  configureHttp(app, () => undefined, { production: true });
  await app.listen(0, '127.0.0.1');
  const port = (app.getHttpServer().address() as AddressInfo).port;
  const send = (path: string, headers: string[] = []) => new Promise<{ status: number; body: string; cookies: string[] }>((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, path, headers: ['Host', '127.0.0.1', ...headers] as never }, res => {
      let body = '';
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode!, body, cookies: res.headers['set-cookie'] ?? [] }));
    });
    req.on('error', reject);
    req.end();
  });
  const security = new AuthSecurity(settings.auth as AuthConfig);
  return { app, send, seen, security };
}

test('B7a startup cleanup failure (database down) does not stop the process', async () => {
  const service = Object.create(GoogleAuthService.prototype) as GoogleAuthService;
  let calls = 0;
  Object.assign(service, { auth: { browser: { cleanup: async () => { calls += 1; throw new Error('database down'); } } } });
  await service.onModuleInit();
  service.onModuleDestroy();
  assert.equal(calls, 1);
});

test('B7a prod HTTP: X-Real-IP rules, health exemption, every Set-Cookie Secure, IP bucket from X-Real-IP', async () => {
  const { app, send, seen, security } = await startProd();
  try {
    const ok = await send('/api/auth/session', ['X-Real-IP', '203.0.113.9', 'X-Forwarded-For', '198.51.100.7']);
    assert.equal(ok.status, 200);
    assert.ok(ok.cookies.length >= 2);
    for (const cookie of ok.cookies) assert.match(cookie, /;\s*Secure/i), assert.match(cookie, /HttpOnly/i), assert.match(cookie, /SameSite=Lax/i);
    const bucket = Math.floor(Date.now() / 900000);
    const expected = (ip: string) => tokenHash(security.hmac('browser-bootstrap', `${bucket}:${ip}`));
    assert.ok(seen.keys.includes(expected('203.0.113.9')));
    assert.equal(seen.keys.includes(expected('198.51.100.7')), false);
    const v6 = await send('/api/auth/session', ['X-Real-IP', '2001:DB8::0001']);
    assert.equal(v6.status, 200);
    assert.ok(seen.keys.includes(expected('2001:db8::1')));

    for (const headers of [
      [],
      ['X-Forwarded-For', '198.51.100.7'],
      ['X-Real-IP', 'not-an-ip'],
      ['X-Real-IP', '1.1.1.1, 2.2.2.2'],
      ['X-Real-IP', '1.1.1.1', 'x-real-ip', '2.2.2.2'],
      ['X-Real-IP', '1.1.1.1', 'X-Real-IP', '1.1.1.1']
    ]) {
      const bad = await send('/api/auth/session', headers);
      assert.equal(bad.status, 400, headers.join(' '));
      assert.equal(JSON.parse(bad.body).error.code, 'CLIENT_IP_INVALID');
      assert.equal(bad.cookies.length, 0);
      assert.equal(bad.body.includes('1.1.1.1'), false);
    }
    // Express matches routes case-insensitively, so other spellings must not skip the check.
    for (const path of ['/API/auth/session', '/Api/Auth/Session', '/api/health/other', '/api/health/../auth/session']) {
      assert.equal((await send(path)).status, 400, path);
    }
    assert.equal((await send('/api/health/live')).status, 200);
    assert.equal((await send('/api/health/live', ['X-Real-IP', 'garbage'])).status, 200);
  } finally {
    await app.close();
  }
});

function rateFake() {
  const counts = new Map<string, number>();
  const db = {
    $queryRaw: async (_strings: TemplateStringsArray, ...values: unknown[]) => {
      const cap = Number(values[2]);
      const next = Math.min((counts.get(String(values[0])) ?? 0) + 1, cap);
      counts.set(String(values[0]), next);
      return [{ count: next }];
    }
  };
  const config = { target: 'prod', secret: key('A'), origin: 'https://space-hub.jsnspace.com', secure: true } as AuthConfig;
  return new AuthBrowserContextService(db as never, config);
}

test('B7a same office IP: 30 members opening the busiest screen are not blocked; one runaway member and bulk IP still are', async () => {
  const browser = rateFake();
  const { resourceRead } = RATE_LIMITS;
  // Busiest screen: 6 building/space/reservation reads per open; each of 30 members opens it 20 times.
  for (let open = 0; open < 20; open++) {
    for (let member = 0; member < 30; member++) {
      for (let call = 0; call < 6; call++) {
        await browser.rate('building-read-user', `member-${member}`, resourceRead.user);
        await browser.rate('building-read-ip', '203.0.113.9', resourceRead.ip);
      }
    }
  }
  // 3600 IP-level reads so far: under the 6000 ceiling and each member at 120 of 600.
  await browser.rate('building-read-user', 'member-0', resourceRead.user);
  await browser.rate('building-read-ip', '203.0.113.9', resourceRead.ip);
  for (let i = 0; i < resourceRead.user - 121; i++) await browser.rate('building-read-user', 'member-0', resourceRead.user);
  await assert.rejects(() => browser.rate('building-read-user', 'member-0', resourceRead.user), (e: { code?: string }) => e.code === 'AUTH_RATE_LIMITED');
  await browser.rate('building-read-user', 'member-1', resourceRead.user);
  for (let i = 0; i < resourceRead.ip - 3601; i++) await browser.rate('building-read-ip', '203.0.113.9', resourceRead.ip);
  await assert.rejects(() => browser.rate('building-read-ip', '203.0.113.9', resourceRead.ip), (e: { code?: string }) => e.code === 'AUTH_RATE_LIMITED');
  await browser.rate('building-read-ip', '203.0.113.10', resourceRead.ip);
});

test('B7a limit table: member/account limits kept, IP ceilings widened exactly as designed', () => {
  assert.deepEqual(RATE_LIMITS.login, { account: 5, ip: 300 });
  assert.deepEqual(RATE_LIMITS.mfa, { account: 5, ip: 300 });
  assert.deepEqual(RATE_LIMITS.signup, { email: 3, ip: 30 });
  assert.deepEqual(RATE_LIMITS.resourceRead, { user: 600, ip: 6000 });
  assert.deepEqual(RATE_LIMITS.resourceWrite, { user: 60, ip: 600 });
  assert.deepEqual(RATE_LIMITS.participantSearch, { user: 120, ip: 1200 });
  assert.deepEqual([RATE_LIMITS.accountRead, RATE_LIMITS.accountWrite], [{ user: 100, ip: 1000 }, { user: 20, ip: 200 }]);
  assert.deepEqual([RATE_LIMITS.methodStart, RATE_LIMITS.methodRead], [{ user: 10, ip: 100 }, { user: 100, ip: 1000 }]);
  assert.deepEqual(RATE_LIMITS.googleStart, { binding: 10, ip: 200 });
  assert.equal(RATE_LIMITS.googleCallback.ip, 300);
  assert.equal(RATE_LIMITS.googleFinish.ip, 300);
  assert.equal(RATE_LIMITS.browserBootstrap.ip, 1000);
  assert.deepEqual(RATE_LIMITS.passwordReset, { requestIdentity: 3, actionIdentity: 10, ip: 100 });
  assert.deepEqual(RATE_LIMITS.membershipResubmit, { member: 3, ip: 100 });
});
