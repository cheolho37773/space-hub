import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './lib/cdp.mjs';
import { f11Preview } from '../fixtures/f11-preview.mjs';

const attempt = process.argv[2];
if (!/^[123]$/.test(attempt ?? '')) throw new Error('Explicit filter attempt required');
const web = process.env.F11_WEB_ORIGIN ?? 'http://127.0.0.1:5174';
if (!['http://127.0.0.1:5173', 'http://127.0.0.1:5174'].includes(web)) throw new Error('Loopback required');
const fixture = f11Preview();
const check = value => assert.equal(Boolean(value), true);
const results = [];
const measurements = [];
const captures = [];
let browser;
let phase = 'isolated-filter-browser';
let searches = 0;
let blocked = 0;
let fault = false;

async function inspect(fn, ...args) {
  const result = await browser.send('Runtime.evaluate', {
    expression: `(${fn.toString()})(...${JSON.stringify(args)})`, returnByValue: true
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
async function fulfill(id, value) {
  await browser.send('Fetch.fulfillRequest', {
    requestId: id, responseCode: 200,
    responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Cache-Control', value: 'no-store' }],
    body: Buffer.from(JSON.stringify(value)).toString('base64')
  });
}
async function measure(width) {
  await browser.send('Emulation.setDeviceMetricsOverride', { width, height: 960, deviceScaleFactor: 1, mobile: false });
  return inspect(expectedWidth => {
    const toolbar = document.querySelector('.membership-toolbar.review-actions');
    const select = toolbar.querySelector('select[name=status]');
    const button = toolbar.querySelector('button');
    const s = select.getBoundingClientRect();
    const b = button.getBoundingClientRect();
    const style = getComputedStyle(select);
    return { width: innerWidth, requestedWidth: expectedWidth, overflow: document.documentElement.scrollWidth > innerWidth,
      selectHeight: s.height, radius: style.borderTopLeftRadius,
      borderWidth: style.borderTopWidth, borderStyle: style.borderTopStyle, borderColor: style.borderTopColor,
      toolbarFlex: getComputedStyle(toolbar).display === 'flex',
      bottomsDifference: Math.abs(s.bottom - b.bottom), horizontal: b.left >= s.right,
      selectInBounds: s.left >= 0 && s.right <= innerWidth,
      buttonInBounds: b.left >= 0 && b.right <= innerWidth,
      selectLabelOne: select.labels.length === 1,
      filterPending: select.value === 'PENDING', enabled: !select.disabled && !button.disabled };
  }, width);
}
async function capture(width) {
  phase = 'capture-filter-' + width;
  await inspect(email => {
    document.activeElement?.blur();
    window.scrollTo(0, 0);
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) if (node.textContent.includes(email)) node.parentElement.style.visibility = 'hidden';
  }, fixture.states.admin.user.email);
  check(await inspect(secrets => !document.querySelector('.temporary-password,.temporary-password-value,.mfa-secret,.mfa-qr,.recovery-code-list')
    && ![...document.querySelectorAll('input,textarea')].some(node => node.value)
    && secrets.every(value => !document.body.innerText.includes(value)), fixture.privateValues));
  const shot = await browser.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const name = `filter-${width}.png`;
  writeFileSync(new URL('../artifacts/F11/' + name, import.meta.url), Buffer.from(shot.data, 'base64'), { mode: 0o600 });
  captures.push({ file: name, syntheticEmptyData: true, emailHidden: true, secretFieldsAbsent: true });
}

try {
  mkdirSync(new URL('../artifacts/F11/', import.meta.url), { recursive: true, mode: 0o700 });
  browser = await createBrowser(mkdtempSync(join(new URL('../artifacts/F11/', import.meta.url).pathname, 'filter-chrome-')));
  await browser.attach();
  await browser.send('Page.enable');
  await browser.send('Runtime.enable');
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
  browser.listeners.set('Fetch.requestPaused', async event => {
    const url = new URL(event.request.url);
    if (url.origin !== web || (!url.pathname.startsWith('/api/') && !['GET', 'HEAD'].includes(event.request.method))) {
      blocked++;
      await browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' });
      return;
    }
    if (!url.pathname.startsWith('/api/')) {
      await browser.send('Fetch.continueRequest', { requestId: event.requestId });
      return;
    }
    try {
      if (url.pathname === '/api/auth/session' && event.request.method === 'GET') await fulfill(event.requestId, fixture.states.admin);
      else if (url.pathname === '/api/auth/mfa/status') await fulfill(event.requestId, {
        factorState: 'ACTIVE', enrollmentRequired: false, recoveryExpiresAt: null
      });
      else if (url.pathname === '/api/auth/mfa/security') await fulfill(event.requestId, {
        factorState: 'ACTIVE', recoveryCodesRemaining: 10, freshUntil: fixture.states.admin.mfa.freshUntil,
        freshnessPolicy: 'DEV_SESSION'
      });
      else if (url.pathname === '/api/admin/password-reset-requests/search' && event.request.method === 'POST') {
        const body = JSON.parse(event.request.postData ?? '{}');
        check(Object.keys(body).length === 2 && body.status === 'PENDING' && body.limit === 20);
        check(Object.entries(event.request.headers).some(([name, value]) => name.toLowerCase() === 'x-csrf-token'
          && value === fixture.states.admin.csrfToken));
        searches++;
        await fulfill(event.requestId, { items: [], nextCursor: null });
      } else throw new Error('SAFE_UNREGISTERED_API');
    } catch {
      fault = true;
      await browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' });
    }
  });
  await browser.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
  phase = 'initial-empty-filter-ready';
  await browser.send('Page.navigate', { url: web + '/admin/password-reset-requests' });
  await wait(() => inspect(() => location.pathname === '/admin/password-reset-requests'
    && document.querySelector('.reset-list')?.innerText.includes('해당 상태의 요청이 없습니다.')
    && document.querySelector('select[name=status]')?.disabled === false));
  check(searches === 1);
  phase = 'desktop-filter-style-and-alignment';
  const desktop = await measure(1440);
  measurements.push(desktop);
  check(desktop.width === 1440 && !desktop.overflow && desktop.toolbarFlex && desktop.enabled && desktop.selectLabelOne);
  check(Math.abs(desktop.selectHeight - 44) <= 1 && desktop.radius === '8px'
    && desktop.borderWidth === '1px' && desktop.borderStyle === 'solid' && desktop.borderColor === 'rgb(138, 145, 162)');
  check(desktop.horizontal && desktop.bottomsDifference <= 1);
  await capture(1440);
  phase = 'refresh-original-pending-request';
  const point = await inspect(() => {
    const button = document.querySelector('.membership-toolbar button');
    const rect = button.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  });
  await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1 });
  await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', buttons: 0, clickCount: 1 });
  await wait(() => searches === 2);
  await wait(() => inspect(() => document.querySelector('select[name=status]')?.disabled === false
    && document.querySelector('.reset-list')?.innerText.includes('해당 상태의 요청이 없습니다.')));
  phase = 'mobile-filter-layout';
  const mobile = await measure(360);
  measurements.push(mobile);
  check(mobile.width === 360 && !mobile.overflow && mobile.selectInBounds && mobile.buttonInBounds && mobile.filterPending && mobile.enabled);
  await capture(360);
  check(searches === 2 && !blocked && !fault && !browser.interceptionError);
  results.push({ name: 'filter-style-alignment-mobile-and-refresh', result: 'PASS' });
} catch (failure) {
  process.exitCode = 1;
  const category = failure?.message === 'SAFE_WAIT_TIMEOUT' ? 'WAIT_TIMEOUT'
    : failure?.message === 'SAFE_EVALUATION' ? 'BROWSER_EVALUATION'
      : failure?.name === 'AssertionError' ? 'BOOLEAN_ASSERTION' : 'BROWSER_OR_ENVIRONMENT';
  results.push({ name: phase, result: 'FAIL', category });
} finally {
  if (browser) await browser.close();
  mkdirSync(new URL('../reports/F11/', import.meta.url), { recursive: true });
  const report = { scope: 'F11-UI-FILTER', attempt: Number(attempt), retry: 0, timestamp: new Date().toISOString(),
    results, measurements, captures, syntheticSearchPosts: searches, realApiWrites: 0, realDatabase: false,
    nativeSelectKeyboardVerified: false, blockedRequests: blocked, syntheticApiFault: fault };
  const text = JSON.stringify(report, null, 2) + '\n';
  check(fixture.privateValues.every(value => !text.includes(value)));
  writeFileSync(new URL(`../reports/F11/filter-${attempt}.json`, import.meta.url), text);
  console.log(text);
}
