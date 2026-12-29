import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { TARGETS } from '../../config/targets.mjs';
import { Blocked, check } from '../../scripts/lib/results.mjs';
export const health = JSON.parse(readFileSync(new URL('../../fixtures/health.json', import.meta.url), 'utf8'));
export const validId = value => typeof value === 'string' && /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(value);
export async function integration(checks) {
  const requests = [];
  for (const [name, expected] of Object.entries(health)) {
    let response;
    try { response = await fetch(TARGETS.api + expected.path, { redirect: 'error', signal: AbortSignal.timeout(6000) }); }
    catch { throw new Blocked(); }
    const requestId = response.headers.get('x-request-id');
    const text = await response.text();
    let body;
    try { body = JSON.parse(text); } catch { check(checks, `${name}:json`, false, 'valid JSON', 'invalid JSON'); }
    check(checks, `${name}:status`, response.status === expected.status, expected.status, response.status);
    check(checks, `${name}:request-id`, validId(requestId), 'UUID v4', validId(requestId));
    if (expected.body) check(checks,
      `${name}:body`,
      isDeepStrictEqual(body, expected.body),
      expected.body.status,
      body?.status === expected.body.status ? expected.body.status : 'unexpected body');
    else {
      const safeShape = isDeepStrictEqual(Object.keys(body ?? {}).sort(), ['error', 'requestId'])
        && isDeepStrictEqual(Object.keys(body?.error ?? {}).sort(), ['code', 'message'])
        && typeof body.error.message === 'string';
      check(checks,
        'unknown:error-shape',
        safeShape && body?.error?.code === expected.code && body?.requestId === requestId,
        'safe NOT_FOUND with matching request ID',
        safeShape && body?.error?.code === expected.code && body?.requestId === requestId);
      check(checks,
        'unknown:no-path-reflection',
        !text.includes(expected.path) && !text.includes('qa-f04-unregistered-sentinel'),
        'no raw path',
        !text.includes('qa-f04-unregistered-sentinel'));
    }
    requests.push({ path: expected.path, status: response.status, requestId });
  }
  return { requests, databaseWrites: 0 };
}
