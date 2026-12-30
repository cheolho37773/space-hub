import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RuntimeConfig } from '../src/common/config/runtime.js';
import type { PrismaService } from '../src/common/prisma/prisma.service.js';
import { JobExit, ownerDatabaseConfig, type JobProfile } from '../src/jobs/job-runtime.js';
import { runMigrate } from '../src/jobs/migrate-job.js';
import { AuthSecurity, type AuthConfig } from '../src/modules/auth/auth-security.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { GoogleOidcProvider, type GoogleConfig } from '../src/modules/auth/google-provider.js';
import { mfaFreshUntil } from '../src/modules/auth/mfa-freshness.js';
import { ProdSettingsError, prodSettings, profileOf } from '../scripts/prod-settings.mjs';

const key = (c: string) => Buffer.alloc(32, c.charCodeAt(0)).toString('base64url');
const url = (host: string, user = 'space_hub_app') => `postgresql://${user}:SYNTHETIC-password-value-1234@${host}:5432/space_hub?schema=app`;
type Env = Record<string, string | undefined>;

const demoEnv = (extra: Env = {}): Env => ({
  NODE_ENV: 'production', APP_PROFILE: 'demo', APP_ORIGIN: 'https://space-hub-demo.jsnspace.com', DATABASE_URL: url('space-hub-demo-postgres'),
  AUTH_SECRET: key('A'), MFA_KEY_ID: 'prod-v1', MFA_ENCRYPTION_KEY: key('B'), MFA_RECOVERY_SECRET: key('C'), ...extra
});
const liveEnv = (extra: Env = {}): Env => ({
  ...demoEnv(), APP_PROFILE: 'live', APP_ORIGIN: 'https://space-hub.jsnspace.com', DATABASE_URL: url('space-hub-postgres'),
  PHOTO_KEY_ID: 'photos-prod-v1', PHOTO_ENCRYPTION_KEY: key('E'),
  S3_ENDPOINT: 'http://garage.storage.svc.cluster.local:3900', S3_REGION: 'garage', S3_BUCKET: 'space-hub-media',
  S3_RW_ACCESS_KEY_ID: 'GKsynthetic0000rw', S3_RW_SECRET_ACCESS_KEY: 'synthetic-rw-secret-value-0001',
  S3_RO_ACCESS_KEY_ID: 'GKsynthetic0000ro', S3_RO_SECRET_ACCESS_KEY: 'synthetic-ro-secret-value-0002', ...extra
});
const rejected = (env: Env): string[] => {
  try {
    prodSettings(env as NodeJS.ProcessEnv);
  } catch (error) {
    assert.ok(error instanceof ProdSettingsError);
    assert.equal(error.message.includes('SYNTHETIC'), false);
    return [...error.variables];
  }
  throw new Error('expected rejection');
};

test('B9 profile: missing means live, unknown values are refused', () => {
  assert.equal(profileOf({}), 'live');
  assert.equal(profileOf({ APP_PROFILE: 'demo' }), 'demo');
  for (const value of ['', 'DEMO', ' demo', 'prod', 'toString', '__proto__']) {
    assert.equal(profileOf({ APP_PROFILE: value }), null);
    assert.deepEqual(rejected(demoEnv({ APP_PROFILE: value })), ['APP_PROFILE']);
  }
  const live = prodSettings(liveEnv({ APP_PROFILE: undefined }) as NodeJS.ProcessEnv);
  assert.deepEqual([live.runtime.profile, live.runtime.mfaFreshnessPolicy, live.photo.enabled], ['live', 'RECENT', true]);
});

test('B9 demo settings: starts with or without the injected S3 and photo variables, never with Google or Slack', () => {
  for (const extra of [{}, { S3_ENDPOINT: 'http://other', S3_BUCKET: 'space-hub-demo-media', S3_REGION: 'x', PHOTO_KEY_ID: 'bad' }]) {
    const demo = prodSettings(demoEnv(extra) as NodeJS.ProcessEnv);
    assert.deepEqual([demo.runtime.profile, demo.runtime.mfaFreshnessPolicy], ['demo', 'DEMO_SESSION']);
    assert.equal(demo.auth.origin, 'https://space-hub-demo.jsnspace.com');
    assert.deepEqual([demo.google.enabled, demo.slack.enabled, demo.photo.enabled], [false, false, false]);
    assert.equal(JSON.stringify(demo.photo).includes('space-hub-demo-media'), false);
  }
  prodSettings(demoEnv({ GOOGLE_OAUTH_ENABLED: 'false', SLACK_ENABLED: 'false' }) as NodeJS.ProcessEnv);
  for (const [name, value] of [['GOOGLE_OAUTH_ENABLED', 'true'], ['SLACK_ENABLED', 'true'], ['GOOGLE_CLIENT_SECRET', 'synthetic-secret'],
    ['SLACK_BOT_TOKEN', 'xoxb-1234567890-abcdef'], ['DEV_MFA_SESSION_FRESHNESS', 'true'], ['MFA_ENCRYPTION_KEY', key('A')]] as const) {
    assert.ok(rejected(demoEnv({ [name]: value })).includes(name), name);
  }
});

test('B9 mixed settings never start: profile, address and database server must agree', () => {
  const origins = { live: 'https://space-hub.jsnspace.com', demo: 'https://space-hub-demo.jsnspace.com' };
  const hosts = { live: 'space-hub-postgres', demo: 'space-hub-demo-postgres' };
  const names = ['live', 'demo'] as const;
  let started = 0;
  for (const profile of [...names, undefined]) for (const origin of names) for (const host of names) {
    const env = liveEnv({ APP_PROFILE: profile, APP_ORIGIN: origins[origin], DATABASE_URL: url(hosts[host]) });
    const expected = profile ?? 'live';
    if (origin === expected && host === expected) {
      assert.equal(prodSettings(env as NodeJS.ProcessEnv).runtime.profile, expected);
      started++;
      continue;
    }
    const names = rejected(env);
    assert.equal(names.includes('APP_ORIGIN'), origin !== expected);
    assert.equal(names.includes('DATABASE_URL'), host !== expected);
  }
  assert.equal(started, 3);
});

test('B9 auth: the demo MFA policy needs the demo profile, and the reverse', () => {
  const demo = prodSettings(demoEnv() as NodeJS.ProcessEnv), live = prodSettings(liveEnv() as NodeJS.ProcessEnv);
  const make = (auth: unknown, runtime: unknown) => new AuthService({} as PrismaService, auth as AuthConfig, runtime as RuntimeConfig);
  assert.equal(make(demo.auth, demo.runtime).freshnessPolicy, 'DEMO_SESSION');
  assert.equal(make(live.auth, live.runtime).freshnessPolicy, 'RECENT');
  assert.throws(() => make(live.auth, { ...live.runtime, mfaFreshnessPolicy: 'DEMO_SESSION' }), /demo profile/);
  assert.throws(() => make(demo.auth, { ...demo.runtime, mfaFreshnessPolicy: 'RECENT' }), /demo profile/);
  assert.throws(() => make(live.auth, demo.runtime), /demo profile/);
  assert.throws(() => make(demo.auth, live.runtime), /demo profile/);
  assert.throws(() => make({ target: 'dev', secret: key('A'), origin: 'http://127.0.0.1:43122', secure: false },
    { ...demo.runtime, target: 'dev', host: '127.0.0.1', port: 43121 }), /demo profile/);

  for (const [auth, origin] of [[demo.auth, live.auth.origin], [live.auth, demo.auth.origin]] as const) {
    assert.throws(() => new AuthSecurity({ ...auth, origin } as AuthConfig), /Unsupported/);
  }
  assert.ok(new GoogleOidcProvider(demo.google as GoogleConfig));
  assert.throws(() => new GoogleOidcProvider({ ...live.google, profile: 'demo' } as GoogleConfig), /Unsupported/);
});

test('B9 demo freshness lasts for the session, live freshness five minutes', () => {
  const now = Date.now(), end = new Date(now + 3_600_000);
  const actor = {
    status: 'ACTIVE', role: 'SUPER_ADMIN', authVersion: 1, issuedVersion: 1, revokedAt: null, absoluteExpiresAt: end, idleExpiresAt: end,
    factorState: 'ACTIVE', factorVersion: 'v', mfaFactorVersion: 'v', mfaVerifiedAt: new Date(now - 600_000)
  } as unknown as Parameters<typeof mfaFreshUntil>[0];
  assert.equal(mfaFreshUntil(actor, 'DEMO_SESSION', now)!.getTime(), end.getTime());
  assert.equal(mfaFreshUntil(actor, 'RECENT', now)!.getTime(), now - 300_000);
});

test('B9 jobs: a job of one profile refuses the other with exit code 3 before connecting', async () => {
  const owner = { live: url('space-hub-postgres', 'space_hub_owner'), demo: url('space-hub-demo-postgres', 'space_hub_owner') };
  const code = (env: Env, profile: JobProfile) => {
    try {
      return ownerDatabaseConfig(env, profile).host;
    } catch (error) {
      assert.ok(error instanceof JobExit);
      return error.exitCode;
    }
  };
  assert.equal(code({ DATABASE_URL: owner.live }, 'live'), 'space-hub-postgres');
  assert.equal(code({ DATABASE_URL: owner.demo, APP_PROFILE: 'demo' }, 'demo'), 'space-hub-demo-postgres');
  assert.equal(code({ DATABASE_URL: owner.demo }, 'demo'), 3);
  assert.equal(code({ DATABASE_URL: owner.live, APP_PROFILE: 'live' }, 'demo'), 3);
  assert.equal(code({ DATABASE_URL: owner.demo, APP_PROFILE: 'demo' }, 'live'), 3);
  assert.equal(code({ DATABASE_URL: owner.live, APP_PROFILE: 'demo' }, 'demo'), 2);
  assert.equal(code({ DATABASE_URL: owner.demo }, 'live'), 2);

  let spawned = 0;
  const spawn = () => { spawned++; throw new Error('must not start'); };
  await assert.rejects(runMigrate({ DATABASE_URL: owner.demo, APP_PROFILE: 'demo' }, { terminated: false }, { spawn, cli: 'x' }), { exitCode: 3 });
  assert.equal(spawned, 0);
});
