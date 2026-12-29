// F11 test API transport. Credentials and all response bodies remain in process memory.
export function createF11Client(onSecret = () => {}) {
  const origin = 'http://127.0.0.1:3001';
  const cookies = new Map();
  let csrf;
  const client = {
    async request(path, method = 'GET', body, headers = {}) {
      if (!path.startsWith('/api/') || path.includes('#') || path.includes('://')) throw new Error('F11 test route required');
      const response = await fetch(origin + path, {
        method,
        redirect: 'error',
        headers: {
          Connection: 'close', Origin: 'http://127.0.0.1:5174',
          ...(cookies.size ? { Cookie: [...cookies].map(([key, value]) => key + '=' + value).join('; ') } : {}),
          ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...headers
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(15000)
      });
      for (const raw of response.headers.getSetCookie()) {
        const pair = raw.split(';')[0];
        const at = pair.indexOf('=');
        if (!/^sh_(session|csrf)_test$/.test(pair.slice(0, at)) || !/;\s*Path=\/api(?:;|$)/i.test(raw)) {
          throw new Error('Unexpected test cookie metadata');
        }
        if (pair.slice(at + 1)) cookies.set(pair.slice(0, at), pair.slice(at + 1));
        else cookies.delete(pair.slice(0, at));
      }
      const value = response.status === 204 ? null : await response.json();
      if (typeof value?.temporaryPassword === 'string') onSecret(value.temporaryPassword);
      if (typeof value?.secret === 'string') onSecret(value.secret);
      if (Array.isArray(value?.recoveryCodes)) value.recoveryCodes.forEach(onSecret);
      const auth = value?.auth ?? value;
      if (auth?.csrfToken) csrf = auth.csrfToken;
      return { status: response.status, body: value, headers: response.headers };
    },
    auth(path, method = 'GET', body, headers = {}) {
      return client.request('/api/auth/' + path, method, body, headers);
    }
  };
  return client;
}
