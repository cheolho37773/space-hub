type CheckResult =
  | { kind: 'ready' }
  | { kind: 'not-ready'; requestId?: string }
  | { kind: 'connection' | 'timeout' | 'invalid'; apiConnected: boolean; requestId?: string };

type RequestOptions = {
  signal: AbortSignal;
  fetcher?: typeof fetch;
  timeoutMs?: number;
};

const HEALTH_TIMEOUT_MS = 6_000;
const SAFE_REQUEST_ID = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function safeId(value: unknown) {
  return typeof value === 'string' && SAFE_REQUEST_ID.test(value) ? value : undefined;
}

function requestId(response: Response, body: unknown) {
  const header = response.headers.get('X-Request-ID');
  const value = isRecord(body) ? body.requestId : undefined;

  if (header !== null && value !== undefined) {
    return header.toLowerCase() === safeId(value)?.toLowerCase() ? safeId(header) : undefined;
  }
  return safeId(header ?? value);
}

async function readJson(response: Response, signal: AbortSignal): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    signal.throwIfAborted();
    return undefined;
  }
}

export async function checkHealth({
  signal,
  fetcher = fetch,
  timeoutMs = HEALTH_TIMEOUT_MS,
}: RequestOptions): Promise<CheckResult> {
  const timeout = AbortSignal.timeout(timeoutMs);
  const requestSignal = AbortSignal.any([signal, timeout]);
  const options = { signal: requestSignal, cache: 'no-store' } as const;
  let apiConnected = false;

  try {
    requestSignal.throwIfAborted();
    const live = await fetcher('/api/health/live', options);
    const liveBody = await readJson(live, requestSignal);
    requestSignal.throwIfAborted();

    if (live.status !== 200) {
      return { kind: 'connection', apiConnected, requestId: requestId(live, liveBody) };
    }
    if (!isRecord(liveBody) || liveBody.status !== 'ok') {
      return { kind: 'invalid', apiConnected, requestId: requestId(live, liveBody) };
    }

    apiConnected = true;
    const ready = await fetcher('/api/health/ready', options);
    const readyBody = await readJson(ready, requestSignal);
    const id = requestId(ready, readyBody);
    requestSignal.throwIfAborted();

    if (ready.status === 200 && isRecord(readyBody) && readyBody.status === 'ready') {
      return { kind: 'ready' };
    }
    if (ready.status === 503 && isRecord(readyBody)
      && isRecord(readyBody.error) && readyBody.error.code === 'SERVICE_NOT_READY') {
      return { kind: 'not-ready', requestId: id };
    }
    const kind = ready.status === 200 || ready.status === 503 ? 'invalid' : 'connection';
    return { kind, apiConnected, requestId: id };
  } catch {
    signal.throwIfAborted();
    return { kind: timeout.aborted ? 'timeout' : 'connection', apiConnected };
  }
}

export type HealthResult = Awaited<ReturnType<typeof checkHealth>>;
