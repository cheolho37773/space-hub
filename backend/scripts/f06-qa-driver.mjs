import assert from 'node:assert/strict';
import { createTestFixture, readTestLogin } from './f06-qa-fixture.mjs';
const args = process.argv.slice(2).filter(a => a !== '--');
let fixture, step = 'arguments';
function browser() {
  const jar = new Map();
  let csrf;
  return {
    async request(path, method = 'GET', body) {
      const response = await fetch(`http://127.0.0.1:3001/api/auth/${path}`, {
        method,
        headers: {
          Connection: 'close',
          Origin: 'http://127.0.0.1:5174',
          ...(jar.size ? { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') } : {}),
          ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
          ...(body ? { 'Content-Type': 'application/json' } : {})
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(6000)
      });
      for (const cookie of response.headers.getSetCookie()) {
        const pair = cookie.split(';')[0], at = pair.indexOf('=');
        if (pair.slice(at + 1)) jar.set(pair.slice(0, at), pair.slice(at + 1)); else jar.delete(pair.slice(0, at));
      }
      const value = response.status === 204 ? null : await response.json();
      if (value?.csrfToken) csrf = value.csrfToken;
      return {
        status: response.status,
        body: value,
        headers: response.headers
      };
    },
    token: () => jar.get('sh_session_test'),
  };
}
try {
  if (args.length !== 2 || args[1] !== 'test' || !['snapshot', 'smoke'].includes(args[0])) throw new Error();
  fixture = await createTestFixture();
  step = 'markers';
  const before = await fixture.snapshot();
  assert.equal(before.bootstrapComplete, 1);
  assert.equal(before.marker, 'F02-test');
  let result = { markersPreserved: true };
  if (args[0] === 'smoke') {
    step = 'bootstrap-login';
    const admin = browser();
    assert.equal((await admin.request('session')).status, 200);
    const logged = await admin.request('login', 'POST', readTestLogin());
    assert.equal(logged.status, 200);
    assert.equal(logged.body.assurance, 'PASSWORD_ONLY');
    assert.equal(logged.body.user.role, 'SUPER_ADMIN');
    assert.equal((await admin.request('me')).status, 200);
    assert.equal((await admin.request('logout', 'POST')).status, 204);
    assert.equal((await admin.request('me')).status, 401);
    step = 'synthetic-rotation';
    const user = await fixture.create(), web = browser();
    await web.request('session');
    assert.equal((await web.request('login', 'POST', { email: user.email, password: user.password })).status, 200);
    const old = web.token();
    assert.ok(await fixture.tokenStoredAsHash(user.id, old));
    assert.equal((await web.request('login', 'POST', { email: user.email, password: user.password })).status, 200);
    assert.notEqual(web.token(), old);
    const replay = await fetch('http://127.0.0.1:3001/api/auth/me', { headers: { Cookie: `sh_session_test=${old}`, Connection: 'close' } });
    assert.equal(replay.status, 401);
    step = 'state-restoration-invalidation';
    await fixture.change(user.id, { status: 'SUSPENDED' });
    await fixture.change(user.id, { status: 'ACTIVE' });
    assert.equal((await web.request('me')).status, 401);
    await web.request('session');
    assert.equal((await web.request('login', 'POST', { email: user.email, password: user.password })).status, 200);
    step = 'idle-expiry';
    await fixture.expire(user.id, 'idle');
    assert.equal((await web.request('me')).status, 401);
    step = 'self-only';
    const pending = await fixture.create({ status: 'PENDING' }), self = browser();
    await self.request('session');
    const limited = await self.request('login', 'POST', { email: pending.email, password: pending.password });
    assert.equal(limited.status, 200);
    assert.equal(limited.body.access, 'SELF_ONLY');
    assert.equal((await self.request('logout', 'POST')).status, 204);
    result = {
      ...result,
      initialAdminLogin: true,
      meLogout: true,
      rotation: true,
      hashOnly: true,
      stateRestorationInvalidates: true,
      idleExpiry: true,
      selfOnly: true
    };
  }
  await fixture.close();
  fixture = undefined;
  console.log(JSON.stringify({
    event: 'F06_QA_RESULT',
    command: args[0],
    target: 'test',
    result,
    values: 'hidden'
  }));
} catch {
  console.log(JSON.stringify({
    event: 'F06_QA_FAILED',
    command: ['snapshot', 'smoke'].includes(args[0]) ? args[0] : 'invalid',
    target: 'test-only',
    step,
    values: 'hidden'
  }));
  process.exitCode = 1;
}
finally {
  if (fixture) await fixture.close().catch(() => {
    console.error('F06 fixture cleanup failed; values hidden');
    process.exitCode = 1;
  });
}
