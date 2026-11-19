import assert from 'node:assert/strict';
import { test } from 'node:test';
import { unitHttpApp, fetchClosed } from './fixtures.js';
import type { RequestLog } from '../src/common/http/configure.js';

test('HTTP fixture: validation, parser errors, error secrecy, request IDs, headers and safe logs', async () => {
  const logs: RequestLog[] = [];
  const app = await unitHttpApp(record => logs.push(record));
  try {
    const base = await app.getUrl();
    const valid = await fetchClosed(`${base}/api/__test/validation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: 'synthetic', count: 1 })
    });
    assert.equal(valid.status, 201);
    const sentinel = 'ATTACKER_VALUE_SENTINEL';
    for (const body of [{ label: 'synthetic', count: '1' }, {
      label: 'synthetic',
      count: 1,
      unknownField: sentinel
    }]) {
      const response = await fetchClosed(`${base}/api/__test/validation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      assert.equal(response.status, 400);
      const json = await response.json() as { error: { code: string }; requestId: string };
      assert.equal(json.error.code, 'VALIDATION_FAILED');
      assert.equal(JSON.stringify(json).includes(sentinel), false);
      assert.equal(json.requestId, response.headers.get('x-request-id'));
    }
    const invalid = await fetchClosed(`${base}/api/__test/validation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"private":"SENSITIVE_BODY_SENTINEL"'
    });
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json() as { error: { code: string } }).error.code, 'INVALID_JSON');
    const large = await fetchClosed(`${base}/api/__test/validation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: 'x'.repeat(32769), count: 1 })
    });
    assert.equal(large.status, 413);
    assert.equal((await large.json() as { error: { code: string } }).error.code, 'PAYLOAD_TOO_LARGE');
    const failed = await fetchClosed(`${base}/api/__test/failure`);
    assert.equal(failed.status, 500);
    assert.equal((await failed.text()).includes('SENSITIVE_EXCEPTION_SENTINEL'), false);
    const missing = await fetchClosed(`${base}/api/private-SENSITIVE_PATH_SENTINEL?secret=SENSITIVE_QUERY_SENTINEL`, {
      headers: {
        Origin: 'https://untrusted.example',
        'X-Request-ID': 'attacker-controlled',
        Authorization: 'Bearer SENSITIVE_TOKEN_SENTINEL'
      }
    });
    assert.equal(missing.status, 404);
    assert.equal(missing.headers.has('x-powered-by'), false);
    assert.equal(missing.headers.has('x-content-type-options'), true);
    assert.equal(missing.headers.has('access-control-allow-origin'), false);
    assert.match(missing.headers.get('x-request-id') ?? '', /^[0-9a-f-]{36}$/);
    assert.notEqual(missing.headers.get('x-request-id'), 'attacker-controlled');
    const error = await missing.json() as { error: { code: string }; requestId: string };
    assert.equal(error.error.code, 'NOT_FOUND');
    assert.equal(error.requestId, missing.headers.get('x-request-id'));
    const output = JSON.stringify(logs);
    assert.equal(/SENSITIVE_|ATTACKER_VALUE|attacker-controlled/.test(output), false);
    assert.equal(logs.at(-1)?.route, 'UNMATCHED');
    assert.equal(logs.length >= 7, true);
  } finally {
    await app.close();
  }
});
