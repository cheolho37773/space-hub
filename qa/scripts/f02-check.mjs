import { randomUUID } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
let baseURL;
const fixturePaths = [];
for (let i = 0; i < args.length; i += 2) {
  if (!args[i + 1]) throw new Error('Expected option value');
  if (args[i] === '--base-url') baseURL = new URL(args[i + 1]);
  else if (args[i] === '--fixture-path') fixturePaths.push(args[i + 1]);
  else throw new Error('Unknown option');
}
if (!baseURL || baseURL.protocol !== 'http:' || baseURL.hostname !== '127.0.0.1' || !['3000', '3001'].includes(baseURL.port)
  || baseURL.username
  || baseURL.password
  || baseURL.pathname !== '/'
  || baseURL.search
  || baseURL.hash) throw new Error('Use approved loopback API base URL on port 3000 or 3001');
if (fixturePaths.some(path => !/^\/api\/[a-zA-Z0-9/_-]+$/.test(path))) throw new Error('Fixture path must be an API path without input values');
const resultFile = new URL('../reports/F02/http-result.json', import.meta.url);
if (existsSync(resultFile)) throw new Error('Existing run evidence preserved; review counters before another execution');

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const clientID = randomUUID();
const sentinel = `F02_SYNTHETIC_${randomUUID()}`;
const seenIDs = new Set();
const results = [];
const startedAt = new Date().toISOString();
function check(condition, message) {
  if (!condition) throw new Error(message);
}
async function request(path,
  options = {}) {
  const started = performance.now();
  const response = await fetch(new URL(path, baseURL),
    {
      ...options,
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
      headers: {
        Origin: 'https://unapproved.qa.invalid',
        'X-Request-ID': clientID,
        Authorization: `Bearer ${sentinel}`,
        Cookie: `qa=${sentinel}`,
        ...options.headers,
      },
    });
  const text = await response.text();
  const elapsedMs = Math.round(performance.now() - started);
  const requestId = response.headers.get('x-request-id');
  check(uuid.test(requestId ?? ''), 'Response must have server UUID');
  check(requestId !== clientID && !seenIDs.has(requestId), 'Request ID must be server-generated and unique');
  seenIDs.add(requestId);
  check(response.headers.get('x-powered-by') === null, 'Framework identity header must be absent');
  check(response.headers.get('x-content-type-options') === 'nosniff', 'Helmet nosniff header required');
  check(response.headers.get('x-frame-options') !== null, 'Helmet frame header required');
  check(response.headers.get('content-security-policy') !== null, 'Helmet CSP header required');
  for (const header of ['access-control-allow-origin', 'access-control-allow-credentials']) check(response.headers.get(header) === null, 'F02 must not send CORS allow headers');
  check(!text.includes(sentinel) && !text.includes(clientID), 'Response must not echo synthetic confidential input');
  check(!/postgres(?:ql)?:\/\/|\b(?:stack|DATABASE_URL|PGPASSWORD)\b/i.test(text),
    'Response must not expose internal details');
  return { status: response.status, text, requestId, elapsedMs };
}
function json(response) {
  try { return JSON.parse(response.text); }
  catch { throw new Error('Expected JSON response; content withheld'); }
}
function errorEnvelope(response,
  status,
  code) {
  check(response.status === status, `Expected HTTP ${status}`);
  const body = json(response);
  check(body && typeof body === 'object' && !Array.isArray(body), 'Error body must be an object');
  check(Object.keys(body).sort().join(',') === 'error,requestId', 'Unexpected error envelope fields');
  check(body.requestId === response.requestId, 'Body and header request IDs must match');
  check(body.error && typeof body.error === 'object' && !Array.isArray(body.error), 'Expected error object');
  check(body.error.code === code && typeof body.error.message === 'string', 'Unexpected safe error code or message');
  check(Object.keys(body.error).every(key => ['code', 'message', 'details'].includes(key)), 'Unsafe error fields');
  if (body.error.details !== undefined) {
    check(Array.isArray(body.error.details), 'Error details must be an array');
    check(body.error.details.every(item => item && Object.keys(item).sort().join(',') === 'code,field' && /^[a-zA-Z][a-zA-Z0-9_]*$/.test(item.field)
      && /^[a-zA-Z][a-zA-Z0-9_]*$/.test(item.code)),
      'Error details must contain safe field/code only');
  }
}
async function scenario(name,
  run) {
  try {
    const response = await run();
    results.push({ name, result: 'passed', status: response.status, requestId: response.requestId, elapsedMs: response.elapsedMs });
  } catch (error) {
    // All assertion messages above are fixed text. Fetch/OS errors are not copied.
    const safeMessage = error instanceof Error && !error.cause && !error.message.includes(sentinel) && error.message.length < 150
      ? error.message
      : 'Request failed; details withheld';
    results.push({ name, result: 'failed', reason: safeMessage });
  }
}

await scenario('live-and-security-headers',
  async () => {
    const response = await request(`/api/health/live?input=${sentinel}`);
    const body = json(response);
    check(response.status === 200 && body?.status === 'ok' && Object.keys(body).join(',') === 'status',
      'Expected exact live status fields');
    return response;
  });
await scenario('ready-real-database',
  async () => {
    const response = await request('/api/health/ready');
    const body = json(response);
    check(response.status === 200 && body?.status === 'ready' && Object.keys(body).join(',') === 'status',
      'Expected exact ready status fields');
    check(response.elapsedMs < 5000, 'Readiness must respond within five seconds');
    return response;
  });
await scenario('unknown-route-safe-error',
  async () => {
    const response = await request(`/api/unknown-${sentinel}?secret=${sentinel}`);
    errorEnvelope(response, 404, 'NOT_FOUND');
    return response;
  });
await scenario('invalid-json-safe-error',
  async () => {
    const response = await request('/api/unregistered',
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: `{"secret":"${sentinel}",` });
    errorEnvelope(response, 400, 'INVALID_JSON');
    return response;
  });
for (const size of [32768, 32769]) {
  await scenario(size === 32768 ? 'json-at-32KiB' : 'json-over-32KiB',
    async () => {
      const prefix = '{"value":"';
      const suffix = '"}';
      const body = prefix + 'a'.repeat(size - prefix.length - suffix.length) + suffix;
      const response = await request('/api/unregistered', { method: 'POST', headers: { 'content-type': 'application/json' }, body });
      errorEnvelope(response, size === 32768 ? 404 : 413, size === 32768 ? 'NOT_FOUND' : 'PAYLOAD_TOO_LARGE');
      return response;
    });
}
await scenario('unapproved-origin-preflight',
  async () => request('/api/health/live',
    {
      method: 'OPTIONS',
      headers: { 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' }
    }));
for (const path of fixturePaths) {
  for (const method of ['GET', 'POST']) {
    await scenario(`test-fixture-absent-${method.toLowerCase()}`,
      async () => {
        const response = await request(path, method === 'POST' ? { method, headers: { 'content-type': 'application/json' }, body: '{}' } : {});
        errorEnvelope(response, 404, 'NOT_FOUND');
        return response;
      });
  }
}
const result = {
  scope: 'F02-HTTP-blackbox',
  startedAt,
  finishedAt: new Date().toISOString(),
  baseURL: baseURL.origin,
  fixturesChecked: fixturePaths.length,
  passed: results.every(r => r.result === 'passed'),
  results
};
writeFileSync(resultFile, `${JSON.stringify(result, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
console.log(JSON.stringify(result));
if (!result.passed) process.exitCode = 1;
