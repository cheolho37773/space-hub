import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './lib/cdp.mjs';
import { createRoleAdminFixture, createRoleAdminBrowser } from '../../backend/scripts/f10-qa-fixture.mjs';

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
const dir = new URL('../artifacts/F10/', import.meta.url);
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
  let roleHistoryGets = 0;
  const requestMethods = new Map();
  const responses = [];
  const canceled = new Set();
  listeners.set('Network.requestWillBeSent', ({ requestId, request }) => {
    requestMethods.set(requestId, request.method);
    const url = new URL(request.url);
    if (['http:', 'https:'].includes(url.protocol) && url.hostname !== '127.0.0.1') external = true;
    if (request.method === 'POST') posts.push(url.pathname);
    if (request.method === 'GET' && url.pathname.endsWith('/role-history')) roleHistoryGets++;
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
    get interceptionError() { return browser.interceptionError; },
    get roleHistoryGets() { return roleHistoryGets; }
  };
  contexts.push(result);
  return result;
}
async function adminHttp() {
  const user = await fixture.create({ role: 'SUPER_ADMIN' });
  secrets.push(user.email, user.password);
  const http = createRoleAdminBrowser();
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
async function roleInUi(browser, role, reason) {
  await browser.fill('roleReason', reason);
  const label = role === 'SUPER_ADMIN' ? '전체 운영자 지정' : '운영자 권한 회수';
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
  fixture = await createRoleAdminFixture();
  const staff = await admin();
  const operator = staff.browser;
  const targetName = 'F10 Role target synthetic';
  const target = await fixture.create({ name: targetName });
  secrets.push(target.email, target.password, targetName);
  await search(operator, target.email);
  await select(operator, target.email);
  if (scope === 'real') {
    const member = await context();
    const grantReason = '<b>F10 synthetic grant</b>\nCompany-wide role';
    const revokeReason = 'F10 synthetic revocation\nPreserve authentication factor';
    secrets.push(grantReason, revokeReason);
    const initialIdentity = await fixture.identityDigest(target);
    await done('explicit-role-history-empty-and-keyboard-grant', async () => {
      phase = 'grant-and-explicit-history';
      await member.login(target);
      check(operator.roleHistoryGets === 0);
      await operator.button('권한 변경 이력 조회', true);
      await operator.wait(() => operator.has('권한 변경 이력이 없습니다.'));
      check(operator.roleHistoryGets === 1);
      await operator.layout();
      check(await operator.has('비공개 상세나 직접 입력 연락처의 예외 열람 권한은 포함되지 않습니다.'));
      check(await operator.inspect(() => document.querySelector('textarea[name=roleReason]').required
        && document.querySelector('textarea[name=roleReason]').labels.length === 1
        && [...document.querySelectorAll('button')].find(button => button.textContent === '전체 운영자 지정 내용 확인').disabled));
      const before = operator.posts.filter(path => path.endsWith('/role')).length;
      await roleInUi(operator, 'SUPER_ADMIN', grantReason);
      step = 'wait-grant-success-and-role-audit';
      await operator.wait(() => operator.has('전체 운영자로 지정했습니다.'));
      await visibleReason(operator, grantReason);
      check(operator.posts.filter(path => path.endsWith('/role')).length === before + 1);
      check(await operator.inspect(() => !document.querySelector('[aria-label="권한 변경 이력"] b')));
      check(await fixture.identityDigest(target) === initialIdentity);
    });
    await done('old-member-cookie-denied-new-operator-needs-mfa', async () => {
      phase = 'grant-session-and-mfa-required';
      await member.navigate('/account-status', '/login');
      await checkCookieMetadata(member, 0);
      await member.login(target);
      step = 'wait-new-operator-mfa-page';
      await member.wait(() => member.inspect(() => location.pathname === '/security/mfa'));
      const denied = await member.inspect(async id => (await fetch('/api/admin/members/' + id + '/role-history', {
        credentials: 'same-origin', cache: 'no-store'
      })).status, target.id);
      check(denied === 403);
      check(await member.inspect(() => !document.querySelector('.member-search')));
    });
    await done('actual-f17-ui-register-acknowledge-and-management-access', async () => {
      phase = 'test-owned-mfa-enrollment';
      await member.fill('password', target.password);
      await member.button('인증 앱 등록 시작', true);
      step = 'wait-test-enrollment-secret-in-memory';
      await member.wait(() => member.inspect(() => !!document.querySelector('.mfa-secret')
        && !!document.querySelector('input[name=code]') && !document.querySelector('input[name=code]').disabled));
      const seed = await member.inspect(() => document.querySelector('.mfa-secret').textContent);
      secrets.push(seed);
      await member.layout();
      const code = fixture.otp(seed);
      secrets.push(code);
      await member.fill('code', code);
      await member.button('새 기기 등록 확정', true);
      step = 'wait-recovery-codes-and-explicit-ack';
      await member.wait(() => member.inspect(() => document.querySelectorAll('.recovery-code-list li').length === 10));
      const codes = await member.inspect(() => [...document.querySelectorAll('.recovery-code-list code')].map(node => node.textContent));
      secrets.push(...codes);
      await member.button('안전하게 보관했습니다', true);
      await member.wait(() => member.has('추가 인증 완료'));
      await member.navigate(adminPath);
      step = 'wait-new-admin-management';
      await member.wait(() => member.has('회원 검색'));
      const allowed = await member.inspect(async id => (await fetch('/api/admin/members/' + id + '/role-history', {
        credentials: 'same-origin', cache: 'no-store'
      })).status, target.id);
      check(allowed === 200);
      check(await member.inspect(() => !document.querySelector('.mfa-secret') && !document.querySelector('.recovery-code-list')));
    });
    await done('creator-revokes-old-admin-denied-new-member-forbidden-and-factor-preserved', async () => {
      phase = 'revoke-role-and-session';
      const identity = await fixture.identityDigest(target);
      const before = operator.posts.filter(path => path.endsWith('/role')).length;
      await roleInUi(operator, 'MEMBER', revokeReason);
      step = 'wait-revoke-success-and-history';
      await operator.wait(() => operator.has('운영자 권한을 회수했습니다.'));
      await visibleReason(operator, revokeReason);
      check(operator.posts.filter(path => path.endsWith('/role')).length === before + 1);
      await member.navigate('/account-status', '/login');
      await checkCookieMetadata(member, 0);
      check(await fixture.identityDigest(target) === identity);
      await member.login(target);
      await member.navigate(adminPath);
      step = 'wait-new-member-management-forbidden';
      await member.wait(() => member.has('운영자 추가 인증이 필요합니다'));
      check(await member.inspect(() => !document.querySelector('.member-search')));
      check(await member.inspect(async id => (await fetch('/api/admin/members/' + id + '/role-history', {
        credentials: 'same-origin', cache: 'no-store'
      })).status === 403, target.id));
      const final = await fixture.inspect(target);
      check(final.role === 'MEMBER' && final.status === 'ACTIVE' && final.statusVersion === 3 && final.passwordOriginalMatches);
      assert.deepEqual(final.roleEvents.map(event => event.action), ['GRANTED', 'REVOKED']);
      for (const browser of [operator, member]) check(await browser.inspect(() => localStorage.length === 0
        && sessionStorage.length === 0 && !document.cookie.includes('sh_session_') && !location.search && !location.hash));
      check(!unsafeConsole && !external && searchTransportSafe && !operator.interceptionError);
    });
  } else {
    await done('role-history-explicit-loading-and-synthetic-empty', async () => {
      phase = 'explicit-role-history-loading';
      check(operator.roleHistoryGets === 0);
      let held;
      operator.listeners.set('Fetch.requestPaused', async ({ requestId }) => { held = requestId; });
      await operator.send('Fetch.enable', { patterns: [{ urlPattern: web + apiPath + '/' + target.id + '/role-history*', requestStage: 'Request' }] });
      await operator.button('권한 변경 이력 조회', true);
      step = 'wait-role-history-paused-and-busy';
      await operator.wait(() => Boolean(held));
      check(await operator.inspect(() => [...document.querySelectorAll('button')].find(button => button.textContent === '권한 변경 이력 조회').disabled));
      await operator.send('Fetch.fulfillRequest', { requestId: held, responseCode: 200,
        responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify({ items: [], nextCursor: null })).toString('base64') });
      await operator.wait(() => operator.has('권한 변경 이력이 없습니다.'));
      await operator.send('Fetch.disable');
    });
    await done('role-post-503-single-attempt-not-success-and-db-unchanged', async () => {
      phase = 'synthetic-role-503';
      let intercepted = 0;
      const baseline = await fixture.inspect(target);
      const before = operator.posts.filter(path => path.endsWith('/role')).length;
      operator.listeners.set('Fetch.requestPaused', async ({ requestId }) => {
        intercepted++;
        await operator.send('Fetch.fulfillRequest', { requestId, responseCode: 503,
          responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify({ error: { code: 'SERVICE_NOT_READY', message: 'Service unavailable' }, requestId: 'f10-synthetic' })).toString('base64') });
      });
      await operator.send('Fetch.enable', { patterns: [{ urlPattern: web + apiPath + '/' + target.id + '/role', requestStage: 'Request' }] });
      await roleInUi(operator, 'SUPER_ADMIN', 'Synthetic unavailable role request');
      step = 'wait-503-and-current-detail';
      await operator.wait(() => operator.has('인증 서비스에 연결할 수 없습니다.'));
      await operator.wait(() => operator.inspect(() => !!document.querySelector('textarea[name=roleReason]') && !document.querySelector('textarea[name=roleReason]').disabled));
      await delay(200);
      check(intercepted === 1 && operator.posts.filter(path => path.endsWith('/role')).length === before + 1);
      check(!await operator.has('전체 운영자로 지정했습니다.'));
      assert.deepEqual(await fixture.inspect(target), baseline);
      await operator.send('Fetch.disable');
    });
    const separate = await adminHttp();
    const separateReason = 'F10 separate session role decision';
    secrets.push(separateReason);
    await done('actual-role409-refreshes-latest-no-automatic-post', async () => {
      phase = 'actual-role-stale-conflict';
      await operator.fill('roleReason', 'Synthetic stale role attempt');
      await operator.button('전체 운영자 지정 내용 확인', true);
      const changed = await separate.http.request(apiPath + '/' + target.id + '/role', 'POST', {
        expectedVersion: 1, role: 'SUPER_ADMIN', reason: separateReason
      });
      check(changed.status === 200);
      const before = operator.posts.filter(path => path.endsWith('/role')).length;
      const responsesBefore = operator.responses.length;
      await operator.button('전체 운영자 지정 확정', true);
      step = 'wait-role-conflict-and-latest-actions';
      await operator.wait(() => operator.has('권한이나 회원 상태가 바뀌었습니다.'));
      await operator.wait(() => operator.inspect(() => [...document.querySelectorAll('button')].some(button => button.textContent === '운영자 권한 회수 내용 확인')));
      check(operator.responses.slice(responsesBefore).some(response => response.status === 409 && response.kind === 'admin-review'));
      check(operator.posts.filter(path => path.endsWith('/role')).length === before + 1);
      await operator.button('권한 변경 이력 조회', true);
      await visibleReason(operator, separateReason);
      check((await fixture.inspect(target)).roleEvents.length === 1);
    });
    const alternate = await fixture.create({ name: 'F10 Alternate identity synthetic' });
    secrets.push(alternate.email, alternate.password);
    const late = await staff.http.request(apiPath + '/' + target.id + '/role-history');
    check(late.status === 200);
    await done('role-history-late-cancel-account-switch-and-no-persistence', async () => {
      phase = 'role-history-late-account-switch';
      let held;
      let networkId;
      operator.listeners.set('Fetch.requestPaused', async event => { held = event.requestId; networkId = event.networkId; });
      await operator.send('Fetch.enable', { patterns: [{ urlPattern: web + apiPath + '/' + target.id + '/role-history*', requestStage: 'Request' }] });
      await operator.button('권한 변경 이력 새로 확인', true);
      step = 'wait-held-role-history';
      await operator.wait(() => Boolean(held));
      check(typeof networkId === 'string');
      const before = operator.responses.length;
      await operator.button('로그아웃', true);
      step = 'wait-role-request-cancel-logout204-anonymous-ready';
      await operator.wait(() => Promise.resolve(operator.canceled.has(networkId)));
      await operator.wait(() => Promise.resolve(operator.responses.slice(before).some(response => response.route === 'auth-logout' && response.status === 204)));
      await operator.wait(() => Promise.resolve(operator.responses.slice(before).some(response => response.route === 'auth-session' && response.status === 200)));
      await operator.wait(() => operator.inspect(() => !document.querySelector('.current-user') && !!document.querySelector('.account-navigation a[href="/login"]') && !document.querySelector('.auth-notice')));
      await checkCookieMetadata(operator, 0);
      await operator.login(alternate);
      await operator.navigate('/account-status');
      await operator.wait(() => operator.has('로그인되었습니다'));
      check(await operator.inspect(email => document.querySelector('.current-user')?.innerText.includes(email), alternate.email));
      await checkCookieMetadata(operator, 1);
      observations.actualNetworkCancelAndOtherAccountReady = true;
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
      check(await operator.inspect((email, name, reason) => !document.body.innerText.includes(email)
        && !document.body.innerText.includes(name) && !document.body.innerText.includes(reason)
        && localStorage.length === 0 && sessionStorage.length === 0 && !location.search && !location.hash,
      target.email, targetName, separateReason));
      check(!unsafeConsole && !external && searchTransportSafe && !operator.interceptionError);
    });
  }
} catch (error) {
  process.exitCode = 1;
  const diagnostics = [];
  for (const browser of contexts) {
    try {
      diagnostics.push(await browser.inspect(() => ({
        route: ['/admin/members', '/login', '/account-status', '/', '/security/mfa', '/security/recovery-codes'].includes(location.pathname) ? location.pathname : 'other',
        currentUser: !!document.querySelector('.current-user'), authUncertain: !!document.querySelector('.auth-notice'),
        fields: [...document.querySelectorAll('input,textarea,select')].map(input => ({ name: input.name, disabled: input.disabled })),
        hasMemberDetail: !!document.querySelector('[aria-label="선택한 회원 정보"]'),
        hasGrantSuccess: document.body.innerText.includes('전체 운영자로 지정했습니다.'),
        hasRevokeSuccess: document.body.innerText.includes('운영자 권한을 회수했습니다.')
      })));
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
  mkdirSync(new URL('../reports/F10/', import.meta.url), { recursive: true });
  const report = { scope: 'browser-' + scope, attempt: Number(attempt), timestamp: new Date().toISOString(), retry: 0,
    screenshots: 0, har: 0, clipboardAccess: 0, observations, results };
  writeFileSync(new URL(`../reports/F10/browser-${scope}-${attempt}.json`, import.meta.url), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
}

