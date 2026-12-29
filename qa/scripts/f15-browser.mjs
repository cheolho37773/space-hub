import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './lib/cdp.mjs';
import { f15Preview } from '../fixtures/f15-preview.mjs';

const attempt = process.argv[2];
const only = process.argv[3];
if (!/^[123]$/.test(attempt ?? '') || (only && !['workflow', 'errors', 'late'].includes(only))) throw new Error('Explicit UI scope required');
const fixture = f15Preview();
const check = value => assert.equal(Boolean(value), true);
const web = 'http://127.0.0.1:5174';
const basePath = '/security/login-methods';
const api = '/api/auth/login-methods';
const results = []; const observations = []; const captures = []; const counts = new Map(); const canceled = new Set();
let browser; let stage = 'browser'; let identity = 'member'; let mode = 'normal'; let operation = 'GOOGLE_LINK';
let holdPath; let held; let blocked = 0; let fixtureFault = false; let googleNavigations = 0;
let logout204 = 0; let anonymousSessionReads = 0;
const count = path => counts.get(path) ?? 0;
const current = () => fixture.states[identity];
const error = code => ({ error: { code, message: 'Untrusted synthetic error' }, requestId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' });
function summary() {
  const methods = current().loginMethods;
  return fixture.summary(methods.password, methods.google, current().user.role === 'SUPER_ADMIN');
}
async function inspect(fn, ...args) {
  const result = await browser.send('Runtime.evaluate', { expression: `(${fn.toString()})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error('SAFE_EVALUATION');
  return result.result.value;
}
async function wait(fn) {
  for (let index = 0; index < 180; index++) {
    try { if (await fn()) return; } catch (failure) { if (!failure.navigationInProgress) throw failure; }
    await delay(50);
  }
  throw new Error('SAFE_WAIT_TIMEOUT');
}
async function go(path = basePath, as = 'member') {
  const waitingInspect = holdPath === api + '/google/inspect';
  stage = 'navigate-' + path; identity = as;
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
  await browser.send('Page.navigate', { url: web + path });
  await wait(() => inspect(value => location.pathname === value && !!document.querySelector('h1'), path));
  await wait(() => inspect(allowBusy => !!document.querySelector('.method-cards')
    && (allowBusy || document.querySelector('[aria-label="현재 서비스 계정"] button')?.disabled === false), waitingInspect));
}
async function target(selector, text) {
  await wait(() => inspect((query, label) => [...document.querySelectorAll(query)].some(node =>
    (label === null || node.textContent.trim() === label) && !node.disabled && node.getClientRects().length), selector, text));
  const point = await inspect((query, label) => {
    const nodes = [...document.querySelectorAll(query)].filter(node => label === null || node.textContent.trim() === label);
    if (nodes.length !== 1) return null;
    nodes[0].scrollIntoView({ block: 'center' });
    const rect = nodes[0].getBoundingClientRect(); return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  }, selector, text);
  check(!!point); return point;
}
async function pointer(selector, text) {
  stage = 'pointer-' + (text ?? 'control'); const point = await target(selector, text);
  await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1 });
  await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', buttons: 0, clickCount: 1 });
}
const button = label => pointer('button', label);
async function key(name, code, number, text) {
  const params = { key: name, code, windowsVirtualKeyCode: number };
  await browser.send('Input.dispatchKeyEvent', { ...params, type: text ? 'keyDown' : 'rawKeyDown', ...(text ? { text, unmodifiedText: text } : {}) });
  await browser.send('Input.dispatchKeyEvent', { ...params, type: 'keyUp' });
}
async function fill(name, value) {
  stage = 'fill-ready-' + name;
  await wait(() => inspect(key => { const node = document.querySelector(`[name="${key}"]`);
    return node && !node.disabled && node.labels?.length === 1 && node.getClientRects().length; }, name));
  stage = 'fill-focus-' + name;
  check(await inspect(key => { const node = document.querySelector(`[name="${key}"]`); node.focus(); node.select();
    return document.activeElement === node && (node.selectionStart === null || node.selectionStart === 0 && node.selectionEnd === node.value.length); }, name));
  stage = 'fill-insert-' + name; await browser.send('Input.insertText', { text: value });
  check(await inspect((key, expected) => document.querySelector(`[name="${key}"]`)?.value === expected, name, value));
}
function fields(request, expected) {
  const body = JSON.parse(request.postData ?? '{}');
  check(JSON.stringify(Object.keys(body).sort()) === JSON.stringify(Object.keys(expected).sort())
    && Object.entries(expected).every(([key, value]) => body[key] === value));
  check(Object.entries(request.headers).some(([key, value]) => key.toLowerCase() === 'x-csrf-token' && value === current().csrfToken));
}
function response(request) {
  const path = new URL(request.url).pathname;
  counts.set(path, count(path) + 1);
  if (path === '/api/auth/providers') return [200, { google: { enabled: true } }];
  if (path === '/api/auth/session') { if (identity === 'anonymous') anonymousSessionReads++; return [200, current()]; }
  if (path === api) return [200, summary()];
  if (path === api + '/events') return [200, { items: [], nextCursor: null }];
  if (path === api + '/reauthenticate') {
    const body = JSON.parse(request.postData); fields(request, { operation: body.operation, currentPassword: body.currentPassword });
    operation = body.operation;
    if (body.currentPassword !== fixture.originalPassword) return [401, error('INVALID_CREDENTIALS')];
    return [200, { expiresAt: new Date(Date.now() + 300000).toISOString() }];
  }
  if (path === api + '/google/start') {
    const body = JSON.parse(request.postData); operation = body.operation;
    fields(request, { operation, purpose: operation === 'GOOGLE_LINK' ? 'LINK' : 'REAUTH' });
    return [200, { authorizationUrl: fixture.authorizationUrl }];
  }
  if (path === api + '/google/inspect') {
    fields(request, {});
    if (mode === 'conflict') return [409, error('IDENTITY_UNAVAILABLE')];
    if (mode === 'expired') return [410, error('METHOD_PROOF_EXPIRED')];
    return [200, { purpose: operation === 'GOOGLE_LINK' ? 'LINK' : 'REAUTH', googleEmail: null,
      expiresAt: new Date(Date.now() + 300000).toISOString() }];
  }
  if ([api + '/google/link', api + '/google/unlink', api + '/password'].includes(path)) {
    if (operation === 'PASSWORD_ADD') fields(request, { newPassword: fixture.newPassword, newPasswordConfirmation: fixture.newPassword });
    else fields(request, {});
    check(request.method === (operation === 'PASSWORD_REMOVE' ? 'DELETE' : 'POST'));
    if (mode === 'uncertain') return [503, error('SERVICE_NOT_READY')];
    if (holdPath !== path) identity = 'anonymous';
    return [200, { reauthenticationRequired: true }];
  }
  if (path === api + '/cancel') { fields(request, {}); return [200, { cancelled: true }]; }
  if (path === '/api/auth/logout') { fields(request, {}); identity = 'anonymous'; return [204, null]; }
  if (path === '/api/auth/login') {
    fields(request, { email: fixture.states.other.user.email, password: fixture.newPassword }); identity = 'other'; return [200, current()];
  }
  if (path === '/api/auth/mfa/status') return [200, { factorState: current().mfa.factorState, enrollmentRequired: false, recoveryExpiresAt: null }];
  if (path === '/api/auth/mfa/security') return [200, { factorState: current().mfa.factorState, recoveryCodesRemaining: 10,
    freshnessPolicy: current().mfa.freshnessPolicy, freshUntil: current().mfa.freshUntil }];
  throw new Error('SAFE_UNREGISTERED_API');
}
async function reply(id, status, body) {
  await browser.send('Fetch.fulfillRequest', { requestId: id, responseCode: status,
    responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Cache-Control', value: 'no-store' }],
    ...(status === 204 ? {} : { body: Buffer.from(JSON.stringify(body)).toString('base64') }) });
}
async function confirm() {
  stage = 'confirmation-form-ready';
  await wait(() => inspect(() => !!document.querySelector('form[aria-label="로그인 수단 변경 확인"]')
    && document.querySelector('[name=methodConfirmed]')?.disabled === false));
  await inspect(() => document.querySelector('[name=methodConfirmed]').focus());
  await key(' ', 'Space', 32, ' ');
  check(await inspect(() => document.querySelector('[name=methodConfirmed]').checked));
}
async function layout(width) {
  await browser.send('Emulation.setDeviceMetricsOverride', { width, height: 960, deviceScaleFactor: 1, mobile: false });
  const result = await inspect(() => { const [a, b] = [...document.querySelectorAll('.method-cards > .auth-card')].map(node => node.getBoundingClientRect());
    return { width: innerWidth, overflow: document.documentElement.scrollWidth > innerWidth,
      topDifference: Math.abs(a.top - b.top), stacked: b.top >= a.bottom }; });
  check(!result.overflow && (width === 1440 ? result.topDifference <= 1 : result.stacked));
  observations.push({ name: 'method-card-layout', ...result });
}
async function capture(width) {
  stage = 'capture-' + width;
  await inspect(email => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let node;
    while ((node = walker.nextNode())) if (node.textContent.includes(email)) node.parentElement.style.visibility = 'hidden';
    document.activeElement?.blur(); window.scrollTo(0, 0);
  }, current().user.email);
  check(await inspect(secrets => ![...document.querySelectorAll('input')].some(node => node.value)
    && !document.querySelector('.mfa-secret,.mfa-qr,.temporary-password,.recovery-code-list')
    && secrets.every(value => !document.body.innerText.includes(value)), fixture.privateValues));
  const metrics = await browser.send('Page.getLayoutMetrics');
  const shot = await browser.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true,
    clip: { x: 0, y: 0, width, height: Math.min(2200, metrics.cssContentSize.height), scale: 1 } });
  const name = `method-cards-${width}.png`; writeFileSync(new URL('../artifacts/F15/' + name, import.meta.url), Buffer.from(shot.data, 'base64'), { mode: 0o600 });
  captures.push({ file: name, syntheticData: true, emailHidden: true, credentialFieldsAbsent: true });
}
async function scenario(name, work) { if (only && only !== name) return; stage = name; await work(); results.push({ name, result: 'PASS' }); }
async function disposition() {
  stage = 'late-after-actual-cancel'; check(held?.networkId && canceled.has(held.networkId));
  let value;
  try { await reply(held.requestId, ...held.result); value = 'ACCEPTED_AFTER_CANCEL'; }
  catch (failure) { check(failure.message === 'CDP command failed: Fetch.fulfillRequest'); value = 'REJECTED_AFTER_CANCEL'; }
  observations.push({ name: 'late-response', actualCancel: true, disposition: value }); held = null;
}

try {
  mkdirSync(new URL('../artifacts/F15/', import.meta.url), { recursive: true, mode: 0o700 });
  browser = await createBrowser(mkdtempSync(join(new URL('../artifacts/F15/', import.meta.url).pathname, 'chrome-')));
  await browser.attach(); await browser.send('Page.enable'); await browser.send('Runtime.enable'); await browser.send('Network.enable');
  browser.listeners.set('Network.loadingFailed', event => { if (event.canceled) canceled.add(event.requestId); });
  browser.listeners.set('Network.responseReceived', event => {
    if (new URL(event.response.url).pathname === '/api/auth/logout' && event.response.status === 204) logout204++;
  });
  browser.listeners.set('Fetch.requestPaused', async event => {
    const url = new URL(event.request.url);
    if (url.origin === 'https://accounts.google.com' && url.pathname === '/o/oauth2/v2/auth' && event.resourceType === 'Document') {
      googleNavigations++; await browser.send('Fetch.fulfillRequest', { requestId: event.requestId, responseCode: 302,
        responseHeaders: [{ name: 'Location', value: web + basePath + '/complete' }] }); return;
    }
    if (url.origin !== web || (!url.pathname.startsWith('/api/') && !['GET', 'HEAD'].includes(event.request.method))) {
      blocked++; await browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' }); return;
    }
    if (!url.pathname.startsWith('/api/')) { await browser.send('Fetch.continueRequest', { requestId: event.requestId }); return; }
    let value;
    try { value = response(event.request); }
    catch { fixtureFault = true; await browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' }); return; }
    if (holdPath === url.pathname) { held = { requestId: event.requestId, networkId: event.networkId, result: value }; holdPath = undefined; return; }
    await reply(event.requestId, ...value);
  });
  await browser.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
  await scenario('workflow', async () => {
    await go(); await layout(1440); await capture(1440); await layout(360); await capture(360);
    await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
    await inspect(() => document.querySelector('.method-history summary').focus()); await key('Enter', 'Enter', 13, '\r');
    check(await inspect(() => document.querySelector('.method-history').open && document.querySelector('.method-history').innerText.includes('변경 이력이 없습니다.')));
    await target('button', 'Google 연결 시작');
    await inspect(() => [...document.querySelectorAll('button')].find(node => node.textContent.trim() === 'Google 연결 시작').focus());
    await key('Enter', 'Enter', 13, '\r');
    await fill('currentPassword', 'wrong synthetic');
    const sessionBefore = count('/api/auth/session'); await button('현재 비밀번호 확인');
    await wait(() => inspect(() => document.body.innerText.includes('현재 비밀번호가 올바르지 않습니다.')));
    check(count('/api/auth/session') === sessionBefore);
    await fill('currentPassword', fixture.originalPassword); await button('현재 비밀번호 확인');
    await button('Google로 계속하기'); await confirm();
    check(await inspect(() => document.body.innerText.includes('Google 이메일 정보 없음')));
    const before = count(api + '/google/link'); await button('Google 연결 확정');
    await wait(() => inspect(() => location.pathname === '/login' && document.body.innerText.includes('로그인 방법을 변경했습니다. 다시 로그인해 주세요.')));
    check(count(api + '/google/link') === before + 1);
  });
  await scenario('errors', async () => {
    operation = 'PASSWORD_ADD'; mode = 'expired'; await go(basePath + '/complete', 'google');
    await wait(() => inspect(() => document.body.innerText.includes('확인 시간이 만료되었습니다.') && !document.querySelector('.method-confirmation')));
    mode = 'normal'; operation = 'PASSWORD_ADD'; await go(basePath + '/complete', 'google'); await confirm();
    check(await inspect(() => !!document.querySelector('[name=newPassword]') && document.querySelector('[name=newPassword]').type === 'password'));
    await button('작업 취소'); await wait(() => inspect(value => location.pathname === value && !document.querySelector('.method-workflow'), basePath));
    mode = 'conflict'; operation = 'GOOGLE_LINK'; await go(basePath + '/complete');
    await wait(() => inspect(() => document.body.innerText.includes('이 Google 계정을 연결할 수 없습니다.')));
    mode = 'normal'; await go(basePath, 'googleAdmin');
    check(await inspect(() => [...document.querySelectorAll('button')].find(node => node.textContent.trim() === '비밀번호 제거 시작')?.disabled === true));
    operation = 'PASSWORD_REMOVE'; await go(basePath + '/complete', 'dual'); await confirm();
    check(await inspect(() => !document.querySelector('[name=currentPassword]') && document.querySelector('.method-workflow h2').textContent === '비밀번호 제거'));
    await button('작업 취소');
  });
  await scenario('late', async () => {
    mode = 'uncertain'; operation = 'GOOGLE_LINK'; await go(basePath + '/complete'); await confirm();
    const before = count(api + '/google/link'); await button('Google 연결 확정');
    await wait(() => inspect(() => document.body.innerText.includes('변경 결과를 먼저 확인해 주세요') && !document.querySelector('.method-confirmation')));
    check(count(api + '/google/link') === before + 1);
    mode = 'normal'; operation = 'GOOGLE_LINK'; holdPath = api + '/google/inspect'; await go(basePath + '/complete'); await wait(() => !!held);
    const first = held.networkId; await pointer('a.brand', null); await wait(() => canceled.has(first)); await disposition();
    operation = 'GOOGLE_LINK'; await go(basePath + '/complete'); await confirm();
    holdPath = api + '/google/link'; await button('Google 연결 확정'); await wait(() => !!held);
    const second = held.networkId; const loggedOutBefore = logout204; const anonymousBefore = anonymousSessionReads;
    await button('로그아웃');
    await wait(() => inspect(() => !document.querySelector('.current-user') && !!document.querySelector('a[href="/login"]')));
    check(logout204 === loggedOutBefore + 1 && anonymousSessionReads > anonymousBefore);
    await wait(() => canceled.has(second));
    identity = 'anonymous'; await browser.send('Page.navigate', { url: web + '/login' });
    await fill('email', fixture.states.other.user.email); await fill('password', fixture.newPassword); await button('로그인');
    await wait(() => inspect(name => document.querySelector('.current-user')?.innerText.includes(name), fixture.states.other.user.name));
    await disposition();
    check(await inspect(() => !document.querySelector('.method-workflow,.method-google-target') && localStorage.length === 0 && sessionStorage.length === 0));
    observations.push({ name: 'account-switch-after-held-apply', logout204: true, anonymousReady: true, differentAccount: true, storageEmpty: true });
  });
  check(!blocked && !fixtureFault && !browser.interceptionError);
} catch (failure) {
  process.exitCode = 1;
  const cdp = /^CDP (command failed|timeout): (Runtime\.evaluate|Input\.insertText|Input\.dispatchKeyEvent|Input\.dispatchMouseEvent|Fetch\.fulfillRequest)$/.exec(failure?.message ?? '');
  observations.push({ name: 'safe-failure', method: cdp?.[2] ?? null, cdpTimeout: cdp?.[1] === 'timeout',
    helpers: ['wait', 'inspect', 'fill', 'pointer', 'scenario', 'go'].filter(name => new RegExp('\\bat (?:async )?' + name + '\\b').test(failure?.stack ?? '')) });
  results.push({ stage, result: 'FAIL', category: failure?.message === 'SAFE_WAIT_TIMEOUT' ? 'WAIT_TIMEOUT'
    : failure?.message === 'SAFE_EVALUATION' ? 'BROWSER_EVALUATION' : failure?.name === 'AssertionError' ? 'BOOLEAN_ASSERTION' : 'CDP_OR_ENVIRONMENT' });
  if (browser) try { observations.push({ name: 'safe-readiness', ...await inspect(() => ({
    methodCards: !!document.querySelector('.method-cards'), workflow: !!document.querySelector('.method-workflow'),
    currentPassword: !!document.querySelector('[name=currentPassword]'), confirmation: !!document.querySelector('.method-confirmation'),
    currentUser: !!document.querySelector('.current-user'), storageEmpty: localStorage.length === 0 && sessionStorage.length === 0
  })) }); } catch {}
} finally {
  if (browser) await browser.close();
  mkdirSync(new URL('../reports/F15/', import.meta.url), { recursive: true });
  const report = { feature: 'F15', scope: 'native-ui-synthetic-api', attempt: Number(attempt), only: only ?? 'all', retry: 0,
    timestamp: new Date().toISOString(), results, observations, captures, googleNavigations, blocked, fixtureFault, realApiWrites: 0, remoteGoogle: false };
  const serialized = JSON.stringify(report, null, 2) + '\n'; check(fixture.privateValues.every(value => !serialized.includes(value)));
  writeFileSync(new URL(`../reports/F15/browser-${only ?? 'all'}-${attempt}.json`, import.meta.url), serialized); console.log(serialized);
}
