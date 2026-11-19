import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './lib/cdp.mjs';
import { createTestFixture } from '../../backend/scripts/f06-qa-fixture.mjs';

const web = 'http://127.0.0.1:5174', scope = process.argv[2] ?? 'real';
const dir = new URL('../artifacts/F06/', import.meta.url);
mkdirSync(dir, { recursive: true, mode: 0o700 });
const profile = mkdtempSync(join(dir.pathname, 'chrome-')),
  browser = await createBrowser(profile),
  { send, listeners } = browser;
const fixture = await createTestFixture(), before = await fixture.snapshot(), results = [], requests = [];
let secretLogged = false, user;
async function inspect(fn,
  ...args) {
  const r = await send('Runtime.evaluate',
    { expression: `(${fn.toString()})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('Browser inspection failed');
  return r.result.value;
}
async function wait(fn) {
  for (let i = 0; i < 160; i++) {
    try { if (await fn()) return; } catch (e) { if (!e.navigationInProgress) throw e; }
    await delay(50);
  }
  throw new Error('Browser condition timed out');
}
const textHas = s => inspect(t => document.body.innerText.includes(t), s);
async function navigate(path) {
  await send('Page.navigate', { url: web + path });
  await wait(() => inspect(p => location.pathname === p && !!document.querySelector('h1'), path.split('?')[0]));
}
async function readyLogin() {
  await wait(() => inspect(() => !!document.querySelector('input[name=email]') && !document.querySelector('button[type=submit]')?.disabled));
}
async function key(key,
  code = key,
  text) {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, ...(text ? { text } : {}) });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code });
}
async function login(u) {
  await navigate('/login');
  await readyLogin();
  await inspect(() => document.querySelector('input[name=email]').focus());
  await send('Input.insertText', { text: u.email });
  await key('Tab');
  assert.equal(await inspect(() => document.activeElement?.getAttribute('name')), 'password');
  await send('Input.insertText', { text: u.password });
  await key('Enter', 'Enter', '\r');
  await wait(() => textHas('로그아웃'));
}
async function logout() {
  await inspect(() => [...document.querySelectorAll('button')].find(e => e.textContent === '로그아웃').click());
  await wait(() => inspect(() => !document.querySelector('.current-user') && !document.body.innerText.includes('로그아웃 확인이 필요합니다.')));
}
async function scenario(name,
  run) {
  try {
    await run();
    results.push({ name, result: 'PASS' });
  } catch (error) {
    process.exitCode = 1;
    const reason = /^(CDP (command failed|timeout): [A-Za-z.]+|Browser (condition timed out|inspection failed))$/.test(error.message)
      ? error.message
      : 'Assertion failed; values hidden';
    results.push({ name, result: 'FAIL', reason, values: 'hidden' });
  }
}
try {
  await browser.attach();
  await send('Page.enable');
  await send('Network.enable');
  await send('Runtime.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  listeners.set('Network.requestWillBeSent',
    ({ request }) => {
      try {
        const p = new URL(request.url).pathname;
        if (p.startsWith('/api/auth/')) requests.push({ path: p, method: request.method });
      } catch {}
    });
  listeners.set('Runtime.consoleAPICalled',
    ({ args }) => {
      if (args.some(x => typeof x.value === 'string'
        && (x.value.includes('csrfToken') || x.value.includes('sh_session_') || (user && x.value.includes(user.password))))) secretLogged = true;
    });
  if (scope === 'real') {
    await scenario('anonymous-layout-labels-360-1440',
      async () => {
        for (const width of [360, 1440]) {
          await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
          await navigate('/login');
          await readyLogin();
          assert.equal(await inspect(() => document.documentElement.scrollWidth <= innerWidth), true);
          assert.equal(await inspect(() => [...document.querySelectorAll('input')].every(i => i.labels?.length === 1)
            && document.querySelector('input[name=email]').autocomplete === 'username'
            && document.querySelector('input[name=password]').autocomplete === 'current-password'),
            true);
          const shot = await send('Page.captureScreenshot', { format: 'png' });
          writeFileSync(new URL(`login-${width}.png`, dir), Buffer.from(shot.data, 'base64'));
        }
      });
    await scenario('real-keyboard-login-reload-storage-readonly-and-tabs',
      async () => {
        user = await fixture.create();
        await login(user);
        assert.equal(await inspect(() => document.querySelector('input[type=password]') === null), true);
        await navigate('/account-status');
        await wait(() => textHas('승인 완료'));
        const beforeSession = (await fixture.sessions(user.id))[0];
        await send('Page.reload');
        await wait(() => textHas('승인 완료'));
        const afterSession = (await fixture.sessions(user.id))[0];
        assert.equal(beforeSession.lastSeenAt.getTime(), afterSession.lastSeenAt.getTime());
        assert.equal(await inspect(() => localStorage.length === 0 && sessionStorage.length === 0 && !document.cookie.includes('sh_session_')
          && !document.cookie.includes('sh_csrf_')),
          true);
        const t = await send('Target.createTarget', { url: web + '/account-status' });
        const { sessionId: second } = await send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
        // Explicit session routing uses the transport's supported third argument.
        const secondText = async () => {
          const r = await send('Runtime.evaluate',
            { expression: 'Boolean(document.querySelector(".current-user"))', returnByValue: true },
            second);
          return r.result.value;
        };
        await wait(secondText);
        await logout();
        await wait(async () => !(await secondText()));
        await send('Target.closeTarget', { targetId: t.targetId });
        assert.equal(requests.some(x => x.path === '/api/auth/me'), false);
      });
    await scenario('self-only-and-expired-ui-clears-private-state',
      async () => {
        user = await fixture.create({ status: 'PENDING' });
        await login(user);
        await wait(() => textHas('운영자 승인을 기다리고 있습니다'));
        await fixture.expire(user.id, 'idle');
        await inspect(() => {
          const c = new BroadcastChannel('space-hub-auth');
          c.postMessage('changed');
          c.close();
        });
        await wait(() => inspect(() => !document.querySelector('.current-user') && location.pathname === '/login'));
        assert.equal(await textHas('F06 Synthetic member'), false);
      });
  }
  if (scope === 'errors') {
    await scenario('failed-logout-hides-private-state-no-auto-retry',
      async () => {
        user = await fixture.create();
        await login(user);
        let logoutCount = 0;
        listeners.set('Fetch.requestPaused',
          async ({ requestId, request }) => {
            if (request.url.endsWith('/logout')) {
              logoutCount++;
              return send('Fetch.failRequest', { requestId, errorReason: 'ConnectionRefused' });
            }
            return send('Fetch.continueRequest', { requestId });
          });
        await send('Fetch.enable', { patterns: [{ urlPattern: web + '/api/auth/logout', requestStage: 'Request' }] });
        await inspect(() => [...document.querySelectorAll('button')].find(e => e.textContent === '로그아웃').click());
        await wait(() => textHas('로그아웃 완료를 확인하지 못했습니다'));
        assert.equal(await inspect(() => !document.querySelector('.current-user')), true);
        await delay(300);
        assert.equal(logoutCount, 1);
        await send('Fetch.disable');
        listeners.delete('Fetch.requestPaused');
        await inspect(() => [...document.querySelectorAll('button')].find(e => e.textContent === '로그아웃 다시 시도').click());
        await wait(() => inspect(() => !document.body.innerText.includes('로그아웃 완료를 확인하지 못했습니다')));
      });
    await scenario('503-safe-message-and-external-returnTo-rejected',
      async () => {
        const unsafe = 'F06_UNSAFE_RESPONSE_SENTINEL';
        listeners.set('Fetch.requestPaused',
          ({ requestId }) => send('Fetch.fulfillRequest',
            {
              requestId,
              responseCode: 503,
              responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
              body: Buffer.from(JSON.stringify({ error: { code: 'SERVICE_NOT_READY', message: unsafe } })).toString('base64')
            }));
        await send('Fetch.enable', { patterns: [{ urlPattern: web + '/api/auth/session', requestStage: 'Request' }] });
        await navigate('/login');
        await wait(() => textHas('인증 서비스에 연결할 수 없습니다'));
        assert.equal(await textHas(unsafe), false);
        assert.equal(await inspect(() => document.querySelector('button[type=submit]').disabled), true);
        await send('Fetch.disable');
        listeners.delete('Fetch.requestPaused');
        await navigate('/login?returnTo=https://evil.invalid');
        await readyLogin();
        user = await fixture.create();
        await inspect(() => document.querySelector('input[name=email]').focus());
        await send('Input.insertText', { text: user.email });
        await key('Tab');
        await send('Input.insertText', { text: user.password });
        await key('Enter', 'Enter', '\r');
        await wait(() => textHas('로그아웃'));
        assert.equal(await inspect(() => location.origin === 'http://127.0.0.1:5174' && location.pathname === '/'), true);
        await logout();
      });
  }
  if (scope === 'race-timer' || scope === 'late-response') {
    if (scope === 'race-timer') await scenario('real-expiry-timer-readonly-no-heartbeat',
      async () => {
        user = await fixture.create();
        await login(user);
        await navigate('/account-status');
        await wait(() => textHas('승인 완료'));
        await fixture.nearAbsolute(user.id);
        const start = requests.length;
        await inspect(() => {
          const c = new BroadcastChannel('space-hub-auth');
          c.postMessage('changed');
          c.close();
        });
        await wait(() => inspect(() => location.pathname === '/login' && !document.querySelector('.current-user')));
        const reads = requests.slice(start);
        assert.equal(reads.every(r => r.path === '/api/auth/session' && r.method === 'GET'), true);
        assert.equal(reads.length >= 2 && reads.length <= 3, true);
      });
    await scenario('late-login-response-cannot-restore-private-ui',
      async () => {
        await navigate('/login');
        await readyLogin();
        let held, canceledLogin = false, loginRequestId;
        listeners.set('Network.requestWillBeSent',
          ({ requestId, request }) => { if (request.url.endsWith('/api/auth/login')) loginRequestId = requestId; });
        listeners.set('Network.loadingFailed',
          ({ requestId, canceled }) => { if (requestId === loginRequestId && canceled) canceledLogin = true; });
        listeners.set('Fetch.requestPaused', ({ requestId }) => { held = requestId; });
        await send('Fetch.enable', { patterns: [{ urlPattern: web + '/api/auth/login', requestStage: 'Request' }] });
        await inspect(() => document.querySelector('input[name=email]').focus());
        await send('Input.insertText', { text: 'f06.race@space-hub.invalid' });
        await key('Tab');
        await send('Input.insertText', { text: 'synthetic-unused-password' });
        await key('Enter', 'Enter', '\r');
        await wait(async () => Boolean(held));
        await inspect(() => {
          const c = new BroadcastChannel('space-hub-auth');
          c.postMessage('changed');
          c.close();
        });
        await readyLogin();
        const body = {
          user: {
            id: 'synthetic-race-id',
            email: 'f06.race@space-hub.invalid',
            name: 'F06 LATE PRIVATE SENTINEL',
            status: 'ACTIVE',
            role: 'MEMBER'
          },
          session: {
            absoluteExpiresAt: new Date(Date.now() + 28800000).toISOString(),
            idleExpiresAt: new Date(Date.now() + 1800000).toISOString()
          },
          access: 'MEMBER',
          assurance: 'PASSWORD_ONLY',
          csrfToken: 'synthetic-memory-token'
        };
        try {
          await send('Fetch.fulfillRequest',
            {
              requestId: held,
              responseCode: 200,
              responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
              body: Buffer.from(JSON.stringify(body)).toString('base64')
            });
        } catch (error) {
          if (error.message !== 'CDP command failed: Fetch.fulfillRequest') throw error;
          await wait(async () => canceledLogin);
        }
        await delay(150);
        assert.equal(await textHas('F06 LATE PRIVATE SENTINEL'), false);
        assert.equal(await inspect(() => !document.querySelector('.current-user')), true);
        await send('Fetch.disable');
        listeners.delete('Fetch.requestPaused');
      });
  }
  assert.equal(secretLogged, false);
  assert.equal(browser.interceptionError, false);
} finally {
  await browser.close();
  await fixture.close();
  const f = await createTestFixture();
  const after = await f.snapshot();
  await f.close();
  results.push({
    name: 'cleanup-markers-and-no-secret-console',
    result: before.users === after.users && before.credentials === after.credentials && before.events === after.events
      && !secretLogged
      ? 'PASS'
      : 'FAIL'
  });
}
mkdirSync(new URL('../reports/F06/', import.meta.url), { recursive: true });
const out = { scope, at: new Date().toISOString(), retry: 0, results };
writeFileSync(new URL(`../reports/F06/browser-${scope}.json`, import.meta.url), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify(out));
