import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';

// Isolated real Nest HTTP, fake providers only. Run after the final owner/root handoff.
const require = createRequire(new URL('../../backend/package.json', import.meta.url));
require('reflect-metadata');
const { Test } = require('@nestjs/testing');
const [appModule, runtimeModule, prismaModule, authModule, securityModule, reviewThrottleModule, memberThrottleModule, httpModule, settings] = await Promise.all([
  import('../../backend/dist/src/app.module.js'),
  import('../../backend/dist/src/common/config/runtime.js'),
  import('../../backend/dist/src/common/prisma/prisma.service.js'),
  import('../../backend/dist/src/modules/auth/auth.service.js'),
  import('../../backend/dist/src/modules/auth/auth-security.js'),
  import('../../backend/dist/src/modules/membership-review/review-throttle.service.js'),
  import('../../backend/dist/src/modules/member-administration/member-admin-throttle.service.js'),
  import('../../backend/dist/src/common/http/configure.js'),
  import('../../backend/scripts/settings.mjs')
]);
const { AppModule } = appModule;
const { readRuntimeConfig } = runtimeModule;
const { PrismaService } = prismaModule;
const { AuthService } = authModule;
const { tokenHash } = securityModule;
const now = Date.now();
const originalNow = Date.now;
const operatorId = '11111111-1111-4111-8111-111111111111';
const subjectId = '22222222-2222-4222-8222-222222222222';
const reviewId = '33333333-3333-4333-8333-333333333333';
const factorVersion = '44444444-4444-4444-8444-444444444444';
const token = randomBytes(32).toString('base64url');
const observations = [];
const openApps = [];
let phase = 'prepare-imports';
let result = 'FAIL';
const check = value => assert.equal(Boolean(value), true);

function actor(overrides = {}) {
  return {
    id: operatorId, name: '합성 정책 운영자', email: 'dev01-qa@space-hub.invalid',
    role: 'SUPER_ADMIN', status: 'ACTIVE', authVersion: 1, issuedVersion: 1,
    tokenHash: tokenHash(token), revokedAt: null,
    absoluteExpiresAt: new Date(now + 28800000), idleExpiresAt: new Date(now + 1800000),
    mfaVerifiedAt: new Date(now - 360000), factorVersion, mfaFactorVersion: factorVersion,
    factorState: 'ACTIVE', ...overrides
  };
}

async function fixture(enabled) {
  let current = actor();
  let mutation;
  let decisionNext = false;
  let decisionTransaction = false;
  let counters = { guardPolicy: 0, txPolicy: 0, policyPassed: 0, afterPolicyRead: 0, businessWrites: 0, sessionTouches: 0 };
  const unexpectedWrite = async () => {
    counters.businessWrites++;
    throw new Error('QA_BUSINESS_WRITE_FORBIDDEN');
  };
  const tx = {
    $queryRaw: async strings => {
      const sql = strings.join('');
      if (sql.includes('SELECT "userId" AS id FROM app.sessions')) return [{ id: operatorId }];
      if (sql.includes('SELECT u.id,u.email')) return [structuredClone(decisionTransaction && mutation ? mutation(current) : current)];
      return [];
    },
    $executeRaw: async strings => {
      check(strings.join('').startsWith('UPDATE app.sessions SET "lastSeenAt"='));
      counters.sessionTouches++;
      return 1;
    },
    membershipReview: {
      findUnique: async () => {
        check(decisionTransaction && counters.txPolicy === 1 && counters.policyPassed === 2);
        counters.afterPolicyRead++;
        throw new Error('QA_AFTER_POLICY_BOUNDARY');
      },
      updateMany: unexpectedWrite
    },
    user: { update: unexpectedWrite },
    membershipReviewEvent: { create: unexpectedWrite },
    session: { updateMany: unexpectedWrite },
    mfaFactor: { findUnique: async () => ({ state: 'ACTIVE', factorVersion, recoveryGeneration: subjectId }) },
    mfaRecoveryCode: { count: async () => 10 }
  };
  const db = {
    ...tx,
    membershipReview: { findUnique: async () => { decisionNext = true; return { userId: subjectId }; } },
    $transaction: async work => {
      const decision = decisionNext;
      decisionNext = false;
      decisionTransaction = decision;
      try { return await work(tx); } finally { decisionTransaction = false; }
    }
  };
  const runtime = readRuntimeConfig({
    DATABASE_URL: settings.databaseUrl('dev', 'space_hub_app', 'Synthetic unused provider password'),
    API_HOST: '127.0.0.1', API_PORT: '3000', NODE_ENV: 'development',
    DEV_MFA_SESSION_FRESHNESS: String(enabled)
  });
  const authConfig = { target: 'dev', secret: randomBytes(32).toString('base64url'), origin: 'http://127.0.0.1:5173', secure: false };
  const mfaConfig = { target: 'dev', keyId: 'local-dev-v1', encryptionKey: randomBytes(32).toString('base64url'), recoverySecret: randomBytes(32).toString('base64url') };
  const module = await Test.createTestingModule({ imports: [AppModule.register(runtime, authConfig, mfaConfig)] })
    .overrideProvider(PrismaService).useValue(db)
    .overrideProvider(reviewThrottleModule.ReviewThrottleService).useValue({ reserve: async () => {} })
    .overrideProvider(memberThrottleModule.MemberAdminThrottleService).useValue({ reserve: async () => {}, reserveRole: async () => {} })
    .compile();
  check(module.get(PrismaService) === db);
  const auth = module.get(AuthService);
  const realPolicy = auth.requireFreshMfa.bind(auth);
  // Observation only: the real Guard, authentication, transaction actor and policy remain active.
  auth.requireFreshMfa = (value, at) => {
    if (decisionTransaction) counters.txPolicy++;
    else counters.guardPolicy++;
    realPolicy(value, at);
    counters.policyPassed++;
  };
  const app = module.createNestApplication({ bodyParser: false, logger: false, forceCloseConnections: true });
  openApps.push(app);
  httpModule.configureHttp(app, () => {});
  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address();
  check(address.address === '127.0.0.1' && ![3000, 3001, 5173, 5174, 9229].includes(address.port));
  const base = 'http://127.0.0.1:' + address.port;

  async function request(path, post = false) {
    const response = await fetch(base + path, {
      method: post ? 'POST' : 'GET',
      headers: { Cookie: 'sh_session_dev=' + token, Origin: authConfig.origin,
        ...(post ? { 'Content-Type': 'application/json', 'X-CSRF-Token': auth.security.sessionCsrf(tokenHash(token)) } : {}) },
      ...(post ? { body: JSON.stringify({ expectedVersion: 1 }) } : {})
    });
    check(response.headers.get('cache-control') === 'no-store');
    return { status: response.status, body: await response.json() };
  }
  return {
    set(value, race) {
      current = value;
      mutation = race;
      decisionNext = false;
      counters = { guardPolicy: 0, txPolicy: 0, policyPassed: 0, afterPolicyRead: 0, businessWrites: 0, sessionTouches: 0 };
    },
    counts: () => ({ ...counters }),
    read: request,
    decide: () => request(`/api/admin/membership-applications/${reviewId}/approve`, true),
    close: async () => { await app.close(); openApps.splice(openApps.indexOf(app), 1); }
  };
}

async function decision(value, name, expectedStatus, expectedCode, expectedCounts) {
  phase = name;
  const response = await value.decide();
  check(response.status === expectedStatus && response.body.error?.code === expectedCode);
  const counts = value.counts();
  check(Object.entries(expectedCounts).every(([key, expected]) => counts[key] === expected));
  check(counts.businessWrites === 0);
  observations.push({ name, status: response.status, code: expectedCode, ...counts });
}

try {
  Date.now = () => now;
  phase = 'recent-http-provider';
  const recent = await fixture(false);
  recent.set(actor({ mfaVerifiedAt: new Date(now - 299999) }));
  await decision(recent, 'recent-299999-guard-and-tx-reach-stop', 503, 'SERVICE_NOT_READY',
    { guardPolicy: 1, txPolicy: 1, policyPassed: 2, afterPolicyRead: 1 });
  recent.set(actor({ mfaVerifiedAt: new Date(now - 300000) }));
  await decision(recent, 'recent-300000-guard-denied', 403, 'MFA_FRESH_REQUIRED',
    { guardPolicy: 1, txPolicy: 0, policyPassed: 0, afterPolicyRead: 0 });
  recent.set(actor({ mfaVerifiedAt: new Date(now - 299999) }), value => ({ ...value, mfaVerifiedAt: new Date(now - 300000) }));
  await decision(recent, 'recent-proof-changed-after-guard-tx-denied', 403, 'MFA_FRESH_REQUIRED',
    { guardPolicy: 1, txPolicy: 1, policyPassed: 1, afterPolicyRead: 0 });
  await recent.close();

  phase = 'development-http-provider';
  const dev = await fixture(true);
  dev.set(actor());
  const session = await dev.read('/api/auth/session');
  const security = await dev.read('/api/auth/mfa/security');
  check(session.status === 200 && security.status === 200);
  check(session.body.mfa.freshnessPolicy === 'DEV_SESSION' && security.body.freshnessPolicy === 'DEV_SESSION'
    && session.body.mfa.verified && session.body.mfa.freshUntil === actor().absoluteExpiresAt.toISOString()
    && security.body.freshUntil === session.body.mfa.freshUntil);
  observations.push({ name: 'state-security-consistent-over-five-minutes', status: 200, policy: 'DEV_SESSION', sameUntil: true });
  dev.set(actor());
  await decision(dev, 'dev-old-proof-guard-and-tx-reach-stop', 503, 'SERVICE_NOT_READY',
    { guardPolicy: 1, txPolicy: 1, policyPassed: 2, afterPolicyRead: 1 });
  for (const [name, override, code, status] of [
    ['absolute-expired', { absoluteExpiresAt: new Date(now - 1) }, 'SESSION_INVALID', 401],
    ['idle-expired', { idleExpiresAt: new Date(now - 1) }, 'SESSION_INVALID', 401],
    ['revoked', { revokedAt: new Date(now - 1) }, 'SESSION_INVALID', 401],
    ['auth-version', { issuedVersion: 0 }, 'SESSION_INVALID', 401],
    ['factor-version', { mfaFactorVersion: 'old-factor' }, 'MFA_REQUIRED', 403],
    ['unverified', { mfaVerifiedAt: null }, 'MFA_REQUIRED', 403],
    ['recovery-only', { mfaRecoveryUntil: new Date(now + 600000), factorState: 'RECOVERY_REQUIRED' }, 'MFA_RECOVERY_RESTRICTED', 403]
  ]) {
    dev.set(actor(override));
    await decision(dev, 'dev-http-denied-' + name, status, code, { guardPolicy: 0, txPolicy: 0, afterPolicyRead: 0 });
  }
  dev.set(actor(), value => ({ ...value, issuedVersion: 0 }));
  await decision(dev, 'dev-auth-version-changed-after-guard-tx-denied', 401, 'SESSION_INVALID',
    { guardPolicy: 1, txPolicy: 0, policyPassed: 1, afterPolicyRead: 0 });
  await dev.close();

  phase = 'option-off-existing-proof';
  const off = await fixture(false);
  off.set(actor());
  const state = await off.read('/api/auth/session');
  const summary = await off.read('/api/auth/mfa/security');
  check(state.status === 200 && summary.status === 200 && state.body.mfa.freshnessPolicy === 'RECENT'
    && summary.body.freshnessPolicy === 'RECENT' && state.body.mfa.freshUntil === new Date(now - 60000).toISOString()
    && state.body.mfa.freshUntil === summary.body.freshUntil);
  await decision(off, 'off-restart-same-existing-proof-denied', 403, 'MFA_FRESH_REQUIRED',
    { guardPolicy: 1, txPolicy: 0, policyPassed: 0, afterPolicyRead: 0 });
  await off.close();
  result = 'PASS';
} catch {
  observations.push({ name: phase, result: 'FAIL', category: 'HTTP_OR_PROVIDER_ASSERTION', values: 'hidden' });
  process.exitCode = 1;
} finally {
  for (const app of openApps) await app.close();
  Date.now = originalNow;
  const report = { feature: 'DEV01', scope: 'isolated-fake-provider-nest-http', attempt: 1, retry: 0,
    timestamp: new Date().toISOString(), result, observations, realDatabase: false, realAccounts: false,
    realBusinessSuccessClaim: false, businessWrites: 0, provider: 'memory', listener: 'ephemeral-loopback-closed' };
  mkdirSync(new URL('../reports/DEV01/', import.meta.url), { recursive: true });
  writeFileSync(new URL('../reports/DEV01/http-1.json', import.meta.url), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
}
