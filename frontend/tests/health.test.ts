import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkHealth } from '../src/shared/api/health.ts';

const id = '8198f36e-5ff2-4cb9-841a-2ebb4dc137fc';
const livePath = '/api/health/live';
const readyPath = '/api/health/ready';

function run(fetcher: typeof fetch) {
  return checkHealth({ signal: new AbortController().signal, fetcher });
}

function withLive(ready: Response): typeof fetch {
  return async (path) => path === livePath ? Response.json({ status: 'ok' }) : ready;
}

function waitForAbort(signal: AbortSignal | null | undefined): Promise<Response> {
  assert.ok(signal);
  return new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
}

test('requests the fixed health paths without using the browser cache', async () => {
  const paths: string[] = [];
  const result = await run(async (path, options) => {
    assert.equal(options?.cache, 'no-store');
    assert.ok(options?.signal);
    paths.push(String(path));
    return Response.json({ status: path === livePath ? 'ok' : 'ready' });
  });

  assert.deepEqual(paths, [livePath, readyPath]);
  assert.deepEqual(result, { kind: 'ready' });
});

test('interprets the readiness error and retains a matching safe request ID only', async () => {
  const body = {
    error: { code: 'SERVICE_NOT_READY', message: 'private upstream message' },
    requestId: id,
  };
  const ready = Response.json(body, { status: 503, headers: { 'X-Request-ID': id } });
  assert.deepEqual(await run(withLive(ready)), { kind: 'not-ready', requestId: id });

  const mismatched = Response.json(body, { status: 503, headers: { 'X-Request-ID': 'internal text' } });
  assert.deepEqual(await run(withLive(mismatched)), { kind: 'not-ready', requestId: undefined });
});

test('distinguishes errors from malformed health data', async () => {
  assert.deepEqual(
    await run(async () => { throw new TypeError('private network detail'); }),
    { kind: 'connection', apiConnected: false },
  );
  assert.deepEqual(
    await run(async () => new Response('upstream error', { status: 502 })),
    { kind: 'connection', apiConnected: false, requestId: undefined },
  );
  assert.deepEqual(
    await run(async () => new Response('invalid json')),
    { kind: 'invalid', apiConnected: false, requestId: undefined },
  );
  assert.deepEqual(
    await run(withLive(Response.json({ status: 'ok' }))),
    { kind: 'invalid', apiConnected: true, requestId: undefined },
  );
  assert.deepEqual(
    await run(withLive(Response.json({ error: { code: 'INTERNAL_ERROR' } }, { status: 503 }))),
    { kind: 'invalid', apiConnected: true, requestId: undefined },
  );
});

test('times out while waiting for readiness and retains the confirmed live result', async () => {
  // Keep Node alive while its unreferenced AbortSignal timeout fires.
  const keepAlive = setTimeout(() => {}, 1_000);
  try {
    const result = await checkHealth({
      signal: new AbortController().signal,
      timeoutMs: 15,
      fetcher: async (path, options) => path === livePath
        ? Response.json({ status: 'ok' })
        : waitForAbort(options?.signal),
    });
    assert.deepEqual(result, { kind: 'timeout', apiConnected: true });
  } finally {
    clearTimeout(keepAlive);
  }
});

test('aborts an in-flight check on navigation without publishing an error result', async () => {
  const controller = new AbortController();
  const pending = checkHealth({
    signal: controller.signal,
    fetcher: async (_path, options) => waitForAbort(options?.signal),
  });

  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
});

test('rejects a late response after navigation', async () => {
  const controller = new AbortController();
  const pending = checkHealth({
    signal: controller.signal,
    fetcher: async () => Response.json({ status: 'ok' }),
  });

  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
});
