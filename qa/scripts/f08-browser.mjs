import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './lib/cdp.mjs';
import { createReviewFixture, createReviewBrowser } from '../../backend/scripts/f08-qa-fixture.mjs';

const scope = process.argv[2];
const attempt = process.argv[3];
// The user explicitly approved real-flow attempt 4 once on 2026-11-19 14:16 KST.
const approvedFourth = scope === 'real' && attempt === '4';
if (!['real', 'edges'].includes(scope) || (!/^[123]$/.test(attempt ?? '') && !approvedFourth)) {
  throw new Error('Scope/attempt required');
}
// The user approved the final condition once at 15:03 KST and once at 15:15 KST.
const lastOnly = scope === 'edges' && ['2', '3'].includes(attempt);
if (scope === 'edges' && attempt !== '1' && !lastOnly) throw new Error('Explicit edge attempt approval required');
const web = 'http://127.0.0.1:5174';
const adminPath = '/admin/membership-applications';
const apiPath = '/api/admin/membership-applications';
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
const dir = new URL('../artifacts/F08/', import.meta.url);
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
  async function navigate(path) {
    await send('Page.navigate', { url: web + path });
    await wait(() => inspect(value => location.pathname === value && !!document.querySelector('h1'), path));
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
  const user = await fixture.createOperator();
  secrets.push(user.email, user.password);
  const http = createReviewBrowser();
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
  if (lastOnly) await checkCookieMetadata(browser, 1);
  await browser.navigate(adminPath);
  await browser.wait(() => browser.has('목록 새로 확인'));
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
  step = 'wait-target-application-in-admin-list';
  await browser.wait(() => browser.inspect(
    value => [...document.querySelectorAll('.review-list-item')].some(item => item.textContent.includes(value)),
    email
  ));
  await browser.inspect(value => [...document.querySelectorAll('.review-list-item')].find(item => item.textContent.includes(value)).click(), email);
  step = 'wait-selected-application-decision-form';
  await browser.wait(() => browser.has('승인 준비'));
}
async function done(name, run) {
  step = name;
  await run();
  results.push({ name, result: 'PASS' });
}
try {
  fixture = await createReviewFixture();
  const staff = await admin();
  const operator = staff.browser;
  if (scope === 'real') {
    const user = await fixture.candidate({ name: 'F08 Browser synthetic', department: 'Original synthetic' });
    secrets.push(user.email, user.password);
    const member = await context();
    await done('actual-chrome-signup-two-isolated-sessions', async () => {
      await member.navigate('/signup');
      phase = 'signup-fields';
      await member.fill('email', user.email);
      await member.fill('name', user.name);
      await member.fill('department', user.department);
      await member.fill('password', user.password);
      await member.fill('confirmation', user.password);
      await member.key('Enter', 'Enter', '\r');
      await member.wait(() => member.has('가입 신청이 접수되었습니다'));
      phase = 'first-pending-login';
      await member.login(user);
      step = 'wait-first-pending-record';
      await member.wait(() => member.has('1차 신청 · 승인 대기'));
      await member.layout();
      phase = 'first-admin-list-select';
      await operator.button('목록 새로 확인');
      await select(operator, user.email);
      await operator.layout();
    });
    const reason = '<img src=x onerror="document.body.dataset.f08Unsafe=1">\nSynthetic plain rejection';
    secrets.push(reason);
    await done('keyboard-reject-required-reason-plain-text-and-old-session-relogin', async () => {
      phase = 'reject-confirmation';
      await operator.button('반려 준비', true);
      check(await operator.inspect(() => document.querySelector('textarea[name=reason]').required
        && [...document.querySelectorAll('button')].find(item => item.textContent === '반려 확정').disabled));
      await operator.fill('reason', reason);
      await operator.layout();
      const before = operator.posts.filter(path => path.endsWith('/reject')).length;
      await operator.button('반려 확정', true);
      step = 'wait-reject-commit-confirmation';
      await operator.wait(() => operator.has('반려했습니다. 사유는'));
      check(operator.posts.filter(path => path.endsWith('/reject')).length === before + 1);
      await member.button('신청 상태 새로 확인');
      step = 'wait-rejected-old-session-logout';
      await member.wait(() => member.inspect(() => location.pathname === '/login'));
      await member.login(user);
      step = 'wait-self-rejection-reason';
      await member.wait(() => member.has(reason));
      check(await member.inspect(() => !document.body.dataset.f08Unsafe
        && !document.querySelector('.review-reason img')));
    });
    await done('keyboard-profile-only-resubmit-confirm-round-two-cookie-logout', async () => {
      phase = 'profile-resubmission';
      await member.fill('name', 'Updated browser synthetic');
      await member.fill('department', 'Updated synthetic group');
      await member.layout();
      await member.button('재신청 내용 확인', true);
      const before = member.posts.filter(path => path.endsWith('/resubmit')).length;
      await member.button('재신청 확정', true);
      step = 'wait-resubmit-session-logout';
      await member.wait(() => member.inspect(() => location.pathname === '/login'));
      check(member.posts.filter(path => path.endsWith('/resubmit')).length === before + 1);
      await member.login(user);
      step = 'wait-second-pending-record';
      await member.wait(() => member.has('2차 신청 · 승인 대기'));
      check(await member.has('1차 신청 · 가입 반려'));
      check(await member.has(reason));
      check(await member.inspect(() => !document.querySelector('form.review-decision')));
      const state = await fixture.inspect(user);
      check(state.passwordOriginalMatches && state.reviews.length === 2
        && state.reviews[0].snapshotName === user.name && state.reviews[1].snapshotName === 'Updated browser synthetic');
    });
    await done('keyboard-approve-relogin-active-and-no-persistent-sensitive-storage', async () => {
      phase = 'approve-second-round';
      await operator.button('목록 새로 확인');
      await select(operator, user.email);
      await operator.button('승인 준비', true);
      const before = operator.posts.filter(path => path.endsWith('/approve')).length;
      await operator.button('승인 확정', true);
      step = 'wait-approve-commit-confirmation';
      await operator.wait(() => operator.has('승인했습니다. 신청자는'));
      check(operator.posts.filter(path => path.endsWith('/approve')).length === before + 1);
      await member.button('신청 상태 새로 확인');
      step = 'wait-approved-old-session-logout';
      await member.wait(() => member.inspect(() => location.pathname === '/login'));
      await member.login(user);
      await member.navigate('/account-status');
      step = 'wait-second-approved-record';
      await member.wait(() => member.has('2차 신청 · 승인 완료'));
      check((await fixture.inspect(user)).memberStatus === 'ACTIVE');
      for (const browser of [operator, member]) {
        check(await browser.inspect(() => localStorage.length === 0 && sessionStorage.length === 0
          && !document.cookie.includes('sh_session_') && !location.search && !location.hash));
      }
      check(!unsafeConsole && !external);
    });
  } else {
    if (!lastOnly) {
      await done('cdp-delayed-list-loading-and-synthetic-empty-list', async () => {
        phase = 'delayed-list-and-empty-dto';
        let held;
        operator.listeners.set('Fetch.requestPaused', async ({ requestId, request }) => {
          if (request.method === 'GET' && new URL(request.url).pathname === apiPath) held = requestId;
          else await operator.send('Fetch.continueRequest', { requestId });
        });
        await operator.send('Fetch.enable', { patterns: [{ urlPattern: web + apiPath + '?*', requestStage: 'Request' }] });
        await operator.button('목록 새로 확인');
        step = 'wait-held-list-and-loading-state';
        await operator.wait(() => Boolean(held));
        await operator.wait(() => operator.has('신청을 확인하고 있습니다'));
        check(await operator.inspect(() => [...document.querySelectorAll('button')].find(item => item.textContent === '목록 새로 확인').disabled
          && !document.querySelector('.review-record')));
        await operator.send('Fetch.fulfillRequest', {
          requestId: held, responseCode: 200,
          responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Cache-Control', value: 'no-store' }],
          body: Buffer.from(JSON.stringify({ items: [], nextCursor: null })).toString('base64')
        });
        step = 'wait-synthetic-empty-list-state';
        await operator.wait(() => operator.has('해당 상태의 신청이 없습니다.'));
        check(await operator.inspect(() => document.querySelectorAll('.review-list-item').length === 0
          && ![...document.querySelectorAll('button')].find(item => item.textContent === '목록 새로 확인').disabled));
        await operator.send('Fetch.disable');
        observations.delayedListAndSyntheticEmptyDto = true;
      });
    }
    const other = await fixture.directPending({ name: 'Browser error synthetic' });
    secrets.push(other.email, other.password);
    const otherId = (await fixture.inspect(other)).reviews[0].id;
    await operator.button('목록 새로 확인');
    await select(operator, other.email);
    if (!lastOnly) {
      await done('503-response-shows-uncertain-result-with-single-post', async () => {
        phase = 'synthetic-503-no-state-change';
        let intercepted = 0;
        const beforeState = await fixture.inspect(other);
        const beforePosts = operator.posts.filter(path => path.endsWith('/approve')).length;
        const beforeResponses = operator.responses.length;
        operator.listeners.set('Fetch.requestPaused', async ({ requestId, request }) => {
          if (request.method === 'POST') {
            intercepted++;
            await operator.send('Fetch.fulfillRequest', { requestId, responseCode: 503,
              responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
              body: Buffer.from(JSON.stringify({ error: { code: 'SERVICE_NOT_READY', message: 'Service unavailable' }, requestId: 'f08-qa-synthetic' })).toString('base64') });
          } else await operator.send('Fetch.continueRequest', { requestId });
        });
        await operator.send('Fetch.enable', { patterns: [{ urlPattern: web + apiPath + '/' + otherId + '/approve', requestStage: 'Request' }] });
        await operator.button('승인 준비');
        await operator.button('승인 확정', true);
        step = 'wait-error-message-and-refreshed-pending-detail';
        await operator.wait(() => operator.has('인증 서비스에 연결할 수 없습니다.'));
        await operator.wait(() => operator.inspect(() => !!document.querySelector('.review-decision')
          && !document.querySelector('[aria-label="선택한 신청 상세"]')?.parentElement?.getAttribute('aria-busy')?.includes('true')));
        await delay(300);
        check(intercepted === 1);
        check(operator.posts.filter(path => path.endsWith('/approve')).length === beforePosts + 1);
        check(operator.responses.slice(beforeResponses).filter(response => response.kind === 'admin-review' && response.status === 200).length >= 2);
        check(!await operator.has('승인했습니다. 신청자는'));
        await operator.send('Fetch.disable');
        assert.deepEqual(await fixture.inspect(other), beforeState);
        observations.synthetic503SinglePostAndDatabaseUnchanged = true;
      });
      const user = await fixture.directPending({ name: 'Browser stale synthetic' });
      secrets.push(user.email, user.password);
      const id = (await fixture.inspect(user)).reviews[0].id;
      const separate = await adminHttp();
      check(staff.http.snapshot().cookie !== separate.http.snapshot().cookie);
      await operator.button('목록 새로 확인');
      await select(operator, user.email);
      await done('real-stale-decision-refreshes-without-post-retry', async () => {
        phase = 'actual-separate-session-decision-and-stale-409';
        await operator.button('승인 준비');
        assert.equal((await separate.http.request(apiPath + '/' + id + '/reject', 'POST', {
          expectedVersion: 1, reason: 'Independent alternate synthetic decision'
        })).status, 200);
        const before = operator.posts.filter(path => path.endsWith('/approve')).length;
        const beforeResponses = operator.responses.length;
        await operator.button('승인 확정', true);
        step = 'wait-actual-409-and-latest-rejected-record';
        await operator.wait(() => operator.has('Independent alternate synthetic decision'));
        check(operator.responses.slice(beforeResponses).some(response => response.kind === 'admin-review' && response.status === 409));
        check(operator.posts.filter(path => path.endsWith('/approve')).length === before + 1);
        check(await operator.has('이미 처리되었거나 신청 차수가 바뀌었습니다.'));
        check(await operator.inspect(() => ![...document.querySelectorAll('button')].some(item => item.textContent === '승인 준비')));
        const final = await fixture.inspect(user);
        check(final.memberStatus === 'REJECTED' && final.reviews[0].version === 2);
        assert.deepEqual(final.reviewEventKinds, ['SUBMITTED', 'REJECTED']);
        observations.actualSeparateSessionStale409SinglePostLatestResult = true;
      });
    }
    const alternate = await fixture.directPending({ name: 'Browser alternate synthetic' });
    secrets.push(alternate.email, alternate.password);
    const late = await staff.http.request(apiPath + '/' + otherId);
    assert.equal(late.status, 200);
    await done('account-change-cancels-late-detail-and-clears-private-view', async () => {
      phase = 'delayed-detail-logout-login-other-account';
      let held;
      let networkId;
      operator.listeners.set('Fetch.requestPaused', async event => {
        if (event.request.url === web + apiPath + '/' + otherId) {
          held = event.requestId;
          networkId = event.networkId;
        } else await operator.send('Fetch.continueRequest', { requestId: event.requestId });
      });
      await operator.send('Fetch.enable', { patterns: [{ urlPattern: web + apiPath + '/' + otherId, requestStage: 'Request' }] });
      await operator.inspect(email => [...document.querySelectorAll('.review-list-item')].find(item => item.textContent.includes(email)).click(), other.email);
      step = 'wait-held-detail';
      await operator.wait(() => Boolean(held));
      check(typeof networkId === 'string');
      const beforeLogoutResponses = operator.responses.length;
      await operator.button('로그아웃', true);
      step = 'wait-logout-and-real-network-cancel';
      await operator.wait(() => operator.inspect(() => !document.querySelector('.current-user')));
      await operator.wait(() => Promise.resolve(operator.canceled.has(networkId)));
      observations.actualNetworkCancellation = true;
      if (attempt === '3') {
        step = 'wait-logout-204-anonymous-session-and-ready-login-ui';
        await operator.wait(() => Promise.resolve(operator.responses.slice(beforeLogoutResponses)
          .some(response => response.route === 'auth-logout' && response.method === 'POST' && response.status === 204)));
        await operator.wait(() => Promise.resolve(operator.responses.slice(beforeLogoutResponses)
          .some(response => response.route === 'auth-session' && response.method === 'GET' && response.status === 200)));
        await operator.wait(() => operator.inspect(() => !document.querySelector('.current-user')
          && !!document.querySelector('.account-navigation a[href="/login"]') && !document.querySelector('.auth-notice')));
        observations.logout204AndAnonymousSessionReadyBeforeCookieCheck = true;
      }
      if (lastOnly) await checkCookieMetadata(operator, 0);
      if (attempt === '3') observations.cookieZeroAfterConfirmedLogout = true;
      await operator.login(alternate);
      step = 'wait-alternate-account-own-record';
      await operator.wait(() => operator.has('1차 신청 · 승인 대기'));
      check(await operator.inspect(email => document.querySelector('.current-user')?.innerText.includes(email), alternate.email));
      if (lastOnly) await checkCookieMetadata(operator, 1);
      if (attempt === '3') observations.cookieOneAndOwnRecordForNewAccount = true;
      try {
        await operator.send('Fetch.fulfillRequest', { requestId: held, responseCode: 200,
          responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify(late.body)).toString('base64') });
        observations.lateResponseDisposition = 'FULFILL_COMMAND_ACCEPTED_AFTER_CANCELLATION';
      } catch (error) {
        check(error.message === 'CDP command failed: Fetch.fulfillRequest');
        observations.lateResponseDisposition = 'FULFILL_COMMAND_REJECTED_AFTER_OBSERVED_CANCELLATION';
      }
      await operator.send('Fetch.disable');
      await delay(150);
      check(await operator.inspect((email, name, staleName) => !document.body.innerText.includes(email)
        && !document.body.innerText.includes(name) && !document.body.innerText.includes(staleName)
        && document.querySelectorAll('.review-record').length > 0
        && localStorage.length === 0 && sessionStorage.length === 0 && !location.search && !location.hash,
      other.email, other.name, 'Browser stale synthetic'));
      check(!unsafeConsole && !external && !operator.interceptionError);
      observations.otherAccountOwnViewNoOldDetailOrPersistentStorage = true;
    });
  }
} catch (error) {
  process.exitCode = 1;
  const diagnostics = [];
  for (const browser of contexts) {
    try {
      diagnostics.push(await browser.inspect(() => ({
        route: ['/signup', '/signup-complete', '/login', '/account-status', '/admin/membership-applications'].includes(location.pathname) ? location.pathname : 'other',
        currentUser: !!document.querySelector('.current-user'),
        fields: [...document.querySelectorAll('input,textarea')].map(input => ({ name: input.name, disabled: input.disabled })),
        blockedSignup: document.body.innerText.includes('현재 로그인 중입니다'),
        authUncertain: document.body.innerText.includes('로그인 상태 확인 필요'),
        sessionError: document.body.innerText.includes('서버에 연결할 수 없습니다'),
        selfHeading: document.body.innerText.includes('내 가입 신청'),
        reviewError: document.body.innerText.includes('처리 결과를 확인하지 못했습니다'),
        reviewLoading: document.body.innerText.includes('신청을 확인하고 있습니다'),
        reviewRecords: document.querySelectorAll('.review-record').length,
        pendingRecord: [...document.querySelectorAll('.review-record h3')].some(item => item.textContent === '1차 신청 · 승인 대기'),
        listButtons: document.querySelectorAll('.review-list-item').length
      })));
      diagnostics.at(-1).responses = browser.responses;
    } catch { diagnostics.push({ unavailable: true }); }
  }
  results.push({ name: step, phase, result: 'FAIL', reason: /^(Browser|CDP)/.test(error.message) ? error.message : 'ASSERTION_OR_FIXTURE', diagnostics, values: 'hidden' });
} finally {
  for (const browser of browsers) await browser.close();
  if (fixture) {
    try { await fixture.close(); results.push({ name: 'own-fixtures-cleaned-baseline-preserved-profiles-removed', result: 'PASS' }); }
    catch { process.exitCode = 1; results.push({ name: 'cleanup-preservation', result: 'FAIL', values: 'hidden' }); }
  }
  mkdirSync(new URL('../reports/F08/', import.meta.url), { recursive: true });
  const report = { scope: 'browser-' + scope, attempt: Number(attempt), timestamp: new Date().toISOString(), retry: 0,
    screenshots: 0, har: 0, clipboardAccess: 0, observations, results };
  writeFileSync(new URL(`../reports/F08/browser-${scope}-${attempt}.json`, import.meta.url), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
}
