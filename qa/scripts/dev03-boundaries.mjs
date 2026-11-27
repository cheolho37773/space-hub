import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createDev03Fixture, dev03Runtime, dev03Values } from '../../backend/dist/tests/dev03-fixture.js';
import { resourceRateLimitDisabled } from '../../backend/dist/src/common/config/runtime.js';
import { validateTargetEnv } from '../../backend/scripts/settings.mjs';

const attempt = process.argv[2];
if (!/^[123]$/.test(attempt ?? '')) throw new Error('Explicit DEV03 attempt required');
const check = value => assert.equal(Boolean(value), true);
const observations = [];
const secrets = new Set();
let stage = 'configuration';
let fixture;
let created = 0;
let closed = 0;
function guard(value) {
  if (typeof value === 'string' && value) secrets.add(value);
  return value;
}
function rejected(work) {
  let failed = false;
  try { work(); } catch (error) {
    failed = true;
    check([...secrets].every(value => !String(error?.message ?? '').includes(value)));
  }
  check(failed);
}
async function expectCode(work, expected) {
  let code;
  try { await work(); } catch (error) { code = error?.code; }
  check(code === expected);
}
async function open(options) {
  fixture = await createDev03Fixture(options);
  created++;
  guard(fixture.request.headers.cookie);
  guard(fixture.request.headers['x-csrf-token']);
}
async function close() {
  if (fixture) {
    await fixture.close();
    closed++;
    fixture = undefined;
  }
}
try {
  const testValues = { ...dev03Values('test'), DEV_DISABLE_RESOURCE_RATE_LIMIT: 'false' };
  guard(testValues.DATABASE_URL);
  stage = 'test-explicit-false-and-inherited-boundary';
  const validated = validateTargetEnv('app', 'test', testValues, { DEV_DISABLE_RESOURCE_RATE_LIMIT: 'false' });
  check(validated.DEV_DISABLE_RESOURCE_RATE_LIMIT === 'false');
  rejected(() => validateTargetEnv('app', 'test', testValues, { DEV_DISABLE_RESOURCE_RATE_LIMIT: 'true' }));
  observations.push({ testFalseMatchingInheritedAccepted: true, testFalseInheritedTrueRejected: true });

  stage = 'manual-nonboolean-optin-no-coercion';
  const permitted = dev03Runtime(true);
  guard(permitted.databaseUrl);
  for (const value of ['true', 1, null, new Boolean(true)]) {
    rejected(() => resourceRateLimitDisabled({ ...permitted, disableResourceRateLimit: value }));
  }
  let invalidDiRejected = false;
  try { await createDev03Fixture({ runtime: { ...permitted, disableResourceRateLimit: new Boolean(true) } }); }
  catch { invalidDiRejected = true; }
  check(invalidDiRejected);
  observations.push({ nonBooleanManualInjectionRejected: 4, boxedBooleanDiRejectedBeforeExternalResources: true });

  stage = 'mutable-config-cannot-turn-exemption-on-after-construction';
  const initiallyLimited = { ...dev03Runtime(false) };
  await open({ runtime: initiallyLimited });
  initiallyLimited.disableResourceRateLimit = true;
  await fixture.buildings.initial(fixture.request, true, true);
  let stats = fixture.stats();
  check(stats.rateCalls.length === 2 && stats.rateCalls.every(row => row.purpose.startsWith('building-write-') && row.limit === 20)
    && stats.counterWrites === 2 && stats.sessionWrites === 0);
  await close();
  stage = 'mutable-config-off-requires-recreation';
  const initiallyExempt = { ...dev03Runtime(true) };
  await open({ runtime: initiallyExempt });
  initiallyExempt.disableResourceRateLimit = false;
  await fixture.buildings.initial(fixture.request, true, true);
  stats = fixture.stats();
  check(stats.rateCalls.length === 0 && stats.counterWrites === 0 && stats.sessionWrites === 0);
  await close();
  observations.push({ constructorSnapshotCannotBeEnabledByLaterMutation: true,
    configuredDisableUntilRestartNotHotReload: true, noLimitExhaustionRepeated: true });

  stage = 'test-false-actor-and-extra-ip-key-separation';
  await open({ runtime: dev03Runtime(false, 'test'), authTarget: 'test' });
  const firstId = fixture.actor().id;
  await fixture.buildings.initial(fixture.request, true, false);
  const secondId = '99999999-9999-4999-8999-999999999999';
  fixture.setActor({ id: secondId });
  const otherIp = Object.create(fixture.request);
  Object.defineProperty(otherIp, 'ip', { value: '127.0.0.2' });
  otherIp.headers = { ...fixture.request.headers, 'x-forwarded-for': '198.51.100.77' };
  await fixture.buildings.initial(otherIp, true, false);
  const missingIp = Object.create(fixture.request);
  Object.defineProperty(missingIp, 'ip', { value: undefined });
  missingIp.headers = { ...fixture.request.headers, 'x-forwarded-for': '198.51.100.77' };
  await fixture.buildings.initial(missingIp, true, false);
  stats = fixture.stats();
  const calls = stats.rateCalls;
  check(calls.length === 6 && stats.counterWrites === 6 && stats.sessionWrites === 0
    && calls.every(row => row.limit === 100)
    && calls.filter(row => row.purpose === 'building-read-user').map(row => row.identity).every((id, index) => id === (index ? secondId : firstId))
    && calls.filter(row => row.purpose === 'building-read-ip').map(row => row.identity).every((id, index) => id === ['127.0.0.1', '127.0.0.2', 'unknown'][index]));
  await close();
  observations.push({ testFalseUsesRealLimiterForAdditionalActorAndIp: true, userAndIpPurposesRemainDistinct: true,
    missingIpUsesUnknownAndNotForwardedHeader: true, realProxyIpResolutionNotTested: true });

  stage = 'optin-google-factor-and-absolute-deadline-combination';
  await open({ runtime: dev03Runtime(true) });
  fixture.setActor({ authenticationMethod: 'GOOGLE', passwordLoginAvailable: false, googleLoginAvailable: true });
  const before = JSON.stringify(fixture.actor());
  await fixture.buildings.initial(fixture.request, true, true);
  check(JSON.stringify(fixture.actor()) === before);
  fixture.setActor({ authenticationMethod: 'GOOGLE', passwordLoginAvailable: false, googleLoginAvailable: true, mfaFactorVersion: 'different-synthetic-factor' });
  await expectCode(() => fixture.buildings.initial(fixture.request, true, true), 'MFA_REQUIRED');
  fixture.setActor({ absoluteExpiresAt: new Date(Date.now() - 1) });
  await expectCode(() => fixture.buildings.initial(fixture.request, true, true), 'SESSION_INVALID');
  stats = fixture.stats();
  check(stats.rateCalls.length === 0 && stats.counterWrites === 0 && stats.sessionWrites === 0);
  await close();
  observations.push({ syntheticGoogleVerifiedActorAcceptedWithoutResourceCounters: true,
    changedFactorAndAbsoluteExpiryStillDeniedBeforeRateSkip: true, actorAndSessionNotMutated: true });
} catch (error) {
  process.exitCode = 1;
  observations.push({ failureStage: stage, classification: error?.name === 'AssertionError' ? 'BOOLEAN_ASSERTION' : 'FIXTURE_OR_CONFIG' });
} finally {
  try { await close(); } catch { process.exitCode = 1; observations.push({ cleanup: 'FAIL_VALUES_HIDDEN' }); }
  const report = { feature: 'DEV03', scope: 'additional-boundaries', attempt: Number(attempt), timestamp: new Date().toISOString(),
    result: process.exitCode ? 'FAIL' : 'PASS', retry: 0, observations,
    ownedFixtureCleanup: created === closed, fixturesCreated: created, fixturesClosed: closed,
    realAuthServiceAndSecurity: true, sqlProvider: 'MEMORY', listenerStarted: false, realDatabase: false,
    realEnvironmentRead: false, browserUsed: false };
  const serialized = JSON.stringify(report, null, 2) + '\n';
  check([...secrets].every(value => !serialized.includes(value)));
  mkdirSync(new URL('../reports/DEV03/', import.meta.url), { recursive: true });
  writeFileSync(new URL(`../reports/DEV03/additional-${attempt}.json`, import.meta.url), serialized);
  console.log(serialized);
}
