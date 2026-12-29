import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './lib/cdp.mjs';
import { f12Preview } from '../fixtures/f12-preview.mjs';

const attempt = process.argv[2];
const remainingOnly = process.argv[3] === 'remaining';
if (!/^[123]$/.test(attempt ?? '')) throw new Error('Explicit browser attempt required');
const web = 'http://127.0.0.1:5174';
const fixture = f12Preview();
const check = value => assert.equal(Boolean(value), true);
const results = [];
const observations = [];
const captures = [];
const counts = new Map();
const canceled = new Set();
const assets = new Set();
let browser;
let phase = 'browser-start';
let mode = 'profile';
let identity = 'anonymous';
let enabled = true;
let holdPath;
let held;
let externalGoogleIntercepts = 0;
let blocked = 0;
let fixtureFault = false;
const count = path => counts.get(path) ?? 0;
const googlePath = action => '/api/auth/google/' + action;
const auth = () => fixture.states[identity];
const error = code => ({ error: { code, message: 'Synthetic safe error' }, requestId: '99999999-9999-4999-8999-999999999999' });

async function inspect(fn, ...args) {
  const result = await browser.send('Runtime.evaluate', {
    expression: `(${fn.toString()})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true
  });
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
async function go(path, as = 'anonymous', expected = path) {
  phase = 'navigate-' + path;
  identity = as;
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
  const providerBefore = count('/api/auth/providers');
  await browser.send('Page.navigate', { url: web + path });
  const expectedPaths = path === '/auth/google/complete' && as === 'anonymous' && expected === path
    ? ['/auth/google/complete', '/signup/google'] : [expected];
  phase = 'wait-final-route-' + expected;
  await wait(() => inspect(values => values.includes(location.pathname) && !!document.querySelector('h1'), expectedPaths));
  await wait(() => count('/api/auth/providers') === providerBefore + 1);
}
async function pointer(selector, label) {
  phase = 'pointer-ready-' + label;
  await wait(() => inspect((query, value) => [...document.querySelectorAll(query)]
    .filter(node => value === null || node.textContent.trim() === value)
    .some(node => !node.disabled && node.getClientRects().length > 0), selector, label));
  const point = await inspect((query, value) => {
    const nodes = [...document.querySelectorAll(query)].filter(node => value === null || node.textContent.trim() === value);
    if (nodes.length !== 1) return null;
    const node = nodes[0];
    node.scrollIntoView({ block: 'center' });
    const rect = node.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  }, selector, label);
  check(!!point);
  await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1 });
  await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', buttons: 0, clickCount: 1 });
}
const button = label => pointer('button', label);
async function fill(name, value) {
  phase = 'fill-ready-' + name;
  await wait(() => inspect(key => {
    const node = document.querySelector(`[name="${key}"]`);
    return node && !node.disabled && !node.readOnly && node.getClientRects().length && node.labels?.length === 1;
  }, name));
  phase = 'fill-focus-' + name;
  check(await inspect(key => {
    const node = document.querySelector(`[name="${key}"]`);
    node.focus(); node.select();
    return document.activeElement === node && (node.selectionStart === null
      || node.selectionStart === 0 && node.selectionEnd === node.value.length);
  }, name));
  phase = 'fill-insert-' + name;
  await browser.send('Input.insertText', { text: value });
  check(await inspect((key, expected) => document.querySelector(`[name="${key}"]`)?.value === expected, name, value));
}
function fields(request, expected) {
  const body = JSON.parse(request.postData ?? '{}');
  check(JSON.stringify(Object.keys(body).sort()) === JSON.stringify(Object.keys(expected).sort()));
  check(Object.entries(expected).every(([key, value]) => body[key] === value));
  check(Object.entries(request.headers).some(([key, value]) => key.toLowerCase() === 'x-csrf-token' && value === auth().csrfToken));
}
async function reply(id, status, body) {
  await browser.send('Fetch.fulfillRequest', { requestId: id, responseCode: status,
    responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Cache-Control', value: 'no-store' }],
    ...(status === 204 ? {} : { body: Buffer.from(JSON.stringify(body)).toString('base64') }) });
}
function response(request) {
  const path = new URL(request.url).pathname;
  counts.set(path, count(path) + 1);
  if (path === '/api/auth/providers') return [200, { google: { enabled } }];
  if (path === '/api/auth/session') return [200, auth()];
  if (path === googlePath('start')) { fields(request, {}); return [200, { authorizationUrl: fixture.authorizationUrl }]; }
  if (path === googlePath('cancel')) { fields(request, {}); return [204, null]; }
  if (path === googlePath('finish')) {
    fields(request, {});
    if (mode === 'conflict') return [409, error('SIGNUP_NOT_ALLOWED')];
    if (mode === 'signed') { identity = 'google'; return [200, { nextAction: 'SIGNED_IN', auth: auth() }]; }
    return [200, fixture.profile(mode === 'readonly' ? 'f12-verified@space-hub.invalid' : null,
      mode === 'readonly', mode === 'expired' ? 150 : 300000)];
  }
  if (path === googlePath('signup')) {
    fields(request, { name: '합성 Google 가입', email: 'f12-contact@space-hub.invalid', department: '합성 부서' });
    if (mode === 'signup-error') return [503, error('SERVICE_NOT_READY')];
    if (holdPath !== path) identity = 'pending';
    return [201, { nextAction: 'PENDING', auth: fixture.states.pending }];
  }
  if (path === '/api/auth/login') {
    fields(request, { email: fixture.states.member.user.email, password: fixture.newPassword });
    identity = 'member';
    return [200, auth()];
  }
  if (path === '/api/membership/application') return [200, { memberStatus: auth().user.status,
    current: identity === 'pending' ? fixture.application : null, canResubmit: false }];
  if (path === '/api/membership/application/history') return [200, { items: identity === 'pending' ? [fixture.application] : [], nextCursor: null }];
  if (path === '/api/auth/mfa/status') return [200, { factorState: auth().mfa.factorState,
    enrollmentRequired: false, recoveryExpiresAt: null }];
  if (path === '/api/auth/mfa/security') return [200, { factorState: auth().mfa.factorState,
    recoveryCodesRemaining: 10, freshUntil: auth().mfa.freshUntil, freshnessPolicy: auth().mfa.freshnessPolicy }];
  throw new Error('SAFE_UNREGISTERED_API');
}
async function profileReady() {
  phase = 'profile-form-ready';
  await wait(() => inspect(() => location.pathname === '/signup/google'
    && !!document.querySelector('form[aria-label="Google 가입 추가 정보"]')
    && document.querySelector('input[name=name]')?.disabled === false));
}
async function submitFields() {
  await fill('name', '합성 Google 가입');
  await fill('email', 'f12-contact@space-hub.invalid');
  await fill('department', '합성 부서');
}
async function scenario(name, work) { phase = name; await work(); results.push({ name, result: 'PASS' }); }
async function storageEmpty() {
  check(await inspect(() => localStorage.length === 0 && sessionStorage.length === 0));
}
async function capture(name, width) {
  phase = 'capture-' + name;
  await browser.send('Emulation.setDeviceMetricsOverride', { width, height: 960, deviceScaleFactor: 1, mobile: false });
  check(await inspect(() => document.documentElement.scrollWidth <= innerWidth));
  check(await inspect(secrets => ![...document.querySelectorAll('input,textarea')].some(node => node.value)
    && !document.querySelector('.current-user,.mfa-secret,.mfa-qr,.recovery-code-list,.temporary-password')
    && secrets.every(value => !document.body.innerText.includes(value)), fixture.privateValues));
  await inspect(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
  const shot = await browser.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(new URL('../artifacts/F12/' + name + '.png', import.meta.url), Buffer.from(shot.data, 'base64'), { mode: 0o600 });
  captures.push({ file: name + '.png', syntheticEmptyForm: true, secretFieldsAbsent: true });
}
async function disposeHeld() {
  phase = 'late-response-after-observed-cancel';
  check(held?.networkId && canceled.has(held.networkId));
  let disposition;
  try { await reply(held.requestId, ...held.result); disposition = 'ACCEPTED_AFTER_CANCEL'; }
  catch (failure) {
    check(failure.message === 'CDP command failed: Fetch.fulfillRequest');
    disposition = 'REJECTED_AFTER_CANCEL';
  }
  observations.push({ name: 'late-response-disposition', actualCancel: true, disposition });
  held = null;
}

try {
  mkdirSync(new URL('../artifacts/F12/', import.meta.url), { recursive: true, mode: 0o700 });
  browser = await createBrowser(mkdtempSync(join(new URL('../artifacts/F12/', import.meta.url).pathname, 'chrome-')));
  await browser.attach();
  await browser.send('Page.enable'); await browser.send('Runtime.enable'); await browser.send('Network.enable');
  browser.listeners.set('Network.loadingFailed', event => { if (event.canceled) canceled.add(event.requestId); });
  browser.listeners.set('Fetch.requestPaused', async event => {
    const url = new URL(event.request.url);
    if (url.origin === 'https://accounts.google.com' && url.pathname === '/o/oauth2/v2/auth' && event.resourceType === 'Document') {
      externalGoogleIntercepts++;
      await browser.send('Fetch.fulfillRequest', { requestId: event.requestId, responseCode: 302,
        responseHeaders: [{ name: 'Location', value: web + '/auth/google/complete' }] });
      return;
    }
    if (url.origin !== web || (!url.pathname.startsWith('/api/') && !['GET', 'HEAD'].includes(event.request.method))) {
      blocked++;
      await browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' });
      return;
    }
    if (!url.pathname.startsWith('/api/')) {
      if (url.pathname.startsWith('/brand/google/')) assets.add(url.pathname);
      await browser.send('Fetch.continueRequest', { requestId: event.requestId }); return;
    }
    let result;
    try { result = response(event.request); }
    catch { fixtureFault = true; await browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' }); return; }
    if (holdPath === url.pathname) { held = { requestId: event.requestId, networkId: event.networkId, result }; holdPath = undefined; return; }
    await reply(event.requestId, ...result);
  });
  await browser.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });

  if (!remainingOnly) await scenario('provider-local-brand-and-new-pending', async () => {
    enabled = false;
    await go('/login');
    await wait(() => inspect(() => document.querySelector('.google-button')?.disabled === true
      && document.body.innerText.includes('준비 중') && document.querySelector('input[name=email]')?.disabled === false));
    enabled = true;
    await go('/login');
    await wait(() => inspect(() => document.querySelector('.google-button')?.disabled === false));
    await wait(() => inspect(() => { const img = document.querySelector('.google-button img'); return img?.complete && img.naturalWidth > 0; }));
    check(await inspect(async () => {
      await document.fonts.ready;
      return document.fonts.check('500 14px "Google Sans Local"');
    }));
    check(await inspect(() => document.querySelector('.google-button img').getAttribute('src') === '/brand/google/g-logo.png'));
    await capture('google-login-1440', 1440);
    const finishBefore = count(googlePath('finish'));
    await button('Google로 계속하기');
    await profileReady();
    check(externalGoogleIntercepts === 1 && count(googlePath('finish')) === finishBefore + 1);
    check(await inspect(() => ['name', 'email', 'department'].every(name => document.querySelector(`[name="${name}"]`).labels.length === 1)
      && !document.querySelector('[name=email]').readOnly));
    await capture('google-profile-360', 360);
    await submitFields();
    const signupBefore = count(googlePath('signup'));
    await button('Google 가입 신청');
    await wait(() => inspect(() => location.pathname === '/account-status' && document.body.innerText.includes('운영자 승인을 기다리고 있습니다')));
    check(count(googlePath('signup')) === signupBefore + 1);
    await storageEmpty();
  });
  await scenario('readonly-cancel-expiry-and-errors', async () => {
    mode = 'readonly';
    await go('/auth/google/complete'); await profileReady();
    check(await inspect(() => document.querySelector('[name=email]').readOnly
      && document.querySelector('[name=email]').value === 'f12-verified@space-hub.invalid'));
    const cancelBefore = count(googlePath('cancel'));
    await button('Google 가입 취소');
    await wait(() => inspect(() => location.pathname === '/login' && document.querySelector('[name=email]')?.disabled === false));
    check(count(googlePath('cancel')) === cancelBefore + 1);
    mode = 'conflict';
    const before = count(googlePath('finish'));
    await go('/auth/google/complete');
    await wait(() => inspect(() => document.body.innerText.includes('현재 로그인 중인 계정을 유지합니다')));
    check(count(googlePath('finish')) === before + 1);
    mode = 'expired';
    await go('/auth/google/complete');
    await wait(() => inspect(() => document.body.innerText.includes('Google 인증 시간이 만료되었습니다.')
      && !document.querySelector('form[aria-label="Google 가입 추가 정보"]')));
    mode = 'signup-error';
    await go('/auth/google/complete'); await profileReady(); await submitFields();
    const submitted = count(googlePath('signup'));
    await button('Google 가입 신청');
    await wait(() => inspect(() => !document.querySelector('form[aria-label="Google 가입 추가 정보"]')
      && document.body.innerText.includes('현재 상태를 확인하고 직접 다시 시작')));
    check(count(googlePath('signup')) === submitted + 1);
  });
  await scenario('current-account-google-password-and-existing-priorities', async () => {
    const before = count(googlePath('finish'));
    await go('/auth/google/complete', 'member');
    await wait(() => inspect(() => document.body.innerText.includes('현재 로그인 중인 계정을 유지합니다')));
    check(count(googlePath('finish')) === before);
    mode = 'signed';
    await go('/auth/google/complete', 'anonymous', '/');
    await wait(() => inspect(() => location.pathname === '/' && !!document.querySelector('.current-user')));
    await go('/account/password', 'google');
    await wait(() => inspect(() => document.body.innerText.includes('서비스 비밀번호가 없는 계정입니다')
      && !document.querySelector('[name=currentPassword]') && !document.querySelector('a[href="/account/password"]')));
    const limitedBefore = count(googlePath('finish'));
    await go('/auth/google/complete', 'limited', '/password-change-required');
    check(count(googlePath('finish')) === limitedBefore);
    await go('/auth/google/complete', 'mfa', '/security/mfa');
    check(count(googlePath('finish')) === limitedBefore);
  });
  await scenario('pending-finish-cancel-and-signup-account-switch', async () => {
    mode = 'profile';
    holdPath = googlePath('finish');
    await go('/auth/google/complete');
    await wait(() => !!held);
    const first = held.networkId;
    const cancelBefore = count(googlePath('cancel'));
    await button('Google 가입 취소');
    await wait(() => canceled.has(first));
    await wait(() => inspect(() => location.pathname === '/login' && document.querySelector('[name=email]')?.disabled === false));
    check(count(googlePath('cancel')) === cancelBefore + 1);
    await disposeHeld();
    await go('/auth/google/complete'); await profileReady(); await submitFields();
    holdPath = googlePath('signup');
    const signupBefore = count(googlePath('signup'));
    await button('Google 가입 신청'); await wait(() => !!held);
    const second = held.networkId;
    await pointer('a.brand', null);
    await wait(() => inspect(() => location.pathname === '/'));
    await wait(() => canceled.has(second));
    await go('/login');
    await fill('email', fixture.states.member.user.email); await fill('password', fixture.newPassword);
    await button('로그인');
    await wait(() => inspect(name => document.querySelector('.current-user')?.innerText.includes(name), fixture.states.member.user.name));
    await disposeHeld();
    check(count(googlePath('signup')) === signupBefore + 1);
    check(await inspect(() => !document.querySelector('form[aria-label="Google 가입 추가 정보"]')
      && !document.querySelector('[name=department]')));
    await storageEmpty();
  });
  check(!blocked && !fixtureFault && !browser.interceptionError && assets.has('/brand/google/g-logo.png'));
} catch (failure) {
  process.exitCode = 1;
  const cdp = /^CDP (command failed|timeout): (Runtime\.evaluate|Input\.insertText|Input\.dispatchMouseEvent|Fetch\.fulfillRequest|Page\.navigate)$/.exec(failure?.message ?? '');
  observations.push({ name: 'safe-failure', cdpMethod: cdp?.[2] ?? null,
    cdpTimeout: cdp?.[1] === 'timeout',
    helpers: ['wait', 'inspect', 'fill', 'pointer', 'scenario'].filter(name => new RegExp('\\bat (?:async )?' + name + '\\b').test(failure?.stack ?? '')) });
  if (browser) {
    try { observations.push({ name: 'safe-dom-readiness', ...await inspect(() => ({
      route: ['/', '/login', '/auth/google/complete', '/signup/google', '/account-status', '/account/password',
        '/security/mfa', '/password-change-required'].includes(location.pathname) ? location.pathname : 'OTHER',
      currentUser: !!document.querySelector('.current-user'),
      profileForm: !!document.querySelector('form[aria-label="Google 가입 추가 정보"]'),
      googleButtonEnabled: document.querySelector('.google-button')?.disabled === false,
      nameEnabled: document.querySelector('[name=name]')?.disabled === false,
      emailEnabled: document.querySelector('[name=email]')?.disabled === false,
      passwordEnabled: document.querySelector('[name=password]')?.disabled === false,
      emptyStorage: localStorage.length === 0 && sessionStorage.length === 0
    })) }); } catch {}
  }
  results.push({ name: phase, result: 'FAIL', category: failure?.message === 'SAFE_WAIT_TIMEOUT' ? 'WAIT_TIMEOUT'
    : failure?.message === 'SAFE_EVALUATION' ? 'BROWSER_EVALUATION' : failure?.name === 'AssertionError' ? 'BOOLEAN_ASSERTION' : 'CDP_OR_ENVIRONMENT' });
} finally {
  if (browser) await browser.close();
  mkdirSync(new URL('../reports/F12/', import.meta.url), { recursive: true });
  const report = { feature: 'F12', scope: 'native-ui-synthetic-api', attempt: Number(attempt), retry: 0,
    remainingCheckpointsOnly: remainingOnly,
    timestamp: new Date().toISOString(), results, observations, captures, remoteGoogle: false, realApiWrites: 0,
    externalGoogleIntercepts, otherBlockedRequests: blocked, fixtureFault, localBrandAssets: [...assets] };
  const serialized = JSON.stringify(report, null, 2) + '\n';
  check(fixture.privateValues.every(value => !serialized.includes(value)));
  writeFileSync(new URL(`../reports/F12/browser-${attempt}.json`, import.meta.url), serialized);
  console.log(serialized);
}
