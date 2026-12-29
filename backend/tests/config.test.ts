import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chmodSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND, databaseUrl, runtimeConfig, validateUrl, validateTargetEnv, readPrivateEnv } from '../scripts/settings.mjs';
import { Test } from '@nestjs/testing';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { AUTH_CONFIG, AuthError, AuthSecurity } from '../src/modules/auth/auth-security.js';
import type { Request } from 'express';
import { GoogleOidcProvider } from '../src/modules/auth/google-provider.js';
import { validateAuthSettings } from '../scripts/auth-settings.mjs';
import { validateGoogleSettings } from '../scripts/google-settings.mjs';
import { APP_CONFIG, readRuntimeConfig } from '../src/common/config/runtime.js';
import { PrismaService } from '../src/common/prisma/prisma.service.js';

test('configuration: exact loopback/role/schema and encoded credentials; no values in errors', () => {
  const password = 'SYNTHETIC special:@#/$%?\\word with spaces';
  const value = databaseUrl('dev', 'space_hub_app', password);
  assert.equal(decodeURIComponent(new URL(value).password) === password, true);
  const base = {
    DATABASE_URL: value,
    API_HOST: '127.0.0.1',
    API_PORT: '43121',
    NODE_ENV: 'development'
  };
  assert.equal(runtimeConfig(base).marker, 'F02-dev');
  assert.equal(runtimeConfig(base).port, 43121);
  assert.throws(() => validateTargetEnv('app', 'dev', base, { API_PORT: '3000' }), /Conflicting/);
  for (const input of [
    { ...base, DATABASE_URL: undefined },
    { ...base, DATABASE_URL: value.replace('15432', '15433') },
    { ...base, DATABASE_URL: value.replace('space_hub_app', 'space_hub_migrator') },
    { ...base, DATABASE_URL: value.replace('schema=app', 'schema=public') },
    { ...base, DATABASE_URL: value.replace('127.0.0.1', 'example.com') },
    { ...base, API_HOST: '0.0.0.0' },
    { ...base, API_PORT: '3001' },
    { ...base, API_PORT: '3000' },
    { ...base, API_PORT: '3100' },
    { ...base, NODE_ENV: 'production' },
  ]) {
    let message = '';
    try {
      runtimeConfig(input);
    } catch (error) {
      message = (error as Error).message;
    }
    assert.equal(Boolean(message), true);
    assert.equal(message.includes(password) || message.includes(value), false);
  }
  assert.throws(() => validateUrl(databaseUrl('dev', 'space_hub_migrator', password), 'dev', 'space_hub_migrator', true), /Unapproved/);
  assert.throws(() => databaseUrl('test', 'space_hub_migrator', password, true), /Unapproved/);
});

test('private environment contract: missing/placeholders/conflicts and file permissions', () => {
  const base = {
    DATABASE_URL: databaseUrl('test', 'space_hub_app', 'SYNTHETIC_app_password_32_characters'),
    API_HOST: '127.0.0.1',
    API_PORT: '3001',
    NODE_ENV: 'test'
  };
  assert.equal(validateTargetEnv('app', 'test', base).API_PORT, '3001');
  assert.equal(runtimeConfig(base).port, 3001);
  assert.throws(() => validateTargetEnv('app', 'dev', base), /does not match/);
  for (const [values, inherited] of [
    [{ ...base, DATABASE_URL: '' }, {}],
    [{ ...base, DATABASE_URL: 'REPLACE_ME' }, {}],
    [{ ...base, MIGRATION_DATABASE_URL: 'SYNTHETIC_extra_setting' }, {}],
    [base, { API_PORT: '3000' }],
    [base, { API_PORT: '3100' }],
    [base, { API_PORT: '43121' }],
  ] as [Record<string, string>, Record<string, string>][]) {
    let rejected = false;
    try {
      validateTargetEnv('app', 'test', values, inherited);
    } catch (error) {
      rejected = true;
      assert.equal((error as Error).message.includes(base.DATABASE_URL), false);
    }
    assert.equal(rejected, true);
  }
  mkdirSync(join(BACKEND, '.cache'), { recursive: true });
  const directory = mkdtempSync(join(BACKEND, '.cache/config-fixture-'));
  const path = join(directory, '.env.fixture');
  try {
    writeFileSync(path, 'VALUE="synthetic$#:@%quoted"\n', { mode: 0o600, flag: 'wx' });
    assert.equal(readPrivateEnv(path).VALUE === 'synthetic$#:@%quoted', true);
    chmodSync(path, 0o644);
    assert.throws(() => readPrivateEnv(path), /0600/);
  } finally {
    rmSync(directory, { recursive: true });
  }
});

test('DEV02 configuration constructs dev-session policy only on the new dev port without DB access', async () => {
  const runtime = readRuntimeConfig({
    DATABASE_URL: databaseUrl('dev', 'space_hub_app', 'Synthetic DEV02 configuration credential'),
    API_HOST: '127.0.0.1',
    API_PORT: '43121',
    NODE_ENV: 'development',
    DEV_MFA_SESSION_FRESHNESS: 'true'
  });
  const compile = (config: typeof runtime) => Test.createTestingModule({
    providers: [
      AuthService,
      { provide: PrismaService, useValue: {} },
      {
        provide: AUTH_CONFIG,
        useValue: { target: 'dev', secret: 'A'.repeat(43), origin: 'http://127.0.0.1:43122', secure: false }
      },
      { provide: APP_CONFIG, useValue: config }
    ]
  }).compile();
  const module = await compile(runtime);
  try {
    assert.equal(module.get(AuthService).freshnessPolicy, 'DEV_SESSION');
  } finally {
    await module.close();
  }
  await assert.rejects(compile({ ...runtime, port: 3000 }), /loopback development/);
  await assert.rejects(compile({ ...runtime, port: 3100 }), /loopback development/);
});

test('DEV04 dev Origin and Google callback accept only the new loopback web port while QA stays fixed', async () => {
  const authConfig = validateAuthSettings({ AUTH_TARGET: 'dev', AUTH_SECRET: 'A'.repeat(43) }, 'dev');
  const security = new AuthSecurity(authConfig);
  assert.equal(authConfig.origin, 'http://127.0.0.1:43122');
  security.origin({ headers: { origin: authConfig.origin } } as Request);
  for (const origin of [
    'http://127.0.0.1:5173',
    'http://127.0.0.1:5174',
    'http://localhost:43122',
    'http://0.0.0.0:43122'
  ]) {
    assert.throws(() => new AuthSecurity({ ...authConfig, origin }));
    assert.throws(() => security.origin({ headers: { origin } } as Request), error => {
      return error instanceof AuthError && error.code === 'ORIGIN_FORBIDDEN';
    });
  }
  const redirectUri = 'http://127.0.0.1:43122/api/auth/google/callback';
  const google = validateGoogleSettings({
    GOOGLE_OAUTH_ENABLED: 'true',
    GOOGLE_CLIENT_ID: 'dev04.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'Synthetic-DEV04-Google-client-secret',
    GOOGLE_REDIRECT_URI: redirectUri,
    GOOGLE_FLOW_ENCRYPTION_KEY: 'A'.repeat(43)
  }, 'dev');
  const provider = new GoogleOidcProvider(google);
  const authorization = new URL(await provider.authorization('synthetic-state', 'synthetic-nonce', 'A'.repeat(43)));
  assert.equal(authorization.searchParams.get('redirect_uri'), redirectUri);
  assert.equal(validateGoogleSettings({}, 'dev').redirectUri, redirectUri);
  for (const badRedirect of [
    'http://127.0.0.1:5173/api/auth/google/callback',
    'http://127.0.0.1:5174/api/auth/google/callback',
    'http://localhost:43122/api/auth/google/callback'
  ]) {
    assert.throws(() => validateGoogleSettings({ GOOGLE_REDIRECT_URI: badRedirect }, 'dev'));
    assert.throws(() => new GoogleOidcProvider({ ...google, redirectUri: badRedirect }));
  }
  const qaAuth = validateAuthSettings({ AUTH_TARGET: 'test', AUTH_SECRET: 'A'.repeat(43) }, 'test');
  assert.equal(new AuthSecurity(qaAuth).config.origin, 'http://127.0.0.1:5174');
  const qaGoogle = validateGoogleSettings({}, 'test');
  assert.equal(new GoogleOidcProvider(qaGoogle).settings.redirectUri, 'http://127.0.0.1:5174/api/auth/google/callback');
});
