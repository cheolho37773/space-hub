import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { AuthSecurity, AuthError, tokenHash } from '../../backend/dist/src/modules/auth/auth-security.js';
import { createBrowser } from './lib/cdp.mjs';

if (process.argv[2] !== '3') throw new Error('CSRF01 shared attempt 3 required');
const require = createRequire(new URL('../../backend/package.json', import.meta.url));
const express = createRequire(require.resolve('@nestjs/platform-express'))('express');
const origin = 'http://127.0.0.1:5174';
const security = new AuthSecurity({ target: 'test', origin, secure: false, secret: randomBytes(32).toString('base64url') });
const check = value => assert.equal(Boolean(value), true);
const secrets = new Set();
const observations = [];
const metadata = [];
const gates = new Map();
const closedEarly = new Set();
const networkCases = new Map();
const browserCanceled = new Set();
let browser;
let server;
let stage = 'server';
let lastHttp;
let stopped = false;
let blocked = 0;
const remember = value => { if (typeof value === 'string' && value) secrets.add(value); return value; };
async function wait(fn) {
  for (let index = 0; index < 120; index++) { if (await fn()) return; await delay(25); }
  throw new Error('SAFE_WAIT_TIMEOUT');
}
async function inspect(fn, ...args) {
  const result = await browser.send('Runtime.evaluate', { expression: `(${fn.toString()})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error('SAFE_BROWSER_EVALUATION');
  return result.result.value;
}
async function cookies() {
  const list = (await browser.send('Network.getCookies', { urls: [origin + '/api/check'] })).cookies;
  for (const item of list) remember(item.value);
  return list;
}
async function refresh() {
  return remember(await inspect(async () => {
    const response = await fetch('/api/session');
    window.__csrfMemory.header = (await response.json()).csrfToken;
    return window.__csrfMemory.header;
  }));
}
async function post(path = '/api/check') {
  return inspect(async path => (await fetch(path, { method: 'POST', headers: { 'X-CSRF-Token': window.__csrfMemory.header } })).status, path);
}
async function raw(path, headers = {}, method = 'GET') {
  const response = await fetch(origin + path, { method, headers });
  const body = response.status === 204 ? null : await response.json();
  if (body?.csrfToken) remember(body.csrfToken);
  lastHttp = { route: path.split('?')[0], method, status: response.status, code: body?.error?.code ?? null };
  return { status: response.status, body, headers: response.headers };
}

try {
  const app = express();
  app.use((request, response) => {
    const url = new URL(request.url, origin);
    const label = url.searchParams.get('case');
    try {
      if (request.method === 'GET' && url.pathname === '/') {
        response.type('html').send('<!doctype html><html><head><title>CSRF01 합성 보안 경계</title></head><body><h1>CSRF01 합성 보안 경계</h1></body></html>'); return;
      }
      if (request.method === 'GET' && url.pathname === '/favicon.ico') { response.status(204).end(); return; }
      response.setHeader('Cache-Control', 'no-store');
      if (request.method === 'GET' && url.pathname === '/api/session') {
        const existing = security.cookie(request, security.csrfName);
        const csrfToken = remember(security.anonymous(response, Date.now(), existing));
        const data = JSON.stringify({ csrfToken });
        metadata.push({ route: 'session', label: label ?? 'normal', existing: existing !== undefined,
          emittedCookie: response.getHeader('set-cookie') !== undefined, reused: existing === csrfToken });
        if (label) {
          check(['valid-discard', 'absent-first', 'absent-last', 'invalid-first', 'invalid-last'].includes(label));
          response.type('json').setHeader('Content-Length', Buffer.byteLength(data));
          response.on('close', () => { if (!response.writableEnded && response.headersSent) closedEarly.add(label); });
          gates.set(label, { response, data, token: csrfToken, existing });
          if (label === 'valid-discard') response.flushHeaders();
        } else response.json({ csrfToken });
        return;
      }
      if (request.method === 'POST' && ['/api/check', '/api/issue', '/api/logout'].includes(url.pathname)) {
        security.origin(request);
        const token = security.sessionToken(request);
        security.csrf(request, token ? tokenHash(token) : undefined);
        if (url.pathname === '/api/issue') {
          const session = remember(randomBytes(32).toString('base64url'));
          security.setSession(response, session, new Date(Date.now() + 28800000));
          response.json({ csrfToken: remember(security.sessionCsrf(tokenHash(session))) }); return;
        }
        if (url.pathname === '/api/logout') security.clearSession(response);
        response.status(204).end(); return;
      }
      response.status(404).json({ error: { code: 'NOT_FOUND' } });
    } catch (failure) {
      const status = failure instanceof AuthError ? failure.getStatus() : 503;
      response.status(status).json({ error: { code: failure instanceof AuthError ? failure.code : 'SERVICE_NOT_READY' } });
    }
  });
  server = createServer(app);
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(5174, '127.0.0.1', resolve); });
  mkdirSync(new URL('../artifacts/CSRF01/', import.meta.url), { recursive: true, mode: 0o700 });
  browser = await createBrowser(mkdtempSync(join(new URL('../artifacts/CSRF01/', import.meta.url).pathname, 'chrome-')));
  await browser.attach(); await browser.send('Page.enable'); await browser.send('Runtime.enable'); await browser.send('Network.enable');
  browser.listeners.set('Network.requestWillBeSent', event => {
    const label = new URL(event.request.url).searchParams.get('case'); if (label) networkCases.set(event.requestId, label);
  });
  browser.listeners.set('Network.loadingFailed', event => { if (event.canceled && networkCases.has(event.requestId)) browserCanceled.add(networkCases.get(event.requestId)); });
  browser.listeners.set('Fetch.requestPaused', async event => {
    const url = new URL(event.request.url);
    const allowed = url.origin === origin && (event.request.method === 'GET' && ['/', '/favicon.ico', '/api/session'].includes(url.pathname)
      || event.request.method === 'POST' && ['/api/check', '/api/issue', '/api/logout'].includes(url.pathname));
    if (!allowed) { blocked++; await browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' }); }
    else await browser.send('Fetch.continueRequest', { requestId: event.requestId });
  });
  await browser.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
  await browser.send('Page.navigate', { url: origin + '/' });
  await wait(() => inspect(() => !!document.querySelector('h1')));
  await inspect(() => { window.__csrfMemory = {}; });

  stage = 'valid-cookie-real-http-discard';
  const original = await refresh();
  const firstCookie = (await cookies()).find(item => item.name === security.csrfName);
  check(firstCookie?.value === original && firstCookie.path === '/api' && firstCookie.httpOnly && firstCookie.sameSite === 'Lax');
  await inspect(async () => {
    window.__csrfMemory.controller = new AbortController();
    window.__csrfMemory.ignored = await fetch('/api/session?case=valid-discard', { signal: window.__csrfMemory.controller.signal });
  });
  check(gates.get('valid-discard')?.token === original && !gates.get('valid-discard').response.getHeader('set-cookie'));
  await inspect(() => { window.__csrfMemory.controller.abort(); });
  await wait(() => closedEarly.has('valid-discard') && browserCanceled.has('valid-discard'));
  const afterDiscard = (await cookies()).find(item => item.name === security.csrfName);
  check(afterDiscard.value === original && afterDiscard.expires === firstCookie.expires && await post() === 204);
  observations.push({ validCookieHttpOnlyApiPathLax: true, validRefreshNoSetCookie: true, originalBrowserExpiryUnchanged: true,
    actualBrowserAbortAfterHeaders: true, actualServerClosedBeforeBodyEnd: true, bodyNotReadMatchingPostAllowed: true });

  stage = 'security-only-session-issue-logout-first-post';
  remember(await inspect(async () => {
    const response = await fetch('/api/issue', { method: 'POST', headers: { 'X-CSRF-Token': window.__csrfMemory.header } });
    window.__csrfMemory.header = (await response.json()).csrfToken; return window.__csrfMemory.header;
  }));
  check((await cookies()).some(item => item.name === security.sessionName) && !(await cookies()).some(item => item.name === security.csrfName));
  check(await post('/api/logout') === 204);
  check(!(await cookies()).some(item => item.name === security.sessionName));
  const afterLogout = await refresh();
  check((await cookies()).find(item => item.name === security.csrfName)?.value === afterLogout && await post() === 204);
  observations.push({ securityCookieIssueThenLogout204: true, sessionCookieGone: true, bootstrapHeaderEqualsBrowserCookie: true,
    firstMatchingSecurityPost204: true, actualAuthServiceOrCredentialLoginNotRun: true });

  stage = 'strict-transport-rejections';
  const issued = await raw('/api/session');
  const cookie = security.csrfName + '=' + afterLogout;
  check((await raw('/api/check', { Origin: origin, Cookie: cookie, 'X-CSRF-Token': issued.body.csrfToken }, 'POST')).status === 403);
  check((await raw('/api/check', { Origin: 'http://localhost:5174', Cookie: cookie, 'X-CSRF-Token': afterLogout }, 'POST')).body.error.code === 'ORIGIN_FORBIDDEN');
  check((await raw('/api/session', { Cookie: cookie + '; ' + cookie })).body.error.code === 'SESSION_INVALID');
  check((await raw('/api/check', { Origin: origin, Cookie: security.csrfName + '=invalid', 'X-CSRF-Token': 'invalid' }, 'POST')).body.error.code === 'CSRF_INVALID');
  const replaced = await raw('/api/session', { Cookie: security.csrfName + '=invalid' });
  check(replaced.status === 200 && replaced.body.csrfToken !== 'invalid' && replaced.headers.getSetCookie().length === 1);
  observations.push({ realHttpMismatchedTokenAndWrongOriginRejected: true, duplicateCookieStrictParserRejected: true,
    invalidPostRejectedAndGetReplaced: true });

  for (const kind of ['absent', 'invalid']) {
    stage = 'remaining-' + kind + '-concurrent-cookie-issuance';
    await browser.send('Network.deleteCookies', { name: security.csrfName, domain: '127.0.0.1', path: '/api' });
    if (kind === 'invalid') await browser.send('Network.setCookie', { name: security.csrfName, value: 'invalid', url: origin + '/api/session',
      path: '/api', httpOnly: true, secure: false, sameSite: 'Lax' });
    await inspect(kind => {
      window.__csrfMemory.firstDone = false; window.__csrfMemory.lastDone = false;
      window.__csrfMemory.lastController = new AbortController();
      window.__csrfMemory.firstTask = fetch('/api/session?case=' + kind + '-first').then(response => response.json()).then(body => {
        window.__csrfMemory.header = body.csrfToken; window.__csrfMemory.firstDone = true;
      });
      window.__csrfMemory.lastTask = fetch('/api/session?case=' + kind + '-last', { signal: window.__csrfMemory.lastController.signal }).then(() => {
        window.__csrfMemory.lastController.abort(); window.__csrfMemory.lastDone = true;
      });
    }, kind);
    await wait(() => gates.has(kind + '-first') && gates.has(kind + '-last'));
    const first = gates.get(kind + '-first'); const last = gates.get(kind + '-last');
    check(first.token !== last.token && (kind === 'absent' ? first.existing === undefined && last.existing === undefined
      : first.existing === 'invalid' && last.existing === 'invalid'));
    first.response.end(first.data);
    await wait(() => inspect(() => window.__csrfMemory.firstDone));
    last.response.flushHeaders();
    await wait(() => inspect(() => window.__csrfMemory.lastDone));
    await wait(() => closedEarly.has(kind + '-last') && browserCanceled.has(kind + '-last'));
    const finalCookie = (await cookies()).find(item => item.name === security.csrfName);
    check(finalCookie.value === last.token && await post() === 403);
    const restored = await refresh(); check(restored === last.token && await post() === 204);
    observations.push({ kind, bothRequestsEnteredBeforeHeaders: true, distinctNewTokens: true,
      firstBodyKeptSecondBodyAbortedAfterCookieApplied: true, actualAbortAndServerCloseObserved: true,
      staleHeaderPost403: true, remainingUnresolved: true, explicitRefreshMatchingPost204: true,
      userActualRequestOrderNotProven: true });
  }
  check(!blocked && !browser.interceptionError);
} catch (failure) {
  process.exitCode = 1;
  observations.push({ failureStage: stage, classification: failure?.name === 'AssertionError' ? 'BOOLEAN_ASSERTION'
    : failure?.message === 'SAFE_WAIT_TIMEOUT' ? 'WAIT_TIMEOUT' : failure?.message === 'SAFE_BROWSER_EVALUATION' ? 'BROWSER_EVALUATION' : 'HTTP_OR_ENVIRONMENT', lastHttp });
} finally {
  for (const gate of gates.values()) if (!gate.response.destroyed && !gate.response.writableEnded) gate.response.end(gate.data);
  if (browser) await browser.close();
  if (server?.listening) await new Promise(resolve => server.close(resolve));
  stopped = !server?.listening;
  const report = { feature: 'CSRF01', sharedAttempt: 3, timestamp: new Date().toISOString(),
    result: process.exitCode ? 'FAIL' : 'PASS_WITH_UNRESOLVED_CONCURRENT_BOUNDARY', retry: 0,
    observations, requestMetadata: metadata, ownServerStopped: stopped, browserProfileClosed: !!browser,
    blocked, realDatabase: false, actualAccountLogin: false, remoteGoogle: false, screenshots: 0,
    remainingNoCookieAndInvalidConcurrentReplacementUnresolved: true };
  const serialized = JSON.stringify(report, null, 2) + '\n';
  check([...secrets].every(value => !serialized.includes(value)));
  mkdirSync(new URL('../reports/CSRF01/', import.meta.url), { recursive: true });
  writeFileSync(new URL('../reports/CSRF01/http-browser-3.json', import.meta.url), serialized); console.log(serialized);
}
