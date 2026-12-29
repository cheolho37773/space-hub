import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './lib/cdp.mjs';
import { createMemberAdminFixture, createMemberAdminBrowser } from '../../backend/scripts/f09-qa-fixture.mjs';

const scope = process.argv[2];
const attempt = process.argv[3];
if (!['real', 'edges'].includes(scope) || !/^[123]$/.test(attempt ?? '')) throw new Error('Scope/attempt required');
const web = 'http://127.0.0.1:5174';
const adminPath = '/admin/members';
const apiPath = '/api/admin/members';
const results = [];
const observations = {};
const browsers = [];
const contexts = [];
const secrets = [];
let fixture;
let step = 'setup';
let phase = 'setup';
let unsafeConsole = false;
let external = false;
let searchTransportSafe = true;
let expectedReason = '';
const dir = new URL('../artifacts/F09/', import.meta.url);
mkdirSync(dir, { recursive: true, mode: 0o700 });
const check = value => assert.equal(Boolean(value), true);
async function context() {
  const browser = await createBrowser(mkdtempSync(join(dir.pathname, 'chrome-')));
  browsers.push(browser);
  await browser.attach();
  const { send, listeners } = browser;
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  const posts = [];
  const requestMethods = new Map();
  const responses = [];
  const canceled = new Set();
  listeners.set('Network.requestWillBeSent', ({ requestId, request }) => {
    requestMethods.set(requestId, request.method);
    const url = new URL(request.url);
    if (['http:', 'https:'].includes(url.protocol) && url.hostname !== '127.0.0.1') external = true;
    if (request.method === 'POST') posts.push(url.pathname);
    if (url.pathname === apiPath + '/search') {
      try {
        const payload = JSON.parse(request.postData ?? '{}');
        searchTransportSafe &&= request.method === 'POST' && !url.search
          && Object.keys(payload).every(key => ['q', 'status', 'role', 'limit', 'cursor'].includes(key));
      } catch { searchTransportSafe = false; }
    }
  });
  listeners.set('Network.loadingFailed', event => { if (event.canceled) canceled.add(event.requestId); });
  listeners.set('Network.responseReceived', ({ requestId, response }) => {
    const path = new URL(response.url).pathname;
    if (path.startsWith('/api/')) responses.push({
      kind: path.startsWith(apiPath) ? 'admin-review' : path.startsWith('/api/membership/') ? 'self-review' : 'auth',
      route: path === '/api/auth/logout' ? 'auth-logout' : path === '/api/auth/session' ? 'auth-session'
        : path === '/api/auth/login' ? 'auth-login' : 'other',
      method: ['GET', 'POST'].includes(requestMethods.get(requestId)) ? requestMethods.get(requestId) : 'other',
      status: response.status
    });
  });
  listeners.set('Runtime.consoleAPICalled', ({ args }) => {
    if (args.some(arg => typeof arg.value === 'string' && (secrets.some(value => arg.value.includes(value))
      || /csrfToken|sh_session_/.test(arg.value)))) unsafeConsole = true;
  });
  async function inspect(fn, ...args) {
    const result = await send('Runtime.evaluate', {
      expression: `(${fn.toString()})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true
    });
    if (result.exceptionDetails) throw new Error('Browser inspection failed');
    return result.result.value;
  }
  async function wait(fn) {
    for (let index = 0; index < 180; index++) {
      try { if (await fn()) return; } catch (error) { if (!error.navigationInProgress) throw error; }
      await delay(50);
    }
    throw new Error('Browser condition timed out');
  }
  const has = text => inspect(value => document.body.innerText.includes(value), text);
  async function navigate(path, expectedPath = path) {
    step = 'navigate-' + path + '-expect-' + expectedPath;
    await send('Page.navigate', { url: web + path });
    await wait(() => inspect(value => location.pathname === value && !!document.querySelector('h1'), expectedPath));
  }
  async function key(key, code = key, text) {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, ...(text ? { text } : {}) });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code });
  }
  async function fill(name, value) {
    step = 'input-' + name;
    await wait(() => inspect(value => {
      const input = document.querySelector(`[name="${value}"]`);
      return input && !input.disabled;
    }, name));
    check(await inspect(value => {
      const input = document.querySelector(`[name="${value}"]`);
      input.focus();
      input.select();
      return input.labels?.length === 1;
    }, name));
    await send('Input.insertText', { text: value });
  }
  async function button(text, keyboard = false) {
    step = 'button-' + text;
    await wait(() => inspect(value => [...document.querySelectorAll('button')].some(item => item.textContent === value && !item.disabled), text));
    check(await inspect((value, focus) => {
      const button = [...document.querySelectorAll('button')].find(item => item.textContent === value && !item.disabled);
      if (focus) button.focus();
      else button.click();
      return !!button;
    }, text, keyboard));
    if (keyboard) await key('Enter', 'Enter', '\r');
  }
  async function login(user) {
    secrets.push(user.email, user.password);
    await navigate('/login');
    await wait(() => inspect(() => !!document.querySelector('input[name=email]')
      && !document.querySelector('input[name=email]').disabled
      && !!document.querySelector('button[type=submit]') && !document.querySelector('button[type=submit]').disabled));
    await fill('email', user.email);
    await key('Tab');
    check(await inspect(() => document.activeElement.name === 'password'));
    await send('Input.insertText', { text: user.password });
    await key('Enter', 'Enter', '\r');
    await wait(() => inspect(() => location.pathname !== '/login' && !!document.querySelector('.current-user')));
  }
  async function layout() {
    for (const width of [360, 1440]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false });
      check(await inspect(() => document.documentElement.scrollWidth <= innerWidth
        && [...document.querySelectorAll('input,textarea,select')].every(input => input.labels?.length === 1)));
    }
  }
  const result = {
    ...browser, inspect, wait, has, navigate, key, fill, button, login, layout, posts, canceled, responses,
    get interceptionError() { return browser.interceptionError; }
  };
  contexts.push(result);
  return result;
}
async function adminHttp() {
  const user = await fixture.create({ role: 'SUPER_ADMIN' });
  secrets.push(user.email, user.password);
  const http = createMemberAdminBrowser();
  await http.auth('session');
  assert.equal((await http.auth('login', 'POST', { email: user.email, password: user.password })).status, 200);
  const enrollment = await http.auth('mfa/enrollment/start', 'POST', { password: user.password });
  secrets.push(enrollment.body.secret);
  assert.equal((await http.auth('mfa/enrollment/confirm', 'POST', {
    enrollmentId: enrollment.body.enrollmentId, code: fixture.otp(enrollment.body.secret)
  })).status, 200);
  return { user, http };
}
async function admin() {
  const { user, http } = await adminHttp();
  const browser = await context();
  const session = http.snapshot().cookie;
  const index = session.indexOf('=');
  await browser.send('Network.setCookie', {
    name: session.slice(0, index), value: session.slice(index + 1), url: web, path: '/api', httpOnly: true, sameSite: 'Lax'
  });
  await checkCookieMetadata(browser, 1);
  await browser.navigate(adminPath);
  await browser.wait(() => browser.has('회원 검색'));
  return { browser, http, user };
}
async function checkCookieMetadata(browser, expectedCount) {
  // Keep only metadata from this isolated test profile; never retain or print cookie values.
  const metadata = (await browser.send('Network.getCookies', { urls: [web + '/api/auth/session'] }))
    .cookies.map(({ name, path, domain }) => ({ name, path, domain }));
  const sessions = metadata.filter(cookie => cookie.name === 'sh_session_test');
  check(sessions.length === expectedCount);
  check(sessions.every(cookie => cookie.path === '/api' && cookie.domain === '127.0.0.1'));
  observations.cookieMetadataNamePathDomainAndCountCorrect = true;
}
async function select(browser, email) {
  step = 'wait-target-in-member-list';
  await browser.wait(() => browser.inspect(
    value => [...document.querySelectorAll('.review-list-item')].some(item => item.textContent.includes(value)),
    email
  ));
  await browser.inspect(value => [...document.querySelectorAll('.review-list-item')].find(item => item.textContent.includes(value)).click(), email);
  step = 'wait-member-detail-ready';
  await browser.wait(() => browser.inspect(
    value => document.querySelector('[aria-label="선택한 회원 정보"]')?.innerText.includes(value)
      && !document.querySelector('.review-layout')?.getAttribute('aria-busy')?.includes('true'),
    email
  ));
}
async function search(browser, value) {
  await browser.fill('q', value);
  await browser.button('회원 검색', true);
  step = 'wait-search-complete';
  await browser.wait(() => browser.inspect(() => !document.querySelector('.member-search')?.getAttribute('aria-busy')?.includes('true')));
}
async function changeInUi(browser, action, reason) {
  await browser.fill('reason', reason);
  const label = action === 'suspend' ? '이용 정지' : '재활성화';
  await browser.button(label + ' 내용 확인', true);
  await browser.button(label + ' 확정', true);
}
async function visibleReason(browser, value) {
  await browser.wait(async () => {
    const state = await browser.inspect(reason => {
      const node = [...document.querySelectorAll('.review-reason p')].find(item => item.textContent === reason);
      const style = node ? getComputedStyle(node) : null;
      return {
        exactText: !!node,
        positiveRectCount: !!node && node.getClientRects().length > 0,
        computedDisplayVisible: !!style && style.display !== 'none',
        computedVisibilityVisible: !!style && !['hidden', 'collapse'].includes(style.visibility)
      };
    }, value);
    observations.lastReasonRendering = state;
    return Object.values(state).every(Boolean);
  });
}
async function done(name, work) {
  step = name;
  await work();
  results.push({ name, result: 'PASS' });
}

try {
  fixture = await createMemberAdminFixture();
  const staff = await admin();
  const operator = staff.browser;
  if (scope === 'real') {
    const targetName = 'F09 Browser active synthetic';
    const target = await fixture.create({ name: targetName });
    secrets.push(target.email, target.password, targetName);
    const member = await context();
    const old = await context();
    const suspendReason = '<img src=x onerror="document.body.dataset.f09Unsafe=1">\nSynthetic suspension';
    const reactivateReason = 'Synthetic reactivation\nPreserve original identity';
    secrets.push(suspendReason, reactivateReason);
    expectedReason = suspendReason;
    const identity = await fixture.identityDigest(target);
    await done('actual-chrome-search-active-member-and-two-old-sessions', async () => {
      phase = 'real-search-and-authenticated-members';
      await member.login(target);
      await old.login(target);
      await search(operator, target.email);
      await select(operator, target.email);
      await operator.layout();
      check(await operator.has('정지해도 예약은 자동 취소되지 않습니다.'));
      check(await operator.has('예약 영향 조회 기능은 아직 제공되지 않습니다.'));
      check(!await operator.has('F33'));
      check(await operator.inspect(() => document.querySelector('textarea[name=reason]').required
        && [...document.querySelectorAll('button')].find(button => button.textContent === '이용 정지 내용 확인').disabled));
    });
    await done('keyboard-suspend-reason-plain-text-and-old-session-new-login-denied', async () => {
      phase = 'suspend-member';
      const before = operator.posts.filter(path => path.endsWith('/suspend')).length;
      await operator.fill('reason', suspendReason);
      await operator.layout();
      await operator.button('이용 정지 내용 확인', true);
      await operator.button('이용 정지 확정', true);
      step = 'wait-suspend-success-message';
      await operator.wait(() => operator.has('이용을 정지했습니다.'));
      step = 'wait-suspend-reason-text-node';
      await visibleReason(operator, suspendReason);
      check(operator.posts.filter(path => path.endsWith('/suspend')).length === before + 1);
      check(await operator.inspect(() => !document.body.dataset.f09Unsafe && !document.querySelector('.review-reason img')));
      const beforeOld = member.responses.length;
      await member.navigate('/account-status', '/login');
      step = 'wait-original-session-denied';
      await member.wait(() => Promise.resolve(member.responses.slice(beforeOld).some(response => response.route === 'auth-session' && response.status === 200)));
      check(await member.inspect(() => !document.querySelector('.current-user')));
      await checkCookieMetadata(member, 0);
      await member.navigate('/login');
      await member.wait(() => member.inspect(() => !!document.querySelector('button[type=submit]') && !document.querySelector('button[type=submit]').disabled));
      await member.fill('email', target.email);
      await member.fill('password', target.password);
      const beforeLogin = member.responses.length;
      await member.button('로그인', true);
      step = 'wait-suspended-new-login-denied';
      await member.wait(() => member.has('현재 이 계정으로 서비스를 이용할 수 없습니다.'));
      check(member.responses.slice(beforeLogin).some(response => response.route === 'auth-login' && response.status === 403));
      check(await member.inspect(() => !document.querySelector('.current-user')));
    });
    await done('keyboard-reactivate-old-session-stays-denied-new-login-only', async () => {
      phase = 'reactivate-member';
      const before = operator.posts.filter(path => path.endsWith('/reactivate')).length;
      await changeInUi(operator, 'reactivate', reactivateReason);
      step = 'wait-reactivate-success-message';
      await operator.wait(() => operator.has('재활성화했습니다.'));
      step = 'wait-reactivate-reason-text-node';
      await visibleReason(operator, reactivateReason);
      check(operator.posts.filter(path => path.endsWith('/reactivate')).length === before + 1);
      const beforeOld = old.responses.length;
      await old.navigate('/account-status', '/login');
      step = 'wait-old-cookie-remains-denied-after-reactivation';
      await old.wait(() => Promise.resolve(old.responses.slice(beforeOld).some(response => response.route === 'auth-session' && response.status === 200)));
      check(await old.inspect(() => !document.querySelector('.current-user')));
      await checkCookieMetadata(old, 0);
      await member.login(target);
      await member.navigate('/account-status');
      step = 'wait-new-active-member-state';
      await member.wait(() => member.has('로그인되었습니다'));
      check(await member.inspect(email => document.querySelector('.current-user')?.innerText.includes(email), target.email));
      check(await fixture.identityDigest(target) === identity);
      const final = await fixture.inspect(target);
      check(final.status === 'ACTIVE' && final.statusVersion === 3 && final.passwordOriginalMatches);
      assert.deepEqual(final.events.map(event => event.action), ['SUSPENDED', 'REACTIVATED']);
      for (const browser of [operator, member, old]) {
        check(await browser.inspect(() => localStorage.length === 0 && sessionStorage.length === 0
          && !document.cookie.includes('sh_session_') && !location.search && !location.hash));
      }
      check(!unsafeConsole && !external && searchTransportSafe && !operator.interceptionError);
    });
  } else {
    await done('cdp-search-loading-and-synthetic-empty-list', async () => {
      phase = 'loading-empty-search';
      let held;
      operator.listeners.set('Fetch.requestPaused', async ({ requestId, request }) => {
        if (request.url === web + apiPath + '/search') held = requestId;
        else await operator.send('Fetch.continueRequest', { requestId });
      });
      await operator.send('Fetch.enable', { patterns: [{ urlPattern: web + apiPath + '/search', requestStage: 'Request' }] });
      await operator.button('회원 검색', true);
      step = 'wait-paused-search-and-loading-ui';
      await operator.wait(() => Boolean(held));
      await operator.wait(() => operator.has('회원 정보를 확인하고 있습니다'));
      check(await operator.inspect(() => document.querySelector('.member-search button[type=submit]').disabled));
      await operator.send('Fetch.fulfillRequest', { requestId: held, responseCode: 200,
        responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
        body: Buffer.from(JSON.stringify({ items: [], nextCursor: null })).toString('base64') });
      step = 'wait-synthetic-empty-search';
      await operator.wait(() => operator.has('조건에 맞는 회원이 없습니다.'));
      check(await operator.inspect(() => document.querySelectorAll('.review-list-item').length === 0));
      await operator.send('Fetch.disable');
    });
    const targetName = 'F09 Edge target synthetic';
    const target = await fixture.create({ name: targetName });
    secrets.push(target.email, target.password, targetName);
    await search(operator, target.email);
    await select(operator, target.email);
    await done('synthetic-503-does-not-succeed-or-retry-and-db-unchanged', async () => {
      phase = 'synthetic-status-503';
      let intercepted = 0;
      const baseline = await fixture.inspect(target);
      const before = operator.posts.filter(path => path.endsWith('/suspend')).length;
      operator.listeners.set('Fetch.requestPaused', async ({ requestId }) => {
        intercepted++;
        await operator.send('Fetch.fulfillRequest', { requestId, responseCode: 503,
          responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
          body: Buffer.from(JSON.stringify({ error: { code: 'SERVICE_NOT_READY', message: 'Service unavailable' }, requestId: 'f09-synthetic' })).toString('base64') });
      });
      await operator.send('Fetch.enable', { patterns: [{ urlPattern: web + apiPath + '/' + target.id + '/suspend', requestStage: 'Request' }] });
      await changeInUi(operator, 'suspend', 'Synthetic unavailable response');
      step = 'wait-503-and-latest-active-detail';
      await operator.wait(() => operator.has('인증 서비스에 연결할 수 없습니다.'));
      await operator.wait(() => operator.inspect(() => !!document.querySelector('textarea[name=reason]') && !document.querySelector('textarea[name=reason]').disabled));
      await delay(200);
      check(intercepted === 1 && operator.posts.filter(path => path.endsWith('/suspend')).length === before + 1);
      check(!await operator.has('이용을 정지했습니다.'));
      assert.deepEqual(await fixture.inspect(target), baseline);
      await operator.send('Fetch.disable');
    });
    const separate = await adminHttp();
    await done('actual-stale-409-after-separate-session-change-refreshes-latest', async () => {
      phase = 'actual-stale-status-version';
      await operator.fill('reason', 'Synthetic stale attempt');
      await operator.button('이용 정지 내용 확인', true);
      const other = await separate.http.request(apiPath + '/' + target.id + '/suspend', 'POST', {
        expectedVersion: 1, reason: 'Synthetic separate session decision'
      });
      assert.equal(other.status, 200);
      const before = operator.posts.filter(path => path.endsWith('/suspend')).length;
      const responsesBefore = operator.responses.length;
      await operator.button('이용 정지 확정', true);
      step = 'wait-actual-conflict-and-current-history';
      await operator.wait(() => operator.has('회원 상태가 바뀌었습니다.'));
      await operator.wait(() => operator.has('Synthetic separate session decision'));
      check(operator.responses.slice(responsesBefore).some(response => response.kind === 'admin-review' && response.status === 409));
      check(operator.posts.filter(path => path.endsWith('/suspend')).length === before + 1);
      check((await fixture.inspect(target)).events.length === 1);
    });
    const previousName = 'F09 Previous detail synthetic';
    const previous = await fixture.create({ name: previousName });
    const alternate = await fixture.create({ name: 'F09 Alternate identity synthetic' });
    secrets.push(previous.email, previous.password, previousName, alternate.email, alternate.password);
    await search(operator, previous.email);
    await select(operator, previous.email);
    const late = await staff.http.request(apiPath + '/' + previous.id);
    assert.equal(late.status, 200);
    await done('late-detail-account-switch-real-cancel-cookie-and-storage-boundaries', async () => {
      phase = 'late-detail-account-switch';
      let held;
      let networkId;
      operator.listeners.set('Fetch.requestPaused', async event => {
        if (event.request.url === web + apiPath + '/' + previous.id) {
          held = event.requestId;
          networkId = event.networkId;
        } else await operator.send('Fetch.continueRequest', { requestId: event.requestId });
      });
      await operator.send('Fetch.enable', { patterns: [{ urlPattern: web + apiPath + '/' + previous.id, requestStage: 'Request' }] });
      await operator.inspect(email => [...document.querySelectorAll('.review-list-item')].find(item => item.textContent.includes(email)).click(), previous.email);
      step = 'wait-held-member-detail';
      await operator.wait(() => Boolean(held));
      check(typeof networkId === 'string');
      const before = operator.responses.length;
      await operator.button('로그아웃', true);
      step = 'wait-real-cancel-logout-204-and-anonymous-ready';
      await operator.wait(() => Promise.resolve(operator.canceled.has(networkId)));
      await operator.wait(() => Promise.resolve(operator.responses.slice(before).some(response => response.route === 'auth-logout' && response.method === 'POST' && response.status === 204)));
      await operator.wait(() => Promise.resolve(operator.responses.slice(before).some(response => response.route === 'auth-session' && response.method === 'GET' && response.status === 200)));
      await operator.wait(() => operator.inspect(() => !document.querySelector('.current-user')
        && !!document.querySelector('.account-navigation a[href="/login"]') && !document.querySelector('.auth-notice')));
      await checkCookieMetadata(operator, 0);
      await operator.login(alternate);
      await operator.navigate('/account-status');
      step = 'wait-new-account-own-state';
      await operator.wait(() => operator.has('로그인되었습니다'));
      check(await operator.inspect(email => document.querySelector('.current-user')?.innerText.includes(email), alternate.email));
      await checkCookieMetadata(operator, 1);
      observations.actualNetworkCancellationAndLogoutCompleted = true;
      try {
        await operator.send('Fetch.fulfillRequest', { requestId: held, responseCode: 200,
          responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify(late.body)).toString('base64') });
        observations.lateDisposition = 'FULFILL_ACCEPTED_AFTER_CANCELLATION';
      } catch (error) {
        check(error.message === 'CDP command failed: Fetch.fulfillRequest');
        observations.lateDisposition = 'FULFILL_REJECTED_AFTER_OBSERVED_CANCELLATION';
      }
      await operator.send('Fetch.disable');
      await delay(150);
      check(await operator.inspect((email, name) => !document.body.innerText.includes(email) && !document.body.innerText.includes(name)
        && localStorage.length === 0 && sessionStorage.length === 0 && !location.search && !location.hash, previous.email, previousName));
      check(!unsafeConsole && !external && searchTransportSafe && !operator.interceptionError);
    });
  }
} catch (error) {
  process.exitCode = 1;
  const diagnostics = [];
  for (const browser of contexts) {
    try {
      diagnostics.push(await browser.inspect(reason => ({
        route: ['/admin/members', '/login', '/account-status', '/'].includes(location.pathname) ? location.pathname : 'other',
        currentUser: !!document.querySelector('.current-user'), authUncertain: !!document.querySelector('.auth-notice'),
        fields: [...document.querySelectorAll('input,textarea,select')].map(input => ({ name: input.name, disabled: input.disabled })),
        listCount: document.querySelectorAll('.review-list-item').length,
        hasMemberDetail: !!document.querySelector('[aria-label="선택한 회원 정보"]'),
        hasSuspendSuccess: document.body.innerText.includes('이용을 정지했습니다.'),
        hasGenericError: document.body.innerText.includes('결과를 확인하지 못했습니다.'),
        historyReasonNodeCount: document.querySelectorAll('.review-reason p').length,
        reasonTextExactlyMatches: !!reason && [...document.querySelectorAll('.review-reason p')].some(node => node.textContent === reason)
      }), expectedReason));
      diagnostics.at(-1).responses = browser.responses;
    } catch { diagnostics.push({ unavailable: true }); }
  }
  results.push({ name: step, phase, result: 'FAIL', reason: /^(Browser|CDP)/.test(error.message) ? error.message : 'ASSERTION_OR_FIXTURE', diagnostics, values: 'hidden' });
} finally {
  for (const browser of browsers) await browser.close();
  if (fixture) {
    try { await fixture.close(); results.push({ name: 'own-fixtures-cleaned-baselines-preserved-profiles-removed', result: 'PASS' }); }
    catch { process.exitCode = 1; results.push({ name: 'cleanup-preservation', result: 'FAIL', values: 'hidden' }); }
  }
  mkdirSync(new URL('../reports/F09/', import.meta.url), { recursive: true });
  const report = { scope: 'browser-' + scope, attempt: Number(attempt), timestamp: new Date().toISOString(), retry: 0,
    screenshots: 0, har: 0, clipboardAccess: 0, observations, results };
  writeFileSync(new URL(`../reports/F09/browser-${scope}-${attempt}.json`, import.meta.url), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
}
