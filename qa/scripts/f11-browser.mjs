import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './lib/cdp.mjs';
import { f11Preview } from '../fixtures/f11-preview.mjs';

// Mapped to the final F11 frontend handoff. No real API writes are forwarded.
const ui = {
  publicSubmit: '비밀번호 초기화 요청',
  changeSubmit: '비밀번호 변경',
  prepareApprove: '승인 준비', approve: '승인 확정',
  prepareReissue: '재발급 준비', reissue: '재발급 확정',
  confirmApprove: '승인 내용 확인', confirmReissue: '재발급 내용 확인',
  closeTemporary: '임시 비밀번호 닫기',
  revealTemporary: '임시 비밀번호 표시',
  requestRow: '[aria-label="초기화 요청 목록"] .review-list-item',
  temporaryOutput: '.temporary-password-value',
  temporaryPane: '[aria-label="일회용 임시 비밀번호"]'
};
const attempt = process.argv[2];
if (!/^(?:[1-9]|10)$/.test(attempt ?? '')) throw new Error('Explicit F11 attempt required');
const web = process.env.F11_WEB_ORIGIN ?? 'http://127.0.0.1:5174';
if (!['http://127.0.0.1:5173', 'http://127.0.0.1:5174'].includes(web)) throw new Error('Explicit F11 loopback required');
const fixture = f11Preview();
const lastOnly = Number(attempt) > 1;
const approvalPrerequisite = Number(attempt) >= 5;
if (lastOnly && !approvalPrerequisite) {
  Object.assign(fixture.request, {
    status: 'ISSUED', version: 3,
    decidedAt: new Date().toISOString(), issuedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 1800000).toISOString(), allowedActions: ['REISSUE'],
    reviewer: { id: fixture.states.admin.user.id, name: fixture.states.admin.user.name }
  });
}
const results = [];
const observations = [];
const inputDiagnostics = [];
let lastInputField;
const captures = [];
const posts = new Map();
const searches = [];
const mfaCalls = [];
const pending = new Map();
const canceled = new Set();
let browser;
let identity = 'anonymous';
let phase = 'final-ui-mapping';
let hold;
let blocked = 0;
let discardApproval = !lastOnly;
let loginTarget = 'member';
let latestTemporary;
let logout204 = 0;
let anonymousSessions = 0;
let sessionExpiredOnce = false;
let sessionCalls = 0;
const interceptionFaults = [];
const check = value => assert.equal(Boolean(value), true);
const prefix = '/api/admin/password-reset-requests';
const auth = () => fixture.states[identity];
const error = code => ({ error: { code, message: 'F11 synthetic boundary' }, requestId: '66666666-6666-4666-8666-666666666666' });
const count = path => posts.get(path) ?? 0;

async function inspect(fn, ...args) {
  const result = await browser.send('Runtime.evaluate', {
    expression: `(${fn.toString()})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true
  });
  if (result.exceptionDetails) throw new Error('Browser inspection failed');
  return result.result.value;
}
async function wait(fn) {
  for (let index = 0; index < 180; index++) {
    try { if (await fn()) return; } catch (failure) { if (!failure.navigationInProgress) throw failure; }
    await delay(50);
  }
  throw new Error('Browser condition timed out');
}
async function key() {
  await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r' });
  await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter' });
}
async function button(label) {
  phase = 'button-' + label;
  await wait(() => inspect(value => [...document.querySelectorAll('button')]
    .some(node => node.textContent.trim() === value && !node.disabled && node.getClientRects().length), label));
  await inspect(value => [...document.querySelectorAll('button')]
    .find(node => node.textContent.trim() === value && !node.disabled && node.getClientRects().length).focus(), label);
  await key();
}
async function pointerPrepareReissue() {
  phase = 'pointer-reissue-ready';
  await wait(() => inspect(label => [...document.querySelectorAll('button')]
    .some(node => node.textContent.trim() === label && !node.disabled && node.getClientRects().length), ui.prepareReissue));
  const before = await inspect((label, targetName) => {
    const nodes = [...document.querySelectorAll('button')].filter(node => node.textContent.trim() === label);
    const node = nodes[0];
    node.scrollIntoView({ block: 'center' });
    window.__f11ReissuePointer = { trustedClick: false, clicks: 0 };
    document.addEventListener('click', event => {
      if (event.target.closest('button')?.textContent.trim() === label) {
        window.__f11ReissuePointer.clicks++;
        window.__f11ReissuePointer.trustedClick = event.isTrusted;
      }
    }, true);
    const rect = node.getBoundingClientRect();
    return { uniqueButton: nodes.length === 1, enabled: !node.disabled,
      selectedDetail: document.querySelector('.reset-detail .application-fields')?.innerText.includes(targetName) === true,
      x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  }, ui.prepareReissue, fixture.request.target.name);
  check(before.uniqueButton && before.enabled && before.selectedDetail);
  await browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: before.x, y: before.y });
  await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: before.x, y: before.y,
    button: 'left', buttons: 1, clickCount: 1 });
  const focused = await inspect(label => document.activeElement?.textContent.trim() === label, ui.prepareReissue);
  observations.push({ name: 'reissue-pointer-down', uniqueButton: before.uniqueButton,
    enabled: before.enabled, selectedDetail: before.selectedDetail, focused });
  check(focused);
  phase = 'pointer-reissue-click-and-form';
  await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: before.x, y: before.y,
    button: 'left', buttons: 0, clickCount: 1 });
  await wait(() => inspect(() => window.__f11ReissuePointer.trustedClick && window.__f11ReissuePointer.clicks === 1));
  await wait(async () => (await inputState('reason')).reissueForm);
  const after = await inspect(targetName => ({
    trustedClick: window.__f11ReissuePointer.trustedClick,
    singleClick: window.__f11ReissuePointer.clicks === 1,
    selectedDetail: document.querySelector('.reset-detail .application-fields')?.innerText.includes(targetName) === true,
    reissueForm: document.querySelector('.reset-decision h3')?.textContent.trim() === '재발급 전 확인'
  }), fixture.request.target.name);
  observations.push({ name: 'reissue-pointer-result', ...after });
  check(after.trustedClick && after.singleClick && after.selectedDetail && after.reissueForm);
}
async function logoutState() {
  return inspect(() => {
    const nodes = document.querySelectorAll('.navigation-logout');
    const node = nodes[0];
    const content = document.querySelector('#workspace-navigation');
    const sidebar = document.querySelector('.sidebar');
    return { exists: !!node, unique: nodes.length === 1, enabled: !!node && !node.disabled,
      textMatches: node?.textContent.trim() === '로그아웃',
      positiveRect: !!node && node.getClientRects().length > 0,
      menuOpen: sidebar?.getAttribute('data-open') === 'true',
      menuContentDisplayed: !!content && getComputedStyle(content).display !== 'none',
      sessionBusyFromDisabled: node ? node.disabled : null,
      desktopViewport: innerWidth === 1440 && innerHeight === 960 };
  });
}
async function pointerLogout() {
  phase = 'logout-element-and-layout-ready';
  const before = await logoutState();
  observations.push({ name: 'logout-readiness-before-click', ...before });
  check(before.exists && before.unique && before.enabled && before.textMatches
    && before.positiveRect && before.menuContentDisplayed && before.desktopViewport);
  const point = await inspect(() => {
    const node = document.querySelector('.navigation-logout');
    node.scrollIntoView({ block: 'center' });
    window.__f11LogoutPointer = { trustedClick: false, clicks: 0 };
    document.addEventListener('click', event => {
      if (event.target.closest('.navigation-logout')) {
        window.__f11LogoutPointer.clicks++;
        window.__f11LogoutPointer.trustedClick = event.isTrusted;
      }
    }, true);
    const rect = node.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  });
  phase = 'logout-pointer-click';
  await browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
  await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point,
    button: 'left', buttons: 1, clickCount: 1 });
  const focused = await inspect(() => document.activeElement === document.querySelector('.navigation-logout'));
  check(focused);
  await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point,
    button: 'left', buttons: 0, clickCount: 1 });
  const after = await inspect(() => ({ trustedClick: window.__f11LogoutPointer.trustedClick,
    singleClick: window.__f11LogoutPointer.clicks === 1 }));
  observations.push({ name: 'logout-pointer-result', focused, ...after });
  check(after.trustedClick && after.singleClick);
}
async function fill(name, value) {
  check(['reason', 'email', 'password', 'currentPassword', 'newPassword', 'newPasswordConfirmation'].includes(name));
  lastInputField = name;
  phase = 'fill-element-presence-' + name;
  await wait(async () => (await inputState(name)).exists);
  inputDiagnostics.push({ field: name, stage: 'PRESENCE', passed: true });
  phase = 'fill-visible-enabled-' + name;
  await wait(async () => {
    const state = await inputState(name);
    return state.visible && state.enabled;
  });
  inputDiagnostics.push({ field: name, stage: 'VISIBLE_ENABLED', passed: true });
  phase = 'fill-label-' + name;
  const ready = await inputState(name);
  check(ready.labelsOne);
  inputDiagnostics.push({ field: name, stage: 'LABEL', passed: true, ...ready });
  phase = 'fill-focus-select-' + name;
  const selected = await inspect(key => {
    const node = document.querySelector(`[name="${key}"]`);
    node.focus();
    node.select();
    return { focused: document.activeElement === node,
      selectionSupported: typeof node.selectionStart === 'number' && typeof node.selectionEnd === 'number',
      selectionCoversValue: node.selectionStart === 0 && node.selectionEnd === node.value.length };
  }, name);
  const selectionReady = selected.focused && (!selected.selectionSupported || selected.selectionCoversValue);
  inputDiagnostics.push({ field: name, stage: 'FOCUS_SELECT', passed: selectionReady, ...selected });
  check(selectionReady);
  phase = 'fill-cdp-insert-' + name;
  await browser.send('Input.insertText', { text: value });
  const inserted = await inspect((key, expected) => document.querySelector(`[name="${key}"]`)?.value === expected, name, value);
  check(inserted);
  inputDiagnostics.push({ field: name, stage: 'CDP_INSERT', passed: true, valueMatches: inserted });
}
async function inputState(name) {
  return inspect(key => {
    const nodes = document.querySelectorAll(`[name="${key}"]`);
    const node = nodes[0];
    const style = node ? getComputedStyle(node) : null;
    const form = node?.closest('form');
    const heading = form?.querySelector('h3')?.textContent?.trim();
    return { exists: !!node, unique: nodes.length === 1,
      visible: !!node && node.getClientRects().length > 0 && style.display !== 'none'
        && !['hidden', 'collapse'].includes(style.visibility),
      enabled: !!node && !node.disabled, labelsOne: node?.labels?.length === 1,
      textarea: node?.tagName === 'TEXTAREA', focused: !!node && document.activeElement === node,
      decisionForm: !!form?.classList.contains('reset-decision'),
      approvalForm: heading === '승인 전 확인', reissueForm: heading === '재발급 전 확인',
      formBusy: form?.getAttribute('aria-busy') === 'true' };
  }, name);
}
function safeFailure(failure) {
  let kind = 'UNCLASSIFIED';
  let method = null;
  if (failure?.message === 'Browser condition timed out') kind = 'WAIT_TIMEOUT';
  else if (failure?.message === 'Browser inspection failed') kind = 'BROWSER_EVALUATION';
  else if (failure?.name === 'AssertionError') kind = 'BOOLEAN_ASSERTION';
  else {
    const match = /^CDP (command failed|timeout): (Runtime\.evaluate|Input\.insertText|Input\.dispatchKeyEvent|Input\.dispatchMouseEvent|Fetch\.fulfillRequest)$/.exec(failure?.message ?? '');
    if (match) { kind = match[1] === 'timeout' ? 'CDP_TIMEOUT' : 'CDP_COMMAND'; method = match[2]; }
    else if (failure?.name === 'TypeError') kind = 'TYPE_ERROR';
  }
  const functions = ['wait', 'inspect', 'fill', 'button', 'key', 'scenario', 'send']
    .filter(name => new RegExp('\\bat (?:async )?' + name + '\\b').test(failure?.stack ?? ''));
  return { kind, method, functions };
}
async function go(path, as, expected = path) {
  phase = 'navigate-' + path;
  identity = as;
  await browser.send('Page.navigate', { url: web + path });
  await wait(() => inspect(value => location.pathname === value && !!document.querySelector('h1'), expected));
}
async function fulfill(requestId, status, body) {
  await browser.send('Fetch.fulfillRequest', { requestId, responseCode: status,
    responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Cache-Control', value: 'no-store, no-cache' }],
    ...(status === 204 ? {} : { body: Buffer.from(JSON.stringify(body)).toString('base64') }) });
}
function checkFields(request, expected) {
  const body = JSON.parse(request.postData ?? '{}');
  check(JSON.stringify(Object.keys(body).sort()) === JSON.stringify(Object.keys(expected).sort()));
  check(Object.entries(expected).every(([key, value]) => body[key] === value));
  check(Object.entries(request.headers).some(([key, value]) => key.toLowerCase() === 'x-csrf-token' && value === auth().csrfToken));
}
async function response(request) {
  const path = new URL(request.url).pathname;
  const post = request.method === 'POST';
  if (post) posts.set(path, count(path) + 1);
  if (path.startsWith('/api/auth/mfa/')) {
    mfaCalls.push(identity);
    check(identity !== 'limited');
    if (path.endsWith('/status')) return [200, { factorState: auth().mfa.factorState, enrollmentRequired: false, recoveryExpiresAt: null }];
    if (path.endsWith('/security')) return [200, { factorState: 'ACTIVE', recoveryCodesRemaining: 10,
      freshUntil: auth().mfa.freshUntil, freshnessPolicy: auth().mfa.freshnessPolicy }];
    throw new Error('Unexpected MFA action');
  }
  if (path === '/api/auth/session' || path === '/api/auth/me') {
    if (path === '/api/auth/session') sessionCalls++;
    if (path === '/api/auth/session' && identity === 'anonymous') anonymousSessions++;
    return [200, auth()];
  }
  if (path === '/api/auth/password-reset-requests') {
    checkFields(request, { email: 'f11-unknown@space-hub.invalid' });
    return [202, { accepted: true }];
  }
  if (path === '/api/auth/password/change') {
    const body = JSON.parse(request.postData ?? '{}');
    checkFields(request, { currentPassword: body.currentPassword, newPassword: fixture.newPassword, newPasswordConfirmation: fixture.newPassword });
    if (sessionExpiredOnce) {
      sessionExpiredOnce = false;
      identity = 'anonymous';
      return [401, error('SESSION_INVALID')];
    }
    const expected = identity === 'limited' ? fixture.initialTemporary : fixture.originalPassword;
    if (body.currentPassword !== expected) return [401, error('INVALID_CREDENTIALS')];
    identity = 'anonymous';
    return [200, { changed: true, nextAction: 'LOGIN' }];
  }
  if (path === '/api/auth/login') {
    checkFields(request, { email: fixture.states[loginTarget].user.email, password: fixture.newPassword });
    identity = loginTarget;
    return [200, auth()];
  }
  if (path === '/api/auth/logout') { identity = 'anonymous'; return [204, null]; }
  if (path === '/api/membership/application') return [200, { memberStatus: 'ACTIVE', current: null, canResubmit: false }];
  if (path === '/api/membership/application/history') return [200, { items: [], nextCursor: null }];
  if (path === prefix + '/search') {
    const body = JSON.parse(request.postData ?? '{}');
    check(post && ['PENDING', 'ISSUED'].includes(body.status));
    checkFields(request, { status: body.status, limit: 20 });
    searches.push(body.status);
    return [200, { items: body.status === fixture.request.status ? [fixture.request] : [], nextCursor: null }];
  }
  if (path === prefix + '/' + fixture.request.id) return [200, { request: fixture.request }];
  if (path === prefix + '/' + fixture.request.id + '/history') return [200, { items: [], nextCursor: null }];
  if (path === prefix + '/' + fixture.request.id + '/approve' || path.endsWith('/reissue') && path.startsWith(prefix)) {
    const body = JSON.parse(request.postData ?? '{}');
    check(body.expectedVersion === fixture.request.version && body.identityConfirmed === true
      && typeof body.reason === 'string' && body.reason.trim() && /^[0-9a-f-]{36}$/i.test(body.operationId));
    checkFields(request, { expectedVersion: fixture.request.version, reason: body.reason,
      identityConfirmed: true, operationId: body.operationId });
    latestTemporary = fixture.temporary();
    Object.assign(fixture.request, { status: 'ISSUED', version: fixture.request.version + 1,
      decidedAt: new Date().toISOString(), issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 1800000).toISOString(), allowedActions: ['REISSUE'],
      reviewer: { id: fixture.states.admin.user.id, name: fixture.states.admin.user.name }, reason: body.reason });
    if (discardApproval) { discardApproval = false; return [503, error('SERVICE_NOT_READY')]; }
    return [200, { request: fixture.request, temporaryPassword: latestTemporary }];
  }
  throw new Error('Unexpected F11 API');
}
async function scenario(name, work) {
  phase = name;
  await work();
  results.push({ name, result: 'PASS' });
}
async function layout() {
  for (const width of [360, 1440]) {
    await browser.send('Emulation.setDeviceMetricsOverride', { width, height: 960, deviceScaleFactor: 1, mobile: false });
    check(await inspect(() => document.documentElement.scrollWidth <= innerWidth));
  }
}
async function issuedFilter() {
  phase = 'wait-initial-pending-search-complete';
  await wait(() => searches.includes('PENDING'));
  await wait(() => inspect(() => {
    const select = document.querySelector('select[name=status]');
    return select && !select.disabled && select.value === 'PENDING'
      && document.querySelector('.reset-list')?.innerText.includes('해당 상태의 요청이 없습니다.');
  }));
  const before = await inspect(() => {
    const select = document.querySelector('select[name=status]');
    const expected = ['PENDING', 'ISSUED', 'EXPIRED', 'REJECTED', 'COMPLETED', 'CANCELLED'];
    window.__f11SelectObservation = { changes: 0, trusted: false };
    select.addEventListener('change', event => {
      window.__f11SelectObservation.changes++;
      window.__f11SelectObservation.trusted = event.isTrusted;
    });
    select.scrollIntoView({ block: 'center' });
    const rect = select.getBoundingClientRect();
    return {
      optionsMatch: [...select.options].every((option, index) => option.value === expected[index])
        && select.options.length === expected.length,
      selectedIndex: select.selectedIndex,
      issuedIndex: [...select.options].findIndex(option => option.value === 'ISSUED'),
      x: rect.x + rect.width / 2, y: rect.y + rect.height / 2
    };
  });
  check(before.optionsMatch && before.selectedIndex === 0 && before.issuedIndex === 1);
  observations.push({ name: 'filter-before-native-selection', initialSearchComplete: true,
    optionsMatch: before.optionsMatch, selectedIndex: before.selectedIndex, issuedIndex: before.issuedIndex });
  phase = 'native-select-open-and-issued-option';
  await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: before.x, y: before.y,
    button: 'left', buttons: 1, clickCount: 1 });
  await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: before.x, y: before.y,
    button: 'left', buttons: 0, clickCount: 1 });
  check(await inspect(() => document.activeElement === document.querySelector('select[name=status]')));
  await browser.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 });
  await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 });
  await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13,
    text: '\r', unmodifiedText: '\r' });
  await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  phase = 'wait-native-change-and-issued-search-complete';
  await wait(() => searches.includes('ISSUED'));
  await wait(() => inspect(selector => document.querySelector('select[name=status]').value === 'ISSUED'
    && !!document.querySelector(selector) && !document.querySelector(selector).disabled, ui.requestRow));
  const after = await inspect(() => ({
    selectedIndex: document.querySelector('select[name=status]').selectedIndex,
    changes: window.__f11SelectObservation.changes,
    trusted: window.__f11SelectObservation.trusted
  }));
  check(after.selectedIndex === 1 && after.changes === 1 && after.trusted);
  observations.push({ name: 'filter-after-native-selection', ...after, issuedSearchObserved: true });
}
async function identityConfirm() {
  phase = 'confirm-identity-checkbox';
  await inspect(() => document.querySelector('input[name=identityConfirmed]').focus());
  await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', text: ' ' });
  await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space' });
  check(await inspect(() => document.querySelector('input[name=identityConfirmed]').checked));
}
async function capture(name, width) {
  phase = 'capture-' + name;
  check(['forgot-password-360', 'required-change-1440'].includes(name));
  await browser.send('Emulation.setDeviceMetricsOverride', { width, height: 960, deviceScaleFactor: 1, mobile: false });
  await inspect(email => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) if (email && node.textContent.includes(email)) node.parentElement.style.visibility = 'hidden';
    document.activeElement?.blur();
    window.scrollTo(0, 0);
  }, auth().user?.email ?? '');
  check(await inspect((secrets, pane) => !document.querySelector(pane)
    && !document.querySelector('.mfa-secret,.mfa-qr,.recovery-code-list')
    && ![...document.querySelectorAll('input')].some(node => node.value)
    && secrets.every(value => !document.body.innerText.includes(value)), fixture.privateValues, ui.temporaryPane));
  const { cssContentSize } = await browser.send('Page.getLayoutMetrics');
  const shot = await browser.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true,
    clip: { x: 0, y: 0, width, height: Math.min(cssContentSize.height, 2200), scale: 1 } });
  writeFileSync(new URL('../artifacts/F11/' + name + '.png', import.meta.url), Buffer.from(shot.data, 'base64'));
  captures.push({ file: name + '.png', syntheticApi: true, passwordFieldsEmpty: true, signedInEmailHidden: true });
}

try {
  mkdirSync(new URL('../artifacts/F11/', import.meta.url), { recursive: true, mode: 0o700 });
  browser = await createBrowser(mkdtempSync(join(new URL('../artifacts/F11/', import.meta.url).pathname, 'chrome-')));
  await browser.attach();
  await browser.send('Page.enable');
  await browser.send('Runtime.enable');
  await browser.send('Network.enable');
  if (lastOnly && Number(attempt) >= 8) {
    await browser.send('Emulation.setDeviceMetricsOverride', {
      width: 1440, height: 960, deviceScaleFactor: 1, mobile: false
    });
  }
  browser.listeners.set('Network.loadingFailed', event => { if (event.canceled) canceled.add(event.requestId); });
  browser.listeners.set('Network.responseReceived', ({ response: value }) => {
    if (new URL(value.url).pathname === '/api/auth/logout' && value.status === 204) logout204++;
  });
  browser.listeners.set('Fetch.requestPaused', async event => {
    const url = new URL(event.request.url);
    if (url.origin !== web) {
      blocked++;
      await browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' });
      return;
    }
    if (!url.pathname.startsWith('/api')) {
      if (!['GET', 'HEAD'].includes(event.request.method)) {
        blocked++;
        await browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' });
      } else await browser.send('Fetch.continueRequest', { requestId: event.requestId });
      return;
    }
    let result;
    try { result = await response(event.request); }
    catch (failure) {
      interceptionFaults.push({ category: 'REQUEST_OR_RESPONSE_DTO', phase });
      await browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' });
      throw failure;
    }
    if (hold === url.pathname) {
      pending.set('held', { requestId: event.requestId, networkId: event.networkId, result });
      hold = undefined;
      return;
    }
    await fulfill(event.requestId, ...result);
  });
  await browser.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });

  if (!lastOnly) {
  await scenario('public-and-current-password-error-do-not-create-login', async () => {
    await go('/forgot-password', 'anonymous');
    await wait(() => inspect(() => !!document.querySelector('input[name=email]') && !document.querySelector('input[name=email]').disabled));
    await layout();
    await capture('forgot-password-360', 360);
    await fill('email', 'f11-unknown@space-hub.invalid');
    await button(ui.publicSubmit);
    await wait(() => inspect(() => document.body.innerText.includes('비밀번호 초기화 요청을 접수했습니다')));
    check(count('/api/auth/password-reset-requests') === 1);
    await go('/account/password', 'member');
    await wait(() => inspect(() => !!document.querySelector('input[name=currentPassword]') && !document.querySelector('input[name=currentPassword]').disabled));
    await layout();
    await fill('currentPassword', 'wrong synthetic password');
    await fill('newPassword', fixture.newPassword);
    await fill('newPasswordConfirmation', fixture.newPassword);
    const sessionBeforeWrong = sessionCalls;
    await button(ui.changeSubmit);
    await wait(() => inspect(() => document.body.innerText.includes('현재 비밀번호가 올바르지 않습니다.')
      && document.querySelector('button[type=submit]')?.disabled === false));
    check(await inspect(() => location.pathname === '/account/password' && !!document.querySelector('.current-user')));
    check(sessionCalls === sessionBeforeWrong);
    sessionExpiredOnce = true;
    await fill('currentPassword', fixture.originalPassword);
    await fill('newPassword', fixture.newPassword);
    await fill('newPasswordConfirmation', fixture.newPassword);
    await button(ui.changeSubmit);
    await wait(() => inspect(() => !document.querySelector('.current-user') && !document.querySelector('form[aria-label="비밀번호 변경"]')));
    check(sessionCalls > sessionBeforeWrong);
    await go('/account/password', 'member');
    await fill('currentPassword', fixture.originalPassword);
    await fill('newPassword', fixture.newPassword);
    await fill('newPasswordConfirmation', fixture.newPassword);
    await button(ui.changeSubmit);
    await wait(() => inspect(() => location.pathname === '/login' && !document.querySelector('button[type=submit]')?.disabled));
  });

  await scenario('temporary-mode-precedes-mfa-and-change-requires-new-login', async () => {
    const before = mfaCalls.length;
    await go('/security/mfa', 'limited', '/password-change-required');
    await wait(() => inspect(() => !!document.querySelector('input[name=currentPassword]')));
    check(mfaCalls.length === before);
    await layout();
    await capture('required-change-1440', 1440);
    check(await inspect(() => !document.querySelector('a[href="/admin/password-reset-requests"]')));
    await fill('currentPassword', fixture.initialTemporary);
    await fill('newPassword', fixture.newPassword);
    await fill('newPasswordConfirmation', fixture.newPassword);
    await button(ui.changeSubmit);
    await wait(() => inspect(() => location.pathname === '/login' && !document.querySelector('button[type=submit]')?.disabled));
    loginTarget = 'afterReset';
    await fill('email', fixture.states.afterReset.user.email);
    await fill('password', fixture.newPassword);
    await button('로그인');
    await wait(() => inspect(() => location.pathname === '/security/mfa' && !!document.querySelector('input[name=code]')));
    observations.push({ name: 'limited-no-mfa-then-new-normal-login-mfa-required', result: 'PASS' });
  });

  await scenario('commit-response-error-is-not-replayed-and-reissue-secret-clears', async () => {
    await go('/admin/password-reset-requests', 'admin');
    await wait(() => inspect(selector => !!document.querySelector(selector), ui.requestRow));
    await inspect(selector => document.querySelector(selector).focus(), ui.requestRow);
    await key();
    await layout();
    await button(ui.prepareApprove);
    await fill('reason', '합성 신원 확인 사유');
    await identityConfirm();
    await button(ui.confirmApprove);
    await button(ui.approve);
    await wait(() => inspect(() => document.body.innerText.includes('처리 결과를 먼저 확인하세요')));
    check(count(prefix + '/' + fixture.request.id + '/approve') === 1);
    check(await inspect(selector => !document.querySelector(selector), ui.temporaryPane));
    check(await inspect(() => ![...document.querySelectorAll('button')].some(node => node.textContent.trim() === '재발급 준비')));
    await button('최신 상태 확인');
    await button(ui.prepareReissue);
    await fill('reason', '합성 재발급 신원 확인 사유');
    await identityConfirm();
    await button(ui.confirmReissue);
    await button(ui.reissue);
    await wait(() => inspect(selector => !!document.querySelector(selector), ui.temporaryPane));
    check(await inspect((selector, secret) => !document.querySelector(selector)
      && !document.body.innerText.includes(secret), ui.temporaryOutput, latestTemporary));
    await button(ui.revealTemporary);
    check(await inspect((selector, secret) => {
      const node = document.querySelector(selector);
      return node?.value === secret || node?.textContent === secret;
    }, ui.temporaryOutput, latestTemporary));
    await button(ui.closeTemporary);
    check(await inspect((selector, secret) => !document.querySelector(selector)
      && !document.body.innerText.includes(secret), ui.temporaryOutput, latestTemporary));
    await go('/admin/password-reset-requests', 'admin');
    check(await inspect(selector => !document.querySelector(selector) && localStorage.length === 0 && sessionStorage.length === 0, ui.temporaryOutput));
    observations.push({ name: 'synthetic-commit-error-approve-once-reissue-explicit-secret-memory-only', result: 'PASS' });
  });

  }

  await scenario('late-reissue-canceled-after-logout-and-other-account', async () => {
    if (lastOnly) {
      await go('/admin/password-reset-requests', 'admin');
      if (Number(attempt) >= 8) {
        const viewportReady = await inspect(() => innerWidth === 1440 && innerHeight === 960);
        check(viewportReady);
        observations.push({ name: 'isolated-last-checkpoint-viewport', width: 1440, height: 960, applied: viewportReady });
      }
      await wait(() => inspect(() => document.querySelector('select[name=status]')?.disabled === false));
    }
    if (!approvalPrerequisite) await issuedFilter();
    else {
      phase = 'wait-pending-approval-prerequisite';
      await wait(() => searches.includes('PENDING'));
      await wait(() => inspect(selector => document.querySelector('select[name=status]')?.value === 'PENDING'
        && !!document.querySelector(selector) && !document.querySelector(selector).disabled, ui.requestRow));
    }
    await wait(() => inspect(selector => !!document.querySelector(selector), ui.requestRow));
    await inspect(selector => document.querySelector(selector).focus(), ui.requestRow);
    await key();
    if (approvalPrerequisite) {
      await button(ui.prepareApprove);
      await fill('reason', '합성 지연 경계 준비 승인 사유');
      await identityConfirm();
      await button(ui.confirmApprove);
      await button(ui.approve);
      phase = 'wait-issued-detail-and-close-unrevealed-secret';
      await wait(() => inspect(selector => !!document.querySelector(selector), ui.temporaryPane));
      check(await inspect((selector, secret) => !document.querySelector(selector)
        && !document.body.innerText.includes(secret), ui.temporaryOutput, latestTemporary));
      await button(ui.closeTemporary);
      check(await inspect((pane, secret) => !document.querySelector(pane)
        && !document.body.innerText.includes(secret), ui.temporaryPane, latestTemporary));
      check(fixture.request.status === 'ISSUED' && count(prefix + '/' + fixture.request.id + '/approve') === 1);
      observations.push({ name: 'issued-detail-prerequisite-via-approval', approvalPostCount: 1,
        initialSecretNeverRevealed: true, initialSecretClosed: true, nativeFilterUsed: false });
    }
    if (Number(attempt) >= 7) await pointerPrepareReissue();
    else await button(ui.prepareReissue);
    await fill('reason', '합성 늦은 응답 경계 사유');
    await identityConfirm();
    await button(ui.confirmReissue);
    hold = prefix + '/' + fixture.request.id + '/reissue';
    await button(ui.reissue);
    await wait(() => pending.has('held'));
    const held = pending.get('held');
    check(!!held.networkId);
    const before = logout204;
    const anonymousBefore = anonymousSessions;
    if (Number(attempt) >= 8) await pointerLogout();
    else await button('로그아웃');
    phase = 'logout-http204-and-anonymous-ready';
    await wait(() => logout204 === before + 1 && anonymousSessions > anonymousBefore);
    if (Number(attempt) >= 8) {
      await wait(() => inspect(() => !document.querySelector('.current-user')
        && !!document.querySelector('a[href="/login"]')));
      observations.push({ name: 'logout-http-and-anonymous-ui-ready', logout204: true, anonymousSession: true, anonymousUi: true });
    }
    phase = 'wait-held-reissue-actual-cancel';
    await wait(() => canceled.has(held.networkId));
    observations.push({ name: 'held-reissue-actual-cancel', canceled: true });
    await go('/login', 'anonymous');
    loginTarget = 'member';
    await fill('email', fixture.states.member.user.email);
    await fill('password', fixture.newPassword);
    await button('로그인');
    await wait(() => inspect(name => location.pathname !== '/login'
      && document.querySelector('.current-user')?.innerText.includes(name), fixture.states.member.user.name));
    phase = 'late-reissue-disposition';
    let disposition;
    try { await fulfill(held.requestId, ...held.result); disposition = 'ACCEPTED_AFTER_OBSERVED_CANCEL'; }
    catch (failure) {
      check(failure.message === 'CDP command failed: Fetch.fulfillRequest');
      disposition = 'REJECTED_AFTER_OBSERVED_CANCEL';
    }
    pending.delete('held');
    check(await inspect((secrets, pane) => !document.querySelector(pane)
      && secrets.every(value => !document.body.innerText.includes(value)
        && ![...document.querySelectorAll('input')].some(node => node.value === value))
      && localStorage.length === 0 && sessionStorage.length === 0, fixture.privateValues, ui.temporaryPane));
    check(identity === 'member' && count(prefix + '/' + fixture.request.id + '/reissue') === 1);
    observations.push({ name: 'late-secret-account-generation', actualCancel: true, disposition, previousSecretVisible: false,
      logout204Observed: true, anonymousReadyObserved: true, differentAccountLoggedIn: true, reissuePostCount: 1, storageEmpty: true });
  });
  check(!blocked && !browser.interceptionError);
} catch (failure) {
  observations.push({ name: 'safe-failure-classification', ...safeFailure(failure) });
  if (browser && lastInputField) {
    try { observations.push({ name: 'target-input-at-failure', field: lastInputField, ...await inputState(lastInputField) }); }
    catch (diagnosticFailure) { observations.push({ name: 'target-input-diagnostic-failed', ...safeFailure(diagnosticFailure) }); }
  }
  if (browser) {
    if (Number(attempt) >= 8) {
      try { observations.push({ name: 'logout-state-at-failure', ...await logoutState() }); } catch {}
    }
    try {
      observations.push({ name: 'safe-ui-readiness-at-failure', ...await inspect(() => ({
        filterIssued: document.querySelector('select[name=status]')?.value === 'ISSUED',
        filterEnabled: document.querySelector('select[name=status]')?.disabled === false,
        hasRequestRow: !!document.querySelector('[aria-label="초기화 요청 목록"] .review-list-item'),
        hasCurrentUser: !!document.querySelector('.current-user'),
        hasLoginForm: !!document.querySelector('input[name=password]'),
        selectedIndex: document.querySelector('select[name=status]')?.selectedIndex ?? null,
        filterFocused: document.activeElement === document.querySelector('select[name=status]'),
        changeCount: window.__f11SelectObservation?.changes ?? null,
        trustedChange: window.__f11SelectObservation?.trusted ?? false,
        reissueTrustedClick: window.__f11ReissuePointer?.trustedClick ?? false,
        reissueSingleClick: window.__f11ReissuePointer?.clicks === 1,
        selectedDetail: !!document.querySelector('.reset-detail .application-fields'),
        reissueForm: document.querySelector('.reset-decision h3')?.textContent.trim() === '재발급 전 확인'
      })) });
    } catch {}
  }
  process.exitCode = 1;
  results.push({ name: phase, result: 'FAIL', category: 'BROWSER_OR_FIXTURE', values: 'hidden' });
} finally {
  if (browser) await browser.close();
  mkdirSync(new URL('../reports/F11/', import.meta.url), { recursive: true });
  const report = { feature: 'F11', scope: 'native-browser-synthetic-api', attempt: Number(attempt), retry: 0,
    timestamp: new Date().toISOString(), lastCheckpointOnly: lastOnly, results, observations, inputDiagnostics, realDatabase: false, realApiWrites: 0,
    rawSecretsInArtifacts: false, captures, searchStatuses: searches, blockedRequests: blocked, interceptionFaults };
  const serialized = JSON.stringify(report, null, 2) + '\n';
  check(fixture.privateValues.every(value => !serialized.includes(value)));
  writeFileSync(new URL(`../reports/F11/browser-${attempt}.json`, import.meta.url), serialized);
  console.log(serialized);
}
